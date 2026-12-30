import type { StaticImage } from '@micrograph/core/responsive';
import { createImage, Image } from '@micrograph/vue';
import { h } from 'vue';

declare const hero: StaticImage;
type Props = InstanceType<typeof Image>['$props'];
const props: Props = { src: hero, alt: 'Mountains', class: 'wide', id: 'hero' };
h(Image, props);
h(createImage({ endpoint: 'https://images.example.com' }), { src: 'me.jpg', width: 80, height: 80, position: 'smart', alt: '' });

// @ts-expect-error an image needs alt
const missing: Props = { src: hero };
