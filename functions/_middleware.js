// functions/_middleware.js
// Runs for every request the site serves, static files included.
//
// Cloudflare puts `Access-Control-Allow-Origin: *` on the static responses of a
// Pages project. Nothing here is meant to be read from another origin, so the
// header goes: a page that never says "anyone may read me" is one fewer thing
// to reason about.
export async function onRequest(context) {
  const response = await context.next();
  if (!response.headers.has('access-control-allow-origin')) return response;
  const headers = new Headers(response.headers);
  headers.delete('access-control-allow-origin');
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}
