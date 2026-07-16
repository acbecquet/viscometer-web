import { hashPassword, verifyPassword } from "./password";

test("hash then verify; reject wrong password and malformed hashes", async () => {
  const stored = await hashPassword("correct-horse-battery-staple");
  expect(stored.startsWith("pbkdf2$")).toBe(true);
  expect(await verifyPassword("correct-horse-battery-staple", stored)).toBe(true);
  expect(await verifyPassword("wrong", stored)).toBe(false);
  expect(await verifyPassword("x", "not-a-hash")).toBe(false);
  expect(await verifyPassword("x", "pbkdf2$abc$def")).toBe(false);
});

test("verifyPassword returns false (never throws) for iterations beyond the WebCrypto Pbkdf2Params range", async () => {
  const stored = await hashPassword("correct-horse-battery-staple");
  const [, , saltB64, hashB64] = stored.split("$");
  const tampered = `pbkdf2$9999999999$${saltB64}$${hashB64}`;
  expect(await verifyPassword("correct-horse-battery-staple", tampered)).toBe(false);
});

test("verifyPassword returns false (never throws) for invalid base64 in the salt or hash segment", async () => {
  expect(await verifyPassword("x", "pbkdf2$210000$!!!$!!!")).toBe(false);
});
