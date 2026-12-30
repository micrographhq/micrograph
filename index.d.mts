export type OutputFormat = 'jpeg' | 'webp' | 'png';
export type Position = 'smart' | 'center' | 'top' | 'bottom' | 'left' | 'right'
  | 'top-left' | 'top-right' | 'bottom-left' | 'bottom-right'
  | readonly [x: number, y: number];
export interface ThumbnailOptions {
  size?: number;
  width?: number;
  height?: number;
  fit?: 'cover' | 'inside';
  /**
   * Which part a crop keeps: 'smart' to find faces, or else detail, 'center' by default, or a point to centre it on as nearly as the image's edges allow,
   * from 0 to 1 across and down the upright image.
   */
  position?: Position;
  /**
   * A part of the upright image to cut out first, from 0 to 1 across and down. The other options then work as if that
   * were the whole image. It can't go with `position: 'smart'`.
   */
  crop?: { readonly left: number; readonly top: number; readonly width: number; readonly height: number };
  dpr?: number;
  /** Enlarge an image that is smaller than the size asked for. False by default, which gives a smaller result. */
  enlarge?: boolean;
  quality?: number;
  margin?: number;
  format?: OutputFormat;
}
export interface ImageInfo {
  format: OutputFormat | 'gif';
  /** Stored dimensions, before EXIF orientation. */
  width: number;
  height: number;
  orientation: number;
  hasAlpha: boolean;
  progressive: boolean;
  fullRaster: boolean;
}
export interface BlurhashOptions { componentsX?: number; componentsY?: number }
/** One result of `variants`: an image, or a BlurHash of the whole upright image. */
export type VariantRequest = ThumbnailOptions | BlurhashRequest;
export type BlurhashRequest = BlurhashOptions & { format: 'blurhash' } & { [K in Exclude<keyof ThumbnailOptions, 'format'>]?: undefined };
/** What `variants` gives for each request: a string for a BlurHash, and bytes for an image. */
export type VariantResults<Requests extends readonly VariantRequest[]> = {
  -readonly [K in keyof Requests]: Requests[K] extends BlurhashRequest ? string
    : Requests[K] extends ThumbnailOptions ? Uint8Array : string | Uint8Array
};
export interface LoadOptions {
  /** Refuses an image expected to need more memory than this. Defaults to Infinity. */
  maxEstimatedBytes?: number;
  /** Refuses an image with more pixels than this if it has to be held whole. Defaults to Infinity. */
  maxRasterPixels?: number;
}
export interface Engine {
  thumbnail(input: Uint8Array, options?: ThumbnailOptions): Uint8Array;
  /** Several results from one image, in the order asked for. It is decoded once for as many as fit in memory. */
  variants<const Requests extends readonly VariantRequest[]>(input: Uint8Array, requests: Requests): VariantResults<Requests>;
  blurhash(input: Uint8Array, options?: BlurhashOptions): string;
  /** An image's size and type, from its headers. */
  inspect(input: Uint8Array): ImageInfo;
  /** What the engine's memory takes now, in bytes. It grows for large images and never shrinks. */
  readonly memoryBytes: number;
}
/**
 * Frees the memory of images you have finished with now, not whenever garbage is next collected. They are empty
 * afterwards. Leaves alone bytes that share a larger buffer.
 */
export function release(...images: Uint8Array[]): void;
export function load(source: BufferSource | WebAssembly.Module, options?: LoadOptions): Promise<Engine>;
