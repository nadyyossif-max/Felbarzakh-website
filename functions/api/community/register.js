// functions/api/community/register.js
// POST { username, email, password } -> creates a user + session, sets cookie.
// Completely separate from functions/api/auth.js (Decap CMS / GitHub OAuth) —
// does not touch it, does not share any state with it.
import { hashPassword, randomToken, sessionCookie } from './_lib/crypto.js';
import { verifyTurnstileDetailed } from './_lib/turnstile.js';
import { tooMany, note } from './_lib/limits.js';
import { ensureRecoverySchema, issueCode } from './_lib/recovery.js';
import { mailConfigured, sendMail } from './_lib/mail.js';
import { notifyMailFailure, recordMailFailureRow } from './_lib/mail-alerts.js';
import { verifyCodeEmail } from './_lib/emails.js';

const USERNAME_RE = /^[a-zA-Z0-9_\u0600-\u06FF]{3,24}$/;
const SESSION_DAYS = 30;
const FALLBACK_PER_IP_PER_HOUR = 5;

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
  const check = await verifyTurnstileDetailed(turnstileToken, env.TURNSTILE_SECRET_KEY, remoteIp);

  // The check failing is not always the person's fault. When Cloudflare itself
  // could not be asked, or when the widget broke on their device (the browser
  // says so, with the code Turnstile gave it), the account is still created:
  // it starts unverified, so nothing can be written until the code sent to
  // their address is entered, and one address gets only a few tries an hour.
  // A token Cloudflare actually rejected is never waved through.
  let botCheckFallback = null;
  if (!check.ok) {
    const clientCode = String(body.turnstile_error || '').replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 40);
    const mayFallBack = check.reason === 'unreachable' || (check.reason === 'no-token' && !!clientCode);
    if (!mayFallBack) {
      return json({ error: 'تحقق الحماية من البوتات فشل، حاول تاني.' }, 403);
    }
    const ipBucket = `register:ip:${remoteIp || 'unknown'}`;
    if (await tooMany(db, ipBucket, FALLBACK_PER_IP_PER_HOUR, 3600)) {
      return json({ error: 'محاولات كتير من هنا. استنى شوية وجرب تاني.' }, 429);
    }
    botCheckFallback = { reason: check.reason, code: clientCode || (check.codes || []).join(',') || 'none', bucket: ipBucket };
    console.error('bot check fallback', check.reason, botCheckFallback.code);
  }

  const username = (body.username || '').trim();
  const email = (body.email || '').trim().toLowerCase();
  const password = body.password || '';

  if (!USERNAME_RE.test(username)) {
    return json({ error: 'اسم المستخدم لازم يكون بين 3 و24 حرف (حروف، أرقام، أو _).' }, 400);
  }
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 254) {
    return json({ error: 'البريد الإلكتروني غير صالح.' }, 400);
  }
  if (password.length < 8 || password.length > 128) {
    return json({ error: 'كلمة المرور لازم تكون 8 حروف على الأقل.' }, 400);
  }

  const existing = await db.prepare(
    'SELECT id FROM users WHERE username = ? OR email = ?'
  ).bind(username, email).first();
  if (existing) {
    return json({ error: 'اسم المستخدم أو البريد الإلكتروني مستخدم بالفعل.' }, 409);
  }

  // Counted here, not on arrival: a typo in the username must not eat the
  // few tries an hour that this path allows.
  if (botCheckFallback) await note(db, botCheckFallback.bucket);

  const { hash, salt } = await hashPassword(password);

  // With no mail provider configured there is no way for anyone to confirm an
  // address, so new accounts start verified and nothing is gated. Once mail is
  // wired, they start unverified and must enter the code before writing.
  await ensureRecoverySchema(db);
  const needsVerification = !!mailConfigured(env);

  const result = await db.prepare(
    'INSERT INTO users (username, email, password_hash, password_salt, email_verified) VALUES (?, ?, ?, ?, ?)'
  ).bind(username, email, hash, salt, needsVerification ? 0 : 1).run();

  const userId = result.meta.last_row_id;
  const token = randomToken();
  const expiresAt = new Date(Date.now() + SESSION_DAYS * 86400 * 1000).toISOString();

  await db.prepare(
    'INSERT INTO sessions (token, user_id, expires_at) VALUES (?, ?, ?)'
  ).bind(token, userId, expiresAt).run();

  // The confirmation code is sent before the response, and its outcome is
  // reported in it: a member whose code did not go out has to be told, not
  // left waiting for a message that will never arrive.
  let codeSent = false;
  if (needsVerification) {
    // Nothing between the send and its outcome: no await that can be cut off
    // without a result, and no helper whose own failure could swallow it.
    let mail;
    try {
      mail = await sendVerificationCode(env, db, userId, username, email);
    } catch (e) {
      mail = { sent: false, reason: 'exception', error: (e && e.message) || 'unknown' };
    }
    codeSent = !!(mail && mail.sent);
    if (!codeSent) {
      await recordMailFailureRow(db, { userId, username, email, kind: 'verify', mail, host: new URL(request.url).host });
      // The bell, the Telegram ping and the owner's copy must not delay or
      // cancel the response; waitUntil keeps them alive after it.
      const notify = notifyMailFailure(env, db, { userId, username, email, kind: 'verify', result: mail });
      if (context.waitUntil) context.waitUntil(notify); else await notify;
    }
  }

  // Tell the admin(s) about the new account. Never blocks or breaks registration.
  const alertPromise = alertAdmins(env, db, username, botCheckFallback);
  if (context.waitUntil) context.waitUntil(alertPromise); else await alertPromise;

  return json(
    {
      user: {
        id: userId,
        username,
        avatar_url: null,
        bio: null,
        email,
        email_verified: needsVerification ? 0 : 1,
        is_admin: false,
      },
      verification_required: needsVerification,
      code_sent: needsVerification ? codeSent : true,
      bot_check_skipped: !!botCheckFallback,
    },
    201,
    { 'Set-Cookie': sessionCookie(token, SESSION_DAYS * 86400) }
  );
}

