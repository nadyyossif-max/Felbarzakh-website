// functions/api/callback.js
// GitHub redirects here after the user approves the app. We exchange the
// temporary "code" for a real access token, then hand it back to the
// Decap CMS admin tab using the postMessage protocol it expects.
export async function onRequest(context) {
  const { request, env } = context;
  const url = new URL(request.url);
  const code = url.searchParams.get('code');

  if (!code) {
    return new Response('لا يوجد كود تفويض (code) من GitHub.', { status: 400 });
  }

  // The secret can live in the project's environment or in the app_config
  // table. Reading both means the value can be set without rewriting every
  // other variable on the project.
  let clientSecret = String(env.GITHUB_CLIENT_SECRET || '').trim();
  if (!clientSecret && env.DB) {
    try {
      const row = await env.DB.prepare("SELECT value FROM app_config WHERE key = 'GITHUB_CLIENT_SECRET'").first();
      if (row && row.value) clientSecret = String(row.value).trim();
    } catch (e) {
      /* no table yet: fall through to the error below */
    }
  }
  if (!clientSecret) {
    return new Response('تسجيل الدخول بالجيت هاب مش مظبوط على السيرفر لسه (client secret ناقص).', { status: 500 });
  }

  const tokenResponse = await fetch('https://github.com/login/oauth/access_token', {
    method: 'POST',
    headers: {
      Accept: 'application/json',
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      client_id: env.GITHUB_CLIENT_ID,
      client_secret: clientSecret,
      code,
    }),
  });

  const tokenData = await tokenResponse.json();

  if (tokenData.error || !tokenData.access_token) {
    return new Response(
      'فشل تسجيل الدخول عبر GitHub: ' + (tokenData.error_description || tokenData.error || 'unknown error'),
      { status: 401 }
    );
  }

  const payload = JSON.stringify({ token: tokenData.access_token, provider: 'github' });

  const html = `<!DOCTYPE html>
<html>
<body>
<script>
(function() {
  function receiveMessage(e) {
    window.opener.postMessage(
      'authorization:github:success:${payload}',
      e.origin
    );
    window.removeEventListener('message', receiveMessage, false);
  }
  window.addEventListener('message', receiveMessage, false);
  window.opener.postMessage('authorizing:github', '*');
})();
</script>
تم تسجيل الدخول، تقدر تقفل الصفحة دي.
</body>
</html>`;

  return new Response(html, { headers: { 'Content-Type': 'text/html; charset=utf-8' } });
}
