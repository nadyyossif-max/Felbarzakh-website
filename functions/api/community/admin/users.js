// functions/api/community/admin/users.js
// GET   -> list of all registered users, newest first (admin only)
// PATCH { user_id, is_banned } -> ban/unban a user (admin only)
// A banned user's existing sessions are revoked immediately.
import { getSessionUser } from '../_lib/crypto.js';

export async function onRequestGet(context) {
  const { request, env } = context;
  const db = env.DB;

  const admin = await getSessionUser(request, db);
  if (!admin || !admin.is_admin) return json({ error: 'مش مسموحلك.' }, 403);

  const { results } = await db.prepare(
    `SELECT u.id, u.username, u.email, u.created_at, u.is_admin, u.is_banned, u.reputation, u.email_verified,
            (SELECT COUNT(*) FROM posts p WHERE p.user_id = u.id) AS posts_count,
            (SELECT COUNT(*) FROM comments c WHERE c.user_id = u.id) AS comments_count
     FROM users u ORDER BY u.id DESC LIMIT 500`
  ).all();

  return json({ users: results });
}

export async function onRequestPatch(context) {
  const { request, env } = context;
  const db = env.DB;

  const admin = await getSessionUser(request, db);
  if (!admin || !admin.is_admin) return json({ error: 'مش مسموحلك.' }, 403);

  let body;
  try { body = await request.json(); } catch { return json({ error: 'بيانات غير صالحة.' }, 400); }

  const userId = parseInt(body.user_id, 10);
  if (!userId) return json({ error: 'user_id غير صالح.' }, 400);

  // Fix a member's email and mark it confirmed: the way out for anyone whose
  // address was wrong at signup, and the fallback when mail cannot be sent.
  if (body.email !== undefined) {
    const email = String(body.email || '').trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 254) {
      return json({ error: 'البريد الإلكتروني غير صالح.' }, 400);
    }
    const taken = await db.prepare('SELECT id FROM users WHERE email = ? AND id != ?').bind(email, userId).first();
    if (taken) return json({ error: 'البريد الإلكتروني ده مستخدم لحساب تاني.' }, 409);

    await db.prepare(
      "UPDATE users SET email = ?, email_verified = 1, email_verified_at = datetime('now') WHERE id = ?"
    ).bind(email, userId).run();
    return json({ ok: true, user_id: userId, email, email_verified: 1 });
  }

  if (typeof body.is_banned !== 'boolean') return json({ error: 'is_banned مطلوب.' }, 400);

  const target = await db.prepare('SELECT id, is_admin FROM users WHERE id = ?').bind(userId).first();
  if (!target) return json({ error: 'المستخدم غير موجود.' }, 404);
  if (target.is_admin) return json({ error: 'مينفعش تحظر أدمن.' }, 400);

  await db.prepare('UPDATE users SET is_banned = ? WHERE id = ?').bind(body.is_banned ? 1 : 0, userId).run();
  if (body.is_banned) {
    await db.prepare('DELETE FROM sessions WHERE user_id = ?').bind(userId).run();
  }

  return json({ ok: true });
}

function json(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8' },
  });
}
