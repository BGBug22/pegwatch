# PegWatch

**▶ Live Demo: https://bgbug22.github.io/pegwatch/** (interactive, snapshot of real CoinGecko API data for all 11 assets, no API key needed)

**▶ Narrated demo video (2:15, English voice-over): https://youtu.be/_TTHwto1N7U**

**Peg-health analytics and a media-ready daily digest for pegged long-tail assets on Solana.**

PegWatch answers one question for 11 Solana assets that are supposed to track something else: *how far from the peg do they really trade on-chain, right now and over the last 90 days?* It covers tokenized stocks (SPYx, TSLAx, NVDAx), liquid staking tokens (jitoSOL, mSOL, bSOL, jupSOL) and long-tail stablecoins (PYUSD, USDS, USDY, EURC), and turns the result into a dashboard, an analytics article, an X thread draft and a shareable summary card.

**Powered by CoinGecko API.** Every number on every screen comes from the CoinGecko API (market data plus on-chain DEX data for Solana) and carries an Evidence block: the endpoint, the fetch time, and Solscan and GeckoTerminal links to the exact token and pool.

Built for the CoinGecko API x Solana hackathon, track *Long Tail: Analytics, Data & Media*. Built during the hackathon (Dec 2026), written from scratch.

![Peg Health Map](docs/screenshots/01-health-map-desktop.png)

## Run it (one command)

Needs Node.js 20 or newer. No install step, no dependencies.

```bash
COINGECKO_API_KEY=your-key node bin/pegwatch.js serve
```

Then open http://127.0.0.1:8787. You can also copy `.env.example` to `.env`, paste your key there, and run `npm start`.

No key? `node bin/pegwatch.js serve` still starts: it replays a recorded set of real CoinGecko API responses (`data/snapshot.json`) and says so in a banner. Live mode needs a CoinGecko API plan with on-chain DEX endpoints and daily market charts (built and tested on the Analyst plan).

### Command line

```bash
node bin/pegwatch.js report                      # peg-health table
node bin/pegwatch.js asset mSOL                  # one asset with evidence links
node bin/pegwatch.js digest                      # today's article (Markdown)
node bin/pegwatch.js digest --format thread      # X thread draft
node bin/pegwatch.js digest --format svg --out card.svg
node bin/pegwatch.js report --snapshot           # any command, on the recorded snapshot
```

### Live Demo (GitHub Pages)

https://bgbug22.github.io/pegwatch/ is the same dashboard code served as static files from `docs/`. It reads pre-built JSON generated from the recorded CoinGecko API responses in `data/snapshot.json`, shows a "Snapshot data, captured ..." banner, and makes **no API calls and holds no API key in the browser**. Everything works there: Health Map, asset pages with the 90-day chart, and the Daily Media Digest with copy and download buttons. Rebuild it with `npm run demo`.

### Checks

```bash
npm test          # 44 unit and integration tests (node:test, recorded fixtures, no network)
npm run smoke     # live test against the CoinGecko API for all 11 assets (needs the key)
npm run scan      # secret scan of the working tree and the whole git history
npm run demo      # rebuild the static Live Demo in docs/ from data/snapshot.json
```

## What you get

| Screen | What it shows |
|---|---|
| **Peg Health Map** | Three categories, one tile per asset: status (OK, WATCH, STRESS), headline deviation in bps, 90-day sparkline, max close deviation, days off peg, core liquidity. |
| **Asset detail** | Six metrics with evidence, a 90-day deviation chart (daily close, intraday low-to-high wicks, ±20 bps band, three worst days marked), and every pool with its tier, reserve, volume and spread. |
| **Daily Media Digest** | Generated from the same data: a publish-ready Markdown article, a 7-post X thread draft with character counts, and a 1200 × 675 SVG summary card (download as SVG or PNG). |

![Asset detail](docs/screenshots/02-asset-detail-msol-desktop.png)

![Pool filter on USDS: naive all-pools median versus core pools](docs/screenshots/04-pool-filter-usds-desktop.png)

