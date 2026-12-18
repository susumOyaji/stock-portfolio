import { useMemo, useState } from 'react';
import { ArrowDownRight, ArrowUpRight, Minus, Plus } from 'lucide-react';
import { ALLOCATION_COLORS } from '../data/initialData.ts';
import type { HoldingMetrics, PortfolioSummary } from '../types/portfolio.ts';
import { formatJpy, formatPercent, maskValue } from '../utils/format.ts';

interface AnalyticsViewProps {
  metrics: HoldingMetrics[];
  summary: PortfolioSummary;
  usdJpy: number;
  masked: boolean;
  onAddHolding: () => void;
}

type BarMetricMode = 'totalPnl' | 'dayPnl';

export function AnalyticsView({
  metrics,
  summary,
  usdJpy,
  masked,
  onAddHolding,
}: AnalyticsViewProps) {
  const [activeId, setActiveId] = useState<string | null>(null);
  const [barMode, setBarMode] = useState<BarMetricMode>('totalPnl');

  const sortedByWeight = useMemo(
    () => [...metrics].sort((a, b) => b.valueJpy - a.valueJpy),
    [metrics],
  );

  const sortedByBarMetric = useMemo(() => {
    return [...metrics].sort((a, b) => {
      const av = barMode === 'totalPnl' ? a.pnlJpy : a.dayPnlJpy;
      const bv = barMode === 'totalPnl' ? b.pnlJpy : b.dayPnlJpy;
      return Math.abs(bv) - Math.abs(av);
    });
  }, [metrics, barMode]);

  const maxAbsBar = useMemo(() => {
    return Math.max(
      1,
      ...sortedByBarMetric.map((m) => Math.abs(barMode === 'totalPnl' ? m.pnlJpy : m.dayPnlJpy)),
    );
  }, [sortedByBarMetric, barMode]);

  const sortedByDayPct = useMemo(
    () => [...metrics].sort((a, b) => b.dayChangePercent - a.dayChangePercent),
    [metrics],
  );

  const activeMetric = activeId
    ? sortedByWeight.find((m) => m.holding.id === activeId) ?? null
    : null;

  if (metrics.length === 0) {
    return (
      <section className="app-surface rounded-xl px-6 py-16 text-center">
        <h1 className="text-[16px] font-semibold text-[#F3F5F8]">分析できる保有銘柄がありません</h1>
        <p className="mt-1.5 text-[13px] text-[#9AA3B2]">
          銘柄を登録すると、構成比率・通貨エクスポージャー・損益寄与度がここに表示されます。
        </p>
        <button
          type="button"
          onClick={onAddHolding}
          className="mt-5 inline-flex h-10 items-center gap-1.5 rounded-lg bg-[#F3F5F8] px-4 text-[13px] font-semibold text-[#090B0F] hover:bg-white transition-colors"
        >
          <Plus className="h-4 w-4" aria-hidden="true" />
          <span>銘柄を追加</span>
        </button>
      </section>
    );
  }

  // Donut SVG math
  const radius = 78;
  const circumference = 2 * Math.PI * radius;
  let cumulativeFraction = 0;
  const donutSegments = sortedByWeight.map((item, index) => {
    const fraction = summary.totalValueJpy > 0 ? item.valueJpy / summary.totalValueJpy : 0;
    const gap = sortedByWeight.length > 1 ? 2.4 : 0;
    const dashLength = Math.max(0, fraction * circumference - gap);
    const dashOffset = -cumulativeFraction * circumference;
    cumulativeFraction += fraction;
    return {
      item,
      color: ALLOCATION_COLORS[index % ALLOCATION_COLORS.length],
      dashArray: `${dashLength} ${circumference}`,
      dashOffset,
    };
  });

  const bestDay = sortedByDayPct[0];
  const worstDay = sortedByDayPct[sortedByDayPct.length - 1];

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-1">
        <h1 className="text-[20px] font-semibold tracking-[-0.015em] text-[#F3F5F8]">
          ポートフォリオ分析
        </h1>
        <p className="text-[13px] text-[#8B95A7]">
          円換算レート ¥{usdJpy.toFixed(2)} / USD を基準に構成比率と損益寄与度を集計しています。
        </p>
      </div>

      {/* Key Comparison Strip */}
      <section className="app-surface overflow-hidden rounded-xl grid grid-cols-2 lg:grid-cols-4">
        <div className="p-5">
          <p className="text-[12px] text-[#8B95A7]">取得総額</p>
          <p className="mt-1.5 font-mono text-[20px] font-semibold text-[#F3F5F8] tabular-nums">
            {maskValue(formatJpy(summary.totalCostJpy), masked, '¥•••,•••')}
          </p>
          <p className="mt-1 text-[11.5px] text-[#838D9F]">簿価ベース合計</p>
        </div>

        <div className="p-5 border-l border-white/[0.07]">
          <p className="text-[12px] text-[#8B95A7]">現在評価額</p>
          <p className="mt-1.5 font-mono text-[20px] font-semibold text-[#F3F5F8] tabular-nums">
            {maskValue(formatJpy(summary.totalValueJpy), masked, '¥•••,•••')}
          </p>
          <p
            className={`mt-1 font-mono text-[11.5px] tabular-nums ${
              summary.totalPnlJpy > 0
                ? 'text-[#34D399]'
                : summary.totalPnlJpy < 0
                  ? 'text-[#FB7185]'
                  : 'text-[#838D9F]'
            }`}
          >
            簿価比 {formatPercent(summary.totalPnlPercent, { signed: true })}
          </p>
        </div>

        <div className="p-5 border-t border-white/[0.07] lg:border-t-0 lg:border-l">
          <p className="text-[12px] text-[#8B95A7]">日本株（JPY）</p>
          <p className="mt-1.5 font-mono text-[20px] font-semibold text-[#F3F5F8] tabular-nums">
            {summary.jpWeightPercent.toFixed(1)}%
          </p>
          <p className="mt-1 font-mono text-[11.5px] text-[#838D9F] tabular-nums">
            {maskValue(formatJpy(summary.jpValueJpy), masked, '¥•••,•••')}
          </p>
        </div>

        <div className="p-5 border-t border-l border-white/[0.07] lg:border-t-0">
          <p className="text-[12px] text-[#8B95A7]">米国株（USD）</p>
          <p className="mt-1.5 font-mono text-[20px] font-semibold text-[#F3F5F8] tabular-nums">
            {summary.usWeightPercent.toFixed(1)}%
          </p>
          <p className="mt-1 font-mono text-[11.5px] text-[#838D9F] tabular-nums">
            {maskValue(formatJpy(summary.usValueJpy), masked, '¥•••,•••')}
          </p>
        </div>
      </section>

      {/* Main 2-Column Charts */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-stretch">
        {/* Donut Allocation */}
        <section className="app-surface lg:col-span-6 rounded-xl p-6 flex flex-col">
          <div className="flex items-baseline justify-between gap-4">
            <h2 className="text-[15px] font-semibold text-[#F3F5F8]">銘柄別構成比率</h2>
            <span className="text-[12px] text-[#838D9F]">上位銘柄から順に表示</span>
          </div>

          <div className="mt-6 flex flex-1 flex-col sm:flex-row items-center gap-7">
            <div className="relative h-[196px] w-[196px] shrink-0">
              <svg
                viewBox="0 0 200 200"
                className="h-full w-full -rotate-90"
                role="img"
                aria-label="銘柄別構成比率ドーナツチャート"
              >
                <circle
                  cx="100"
                  cy="100"
                  r={radius}
                  fill="none"
                  stroke="rgba(255,255,255,0.06)"
                  strokeWidth="22"
                />
                {donutSegments.map((seg) => {
                  const isDimmed = activeId !== null && activeId !== seg.item.holding.id;
                  return (
                    <circle
                      key={seg.item.holding.id}
                      cx="100"
                      cy="100"
                      r={radius}
                      fill="none"
                      stroke={seg.color}
                      strokeWidth={activeId === seg.item.holding.id ? '25' : '22'}
                      strokeDasharray={seg.dashArray}
                      strokeDashoffset={seg.dashOffset}
                      opacity={isDimmed ? 0.28 : 1}
                      className="cursor-pointer transition-opacity duration-150"
                      onMouseEnter={() => setActiveId(seg.item.holding.id)}
                      onMouseLeave={() => setActiveId(null)}
                    />
                  );
                })}
              </svg>
              <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center px-5 text-center">
                {activeMetric ? (
                  <>
                    <span className="font-mono text-[11.5px] text-[#9AA3B2]">
                      {activeMetric.holding.symbol}
                    </span>
                    <span className="mt-0.5 font-mono text-[22px] font-semibold text-[#F3F5F8] tabular-nums">
                      {activeMetric.weightPercent.toFixed(1)}%
                    </span>
                    <span className="mt-0.5 font-mono text-[11px] text-[#838D9F] tabular-nums">
                      {maskValue(formatJpy(activeMetric.valueJpy), masked, '¥•••')}
                    </span>
                  </>
                ) : (
                  <>
                    <span className="text-[11px] text-[#838D9F]">総評価額</span>
                    <span className="mt-0.5 font-mono text-[16px] font-semibold text-[#F3F5F8] tabular-nums">
                      {maskValue(formatJpy(summary.totalValueJpy), masked, '¥•••')}
                    </span>
                    <span className="mt-0.5 text-[11px] text-[#838D9F] tabular-nums">
                      {metrics.length}銘柄
                    </span>
                  </>
                )}
              </div>
            </div>

            <div className="w-full flex-1 space-y-2.5 min-w-0">
              {sortedByWeight.map((item, idx) => {
                const color = ALLOCATION_COLORS[idx % ALLOCATION_COLORS.length];
                const isActive = activeId === item.holding.id;
                return (
                  <div
                    key={item.holding.id}
                    onMouseEnter={() => setActiveId(item.holding.id)}
                    onMouseLeave={() => setActiveId(null)}
                    className={`rounded-lg px-2.5 py-1.5 transition-colors cursor-default ${
                      isActive ? 'bg-white/[0.05]' : 'hover:bg-white/[0.03]'
                    }`}
                  >
                    <div className="flex items-baseline justify-between gap-3 text-[12.5px]">
                      <span className="inline-flex items-center gap-2 min-w-0">
                        <svg width="8" height="8" aria-hidden="true" className="shrink-0">
                          <rect width="8" height="8" rx="1.5" fill={color} />
                        </svg>
                        <span className="truncate font-medium text-[#E5E9F0]">
                          {item.holding.name}
                        </span>
                      </span>
                      <span className="font-mono text-[#F3F5F8] tabular-nums shrink-0">
                        {item.weightPercent.toFixed(1)}%
                      </span>
                    </div>
                    <div className="mt-1 flex items-center justify-between gap-3 pl-4 text-[11px] font-mono text-[#838D9F] tabular-nums">
                      <span>{item.holding.symbol}</span>
                      <span>{maskValue(formatJpy(item.valueJpy), masked, '¥•••')}</span>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </section>

        {/* Diverging P&L Contribution Chart */}
        <section className="app-surface lg:col-span-6 rounded-xl p-6 flex flex-col">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 className="text-[15px] font-semibold text-[#F3F5F8]">損益寄与度（円換算）</h2>
            <div
              role="group"
              aria-label="損益寄与度の対象切替"
              className="inline-flex h-8 items-center rounded-lg border border-white/[0.08] bg-[#0B0E14] p-0.5"
            >
              <button
                type="button"
                onClick={() => setBarMode('totalPnl')}
                className={`h-full rounded-md px-2.5 text-[11.5px] font-medium transition-colors whitespace-nowrap ${
                  barMode === 'totalPnl'
                    ? 'bg-white/[0.11] text-[#F3F5F8]'
                    : 'text-[#9AA3B2] hover:text-[#F3F5F8]'
                }`}
              >
                評価損益
              </button>
              <button
                type="button"
                onClick={() => setBarMode('dayPnl')}
                className={`h-full rounded-md px-2.5 text-[11.5px] font-medium transition-colors whitespace-nowrap ${
                  barMode === 'dayPnl'
                    ? 'bg-white/[0.11] text-[#F3F5F8]'
                    : 'text-[#9AA3B2] hover:text-[#F3F5F8]'
                }`}
              >
                当日損益
              </button>
            </div>
          </div>

          <div className="mt-6 flex-1 space-y-4">
            {sortedByBarMetric.map((item) => {
              const amount = barMode === 'totalPnl' ? item.pnlJpy : item.dayPnlJpy;
              const pct = barMode === 'totalPnl' ? item.pnlPercent : item.dayChangePercent;
              const isPos = amount > 0.5;
              const isNeg = amount < -0.5;
              const ratio = Math.min(1, Math.abs(amount) / maxAbsBar);
              const barWidthPct = Math.max(ratio * 48, Math.abs(amount) > 0.5 ? 1.5 : 0);
              const barX = isNeg ? 50 - barWidthPct : 50;
              const fill = isPos ? '#34D399' : isNeg ? '#FB7185' : '#64748B';
              const textColor = isPos
                ? 'text-[#34D399]'
                : isNeg
                  ? 'text-[#FB7185]'
                  : 'text-[#9AA3B2]';
              const Icon = isPos ? ArrowUpRight : isNeg ? ArrowDownRight : Minus;

              return (
                <div key={item.holding.id} className="space-y-1.5">
                  <div className="flex items-baseline justify-between gap-3 text-[12.5px]">
                    <div className="min-w-0">
                      <span className="font-medium text-[#E5E9F0] truncate inline-block max-w-[200px] align-bottom">
                        {item.holding.name}
                      </span>
                      <span className="ml-2 font-mono text-[11px] text-[#838D9F]">
                        {item.holding.symbol}
                      </span>
                    </div>
                    <span
                      className={`inline-flex items-center gap-0.5 font-mono text-[12px] font-medium tabular-nums shrink-0 ${textColor}`}
                    >
                      <Icon className="h-3 w-3 shrink-0" aria-hidden="true" />
                      <span>{maskValue(formatJpy(amount, { signed: true }), masked, '¥•••')}</span>
                      <span className="ml-1 text-[11px] opacity-85">
                        ({formatPercent(pct, { signed: true })})
                      </span>
                    </span>
                  </div>

                  <svg
                    viewBox="0 0 100 6"
                    preserveAspectRatio="none"
                    className="h-2.5 w-full rounded-sm bg-white/[0.04]"
                    aria-hidden="true"
                  >
                    <line
                      x1="50"
                      y1="0"
                      x2="50"
                      y2="6"
                      stroke="rgba(255,255,255,0.22)"
                      strokeWidth="0.4"
                    />
                    {barWidthPct > 0 && (
                      <rect x={barX} y="1" width={barWidthPct} height="4" rx="0.6" fill={fill} />
                    )}
                  </svg>
                </div>
              );
            })}
          </div>

          <div className="mt-5 flex items-center justify-between border-t border-white/[0.07] pt-3 text-[12px] text-[#8B95A7] font-mono tabular-nums">
            <span>
              {barMode === 'totalPnl' ? '評価損益合計' : '当日損益合計'}
            </span>
            <span
              className={`font-semibold ${
                (barMode === 'totalPnl' ? summary.totalPnlJpy : summary.totalDayPnlJpy) >= 0
                  ? 'text-[#34D399]'
                  : 'text-[#FB7185]'
              }`}
            >
              {maskValue(
                formatJpy(barMode === 'totalPnl' ? summary.totalPnlJpy : summary.totalDayPnlJpy, {
                  signed: true,
                }),
                masked,
                '¥•••',
              )}
            </span>
          </div>
        </section>
      </div>

      {/* Movers & Cost Comparison */}
      <section className="app-surface rounded-xl grid grid-cols-1 md:grid-cols-2 divide-y md:divide-y-0 md:divide-x divide-white/[0.07]">
        <div className="p-6">
          <h2 className="text-[14px] font-semibold text-[#F3F5F8]">当日トップ騰落銘柄</h2>
          <div className="mt-4 divide-y divide-white/[0.06]">
            {bestDay && (
              <div className="flex items-center justify-between gap-4 pb-3">
                <div className="min-w-0">
                  <p className="text-[11.5px] text-[#838D9F]">最大上昇</p>
                  <p className="mt-0.5 truncate text-[13.5px] font-medium text-[#F3F5F8]">
                    {bestDay.holding.name}
                  </p>
                  <p className="font-mono text-[11px] text-[#838D9F]">{bestDay.holding.symbol}</p>
                </div>
                <div className="text-right font-mono tabular-nums shrink-0">
                  <p
                    className={`text-[14px] font-semibold ${
                      bestDay.dayChangePercent >= 0 ? 'text-[#34D399]' : 'text-[#FB7185]'
                    }`}
                  >
                    {formatPercent(bestDay.dayChangePercent, { signed: true })}
                  </p>
                  <p className="text-[11.5px] text-[#9AA3B2]">
                    {maskValue(formatJpy(bestDay.dayPnlJpy, { signed: true }), masked, '¥•••')}
                  </p>
                </div>
              </div>
            )}
            {worstDay && (
              <div className="flex items-center justify-between gap-4 pt-3">
                <div className="min-w-0">
                  <p className="text-[11.5px] text-[#838D9F]">最大下落</p>
                  <p className="mt-0.5 truncate text-[13.5px] font-medium text-[#F3F5F8]">
                    {worstDay.holding.name}
                  </p>
                  <p className="font-mono text-[11px] text-[#838D9F]">{worstDay.holding.symbol}</p>
                </div>
                <div className="text-right font-mono tabular-nums shrink-0">
                  <p
                    className={`text-[14px] font-semibold ${
                      worstDay.dayChangePercent >= 0 ? 'text-[#34D399]' : 'text-[#FB7185]'
                    }`}
                  >
                    {formatPercent(worstDay.dayChangePercent, { signed: true })}
                  </p>
                  <p className="text-[11.5px] text-[#9AA3B2]">
                    {maskValue(formatJpy(worstDay.dayPnlJpy, { signed: true }), masked, '¥•••')}
                  </p>
                </div>
              </div>
            )}
          </div>
        </div>

        <div className="p-6">
          <h2 className="text-[14px] font-semibold text-[#F3F5F8]">通貨エクスポージャー</h2>
          <p className="mt-1 text-[12px] text-[#838D9F]">
            全保有資産の評価額（円換算）に占める決済通貨の割合
          </p>
          <div className="mt-5">
            <svg
              viewBox="0 0 100 4"
              preserveAspectRatio="none"
              className="h-3 w-full overflow-hidden rounded-sm bg-white/[0.06]"
              aria-hidden="true"
            >
              <rect x="0" y="0" width={summary.jpWeightPercent} height="4" fill="#60A5FA" />
              <rect
                x={summary.jpWeightPercent}
                y="0"
                width={summary.usWeightPercent}
                height="4"
                fill="#34D399"
              />
            </svg>

            <div className="mt-4 grid grid-cols-2 gap-4 text-[13px]">
              <div>
                <p className="inline-flex items-center gap-1.5 text-[12px] text-[#9AA3B2]">
                  <svg width="8" height="8" aria-hidden="true">
                    <rect width="8" height="8" rx="1.5" fill="#60A5FA" />
                  </svg>
                  <span>日本円（JPY）</span>
                </p>
                <p className="mt-1 font-mono text-[16px] font-semibold text-[#F3F5F8] tabular-nums">
                  {summary.jpWeightPercent.toFixed(1)}%
                </p>
                <p className="font-mono text-[11.5px] text-[#838D9F] tabular-nums">
                  {maskValue(formatJpy(summary.jpValueJpy), masked, '¥•••')}
                </p>
              </div>
              <div>
                <p className="inline-flex items-center gap-1.5 text-[12px] text-[#9AA3B2]">
                  <svg width="8" height="8" aria-hidden="true">
                    <rect width="8" height="8" rx="1.5" fill="#34D399" />
                  </svg>
                  <span>米ドル（USD）</span>
                </p>
                <p className="mt-1 font-mono text-[16px] font-semibold text-[#F3F5F8] tabular-nums">
                  {summary.usWeightPercent.toFixed(1)}%
                </p>
                <p className="font-mono text-[11.5px] text-[#838D9F] tabular-nums">
                  {maskValue(formatJpy(summary.usValueJpy), masked, '¥•••')}
                </p>
              </div>
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}
