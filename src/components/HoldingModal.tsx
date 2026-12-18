import { useEffect, useState } from 'react';
import { Loader2, X } from 'lucide-react';
import type { Currency, Holding, ScrapedQuote } from '../types/portfolio.ts';
import {
  formatCurrency,
  formatJstClock,
  formatPercent,
  isSafeHttpsUrl,
} from '../utils/format.ts';

interface HoldingModalProps {
  open: boolean;
  editing: Holding | null;
  prefill?: { quote: ScrapedQuote; sourceUrl?: string } | null;
  onClose: () => void;
  onSave: (data: Omit<Holding, 'id'>, existingId?: string) => void;
}

const EXCHANGE_OPTIONS = ['東証', 'NASDAQ', 'NYSE', '名証', 'その他'];

export function HoldingModal({
  open,
  editing,
  prefill,
  onClose,
  onSave,
}: HoldingModalProps) {
  const [name, setName] = useState('');
  const [symbol, setSymbol] = useState('');
  const [currency, setCurrency] = useState<Currency>('JPY');
  const [exchange, setExchange] = useState('東証');
  const [quantity, setQuantity] = useState('');
  const [avgCost, setAvgCost] = useState('');
  const [currentPrice, setCurrentPrice] = useState('');
  const [dayChange, setDayChange] = useState('0');
  const [updatedAt, setUpdatedAt] = useState('');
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
      setCurrency(editing.currency);
      setExchange(editing.exchange);
      setQuantity(String(editing.quantity));
      setAvgCost(String(editing.avgCost));
      setCurrentPrice(String(editing.currentPrice));
      setDayChange(String(editing.dayChange));
      setUpdatedAt(editing.updatedAt);
      setSourceUrl(editing.sourceUrl ?? '');
    } else if (prefill) {
      const q = prefill.quote;
      const inferredCurrency: Currency = q.currency ?? 'JPY';
      setName(q.name ?? '');
      setSymbol(q.symbol ?? '');
      setCurrency(inferredCurrency);
      setExchange(inferredCurrency === 'USD' ? 'NASDAQ' : '東証');
      setQuantity('100');
      setAvgCost(q.price !== undefined ? String(q.price) : '');
      setCurrentPrice(q.price !== undefined ? String(q.price) : '');
      setDayChange(q.change !== undefined ? String(q.change) : '0');
      setUpdatedAt(q.updatedAt ?? formatJstClock(new Date(), false));
      setSourceUrl(prefill.sourceUrl ?? '');
    } else {
      setName('');
      setSymbol('');
      setCurrency('JPY');
      setExchange('東証');
      setQuantity('');
      setAvgCost('');
      setCurrentPrice('');
      setDayChange('0');
      setUpdatedAt(formatJstClock(new Date(), false));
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
      if (q.currency) {
        setCurrency(q.currency);
        if (!editing) setExchange(q.currency === 'USD' ? 'NASDAQ' : '東証');
      }
      if (q.price !== undefined) {
        setCurrentPrice(String(q.price));
        if (!avgCost.trim()) setAvgCost(String(q.price));
      }
      if (q.change !== undefined) setDayChange(String(q.change));
      setUpdatedAt(q.updatedAt ?? formatJstClock(new Date(), false));

      setScrapeStatus({
        loading: false,
        message:
          q.price !== undefined
            ? `${q.sourceType} から価格情報を反映しました。`
            : 'ページは取得できましたが、価格タグが見つかりませんでした。手動で入力してください。',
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
    const trimmedSymbol = symbol.trim().toUpperCase();
    const qty = Number(quantity);
    const cost = Number(avgCost);
    const price = Number(currentPrice);
    const delta = Number(dayChange || '0');
    const trimmedUrl = sourceUrl.trim();

    if (!trimmedName) {
      setError('銘柄名を入力してください。');
      return;
    }
    if (!trimmedSymbol || trimmedSymbol.length > 20) {
      setError('ティッカーまたは証券コード（20文字以内）を入力してください。');
      return;
    }
    if (!Number.isFinite(qty) || qty <= 0) {
      setError('保有数は 0 より大きい数値を入力してください。');
      return;
    }
    if (!Number.isFinite(cost) || cost <= 0) {
      setError('取得単価は 0 より大きい数値を入力してください。');
      return;
    }
    if (!Number.isFinite(price) || price < 0) {
      setError('現在価格は 0 以上の数値を入力してください。');
      return;
    }
    if (!Number.isFinite(delta)) {
      setError('前日比は有効な数値を入力してください。');
      return;
    }
    if (trimmedUrl && !isSafeHttpsUrl(trimmedUrl)) {
      setError('取得元URLは https:// で始まる有効な形式で入力してください。');
      return;
    }

    onSave(
      {
        name: trimmedName.slice(0, 120),
        symbol: trimmedSymbol,
        currency,
        exchange: exchange.trim() || (currency === 'USD' ? 'NASDAQ' : '東証'),
        quantity: qty,
        avgCost: cost,
        currentPrice: price,
        dayChange: delta,
        updatedAt: updatedAt.trim() || formatJstClock(new Date(), false),
        sourceUrl: trimmedUrl || undefined,
      },
      editing?.id,
    );
  };

  const previewQty = Number(quantity);
  const previewCost = Number(avgCost);
  const previewPrice = Number(currentPrice);
  const showPreview =
    Number.isFinite(previewQty) &&
    previewQty > 0 &&
    Number.isFinite(previewCost) &&
    previewCost > 0 &&
    Number.isFinite(previewPrice) &&
    previewPrice >= 0;

  const previewValue = showPreview ? previewQty * previewPrice : 0;
  const previewPnl = showPreview ? previewValue - previewQty * previewCost : 0;
  const previewPnlPct = showPreview ? (previewPnl / (previewQty * previewCost)) * 100 : 0;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-labelledby="holding-modal-title"
      onClick={onClose}
    >
      <div
        className="animate-modal-enter w-full max-w-xl max-h-[90vh] overflow-y-auto rounded-xl border border-white/[0.12] bg-[#10131A] shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-white/[0.08] px-6 py-4">
          <h2 id="holding-modal-title" className="text-[16px] font-semibold text-[#F3F5F8]">
            {editing ? '保有銘柄を編集' : '保有銘柄を追加'}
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
          {/* Optional URL auto-fill */}
          <div className="space-y-1.5 border-b border-white/[0.07] pb-5">
            <label
              htmlFor="holding-source-url"
              className="block text-[12px] font-medium text-[#9AA3B2]"
            >
              取得元URL（任意 · JSON-LD / Meta タグから自動入力）
            </label>
            <div className="flex gap-2">
              <input
                id="holding-source-url"
                type="url"
                value={sourceUrl}
                onChange={(e) => setSourceUrl(e.target.value)}
                placeholder="https://finance.yahoo.co.jp/quote/7203.T"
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
                htmlFor="holding-name"
                className="block text-[12px] font-medium text-[#C5CCD8] mb-1.5"
              >
                銘柄名
              </label>
              <input
                id="holding-name"
                type="text"
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="例: トヨタ自動車 / NVIDIA"
                className="app-input h-10 w-full rounded-lg px-3 text-[13.5px]"
              />
            </div>

            <div>
              <label
                htmlFor="holding-symbol"
                className="block text-[12px] font-medium text-[#C5CCD8] mb-1.5"
              >
                証券コード / ティッカー
              </label>
              <input
                id="holding-symbol"
                type="text"
                required
                value={symbol}
                onChange={(e) => setSymbol(e.target.value)}
                placeholder="例: 7203 / NVDA"
                className="app-input h-10 w-full rounded-lg px-3 font-mono text-[13.5px]"
              />
            </div>

            <div>
              <label
                htmlFor="holding-exchange"
                className="block text-[12px] font-medium text-[#C5CCD8] mb-1.5"
              >
                市場
              </label>
              <select
                id="holding-exchange"
                value={exchange}
                onChange={(e) => setExchange(e.target.value)}
                className="app-input h-10 w-full rounded-lg px-3 text-[13.5px]"
              >
                {EXCHANGE_OPTIONS.map((opt) => (
                  <option key={opt} value={opt} className="bg-[#10131A]">
                    {opt}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <span className="block text-[12px] font-medium text-[#C5CCD8] mb-1.5">通貨</span>
              <div className="grid h-10 grid-cols-2 rounded-lg border border-white/[0.1] bg-[#0B0E14] p-0.5">
                {(['JPY', 'USD'] as const).map((curr) => (
                  <button
                    key={curr}
                    type="button"
                    onClick={() => {
                      setCurrency(curr);
                      if (!editing) {
                        setExchange(curr === 'USD' ? 'NASDAQ' : '東証');
                      }
                    }}
                    className={`rounded-md text-[12.5px] font-medium transition-colors ${
                      currency === curr
                        ? 'bg-white/[0.12] text-[#F3F5F8]'
                        : 'text-[#9AA3B2] hover:text-[#F3F5F8]'
                    }`}
                  >
                    {curr === 'JPY' ? 'JPY (¥)' : 'USD ($)'}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <label
                htmlFor="holding-qty"
                className="block text-[12px] font-medium text-[#C5CCD8] mb-1.5"
              >
                保有数
              </label>
              <input
                id="holding-qty"
                type="number"
                step="any"
                min="0"
                required
                value={quantity}
                onChange={(e) => setQuantity(e.target.value)}
                placeholder="100"
                className="app-input h-10 w-full rounded-lg px-3 font-mono text-[13.5px] tabular-nums"
              />
            </div>

            <div>
              <label
                htmlFor="holding-avg"
                className="block text-[12px] font-medium text-[#C5CCD8] mb-1.5"
              >
                取得単価（{currency}）
              </label>
              <input
                id="holding-avg"
                type="number"
                step="any"
                min="0"
                required
                value={avgCost}
                onChange={(e) => setAvgCost(e.target.value)}
                placeholder={currency === 'USD' ? '125.28' : '2038'}
                className="app-input h-10 w-full rounded-lg px-3 font-mono text-[13.5px] tabular-nums"
              />
            </div>

            <div>
              <label
                htmlFor="holding-price"
                className="block text-[12px] font-medium text-[#C5CCD8] mb-1.5"
              >
                現在価格（{currency}）
              </label>
              <input
                id="holding-price"
                type="number"
                step="any"
                min="0"
                required
                value={currentPrice}
                onChange={(e) => setCurrentPrice(e.target.value)}
                placeholder={currency === 'USD' ? '119.22' : '1834.5'}
                className="app-input h-10 w-full rounded-lg px-3 font-mono text-[13.5px] tabular-nums"
              />
            </div>

            <div>
              <label
                htmlFor="holding-change"
                className="block text-[12px] font-medium text-[#C5CCD8] mb-1.5"
              >
                前日比（{currency}）
              </label>
              <input
                id="holding-change"
                type="number"
                step="any"
                value={dayChange}
                onChange={(e) => setDayChange(e.target.value)}
                placeholder="0"
                className="app-input h-10 w-full rounded-lg px-3 font-mono text-[13.5px] tabular-nums"
              />
            </div>

            <div>
              <label
                htmlFor="holding-time"
                className="block text-[12px] font-medium text-[#C5CCD8] mb-1.5"
              >
                更新時刻
              </label>
              <input
                id="holding-time"
                type="text"
                value={updatedAt}
                onChange={(e) => setUpdatedAt(e.target.value)}
                placeholder="15:00"
                className="app-input h-10 w-full rounded-lg px-3 font-mono text-[13.5px] tabular-nums"
              />
            </div>
          </div>

          {showPreview && (
            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-white/[0.07] pt-4 text-[12.5px]">
              <span className="text-[#8B95A7]">試算プレビュー</span>
              <span className="font-mono tabular-nums text-[#E5E9F0]">
                評価額 {formatCurrency(previewValue, currency)}
                <span aria-hidden="true" className="mx-2 text-[#525B6B]">
                  ·
                </span>
                <span
                  className={
                    previewPnl > 0
                      ? 'text-[#34D399]'
                      : previewPnl < 0
                        ? 'text-[#FB7185]'
                        : 'text-[#9AA3B2]'
                  }
                >
                  損益 {formatCurrency(previewPnl, currency, { signed: true })} (
                  {formatPercent(previewPnlPct, { signed: true })})
                </span>
              </span>
            </div>
          )}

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
              {editing ? '変更を保存' : '銘柄を追加'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
