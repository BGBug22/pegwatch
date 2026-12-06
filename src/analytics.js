// Pure analytics. No I/O, no clock: everything here is deterministic and unit-tested.

export const THRESHOLDS = {
  coreMinReserveUsd: 100_000, // a pool must hold at least this much liquidity...
  coreMinShare: 0.02,         // ...and at least this share of the asset's direct-pool liquidity to be "core"
  offPegBps: 20,              // a daily close further than this from the reference counts as an off-peg day
  watchBps: 20,               // status: |deviation| >= watch -> WATCH
  stressBps: 50,              // status: |deviation| >= stress -> STRESS
};

export const isNum = (x) => typeof x === 'number' && Number.isFinite(x);

export function num(x) {
  if (x === null || x === undefined || x === '') return null;
  const n = Number(x);
  return Number.isFinite(n) ? n : null;
}

/** Deviation of price from reference in basis points. null when either side is unusable. */
export function bps(price, ref) {
  if (!isNum(price) || !isNum(ref) || ref <= 0 || price <= 0) return null;
  return (price / ref - 1) * 10_000;
}

export function round(x, d = 1) {
  if (!isNum(x)) return null;
  const m = 10 ** d;
  return Math.round(x * m) / m;
}

export function median(values) {
  const v = values.filter(isNum).sort((a, b) => a - b);
  if (!v.length) return null;
  const m = v.length >> 1;
  return v.length % 2 ? v[m] : (v[m - 1] + v[m]) / 2;
}

/**
 * Weighted median: the value at which cumulative weight first reaches half of the total.
 * Robust against a small pool printing a wild price, which a weighted mean is not.
 */
export function weightedMedian(items) {
  const v = items.filter((i) => isNum(i.value) && isNum(i.weight) && i.weight > 0)
    .sort((a, b) => a.value - b.value);
  if (!v.length) return null;
  const total = v.reduce((s, i) => s + i.weight, 0);
  let acc = 0;
  for (let k = 0; k < v.length; k++) {
    acc += v[k].weight;
    if (acc > total / 2) return v[k].value;
    if (acc === total / 2) return k + 1 < v.length ? (v[k].value + v[k + 1].value) / 2 : v[k].value;
  }
  return v[v.length - 1].value;
}

/**
 * Split pools into "core", "thin" and "indirect". Only core pools drive the headline spread.
 *  - indirect: the other side of the pool is not the asset's reference unit (a stablecoin for
 *    USD-referenced assets, SOL for LSTs). Its price has to be converted through a volatile or unknown
 *    token and its USD reserve depends on that token too, so neither is trusted: a $30M "reserve"
 *    against an illiquid token is not $30M of depth, and a moving counter leaks into the price.
 *  - core: direct pool AND reserve >= coreMinReserveUsd AND share of direct liquidity >= coreMinShare.
 *  - thin: direct pool but too small.
 * Each pool needs `price` (comparison price), `reserveUsd`, `counterMint`.
 * If nothing qualifies, the deepest direct priced pool is promoted and the result is flagged.
 */
export function classifyPools(pools, trustedCounters, t = THRESHOLDS) {
  const trusted = new Set(trustedCounters || []);
  const usable = (p) => isNum(p.price) && p.price > 0 && isNum(p.reserveUsd) && p.reserveUsd > 0;
  const isTrusted = (p) => trusted.size === 0 || trusted.has(p.counterMint);
  const total = pools.filter((p) => usable(p) && isTrusted(p)).reduce((s, p) => s + p.reserveUsd, 0);
  const out = pools.map((p) => {
    if (!isTrusted(p)) return { ...p, share: null, tier: 'indirect' };
    const share = usable(p) && total > 0 ? p.reserveUsd / total : 0;
    const core = usable(p) && p.reserveUsd >= t.coreMinReserveUsd && share >= t.coreMinShare;
    return { ...p, share, tier: core ? 'core' : 'thin' };
  });
  let promoted = false;
  if (!out.some((p) => p.tier === 'core')) {
    const best = out.filter((p) => p.tier === 'thin' && usable(p)).sort((a, b) => b.reserveUsd - a.reserveUsd)[0];
    if (best) { best.tier = 'core'; promoted = true; }
  }
  return { pools: out, trustedReserveUsd: total, promoted };
}

/** Liquidity-weighted spread summary for a classified pool list against a reference price. */
export function spreadSummary(classified, refPrice) {
  const withBps = classified.map((p) => ({ ...p, spreadBps: bps(p.price, refPrice) }));
  const tier = (name) => withBps.filter((p) => p.tier === name && isNum(p.spreadBps));
  const core = tier('core'), thin = tier('thin'), indirect = tier('indirect');
  const range = (arr) => (arr.length ? { minBps: Math.min(...arr.map((p) => p.spreadBps)), maxBps: Math.max(...arr.map((p) => p.spreadBps)) } : null);
  const sum = (arr, k) => arr.reduce((s, p) => s + (isNum(p[k]) ? p[k] : 0), 0);
  const count = (name) => withBps.filter((p) => p.tier === name).length;
  return {
    pools: withBps,
    coreMedianBps: weightedMedian(core.map((p) => ({ value: p.spreadBps, weight: p.reserveUsd }))),
    naiveAllPoolsMedianBps: weightedMedian([...core, ...thin, ...indirect].map((p) => ({ value: p.spreadBps, weight: p.reserveUsd }))),
    coreRange: range(core), thinRange: range(thin), indirectRange: range(indirect),
    coreCount: count('core'), thinCount: count('thin'), indirectCount: count('indirect'),
    coreReserveUsd: sum(core, 'reserveUsd'), thinReserveUsd: sum(thin, 'reserveUsd'),
    coreVolume24hUsd: sum(core, 'volume24hUsd'),
  };
}

