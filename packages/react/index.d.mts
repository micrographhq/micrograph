import type { ImageOptions, MicrographConfig } from '@micrograph/core/responsive';
import type { ComponentPropsWithoutRef, ForwardRefExoticComponent, RefAttributes } from 'react';

type Replaced = keyof ImageOptions | 'srcSet' | 'fetchPriority' | 'decoding' | 'children';
/** The options of `getImageProps`, and any other attribute of an <img>. */
export interface ImageProps extends Omit<ImageOptions, 'alt'>, Omit<ComponentPropsWithoutRef<'img'>, Replaced> {
  /** What the image shows, or '' if it is only decoration. */
  alt: string;
}
export type ImageComponent = ForwardRefExoticComponent<ImageProps & RefAttributes<HTMLImageElement>>;

/** An image component with its own settings, such as where the Worker is. */
export function createImage(config?: MicrographConfig): ImageComponent;
/** An imported image, or one from a Worker at '/img' on the same site. */
export const Image: ImageComponent;
