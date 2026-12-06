// DOM-free helpers for the dashboard (also imported by the Node test suite).
export const isNum = (x) => typeof x === 'number' && Number.isFinite(x);
export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
export const fmtBps = (x, d = 1) => (isNum(x) ? `${x >= 0 ? '+' : '−'}${Math.abs(x).toFixed(Math.abs(x) >= 100 ? 0 : d)}` : 'n/a');
export function fmtUsd(x) {
  if (!isNum(x)) return 'unavailable';
  const a = Math.abs(x);
  return a >= 1e9 ? `$${(x / 1e9).toFixed(2)}B` : a >= 1e6 ? `$${(x / 1e6).toFixed(2)}M` : a >= 1e3 ? `$${(x / 1e3).toFixed(0)}K` : `$${x.toFixed(0)}`;
}
export function fmtPrice(x, unit = 'USD') {
  if (!isNum(x)) return 'unavailable';
  return unit === 'USD' ? `$${x.toFixed(x >= 100 ? 2 : x >= 1 ? 4 : 5)}` : `${x.toFixed(5)} ${unit}`;
}
export const stamp = (iso) => (iso ? `${iso.slice(0, 10)} ${iso.slice(11, 16)} UTC` : '');
export const STATUS_LABEL = { ok: 'OK', watch: 'WATCH', stress: 'STRESS', unavailable: 'N/A' };
export const STATUS_COLOR = { ok: '#34d399', watch: '#fbbf24', stress: '#f87171', unavailable: '#94a3b8' };

/** Symmetric y-range for a deviation chart: driven by daily closes, never by one wild wick. */
export function yRange(closes, band = 20) {
  const m = Math.max(band * 1.5, ...closes.filter(isNum).map((v) => Math.abs(v)));
  const step = m <= 60 ? 10 : m <= 150 ? 25 : m <= 400 ? 50 : 100;
  return Math.ceil((m * 1.15) / step) * step;
}

/** Sparkline of daily close deviation (bps) with a zero line and the +/- band. */
export function sparkSvg(values, { w = 132, h = 40, band = 20, color = '#38bdf8' } = {}) {
  const pts = values.map((v, i) => [i, v]).filter(([, v]) => isNum(v));
  if (pts.length < 2) return `<svg class="spark" viewBox="0 0 ${w} ${h}" role="img" aria-label="history unavailable"><text x="${w / 2}" y="${h / 2 + 4}" text-anchor="middle" font-size="10" fill="#93a4bf">unavailable</text></svg>`;
  const R = yRange(pts.map((p) => p[1]), band), n = values.length - 1;
  const x = (i) => 2 + (i / n) * (w - 4), y = (v) => h / 2 - (Math.max(-R, Math.min(R, v)) / R) * (h / 2 - 3);
  const d = pts.map(([i, v], k) => `${k ? 'L' : 'M'}${x(i).toFixed(1)} ${y(v).toFixed(1)}`).join('');
  return `<svg class="spark" viewBox="0 0 ${w} ${h}" role="img" aria-label="90-day close deviation, scale ±${R} bps"><rect x="0" y="${y(band).toFixed(1)}" width="${w}" height="${(y(-band) - y(band)).toFixed(1)}" fill="rgba(148,163,184,.13)"/><line x1="0" x2="${w}" y1="${h / 2}" y2="${h / 2}" stroke="#3a4b6b" stroke-width="1"/><path d="${d}" fill="none" stroke="${color}" stroke-width="1.6" stroke-linejoin="round" stroke-linecap="round"/></svg>`;
}

/**
 * Full 90-day deviation chart. series: [{date, closeBps, lowBps, highBps, partial}].
 * Wicks beyond the y-range are clipped and marked with a small triangle; exact values stay in the readout.
 */
