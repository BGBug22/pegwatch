// Records every CoinGecko response used by one full report into data/snapshot.json.
// Needs COINGECKO_API_KEY in the environment. The key is never written: only response bodies are stored.
import fs from 'node:fs';
import { getConfig, loadDotEnv, SNAPSHOT_PATH } from '../src/config.js';
import { createLiveClient, cacheKey } from '../src/coingecko.js';
import { buildReport } from '../src/engine.js';

loadDotEnv();
const cfg = getConfig();
if (!cfg.apiKey) { console.error('COINGECKO_API_KEY is not set'); process.exit(1); }
const live = createLiveClient(cfg);
const responses = {};
const slimPool = (r) => ({ attributes: (({ address, name, base_token_price_usd, quote_token_price_usd, base_token_price_quote_token, quote_token_price_base_token, reserve_in_usd, volume_usd }) =>
  ({ address, name, base_token_price_usd, quote_token_price_usd, base_token_price_quote_token, quote_token_price_base_token, reserve_in_usd, volume_usd: { h24: volume_usd?.h24 } }))(r.attributes),
  relationships: r.relationships });
const slim = (path, data) => {
  if (path.endsWith('/pools')) return { data: (data.data || []).map(slimPool) };
  if (path.endsWith('/market_chart')) return { prices: data.prices };
  if (path.includes('/ohlcv/')) return { data: { attributes: { ohlcv_list: data.data.attributes.ohlcv_list } } };
  return data;
};
const recorder = { ...live, get: async (path, params = {}) => {
  const res = await live.get(path, params);
  responses[cacheKey(path, params)] = { fetchedAt: res.fetchedAt, data: slim(path, res.data) };
  return res;
} };
const report = await buildReport(recorder);
const snap = { capturedAt: report.generatedAt, baseUrl: cfg.baseUrl, note: 'Recorded CoinGecko API responses (slimmed to the fields PegWatch reads). No credentials.', responses };
fs.writeFileSync(SNAPSHOT_PATH, JSON.stringify(snap));
console.log(`snapshot: ${Object.keys(responses).length} responses, ${fs.statSync(SNAPSHOT_PATH).size} bytes, ${report.assets.filter((a) => a.status !== 'unavailable').length}/11 assets with status`);
