// functions/api/community/password/set.js
// POST { current_password?, new_password } -> a signed-in member sets himself a
// password to sign in with, or changes the one he has.
//
// Google stays the way in for every account: this only adds a shortcut. Nothing
// here can lock anyone out, because a member who forgets the password he set
// signs in with Google and sets a new one.
import { getSessionUser, hashPassword, verifyPassword } from '../_lib/crypto.js';
import { ensureRecoverySchema } from '../_lib/recovery.js';

function json(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8' },
  });
}

export async function onRequestPost(context) {
  const { request, env } = context;
  const db = env.DB;

  const user = await getSessionUser(request, db);
  if (!user) return json({ error: 'لازم تكون داخل الأول.' }, 401);

  let body = {};
  try {
    body = await request.json();
  } catch {
    return json({ error: 'بيانات غير صالحة.' }, 400);
  }

  const newPassword = String(body.new_password || '');
  const currentPassword = String(body.current_password || '');

  if (newPassword.length < 8) {
    return json({ error: 'كلمة المرور لازم تكون 8 حروف على الأقل.' }, 400);
  }
  if (newPassword.length > 200) {
    return json({ error: 'كلمة المرور طويلة أوي.' }, 400);
  }

  await ensureRecoverySchema(db);
  const row = await db.prepare(
    'SELECT id, password_hash, password_salt FROM users WHERE id = ?'
  ).bind(user.id).first();
  if (!row) return json({ error: 'الحساب مش موجود.' }, 404);

  // A member who already has a password proves he knows it before it changes.
  // A member who has never set one is already signed in as himself, so there is
  // nothing to prove.
  const hasPassword = !!String(row.password_hash || '').length;
  if (hasPassword) {
    const ok = await verifyPassword(currentPassword, row.password_salt, row.password_hash);
    if (!ok) return json({ error: 'كلمة المرور الحالية مش صح.' }, 403);
  }

  const { hash, salt } = await hashPassword(newPassword);
  await db.prepare('UPDATE users SET password_hash = ?, password_salt = ?, password_prompt_dismissed = 1 WHERE id = ?')
    .bind(hash, salt, user.id).run();

  return json({ ok: true, has_password: true });
}
