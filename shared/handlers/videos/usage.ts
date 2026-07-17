import type { Env } from "../../env";
import { json } from "../../http";
import { usage } from "../../data/videos";

export async function handleUsage(_req: Request, env: Env): Promise<Response> {
  return json(await usage(env.DB));
}
