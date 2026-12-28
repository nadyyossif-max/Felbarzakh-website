// functions/api/community/_lib/recovery.js
// Account recovery and email confirmation: one-time tokens and codes.
//
// This project has no migration runner — the tables were created in the
// Cloudflare console — so the schema this needs is created the first time a
// request asks for it. Every statement is idempotent and the work happens once
// per Worker isolate. Running the same DDL by hand in the D1 console is
// equivalent and harmless.
//
// Nothing reversible is stored: a link token and a 6-digit code are kept only as
// SHA-256 hashes, so a copy of the database cannot be used to reset a password.
// Codes are bound to the user id before hashing, so a code only fits its owner.

import { randomToken } from './crypto.js';

export const RESET_TTL_MINUTES = 60;
export const CODE_TTL_MINUTES = 15;
export const CODE_MAX_ATTEMPTS = 5;
export const RESEND_COOLDOWN_SECONDS = 60;

let schemaReady = null;

export function ensureRecoverySchema(db) {
  if (!schemaReady) {
    schemaReady = migrate(db).catch((e) => {
      schemaReady = null;
      throw e;
    });
  }
  return schemaReady;
}

async function migrate(db) {
  await db.prepare(`CREATE TABLE IF NOT EXISTS email_tokens (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL,
    kind TEXT NOT NULL,
    token_hash TEXT UNIQUE,
    code_hash TEXT,
    attempts INTEGER NOT NULL DEFAULT 0,
    expires_at TEXT NOT NULL,
    used_at TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  )`).run();
  await db.prepare('CREATE INDEX IF NOT EXISTS idx_email_tokens_user ON email_tokens(user_id, kind)').run();
  await db.prepare('CREATE INDEX IF NOT EXISTS idx_email_tokens_expires ON email_tokens(expires_at)').run();

  // Every send that failed after its retry, so a silent mail failure has a
  // visible record the owner can see in the admin panel instead of vanishing
  // into a log nobody reads.
  await db.prepare(`CREATE TABLE IF NOT EXISTS mail_failures (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER,
    username TEXT,
    email TEXT NOT NULL,
    kind TEXT NOT NULL,
    provider TEXT,
    attempts INTEGER NOT NULL DEFAULT 0,
    error TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    resolved_at TEXT
  )`).run();
  await db.prepare('CREATE INDEX IF NOT EXISTS idx_mail_failures_open ON mail_failures(resolved_at)').run();

  // Accounts that already exist were created before any email was ever
  // confirmed, so they are marked verified in the same breath as the column is
  // added. The ALTER succeeds exactly once, which is what keeps this a
  // one-time backfill instead of something that runs on every cold start.
  let added = false;
  try {
    await db.prepare('ALTER TABLE users ADD COLUMN email_verified INTEGER NOT NULL DEFAULT 0').run();
    added = true;
  } catch (e) {
    /* column already there */
  }
  try {
    await db.prepare('ALTER TABLE users ADD COLUMN email_verified_at TEXT').run();
  } catch (e) {
    /* column already there */
  }
  if (added) {
    await db.prepare("UPDATE users SET email_verified = 1, email_verified_at = datetime('now')").run();
  }

  // Whether the one-time offer to set a password has been answered. It is
  // recorded so the offer cannot come back after the member waves it away.
  try {
    await db.prepare('ALTER TABLE users ADD COLUMN password_prompt_dismissed INTEGER NOT NULL DEFAULT 0').run();
  } catch (e) {
    /* column already there */
  }
}

export async function sha256Hex(value) {
  const data = new TextEncoder().encode(String(value));
  const digest = await crypto.subtle.digest('SHA-256', data);
  return Array.from(new Uint8Array(digest)).map((b) => b.toString(16).padStart(2, '0')).join('');
}

/* ------------------------------------------------------------------ links */

// One live link per purpose: issuing a new one retires the old ones, so a
// member who asks twice does not leave a working link behind.
export async function issueToken(db, userId, kind, ttlMinutes) {
  await db.prepare(
    "UPDATE email_tokens SET used_at = datetime('now') WHERE user_id = ? AND kind = ? AND used_at IS NULL"
  ).bind(userId, kind).run();

  const token = randomToken(32);
  const tokenHash = await sha256Hex(token);
  const expiresAt = new Date(Date.now() + ttlMinutes * 60 * 1000).toISOString();
  await db.prepare(
    'INSERT INTO email_tokens (user_id, kind, token_hash, expires_at) VALUES (?, ?, ?, ?)'
  ).bind(userId, kind, tokenHash, expiresAt).run();
  return { token, expiresAt };
}

