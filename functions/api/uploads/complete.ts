import type { Env } from "../../../shared/env";
import { handleComplete } from "../../../shared/handlers/uploads/complete";
import { makeR2Presigner } from "../../../shared/storage/r2Presigner";
export const onRequestPost = (ctx: { request: Request; env: Env }) =>
  handleComplete(ctx.request, ctx.env, Date.now(), makeR2Presigner(ctx.env));
