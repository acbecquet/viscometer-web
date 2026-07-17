import type { Env } from "../../../../shared/env";
import { handleDownload } from "../../../../shared/handlers/videos/download";
import { makeR2Presigner } from "../../../../shared/storage/r2Presigner";
export const onRequestGet = (ctx: { request: Request; env: Env; params: { id: string } }) =>
  handleDownload(ctx.env, ctx.params.id, Date.now(), makeR2Presigner(ctx.env));
