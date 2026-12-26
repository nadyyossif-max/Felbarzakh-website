// functions/articles/[slug].js  ->  /articles/<slug>
// One real page per article: its own title, description, og:image, canonical
// and Article structured data, rendered from content/articles.json.
import { loadItems, loadTemplate, articlePage, htmlResponse, notFoundPage } from '../_lib/items.js';

export async function onRequestGet(context) {
  const { request, env } = context;
  const url = new URL(request.url);
  const slug = decodeURIComponent(url.pathname.split('/').filter(Boolean).pop() || '');

  const { articles } = await loadItems(env, url);
  const item = articles.find((a) => a.slug === slug);
  const tpl = await loadTemplate(env, url);
  if (!item) return htmlResponse(notFoundPage(tpl), 404);
  return htmlResponse(articlePage(tpl, item));
}
