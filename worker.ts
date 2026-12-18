import { parseHtmlQuoteMetadata } from './src/utils/scrapeParser.ts';
import type { BatchQuoteResult, ScrapedQuote } from './src/types/portfolio.ts';

interface AssetFetcher {
  fetch(input: Request | URL | string, init?: RequestInit): Promise<Response>;
}

export interface Env {
  ASSETS?: AssetFetcher;
}

const FETCH_TIMEOUT_MS = 8500;
const MAX_REQUEST_BODY_BYTES = 64 * 1024;
const MAX_BODY_BYTES = 3 * 1024 * 1024;
const MAX_REDIRECTS = 2;
const MAX_BATCH_SYMBOLS = 30;
// Keep outbound concurrency under Cloudflare Workers' 6 simultaneous connections limit.
const FETCH_CONCURRENCY = 4;
const SYMBOL_PATTERN = /^[A-Za-z0-9.\-^=]{1,20}$/;

const ALLOWED_HOSTS = new Set<string>([
  'finance.yahoo.co.jp',
  'finance.yahoo.com',
  'query1.finance.yahoo.com',
  'query2.finance.yahoo.com',
  'www.google.com',
  'kabutan.jp',
  'minkabu.jp',
  'www.nikkei.com',
  'www.bloomberg.co.jp',
  'www.bloomberg.com',
  'www.investing.com',
  'jp.investing.com',
  'www.tradingview.com',
  'jp.tradingview.com',
  'stockanalysis.com',
  'www.marketwatch.com',
  'www.reuters.com',
  'jp.reuters.com',
  'shikiho.toyokeizai.net',
]);

class SafeFetchError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SafeFetchError';
  }
}

// Per-isolate in-memory rate limiter. For global enforcement across edge locations,
// configure a Cloudflare WAF Rate Limiting rule on /api/*.
const rateBuckets = new Map<string, { count: number; resetAt: number }>();
const RATE_WINDOW_MS = 60_000;
const RATE_LIMIT_MAX = 60;

function checkRateLimit(request: Request): boolean {
  const key = request.headers.get('cf-connecting-ip')?.trim() || 'local';
  const now = Date.now();
  const current = rateBuckets.get(key);
  if (!current || now > current.resetAt) {
    rateBuckets.set(key, { count: 1, resetAt: now + RATE_WINDOW_MS });
    if (rateBuckets.size > 1000) {
      for (const [k, v] of rateBuckets) {
        if (now > v.resetAt) rateBuckets.delete(k);
      }
    }
    return true;
  }
  if (current.count >= RATE_LIMIT_MAX) {
    return false;
  }
  current.count += 1;
  return true;
}

function jsonResponse(
  payload: unknown,
  status = 200,
  extraHeaders?: Record<string, string>,
): Response {
  return new Response(JSON.stringify(payload), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
      ...extraHeaders,
    },
  });
}

function isSameOriginOrOmitted(request: Request, requestUrl: URL): boolean {
  const origin = request.headers.get('origin');
  if (!origin) return true;
  try {
    return new URL(origin).origin === requestUrl.origin;
  } catch {
    return false;
  }
}

async function readBoundedBytes(
  stream: ReadableStream<Uint8Array>,
  maxBytes: number,
  onLimitExceeded: () => Error,
): Promise<Uint8Array> {
  const reader = stream.getReader();
  const chunks: Uint8Array[] = [];
  let totalBytes = 0;

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!value || value.byteLength === 0) continue;
      totalBytes += value.byteLength;
      if (totalBytes > maxBytes) {
        await reader.cancel().catch(() => undefined);
        throw onLimitExceeded();
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }

  const merged = new Uint8Array(totalBytes);
  let offset = 0;
  for (const chunk of chunks) {
    merged.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return merged;
}

