// functions/api/community/rooms/[id]/messages/[mid].js
// DELETE -> removes one line from a room.
//
// Your own line, or any line if you run the site. Nobody can edit a line, and
// nobody can remove somebody else's.
import { getSessionUser } from '../../../_lib/crypto.js';
import { json } from '../../../_lib/chat.js';
import { ensureRoomsSchema, findRoom } from '../../../_lib/rooms.js';

export async function onRequestDelete(context) {
  const { params, request, env } = context;
  const db = env.DB;

  const user = await getSessionUser(request, db);
  if (!user) return json({ error: 'لازم تسجل دخول الأول.' }, 401);

  const mid = parseInt(params.mid, 10);
  if (!mid) return json({ error: 'رسالة غير صالحة.' }, 400);

  await ensureRoomsSchema(db);

  const room = await findRoom(db, params.id);
  if (!room) return json({ error: 'الغرفة مش موجودة.' }, 404);

  const row = await db.prepare(
    'SELECT id, user_id FROM room_messages WHERE id = ? AND room_id = ?'
  ).bind(mid, room.id).first();
  if (!row) return json({ error: 'الرسالة مش موجودة.' }, 404);

  const ownLine = row.user_id === user.id;
  if (!ownLine && !user.is_admin) {
    return json({ error: 'مش ممكن تحذف رسالة حد تاني.' }, 403);
  }

  await db.prepare('DELETE FROM room_messages WHERE id = ?').bind(mid).run();
  return json({ deleted: true, id: mid });
}
