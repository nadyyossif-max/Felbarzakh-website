// functions/articles/index.js  ->  /articles
// The article listing, served with a real <a href="/articles/<slug>"> for every
// article already in the HTML, for the same reason as the episode listing.
import { loadItems, listingResponse, articleCard } from '../_lib/items.js';

export async function onRequestGet(context) {
  const { request, env } = context;
  const url = new URL(request.url);
  const { articles } = await loadItems(env, url);
  return listingResponse(env, url, {
    asset: '/articles.html',
    containerId: 'articles-container',
    cards: articles.map(articleCard),
  });
}