// Returns the token row when it is the right kind, unused and not expired.
export async function findToken(db, token, kind) {
  if (!token) return null;
  const tokenHash = await sha256Hex(token);
  const row = await db.prepare(
    `SELECT id, user_id, expires_at FROM email_tokens
     WHERE token_hash = ? AND kind = ? AND used_at IS NULL`
  ).bind(tokenHash, kind).first();
  if (!row) return null;
  if (new Date(row.expires_at) < new Date()) return null;
  return row;
}

export async function consumeToken(db, id) {
  await db.prepare("UPDATE email_tokens SET used_at = datetime('now') WHERE id = ?").bind(id).run();
}

/* ------------------------------------------------------------------ codes */

function sixDigits() {
  const bytes = new Uint32Array(1);
  crypto.getRandomValues(bytes);
  return String(bytes[0] % 1000000).padStart(6, '0');
}

async function codeHashFor(userId, code) {
  return sha256Hex(`${userId}:${code}`);
}

// The signup confirmation code: 6 digits, 15 minutes, 5 tries, one live code.
export async function issueCode(db, userId, kind, ttlMinutes = CODE_TTL_MINUTES) {
  await db.prepare(
    "UPDATE email_tokens SET used_at = datetime('now') WHERE user_id = ? AND kind = ? AND used_at IS NULL"
  ).bind(userId, kind).run();

  const code = sixDigits();
  const expiresAt = new Date(Date.now() + ttlMinutes * 60 * 1000).toISOString();
  await db.prepare(
    'INSERT INTO email_tokens (user_id, kind, code_hash, expires_at) VALUES (?, ?, ?, ?)'
  ).bind(userId, kind, await codeHashFor(userId, code), expiresAt).run();
  return { code, expiresAt };
}

// Where a code is wrong, the attempt is counted, so a 6-digit code cannot be
// guessed by brute force inside its 15 minutes.
export async function checkCode(db, userId, code, kind) {
  const clean = String(code || '').replace(/\D/g, '');
  if (clean.length !== 6) return { ok: false, reason: 'format' };

  const row = await db.prepare(
    `SELECT id, code_hash, attempts, expires_at FROM email_tokens
     WHERE user_id = ? AND kind = ? AND used_at IS NULL ORDER BY id DESC LIMIT 1`
  ).bind(userId, kind).first();

  if (!row) return { ok: false, reason: 'none' };
  if (new Date(row.expires_at) < new Date()) return { ok: false, reason: 'expired' };
  if (row.attempts >= CODE_MAX_ATTEMPTS) return { ok: false, reason: 'attempts' };

  const expected = await codeHashFor(userId, clean);
  if (expected !== row.code_hash) {
    await db.prepare('UPDATE email_tokens SET attempts = attempts + 1 WHERE id = ?').bind(row.id).run();
    return { ok: false, reason: 'wrong', attemptsLeft: Math.max(0, CODE_MAX_ATTEMPTS - row.attempts - 1) };
  }

  await consumeToken(db, row.id);
  return { ok: true };
}

// Seconds left before another code may be requested, 0 when it is fine now.
export async function resendWaitSeconds(db, userId, kind) {
  const row = await db.prepare(
    `SELECT created_at FROM email_tokens WHERE user_id = ? AND kind = ?
     ORDER BY id DESC LIMIT 1`
  ).bind(userId, kind).first();
  if (!row || !row.created_at) return 0;
  const created = new Date(row.created_at.replace(' ', 'T') + 'Z');
  const waited = (Date.now() - created.getTime()) / 1000;
  return waited >= RESEND_COOLDOWN_SECONDS ? 0 : Math.ceil(RESEND_COOLDOWN_SECONDS - waited);
}

export async function markVerified(db, userId) {
  await db.prepare(
    "UPDATE users SET email_verified = 1, email_verified_at = datetime('now') WHERE id = ?"
  ).bind(userId).run();
}

/* ----------------------------------------------------------- mail failures */

// One row per failed send, after the retry. Kept until an admin marks it done.
export async function recordMailFailure(db, { userId, username, email, kind, provider, attempts, error }) {
  await db.prepare(
    `INSERT INTO mail_failures (user_id, username, email, kind, provider, attempts, error)
     VALUES (?, ?, ?, ?, ?, ?, ?)`
  ).bind(userId || null, username || null, String(email || ''), kind || 'verify', provider || null, attempts || 0, String(error || '').slice(0, 500)).run();
}

export async function openMailFailures(db, limit = 50) {
  const { results } = await db.prepare(
    `SELECT id, user_id, username, email, kind, provider, attempts, error, created_at
     FROM mail_failures WHERE resolved_at IS NULL ORDER BY id DESC LIMIT ?`
  ).bind(limit).all();
  return results || [];
}
