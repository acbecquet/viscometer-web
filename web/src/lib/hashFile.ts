import { createSHA256 } from "hash-wasm";

const CHUNK = 8 * 1024 * 1024;

export async function hashFile(file: File): Promise<string> {
  const hasher = await createSHA256();
  hasher.init();
  for (let offset = 0; offset < file.size; offset += CHUNK) {
    const buf = new Uint8Array(await file.slice(offset, offset + CHUNK).arrayBuffer());
    hasher.update(buf);
  }
  return hasher.digest("hex");
}