async function readJsonBody(
  request: Request,
): Promise<{ ok: true; data: Record<string, unknown> } | { ok: false; response: Response }> {
  const contentLengthHeader = request.headers.get('content-length');
  if (contentLengthHeader !== null) {
    const declared = Number(contentLengthHeader);
    if (Number.isFinite(declared) && declared > MAX_REQUEST_BODY_BYTES) {
      return {
        ok: false,
        response: jsonResponse({ error: 'リクエストサイズが上限を超えています。' }, 413),
      };
    }
  }

  if (!request.body) {
    return {
      ok: false,
      response: jsonResponse({ error: 'リクエストボディが空です。' }, 400),
    };
  }

  let rawBytes: Uint8Array;
  try {
    rawBytes = await readBoundedBytes(
      request.body,
      MAX_REQUEST_BODY_BYTES,
      () => new SafeFetchError('PAYLOAD_TOO_LARGE'),
    );
  } catch (err) {
    if (err instanceof SafeFetchError && err.message === 'PAYLOAD_TOO_LARGE') {
      return {
        ok: false,
        response: jsonResponse({ error: 'リクエストサイズが上限を超えています。' }, 413),
      };
    }
    return {
      ok: false,
      response: jsonResponse({ error: 'リクエストの読み込みに失敗しました。' }, 400),
    };
  }

  try {
    const text = new TextDecoder('utf-8', { fatal: false }).decode(rawBytes);
    const parsed: unknown = JSON.parse(text);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return {
        ok: false,
        response: jsonResponse({ error: 'JSONオブジェクト形式で送信してください。' }, 400),
      };
    }
    return { ok: true, data: parsed as Record<string, unknown> };
  } catch {
    return {
      ok: false,
      response: jsonResponse({ error: 'JSONの形式が正しくありません。' }, 400),
    };
  }
}

function isIpLiteralOrLocalHost(hostname: string): boolean {
  if (
    hostname === 'localhost' ||
    hostname.endsWith('.localhost') ||
    hostname.endsWith('.local') ||
    hostname.endsWith('.internal')
  ) {
    return true;
  }
  if (hostname.startsWith('[') || hostname.includes(':')) return true;
  if (/^\d+(?:\.\d+){0,3}$/.test(hostname)) return true;
  return false;
}

// Cloudflare Workers runs on the Web Fetch runtime (without node:dns IP pinning) and blocks
// requests to private/loopback networks at the platform layer. Enforce a strict allowlist of
// exact HTTPS hostnames and re-validate every redirect hop.
function validateOutboundUrl(rawUrl: string): URL {
  const trimmed = rawUrl.trim();
  if (!trimmed || trimmed.includes('\\')) {
    throw new SafeFetchError('有効なURL形式で入力してください。');
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new SafeFetchError('有効なURL形式で入力してください。');
  }

  if (parsed.protocol !== 'https:') {
    throw new SafeFetchError('https:// で始まるURLのみ指定できます。');
  }
  if (parsed.username || parsed.password) {
    throw new SafeFetchError('認証情報を含むURLは指定できません。');
  }
  if (parsed.port && parsed.port !== '443') {
    throw new SafeFetchError('標準ポート（443）のURLのみ指定できます。');
  }

  const hostname = parsed.hostname.toLowerCase();
  if (isIpLiteralOrLocalHost(hostname) || !ALLOWED_HOSTS.has(hostname)) {
    throw new SafeFetchError('対応している金融情報サイトのドメインを指定してください。');
  }
  if (hostname === 'www.google.com' && !parsed.pathname.startsWith('/finance/')) {
    throw new SafeFetchError('Googleは www.google.com/finance/ 配下のみ対応しています。');
  }

  return parsed;
}

async function fetchWithTimeout(url: string, accept: string, controller: AbortController): Promise<Response> {
  try {
    return await fetch(url, {
      method: 'GET',
      redirect: 'manual',
      credentials: 'omit',
      signal: controller.signal,
      headers: {
        'User-Agent':
          'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
        Accept: accept,
        'Accept-Language': 'ja,en-US;q=0.9,en;q=0.8',
        'Cache-Control': 'no-cache',
      },
    });
  } catch (err) {
    if (err instanceof Error && err.name === 'AbortError') {
      throw new SafeFetchError('取得先からの応答がタイムアウトしました。');
    }
    throw new SafeFetchError('取得先へ接続できませんでした。');
  }
}

