// functions/api/community/users/[username].js
// GET -> public profile for a username: basic info + stats + their recent posts.
// Never exposes email, password data, or any private field.
//
// Pages hands a path segment over exactly as it arrived in the URL, still
// percent-encoded. The profile link encodes the name so that Arabic usernames
// survive the trip, which means the endpoint has to decode it again: without
// that, "يوسف" arrived as "%D9%8A%D9%88%D8%B3%D9%81" and matched nobody, and
// every member whose name is not plain ASCII looked like a missing profile.
import { ensurePresence, onlineFlagSQL } from '../_lib/presence.js';

export async function onRequestGet(context) {
  const { params, env } = context;
  const db = env.DB;
  await ensurePresence(db);
  const username = decodeSegment(params.username);
  if (!username) return json({ error: 'اسم مستخدم غير صالح.' }, 400);

  let user = await db.prepare(
    `SELECT id, username, avatar_url, bio, created_at, reputation, is_admin,
            ${onlineFlagSQL('users.id')} AS online
     FROM users WHERE username = ? AND is_banned = 0`
  ).bind(username).first();
  // A link that was typed or pasted by hand can differ only in case.
  if (!user) {
    user = await db.prepare(
      `SELECT id, username, avatar_url, bio, created_at, reputation, is_admin,
              ${onlineFlagSQL('users.id')} AS online
       FROM users WHERE username = ? COLLATE NOCASE AND is_banned = 0`
    ).bind(username).first();
  }
  if (!user) return json({ error: 'المستخدم غير موجود.' }, 404);

  const { results: badges } = await db.prepare(
    'SELECT badge_key, earned_at FROM user_badges WHERE user_id = ? ORDER BY id ASC'
  ).bind(user.id).all();

  const { results: posts } = await db.prepare(
    `SELECT p.id, p.title, p.category, p.created_at,
            (SELECT COUNT(*) FROM likes WHERE target_type='post' AND target_id=p.id) AS like_count,
            (SELECT COUNT(*) FROM comments WHERE post_id=p.id AND is_hidden=0) AS comment_count
     FROM posts p
     WHERE p.user_id = ? AND p.is_hidden = 0
     ORDER BY p.id DESC LIMIT 20`
  ).bind(user.id).all();

  const postsCountRow = await db.prepare(
    'SELECT COUNT(*) AS c FROM posts WHERE user_id = ? AND is_hidden = 0'
  ).bind(user.id).first();

  const commentsCountRow = await db.prepare(
    'SELECT COUNT(*) AS c FROM comments WHERE user_id = ? AND is_hidden = 0'
  ).bind(user.id).first();

  // reactions this user has RECEIVED, across all their posts and comments
  const reactionsReceivedRow = await db.prepare(
    `SELECT COUNT(*) AS c FROM likes l
     WHERE (l.target_type = 'post' AND l.target_id IN (SELECT id FROM posts WHERE user_id = ?))
        OR (l.target_type = 'comment' AND l.target_id IN (SELECT id FROM comments WHERE user_id = ?))`
  ).bind(user.id, user.id).first();

  const stats = {
    posts_count: postsCountRow.c,
    comments_count: commentsCountRow.c,
    reactions_received: reactionsReceivedRow.c,
  };

  return json({ user: user ? { ...user, online: !!user.online } : user, stats, posts, badges });
}

// A path segment as Pages delivers it: still encoded. Decoding a name that
// needs no decoding is a no-op, and a malformed one is used as it came.
function decodeSegment(value) {
  const raw = String(value == null ? '' : value).trim();
  if (!raw) return '';
  try {
    return decodeURIComponent(raw).trim();
  } catch (e) {
    return raw;
  }
}

function json(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8' },
  });
}
