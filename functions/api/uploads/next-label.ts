import type { Env } from "../../../shared/env";
import { handleNextLabel } from "../../../shared/handlers/uploads/nextLabel";
export const onRequestGet = (ctx: { request: Request; env: Env }) => handleNextLabel(ctx.request, ctx.env);
