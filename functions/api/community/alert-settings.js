// functions/api/community/alert-settings.js
// The switch behind the message-alert emails, for the member who wants it
// without hunting for the link in an old email.
//
// GET   -> { enabled }
// PATCH { enabled: true | false } -> sets it
import { getSessionUser } from './_lib/crypto.js';
import { json } from './_lib/chat.js';
import { ensureAlertSchema, alertsEnabled, setAlertsEnabled } from './_lib/dm-alerts.js';

export async function onRequestGet(context) {
  const { request, env } = context;
  const db = env.DB;

  const user = await getSessionUser(request, db);
  if (!user) return json({ error: 'لازم تسجل دخول الأول.' }, 401);

  await ensureAlertSchema(db);
  return json({ enabled: await alertsEnabled(db, user.id) });
}

export async function onRequestPatch(context) {
  const { request, env } = context;
  const db = env.DB;

  const user = await getSessionUser(request, db);
  if (!user) return json({ error: 'لازم تسجل دخول الأول.' }, 401);

  let body;
  try {
    body = await request.json();
  } catch {
    return json({ error: 'بيانات غير صالحة.' }, 400);
  }
  if (typeof body.enabled !== 'boolean') return json({ error: 'بيانات غير صالحة.' }, 400);

  await ensureAlertSchema(db);
  await setAlertsEnabled(db, user.id, body.enabled);
  return json({ enabled: body.enabled });
}
