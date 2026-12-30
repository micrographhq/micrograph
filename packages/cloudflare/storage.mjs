import { openS3 } from '@micrograph/core/internal/s3';

/** An S3 source of originals, in the same stream shape as R2. */
export function s3Storage(s3) {
  if (!s3?.bucket) throw new TypeError('s3 needs a bucket');
  const region = env => s3.region ?? env.AWS_REGION;
  const credentials = env => s3.credentials ?? {
    accessKeyId: env.AWS_ACCESS_KEY_ID,
    secretAccessKey: env.AWS_SECRET_ACCESS_KEY,
    sessionToken: env.AWS_SESSION_TOKEN,
  };
  return {
    check(env) {
      if (!region(env)) return 'No S3 region is set';
      const { accessKeyId, secretAccessKey } = credentials(env);
      if (!accessKeyId || !secretAccessKey) return 'No S3 credentials are set';
    },
    // Keep results from different buckets apart, even when the Worker changes source on the same domain.
    key: env => JSON.stringify([s3.bucket, region(env), s3.endpoint ?? '', s3.prefix ?? '', !!s3.pathStyle]),
    async get(name, env) {
      const { S3Client, GetObjectCommand } = await import('@aws-sdk/client-s3');
      const { FetchHttpHandler } = await import('@smithy/fetch-http-handler');
      const { client, get } = openS3(S3Client, GetObjectCommand, { ...s3, region: region(env), credentials: credentials(env) }, {
        requestHandler: new FetchHttpHandler({ requestInit: () => ({ redirect: 'manual', cache: 'no-store' }) }),
      });
      try {
        const object = await get(name);
        if (!object) return null;
        return { size: object.ContentLength, body: object.Body.transformToWebStream() };
      } finally {
        client.destroy();
      }
    },
  };
}
