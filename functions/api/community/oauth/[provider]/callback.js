// functions/api/community/oauth/[provider]/callback.js
// Comes back from Google or Facebook with a code. The code is exchanged for a
// token, the provider's own profile endpoint is asked for the address it has
// already confirmed, and that address is what decides which member this is.
import { providerConfig, redirectUri, readStateCookie, clearStateCookie, signInWithVerifiedEmail, startSession, failureRedirect } from '../../_lib/oauth.js';

export async function onRequestGet(context) {
  const { request, env, params } = context;
  const provider = String(params.provider || '');
  const cfg = await providerConfig(env, provider);
  const url = new URL(request.url);
  const origin = url.origin;
  if (!cfg) return failureRedirect(origin, 'not-configured');

  const code = url.searchParams.get('code');
  const state = url.searchParams.get('state');
  const expected = readStateCookie(request);
  if (!code || !state || !expected || state !== expected) {
    return failureRedirect(origin, 'state');
  }

  const tokenBody = new URLSearchParams({
    client_id: cfg.id,
    client_secret: cfg.secret,
    code,
    redirect_uri: redirectUri(request, provider),
    grant_type: 'authorization_code',
  });

  let accessToken = null;
  try {
    const res = await fetch(cfg.token, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json' },
      body: tokenBody,
    });
    const data = await res.json();
    accessToken = data && data.access_token ? data.access_token : null;
  } catch (e) {
    console.error('oauth token exchange failed', provider, e && e.message);
  }
  if (!accessToken) return failureRedirect(origin, 'token');

  let email = null;
  try {
    if (provider === 'google') {
      const res = await fetch(cfg.profile, { headers: { Authorization: `Bearer ${accessToken}` } });
      const profile = await res.json();
      // Google says plainly whether it has confirmed the address.
      if (profile && profile.email && profile.email_verified === true) email = profile.email;
    } else {
      const res = await fetch(`${cfg.profile}&access_token=${encodeURIComponent(accessToken)}`);
      const profile = await res.json();
      if (profile && profile.email) email = profile.email;
    }
  } catch (e) {
    console.error('oauth profile read failed', provider, e && e.message);
  }
  if (!email) return failureRedirect(origin, 'no-email');

  let session = null;
  try {
    const { userId } = await signInWithVerifiedEmail(env.DB, email, provider);
    session = await startSession(env.DB, userId);
  } catch (e) {
    return failureRedirect(origin, (e && e.message === 'banned') ? 'banned' : 'account');
  }

  const headers = new Headers();
  headers.set('Location', `${origin}/majlis`);
  headers.append('Set-Cookie', session);
  headers.append('Set-Cookie', clearStateCookie());
  headers.set('Cache-Control', 'no-store');
  return new Response(null, { status: 302, headers });
}
