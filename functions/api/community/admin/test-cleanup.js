// functions/api/community/admin/test-cleanup.js
// TEMPORARY, admin only, and removed in the commit right after the Phase 0
// end-to-end test. It exists for one reason: the reset flow has to be walked
// with a throwaway account, and the site has no other way to remove one.
//
// It refuses to touch anything that is not a test address: the email must start
// with "test-" and end with "@example.invalid".
//
// GET  ?schema=1  -> what the recovery migration actually created
// POST { email }  -> delete that test account and everything hanging off it
import { getSessionUser } from '../_lib/crypto.js';

const TEST_EMAIL = /^test-[^@]*@example\.invalid$/;

export async function onRequestGet(context) {
  const { request, env } = context;
  const admin = await getSessionUser(request, env.DB);
  if (!admin || !admin.is_admin) return json({ error: 'مش مسموحلك.' }, 403);

  const tables = await env.DB.prepare(
    "SELECT name, sql FROM sqlite_master WHERE type = 'table' AND name IN ('email_tokens','users')"
  ).all();
  const cols = await env.DB.prepare('PRAGMA table_info(users)').all();
  return json({
    tables: (tables.results || []).map((t) => ({ name: t.name, sql: t.sql })),
    users_columns: (cols.results || []).map((c) => ({ name: c.name, type: c.type, notnull: c.notnull, dflt: c.dflt_value })),
  }, 200);
}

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
  const email = String(body.email || '').trim().toLowerCase();
  if (!TEST_EMAIL.test(email)) {
    return json({ error: 'ده مش حساب اختبار.' }, 400);
  }

  const user = await db.prepare('SELECT id, username FROM users WHERE email = ?').bind(email).first();
  if (!user) return json({ deleted: 0 }, 200);

  const id = user.id;
  const steps = [
    'DELETE FROM email_tokens WHERE user_id = ?',
    'DELETE FROM sessions WHERE user_id = ?',
    'DELETE FROM notifications WHERE user_id = ?',
    'DELETE FROM user_badges WHERE user_id = ?',
    'DELETE FROM likes WHERE user_id = ?',
    'DELETE FROM saves WHERE user_id = ?',
    'DELETE FROM post_follows WHERE user_id = ?',
    'DELETE FROM reports WHERE reporter_user_id = ?',
    'DELETE FROM comments WHERE user_id = ?',
    'DELETE FROM posts WHERE user_id = ?',
    'DELETE FROM users WHERE id = ?',
  ];
  for (const sql of steps) {
    try {
      await db.prepare(sql).bind(id).run();
    } catch (e) {
      /* a table this build does not have, or a row already gone */
    }
  }
  const left = await db.prepare('SELECT id FROM users WHERE id = ?').bind(id).first();
  return json({ deleted: left ? 0 : 1, username: user.username }, 200);
}

function json(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' },
  });
}
