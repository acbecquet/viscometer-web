import type { Env } from "../shared/env";
import { errorResponse } from "../shared/http";
import { authenticate } from "../shared/auth/authenticate";

const PUBLIC_PATHS = new Set(["/api/auth/login", "/api/health"]);

export const onRequest = async (context: {
  request: Request;
  env: Env;
  next: () => Promise<Response>;
}): Promise<Response> => {
  const url = new URL(context.request.url);
  try {
    if (url.pathname.startsWith("/api/") && !PUBLIC_PATHS.has(url.pathname)) {
      const who = await authenticate(context.request, context.env, Date.now());
      if (!who) return errorResponse("unauthorized", "Authentication required.", 401);
    }
    return await context.next();
  } catch (e) {
    const detail = e instanceof Error ? `${e.name}: ${e.message}` : String(e);
    console.error("Unhandled function error:", detail);
    return errorResponse("internal_error", detail, 500);
  }
};
