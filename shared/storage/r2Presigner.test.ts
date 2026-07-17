import { env } from "cloudflare:test";
import { makeR2Presigner } from "./r2Presigner";

test("presignGet produces a signed URL for the object", async () => {
  const p = makeR2Presigner({ ...env, R2_ACCOUNT_ID: "acct", R2_BUCKET: "viscometer-videos", R2_ACCESS_KEY_ID: "ak", R2_SECRET_ACCESS_KEY: "sk" } as any);
  const url = await p.presignGet("abc123", 3600);
  expect(url).toContain("https://acct.r2.cloudflarestorage.com/viscometer-videos/abc123");
  expect(url).toContain("X-Amz-Signature=");
  expect(url).toContain("X-Amz-Expires=3600");
  expect(url).not.toContain("response-content-disposition");
});

test("presignGet appends an attachment content-disposition when a filename is given", async () => {
  const p = makeR2Presigner({ ...env, R2_ACCOUNT_ID: "acct", R2_BUCKET: "viscometer-videos", R2_ACCESS_KEY_ID: "ak", R2_SECRET_ACCESS_KEY: "sk" } as any);
  const url = await p.presignGet("abc123", 3600, "my file.mov");
  const disposition = new URL(url).searchParams.get("response-content-disposition");
  expect(disposition).toBe('attachment; filename="my file.mov"');
  // The disposition param must be part of what got signed, not appended after -
  // otherwise R2 would reject it (SignatureDoesNotMatch) or silently ignore it.
  expect(url).toContain("X-Amz-Signature=");
});

// S3/R2's CompleteMultipartUpload can return HTTP 200 with an <Error>...</Error>
// body when the final assembly fails (e.g. a part ETag mismatch). These stub the
// global fetch that aws4fetch's AwsClient.fetch() calls internally after signing,
// so no real network request is made.
describe("completeMultipart error-body detection", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  test("rejects when R2 responds 200 with an <Error> body", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response("<Error><Code>InvalidPart</Code></Error>", { status: 200 })),
    );
    const p = makeR2Presigner({ ...env, R2_ACCOUNT_ID: "acct", R2_BUCKET: "viscometer-videos", R2_ACCESS_KEY_ID: "ak", R2_SECRET_ACCESS_KEY: "sk" } as any);
    await expect(p.completeMultipart("abc123", "upload-1", [{ partNumber: 1, etag: '"etag1"' }])).rejects.toThrow(
      /error body/,
    );
  });

  test("resolves when R2 responds 200 with a CompleteMultipartUploadResult body", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response("<CompleteMultipartUploadResult></CompleteMultipartUploadResult>", { status: 200 })),
    );
    const p = makeR2Presigner({ ...env, R2_ACCOUNT_ID: "acct", R2_BUCKET: "viscometer-videos", R2_ACCESS_KEY_ID: "ak", R2_SECRET_ACCESS_KEY: "sk" } as any);
    await expect(
      p.completeMultipart("abc123", "upload-1", [{ partNumber: 1, etag: '"etag1"' }]),
    ).resolves.toBeUndefined();
  });
});
