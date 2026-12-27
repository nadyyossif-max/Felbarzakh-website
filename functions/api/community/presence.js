// functions/api/community/presence.js
// POST { room_id? } -> "I am here", from any forum page while the tab is open
// and in front of the member.
//
// The page sends one beat when it loads and one every 90 seconds while it is
// visible; the server writes at most once every 45 seconds, so a member sitting
// on a page costs a couple of small writes a minute and nothing else. There is
// one row per member, overwritten in place.
import { getSessionUser } from './_lib/crypto.js';
import { json } from './_lib/chat.js';
import { ensurePresence, beat } from './_lib/presence.js';

export async function onRequestPost(context) {
  const { request, env } = context;
  const db = env.DB;

  const user = await getSessionUser(request, db);
  if (!user) return json({ error: 'لازم تسجل دخول الأول.' }, 401);

  await ensurePresence(db);

  let payload = {};
  try { payload = await request.json(); } catch { /* a beat with no body is fine */ }

  // 0 (or nothing) means "not in a room". A room id is only recorded when the
  // room really exists, so a stale page cannot leave a member sitting in a room
  // that has been removed.
  let roomId = parseInt(payload.room_id, 10);
  if (!(roomId > 0)) {
    roomId = 0;
  } else {
    const room = await db.prepare('SELECT id FROM rooms WHERE id = ?').bind(roomId).first();
    if (!room) roomId = 0;
  }

  const wrote = await beat(db, user.id, roomId);
  return json({ ok: true, wrote, room_id: roomId });
}
