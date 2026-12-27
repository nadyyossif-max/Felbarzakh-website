// functions/api/community/password/forgot.js
// POST { email } -> mails a reset link when mail is configured.
//
// The answer is identical whether or not the address has an account, and the
// lookup runs either way, so neither the body nor the timing can be used to
// discover who is registered.
//
// With no mail provider configured nothing is sent and the answer tells the
// member to ask the admin, who hands over a one-time link from the panel.
import { ensureRecoverySchema, issueToken, RESET_TTL_MINUTES } from '../_lib/recovery.js';
import { mailConfigured, sendMail } from '../_lib/mail.js';
import { resetLinkEmail } from '../_lib/emails.js';

const ADMIN_MESSAGE =
  'إرسال الإيميلات لسه مش متظبط في الموقع، فمقدرناش نبعتلك لينك دلوقتي. ' +
  'كلّم إدارة المجلس وهيبعتولك لينك إعادة تعيين بنفسهم. اللينك صالح ٦٠ دقيقة وباستخدام واحد، ' +
  'وبعد ما تحط كلمة مرور جديدة كل الأجهزة اللي داخلة بحسابك هتخرج.';

const MAIL_MESSAGE =
  'لو الإيميل ده مسجل عندنا، هيوصلك عليه لينك لإعادة تعيين كلمة المرور خلال دقيقة. ' +
  'اللينك صالح ٦٠ دقيقة وباستخدام واحد بس. لو مش لاقيه، بص في الـ Spam أو كلّم إدارة المجلس.';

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
  const canMail = !!mailConfigured(env);

  if (email && db) {
    const send = (async () => {
      try {
        await ensureRecoverySchema(db);
        const user = await db.prepare('SELECT id, username, email FROM users WHERE email = ?').bind(email).first();
        if (!user) return;
        if (!canMail) return;

        const { token } = await issueToken(db, user.id, 'reset', RESET_TTL_MINUTES);
        const siteUrl = new URL(request.url).origin;
        const url = `${siteUrl}/reset?token=${encodeURIComponent(token)}`;
        const message = resetLinkEmail({ username: user.username, url, siteUrl });
        await sendMail(env, { to: user.email, ...message });
      } catch (e) {
        /* never let this endpoint answer differently because something broke */
        console.error('forgot password failed', e && e.message);
      }
    })();
    if (context.waitUntil) context.waitUntil(send); else await send;
  }

  return json({ ok: true, message: canMail ? MAIL_MESSAGE : ADMIN_MESSAGE, mail: canMail });
}

function json(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' },
  });
}
