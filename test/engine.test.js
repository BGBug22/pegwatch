import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { SNAPSHOT_PATH } from '../src/config.js';
import { createSnapshotClient, createLiveClient, RateLimitError, ApiError, cacheKey, publicUrl } from '../src/coingecko.js';
import { buildReport, compactReport, normalisePool, pickPrimaryPool, parseCandles, dailyCloseMap, METHODOLOGY } from '../src/engine.js';
import { ASSETS, CATEGORIES, directCounters, findAsset, SOL_MINT, USDC_MINT, USDT_MINT } from '../src/assets.js';
import { isNum } from '../src/analytics.js';

const snapshot = JSON.parse(fs.readFileSync(SNAPSHOT_PATH, 'utf8'));
const report = await buildReport(createSnapshotClient(snapshot));
const by = (s) => report.assets.find((a) => a.symbol === s);

test('assets: 11 unique Solana mints in 3 categories', () => {
  assert.equal(ASSETS.length, 11);
  assert.equal(new Set(ASSETS.map((a) => a.mint)).size, 11);
  for (const a of ASSETS) assert.match(a.mint, /^[1-9A-HJ-NP-Za-km-z]{32,44}$/, a.symbol);
  assert.deepEqual(CATEGORIES.map((c) => ASSETS.filter((a) => a.category === c.id).length), [3, 4, 4]);
  assert.deepEqual(directCounters(findAsset('msol')), [SOL_MINT]);
  assert.deepEqual(directCounters(findAsset('PYUSD')), [USDC_MINT, USDT_MINT]);
  assert.equal(findAsset('nope'), null); assert.equal(findAsset(undefined), null);
});

test('report (recorded CoinGecko responses): every asset has a status, spread, liquidity and history', () => {
  assert.equal(report.assets.length, 11);
  assert.equal(report.mode, 'snapshot'); assert.equal(report.attribution, 'Data by CoinGecko API');
  for (const a of report.assets) {
    assert.ok(['ok', 'watch', 'stress'].includes(a.status), `${a.symbol} ${a.status}`);
    assert.ok(isNum(a.spread.coreMedianBps), a.symbol); assert.ok(Math.abs(a.spread.coreMedianBps) < 300, a.symbol);
    assert.ok(a.spread.corePools >= 1); assert.ok(a.liquidity.coreReserveUsd > 50_000, a.symbol);
    assert.ok(a.history.stats.days >= 80 && a.history.stats.days <= 90, a.symbol);
    assert.ok(a.history.series.length >= 80);
    assert.ok(isNum(a.headlineBps)); assert.ok(a.methodology.length > 20);
  }
});

test('evidence: every metric points at a CoinGecko endpoint, a timestamp and Solana explorer links; no key in any URL', () => {
  for (const a of report.assets) {
    for (const group of [a.spread.evidence, a.liquidity.evidence, a.history.evidence]) {
      assert.ok(group.length >= 1, a.symbol);
      for (const k of group) assert.ok(a.evidence[k], `${a.symbol} missing evidence ${k}`);
    }
    for (const e of Object.values(a.evidence)) {
      assert.equal(e.source, 'CoinGecko API');
      assert.ok(e.endpoint.startsWith('/')); assert.ok(e.url.startsWith('https://pro-api.coingecko.com/api/v3/'));
      assert.ok(!Number.isNaN(Date.parse(e.fetchedAt)));
      assert.doesNotMatch(e.url, new RegExp('x_cg_pro_api_key|api_key|C' + 'G-', 'i'));
    }
    assert.ok(a.evidence.pools.links.some((l) => l.url === `https://solscan.io/token/${a.mint}`));
    assert.ok(a.evidence.ohlcv.links.some((l) => l.url.startsWith('https://www.geckoterminal.com/solana/pools/')));
    assert.ok(a.evidence.ohlcv.links.some((l) => l.url.startsWith('https://solscan.io/account/')));
    for (const p of a.pools) { assert.ok(p.links.geckoterminal.endsWith(p.address)); assert.ok(p.links.solscan.endsWith(p.address)); }
  }
});

