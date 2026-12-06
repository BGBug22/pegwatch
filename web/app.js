import { esc, fmtBps, fmtUsd, fmtPrice, stamp, isNum, STATUS_LABEL, sparkSvg, chartSvg, mdToHtml } from './lib.js';

const app = document.getElementById('app');
const $ = (s, r = document) => r.querySelector(s);
const cache = new Map();
// Data source: the local PegWatch server (JSON API) or, for the static Live Demo, pre-built JSON files
// generated from recorded CoinGecko API responses (no API calls and no key in the browser).
const STATIC = document.querySelector('meta[name="pegwatch-data"]')?.content === 'static';
const dataUrl = (path) => (STATIC ? `demo-data/${path.replace(/^\/api\//, '').replace(/\//g, '-')}.json` : path.replace(/^\//, ''));
async function api(path) {
  if (cache.has(path)) return cache.get(path);
  const p = fetch(dataUrl(path)).then(async (r) => { const j = await r.json().catch(() => ({})); if (!r.ok) throw new Error(j.error || `HTTP ${r.status}`); return j; });
  cache.set(path, p); p.catch(() => cache.delete(path));
  return p;
}
function toast(msg) { const t = document.createElement('div'); t.className = 'toast'; t.textContent = msg; document.body.appendChild(t); setTimeout(() => t.remove(), 1600); }
async function copy(text) { try { await navigator.clipboard.writeText(text); toast('Copied'); } catch { toast('Copy failed: select and copy manually'); } }
function download(name, data, type) { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([data], { type })); a.download = name; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 2000); }

function chrome(meta) {
  const m = $('#mode'); m.textContent = meta.mode === 'live' ? 'Live' : 'Snapshot'; m.className = `badge ${meta.mode}`;
  $('#stamp').textContent = `Data as of ${stamp(meta.generatedAt)}`;
  const b = $('#banner');
  if (STATIC) { b.hidden = false; b.innerHTML = `<b>Snapshot data, captured ${esc(stamp(meta.generatedAt))}.</b> This Live Demo replays real CoinGecko API responses: no API calls and no API key in your browser. <a href="https://github.com/BGBug22/pegwatch#run-it-one-command" target="_blank" rel="noopener">Run PegWatch with your own key for live data ↗</a>`; }
  else if (meta.mode === 'snapshot') { b.hidden = false; b.textContent = `Snapshot data, captured ${stamp(meta.generatedAt)}: recorded CoinGecko API responses. Set COINGECKO_API_KEY and restart for live data.`; } else b.hidden = true;
}
const bpsSpan = (v, status, unit = 'bps') => `<span class="c-${status || 'unavailable'}">${fmtBps(v)}</span><small>${isNum(v) ? unit : ''}</small>`;
const pill = (s) => `<span class="pill ${s}">${STATUS_LABEL[s]}</span>`;

