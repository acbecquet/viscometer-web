import type { Env } from "../env";
import { errorResponse, json } from "../http";
import { authenticate } from "../auth/authenticate";

export async function handleMe(req: Request, env: Env, nowMs: number): Promise<Response> {
  const who = await authenticate(req, env, nowMs);
  if (!who) return errorResponse("unauthorized", "Not signed in.", 401);
  return json({ authenticated: true, user: who });
}
