import type { Env } from "../env";
import { timingSafeEqual } from "../tokens";

export function checkApiToken(req: Request, env: Env): boolean {
  const header = req.headers.get("Authorization") ?? "";
  const prefix = "Bearer ";
  if (!header.startsWith(prefix)) return false;
  return timingSafeEqual(header.slice(prefix.length), env.API_TOKEN);
}
