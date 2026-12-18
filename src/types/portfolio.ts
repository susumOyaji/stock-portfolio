export type Currency = 'JPY' | 'USD';

export type WatchlistUnit = 'JPY' | 'USD' | 'PTS' | 'FX';

export type MarketRegion = 'JP' | 'US';

export type ActiveTab = 'portfolio' | 'analytics' | 'markets' | 'scraper';

export type DisplayCurrency = 'native' | 'jpy';

export type RefreshInterval = 0 | 10 | 15 | 30 | 60 | 120 | 300 | 900;

export type SortKey =
  | 'name'
  | 'quantity'
  | 'avgCost'
  | 'currentPrice'
  | 'dayChangePercent'
  | 'valueJpy'
  | 'pnlJpy'
  | 'pnlPercent';

export type SortDirection = 'asc' | 'desc';

export interface Holding {
  id: string;
  symbol: string;
  name: string;
  exchange: string;
  currency: Currency;
  quantity: number;
  avgCost: number;
  currentPrice: number;
  dayChange: number;
  updatedAt: string;
  sourceUrl?: string;
  delayMinutes?: number;
  quoteSource?: string;
}

export interface WatchlistItem {
  id: string;
  symbol: string;
  name: string;
  unit: WatchlistUnit;
  price: number;
  change: number;
  changePercent: number;
  decimals?: number;
  updatedAt?: string;
  sourceUrl?: string;
  isCoreFx?: boolean;
  delayMinutes?: number;
  quoteSource?: string;
}

export interface HoldingMetrics {
  holding: Holding;
  costNative: number;
  valueNative: number;
  pnlNative: number;
  dayPnlNative: number;
  costJpy: number;
  valueJpy: number;
  pnlJpy: number;
  dayPnlJpy: number;
  pnlPercent: number;
  dayChangePercent: number;
  weightPercent: number;
  recoveryPercent: number | null;
}

export interface PortfolioSummary {
  totalValueJpy: number;
  totalCostJpy: number;
  totalPnlJpy: number;
  totalPnlPercent: number;
  totalDayPnlJpy: number;
  totalDayPnlPercent: number;
  jpValueJpy: number;
  usValueJpy: number;
  jpWeightPercent: number;
  usWeightPercent: number;
  gainersCount: number;
  losersCount: number;
  flatCount: number;
}

export interface ParsedMetaEntry {
  source: 'Yahoo JP' | 'Yahoo US' | 'JSON-LD' | 'Meta';
  key: string;
  value: string;
}

export interface ScrapedQuote {
  name?: string;
  symbol?: string;
  price?: number;
  change?: number;
  changePercent?: number;
  currency?: Currency;
  updatedAt?: string;
  delayMinutes?: number;
  sourceType:
    | 'Yahoo!ファイナンス'
    | 'Yahoo Finance'
    | 'JSON-LD'
    | 'Meta Tags'
    | 'JSON-LD + Meta'
    | 'Quote API'
    | 'None';
  entries: ParsedMetaEntry[];
}

export interface BatchQuoteResult {
  id: string;
  ok: boolean;
  price?: number;
  change?: number;
  changePercent?: number;
  updatedAt?: string;
  delayMinutes?: number;
  sourceType?: string;
  error?: string;
}

export interface PersistedPortfolioState {
  version: number;
  holdings: Holding[];
  watchlist: WatchlistItem[];
  refreshInterval: RefreshInterval;
  lastUpdated: string;
}
