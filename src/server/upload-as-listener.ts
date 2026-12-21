import type { Result } from "@/core/errors";
import {
  importStreamingHistory,
  type StreamingHistoryImport,
} from "@/core/streaming-history";
import { asListener } from "@/server/as-listener";

/** Imports the uploaded files as the Listener whose session the request carries */
export function uploadAsListener(
  request: Request,
  files: File[],
): Promise<Result<StreamingHistoryImport>> {
  return asListener(request, async ctx =>
    importStreamingHistory(
      ctx,
      await Promise.all(
        files.map(async file => ({ name: file.name, text: await file.text() })),
      ),
    ),
  );
}
