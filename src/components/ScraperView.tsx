import { useRef, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Download,
  Loader2,
  Plus,
  RotateCcw,
  Upload,
} from 'lucide-react';
import { SAMPLE_HTML_SNIPPET, SUPPORTED_SCRAPE_DOMAINS } from '../data/initialData.ts';
import type { ScrapedQuote } from '../types/portfolio.ts';
import { formatCurrency, formatPercent, formatPriceDelta } from '../utils/format.ts';
import { parseHtmlQuoteMetadata } from '../utils/scrapeParser.ts';

interface ScraperViewProps {
  onCreateHoldingFromQuote: (quote: ScrapedQuote, sourceUrl?: string) => void;
  onCreateWatchlistFromQuote: (quote: ScrapedQuote, sourceUrl?: string) => void;
  onExportJson: () => void;
  onImportJson: (file: File) => void;
  onRequestReset: () => void;
}

type ExtractMode = 'url' | 'html';

export function ScraperView({
  onCreateHoldingFromQuote,
  onCreateWatchlistFromQuote,
  onExportJson,
  onImportJson,
  onRequestReset,
}: ScraperViewProps) {
  const [mode, setMode] = useState<ExtractMode>('url');
  const [url, setUrl] = useState('');
  const [htmlInput, setHtmlInput] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<ScrapedQuote | null>(null);
  const [lastUrl, setLastUrl] = useState<string | undefined>(undefined);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const handleFetchUrl = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = url.trim();
    if (!trimmed) {
      setError('取得対象のURLを入力してください。');
      return;
    }

    setIsLoading(true);
    setError(null);
    setResult(null);

    try {
      const response = await fetch('/api/scrape', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ url: trimmed }),
      });
      const payload = (await response.json()) as { quote?: ScrapedQuote; error?: string };
      if (!response.ok || !payload.quote) {
        setError(payload.error ?? 'ページの取得に失敗しました。');
        return;
      }
      setResult(payload.quote);
      setLastUrl(trimmed);
    } catch {
      setError('サーバーへの通信に失敗しました。HTMLスニペット解析もお試しください。');
    } finally {
      setIsLoading(false);
    }
  };

  const handleParseSnippet = (e: React.FormEvent) => {
    e.preventDefault();
    if (!htmlInput.trim()) {
      setError('HTMLまたはJSON-LDを貼り付けてください。');
      return;
    }
    setError(null);
    setLastUrl(undefined);
    const parsed = parseHtmlQuoteMetadata(htmlInput);
    setResult(parsed);
  };

  const hasExtractedValue =
    result !== null &&
    (result.price !== undefined || Boolean(result.name) || Boolean(result.symbol));

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-[20px] font-semibold tracking-[-0.015em] text-[#F3F5F8]">
          データ取得（Yahoo Finance / JSON-LD / Meta タグ）
        </h1>
        <p className="mt-1 text-[13px] text-[#8B95A7]">
          Yahoo!ファイナンス（日本版）・Yahoo Finance（米国版）のページデータや、JSON-LD / Metaタグから価格情報を抽出して登録できます。
        </p>
      </div>

      {/* Extractor Panel */}
      <section className="app-surface rounded-xl p-6 space-y-5">
        <div
          role="tablist"
          aria-label="抽出方法"
          className="inline-flex h-9 items-center rounded-lg border border-white/[0.08] bg-[#0B0E14] p-0.5"
        >
          <button
            type="button"
            role="tab"
            aria-selected={mode === 'url'}
            onClick={() => {
              setMode('url');
              setError(null);
            }}
            className={`h-full rounded-md px-3 text-[12.5px] font-medium transition-colors whitespace-nowrap ${
              mode === 'url'
                ? 'bg-white/[0.11] text-[#F3F5F8]'
                : 'text-[#9AA3B2] hover:text-[#F3F5F8]'
            }`}
          >
            URLから抽出
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={mode === 'html'}
            onClick={() => {
              setMode('html');
              setError(null);
            }}
            className={`h-full rounded-md px-3 text-[12.5px] font-medium transition-colors whitespace-nowrap ${
              mode === 'html'
                ? 'bg-white/[0.11] text-[#F3F5F8]'
                : 'text-[#9AA3B2] hover:text-[#F3F5F8]'
            }`}
          >
            HTML / JSON-LD 貼り付け
          </button>
        </div>

        {mode === 'url' ? (
          <form onSubmit={handleFetchUrl} className="space-y-3">
            <label htmlFor="scrape-url" className="block text-[12.5px] font-medium text-[#C5CCD8]">
              対象ページURL（HTTPS）
            </label>
            <div className="flex flex-col sm:flex-row gap-2.5">
              <input
                id="scrape-url"
                type="url"
                value={url}
                onChange={(e) => setUrl(e.target.value)}
                placeholder="https://finance.yahoo.co.jp/quote/7203.T"
                className="app-input h-10 flex-1 rounded-lg px-3.5 font-mono text-[13px]"
              />
              <button
                type="submit"
                disabled={isLoading}
                className="inline-flex h-10 items-center justify-center gap-2 rounded-lg bg-[#F3F5F8] px-5 text-[13px] font-semibold text-[#090B0F] hover:bg-white disabled:opacity-60 transition-colors whitespace-nowrap shrink-0"
              >
                {isLoading && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
                <span>{isLoading ? '抽出中...' : '抽出テスト'}</span>
              </button>
            </div>
            <p className="text-[12px] leading-relaxed text-[#838D9F]">
              対応ドメイン:{' '}
              <span className="font-mono text-[#9AA3B2]">
                {SUPPORTED_SCRAPE_DOMAINS.join(' · ')}
              </span>
            </p>
          </form>
        ) : (
          <form onSubmit={handleParseSnippet} className="space-y-3">
            <div className="flex items-center justify-between gap-3">
              <label
                htmlFor="scrape-html"
                className="text-[12.5px] font-medium text-[#C5CCD8]"
              >
                HTMLまたはJSON-LDスニペット（ブラウザ内で即時解析）
              </label>
              <button
                type="button"
                onClick={() => {
                  setHtmlInput(SAMPLE_HTML_SNIPPET);
                  setError(null);
                }}
                className="text-[12px] font-medium text-[#93C5FD] hover:underline whitespace-nowrap"
              >
                サンプルを挿入
              </button>
            </div>
            <textarea
              id="scrape-html"
              rows={7}
              value={htmlInput}
              onChange={(e) => setHtmlInput(e.target.value)}
              placeholder='<script type="application/ld+json">{ ... }</script> または <meta property="og:title" ... />'
              className="app-input w-full rounded-lg p-3.5 font-mono text-[12px] leading-relaxed"
            />
            <div className="flex justify-end">
              <button
                type="submit"
                className="inline-flex h-10 items-center justify-center rounded-lg bg-[#F3F5F8] px-5 text-[13px] font-semibold text-[#090B0F] hover:bg-white transition-colors"
              >
                スニペットを解析
              </button>
            </div>
          </form>
        )}

        {error && (
          <div
            role="alert"
            className="flex items-start gap-2.5 rounded-lg border border-[#FB7185]/30 bg-[#FB7185]/10 px-4 py-3 text-[13px] text-[#FDA4AF]"
          >
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            <span>{error}</span>
          </div>
        )}

        {result && (
          <div className="border-t border-white/[0.08] pt-5 space-y-5">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div className="flex items-center gap-2 text-[13px]">
                <CheckCircle2
                  className={`h-4 w-4 shrink-0 ${
                    hasExtractedValue ? 'text-[#34D399]' : 'text-[#9AA3B2]'
                  }`}
                  aria-hidden="true"
                />
                <span className="font-medium text-[#F3F5F8]">
                  {hasExtractedValue
                    ? '構造化データを検出しました'
                    : '価格情報が見つかりませんでした'}
                </span>
                <span aria-hidden="true" className="text-[#525B6B]">
                  ·
                </span>
                <span className="text-[#8B95A7]">検出元: {result.sourceType}</span>
                {result.delayMinutes === 0 && (
                  <>
                    <span aria-hidden="true" className="text-[#525B6B]">
                      ·
                    </span>
                    <span className="text-[#34D399]">リアルタイム</span>
                  </>
                )}
                {typeof result.delayMinutes === 'number' && result.delayMinutes > 0 && (
                  <>
                    <span aria-hidden="true" className="text-[#525B6B]">
                      ·
                    </span>
                    <span className="text-[#9AA3B2]">{result.delayMinutes}分遅延</span>
                  </>
                )}
                <span aria-hidden="true" className="text-[#525B6B]">
                  ·
                </span>
                <span className="font-mono text-[#8B95A7] tabular-nums">
                  {result.entries.length}項目
                </span>
              </div>

              {hasExtractedValue && (
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => onCreateHoldingFromQuote(result, lastUrl)}
                    className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-[#F3F5F8] px-3.5 text-[12.5px] font-semibold text-[#090B0F] hover:bg-white transition-colors whitespace-nowrap"
                  >
                    <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>保有銘柄として登録</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => onCreateWatchlistFromQuote(result, lastUrl)}
                    className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-white/[0.12] px-3.5 text-[12.5px] font-medium text-[#E5E9F0] hover:bg-white/[0.06] transition-colors whitespace-nowrap"
                  >
                    <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>マーケットに追加</span>
                  </button>
                </div>
              )}
            </div>

            {/* Extracted Summary Row */}
            <div className="grid grid-cols-2 sm:grid-cols-5 gap-4 border-y border-white/[0.06] py-4 text-[13px]">
              <div className="col-span-2 sm:col-span-1">
                <span className="block text-[11px] text-[#838D9F]">銘柄名</span>
                <span className="mt-0.5 block font-medium text-[#F3F5F8] truncate">
                  {result.name ?? '—'}
                </span>
              </div>
              <div>
                <span className="block text-[11px] text-[#838D9F]">ティッカー</span>
                <span className="mt-0.5 block font-mono text-[#F3F5F8]">
                  {result.symbol ?? '—'}
                </span>
              </div>
              <div>
                <span className="block text-[11px] text-[#838D9F]">現在価格</span>
                <span className="mt-0.5 block font-mono font-semibold text-[#F3F5F8] tabular-nums">
                  {result.price !== undefined
                    ? formatCurrency(result.price, result.currency ?? 'JPY', { exactJpy: true })
                    : '—'}
                </span>
              </div>
              <div>
                <span className="block text-[11px] text-[#838D9F]">前日比</span>
                <span className="mt-0.5 block font-mono text-[#C5CCD8] tabular-nums">
                  {result.change !== undefined ? formatPriceDelta(result.change) : '—'}
                  {result.changePercent !== undefined
                    ? ` (${formatPercent(result.changePercent, { signed: true })})`
                    : ''}
                </span>
              </div>
              <div>
                <span className="block text-[11px] text-[#838D9F]">通貨</span>
                <span className="mt-0.5 block font-mono text-[#C5CCD8]">
                  {result.currency ?? '—'}
                </span>
              </div>
            </div>

            {result.entries.length > 0 && (
              <div>
                <p className="mb-2 text-[12px] font-medium text-[#9AA3B2]">検出されたメタデータ</p>
                <div className="max-h-64 overflow-y-auto rounded-lg border border-white/[0.07] bg-[#0B0E14] divide-y divide-white/[0.05] font-mono text-[11.5px]">
                  {result.entries.map((entry, idx) => (
                    <div
                      key={`${entry.source}-${entry.key}-${idx}`}
                      className="grid grid-cols-12 gap-3 px-3.5 py-2"
                    >
                      <span className="col-span-3 sm:col-span-2 text-[#838D9F]">
                        {entry.source}
                      </span>
                      <span className="col-span-4 sm:col-span-4 text-[#93C5FD] truncate">
                        {entry.key}
                      </span>
                      <span className="col-span-5 sm:col-span-6 text-[#D7DCE5] break-all">
                        {entry.value}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}
      </section>

      {/* Backup / Restore */}
      <section className="app-surface rounded-xl p-6 flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="text-[15px] font-semibold text-[#F3F5F8]">バックアップと復元</h2>
          <p className="mt-1 text-[12.5px] text-[#8B95A7]">
            保有銘柄とウォッチリストはこのブラウザに自動保存されます。JSON形式で書き出し・復元できます。
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={onExportJson}
            className="inline-flex h-10 items-center gap-1.5 rounded-lg border border-white/[0.1] bg-[#0B0E14] px-3.5 text-[12.5px] font-medium text-[#E5E9F0] hover:bg-white/[0.06] transition-colors whitespace-nowrap"
          >
            <Download className="h-3.5 w-3.5" aria-hidden="true" />
            <span>JSON書き出し</span>
          </button>

          <input
            ref={fileInputRef}
            type="file"
            accept="application/json,.json"
            className="hidden"
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (file) {
                onImportJson(file);
                e.target.value = '';
              }
            }}
          />
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="inline-flex h-10 items-center gap-1.5 rounded-lg border border-white/[0.1] bg-[#0B0E14] px-3.5 text-[12.5px] font-medium text-[#E5E9F0] hover:bg-white/[0.06] transition-colors whitespace-nowrap"
          >
            <Upload className="h-3.5 w-3.5" aria-hidden="true" />
            <span>JSON読み込み</span>
          </button>

          <button
            type="button"
            onClick={onRequestReset}
            className="inline-flex h-10 items-center gap-1.5 rounded-lg border border-white/[0.1] bg-[#0B0E14] px-3.5 text-[12.5px] font-medium text-[#FDA4AF] hover:bg-[#FB7185]/10 transition-colors whitespace-nowrap"
          >
            <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
            <span>初期データに戻す</span>
          </button>
        </div>
      </section>
    </div>
  );
}
