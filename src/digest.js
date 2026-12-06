// Daily Media Digest: turns one report into a publish-ready article (Markdown), an X thread draft
// and a downloadable SVG summary card. Pure functions of the report: same data in, same text out.
import { CATEGORIES } from './assets.js';
import { isNum } from './analytics.js';
import { fmtBps, fmtBpsShort, fmtUsd, STATUS_LABEL, STATUS_COLOR, xmlEscape, utcStamp } from './format.js';

const X_LIMIT = 280;
const abs = (x) => (isNum(x) ? Math.abs(x) : -1);
const spreadOf = (a) => (isNum(a.spread?.coreMedianBps) ? a.spread.coreMedianBps : null);
const stats = (a) => a.history?.stats || null;

/** The facts the digest is built from, picked deterministically from the report. */
export function digestFacts(report) {
  const assets = report.assets;
  const bySpread = assets.filter((a) => isNum(spreadOf(a))).sort((a, b) => abs(spreadOf(b)) - abs(spreadOf(a)));
  const widest = bySpread[0] || null;
  const tightest = bySpread[bySpread.length - 1] || null;
  const wickList = assets.filter((a) => stats(a)?.maxWickDev).map((a) => ({ a, ...stats(a).maxWickDev }))
    .sort((x, y) => Math.abs(y.bps) - Math.abs(x.bps));
  const offList = assets.filter((a) => stats(a)).map((a) => ({ a, days: stats(a).daysOffPeg, of: stats(a).days }))
    .sort((x, y) => y.days / y.of - x.days / x.of);
  // stress day = the calendar day on which the most assets had one of their three worst days
  const tally = new Map();
  for (const a of assets) for (const d of stats(a)?.stressDays || []) {
    if (!tally.has(d.date)) tally.set(d.date, []);
    tally.get(d.date).push({ symbol: a.symbol, peakBps: d.peakBps, closeBps: d.closeBps });
  }
  const stressDay = [...tally.entries()].map(([date, hits]) => ({ date, hits: hits.sort((x, y) => Math.abs(y.peakBps) - Math.abs(x.peakBps)) }))
    .sort((x, y) => y.hits.length - x.hits.length || Math.abs(y.hits[0].peakBps) - Math.abs(x.hits[0].peakBps))[0] || null;
  const filterCase = assets.filter((a) => isNum(a.spread?.naiveAllPoolsMedianBps) && isNum(spreadOf(a)))
    .map((a) => ({ a, gap: Math.abs(a.spread.naiveAllPoolsMedianBps - spreadOf(a)) })).sort((x, y) => y.gap - x.gap)[0];
  return {
    date: report.generatedAt.slice(0, 10), stamp: utcStamp(report.generatedAt),
    widest, tightest, worstWick: wickList[0] || null, mostOffPeg: offList[0] || null,
    stressDay: stressDay && stressDay.hits.length >= 2 ? stressDay : null,
    filterCase: filterCase && filterCase.gap >= 5 ? filterCase : null,
    counts: { ok: assets.filter((a) => a.status === 'ok').length, watch: assets.filter((a) => a.status === 'watch').length,
      stress: assets.filter((a) => a.status === 'stress').length, unavailable: assets.filter((a) => a.status === 'unavailable').length, total: assets.length },
  };
}

export function headline(report, f = digestFacts(report)) {
  if (!f.widest) return `PegWatch Daily, ${f.date}: no spread data available`;
  const w = f.widest, s = spreadOf(w);
  const dir = w.model === 'market' ? (s >= 0 ? 'above its market price' : 'below its market price') : (s >= 0 ? 'above peg' : 'below peg');
  return `${w.symbol} trades ${Math.abs(s).toFixed(0)} bps ${dir} on Solana DEXs; ${f.counts.ok} of ${f.counts.total} tracked pegs are within 20 bps`;
}

const histCell = (p) => (p ? `${fmtBps(p.bps)} (${p.date})` : 'unavailable');
function row(a) {
  const s = stats(a);
  return `| ${a.symbol} | ${STATUS_LABEL[a.status]} | ${fmtBps(spreadOf(a))} | ${isNum(a.liquidity?.coreReserveUsd) ? fmtUsd(a.liquidity.coreReserveUsd) : 'unavailable'} | ${s ? histCell(s.maxCloseDev) : 'unavailable'} | ${s ? (a.history.wicksAvailable ? histCell(s.maxWickDev) : 'not compared') : 'unavailable'} | ${s ? `${s.daysOffPeg} of ${s.days}` : 'unavailable'} |`;
}

