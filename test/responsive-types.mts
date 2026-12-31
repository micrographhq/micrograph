import { createMicrograph, getImageProps, micrographProvider, type StaticImage } from '@micrograph/core/responsive';
import { decodeBlurhash } from '@micrograph/core/blurhash';

declare const hero: StaticImage;
declare const cover: string | undefined;

const images = createMicrograph({ endpoint: 'https://images.example.com', widths: [400, 800], decodeBlurhash });
const { sources, img } = images.getImageProps({ src: hero, alt: 'Mountains', placeholder: '#eee' });
const element: HTMLImageElement = Object.assign(new Image(), { src: img.src, srcset: img.srcset });
const type: string | undefined = sources[0]?.type;
getImageProps({ src: cover, width: '80', height: 80, position: [0.5, 0.2] });
getImageProps({ src: 'a.jpg', provider: ({ src, width }) => `https://cdn.example/${width}/${src}` });

micrographProvider()({ src: 'a.jpg', crop: { left: 0, top: 0, width: 0.5, height: 1 }, enlarge: true, format: 'webp' });

// @ts-expect-error AVIF is not written
getImageProps({ src: 'a.jpg', format: 'avif' });
// @ts-expect-error not a place in the image
getImageProps({ src: 'a.jpg', position: 'middle' });
