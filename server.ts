import dns from 'node:dns/promises';
import fs from 'node:fs';
import https from 'node:https';
import net from 'node:net';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import type { Request, Response } from 'express';
import { parseHtmlQuoteMetadata } from './src/utils/scrapeParser.ts';
import type { BatchQuoteResult, ScrapedQuote } from './src/types/portfolio.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = 3000;
const FETCH_TIMEOUT_MS = 8500;
const MAX_BODY_BYTES = 3 * 1024 * 1024;
const MAX_HEADER_BYTES = 65_536;
const MAX_REDIRECTS = 2;
const MAX_BATCH_SYMBOLS = 30;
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

// Lightweight in-memory per-IP rate limiter for outbound scrape/quote routes.
const rateBuckets = new Map<string, { count: number; resetAt: number }>();
const RATE_WINDOW_MS = 60_000;
const RATE_LIMIT_MAX = 60;

function checkRateLimit(req: Request): boolean {
  const key = req.ip || 'local';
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

function isPrivateIpv4(ip: string): boolean {
  const parts = ip.split('.').map(Number);
  if (parts.length !== 4 || parts.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) {
    return true;
  }
  const [a, b] = parts;
  if (a === 0 || a === 10 || a === 127) return true;
  if (a === 169 && b === 254) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 192 && b === 168) return true;
  if (a === 100 && b >= 64 && b <= 127) return true;
  if (a === 192 && b === 0) return true;
  if (a >= 224) return true;
  return false;
}

function isPrivateIp(address: string): boolean {
  const normalized = address.toLowerCase();
  if (net.isIPv4(normalized)) {
    return isPrivateIpv4(normalized);
  }
  if (net.isIPv6(normalized)) {
    if (normalized === '::1' || normalized === '::') return true;
    if (normalized.startsWith('fc') || normalized.startsWith('fd')) return true;
    if (
      normalized.startsWith('fe8') ||
      normalized.startsWith('fe9') ||
      normalized.startsWith('fea') ||
      normalized.startsWith('feb')
    ) {
      return true;
    }
    if (normalized.startsWith('ff')) return true;
    const mappedPrefix = '::ffff:';
    if (normalized.startsWith(mappedPrefix)) {
      const inner = normalized.slice(mappedPrefix.length);
      if (net.isIPv4(inner)) return isPrivateIpv4(inner);
      return true;
    }
    return false;
  }
  return true;
}

interface ValidatedTarget {
  url: URL;
  address: string;
  family: 4 | 6;
}

async function validateOutboundUrl(rawUrl: string): Promise<ValidatedTarget> {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl.trim());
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
  if (!ALLOWED_HOSTS.has(hostname)) {
    throw new SafeFetchError('対応している金融情報サイトのドメインを指定してください。');
  }
  if (hostname === 'www.google.com' && !parsed.pathname.startsWith('/finance/')) {
    throw new SafeFetchError('Googleは www.google.com/finance/ 配下のみ対応しています。');
  }

  let resolved: Array<{ address: string; family: number }>;
  try {
    resolved = await dns.lookup(hostname, { all: true, verbatim: true });
  } catch {
    throw new SafeFetchError('接続先ホストを解決できませんでした。');
  }
  if (!resolved.length || resolved.some((entry) => isPrivateIp(entry.address))) {
    throw new SafeFetchError('接続先アドレスを検証できませんでした。');
  }

  const preferred = resolved.find((entry) => net.isIPv4(entry.address)) ?? resolved[0];
  return {
    url: parsed,
    address: preferred.address,
    family: net.isIPv6(preferred.address) ? 6 : 4,
  };
}

interface HttpsRawResult {
  status: number;
  location?: string;
  body: string;
}

// Uses node:https with bounded maxHeaderSize (64KB) so Yahoo Finance US (~45KB headers) succeeds,
// and pins the already-validated public IP to prevent DNS rebinding.
function httpsGetPinned(target: ValidatedTarget, accept: string): Promise<HttpsRawResult> {
  return new Promise((resolve, reject) => {
    let settled = false;
    const finish = (err: Error | null, result?: HttpsRawResult) => {
      if (settled) return;
      settled = true;
      if (err) reject(err);
      else if (result) resolve(result);
    };

    const req = https.get(
      {
        protocol: 'https:',
        hostname: target.url.hostname,
        port: 443,
        path: `${target.url.pathname}${target.url.search}`,
        servername: target.url.hostname,
        maxHeaderSize: MAX_HEADER_BYTES,
        timeout: FETCH_TIMEOUT_MS,
        lookup: (_host, opts, cb) => {
          if (typeof opts === 'object' && opts !== null && opts.all) {
            cb(null, [{ address: target.address, family: target.family }]);
          } else {
            cb(null, target.address, target.family);
          }
        },
        headers: {
          'User-Agent':
            'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
          Accept: accept,
          'Accept-Language': 'ja,en-US;q=0.9,en;q=0.8',
          'Accept-Encoding': 'identity',
          'Cache-Control': 'no-cache',
        },
      },
      (res) => {
        const status = res.statusCode ?? 0;
        const rawLocation = res.headers.location;
        const location = Array.isArray(rawLocation) ? rawLocation[0] : rawLocation;

        if (status >= 300 && status < 400) {
          res.resume();
          finish(null, { status, location, body: '' });
          return;
        }

        const contentLength = Number(res.headers['content-length'] ?? '0');
        if (Number.isFinite(contentLength) && contentLength > MAX_BODY_BYTES) {
          res.destroy();
          finish(new SafeFetchError('レスポンスサイズが上限を超えています。'));
          return;
        }

        const chunks: Buffer[] = [];
        let totalBytes = 0;

        res.on('data', (chunk: Buffer) => {
          totalBytes += chunk.byteLength;
          if (totalBytes > MAX_BODY_BYTES) {
            res.destroy();
            finish(new SafeFetchError('レスポンスサイズが上限を超えています。'));
            return;
          }
          chunks.push(chunk);
        });

        res.on('end', () => {
          finish(null, { status, location, body: Buffer.concat(chunks).toString('utf8') });
        });

        res.on('error', () => {
          finish(new SafeFetchError('応答の受信中にエラーが発生しました。'));
        });
      },
    );

    req.on('timeout', () => {
      req.destroy();
      finish(new SafeFetchError('取得先からの応答がタイムアウトしました。'));
    });

    req.on('error', () => {
      finish(new SafeFetchError('取得先へ接続できませんでした。'));
    });
  });
}

