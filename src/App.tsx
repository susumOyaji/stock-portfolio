import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Eye, EyeOff, RefreshCw } from 'lucide-react';
import { AnalyticsView } from './components/AnalyticsView.tsx';
import { ConfirmDialog } from './components/ConfirmDialog.tsx';
import { HeroSummary } from './components/HeroSummary.tsx';
import { HoldingModal } from './components/HoldingModal.tsx';
import { HoldingsTable } from './components/HoldingsTable.tsx';
import { MarketStrip } from './components/MarketStrip.tsx';
import { MarketsView } from './components/MarketsView.tsx';
import { ScraperView } from './components/ScraperView.tsx';
import { TopBar } from './components/TopBar.tsx';
import { WatchlistModal } from './components/WatchlistModal.tsx';
import {
  INITIAL_HOLDINGS,
  INITIAL_LAST_UPDATED,
  INITIAL_REFRESH_INTERVAL,
  INITIAL_WATCHLIST,
  REFRESH_INTERVAL_OPTIONS,
  STORAGE_KEY,
  STORAGE_VERSION,
} from './data/initialData.ts';
import type {
  ActiveTab,
  BatchQuoteResult,
  DisplayCurrency,
  Holding,
  PersistedPortfolioState,
  RefreshInterval,
  ScrapedQuote,
  WatchlistItem,
} from './types/portfolio.ts';
import {
  computeHoldingMetrics,
  formatJstClock,
  getTokyoMarketSession,
  getUsdJpyRate,
  isSafeHttpsUrl,
} from './utils/format.ts';

function isValidHolding(raw: unknown): raw is Holding {
  if (!raw || typeof raw !== 'object') return false;
  const h = raw as Record<string, unknown>;
  return (
    typeof h.id === 'string' &&
    typeof h.symbol === 'string' &&
    typeof h.name === 'string' &&
    typeof h.exchange === 'string' &&
    (h.currency === 'JPY' || h.currency === 'USD') &&
    typeof h.quantity === 'number' &&
    Number.isFinite(h.quantity) &&
    h.quantity > 0 &&
    typeof h.avgCost === 'number' &&
    Number.isFinite(h.avgCost) &&
    h.avgCost > 0 &&
    typeof h.currentPrice === 'number' &&
    Number.isFinite(h.currentPrice) &&
    h.currentPrice >= 0 &&
    typeof h.dayChange === 'number' &&
    Number.isFinite(h.dayChange) &&
    typeof h.updatedAt === 'string'
  );
}

function isValidWatchlistItem(raw: unknown): raw is WatchlistItem {
  if (!raw || typeof raw !== 'object') return false;
  const w = raw as Record<string, unknown>;
  return (
    typeof w.id === 'string' &&
    typeof w.symbol === 'string' &&
    typeof w.name === 'string' &&
    (w.unit === 'JPY' || w.unit === 'USD' || w.unit === 'PTS' || w.unit === 'FX') &&
    typeof w.price === 'number' &&
    Number.isFinite(w.price) &&
    typeof w.change === 'number' &&
    Number.isFinite(w.change) &&
    typeof w.changePercent === 'number' &&
    Number.isFinite(w.changePercent)
  );
}

const VALID_INTERVALS = new Set<number>([0, 10, 15, 30, 60, 120, 300, 900]);

function loadInitialState(): PersistedPortfolioState {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) {
      return {
        version: STORAGE_VERSION,
        holdings: INITIAL_HOLDINGS,
        watchlist: INITIAL_WATCHLIST,
        refreshInterval: INITIAL_REFRESH_INTERVAL,
        lastUpdated: INITIAL_LAST_UPDATED,
      };
    }
    const parsed = JSON.parse(raw) as Partial<PersistedPortfolioState>;
    const holdings =
      Array.isArray(parsed.holdings) && parsed.holdings.every(isValidHolding)
        ? parsed.holdings.map((h) => ({
            ...h,
            sourceUrl: isSafeHttpsUrl(h.sourceUrl) ? h.sourceUrl : undefined,
          }))
        : INITIAL_HOLDINGS;
    const watchlist =
      Array.isArray(parsed.watchlist) &&
      parsed.watchlist.length > 0 &&
      parsed.watchlist.every(isValidWatchlistItem)
        ? parsed.watchlist.map((w) => ({
            ...w,
            sourceUrl: isSafeHttpsUrl(w.sourceUrl) ? w.sourceUrl : undefined,
          }))
        : INITIAL_WATCHLIST;
    const refreshInterval =
      typeof parsed.refreshInterval === 'number' && VALID_INTERVALS.has(parsed.refreshInterval)
        ? (parsed.refreshInterval as RefreshInterval)
        : INITIAL_REFRESH_INTERVAL;
    const lastUpdated =
      typeof parsed.lastUpdated === 'string' && parsed.lastUpdated.trim()
        ? parsed.lastUpdated
        : INITIAL_LAST_UPDATED;

    return {
      version: STORAGE_VERSION,
      holdings,
      watchlist,
      refreshInterval,
      lastUpdated,
    };
  } catch {
    return {
      version: STORAGE_VERSION,
      holdings: INITIAL_HOLDINGS,
      watchlist: INITIAL_WATCHLIST,
      refreshInterval: INITIAL_REFRESH_INTERVAL,
      lastUpdated: INITIAL_LAST_UPDATED,
    };
  }
}

