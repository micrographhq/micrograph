import type { APIRoute, GetStaticPaths } from 'astro';
import { getCollection } from 'astro:content';
import { fullLinks } from '../../markdown';

export const getStaticPaths: GetStaticPaths = async () => {
  const entries = await getCollection('docs');
  return entries.map((entry) => ({
    params: { slug: entry.id },
    props: { entry },
  }));
};

export const GET: APIRoute = ({ props }) => {
  const { entry } = props;
  const url = entry.id === 'install'
    ? 'https://micrograph.dev/docs/'
    : `https://micrograph.dev/docs/${entry.id}/`;
  const body = `# ${entry.data.title}\n\n> ${entry.data.description}\n\nURL: ${url}\n\n${fullLinks(entry.body)}\n`;
  return new Response(body, {
    headers: { 'content-type': 'text/markdown; charset=utf-8' },
  });
};
