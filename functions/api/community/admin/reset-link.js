// functions/api/community/admin/reset-link.js
// POST { user_id } -> admin only. Makes a one-time password reset link for that
// member and returns it, so the admin can send it over WhatsApp or Telegram by
// hand. This is what makes recovery work before any email is wired.
import { getSessionUser } from '../_lib/crypto.js';
import { ensureRecoverySchema, issueToken, RESET_TTL_MINUTES } from '../_lib/recovery.js';

export async function onRequestPost(context) {
  const { request, env } = context;
  const db = env.DB;

  const admin = await getSessionUser(request, db);
  if (!admin || !admin.is_admin) return json({ error: 'مش مسموحلك.' }, 403);

  let body = {};
  try {
    body = await request.json();
  } catch {
    return json({ error: 'بيانات غير صالحة.' }, 400);
  }
  const userId = parseInt(body.user_id, 10);
  if (!userId) return json({ error: 'مستخدم غير صالح.' }, 400);

  try {
    await ensureRecoverySchema(db);
    const user = await db.prepare('SELECT id, username FROM users WHERE id = ?').bind(userId).first();
    if (!user) return json({ error: 'المستخدم مش موجود.' }, 404);

    const { token, expiresAt } = await issueToken(db, user.id, 'reset', RESET_TTL_MINUTES);
    const origin = new URL(request.url).origin;
    const url = `${origin}/reset?token=${encodeURIComponent(token)}`;

    return json({
      ok: true,
      username: user.username,
      url,
      expires_at: expiresAt,
      minutes: RESET_TTL_MINUTES,
    }, 200);
  } catch (e) {
    console.error('reset link failed', e);
    return json({ error: 'حصلت مشكلة في توليد اللينك.' }, 500);
  }
}

function json(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' },
  });
}
