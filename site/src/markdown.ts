/** Full links for Markdown read on its own. Those to other docs pages lead to their Markdown. */
export const fullLinks = (body = '') => body.trim()
  .replace(/<div class="decode-slot"><\/div>\n*/g, '')
  .replace(/\]\(\/([^)#]*)/g, (_, path) => {
    const page = path.match(/^docs(?:\/([\w-]+))?\/?$/);
    return `](https://micrograph.dev/${page ? `docs/${page[1] ?? 'install'}.md` : path}`;
  });
