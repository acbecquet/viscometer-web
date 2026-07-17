import type { Env } from "../../../shared/env";
import { handlePresign } from "../../../shared/handlers/uploads/presign";
import { makeR2Presigner } from "../../../shared/storage/r2Presigner";
export const onRequestPost = (ctx: { request: Request; env: Env }) =>
  handlePresign(ctx.request, ctx.env, Date.now(), makeR2Presigner(ctx.env));
