// functions/api/community/_lib/dm-alerts.js
// An email alert when a member receives a private message.
//
// The rules this file enforces, in the order they are checked:
//   1. Only the live site sends. Preview deployments share the production
//      database, so a test message on a branch preview must never mail a real
//      member. Anything whose host is not the site's own host is skipped.
//   2. The recipient must have an address that was confirmed.
//   3. The recipient must not have turned these alerts off.
//   4. Nobody is emailed about a conversation they are looking at right now.
//   5. At most one alert per member per ALERT_WINDOW_MINUTES, so a back and
//      forth between two people does not turn into a mailbox full of them.
//
// Like the rest of the community schema, the tables are created on first use:
// there is no migration runner in this project.
import { sha256Hex } from './recovery.js';
import { randomToken } from './crypto.js';
import { sendMail, mailConfigured } from './mail.js';
import { dmAlertEmail } from './emails.js';

export const ALERT_WINDOW_MINUTES = 15;
// The chat page asks for new lines every 15 seconds, so a member who is really
// sitting in the conversation keeps this fresh. The window is deliberately
// longer than one poll: a slow phone must not tip it over into an email.
export const LOOKING_WINDOW_SECONDS = 120;
export const PREVIEW_CHARS = 80;

let schemaReady = null;

export function ensureAlertSchema(db) {
  if (!schemaReady) {
    schemaReady = migrate(db).catch((e) => {
      schemaReady = null;
      throw e;
    });
  }
  return schemaReady;
}

async function migrate(db) {
  // Who is looking at which conversation, and when they last looked.
  await db.prepare(`CREATE TABLE IF NOT EXISTS dm_presence (
    user_id INTEGER PRIMARY KEY,
    thread_id INTEGER NOT NULL,
    last_seen TEXT NOT NULL
  )`).run();

  // The last time each member was emailed about a message.
  await db.prepare(`CREATE TABLE IF NOT EXISTS dm_alert_state (
    user_id INTEGER PRIMARY KEY,
    last_sent_at TEXT NOT NULL
  )`).run();

  // One row per alert email that carried an unsubscribe link. Only the hash of
  // the token is kept, so a copy of the database cannot be used to switch off
  // somebody else's alerts. Several rows per member is fine: a link from an
  // older email keeps working.
  await db.prepare(`CREATE TABLE IF NOT EXISTS dm_alert_optouts (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL,
    token_hash TEXT NOT NULL UNIQUE,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  )`).run();
  await db.prepare('CREATE INDEX IF NOT EXISTS idx_dm_alert_optouts_user ON dm_alert_optouts(user_id)').run();

  // The preference itself. Default on: these alerts are the reason the member
  // hears about a message at all when the site is closed.
  try {
    await db.prepare('ALTER TABLE users ADD COLUMN dm_email_alerts INTEGER NOT NULL DEFAULT 1').run();
  } catch (e) {
    /* column already there */
  }
}

/* ---------------------------------------------------------------- presence */

// Called whenever a member opens or polls a conversation while the tab is in
// front of them. Best effort: a failed write must never break reading.
export async function markLookingAt(db, userId, threadId) {
  const id = parseInt(threadId, 10);
  if (!id) return;
  try {
    await db.prepare(
      `INSERT INTO dm_presence (user_id, thread_id, last_seen) VALUES (?, ?, datetime('now'))
       ON CONFLICT(user_id) DO UPDATE SET thread_id = excluded.thread_id, last_seen = datetime('now')`
    ).bind(userId, id).run();
  } catch (e) {
    console.error('presence write failed', e && e.message);
  }
}

export async function isLookingAt(db, userId, threadId) {
  const row = await db.prepare(
    `SELECT 1 AS ok FROM dm_presence
     WHERE user_id = ? AND thread_id = ?
       AND last_seen >= datetime('now', '-${LOOKING_WINDOW_SECONDS} seconds')`
  ).bind(userId, parseInt(threadId, 10)).first();
  return !!row;
}

/* ------------------------------------------------------------------- window */

// Takes the member's one alert for the current window. One statement, so two
// messages arriving together cannot both win it.
export async function claimAlertWindow(db, userId) {
  const result = await db.prepare(
    `INSERT INTO dm_alert_state (user_id, last_sent_at) VALUES (?, datetime('now'))
     ON CONFLICT(user_id) DO UPDATE SET last_sent_at = datetime('now')
     WHERE last_sent_at <= datetime('now', '-${ALERT_WINDOW_MINUTES} minutes')`
  ).bind(userId).run();
  return !!(result && result.meta && result.meta.changes === 1);
}

async function releaseAlertWindow(db, userId) {
  try {
    await db.prepare('DELETE FROM dm_alert_state WHERE user_id = ?').bind(userId).run();
  } catch (e) {
    /* nothing to release */
  }
}

/* --------------------------------------------------------------- opt-out */

export async function alertsEnabled(db, userId) {
  try {
    const row = await db.prepare('SELECT dm_email_alerts AS enabled FROM users WHERE id = ?').bind(userId).first();
    return !row || row.enabled === null || row.enabled === undefined ? true : !!row.enabled;
  } catch (e) {
    console.error('alert preference read failed', e && e.message);
    return false;
  }
}

