import { describe, expect, it, vi } from "vitest";
import type { Result } from "@/core/errors";
import type { MatchProgress } from "@/core/match-streaming-history";
import {
  createMatchRunner,
  startMatchingAfterUpload,
  type MatchRunnerOptions,
} from "@/ui/matching";

function progress(fields: Partial<MatchProgress> = {}): Result<MatchProgress> {
  return {
    ok: true,
    value: {
      plays: 10,
      matched: 0,
      notFound: 0,
      pending: 0,
      listenBrainzLinked: true,
      ...fields,
    },
  };
}

/** A server with `pending` names left, matching one per step */
function server(pending: number) {
  let left = pending;
  return vi.fn(async () => {
    await Promise.resolve();
    left = Math.max(0, left - 1);
    return progress({ pending: left });
  });
}

type Step = MatchRunnerOptions["step"];

function runner({
  step = server(2),
  isClosed = () => false,
}: { step?: Step; isClosed?: () => boolean } = {}) {
  const onProgress = vi.fn<MatchRunnerOptions["onProgress"]>();
  const onError = vi.fn<MatchRunnerOptions["onError"]>();
  const onRunningChange = vi.fn<MatchRunnerOptions["onRunningChange"]>();
  const run = createMatchRunner({
    step,
    onProgress,
    onError,
    onRunningChange,
    isClosed,
  });
  return { run, step, onProgress, onError, onRunningChange };
}

describe("createMatchRunner", () => {
  it("runs steps until nothing is pending, passing on each step's progress", async () => {
    const { run, step, onProgress } = runner({ step: server(3) });

    await run();

    expect(step).toHaveBeenCalledTimes(3);
    expect(
      onProgress.mock.calls.map(([result]) => result.value.pending),
    ).toEqual([2, 1, 0]);
  });

  it("starts no second loop while one is running", async () => {
    const { run, step, onRunningChange } = runner({ step: server(2) });

    await Promise.all([run(), run()]);

    expect(step).toHaveBeenCalledTimes(2);
    expect(onRunningChange.mock.calls).toEqual([[true], [false]]);
  });

  it("stops at a Loom error and passes it on", async () => {
    const step = vi.fn((): Promise<Result<MatchProgress>> =>
      Promise.resolve({ ok: false, error: "listenbrainz_rate_limited" }),
    );
    const { run, onError, onRunningChange } = runner({ step });

    await run();

    expect(step).toHaveBeenCalledTimes(1);
    expect(onError).toHaveBeenCalledWith("listenbrainz_rate_limited");
    expect(onRunningChange.mock.calls).toEqual([[true], [false]]);
  });

  it("runs again after a step throws", async () => {
    const step = vi
      .fn<() => Promise<Result<MatchProgress>>>()
      .mockRejectedValueOnce(new Error("network"))
      .mockResolvedValueOnce(progress({ pending: 0 }));
    const { run, onError, onProgress } = runner({ step });

    await run();
    await run();

    expect(onError).toHaveBeenCalledWith("failed");
    expect(step).toHaveBeenCalledTimes(2);
    expect(onProgress).toHaveBeenCalledTimes(1);
  });

  it("stops when the page closes", async () => {
    let closed = false;
    const { run, step } = runner({
      step: vi.fn(() => {
        closed = true;
        return Promise.resolve(progress({ pending: 5 }));
      }),
      isClosed: () => closed,
    });

    await run();

    expect(step).toHaveBeenCalledTimes(1);
  });
});

describe("startMatchingAfterUpload", () => {
  it("starts matching when ListenBrainz is linked and names are pending", async () => {
    const run = vi.fn(() => Promise.resolve());

    await startMatchingAfterUpload(
      () => Promise.resolve(progress({ pending: 3 })),
      run,
    );

    expect(run).toHaveBeenCalledTimes(1);
  });

  it.each([
    ["nothing is pending", progress({ pending: 0 })],
    [
      "ListenBrainz isn't linked",
      progress({ pending: 3, listenBrainzLinked: false }),
    ],
    [
      "progress is an error",
      { ok: false, error: "not_owner" } satisfies Result<MatchProgress>,
    ],
  ])("doesn't start matching when %s", async (_, result) => {
    const run = vi.fn(() => Promise.resolve());

    await startMatchingAfterUpload(() => Promise.resolve(result), run);

    expect(run).not.toHaveBeenCalled();
  });

  // The upload worked, so a failed progress fetch mustn't make it look failed
  it("resolves without matching when progress can't be fetched", async () => {
    const run = vi.fn(() => Promise.resolve());

    await expect(
      startMatchingAfterUpload(() => Promise.reject(new Error("network")), run),
    ).resolves.toBeUndefined();
    expect(run).not.toHaveBeenCalled();
  });
});
