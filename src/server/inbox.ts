import { createServerFn } from "@tanstack/react-start";
import { getRequest } from "@tanstack/react-start/server";
import type { Result } from "@/core/errors";
import { inbox, type InboxItem } from "@/core/inbox";
import { asListener } from "@/server/as-listener";

export const getInbox = createServerFn({ method: "GET" }).handler(
  (): Promise<Result<InboxItem[]>> => asListener(getRequest(), inbox),
);