/** Theil-Sen estimator: median of pairwise slopes; intercept = median residual. Robust to stress-day outliers. */
export function theilSen(xs, ys) {
  const n = Math.min(xs.length, ys.length);
  if (n < 2) return null;
  const slopes = [];
  for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) {
    if (xs[j] !== xs[i]) slopes.push((ys[j] - ys[i]) / (xs[j] - xs[i]));
  }
  const slope = median(slopes);
  if (!isNum(slope)) return null;
  const intercept = median(xs.slice(0, n).map((x, i) => ys[i] - slope * x));
  return { slope, intercept };
}

/** Log-linear robust trend through daily closes. Returns fn(ts) -> trend value, plus annualised growth. */
export function logTrend(candles) {
  const pts = candles.filter((c) => isNum(c.close) && c.close > 0);
  if (pts.length < 10) return null;
  const t0 = pts[0].ts;
  const fit = theilSen(pts.map((c) => (c.ts - t0) / 86400), pts.map((c) => Math.log(c.close)));
  if (!fit) return null;
  return {
    at: (ts) => Math.exp(fit.intercept + fit.slope * ((ts - t0) / 86400)),
    annualisedPct: (Math.exp(fit.slope * 365) - 1) * 100,
  };
}

export const dayOf = (ts) => new Date(ts * 1000).toISOString().slice(0, 10);

/**
 * Build the daily deviation series.
 * candles: [{ts, open, high, low, close, partial?}] oldest first, price in the unit of the reference.
 * refAt(candle) -> reference value for that day's close (or null).
 * wicks: when false, intraday low/high deviations are not computed (reference moves intraday).
 */
export function deviationSeries(candles, refAt, { wicks = true } = {}) {
  return candles.map((c) => {
    const ref = refAt(c);
    return {
      ts: c.ts, date: dayOf(c.ts), partial: !!c.partial,
      close: c.close, ref: isNum(ref) ? ref : null,
      closeBps: bps(c.close, ref),
      lowBps: wicks ? bps(c.low, ref) : null,
      highBps: wicks ? bps(c.high, ref) : null,
    };
  });
}

/** Summary statistics over a deviation series. Partial (today's) candles are excluded from day counts. */
export function historyStats(series, t = THRESHOLDS) {
  const full = series.filter((d) => !d.partial && isNum(d.closeBps));
  if (!full.length) return null;
  const pick = (arr, key, cmp) => arr.filter((d) => isNum(d[key])).reduce((b, d) => (b === null || cmp(d[key], b[key]) ? d : b), null);
  const worstClose = pick(full, 'closeBps', (a, b) => Math.abs(a) > Math.abs(b));
  const wickDown = pick(full, 'lowBps', (a, b) => a < b);
  const wickUp = pick(full, 'highBps', (a, b) => a > b);
  const pt = (d, key) => (d ? { bps: d[key], date: d.date } : null);
  const maxWick = [pt(wickDown, 'lowBps'), pt(wickUp, 'highBps')].filter(Boolean)
    .sort((a, b) => Math.abs(b.bps) - Math.abs(a.bps))[0] || null;
  const stressDays = full.map((d) => ({ date: d.date, closeBps: d.closeBps,
    wickBps: [d.lowBps, d.highBps].filter(isNum).sort((a, b) => Math.abs(b) - Math.abs(a))[0] ?? null }))
    .map((d) => ({ ...d, peakBps: isNum(d.wickBps) && Math.abs(d.wickBps) > Math.abs(d.closeBps) ? d.wickBps : d.closeBps }))
    .sort((a, b) => Math.abs(b.peakBps) - Math.abs(a.peakBps)).slice(0, 3);
  return {
    days: full.length,
    from: full[0].date, to: full[full.length - 1].date,
    maxCloseDev: pt(worstClose, 'closeBps'),
    maxWickDown: pt(wickDown, 'lowBps'),
    maxWickUp: pt(wickUp, 'highBps'),
    maxWickDev: maxWick,
    daysOffPeg: full.filter((d) => Math.abs(d.closeBps) > t.offPegBps).length,
    offPegThresholdBps: t.offPegBps,
    medianAbsCloseBps: median(full.map((d) => Math.abs(d.closeBps))),
    stressDays,
  };
}

export function statusFor(absBps, t = THRESHOLDS) {
  if (!isNum(absBps)) return 'unavailable';
  const a = Math.abs(absBps);
  return a >= t.stressBps ? 'stress' : a >= t.watchBps ? 'watch' : 'ok';
}

export const STATUS_RANK = { unavailable: 0, ok: 1, watch: 2, stress: 3 };
export function worstStatus(list) {
  return list.reduce((w, s) => (STATUS_RANK[s] > STATUS_RANK[w] ? s : w), 'unavailable');
}