export function chartSvg(series, { w = 920, h = 340, band = 20, wicks = true, stress = [] } = {}) {
  const P = { l: 52, r: 14, t: 16, b: 30 };
  const pts = series.filter((d) => isNum(d.closeBps));
  if (pts.length < 2) return { svg: '<p class="note">History unavailable.</p>', geom: null };
  const R = yRange(pts.map((d) => d.closeBps), band), n = series.length - 1;
  const iw = w - P.l - P.r, ih = h - P.t - P.b;
  const x = (i) => P.l + (n ? (i / n) * iw : iw / 2), y = (v) => P.t + ih / 2 - (v / R) * (ih / 2);
  const clamp = (v) => Math.max(-R, Math.min(R, v));
  let g = '';
  const step = R <= 60 ? 20 : R <= 150 ? 50 : R <= 400 ? 100 : 200;
  for (let v = -Math.floor(R / step) * step; v <= R; v += step) {
    g += `<line x1="${P.l}" x2="${w - P.r}" y1="${y(v).toFixed(1)}" y2="${y(v).toFixed(1)}" stroke="${v === 0 ? '#52658a' : '#1c2942'}" stroke-width="1"/><text x="${P.l - 8}" y="${(y(v) + 4).toFixed(1)}" text-anchor="end" font-size="11" fill="#93a4bf">${v > 0 ? '+' : ''}${v}</text>`;
  }
  g += `<rect x="${P.l}" y="${y(band).toFixed(1)}" width="${iw}" height="${(y(-band) - y(band)).toFixed(1)}" fill="rgba(52,211,153,.07)"/>`;
  g += `<line x1="${P.l}" x2="${w - P.r}" y1="${y(band).toFixed(1)}" y2="${y(band).toFixed(1)}" stroke="#34d399" stroke-dasharray="4 4" stroke-width="1" opacity=".6"/><line x1="${P.l}" x2="${w - P.r}" y1="${y(-band).toFixed(1)}" y2="${y(-band).toFixed(1)}" stroke="#34d399" stroke-dasharray="4 4" stroke-width="1" opacity=".6"/>`;
  const ticks = [0, Math.round(n / 3), Math.round((2 * n) / 3), n].filter((v, i, a) => a.indexOf(v) === i);
  for (const i of ticks) g += `<text x="${x(i).toFixed(1)}" y="${h - 9}" text-anchor="${i === 0 ? 'start' : i === n ? 'end' : 'middle'}" font-size="11" fill="#93a4bf">${esc(series[i].date.slice(5))}</text>`;
  if (wicks) series.forEach((d, i) => {
    if (!isNum(d.lowBps) || !isNum(d.highBps)) return;
    const lo = clamp(d.lowBps), hi = clamp(d.highBps), cx = x(i).toFixed(1);
    g += `<line x1="${cx}" x2="${cx}" y1="${y(hi).toFixed(1)}" y2="${y(lo).toFixed(1)}" stroke="#7c93b8" stroke-width="2" opacity=".55"/>`;
    if (d.highBps > R) g += `<path d="M${cx} ${P.t - 1}l-4 7h8z" fill="#f87171"/>`;
    if (d.lowBps < -R) g += `<path d="M${cx} ${P.t + ih + 1}l-4 -7h8z" fill="#f87171"/>`;
  });
  const line = series.map((d, i) => (isNum(d.closeBps) ? [x(i), y(clamp(d.closeBps))] : null)).filter(Boolean)
    .map(([a, b], k) => `${k ? 'L' : 'M'}${a.toFixed(1)} ${b.toFixed(1)}`).join('');
  g += `<path d="${line}" fill="none" stroke="#38bdf8" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/>`;
  const sset = new Set(stress);
  series.forEach((d, i) => { if (sset.has(d.date) && isNum(d.closeBps)) g += `<circle cx="${x(i).toFixed(1)}" cy="${y(clamp(d.closeBps)).toFixed(1)}" r="4.5" fill="#0b1220" stroke="#fbbf24" stroke-width="2"/>`; });
  g += `<line id="cursor" x1="-10" x2="-10" y1="${P.t}" y2="${P.t + ih}" stroke="#e6edf7" stroke-width="1" opacity=".5"/>`;
  const svg = `<svg class="chart" viewBox="0 0 ${w} ${h}" role="img" aria-label="Daily deviation from reference in basis points, last ${series.length} days, scale ±${R} bps"><text x="2" y="${(P.t + ih / 2 + 4).toFixed(1)}" font-size="10" fill="#93a4bf">bps</text>${g}</svg>`;
  return { svg, geom: { w, padL: P.l, innerW: iw, n, R } };
}

const inline = (s) => esc(s)
  .replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g, '<a href="$2" target="_blank" rel="noopener">$1</a>')
  .replace(/`([^`]+)`/g, '<code>$1</code>').replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>').replace(/(^|[\s(])\*([^*]+)\*/g, '$1<em>$2</em>');

/** Minimal, escaping Markdown renderer for the digest article (headings, lists, tables, bold, italics, links, code). */
export function mdToHtml(md) {
  const out = []; const lines = String(md).split('\n'); let i = 0;
  while (i < lines.length) {
    const l = lines[i];
    if (!l.trim()) { i++; continue; }
    const h = /^(#{1,3})\s+(.*)$/.exec(l);
    if (h) { out.push(`<h${h[1].length}>${inline(h[2])}</h${h[1].length}>`); i++; continue; }
    if (l.startsWith('|')) {
      const rows = []; while (i < lines.length && lines[i].startsWith('|')) rows.push(lines[i++]);
      const cells = (r) => r.replace(/^\||\|$/g, '').split('|').map((c) => c.trim());
      const body = rows.filter((r, k) => k !== 1).map((r, k) => `<tr>${cells(r).map((c) => (k === 0 ? `<th>${inline(c)}</th>` : `<td>${inline(c)}</td>`)).join('')}</tr>`);
      out.push(`<div class="tbl-wrap"><table><thead>${body[0]}</thead><tbody>${body.slice(1).join('')}</tbody></table></div>`); continue;
    }
    if (l.startsWith('- ')) { const items = []; while (i < lines.length && lines[i].startsWith('- ')) items.push(`<li>${inline(lines[i++].slice(2))}</li>`); out.push(`<ul>${items.join('')}</ul>`); continue; }
    out.push(`<p>${inline(l)}</p>`); i++;
  }
  return out.join('\n');
}
