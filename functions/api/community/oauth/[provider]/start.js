// functions/api/community/oauth/[provider]/start.js
// Sends the browser to Google or Facebook to prove who they are. The state
// value lives in a short-lived cookie so a callback that does not belong to
// this browser is refused.
import { providerConfig, redirectUri, newState, stateCookie } from '../../_lib/oauth.js';

export async function onRequestGet(context) {
  const { request, env, params } = context;
  const provider = String(params.provider || '');
  const cfg = await providerConfig(env, provider);
  const origin = new URL(request.url).origin;
  if (!cfg) {
    return Response.redirect(`${origin}/majlis?oauth=not-configured`, 302);
  }
  const state = newState();
  const target = new URL(cfg.authorize);
  target.searchParams.set('client_id', cfg.id);
  target.searchParams.set('redirect_uri', redirectUri(request, provider));
  target.searchParams.set('response_type', 'code');
  target.searchParams.set('scope', cfg.scope);
  target.searchParams.set('state', state);
  for (const [k, v] of Object.entries(cfg.extra || {})) target.searchParams.set(k, v);

  const headers = new Headers();
  headers.set('Location', target.toString());
  headers.append('Set-Cookie', stateCookie(state));
  headers.set('Cache-Control', 'no-store');
  return new Response(null, { status: 302, headers });
}
