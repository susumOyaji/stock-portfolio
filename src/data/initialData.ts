import type { Holding, RefreshInterval, WatchlistItem } from '../types/portfolio.ts';

export const STORAGE_KEY = 'stock_portfolio_manager_v2';
export const STORAGE_VERSION = 2;

export const INITIAL_LAST_UPDATED = '15:13:46';
export const INITIAL_REFRESH_INTERVAL: RefreshInterval = 30;

export const REFRESH_INTERVAL_OPTIONS: ReadonlyArray<{ value: RefreshInterval; label: string }> = [
  { value: 0, label: '手動' },
  { value: 10, label: '10秒' },
  { value: 15, label: '15秒' },
  { value: 30, label: '30秒' },
  { value: 60, label: '1分' },
  { value: 120, label: '2分' },
  { value: 300, label: '5分' },
  { value: 900, label: '15分' },
];

export const INITIAL_WATCHLIST: WatchlistItem[] = [
  {
    id: 'wl-n225',
    symbol: '^N225',
    name: '日経平均',
    unit: 'JPY',
    price: 58052.93,
    change: -145.28,
    changePercent: -0.25,
    decimals: 2,
    updatedAt: '15:13',
  },
  {
    id: 'wl-dji',
    symbol: '^DJI',
    name: 'NYダウ',
    unit: 'USD',
    price: 47713.51,
    change: -786.04,
    changePercent: -1.62,
    decimals: 2,
    updatedAt: '06:00',
  },
  {
    id: 'wl-ixic',
    symbol: '^IXIC',
    name: 'Nasdaq',
    unit: 'PTS',
    price: 23106.428,
    change: -202.32,
    changePercent: -0.87,
    decimals: 3,
    updatedAt: '06:00',
  },
  {
    id: 'wl-gspc',
    symbol: '^GSPC',
    name: 'S&P 500',
    unit: 'PTS',
    price: 6893.46,
    change: -91.12,
    changePercent: -1.3,
    decimals: 2,
    updatedAt: '06:00',
  },
  {
    id: 'wl-usdjpy',
    symbol: 'USDJPY=X',
    name: 'ドル/円',
    unit: 'FX',
    price: 161.99,
    change: 0.22,
    changePercent: 0.14,
    decimals: 2,
    updatedAt: '15:13',
    isCoreFx: true,
  },
  {
    id: 'wl-285a',
    symbol: '285A',
    name: 'キオクシアホールディングス(株)',
    unit: 'JPY',
    price: 8772,
    change: 70.0,
    changePercent: 0.81,
    decimals: 0,
    updatedAt: '14:58',
  },
];

// Exact snapshot matching the user's original portfolio:
// Note: TSE sub-yen ticks (1834.5, 558.5) keep valuation, day change, and P&L consistent to the exact yen.
export const INITIAL_HOLDINGS: Holding[] = [
  {
    id: 'h-5016',
    symbol: '5016',
    name: 'JX Advanced Metals Corporation',
    exchange: '東証',
    currency: 'JPY',
    quantity: 300,
    avgCost: 2038,
    currentPrice: 1834.5,
    dayChange: 52.5,
    updatedAt: '14:58',
  },
  {
    id: 'h-6999',
    symbol: '6999',
    name: 'KOA Corporation',
    exchange: '東証',
    currency: 'JPY',
    quantity: 200,
    avgCost: 2931,
    currentPrice: 2029,
    dayChange: 37.0,
    updatedAt: '14:58',
  },
  {
    id: 'h-6996',
    symbol: '6996',
    name: 'Nichicon Corporation',
    exchange: '東証',
    currency: 'JPY',
    quantity: 200,
    avgCost: 2440,
    currentPrice: 2089,
    dayChange: 27.0,
    updatedAt: '14:58',
  },
  {
    id: 'h-4755',
    symbol: '4755.T',
    name: 'Rakuten Group, Inc.',
    exchange: '東証',
    currency: 'JPY',
    quantity: 100,
    avgCost: 977,
    currentPrice: 558.5,
    dayChange: -1.5,
    updatedAt: '14:58',
  },
  {
    id: 'h-nvda',
    symbol: 'NVDA',
    name: 'エヌビディア',
    exchange: 'NASDAQ',
    currency: 'USD',
    quantity: 2,
    avgCost: 125.28,
    currentPrice: 119.22,
    dayChange: -4.4,
    updatedAt: '06:00',
  },
];

// Restrained cool institutional spectrum for allocation bars and donut slices.
export const ALLOCATION_COLORS: readonly string[] = [
  '#60A5FA',
  '#38BDF8',
  '#818CF8',
  '#2DD4BF',
  '#94A3B8',
  '#A78BFA',
  '#67E8F9',
  '#CBD5E1',
];

export const SUPPORTED_SCRAPE_DOMAINS: readonly string[] = [
  'finance.yahoo.co.jp',
  'finance.yahoo.com',
  'www.google.com/finance',
  'kabutan.jp',
  'minkabu.jp',
  'www.nikkei.com',
  'stockanalysis.com',
  'jp.tradingview.com',
  'www.tradingview.com',
  'jp.investing.com',
  'www.investing.com',
  'www.marketwatch.com',
  'www.bloomberg.co.jp',
  'www.reuters.com',
  'shikiho.toyokeizai.net',
];

export const SAMPLE_HTML_SNIPPET = `<script type="application/ld+json">
{
  "@context": "https://schema.org",
  "@type": "Corporation",
  "name": "Toyota Motor Corporation",
  "tickerSymbol": "7203.T",
  "offers": {
    "@type": "Offer",
    "price": "2845.5",
    "priceCurrency": "JPY"
  }
}
</script>
<meta property="og:title" content="トヨタ自動車(株)【7203】" />
<meta name="twitter:data1" content="2,845.5" />
<meta name="twitter:data2" content="+42.0 (+1.50%)" />`;
