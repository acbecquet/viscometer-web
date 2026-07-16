// Usage: node functions/scripts/hash-password.mjs 'the-plaintext-password'
// Prints the pbkdf2$... string to paste into `wrangler pages secret put APP_PASSWORD_HASH`.
import { webcrypto as crypto } from "node:crypto";

const plaintext = process.argv[2];
if (!plaintext) {
  console.error("usage: node functions/scripts/hash-password.mjs '<password>'");
  process.exit(1);
}
const iterations = 210_000;
const enc = new TextEncoder();
const b64 = (u8) => Buffer.from(u8).toString("base64");
const salt = crypto.getRandomValues(new Uint8Array(16));
const key = await crypto.subtle.importKey("raw", enc.encode(plaintext), "PBKDF2", false, ["deriveBits"]);
const bits = await crypto.subtle.deriveBits({ name: "PBKDF2", hash: "SHA-256", salt, iterations }, key, 256);
console.log(`pbkdf2$${iterations}$${b64(salt)}$${b64(new Uint8Array(bits))}`);
