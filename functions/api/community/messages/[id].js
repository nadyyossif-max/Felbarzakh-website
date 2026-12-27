// functions/api/community/messages/[id].js
// One conversation. Only its two members can read or write it.
//
// GET   ?after=<message id> -> the conversation. Without `after` it returns the
//        most recent messages; with it, only what arrived since — that is how
//        the open conversation picks up new lines without reloading the page.
// POST  { body }            -> adds a message to this conversation.
// PATCH                     -> marks the other member's messages as read.
import { getSessionUser, unverifiedResponse } from '../_lib/crypto.js';
import {
  ensureChatSchema, json, threadForMember, partnerId, insertMessage,
  cleanBody, overRateLimit, notifyRecipient, THREAD_PAGE_SIZE,
} from '../_lib/chat.js';

export async function onRequestGet(context) {
  const { request, params, env } = context;
  const db = env.DB;

  const user = await getSessionUser(request, db);
  if (!user) return json({ error: 'لازم تسجل دخول الأول.' }, 401);

  await ensureChatSchema(db);

  const thread = await threadForMember(db, params.id, user.id);
  if (!thread) return json({ error: 'المحادثة مش موجودة.' }, 404);

  const otherId = partnerId(thread, user.id);
  const other = await db.prepare(
    'SELECT id, username, avatar_url, is_banned FROM users WHERE id = ?'
  ).bind(otherId).first();
  if (!other) return json({ error: 'العضو ده مش موجود.' }, 404);

  const url = new URL(request.url);
  const after = parseInt(url.searchParams.get('after') || '', 10);

  let messages;
  if (after > 0) {
    const { results } = await db.prepare(
      `SELECT id, sender_id, body, created_at, read_at FROM dm_messages
       WHERE thread_id = ? AND id > ? ORDER BY id ASC LIMIT ?`
    ).bind(thread.id, after, THREAD_PAGE_SIZE).all();
    messages = results || [];
  } else {
    const { results } = await db.prepare(
      `SELECT id, sender_id, body, created_at, read_at FROM dm_messages
       WHERE thread_id = ? ORDER BY id DESC LIMIT ?`
    ).bind(thread.id, THREAD_PAGE_SIZE).all();
    messages = (results || []).reverse();
  }

  return json({
    thread_id: thread.id,
    other: { id: other.id, username: other.username, avatar_url: other.avatar_url },
    messages,
    last_id: messages.length ? messages[messages.length - 1].id : (after > 0 ? after : 0),
  });
}

export async function onRequestPost(context) {
  const { request, params, env } = context;
  const db = env.DB;

  const user = await getSessionUser(request, db);
  if (!user) return json({ error: 'لازم تسجل دخول الأول.' }, 401);
  const blocked = unverifiedResponse(user);
  if (blocked) return blocked;

  let body;
  try {
    body = await request.json();
  } catch {
    return json({ error: 'بيانات غير صالحة.' }, 400);
  }

  await ensureChatSchema(db);

  const thread = await threadForMember(db, params.id, user.id);
  if (!thread) return json({ error: 'المحادثة مش موجودة.' }, 404);

  const cleaned = cleanBody(body.body);
  if (cleaned.error) return json({ error: cleaned.error }, cleaned.status);

  if (await overRateLimit(db, user.id)) {
    return json({ error: 'بتبعت رسايل بسرعة أوي — استنى دقيقة وجرب تاني.' }, 429);
  }

  const otherId = partnerId(thread, user.id);
  const message = await insertMessage(db, thread.id, user.id, cleaned.body);
  if (context.waitUntil) context.waitUntil(notifyRecipient(db, otherId, user.username));
  else await notifyRecipient(db, otherId, user.username);

  return json({ thread_id: thread.id, message }, 201);
}

export async function onRequestPatch(context) {
  const { request, params, env } = context;
  const db = env.DB;

  const user = await getSessionUser(request, db);
  if (!user) return json({ error: 'لازم تسجل دخول الأول.' }, 401);

  await ensureChatSchema(db);

  const thread = await threadForMember(db, params.id, user.id);
  if (!thread) return json({ error: 'المحادثة مش موجودة.' }, 404);

  const result = await db.prepare(
    "UPDATE dm_messages SET read_at = datetime('now') WHERE thread_id = ? AND sender_id != ? AND read_at IS NULL"
  ).bind(thread.id, user.id).run();

  return json({ ok: true, marked: (result.meta && result.meta.changes) || 0 });
}
