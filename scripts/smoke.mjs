// Live smoke test: one full report straight from the CoinGecko API (needs COINGECKO_API_KEY).
// Prints numbers only: never the key, never request headers. Exits non-zero on any failure.
import { getConfig, loadDotEnv } from '../src/config.js';
import { createLiveClient, RateLimitError } from '../src/coingecko.js';
import { buildReport } from '../src/engine.js';
import { buildDigest } from '../src/digest.js';
import { isNum } from '../src/analytics.js';
import { fmtBps, fmtUsd } from '../src/format.js';

loadDotEnv();
const cfg = getConfig();
if (cfg.mode !== 'live') { console.error('smoke: COINGECKO_API_KEY is not set (live test needs it)'); process.exit(2); }
let pass = 0, fail = 0;
const check = (name, ok, detail = '') => { ok ? pass++ : fail++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? `  ${detail}` : ''}`); };
try {
  const client = createLiveClient(cfg);
  const t0 = Date.now();
  const report = await buildReport(client);
  const calls = client.calls();
  console.log(`host ${new URL(cfg.baseUrl).host} · ${calls.length} API calls · ${Date.now() - t0} ms · generated ${report.generatedAt}`);
  check('report is live', report.mode === 'live');
  check('EUR/USD derived', isNum(report.fx?.eurusd), isNum(report.fx?.eurusd) ? report.fx.eurusd.toFixed(4) : '');
  for (const a of report.assets) {
    const s = a.history?.stats;
    const ok = a.status !== 'unavailable' && isNum(a.spread?.coreMedianBps) && a.spread.corePools >= 1 && isNum(a.liquidity?.coreReserveUsd) && !!s && s.days >= 60
      && Date.now() - Date.parse(a.evidence.pools.fetchedAt) < 5 * 60_000;
    check(a.symbol.padEnd(8), ok, `${a.status.toUpperCase().padEnd(6)} spread ${fmtBps(a.spread?.coreMedianBps)} (${a.spread?.corePools ?? 0} core) · liq ${fmtUsd(a.liquidity?.coreReserveUsd)} · ${s ? `${s.days}d max close ${fmtBps(s.maxCloseDev.bps)} ${s.maxCloseDev.date}, wick ${s.maxWickDev ? `${fmtBps(s.maxWickDev.bps)} ${s.maxWickDev.date}` : 'not compared'}, off-peg ${s.daysOffPeg}/${s.days}` : `history ${a.history?.reason}`}`);
  }
  const d = buildDigest(report);
  check('digest article', d.markdown.length > 1500 && d.markdown.includes('Data by CoinGecko API'));
  check('digest thread <= 280', d.thread.every((p) => p.chars <= 280), `${d.thread.length} posts, longest ${Math.max(...d.thread.map((p) => p.chars))}`);
  check('digest card svg', d.cardSvg.includes('<svg') && d.cardSvg.length > 2000);
  check('no rate limit hit', !client.isHalted());
  console.log(`headline: ${d.headline}`);
} catch (e) {
  fail++;
  console.log(`FAIL  ${e instanceof RateLimitError ? 'RATE LIMITED (429): stopped, not retrying' : e.message}`);
}
console.log(`\nsmoke: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
