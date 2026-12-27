// functions/api/community/_lib/emails.js
// The two emails the forum sends, in the site's voice: short, Arabic, one
// code or one link, no images, no tracking. Plain text and HTML both.
import { RESET_TTL_MINUTES, CODE_TTL_MINUTES } from './recovery.js';

export function verifyCodeEmail({ username, code, siteUrl }) {
  const subject = 'كود تأكيد بريدك | مجلس البرزخ';
  const text = [
    `أهلًا ${username}،`,
    '',
    `كود تأكيد بريدك في مجلس البرزخ: ${code}`,
    `الكود صالح ${CODE_TTL_MINUTES} دقيقة.`,
    '',
    `لو مش إنت اللي سجّلت، تجاهل الرسالة دي.`,
    '',
    siteUrl,
  ].join('\n');
  return { subject, text, html: htmlBody(subject, text, code) };
}

export function resetCodeEmail({ username, code, siteUrl }) {
  const subject = 'كود إعادة تعيين كلمة المرور | مجلس البرزخ';
  const text = [
    `أهلًا ${username}،`,
    '',
    `وصلنا طلب لإعادة تعيين كلمة المرور بتاعتك في مجلس البرزخ.`,
    '',
    `كود إعادة التعيين: ${code}`,
    '',
    `ارجع لمجلس البرزخ، من صفحة الدخول اضغط «نسيت كلمة المرور؟»، اكتب بريدك، وحط الكود ده مع كلمة المرور الجديدة.`,
    `الكود صالح ${CODE_TTL_MINUTES} دقيقة، وبعد ما تحط كلمة المرور الجديدة كل الأجهزة اللي داخلة بحسابك هتخرج.`,
    '',
    `لو مش إنت اللي طلبت، متعملش حاجة، ومحصلش أي تغيير.`,
    '',
    siteUrl,
  ].join('\n');
  return { subject, text, html: htmlBody(subject, text, code) };
}

export function resetLinkEmail({ username, url, siteUrl }) {
  const subject = 'لينك إعادة تعيين كلمة المرور | مجلس البرزخ';
  const text = [
    `أهلًا ${username}،`,
    '',
    `وصلنا طلب لإعادة تعيين كلمة المرور بتاعتك في مجلس البرزخ.`,
    `افتح اللينك ده وحط كلمة مرور جديدة:`,
    url,
    '',
    `اللينك صالح ${RESET_TTL_MINUTES} دقيقة وباستخدام واحد بس. لما تحط كلمة المرور الجديدة، كل الأجهزة اللي داخلة بحسابك هتخرج.`,
    '',
    `لو مش إنت اللي طلبت، متعملش حاجة، ومحصلش أي تغيير.`,
    '',
    siteUrl,
  ].join('\n');
  return { subject, text, html: htmlBody(subject, text, null, url) };
}

function htmlBody(subject, text, code, link) {
  const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const lines = text
    .split('\n')
    .map((line) => {
      if (!line.trim()) return '<div style="height:10px"></div>';
      if (code && line.includes(code)) {
        return `<div style="font-size:26px;letter-spacing:8px;font-weight:700;color:#111;margin:14px 0;direction:ltr;text-align:center">${esc(code)}</div>`;
      }
      if (link && line.trim() === link) {
        return `<div style="margin:16px 0"><a href="${esc(link)}" style="display:inline-block;background:#c9a876;color:#111;padding:12px 22px;border-radius:8px;text-decoration:none;font-weight:700">إعادة تعيين كلمة المرور</a></div>`;
      }
      return `<div style="margin:6px 0">${esc(line)}</div>`;
    })
    .join('');
  return `<div dir="rtl" style="font-family:Arial,'Segoe UI',sans-serif;font-size:16px;line-height:1.9;color:#222;max-width:520px">
  <div style="font-size:13px;color:#8a734f;margin-bottom:12px">مجلس البرزخ</div>
  <div style="font-size:19px;font-weight:700;margin-bottom:14px">${esc(subject)}</div>
  ${lines}
</div>`;
}

/* ------------------------------------------------- a private message arrived */

// The alert for a new private message. It says who wrote and shows one line of
// what they wrote — never the whole message, never the sender's address — and
// carries the one link that matters plus a way to stop these alerts.
export function dmAlertEmail({ username, fromUsername, preview, url, optOutUrl, siteUrl }) {
  const subject = `رسالة جديدة من ${fromUsername} | مجلس البرزخ`;
  const text = [
    `أهلًا ${username}،`,
    '',
    `${fromUsername} بعتلك رسالة في مجلس البرزخ:`,
    `«${preview}»`,
    '',
    `افتح المحادثة ورد عليه: ${url}`,
    '',
    `وصلتك الرسالة دي لأنك مفعّل إشعارات الرسائل في مجلس البرزخ.`,
    `لو مش عايز الإشعارات دي، اضغط هنا وهتقف على طول: ${optOutUrl}`,
    '',
    siteUrl,
  ].join('\n');
  return { subject, text, html: alertHtml({ subject, username, fromUsername, preview, url, optOutUrl }) };
}

function alertHtml({ subject, username, fromUsername, preview, url, optOutUrl }) {
  const esc = (s) => String(s == null ? '' : s)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
  return `<div dir="rtl" style="font-family:Arial,'Segoe UI',Tahoma,sans-serif;font-size:16px;line-height:1.9;color:#222;max-width:520px;margin:0 auto;padding:4px">
  <div style="font-size:13px;color:#8a734f;margin-bottom:12px">مجلس البرزخ</div>
  <div style="font-size:19px;font-weight:700;margin-bottom:10px">${esc(subject)}</div>
  <div style="margin:0 0 14px">أهلًا ${esc(username)}، <b>${esc(fromUsername)}</b> بعتلك رسالة:</div>
  <div style="border-right:3px solid #c9a876;background:#faf7f1;padding:12px 14px;margin:0 0 20px;border-radius:6px;color:#333">«${esc(preview)}»</div>
  <div style="margin:0 0 22px"><a href="${esc(url)}" style="display:inline-block;background:#c9a876;color:#111;padding:12px 24px;border-radius:8px;text-decoration:none;font-weight:700">افتح المحادثة</a></div>
  <div style="font-size:13px;line-height:1.8;color:#777;border-top:1px solid #eee;padding-top:12px">
    وصلتك الرسالة دي لأنك مفعّل إشعارات الرسائل في مجلس البرزخ.<br>
    <a href="${esc(optOutUrl)}" style="color:#8a734f">إيقاف الإشعارات دي</a>
  </div>
</div>`;
}
