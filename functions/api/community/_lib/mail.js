import { randomToken } from './crypto.js';

// functions/api/community/_lib/mail.js
// The one place the site sends email from. Nothing else in the code knows which
// provider is in use: callers speak sendMail(env, { to, subject, text, html }).
//
// Configured entirely from the Cloudflare project's environment variables:
//   MAIL_PROVIDER=gmail   -> GMAIL_CLIENT_ID, GMAIL_CLIENT_SECRET, GMAIL_REFRESH_TOKEN
//                            (optionally GMAIL_FROM, defaults to nadyyossif@gmail.com)
//   MAIL_PROVIDER=apps_script -> MAIL_RELAY_URL, MAIL_RELAY_SECRET
//                            (a small Google Apps Script on the owner's account that
//                            calls MailApp; no OAuth client, nothing that expires)
//   MAIL_PROVIDER=brevo   -> BREVO_API_KEY (optionally BREVO_SENDER_EMAIL)
//   MAIL_PROVIDER=stub    -> sends nothing, reports success; only honoured when
//                            ALLOW_STUB=1, so no environment can quietly claim a
//                            code went out when nothing was sent
//
// With no MAIL_PROVIDER, or with the provider's own variables missing,
// mailConfigured() is false: nothing is attempted, and the site falls back to
// the admin handing over a reset link by hand.

const TOKEN_CACHE = { value: null, expiresAt: 0 };

// A raw non-ASCII display name in a header is what pushes mail into spam, so the
// name is RFC 2047 encoded the same way the Subject is.
const SENDER_NAME = 'في البرزخ';

export function mailConfigured(env) {
  const provider = String(env.MAIL_PROVIDER || '').trim().toLowerCase();
  // A stub reports success without sending anything, so it can never be the
  // provider unless someone has deliberately allowed it in this environment.
  if (provider === 'stub') return env.ALLOW_STUB === '1' ? 'stub' : null;
  if (provider === 'gmail') {
    return env.GMAIL_CLIENT_ID && env.GMAIL_CLIENT_SECRET && env.GMAIL_REFRESH_TOKEN ? 'gmail' : null;
  }
  if (provider === 'brevo') {
    return env.BREVO_API_KEY ? 'brevo' : null;
  }
  if (provider === 'apps_script') {
    return env.MAIL_RELAY_URL && env.MAIL_RELAY_SECRET ? 'apps_script' : null;
  }
  return null;
}

export function senderAddress(env) {
  return String(env.GMAIL_FROM || env.BREVO_SENDER_EMAIL || 'nadyyossif@gmail.com').trim();
}

export async function sendMail(env, { to, subject, text, html }) {
  const provider = mailConfigured(env);
  if (!provider) return { sent: false, reason: 'not-configured' };
  if (!to) return { sent: false, reason: 'no-recipient' };

  // One attempt, with a timeout generous enough for Google to start the script.
  // A retry inside the same request only doubles how long the member waits, and
  // it does not help: when the relay is slow, the first call is the one that
  // eventually lands, and a second one just queues behind it.
  const attempt = 1;
  try {
    if (provider === 'stub') {
      console.log('[mail stub] would send to', to, '|', subject);
      return { sent: true, provider, attempts: attempt };
    }
    if (provider === 'gmail') {
      await sendViaGmail(env, { to, subject, text, html });
    } else if (provider === 'apps_script') {
      await sendViaAppsScript(env, { to, subject, text, html });
    } else {
      await sendViaBrevo(env, { to, subject, text, html });
    }
    return { sent: true, provider, attempts: attempt };
  } catch (e) {
    const message = (e && e.message) || String(e);
    console.error('sendMail failed', provider, 'to', to, message);
    return { sent: false, provider, reason: 'send-failed', error: message, attempts: attempt };
  }
}

/* ------------------------------------------------------------------ gmail */

async function gmailAccessToken(env) {
  if (TOKEN_CACHE.value && TOKEN_CACHE.expiresAt > Date.now() + 60000) return TOKEN_CACHE.value;

  const res = await fetchWithTimeout('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      client_id: env.GMAIL_CLIENT_ID,
      client_secret: env.GMAIL_CLIENT_SECRET,
      refresh_token: env.GMAIL_REFRESH_TOKEN,
      grant_type: 'refresh_token',
    }),
  });
  if (!res.ok) {
    const detail = (await res.text()).slice(0, 200);
    throw new Error(`gmail token ${res.status}: ${detail}`);
  }
  const data = await res.json();
  TOKEN_CACHE.value = data.access_token;
  TOKEN_CACHE.expiresAt = Date.now() + (data.expires_in || 3500) * 1000;
  return TOKEN_CACHE.value;
}

