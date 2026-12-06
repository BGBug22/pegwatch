// PegWatch engine: turns CoinGecko responses into a peg-health report.
// Every number carries evidence keys; anything missing is reported as `unavailable`, never guessed.
import { ASSETS, CATEGORIES, MODEL_NOTES, SOL_MINT, directCounters } from './assets.js';
import { RateLimitError, publicUrl } from './coingecko.js';
import {
  THRESHOLDS, num, isNum, bps, classifyPools, spreadSummary, logTrend, deviationSeries,
  historyStats, statusFor, worstStatus, dayOf,
} from './analytics.js';

export const HISTORY_DAYS = 90;
const NET = '/onchain/networks/solana';
const solscanToken = (m) => `https://solscan.io/token/${m}`;
const solscanAccount = (a) => `https://solscan.io/account/${a}`;
const geckoPool = (a) => `https://www.geckoterminal.com/solana/pools/${a}`;
const cgCoin = (id) => `https://www.coingecko.com/en/coins/${id}`;
const mintOf = (rel) => String(rel?.data?.id || '').replace(/^solana_/, '');

function evidence(client, res, label, links = []) {
  return {
    label, source: 'CoinGecko API', endpoint: res.path,
    url: publicUrl(client.baseUrl, res.path, res.params), fetchedAt: res.fetchedAt, links,
  };
}
const unavailable = (reason) => ({ status: 'unavailable', reason });

/** Normalise one pool row from /tokens/{mint}/pools for the given asset. */
export function normalisePool(row, mint) {
  const a = row.attributes || {};
  const base = mintOf(row.relationships?.base_token), quote = mintOf(row.relationships?.quote_token);
  const isBase = base === mint;
  return {
    address: a.address, name: a.name, dex: row.relationships?.dex?.data?.id || 'unknown',
    counterMint: isBase ? quote : base,
    priceUsd: num(isBase ? a.base_token_price_usd : a.quote_token_price_usd),
    // pure pool ratio: price of the asset in units of the other token of this pool
    priceInCounter: num(isBase ? a.base_token_price_quote_token : a.quote_token_price_base_token),
    reserveUsd: num(a.reserve_in_usd),
    volume24hUsd: num(a.volume_usd?.h24),
    links: { solscan: solscanAccount(a.address), geckoterminal: geckoPool(a.address) },
  };
}

/** Choose the pool whose history we chart: deepest core pool against the preferred counter token. */
export function pickPrimaryPool(classified, counterMint) {
  const byDepth = (a, b) => b.reserveUsd - a.reserveUsd;
  const core = classified.filter((p) => p.tier === 'core').sort(byDepth);
  return core.find((p) => p.counterMint === counterMint)
    || classified.filter((p) => p.tier !== 'indirect' && p.counterMint === counterMint && isNum(p.reserveUsd)).sort(byDepth)[0]
    || core[0] || null;
}

export function parseCandles(list, nowSec) {
  const today = dayOf(nowSec);
  return (list || []).map((r) => ({ ts: r[0], open: num(r[1]), high: num(r[2]), low: num(r[3]), close: num(r[4]), volume: num(r[5]) }))
    .filter((c) => isNum(c.ts) && isNum(c.close))
    .sort((a, b) => a.ts - b.ts)
    .map((c) => ({ ...c, partial: dayOf(c.ts) === today }));
}

/** Map of 'YYYY-MM-DD' (the day that just closed) -> value, from a CoinGecko daily market_chart series. */
export function dailyCloseMap(prices) {
  const m = new Map();
  for (const [ms, v] of prices || []) {
    if (!isNum(v)) continue;
    const d = new Date(ms);
    const midnight = d.getUTCHours() === 0 && d.getUTCMinutes() === 0;
    // a 00:00 UTC point is the close of the previous day; the trailing "now" point belongs to today
    m.set(dayOf(Math.floor(ms / 1000) - (midnight ? 86400 : 0)), v);
  }
  return m;
}

async function tryGet(client, path, params) {
  try { return { ok: true, res: await client.get(path, params) }; }
  catch (e) { if (e instanceof RateLimitError) throw e; return { ok: false, error: e.message }; }
}

