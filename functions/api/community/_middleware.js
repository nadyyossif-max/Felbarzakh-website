// functions/api/community/_middleware.js
// Runs before every /api/community request.
//
// The recovery work added columns to users and an email_tokens table, the
// messages work added dm_threads and dm_messages, and the message-alert work
// added dm_presence, dm_alert_state, dm_alert_optouts and one users column,
// and the rooms work added rooms and room_messages.
// There is no migration runner in this project: the code creates them on first
// use.
// Doing that here — once, before any endpoint reads those columns — means no
// endpoint can ever hit a database that has not been migrated yet. It is
// idempotent and memoised per isolate, so the cost is one check per cold start.
import { ensureRecoverySchema } from './_lib/recovery.js';
import { ensureChatSchema } from './_lib/chat.js';
import { ensureAlertSchema } from './_lib/dm-alerts.js';
import { ensureRoomsSchema } from './_lib/rooms.js';

export async function onRequest(context) {
  const db = context.env && context.env.DB;
  if (db) {
    try {
      await ensureRecoverySchema(db);
      await ensureChatSchema(db);
      await ensureAlertSchema(db);
      await ensureRoomsSchema(db);
    } catch (e) {
      console.error('schema check failed', e && e.message);
    }
  }
  const response = await context.next();
  // Everything under here answers about a person: his session, his notebook,
  // his messages. None of it belongs in a cache, a shared proxy, or a history
  // entry someone else can read back.
  try {
    const headers = new Headers(response.headers);
    headers.set('Cache-Control', 'no-store');
    return new Response(response.body, { status: response.status, statusText: response.statusText, headers });
  } catch (e) {
    return response;
  }
}
