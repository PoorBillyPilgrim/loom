import { createServerFn } from "@tanstack/react-start";
import { getRequest } from "@tanstack/react-start/server";
import { type } from "arktype";
import type { Result } from "@/core/errors";
import { explore, type Exploration } from "@/core/explore";
import { asListener } from "@/server/as-listener";

export const exploreSeed = createServerFn({ method: "POST" })
  .validator(type({ name: "string > 0", "mbid?": "string" }))
  .handler(({ data }): Promise<Result<Exploration>> =>
    asListener(getRequest(), ctx => explore(ctx, data)),
  );