// ---------- Health map ----------
function tile(a) {
  const s = a.history?.stats, sp = a.spread || {};
  return `<a class="tile ${a.status}" href="#/asset/${encodeURIComponent(a.symbol)}">
    <div class="t-top"><div><span class="sym">${esc(a.symbol)}</span><span class="nm">${esc(a.name)}</span></div>${pill(a.status)}</div>
    <div class="t-mid"><div><div class="big">${bpsSpan(a.headlineBps, a.status)}</div><div class="lbl">${esc(a.headlineLabel)}</div></div>${sparkSvg(a.history?.spark || [], { band: 20 })}</div>
    <div class="t-stats">
      <div><b>${isNum(sp.coreMedianBps) ? fmtBps(sp.coreMedianBps) + ' bps' : 'unavailable'}</b><span>DEX spread now</span></div>
      <div><b>${s ? fmtBps(s.maxCloseDev.bps) + ' bps' : 'unavailable'}</b><span>max close, ${s ? s.days : 90}d</span></div>
      <div><b>${s ? `${s.daysOffPeg} / ${s.days}` : 'unavailable'}</b><span>days &gt; 20 bps</span></div>
    </div>
    <div class="t-more">Core liquidity ${fmtUsd(a.liquidity?.coreReserveUsd)} · pools, chart and evidence →</div></a>`;
}
async function viewMap() {
  const r = await api('/api/report'); chrome(r);
  const A = r.assets, n = (st) => A.filter((a) => a.status === st).length;
  const widest = A.filter((a) => isNum(a.spread?.coreMedianBps)).sort((x, y) => Math.abs(y.spread.coreMedianBps) - Math.abs(x.spread.coreMedianBps))[0];
  const wick = A.filter((a) => a.history?.stats?.maxWickDev).map((a) => ({ a, ...a.history.stats.maxWickDev })).sort((x, y) => Math.abs(y.bps) - Math.abs(x.bps))[0];
  const off = A.filter((a) => a.history?.stats).sort((x, y) => y.history.stats.daysOffPeg - x.history.stats.daysOffPeg)[0];
  app.innerHTML = `
    <h1>Peg Health Map</h1>
    <p class="lede">How far ${A.length} pegged long-tail Solana assets trade from where they should, right now and over the last ${r.historyDays} days. Spreads are liquidity-weighted medians over core DEX pools; thin and indirect pools are shown but never counted.</p>
    <div class="strip">
      <div class="kpi"><div class="k">Peg health now</div><div class="v"><span class="c-ok">${n('ok')}</span> · <span class="c-watch">${n('watch')}</span> · <span class="c-stress">${n('stress')}</span></div><div class="s">OK · watch · stress${n('unavailable') ? ` · ${n('unavailable')} n/a` : ''}</div></div>
      <div class="kpi"><div class="k">Widest DEX spread</div><div class="v">${widest ? `${esc(widest.symbol)} ${fmtBps(widest.spread.coreMedianBps)} bps` : 'unavailable'}</div><div class="s">${widest ? `vs ${esc(widest.spread.reference)}` : ''}</div></div>
      <div class="kpi"><div class="k">Largest ${r.historyDays}d wick</div><div class="v">${wick ? `${esc(wick.a.symbol)} ${fmtBps(wick.bps)} bps` : 'unavailable'}</div><div class="s">${wick ? `${wick.date}, intraday, one pool` : ''}</div></div>
      <div class="kpi"><div class="k">Most days off peg</div><div class="v">${off ? `${esc(off.symbol)} ${off.history.stats.daysOffPeg} / ${off.history.stats.days}` : 'unavailable'}</div><div class="s">daily closes &gt; ${r.thresholds.offPegBps} bps away</div></div>
    </div>
    <div class="cats">${r.categories.map((c) => `<section class="cat"><div class="cat-h"><h2>${esc(c.label)}</h2>${pill(c.status)}</div><div class="cat-b">${esc(c.blurb)}</div>${A.filter((a) => a.category === c.id).map(tile).join('')}</section>`).join('')}</div>
    <section class="box"><h2>Methodology and honest limits</h2><ul class="method">${r.methodology.map((m) => `<li>${esc(m)}</li>`).join('')}</ul>
    <p class="note"><b>${esc(r.attribution)}</b>. EUR/USD used for EURC: ${isNum(r.fx?.eurusd) ? r.fx.eurusd.toFixed(4) : 'unavailable'}. ${esc(r.disclaimer)}</p></section>`;
}

