// TEMPORARY diagnostic. Removed as soon as the measurement is done.
const KEY = 'pbz7k4x9q2';
const TIMEOUT_MS = 15000;

async function timed(url, options) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  const t = Date.now();
  try {
    const r = await fetch(url, { ...options, signal: controller.signal });
    const body = (await r.text()).slice(0, 200);
    return { status: r.status, ms: Date.now() - t, body };
  } catch (e) {
    return { ms: Date.now() - t, error: String((e && e.message) || e) };
  } finally {
    clearTimeout(timer);
  }
}

export async function onRequestGet(context) {
  const { request, env } = context;
  const url = new URL(request.url);
  if (url.searchParams.get('k') !== KEY) return new Response('not found', { status: 404 });

  const relay = String(env.MAIL_RELAY_URL || '');
  const stamp = new Date().toISOString();
  const runs = [];
  for (let i = 0; i < 2; i++) {
    runs.push({
      i,
      get: await timed(relay, { method: 'GET' }),
      post: await timed(relay, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          secret: env.MAIL_RELAY_SECRET,
          to: 'nadyyossif@gmail.com',
          subject: 'probe from the Worker ' + stamp + ' run ' + i,
          text: 'probe from the Worker, ignore.',
          from_name: 'في البرزخ',
        }),
      }),
    });
    await new Promise(function (r) { setTimeout(r, 2000); });
  }
  return new Response(JSON.stringify({ stamp: stamp, relay_set: !!relay, runs: runs }), {
    headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' },
  });
}
