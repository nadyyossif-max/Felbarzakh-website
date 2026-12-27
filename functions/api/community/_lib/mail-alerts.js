// functions/api/community/_lib/mail-alerts.js
// What happens when a code email does not go out.
//
// Three things, in order of reliability:
//   1. a row in mail_failures, which the admin panel shows (always written),
//   2. an in-app bell notification for every admin (needs only the database),
//   3. an email to the owner (best effort: if mail is broken, this one is too,
//      which is exactly why it is not the only channel).
// Nothing here throws: a failure while reporting a failure must not break the
// request that called it.

import { recordMailFailure } from './recovery.js';
import { sendMail } from './mail.js';

// The row the admin panel reads. A plain INSERT in its own try/catch, so a
// broken helper can never be the reason a failure goes unrecorded. The host is
// appended because the same site is served from production and from preview
// deployments, and which one a member hit decides which relay they used.
export async function recordMailFailureRow(db, { userId, username, email, kind, mail, host }) {
  const provider = (mail && mail.provider) || null;
  const attempts = (mail && mail.attempts) || 0;
  let error = String((mail && (mail.error || mail.reason)) || 'unknown');
  if (host) error += ' [host ' + host + ']';
  try {
    await db.prepare(
      'INSERT INTO mail_failures (user_id, username, email, kind, provider, attempts, error) VALUES (?, ?, ?, ?, ?, ?, ?)'
    ).bind(userId || null, username || null, String(email || ''), kind || 'verify', provider, attempts, error.slice(0, 500)).run();
  } catch (e) {
    console.error('could not record mail failure', e && e.message);
  }
}

export async function reportMailFailure(env, db, { userId, username, email, kind, result }) {
  const provider = (result && result.provider) || null;
  const attempts = (result && result.attempts) || 0;
  const error = (result && (result.error || result.reason)) || 'unknown';

  try {
    await recordMailFailure(db, { userId, username, email, kind, provider, attempts, error });
  } catch (e) {
    console.error('could not record mail failure', e && e.message);
  }

  return notifyMailFailure(env, db, { userId, username, email, kind, result });
}

/* Everything except the row itself. A caller that must not depend on this
   module's helpers can write the row itself and use this for the bell, the
   Telegram ping and the owner's copy. Never throws. */
export async function notifyMailFailure(env, db, { userId, username, email, kind, result }) {
  const provider = (result && result.provider) || null;
  const attempts = (result && result.attempts) || 0;
  const error = (result && (result.error || result.reason)) || 'unknown';

  const stamp = new Date().toISOString();
  const message = `فشل إرسال كود ${kind === 'verify' ? 'تأكيد' : 'استعادة'} لـ ${email} — ${provider || 'بدون مزود'} — ${error}`;

  try {
    const admins = await db.prepare('SELECT id FROM users WHERE is_admin = 1').all();
    for (const a of admins.results || []) {
      await db.prepare(
        'INSERT INTO notifications (user_id, type, message, link) VALUES (?, ?, ?, ?)'
      ).bind(a.id, 'badge', message, '/majlis-admin').run();
    }
  } catch (e) {
    console.error('mail failure bell failed', e && e.message);
  }

  if (env.TELEGRAM_BOT_TOKEN && env.TELEGRAM_CHAT_ID) {
    try {
      await fetch(`https://api.telegram.org/bot${env.TELEGRAM_BOT_TOKEN}/sendMessage`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ chat_id: env.TELEGRAM_CHAT_ID, text: `📭 ${message}` }),
      });
    } catch (e) { /* best effort */ }
  }

  // The owner's own copy, so it reaches him even if he never opens the panel.
  try {
    await sendMail(env, {
      to: 'nadyyossif@gmail.com',
      subject: 'فشل إرسال كود من مجلس البرزخ',
      text: [
        `العضو: ${username || '(بدون اسم)'} (id ${userId || '?'})`,
        `البريد: ${email}`,
        `النوع: ${kind}`,
        `المزود: ${provider || 'غير مهيأ'}`,
        `المحاولات: ${attempts}`,
        `الخطأ: ${error}`,
        `الوقت: ${stamp}`,
        '',
        'التفاصيل في لوحة الإدارة: /majlis-admin',
      ].join('\n'),
    });
  } catch (e) {
    console.error('owner mail notice failed', e && e.message);
  }
}
