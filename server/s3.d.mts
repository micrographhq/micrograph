export interface S3Options {
  /** The bucket's name. */
  bucket: string;
  /** The bucket's region, which is 'auto' for R2. Default AWS_REGION. */
  region?: string;
  /** For a store other than Amazon's, such as 'https://<account>.r2.cloudflarestorage.com'. */
  endpoint?: string;
  /** Where names start in the bucket, such as 'originals/'. */
  prefix?: string;
  /** Puts the bucket in the path of its address instead of the host, as MinIO needs. */
  pathStyle?: boolean;
  /** Explicit credentials. Defaults to the AWS credential chain in Node or the AWS_* bindings in a Worker. */
  credentials?: { accessKeyId: string; secretAccessKey: string; sessionToken?: string };
}
