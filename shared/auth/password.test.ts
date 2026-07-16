import { hashPassword, verifyPassword } from "./password";

test("hash then verify; reject wrong password and malformed hashes", async () => {
  const stored = await hashPassword("correct-horse-battery-staple");
  expect(stored.startsWith("pbkdf2$")).toBe(true);
  expect(await verifyPassword("correct-horse-battery-staple", stored)).toBe(true);
  expect(await verifyPassword("wrong", stored)).toBe(false);
  expect(await verifyPassword("x", "not-a-hash")).toBe(false);
  expect(await verifyPassword("x", "pbkdf2$abc$def")).toBe(false);
});
