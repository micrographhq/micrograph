import type { StaticImage } from '@micrograph/core/responsive';
import { createImage, Image } from '@micrograph/react';
import { createElement, createRef } from 'react';

declare const hero: StaticImage;
const ref = createRef<HTMLImageElement>();
createElement(Image, { src: hero, alt: 'Mountains', className: 'wide', onLoad: event => event.currentTarget.naturalWidth, ref });
createElement(createImage({ endpoint: 'https://images.example.com' }), { src: 'me.jpg', width: 80, height: 80, position: 'smart', alt: '' });

// @ts-expect-error an image needs alt
createElement(Image, { src: hero });
