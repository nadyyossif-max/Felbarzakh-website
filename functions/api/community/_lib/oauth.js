// functions/api/community/_lib/oauth.js
// Signing in with Google or Facebook, as a second way in beside the password.
//
// The rule everywhere here: the address is the identity. A Google or Facebook
// account comes back with an email the provider has already confirmed, so it
// lands on the member who has that email - never on a second account - and a
// password that member once set stops being a way in the moment the provider
// vouches for the address. A member who has never signed in this way keeps
// their password and notices nothing.

import { randomToken, sessionCookie } from './crypto.js';
import { ensureRecoverySchema } from './recovery.js';

const SESSION_DAYS = 30;
const STATE_COOKIE = 'majlis_oauth_state';
const STATE_TTL_SECONDS = 600;

// A setting lives in the project's environment when it is set there, and in
// the app_config table otherwise. The table is what lets a value be added
// without touching every other variable on the project.
async function setting(env, key) {
  const fromEnv = String((env && env[key]) || '').trim();
  if (fromEnv) return fromEnv;
  if (!env || !env.DB) return '';
  try {
    const row = await env.DB.prepare('SELECT value FROM app_config WHERE key = ?').bind(key).first();
    return row && row.value ? String(row.value).trim() : '';
  } catch (e) {
    return '';
  }
}

export async function providerConfig(env, provider) {
  if (provider === 'google') {
    const id = await setting(env, 'GOOGLE_CLIENT_ID');
    const secret = await setting(env, 'GOOGLE_CLIENT_SECRET');
    if (!id || !secret) return null;
    return {
      id,
      secret,
      authorize: 'https://accounts.google.com/o/oauth2/v2/auth',
      scope: 'openid email profile',
      token: 'https://oauth2.googleapis.com/token',
      profile: 'https://openidconnect.googleapis.com/v1/userinfo',
      extra: { access_type: 'online', prompt: 'select_account' },
    };
  }
  if (provider === 'facebook') {
    const id = await setting(env, 'FACEBOOK_APP_ID');
    const secret = await setting(env, 'FACEBOOK_APP_SECRET');
    if (!id || !secret) return null;
    return {
      id,
      secret,
      authorize: 'https://www.facebook.com/v19.0/dialog/oauth',
      scope: 'email',
      token: 'https://graph.facebook.com/v19.0/oauth/access_token',
      profile: 'https://graph.facebook.com/me?fields=id,name,email',
      extra: {},
    };
  }
  return null;
}

export function redirectUri(request, provider) {
  const url = new URL(request.url);
  return `${url.origin}/api/community/oauth/${provider}/callback`;
}

export function stateCookie(state) {
  return `${STATE_COOKIE}=${state}; Path=/api/community/oauth; HttpOnly; Secure; SameSite=Lax; Max-Age=${STATE_TTL_SECONDS}`;
}

export function clearStateCookie() {
  return `${STATE_COOKIE}=; Path=/api/community/oauth; HttpOnly; Secure; SameSite=Lax; Max-Age=0`;
}

export function readStateCookie(request) {
  const cookie = request.headers.get('Cookie') || '';
  const match = cookie.match(new RegExp(STATE_COOKIE + '=([^;]+)'));
  return match ? match[1] : null;
}

export function newState() {
  return randomToken(16);
}

export function failureRedirect(origin, reason) {
  return Response.redirect(`${origin}/majlis?oauth=${encodeURIComponent(reason)}`, 302);
}

// One place that turns "a provider vouched for this address" into a session.
// Returns { userId, username } or throws with a short reason.
export async function signInWithVerifiedEmail(db, email, provider) {
  await ensureRecoverySchema(db);
  const address = String(email || '').trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(address) || address.length > 254) {
    throw new Error('no-email');
  }

  let user = await db.prepare(
    'SELECT id, username, is_banned, password_hash FROM users WHERE email = ?'
  ).bind(address).first();

  if (user) {
    if (user.is_banned) throw new Error('banned');
    // The provider has just proved the address, so the account is confirmed and
    // any password it had stops being a way in.
    await db.prepare(
      "UPDATE users SET email_verified = 1, email_verified_at = datetime('now'), password_hash = '', password_salt = '', oauth_provider = ? WHERE id = ?"
    ).bind(provider, user.id).run().catch(async () => {
      // A database without the oauth_provider column still gets the important part.
      await db.prepare(
        "UPDATE users SET email_verified = 1, email_verified_at = datetime('now'), password_hash = '', password_salt = '' WHERE id = ?"
      ).bind(user.id).run();
    });
    return { userId: user.id, username: user.username };
  }

  const username = await freeUsername(db, address);
  // No password at all: this account can only be entered through a provider.
  const result = await db.prepare(
    'INSERT INTO users (username, email, password_hash, password_salt, email_verified, email_verified_at, oauth_provider) VALUES (?, ?, ?, ?, 1, datetime(\'now\'), ?)'
  ).bind(username, address, '', '', provider).run().catch(async () => {
    const fallback = await db.prepare(
      'INSERT INTO users (username, email, password_hash, password_salt, email_verified) VALUES (?, ?, ?, ?, 1)'
    ).bind(username, address, '', '').run();
    return fallback;
  });

  return { userId: result.meta.last_row_id, username };
}

async function freeUsername(db, email) {
  const local = String(email.split('@')[0] || 'member').replace(/[^a-zA-Z0-9_\u0600-\u06FF]/g, '').slice(0, 20) || 'member';
  for (let attempt = 0; attempt < 50; attempt++) {
    const candidate = attempt === 0 ? local : `${local}${attempt + 1}`;
    if (candidate.length < 3) continue;
    const taken = await db.prepare('SELECT id FROM users WHERE username = ?').bind(candidate).first();
    if (!taken) return candidate;
  }
  return `member${Date.now().toString(36).slice(-6)}`;
}

export async function startSession(db, userId) {
  const token = randomToken();
  const expiresAt = new Date(Date.now() + SESSION_DAYS * 86400 * 1000).toISOString();
  await db.prepare('INSERT INTO sessions (token, user_id, expires_at) VALUES (?, ?, ?)').bind(token, userId, expiresAt).run();
  return sessionCookie(token, SESSION_DAYS * 86400);
}
