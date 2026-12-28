// functions/api/community/password/prompt-dismissed.js
// POST -> the member said "not now" to the one-time offer of a password. It is
// recorded so the offer never comes back; the card on his profile page is still
// there whenever he changes his mind.
import { getSessionUser } from '../_lib/crypto.js';
import { ensureRecoverySchema } from '../_lib/recovery.js';

export async function onRequestPost(context) {
  const { request, env } = context;
  const db = env.DB;

  const user = await getSessionUser(request, db);
  if (!user) {
    return new Response(JSON.stringify({ error: 'لازم تكون داخل الأول.' }), {
      status: 401, headers: { 'Content-Type': 'application/json; charset=utf-8' },
    });
  }

  await ensureRecoverySchema(db);
  await db.prepare('UPDATE users SET password_prompt_dismissed = 1 WHERE id = ?').bind(user.id).run();
  return new Response(JSON.stringify({ ok: true }), {
    status: 200, headers: { 'Content-Type': 'application/json; charset=utf-8' },
  });
}
