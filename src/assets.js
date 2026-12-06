// Asset registry: 11 pegged / long-tail Solana assets in three categories.
// Mints were verified against the CoinGecko on-chain API (token info endpoint).

export const SOL_MINT = 'So11111111111111111111111111111111111111112';
export const USDC_MINT = 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v';
export const USDT_MINT = 'Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB';

export const CATEGORIES = [
  { id: 'stocks', label: 'Tokenized Stocks', blurb: 'xStocks vs their aggregated token market price' },
  { id: 'lst', label: 'Solana LSTs', blurb: 'Liquid staking tokens vs the trend of their SOL exchange ratio' },
  { id: 'stable', label: 'Stablecoins', blurb: 'Long-tail stablecoins vs their fiat or yield peg' },
];

// model:
//   market      -> peg reference = CoinGecko aggregated market price of the token itself
//   sol_ratio   -> peg reference = robust trend of the token/SOL exchange ratio
//   usd         -> peg reference = 1.00 USD
//   eur         -> peg reference = EUR/USD rate
//   yield_trend -> peg reference = robust trend of the (accruing) USD price
export const ASSETS = [
  { symbol: 'SPYx', name: 'SP500 xStock', category: 'stocks', model: 'market', counter: USDC_MINT,
    mint: 'XsoCS1TfEyfFhfvj8EtZ528L3CaKBDBRqRapnBbDF2W', cgId: 'sp500-xstock' },
  { symbol: 'TSLAx', name: 'Tesla xStock', category: 'stocks', model: 'market', counter: USDC_MINT,
    mint: 'XsDoVfqeBukxuZHWhdvWHBhgEHjGNst4MLodqsJHzoB', cgId: 'tesla-xstock' },
  { symbol: 'NVDAx', name: 'NVIDIA xStock', category: 'stocks', model: 'market', counter: USDC_MINT,
    mint: 'Xsc9qvGR1efVDFGLrVsmkzv3qi45LTBjeUKSPmx9qEh', cgId: 'nvidia-xstock' },
  { symbol: 'jitoSOL', name: 'Jito Staked SOL', category: 'lst', model: 'sol_ratio', counter: SOL_MINT,
    mint: 'J1toso1uCk3RLmjorhTtrVwY9HJ7X8V9yYac6Y7kGCPn', cgId: 'jito-staked-sol' },
  { symbol: 'mSOL', name: 'Marinade Staked SOL', category: 'lst', model: 'sol_ratio', counter: SOL_MINT,
    mint: 'mSoLzYCxHdYgdzU16g5QSh3i5K3z3KZK7ytfqcJm7So', cgId: 'msol' },
  { symbol: 'bSOL', name: 'BlazeStake Staked SOL', category: 'lst', model: 'sol_ratio', counter: SOL_MINT,
    mint: 'bSo13r4TkiE4KumL71LsHTPpL2euBYLFx6h9HP3piy1', cgId: 'blazestake-staked-sol' },
  { symbol: 'jupSOL', name: 'Jupiter Staked SOL', category: 'lst', model: 'sol_ratio', counter: SOL_MINT,
    mint: 'jupSoLaHXQiZZTSfEWMTRRgpnyFm8f6sZdosWBjx93v', cgId: 'jupiter-staked-sol' },
  { symbol: 'PYUSD', name: 'PayPal USD', category: 'stable', model: 'usd', counter: USDC_MINT,
    mint: '2b1kV6DkPAnxd5ixfnxCpjxmKwqjjaYmCZfHsFu24GXo', cgId: 'paypal-usd' },
  { symbol: 'USDS', name: 'USDS', category: 'stable', model: 'usd', counter: USDC_MINT,
    mint: 'USDSwr9ApdHk5bvJKMjzff41FfuX8bSxdKcR81vTwcA', cgId: 'usds' },
  { symbol: 'USDY', name: 'Ondo US Dollar Yield', category: 'stable', model: 'yield_trend', counter: USDC_MINT,
    mint: 'A1KLoBrKBde8Ty9qtNQUtq3C2ortoC3u7twggz7sEto6', cgId: 'ondo-us-dollar-yield' },
  { symbol: 'EURC', name: 'EURC', category: 'stable', model: 'eur', counter: USDC_MINT,
    mint: 'HzwqbKZw8HxMN6bF2yFZNrht3c2iXXzpKcFu7uBEDKtr', cgId: 'euro-coin' },
];

export const MODEL_NOTES = {
  market: 'Reference = the token\'s own aggregated market price on CoinGecko. CoinGecko has no price for the underlying share, so this measures DEX-vs-market dislocation of the token, not premium to the real stock.',
  sol_ratio: 'Reference = a robust (Theil-Sen) log-linear trend of the token/SOL exchange ratio over the window. It approximates fair value; it is not the on-chain stake-pool rate.',
  usd: 'Reference = 1.00 USD.',
  eur: 'Reference = the EUR/USD rate derived from CoinGecko (USD and EUR quotes of the same asset).',
  yield_trend: 'Yield-bearing: the token is designed to rise against USD, so the reference is a robust (Theil-Sen) log-linear trend of its USD price, not 1.00.',
};

// "Direct" counter assets: a pool only counts toward the headline when it is quoted in the asset's reference unit.
// LSTs are referenced in SOL; everything else is referenced in USD, so only stablecoin-quoted pools are direct.
export function directCounters(asset) {
  return asset.model === 'sol_ratio' ? [SOL_MINT] : [USDC_MINT, USDT_MINT];
}

export function findAsset(symbol) {
  const s = String(symbol || '').toLowerCase();
  return ASSETS.find((a) => a.symbol.toLowerCase() === s) || null;
}
