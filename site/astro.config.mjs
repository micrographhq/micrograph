import { defineConfig } from 'astro/config';
import sitemap from '@astrojs/sitemap';

export default defineConfig({
  site: 'https://micrograph.dev',
  output: 'static',
  build: {
    inlineStylesheets: 'always',
  },
  integrations: [
    sitemap({
      filter: (page) => !page.endsWith('/quality/'), // hidden for now
      customPages: ['https://micrograph.dev/'],
    }),
  ],
  markdown: {
    syntaxHighlight: false,
  },
});
