// functions/api/community/members.js
// GET                 -> the members directory, newest accounts first, a page
//                        at a time (pass ?cursor=<last id> for the next page).
// GET ?q=<part of name> -> members whose name matches, for the search box and
//                        the "رسالة جديدة" picker.
// GET ?online=1        -> only the members who are here right now, for the
//                        «الأونلاين دلوقتي» tab. Works with ?q= too.
//
// Signed-in members only: the list is not open to the public, and it never
// carries anything but a name, an avatar, a join date and how much the member
// has posted. No email address ever leaves this endpoint.
import { getSessionUser } from './_lib/crypto.js';
import { ensureChatSchema, json } from './_lib/chat.js';
import { ensurePresence, onlineFlagSQL, onlineCount } from './_lib/presence.js';

const MIN_QUERY = 2;
const SEARCH_RESULTS = 20;
const PAGE_SIZE = 24;

const FIELDS = `
  u.id, u.username, u.avatar_url, u.created_at,
  (SELECT COUNT(*) FROM posts p WHERE p.user_id = u.id AND p.is_hidden = 0) AS posts_count,
  (SELECT COUNT(*) FROM comments c WHERE c.user_id = u.id AND c.is_hidden = 0) AS comments_count,
  ${onlineFlagSQL('u.id')} AS online
`;

export async function onRequestGet(context) {
  const { request, env } = context;
  const db = env.DB;

  const user = await getSessionUser(request, db);
  if (!user) return json({ error: 'لازم تسجل دخول الأول.' }, 401);

  await ensureChatSchema(db);
  await ensurePresence(db);

  const url = new URL(request.url);
  const q = (url.searchParams.get('q') || '').trim().slice(0, 40);
  const onlineOnly = url.searchParams.get('online') === '1';
  const onlineWhere = onlineOnly ? ` AND ${onlineFlagSQL('u.id')}` : '';

  // Both tab counts ride on every reply, so the tabs never show a number that
  // belongs to the other tab.
  const allTotalRow = await db.prepare('SELECT COUNT(*) AS c FROM users WHERE is_banned = 0').first();
  const allTotal = (allTotalRow && allTotalRow.c) || 0;

  if (q) {
    if (q.length < MIN_QUERY) {
      return json({ members: [], next_cursor: null, all_total: allTotal, online_count: await onlineCount(db) });
    }
    // LIKE treats % and _ as wildcards; a member typing them is searching for
    // the literal character, not asking for everyone.
    const like = `%${q.replace(/[\\%_]/g, (c) => '\\' + c)}%`;
    const { results } = await db.prepare(
      `SELECT ${FIELDS} FROM users u
       WHERE u.is_banned = 0${onlineWhere} AND u.username LIKE ? ESCAPE '\\'
       ORDER BY u.username COLLATE NOCASE ASC LIMIT ?`
    ).bind(like, SEARCH_RESULTS).all();
    return json({
      members: (results || []).map((m) => ({ ...m, online: !!m.online })),
      next_cursor: null,
      all_total: allTotal,
      online_count: await onlineCount(db),
    });
  }

  const cursor = parseInt(url.searchParams.get('cursor') || '', 10);
  const params = [];
  let where = 'u.is_banned = 0' + onlineWhere;
  if (cursor > 0) {
    where += ' AND u.id < ?';
    params.push(cursor);
  }
  params.push(PAGE_SIZE);

  const { results } = await db.prepare(
    `SELECT ${FIELDS} FROM users u WHERE ${where} ORDER BY u.id DESC LIMIT ?`
  ).bind(...params).all();

  const members = (results || []).map((m) => ({ ...m, online: !!m.online }));
  const totalRow = await db.prepare(
    `SELECT COUNT(*) AS c FROM users u WHERE u.is_banned = 0${onlineWhere}`
  ).first();

  return json({
    members,
    next_cursor: members.length === PAGE_SIZE ? members[members.length - 1].id : null,
    total: (totalRow && totalRow.c) || 0,
    all_total: allTotal,
    online_count: await onlineCount(db),
    me_id: user.id,
  });
}
