// functions/article.js  ->  route: /article?title=<title>  (or ?i=<index>)
// Old shared links now point at the article's own URL (/articles/<slug>), so
// they are answered with a redirect. The slug comes from the same content JSON
// the page itself is built from, so the two can never disagree.
// If nothing matches, the request falls through to the page as it always did.
import { DEFAULT_DESC, plainExcerpt, plainRequest, rewriteHead } from './_lib/preview.js';
import { loadItems } from './_lib/items.js';

export async function onRequest(context) {
  const { request, env } = context;
  if (request.method !== 'GET') return context.next();

  const url = new URL(request.url);
  const wantedTitle = url.searchParams.get('title');
  const wantedIndex = url.searchParams.get('i');
  if (!wantedTitle && wantedIndex === null) return context.next();

  try {
    const { articles } = await loadItems(env, url);
    let hit = null;
    if (wantedTitle) hit = articles.find((a) => (a.title || '').trim() === wantedTitle.trim());
    if (!hit && wantedIndex !== null) {
      const i = parseInt(wantedIndex, 10);
      if (!isNaN(i) && articles[i]) hit = articles[i];
    }
    if (hit && hit.slug) {
      // 302, not 301: if a title is ever edited the old link keeps resolving
      // instead of being cached for good against a URL that no longer exists.
      return new Response(null, {
        status: 302,
        headers: {
          Location: `/articles/${encodeURIComponent(hit.slug)}`,
          'Cache-Control': 'no-store',
        },
      });
    }
  } catch (e) {
    /* fall through to the page */
  }

  const response = await context.next(plainRequest(request));
  try {
    if (!(response.headers.get('content-type') || '').includes('text/html')) return response;

    const dataRes = await env.ASSETS.fetch(new URL('/content/articles.json', url));
    if (!dataRes.ok) return response;
    const data = await dataRes.json();
    const list = Array.isArray(data.articles) ? data.articles : [];

    let article = null;
    if (wantedTitle) article = list.find((a) => (a.title || '').trim() === wantedTitle.trim());
    if (!article && wantedIndex !== null) {
      const i = parseInt(wantedIndex, 10);
      if (!isNaN(i) && list[i]) article = list[i];
    }
    if (!article) return response;

    return rewriteHead(response, {
      title: `${article.title || 'مقال'} | في البرزخ`,
      description: plainExcerpt(article.description, 180) || DEFAULT_DESC,
      image: new URL(article.image || '/images/logo.jpg', url).href,
      url: `${url.origin}/article?title=${encodeURIComponent((article.title || '').trim())}`,
    });
  } catch (e) {
    return response;
  }
}