async function buildAsset(client, asset, shared, nowSec) {
  const out = {
    symbol: asset.symbol, name: asset.name, category: asset.category, model: asset.model, mint: asset.mint,
    methodology: MODEL_NOTES[asset.model], evidence: {},
    links: { solscan: solscanToken(asset.mint), coingecko: cgCoin(asset.cgId) },
  };

  // --- market reference -------------------------------------------------------------------------
  const sp = shared.simple.ok ? shared.simple.res.data?.[asset.cgId] : null;
  const marketUsd = num(sp?.usd);
  if (shared.simple.ok) out.evidence.market = evidence(client, shared.simple.res, 'Aggregated market price', [{ label: 'CoinGecko', url: cgCoin(asset.cgId) }]);
  if (shared.eurusd.value && asset.model === 'eur') out.evidence.fx = shared.eurusd.evidence;

  let refNow = null, refLabel = '', refUnit = 'USD';
  if (asset.model === 'usd') { refNow = 1; refLabel = '1.00 USD'; }
  else if (asset.model === 'eur') { refNow = shared.eurusd.value; refLabel = 'EUR/USD rate'; }
  else if (asset.model === 'sol_ratio') {
    // compare in SOL terms: both sides of the market ratio come from one CoinGecko snapshot, so SOL's own moves cancel out
    const solUsd = num(shared.simple.ok ? shared.simple.res.data?.solana?.usd : null);
    refNow = isNum(marketUsd) && isNum(solUsd) && solUsd > 0 ? marketUsd / solUsd : null;
    refLabel = 'CoinGecko market ratio (token/SOL)'; refUnit = 'SOL';
  } else { refNow = marketUsd; refLabel = 'CoinGecko market price'; }
  out.reference = isNum(refNow)
    ? { price: refNow, unit: refUnit, label: refLabel, evidence: asset.model === 'usd' ? [] : [asset.model === 'eur' ? 'fx' : 'market'] }
    : unavailable(`${refLabel} not returned`);
  out.market = isNum(marketUsd)
    ? { priceUsd: marketUsd, vsReferenceBps: asset.model === 'usd' || asset.model === 'eur' ? bps(marketUsd, refNow) : null,
        updatedAt: sp.last_updated_at ? new Date(sp.last_updated_at * 1000).toISOString() : null, evidence: ['market'] }
    : unavailable('market price not returned');

  // --- pools: current DEX spread and depth ------------------------------------------------------
  const poolsRes = await tryGet(client, `${NET}/tokens/${asset.mint}/pools`, {});
  let classified = [], primary = null;
  if (!poolsRes.ok) {
    out.spread = unavailable(poolsRes.error); out.liquidity = unavailable(poolsRes.error); out.pools = [];
  } else {
    out.evidence.pools = evidence(client, poolsRes.res, 'Solana DEX pools (top 20)', [{ label: 'Solscan token', url: solscanToken(asset.mint) }]);
    const rows = (poolsRes.res.data?.data || []).map((r) => normalisePool(r, asset.mint))
      // LSTs: use the raw pool ratio of SOL-quoted pools (no USD conversion at all). Others: pool USD price.
      .map((p) => ({ ...p, price: refUnit === 'SOL' ? (p.counterMint === SOL_MINT ? p.priceInCounter : null) : p.priceUsd, priceUnit: refUnit }));
    const cls = classifyPools(rows, directCounters(asset));
    const sum = spreadSummary(cls.pools, isNum(refNow) ? refNow : null);
    classified = sum.pools;
    primary = pickPrimaryPool(classified, asset.counter);
    const order = { core: 0, thin: 1, indirect: 2 };
    out.pools = classified.map((p) => ({ ...p, primary: !!primary && p.address === primary.address }))
      .sort((a, b) => order[a.tier] - order[b.tier] || b.reserveUsd - a.reserveUsd);
    out.spread = isNum(sum.coreMedianBps)
      ? { coreMedianBps: sum.coreMedianBps, naiveAllPoolsMedianBps: sum.naiveAllPoolsMedianBps,
          coreRange: sum.coreRange, thinRange: sum.thinRange, indirectRange: sum.indirectRange,
          corePools: sum.coreCount, thinPools: sum.thinCount, indirectPools: sum.indirectCount,
          promotedThinPool: cls.promoted, reference: refLabel, unit: refUnit,
          evidence: ['pools', ...(out.reference.evidence || [])] }
      : unavailable(isNum(refNow) ? 'no priced pool' : 'no reference price');
    out.liquidity = rows.length
      ? { coreReserveUsd: sum.coreReserveUsd, thinReserveUsd: sum.thinReserveUsd, coreVolume24hUsd: sum.coreVolume24hUsd,
          deepestPool: primary ? { name: primary.name, dex: primary.dex, reserveUsd: primary.reserveUsd, address: primary.address } : null,
          evidence: ['pools'] }
      : unavailable('no pools returned');
  }

  // --- 90-day history ---------------------------------------------------------------------------
  out.history = unavailable('no pool to chart');
  if (primary) {
    const tokenRatio = asset.model === 'sol_ratio';
    if (tokenRatio && primary.counterMint !== SOL_MINT) {
      out.history = unavailable('no SOL-quoted pool found for the ratio history');
    } else {
      const params = { limit: HISTORY_DAYS, token: asset.mint, ...(tokenRatio ? { currency: 'token' } : {}) };
      const oh = await tryGet(client, `${NET}/pools/${primary.address}/ohlcv/day`, params);
      if (!oh.ok) out.history = unavailable(oh.error);
      else {
        out.evidence.ohlcv = evidence(client, oh.res, `Daily OHLCV, ${primary.name} on ${primary.dex}`, [
          { label: 'GeckoTerminal pool', url: geckoPool(primary.address) }, { label: 'Solscan pool', url: solscanAccount(primary.address) }]);
        const candles = parseCandles(oh.res.data?.data?.attributes?.ohlcv_list, nowSec);
        const built = await buildHistory(client, asset, candles, shared, out);
        out.history = built;
      }
    }
  }

  // --- status -----------------------------------------------------------------------------------
  const latest = out.history.series ? [...out.history.series].reverse().find((d) => isNum(d.closeBps)) : null;
  const parts = [];
  if (isNum(out.spread.coreMedianBps)) parts.push(statusFor(out.spread.coreMedianBps));
  if (latest && (asset.model === 'sol_ratio' || asset.model === 'yield_trend')) parts.push(statusFor(latest.closeBps));
  out.status = parts.length ? worstStatus(parts) : 'unavailable';
  out.headlineBps = asset.model === 'sol_ratio' || asset.model === 'yield_trend'
    ? (latest ? latest.closeBps : null) : (isNum(out.spread.coreMedianBps) ? out.spread.coreMedianBps : null);
  out.headlineLabel = asset.model === 'sol_ratio' ? 'ratio vs trend' : asset.model === 'yield_trend' ? 'price vs trend' : `DEX vs ${refLabel}`;
  return out;
}

