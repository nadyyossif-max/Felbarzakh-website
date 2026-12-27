// functions/api/community/messages/index.js
// GET  -> every conversation the logged-in member is part of, newest first,
//         with the other member, the last line and how many are unread.
// POST { to_username | to_user_id, body } -> sends a message, opening the
//         conversation with that member if this is the first one.
import { getSessionUser, unverifiedResponse } from '../_lib/crypto.js';
import {
  ensureChatSchema, json, writableMember, getOrCreateThread, insertMessage,
  cleanBody, overRateLimit, notifyRecipient,
} from '../_lib/chat.js';
import { sendMessageAlert, markLookingAt } from '../_lib/dm-alerts.js';

export async function onRequestGet(context) {
  const { request, env } = context;
  const db = env.DB;

  const user = await getSessionUser(request, db);
  if (!user) return json({ error: 'لازم تسجل دخول الأول.' }, 401);

  await ensureChatSchema(db);

  const { results } = await db.prepare(
    `SELECT t.id, t.last_message_at, t.user_low_id, t.user_high_id,
            CASE WHEN t.user_low_id = ? THEN t.user_high_id ELSE t.user_low_id END AS other_id,
            u.username AS other_username, u.avatar_url AS other_avatar,
            (SELECT m.body FROM dm_messages m WHERE m.thread_id = t.id ORDER BY m.id DESC LIMIT 1) AS last_body,
            (SELECT m.sender_id FROM dm_messages m WHERE m.thread_id = t.id ORDER BY m.id DESC LIMIT 1) AS last_sender_id,
            (SELECT m.created_at FROM dm_messages m WHERE m.thread_id = t.id ORDER BY m.id DESC LIMIT 1) AS last_message_created_at,
            (SELECT COUNT(*) FROM dm_messages m WHERE m.thread_id = t.id AND m.sender_id != ? AND m.read_at IS NULL) AS unread
     FROM dm_threads t
     JOIN users u ON u.id = CASE WHEN t.user_low_id = ? THEN t.user_high_id ELSE t.user_low_id END
     WHERE (t.user_low_id = ? OR t.user_high_id = ?) AND u.is_banned = 0
     ORDER BY t.last_message_at DESC
     LIMIT 100`
  ).bind(user.id, user.id, user.id, user.id, user.id).all();

  const threads = (results || []).map((t) => ({
    id: t.id,
    other_id: t.other_id,
    other_username: t.other_username,
    other_avatar: t.other_avatar,
    last_body: t.last_body,
    last_sender_id: t.last_sender_id,
    last_message_at: t.last_message_created_at || t.last_message_at,
    unread: t.unread || 0,
  }));

  const unread_total = threads.reduce((sum, t) => sum + (t.unread || 0), 0);

  return json({ threads, unread_total });
}

export async function onRequestPost(context) {
  const { request, env } = context;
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

  const toId = body.to_user_id ? parseInt(body.to_user_id, 10) : null;
  const toUsername = body.to_username ? String(body.to_username) : '';
  if (!toId && !toUsername) return json({ error: 'لازم تحدد العضو اللي هتبعتله.' }, 400);

  const target = await writableMember(db, { id: toId, username: toUsername }, user.id);
  if (target.error) return json({ error: target.error }, target.status);

  const cleaned = cleanBody(body.body);
  if (cleaned.error) return json({ error: cleaned.error }, cleaned.status);

  if (await overRateLimit(db, user.id)) {
    return json({ error: 'بتبعت رسايل بسرعة أوي — استنى دقيقة وجرب تاني.' }, 429);
  }

  const thread = await getOrCreateThread(db, user.id, target.member.id);
  const message = await insertMessage(db, thread.id, user.id, cleaned.body);
  if (context.waitUntil) context.waitUntil(notifyRecipient(db, target.member.id, user.username));
  else await notifyRecipient(db, target.member.id, user.username);

  // Sending into a conversation is being in it.
  await markLookingAt(db, user.id, thread.id);

  // The bell above only rings inside the site. This one reaches the member who
  // is not here: one short email, at most one per window, none at all while
  // they are already reading the conversation.
  const alert = sendMessageAlert(env, db, {
    threadId: thread.id,
    toUserId: target.member.id,
    fromUsername: user.username,
    body: cleaned.body,
    requestUrl: request.url,
  });
  if (context.waitUntil) context.waitUntil(alert);
  else await alert;

  return json(
    {
      thread_id: thread.id,
      message,
      other: { id: target.member.id, username: target.member.username, avatar_url: target.member.avatar_url },
    },
    201
  );
}
