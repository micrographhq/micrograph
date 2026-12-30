import { validImageName } from '../responsive/address.mjs';

/** The S3 request and error handling shared by the Node server and the Fetch-based Worker. */
export function openS3(S3Client, GetObjectCommand, { bucket, region, endpoint, prefix = '', pathStyle = false, credentials }, runtime = {}) {
  if (!bucket) throw new TypeError('s3 needs a bucket');
  if (prefix && !prefix.endsWith('/')) prefix += '/';
  const client = new S3Client({
    region, endpoint, credentials, forcePathStyle: pathStyle, maxAttempts: 2,
    responseChecksumValidation: 'WHEN_REQUIRED', // other stores don't all have checksums
    ...runtime,
  });
  return {
    client,
    prefix,
    async get(name, known) {
      if (!validImageName(name)) return null;
      try {
        return await client.send(new GetObjectCommand({ Bucket: bucket, Key: prefix + name, IfNoneMatch: known }),
          { abortSignal: AbortSignal.timeout(15_000) });
      } catch (error) {
        const status = error.$metadata?.httpStatusCode;
        if (known && status === 304) return { unchanged: true };
        if (status === 404 && error.name !== 'NoSuchBucket') return null;
        throw error;
      }
    },
  };
}
