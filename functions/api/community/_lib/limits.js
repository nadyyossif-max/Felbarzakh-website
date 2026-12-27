// functions/api/community/_lib/limits.js
// Small counters in D1: "how many times did this key do that in the last
// window". They slow down the endpoints a stranger can call without an
// account (login, forgot-password) and the ones a member can repeat cheaply
// (ask for another code, upload an image).
//
// Like the rest of the community schema the table is created on first use, so
// a fresh database needs nothing from anyone.
//
// A counter that cannot be read or written never blocks the request. A
// database hiccup must not lock people out of their own accounts; the cost of
// failing open here is a missed limit for a few seconds, and the alternative
// is a site nobody can sign in to.

let schemaReady = null;

export function ensureLimitsSchema(db) {
  if (!schemaReady) {
    schemaReady = migrate(db).catch((e) => {
      schemaReady = null;
      throw e;
    });
  }
  return schemaReady;
}

async function migrate(db) {
  await db.prepare(`CREATE TABLE IF NOT EXISTS rate_events (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    bucket TEXT NOT NULL,
    at TEXT NOT NULL DEFAULT (datetime('now'))
  )`).run();
  await db.prepare('CREATE INDEX IF NOT EXISTS idx_rate_events_bucket ON rate_events(bucket, at)').run();
}

function windowSql(seconds) {
  // Only ever a whole number of seconds, never text from a request.
  const n = Math.max(1, Math.floor(Number(seconds) || 0));
  return `-${n} seconds`;
}

export async function tooMany(db, bucket, limit, windowSeconds) {
  try {
    await ensureLimitsSchema(db);
    const row = await db.prepare(
      `SELECT COUNT(*) AS c FROM rate_events
       WHERE bucket = ? AND at >= datetime('now', '${windowSql(windowSeconds)}')`
    ).bind(bucket).first();
    return !!(row && row.c >= limit);
  } catch (e) {
    console.error('rate check failed', e && e.message);
    return false;
  }
}

export async function note(db, bucket) {
  try {
    await ensureLimitsSchema(db);
    await db.prepare('INSERT INTO rate_events (bucket) VALUES (?)').bind(bucket).run();
    // Nothing older than a day is ever read again, so the table stays small.
    await db.prepare("DELETE FROM rate_events WHERE at < datetime('now', '-1 day')").run();
  } catch (e) {
    console.error('rate note failed', e && e.message);
  }
}

export async function clearBucket(db, bucket) {
  try {
    await ensureLimitsSchema(db);
    await db.prepare('DELETE FROM rate_events WHERE bucket = ?').bind(bucket).run();
  } catch (e) {
    console.error('rate clear failed', e && e.message);
  }
}
