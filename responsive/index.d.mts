import type { OutputFormat, Position, ThumbnailOptions } from '../index.mjs';

export type { OutputFormat, Position };

/** An image prepared at build time, such as an import through the Vite plugin. */
export interface StaticImage {
  /** The largest copy in the first format. */
  src: string;
  width: number;
  height: number;
  /** Copies by format, best format first, each from narrow to wide. */
  sources: { [format in OutputFormat]?: readonly { src: string; width: number }[] };
  blurhash?: string;
}

/** One size and format of a dynamic image. Sizes are in device pixels. */
export interface ImageRequest {
  src: string;
  width?: number;
  height?: number;
  fit?: 'cover' | 'inside';
  position?: Position;
  /** A part to cut out first, from 0 to 1 across and down. Components don't ask for one. */
  crop?: ThumbnailOptions['crop'];
  /** Lets a small image or part grow to the size asked for. Components don't ask for it. */
  enlarge?: boolean;
  /** Left out for PNG, which has none. */
  quality?: number;
  /** 'auto' if the service should follow the browser. */
  format: OutputFormat | 'auto';
  version?: string | number;
}
/** Gives the address of one size of an image, or null to leave that image as it is. */
export type ImageProvider = (request: ImageRequest) => string | null;

export interface MicrographConfig {
  /** Where the Worker serves images, with its path. Default '/img', on the same site. */
  endpoint?: string;
  /** Another service in place of the Worker at `endpoint`. */
  provider?: ImageProvider;
  /**
   * The only widths to ask for, in device pixels, as in the Worker's own `widths`: give both the same list. Others are rounded
   * up to the next one. By default an image with a `width` gets that and twice it, and others get 400, 800, 1200 and 1600.
   */
  widths?: readonly number[];
  /** 1 to 100. Default 80. */
  quality?: number;
  /**
   * Formats offered for dynamic images, best first. The last is for browsers that read none of the others. Default WebP, then JPEG.
   * ['auto'], on its own, leaves the choice to the Worker, for a plain <img>.
   */
  formats?: readonly (OutputFormat | 'auto')[];
  /** Longest side to ask for, in device pixels. Default 2000, the Worker's own limit. */
  maxEdge?: number;
  /** `decodeBlurhash` from '@micrograph/core/blurhash'. Without it, a BlurHash shows as its average colour. */
  decodeBlurhash?: (blurhash: string) => string | null;
}

export interface ImageOptions {
  /** An imported image, or the name of one that the provider serves. Addresses on other sites are left as they are. */
  src: StaticImage | string | null | undefined;
  /** What the image shows, or '' if it is only decoration. */
  alt?: string;
  /** CSS pixels. With both width and height, the image is cropped to that shape unless `fit` is 'inside'. */
  width?: number | string;
  height?: number | string;
  /** How wide the image is shown, as in the HTML attribute. Default the given width, or the whole window. */
  sizes?: string;
  /** For dynamic images. The Vite plugin sets it for static ones. */
  quality?: number;
  /** 'auto' (the default) offers every configured format. */
  format?: 'auto' | OutputFormat;
  fit?: 'cover' | 'inside';
  /** The part a crop keeps. 'smart' needs a dynamic image, and is the centre for others. */
  position?: Position;
  /** 'blurhash' (the default) if the image has one, a CSS colour, or 'none'. */
  placeholder?: 'blurhash' | 'none' | (string & {});
  /** For a dynamic image, its stored BlurHash. */
  blurhash?: string;
  /** For a dynamic image, anything that changes when it does, such as its time of upload. The new image then shows at once. */
  version?: string | number;
  /** Default 'lazy', or 'eager' with `priority`. */
  loading?: 'lazy' | 'eager';
  /** For the main image at the top of a page. */
  priority?: boolean;
  /** Use `src` as it is. */
  unoptimized?: boolean;
  provider?: ImageProvider;
}

/** HTML attributes, by their HTML names. */
export interface SourceAttributes {
  type: string;
  srcset: string;
  sizes?: string;
}
export interface ImageAttributes {
  src?: string;
  srcset?: string;
  sizes?: string;
  alt?: string;
  width?: number;
  height?: number;
  loading: 'lazy' | 'eager';
  decoding: 'async';
  fetchpriority?: 'high';
  /** By CSSOM names, such as `objectFit`. Can be empty. */
  style: Record<string, string>;
}
export interface ImageProps {
  /** For <source> elements, in order. Empty when an <img> is enough. */
  sources: SourceAttributes[];
  img: ImageAttributes;
}

export interface Micrograph {
  getImageProps(options: ImageOptions): ImageProps;
}
export function createMicrograph(config?: MicrographConfig): Micrograph;
/** `createMicrograph().getImageProps`, for a Worker at '/img' on the same site. */
export function getImageProps(options: ImageOptions): ImageProps;
/** The default provider: addresses for `resizer()` from @micrograph/cloudflare. */
export function micrographProvider(options?: { endpoint?: string }): ImageProvider;
