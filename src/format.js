// Small formatting helpers shared by the digest, the CLI and (duplicated in spirit) the web UI.
import { isNum } from './analytics.js';

export const fmtBps = (x, d = 1) => (isNum(x) ? `${x >= 0 ? '+' : '-'}${Math.abs(x).toFixed(d)} bps` : 'unavailable');
export const fmtBpsShort = (x) => (isNum(x) ? `${x >= 0 ? '+' : '-'}${Math.abs(x) >= 100 ? Math.round(Math.abs(x)) : Math.abs(x).toFixed(1)}` : 'n/a');
export function fmtUsd(x) {
  if (!isNum(x)) return 'unavailable';
  const a = Math.abs(x);
  if (a >= 1e9) return `$${(x / 1e9).toFixed(2)}B`;
  if (a >= 1e6) return `$${(x / 1e6).toFixed(2)}M`;
  if (a >= 1e3) return `$${(x / 1e3).toFixed(0)}K`;
  return `$${x.toFixed(0)}`;
}
export function fmtPrice(x, unit = 'USD') {
  if (!isNum(x)) return 'unavailable';
  const d = x >= 100 ? 2 : x >= 1 ? 4 : 5;
  return unit === 'USD' ? `$${x.toFixed(d)}` : `${x.toFixed(5)} ${unit}`;
}
export const STATUS_LABEL = { ok: 'OK', watch: 'WATCH', stress: 'STRESS', unavailable: 'N/A' };
export const STATUS_COLOR = { ok: '#34d399', watch: '#fbbf24', stress: '#f87171', unavailable: '#94a3b8' };
export const xmlEscape = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' }[c]));
export const utcStamp = (iso) => `${iso.slice(0, 10)} ${iso.slice(11, 16)} UTC`;
