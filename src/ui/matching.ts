import type { LoomErrorCode, Result } from "@/core/errors";
import type { MatchProgress } from "@/core/match-streaming-history";

export type MatchError = LoomErrorCode | "failed";

export type MatchRunnerOptions = {
  step: () => Promise<Result<MatchProgress>>;
  onProgress: (result: Extract<Result<MatchProgress>, { ok: true }>) => void;
  onError: (error: MatchError) => void | Promise<void>;
  onRunningChange: (running: boolean) => void;
  isClosed: () => boolean;
};

/** Runs matching steps until nothing is pending, an error, or the page closes. Each step reads pending afresh, so one run covers a later upload too */
export function createMatchRunner({
  step,
  onProgress,
  onError,
  onRunningChange,
  isClosed,
}: MatchRunnerOptions): () => Promise<void> {
  // A second loop would double the request rate to ListenBrainz
  let running = false;
  return async function run() {
    if (running) return;
    running = true;
    onRunningChange(true);
    try {
      while (!isClosed()) {
        const result = await step();
        if (!result.ok) {
          await onError(result.error);
          return;
        }
        onProgress(result);
        if (result.value.pending === 0) return;
      }
    } catch {
      await onError("failed");
    } finally {
      running = false;
      onRunningChange(false);
    }
  };
}

/** Matching starts on its own after an upload, when there's something to match */
export async function startMatchingAfterUpload(
  fetchProgress: () => Promise<Result<MatchProgress>>,
  run: () => Promise<void>,
): Promise<void> {
  // The upload already worked. A failed fetch shows on the page as the progress query's error
  const progress = await fetchProgress().catch(() => null);
  if (!progress) return;
  if (progress.ok && progress.value.listenBrainzLinked) {
    if (progress.value.pending > 0) void run();
  }
}