test('pool filter: only direct pools are core; USDS headline is not dragged by the indirect pool', () => {
  for (const a of report.assets) {
    const direct = new Set(directCounters(findAsset(a.symbol)));
    for (const p of a.pools) {
      if (p.tier === 'core') assert.ok(direct.has(p.counterMint), `${a.symbol} ${p.name}`);
      if (p.tier === 'indirect') assert.ok(!direct.has(p.counterMint));
      if (p.tier === 'core' && !a.spread.promotedThinPool) assert.ok(p.reserveUsd >= 100_000 && p.share >= 0.02);
    }
    assert.equal(a.pools.filter((p) => p.primary).length, 1, a.symbol);
  }
  const usds = by('USDS');
  assert.ok(Math.abs(usds.spread.coreMedianBps - 2.1) < 0.1);
  assert.ok(Math.abs(usds.spread.naiveAllPoolsMedianBps - -33.0) < 0.1);
  assert.equal(by('jupSOL').spread.promotedThinPool, false);
});

test('reference models: stocks/EURC skip wicks, LST/USDY use a trend, USD stables use 1.00', () => {
  for (const s of ['SPYx', 'TSLAx', 'NVDAx', 'EURC']) { assert.equal(by(s).history.wicksAvailable, false); assert.equal(by(s).history.stats.maxWickDev, null); assert.ok(by(s).history.wicksNote); }
  for (const s of ['jitoSOL', 'mSOL', 'bSOL', 'jupSOL']) { assert.equal(by(s).history.unit, 'SOL'); assert.ok(by(s).history.trendAnnualisedPct > 2 && by(s).history.trendAnnualisedPct < 12, s); assert.ok(by(s).reference.price > 1); }
  assert.ok(isNum(by('USDY').history.trendAnnualisedPct));
  for (const s of ['PYUSD', 'USDS']) { assert.equal(by(s).reference.price, 1); assert.ok(by(s).history.series.every((d) => d.ref === 1)); }
  assert.ok(report.fx.eurusd > 0.9 && report.fx.eurusd < 1.3);
  assert.ok(Math.abs(by('EURC').reference.price - report.fx.eurusd) < 1e-9);
});

test('known numbers of the recorded day (2026-12-14 03:31 UTC) are reproduced', () => {
  const r1 = (x) => Math.round(x * 10) / 10;
  assert.equal(r1(by('SPYx').spread.coreMedianBps), 101.6); assert.equal(by('SPYx').status, 'stress');
  assert.equal(r1(by('NVDAx').spread.coreMedianBps), 32.0); assert.equal(by('NVDAx').status, 'watch');
  assert.equal(r1(by('PYUSD').spread.coreMedianBps), 23.1);
  const m = by('mSOL').history.stats;
  assert.equal(m.maxWickDev.date, '2026-12-04'); assert.equal(r1(m.maxWickDev.bps), -393.8); assert.equal(r1(m.maxCloseDev.bps), -21.5); assert.equal(m.daysOffPeg, 1);
  assert.equal(by('SPYx').history.stats.daysOffPeg, 63); assert.equal(by('jitoSOL').history.stats.daysOffPeg, 0);
  assert.deepEqual(report.categories.map((c) => c.status), ['stress', 'ok', 'watch']);
});

