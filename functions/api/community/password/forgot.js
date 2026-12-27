// functions/api/community/password/forgot.js
// POST { email } -> the same answer whatever the address, so this cannot be
// used to discover which emails have accounts.
//
// Phase 0 sends no mail: the answer tells the member to ask the admin, who can
// hand them a one-time link from the panel. When the provider is decided, the
// sendMail() call goes in right here and the answer stops mentioning the admin.
import { sendMail } from '../_lib/mail.js';

const MESSAGE =
  'لو نسيت كلمة المرور، كلّم إدارة المجلس وهتبعتلك لينك لإعادة التعيين. ' +
  'اللينك صالح ٦٠ دقيقة وباستخدام واحد بس، وبعد ما تحط كلمة مرور جديدة كل الأجهزة اللي داخلة بحسابك هتخرج.';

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

  // Do the same lookup whether or not the address exists, so the timing does
  // not give away which emails are registered either.
  if (email && db) {
    try {
      const user = await db.prepare('SELECT id, email FROM users WHERE email = ?').bind(email).first();
      if (user) {
        await sendMail(env, {
          to: user.email,
          subject: 'إعادة تعيين كلمة المرور | في البرزخ',
          text: MESSAGE,
        });
      }
    } catch (e) {
      /* never let this endpoint answer differently because something broke */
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
