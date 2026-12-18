import type {
  Currency,
  Holding,
  HoldingMetrics,
  PortfolioSummary,
  WatchlistItem,
} from '../types/portfolio.ts';

export const DEFAULT_USD_JPY = 161.99;

export function getUsdJpyRate(watchlist: WatchlistItem[]): number {
  const fx = watchlist.find(
    (item) => item.isCoreFx || item.symbol.toUpperCase() === 'USDJPY=X' || item.unit === 'FX',
  );
  return fx && Number.isFinite(fx.price) && fx.price > 0 ? fx.price : DEFAULT_USD_JPY;
}

export function computeHoldingMetrics(
  holdings: Holding[],
  usdJpy: number,
): { items: HoldingMetrics[]; summary: PortfolioSummary } {
  const safeFx = usdJpy > 0 ? usdJpy : DEFAULT_USD_JPY;

  let totalValueJpy = 0;
  let totalCostJpy = 0;
  let totalDayPnlJpy = 0;
  let jpValueJpy = 0;
  let usValueJpy = 0;
  let gainersCount = 0;
  let losersCount = 0;
  let flatCount = 0;

  const raw = holdings.map((holding) => {
    const rate = holding.currency === 'USD' ? safeFx : 1;
    const costNative = holding.quantity * holding.avgCost;
    const valueNative = holding.quantity * holding.currentPrice;
    const pnlNative = valueNative - costNative;
    const dayPnlNative = holding.quantity * holding.dayChange;

    const costJpy = costNative * rate;
    const valueJpy = valueNative * rate;
    const pnlJpy = pnlNative * rate;
    const dayPnlJpy = dayPnlNative * rate;

    const pnlPercent = costNative > 0 ? (pnlNative / costNative) * 100 : 0;
    const prevClose = holding.currentPrice - holding.dayChange;
    const dayChangePercent = prevClose > 0 ? (holding.dayChange / prevClose) * 100 : 0;
    const recoveryPercent =
      holding.currentPrice > 0 && pnlNative < 0
        ? ((holding.avgCost - holding.currentPrice) / holding.currentPrice) * 100
        : null;

    totalValueJpy += valueJpy;
    totalCostJpy += costJpy;
    totalDayPnlJpy += dayPnlJpy;

    if (holding.currency === 'USD') {
      usValueJpy += valueJpy;
    } else {
      jpValueJpy += valueJpy;
    }

    if (pnlNative > 0.0001) {
      gainersCount += 1;
    } else if (pnlNative < -0.0001) {
      losersCount += 1;
    } else {
      flatCount += 1;
    }

    return {
      holding,
      costNative,
      valueNative,
      pnlNative,
      dayPnlNative,
      costJpy,
      valueJpy,
      pnlJpy,
      dayPnlJpy,
      pnlPercent,
      dayChangePercent,
      weightPercent: 0,
      recoveryPercent,
    };
  });

  const items: HoldingMetrics[] = raw.map((item) => ({
    ...item,
    weightPercent: totalValueJpy > 0 ? (item.valueJpy / totalValueJpy) * 100 : 0,
  }));

  const totalPnlJpy = totalValueJpy - totalCostJpy;
  const totalPnlPercent = totalCostJpy > 0 ? (totalPnlJpy / totalCostJpy) * 100 : 0;
  const prevTotalJpy = totalValueJpy - totalDayPnlJpy;
  const totalDayPnlPercent = prevTotalJpy > 0 ? (totalDayPnlJpy / prevTotalJpy) * 100 : 0;

  return {
    items,
    summary: {
      totalValueJpy,
      totalCostJpy,
      totalPnlJpy,
      totalPnlPercent,
      totalDayPnlJpy,
      totalDayPnlPercent,
      jpValueJpy,
      usValueJpy,
      jpWeightPercent: totalValueJpy > 0 ? (jpValueJpy / totalValueJpy) * 100 : 0,
      usWeightPercent: totalValueJpy > 0 ? (usValueJpy / totalValueJpy) * 100 : 0,
      gainersCount,
      losersCount,
      flatCount,
    },
  };
}

function hasFraction(value: number): boolean {
  return Math.abs(value - Math.round(value)) > 0.001;
}

export function formatJpy(value: number, options?: { signed?: boolean; exact?: boolean }): string {
  const abs = Math.abs(value);
  const sign = options?.signed ? (value > 0 ? '+' : value < 0 ? '−' : '') : value < 0 ? '−' : '';
  const showDecimals = options?.exact && hasFraction(abs);
  const formatted = new Intl.NumberFormat('ja-JP', {
    minimumFractionDigits: showDecimals ? 1 : 0,
    maximumFractionDigits: showDecimals ? 1 : 0,
  }).format(showDecimals ? abs : Math.round(abs));
  return `${sign}¥${formatted}`;
}