export function buildMarkdown(report, f = digestFacts(report)) {
  const L = [];
  L.push(`# ${headline(report, f)}`, '');
  L.push(`*PegWatch Daily Digest, ${f.date}. Data as of ${f.stamp}${report.mode === 'snapshot' ? ' (recorded snapshot)' : ''}. Data by CoinGecko API.*`, '');
  L.push('## Key numbers', '');
  if (f.widest) L.push(`- **Widest DEX spread:** ${f.widest.symbol} at ${fmtBps(spreadOf(f.widest))} versus ${f.widest.spread.reference} (liquidity-weighted median of ${f.widest.spread.corePools} core pool${f.widest.spread.corePools === 1 ? '' : 's'}, ${fmtUsd(f.widest.liquidity.coreReserveUsd)} deep).`);
  if (f.tightest && f.tightest !== f.widest) L.push(`- **Tightest:** ${f.tightest.symbol} at ${fmtBps(spreadOf(f.tightest))}.`);
  if (f.worstWick) L.push(`- **Largest intraday dislocation in ${report.historyDays} days:** ${f.worstWick.a.symbol}, ${fmtBps(f.worstWick.bps)} on ${f.worstWick.date} (single-pool wick; its worst daily close was ${fmtBps(stats(f.worstWick.a).maxCloseDev.bps)}).`);
  if (f.mostOffPeg) L.push(`- **Most days off peg:** ${f.mostOffPeg.a.symbol} closed more than ${report.thresholds.offPegBps} bps from its reference on ${f.mostOffPeg.days} of ${f.mostOffPeg.of} days.`);
  L.push(`- **Peg health now:** ${f.counts.ok} OK, ${f.counts.watch} WATCH, ${f.counts.stress} STRESS${f.counts.unavailable ? `, ${f.counts.unavailable} unavailable` : ''} across ${f.counts.total} assets.`, '');
  if (f.stressDay) {
    L.push(`## Stress day: ${f.stressDay.date}`, '');
    L.push(`${f.stressDay.hits.length} tracked assets had one of their three worst days of the window on ${f.stressDay.date}:`, '');
    for (const h of f.stressDay.hits) L.push(`- ${h.symbol}: peak ${fmtBps(h.peakBps)}, daily close ${fmtBps(h.closeBps)}`);
    L.push('', 'The gap between peak and close is the story: intraday dislocations were deep, but most were arbitraged back by the daily close.', '');
  }
  for (const c of CATEGORIES) {
    const list = report.assets.filter((a) => a.category === c.id);
    L.push(`## ${c.label}`, '', `*${c.blurb}.*`, '');
    L.push('| Asset | Status | Spread now | Core liq. | Max close dev. (90d) | Max wick (90d) | Days > 20 bps |', '|---|---|---|---|---|---|---|');
    for (const a of list) L.push(row(a));
    L.push('');
  }
  if (f.filterCase) {
    const a = f.filterCase.a;
    L.push('## Why the pool filter matters', '', `${a.symbol}: a naive liquidity-weighted median over every listed pool reads ${fmtBps(a.spread.naiveAllPoolsMedianBps)}. Restricted to core pools (direct quote, at least $100K, at least 2% of direct liquidity) it reads ${fmtBps(spreadOf(a))}. ${a.spread.indirectPools} indirect and ${a.spread.thinPools} thin pools are excluded from the headline.`, '');
  }
  L.push('## Methodology', '');
  for (const m of report.methodology) L.push(`- ${m}`);
  L.push('', '## Sources', '');
  for (const a of report.assets) {
    const e = a.evidence || {};
    const parts = [];
    if (e.pools) parts.push(`pools \`${e.pools.endpoint}\``);
    if (e.ohlcv) parts.push(`history \`${e.ohlcv.endpoint}\` ([GeckoTerminal](${e.ohlcv.links[0].url}), [Solscan](${e.ohlcv.links[1].url}))`);
    L.push(`- **${a.symbol}**: [token on Solscan](${a.links.solscan}), [CoinGecko](${a.links.coingecko})${parts.length ? `; ${parts.join('; ')}` : ''}`);
  }
  L.push('', `All figures come from the CoinGecko API (market data and on-chain DEX data), fetched ${f.stamp}. Analytics only, not financial advice.`, '', '**Data by CoinGecko API** · generated by PegWatch', '');
  return L.join('\n');
}

const clip = (s) => (s.length <= X_LIMIT ? s : `${s.slice(0, X_LIMIT - 1).trimEnd()}…`);

