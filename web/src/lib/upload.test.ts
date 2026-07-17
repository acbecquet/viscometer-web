import { afterEach, vi } from "vitest";
import { uploadFile } from "./upload";
import { api } from "../api";
import * as hashMod from "./hashFile";

afterEach(() => {
  vi.restoreAllMocks();
});

test("dedup path skips PUT and returns the existing label", async () => {
  vi.spyOn(hashMod, "hashFile").mockResolvedValue("d".repeat(64));
  vi.spyOn(api, "presign").mockResolvedValue({ duplicate: true, label: "viscosity_7" } as any);
  const fetchSpy = vi.spyOn(globalThis, "fetch");
  const file = new File([new Uint8Array(10)], "x.mov", { type: "video/quicktime" });
  const progress: number[] = [];
  const out = await uploadFile(file, "viscosity_7", "dev", (f) => progress.push(f));
  expect(out).toEqual({ duplicate: true, label: "viscosity_7" });
  expect(fetchSpy).not.toHaveBeenCalled();
  expect(progress.at(-1)).toBe(1);
});

test("new upload PUTs each part then completes", async () => {
  vi.spyOn(hashMod, "hashFile").mockResolvedValue("a".repeat(64));
  vi.spyOn(api, "presign").mockResolvedValue({ duplicate: false, uploadId: "u1", key: "a".repeat(64), partSize: 8, label: "viscosity_1", parts: [{ partNumber: 1, url: "https://r2/p1" }, { partNumber: 2, url: "https://r2/p2" }] } as any);
  const completeSpy = vi.spyOn(api, "complete").mockResolvedValue({ id: "v1", label: "viscosity_1" } as any);
  vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response(null, { status: 200, headers: { ETag: '"tag"' } }));
  const file = new File([new Uint8Array(12)], "x.mov", { type: "video/quicktime" });
  const out = await uploadFile(file, "viscosity_1", "dev", () => {});
  expect(out.duplicate).toBe(false);
  expect(completeSpy).toHaveBeenCalledWith(expect.objectContaining({ uploadId: "u1", parts: [{ partNumber: 1, etag: '"tag"' }, { partNumber: 2, etag: '"tag"' }] }));
});

test("new upload rejects with an ETag-related error when a part response has no ETag header", async () => {
  vi.spyOn(hashMod, "hashFile").mockResolvedValue("b".repeat(64));
  vi.spyOn(api, "presign").mockResolvedValue({ duplicate: false, uploadId: "u2", key: "b".repeat(64), partSize: 8, label: "viscosity_2", parts: [{ partNumber: 1, url: "https://r2/p1" }, { partNumber: 2, url: "https://r2/p2" }] } as any);
  const completeSpy = vi.spyOn(api, "complete");
  vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response(null, { status: 200 }));
  const file = new File([new Uint8Array(12)], "x.mov", { type: "video/quicktime" });
  await expect(uploadFile(file, "viscosity_2", "dev", () => {})).rejects.toThrow(/ETag/i);
  expect(completeSpy).not.toHaveBeenCalled();
});
