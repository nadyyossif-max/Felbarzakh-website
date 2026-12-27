// functions/api/community/alert-unsubscribe.js
// The link at the bottom of a message alert.
//
// GET  ?t=<token> -> a page that asks once, with a button
// POST t=<token>  -> switches that member's alerts off and says so
//
// The change happens on the POST, not on the GET: mail scanners and link
// previews open links by themselves, and nobody should lose their alerts
// because a robot fetched the page.
import { ensureAlertSchema, findOptOutToken, optOutByToken } from './_lib/dm-alerts.js';

function page({ title, heading, body, form }) {
  return new Response(`<!DOCTYPE html>
<html lang="ar" dir="rtl">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>${title} | مجلس البرزخ</title>
<meta name="robots" content="noindex">
<link rel="icon" href="/images/logo.jpg">
<link rel="preconnect" href="https://fonts.googleapis.com">
<link href="https://fonts.googleapis.com/css2?family=Cairo:wght@300;400;600;700&display=swap" rel="stylesheet">
<style>
  :root{ --black:#050505; --panel:#0e0e0e; --gold:#c9a876; --gold-dim:#8a734f; --text:#ece7dc; }
  body{margin:0; min-height:100vh; display:flex; align-items:center; justify-content:center;
       background:radial-gradient(ellipse 1100px 640px at 50% -10%, var(--panel) 0%, var(--black) 68%) var(--black);
       color:var(--text); font-family:'Cairo',sans-serif; padding:24px;}
  .card{max-width:440px; width:100%; background:rgba(14,14,14,.9); border:1px solid rgba(201,168,118,.18);
        border-radius:14px; padding:26px 24px; text-align:center;}
  h1{font-size:1.15rem; margin:0 0 12px; font-weight:600;}
  p{font-size:.92rem; line-height:1.9; color:#cfc9bd; margin:0 0 18px;}
  button{background:var(--gold); color:#111; border:0; border-radius:9px; padding:11px 26px;
         font-family:inherit; font-size:.95rem; font-weight:700; cursor:pointer;}
  a{color:var(--gold); text-decoration:none; font-size:.88rem;}
  .logo{font-size:12px; color:var(--gold-dim); margin-bottom:14px;}
</style>
</head>
<body>
  <div class="card">
    <div class="logo">مجلس البرزخ</div>
    <h1>${heading}</h1>
    <p>${body}</p>
    ${form || ''}
    <a href="/majlis-chat">الرسائل</a>
  </div>
</body>
</html>`, {
    status: 200,
    headers: {
      'Content-Type': 'text/html; charset=utf-8',
      'Cache-Control': 'no-store',
      'X-Robots-Tag': 'noindex',
      'Referrer-Policy': 'no-referrer',
    },
  });
}

export async function onRequestGet(context) {
  const { request, env } = context;
  const token = new URL(request.url).searchParams.get('t') || '';
  await ensureAlertSchema(env.DB);
  if (!(await findOptOutToken(env.DB, token))) {
    return page({
      title: 'اللينك مش شغال',
      heading: 'اللينك مش شغال',
      body: 'اللينك ده ناقص أو قديم. تقدر توقف إشعارات الرسائل من صفحة الرسائل نفسها.',
    });
  }
  return page({
    title: 'إيقاف إشعارات الرسائل',
    heading: 'توقف إشعارات الرسائل؟',
    body: 'هنبطل نبعتلك إيميل لما حد يبعتلك رسالة. الرسائل نفسها هتفضل زي ما هي، وهتلاقيها في صفحة الرسائل. وتقدر ترجّع الإشعارات في أي وقت من نفس الصفحة.',
    form: `<form method="POST" action="/api/community/alert-unsubscribe">
      <input type="hidden" name="t" value="${String(token).replace(/[^a-zA-Z0-9]/g, '')}">
      <button type="submit">أوقف الإشعارات</button>
    </form>`,
  });
}

export async function onRequestPost(context) {
  const { request, env } = context;
  const db = env.DB;

  let token = '';
  try {
    const form = await request.formData();
    token = String(form.get('t') || '');
  } catch (e) {
    try {
      const body = await request.json();
      token = String(body.t || '');
    } catch (e2) {
      token = '';
    }
  }
  if (!token) token = new URL(request.url).searchParams.get('t') || '';

  await ensureAlertSchema(db);
  const userId = await optOutByToken(db, token);
  if (!userId) {
    return page({
      title: 'اللينك مش شغال',
      heading: 'اللينك مش شغال',
      body: 'اللينك ده مش من عندنا أو اتغيّر. تقدر توقف إشعارات الرسائل من صفحة الرسائل نفسها.',
    });
  }
  return page({
    title: 'تم',
    heading: 'وقفنا الإشعارات',
    body: 'مش هتوصلك إيميلات عن الرسائل الجديدة. لو غيرت رأيك، تقدر ترجّعها من صفحة الرسائل.',
  });
}
