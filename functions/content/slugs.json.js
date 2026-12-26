// functions/content/slugs.json.js  ->  /content/slugs.json
// title -> slug for every article and episode, so the listing pages can link
// straight to the real URLs. Built from the same content JSON as the pages.
import { loadItems, jsonResponse } from '../_lib/items.js';

export async function onRequestGet(context) {
  const { request, env } = context;
  const url = new URL(request.url);
  const { articles, episodes } = await loadItems(env, url);
  return jsonResponse({
    articles: articles.map((a) => ({ title: a.title, slug: a.slug })),
    episodes: episodes.map((e) => ({ title: e.title, slug: e.slug })),
  }, 300);
}
