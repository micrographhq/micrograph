import type { APIRoute } from 'astro';
import { getCollection } from 'astro:content';
import { fullLinks } from '../markdown';

const SITE = 'https://micrograph.dev';

export const GET: APIRoute = async () => {
  const docs = (await getCollection('docs')).sort((a, b) => a.data.order - b.data.order);

  const chunks = docs.map((entry) => {
    const url = entry.id === 'install' ? `${SITE}/docs/` : `${SITE}/docs/${entry.id}/`;
    return `# ${entry.data.title}\n\nURL: ${url}\nSummary: ${entry.data.description}\n\n${fullLinks(entry.body)}`;
  });

  const header = `# Micrograph: Complete Documentation

> Fast, low-memory JPEG, WebP and PNG thumbnails from JPEG, WebP, PNG and GIF images, written in Blood and compiled to native code and to one zero-import WebAssembly file. Native runs on Linux; WebAssembly runs in Node, browsers, Cloudflare Workers, React, Vue and Vite.

Website: ${SITE}
Source code: https://github.com/micrographhq/micrograph
Benchmarks: ${SITE}/compare/ (50 images, 6-24 MP, to 2048 px JPEG at matched SSIMULACRA2 quality, 4-core Intel Xeon Linux: Micrograph native 86.1 ms / 7.6 MiB / 390.7 KB file, Micrograph Wasm 119.6 ms / 37.8 MiB / 390.7 KB, Sharp 186.6 ms / 62.3 MiB / 444.7 KB, Sharp + mozjpeg 476.3 ms / 63.2 MiB / 386.6 KB, wasm-vips 321.5 ms / 138.3 MiB / 454.1 KB, jSquash 1336.0 ms / 362.6 MiB / 418.0 KB. The same images to 512 px JPEG, all at quality 80: Micrograph native 31.7 ms / 2.3 MiB peak memory growth for one image, Micrograph Wasm 39.2 ms / 28.8 MiB, Sharp 73.5 ms / 31.8 MiB, Sharp + mozjpeg 96.1 ms / 31.7 MiB, wasm-vips 125.4 ms / 126.7 MiB, jSquash 540.7 ms / 226.6 MiB. At matched quality across all 50 images at 512 px, Micrograph native and Wasm averaged 34.2 KB, Sharp 39.1 KB. Corpus: ${SITE}/benchmark-corpus.json).`;

  return new Response([header, ...chunks].join('\n\n---\n\n') + '\n', {
    headers: { 'content-type': 'text/plain; charset=utf-8' },
  });
};
