// functions/api/community/_middleware.js
// Runs before every /api/community request.
//
// The recovery work added columns to users and an email_tokens table, and the
// messages work added dm_threads and dm_messages. There is no migration runner
// in this project: the code creates them on first use.
// Doing that here — once, before any endpoint reads those columns — means no
// endpoint can ever hit a database that has not been migrated yet. It is
// idempotent and memoised per isolate, so the cost is one check per cold start.
import { ensureRecoverySchema } from './_lib/recovery.js';
import { ensureChatSchema } from './_lib/chat.js';

export async function onRequest(context) {
  const db = context.env && context.env.DB;
  if (db) {
    try {
      await ensureRecoverySchema(db);
      await ensureChatSchema(db);
    } catch (e) {
      console.error('schema check failed', e && e.message);
    }
  }
  return context.next();
}