async function safeFetchText(initialUrl: string, accept: string): Promise<string> {
  let currentUrl = initialUrl;

  for (let hop = 0; hop <= MAX_REDIRECTS; hop += 1) {
    const validated = validateOutboundUrl(currentUrl);
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);

    try {
      const response = await fetchWithTimeout(validated.toString(), accept, controller);
      const status = response.status;

      if (status >= 300 && status < 400) {
        const location = response.headers.get('location');
        await response.body?.cancel().catch(() => undefined);
        if (!location || hop === MAX_REDIRECTS) {
          throw new SafeFetchError('リダイレクト先を取得できませんでした。');
        }
        try {
          currentUrl = new URL(location, validated).toString();
        } catch {
          throw new SafeFetchError('リダイレクト先のURLが不正です。');
        }
        continue;
      }

      if (status < 200 || status >= 300) {
        await response.body?.cancel().catch(() => undefined);
        throw new SafeFetchError(`取得先から応答エラー（HTTP ${status}）が返されました。`);
      }

      const contentLength = Number(response.headers.get('content-length') ?? '0');
      if (Number.isFinite(contentLength) && contentLength > MAX_BODY_BYTES) {
        await response.body?.cancel().catch(() => undefined);
        throw new SafeFetchError('レスポンスサイズが上限を超えています。');
      }

      if (!response.body) {
        return '';
      }

      try {
        const bytes = await readBoundedBytes(
          response.body,
          MAX_BODY_BYTES,
          () => new SafeFetchError('レスポンスサイズが上限を超えています。'),
        );
        return new TextDecoder('utf-8', { fatal: false }).decode(bytes);
      } catch (err) {
        if (err instanceof SafeFetchError) throw err;
        if (err instanceof Error && err.name === 'AbortError') {
          throw new SafeFetchError('取得先からの応答がタイムアウトしました。');
        }
        throw new SafeFetchError('応答の受信中にエラーが発生しました。');
      }
    } finally {
      clearTimeout(timer);
    }
  }

  throw new SafeFetchError('ページの取得に失敗しました。');
}