function base64Utf8(value) {
  const bytes = new TextEncoder().encode(value);
  let binary = '';
  for (let i = 0; i < bytes.length; i++) binary += String.fromCharCode(bytes[i]);
  return btoa(binary);
}

function wrap76(b64) {
  return b64.replace(/(.{76})/g, '$1\r\n');
}

// A small multipart message: the same text twice, once as plain text and once
// as HTML, so no filter sees an HTML-only body. Every header is ASCII: the
// display name and the subject are RFC 2047 encoded, the addresses are bare,
// and Reply-To points back at the same mailbox.
function buildMime(env, { to, subject, text, html }) {
  const from = senderAddress(env);
  const plain = String(text || '').trim() || stripTags(html || '');
  const rich =
    html ||
    `<div dir="rtl" style="font-family:Arial,sans-serif;font-size:16px;line-height:1.9">${plain
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/\n/g, '<br>')}</div>`;
  const boundary = `barzakh-${randomToken(12)}`;
  const headers = [
    `From: =?UTF-8?B?${base64Utf8(SENDER_NAME)}?= <${from}>`,
    `Reply-To: <${from}>`,
    `To: <${to}>`,
    `Subject: =?UTF-8?B?${base64Utf8(subject)}?=`,
    `Date: ${new Date().toUTCString()}`,
    'MIME-Version: 1.0',
    `Content-Type: multipart/alternative; boundary="${boundary}"`,
  ];
  const body = [
    `--${boundary}`,
    'Content-Type: text/plain; charset="UTF-8"',
    'Content-Transfer-Encoding: base64',
    '',
    wrap76(base64Utf8(plain)),
    `--${boundary}`,
    'Content-Type: text/html; charset="UTF-8"',
    'Content-Transfer-Encoding: base64',
    '',
    wrap76(base64Utf8(rich)),
    `--${boundary}--`,
  ].join('\r\n');
  return `${headers.join('\r\n')}\r\n\r\n${body}`;
}

function stripTags(value) {
  return String(value || '').replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();
}

async function sendViaGmail(env, message) {
  const token = await gmailAccessToken(env);
  const raw = base64Utf8(buildMime(env, message))
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');

  const res = await fetchWithTimeout('https://gmail.googleapis.com/gmail/v1/users/me/messages/send', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ raw }),
  });
  if (!res.ok) {
    const detail = (await res.text()).slice(0, 200);
    throw new Error(`gmail send ${res.status}: ${detail}`);
  }
}

/* --------------------------------------------------------------- timeouts */

// A provider that never answers must not hold the request open for ever, but
// the ceiling has to be above Google's worst case: an Apps Script web app that
// is slow to start can take many seconds before it runs the script, and cutting
// it off early means the mail never goes out and nothing records why.
const PROVIDER_TIMEOUT_MS = 25000;

async function fetchWithTimeout(url, options = {}, ms = PROVIDER_TIMEOUT_MS) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), ms);
  try {
    return await fetch(url, { ...options, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

/* ------------------------------------------------------------ apps script */

// The relay is a Google Apps Script web app on the owner's own account, which
// calls MailApp. Google answers 200 even when the script refused, so the body
// decides: anything but {"ok":true} is a failed send, and the retry, the
// mail_failures row, the bell and the member-facing line all behave as they do
// for any other provider failure.
async function sendViaAppsScript(env, { to, subject, text, html }) {
  const url = String(env.MAIL_RELAY_URL || '').trim();
  const plain = String(text || '').trim() || stripTags(html || '');
  const res = await fetchWithTimeout(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      secret: env.MAIL_RELAY_SECRET,
      to,
      subject,
      text: plain,
      html: html || '',
      from_name: SENDER_NAME,
    }),
    redirect: 'follow',
  });
  const detail = (await res.text()).slice(0, 300);
  if (!res.ok) throw new Error(`relay ${res.status}: ${detail}`);
  let data = null;
  try {
    data = JSON.parse(detail);
  } catch {
    data = null;
  }
  if (!data || data.ok !== true) throw new Error(`relay refused: ${detail}`);
}

/* ------------------------------------------------------------------ brevo */

async function sendViaBrevo(env, { to, subject, text, html }) {
  const res = await fetchWithTimeout('https://api.brevo.com/v3/smtp/email', {
    method: 'POST',
    headers: {
      'api-key': env.BREVO_API_KEY,
      'Content-Type': 'application/json',
      Accept: 'application/json',
    },
    body: JSON.stringify({
      sender: { name: 'في البرزخ', email: senderAddress(env) },
      to: [{ email: to }],
      subject,
      textContent: text,
      htmlContent: html,
    }),
  });
  if (!res.ok) {
    const detail = (await res.text()).slice(0, 200);
    throw new Error(`brevo send ${res.status}: ${detail}`);
  }
}
