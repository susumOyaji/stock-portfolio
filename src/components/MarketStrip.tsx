import { ArrowDownRight, ArrowUpRight, Minus, Pencil } from 'lucide-react';
import type { WatchlistItem } from '../types/portfolio.ts';
import {
  formatPercent,
  formatWatchlistChange,
  formatWatchlistPrice,
} from '../utils/format.ts';

interface MarketStripProps {
  items: WatchlistItem[];
  onEditItem: (item: WatchlistItem) => void;
  isRefreshing: boolean;
}

export function MarketStrip({ items, onEditItem, isRefreshing }: MarketStripProps) {
  const visibleItems = items.slice(0, 6);

  if (visibleItems.length === 0) {
    return null;
  }

  return (
    <section aria-label="主要市場指標とウォッチリスト">
      <div className="app-surface overflow-hidden rounded-xl grid grid-cols-2 md:grid-cols-3 xl:grid-cols-6">
        {visibleItems.map((item, index) => {
          const isUp = item.change > 0;
          const isDown = item.change < 0;
          const deltaColor = isUp
            ? 'text-[#34D399]'
            : isDown
              ? 'text-[#FB7185]'
              : 'text-[#9AA3B2]';
          const Icon = isUp ? ArrowUpRight : isDown ? ArrowDownRight : Minus;

          const borderClasses = [
            index % 2 !== 0 ? 'border-l border-white/[0.07]' : '',
            index >= 2 ? 'border-t border-white/[0.07]' : '',
            index % 3 === 0 ? 'md:border-l-0' : 'md:border-l md:border-white/[0.07]',
            index < 3 ? 'md:border-t-0' : 'md:border-t md:border-white/[0.07]',
            index === 0 ? 'xl:border-l-0' : 'xl:border-l xl:border-white/[0.07]',
            'xl:border-t-0',
          ]
            .filter(Boolean)
            .join(' ');

          return (
            <div
              key={item.id}
              className={`group relative flex flex-col justify-between px-4 py-3.5 transition-colors duration-150 hover:bg-white/[0.025] ${borderClasses}`}
            >
              <div className="flex items-start justify-between gap-2 min-w-0">
                <div className="min-w-0">
                  <p
                    className="truncate text-[12px] font-medium text-[#C5CCD8]"
                    title={item.name}
                  >
                    {item.name}
                  </p>
                  <p
                    className="font-mono text-[11px] text-[#838D9F] truncate mt-0.5"
                    title={
                      item.delayMinutes === 0
                        ? `${item.quoteSource ?? 'Yahoo Finance'} · リアルタイム`
                        : typeof item.delayMinutes === 'number' && item.delayMinutes > 0
                          ? `${item.quoteSource ?? 'Yahoo Finance'} · ${item.delayMinutes}分遅延`
                          : item.symbol
                    }
                  >
                    {item.symbol}
                    {typeof item.delayMinutes === 'number' && item.delayMinutes > 0 && (
                      <span className="ml-1.5 font-sans text-[10.5px] text-[#7A8496]">
                        {item.delayMinutes}分遅れ
                      </span>
                    )}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => onEditItem(item)}
                  aria-label={`${item.name}を編集`}
                  className="-mr-1.5 -mt-1.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-md text-[#838D9F] opacity-70 transition-all duration-150 hover:bg-white/[0.07] hover:text-[#F3F5F8] hover:opacity-100 md:opacity-0 md:group-hover:opacity-100 focus-visible:opacity-100 focus-visible:outline-2 focus-visible:outline-[#60A5FA]"
                >
                  <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
              </div>

              <div
                className={`mt-2.5 transition-opacity duration-150 ${
                  isRefreshing ? 'opacity-60' : 'opacity-100'
                }`}
              >
                <p className="font-mono text-[16px] font-semibold tracking-[-0.015em] text-[#F3F5F8] tabular-nums">
                  {formatWatchlistPrice(item)}
                </p>
                <p
                  className={`mt-0.5 inline-flex items-center gap-0.5 font-mono text-[11.5px] font-medium tabular-nums ${deltaColor}`}
                >
                  <Icon className="h-3 w-3 shrink-0" aria-hidden="true" />
                  <span>{formatWatchlistChange(item)}</span>
                  <span className="ml-0.5 opacity-90">
                    ({formatPercent(item.changePercent, { signed: true })})
                  </span>
                </p>
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );
}
