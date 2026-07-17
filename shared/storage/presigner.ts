export interface PresignedPart {
  partNumber: number;
  url: string;
}
export interface CreatedUpload {
  uploadId: string;
  key: string;
  parts: PresignedPart[];
}
export interface Presigner {
  createMultipart(key: string, contentType: string, partCount: number): Promise<CreatedUpload>;
  completeMultipart(key: string, uploadId: string, parts: { partNumber: number; etag: string }[]): Promise<void>;
  presignGet(key: string, expiresSeconds: number, filename?: string): Promise<string>;
}
