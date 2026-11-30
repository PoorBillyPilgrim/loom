import { createServerFn } from "@tanstack/react-start";
import { getRequest } from "@tanstack/react-start/server";
import { type } from "arktype";
import {
  connectListenBrainz,
  listenBrainzConnection,
} from "@/core/connections";
import type { Result } from "@/core/errors";
import { asListener } from "@/server/as-listener";

export type Connections = { listenBrainz: { username: string } | null };

export const getConnections = createServerFn({ method: "GET" }).handler(
  (): Promise<Result<Connections>> =>
    asListener(getRequest(), async ctx => ({
      listenBrainz: await listenBrainzConnection(ctx),
    })),
);

export const saveListenBrainzToken = createServerFn({ method: "POST" })
  .validator(type({ token: "string" }))
  .handler(({ data }): Promise<Result<{ username: string }>> =>
    asListener(getRequest(), ctx => connectListenBrainz(ctx, data.token)),
  );
