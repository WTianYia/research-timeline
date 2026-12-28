// Removed Pages assets can still be present in a data center's cache after deployment.
// Handle the retired paths before the static fallback. Do not serve retired data as HTML.
export function onRequest({ request, next }) {
  const url = new URL(request.url)
  if (/^\/timeline(?:\.html)?\/?$/i.test(url.pathname) && ['GET', 'HEAD'].includes(request.method)) {
    return Response.redirect(new URL('/#home', url), 308)
  }
  if (/^\/(?:data|css|js|api\/papers)(?:\/|$)/i.test(url.pathname) ||
      /^\/timeline(?:\.html)?\/?$/i.test(url.pathname)) {
    return new Response(null, {
      status: 410,
      headers: { 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex', 'X-Content-Type-Options': 'nosniff' }
    })
  }
  return next()
}
