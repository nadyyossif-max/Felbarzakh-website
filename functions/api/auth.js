// functions/api/auth.js
// Where Decap CMS's "Login" button lands, inside a popup.
//
// The project used to hand the member off to GitHub and swap the returned code
// for a token with the OAuth app's client secret. That secret is not on the
// project any more, and only the owner can mint a new one, so the popup has a
// second way in: a member who is already signed in to the site as the owner is
// handed the repository token the site already keeps for uploads. Nobody else
// gets anything, and if the OAuth secret is ever put back, the GitHub hand-off
// takes over again on its own.
import { getSessionUser } from './community/_lib/crypto.js';

const PAGE = (token) => {
  const payload = JSON.stringify(JSON.stringify({ token, provider: 'github' }));
  return `<!DOCTYPE html>
<html lang="ar" dir="rtl">
<body>
<script>
(function() {
  var payload = ${payload};
  function receiveMessage(e) {
    window.opener.postMessage('authorization:github:success:' + payload, e.origin);
    window.removeEventListener('message', receiveMessage, false);
  }
  window.addEventListener('message', receiveMessage, false);
  window.opener.postMessage('authorizing:github', '*');
})();
</script>
تم تسجيل الدخول، تقدر تقفل الصفحة دي.
</body>
</html>`;
};

export async function onRequest(context) {
  const { request, env } = context;
  const url = new URL(request.url);

  // A configured OAuth secret means the original GitHub hand-off is available.
  let clientSecret = String(env.GITHUB_CLIENT_SECRET || '').trim();
  if (!clientSecret && env.DB) {
    try {
      const row = await env.DB.prepare("SELECT value FROM app_config WHERE key = 'GITHUB_CLIENT_SECRET'").first();
      if (row && row.value) clientSecret = String(row.value).trim();
    } catch (e) { /* no table yet */ }
  }
  if (clientSecret && env.GITHUB_CLIENT_ID) {
    const redirectUri = `${url.origin}/api/callback`;
    const githubAuthUrl =
      `https://github.com/login/oauth/authorize` +
      `?client_id=${encodeURIComponent(env.GITHUB_CLIENT_ID)}` +
      `&redirect_uri=${encodeURIComponent(redirectUri)}` +
      `&scope=repo,user`;
    return Response.redirect(githubAuthUrl, 302);
  }

  // Otherwise the owner's site session is the proof, and the token the site
  // already uses to commit uploads is what the editor gets.
  const token = String(env.GITHUB_UPLOAD_TOKEN || '').trim();
  const user = env.DB ? await getSessionUser(request, env.DB) : null;
  if (!user || !user.is_admin || !token) {
    return Response.redirect(`${url.origin}/majlis?admin=1`, 302);
  }

  return new Response(PAGE(token), {
    headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' },
  });
}