test('missing data becomes "unavailable", never a made-up number', async () => {
  const broken = structuredClone(snapshot);
  const usds = findAsset('USDS'), spy = findAsset('SPYx');
  for (const k of Object.keys(broken.responses)) {
    if (k.startsWith(`/onchain/networks/solana/tokens/${usds.mint}/pools`)) broken.responses[k].data = { data: [] };
    if (k.includes('/ohlcv/') && k.includes(by('mSOL').pools.find((p) => p.primary).address)) delete broken.responses[k];
    if (k.startsWith(`/coins/${spy.cgId}/market_chart`)) delete broken.responses[k];
  }
  const r = await buildReport(createSnapshotClient(broken));
  const g = (s) => r.assets.find((a) => a.symbol === s);
  const u = g('USDS');
  assert.equal(u.status, 'unavailable'); assert.equal(u.headlineBps, null);
  for (const part of [u.spread, u.liquidity, u.history]) { assert.equal(part.status, 'unavailable'); assert.ok(part.reason); }
  assert.ok(!isNum(u.spread.coreMedianBps)); assert.ok(u.history.stats == null);
  assert.equal(g('mSOL').history.status, 'unavailable'); assert.ok(g('mSOL').history.reason); assert.ok(isNum(g('mSOL').spread.coreMedianBps));
  assert.equal(g('SPYx').history.status, 'unavailable'); assert.ok(isNum(g('SPYx').spread.coreMedianBps)); assert.equal(g('SPYx').status, 'stress');
  for (const a of r.assets) assert.doesNotMatch(JSON.stringify(a), /NaN|Infinity/);
  assert.equal(g('PYUSD').status, 'watch');
  assert.equal(r.categories.find((c) => c.id === 'stable').unavailable, 1);
  assert.doesNotThrow(() => JSON.stringify(compactReport(r)));
});

test('compactReport: drops per-day series and pool lists, keeps a sparkline', () => {
  const c = compactReport(report);
  for (const a of c.assets) { assert.equal(a.history.series, undefined); assert.equal(a.pools, undefined); assert.equal(a.evidence, undefined); assert.ok(a.history.spark.length >= 80); }
  assert.ok(JSON.stringify(c).length < 60_000);
  assert.ok(METHODOLOGY.length >= 8);
});

test('helpers: normalisePool handles the asset on either side; parseCandles sorts and flags today; dailyCloseMap', () => {
  const row = (base, quote) => ({ attributes: { address: 'PoolAddr', name: 'X / Y', base_token_price_usd: '2', quote_token_price_usd: '4', base_token_price_quote_token: '0.5', quote_token_price_base_token: '2', reserve_in_usd: '1000', volume_usd: { h24: '50' } },
    relationships: { base_token: { data: { id: `solana_${base}` } }, quote_token: { data: { id: `solana_${quote}` } }, dex: { data: { id: 'orca' } } } });
  const a = normalisePool(row('MINT', 'OTHER'), 'MINT');
  assert.deepEqual([a.counterMint, a.priceUsd, a.priceInCounter, a.reserveUsd, a.volume24hUsd, a.dex], ['OTHER', 2, 0.5, 1000, 50, 'orca']);
  const b = normalisePool(row('OTHER', 'MINT'), 'MINT');
  assert.deepEqual([b.counterMint, b.priceUsd, b.priceInCounter], ['OTHER', 4, 2]);
  const now = Date.UTC(2026, 11, 6, 8) / 1000, d5 = Date.UTC(2026, 11, 5) / 1000, d6 = Date.UTC(2026, 11, 6) / 1000;
  const c = parseCandles([[d6, 1, 1, 1, '1.1', 5], [d5, 1, 2, 0.5, 1, 5], [null, 1, 1, 1, 1, 1], [d5 - 86400, 1, 1, 1, null, 1]], now);
  assert.deepEqual(c.map((x) => [x.ts, x.partial]), [[d5, false], [d6, true]]); assert.equal(c[1].close, 1.1);
  const m = dailyCloseMap([[Date.UTC(2026, 11, 5), 10], [Date.UTC(2026, 11, 6), 11], [Date.UTC(2026, 11, 6, 8, 23), 12]]);
  assert.equal(m.get('2026-12-04'), 10); assert.equal(m.get('2026-12-05'), 11);
  const pools = [{ tier: 'core', counterMint: 'A', reserveUsd: 5 }, { tier: 'core', counterMint: 'B', reserveUsd: 9 }, { tier: 'indirect', counterMint: 'B', reserveUsd: 99 }];
  assert.equal(pickPrimaryPool(pools, 'A').reserveUsd, 5); assert.equal(pickPrimaryPool(pools, 'Z').reserveUsd, 9); assert.equal(pickPrimaryPool([], 'A'), null);
});

