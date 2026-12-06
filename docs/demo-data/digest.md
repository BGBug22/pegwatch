# SPYx trades 104 bps above its market price on Solana DEXs; 9 of 11 tracked pegs are within 20 bps

*PegWatch Daily Digest, 2026-12-06. Data as of 2026-12-06 08:23 UTC (recorded snapshot). Data by CoinGecko API.*

## Key numbers

- **Widest DEX spread:** SPYx at +104.0 bps versus CoinGecko market price (liquidity-weighted median of 4 core pools, $2.56M deep).
- **Tightest:** USDY at -1.4 bps.
- **Largest intraday dislocation in 90 days:** USDY, -821.3 bps on 2026-09-22 (single-pool wick; its worst daily close was +81.9 bps).
- **Most days off peg:** SPYx closed more than 20 bps from its reference on 60 of 89 days.
- **Peg health now:** 9 OK, 1 WATCH, 1 STRESS across 11 assets.

## Stress day: 2026-12-04

6 tracked assets had one of their three worst days of the window on 2026-12-04:

- mSOL: peak -397.2 bps, daily close -25.0 bps
- jupSOL: peak -390.9 bps, daily close -20.9 bps
- PYUSD: peak +345.6 bps, daily close +22.1 bps
- USDS: peak +344.1 bps, daily close -16.5 bps
- jitoSOL: peak -134.1 bps, daily close -13.3 bps
- SPYx: peak +102.1 bps, daily close +102.1 bps

The gap between peak and close is the story: intraday dislocations were deep, but most were arbitraged back by the daily close.

## Tokenized Stocks

*xStocks vs their aggregated token market price.*

| Asset | Status | Spread now | Core liq. | Max close dev. (90d) | Max wick (90d) | Days > 20 bps |
|---|---|---|---|---|---|---|
| SPYx | STRESS | +104.0 bps | $2.56M | +111.5 bps (2026-12-01) | not compared | 60 of 89 |
| TSLAx | OK | -7.8 bps | $2.52M | -60.5 bps (2026-11-06) | not compared | 49 of 89 |
| NVDAx | WATCH | +44.8 bps | $2.70M | +57.6 bps (2026-09-17) | not compared | 52 of 89 |

## Solana LSTs

*Liquid staking tokens vs the trend of their SOL exchange ratio.*

| Asset | Status | Spread now | Core liq. | Max close dev. (90d) | Max wick (90d) | Days > 20 bps |
|---|---|---|---|---|---|---|
| jitoSOL | OK | +11.2 bps | $6.36M | -14.9 bps (2026-10-29) | +144.1 bps (2026-11-02) | 0 of 89 |
| mSOL | OK | +13.3 bps | $1.78M | -25.0 bps (2026-12-04) | -397.2 bps (2026-12-04) | 1 of 89 |
| bSOL | OK | +10.9 bps | $583K | -9.9 bps (2026-12-04) | +100.6 bps (2026-11-14) | 0 of 89 |
| jupSOL | OK | +8.7 bps | $95K | +209.4 bps (2026-09-19) | -390.9 bps (2026-12-04) | 2 of 89 |

## Stablecoins

*Long-tail stablecoins vs their fiat or yield peg.*

| Asset | Status | Spread now | Core liq. | Max close dev. (90d) | Max wick (90d) | Days > 20 bps |
|---|---|---|---|---|---|---|
| PYUSD | OK | -5.0 bps | $16.25M | -46.5 bps (2026-10-01) | +373.8 bps (2026-10-17) | 36 of 89 |
| USDS | OK | -10.5 bps | $674K | -51.4 bps (2026-10-22) | +344.1 bps (2026-12-04) | 47 of 89 |
| USDY | OK | -1.4 bps | $2.93M | +81.9 bps (2026-09-29) | -821.3 bps (2026-09-22) | 49 of 89 |
| EURC | OK | -13.8 bps | $412K | -62.8 bps (2026-10-30) | not compared | 37 of 89 |

## Why the pool filter matters

USDS: a naive liquidity-weighted median over every listed pool reads -33.0 bps. Restricted to core pools (direct quote, at least $100K, at least 2% of direct liquidity) it reads -10.5 bps. 10 indirect and 9 thin pools are excluded from the headline.

## Methodology

