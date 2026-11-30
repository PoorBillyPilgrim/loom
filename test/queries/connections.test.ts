import { QueryClient, QueryObserver } from "@tanstack/react-query";
import { describe, expect, it } from "vitest";
import type { Result } from "@/core/errors";
import {
  connectionsLoaderQuery,
  connectionsQuery,
} from "@/queries/connections";
import type { Connections } from "@/server/connections";
import { countedQuery, settle } from "../helpers/queries";

const linked = (): Promise<Result<Connections>> =>
  Promise.resolve({ ok: true, value: { listenBrainz: { username: "rob" } } });

describe("Connections loader query", () => {
  it("fetches Connections when none are cached", async () => {
    const client = new QueryClient();
    const { counter, options } = countedQuery(connectionsLoaderQuery(), linked);

    const result = await client.query(options);

    expect(counter.calls).toBe(1);
    expect(result).toEqual({
      ok: true,
      value: { listenBrainz: { username: "rob" } },
    });
  });

  it("shows cached Connections without fetching again, however old they are", async () => {
    const client = new QueryClient();
    const { counter, options } = countedQuery(connectionsLoaderQuery(), linked);
    const cached = await linked();
    client.setQueryData(options.queryKey, cached, { updatedAt: 0 });

    const result = await client.query(options);

    expect(counter.calls).toBe(0);
    expect(result).toEqual(cached);
  });

  it("still lets the Connections page refresh cached Connections", async () => {
    const client = new QueryClient();
    const loader = countedQuery(connectionsLoaderQuery(), linked);
    await client.query(loader.options);
    const page = countedQuery(connectionsQuery(), linked);

    const unsubscribe = new QueryObserver(client, page.options).subscribe(
      () => {},
    );
    await settle();
    unsubscribe();

    expect(page.counter.calls).toBe(1);
  });
});
