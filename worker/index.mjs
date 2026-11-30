// Only these two public release assets may pass through the browser proxy.
const webAsset = /^\/releases\/(build-[0-9a-f]{40})\/assets\/(avdeyev_tui\.js|avdeyev_tui_bg\.wasm)$/;
const downloadHosts = new Set([
  'github.com', 'release-assets.githubusercontent.com',
  'objects.githubusercontent.com', 'github-releases.githubusercontent.com',
]);

export async function releaseAsset(request, fetchUpstream = fetch) {
  const incoming = new URL(request.url);
  const match = webAsset.exec(incoming.pathname);
  if (incoming.origin !== 'https://avdeyev.dev' || !match
      || !['GET', 'HEAD'].includes(request.method)) {
    return new Response('Not found', {status: 404});
  }
  let url = new URL(`https://github.com/eone666/avdeyev.dev/releases/download/${match[1]}/${match[2]}`);
  try {
    for (let hop = 0; hop < 5; hop++) {
      if (url.protocol !== 'https:' || !downloadHosts.has(url.hostname)
          || url.port || url.username || url.password) break;
      // Do not forward cookies, authorization or other client headers to GitHub.
      const response = await fetchUpstream(url.href, {method: request.method, redirect: 'manual'});
      if ([301, 302, 303, 307, 308].includes(response.status)) {
        const location = response.headers.get('Location');
        await response.body?.cancel();
        if (!location) break;
        url = new URL(location, url);
        continue;
      }
      if (response.status !== 200) {
        await response.body?.cancel();
        break;
      }
      return new Response(request.method === 'HEAD' ? null : response.body, {
        headers: {
          'Content-Type': match[2].endsWith('.wasm') ? 'application/wasm' : 'text/javascript; charset=utf-8',
          'Cache-Control': 'public, max-age=31536000, immutable',
          'X-Content-Type-Options': 'nosniff',
        },
      });
    }
  } catch {
    // A failed or disallowed upstream download must never become executable code.
  }
  return new Response('Release download failed', {status: 502});
}

// Infrastructure only; the interface is Rust/WASM.
async function serve(request, env) {
  const url = new URL(request.url);
  if (url.protocol !== 'https:') {
    return new Response('HTTPS required', { status: 403 });
  }
  if (url.origin !== 'https://avdeyev.dev') {
    return new Response('Untrusted host', {status: 403});
  }
  if (request.method !== 'GET' && request.method !== 'HEAD') {
    return new Response('Method not allowed', { status: 405, headers: { Allow: 'GET, HEAD' } });
  }
  if (url.pathname === '/') {
    const terminal = /^(curl|wget)\//i.test(request.headers.get('User-Agent') || '')
      && !(request.headers.get('Accept') || '').toLowerCase().includes('text/html');
    url.pathname = terminal ? '/install.sh' : '/index.html';
    const response = await env.ASSETS.fetch(new Request(url, request));
    const headers = new Headers(response.headers);
    headers.set('Vary', 'User-Agent, Accept');
    headers.set('Cache-Control', 'no-cache');
    if (terminal) headers.set('Content-Type', 'text/plain; charset=utf-8');
    return new Response(response.body, { status: response.status, headers });
  }
  if (url.pathname.startsWith('/releases/')) return releaseAsset(request);
  const response = await env.ASSETS.fetch(request);
  if (url.pathname === '/install.sh' || url.pathname === '/checksums.txt') {
    const headers = new Headers(response.headers);
    headers.set('Content-Type', 'text/plain; charset=utf-8');
    headers.set('Cache-Control', 'no-cache');
    return new Response(response.body, { status: response.status, headers });
  }
  return response;
}

export default {
  async fetch(request, env) {
    const response = await serve(request, env);
    const headers = new Headers(response.headers);
    headers.set('Strict-Transport-Security', 'max-age=31536000');
    return new Response(response.body, { status: response.status, headers });
  },
};
