import test from 'node:test';
import assert from 'node:assert/strict';
import { THRESHOLDS, bps, num, round, median, weightedMedian, classifyPools, spreadSummary, theilSen, logTrend,
  deviationSeries, historyStats, statusFor, worstStatus, dayOf } from '../src/analytics.js';

const near = (a, b, eps = 1e-6) => assert.ok(Math.abs(a - b) < eps, `${a} !~ ${b}`);

test('bps: signed basis points, null on unusable input', () => {
  near(bps(1.001, 1), 10); near(bps(0.99, 1), -100); near(bps(108.29, 108.29), 0);
  for (const [p, r] of [[null, 1], [1, null], [1, 0], [0, 1], [-1, 1], [NaN, 1], ['1', 1]]) assert.equal(bps(p, r), null);
});

test('num / round: strings from the API become numbers, junk becomes null', () => {
  assert.equal(num('1.25'), 1.25); assert.equal(num(''), null); assert.equal(num(null), null); assert.equal(num('abc'), null);
  assert.equal(round(12.345, 1), 12.3); assert.equal(round(null), null);
});

test('median: odd, even, ignores non-numbers, empty -> null', () => {
  assert.equal(median([3, 1, 2]), 2); assert.equal(median([4, 1, 2, 3]), 2.5);
  assert.equal(median([1, null, NaN, 3]), 2); assert.equal(median([]), null);
});

test('weightedMedian: a tiny pool with a wild price cannot move the result', () => {
  assert.equal(weightedMedian([{ value: -5, weight: 16_000_000 }, { value: 900, weight: 2_000 }, { value: -7, weight: 300_000 }]), -5);
  assert.equal(weightedMedian([{ value: 1, weight: 1 }, { value: 3, weight: 1 }]), 2); // exact half -> midpoint
  assert.equal(weightedMedian([{ value: 9, weight: 0 }, { value: null, weight: 5 }]), null);
  assert.equal(weightedMedian([]), null);
});

const pool = (name, counterMint, price, reserveUsd, volume24hUsd = 0) => ({ name, counterMint, price, reserveUsd, volume24hUsd });

test('classifyPools: core needs direct quote + $100K + 2% share; thin and indirect are kept apart', () => {
  const r = classifyPools([
    pool('A/USDC big', 'USDC', 1.0005, 5_000_000),
    pool('A/USDC mid', 'USDC', 1.0010, 150_000),          // >= $100K and 2.9% share -> core
    pool('A/USDT small', 'USDT', 0.9000, 60_000),         // < $100K -> thin
    pool('A/MEME fake depth', 'MEME', 0.9500, 30_000_000), // indirect, however large
    pool('A/USDC unpriced', 'USDC', null, 900_000),       // no price -> thin, not counted in total
  ], ['USDC', 'USDT']);
  assert.deepEqual(r.pools.map((p) => p.tier), ['core', 'core', 'thin', 'indirect', 'thin']);
  assert.equal(r.promoted, false);
  assert.equal(r.trustedReserveUsd, 5_210_000);
  assert.equal(r.pools[3].share, null);
});

test('classifyPools: share threshold demotes a pool that is large in dollars but tiny in share', () => {
  const r = classifyPools([pool('big', 'USDC', 1, 10_000_000), pool('1.2% share', 'USDC', 1, 120_000)], ['USDC']);
  assert.deepEqual(r.pools.map((p) => p.tier), ['core', 'thin']);
});

test('classifyPools: when nothing qualifies the deepest direct pool is promoted and flagged', () => {
  const r = classifyPools([pool('a', 'SOL', 1.1, 95_000), pool('b', 'SOL', 1.1, 20_000), pool('c', 'USDC', 1.1, 9_000_000)], ['SOL']);
  assert.equal(r.promoted, true);
  assert.deepEqual(r.pools.map((p) => p.tier), ['core', 'thin', 'indirect']);
  const none = classifyPools([pool('c', 'USDC', 1.1, 9_000_000)], ['SOL']);
  assert.equal(none.promoted, false); assert.equal(none.pools[0].tier, 'indirect');
});

test('spreadSummary: headline ignores indirect depth, naive median does not', () => {
  const c = classifyPools([pool('core', 'USDC', 0.99895, 674_000, 220_000), pool('thin', 'USDC', 0.9990, 40_000), pool('indirect', 'BTB', 0.9967, 30_700_000)], ['USDC']);
  const s = spreadSummary(c.pools, 1);
  near(s.coreMedianBps, -10.5, 1e-6); near(s.naiveAllPoolsMedianBps, -33, 1e-6);
  assert.equal(s.coreCount, 1); assert.equal(s.thinCount, 1); assert.equal(s.indirectCount, 1);
  assert.equal(s.coreReserveUsd, 674_000); assert.equal(s.coreVolume24hUsd, 220_000);
  assert.equal(spreadSummary(c.pools, null).coreMedianBps, null);
});

