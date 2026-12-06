// Tiny dependency-free HTTP server: JSON API + static dashboard.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { ROOT, SNAPSHOT_PATH } from './config.js';
import { createLiveClient, createSnapshotClient, RateLimitError } from './coingecko.js';
import { buildReport, compactReport } from './engine.js';
import { buildDigest } from './digest.js';
import { findAsset } from './assets.js';

const WEB = path.join(ROOT, 'web');
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.json': 'application/json; charset=utf-8', '.png': 'image/png' };

export function makeClient(cfg) {
  return cfg.mode === 'live' ? createLiveClient(cfg) : createSnapshotClient(SNAPSHOT_PATH);
}

export function createApp(cfg, client = makeClient(cfg), { reportTtlMs = 60_000 } = {}) {
  let memo = null; // { at, promise }
  const getReport = () => {
    if (memo && Date.now() - memo.at < reportTtlMs) return memo.promise;
    const promise = buildReport(client);
    memo = { at: Date.now(), promise };
    promise.catch(() => { if (memo && memo.promise === promise) memo = null; });
    return promise;
  };
  const send = (res, code, body, type = MIME['.json'], extra = {}) => {
    const buf = Buffer.isBuffer(body) ? body : Buffer.from(typeof body === 'string' ? body : JSON.stringify(body));
    res.writeHead(code, { 'content-type': type, 'content-length': buf.length, 'cache-control': 'no-store', 'x-content-type-options': 'nosniff', ...extra });
    res.end(buf);
  };

  async function handle(req, res) {
    const url = new URL(req.url, 'http://localhost');
    const p = url.pathname;
    if (req.method !== 'GET' && req.method !== 'HEAD') return send(res, 405, { error: 'method not allowed' });
    try {
      if (p === '/api/health') return send(res, 200, { ok: true, mode: client.mode, attribution: 'Data by CoinGecko API' });
      if (p === '/api/report') return send(res, 200, compactReport(await getReport()));
      if (p.startsWith('/api/asset/')) {
        const a = findAsset(decodeURIComponent(p.slice('/api/asset/'.length)));
        if (!a) return send(res, 404, { error: 'unknown asset' });
        const r = await getReport();
        return send(res, 200, { generatedAt: r.generatedAt, mode: r.mode, attribution: r.attribution, thresholds: r.thresholds,
          asset: r.assets.find((x) => x.symbol === a.symbol) });
      }
      if (p === '/api/digest') return send(res, 200, buildDigest(await getReport()));
      if (p === '/api/digest.md') { const d = buildDigest(await getReport()); return send(res, 200, d.markdown, 'text/markdown; charset=utf-8', { 'content-disposition': `attachment; filename="pegwatch-digest-${d.date}.md"` }); }
      if (p === '/api/card.svg') { const d = buildDigest(await getReport()); return send(res, 200, d.cardSvg, MIME['.svg']); }
      if (p.startsWith('/api/')) return send(res, 404, { error: 'not found' });
    } catch (e) {
      const code = e instanceof RateLimitError ? 429 : 502;
      return send(res, code, { error: e.message });
    }
    // static files (path-traversal safe)
    const rel = p === '/' ? 'index.html' : p.replace(/^\/+/, '');
    const file = path.normalize(path.join(WEB, rel));
    if (!file.startsWith(WEB + path.sep)) return send(res, 403, { error: 'forbidden' });
    fs.readFile(file, (err, buf) => {
      if (err) return send(res, 404, 'Not found', 'text/plain; charset=utf-8');
      send(res, 200, buf, MIME[path.extname(file)] || 'application/octet-stream');
    });
  }
  return { handle, getReport, client };
}

export function startServer(cfg, { host = '127.0.0.1' } = {}) {
  const app = createApp(cfg);
  const server = http.createServer((req, res) => { app.handle(req, res).catch(() => { try { res.writeHead(500); res.end(); } catch {} }); });
  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(cfg.port, host, () => resolve({ server, app, url: `http://${host}:${server.address().port}` }));
  });
}
