// functions/api/community/password/forgot.js
// POST { email } -> mails a 6-digit code that resets the password.
//
// The answer is identical whether or not the address has an account, and the
// lookup runs either way, so neither the body nor the timing can be used to
// discover who is registered. The member is never told to contact anyone: they
// type their address, they get a code, they use it.
import { ensureRecoverySchema, issueCode, resendWaitSeconds, CODE_TTL_MINUTES } from '../_lib/recovery.js';
import { mailConfigured, sendMail } from '../_lib/mail.js';
import { resetCodeEmail } from '../_lib/emails.js';
import { verifyTurnstile } from '../_lib/turnstile.js';
import { tooMany, note } from '../_lib/limits.js';

// Anyone can type any address here and make the site send mail to it, so the
// request has to prove a person made it, and the same address cannot be asked
// about more than a few times an hour.
const PER_EMAIL_PER_HOUR = 5;
const PER_IP_PER_HOUR = 20;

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

  const remoteIp = request.headers.get('CF-Connecting-IP');
  const humanVerified = await verifyTurnstile(body.turnstile_token, env.TURNSTILE_SECRET_KEY, remoteIp);
  if (!humanVerified) {
    return json({ error: 'تحقق الحماية من البوتات فشل، حاول تاني.' }, 403);
  }

  if (email && db) {
    const emailBucket = `forgot:email:${email}`;
    const ipBucket = `forgot:ip:${remoteIp || 'unknown'}`;

    // The counters are written before the answer goes out, not after: a burst
    // of parallel requests must not slip past them while the mails are still
    // being sent.
    if (await tooMany(db, ipBucket, PER_IP_PER_HOUR, 3600)) {
      return json({ error: 'طلبات كتير من هنا. استنى شوية وجرب تاني.' }, 429);
    }
    await note(db, ipBucket);

    const emailFull = await tooMany(db, emailBucket, PER_EMAIL_PER_HOUR, 3600);
    if (!emailFull) await note(db, emailBucket);

    if (!emailFull) {
      const send = (async () => {
        try {
          await ensureRecoverySchema(db);
          const user = await db.prepare('SELECT id, username, email FROM users WHERE email = ?').bind(email).first();
          if (!user) return;
          // One code per minute per account, the same cooldown a resent
          // confirmation code already has.
          const wait = await resendWaitSeconds(db, user.id, 'reset');
          if (wait > 0) return;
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
  }

  return json({ ok: true, message: MESSAGE });
}

function json(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' },
  });
}
