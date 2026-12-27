// functions/api/community/_lib/chat.js
// Private one-to-one messages between members of the majlis.
//
// Two tables: a thread is one pair of members stored once (lower user id
// first), so two people can only ever have a single conversation with each
// other, and the messages that belong to it. Nothing here is public: every
// read is filtered by the caller's own user id.
//
// This project has no migration runner — the rest of the schema was created in
// the Cloudflare console — so the tables this needs are created the first time
// a request asks for them. Every statement is idempotent and the work happens
// once per Worker isolate. Running the same DDL by hand in the D1 console is
// equivalent and harmless.

let schemaReady = null;

export function ensureChatSchema(db) {
  if (!schemaReady) {
    schemaReady = migrate(db).catch((e) => {
      schemaReady = null;
      throw e;
    });
  }
  return schemaReady;
}

async function migrate(db) {
  await db.prepare(`CREATE TABLE IF NOT EXISTS dm_threads (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_low_id INTEGER NOT NULL,
    user_high_id INTEGER NOT NULL,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    last_message_at TEXT NOT NULL DEFAULT (datetime('now'))
  )`).run();
  await db.prepare(
    'CREATE UNIQUE INDEX IF NOT EXISTS idx_dm_threads_pair ON dm_threads(user_low_id, user_high_id)'
  ).run();
  await db.prepare(`CREATE TABLE IF NOT EXISTS dm_messages (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    thread_id INTEGER NOT NULL,
    sender_id INTEGER NOT NULL,
    body TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    read_at TEXT
  )`).run();
  await db.prepare(
    'CREATE INDEX IF NOT EXISTS idx_dm_messages_thread ON dm_messages(thread_id, id)'
  ).run();
  await db.prepare(
    'CREATE INDEX IF NOT EXISTS idx_dm_messages_sender ON dm_messages(sender_id, created_at)'
  ).run();
}

export const MAX_BODY_LENGTH = 2000;
export const THREAD_PAGE_SIZE = 100;
export const SEND_LIMIT_PER_MINUTE = 20;

export function json(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8' },
  });
}

/* ------------------------------------------------------------------ threads */

function pair(a, b) {
  return a < b ? [a, b] : [b, a];
}

// The thread for two members, or null when they have never spoken.
export async function findThread(db, meId, otherId) {
  const [low, high] = pair(meId, otherId);
  return db.prepare(
    'SELECT id, user_low_id, user_high_id, last_message_at FROM dm_threads WHERE user_low_id = ? AND user_high_id = ?'
  ).bind(low, high).first();
}

// The same thread, created on first use. ON CONFLICT means two first messages
// sent at the same moment still land in one conversation.
export async function getOrCreateThread(db, meId, otherId) {
  const [low, high] = pair(meId, otherId);
  await db.prepare(
    'INSERT INTO dm_threads (user_low_id, user_high_id) VALUES (?, ?) ON CONFLICT DO NOTHING'
  ).bind(low, high).run();
  const thread = await db.prepare(
    'SELECT id, user_low_id, user_high_id, last_message_at FROM dm_threads WHERE user_low_id = ? AND user_high_id = ?'
  ).bind(low, high).first();
  if (!thread) throw new Error('thread could not be created');
  return thread;
}

// The thread with this id, but only if the caller is one of its two members.
export async function threadForMember(db, threadId, meId) {
  const id = parseInt(threadId, 10);
  if (!id) return null;
  return db.prepare(
    `SELECT id, user_low_id, user_high_id, last_message_at FROM dm_threads
     WHERE id = ? AND (user_low_id = ? OR user_high_id = ?)`
  ).bind(id, meId, meId).first();
}

export function partnerId(thread, meId) {
  return thread.user_low_id === meId ? thread.user_high_id : thread.user_low_id;
}

/* ----------------------------------------------------------------- members */

// A member you can write to: exists, not banned, not yourself.
export async function writableMember(db, { id, username }, meId) {
  let row = null;
  if (id) {
    row = await db.prepare(
      'SELECT id, username, avatar_url FROM users WHERE id = ? AND is_banned = 0'
    ).bind(parseInt(id, 10)).first();
  } else if (username) {
    row = await db.prepare(
      'SELECT id, username, avatar_url FROM users WHERE username = ? AND is_banned = 0'
    ).bind(String(username).trim()).first();
  }
  if (!row) return { error: 'العضو ده مش موجود.', status: 404 };
  if (row.id === meId) return { error: 'مش ممكن تبعت رسالة لنفسك.', status: 400 };
  return { member: row };
}

/* ---------------------------------------------------------------- messages */

export function cleanBody(value) {
  const body = String(value == null ? '' : value).replace(/\r\n/g, '\n').trim();
  if (!body) return { error: 'الرسالة فاضية.', status: 400 };
  if (body.length > MAX_BODY_LENGTH) {
    return { error: `الرسالة طويلة أوي — الحد ${MAX_BODY_LENGTH} حرف.`, status: 400 };
  }
  return { body };
}

// Stops one account from flooding another: a ceiling per rolling minute.
export async function overRateLimit(db, meId) {
  const row = await db.prepare(
    "SELECT COUNT(*) AS c FROM dm_messages WHERE sender_id = ? AND created_at >= datetime('now', '-1 minute')"
  ).bind(meId).first();
  return !!(row && row.c >= SEND_LIMIT_PER_MINUTE);
}

export async function insertMessage(db, threadId, senderId, body) {
  const result = await db.prepare(
    'INSERT INTO dm_messages (thread_id, sender_id, body) VALUES (?, ?, ?)'
  ).bind(threadId, senderId, body).run();
  const messageId = result.meta.last_row_id;
  const row = await db.prepare(
    'SELECT id, thread_id, sender_id, body, created_at, read_at FROM dm_messages WHERE id = ?'
  ).bind(messageId).first();
  if (row) {
    await db.prepare('UPDATE dm_threads SET last_message_at = ? WHERE id = ?')
      .bind(row.created_at, threadId).run();
  }
  return row;
}

// The bell in the majlis header already exists, so a new message rings it.
// Never blocks or breaks the send: a notification failure is logged and the
// message stands. 'message' is tried first, with an already-used type as the
// fallback in case the notifications table restricts its type values.
export async function notifyRecipient(db, toUserId, fromUsername) {
  try {
    for (const type of ['message', 'badge']) {
      try {
        await db.prepare(
          'INSERT INTO notifications (user_id, type, message, link) VALUES (?, ?, ?, ?)'
        ).bind(
          toUserId,
          type,
          `رسالة جديدة من ${fromUsername}`,
          `/majlis-chat?u=${encodeURIComponent(fromUsername)}`
        ).run();
        return;
      } catch (e) { /* try the next type */ }
    }
  } catch (e) {
    console.error('message notification failed', e && e.message);
  }
}