<img src="docs/screenshots/03-daily-media-digest-mobile.png" alt="Daily Media Digest on a phone" width="320">

Screenshots were taken from the running dashboard with live CoinGecko data on 6 Dec 2026, 09:23 UTC. Spreads move between refreshes, so they differ from the 08:23 UTC snapshot used by the Live Demo and the examples below.

## How Coingecko API is used

One report is about 28 API calls. Responses are cached for 60 seconds, at most 4 requests run at once, and on HTTP 429 PegWatch stops calling the API instead of retrying.

| Endpoint | Used for |
|---|---|
| `/simple/price` (12 ids, `usd` and `eur`) | Aggregated market price of every asset and of SOL: the reference for tokenized stocks, the token/SOL market ratio for LSTs, and EUR/USD (SOL in USD divided by SOL in EUR) for EURC. |
| `/onchain/networks/solana/tokens/{mint}/pools` | The top 20 Solana DEX pools of each asset: price, pool ratio, reserve in USD, 24h volume, DEX, counter token. This drives the current spread and the liquidity figures. |
| `/onchain/networks/solana/pools/{pool}/ohlcv/day` | 90 daily candles of the deepest core pool (in USD, or in SOL for LSTs via `currency=token`): close deviation, intraday wicks, days off peg. |
| `/coins/{id}/market_chart` (daily) | 90 days of market price for the three tokenized stocks (their historical reference) and BTC in USD and EUR (historical EUR/USD for EURC). |

The API key is read from the environment, sent only in the request header, and never logged, cached, written to disk or included in an error message or evidence URL.

## How Solana is used

- Every tracked asset is an SPL token identified by its Solana mint address (`src/assets.js`).
- All pool data is Solana DEX liquidity: Orca, Raydium, Meteora and others, as indexed on-chain by CoinGecko's DEX data.
- LSTs are priced the way Solana users actually exit them: the raw on-chain ratio of SOL-quoted pools.
- Each number links to Solscan for the token mint and the pool account, and to the GeckoTerminal page of the pool, so anyone can check it on-chain.

## Methodology

**Reference per asset class**

| Class | Reference | Why |
|---|---|---|
| PYUSD, USDS | 1.00 USD | Plain dollar stablecoins. |
| EURC | EUR/USD from CoinGecko quotes | A euro stablecoin should track the euro, not the dollar. |
| USDY | Robust trend of its own price | It is yield-bearing and meant to rise, so 1.00 USD would be the wrong yardstick. |
| jitoSOL, mSOL, bSOL, jupSOL | Robust trend of the token/SOL pool ratio | LSTs appreciate against SOL as staking rewards accrue. Deviation from that trend is the peg signal. |
| SPYx, TSLAx, NVDAx | The token's aggregated market price on CoinGecko | CoinGecko has no price for the underlying share. |

The trend is a Theil-Sen fit (median of pairwise slopes) on log prices, so a crash day does not bend the line it is measured against.

**Core pools versus noise.** A pool counts toward the headline only when it is

1. *direct*: quoted in USDC or USDT for USD-referenced assets, in SOL for LSTs;
2. at least **$100,000** in reserve; and
3. at least **2%** of the asset's direct-pool liquidity.

Direct pools below those thresholds are *thin*. Pools against any other token are *indirect*: their USD price is converted through the other token and their USD reserve depends on it too. Thin and indirect pools are listed with their numbers but never move the headline. The headline is a **liquidity-weighted median**, not a mean, so a single odd pool cannot drag it. The naive all-pools figure is always shown next to it.

Why this matters, from the recorded data of 6 Dec 2026: USDS has a pool against an obscure token that reports $30.7M of reserve. A naive weighted median over all pools reads −33.0 bps. Core pools only: −10.5 bps.

If no pool meets the thresholds, the deepest direct pool is used and the asset is flagged (jupSOL: its only SOL pool in the top 20 holds about $95K).

**History.** 90 daily candles of the deepest core pool. Three separate statistics:

