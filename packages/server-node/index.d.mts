import type { IncomingMessage, ServerResponse } from 'node:http';

export interface S3Options {
  /** The bucket's name. */
  bucket: string;
  /** The bucket's region, which is 'auto' for R2. Default the AWS settings of the machine, such as AWS_REGION. */
  region?: string;
  /** For a store other than Amazon's, such as 'https://<account>.r2.cloudflarestorage.com'. */
  endpoint?: string;
  /** Where names start in the bucket, such as 'originals/'. */
  prefix?: string;
  /** Puts the bucket in the path of its address instead of the host, as MinIO needs. */
  pathStyle?: boolean;
  /** Default the AWS settings of the machine, such as AWS_ACCESS_KEY_ID and AWS_SECRET_ACCESS_KEY, or its role. */
  credentials?: { accessKeyId: string; secretAccessKey: string; sessionToken?: string };
}

export type ImageServerOptions = {
  /** Where image addresses start. Default '/img'. */
  path?: string;
  /**
   * The only sizes to make, in device pixels from 16 to 2000. Others are rounded up to the next one, or down to the largest.
   * The height of a crop follows its width. Default any size.
   */
  widths?: readonly number[];
  /** Seconds that browsers keep a result. Default one day. Addresses with a version, such as &v=2, are kept for a year. 0 turns both off. */
  maxAge?: number;
  /** A folder to keep results in, for this server only and outside `root`. Default none. */
  cache?: string;
  /** How much to keep in `cache`. The results used longest ago make room for new ones. Default 1 GiB. */
  maxCacheBytes?: number;
  /** How many images to resize at once. Default one for each core. */
  threads?: number;
  /**
   * What resizes the images. 'auto', the default, picks 'native' if it can run on this system and 'wasm' if not, once at
   * the start. 'native' throws if it can't. Both give the same images, and native is faster.
   */
  engine?: 'auto' | 'native' | 'wasm';
  /** Gets errors that are the server's or the storage's, not the visitor's. Default console.error. */
  onError?: (error: unknown) => void;
} & (
  /** A folder of images, or a bucket. */
  | { root: string; s3?: undefined }
  | { s3: S3Options; root?: undefined }
) & (
  /** At least 32 bytes. Only addresses signed with it work. Make them with `signedUrls` from '@micrograph/core/sign'. */
  | { signingKey: string; public?: false }
  /** Lets anyone who knows an image's name ask for it at any size. */
  | { public: true; signingKey?: undefined }
);

export interface ImageServer {
  /** Answers a request, in `createServer(images.handler)` or `app.use(images.handler)`. */
  handler(request: IncomingMessage, response: ServerResponse, next?: () => void): Promise<void>;
  /** Finishes the images already asked for, then stops the threads. Close the server first. */
  close(): Promise<void>;
  /** What resizes the images. */
  engine: 'native' | 'wasm';
  /** Why 'auto' didn't pick the native engine. */
  nativeError?: Error;
}

/**
 * GET /img/<name>?width=800&format=webp answers with that image from the folder or bucket, resized. Takes size, or
 * width and height with fit and position, and dpr, quality and format, which can be 'auto' to follow the browser.
 */
export function createImageServer(options: ImageServerOptions): Promise<ImageServer>;
