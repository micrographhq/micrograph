// Stands in for a content system. A real one would answer these over HTTP or from a database, with the same fields.
const articles = [
  {
    slug: 'the-greenhouse', title: 'The greenhouse at the end of the road',
    text: 'Nobody has watered it for years, and it has never looked greener.',
    author: 'JF Martin', coverImage: 'covers/greenhouse.jpg', updatedAt: '2026-12-20', blurhash: 'L8AKEZ_20K9F%#?bV?9Y~VxuIoIU',
  },
  {
    slug: 'above-the-valley', title: 'Above the valley',
    text: 'The path is steep, and the last hour is the best one.',
    author: 'Natalya Letunova', coverImage: 'covers/lookout.jpg', updatedAt: '2026-12-22', blurhash: 'LEA0m_%LNGoLNct7ofjs0KIUs:R,',
  },
  {
    slug: 'the-last-train', title: 'The last train',
    text: 'It leaves at midnight, whether or not anyone is on it.',
    author: 'Florian Olivo', coverImage: 'covers/railway.jpg', updatedAt: '2026-12-24', blurhash: 'L98;V$xu01afksj]IAWA-;j=IAWB',
  },
];

export const getArticles = async () => articles;
export const getArticle = async slug => articles.find(article => article.slug === slug);