- **max close deviation**: the worst daily close. Hard to fake, this is the number to quote.
- **max intraday wick**: the worst low or high inside a day. Real, but it can be one trade in one pool.
- **days off peg**: daily closes more than 20 bps from the reference.

Status: OK below 20 bps, WATCH from 20 bps, STRESS from 50 bps.

Example from the recorded data: on 4 Dec 2026 mSOL wicked to −397 bps against its trend and closed the day at −25 bps. Both numbers are true; they say different things.

## Honest limitations

- **Tokenized stocks are not compared with the real share price.** CoinGecko does not have it. The number is "Solana DEX price versus the token's aggregated market price". Historical closes of the pool and of the market series are both taken at 00:00 UTC, but a few bps of timing noise remain, and intraday wicks are not compared for these assets or for EURC because their reference moves during the day.
- **Weekends.** FX and equity markets are closed, so the references for EURC and the tokenized stocks can be stale. Treat weekend readings for those assets with extra caution.
- **jupSOL rests on one thin pool.** Its only SOL-quoted pool in the top 20 holds about $95K, below the core threshold, so it is promoted and flagged. Treat its spread as indicative.
- **Readings move fast.** Within one hour of live testing on a Sunday, TSLAx moved between −30 and +54 bps, EURC between −14 and −57 bps and PYUSD between −6 and +42 bps. A single reading is a snapshot, not a verdict; the 90-day close statistics are the stable part.
- **Core pools can disagree.** For TSLAx and NVDAx the core pools were seen 50 to 70 bps apart. The weighted median follows the deepest pool, so the headline can step by tens of bps between two refreshes when one large pool trades. The core range is shown on the asset page.
- **LST market-ratio offset.** All four LSTs show a similar small positive spread versus the CoinGecko token/SOL market ratio. An offset shared by all four comes from the reference, not from the pools. The ratio-versus-trend number is the cleaner signal.
- **The LST and USDY trend is an estimate of fair value**, fitted on the same 90 days it is compared with. It is not the on-chain stake-pool redemption rate or the issuer's NAV.
- **Liquidity is reserve in USD, not price impact.** Concentrated-liquidity pools can be far deeper or shallower near the current price than their reserve suggests.
- **Top 20 pools only**, as returned by the endpoint. History comes from one pool per asset.
- **Not real-time.** Responses are cached for 60 seconds; pool prices are the latest indexed by the API.
- Anything the API does not return is shown as `unavailable`. Nothing is interpolated or invented.
- Analytics only. Not financial advice.

## Project layout

```
bin/pegwatch.js          CLI entry
src/assets.js            the 11 assets, mints, reference model per asset
src/coingecko.js         API client (cache, concurrency cap, stop on 429) and snapshot replay
src/analytics.js         pure maths: bps, weighted median, pool tiers, Theil-Sen trend, history stats
src/engine.js            builds the report and the Evidence blocks
src/digest.js            article, X thread and SVG card
src/server.js            HTTP server: JSON API and static dashboard
web/                     dashboard (plain HTML, CSS, JS, inline SVG charts)
data/snapshot.json       recorded real API responses (no credentials) for keyless demo and tests
scripts/                 live smoke test, secret scan, snapshot recorder, Live Demo builder
docs/                    static Live Demo for GitHub Pages (built by scripts/build-demo.mjs) and screenshots
test/                    node:test suites
```

JSON API: `/api/report`, `/api/asset/{symbol}`, `/api/digest`, `/api/digest.md`, `/api/card.svg`, `/api/health`.

## Security

- `.env` is git-ignored; `.env.example` contains no key.
- `npm run scan` checks every file and every blob in git history for key patterns.
- The server binds to 127.0.0.1, serves only `web/`, and has no write endpoints.
- The Live Demo is static: recorded responses only, no key and no API call in the browser.

## Attribution and license

**Powered by CoinGecko API.** Data by [CoinGecko API](https://www.coingecko.com/en/api). On-chain links by Solscan and GeckoTerminal.

MIT License. See [LICENSE](LICENSE).
