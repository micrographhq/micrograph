import type { APIRoute } from 'astro';
import { getEntry } from 'astro:content';
import { fullLinks } from '../markdown';

export const GET: APIRoute = async () => {
  const entry = await getEntry('docs', 'install');
  if (!entry) return new Response('Not found', { status: 404 });
  const body = `# ${entry.data.title}\n\n> ${entry.data.description}\n\nURL: https://micrograph.dev/docs/\n\n${fullLinks(entry.body)}\n`;
  return new Response(body, {
    headers: { 'content-type': 'text/markdown; charset=utf-8' },
  });
};
