import fs from 'node:fs';
import { getConfig, loadDotEnv } from './config.js';
import { makeClient, startServer } from './server.js';
import { buildReport } from './engine.js';
import { buildDigest } from './digest.js';
import { findAsset, CATEGORIES } from './assets.js';
import { fmtBps, fmtUsd, STATUS_LABEL, utcStamp } from './format.js';

const HELP = `PegWatch — peg-health analytics for pegged long-tail Solana assets. Data by CoinGecko API.

Usage:
  pegwatch serve [--port 8787]            start the dashboard (http://127.0.0.1:8787)
  pegwatch report [--json]                print the peg-health table
  pegwatch asset <SYMBOL> [--json]        one asset in detail, with evidence
  pegwatch digest [--format md|thread|svg|json] [--out FILE]
                                          daily media digest (default: md to stdout)
Options:
  --snapshot    use the recorded snapshot in data/snapshot.json (no API key needed)

Live mode needs COINGECKO_API_KEY (env or .env). Without a key PegWatch runs on the snapshot and says so.`;

function parse(argv) {
  const o = { _: [] };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--json' || a === '--snapshot' || a === '--help' || a === '-h') o[a.replace(/^-+/, '')] = true;
    else if (a.startsWith('--')) o[a.slice(2)] = argv[++i];
    else o._.push(a);
  }
  return o;
}

function table(report) {
  const out = [`PegWatch · ${utcStamp(report.generatedAt)} · ${report.mode === 'live' ? 'live' : 'recorded snapshot'} · ${report.attribution}`, ''];
  for (const c of CATEGORIES) {
    out.push(c.label);
    for (const a of report.assets.filter((x) => x.category === c.id)) {
      const s = a.history?.stats;
      out.push(`  ${a.symbol.padEnd(8)} ${STATUS_LABEL[a.status].padEnd(6)} spread ${fmtBps(a.spread?.coreMedianBps).padStart(11)}  core liq ${fmtUsd(a.liquidity?.coreReserveUsd).padStart(8)}  90d max close ${s ? fmtBps(s.maxCloseDev.bps).padStart(11) : 'unavailable'}  days>20bps ${s ? `${s.daysOffPeg}/${s.days}` : 'n/a'}`);
    }
    out.push('');
  }
  return out.join('\n');
}

export async function main(argv = process.argv.slice(2), io = { out: (s) => process.stdout.write(`${s}\n`), err: (s) => process.stderr.write(`${s}\n`) }) {
  const args = parse(argv);
  const cmd = args._[0] || 'help';
  if (args.help || args.h || cmd === 'help') { io.out(HELP); return 0; }
  loadDotEnv();
  const env = { ...process.env };
  if (args.snapshot) env.PEGWATCH_SNAPSHOT = '1';
  if (args.port) env.PORT = args.port;
  const cfg = getConfig(env);
  if (cmd === 'serve') {
    const { url } = await startServer(cfg);
    io.out(`PegWatch dashboard: ${url}  (${cfg.mode === 'live' ? 'live CoinGecko data' : 'recorded snapshot: set COINGECKO_API_KEY for live data'})`);
    return null; // keep running
  }
  const client = makeClient(cfg);
  if (cfg.mode === 'snapshot') io.err('note: no COINGECKO_API_KEY (or --snapshot): using the recorded snapshot, not live data');
  const report = await buildReport(client);
  if (cmd === 'report') { io.out(args.json ? JSON.stringify(report, null, 2) : table(report)); return 0; }
  if (cmd === 'asset') {
    const a = findAsset(args._[1]);
    if (!a) { io.err(`unknown asset "${args._[1] || ''}". Try one of: ${report.assets.map((x) => x.symbol).join(', ')}`); return 2; }
    const r = report.assets.find((x) => x.symbol === a.symbol);
    if (args.json) { io.out(JSON.stringify(r, null, 2)); return 0; }
    const s = r.history?.stats;
    io.out([`${r.symbol} · ${r.name} · ${STATUS_LABEL[r.status]}`, `  ${r.methodology}`,
      `  DEX spread now: ${fmtBps(r.spread?.coreMedianBps)} vs ${r.spread?.reference || 'n/a'} (${r.spread?.corePools ?? 0} core, ${r.spread?.thinPools ?? 0} thin, ${r.spread?.indirectPools ?? 0} indirect pools; naive all-pools median ${fmtBps(r.spread?.naiveAllPoolsMedianBps)})`,
      `  Core liquidity: ${fmtUsd(r.liquidity?.coreReserveUsd)}; 24h volume in core pools ${fmtUsd(r.liquidity?.coreVolume24hUsd)}`,
      s ? `  ${s.days}d history vs ${r.history.reference}: max close ${fmtBps(s.maxCloseDev.bps)} (${s.maxCloseDev.date}); max wick ${r.history.wicksAvailable && s.maxWickDev ? `${fmtBps(s.maxWickDev.bps)} (${s.maxWickDev.date})` : 'not compared'}; ${s.daysOffPeg} of ${s.days} days closed > ${s.offPegThresholdBps} bps away`
        : `  history: unavailable (${r.history?.reason || 'n/a'})`,
      '  Evidence:', ...Object.values(r.evidence).map((e) => `    - ${e.label}: ${e.url} @ ${e.fetchedAt}${e.links?.length ? ` | ${e.links.map((l) => l.url).join(' | ')}` : ''}`),
    ].join('\n'));
    return 0;
  }
  if (cmd === 'digest') {
    const d = buildDigest(report);
    const fmt = args.format || 'md';
    const body = fmt === 'md' ? d.markdown : fmt === 'svg' ? d.cardSvg : fmt === 'thread' ? d.thread.map((p) => p.text).join('\n\n---\n\n') : fmt === 'json' ? JSON.stringify(d, null, 2) : null;
    if (body === null) { io.err(`unknown format "${fmt}" (md, thread, svg, json)`); return 2; }
    if (args.out) { fs.writeFileSync(args.out, body); io.err(`wrote ${args.out}`); } else io.out(body);
    return 0;
  }
  io.err(`unknown command "${cmd}"\n\n${HELP}`);
  return 2;
}
