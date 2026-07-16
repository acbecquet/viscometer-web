import type { Env } from "../../../shared/env";
import { handleLogin } from "../../../shared/handlers/auth/login";
export const onRequestPost = (ctx: { request: Request; env: Env }) => handleLogin(ctx.request, ctx.env, Date.now());
