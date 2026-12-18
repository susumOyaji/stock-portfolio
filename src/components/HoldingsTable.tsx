import { Fragment, useMemo, useState } from 'react';
import {
  ArrowDown,
  ArrowDownRight,
  ArrowUp,
  ArrowUpDown,
  ArrowUpRight,
  ChevronRight,
  ExternalLink,
  Minus,
  Pencil,
  Plus,
  Search,
  Trash2,
} from 'lucide-react';
import type {
  DisplayCurrency,
  Holding,
  HoldingMetrics,
  SortDirection,
  SortKey,
} from '../types/portfolio.ts';
import {
  extractDomainLabel,
  formatCurrency,
  formatJpy,
  formatPercent,
  formatPriceDelta,
  formatQuantity,
  isSafeHttpsUrl,
  maskValue,
} from '../utils/format.ts';

type MarketFilter = 'ALL' | 'JP' | 'US';

interface HoldingsTableProps {
  metrics: HoldingMetrics[];
  usdJpy: number;
  masked: boolean;
  displayCurrency: DisplayCurrency;
  onDisplayCurrencyChange: (mode: DisplayCurrency) => void;
  highlightedId: string | null;
  expandedId: string | null;
  onToggleExpand: (id: string) => void;
  onEdit: (holding: Holding) => void;
  onDelete: (holding: Holding) => void;
  onAdd: () => void;
  isRefreshing: boolean;
}

const MARKET_FILTERS: ReadonlyArray<{ id: MarketFilter; label: string }> = [
  { id: 'ALL', label: 'すべて' },
  { id: 'JP', label: '日本株' },
  { id: 'US', label: '米国株' },
];

