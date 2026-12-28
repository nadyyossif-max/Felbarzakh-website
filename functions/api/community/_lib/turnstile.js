// functions/api/community/_lib/turnstile.js
// Verifies a Turnstile token against Cloudflare's siteverify endpoint.
// Never throws. The detailed form says why a check failed, because the two
// failures are not the same thing: "Cloudflare said no" is a bot signal, while
// "Cloudflare could not be asked" is an outage on somebody else's side and
// must not lock a person out of their own site.
//   ok: true                 the token was verified
//   reason 'no-token'        the browser sent nothing
//   reason 'rejected'        Cloudflare answered and said no; codes says why
//   reason 'unreachable'     Cloudflare could not be asked at all
export async function verifyTurnstileDetailed(token, secretKey, remoteIp) {
  if (!token || !secretKey) return { ok: false, reason: 'no-token', codes: [] };

  const body = new URLSearchParams();
  body.set('secret', secretKey);
  body.set('response', token);
  if (remoteIp) body.set('remoteip', remoteIp);

  let data;
  try {
    const res = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', {
      method: 'POST',
      body,
    });
    if (!res.ok) return { ok: false, reason: 'unreachable', codes: [] };
    data = await res.json();
  } catch {
    return { ok: false, reason: 'unreachable', codes: [] };
  }

  if (data && data.success === true) return { ok: true, reason: 'passed', codes: [] };
  const codes = Array.isArray(data && data['error-codes']) ? data['error-codes'] : [];
  return { ok: false, reason: 'rejected', codes };
}

export async function verifyTurnstile(token, secretKey, remoteIp) {
  const result = await verifyTurnstileDetailed(token, secretKey, remoteIp);
  return result.ok;
}
