// functions/api/community/_lib/recovery.js
// Account recovery: one-time tokens for a password reset (and, later, for the
// email confirmation on signup).
//
// This project has no migration runner — the tables were created in the
// Cloudflare console — so the schema this needs is created the first time a
// request asks for it. Every statement is idempotent and the work happens once
// per Worker isolate. Running the same DDL by hand in the D1 console is
// equivalent and harmless.
//
// A token is a 32-byte random hex string. Only its SHA-256 hash is stored, so
// the database never holds anything that can be used to reset a password.

import { randomToken } from './crypto.js';

export const RESET_TTL_MINUTES = 60;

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
    token_hash TEXT NOT NULL UNIQUE,
    code_hash TEXT,
    attempts INTEGER NOT NULL DEFAULT 0,
    expires_at TEXT NOT NULL,
    used_at TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  )`).run();
  await db.prepare('CREATE INDEX IF NOT EXISTS idx_email_tokens_user ON email_tokens(user_id, kind)').run();
  await db.prepare('CREATE INDEX IF NOT EXISTS idx_email_tokens_expires ON email_tokens(expires_at)').run();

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
}

export async function sha256Hex(value) {
  const data = new TextEncoder().encode(String(value));
  const digest = await crypto.subtle.digest('SHA-256', data);
  return Array.from(new Uint8Array(digest)).map((b) => b.toString(16).padStart(2, '0')).join('');
}

// One live token per purpose: issuing a new one retires the old ones, so a
// member who asks twice does not leave a working link behind.
export async function issueToken(db, userId, kind, ttlMinutes) {
  await db.prepare(
    'UPDATE email_tokens SET used_at = datetime(\'now\') WHERE user_id = ? AND kind = ? AND used_at IS NULL'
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