export function HoldingsTable({
  metrics,
  usdJpy,
  masked,
  displayCurrency,
  onDisplayCurrencyChange,
  highlightedId,
  expandedId,
  onToggleExpand,
  onEdit,
  onDelete,
  onAdd,
  isRefreshing,
}: HoldingsTableProps) {
  const [query, setQuery] = useState('');
  const [marketFilter, setMarketFilter] = useState<MarketFilter>('ALL');
  const [sortKey, setSortKey] = useState<SortKey | null>(null);
  const [sortDir, setSortDir] = useState<SortDirection>('desc');

  const handleSort = (key: SortKey) => {
    if (sortKey === key) {
      setSortDir((prev) => (prev === 'desc' ? 'asc' : 'desc'));
    } else {
      setSortKey(key);
      setSortDir(key === 'name' ? 'asc' : 'desc');
    }
  };

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    const list = metrics.filter((item) => {
      if (marketFilter === 'JP' && item.holding.currency !== 'JPY') return false;
      if (marketFilter === 'US' && item.holding.currency !== 'USD') return false;
      if (!q) return true;
      return (
        item.holding.name.toLowerCase().includes(q) ||
        item.holding.symbol.toLowerCase().includes(q) ||
        item.holding.exchange.toLowerCase().includes(q)
      );
    });

    if (!sortKey) return list;

    return [...list].sort((a, b) => {
      let diff = 0;
      switch (sortKey) {
        case 'name':
          diff = a.holding.name.localeCompare(b.holding.name, 'ja');
          break;
        case 'quantity':
          diff = a.holding.quantity - b.holding.quantity;
          break;
        case 'avgCost':
          diff = a.costJpy / Math.max(a.holding.quantity, 1e-9) - b.costJpy / Math.max(b.holding.quantity, 1e-9);
          break;
        case 'currentPrice':
          diff =
            a.valueJpy / Math.max(a.holding.quantity, 1e-9) -
            b.valueJpy / Math.max(b.holding.quantity, 1e-9);
          break;
        case 'dayChangePercent':
          diff = a.dayChangePercent - b.dayChangePercent;
          break;
        case 'valueJpy':
          diff = a.valueJpy - b.valueJpy;
          break;
        case 'pnlJpy':
          diff = a.pnlJpy - b.pnlJpy;
          break;
        case 'pnlPercent':
          diff = a.pnlPercent - b.pnlPercent;
          break;
      }
      return sortDir === 'asc' ? diff : -diff;
    });
  }, [metrics, query, marketFilter, sortKey, sortDir]);

  const footerTotals = useMemo(() => {
    let costJpy = 0;
    let valueJpy = 0;
    let dayPnlJpy = 0;
    for (const item of filtered) {
      costJpy += item.costJpy;
      valueJpy += item.valueJpy;
      dayPnlJpy += item.dayPnlJpy;
    }
    const pnlJpy = valueJpy - costJpy;
    const pnlPercent = costJpy > 0 ? (pnlJpy / costJpy) * 100 : 0;
    const prevValue = valueJpy - dayPnlJpy;
    const dayPercent = prevValue > 0 ? (dayPnlJpy / prevValue) * 100 : 0;
    return { costJpy, valueJpy, pnlJpy, pnlPercent, dayPnlJpy, dayPercent };
  }, [filtered]);

  const renderSortIcon = (key: SortKey) => {
    if (sortKey !== key) {
      return <ArrowUpDown className="h-3 w-3 opacity-45" aria-hidden="true" />;
    }
    return sortDir === 'asc' ? (
      <ArrowUp className="h-3 w-3 text-[#60A5FA]" aria-hidden="true" />
    ) : (
      <ArrowDown className="h-3 w-3 text-[#60A5FA]" aria-hidden="true" />
    );
  };

  const hasActiveFilter = query.trim().length > 0 || marketFilter !== 'ALL';

  return (
    <section aria-label="保有銘柄一覧" className="space-y-3">
      {/* Toolbar */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-baseline gap-2.5">
          <h2 className="text-[16px] font-semibold tracking-[-0.01em] text-[#F3F5F8]">
            保有銘柄
          </h2>
          <span className="text-[12.5px] text-[#838D9F] tabular-nums">
            {filtered.length === metrics.length
              ? `${metrics.length}件`
              : `${filtered.length} / ${metrics.length}件`}
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="relative flex-1 sm:flex-initial sm:w-56">
            <Search
              className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#838D9F]"
              aria-hidden="true"
            />
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="銘柄名・コードで検索"
              aria-label="銘柄名またはコードで検索"
              className="app-input h-9 w-full rounded-lg pl-9 pr-3 text-[13px]"
            />
          </div>

          <div
            role="group"
            aria-label="市場フィルター"
            className="inline-flex h-9 items-center rounded-lg border border-white/[0.08] bg-[#10131A] p-0.5"
          >
            {MARKET_FILTERS.map((f) => {
              const active = marketFilter === f.id;
              return (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => setMarketFilter(f.id)}
                  className={`h-full rounded-md px-2.5 text-[12px] font-medium transition-colors whitespace-nowrap shrink-0 ${
                    active
                      ? 'bg-white/[0.11] text-[#F3F5F8]'
                      : 'text-[#9AA3B2] hover:text-[#F3F5F8]'
                  }`}
                >
                  {f.label}
                </button>
              );
            })}
          </div>

          <div
            role="group"
            aria-label="表示通貨切替"
            className="inline-flex h-9 items-center rounded-lg border border-white/[0.08] bg-[#10131A] p-0.5"
          >
            <button
              type="button"
              onClick={() => onDisplayCurrencyChange('native')}
              className={`h-full rounded-md px-2.5 text-[12px] font-medium transition-colors whitespace-nowrap shrink-0 ${
                displayCurrency === 'native'
                  ? 'bg-white/[0.11] text-[#F3F5F8]'
                  : 'text-[#9AA3B2] hover:text-[#F3F5F8]'
              }`}
            >
              元通貨
            </button>
            <button
              type="button"
              onClick={() => onDisplayCurrencyChange('jpy')}
              className={`h-full rounded-md px-2.5 text-[12px] font-medium transition-colors whitespace-nowrap shrink-0 ${
                displayCurrency === 'jpy'
                  ? 'bg-white/[0.11] text-[#F3F5F8]'
                  : 'text-[#9AA3B2] hover:text-[#F3F5F8]'
              }`}
            >
              円換算
            </button>
          </div>
        </div>
      </div>

      {/* Empty States */}
      {metrics.length === 0 ? (
        <div className="app-surface rounded-xl px-6 py-14 text-center">
          <p className="text-[15px] font-medium text-[#F3F5F8]">
            保有銘柄がまだ登録されていません
          </p>
          <p className="mt-1.5 text-[13px] text-[#9AA3B2]">
            日本株・米国株を追加すると、総評価額や損益、資産配分が自動で計算されます。
          </p>
          <button
            type="button"
            onClick={onAdd}
            className="mt-5 inline-flex h-10 items-center gap-1.5 rounded-lg bg-[#F3F5F8] px-4 text-[13px] font-semibold text-[#090B0F] hover:bg-white transition-colors"
          >
            <Plus className="h-4 w-4" aria-hidden="true" />
            <span>最初の銘柄を追加</span>
          </button>
        </div>
      ) : filtered.length === 0 ? (
        <div className="app-surface rounded-xl px-6 py-12 text-center">
          <p className="text-[14px] font-medium text-[#F3F5F8]">
            条件に一致する銘柄がありません
          </p>
          {hasActiveFilter && (
            <button
              type="button"
              onClick={() => {
                setQuery('');
                setMarketFilter('ALL');
              }}
              className="mt-4 inline-flex h-9 items-center rounded-lg border border-white/[0.12] px-3.5 text-[12.5px] font-medium text-[#F3F5F8] hover:bg-white/[0.06] transition-colors"
            >
              フィルターをリセット
            </button>
          )}
        </div>
      ) : (
        <>
          {/* Desktop Table */}
          <div className="app-surface hidden md:block overflow-hidden rounded-xl">
            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-left">
                <thead>
                  <tr className="border-b border-white/[0.08] bg-white/[0.015] text-[12px] font-medium text-[#8B95A7]">
                    <th className="py-3 pl-5 pr-3">
                      <button
                        type="button"
                        onClick={() => handleSort('name')}
                        className="inline-flex items-center gap-1 hover:text-[#F3F5F8] transition-colors whitespace-nowrap"
                      >
                        <span>銘柄</span>
                        {renderSortIcon('name')}
                      </button>
                    </th>
                    <th className="px-3 py-3 text-right">
                      <button
                        type="button"
                        onClick={() => handleSort('quantity')}
                        className="inline-flex items-center justify-end gap-1 hover:text-[#F3F5F8] transition-colors whitespace-nowrap"
                      >
                        <span>保有数</span>
                        {renderSortIcon('quantity')}
                      </button>
                    </th>
                    <th className="px-3 py-3 text-right">
                      <button
                        type="button"
                        onClick={() => handleSort('avgCost')}
                        className="inline-flex items-center justify-end gap-1 hover:text-[#F3F5F8] transition-colors whitespace-nowrap"
                      >
                        <span>取得単価</span>
                        {renderSortIcon('avgCost')}
                      </button>
                    </th>
                    <th className="px-3 py-3 text-right">
                      <button
                        type="button"
                        onClick={() => handleSort('currentPrice')}
                        className="inline-flex items-center justify-end gap-1 hover:text-[#F3F5F8] transition-colors whitespace-nowrap"
                      >
                        <span>現在価格</span>
                        {renderSortIcon('currentPrice')}
                      </button>
                    </th>
                    <th className="px-3 py-3 text-right">
                      <button
                        type="button"
                        onClick={() => handleSort('dayChangePercent')}
                        className="inline-flex items-center justify-end gap-1 hover:text-[#F3F5F8] transition-colors whitespace-nowrap"
                      >
                        <span>前日比</span>
                        {renderSortIcon('dayChangePercent')}
                      </button>
                    </th>
                    <th className="px-3 py-3 text-right">
                      <button
                        type="button"
                        onClick={() => handleSort('valueJpy')}
                        className="inline-flex items-center justify-end gap-1 hover:text-[#F3F5F8] transition-colors whitespace-nowrap"
                      >
                        <span>評価額</span>
                        {renderSortIcon('valueJpy')}
                      </button>
                    </th>
                    <th className="px-3 py-3 text-right">
                      <button
                        type="button"
                        onClick={() => handleSort('pnlJpy')}
                        className="inline-flex items-center justify-end gap-1 hover:text-[#F3F5F8] transition-colors whitespace-nowrap"
                      >
                        <span>損益 (%)</span>
                        {renderSortIcon('pnlJpy')}
                      </button>
                    </th>
                    <th className="py-3 pl-3 pr-5 text-right whitespace-nowrap">操作</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/[0.06]">
                  {filtered.map((item) => {
                    const { holding } = item;
                    const isUsd = holding.currency === 'USD';
                    const convertToJpy = displayCurrency === 'jpy' && isUsd;
                    const isExpanded = expandedId === holding.id;
                    const isHighlighted = highlightedId === holding.id;

                    const dayUp = holding.dayChange > 0;
                    const dayDown = holding.dayChange < 0;
                    const dayColor = dayUp
                      ? 'text-[#34D399]'
                      : dayDown
                        ? 'text-[#FB7185]'
                        : 'text-[#9AA3B2]';
                    const DayIcon = dayUp ? ArrowUpRight : dayDown ? ArrowDownRight : Minus;

                    const pnlUp = item.pnlNative > 0.0001;
                    const pnlDown = item.pnlNative < -0.0001;
                    const pnlColor = pnlUp
                      ? 'text-[#34D399]'
                      : pnlDown
                        ? 'text-[#FB7185]'
                        : 'text-[#9AA3B2]';
                    const PnlIcon = pnlUp ? ArrowUpRight : pnlDown ? ArrowDownRight : Minus;

                    const displayAvgCost = convertToJpy
                      ? formatJpy(holding.avgCost * usdJpy)
                      : formatCurrency(holding.avgCost, holding.currency, { exactJpy: true });

                    const displayPrice = convertToJpy
                      ? formatJpy(holding.currentPrice * usdJpy)
                      : formatCurrency(holding.currentPrice, holding.currency, { exactJpy: true });

                    const displayValue = convertToJpy
                      ? formatJpy(item.valueJpy)
                      : formatCurrency(item.valueNative, holding.currency);

                    const displayPnl = convertToJpy
                      ? formatJpy(item.pnlJpy, { signed: true })
                      : formatCurrency(item.pnlNative, holding.currency, { signed: true });

                    const hasSafeUrl = isSafeHttpsUrl(holding.sourceUrl);

                    return (
                      <Fragment key={holding.id}>
                        <tr
                          id={`holding-row-${holding.id}`}
                          onClick={() => onToggleExpand(holding.id)}
                          className={`group cursor-pointer transition-colors duration-150 ${
                            isHighlighted || isExpanded
                              ? 'bg-white/[0.045]'
                              : 'hover:bg-white/[0.025]'
                          }`}
                        >
                          <td className="py-3.5 pl-5 pr-3">
                            <div className="flex items-center gap-2.5 min-w-0">
                              <ChevronRight
                                className={`h-3.5 w-3.5 shrink-0 text-[#6B7485] transition-transform duration-150 group-hover:text-[#C5CCD8] ${
                                  isExpanded ? 'rotate-90 text-[#F3F5F8]' : ''
                                }`}
                                aria-hidden="true"
                              />
                              <div className="min-w-0">
                                <p className="truncate text-[14px] font-medium text-[#F3F5F8]">
                                  {holding.name}
                                </p>
                                <p className="mt-0.5 text-[11.5px] text-[#838D9F] truncate">
                                  <span className="font-mono">{holding.symbol}</span>
                                  <span aria-hidden="true" className="mx-1.5 text-[#525B6B]">
                                    ·
                                  </span>
                                  <span>{holding.exchange}</span>
                                </p>
                              </div>
                            </div>
                          </td>

                          <td className="px-3 py-3.5 text-right font-mono text-[13.5px] text-[#D7DCE5] tabular-nums whitespace-nowrap">
                            {maskValue(formatQuantity(holding.quantity), masked, '•••')}
                          </td>

                          <td className="px-3 py-3.5 text-right font-mono text-[13.5px] text-[#C5CCD8] tabular-nums whitespace-nowrap">
                            {maskValue(displayAvgCost, masked, '••••')}
                            {convertToJpy && (
                              <span className="block text-[11px] text-[#838D9F]">
                                {formatCurrency(holding.avgCost, 'USD')}
                              </span>
                            )}
                          </td>

                          <td
                            className={`px-3 py-3.5 text-right font-mono tabular-nums whitespace-nowrap transition-opacity duration-150 ${
                              isRefreshing ? 'opacity-60' : 'opacity-100'
                            }`}
                          >
                            <span className="block text-[14px] font-semibold text-[#FACC15]">
                              {displayPrice}
                            </span>
                            <span className="block text-[11px] text-[#838D9F]">
                              {convertToJpy
                                ? `${formatCurrency(holding.currentPrice, 'USD')} · ${holding.updatedAt}`
                                : holding.updatedAt}
                              {holding.delayMinutes === 0
                                ? ' · RT'
                                : typeof holding.delayMinutes === 'number' && holding.delayMinutes > 0
                                  ? ` · ${holding.delayMinutes}分遅れ`
                                  : ''}
                            </span>
                          </td>

                          <td
                            className={`px-3 py-3.5 text-right font-mono tabular-nums whitespace-nowrap transition-opacity duration-150 ${
                              isRefreshing ? 'opacity-60' : 'opacity-100'
                            }`}
                          >
                            <span
                              className={`inline-flex items-center justify-end gap-0.5 text-[13px] font-medium ${dayColor}`}
                            >
                              <DayIcon className="h-3 w-3 shrink-0" aria-hidden="true" />
                              <span>{formatPriceDelta(holding.dayChange, holding.currency)}</span>
                            </span>
                            <span className={`block text-[11px] opacity-90 ${dayColor}`}>
                              {formatPercent(item.dayChangePercent, { signed: true })}
                            </span>
                          </td>

                          <td className="px-3 py-3.5 text-right font-mono tabular-nums whitespace-nowrap">
                            <span className="block text-[14px] font-medium text-[#F3F5F8]">
                              {maskValue(displayValue, masked, '••••••')}
                            </span>
                            <span className="block text-[11px] text-[#838D9F]">
                              {isUsd && !convertToJpy
                                ? `${maskValue(formatJpy(item.valueJpy), masked, '•••')} · ${item.weightPercent.toFixed(1)}%`
                                : `${item.weightPercent.toFixed(1)}%`}
                            </span>
                          </td>

                          <td className="px-3 py-3.5 text-right font-mono tabular-nums whitespace-nowrap">
                            <span
                              className={`inline-flex items-center justify-end gap-0.5 text-[13.5px] font-semibold ${pnlColor}`}
                            >
                              <PnlIcon className="h-3 w-3 shrink-0" aria-hidden="true" />
                              <span>{maskValue(displayPnl, masked, '•••••')}</span>
                            </span>
                            <span className={`block text-[11px] opacity-90 ${pnlColor}`}>
                              {formatPercent(item.pnlPercent, { signed: true })}
                            </span>
                          </td>

                          <td
                            className="py-3.5 pl-3 pr-5 text-right whitespace-nowrap"
                            onClick={(e) => e.stopPropagation()}
                          >
                            <div className="inline-flex items-center justify-end gap-1">
                              <button
                                type="button"
                                onClick={() => onEdit(holding)}
                                aria-label={`${holding.name}を編集`}
                                className="flex h-9 w-9 items-center justify-center rounded-lg text-[#8B95A7] transition-colors duration-150 hover:bg-white/[0.08] hover:text-[#F3F5F8] focus-visible:outline-2 focus-visible:outline-[#60A5FA]"
                              >
                                <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                              </button>
                              <button
                                type="button"
                                onClick={() => onDelete(holding)}
                                aria-label={`${holding.name}を削除`}
                                className="flex h-9 w-9 items-center justify-center rounded-lg text-[#8B95A7] transition-colors duration-150 hover:bg-[#FB7185]/12 hover:text-[#FB7185] focus-visible:outline-2 focus-visible:outline-[#60A5FA]"
                              >
                                <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                              </button>
                            </div>
                          </td>
                        </tr>

                        {isExpanded && (
                          <tr className="bg-[#0B0E14]">
                            <td colSpan={8} className="px-11 py-3.5">
                              <div className="flex flex-wrap items-center justify-between gap-x-8 gap-y-3 text-[12.5px]">
                                <div className="flex flex-wrap items-center gap-x-7 gap-y-2">
                                  <div>
                                    <span className="block text-[11px] text-[#838D9F]">取得総額</span>
                                    <span className="font-mono text-[#D7DCE5] tabular-nums">
                                      {maskValue(
                                        formatCurrency(item.costNative, holding.currency),
                                        masked,
                                        '••••••',
                                      )}
                                      {isUsd && (
                                        <span className="ml-1.5 text-[11px] text-[#838D9F]">
                                          ({maskValue(formatJpy(item.costJpy), masked, '•••')})
                                        </span>
                                      )}
                                    </span>
                                  </div>

                                  <div>
                                    <span className="block text-[11px] text-[#838D9F]">当日損益</span>
                                    <span
                                      className={`font-mono tabular-nums ${
                                        item.dayPnlJpy > 0
                                          ? 'text-[#34D399]'
                                          : item.dayPnlJpy < 0
                                            ? 'text-[#FB7185]'
                                            : 'text-[#9AA3B2]'
                                      }`}
                                    >
                                      {maskValue(
                                        formatJpy(item.dayPnlJpy, { signed: true }),
                                        masked,
                                        '••••',
                                      )}
                                    </span>
                                  </div>

                                  <div>
                                    <span className="block text-[11px] text-[#838D9F]">ポートフォリオ比率</span>
                                    <span className="font-mono text-[#D7DCE5] tabular-nums">
                                      {item.weightPercent.toFixed(2)}%
                                    </span>
                                  </div>

                                  {item.recoveryPercent !== null && (
                                    <div>
                                      <span className="block text-[11px] text-[#838D9F]">
                                        損益分岐までの必要上昇率
                                      </span>
                                      <span className="font-mono text-[#C5CCD8] tabular-nums">
                                        +{item.recoveryPercent.toFixed(2)}%
                                      </span>
                                    </div>
                                  )}

                                  {holding.quoteSource && (
                                    <div>
                                      <span className="block text-[11px] text-[#838D9F]">取得元</span>
                                      <span className="text-[#C5CCD8]">
                                        {holding.quoteSource}
                                        {holding.delayMinutes === 0
                                          ? '（リアルタイム）'
                                          : typeof holding.delayMinutes === 'number' &&
                                              holding.delayMinutes > 0
                                            ? `（${holding.delayMinutes}分遅延）`
                                            : ''}
                                      </span>
                                    </div>
                                  )}

                                  {hasSafeUrl && holding.sourceUrl && (
                                    <div>
                                      <span className="block text-[11px] text-[#838D9F]">取得元URL</span>
                                      <a
                                        href={holding.sourceUrl}
                                        target="_blank"
                                        rel="noopener noreferrer"
                                        onClick={(e) => e.stopPropagation()}
                                        className="inline-flex items-center gap-1 text-[#60A5FA] hover:underline"
                                      >
                                        <span>{extractDomainLabel(holding.sourceUrl)}</span>
                                        <ExternalLink className="h-3 w-3" aria-hidden="true" />
                                      </a>
                                    </div>
                                  )}
                                </div>

                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    onEdit(holding);
                                  }}
                                  className="text-[12px] font-medium text-[#C5CCD8] hover:text-[#F3F5F8] underline underline-offset-4 decoration-white/25 hover:decoration-white/70 transition-colors"
                                >
                                  保有条件を編集
                                </button>
                              </div>
                            </td>
                          </tr>
                        )}
                      </Fragment>
                    );
                  })}
                </tbody>

                <tfoot>
                  <tr className="border-t border-white/[0.1] bg-white/[0.02] text-[13px]">
                    <td colSpan={4} className="py-3 pl-5 pr-3 text-[#9AA3B2]">
                      合計（{filtered.length}銘柄 · 円換算）
                      <span className="ml-3 font-mono text-[12px] text-[#838D9F] tabular-nums">
                        取得総額 {maskValue(formatJpy(footerTotals.costJpy), masked, '¥•••')}
                      </span>
                    </td>
                    <td className="px-3 py-3 text-right font-mono tabular-nums whitespace-nowrap">
                      <span
                        className={`font-medium ${
                          footerTotals.dayPnlJpy > 0.5
                            ? 'text-[#34D399]'
                            : footerTotals.dayPnlJpy < -0.5
                              ? 'text-[#FB7185]'
                              : 'text-[#9AA3B2]'
                        }`}
                      >
                        {maskValue(
                          formatJpy(footerTotals.dayPnlJpy, { signed: true }),
                          masked,
                          '••••',
                        )}
                      </span>
                    </td>
                    <td className="px-3 py-3 text-right font-mono font-semibold text-[#F3F5F8] tabular-nums whitespace-nowrap">
                      {maskValue(formatJpy(footerTotals.valueJpy), masked, '¥•••,•••')}
                    </td>
                    <td className="px-3 py-3 text-right font-mono font-semibold tabular-nums whitespace-nowrap">
                      <span
                        className={
                          footerTotals.pnlJpy > 0.5
                            ? 'text-[#34D399]'
                            : footerTotals.pnlJpy < -0.5
                              ? 'text-[#FB7185]'
                              : 'text-[#9AA3B2]'
                        }
                      >
                        {maskValue(
                          formatJpy(footerTotals.pnlJpy, { signed: true }),
                          masked,
                          '¥•••',
                        )}
                        <span className="ml-1.5 text-[11.5px] font-medium opacity-90">
                          ({formatPercent(footerTotals.pnlPercent, { signed: true })})
                        </span>
                      </span>
                    </td>
                    <td className="py-3 pl-3 pr-5" />
                  </tr>
                </tfoot>
              </table>
            </div>
          </div>

          {/* Mobile Hairline Stacked List */}
          <div className="app-surface md:hidden overflow-hidden rounded-xl divide-y divide-white/[0.07]">
            {filtered.map((item) => {
              const { holding } = item;
              const isUsd = holding.currency === 'USD';
              const convertToJpy = displayCurrency === 'jpy' && isUsd;
              const dayColor =
                holding.dayChange > 0
                  ? 'text-[#34D399]'
                  : holding.dayChange < 0
                    ? 'text-[#FB7185]'
                    : 'text-[#9AA3B2]';
              const pnlColor =
                item.pnlNative > 0
                  ? 'text-[#34D399]'
                  : item.pnlNative < 0
                    ? 'text-[#FB7185]'
                    : 'text-[#9AA3B2]';

              return (
                <div key={holding.id} className="p-4 space-y-3">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="text-[14px] font-medium text-[#F3F5F8] truncate">
                        {holding.name}
                      </p>
                      <p className="mt-0.5 text-[12px] text-[#838D9F]">
                        <span className="font-mono">{holding.symbol}</span>
                        <span className="mx-1.5">·</span>
                        <span>{holding.exchange}</span>
                        <span className="mx-1.5">·</span>
                        <span className="font-mono tabular-nums">
                          {maskValue(`${formatQuantity(holding.quantity)}株`, masked, '••株')}
                        </span>
                      </p>
                    </div>
                    <div className="text-right font-mono tabular-nums shrink-0">
                      <p className="text-[14px] font-semibold text-[#F3F5F8]">
                        {maskValue(
                          convertToJpy
                            ? formatJpy(item.valueJpy)
                            : formatCurrency(item.valueNative, holding.currency),
                          masked,
                          '••••',
                        )}
                      </p>
                      <p className={`text-[12px] font-medium ${pnlColor}`}>
                        {maskValue(
                          convertToJpy
                            ? formatJpy(item.pnlJpy, { signed: true })
                            : formatCurrency(item.pnlNative, holding.currency, { signed: true }),
                          masked,
                          '•••',
                        )}{' '}
                        ({formatPercent(item.pnlPercent, { signed: true })})
                      </p>
                    </div>
                  </div>

                  <div className="flex items-center justify-between gap-2 text-[12px] font-mono tabular-nums">
                    <div className="flex items-center gap-3 text-[#9AA3B2]">
                      <span>
                        取得{' '}
                        {maskValue(
                          formatCurrency(holding.avgCost, holding.currency, { exactJpy: true }),
                          masked,
                          '•••',
                        )}
                      </span>
                      <span>
                        現在{' '}
                        <strong className="font-semibold text-[#FACC15]">
                          {formatCurrency(holding.currentPrice, holding.currency, {
                            exactJpy: true,
                          })}
                        </strong>
                      </span>
                      <span className={dayColor}>
                        {formatPercent(item.dayChangePercent, { signed: true })}
                      </span>
                    </div>

                    <div className="flex items-center gap-1 -mr-1.5">
                      <button
                        type="button"
                        onClick={() => onEdit(holding)}
                        aria-label={`${holding.name}を編集`}
                        className="flex h-10 w-10 items-center justify-center rounded-lg text-[#9AA3B2] hover:bg-white/[0.08] hover:text-[#F3F5F8]"
                      >
                        <Pencil className="h-4 w-4" aria-hidden="true" />
                      </button>
                      <button
                        type="button"
                        onClick={() => onDelete(holding)}
                        aria-label={`${holding.name}を削除`}
                        className="flex h-10 w-10 items-center justify-center rounded-lg text-[#9AA3B2] hover:bg-[#FB7185]/12 hover:text-[#FB7185]"
                      >
                        <Trash2 className="h-4 w-4" aria-hidden="true" />
                      </button>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </>
      )}
    </section>
  );
}
