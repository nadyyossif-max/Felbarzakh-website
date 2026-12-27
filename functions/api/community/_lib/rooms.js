// functions/api/community/_lib/rooms.js
// Rooms: any member can open one, any member can walk into any of them.
//
// A room is a name, a short description and whoever opened it. The messages
// inside belong to the room.
//
// Opening a room gives no authority over anyone in it. The member who opened it
// may rename it, re-describe it, and close it to new lines or reopen it. Closing
// only stops new writing: the room stays listed, every line stays where it is,
// and nothing is lost. Removing a room altogether is the site owner's alone, and
// so is removing another member's line. A member may always remove their own
// line. Nobody can remove anyone from a room, silence them or keep them out.
//
// Same pattern as the other tables in this project: no migration runner, so the
// tables are created the first time a request asks for them. Idempotent, once
// per Worker isolate, and running the same DDL in the D1 console is equivalent.

let schemaReady = null;

export function ensureRoomsSchema(db) {
  if (!schemaReady) {
    schemaReady = migrate(db).catch((e) => {
      schemaReady = null;
      throw e;
    });
  }
  return schemaReady;
}

async function migrate(db) {
  await db.prepare(`CREATE TABLE IF NOT EXISTS rooms (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    description TEXT,
    created_by INTEGER NOT NULL,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    closed_at TEXT
  )`).run();
  // The first version of this table had no closed_at; adding it here keeps a
  // database that already has the table in step, the same way the recovery work
  // added columns to users.
  try {
    await db.prepare('ALTER TABLE rooms ADD COLUMN closed_at TEXT').run();
  } catch (e) {
    /* column already there */
  }
  await db.prepare('CREATE INDEX IF NOT EXISTS idx_rooms_created_by ON rooms(created_by)').run();
  await db.prepare(`CREATE TABLE IF NOT EXISTS room_messages (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    room_id INTEGER NOT NULL,
    user_id INTEGER NOT NULL,
    body TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  )`).run();
  await db.prepare(
    'CREATE INDEX IF NOT EXISTS idx_room_messages_room ON room_messages(room_id, id)'
  ).run();
  await db.prepare(
    'CREATE INDEX IF NOT EXISTS idx_room_messages_user ON room_messages(user_id, created_at)'
  ).run();
}

export const NAME_MIN = 3;
export const NAME_MAX = 60;
export const DESC_MAX = 200;
export const MAX_MESSAGE = 1000;
export const PAGE_SIZE = 30;
export const MESSAGE_LIMIT_PER_MINUTE = 15;
export const ROOMS_PER_HOUR = 5;
export const LIST_LIMIT = 200;

export function cleanName(value) {
  const name = String(value == null ? '' : value).replace(/\s+/g, ' ').trim();
  if (name.length < NAME_MIN) return { error: `اسم الغرفة لازم يكون ${NAME_MIN} حروف على الأقل.`, status: 400 };
  if (name.length > NAME_MAX) return { error: `اسم الغرفة طويل أوي — الحد ${NAME_MAX} حرف.`, status: 400 };
  return { name };
}

export function cleanDescription(value) {
  const description = String(value == null ? '' : value).replace(/\s+/g, ' ').trim();
  if (description.length > DESC_MAX) {
    return { error: `الوصف طويل أوي — الحد ${DESC_MAX} حرف.`, status: 400 };
  }
  return { description: description || null };
}

export function cleanMessage(value) {
  const body = String(value == null ? '' : value).replace(/\r\n/g, '\n').trim();
  if (!body) return { error: 'الرسالة فاضية.', status: 400 };
  if (body.length > MAX_MESSAGE) return { error: `الرسالة طويلة أوي — الحد ${MAX_MESSAGE} حرف.`, status: 400 };
  return { body };
}

// Two rooms with the same name would make the list useless, so names are unique
// regardless of case.
export async function nameTaken(db, name, exceptId) {
  const row = await db.prepare(
    'SELECT id FROM rooms WHERE name = ? COLLATE NOCASE AND id != ?'
  ).bind(name, exceptId || 0).first();
  return !!row;
}

export async function overMessageRateLimit(db, userId) {
  const row = await db.prepare(
    "SELECT COUNT(*) AS c FROM room_messages WHERE user_id = ? AND created_at >= datetime('now', '-1 minute')"
  ).bind(userId).first();
  return !!(row && row.c >= MESSAGE_LIMIT_PER_MINUTE);
}

export async function overRoomCreationLimit(db, userId) {
  const row = await db.prepare(
    "SELECT COUNT(*) AS c FROM rooms WHERE created_by = ? AND created_at >= datetime('now', '-1 hour')"
  ).bind(userId).first();
  return !!(row && row.c >= ROOMS_PER_HOUR);
}

export async function findRoom(db, id) {
  const roomId = parseInt(id, 10);
  if (!roomId) return null;
  return db.prepare(
    `SELECT r.id, r.name, r.description, r.created_by, r.created_at, r.closed_at,
            u.username AS creator_username
     FROM rooms r JOIN users u ON u.id = r.created_by
     WHERE r.id = ?`
  ).bind(roomId).first();
}

export function shapeRoom(room, me) {
  return {
    id: room.id,
    name: room.name,
    description: room.description,
    created_at: room.created_at,
    created_by: room.created_by,
    creator_username: room.creator_username,
    is_owner: room.created_by === me.id,
    closed: !!room.closed_at,
    closed_at: room.closed_at || null,
    // Closing and reopening are the room opener's, and reach no one else.
    // Removing a room is the site owner's alone; opening one grants no power
    // over the other members in it.
    can_close: room.created_by === me.id,
    can_delete: !!me.is_admin,
    can_edit: room.created_by === me.id,
  };
}

export function shapeMessage(row, me) {
  const mine = row.user_id === me.id;
  return {
    id: row.id,
    room_id: row.room_id,
    user_id: row.user_id,
    username: row.username,
    avatar_url: row.avatar_url,
    body: row.body,
    created_at: row.created_at,
    online: !!row.online,
    mine,
    can_delete: mine || !!me.is_admin,
  };
}

export const MESSAGE_SELECT = `
  SELECT m.id, m.room_id, m.user_id, m.body, m.created_at, u.username, u.avatar_url,
         EXISTS(SELECT 1 FROM dm_presence p
                WHERE p.user_id = u.id
                  AND p.last_active >= datetime('now', '-300 seconds')) AS online
  FROM room_messages m JOIN users u ON u.id = m.user_id
  WHERE u.is_banned = 0
`;