function formatJstHm(epochSeconds?: number): string {
  const date =
    typeof epochSeconds === 'number' && Number.isFinite(epochSeconds)
      ? new Date(epochSeconds * 1000)
      : new Date();
  return new Intl.DateTimeFormat('ja-JP', {
    timeZone: 'Asia/Tokyo',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).format(date);
}

function normalizeYahooUsSymbol(symbol: string): string {
  const trimmed = symbol.trim();
  if (/^\d{3}[0-9A-Za-z]$/.test(trimmed)) {
    return `${trimmed.toUpperCase()}.T`;
  }
  if (/^[A-Za-z]{6}=FX$/i.test(trimmed)) {
    return `${trimmed.slice(0, 6).toUpperCase()}=X`;
  }
  if (trimmed.toUpperCase() === '998407.O') {
    return '^N225';
  }
  return trimmed;
}

function inferSymbolFromUrl(rawUrl: string): string | undefined {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.hostname === 'finance.yahoo.com' || parsed.hostname === 'finance.yahoo.co.jp') {
      const m = parsed.pathname.match(/^\/quote\/([^/?#]+)/);
      if (m) {
        const decoded = decodeURIComponent(m[1]).trim();
        if (SYMBOL_PATTERN.test(decoded)) return decoded;
      }
    }
  } catch {
    // Ignore
  }
  return undefined;
}

interface ResolvedQuote {
  price: number;
  change?: number;
  changePercent?: number;
  updatedAt: string;
  delayMinutes?: number;
  sourceType: string;
}

async function scrapePageQuote(url: string, expectedSymbol?: string): Promise<ResolvedQuote | null> {
  const html = await safeFetchText(
    url,
    'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
  );
  const parsed = parseHtmlQuoteMetadata(html, expectedSymbol);
  if (typeof parsed.price !== 'number' || !Number.isFinite(parsed.price)) {
    return null;
  }
  return {
    price: parsed.price,
    change: parsed.change,
    changePercent: parsed.changePercent,
    updatedAt: parsed.updatedAt ?? formatJstHm(),
    delayMinutes: parsed.delayMinutes,
    sourceType: parsed.sourceType,
  };
}

async function fetchYahooChartFallback(symbol: string): Promise<ResolvedQuote | null> {
  const normalized = normalizeYahooUsSymbol(symbol);
  if (!SYMBOL_PATTERN.test(normalized)) return null;

  const endpoint = `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(
    normalized,
  )}?interval=1d&range=1d`;

  const text = await safeFetchText(endpoint, 'application/json');
  const parsed = JSON.parse(text) as {
    chart?: {
      result?: Array<{
        meta?: {
          regularMarketPrice?: number;
          chartPreviousClose?: number;
          previousClose?: number;
          regularMarketTime?: number;
        };
      }>;
    };
  };

  const meta = parsed.chart?.result?.[0]?.meta;
  const price = meta?.regularMarketPrice;
  if (typeof price !== 'number' || !Number.isFinite(price)) {
    return null;
  }

  const prevClose = meta?.previousClose ?? meta?.chartPreviousClose ?? price;
  const change = Number((price - prevClose).toFixed(4));
  const changePercent = prevClose > 0 ? Number(((change / prevClose) * 100).toFixed(2)) : 0;

  return {
    price,
    change,
    changePercent,
    updatedAt: formatJstHm(meta?.regularMarketTime),
    sourceType: 'Quote API',
  };
}

function buildYahooScrapeCandidates(symbol: string): Array<{ url: string; expectedSymbol: string }> {
  const trimmed = symbol.trim();
  const upper = trimmed.toUpperCase();

  if (/^\d{3}[0-9A-Z]$/.test(upper)) {
    const jpSym = `${upper}.T`;
    return [
      { url: `https://finance.yahoo.co.jp/quote/${encodeURIComponent(jpSym)}`, expectedSymbol: jpSym },
    ];
  }
  if (/^\d{3}[0-9A-Z]\.[TNFS]$/.test(upper)) {
    return [
      { url: `https://finance.yahoo.co.jp/quote/${encodeURIComponent(upper)}`, expectedSymbol: upper },
    ];
  }
  if (/^[A-Z]{6}=(X|FX)$/.test(upper)) {
    const pair = upper.slice(0, 6);
    return [
      { url: `https://finance.yahoo.co.jp/quote/${pair}=FX`, expectedSymbol: `${pair}=FX` },
      { url: `https://finance.yahoo.com/quote/${pair}=X/`, expectedSymbol: `${pair}=X` },
    ];
  }
  if (upper === '^N225' || upper === '998407.O') {
    return [
      { url: 'https://finance.yahoo.co.jp/quote/998407.O', expectedSymbol: '998407.O' },
      { url: 'https://finance.yahoo.com/quote/%5EN225/', expectedSymbol: '^N225' },
    ];
  }
  if (upper === '^DJI') {
    return [
      { url: 'https://finance.yahoo.co.jp/quote/%5EDJI', expectedSymbol: '^DJI' },
      { url: 'https://finance.yahoo.com/quote/%5EDJI/', expectedSymbol: '^DJI' },
    ];
  }
  return [
    { url: `https://finance.yahoo.com/quote/${encodeURIComponent(trimmed)}/`, expectedSymbol: trimmed },
    { url: `https://finance.yahoo.co.jp/quote/${encodeURIComponent(trimmed)}`, expectedSymbol: trimmed },
  ];
}

async function resolveSymbolQuote(symbol: string, sourceUrl?: string): Promise<ResolvedQuote | null> {
  if (sourceUrl) {
    try {
      const fromCustom = await scrapePageQuote(sourceUrl, inferSymbolFromUrl(sourceUrl) ?? symbol);
      if (fromCustom) return fromCustom;
    } catch {
      // Fall through to Yahoo Finance page scraping
    }
  }

  const candidates = buildYahooScrapeCandidates(symbol);
  for (const candidate of candidates) {
    try {
      const scraped = await scrapePageQuote(candidate.url, candidate.expectedSymbol);
      if (scraped) return scraped;
    } catch {
      // Try next candidate
    }
  }

  try {
    return await fetchYahooChartFallback(symbol);
  } catch {
    return null;
  }
}

async function mapWithConcurrency<T, R>(
  items: readonly T[],
  limit: number,
  worker: (item: T) => Promise<R>,
): Promise<R[]> {
  const results = new Array<R>(items.length);
  let nextIndex = 0;

  async function run(): Promise<void> {
    while (true) {
      const current = nextIndex;
      nextIndex += 1;
      if (current >= items.length) return;
      results[current] = await worker(items[current]);
    }
  }

  const workers = Array.from({ length: Math.min(limit, items.length) }, () => run());
  await Promise.all(workers);
  return results;
}

async function handleScrape(request: Request): Promise<Response> {
  if (!checkRateLimit(request)) {
    return jsonResponse(
      { error: 'リクエスト回数の上限に達しました。少し待ってから再試行してください。' },
      429,
    );
  }

  const bodyResult = await readJsonBody(request);
  if (!bodyResult.ok) return bodyResult.response;

  const rawUrl = typeof bodyResult.data.url === 'string' ? bodyResult.data.url.trim() : '';
  if (!rawUrl || rawUrl.length > 500) {
    return jsonResponse({ error: '有効なURLを入力してください。' }, 400);
  }

  try {
    const html = await safeFetchText(
      rawUrl,
      'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
    );
    const quote: ScrapedQuote = parseHtmlQuoteMetadata(html, inferSymbolFromUrl(rawUrl));
    quote.updatedAt = quote.updatedAt ?? formatJstHm();
    return jsonResponse({ quote });
  } catch (err) {
    const message =
      err instanceof SafeFetchError
        ? err.message
        : 'ページの取得または解析に失敗しました。時間をおくかHTMLスニペット解析をお試しください。';
    return jsonResponse({ error: message }, 422);
  }
}

async function handleQuotes(request: Request): Promise<Response> {
  if (!checkRateLimit(request)) {
    return jsonResponse(
      { error: 'リクエスト回数の上限に達しました。少し待ってから再試行してください。' },
      429,
    );
  }

  const bodyResult = await readJsonBody(request);
  if (!bodyResult.ok) return bodyResult.response;

  const rawItems = Array.isArray(bodyResult.data.items) ? bodyResult.data.items : [];
  if (rawItems.length === 0 || rawItems.length > MAX_BATCH_SYMBOLS) {
    return jsonResponse({ error: '取得対象の銘柄リストが不正です。' }, 400);
  }

  const sanitizedItems: Array<{ id: string; symbol: string; sourceUrl?: string }> = [];
  for (const item of rawItems) {
    if (!item || typeof item !== 'object') continue;
    const record = item as Record<string, unknown>;
    const id = typeof record.id === 'string' ? record.id.slice(0, 64) : '';
    const symbol = typeof record.symbol === 'string' ? record.symbol.trim().slice(0, 20) : '';
    const sourceUrl =
      typeof record.sourceUrl === 'string' && record.sourceUrl.trim().length > 0
        ? record.sourceUrl.trim().slice(0, 500)
        : undefined;
    if (!id || !symbol || !SYMBOL_PATTERN.test(symbol)) continue;
    sanitizedItems.push({ id, symbol, sourceUrl });
  }

  const results = await mapWithConcurrency(
    sanitizedItems,
    FETCH_CONCURRENCY,
    async (item): Promise<BatchQuoteResult> => {
      const quote = await resolveSymbolQuote(item.symbol, item.sourceUrl);
      if (!quote) {
        return { id: item.id, ok: false, error: '最新価格を取得できませんでした。' };
      }
      return {
        id: item.id,
        ok: true,
        price: quote.price,
        change: quote.change,
        changePercent: quote.changePercent,
        updatedAt: quote.updatedAt,
        delayMinutes: quote.delayMinutes,
        sourceType: quote.sourceType,
      };
    },
  );

  return jsonResponse({ results });
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const requestUrl = new URL(request.url);
    const { pathname } = requestUrl;

    if (pathname === '/api/scrape' || pathname === '/api/quotes') {
      if (request.method !== 'POST') {
        return jsonResponse({ error: 'Method Not Allowed' }, 405, { Allow: 'POST' });
      }
      if (!isSameOriginOrOmitted(request, requestUrl)) {
        return jsonResponse({ error: '同一オリジンからのリクエストのみ許可されています。' }, 403);
      }
      return pathname === '/api/scrape' ? handleScrape(request) : handleQuotes(request);
    }

    if (pathname.startsWith('/api/')) {
      return jsonResponse({ error: 'Not Found' }, 404);
    }

    if (env.ASSETS) {
      return env.ASSETS.fetch(request);
    }

    return jsonResponse({ error: 'Not Found' }, 404);
  },
};