- Current DEX spread = liquidity-weighted median of pool prices versus the reference, over core pools only. A pool is core when it is a direct pool (quoted in USDC or USDT for USD-referenced assets, in SOL for LSTs), holds at least $100,000 and at least 2% of the asset's direct-pool liquidity (top 20 pools returned by the API).
- Thin pools (direct but too small) and indirect pools (any other counter token) are listed but never move the headline. An indirect pool's USD reserve and converted price both depend on the other token, so a large "reserve" against an illiquid token is not real depth, and a moving counter leaks into the price. The naive all-pools median is shown next to the filtered one so the effect of the filter is visible.
- LST spreads use the raw pool ratio of SOL-quoted pools versus the CoinGecko token/SOL market ratio (both USD quotes from one response), so SOL's own volatility cannot show up as a fake spread. If all four LSTs show the same small offset at once, that offset comes from the market reference, not from the pools; the ratio-vs-trend number is the cleaner peg signal for LSTs.
- A weighted median is used instead of a weighted mean so that one pool printing an odd price cannot drag the result.
- History uses 90 daily candles of the deepest core pool against USDC (or SOL for LSTs). Close deviation and intraday wick deviation are reported separately: a wick in one pool can be a single trade, a close is harder to fake.
- An off-peg day is a daily close more than 20 bps from the reference. Status: OK below 20 bps, WATCH from 20 bps, STRESS from 50 bps.
- Tokenized stocks: CoinGecko has no price for the underlying share, so the reference is the token's own aggregated market price. The number is DEX-vs-market dislocation, not premium to the real stock. Daily pool closes and daily market prices are both taken at 00:00 UTC; a few bps of timing noise remain.
- LSTs and USDY are meant to appreciate, so they are measured against a robust Theil-Sen trend of their own ratio or price, not against a fixed number. The trend is an estimate of fair value, not the on-chain redemption rate.
- EURC is measured against EUR/USD derived from CoinGecko quotes of one asset in both currencies. Pool USD prices come from GeckoTerminal, which converts through the quote token, so a USDC wobble leaks into USDC-quoted pools.
- Pool depth is reserve in USD as reported by the API. It is not a price-impact simulation: concentrated-liquidity pools can be much deeper or shallower near the current price than their reserve suggests.
- Core pools can disagree with each other (the core range is shown on each asset page). When they do, the weighted median follows the deepest pool, so the headline can step by tens of bps when one large pool trades.
- FX and equity markets are closed on weekends. References for EURC and the tokenized stocks can be stale then, so weekend readings for those assets deserve extra caution.
- Anything the API did not return is shown as "unavailable". Nothing is interpolated or invented.

## Sources