// ---------- Asset detail ----------
function evBlock(a, keys) {
  const rows = (keys || []).map((k) => a.evidence?.[k]).filter(Boolean).map((e) => `<div class="row"><b>${esc(e.source)}</b> · ${esc(e.label)} · <code>${esc(e.endpoint)}</code>${e.derived ? ` · derived: <code>${esc(e.derived)}</code>` : ''} · ${esc(stamp(e.fetchedAt))}${(e.links || []).map((l) => ` · <a href="${esc(l.url)}" target="_blank" rel="noopener">${esc(l.label)} ↗</a>`).join('')}</div>`);
  return `<div class="ev">${rows.length ? `Evidence${rows.join('')}` : 'Evidence: unavailable'}</div>`;
}
const metric = (a, k, v, s, ev) => `<div class="metric"><div class="k">${k}</div><div class="v">${v}</div><div class="s">${s}</div>${evBlock(a, ev)}</div>`;
async function viewAsset(sym) {
  const d = await api(`/api/asset/${encodeURIComponent(sym)}`); chrome(d);
  const a = d.asset, sp = a.spread, h = a.history, s = h.stats, liq = a.liquidity;
  const range = (r) => (r ? `${fmtBps(r.minBps)} to ${fmtBps(r.maxBps)} bps` : 'none');
  const unav = (o) => `<span class="c-unavailable">unavailable</span>`;
  const ch = s ? chartSvg(h.series, { ...(window.innerWidth < 620 ? { w: 440, h: 300 } : {}), wicks: h.wicksAvailable, band: d.thresholds.offPegBps, stress: s.stressDays.map((x) => x.date) }) : { svg: `<p class="note">History unavailable: ${esc(h.reason || '')}</p>`, geom: null };
  app.innerHTML = `
    <a class="back" href="#/">← Health Map</a>
    <div class="a-head"><h1>${esc(a.symbol)} <span class="nm">${esc(a.name)}</span></h1>${pill(a.status)}
      <span class="lbl"><a href="${esc(a.links.solscan)}" target="_blank" rel="noopener">Solscan ↗</a> · <a href="${esc(a.links.coingecko)}" target="_blank" rel="noopener">CoinGecko ↗</a></span></div>
    <p class="lede">${esc(a.methodology)}</p>
    <div class="metrics">
      ${metric(a, 'DEX spread now (core pools)', isNum(sp.coreMedianBps) ? bpsSpan(sp.coreMedianBps, a.status === 'unavailable' ? 'ok' : (Math.abs(sp.coreMedianBps) >= 50 ? 'stress' : Math.abs(sp.coreMedianBps) >= 20 ? 'watch' : 'ok')) : unav(), isNum(sp.coreMedianBps) ? `Liquidity-weighted median of ${sp.corePools} core pool${sp.corePools === 1 ? '' : 's'} vs ${esc(sp.reference)} (${fmtPrice(a.reference.price, a.reference.unit)}). Core range ${range(sp.coreRange)}.${sp.promotedThinPool ? ' No pool met the core thresholds: the deepest direct pool is used.' : ''}` : esc(sp.reason || ''), sp.evidence)}
      ${metric(a, 'Noise check: naive vs filtered', isNum(sp.naiveAllPoolsMedianBps) ? `${fmtBps(sp.naiveAllPoolsMedianBps)}<small>bps naive</small>` : unav(), isNum(sp.coreMedianBps) ? `All ${sp.corePools + sp.thinPools + sp.indirectPools} listed pools weighted by reported reserve. Excluded from the headline: ${sp.thinPools} thin${sp.thinRange ? ` (${range(sp.thinRange)})` : ''}, ${sp.indirectPools} indirect${sp.indirectRange ? ` (${range(sp.indirectRange)})` : ''}.` : '', ['pools'])}
      ${metric(a, 'Core pool liquidity', isNum(liq.coreReserveUsd) ? fmtUsd(liq.coreReserveUsd) : unav(), isNum(liq.coreReserveUsd) ? `24h volume in core pools ${fmtUsd(liq.coreVolume24hUsd)}. Deepest: ${esc(liq.deepestPool?.name || 'n/a')} on ${esc(liq.deepestPool?.dex || 'n/a')} (${fmtUsd(liq.deepestPool?.reserveUsd)}). Reserve, not price impact.` : esc(liq.reason || ''), liq.evidence)}
      ${metric(a, `Max close deviation, ${s ? s.days : 90}d`, s ? `${fmtBps(s.maxCloseDev.bps)}<small>bps</small>` : unav(), s ? `On ${s.maxCloseDev.date}, vs ${esc(h.reference)}. Median |close deviation| ${fmtBps(s.medianAbsCloseBps).replace('+', '')} bps.${isNum(h.trendAnnualisedPct) ? ` Trend growth ${h.trendAnnualisedPct.toFixed(2)}% a year.` : ''}` : esc(h.reason || ''), h.evidence)}
      ${metric(a, `Max intraday wick, ${s ? s.days : 90}d`, s && h.wicksAvailable && s.maxWickDev ? `${fmtBps(s.maxWickDev.bps)}<small>bps</small>` : `<span class="c-unavailable">not compared</span>`, s ? (h.wicksAvailable ? `On ${s.maxWickDev.date}. Deepest dip ${fmtBps(s.maxWickDown?.bps)} (${s.maxWickDown?.date}), highest spike ${fmtBps(s.maxWickUp?.bps)} (${s.maxWickUp?.date}). One pool: a wick can be a single trade.` : esc(h.wicksNote)) : '', h.evidence)}
      ${metric(a, 'Days off peg', s ? `${s.daysOffPeg}<small>of ${s.days} days</small>` : unav(), s ? `Daily closes more than ${s.offPegThresholdBps} bps from the reference, ${s.from} to ${s.to}. Worst days: ${s.stressDays.map((x) => `${x.date} (${fmtBps(x.peakBps)})`).join(', ')}.` : '', h.evidence)}
    </div>
    <section class="box"><h2>Deviation from reference, last ${s ? h.series.length : 90} days</h2>
      <div class="chart-wrap">${ch.svg}</div>
      <div class="readout" id="readout">${s ? 'Hover or tap the chart to read a day.' : ''}</div>
      <div class="legend"><span><i style="background:#38bdf8"></i>daily close</span>${h.wicksAvailable ? '<span><i style="background:#7c93b8"></i>intraday low to high (clipped at the scale, red marker)</span>' : ''}<span><i style="background:#34d399"></i>±${d.thresholds.offPegBps} bps band</span><span><i style="background:#fbbf24"></i>three worst days</span></div>
      ${evBlock(a, h.evidence)}
    </section>
    <section class="box"><h2>Pools (${(a.pools || []).length} listed)</h2>
      <p class="note"><span class="tier core">core</span> drives the headline · <span class="tier thin">thin</span> direct but below $100K or 2% share · <span class="tier indirect">indirect</span> quoted in another token, so price and reserve are not trusted</p>
      <div class="tbl-wrap"><table><thead><tr><th>Tier</th><th>Pool</th><th>DEX</th><th class="r">Reserve</th><th class="r">24h volume</th><th class="r">Price</th><th class="r">Spread bps</th><th>Evidence</th></tr></thead><tbody>
      ${(a.pools || []).map((p) => `<tr><td><span class="tier ${p.tier}">${p.tier}</span></td><td>${esc(p.name)}${p.primary ? ' <span class="lbl">· charted</span>' : ''}</td><td>${esc(p.dex)}</td><td class="r">${fmtUsd(p.reserveUsd)}</td><td class="r">${fmtUsd(p.volume24hUsd)}</td><td class="r">${isNum(p.price) ? fmtPrice(p.price, p.priceUnit) : fmtPrice(p.priceUsd)}</td><td class="r">${isNum(p.spreadBps) ? fmtBps(p.spreadBps) : 'n/a'}</td><td><a href="${esc(p.links.geckoterminal)}" target="_blank" rel="noopener">GeckoTerminal ↗</a> · <a href="${esc(p.links.solscan)}" target="_blank" rel="noopener">Solscan ↗</a></td></tr>`).join('')}
      </tbody></table></div>${evBlock(a, ['pools'])}
    </section>
    <section class="box"><h2>All evidence for ${esc(a.symbol)}</h2>${evBlock(a, Object.keys(a.evidence))}<p class="note">Endpoints are CoinGecko API paths (base ${esc('https://pro-api.coingecko.com/api/v3')}). <b>${esc(d.attribution)}</b>.</p></section>`;
  if (ch.geom) bindChart(h, ch.geom);
}
function bindChart(h, g) {
  const svg = $('svg.chart'), out = $('#readout'), cur = $('#cursor', svg);
  const show = (ev) => {
    const r = svg.getBoundingClientRect(), cx = (ev.touches ? ev.touches[0].clientX : ev.clientX) - r.left;
    const vx = (cx / r.width) * g.w, i = Math.max(0, Math.min(g.n, Math.round(((vx - g.padL) / g.innerW) * g.n))), d = h.series[i];
    const X = g.padL + (i / g.n) * g.innerW; cur.setAttribute('x1', X); cur.setAttribute('x2', X);
    out.innerHTML = `<b>${esc(d.date)}${d.partial ? ' (today, partial)' : ''}</b> · close ${fmtBps(d.closeBps)} bps${h.wicksAvailable ? ` · low ${fmtBps(d.lowBps)} · high ${fmtBps(d.highBps)}` : ''} · close ${fmtPrice(d.close, h.unit)} vs reference ${fmtPrice(d.ref, h.unit)}`;
  };
  svg.addEventListener('mousemove', show); svg.addEventListener('touchstart', show, { passive: true }); svg.addEventListener('touchmove', show, { passive: true });
}

