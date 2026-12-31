import type { BlurhashOptions, ImageInfo, LoadOptions, ThumbnailOptions, VariantRequest, VariantResults } from '../index.mjs';

export type * from '../index.mjs';
export { release } from '../index.mjs';

/**
 * An image's bytes, or a file for the thread to read itself, which takes the least memory. A `path` is opened as it is, so
 * never pass one that a user wrote. With `transfer`, bytes go to the thread without a copy: leave them alone once
 * passed in, as they are empty afterwards. Bytes that share a larger buffer are copied all the same.
 */
export type ImageInput = Uint8Array | { path: string | URL } | { bytes: Uint8Array; transfer?: boolean };

export function blurhash(input: ImageInput, options?: BlurhashOptions): Promise<string>;
export function variants<const Requests extends readonly VariantRequest[]>(input: ImageInput, requests: Requests): Promise<VariantResults<Requests>>;
export function inspect(input: ImageInput): Promise<ImageInfo>;

export interface Pool {
  blurhash(input: ImageInput, options?: BlurhashOptions): Promise<string>;
  variants<const Requests extends readonly VariantRequest[]>(input: ImageInput, requests: Requests): Promise<VariantResults<Requests>>;
  /** An image's size and type, from its headers. */
  inspect(input: ImageInput): Promise<ImageInfo>;
  /** Resizes many images, a group at a time, and gives them back in order. */
  thumbnails(inputs: Iterable<ImageInput> | AsyncIterable<ImageInput>, options?: ThumbnailOptions): AsyncIterable<Uint8Array>;
  /** Resizes an image on another thread. Images wait their turn when every thread is busy. */
  thumbnail(input: ImageInput, options?: ThumbnailOptions): Promise<Uint8Array>;
  /** Finishes the images already passed in, then stops the threads. */
  close(): Promise<void>;
  [Symbol.asyncDispose](): Promise<void>;
}
/** Resizes an image on a pool shared by the whole process, with a thread for each core. */
export function thumbnail(input: ImageInput, options?: ThumbnailOptions): Promise<Uint8Array>;
/** A separate pool, to choose the number of threads (by default one for each core) or to stop them. */
export function createPool(options?: PoolOptions): Pool;
export interface PoolOptions extends LoadOptions {
  /** How many images to resize at once. Defaults to one for each core. */
  threads?: number;
  /** How many images can wait. Defaults to Infinity. 0 accepts only what can start now. */
  maxQueuedImages?: number;
  /** Total size of the waiting images' buffers. A `path` counts as nothing, as it is read when its turn comes. Defaults to Infinity. */
  maxQueuedBytes?: number;
  /** A thread whose engine takes more than this after an image starts again with fresh memory. Defaults to 160 MiB. */
  maxRetainedBytes?: number;
}