- **SPYx**: [token on Solscan](https://solscan.io/token/XsoCS1TfEyfFhfvj8EtZ528L3CaKBDBRqRapnBbDF2W), [CoinGecko](https://www.coingecko.com/en/coins/sp500-xstock); pools `/onchain/networks/solana/tokens/XsoCS1TfEyfFhfvj8EtZ528L3CaKBDBRqRapnBbDF2W/pools`; history `/onchain/networks/solana/pools/6truu3rZuiB9rKQg4VYC3Dt3QwV7DgwGqXrYUcrvnDDE/ohlcv/day` ([GeckoTerminal](https://www.geckoterminal.com/solana/pools/6truu3rZuiB9rKQg4VYC3Dt3QwV7DgwGqXrYUcrvnDDE), [Solscan](https://solscan.io/account/6truu3rZuiB9rKQg4VYC3Dt3QwV7DgwGqXrYUcrvnDDE))
- **TSLAx**: [token on Solscan](https://solscan.io/token/XsDoVfqeBukxuZHWhdvWHBhgEHjGNst4MLodqsJHzoB), [CoinGecko](https://www.coingecko.com/en/coins/tesla-xstock); pools `/onchain/networks/solana/tokens/XsDoVfqeBukxuZHWhdvWHBhgEHjGNst4MLodqsJHzoB/pools`; history `/onchain/networks/solana/pools/8aDaBQkTrS6HVMjyc6EZebgdiaXhLYGriDWKWWp1NpFF/ohlcv/day` ([GeckoTerminal](https://www.geckoterminal.com/solana/pools/8aDaBQkTrS6HVMjyc6EZebgdiaXhLYGriDWKWWp1NpFF), [Solscan](https://solscan.io/account/8aDaBQkTrS6HVMjyc6EZebgdiaXhLYGriDWKWWp1NpFF))
- **NVDAx**: [token on Solscan](https://solscan.io/token/Xsc9qvGR1efVDFGLrVsmkzv3qi45LTBjeUKSPmx9qEh), [CoinGecko](https://www.coingecko.com/en/coins/nvidia-xstock); pools `/onchain/networks/solana/tokens/Xsc9qvGR1efVDFGLrVsmkzv3qi45LTBjeUKSPmx9qEh/pools`; history `/onchain/networks/solana/pools/49iMatQtoyabsYAQc8GafVq6aeBFVDxSRH44oiatyyw6/ohlcv/day` ([GeckoTerminal](https://www.geckoterminal.com/solana/pools/49iMatQtoyabsYAQc8GafVq6aeBFVDxSRH44oiatyyw6), [Solscan](https://solscan.io/account/49iMatQtoyabsYAQc8GafVq6aeBFVDxSRH44oiatyyw6))
- **jitoSOL**: [token on Solscan](https://solscan.io/token/J1toso1uCk3RLmjorhTtrVwY9HJ7X8V9yYac6Y7kGCPn), [CoinGecko](https://www.coingecko.com/en/coins/jito-staked-sol); pools `/onchain/networks/solana/tokens/J1toso1uCk3RLmjorhTtrVwY9HJ7X8V9yYac6Y7kGCPn/pools`; history `/onchain/networks/solana/pools/Hp53XEtt4S8SvPCXarsLSdGfZBuUr5mMmZmX2DRNXQKp/ohlcv/day` ([GeckoTerminal](https://www.geckoterminal.com/solana/pools/Hp53XEtt4S8SvPCXarsLSdGfZBuUr5mMmZmX2DRNXQKp), [Solscan](https://solscan.io/account/Hp53XEtt4S8SvPCXarsLSdGfZBuUr5mMmZmX2DRNXQKp))
- **mSOL**: [token on Solscan](https://solscan.io/token/mSoLzYCxHdYgdzU16g5QSh3i5K3z3KZK7ytfqcJm7So), [CoinGecko](https://www.coingecko.com/en/coins/msol); pools `/onchain/networks/solana/tokens/mSoLzYCxHdYgdzU16g5QSh3i5K3z3KZK7ytfqcJm7So/pools`; history `/onchain/networks/solana/pools/HcjZvfeSNJbNkfLD4eEcRBr96AD3w1GpmMppaeRZf7ur/ohlcv/day` ([GeckoTerminal](https://www.geckoterminal.com/solana/pools/HcjZvfeSNJbNkfLD4eEcRBr96AD3w1GpmMppaeRZf7ur), [Solscan](https://solscan.io/account/HcjZvfeSNJbNkfLD4eEcRBr96AD3w1GpmMppaeRZf7ur))
- **bSOL**: [token on Solscan](https://solscan.io/token/bSo13r4TkiE4KumL71LsHTPpL2euBYLFx6h9HP3piy1), [CoinGecko](https://www.coingecko.com/en/coins/blazestake-staked-sol); pools `/onchain/networks/solana/tokens/bSo13r4TkiE4KumL71LsHTPpL2euBYLFx6h9HP3piy1/pools`; history `/onchain/networks/solana/pools/8phK65jxmTPEN158xLgSr4oZvssw9SyTErpNZj3g7px4/ohlcv/day` ([GeckoTerminal](https://www.geckoterminal.com/solana/pools/8phK65jxmTPEN158xLgSr4oZvssw9SyTErpNZj3g7px4), [Solscan](https://solscan.io/account/8phK65jxmTPEN158xLgSr4oZvssw9SyTErpNZj3g7px4))
- **jupSOL**: [token on Solscan](https://solscan.io/token/jupSoLaHXQiZZTSfEWMTRRgpnyFm8f6sZdosWBjx93v), [CoinGecko](https://www.coingecko.com/en/coins/jupiter-staked-sol); pools `/onchain/networks/solana/tokens/jupSoLaHXQiZZTSfEWMTRRgpnyFm8f6sZdosWBjx93v/pools`; history `/onchain/networks/solana/pools/DtYKbQELgMZ3ihFUrCcCs9gy4djcUuhwgR7UpxVpP2Tg/ohlcv/day` ([GeckoTerminal](https://www.geckoterminal.com/solana/pools/DtYKbQELgMZ3ihFUrCcCs9gy4djcUuhwgR7UpxVpP2Tg), [Solscan](https://solscan.io/account/DtYKbQELgMZ3ihFUrCcCs9gy4djcUuhwgR7UpxVpP2Tg))
- **PYUSD**: [token on Solscan](https://solscan.io/token/2b1kV6DkPAnxd5ixfnxCpjxmKwqjjaYmCZfHsFu24GXo), [CoinGecko](https://www.coingecko.com/en/coins/paypal-usd); pools `/onchain/networks/solana/tokens/2b1kV6DkPAnxd5ixfnxCpjxmKwqjjaYmCZfHsFu24GXo/pools`; history `/onchain/networks/solana/pools/9tXiuRRw7kbejLhZXtxDxYs2REe43uH2e7k1kocgdM9B/ohlcv/day` ([GeckoTerminal](https://www.geckoterminal.com/solana/pools/9tXiuRRw7kbejLhZXtxDxYs2REe43uH2e7k1kocgdM9B), [Solscan](https://solscan.io/account/9tXiuRRw7kbejLhZXtxDxYs2REe43uH2e7k1kocgdM9B))
- **USDS**: [token on Solscan](https://solscan.io/token/USDSwr9ApdHk5bvJKMjzff41FfuX8bSxdKcR81vTwcA), [CoinGecko](https://www.coingecko.com/en/coins/usds); pools `/onchain/networks/solana/tokens/USDSwr9ApdHk5bvJKMjzff41FfuX8bSxdKcR81vTwcA/pools`; history `/onchain/networks/solana/pools/AS5MV3ear4NZPMWXbCsEz3AdbCaXEnq4ChdaWsvLgkcM/ohlcv/day` ([GeckoTerminal](https://www.geckoterminal.com/solana/pools/AS5MV3ear4NZPMWXbCsEz3AdbCaXEnq4ChdaWsvLgkcM), [Solscan](https://solscan.io/account/AS5MV3ear4NZPMWXbCsEz3AdbCaXEnq4ChdaWsvLgkcM))
- **USDY**: [token on Solscan](https://solscan.io/token/A1KLoBrKBde8Ty9qtNQUtq3C2ortoC3u7twggz7sEto6), [CoinGecko](https://www.coingecko.com/en/coins/ondo-us-dollar-yield); pools `/onchain/networks/solana/tokens/A1KLoBrKBde8Ty9qtNQUtq3C2ortoC3u7twggz7sEto6/pools`; history `/onchain/networks/solana/pools/AGXrswVDRoUf62UX9voTXv6TCGw6fBUEwDpyUd9YdZfD/ohlcv/day` ([GeckoTerminal](https://www.geckoterminal.com/solana/pools/AGXrswVDRoUf62UX9voTXv6TCGw6fBUEwDpyUd9YdZfD), [Solscan](https://solscan.io/account/AGXrswVDRoUf62UX9voTXv6TCGw6fBUEwDpyUd9YdZfD))
- **EURC**: [token on Solscan](https://solscan.io/token/HzwqbKZw8HxMN6bF2yFZNrht3c2iXXzpKcFu7uBEDKtr), [CoinGecko](https://www.coingecko.com/en/coins/euro-coin); pools `/onchain/networks/solana/tokens/HzwqbKZw8HxMN6bF2yFZNrht3c2iXXzpKcFu7uBEDKtr/pools`; history `/onchain/networks/solana/pools/ArisQNcbjXPJD7RgPRvysatX3xcfHPTbcTkfD8kDoZ9i/ohlcv/day` ([GeckoTerminal](https://www.geckoterminal.com/solana/pools/ArisQNcbjXPJD7RgPRvysatX3xcfHPTbcTkfD8kDoZ9i), [Solscan](https://solscan.io/account/ArisQNcbjXPJD7RgPRvysatX3xcfHPTbcTkfD8kDoZ9i))

All figures come from the CoinGecko API (market data and on-chain DEX data), fetched 2026-12-06 08:23 UTC. Analytics only, not financial advice.

**Data by CoinGecko API** · generated by PegWatch