export function buildThread(report, f = digestFacts(report)) {
  const posts = [];
  const cat = (id) => report.assets.filter((a) => a.category === id);
  const line = (a) => `${a.symbol} ${fmtBpsShort(spreadOf(a))}`;
  posts.push(`Solana peg check, ${f.date} (bps vs reference):\n\n${f.widest ? `Widest: ${f.widest.symbol} ${fmtBps(spreadOf(f.widest), 0)}\n` : ''}${f.counts.ok}/${f.counts.total} pegs within 20 bps, ${f.counts.watch} on watch, ${f.counts.stress} stressed.\n\nThread 🧵`);
  posts.push(`Tokenized stocks, DEX price vs token market price:\n\n${cat('stocks').map(line).join('\n')}\n\nReference is the token's own market price. This is DEX dislocation, not premium to the real share.`);
  posts.push(`Solana LSTs, pool ratio vs market ratio (bps):\n\n${cat('lst').map(line).join('\n')}\n\nVs their 90d ratio trend: ${cat('lst').map((a) => `${a.symbol} ${fmtBpsShort(a.headlineBps)}`).join(', ')}.`);
  posts.push(`Long-tail stablecoins:\n\n${cat('stable').map(line).join('\n')}\n\nPYUSD and USDS vs $1, EURC vs EUR/USD, USDY (yield-bearing) vs its market price.`);
  if (f.stressDay) posts.push(`Stress day in the last ${report.historyDays}d: ${f.stressDay.date}.\n\n${f.stressDay.hits.slice(0, 4).map((h) => `${h.symbol}: peak ${fmtBpsShort(h.peakBps)}, close ${fmtBpsShort(h.closeBps)}`).join('\n')}\n\nDeep intraday wicks, mostly arbitraged back by the close.`);
  if (f.mostOffPeg) posts.push(`Most persistent drift: ${f.mostOffPeg.a.symbol} closed >20 bps from its reference on ${f.mostOffPeg.days} of ${f.mostOffPeg.of} days.${f.filterCase ? `\n\nFilter check: ${f.filterCase.a.symbol} reads ${fmtBpsShort(f.filterCase.a.spread.naiveAllPoolsMedianBps)} bps across all pools, ${fmtBpsShort(spreadOf(f.filterCase.a))} on core pools only.` : ''}`);
  posts.push(`Method: liquidity-weighted median over core pools only (direct quote, ≥$100K, ≥2% of liquidity). Thin and indirect pools are shown, never counted.\n\nData by CoinGecko API. Not financial advice.`);
  return posts.map((text, i) => { const t = clip(`${i + 1}/${posts.length} ${text}`); return { n: i + 1, text: t, chars: [...t].length }; });
}

export function buildCardSvg(report, f = digestFacts(report)) {
  const W = 1200, H = 675, e = xmlEscape;
  const colX = [60, 440, 820], colW = 320;
  const cols = CATEGORIES.map((c, i) => {
    const list = report.assets.filter((a) => a.category === c.id);
    const rows = list.map((a, k) => {
      const y = 300 + k * 62, v = a.headlineBps, col = STATUS_COLOR[a.status];
      return `<g><circle cx="${colX[i] + 10}" cy="${y - 8}" r="8" fill="${col}"/><text x="${colX[i] + 30}" y="${y}" class="sym">${e(a.symbol)}</text><text x="${colX[i] + colW}" y="${y}" class="val" text-anchor="end" fill="${col}">${e(fmtBpsShort(v))} bps</text><line x1="${colX[i]}" y1="${y + 20}" x2="${colX[i] + colW}" y2="${y + 20}" stroke="#1e293b"/></g>`;
    }).join('');
    return `<text x="${colX[i]}" y="236" class="cat">${e(c.label.toUpperCase())}</text>${rows}`;
  }).join('');
  const head = f.widest ? `${f.widest.symbol} ${fmtBps(spreadOf(f.widest), 0)} vs ${f.widest.model === 'market' ? 'market price' : 'peg'}` : 'No spread data';
  const sub = `${f.counts.ok} of ${f.counts.total} pegs within 20 bps · ${f.counts.watch} watch · ${f.counts.stress} stress`;
  return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" role="img" aria-label="PegWatch daily summary card">
<defs><linearGradient id="bg" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#0b1220"/><stop offset="1" stop-color="#111a2e"/></linearGradient></defs>
<style>text{font-family:Inter,'Segoe UI',Helvetica,Arial,sans-serif}.brand{font-size:26px;font-weight:700;fill:#e2e8f0}.date{font-size:22px;fill:#94a3b8}.head{font-size:54px;font-weight:800;fill:#f8fafc}.sub{font-size:24px;fill:#cbd5e1}.cat{font-size:18px;font-weight:700;fill:#7dd3fc;letter-spacing:2px}.sym{font-size:30px;font-weight:600;fill:#e2e8f0}.val{font-size:30px;font-weight:700}.foot{font-size:20px;fill:#94a3b8}</style>
<rect width="${W}" height="${H}" fill="url(#bg)"/>
<rect x="0" y="0" width="${W}" height="8" fill="#38bdf8"/>
<text x="60" y="70" class="brand">PegWatch · Solana peg health</text>
<text x="${W - 60}" y="70" class="date" text-anchor="end">${e(f.stamp)}</text>
<text x="60" y="140" class="head">${e(head)}</text>
<text x="60" y="184" class="sub">${e(sub)}</text>
${cols}
<text x="60" y="${H - 62}" class="foot">DEX spread: liquidity-weighted median of core pools. LSTs (SOL ratio) and USDY: vs their 90-day trend.</text>
<text x="60" y="${H - 30}" class="foot">Data by CoinGecko API${report.mode === 'snapshot' ? ' · recorded snapshot' : ''} · Not financial advice</text>
<text x="${W - 60}" y="${H - 30}" class="foot" text-anchor="end">pegwatch</text>
</svg>
`;
}

export function buildDigest(report) {
  const f = digestFacts(report);
  return {
    date: f.date, generatedAt: report.generatedAt, mode: report.mode, headline: headline(report, f),
    markdown: buildMarkdown(report, f), thread: buildThread(report, f), cardSvg: buildCardSvg(report, f),
    attribution: report.attribution,
  };
}
