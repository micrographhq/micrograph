import type { APIRoute } from 'astro';
import corpus from '../../../bench/photo-corpus.json';

export const GET: APIRoute = () => new Response(JSON.stringify(corpus, null, 2) + '\n', {
  headers: { 'content-type': 'application/json; charset=utf-8' },
});
