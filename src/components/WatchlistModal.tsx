import { useEffect, useState } from 'react';
import { Loader2, X } from 'lucide-react';
import type { ScrapedQuote, WatchlistItem, WatchlistUnit } from '../types/portfolio.ts';
import { formatJstClock, isSafeHttpsUrl } from '../utils/format.ts';

interface WatchlistModalProps {
  open: boolean;
  editing: WatchlistItem | null;
  prefill?: { quote: ScrapedQuote; sourceUrl?: string } | null;
  onClose: () => void;
  onSave: (data: Omit<WatchlistItem, 'id'>, existingId?: string) => void;
}

const UNIT_OPTIONS: ReadonlyArray<{ value: WatchlistUnit; label: string }> = [
  { value: 'JPY', label: '円 (¥)' },
  { value: 'USD', label: 'ドル ($)' },
  { value: 'PTS', label: 'ポイント' },
  { value: 'FX', label: '為替' },
];

export function WatchlistModal({
  open,
  editing,
  prefill,
  onClose,
  onSave,
}: WatchlistModalProps) {
  const [name, setName] = useState('');
  const [symbol, setSymbol] = useState('');
  const [unit, setUnit] = useState<WatchlistUnit>('JPY');
  const [price, setPrice] = useState('');
  const [change, setChange] = useState('0');
  const [changePercent, setChangePercent] = useState('0');
  const [sourceUrl, setSourceUrl] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [scrapeStatus, setScrapeStatus] = useState<{
    loading: boolean;
    message: string | null;
    isError: boolean;
  }>({ loading: false, message: null, isError: false });

  useEffect(() => {
    if (!open) return;
    setError(null);
    setScrapeStatus({ loading: false, message: null, isError: false });

    if (editing) {
      setName(editing.name);
      setSymbol(editing.symbol);
      setUnit(editing.unit);
      setPrice(String(editing.price));
      setChange(String(editing.change));
      setChangePercent(String(editing.changePercent));
      setSourceUrl(editing.sourceUrl ?? '');
    } else if (prefill) {
      const q = prefill.quote;
      setName(q.name ?? '');
      setSymbol(q.symbol ?? '');
      setUnit(q.currency === 'USD' ? 'USD' : 'JPY');
      setPrice(q.price !== undefined ? String(q.price) : '');
      setChange(q.change !== undefined ? String(q.change) : '0');
      setChangePercent(q.changePercent !== undefined ? String(q.changePercent) : '0');
      setSourceUrl(prefill.sourceUrl ?? '');
    } else {
      setName('');
      setSymbol('');
      setUnit('JPY');
      setPrice('');
      setChange('0');
      setChangePercent('0');
      setSourceUrl('');
    }
  }, [open, editing, prefill]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      document.body.style.overflow = prevOverflow;
    };
  }, [open, onClose]);

  if (!open) return null;

  const recalcPercent = (nextPriceStr: string, nextChangeStr: string) => {
    const p = Number(nextPriceStr);
    const c = Number(nextChangeStr);
    if (Number.isFinite(p) && Number.isFinite(c)) {
      const prev = p - c;
      if (prev > 0) {
        setChangePercent(((c / prev) * 100).toFixed(2));
      }
    }
  };

  const handleFetchFromUrl = async () => {
    const trimmed = sourceUrl.trim();
    if (!isSafeHttpsUrl(trimmed)) {
      setScrapeStatus({
        loading: false,
        message: 'https:// で始まる有効なURLを入力してください。',
        isError: true,
      });
      return;
    }

    setScrapeStatus({ loading: true, message: null, isError: false });
    try {
      const res = await fetch('/api/scrape', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ url: trimmed }),
      });
      const payload = (await res.json()) as { quote?: ScrapedQuote; error?: string };
      if (!res.ok || !payload.quote) {
        setScrapeStatus({
          loading: false,
          message: payload.error ?? '価格情報を取得できませんでした。',
          isError: true,
        });
        return;
      }

      const q = payload.quote;
      if (q.name && !name.trim()) setName(q.name);
      if (q.symbol && !symbol.trim()) setSymbol(q.symbol);
      if (q.currency && !editing?.isCoreFx) setUnit(q.currency);
      if (q.price !== undefined) setPrice(String(q.price));
      if (q.change !== undefined) setChange(String(q.change));
      if (q.changePercent !== undefined) setChangePercent(String(q.changePercent));

      setScrapeStatus({
        loading: false,
        message:
          q.price !== undefined
            ? `${q.sourceType} から価格情報を反映しました。`
            : '価格タグが見つかりませんでした。手動で入力してください。',
        isError: q.price === undefined,
      });
    } catch {
      setScrapeStatus({
        loading: false,
        message: '取得に失敗しました。手動で入力してください。',
        isError: true,
      });
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmedName = name.trim();
    const trimmedSymbol = symbol.trim();
    const numPrice = Number(price);
    const numChange = Number(change || '0');
    const numPct = Number(changePercent || '0');
    const trimmedUrl = sourceUrl.trim();

    if (!trimmedName) {
      setError('名称を入力してください。');
      return;
    }
    if (!trimmedSymbol || trimmedSymbol.length > 20) {
      setError('シンボルまたは証券コード（20文字以内）を入力してください。');
      return;
    }
    if (!Number.isFinite(numPrice) || numPrice < 0) {
      setError('現在値は 0 以上の数値を入力してください。');
      return;
    }
    if (!Number.isFinite(numChange) || !Number.isFinite(numPct)) {
      setError('前日比は有効な数値を入力してください。');
      return;
    }
    if (trimmedUrl && !isSafeHttpsUrl(trimmedUrl)) {
      setError('取得元URLは https:// で始まる有効な形式で入力してください。');
      return;
    }

    const decimalPart = price.includes('.') ? price.split('.')[1]?.length ?? 0 : 0;
    const decimals =
      unit === 'JPY' ? Math.min(2, decimalPart) : Math.max(2, Math.min(3, decimalPart));

    onSave(
      {
        name: trimmedName.slice(0, 120),
        symbol: trimmedSymbol,
        unit: editing?.isCoreFx ? 'FX' : unit,
        price: numPrice,
        change: numChange,
        changePercent: numPct,
        decimals,
        updatedAt: formatJstClock(new Date(), false),
        sourceUrl: trimmedUrl || undefined,
        isCoreFx: editing?.isCoreFx,
      },
      editing?.id,
    );
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-labelledby="watchlist-modal-title"
      onClick={onClose}
    >
      <div
        className="animate-modal-enter w-full max-w-lg max-h-[90vh] overflow-y-auto rounded-xl border border-white/[0.12] bg-[#10131A] shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-white/[0.08] px-6 py-4">
          <h2 id="watchlist-modal-title" className="text-[16px] font-semibold text-[#F3F5F8]">
            {editing ? '指標・ウォッチを編集' : 'ウォッチ銘柄を追加'}
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="閉じる"
            className="flex h-8 w-8 items-center justify-center rounded-md text-[#9AA3B2] hover:bg-white/[0.08] hover:text-[#F3F5F8] transition-colors"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-6 space-y-5">
          {editing?.isCoreFx && (
            <p className="rounded-lg border border-[#60A5FA]/25 bg-[#60A5FA]/10 px-3.5 py-2.5 text-[12px] text-[#BFDBFE]">
              このドル/円レートは、米国株の評価額・損益・総評価額の円換算に自動反映されます。
            </p>
          )}

          <div className="space-y-1.5 border-b border-white/[0.07] pb-5">
            <label
              htmlFor="wl-source-url"
              className="block text-[12px] font-medium text-[#9AA3B2]"
            >
              取得元URL（任意 · JSON-LD / Meta タグ）
            </label>
            <div className="flex gap-2">
              <input
                id="wl-source-url"
                type="url"
                value={sourceUrl}
                onChange={(e) => setSourceUrl(e.target.value)}
                placeholder="https://finance.yahoo.co.jp/quote/285A.T"
                className="app-input h-9 flex-1 rounded-lg px-3 font-mono text-[12px]"
              />
              <button
                type="button"
                onClick={handleFetchFromUrl}
                disabled={scrapeStatus.loading || !sourceUrl.trim()}
                className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-white/[0.12] px-3.5 text-[12px] font-medium text-[#E5E9F0] hover:bg-white/[0.06] disabled:opacity-45 transition-colors whitespace-nowrap shrink-0"
              >
                {scrapeStatus.loading && (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                )}
                <span>取得</span>
              </button>
            </div>
            {scrapeStatus.message && (
              <p
                className={`text-[11.5px] ${
                  scrapeStatus.isError ? 'text-[#FDA4AF]' : 'text-[#34D399]'
                }`}
              >
                {scrapeStatus.message}
              </p>
            )}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="sm:col-span-2">
              <label
                htmlFor="wl-name"
                className="block text-[12px] font-medium text-[#C5CCD8] mb-1.5"
              >
                表示名
              </label>
              <input
                id="wl-name"
                type="text"
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="例: TOPIX / キオクシアHD"
                className="app-input h-10 w-full rounded-lg px-3 text-[13.5px]"
              />
            </div>

            <div>
              <label
                htmlFor="wl-symbol"
                className="block text-[12px] font-medium text-[#C5CCD8] mb-1.5"
              >
                シンボル
              </label>
              <input
                id="wl-symbol"
                type="text"
                required
                value={symbol}
                onChange={(e) => setSymbol(e.target.value)}
                placeholder="例: ^DJI / 285A"
                className="app-input h-10 w-full rounded-lg px-3 font-mono text-[13.5px]"
              />
            </div>

            <div>
              <label
                htmlFor="wl-unit"
                className="block text-[12px] font-medium text-[#C5CCD8] mb-1.5"
              >
                表示単位
              </label>
              <select
                id="wl-unit"
                value={unit}
                disabled={Boolean(editing?.isCoreFx)}
                onChange={(e) => setUnit(e.target.value as WatchlistUnit)}
                className="app-input h-10 w-full rounded-lg px-3 text-[13.5px] disabled:opacity-60"
              >
                {UNIT_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value} className="bg-[#10131A]">
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label
                htmlFor="wl-price"
                className="block text-[12px] font-medium text-[#C5CCD8] mb-1.5"
              >
                現在値
              </label>
              <input
                id="wl-price"
                type="number"
                step="any"
                min="0"
                required
                value={price}
                onChange={(e) => {
                  setPrice(e.target.value);
                  recalcPercent(e.target.value, change);
                }}
                className="app-input h-10 w-full rounded-lg px-3 font-mono text-[13.5px] tabular-nums"
              />
            </div>

            <div>
              <label
                htmlFor="wl-change"
                className="block text-[12px] font-medium text-[#C5CCD8] mb-1.5"
              >
                前日比（値幅）
              </label>
              <input
                id="wl-change"
                type="number"
                step="any"
                value={change}
                onChange={(e) => {
                  setChange(e.target.value);
                  recalcPercent(price, e.target.value);
                }}
                className="app-input h-10 w-full rounded-lg px-3 font-mono text-[13.5px] tabular-nums"
              />
            </div>

            <div className="sm:col-span-2">
              <label
                htmlFor="wl-pct"
                className="block text-[12px] font-medium text-[#C5CCD8] mb-1.5"
              >
                前日比（%）
              </label>
              <input
                id="wl-pct"
                type="number"
                step="any"
                value={changePercent}
                onChange={(e) => setChangePercent(e.target.value)}
                className="app-input h-10 w-full rounded-lg px-3 font-mono text-[13.5px] tabular-nums"
              />
            </div>
          </div>

          {error && (
            <p role="alert" className="text-[12.5px] text-[#FDA4AF]">
              {error}
            </p>
          )}

          <div className="flex items-center justify-end gap-2.5 border-t border-white/[0.08] pt-4">
            <button
              type="button"
              onClick={onClose}
              className="h-10 rounded-lg border border-white/[0.12] px-4 text-[13px] font-medium text-[#D7DCE5] hover:bg-white/[0.06] transition-colors"
            >
              キャンセル
            </button>
            <button
              type="submit"
              className="h-10 rounded-lg bg-[#F3F5F8] px-5 text-[13px] font-semibold text-[#090B0F] hover:bg-white transition-colors"
            >
              {editing ? '変更を保存' : '追加する'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
