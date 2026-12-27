// functions/api/community/verify-email/index.js
// POST { code } -> confirms the signed-in member's email with the 6-digit code
// that was mailed at signup. Six digits, 15 minutes, five tries, one live code.
import { getSessionUser } from '../_lib/crypto.js';
import { ensureRecoverySchema, checkCode, markVerified } from '../_lib/recovery.js';

export async function onRequestPost(context) {
  const { request, env } = context;
  const db = env.DB;

  const user = await getSessionUser(request, db);
  if (!user) return json({ error: 'لازم تسجل دخول الأول.' }, 401);
  if (user.email_verified) return json({ ok: true, already: true }, 200);

  let body = {};
  try {
    body = await request.json();
  } catch {
    return json({ error: 'بيانات غير صالحة.' }, 400);
  }

  try {
    await ensureRecoverySchema(db);
    const result = await checkCode(db, user.id, body.code, 'verify');

    if (result.ok) {
      await markVerified(db, user.id);
      return json({ ok: true }, 200);
    }
    if (result.reason === 'expired') {
      return json({ error: 'الكود انتهت صلاحيته. اطلب كود جديد.', expired: true }, 400);
    }
    if (result.reason === 'attempts') {
      return json({ error: 'جرّبت كتير. اطلب كود جديد.', expired: true }, 429);
    }
    if (result.reason === 'none') {
      return json({ error: 'مفيش كود مبعوت. اطلب كود جديد.', expired: true }, 400);
    }
    if (result.reason === 'format') {
      return json({ error: 'الكود 6 أرقام.', format: true }, 400);
    }
    return json(
      { error: `الكود مش صح. فاضل ${result.attemptsLeft} محاولة.`, attempts_left: result.attemptsLeft },
      400
    );
  } catch (e) {
    console.error('verify email failed', e);
    return json({ error: 'حصلت مشكلة، جرّب تاني.' }, 500);
  }
}

function json(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' },
  });
}
