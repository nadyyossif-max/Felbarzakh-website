// functions/api/community/rooms/[id].js
// One room.
//
// GET    ?before=<message id>  -> the room and the newest page of messages,
//         ?after=<message id>  -> only what arrived since, for the poll.
// POST   { body }              -> says something in the room.
// PATCH  { name, description, closed } -> the room opener's controls: rename,
//         re-describe, and close to new lines or reopen. Closing only stops new
//         writing; every line stays, and the room stays listed.
// DELETE                       -> removes the room, taking its messages with it.
//                                 Only the site owner may do this: opening a
//                                 room gives no power over the people in it.
import { getSessionUser, unverifiedResponse } from '../_lib/crypto.js';
import { json } from '../_lib/chat.js';
import { ensurePresence, roomOnlineCount } from '../_lib/presence.js';
import {
  ensureRoomsSchema, findRoom, shapeRoom, shapeMessage, cleanMessage, cleanName,
  cleanDescription, nameTaken, overMessageRateLimit, MESSAGE_SELECT, PAGE_SIZE,
} from '../_lib/rooms.js';

export async function onRequestGet(context) {
  const { params, request, env } = context;
  const db = env.DB;

  const user = await getSessionUser(request, db);
  if (!user) return json({ error: 'لازم تسجل دخول الأول.' }, 401);

  await ensureRoomsSchema(db);
  await ensurePresence(db);

  const room = await findRoom(db, params.id);
  if (!room) return json({ error: 'الغرفة مش موجودة.' }, 404);

  // A closed room is history. The member who opened it can still read it and
  // the owner can look at anything; for everyone else it is gone.
  if (room.closed_at && !user.is_admin && Number(room.created_by) !== Number(user.id)) {
    return json({ error: 'الغرفة دي مقفولة.' }, 403);
  }

  const url = new URL(request.url);
  const before = parseInt(url.searchParams.get('before') || '', 10);
  const after = parseInt(url.searchParams.get('after') || '', 10);

  let rows = [];
  let has_more = false;

  if (after > 0) {
    const { results } = await db.prepare(
      `${MESSAGE_SELECT} AND m.room_id = ? AND m.id > ? ORDER BY m.id ASC LIMIT 100`
    ).bind(room.id, after).all();
    rows = results || [];
  } else if (before > 0) {
    const { results } = await db.prepare(
      `${MESSAGE_SELECT} AND m.room_id = ? AND m.id < ? ORDER BY m.id DESC LIMIT ?`
    ).bind(room.id, before, PAGE_SIZE).all();
    rows = (results || []).reverse();
    has_more = (results || []).length === PAGE_SIZE;
  } else {
    const { results } = await db.prepare(
      `${MESSAGE_SELECT} AND m.room_id = ? ORDER BY m.id DESC LIMIT ?`
    ).bind(room.id, PAGE_SIZE).all();
    rows = (results || []).reverse();
    has_more = (results || []).length === PAGE_SIZE;
  }

  return json({
    room: { ...shapeRoom(room, user), online_now: await roomOnlineCount(db, room.id) },
    messages: rows.map((r) => shapeMessage(r, user)),
    has_more,
  });
}

export async function onRequestPost(context) {
  const { params, request, env } = context;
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

  const room = await findRoom(db, params.id);
  if (!room) return json({ error: 'الغرفة مش موجودة.' }, 404);
  if (room.closed_at) {
    return json({ error: 'الغرفة مقفولة ومش بتقبل رسايل جديدة. اللي فتحها يقدر يفتحها تاني.' }, 403);
  }

  const message = cleanMessage(payload.body);
  if (message.error) return json({ error: message.error }, message.status);

  if (await overMessageRateLimit(db, user.id)) {
    return json({ error: 'بتبعت رسايل بسرعة أوي — استنى دقيقة وجرب تاني.' }, 429);
  }

  const result = await db.prepare(
    'INSERT INTO room_messages (room_id, user_id, body) VALUES (?, ?, ?)'
  ).bind(room.id, user.id, message.body).run();

  const row = await db.prepare(`${MESSAGE_SELECT} AND m.id = ?`)
    .bind(result.meta.last_row_id).first();

  return json({ message: row ? shapeMessage(row, user) : null }, 201);
}

export async function onRequestPatch(context) {
  const { params, request, env } = context;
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

  const room = await findRoom(db, params.id);
  if (!room) return json({ error: 'الغرفة مش موجودة.' }, 404);
  if (room.created_by !== user.id) {
    return json({ error: 'الغرفة دي مش بتاعتك، مفيش تعديل عليها.' }, 403);
  }

  const name = cleanName(payload.name == null ? room.name : payload.name);
  if (name.error) return json({ error: name.error }, name.status);
  const description = cleanDescription(payload.description == null ? room.description : payload.description);
  if (description.error) return json({ error: description.error }, description.status);

  if (await nameTaken(db, name.name, room.id)) {
    return json({ error: 'فيه غرفة بالاسم ده بالفعل — اختار اسم تاني.' }, 409);
  }

  // Closing is a door, not a delete: the room, its name and every line stay.
  let closedAt = room.closed_at || null;
  if (payload.closed === true) closedAt = closedAt || new Date().toISOString();
  else if (payload.closed === false) closedAt = null;

  await db.prepare('UPDATE rooms SET name = ?, description = ?, closed_at = ? WHERE id = ?')
    .bind(name.name, description.description, closedAt, room.id).run();

  const updated = await findRoom(db, room.id);
  return json({ room: shapeRoom(updated, user) });
}

export async function onRequestDelete(context) {
  const { params, request, env } = context;
  const db = env.DB;

  const user = await getSessionUser(request, db);
  if (!user) return json({ error: 'لازم تسجل دخول الأول.' }, 401);

  await ensureRoomsSchema(db);

  const room = await findRoom(db, params.id);
  if (!room) return json({ error: 'الغرفة مش موجودة.' }, 404);

  if (!user.is_admin) {
    return json({ error: 'قفل الغرف مسؤولية صاحب الموقع بس.' }, 403);
  }

  await db.prepare('DELETE FROM room_messages WHERE room_id = ?').bind(room.id).run();
  await db.prepare('DELETE FROM rooms WHERE id = ?').bind(room.id).run();

  return json({ deleted: true, id: room.id });
}
