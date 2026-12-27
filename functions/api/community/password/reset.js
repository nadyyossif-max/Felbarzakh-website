// functions/api/community/password/reset.js
// GET  ?token=...            -> says whether the link is still usable
// POST { token, password }   -> sets the new password
//
// A reset link is single use, good for 60 minutes, and only its hash is in the
// database. Setting a password deletes every session that user has, so a
// stolen session does not survive the reset.
import { hashPassword } from '../_lib/crypto.js';
import { ensureRecoverySchema, findToken, consumeToken } from '../_lib/recovery.js';

export async function onRequestGet(context) {
  const { request, env } = context;
  const url = new URL(request.url);
  const token = url.searchParams.get('token') || '';

  try {
    await ensureRecoverySchema(env.DB);
    const row = await findToken(env.DB, token, 'reset');
    if (!row) return json({ valid: false }, 200);

    const user = await env.DB.prepare('SELECT username FROM users WHERE id = ?').bind(row.user_id).first();
    if (!user) return json({ valid: false }, 200);
    return json({ valid: true, username: user.username }, 200);
  } catch (e) {
    console.error('reset link check failed', e);
    return json({ valid: false }, 200);
  }
}

export async function onRequestPost(context) {
  const { request, env } = context;
  const db = env.DB;

  let body = {};
  try {
    body = await request.json();
  } catch {
    return json({ error: 'بيانات غير صالحة.' }, 400);
  }

  const token = String(body.token || '');
  const password = String(body.password || '');

  if (password.length < 8 || password.length > 128) {
    return json({ error: 'كلمة المرور لازم تكون 8 حروف على الأقل.' }, 400);
  }

  try {
    await ensureRecoverySchema(db);
    const row = await findToken(db, token, 'reset');
    if (!row) {
      return json({ error: 'اللينك ده انتهت صلاحيته أو اتستخدم قبل كده. تقدر تعيّن كلمة مرور جديدة من صفحة الدخول: «نسيت كلمة المرور؟».' }, 400);
    }

    const { hash, salt } = await hashPassword(password);
    await db.prepare('UPDATE users SET password_hash = ?, password_salt = ? WHERE id = ?')
      .bind(hash, salt, row.user_id).run();

    // Every device that was signed in comes out, including the one that asked.
    await db.prepare('DELETE FROM sessions WHERE user_id = ?').bind(row.user_id).run();
    await consumeToken(db, row.id);

    return json({ ok: true }, 200);
  } catch (e) {
    console.error('password reset failed', e);
    return json({ error: 'حصلت مشكلة، جرّب تاني.' }, 500);
  }
}

function json(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' },
  });
}
