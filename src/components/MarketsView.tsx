import {
  ArrowDown,
  ArrowDownRight,
  ArrowUp,
  ArrowUpRight,
  Minus,
  Pencil,
  Plus,
  RefreshCw,
  Trash2,
} from 'lucide-react';
import type { WatchlistItem } from '../types/portfolio.ts';
import {
  formatPercent,
  formatWatchlistChange,
  formatWatchlistPrice,
} from '../utils/format.ts';

interface MarketsViewProps {
  items: WatchlistItem[];
  isRefreshing: boolean;
  onRefreshAll: () => void;
  onAdd: () => void;
  onEdit: (item: WatchlistItem) => void;
  onDelete: (item: WatchlistItem) => void;
  onMove: (index: number, direction: -1 | 1) => void;
}

const UNIT_LABELS: Record<WatchlistItem['unit'], string> = {
  JPY: '円建て',
  USD: 'ドル建て',
  PTS: 'ポイント',
  FX: '為替レート',
};

export function MarketsView({
  items,
  isRefreshing,
  onRefreshAll,
  onAdd,
  onEdit,
  onDelete,
  onMove,
}: MarketsViewProps) {
  return (
    <div className="space-y-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-[20px] font-semibold tracking-[-0.015em] text-[#F3F5F8]">
            マーケット &amp; ウォッチリスト
          </h1>
          <p className="mt-1 text-[13px] text-[#8B95A7]">
            上位6件がポートフォリオ画面上部の指標バーに表示されます。並び順や個別銘柄を自由に編集できます。
          </p>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={onRefreshAll}
            disabled={isRefreshing}
            className="inline-flex h-10 items-center gap-1.5 rounded-lg border border-white/[0.1] bg-[#10131A] px-3.5 text-[13px] font-medium text-[#E5E9F0] hover:bg-white/[0.06] disabled:opacity-50 transition-colors whitespace-nowrap"
          >
            <RefreshCw
              className={`h-3.5 w-3.5 ${isRefreshing ? 'animate-spin' : ''}`}
              aria-hidden="true"
            />
            <span>すべて更新</span>
          </button>
          <button
            type="button"
            onClick={onAdd}
            className="inline-flex h-10 items-center gap-1.5 rounded-lg bg-[#F3F5F8] px-3.5 text-[13px] font-semibold text-[#090B0F] hover:bg-white transition-colors whitespace-nowrap"
          >
            <Plus className="h-4 w-4" aria-hidden="true" />
            <span>ウォッチを追加</span>
          </button>
        </div>
      </div>

      <div className="app-surface overflow-hidden rounded-xl">
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-left">
            <thead>
              <tr className="border-b border-white/[0.08] bg-white/[0.015] text-[12px] font-medium text-[#8B95A7]">
                <th className="py-3 pl-5 pr-3 w-12 text-center">#</th>
                <th className="px-3 py-3">指標・銘柄名</th>
                <th className="px-3 py-3">区分</th>
                <th className="px-3 py-3 text-right">現在値</th>
                <th className="px-3 py-3 text-right">前日比</th>
                <th className="px-3 py-3 text-right">更新</th>
                <th className="py-3 pl-3 pr-5 text-right">操作</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/[0.06]">
              {items.map((item, index) => {
                const isUp = item.change > 0;
                const isDown = item.change < 0;
                const deltaColor = isUp
                  ? 'text-[#34D399]'
                  : isDown
                    ? 'text-[#FB7185]'
                    : 'text-[#9AA3B2]';
                const Icon = isUp ? ArrowUpRight : isDown ? ArrowDownRight : Minus;
                const inTopStrip = index < 6;

                return (
                  <tr
                    key={item.id}
                    className="transition-colors hover:bg-white/[0.025]"
                  >
                    <td className="py-3.5 pl-5 pr-3 text-center font-mono text-[12px] text-[#838D9F] tabular-nums">
                      {String(index + 1).padStart(2, '0')}
                    </td>
                    <td className="px-3 py-3.5">
                      <p className="text-[14px] font-medium text-[#F3F5F8]">{item.name}</p>
                      <p className="mt-0.5 text-[11.5px] text-[#838D9F]">
                        <span className="font-mono">{item.symbol}</span>
                        <span aria-hidden="true" className="mx-1.5 text-[#525B6B]">
                          ·
                        </span>
                        <span>{inTopStrip ? '上部バー表示' : 'リストのみ'}</span>
                        {item.isCoreFx && (
                          <>
                            <span aria-hidden="true" className="mx-1.5 text-[#525B6B]">
                              ·
                            </span>
                            <span className="text-[#93C5FD]">円換算に連動</span>
                          </>
                        )}
                      </p>
                    </td>
                    <td className="px-3 py-3.5 text-[12.5px] text-[#9AA3B2] whitespace-nowrap">
                      {UNIT_LABELS[item.unit]}
                    </td>
                    <td className="px-3 py-3.5 text-right font-mono text-[14px] font-semibold text-[#F3F5F8] tabular-nums whitespace-nowrap">
                      {formatWatchlistPrice(item)}
                    </td>
                    <td className="px-3 py-3.5 text-right font-mono text-[13px] font-medium tabular-nums whitespace-nowrap">
                      <span className={`inline-flex items-center gap-0.5 ${deltaColor}`}>
                        <Icon className="h-3 w-3 shrink-0" aria-hidden="true" />
                        <span>{formatWatchlistChange(item)}</span>
                        <span className="ml-1 text-[11.5px] opacity-90">
                          ({formatPercent(item.changePercent, { signed: true })})
                        </span>
                      </span>
                    </td>
                    <td className="px-3 py-3.5 text-right font-mono text-[12px] text-[#838D9F] tabular-nums whitespace-nowrap">
                      {item.updatedAt ?? '—'}
                    </td>
                    <td className="py-3.5 pl-3 pr-5 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => onMove(index, -1)}
                          disabled={index === 0}
                          aria-label={`${item.name}を上に移動`}
                          className="flex h-8 w-8 items-center justify-center rounded-md text-[#8B95A7] hover:bg-white/[0.08] hover:text-[#F3F5F8] disabled:opacity-25 disabled:pointer-events-none transition-colors"
                        >
                          <ArrowUp className="h-3.5 w-3.5" aria-hidden="true" />
                        </button>
                        <button
                          type="button"
                          onClick={() => onMove(index, 1)}
                          disabled={index === items.length - 1}
                          aria-label={`${item.name}を下に移動`}
                          className="flex h-8 w-8 items-center justify-center rounded-md text-[#8B95A7] hover:bg-white/[0.08] hover:text-[#F3F5F8] disabled:opacity-25 disabled:pointer-events-none transition-colors"
                        >
                          <ArrowDown className="h-3.5 w-3.5" aria-hidden="true" />
                        </button>
                        <button
                          type="button"
                          onClick={() => onEdit(item)}
                          aria-label={`${item.name}を編集`}
                          className="flex h-9 w-9 items-center justify-center rounded-lg text-[#8B95A7] hover:bg-white/[0.08] hover:text-[#F3F5F8] transition-colors"
                        >
                          <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                        </button>
                        <button
                          type="button"
                          onClick={() => onDelete(item)}
                          disabled={Boolean(item.isCoreFx)}
                          aria-label={
                            item.isCoreFx
                              ? '為替基準レートは削除できません'
                              : `${item.name}を削除`
                          }
                          title={
                            item.isCoreFx ? '円換算の基準レートのため削除できません' : '削除'
                          }
                          className="flex h-9 w-9 items-center justify-center rounded-lg text-[#8B95A7] hover:bg-[#FB7185]/12 hover:text-[#FB7185] disabled:opacity-25 disabled:pointer-events-none transition-colors"
                        >
                          <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
