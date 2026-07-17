import type { Env } from "../../../shared/env";
import { handleList } from "../../../shared/handlers/videos/list";
export const onRequestGet = (ctx: { request: Request; env: Env }) => handleList(ctx.request, ctx.env);
