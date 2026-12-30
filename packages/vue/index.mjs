import { defineComponent, h } from 'vue';
import { createMicrograph } from '@micrograph/core/responsive';

const size = [Number, String];

/** An image component with its own settings, such as where the Worker is. */
export function createImage(config) {
  const { getImageProps } = createMicrograph(config);
  return /* @__PURE__ */ defineComponent({
    name: 'Image',
    inheritAttrs: false, // they belong on the <img>, not the <picture>
    props: {
      src: [Object, String],
      alt: String,
      width: size,
      height: size,
      sizes: String,
      quality: Number,
      format: String,
      fit: String,
      position: [String, Array],
      placeholder: String,
      blurhash: String,
      version: [String, Number],
      loading: String,
      priority: Boolean,
      unoptimized: Boolean,
      provider: Function,
    },
    setup(props, { attrs }) {
      return () => {
        const { sources, img } = getImageProps(props);
        const image = h('img', { ...attrs, ...img, style: [img.style, attrs.style] });
        if (!sources.length) return image;
        // The <picture> takes no part in layout, so the image can be styled as if it were alone.
        return h('picture', { style: { display: 'contents' } }, [...sources.map(source => h('source', source)), image]);
      };
    },
  });
}

/** An imported image, or one from a Worker at '/img' on the same site. */
export const Image = /* @__PURE__ */ createImage();
