import type { Env } from "../../../shared/env";
import { handleUsage } from "../../../shared/handlers/videos/usage";
export const onRequestGet = (ctx: { request: Request; env: Env }) => handleUsage(ctx.request, ctx.env);
