// functions/api/community/sessions/sign-out-others.js
// POST -> ends every session of this member except the one making the request.
// The same rows a reset or a ban already deletes; here the member asks for it,
// and the device he is using stays signed in.
import { getSessionUser, readSessionToken } from '../_lib/crypto.js';

export async function onRequestPost(context) {
  const { request, env } = context;
  const db = env.DB;

  const user = await getSessionUser(request, db);
  if (!user) return json({ error: 'لازم تسجل دخول الأول.' }, 401);

  const token = readSessionToken(request) || '';
  const result = await db.prepare(
    'DELETE FROM sessions WHERE user_id = ? AND token != ?'
  ).bind(user.id, token).run();

  const ended = result && result.meta ? result.meta.changes : 0;
  return json({ ok: true, ended });
}

function json(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' },
  });
}
