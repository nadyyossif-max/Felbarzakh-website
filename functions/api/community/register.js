// functions/api/community/register.js
// New accounts are made by signing in with Google or Facebook, not with a
// password: the provider confirms the address, so there is no code to send and
// nothing to guess. Existing members keep their password until they use one of
// those two, and this endpoint stays here only to say so plainly to anything
// that still posts to it.
export async function onRequestPost() {
  return new Response(
    JSON.stringify({ error: 'الحسابات الجديدة بتتعمل بالدخول بجوجل أو فيسبوك. استخدم زرار من فوق.' }),
    { status: 410, headers: { 'Content-Type': 'application/json; charset=utf-8' } }
  );
}

export async function onRequestGet() {
  return new Response(null, { status: 405, headers: { Allow: 'POST' } });
}
