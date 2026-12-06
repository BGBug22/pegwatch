import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { getConfig, loadDotEnv, SNAPSHOT_PATH, DEFAULT_BASE_URL, ROOT } from '../src/config.js';
import { createApp } from '../src/server.js';
import { createSnapshotClient, RateLimitError } from '../src/coingecko.js';
import { main } from '../src/cli.js';
import { sparkSvg, chartSvg, mdToHtml, yRange, esc, fmtBps } from '../web/lib.js';

async function withServer(app, fn) {
  const server = http.createServer((q, s) => app.handle(q, s));
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${server.address().port}`;
  try { await fn(base); } finally { await new Promise((r) => server.close(r)); }
}
const snapApp = () => createApp({ mode: 'snapshot' }, createSnapshotClient(SNAPSHOT_PATH));

test('config: no key -> snapshot mode; key -> live; PEGWATCH_SNAPSHOT forces snapshot', () => {
  assert.deepEqual(getConfig({}), { apiKey: '', baseUrl: DEFAULT_BASE_URL, port: 8787, mode: 'snapshot' });
  const live = getConfig({ COINGECKO_API_KEY: ' k ', COINGECKO_BASE_URL: 'https://pro-api.coingecko.com/api/v3/', PORT: '9000' });
  assert.deepEqual(live, { apiKey: 'k', baseUrl: DEFAULT_BASE_URL, port: 9000, mode: 'live' });
  assert.equal(getConfig({ COINGECKO_API_KEY: 'k', PEGWATCH_SNAPSHOT: '1' }).mode, 'snapshot');
});

test('.env loader: parses quotes and comments, real environment wins, missing file is fine', () => {
  const f = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'pw-')), '.env');
  fs.writeFileSync(f, '# comment\nCOINGECKO_API_KEY="from-file"\nPORT=9001\nBROKEN\n EMPTY = \nKEEP=file\n');
  const env = loadDotEnv(f, { KEEP: 'real' });
  assert.equal(env.COINGECKO_API_KEY, 'from-file'); assert.equal(env.PORT, '9001'); assert.equal(env.KEEP, 'real'); assert.equal(env.BROKEN, undefined);
  assert.deepEqual(loadDotEnv(path.join(os.tmpdir(), 'no-such-pegwatch-env'), {}), {});
});

test('repo hygiene: .env is git-ignored and .env.example ships an empty key', () => {
  assert.match(fs.readFileSync(path.join(ROOT, '.gitignore'), 'utf8'), /^\.env$/m);
  assert.match(fs.readFileSync(path.join(ROOT, '.env.example'), 'utf8'), /^COINGECKO_API_KEY=\s*$/m);
});

test('server: API routes', async () => {
  await withServer(snapApp(), async (base) => {
    const j = async (p) => { const r = await fetch(base + p); return { r, body: await r.json() }; };
    const h = await j('/api/health'); assert.deepEqual(h.body, { ok: true, mode: 'snapshot', attribution: 'Data by CoinGecko API' });
    const rep = await j('/api/report'); assert.equal(rep.r.status, 200); assert.equal(rep.body.assets.length, 11); assert.equal(rep.body.assets[0].pools, undefined);
    assert.equal(rep.r.headers.get('cache-control'), 'no-store');
    const a = await j('/api/asset/msol'); assert.equal(a.body.asset.symbol, 'mSOL'); assert.ok(a.body.asset.history.series.length > 80); assert.ok(a.body.asset.pools.length > 0);
    assert.equal((await j('/api/asset/DOGE')).r.status, 404); assert.equal((await j('/api/nope')).r.status, 404);
    const dg = await j('/api/digest'); assert.ok(dg.body.markdown.length > 1000); assert.ok(dg.body.thread.length >= 5);
    const md = await fetch(base + '/api/digest.md'); assert.match(md.headers.get('content-type'), /text\/markdown/); assert.match(md.headers.get('content-disposition'), /pegwatch-digest-2026-12-06\.md/);
    const svg = await fetch(base + '/api/card.svg'); assert.match(svg.headers.get('content-type'), /image\/svg\+xml/); assert.ok((await svg.text()).includes('<svg'));
    assert.equal((await fetch(base + '/api/report', { method: 'POST' })).status, 405);
  });
});

test('server: static dashboard is served, attribution is on the page, traversal is blocked', async () => {
  await withServer(snapApp(), async (base) => {
    const html = await (await fetch(base + '/')).text();
    assert.ok(html.includes('Powered by CoinGecko API')); assert.ok(html.includes('Daily Media Digest'));
    for (const f of ['/app.js', '/lib.js', '/style.css']) assert.equal((await fetch(base + f)).status, 200, f);
    assert.equal((await fetch(base + '/missing.js')).status, 404);
    const raw = await new Promise((resolve) => { // fetch() normalises "..", so send the raw path
      http.get({ host: '127.0.0.1', port: new URL(base).port, path: '/../package.json' }, (r) => { r.resume(); resolve(r.statusCode); });
    });
    assert.ok([403, 404].includes(raw));
    const enc = await fetch(base + '/%2e%2e/%2e%2e/package.json'); assert.ok([403, 404].includes(enc.status));
  });
});

test('server: a 429 from CoinGecko surfaces as 429 and the report is built once per TTL', async () => {
  let calls = 0;
  const limited = { mode: 'live', baseUrl: DEFAULT_BASE_URL, get: async (p) => { calls++; throw new RateLimitError(p); }, calls: () => [], isHalted: () => true };
  await withServer(createApp({ mode: 'live' }, limited), async (base) => {
    const r = await fetch(base + '/api/report'); assert.equal(r.status, 429); assert.match((await r.json()).error, /rate limit/i);
  });
  const snap = createSnapshotClient(SNAPSHOT_PATH); let n = 0;
  const counting = { ...snap, get: (...a) => { n++; return snap.get(...a); } };
  const app = createApp({ mode: 'snapshot' }, counting);
  await Promise.all([app.getReport(), app.getReport(), app.getReport()]); const first = n;
  await app.getReport(); assert.equal(n, first); assert.ok(first > 20 && first < 40);
});

test('CLI: report, asset, digest formats, bad input', async () => {
  const run = async (argv) => { const out = [], err = []; const code = await main([...argv, '--snapshot'], { out: (s) => out.push(s), err: (s) => err.push(s) }); return { code, out: out.join('\n'), err: err.join('\n') }; };
  const rep = await run(['report']); assert.equal(rep.code, 0); assert.match(rep.out, /SPYx\s+STRESS/); assert.match(rep.out, /Data by CoinGecko API/); assert.match(rep.err, /recorded snapshot/);
  const as = await run(['asset', 'usds']); assert.match(as.out, /naive all-pools median -33\.0 bps/); assert.match(as.out, /geckoterminal\.com\/solana\/pools\//);
  assert.equal((await run(['asset', 'nope'])).code, 2); assert.equal((await run(['digest', '--format', 'pdf'])).code, 2); assert.equal((await run(['frobnicate'])).code, 2);
  assert.ok((await run(['digest'])).out.startsWith('# ')); assert.ok((await run(['digest', '--format', 'svg'])).out.includes('<svg'));
  assert.match((await run(['digest', '--format', 'thread'])).out, /^1\/\d+ /);
  assert.equal(JSON.parse((await run(['report', '--json'])).out).assets.length, 11);
  const f = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'pw-')), 'd.md');
  await run(['digest', '--out', f]); assert.ok(fs.readFileSync(f, 'utf8').includes('## Key numbers'));
  assert.match((await run(['help'])).out, /Usage:/);
});

test('web helpers: charts and the Markdown renderer', () => {
  assert.equal(yRange([5, -8]), 40); assert.equal(yRange([104]), 125); assert.equal(yRange([-397]), 500);
  assert.match(sparkSvg([1, 2, null, -30, 4]), /<path d="M/); assert.match(sparkSvg([1]), /unavailable/); assert.match(sparkSvg([]), /unavailable/);
  const series = [...Array(30).keys()].map((i) => ({ date: `2026-11-${String(i + 1).padStart(2, '0')}`, closeBps: i === 10 ? -25 : 2, lowBps: i === 10 ? -397 : -3, highBps: 4 }));
  const c = chartSvg(series, { stress: ['2026-11-11'] });
  assert.equal(c.geom.n, 29); assert.equal(c.geom.R, 40); assert.match(c.svg, /<circle/); assert.match(c.svg, /fill="#f87171"/); // clipped-wick marker
  assert.doesNotMatch(c.svg, /NaN|undefined/);
  assert.doesNotMatch(chartSvg(series.map((d) => ({ ...d, lowBps: null, highBps: null })), { wicks: false }).svg, /#7c93b8/);
  assert.equal(chartSvg([], {}).geom, null);
  const html = mdToHtml('# T <script>\n\n*i* and **b** `c`\n\n- one [l](https://x.io/a)\n- two\n\n| a | b |\n|---|---|\n| 1 | 2 |\n');
  assert.ok(html.includes('<h1>T &lt;script&gt;</h1>')); assert.ok(html.includes('<em>i</em>')); assert.ok(html.includes('<strong>b</strong>')); assert.ok(html.includes('<code>c</code>'));
  assert.ok(html.includes('<li>one <a href="https://x.io/a" target="_blank" rel="noopener">l</a></li>')); assert.ok(html.includes('<th>a</th>')); assert.ok(html.includes('<td>2</td>'));
  assert.equal(esc('<a href="x">'), '&lt;a href=&quot;x&quot;&gt;'); assert.equal(fmtBps(-12.34), '−12.3'); assert.equal(fmtBps(null), 'n/a');
});
