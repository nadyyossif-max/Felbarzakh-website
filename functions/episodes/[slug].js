// functions/episodes/[slug].js  ->  /episodes/<slug>
// One real page per episode, with VideoObject structured data, rendered from
// content/episodes.json.
import { loadItems, loadTemplate, episodePage, htmlResponse } from '../_lib/items.js';

export async function onRequestGet(context) {
  const { request, env } = context;
  const url = new URL(request.url);
  const slug = decodeURIComponent(url.pathname.split('/').filter(Boolean).pop() || '');

  const { episodes } = await loadItems(env, url);
  const item = episodes.find((e) => e.slug === slug);
  if (!item) return context.next();

  const tpl = await loadTemplate(env, url);
  return htmlResponse(episodePage(tpl, item));
}
