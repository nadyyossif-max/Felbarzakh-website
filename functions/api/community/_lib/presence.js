// functions/api/community/_lib/presence.js
// Who is around right now.
//
// This is the same idea the private chat already uses to know whether a member
// is looking at a conversation (dm_presence, one row per member, kept fresh by
// the page that is open in front of them). Nothing new is tracked: that table
// gains a `last_active` column for "any page" and a `room_id` for "which room
// they have open", and every read here is the same comparison against a short
// window.
//
// One row per member, ever. A beat overwrites it, so nothing grows and nothing
// old is kept. A member who closes the tab simply stops beating and the dots go
// out on their own when the window passes.
import { ensureAlertSchema } from './dm-alerts.js';

// Longer than a heartbeat (90s in the page) by enough that one missed beat does
// not blink a member offline, and short enough that a closed tab goes out.
export const ONLINE_WINDOW_SECONDS = 300;

// A beat that arrives sooner than this writes nothing, so a page that is left
// open cannot turn into a stream of writes.
export const BEAT_MIN_SECONDS = 45;

const ONLINE_SQL = `last_active >= datetime('now', '-${ONLINE_WINDOW_SECONDS} seconds')`;

// A subquery for a row that carries a user id column, e.g. `u.id`.
export function onlineFlagSQL(column) {
  return `EXISTS(SELECT 1 FROM dm_presence p WHERE p.user_id = ${column} AND p.${ONLINE_SQL})`;
}

export async function ensurePresence(db) {
  await ensureAlertSchema(db);
  try {
    await db.prepare('ALTER TABLE dm_presence ADD COLUMN last_active TEXT').run();
  } catch (e) {
    /* column already there */
  }
  try {
    await db.prepare('ALTER TABLE dm_presence ADD COLUMN room_id INTEGER').run();
  } catch (e) {
    /* column already there */
  }
}

// Records that this member is here, and which room they have open (0 for none).
// Returns true only when the row was actually written.
export async function beat(db, userId, roomId) {
  const result = await db.prepare(
    `INSERT INTO dm_presence (user_id, thread_id, last_seen, last_active, room_id)
     VALUES (?, 0, datetime('now', '-1 day'), datetime('now'), ?)
     ON CONFLICT(user_id) DO UPDATE SET
       last_active = datetime('now'),
       room_id = excluded.room_id
     WHERE dm_presence.last_active IS NULL
        OR dm_presence.last_active <= datetime('now', '-${BEAT_MIN_SECONDS} seconds')
        OR IFNULL(dm_presence.room_id, 0) != excluded.room_id`
  ).bind(userId, roomId || 0).run();
  return !!(result && result.meta && result.meta.changes === 1);
}

export async function onlineCount(db) {
  const row = await db.prepare(
    `SELECT COUNT(*) AS c FROM dm_presence p JOIN users u ON u.id = p.user_id
     WHERE u.is_banned = 0 AND p.${ONLINE_SQL}`
  ).first();
  return (row && row.c) || 0;
}

// How many members have this room open in front of them right now.
export async function roomOnlineCount(db, roomId) {
  const row = await db.prepare(
    `SELECT COUNT(*) AS c FROM dm_presence p JOIN users u ON u.id = p.user_id
     WHERE u.is_banned = 0 AND p.room_id = ? AND p.${ONLINE_SQL}`
  ).bind(parseInt(roomId, 10)).first();
  return (row && row.c) || 0;
}
