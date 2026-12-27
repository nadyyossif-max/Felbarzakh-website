// functions/api/community/_lib/mail.js
// The single seam where the site would send email from.
//
// Phase 0 of account recovery deliberately sends nothing: the admin hands the
// reset link over by hand. When the sending provider is decided, this is the
// only file that changes — the caller already speaks this shape:
//
//   await sendMail(env, { to, subject, text, html });
//
// Configure it with MAIL_PROVIDER plus that provider's own key in the
// Cloudflare project's environment variables. The provider branches (a Gmail
// API refresh token, a transactional provider's HTTP API) go here and nowhere
// else, so the rest of the code never learns which one is in use.

export async function sendMail(env, { to, subject, text, html }) {
  const provider = String(env.MAIL_PROVIDER || '').trim().toLowerCase();
  if (!provider) {
    return { sent: false, reason: 'no-provider' };
  }
  return { sent: false, reason: 'provider-not-wired:' + provider };
}
