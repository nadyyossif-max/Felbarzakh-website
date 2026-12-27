// functions/api/community/verify-email/resend.js
// POST -> mails a fresh 6-digit code to the signed-in member. One per minute,
// so a page left open cannot be used to hammer the mailbox.
import { getSessionUser } from '../_lib/crypto.js';
import { ensureRecoverySchema, issueCode, resendWaitSeconds } from '../_lib/recovery.js';
import { tooMany, note } from '../_lib/limits.js';
import { mailConfigured, sendMail } from '../_lib/mail.js';
import { verifyCodeEmail } from '../_lib/emails.js';
import { notifyMailFailure, recordMailFailureRow } from '../_lib/mail-alerts.js';

export async function onRequestPost(context) {
  const { request, env } = context;
  const db = env.DB;

  const user = await getSessionUser(request, db);
  if (!user) return json({ error: 'لازم تسجل دخول الأول.' }, 401);
  if (user.email_verified) return json({ ok: true, already: true }, 200);
  if (!mailConfigured(env)) {
    return json(
      { error: 'مقدرناش نبعت الكود دلوقتي. جرّب تاني بعد شوية.', no_mail: true },
      400
    );
  }

  try {
    await ensureRecoverySchema(db);

    // The minute cooldown is the first gate; this is the ceiling behind it, so
    // a page left open cannot turn into a stream of mail all evening.
    const bucket = `resend:verify:${user.id}`;
    if (await tooMany(db, bucket, 5, 3600)) {
      return json({ error: 'طلبت أكواد كتير في وقت قصير. استنى شوية وجرب تاني.' }, 429);
    }

    const wait = await resendWaitSeconds(db, user.id, 'verify');
    if (wait > 0) {
      return json({ error: `استنى ${wait} ثانية قبل ما تطلب كود تاني.`, wait_seconds: wait }, 429);
    }

    await note(db, bucket);
    const { code } = await issueCode(db, user.id, 'verify');
    const siteUrl = new URL(request.url).origin;
    const message = verifyCodeEmail({ username: user.username, code, siteUrl });
    const sent = await sendMail(env, { to: user.email, ...message });
    if (!sent.sent) {
      // Same record as a failed registration: a code that never went out has to
      // leave a trace the admin panel shows, whichever route asked for it.
      await recordMailFailureRow(db, {
        userId: user.id,
        username: user.username,
        email: user.email,
        kind: 'verify',
        mail: sent,
        host: new URL(request.url).host,
      });
      const notify = notifyMailFailure(env, db, {
        userId: user.id,
        username: user.username,
        email: user.email,
        kind: 'verify',
        result: sent,
      });
      if (context.waitUntil) context.waitUntil(notify); else await notify;
      return json(
        { error: 'مقدرناش نبعت الكود دلوقتي. جرّب تاني بعد شوية.', send_failed: true },
        502
      );
    }
    return json({ ok: true, to: user.email }, 200);
  } catch (e) {
    console.error('resend code failed', e);
    return json({ error: 'حصلت مشكلة، جرّب تاني.' }, 500);
  }
}

function json(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' },
  });
}
