import { AwsClient } from "aws4fetch";
import type { Env } from "../env";
import type { CreatedUpload, Presigner } from "./presigner";

// R2's S3-compatible endpoint. Region is always "auto" for R2.
export function makeR2Presigner(env: Env): Presigner {
  const client = new AwsClient({
    accessKeyId: env.R2_ACCESS_KEY_ID,
    secretAccessKey: env.R2_SECRET_ACCESS_KEY,
    service: "s3",
    region: "auto",
  });
  const base = `https://${env.R2_ACCOUNT_ID}.r2.cloudflarestorage.com/${env.R2_BUCKET}`;

  async function xmlText(res: Response): Promise<string> {
    const body = await res.text();
    if (!res.ok) throw new Error(`R2 S3 error ${res.status}: ${body}`);
    return body;
  }

  return {
    async createMultipart(key, contentType, partCount) {
      const res = await client.fetch(`${base}/${key}?uploads`, {
        method: "POST",
        headers: { "content-type": contentType },
      });
      const xml = await xmlText(res);
      const uploadId = xml.match(/<UploadId>([^<]+)<\/UploadId>/)?.[1];
      if (!uploadId) throw new Error("R2 createMultipart: no UploadId in response");
      const parts = [];
      for (let n = 1; n <= partCount; n++) {
        const signed = await client.sign(
          `${base}/${key}?partNumber=${n}&uploadId=${encodeURIComponent(uploadId)}`,
          { method: "PUT", aws: { signQuery: true } },
        );
        parts.push({ partNumber: n, url: signed.url });
      }
      return { uploadId, key, parts } satisfies CreatedUpload;
    },

    async completeMultipart(key, uploadId, parts) {
      const body =
        `<CompleteMultipartUpload>` +
        [...parts]
          .sort((a, b) => a.partNumber - b.partNumber)
          .map((p) => `<Part><PartNumber>${p.partNumber}</PartNumber><ETag>${p.etag}</ETag></Part>`)
          .join("") +
        `</CompleteMultipartUpload>`;
      const res = await client.fetch(`${base}/${key}?uploadId=${encodeURIComponent(uploadId)}`, {
        method: "POST",
        body,
      });
      // R2/S3 can return HTTP 200 with an <Error>...</Error> body when the final
      // assembly fails (e.g. a part ETag mismatch) - xmlText only checks res.ok,
      // so that case must be caught explicitly or a failed assembly resolves as success.
      const responseBody = await xmlText(res);
      if (/<Error[ >]/.test(responseBody)) {
        throw new Error(`R2 CompleteMultipartUpload returned an error body: ${responseBody}`);
      }
    },

    async presignGet(key, expiresSeconds, filename) {
      let url = `${base}/${key}?X-Amz-Expires=${expiresSeconds}`;
      if (filename) {
        url += `&response-content-disposition=${encodeURIComponent('attachment; filename="' + filename + '"')}`;
      }
      // aws4fetch signs the query string on the URL passed to client.sign, so the
      // response-content-disposition param must be appended before signing, not after.
      const signed = await client.sign(url, {
        method: "GET",
        aws: { signQuery: true },
      });
      return signed.url;
    },
  };
}