export async function setAlertsEnabled(db, userId, enabled) {
  await db.prepare('UPDATE users SET dm_email_alerts = ? WHERE id = ?').bind(enabled ? 1 : 0, userId).run();
}

// A fresh link for this email. Older links keep working, so pruning only ever
// drops the ones nobody is going to open any more.
export async function issueOptOutUrl(env, db, userId, siteUrl) {
  const token = randomToken(32);
  await db.prepare('INSERT INTO dm_alert_optouts (user_id, token_hash) VALUES (?, ?)')
    .bind(userId, await sha256Hex(token)).run();
  await db.prepare(
    `DELETE FROM dm_alert_optouts
     WHERE user_id = ? AND id NOT IN (
       SELECT id FROM dm_alert_optouts WHERE user_id = ? ORDER BY id DESC LIMIT 5
     )`
  ).bind(userId, userId).run();
  return `${siteUrl}/api/community/alert-unsubscribe?t=${token}`;
}

// Whose link this is, without changing anything: the confirmation page uses it
// so a dead link says so straight away.
export async function findOptOutToken(db, token) {
  if (!token) return null;
  const row = await db.prepare('SELECT user_id FROM dm_alert_optouts WHERE token_hash = ?')
    .bind(await sha256Hex(String(token))).first();
  return row ? row.user_id : null;
}

// The token in the link decides whose alerts stop; nothing else in the request
// is trusted. Returns the member id, or null when the token is not one of ours.
export async function optOutByToken(db, token) {
  const userId = await findOptOutToken(db, token);
  if (!userId) return null;
  await setAlertsEnabled(db, userId, false);
  return userId;
}

/* ------------------------------------------------------------------ email */

export function siteOrigin(env) {
  return new URL(env.SITE_URL || 'https://felbarzakh-website.pages.dev').origin;
}

// The live site is the only place that mails members. Preview deployments run
// the same code against the same database, and a test message there must not
// reach anybody's inbox.
export function isLiveRequest(env, requestUrl) {
  try {
    return new URL(requestUrl).host === new URL(siteOrigin(env)).host;
  } catch (e) {
    return false;
  }
}

// One line of what was written: no paragraphs, no formatting, capped. The full
// message stays on the site.
export function previewLine(body) {
  // The preview is the one part of a private message that leaves the site, and
  // it leaves from the site's own address. Whoever writes the message decides
  // what lands in that mail, so anything that reads as a link, an address or a
  // handle is taken out before it goes: a member must not be able to put a
  // clickable destination or a phone number into mail that looks like ours.
  const text = String(body == null ? '' : body)
    .replace(/https?:\/\/\S+/gi, ' ')
    .replace(/\bwww\.\S+/gi, ' ')
    .replace(/\b(?:t\.me|wa\.me|telegram\.me|bit\.ly|tinyurl\.com|cutt\.ly)\S*/gi, ' ')
    .replace(/\b[\w.+-]+@[\w-]+\.[\w.]+\b/g, ' ')
    .replace(/\b@[A-Za-z0-9_]{2,}/g, ' ')
    .replace(/\+?\d[\d\s-]{6,}\d/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!text) return '…';
  if (text.length <= PREVIEW_CHARS) return text;
  return `${text.slice(0, PREVIEW_CHARS).trimEnd()}…`;
}

export async function sendMessageAlert(env, db, { threadId, toUserId, fromUsername, body, requestUrl }) {
  try {
    if (!isLiveRequest(env, requestUrl)) return { sent: false, reason: 'not-live-site' };
    if (!mailConfigured(env)) return { sent: false, reason: 'not-configured' };

    const row = await db.prepare(
      'SELECT id, username, email, email_verified, dm_email_alerts FROM users WHERE id = ? AND is_banned = 0'
    ).bind(toUserId).first();
    if (!row || !row.email) return { sent: false, reason: 'no-recipient' };
    if (!row.dm_email_alerts) return { sent: false, reason: 'opted-out' };
    if (!row.email_verified) return { sent: false, reason: 'unverified' };
    if (await isLookingAt(db, row.id, threadId)) return { sent: false, reason: 'reading' };
    if (!(await claimAlertWindow(db, row.id))) return { sent: false, reason: 'window' };

    const siteUrl = siteOrigin(env);
    const message = dmAlertEmail({
      username: row.username,
      fromUsername,
      preview: previewLine(body),
      url: `${siteUrl}/majlis-chat?u=${encodeURIComponent(fromUsername)}`,
      optOutUrl: await issueOptOutUrl(env, db, row.id, siteUrl),
      siteUrl,
    });

    const result = await sendMail(env, { to: row.email, ...message });
    // A provider hiccup should not cost the member the next 15 minutes of
    // alerts too, so the window is handed back when nothing went out.
    if (!result.sent) await releaseAlertWindow(db, row.id);
    return result;
  } catch (e) {
    console.error('message alert failed', e && e.message);
    return { sent: false, reason: 'error' };
  }
}
