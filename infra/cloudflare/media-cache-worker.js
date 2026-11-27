// Cloudflare Worker CDN Media Proxy for VK Shop Public R2 Assets
// Blocks private prefixes (documents/) from ever being served publicly.
export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const key = url.pathname.replace(/^\/+/, '');
    if (!key || key.includes('/documents/') || key.startsWith('_healthchecks/')) {
      return new Response('Forbidden', { status: 403 });
    }
    const obj = await env.VKSHOP_PUBLIC_BUCKET.get(key);
    if (!obj) {
      return new Response('Not Found', { status: 404 });
    }
    const headers = new Headers();
    obj.writeHttpMetadata(headers);
    headers.set('etag', obj.httpEtag);
    headers.set('cache-control', 'public, max-age=31536000, immutable');
    return new Response(obj.body, { headers });
  },
};
