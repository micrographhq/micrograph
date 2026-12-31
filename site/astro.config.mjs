import { defineConfig } from 'astro/config';
import sitemap from '@astrojs/sitemap';

export default defineConfig({
  site: 'https://micrograph.dev',
  output: 'static',
  compressHTML: true, // Astro 7's default also drops the spaces between links and labels
  build: {
    inlineStylesheets: 'always',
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