// ---------- Daily Media Digest ----------
let digestTab = 'article';
async function viewDigest() {
  const d = await api('/api/digest'); chrome(d);
  const tabs = [['article', 'Article (Markdown)'], ['thread', 'X thread draft'], ['card', 'Summary card (SVG)']];
  let body = '';
  if (digestTab === 'article') body = `<div class="actions"><button class="btn" id="cp">Copy Markdown</button><button class="btn" id="dl">Download .md</button></div><p class="swipe-hint">Tables scroll sideways on narrow screens →</p><article class="article">${mdToHtml(d.markdown)}</article>`;
  if (digestTab === 'thread') body = `<div class="actions"><button class="btn" id="cpall">Copy whole thread</button></div><div class="posts">${d.thread.map((p) => `<div class="post"><pre>${esc(p.text)}</pre><div class="pf"><span>${p.chars} / 280 characters</span><button class="btn" data-i="${p.n - 1}">Copy</button></div></div>`).join('')}</div>`;
  if (digestTab === 'card') body = `<div class="actions"><button class="btn" id="dsvg">Download SVG</button><button class="btn" id="dpng">Download PNG</button></div><div class="card-wrap"><img alt="PegWatch summary card: ${esc(d.headline)}" width="1200" height="675" src="data:image/svg+xml;charset=utf-8,${encodeURIComponent(d.cardSvg)}"></div><p class="note">1200 × 675, sized for X and article headers.</p>`;
  app.innerHTML = `<h1>Daily Media Digest</h1>
    <p class="lede">Generated from ${d.mode === 'live' ? 'live' : 'recorded'} CoinGecko data as of ${esc(stamp(d.generatedAt))}. Every number in the text is computed by the same engine as the dashboard. ${esc(d.attribution)}.</p>
    <div class="kpi" style="max-width:900px"><div class="k">Today's headline</div><div class="s" style="font-size:16px;color:var(--text);font-weight:700">${esc(d.headline)}</div></div>
    <div class="subtabs">${tabs.map(([k, l]) => `<button data-k="${k}" class="${k === digestTab ? 'on' : ''}">${l}</button>`).join('')}</div>${body}`;
  app.querySelectorAll('.subtabs button').forEach((b) => b.addEventListener('click', () => { digestTab = b.dataset.k; viewDigest(); }));
  $('#cp')?.addEventListener('click', () => copy(d.markdown));
  $('#dl')?.addEventListener('click', () => download(`pegwatch-digest-${d.date}.md`, d.markdown, 'text/markdown'));
  $('#cpall')?.addEventListener('click', () => copy(d.thread.map((p) => p.text).join('\n\n')));
  app.querySelectorAll('.post .btn').forEach((b) => b.addEventListener('click', () => copy(d.thread[+b.dataset.i].text)));
  $('#dsvg')?.addEventListener('click', () => download(`pegwatch-card-${d.date}.svg`, d.cardSvg, 'image/svg+xml'));
  $('#dpng')?.addEventListener('click', () => {
    const img = new Image();
    img.onload = () => { const c = document.createElement('canvas'); c.width = 1200; c.height = 675; c.getContext('2d').drawImage(img, 0, 0); c.toBlob((b) => download(`pegwatch-card-${d.date}.png`, b, 'image/png')); };
    img.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(d.cardSvg)}`;
  });
}

async function route() {
  const hash = location.hash || '#/';
  const tab = hash.startsWith('#/digest') ? 'digest' : 'map';
  document.querySelectorAll('.tabs a').forEach((a) => a.classList.toggle('on', a.dataset.tab === tab));
  try {
    if (hash.startsWith('#/asset/')) await viewAsset(decodeURIComponent(hash.slice(8)));
    else if (tab === 'digest') await viewDigest();
    else await viewMap();
    window.scrollTo(0, 0);
  } catch (e) {
    app.innerHTML = `<p class="error">Could not load data: ${esc(e.message)}</p><p class="loading">PegWatch shows nothing rather than guess. Check the API key and try again.</p>`;
  }
}
window.addEventListener('hashchange', route);
route();