async function buildHistory(client, asset, candles, shared, out) {
  if (candles.length < 10) return unavailable(`only ${candles.length} daily candles returned`);
  let refAt, wicks = true, unit = 'USD', refLabel, trend = null, evKeys = ['ohlcv'];
  if (asset.model === 'usd') { refAt = () => 1; refLabel = '1.00 USD'; }
  else if (asset.model === 'sol_ratio' || asset.model === 'yield_trend') {
    trend = logTrend(candles.filter((c) => !c.partial));
    if (!trend) return unavailable('not enough candles to fit a trend');
    refAt = (c) => trend.at(c.ts);
    unit = asset.model === 'sol_ratio' ? 'SOL' : 'USD';
    refLabel = asset.model === 'sol_ratio' ? 'Theil-Sen trend of the SOL ratio' : 'Theil-Sen trend of the USD price';
  } else if (asset.model === 'eur') {
    if (!shared.fxDaily.ok) return unavailable(`EUR/USD history unavailable: ${shared.fxDaily.error}`);
    const fx = shared.fxDaily.map; wicks = false;
    refAt = (c) => fx.get(dayOf(c.ts)) ?? null;
    refLabel = 'daily EUR/USD rate'; evKeys.push('fxHistory'); out.evidence.fxHistory = shared.fxDaily.evidence;
  } else {
    const mc = await tryGet(client, `/coins/${asset.cgId}/market_chart`, { vs_currency: 'usd', days: HISTORY_DAYS, interval: 'daily' });
    if (!mc.ok) return unavailable(`market history unavailable: ${mc.error}`);
    out.evidence.marketHistory = evidence(client, mc.res, 'Daily aggregated market price', [{ label: 'CoinGecko', url: cgCoin(asset.cgId) }]);
    const map = dailyCloseMap(mc.res.data?.prices); wicks = false;
    refAt = (c) => map.get(dayOf(c.ts)) ?? null;
    refLabel = 'daily CoinGecko market price'; evKeys.push('marketHistory');
  }
  const series = deviationSeries(candles, refAt, { wicks });
  const stats = historyStats(series);
  if (!stats) return unavailable('no comparable daily closes');
  return {
    unit, reference: refLabel, wicksAvailable: wicks,
    wicksNote: wicks ? null : 'Intraday wicks are not compared: the reference itself moves during the day, so only daily closes are comparable.',
    trendAnnualisedPct: trend ? trend.annualisedPct : null,
    stats, series, evidence: evKeys,
  };
}

