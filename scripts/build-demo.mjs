// Builds the static Live Demo in docs/ (GitHub Pages) from the recorded snapshot in data/snapshot.json.
// The demo is the same dashboard code as web/, reading pre-built JSON instead of the local JSON API:
// no API calls and no API key ever reach the browser.
import fs from 'node:fs';
import path from 'node:path';
import { ROOT, SNAPSHOT_PATH } from '../src/config.js';
import { createSnapshotClient } from '../src/coingecko.js';
import { buildReport, compactReport } from '../src/engine.js';
import { buildDigest } from '../src/digest.js';

export const DEMO_FILES = ['app.js', 'lib.js', 'style.css'];

export async function buildDemo(outDir = path.join(ROOT, 'docs')) {
  const web = path.join(ROOT, 'web');
  const data = path.join(outDir, 'demo-data');
  fs.rmSync(data, { recursive: true, force: true });
  fs.mkdirSync(data, { recursive: true });
  const report = await buildReport(createSnapshotClient(SNAPSHOT_PATH));
  const digest = buildDigest(report);
  const write = (name, obj) => fs.writeFileSync(path.join(data, name), typeof obj === 'string' ? obj : JSON.stringify(obj));
  write('report.json', compactReport(report));
  for (const a of report.assets) {
    write(`asset-${a.symbol}.json`, { generatedAt: report.generatedAt, mode: report.mode, attribution: report.attribution, thresholds: report.thresholds, asset: a });
  }
  write('digest.json', digest);
  write('digest.md', digest.markdown);
  write('card.svg', digest.cardSvg);
  for (const f of DEMO_FILES) fs.copyFileSync(path.join(web, f), path.join(outDir, f));
  const html = fs.readFileSync(path.join(web, 'index.html'), 'utf8');
  if (!html.includes('<meta name="pegwatch-data" content="api">')) throw new Error('web/index.html: data-source meta tag not found');
  fs.writeFileSync(path.join(outDir, 'index.html'), html
    .replace('<meta name="pegwatch-data" content="api">', '<meta name="pegwatch-data" content="static">')
    .replace('<title>PegWatch · Solana peg health</title>', '<title>PegWatch · Solana peg health (Live Demo, snapshot data)</title>'));
  fs.writeFileSync(path.join(outDir, '.nojekyll'), '');
  return { generatedAt: report.generatedAt, assets: report.assets.length, withStatus: report.assets.filter((a) => a.status !== 'unavailable').length, files: fs.readdirSync(data).length };
}

if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(new URL(import.meta.url).pathname)) {
  const r = await buildDemo();
  console.log(`demo: ${r.files} data files, ${r.withStatus}/${r.assets} assets with status, snapshot captured ${r.generatedAt}`);
}
