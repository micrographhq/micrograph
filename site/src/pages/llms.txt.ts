import type { APIRoute } from 'astro';
import { getCollection } from 'astro:content';

const SITE = 'https://micrograph.dev';
const GROUPS = ['Start', 'Integrations', 'Internals'] as const;

export const GET: APIRoute = async () => {
  const docs = (await getCollection('docs')).sort((a, b) => a.data.order - b.data.order);

  const sections = GROUPS.map((group) => {
    const items = docs
      .filter((d) => d.data.group === group)
      .map((d) => `- [${d.data.title}](${SITE}/docs/${d.id}.md): ${d.data.description}`)
      .join('\n');
    return `## ${group}\n\n${items}`;
  }).join('\n\n');

  const body = `# Micrograph

> Fast, low-memory JPEG, WebP and PNG thumbnails from JPEG, WebP, PNG and GIF images, written in Blood and compiled to native code and to one zero-import WebAssembly file. Native runs on Linux; WebAssembly runs in Node, browsers, Cloudflare Workers, React, Vue and Vite.

- Website: ${SITE}
- Source code: https://github.com/micrographhq/micrograph
- Benchmarks: ${SITE}/compare/ (50 images, 6-24 MP, to 2048 px JPEG at matched SSIMULACRA2 quality, 4-core Intel Xeon Linux: Micrograph native 82.0 ms / 8.3 MiB / 390.7 KB file, Micrograph Wasm 103.6 ms / 23.1 MiB / 390.7 KB, Sharp 150.3 ms / 58.0 MiB / 444.7 KB, Sharp + mozjpeg 416.0 ms / 58.9 MiB / 386.6 KB, wasm-vips 302.1 ms / 148.4 MiB / 454.1 KB, jSquash 1155.0 ms / 364.5 MiB / 418.0 KB. Corpus: ${SITE}/benchmark-corpus.json)
- Full documentation in one file: ${SITE}/llms-full.txt

## Packages

- \`@micrograph/core\`: The WebAssembly engine (\`load\`), and a pool of threads for Node (\`@micrograph/core/node\`). Also, without loading the engine: responsive image attributes for any framework, ~2 KB (\`@micrograph/core/responsive\`), a 0.6 KB BlurHash decoder (\`@micrograph/core/blurhash\`) and signed image addresses for servers (\`@micrograph/core/sign\`).
- \`@micrograph/core/heic\`: Turns 8-bit HEIC images into JPEGs in browsers (\`heicToJpeg(bytes, engine)\`), with the device's own HEVC decoder through WebCodecs. Safari, and Chrome and Edge on most devices. Not for Firefox, Node or Workers.
- \`@micrograph/core/raw\`: Opens camera RAW files (DNG, CR2, ARW and others) for the engine, from the JPEG that the camera stored in them. Node, browsers and Workers.
- \`@micrograph/vite\`: Build-time responsive WebP/JPEG/PNG + BlurHash plugin for Vite 6, 7 and 8 (\`?micrograph\` imports).
- \`@micrograph/react\`: Zero-Wasm ~2 KB responsive \`<Image>\` component for React 18 and 19 (server component compatible).
- \`@micrograph/vue\`: Zero-Wasm ~2 KB responsive \`<Image>\` component for Vue 3 (SSR compatible).
- \`@micrograph/cloudflare\`: On-demand R2 and S3-compatible image resizer Worker with edge caching, \`format=auto\`, width clamping, rate limiting, and signed URLs.
- \`@micrograph/server-node\`: Image server for Node 24+ (\`npx @micrograph/server-node --root images --public\`, or \`createImageServer()\` in an app). Resizes from a folder, S3 or R2 by the same addresses as the Worker, with signed URLs and a disk cache. Native engine on Linux x64 and ARM64 with glibc, WebAssembly elsewhere.
- \`@micrograph/moderation\` (Alpha): Local detection of nudity and sexual content in images using WebAssembly and a 2 MB model. Works well as a first pass, but needs more testing; the API, model and scores can change in any version, and explicit content recall is unknown.

${sections}
`;

  return new Response(body, {
    headers: { 'content-type': 'text/plain; charset=utf-8' },
  });
};
