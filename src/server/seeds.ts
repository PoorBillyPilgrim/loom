import { createServerFn } from "@tanstack/react-start";
import { getRequest } from "@tanstack/react-start/server";
import { type } from "arktype";
import type { Result } from "@/core/errors";
import { seedCandidates, type Seed } from "@/core/seeds";
import { asListener } from "@/server/as-listener";
import { SpotifyTimeRange } from "@/core/time-range";

export const getSeedCandidates = createServerFn({ method: "GET" })
  .validator(
    type({
      "q?": "string",
      "timeRange?": SpotifyTimeRange,
    }),
  )
  .handler(({ data }): Promise<Result<Seed[]>> =>
    asListener(getRequest(), ctx =>
      seedCandidates(ctx, data.q, data.timeRange),
    ),
  );
