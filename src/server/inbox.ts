import { createServerFn } from "@tanstack/react-start";
import { getRequest } from "@tanstack/react-start/server";
import { type } from "arktype";
import type { Result } from "@/core/errors";
import { inbox, type InboxItem } from "@/core/inbox";
import {
  dismiss,
  keep,
  notSentToSpotify,
  retrySending,
  type Sending,
} from "@/core/triage";
import { asListener } from "@/server/as-listener";

const OneRecommendation = type({ mbid: "string > 0" });

export const getInbox = createServerFn({ method: "GET" }).handler(
  (): Promise<Result<InboxItem[]>> => asListener(getRequest(), inbox),
);

export const getNotSent = createServerFn({ method: "GET" }).handler(
  (): Promise<Result<InboxItem[]>> =>
    asListener(getRequest(), notSentToSpotify),
);

export const keepRecommendation = createServerFn({ method: "POST" })
  .validator(OneRecommendation)
  .handler(({ data }): Promise<Result<Sending>> =>
    asListener(getRequest(), ctx => keep(ctx, data.mbid)),
  );

export const dismissRecommendation = createServerFn({ method: "POST" })
  .validator(OneRecommendation)
  .handler(({ data }): Promise<Result<void>> =>
    asListener(getRequest(), ctx => dismiss(ctx, data.mbid)),
  );

export const retrySendingToSpotify = createServerFn({ method: "POST" })
  .validator(OneRecommendation)
  .handler(({ data }): Promise<Result<Sending>> =>
    asListener(getRequest(), ctx => retrySending(ctx, data.mbid)),
  );