test('theilSen: recovers a line and shrugs off an outlier', () => {
  const xs = [...Array(30).keys()], ys = xs.map((x) => 2 + 0.5 * x);
  ys[14] = 500;
  const f = theilSen(xs, ys);
  near(f.slope, 0.5, 1e-9); near(f.intercept, 2, 1e-9);
  assert.equal(theilSen([1], [1]), null); assert.equal(theilSen([1, 1], [1, 2]), null);
});

test('logTrend: exponential growth is fitted exactly; too few points -> null', () => {
  const candles = [...Array(60).keys()].map((i) => ({ ts: 1_700_000_000 + i * 86400, close: 1.2 * Math.exp(0.0002 * i) }));
  const t = logTrend(candles);
  near(t.at(candles[59].ts), candles[59].close, 1e-9);
  near(t.annualisedPct, (Math.exp(0.0002 * 365) - 1) * 100, 1e-6);
  assert.equal(logTrend(candles.slice(0, 9)), null);
});

const mk = (i, close, low = close, high = close, partial = false) => ({ ts: 1_788_825_600 + i * 86400, open: close, high, low, close, partial });

test('deviationSeries: close vs wick are separate; wicks can be switched off; missing reference -> null', () => {
  const s = deviationSeries([mk(0, 1.001, 0.96, 1.002), mk(1, 1)], () => 1);
  near(s[0].closeBps, 10); near(s[0].lowBps, -400); near(s[0].highBps, 20); assert.equal(s[0].date, '2026-09-08');
  const nw = deviationSeries([mk(0, 1.001, 0.96, 1.002)], () => 1, { wicks: false });
  assert.equal(nw[0].lowBps, null); assert.equal(nw[0].highBps, null); near(nw[0].closeBps, 10);
  assert.equal(deviationSeries([mk(0, 1)], () => null)[0].closeBps, null);
});

test('historyStats: intraday wick vs close, off-peg day count, partial day excluded', () => {
  const candles = [mk(0, 1.0005), mk(1, 0.9975, 0.9603, 1.0001), mk(2, 1.0021), mk(3, 1.0019, 1.0019, 1.03), mk(4, 0.90, 0.5, 0.9, true)];
  const st = historyStats(deviationSeries(candles, () => 1));
  assert.equal(st.days, 4); assert.equal(st.from, '2026-09-08'); assert.equal(st.to, '2026-09-11');
  near(st.maxCloseDev.bps, -25); assert.equal(st.maxCloseDev.date, '2026-09-09');
  near(st.maxWickDown.bps, -397); near(st.maxWickUp.bps, 300); near(st.maxWickDev.bps, -397);
  assert.equal(st.daysOffPeg, 2); // -25 and +21 count; +19 does not
  assert.equal(st.offPegThresholdBps, THRESHOLDS.offPegBps);
  assert.equal(st.stressDays[0].date, '2026-09-09'); near(st.stressDays[0].peakBps, -397); near(st.stressDays[0].closeBps, -25);
  assert.equal(historyStats([]), null);
  assert.equal(historyStats(deviationSeries([mk(0, 1, 1, 1, true)], () => 1)), null);
});

test('historyStats without wicks reports closes only', () => {
  const st = historyStats(deviationSeries([mk(0, 1.004, 0.9, 1.1), mk(1, 1)], () => 1, { wicks: false }));
  assert.equal(st.maxWickDev, null); assert.equal(st.maxWickDown, null); near(st.maxCloseDev.bps, 40); near(st.stressDays[0].peakBps, 40);
});

test('statusFor / worstStatus / dayOf', () => {
  assert.equal(statusFor(19.9), 'ok'); assert.equal(statusFor(-20), 'watch'); assert.equal(statusFor(49.9), 'watch');
  assert.equal(statusFor(-50), 'stress'); assert.equal(statusFor(null), 'unavailable'); assert.equal(statusFor(NaN), 'unavailable');
  assert.equal(worstStatus(['ok', 'stress', 'watch']), 'stress'); assert.equal(worstStatus(['unavailable', 'ok']), 'ok'); assert.equal(worstStatus([]), 'unavailable');
  assert.equal(dayOf(1_796_342_400), '2026-12-04');
});