// ---------- live client, exercised with a fake fetch (no network, fake key) ----------
const FAKE = 'unit-test-not-a-real-key';
const res = (status, body) => ({ status, ok: status >= 200 && status < 300, json: async () => body, text: async () => JSON.stringify(body) });

test('live client: key goes only in the pro header; cached; URL carries no key', async () => {
  const seen = [];
  const c = createLiveClient({ apiKey: FAKE, baseUrl: 'https://pro-api.coingecko.com/api/v3', fetchImpl: async (url, o) => { seen.push({ url, headers: o.headers }); return res(200, { ok: 1 }); } });
  const a = await c.get('/simple/price', { ids: 'solana', vs_currencies: 'usd' });
  await c.get('/simple/price', { vs_currencies: 'usd', ids: 'solana' });
  assert.equal(seen.length, 1); assert.deepEqual(a.data, { ok: 1 });
  assert.equal(seen[0].headers['x-cg-pro-api-key'], FAKE); assert.ok(!seen[0].url.includes(FAKE));
  assert.equal(seen[0].url, 'https://pro-api.coingecko.com/api/v3/simple/price?ids=solana&vs_currencies=usd');
  assert.ok(!JSON.stringify(c.calls()).includes(FAKE));
  const demo = createLiveClient({ apiKey: FAKE, baseUrl: 'https://api.coingecko.com/api/v3', fetchImpl: async (url, o) => { seen.push(o.headers); return res(200, {}); } });
  await demo.get('/ping'); assert.equal(seen[1]['x-cg-demo-api-key'], FAKE);
  assert.throws(() => createLiveClient({ apiKey: '', baseUrl: 'x' }), /COINGECKO_API_KEY is not set/);
  assert.equal(cacheKey('/a', { b: 2, a: 1 }), '/a?a=1&b=2'); assert.equal(publicUrl('https://h', '/p'), 'https://h/p');
});

test('live client: HTTP 429 halts all further calls, no retry; errors never contain the key', async () => {
  let n = 0;
  const c = createLiveClient({ apiKey: FAKE, baseUrl: 'https://pro-api.coingecko.com/api/v3', fetchImpl: async () => { n++; return res(429, { status: { error_message: `throttled ${FAKE}` } }); } });
  await assert.rejects(c.get('/simple/price', { ids: 'solana' }), (e) => e instanceof RateLimitError && e.status === 429 && !e.message.includes(FAKE));
  await assert.rejects(c.get('/coins/bitcoin/market_chart'), RateLimitError);
  await assert.rejects(c.get('/simple/price', { ids: 'solana' }), RateLimitError);
  assert.equal(n, 1); assert.equal(c.isHalted(), true);
  await assert.rejects(buildReport(c), RateLimitError); assert.equal(n, 1);
  const e500 = createLiveClient({ apiKey: FAKE, baseUrl: 'https://pro-api.coingecko.com/api/v3', fetchImpl: async () => res(500, { error: 'boom' }) });
  await assert.rejects(e500.get('/x'), (e) => e instanceof ApiError && e.status === 500 && !e.message.includes(FAKE));
});

test('snapshot fixture holds no credential', () => {
  const raw = fs.readFileSync(SNAPSHOT_PATH, 'utf8');
  assert.doesNotMatch(raw, new RegExp('C' + 'G-[A-Za-z0-9]{6,}|hs' + 'urr:|x-cg-pro-api-key|x_cg_pro_api_key'));
});
