// functions/api/community/password/forgot.js
// POST { email } -> mails a 6-digit code that resets the password.
//
// The answer is identical whether or not the address has an account, and the
// lookup runs either way, so neither the body nor the timing can be used to
// discover who is registered. The member is never told to contact anyone: they
// type their address, they get a code, they use it.
import { ensureRecoverySchema, issueCode, CODE_TTL_MINUTES } from '../_lib/recovery.js';
import { mailConfigured, sendMail } from '../_lib/mail.js';
import { resetCodeEmail } from '../_lib/emails.js';

const MESSAGE =
  'لو الإيميل ده مسجل عندنا، بعتنالك كود 6 أرقام على بريدك. ' +
  'حطه تحت مع كلمة المرور الجديدة. الكود صالح ربع ساعة، ولو مش لاقيه بص في الـ Spam.';

export async function onRequestPost(context) {
  const { request, env } = context;
  const db = env.DB;

  let body = {};
  try {
    body = await request.json();
  } catch {
    /* an empty body is answered the same way: nothing here reveals anything */
  }
  const email = String(body.email || '').trim().toLowerCase();

  if (email && db) {
    const send = (async () => {
      try {
        await ensureRecoverySchema(db);
        const user = await db.prepare('SELECT id, username, email FROM users WHERE email = ?').bind(email).first();
        if (!user) return;
        if (!mailConfigured(env)) {
          console.error('password reset code not sent: no mail provider configured');
          return;
        }
        const { code } = await issueCode(db, user.id, 'reset', CODE_TTL_MINUTES);
        const siteUrl = new URL(request.url).origin;
        const message = resetCodeEmail({ username: user.username, code, siteUrl });
        await sendMail(env, { to: user.email, ...message });
      } catch (e) {
        /* never let this endpoint answer differently because something broke */
        console.error('forgot password failed', e && e.message);
      }
    })();
    if (context.waitUntil) context.waitUntil(send); else await send;
  }

  return json({ ok: true, message: MESSAGE });
}

function json(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' },
  });
}
