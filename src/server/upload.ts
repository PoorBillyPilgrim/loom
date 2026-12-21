import { createServerFn } from "@tanstack/react-start";
import { getRequest } from "@tanstack/react-start/server";
import { uploadAsListener } from "@/server/upload-as-listener";

export function uploadedFiles(data: FormData): File[] {
  // The type only holds for the page's own calls
  if (!(data instanceof FormData)) throw new Error("Expected a form");
  return data.getAll("files").filter(entry => entry instanceof File);
}

// The page imports this file, so the handler's server-only code stays in upload-as-listener.ts
export const uploadStreamingHistory = createServerFn({ method: "POST" })
  .validator(uploadedFiles)
  .handler(({ data }) => uploadAsListener(getRequest(), data));