function createId(prefix: string): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `${prefix}-${crypto.randomUUID().slice(0, 8)}`;
  }
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
}

type ConfirmState =
  | { type: 'delete-holding'; holding: Holding }
  | { type: 'delete-watchlist'; item: WatchlistItem }
  | { type: 'reset-all' }
  | null;

export default function App() {
  const [initial] = useState<PersistedPortfolioState>(loadInitialState);
  const [holdings, setHoldings] = useState<Holding[]>(initial.holdings);
  const [watchlist, setWatchlist] = useState<WatchlistItem[]>(initial.watchlist);
  const [refreshInterval, setRefreshInterval] = useState<RefreshInterval>(initial.refreshInterval);
  const [lastUpdated, setLastUpdated] = useState<string>(initial.lastUpdated);

  const [activeTab, setActiveTab] = useState<ActiveTab>('portfolio');
  const [displayCurrency, setDisplayCurrency] = useState<DisplayCurrency>('native');
  const [masked, setMasked] = useState(false);
  const [highlightedId, setHighlightedId] = useState<string | null>(null);
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [session, setSession] = useState(() => getTokyoMarketSession());

  const [holdingModal, setHoldingModal] = useState<{
    open: boolean;
    editing: Holding | null;
    prefill?: { quote: ScrapedQuote; sourceUrl?: string } | null;
  }>({ open: false, editing: null });

  const [watchlistModal, setWatchlistModal] = useState<{
    open: boolean;
    editing: WatchlistItem | null;
    prefill?: { quote: ScrapedQuote; sourceUrl?: string } | null;
  }>({ open: false, editing: null });

  const [confirmState, setConfirmState] = useState<ConfirmState>(null);
  const [toast, setToast] = useState<{ message: string; tone: 'info' | 'error' } | null>(null);
  const toastTimerRef = useRef<number | null>(null);

  const showToast = useCallback((message: string, tone: 'info' | 'error' = 'info') => {
    setToast({ message, tone });
    if (toastTimerRef.current !== null) {
      window.clearTimeout(toastTimerRef.current);
    }
    toastTimerRef.current = window.setTimeout(() => {
      setToast(null);
    }, 3600);
  }, []);

  useEffect(() => {
    return () => {
      if (toastTimerRef.current !== null) {
        window.clearTimeout(toastTimerRef.current);
      }
    };
  }, []);

  // Persist to localStorage
  useEffect(() => {
    const payload: PersistedPortfolioState = {
      version: STORAGE_VERSION,
      holdings,
      watchlist,
      refreshInterval,
      lastUpdated,
    };
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(payload));
    } catch {
      // Ignore storage quota errors
    }
  }, [holdings, watchlist, refreshInterval, lastUpdated]);

  // Keep Tokyo session label accurate
  useEffect(() => {
    const timer = window.setInterval(() => {
      setSession(getTokyoMarketSession());
    }, 60_000);
    return () => window.clearInterval(timer);
  }, []);

  const holdingsRef = useRef(holdings);
  const watchlistRef = useRef(watchlist);
  const refreshingRef = useRef(isRefreshing);
  const hasFetchedInitialRef = useRef(false);
  holdingsRef.current = holdings;
  watchlistRef.current = watchlist;
  refreshingRef.current = isRefreshing;

  const handleRefreshAll = useCallback(
    async (silent = false) => {
      if (refreshingRef.current) return;
      const items = [
        ...watchlistRef.current.map((w) => ({
          id: `w:${w.id}`,
          symbol: w.symbol,
          sourceUrl: w.sourceUrl,
        })),
        ...holdingsRef.current.map((h) => ({
          id: `h:${h.id}`,
          symbol: h.symbol,
          sourceUrl: h.sourceUrl,
        })),
      ].slice(0, 30);

      if (items.length === 0) return;

      setIsRefreshing(true);
      try {
        const res = await fetch('/api/quotes', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ items }),
        });

        if (!res.ok) {
          if (!silent) {
            showToast('最新価格を取得できませんでした（既存値を保持しています）。', 'error');
          }
          return;
        }

        const payload = (await res.json()) as { results?: BatchQuoteResult[] };
        const resultMap = new Map<string, BatchQuoteResult>();
        for (const r of payload.results ?? []) {
          resultMap.set(r.id, r);
        }

        const updatedCount = items.reduce((count, item) => {
          const r = resultMap.get(item.id);
          return r?.ok && typeof r.price === 'number' && Number.isFinite(r.price)
            ? count + 1
            : count;
        }, 0);

        const nowHm = formatJstClock(new Date(), false);

        if (updatedCount > 0) {
          setWatchlist((prev) =>
            prev.map((w) => {
              const r = resultMap.get(`w:${w.id}`);
              if (!r?.ok || typeof r.price !== 'number' || !Number.isFinite(r.price)) return w;
              const nextChange =
                typeof r.change === 'number' && Number.isFinite(r.change) ? r.change : w.change;
              const nextPct =
                typeof r.changePercent === 'number' && Number.isFinite(r.changePercent)
                  ? r.changePercent
                  : w.changePercent;
              return {
                ...w,
                price: r.price,
                change: nextChange,
                changePercent: nextPct,
                updatedAt: r.updatedAt ?? nowHm,
                delayMinutes: r.delayMinutes,
                quoteSource: r.sourceType ?? w.quoteSource,
              };
            }),
          );

          setHoldings((prev) =>
            prev.map((h) => {
              const r = resultMap.get(`h:${h.id}`);
              if (!r?.ok || typeof r.price !== 'number' || !Number.isFinite(r.price)) return h;
              return {
                ...h,
                currentPrice: r.price,
                dayChange:
                  typeof r.change === 'number' && Number.isFinite(r.change)
                    ? r.change
                    : h.dayChange,
                updatedAt: r.updatedAt ?? nowHm,
                delayMinutes: r.delayMinutes,
                quoteSource: r.sourceType ?? h.quoteSource,
              };
            }),
          );

          setLastUpdated(formatJstClock(new Date(), true));
          if (!silent) {
            showToast(
              updatedCount === items.length
                ? `${updatedCount}件の最新価格を更新しました。`
                : `${updatedCount} / ${items.length}件を更新しました（その他は既存値を保持）。`,
            );
          }
        } else if (!silent) {
          showToast('外部サイトから価格を取得できませんでした（既存値を保持しています）。', 'error');
        }
      } catch {
        if (!silent) {
          showToast('更新中に通信エラーが発生しました（既存値を保持しています）。', 'error');
        }
      } finally {
        setIsRefreshing(false);
      }
    },
    [showToast],
  );

  // Fetch live Yahoo Finance quotes once when the page opens
  useEffect(() => {
    if (hasFetchedInitialRef.current) return;
    hasFetchedInitialRef.current = true;
    void handleRefreshAll(true);
  }, [handleRefreshAll]);

  // Auto-refresh scheduler (pauses while tab is hidden, refreshes once on return)
  useEffect(() => {
    if (refreshInterval <= 0) return;
    const timer = window.setInterval(() => {
      if (!document.hidden) {
        void handleRefreshAll(true);
      }
    }, refreshInterval * 1000);

    const onVisibilityChange = () => {
      if (!document.hidden) {
        void handleRefreshAll(true);
      }
    };
    document.addEventListener('visibilitychange', onVisibilityChange);

    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisibilityChange);
    };
  }, [refreshInterval, handleRefreshAll]);

  const usdJpy = useMemo(() => getUsdJpyRate(watchlist), [watchlist]);
  const { items: holdingMetrics, summary } = useMemo(
    () => computeHoldingMetrics(holdings, usdJpy),
    [holdings, usdJpy],
  );

  const freshnessSummary = useMemo(() => {
    const all = [...watchlist, ...holdings];
    let realtime = 0;
    let delayed = 0;
    for (const item of all) {
      if (item.delayMinutes === 0) realtime += 1;
      else if (typeof item.delayMinutes === 'number' && item.delayMinutes > 0) delayed += 1;
    }
    return { realtime, delayed, hasData: realtime > 0 || delayed > 0 };
  }, [watchlist, holdings]);

  const handleSaveHolding = (data: Omit<Holding, 'id'>, existingId?: string) => {
    if (existingId) {
      setHoldings((prev) => prev.map((h) => (h.id === existingId ? { ...data, id: existingId } : h)));
      showToast(`${data.name} を更新しました。`);
    } else {
      const created: Holding = { ...data, id: createId('h') };
      setHoldings((prev) => [...prev, created]);
      setActiveTab('portfolio');
      showToast(`${data.name} を追加しました。`);
    }
    setHoldingModal({ open: false, editing: null });
  };

  const handleSaveWatchlist = (data: Omit<WatchlistItem, 'id'>, existingId?: string) => {
    if (existingId) {
      setWatchlist((prev) =>
        prev.map((w) => (w.id === existingId ? { ...data, id: existingId } : w)),
      );
      showToast(`${data.name} を更新しました。`);
    } else {
      const created: WatchlistItem = { ...data, id: createId('wl') };
      setWatchlist((prev) => [...prev, created]);
      showToast(`${data.name} をウォッチリストに追加しました。`);
    }
    setWatchlistModal({ open: false, editing: null });
  };

  const handleMoveWatchlist = (index: number, direction: -1 | 1) => {
    setWatchlist((prev) => {
      const target = index + direction;
      if (target < 0 || target >= prev.length) return prev;
      const next = [...prev];
      const [moved] = next.splice(index, 1);
      next.splice(target, 0, moved);
      return next;
    });
  };

  const handleConfirmAction = () => {
    if (!confirmState) return;
    if (confirmState.type === 'delete-holding') {
      setHoldings((prev) => prev.filter((h) => h.id !== confirmState.holding.id));
      if (expandedId === confirmState.holding.id) setExpandedId(null);
      showToast(`${confirmState.holding.name} を削除しました。`);
    } else if (confirmState.type === 'delete-watchlist') {
      setWatchlist((prev) => prev.filter((w) => w.id !== confirmState.item.id));
      showToast(`${confirmState.item.name} を削除しました。`);
    } else if (confirmState.type === 'reset-all') {
      setHoldings(INITIAL_HOLDINGS);
      setWatchlist(INITIAL_WATCHLIST);
      setRefreshInterval(INITIAL_REFRESH_INTERVAL);
      setLastUpdated(INITIAL_LAST_UPDATED);
      setExpandedId(null);
      showToast('初期ポートフォリオデータに戻しました。');
    }
    setConfirmState(null);
  };

  const handleExportJson = () => {
    const payload: PersistedPortfolioState = {
      version: STORAGE_VERSION,
      holdings,
      watchlist,
      refreshInterval,
      lastUpdated,
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const objectUrl = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = objectUrl;
    link.download = `stock-portfolio-${new Date().toISOString().slice(0, 10)}.json`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(objectUrl);
    showToast('ポートフォリオデータを書き出しました。');
  };

  const handleImportJson = async (file: File) => {
    if (file.size > 1_000_000) {
      showToast('ファイルサイズが大きすぎます（1MB以下を指定してください）。', 'error');
      return;
    }
    try {
      const text = await file.text();
      const parsed = JSON.parse(text) as Partial<PersistedPortfolioState>;
      if (!Array.isArray(parsed.holdings) || !parsed.holdings.every(isValidHolding)) {
        showToast('保有銘柄データの形式が正しくありません。', 'error');
        return;
      }
      if (
        !Array.isArray(parsed.watchlist) ||
        parsed.watchlist.length === 0 ||
        !parsed.watchlist.every(isValidWatchlistItem)
      ) {
        showToast('ウォッチリストデータの形式が正しくありません。', 'error');
        return;
      }
      setHoldings(
        parsed.holdings.map((h) => ({
          ...h,
          sourceUrl: isSafeHttpsUrl(h.sourceUrl) ? h.sourceUrl : undefined,
        })),
      );
      setWatchlist(
        parsed.watchlist.map((w) => ({
          ...w,
          sourceUrl: isSafeHttpsUrl(w.sourceUrl) ? w.sourceUrl : undefined,
        })),
      );
      if (typeof parsed.refreshInterval === 'number' && VALID_INTERVALS.has(parsed.refreshInterval)) {
        setRefreshInterval(parsed.refreshInterval as RefreshInterval);
      }
      if (typeof parsed.lastUpdated === 'string' && parsed.lastUpdated.trim()) {
        setLastUpdated(parsed.lastUpdated.trim().slice(0, 20));
      }
      showToast(`${parsed.holdings.length}銘柄のデータを読み込みました。`);
    } catch {
      showToast('JSONファイルの解析に失敗しました。', 'error');
    }
  };

  const handleSelectAllocationHolding = (id: string) => {
    setExpandedId((prev) => (prev === id ? null : id));
    const el = document.getElementById(`holding-row-${id}`);
    el?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  };

  return (
    <div id="top" className="min-h-screen flex flex-col">
      <TopBar
        activeTab={activeTab}
        onTabChange={setActiveTab}
        onAddHolding={() => setHoldingModal({ open: true, editing: null })}
      />

      <main className="mx-auto w-full max-w-[1320px] flex-1 px-4 pt-5 pb-12 sm:px-6 lg:px-8 space-y-5">
        {activeTab === 'portfolio' && (
          <>
            <MarketStrip
              items={watchlist}
              onEditItem={(item) => setWatchlistModal({ open: true, editing: item })}
              isRefreshing={isRefreshing}
            />

            {/* Calm inline session metadata & refresh controls */}
            <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 text-[12.5px]">
              <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[#8B95A7]">
                <span className={session.isOpen ? 'font-medium text-[#34D399]' : 'text-[#9AA3B2]'}>
                  {session.labelJa}
                </span>
                <span aria-hidden="true" className="text-[#4D5666]">
                  ·
                </span>
                <span className="font-mono text-[12px] tabular-nums">
                  最終更新 {lastUpdated}
                </span>
                <span aria-hidden="true" className="text-[#4D5666]">
                  ·
                </span>
                <span className="font-mono text-[12px] tabular-nums">
                  USD/JPY {usdJpy.toFixed(2)}
                </span>
                {freshnessSummary.hasData && (
                  <>
                    <span aria-hidden="true" className="text-[#4D5666]">
                      ·
                    </span>
                    <span
                      className="text-[12px] text-[#8B95A7] tabular-nums"
                      title="日本株・FX・NYダウ・NASDAQ・S&P500はYahoo Financeからリアルタイム取得、日経平均・米国個別株は提供元の遅延仕様に準拠します"
                    >
                      Yahoo Finance（リアルタイム {freshnessSummary.realtime}
                      {freshnessSummary.delayed > 0 ? ` · 遅延 ${freshnessSummary.delayed}` : ''}）
                    </span>
                  </>
                )}
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setMasked((prev) => !prev)}
                  aria-label={masked ? '金額を表示する' : '金額を非表示にする'}
                  aria-pressed={masked}
                  title={masked ? '金額を表示' : '金額を隠す'}
                  className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-white/[0.08] bg-[#10131A] text-[#9AA3B2] hover:border-white/[0.16] hover:text-[#F3F5F8] transition-colors focus-visible:outline-2 focus-visible:outline-[#60A5FA]"
                >
                  {masked ? (
                    <EyeOff className="h-3.5 w-3.5" aria-hidden="true" />
                  ) : (
                    <Eye className="h-3.5 w-3.5" aria-hidden="true" />
                  )}
                </button>

                <select
                  aria-label="自動更新間隔"
                  value={refreshInterval}
                  onChange={(e) => setRefreshInterval(Number(e.target.value) as RefreshInterval)}
                  className="app-input h-8 rounded-lg px-2.5 text-[12px] font-medium text-[#D7DCE5]"
                >
                  {REFRESH_INTERVAL_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value} className="bg-[#10131A]">
                      {opt.value === 0 ? '更新: 手動' : `自動: ${opt.label}`}
                    </option>
                  ))}
                </select>

                <button
                  type="button"
                  onClick={() => void handleRefreshAll(false)}
                  disabled={isRefreshing}
                  className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-white/[0.1] bg-[#10131A] px-3 text-[12px] font-medium text-[#E5E9F0] hover:border-white/[0.18] hover:bg-white/[0.05] disabled:opacity-55 transition-colors whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-[#60A5FA]"
                >
                  <RefreshCw
                    className={`h-3.5 w-3.5 ${isRefreshing ? 'animate-spin' : ''}`}
                    aria-hidden="true"
                  />
                  <span>{isRefreshing ? '更新中' : '更新'}</span>
                </button>
              </div>
            </div>

            <HeroSummary
              summary={summary}
              metrics={holdingMetrics}
              masked={masked}
              highlightedId={highlightedId}
              onHighlightHolding={setHighlightedId}
              onSelectHolding={handleSelectAllocationHolding}
              isRefreshing={isRefreshing}
            />

            <HoldingsTable
              metrics={holdingMetrics}
              usdJpy={usdJpy}
              masked={masked}
              displayCurrency={displayCurrency}
              onDisplayCurrencyChange={setDisplayCurrency}
              highlightedId={highlightedId}
              expandedId={expandedId}
              onToggleExpand={(id) => setExpandedId((prev) => (prev === id ? null : id))}
              onEdit={(holding) => setHoldingModal({ open: true, editing: holding })}
              onDelete={(holding) => setConfirmState({ type: 'delete-holding', holding })}
              onAdd={() => setHoldingModal({ open: true, editing: null })}
              isRefreshing={isRefreshing}
            />
          </>
        )}

        {activeTab === 'analytics' && (
          <AnalyticsView
            metrics={holdingMetrics}
            summary={summary}
            usdJpy={usdJpy}
            masked={masked}
            onAddHolding={() => setHoldingModal({ open: true, editing: null })}
          />
        )}

        {activeTab === 'markets' && (
          <MarketsView
            items={watchlist}
            isRefreshing={isRefreshing}
            onRefreshAll={() => void handleRefreshAll(false)}
            onAdd={() => setWatchlistModal({ open: true, editing: null })}
            onEdit={(item) => setWatchlistModal({ open: true, editing: item })}
            onDelete={(item) => setConfirmState({ type: 'delete-watchlist', item })}
            onMove={handleMoveWatchlist}
          />
        )}

        {activeTab === 'scraper' && (
          <ScraperView
            onCreateHoldingFromQuote={(quote, sourceUrl) =>
              setHoldingModal({ open: true, editing: null, prefill: { quote, sourceUrl } })
            }
            onCreateWatchlistFromQuote={(quote, sourceUrl) =>
              setWatchlistModal({ open: true, editing: null, prefill: { quote, sourceUrl } })
            }
            onExportJson={handleExportJson}
            onImportJson={(file) => void handleImportJson(file)}
            onRequestReset={() => setConfirmState({ type: 'reset-all' })}
          />
        )}
      </main>

      <HoldingModal
        open={holdingModal.open}
        editing={holdingModal.editing}
        prefill={holdingModal.prefill}
        onClose={() => setHoldingModal({ open: false, editing: null })}
        onSave={handleSaveHolding}
      />

      <WatchlistModal
        open={watchlistModal.open}
        editing={watchlistModal.editing}
        prefill={watchlistModal.prefill}
        onClose={() => setWatchlistModal({ open: false, editing: null })}
        onSave={handleSaveWatchlist}
      />

      <ConfirmDialog
        open={confirmState !== null}
        title={
          confirmState?.type === 'delete-holding'
            ? '保有銘柄を削除しますか？'
            : confirmState?.type === 'delete-watchlist'
              ? 'ウォッチ銘柄を削除しますか？'
              : '初期データに戻しますか？'
        }
        description={
          confirmState?.type === 'delete-holding'
            ? `${confirmState.holding.name}（${confirmState.holding.symbol}）をポートフォリオから削除します。`
            : confirmState?.type === 'delete-watchlist'
              ? `${confirmState.item.name}（${confirmState.item.symbol}）をウォッチリストから削除します。`
              : '現在保存されている保有銘柄・ウォッチリスト・更新設定を初期状態に戻します。必要に応じて先にJSON書き出しを行ってください。'
        }
        confirmLabel={confirmState?.type === 'reset-all' ? '初期状態に戻す' : '削除する'}
        onCancel={() => setConfirmState(null)}
        onConfirm={handleConfirmAction}
      />

      {toast && (
        <div
          role="status"
          aria-live="polite"
          className={`fixed bottom-5 right-5 z-50 max-w-sm rounded-lg border px-4 py-3 text-[13px] shadow-xl animate-modal-enter ${
            toast.tone === 'error'
              ? 'border-[#FB7185]/35 bg-[#191116] text-[#FECDD3]'
              : 'border-white/[0.14] bg-[#151A24] text-[#F3F5F8]'
          }`}
        >
          {toast.message}
        </div>
      )}
    </div>
  );
}
