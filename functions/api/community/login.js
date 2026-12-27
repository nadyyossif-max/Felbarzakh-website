// functions/api/community/login.js
// POST { email, password } -> verifies credentials, creates a session, sets cookie.
import { verifyPassword, randomToken, sessionCookie, needsRehash, upgradePasswordHash } from './_lib/crypto.js';
import { verifyTurnstile } from './_lib/turnstile.js';
import { tooMany, note, clearBucket } from './_lib/limits.js';

const SESSION_DAYS = 30;

// A wrong password is counted per address and per address+IP, and a burst of
// them is answered with a wait. Counting the pair rather than the address alone
// means nobody can lock a member out of his own account from somewhere else,
// and the answer is the same whether or not the address has an account.
const FAIL_LIMIT_PER_PAIR = 8;
const FAIL_LIMIT_PER_IP = 30;
const FAIL_WINDOW_SECONDS = 900;

export async function onRequestPost(context) {
  const { request, env } = context;
  const db = env.DB;

  let body;
  try {
    body = await request.json();
  } catch {
    return json({ error: 'بيانات غير صالحة.' }, 400);
  }

  const turnstileToken = body.turnstile_token;
  const remoteIp = request.headers.get('CF-Connecting-IP');
  const humanVerified = await verifyTurnstile(turnstileToken, env.TURNSTILE_SECRET_KEY, remoteIp);
  if (!humanVerified) {
    return json({ error: 'تحقق الحماية من البوتات فشل، حاول تاني.' }, 403);
  }

  const email = (body.email || '').trim().toLowerCase();
  const password = body.password || '';

  if (!email || !password) {
    return json({ error: 'البريد الإلكتروني وكلمة المرور مطلوبين.' }, 400);
  }

  const ip = remoteIp || 'unknown';
  const pairBucket = `login:pair:${email}|${ip}`;
  const ipBucket = `login:ip:${ip}`;

  const pairFull = await tooMany(db, pairBucket, FAIL_LIMIT_PER_PAIR, FAIL_WINDOW_SECONDS);
  const ipFull = await tooMany(db, ipBucket, FAIL_LIMIT_PER_IP, FAIL_WINDOW_SECONDS);
  if (pairFull || ipFull) {
    return json({ error: 'محاولات دخول كتير من هنا. استنى ربع ساعة وجرب تاني.' }, 429);
  }

  const user = await db.prepare(
    'SELECT id, username, password_hash, password_salt, avatar_url, bio, email, email_verified, is_admin, is_banned FROM users WHERE email = ?'
  ).bind(email).first();

  if (!user) {
    await note(db, pairBucket);
    await note(db, ipBucket);
    return json({ error: 'البريد الإلكتروني أو كلمة المرور غير صحيحة.' }, 401);
  }

  const valid = await verifyPassword(password, user.password_salt, user.password_hash);
  if (!valid) {
    await note(db, pairBucket);
    await note(db, ipBucket);
    return json({ error: 'البريد الإلكتروني أو كلمة المرور غير صحيحة.' }, 401);
  }

  if (user.is_banned) {
    return json({ error: 'هذا الحساب محظور.' }, 403);
  }

  // A good password clears the count for this address from this place.
  await clearBucket(db, pairBucket);

  // A hash written at the old cost is rewritten at today's cost, here, while the
  // password is in hand. Failing to do it must not fail the login.
  if (needsRehash(user.password_hash)) {
    try {
      const upgraded = await upgradePasswordHash(password, user.password_salt);
      await db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').bind(upgraded, user.id).run();
    } catch (e) {
      console.error('password rehash failed', e && e.message);
    }
  }

  const token = randomToken();
  const expiresAt = new Date(Date.now() + SESSION_DAYS * 86400 * 1000).toISOString();
  await db.prepare(
    'INSERT INTO sessions (token, user_id, expires_at) VALUES (?, ?, ?)'
  ).bind(token, user.id, expiresAt).run();

  return json(
    {
      user: {
        id: user.id,
        username: user.username,
        avatar_url: user.avatar_url,
        bio: user.bio,
        email: user.email,
        email_verified: user.email_verified ? 1 : 0,
        is_admin: !!user.is_admin,
      },
    },
    200,
    { 'Set-Cookie': sessionCookie(token, SESSION_DAYS * 86400) }
  );
}

function json(data, status = 200, extraHeaders = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', ...extraHeaders },
  });
}
