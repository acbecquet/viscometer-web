import { env } from "cloudflare:test";
import { makeR2Presigner } from "./r2Presigner";

test("presignGet produces a signed URL for the object", async () => {
  const p = makeR2Presigner({ ...env, R2_ACCOUNT_ID: "acct", R2_BUCKET: "viscometer-videos", R2_ACCESS_KEY_ID: "ak", R2_SECRET_ACCESS_KEY: "sk" } as any);
  const url = await p.presignGet("abc123", 3600);
  expect(url).toContain("https://acct.r2.cloudflarestorage.com/viscometer-videos/abc123");
  expect(url).toContain("X-Amz-Signature=");
  expect(url).toContain("X-Amz-Expires=3600");
});
