import { createReadStream, statSync } from 'node:fs';
import { extname, join, normalize, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'astro/config';
import sitemap from '@astrojs/sitemap';

// The site's fonts, favicon, example images and scripts live in worker/public, which the Worker serves.
// In dev, fall back to that directory for files the Astro public folder does not have.
function workerAssets() {
  const root = fileURLToPath(new URL('../worker/public/', import.meta.url));
  const prefix = root.endsWith(sep) ? root : root + sep;
  const types = {
    '.css': 'text/css; charset=utf-8',
    '.gif': 'image/gif',
    '.jpeg': 'image/jpeg',
    '.jpg': 'image/jpeg',
    '.js': 'text/javascript; charset=utf-8',
    '.json': 'application/json; charset=utf-8',
    '.png': 'image/png',
    '.svg': 'image/svg+xml',
    '.txt': 'text/plain; charset=utf-8',
    '.wasm': 'application/wasm',
    '.webp': 'image/webp',
    '.woff2': 'font/woff2',
  };
  return {
    name: 'worker-public-assets',
    apply: 'serve',
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        if (req.method !== 'GET' && req.method !== 'HEAD') return next();
        let pathname;
        try {
          pathname = decodeURIComponent(new URL(req.url, 'http://localhost').pathname);
        } catch {
          return next();
        }
        const file = normalize(join(root, pathname));
        if (!file.startsWith(prefix)) return next();
        let stat;
        try {
          stat = statSync(file);
        } catch {
          return next();
        }
        if (!stat.isFile()) return next();
        res.setHeader('Content-Type', types[extname(file).toLowerCase()] ?? 'application/octet-stream');
        res.setHeader('Content-Length', stat.size);
        if (req.method === 'HEAD') return res.end();
        createReadStream(file).pipe(res);
      });
    },
  };
}

export default defineConfig({
  site: 'https://micrograph.dev',
  output: 'static',
  compressHTML: true, // Astro 7's default also drops the spaces between links and labels
  build: {
    inlineStylesheets: 'always',
  },
  vite: {
    plugins: [workerAssets()],
  },
  integrations: [
    sitemap({
      filter: (page) => !/\/(quality|alphabet)\/$/.test(page), // hidden for now
      customPages: ['https://micrograph.dev/'],
    }),
  ],
  markdown: {
    syntaxHighlight: false,
  },
});