export function formatUsd(value: number, options?: { signed?: boolean }): string {
  const abs = Math.abs(value);
  const sign = options?.signed ? (value > 0 ? '+' : value < 0 ? '−' : '') : value < 0 ? '−' : '';
  const formatted = new Intl.NumberFormat('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(abs);
  return `${sign}$${formatted}`;
}

export function formatCurrency(
  value: number,
  currency: Currency,
  options?: { signed?: boolean; exactJpy?: boolean },
): string {
  if (currency === 'USD') {
    return formatUsd(value, { signed: options?.signed });
  }
  return formatJpy(value, { signed: options?.signed, exact: options?.exactJpy });
}

export function formatPriceDelta(value: number, currency?: Currency): string {
  const abs = Math.abs(value);
  const sign = value > 0 ? '+' : value < 0 ? '−' : '';
  const decimals = currency === 'JPY' ? 2 : 2;
  const formatted = new Intl.NumberFormat('en-US', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  }).format(abs);
  return `${sign}${formatted}`;
}

export function formatPercent(value: number, options?: { signed?: boolean; decimals?: number }): string {
  const abs = Math.abs(value);
  const sign = options?.signed ? (value > 0 ? '+' : value < 0 ? '−' : '') : value < 0 ? '−' : '';
  const decimals = options?.decimals ?? 2;
  return `${sign}${abs.toFixed(decimals)}%`;
}

export function formatQuantity(value: number): string {
  const decimals = hasFraction(value) ? 4 : 0;
  return new Intl.NumberFormat('ja-JP', {
    minimumFractionDigits: 0,
    maximumFractionDigits: decimals,
  }).format(value);
}

export function formatWatchlistPrice(item: WatchlistItem): string {
  const decimals = item.decimals ?? (item.unit === 'JPY' ? (hasFraction(item.price) ? 2 : 0) : 2);
  const formatted = new Intl.NumberFormat('en-US', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  }).format(item.price);

  if (item.unit === 'JPY') return `¥${formatted}`;
  if (item.unit === 'USD') return `$${formatted}`;
  return formatted;
}

export function formatWatchlistChange(item: WatchlistItem): string {
  const abs = Math.abs(item.change);
  const sign = item.change > 0 ? '+' : item.change < 0 ? '−' : '';
  const formatted = new Intl.NumberFormat('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(abs);
  return `${sign}${formatted}`;
}

export function maskValue(formatted: string, masked: boolean, placeholder = '••••••••'): string {
  return masked ? placeholder : formatted;
}

export function getTokyoMarketSession(now: Date = new Date()): {
  labelJa: string;
  labelEn: string;
  isOpen: boolean;
} {
  try {
    const parts = new Intl.DateTimeFormat('en-US', {
      timeZone: 'Asia/Tokyo',
      weekday: 'short',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    }).formatToParts(now);

    const weekday = parts.find((p) => p.type === 'weekday')?.value ?? '';
    const hour = Number(parts.find((p) => p.type === 'hour')?.value ?? '0');
    const minute = Number(parts.find((p) => p.type === 'minute')?.value ?? '0');

    if (weekday === 'Sat' || weekday === 'Sun') {
      return { labelJa: '東証 休場', labelEn: 'Market Closed', isOpen: false };
    }

    const totalMinutes = hour * 60 + minute;
    if (totalMinutes >= 9 * 60 && totalMinutes < 11 * 60 + 30) {
      return { labelJa: '東証 前場', labelEn: 'Morning Session', isOpen: true };
    }
    if (totalMinutes >= 11 * 60 + 30 && totalMinutes < 12 * 60 + 30) {
      return { labelJa: '東証 昼休み', labelEn: 'Midday Break', isOpen: false };
    }
    if (totalMinutes >= 12 * 60 + 30 && totalMinutes <= 15 * 60 + 30) {
      return { labelJa: '東証 後場', labelEn: 'Afternoon Session', isOpen: true };
    }
    return { labelJa: '東証 取引終了', labelEn: 'After Hours', isOpen: false };
  } catch {
    return { labelJa: '東証 後場', labelEn: 'Afternoon Session', isOpen: true };
  }
}

export function formatJstClock(now: Date = new Date(), includeSeconds = true): string {
  return new Intl.DateTimeFormat('ja-JP', {
    timeZone: 'Asia/Tokyo',
    hour: '2-digit',
    minute: '2-digit',
    ...(includeSeconds ? { second: '2-digit' } : {}),
    hour12: false,
  }).format(now);
}

export function isSafeHttpsUrl(raw: string | undefined): boolean {
  if (!raw || !raw.trim()) return false;
  try {
    const parsed = new URL(raw.trim());
    return parsed.protocol === 'https:' && !parsed.username && !parsed.password;
  } catch {
    return false;
  }
}

export function extractDomainLabel(raw: string | undefined): string {
  if (!raw) return '';
  try {
    return new URL(raw).hostname.replace(/^www\./, '');
  } catch {
    return '';
  }
}
