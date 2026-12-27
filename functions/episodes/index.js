// functions/episodes/index.js  ->  /episodes
// The episode listing, served with a real <a href="/episodes/<slug>"> for every
// episode already in the HTML. Without this the grid is empty until the page's
// script runs, so a crawler finds no path to any episode page.
import { loadItems, listingResponse, episodeCard } from '../_lib/items.js';

export async function onRequestGet(context) {
  const { request, env } = context;
  const url = new URL(request.url);
  const { episodes } = await loadItems(env, url);
  return listingResponse(env, url, {
    asset: '/episodes.html',
    containerId: 'episodes-container',
    cards: episodes.map(episodeCard),
  });
}
