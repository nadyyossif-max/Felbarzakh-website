// functions/api/community/admin/mail-failures.js
// GET   -> code emails that failed to send, newest first (admin only)
// PATCH { id } -> mark one as handled (admin only)
// This is the visible mark the owner asked for: a send that fails is a row here,
// not a line in a log nobody reads.
import { getSessionUser } from '../_lib/crypto.js';
import { ensureRecoverySchema, openMailFailures } from '../_lib/recovery.js';

export async function onRequestGet(context) {
  const { request, env } = context;
  const db = env.DB;

  const admin = await getSessionUser(request, db);
  if (!admin || !admin.is_admin) return json({ error: 'مش مسموحلك.' }, 403);

  await ensureRecoverySchema(db);
  const failures = await openMailFailures(db, 50);
  return json({ failures });
}

export async function onRequestPatch(context) {
  const { request, env } = context;
  const db = env.DB;

  const admin = await getSessionUser(request, db);
  if (!admin || !admin.is_admin) return json({ error: 'مش مسموحلك.' }, 403);

  let body;
  try { body = await request.json(); } catch { return json({ error: 'بيانات غير صالحة.' }, 400); }
  const id = parseInt(body.id, 10);
  if (!id) return json({ error: 'id غير صالح.' }, 400);

  await ensureRecoverySchema(db);
  await db.prepare("UPDATE mail_failures SET resolved_at = datetime('now') WHERE id = ?").bind(id).run();
  return json({ ok: true, id });
}

function json(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' },
  });
}
