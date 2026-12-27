// functions/api/community/rooms/index.js
// GET  ?q=<part of a name> -> the rooms, busiest first (the page filters by name
//                            as you type; the query is here for a direct link).
// POST { name, description } -> opens a room.
import { getSessionUser, unverifiedResponse } from '../_lib/crypto.js';
import { json } from '../_lib/chat.js';
import { ensurePresence, ONLINE_WINDOW_SECONDS } from '../_lib/presence.js';
import {
  ensureRoomsSchema, cleanName, cleanDescription, nameTaken,
  overRoomCreationLimit, shapeRoom, LIST_LIMIT,
} from '../_lib/rooms.js';

export async function onRequestGet(context) {
  const { request, env } = context;
  const db = env.DB;

  const user = await getSessionUser(request, db);
  if (!user) return json({ error: 'لازم تسجل دخول الأول.' }, 401);

  await ensureRoomsSchema(db);
  await ensurePresence(db);

  const url = new URL(request.url);
  const q = (url.searchParams.get('q') || '').trim().slice(0, 60);

  const params = [];
  let where = 'u.is_banned = 0';
  if (q) {
    where += " AND r.name LIKE ? ESCAPE '\\'";
    params.push(`%${q.replace(/[\\%_]/g, (c) => '\\' + c)}%`);
  }
  params.push(LIST_LIMIT);

  const { results } = await db.prepare(
    `SELECT r.id, r.name, r.description, r.created_by, r.created_at, r.closed_at,
            u.username AS creator_username,
            (SELECT COUNT(*) FROM room_messages m WHERE m.room_id = r.id) AS message_count,
            (SELECT COUNT(DISTINCT m.user_id) FROM room_messages m WHERE m.room_id = r.id) AS poster_count,
            (SELECT MAX(m.created_at) FROM room_messages m WHERE m.room_id = r.id) AS last_message_at,
            EXISTS(SELECT 1 FROM dm_presence p
                   WHERE p.user_id = r.created_by
                     AND p.last_active >= datetime('now', '-${ONLINE_WINDOW_SECONDS} seconds')) AS creator_online,
            (SELECT COUNT(*) FROM dm_presence p JOIN users pu ON pu.id = p.user_id
             WHERE p.room_id = r.id AND pu.is_banned = 0
               AND p.last_active >= datetime('now', '-${ONLINE_WINDOW_SECONDS} seconds')) AS online_now
     FROM rooms r JOIN users u ON u.id = r.created_by
     WHERE ${where}
     ORDER BY COALESCE((SELECT MAX(m.created_at) FROM room_messages m WHERE m.room_id = r.id), r.created_at) DESC,
              r.id DESC
     LIMIT ?`
  ).bind(...params).all();

  const rooms = (results || []).map((r) => ({
    ...shapeRoom(r, user),
    creator_online: !!r.creator_online,
    online_now: r.online_now || 0,
    message_count: r.message_count || 0,
    poster_count: r.poster_count || 0,
    last_activity: r.last_message_at || r.created_at,
    last_message_at: r.last_message_at || null,
  }));

  return json({ rooms, truncated: rooms.length === LIST_LIMIT });
}

export async function onRequestPost(context) {
  const { request, env } = context;
  const db = env.DB;

  const user = await getSessionUser(request, db);
  if (!user) return json({ error: 'لازم تسجل دخول الأول.' }, 401);
  const blocked = unverifiedResponse(user);
  if (blocked) return blocked;

  let payload;
  try {
    payload = await request.json();
  } catch {
    return json({ error: 'بيانات غير صالحة.' }, 400);
  }

  await ensureRoomsSchema(db);

  const name = cleanName(payload.name);
  if (name.error) return json({ error: name.error }, name.status);
  const description = cleanDescription(payload.description);
  if (description.error) return json({ error: description.error }, description.status);

  if (await nameTaken(db, name.name)) {
    return json({ error: 'فيه غرفة بالاسم ده بالفعل — اختار اسم تاني.' }, 409);
  }
  if (await overRoomCreationLimit(db, user.id)) {
    return json({ error: 'فتحت غرف كتير في وقت قصير — استنى شوية وجرب تاني.' }, 429);
  }

  const result = await db.prepare(
    'INSERT INTO rooms (name, description, created_by) VALUES (?, ?, ?)'
  ).bind(name.name, description.description, user.id).run();

  const room = await db.prepare(
    `SELECT r.id, r.name, r.description, r.created_by, r.created_at, r.closed_at,
            u.username AS creator_username
     FROM rooms r JOIN users u ON u.id = r.created_by WHERE r.id = ?`
  ).bind(result.meta.last_row_id).first();

  return json({ room: shapeRoom(room, user) }, 201);
}
