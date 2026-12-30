# @micrograph/react

A responsive image component for React 18 and 19, by [Micrograph](https://micrograph.dev). It renders ordinary
`<picture>`, `<source>` and `<img>` elements, on the server too, and does no image work in the browser. It adds about
2 KB to a page.

```sh
npm install @micrograph/react
npm install -D @micrograph/vite # to import images
```

```jsx
import { Image } from '@micrograph/react';
import hero from './hero.jpg?micrograph';

<Image src={hero} alt="Mountains" />
<Image src={article.coverImage} alt={article.title} />
<Image src={user.avatar} width={80} height={80} position="smart" alt="Avatar" />
```

A string is the name of an image in the bucket behind a Micrograph Worker, at `/img` on the same site unless you say
otherwise. An address on another site is shown as it is. For imports, add the
[Vite plugin](https://micrograph.dev/docs/vite/).

## Your own settings

Make the component once with your settings, and use it everywhere. To show blurred images, as here, also run
`npm install @micrograph/core`:

```js
// image.js
import { createImage } from '@micrograph/react';
import { decodeBlurhash } from '@micrograph/core/blurhash';

export const Image = createImage({
  endpoint: 'https://images.example.com/img',
  widths: [80, 160, 400, 800, 1200, 1600], // optional: the only ones to ask for, the same as in your Worker
  decodeBlurhash, // optional: shows the blurred image while it loads, in place of its average colour
});
```

## Props

`src`, `alt`, `width`, `height`, `sizes`, `quality`, `format`, `fit`, `position`, `placeholder`, `blurhash`, `version`,
`loading`, `priority`, `unoptimized` and `provider`, which are
[described in the docs](https://micrograph.dev/docs/responsive/#options). Anything else, such as
`className`, `onLoad` or a `ref`, goes on the `<img>`. The component has no state, so it also works as a server component.

Images load lazily. Give the main image at the top of a page `priority`.

To let images shrink with the page and keep their shape, add `img { max-width: 100%; height: auto }` to your CSS, unless
your framework already does.
