// The static Live Demo in docs/ must be exactly what scripts/build-demo.mjs produces from data/snapshot.json,
// must not contain credentials, and must not call any API from the browser.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { ROOT } from '../src/config.js';
import { buildDemo, DEMO_FILES } from '../scripts/build-demo.mjs';
import { ASSETS } from '../src/assets.js';

const DOCS = path.join(ROOT, 'docs');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'pegwatch-demo-'));
const built = await buildDemo(tmp);
const listData = (dir) => fs.readdirSync(path.join(dir, 'demo-data')).sort();

test('demo build covers all 11 assets from the recorded snapshot', () => {
  assert.equal(built.assets, 11);
  assert.equal(built.withStatus, 11);
  for (const a of ASSETS) assert.ok(fs.existsSync(path.join(tmp, 'demo-data', `asset-${a.symbol}.json`)), a.symbol);
  for (const f of ['report.json', 'digest.json', 'digest.md', 'card.svg']) assert.ok(fs.statSync(path.join(tmp, 'demo-data', f)).size > 500, f);
});

test('committed docs/ is in sync with web/ and data/snapshot.json', () => {
  for (const f of [...DEMO_FILES, 'index.html']) assert.equal(fs.readFileSync(path.join(DOCS, f), 'utf8'), fs.readFileSync(path.join(tmp, f), 'utf8'), `${f}: run "npm run demo"`);
  assert.deepEqual(listData(DOCS), listData(tmp));
  for (const f of listData(tmp)) assert.equal(fs.readFileSync(path.join(DOCS, 'demo-data', f), 'utf8'), fs.readFileSync(path.join(tmp, 'demo-data', f), 'utf8'), `${f}: run "npm run demo"`);
  assert.ok(fs.existsSync(path.join(DOCS, '.nojekyll')));
});

test('demo page is static, uses relative paths and states that it is a snapshot', () => {
  const html = fs.readFileSync(path.join(tmp, 'index.html'), 'utf8');
  assert.match(html, /<meta name="pegwatch-data" content="static">/);
  assert.doesNotMatch(html, /(href|src)="\/(?!\/)/, 'no root-absolute asset paths (the demo is served from /pegwatch/)');
  assert.match(html, /Powered by CoinGecko API/);
  const app = fs.readFileSync(path.join(tmp, 'app.js'), 'utf8');
  assert.match(app, /Snapshot data, captured/);
  assert.match(app, /demo-data\//);
  assert.doesNotMatch(app, /fetch\(['"`]https?:/, 'the browser never fetches a remote API');
  assert.doesNotMatch(app, /x-cg-pro-api-key|x_cg_pro_api_key/i);
});

test('demo data carries snapshot mode, attribution, evidence links and no credentials', () => {
  const report = JSON.parse(fs.readFileSync(path.join(tmp, 'demo-data', 'report.json'), 'utf8'));
  assert.equal(report.mode, 'snapshot');
  assert.match(report.attribution, /CoinGecko API/);
  const msol = JSON.parse(fs.readFileSync(path.join(tmp, 'demo-data', 'asset-mSOL.json'), 'utf8'));
  assert.ok(msol.asset.history.series.length >= 80);
  assert.ok(msol.asset.pools.every((p) => p.links.solscan.startsWith('https://solscan.io/') && p.links.geckoterminal.startsWith('https://www.geckoterminal.com/')));
  for (const f of listData(tmp)) {
    const text = fs.readFileSync(path.join(tmp, 'demo-data', f), 'utf8');
    assert.doesNotMatch(text, new RegExp('C' + 'G-[A-Za-z0-9]{8,}'), f);
    assert.doesNotMatch(text, /x[-_]cg[-_]pro[-_]api[-_]key/i, f);
    assert.doesNotMatch(text, new RegExp('hs' + 'urr:'), f);
  }
});

test('digest tables use the short mobile-safe header', () => {
  const md = fs.readFileSync(path.join(tmp, 'demo-data', 'digest.md'), 'utf8');
  assert.match(md, /\| Asset \| Status \| Spread now \| Core liq\. \|/);
});
