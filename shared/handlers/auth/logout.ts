import { json } from "../../http";
import { clearSessionCookie } from "../../auth/session";

export function handleLogout(): Response {
  const res = json({ ok: true });
  res.headers.set("Set-Cookie", clearSessionCookie());
  return res;
}
