// TEMPORARY diagnostic. Removed as soon as the measurement is done.
// GET /api/community/_probe/relay?k=<key> -> times the Worker's calls to the
// Apps Script relay, without sending any mail (the secret is deliberately wrong).
const KEY = 'pbz7k4x9q2';

export async function onRequestGet(context) {
  const { request, env } = context;
  const url = new URL(request.url);
  if (url.searchParams.get('k') !== KEY) return new Response('not found', { status: 404 });

  const relay = String(env.MAIL_RELAY_URL || '');
  const out = [];
  for (let i = 0; i < 4; i++) {
    let t = Date.now();
    try {
      const r = await fetch(relay, { method: 'GET' });
      const body = (await r.text()).slice(0, 120);
      out.push({ kind: 'get', i, status: r.status, ms: Date.now() - t, body });
    } catch (e) {
      out.push({ kind: 'get', i, ms: Date.now() - t, error: String((e && e.message) || e) });
    }
    t = Date.now();
    try {
      const r = await fetch(relay, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ secret: 'probe-wrong-secret', to: 'probe@example.invalid', subject: 'probe', text: 'probe' }),
      });
      const body = (await r.text()).slice(0, 200);
      out.push({ kind: 'post', i, status: r.status, ms: Date.now() - t, body });
    } catch (e) {
      out.push({ kind: 'post', i, ms: Date.now() - t, error: String((e && e.message) || e) });
    }
  }
  return new Response(JSON.stringify({ relay_host: relay.replace(/^https:\/\//, '').slice(0, 40), runs: out }), {
    headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' },
  });
}
