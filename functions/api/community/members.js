// functions/api/community/members.js
// GET ?q=<part of a username> -> members whose name matches, for the "رسالة
// جديدة" picker. Signed-in members only: the list is not open to the public,
// and it never carries anything but a name and an avatar.
import { getSessionUser } from './_lib/crypto.js';
import { ensureChatSchema, json } from './_lib/chat.js';

const MIN_QUERY = 2;
const MAX_RESULTS = 10;

export async function onRequestGet(context) {
  const { request, env } = context;
  const db = env.DB;

  const user = await getSessionUser(request, db);
  if (!user) return json({ error: 'لازم تسجل دخول الأول.' }, 401);

  await ensureChatSchema(db);

  const url = new URL(request.url);
  const q = (url.searchParams.get('q') || '').trim().slice(0, 40);
  if (q.length < MIN_QUERY) return json({ members: [] });

  // LIKE treats % and _ as wildcards; a member typing them is searching for the
  // literal character, not asking for everyone.
  const like = `%${q.replace(/[\\%_]/g, (c) => '\\' + c)}%`;

  const { results } = await db.prepare(
    `SELECT id, username, avatar_url FROM users
     WHERE is_banned = 0 AND id != ? AND username LIKE ? ESCAPE '\\'
     ORDER BY username COLLATE NOCASE ASC LIMIT ?`
  ).bind(user.id, like, MAX_RESULTS).all();

  return json({ members: results || [] });
}
