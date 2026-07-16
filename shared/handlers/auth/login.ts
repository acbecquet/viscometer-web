import type { Env } from "../../env";
import { errorResponse, json } from "../../http";
import { verifyPassword } from "../../auth/password";
import { timingSafeEqual } from "../../tokens";
import { signSession, sessionCookie } from "../../auth/session";
import { checkRateLimit } from "../../data/ratelimit";

export async function handleLogin(req: Request, env: Env, nowMs: number): Promise<Response> {
  const ip = req.headers.get("CF-Connecting-IP") ?? "unknown";
  if (!(await checkRateLimit(env, "login", ip, 10, 300, nowMs))) {
    return errorResponse("rate_limited", "Too many attempts. Wait a few minutes.", 429);
  }
  let body: { username?: string; password?: string };
  try {
    body = await req.json();
  } catch {
    return errorResponse("bad_input", "Invalid JSON body.", 400);
  }
  const okUser = typeof body.username === "string" && timingSafeEqual(body.username, env.APP_USERNAME);
  const okPass = typeof body.password === "string" && (await verifyPassword(body.password, env.APP_PASSWORD_HASH));
  if (!okUser || !okPass) {
    return errorResponse("unauthorized", "Incorrect username or password.", 401);
  }
  const token = await signSession(env.APP_USERNAME, env.SESSION_SECRET, nowMs);
  const res = json({ ok: true });
  res.headers.set("Set-Cookie", sessionCookie(token));
  return res;
}
