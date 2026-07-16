import type { Env } from "../env";
import { verifySession, SESSION_COOKIE_NAME } from "./session";
import { checkApiToken } from "./apiToken";

export { checkApiToken };

function cookie(req: Request, name: string): string | null {
  const raw = req.headers.get("Cookie");
  if (!raw) return null;
  for (const part of raw.split(";")) {
    const [k, ...v] = part.trim().split("=");
    if (k === name) return v.join("=");
  }
  return null;
}

export async function authenticate(req: Request, env: Env, nowMs: number): Promise<"SDR" | null> {
  if (checkApiToken(req, env)) return "SDR";
  const token = cookie(req, SESSION_COOKIE_NAME);
  if (token && (await verifySession(token, env.SESSION_SECRET, nowMs))) return "SDR";
  return null;
}
