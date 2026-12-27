// functions/images/community-uploads/[[path]].js
// Uploaded pictures live in the repo under images/community-uploads/<random>.jpg
// and Pages serves them as static files. The catch: for a path that is not
// there, Pages answers with the site's own HTML page and a 200, and _headers
// gave /images/* a long cache, so a browser that asks for an upload a second
// before it deploys keeps that HTML as if it were the picture and shows nothing
// for days.
//
// This route sits in front of that folder and makes the answer honest: a real
// image passes through (with an immutable cache, since the name never changes),
// anything else becomes a 404 that is never cached, so the browser asks again
// next time instead of remembering a page as a picture.
export async function onRequest(context) {
  const { request } = context;
  const method = request.method.toUpperCase();
  if (method !== 'GET' && method !== 'HEAD') {
    return new Response('Method Not Allowed', {
      status: 405,
      headers: { Allow: 'GET, HEAD', 'Cache-Control': 'no-store' },
    });
  }

  let asset = null;
  try {
    asset = await context.next();
  } catch (e) {
    asset = null;
  }

  const type = asset ? (asset.headers.get('content-type') || '').toLowerCase() : '';
  const served = !!asset && asset.ok && type.startsWith('image/');

  if (!served) {
    return new Response(method === 'HEAD' ? null : JSON.stringify({ error: 'الصورة مش موجودة.' }), {
      status: 404,
      headers: {
        'Content-Type': 'application/json; charset=utf-8',
        'Cache-Control': 'no-store, must-revalidate',
        'X-Content-Type-Options': 'nosniff',
      },
    });
  }

  const headers = new Headers(asset.headers);
  headers.set('Cache-Control', 'public, max-age=31536000, immutable');
  return new Response(method === 'HEAD' ? null : asset.body, { status: 200, headers });
}