async function safeFetchText(initialUrl: string, accept: string): Promise<string> {
  let currentUrl = initialUrl;
  for (let hop = 0; hop <= MAX_REDIRECTS; hop += 1) {
    const validated = await validateOutboundUrl(currentUrl);
    const response = await httpsGetPinned(validated, accept);

    if (response.status >= 300 && response.status < 400) {
      if (!response.location || hop === MAX_REDIRECTS) {
        throw new SafeFetchError('リダイレクト先を取得できませんでした。');
      }
      try {
        currentUrl = new URL(response.location, validated.url).toString();
      } catch {
        throw new SafeFetchError('リダイレクト先のURLが不正です。');
      }
      continue;
    }

    if (response.status < 200 || response.status >= 300) {
      throw new SafeFetchError(`取得先から応答エラー（HTTP ${response.status}）が返されました。`);
    }

    return response.body;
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
  const html = await safeFetchText(url, 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8');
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

// Route each symbol to the Yahoo Finance HTML page with the lowest latency:
// - JP stocks, FX pairs, ^DJI: finance.yahoo.co.jp (real-time, 0 min delay)
// - ^N225: finance.yahoo.co.jp/quote/998407.O (15 min delay, faster than US 20 min)
// - US indices (^IXIC, ^GSPC) & US equities: finance.yahoo.com (0 min for ^IXIC/^GSPC)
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

async function startServer(): Promise<void> {
  const app = express();
  app.set('trust proxy', 1);
  app.disable('x-powered-by');
  app.use(express.json({ limit: '64kb' }));

  app.post('/api/scrape', async (req: Request, res: Response) => {
    if (!checkRateLimit(req)) {
      res.status(429).json({
        error: 'リクエスト回数の上限に達しました。少し待ってから再試行してください。',
      });
      return;
    }

    const rawUrl = typeof req.body?.url === 'string' ? req.body.url.trim() : '';
    if (!rawUrl || rawUrl.length > 500) {
      res.status(400).json({ error: '有効なURLを入力してください。' });
      return;
    }

    try {
      const html = await safeFetchText(
        rawUrl,
        'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
      );
      const quote: ScrapedQuote = parseHtmlQuoteMetadata(html, inferSymbolFromUrl(rawUrl));
      quote.updatedAt = quote.updatedAt ?? formatJstHm();
      res.json({ quote });
    } catch (err) {
      const message =
        err instanceof SafeFetchError
          ? err.message
          : 'ページの取得または解析に失敗しました。時間をおくかHTMLスニペット解析をお試しください。';
      res.status(422).json({ error: message });
    }
  });

  app.post('/api/quotes', async (req: Request, res: Response) => {
    if (!checkRateLimit(req)) {
      res.status(429).json({
        error: 'リクエスト回数の上限に達しました。少し待ってから再試行してください。',
      });
      return;
    }

    const rawItems = Array.isArray(req.body?.items) ? req.body.items : [];
    if (rawItems.length === 0 || rawItems.length > MAX_BATCH_SYMBOLS) {
      res.status(400).json({ error: '取得対象の銘柄リストが不正です。' });
      return;
    }

    const sanitizedItems: Array<{ id: string; symbol: string; sourceUrl?: string }> = [];
    for (const item of rawItems) {
      if (!item || typeof item !== 'object') continue;
      const id = typeof item.id === 'string' ? item.id.slice(0, 64) : '';
      const symbol = typeof item.symbol === 'string' ? item.symbol.trim().slice(0, 20) : '';
      const sourceUrl =
        typeof item.sourceUrl === 'string' && item.sourceUrl.trim().length > 0
          ? item.sourceUrl.trim().slice(0, 500)
          : undefined;
      if (!id || !symbol || !SYMBOL_PATTERN.test(symbol)) continue;
      sanitizedItems.push({ id, symbol, sourceUrl });
    }

    const results: BatchQuoteResult[] = await Promise.all(
      sanitizedItems.map(async (item): Promise<BatchQuoteResult> => {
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
      }),
    );

    res.json({ results });
  });

  const distDir = path.resolve(__dirname, 'dist');
  const isProduction = process.env.NODE_ENV === 'production' && fs.existsSync(distDir);

  if (isProduction) {
    app.use(express.static(distDir));
    app.use((_req: Request, res: Response) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  } else {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Stock Portfolio server listening on port ${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