async function sendVerificationCode(env, db, userId, username, email) {
  try {
    const { code } = await issueCode(db, userId, 'verify');
    const url = new URL(env.SITE_URL || 'https://felbarzakh-website.pages.dev');
    const message = verifyCodeEmail({ username, code, siteUrl: url.origin });
    return await sendMail(env, { to: email, ...message });
  } catch (e) {
    console.error('verification code send failed', e && e.message);
    return { sent: false, reason: 'exception', error: (e && e.message) || 'unknown' };
  }
}

// In-app bell notification for every admin + optional Telegram message
// (only sent if TELEGRAM_BOT_TOKEN and TELEGRAM_CHAT_ID are set in Cloudflare).
async function alertAdmins(env, db, username, botCheckFallback) {
  try {
    const admins = await db.prepare('SELECT id FROM users WHERE is_admin = 1').all();
    let message = `مستخدم جديد سجّل في مجلس البرزخ: ${username}`;
    if (botCheckFallback) {
      // Why the bot check did not answer, capped so a device that always fails
      // cannot flood the admin's bell. The plain new-member line still goes out.
      const alertBucket = 'register:fallback-alert';
      const capped = await tooMany(db, alertBucket, 3, 3600);
      if (!capped) {
        await note(db, alertBucket);
        message += ` — دخل من غير تحقق البوتات (${botCheckFallback.reason} / ${botCheckFallback.code})`;
      }
    }
    for (const a of admins.results || []) {
      // 'new_user' first; falls back to an already-used type in case the table restricts type values.
      for (const type of ['new_user', 'badge']) {
        try {
          await db.prepare(
            'INSERT INTO notifications (user_id, type, message, link) VALUES (?, ?, ?, ?)'
          ).bind(a.id, type, message, '/majlis-admin').run();
          break;
        } catch (e) { /* try the next type */ }
      }
    }
  } catch (e) { console.error('admin in-app alert failed', e); }

  if (env.TELEGRAM_BOT_TOKEN && env.TELEGRAM_CHAT_ID) {
    try {
      const countRow = await db.prepare('SELECT COUNT(*) AS n FROM users').first();
      await fetch(`https://api.telegram.org/bot${env.TELEGRAM_BOT_TOKEN}/sendMessage`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          chat_id: env.TELEGRAM_CHAT_ID,
          text: `👤 مستخدم جديد في مجلس البرزخ: ${username}\nإجمالي الأعضاء: ${countRow.n}`
        })
      });
    } catch (e) { console.error('telegram alert failed', e); }
  }
}

function json(data, status = 200, extraHeaders = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', ...extraHeaders },
  });
}
