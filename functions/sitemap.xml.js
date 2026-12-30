// functions/sitemap.xml.js  ->  /sitemap.xml
// Generated from the same content JSON as the pages, so every article and
// episode is in it the moment it is published.
import { loadItems, articleURL, episodeURL, SITE, SECURITY_HEADERS } from './_lib/items.js';

const STATIC_PAGES = ['/', '/episodes', '/articles', '/glossary', '/impossible-links', '/files', '/portfolio', '/majlis', '/privacy', '/terms'];

export async function onRequestGet(context) {
  const { request, env } = context;
  const url = new URL(request.url);
  const { articles, episodes } = await loadItems(env, url);

  const urls = [
    ...STATIC_PAGES.map((p) => `${SITE}${p}`),
    ...articles.map(articleURL),
    ...episodes.map(episodeURL),
  ];

  const xml = `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${urls.map((u) => `  <url><loc>${u}</loc></url>`).join('\n')}
</urlset>
`;

  return new Response(xml, {
    headers: {
      'Content-Type': 'application/xml; charset=utf-8',
      'Cache-Control': 'public, max-age=300',
      ...SECURITY_HEADERS,
    },
  });
}

// Google's sitemap fetcher can probe with HEAD; answer it exactly like GET.
export const onRequestHead = onRequestGet;