async function sharedInputs(client) {
  const ids = [...ASSETS.map((a) => a.cgId), 'solana'].sort().join(',');
  const simple = await tryGet(client, '/simple/price', { ids, vs_currencies: 'usd,eur', include_last_updated_at: 'true', precision: 'full' });
  // EUR/USD now: ratio of the USD and EUR quotes of SOL (same asset, same instant).
  const eurusd = { value: null, evidence: null };
  if (simple.ok) {
    const s = simple.res.data?.solana;
    if (isNum(num(s?.usd)) && isNum(num(s?.eur)) && s.eur > 0) {
      eurusd.value = s.usd / s.eur;
      eurusd.evidence = { ...evidence(client, simple.res, 'EUR/USD from SOL quoted in USD and EUR'), derived: 'solana.usd / solana.eur' };
    }
  }
  // EUR/USD daily history: bitcoin market chart in USD divided by the same chart in EUR.
  let fxDaily = { ok: false, error: 'not requested' };
  const [u, e] = await Promise.all([
    tryGet(client, '/coins/bitcoin/market_chart', { vs_currency: 'usd', days: HISTORY_DAYS, interval: 'daily' }),
    tryGet(client, '/coins/bitcoin/market_chart', { vs_currency: 'eur', days: HISTORY_DAYS, interval: 'daily' }),
  ]);
  if (u.ok && e.ok) {
    const mu = dailyCloseMap(u.res.data?.prices), me = dailyCloseMap(e.res.data?.prices), map = new Map();
    for (const [d, v] of mu) if (isNum(me.get(d)) && me.get(d) > 0) map.set(d, v / me.get(d));
    fxDaily = { ok: map.size > 0, map, error: map.size ? null : 'empty series',
      evidence: { ...evidence(client, u.res, 'Daily EUR/USD from BTC quoted in USD and EUR'), derived: 'bitcoin(usd) / bitcoin(eur), daily' } };
  } else fxDaily = { ok: false, error: (u.ok ? e.error : u.error) };
  return { simple, eurusd, fxDaily };
}

export function summarise(assets) {
  return CATEGORIES.map((c) => {
    const list = assets.filter((a) => a.category === c.id);
    const count = (s) => list.filter((a) => a.status === s).length;
    return { id: c.id, label: c.label, blurb: c.blurb, status: worstStatus(list.map((a) => a.status)),
      ok: count('ok'), watch: count('watch'), stress: count('stress'), unavailable: count('unavailable'),
      symbols: list.map((a) => a.symbol) };
  });
}

