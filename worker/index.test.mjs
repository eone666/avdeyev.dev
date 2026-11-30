import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import worker, { releaseAsset } from './index.mjs';

const origin = 'https://avdeyev.dev';
const tag = `build-${'a'.repeat(40)}`;
const resume = await readFile(new URL('../cv/resume.json', import.meta.url), 'utf8');
const checksums = `release ${tag}\n${'a'.repeat(64)}  avdeyev_tui.js\n${'b'.repeat(64)}  avdeyev_tui_bg.wasm\n`;
const installer = await readFile(new URL('../public/install.sh', import.meta.url), 'utf8');
const env = {
  ASSETS: {
    async fetch(request) {
      const path = new URL(request.url).pathname;
      const body = path === '/install.sh' ? installer : path === '/index.html' ? '<main id="tui"></main>' : path === '/resume.json' ? resume : path === '/checksums.txt' ? checksums : 'missing';
      return new Response(request.method === 'HEAD' ? null : body, { status: body === 'missing' ? 404 : 200, headers: { 'Content-Type': path.endsWith('.json') ? 'application/json' : 'text/html' } });
    },
  },
};

test('curl gets the exact production installer; browsers get HTML', async () => {
  const response = await worker.fetch(new Request(origin, { headers: { 'User-Agent': 'curl/8' } }), env);
  assert.equal(await response.text(), installer);
  assert.equal(response.headers.get('Vary'), 'User-Agent, Accept');
  assert.equal(response.headers.get('Cache-Control'), 'no-cache');
  assert.ok(installer.includes("tui_trusted_origin='https://avdeyev.dev'"));
  assert.ok(!installer.includes('latest/download'));
  assert.ok(!installer.includes('__TUI_'));
  const html = await worker.fetch(new Request(origin, { headers: { 'User-Agent': 'curl/8', Accept: 'text/html' } }), env);
  assert.match(await html.text(), /<main/);
  assert.equal((await worker.fetch(new Request(origin + '/install-dev.sh'), env)).status, 404);
});

test('browser assets are fetched from the fixed GitHub repository over HTTPS', async () => {
  for (const asset of ['avdeyev_tui.js', 'avdeyev_tui_bg.wasm']) {
    const urls = [];
    const request = new Request(`${origin}/releases/${tag}/assets/${asset}`, {
      headers: { Cookie: 'secret', Authorization: 'secret' },
    });
    const response = await releaseAsset(request, async (url, options) => {
      urls.push(url);
      assert.equal(options.redirect, 'manual');
      assert.equal(options.headers, undefined);
      return urls.length === 1
        ? new Response(null, {status: 302, headers: {Location: `https://release-assets.githubusercontent.com/github-production-release-asset/${asset}`}})
        : new Response('asset');
    });
    assert.equal(response.status, 200);
    assert.equal(await response.text(), 'asset');
    assert.equal(urls[0], `https://github.com/eone666/avdeyev.dev/releases/download/${tag}/${asset}`);
    assert.match(response.headers.get('Content-Type'), asset.endsWith('.wasm') ? /application\/wasm/ : /text\/javascript/);
  }
  assert.equal((await worker.fetch(new Request(origin, {method: 'POST'}), env)).status, 405);
});

test('current checksums are served locally without caching or historical manifests', async () => {
  const response = await worker.fetch(new Request(origin + '/checksums.txt'), env);
  assert.equal(response.status, 200);
  assert.equal(await response.text(), checksums);
  assert.equal(response.headers.get('Cache-Control'), 'no-cache');
  assert.match(response.headers.get('Content-Type'), /text\/plain/);
  assert.equal((await worker.fetch(new Request(`${origin}/releases/${tag}/checksums.txt`), env)).status, 404);
});

test('proxy rejects arbitrary paths and unsafe upstream redirects before contacting them', async () => {
  for (const path of ['/releases/latest/assets/avdeyev_tui.js', `/releases/${tag}/assets/install.sh`, `/releases/${tag}/assets/avdeyev-tui-x86_64-apple-darwin`]) {
    const response = await releaseAsset(new Request(origin + path), () => {throw new Error('Unexpected upstream request');});
    assert.equal(response.status, 404);
  }
  for (const location of [
    'http://release-assets.githubusercontent.com/file', 'https://evil.example/file',
    'https://github.com.evil.example/file', 'https://user:pass@github.com/file',
    'https://github.com:8443/file',
  ]) {
    let count = 0;
    const response = await releaseAsset(new Request(`${origin}/releases/${tag}/assets/avdeyev_tui_bg.wasm`), async () => {
      count++;
      return new Response(null, {status: 302, headers: {Location: location}});
    });
    assert.equal(response.status, 502);
    assert.equal(count, 1);
  }
  for (const failure of [new Response(null, {status: 404}), new Response(null, {status: 302})]) {
    const response = await releaseAsset(new Request(`${origin}/releases/${tag}/assets/avdeyev_tui.js`), async () => failure);
    assert.equal(response.status, 502);
  }
  let count = 0;
  const response = await releaseAsset(new Request(`${origin}/releases/${tag}/assets/avdeyev_tui.js`), async () => {
    count++;
    return new Response(null, {status: 302, headers: {Location: 'https://github.com/loop'}});
  });
  assert.equal(response.status, 502);
  assert.equal(count, 5);
});

test('public resume.json remains directly accessible as JSON', async () => {
  const response = await worker.fetch(new Request(origin + '/resume.json'), env);
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('Content-Type'), 'application/json');
  assert.deepEqual(await response.json(), JSON.parse(resume));
});


test('HTTP cannot download pages, installers or assets', async () => {
  const blockedEnv = { ASSETS: { fetch() { throw new Error('HTTP reached assets'); } } };
  for (const path of ['/', '/install.sh', '/checksums.txt', '/index.html', `/wasm/${tag}/avdeyev_tui.js`, `/wasm/${tag}/avdeyev_tui_bg.wasm`]) {
    const response = await worker.fetch(new Request('http://avdeyev.dev' + path), blockedEnv);
    assert.equal(response.status, 403);
    assert.equal(await response.text(), 'HTTPS required');
  }
  assert.equal((await worker.fetch(new Request('https://evil.example/checksums.txt'), blockedEnv)).status, 403);
  const response = await worker.fetch(new Request(origin), env);
  assert.equal(response.headers.get('Strict-Transport-Security'), 'max-age=31536000');
});
