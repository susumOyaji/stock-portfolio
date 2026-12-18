import { useState } from 'react';
import { ArrowDownRight, ArrowUpRight, Minus } from 'lucide-react';
import { ALLOCATION_COLORS } from '../data/initialData.ts';
import type { HoldingMetrics, PortfolioSummary } from '../types/portfolio.ts';
import { formatJpy, formatPercent, maskValue } from '../utils/format.ts';

interface HeroSummaryProps {
  summary: PortfolioSummary;
  metrics: HoldingMetrics[];
  masked: boolean;
  highlightedId: string | null;
  onHighlightHolding: (id: string | null) => void;
  onSelectHolding: (id: string) => void;
  isRefreshing: boolean;
}

export function HeroSummary({
  summary,
  metrics,
  masked,
  highlightedId,
  onHighlightHolding,
  onSelectHolding,
  isRefreshing,
}: HeroSummaryProps) {
  const [hoveredId, setHoveredId] = useState<string | null>(null);

  const sortedByWeight = [...metrics].sort((a, b) => b.valueJpy - a.valueJpy);
  const activeId = hoveredId ?? highlightedId;
  const activeMetric = activeId
    ? sortedByWeight.find((m) => m.holding.id === activeId) ?? null
    : null;

  const dayUp = summary.totalDayPnlJpy > 0.5;
  const dayDown = summary.totalDayPnlJpy < -0.5;
  const dayColor = dayUp ? 'text-[#34D399]' : dayDown ? 'text-[#FB7185]' : 'text-[#9AA3B2]';
  const DayIcon = dayUp ? ArrowUpRight : dayDown ? ArrowDownRight : Minus;

  const pnlUp = summary.totalPnlJpy > 0.5;
  const pnlDown = summary.totalPnlJpy < -0.5;
  const pnlColor = pnlUp ? 'text-[#34D399]' : pnlDown ? 'text-[#FB7185]' : 'text-[#F3F5F8]';
  const PnlIcon = pnlUp ? ArrowUpRight : pnlDown ? ArrowDownRight : Minus;

  const topThree = sortedByWeight.slice(0, 3);
  const restItems = sortedByWeight.slice(3);
  const restWeight = restItems.reduce((acc, item) => acc + item.weightPercent, 0);

  return (
    <section aria-label="ポートフォリオサマリー">
      <div className="app-surface rounded-xl grid grid-cols-1 lg:grid-cols-12 divide-y lg:divide-y-0 lg:divide-x divide-white/[0.07]">
        {/* Dominant focal anchor: Total Valuation */}
        <div className="lg:col-span-5 flex flex-col justify-between p-6 sm:p-7">
          <div className="flex items-center gap-2 text-[13px] text-[#9AA3B2]">
            <h1 className="font-medium text-[#C5CCD8]">総評価額</h1>
            <span aria-hidden="true" className="text-[#596273]">
              ·
            </span>
            <span className="tabular-nums">{metrics.length}銘柄</span>
            <span aria-hidden="true" className="text-[#596273]">
              ·
            </span>
            <span>円換算</span>
          </div>

          <p
            className={`mt-2.5 text-[40px] sm:text-[48px] font-semibold leading-[1.06] tracking-[-0.03em] text-[#F3F5F8] tabular-nums transition-opacity duration-150 ${
              isRefreshing ? 'opacity-60' : 'opacity-100'
            }`}
          >
            {maskValue(formatJpy(summary.totalValueJpy), masked, '¥•••,•••')}
          </p>

          <div className="mt-4 flex flex-wrap items-center gap-x-4 gap-y-1 text-[13px]">
            <span className="inline-flex items-center gap-1.5">
              <span className="text-[#838D9F]">前日比</span>
              <span
                className={`inline-flex items-center gap-0.5 font-mono font-medium tabular-nums ${dayColor}`}
              >
                <DayIcon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span>
                  {maskValue(
                    formatJpy(summary.totalDayPnlJpy, { signed: true }),
                    masked,
                    '••••',
                  )}
                </span>
                <span className="ml-0.5">
                  ({formatPercent(summary.totalDayPnlPercent, { signed: true })})
                </span>
              </span>
            </span>

            <span className="text-[#596273]" aria-hidden="true">
              ·
            </span>

            <span className="inline-flex items-center gap-1.5 text-[#9AA3B2]">
              <span className="text-[#838D9F]">取得総額</span>
              <span className="font-mono tabular-nums text-[#C5CCD8]">
                {maskValue(formatJpy(summary.totalCostJpy), masked, '¥•••,•••')}
              </span>
            </span>
          </div>
        </div>

        {/* Secondary KPI: Total Unrealized P&L */}
        <div className="lg:col-span-3 flex flex-col justify-between p-5 sm:p-6 xl:p-7">
          <p className="text-[13px] font-medium text-[#C5CCD8]">合計損益</p>

          <p
            className={`mt-2.5 text-[28px] lg:text-[24px] xl:text-[32px] font-semibold leading-[1.1] tracking-[-0.025em] tabular-nums whitespace-nowrap transition-opacity duration-150 ${pnlColor} ${
              isRefreshing ? 'opacity-60' : 'opacity-100'
            }`}
          >
            {maskValue(
              formatJpy(summary.totalPnlJpy, { signed: true }),
              masked,
              '¥•••,•••',
            )}
          </p>

          <div className="mt-4 flex flex-col gap-1 text-[13px]">
            <span
              className={`inline-flex items-center gap-1 font-mono font-medium tabular-nums ${pnlColor}`}
            >
              <PnlIcon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span>損益率 {formatPercent(summary.totalPnlPercent, { signed: true })}</span>
            </span>
            <p className="text-[12px] text-[#838D9F] tabular-nums">
              含み益 {summary.gainersCount}
              <span aria-hidden="true" className="mx-1.5 text-[#596273]">
                /
              </span>
              含み損 {summary.losersCount}
              {summary.flatCount > 0 ? ` / 変わらず ${summary.flatCount}` : ''}
            </p>
          </div>
        </div>

        {/* Allocation Strip */}
        <div className="lg:col-span-4 flex flex-col justify-between p-6 sm:p-7">
          <div className="flex items-baseline justify-between gap-3">
            <p className="text-[13px] font-medium text-[#C5CCD8]">資産配分</p>
            <p className="text-[12px] text-[#838D9F] tabular-nums whitespace-nowrap">
              日本株 {summary.jpWeightPercent.toFixed(1)}%
              <span aria-hidden="true" className="mx-1.5 text-[#596273]">
                ·
              </span>
              米国株 {summary.usWeightPercent.toFixed(1)}%
            </p>
          </div>

          <div className="mt-4">
            {sortedByWeight.length > 0 && summary.totalValueJpy > 0 ? (
              <svg
                viewBox="0 0 100 4"
                preserveAspectRatio="none"
                className="block h-2.5 w-full overflow-hidden rounded-sm bg-white/[0.04]"
                role="group"
                aria-label="銘柄別構成比バー"
                onMouseLeave={() => {
                  setHoveredId(null);
                  onHighlightHolding(null);
                }}
              >
                {(() => {
                  const gap = sortedByWeight.length > 1 ? Math.min(0.55, 18 / sortedByWeight.length) : 0;
                  const usable = 100 - gap * Math.max(0, sortedByWeight.length - 1);
                  const rawWidths = sortedByWeight.map((item) =>
                    Math.max(0.6, (item.weightPercent / 100) * usable),
                  );
                  const rawTotal = rawWidths.reduce((sum, w) => sum + w, 0) || 1;
                  const scale = usable / rawTotal;
                  let cursor = 0;
                  return sortedByWeight.map((item, idx) => {
                    const color = ALLOCATION_COLORS[idx % ALLOCATION_COLORS.length];
                    const isDimmed = activeId !== null && activeId !== item.holding.id;
                    const segWidth = rawWidths[idx] * scale;
                    const x = cursor;
                    cursor += segWidth + gap;
                    return (
                      <rect
                        key={item.holding.id}
                        x={x}
                        y={0}
                        width={segWidth}
                        height={4}
                        rx={0.4}
                        fill={color}
                        opacity={isDimmed ? 0.28 : 1}
                        tabIndex={0}
                        role="button"
                        aria-label={`${item.holding.name} ${item.weightPercent.toFixed(1)}%`}
                        className="cursor-pointer transition-opacity duration-150 focus-visible:outline-none"
                        onMouseEnter={() => {
                          setHoveredId(item.holding.id);
                          onHighlightHolding(item.holding.id);
                        }}
                        onFocus={() => {
                          setHoveredId(item.holding.id);
                          onHighlightHolding(item.holding.id);
                        }}
                        onBlur={() => {
                          setHoveredId(null);
                          onHighlightHolding(null);
                        }}
                        onClick={() => onSelectHolding(item.holding.id)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' || e.key === ' ') {
                            e.preventDefault();
                            onSelectHolding(item.holding.id);
                          }
                        }}
                      >
                        <title>
                          {item.holding.name} ({item.holding.symbol}): {item.weightPercent.toFixed(1)}%
                        </title>
                      </rect>
                    );
                  });
                })()}
              </svg>
            ) : (
              <div className="h-2.5 w-full rounded-sm bg-white/[0.06]" />
            )}

            <div className="mt-3.5 min-h-[42px] flex items-center">
              {activeMetric ? (
                <div className="flex w-full items-baseline justify-between gap-3 text-[12.5px]">
                  <div className="min-w-0">
                    <span className="font-medium text-[#F3F5F8] truncate block">
                      {activeMetric.holding.name}
                    </span>
                    <span className="font-mono text-[11px] text-[#838D9F]">
                      {activeMetric.holding.symbol}
                    </span>
                  </div>
                  <div className="text-right font-mono tabular-nums shrink-0">
                    <span className="font-semibold text-[#F3F5F8] block">
                      {activeMetric.weightPercent.toFixed(1)}%
                    </span>
                    <span className="text-[11px] text-[#9AA3B2]">
                      {maskValue(formatJpy(activeMetric.valueJpy), masked, '¥•••')}
                    </span>
                  </div>
                </div>
              ) : (
                <div className="grid w-full grid-cols-2 gap-x-4 gap-y-1.5 text-[12px]">
                  {topThree.map((item, idx) => (
                    <button
                      key={item.holding.id}
                      type="button"
                      onMouseEnter={() => {
                        setHoveredId(item.holding.id);
                        onHighlightHolding(item.holding.id);
                      }}
                      onMouseLeave={() => {
                        setHoveredId(null);
                        onHighlightHolding(null);
                      }}
                      onClick={() => onSelectHolding(item.holding.id)}
                      className="flex items-center justify-between gap-2 text-left text-[#9AA3B2] hover:text-[#F3F5F8] transition-colors min-w-0"
                    >
                      <span className="inline-flex items-center gap-1.5 min-w-0">
                        <svg width="8" height="8" aria-hidden="true" className="shrink-0">
                          <rect
                            width="8"
                            height="8"
                            rx="1.5"
                            fill={ALLOCATION_COLORS[idx % ALLOCATION_COLORS.length]}
                          />
                        </svg>
                        <span className="font-mono truncate">{item.holding.symbol}</span>
                      </span>
                      <span className="font-mono tabular-nums text-[#C5CCD8] shrink-0">
                        {item.weightPercent.toFixed(1)}%
                      </span>
                    </button>
                  ))}
                  {restItems.length > 0 && (
                    <div className="flex items-center justify-between gap-2 text-[#838D9F] min-w-0">
                      <span className="inline-flex items-center gap-1.5 min-w-0">
                        <span
                          aria-hidden="true"
                          className="h-2 w-2 shrink-0 rounded-[2px] bg-[#64748B]"
                        />
                        <span className="truncate">その他 {restItems.length}</span>
                      </span>
                      <span className="font-mono tabular-nums text-[#9AA3B2] shrink-0">
                        {restWeight.toFixed(1)}%
                      </span>
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
