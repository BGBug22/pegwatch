import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { SNAPSHOT_PATH } from '../src/config.js';
import { createSnapshotClient } from '../src/coingecko.js';
import { buildReport } from '../src/engine.js';
import { buildDigest, buildThread, buildCardSvg, headline, digestFacts } from '../src/digest.js';
import { findAsset } from '../src/assets.js';
import { fmtBps, fmtBpsShort, fmtUsd, fmtPrice, xmlEscape, utcStamp } from '../src/format.js';

const snapshot = JSON.parse(fs.readFileSync(SNAPSHOT_PATH, 'utf8'));
const report = await buildReport(createSnapshotClient(snapshot));
const d = buildDigest(report);

// Tiny well-formedness check: tags balance, attributes are quoted, no raw ampersands.
function assertWellFormedXml(xml) {
  const body = xml.replace(/^<\?xml[^>]*\?>\s*/, '');
  assert.doesNotMatch(body, /&(?!(amp|lt|gt|quot|apos|#\d+);)/, 'raw ampersand');
  const stack = [];
  for (const m of body.matchAll(/<(\/?)([A-Za-z][\w:-]*)((?:\s+[\w:-]+="[^"<]*")*)\s*(\/?)>/g)) {
    if (m[1]) assert.equal(stack.pop(), m[2], `unbalanced </${m[2]}>`); else if (!m[4]) stack.push(m[2]);
  }
  assert.deepEqual(stack, []);
  assert.equal(body.replace(/<(\/?)([A-Za-z][\w:-]*)((?:\s+[\w:-]+="[^"<]*")*)\s*(\/?)>/g, '').includes('<'), false, 'stray <');
}

test('digest: headline and article are built from the report numbers', () => {
  assert.equal(d.date, '2026-12-06');
  assert.match(d.headline, /SPYx trades 104 bps above/);
  assert.ok(d.markdown.startsWith(`# ${d.headline}`));
  for (const a of report.assets) assert.ok(d.markdown.includes(`| ${a.symbol} |`), a.symbol);
  for (const h of ['## Key numbers', '## Tokenized Stocks', '## Solana LSTs', '## Stablecoins', '## Methodology', '## Stress day: 2026-12-04']) assert.ok(d.markdown.includes(h), h);
  assert.ok(d.markdown.includes('Data by CoinGecko API'));
  assert.ok(d.markdown.includes('mSOL: peak -397.2 bps, daily close -25.0 bps'));
  assert.ok(d.markdown.includes('https://solscan.io/token/'));
  assert.doesNotMatch(d.markdown, /undefined|NaN|\[object/);
  assert.equal(headline(report), d.headline);
});

test('digest: X thread posts are numbered and each fits 280 characters', () => {
  assert.ok(d.thread.length >= 5 && d.thread.length <= 10);
  d.thread.forEach((p, i) => {
    assert.equal(p.n, i + 1); assert.equal(p.chars, [...p.text].length);
    assert.ok(p.chars <= 280, `post ${p.n} is ${p.chars}`); assert.ok(p.text.startsWith(`${i + 1}/${d.thread.length}`));
    assert.doesNotMatch(p.text, /undefined|NaN/);
  });
  assert.ok(d.thread.some((p) => /CoinGecko API/.test(p.text)));
  assert.deepEqual(buildThread(report).map((p) => p.text), d.thread.map((p) => p.text));
});

test('digest: summary card is a self-contained, well-formed 1200x675 SVG with attribution', () => {
  assert.match(d.cardSvg, /^<\?xml version="1.0" encoding="UTF-8"\?>\n<svg xmlns="http:\/\/www.w3.org\/2000\/svg"[^>]*viewBox="0 0 1200 675"/);
  assertWellFormedXml(d.cardSvg);
  assert.ok(d.cardSvg.includes('Data by CoinGecko API'));
  for (const a of report.assets) assert.ok(d.cardSvg.includes(`>${a.symbol}<`), a.symbol);
  assert.doesNotMatch(d.cardSvg, /<script|href=|<image|undefined|NaN/);
  assert.equal(buildCardSvg(report), d.cardSvg);
});

test('digest: survives unavailable assets without inventing numbers', async () => {
  const broken = structuredClone(snapshot);
  for (const sym of ['SPYx', 'NVDAx', 'USDS']) for (const k of Object.keys(broken.responses)) if (k.startsWith(`/onchain/networks/solana/tokens/${findAsset(sym).mint}/pools`)) broken.responses[k].data = { data: [] };
  const r = await buildReport(createSnapshotClient(broken));
  const x = buildDigest(r);
  assert.match(x.markdown, /\| USDS \| N\/A \| unavailable \|/);
  assert.doesNotMatch(x.markdown + x.cardSvg + x.thread.map((p) => p.text).join(''), /undefined|NaN|null/);
  assert.doesNotMatch(x.headline, /SPYx|NVDAx/);
  x.thread.forEach((p) => assert.ok(p.chars <= 280));
  assertWellFormedXml(x.cardSvg);
  assert.equal(digestFacts(r).counts.unavailable, 3);
});

test('format helpers', () => {
  assert.equal(fmtBps(12.34), '+12.3 bps'); assert.equal(fmtBps(-0.04), '-0.0 bps'); assert.equal(fmtBps(null), 'unavailable');
  assert.equal(fmtBpsShort(104.04), '+104'); assert.equal(fmtBpsShort(-7.84), '-7.8'); assert.equal(fmtBpsShort(undefined), 'n/a');
  assert.equal(fmtUsd(16_250_000), '$16.25M'); assert.equal(fmtUsd(95_400), '$95K'); assert.equal(fmtUsd(null), 'unavailable');
  assert.match(fmtPrice(1.0829), /1\.0829/); assert.equal(fmtPrice(null), 'unavailable');
  assert.equal(xmlEscape(`a<b & "c" 'd'`), 'a&lt;b &amp; &quot;c&quot; &apos;d&apos;');
  assert.equal(utcStamp('2026-12-06T08:23:00.817Z'), '2026-12-06 08:23 UTC');
});
