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
Benchmarks: ${SITE}/compare/ (50 images, 6-24 MP, to 2048 px JPEG at matched SSIMULACRA2 quality, 4-core Intel Xeon Linux: Micrograph native 82.0 ms / 8.3 MiB / 390.7 KB file, Micrograph Wasm 103.6 ms / 23.1 MiB / 390.7 KB, Sharp 150.3 ms / 58.0 MiB / 444.7 KB, Sharp + mozjpeg 416.0 ms / 58.9 MiB / 386.6 KB, wasm-vips 302.1 ms / 148.4 MiB / 454.1 KB, jSquash 1155.0 ms / 364.5 MiB / 418.0 KB. The same images to 512 px JPEG, all at quality 80: Micrograph native 30.5 ms / 2.9 MiB peak memory growth for one image, Micrograph Wasm 39.5 ms / 17.9 MiB, Sharp 66.0 ms / 27.6 MiB, Sharp + mozjpeg 87.2 ms / 27.6 MiB, wasm-vips 120.4 ms / 134.8 MiB, jSquash 493.2 ms / 229.7 MiB. At matched quality across all 50 images at 512 px, Micrograph native and Wasm averaged 34.2 KB, Sharp 39.1 KB. Corpus: ${SITE}/benchmark-corpus.json).`;

  return new Response([header, ...chunks].join('\n\n---\n\n') + '\n', {
    headers: { 'content-type': 'text/plain; charset=utf-8' },
  });
};
