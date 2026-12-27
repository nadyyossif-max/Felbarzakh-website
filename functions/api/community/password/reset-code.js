// functions/api/community/password/reset-code.js
// POST { email, code, password } -> sets a new password from the 6-digit code
// that was mailed to the member.
//
// A wrong code and an address with no account answer exactly the same way, so
// this cannot be used to find out who is registered. Setting the password
// deletes every session that member has.
import { hashPassword } from '../_lib/crypto.js';
import { ensureRecoverySchema, checkCode, consumeToken } from '../_lib/recovery.js';

const REFUSED = 'الكود مش صح أو انتهت صلاحيته. اطلب كود جديد من صفحة الدخول.';

export async function onRequestPost(context) {
  const { request, env } = context;
  const db = env.DB;

  let body = {};
  try {
    body = await request.json();
  } catch {
    return json({ error: 'بيانات غير صالحة.' }, 400);
  }

  const email = String(body.email || '').trim().toLowerCase();
  const code = String(body.code || '').replace(/\D/g, '');
  const password = String(body.password || '');

  if (password.length < 8 || password.length > 128) {
    return json({ error: 'كلمة المرور لازم تكون 8 حروف على الأقل.' }, 400);
  }
  if (code.length !== 6) {
    return json({ error: REFUSED }, 400);
  }

  try {
    await ensureRecoverySchema(db);
    const user = await db.prepare('SELECT id FROM users WHERE email = ?').bind(email).first();
    if (!user) return json({ error: REFUSED }, 400);

    const result = await checkCode(db, user.id, code, 'reset');
    if (!result.ok) return json({ error: REFUSED }, 400);

    const { hash, salt } = await hashPassword(password);
    await db.prepare('UPDATE users SET password_hash = ?, password_salt = ? WHERE id = ?')
      .bind(hash, salt, user.id).run();

    // Every device that was signed in comes out.
    await db.prepare('DELETE FROM sessions WHERE user_id = ?').bind(user.id).run();

    return json({ ok: true }, 200);
  } catch (e) {
    console.error('password reset by code failed', e);
    return json({ error: 'حصلت مشكلة، جرّب تاني.' }, 500);
  }
}

function json(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' },
  });
}