export const METHODOLOGY = [
  `Current DEX spread = liquidity-weighted median of pool prices versus the reference, over core pools only. A pool is core when it is a direct pool (quoted in USDC or USDT for USD-referenced assets, in SOL for LSTs), holds at least $${THRESHOLDS.coreMinReserveUsd.toLocaleString('en-US')} and at least ${THRESHOLDS.coreMinShare * 100}% of the asset's direct-pool liquidity (top 20 pools returned by the API).`,
  'Thin pools (direct but too small) and indirect pools (any other counter token) are listed but never move the headline. An indirect pool\'s USD reserve and converted price both depend on the other token, so a large "reserve" against an illiquid token is not real depth, and a moving counter leaks into the price. The naive all-pools median is shown next to the filtered one so the effect of the filter is visible.',
  'LST spreads use the raw pool ratio of SOL-quoted pools versus the CoinGecko token/SOL market ratio (both USD quotes from one response), so SOL\'s own volatility cannot show up as a fake spread. If all four LSTs show the same small offset at once, that offset comes from the market reference, not from the pools; the ratio-vs-trend number is the cleaner peg signal for LSTs.',
  'A weighted median is used instead of a weighted mean so that one pool printing an odd price cannot drag the result.',
  `History uses ${HISTORY_DAYS} daily candles of the deepest core pool against USDC (or SOL for LSTs). Close deviation and intraday wick deviation are reported separately: a wick in one pool can be a single trade, a close is harder to fake.`,
  `An off-peg day is a daily close more than ${THRESHOLDS.offPegBps} bps from the reference. Status: OK below ${THRESHOLDS.watchBps} bps, WATCH from ${THRESHOLDS.watchBps} bps, STRESS from ${THRESHOLDS.stressBps} bps.`,
  'Tokenized stocks: CoinGecko has no price for the underlying share, so the reference is the token\'s own aggregated market price. The number is DEX-vs-market dislocation, not premium to the real stock. Daily pool closes and daily market prices are both taken at 00:00 UTC; a few bps of timing noise remain.',
  'LSTs and USDY are meant to appreciate, so they are measured against a robust Theil-Sen trend of their own ratio or price, not against a fixed number. The trend is an estimate of fair value, not the on-chain redemption rate.',
  'EURC is measured against EUR/USD derived from CoinGecko quotes of one asset in both currencies. Pool USD prices come from GeckoTerminal, which converts through the quote token, so a USDC wobble leaks into USDC-quoted pools.',
  'Pool depth is reserve in USD as reported by the API. It is not a price-impact simulation: concentrated-liquidity pools can be much deeper or shallower near the current price than their reserve suggests.',
  'Core pools can disagree with each other (the core range is shown on each asset page). When they do, the weighted median follows the deepest pool, so the headline can step by tens of bps when one large pool trades.',
  'FX and equity markets are closed on weekends. References for EURC and the tokenized stocks can be stale then, so weekend readings for those assets deserve extra caution.',
  'Anything the API did not return is shown as "unavailable". Nothing is interpolated or invented.',
];

export async function buildReport(client, { now = Date.now() } = {}) {
  const nowMs = client.mode === 'snapshot' && client.capturedAt ? Date.parse(client.capturedAt) : now;
  const nowSec = Math.floor(nowMs / 1000);
  const shared = await sharedInputs(client);
  // the client caps concurrency, so this stays far below the API rate limit (about 28 calls per report)
  const assets = await Promise.all(ASSETS.map((a) => buildAsset(client, a, shared, nowSec)));
  return {
    product: 'PegWatch', generatedAt: new Date(nowMs).toISOString(), mode: client.mode,
    snapshotCapturedAt: client.mode === 'snapshot' ? client.capturedAt : null,
    attribution: 'Data by CoinGecko API', attributionUrl: 'https://www.coingecko.com/en/api',
    thresholds: THRESHOLDS, historyDays: HISTORY_DAYS,
    fx: shared.eurusd.value ? { eurusd: shared.eurusd.value, evidence: shared.eurusd.evidence } : unavailable('EUR/USD not derivable'),
    categories: summarise(assets), assets, methodology: METHODOLOGY,
    disclaimer: 'Analytics only. Not financial advice.',
  };
}

/** Light version for the health map: drop per-day series except what a sparkline needs. */
export function compactReport(report) {
  return { ...report, assets: report.assets.map((a) => ({
    ...a, pools: undefined, evidence: undefined,
    history: a.history.series ? { ...a.history, series: undefined, spark: a.history.series.map((d) => (isNum(d.closeBps) ? Math.round(d.closeBps * 10) / 10 : null)) } : a.history,
  })) };
}
