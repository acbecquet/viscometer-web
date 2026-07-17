import type { Env } from "../../env";
import { errorResponse, json } from "../../http";
import { nextDeviceSeq } from "../../data/devices";

export async function handleNextLabel(req: Request, env: Env): Promise<Response> {
  const deviceTag = new URL(req.url).searchParams.get("deviceTag");
  if (!deviceTag) return errorResponse("bad_input", "deviceTag query param is required.", 400);
  const seq = await nextDeviceSeq(env.DB, deviceTag);
  return json({ label: `viscosity_${seq + 1}` });
}
