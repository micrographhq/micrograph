import type { StaticImage } from '@micrograph/core/responsive';
import micrograph from '@micrograph/vite';
import { defineConfig } from 'vite';
import hero from './hero.jpg?micrograph';
import avatar from './me.jpg?aspect=1:1&position=smart&micrograph';

defineConfig({ plugins: [micrograph(), micrograph({ widths: [400], formats: ['webp', 'png'], placeholder: 'none' })] });
export const images: StaticImage[] = [hero, avatar];

// @ts-expect-error AVIF is not written
micrograph({ formats: ['avif'] });
