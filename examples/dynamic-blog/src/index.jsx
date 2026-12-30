import { resizer } from '@micrograph/cloudflare';
import { renderToStaticMarkup } from 'react-dom/server';
import { getArticle, getArticles } from './content.js';
import { Image, widths } from './image.js';

const images = resizer({ widths });

export default {
  async fetch(request, env, ctx) {
    const { pathname } = new URL(request.url);
    if (pathname.startsWith('/img/')) return images.fetch(request, env, ctx);
    if (pathname === '/') return html(<Home articles={await getArticles()} />);
    const article = await getArticle(pathname.slice(1));
    return article ? html(<Article article={article} />) : new Response('Not found', { status: 404 });
  },
};

function Home({ articles }) {
  return <Page title="A dynamic blog">
    <h1>A dynamic blog</h1>
    <ul>{articles.map(article => <li key={article.slug}>
      <Image src={article.coverImage} version={article.updatedAt} blurhash={article.blurhash}
        width={160} height={160} position="smart" alt="" />
      <a href={'/' + article.slug}>{article.title}</a>
    </li>)}</ul>
  </Page>;
}

function Article({ article }) {
  return <Page title={article.title}>
    <h1>{article.title}</h1>
    <Image src={article.coverImage} version={article.updatedAt} blurhash={article.blurhash}
      sizes="(max-width: 700px) 100vw, 700px" priority alt={article.title} />
    <p>{article.text}</p>
    <p><small>Image by {article.author}. <a href="/">All articles</a></small></p>
  </Page>;
}

function Page({ title, children }) {
  return <html lang="en">
    <head>
      <meta name="viewport" content="width=device-width" />
      <title>{title}</title>
      <style>{`
        body { max-width: 700px; margin: 0 auto; padding: 16px; font: 18px/1.5 system-ui }
        img { display: block; max-width: 100%; height: auto }
        ul { padding: 0 } li { display: flex; gap: 16px; align-items: center; margin: 16px 0 }
      `}</style>
    </head>
    <body>{children}</body>
  </html>;
}

// Static markup, so the pages send no JavaScript at all.
const html = page => new Response('<!doctype html>' + renderToStaticMarkup(page), { headers: { 'content-type': 'text/html;charset=utf-8' } });
