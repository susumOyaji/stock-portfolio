import type { Currency, ParsedMetaEntry, ScrapedQuote } from '../types/portfolio.ts';

function decodeBasicEntities(input: string): string {
  return input
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&nbsp;/gi, ' ')
    .replace(/&#(\d+);/g, (_match, code: string) => {
      const n = Number(code);
      return Number.isFinite(n) && n >= 32 && n <= 0x10ffff ? String.fromCodePoint(n) : '';
    });
}

function sanitizeText(raw: unknown, maxLength = 220): string {
  if (typeof raw !== 'string') return '';
  if (raw === '$undefined') return '';
  return decodeBasicEntities(raw)
    .replace(/<[^>]*>/g, ' ')
    .replace(/[\u0000-\u001F\u007F]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, maxLength);
}

function parseNumeric(raw: unknown): number | undefined {
  if (typeof raw === 'number' && Number.isFinite(raw)) {
    return raw;
  }
  if (typeof raw !== 'string') return undefined;
  if (!raw || raw === '$undefined' || raw === '---' || raw === '--') return undefined;
  const cleaned = raw
    .replace(/[¥$￥,円\s]/g, '')
    .replace(/[＋]/g, '+')
    .replace(/[－−]/g, '-');
  const match = cleaned.match(/[+-]?\d+(?:\.\d+)?/);
  if (!match) return undefined;
  const parsed = Number(match[0]);
  return Number.isFinite(parsed) ? parsed : undefined;
}

function detectCurrency(raw: string, fallback?: Currency): Currency | undefined {
  const upper = raw.toUpperCase();
  if (upper.includes('JPY') || raw.includes('¥') || raw.includes('￥') || raw.includes('円')) {
    return 'JPY';
  }
  if (upper.includes('USD') || raw.includes('$')) {
    return 'USD';
  }
  return fallback;
}

function normalizeTimeLabel(raw: string | undefined): string | undefined {
  if (!raw) return undefined;
  const cleaned = sanitizeText(raw, 40);
  const hmMatch = cleaned.match(/(\d{1,2}):(\d{2})/);
  if (hmMatch) {
    return `${hmMatch[1].padStart(2, '0')}:${hmMatch[2]}`;
  }
  return cleaned || undefined;
}

function formatEpochJstHm(epochSeconds: unknown): string | undefined {
  if (typeof epochSeconds !== 'number' || !Number.isFinite(epochSeconds) || epochSeconds <= 0) {
    return undefined;
  }
  try {
    return new Intl.DateTimeFormat('ja-JP', {
      timeZone: 'Asia/Tokyo',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    }).format(new Date(epochSeconds * 1000));
  } catch {
    return undefined;
  }
}

function parseChangePair(raw: string): { change?: number; changePercent?: number } {
  const normalized = raw.replace(/[＋]/g, '+').replace(/[－−]/g, '-').replace(/,/g, '');
  const pairMatch = normalized.match(/([+-]\d+(?:\.\d+)?)\s*\(\s*([+-]?\d+(?:\.\d+)?)%\s*\)/);
  if (pairMatch) {
    const change = Number(pairMatch[1]);
    const changePercent = Number(pairMatch[2]);
    return {
      change: Number.isFinite(change) ? change : undefined,
      changePercent: Number.isFinite(changePercent) ? changePercent : undefined,
    };
  }
  const pctMatch = normalized.match(/([+-]?\d+(?:\.\d+)?)%/);
  if (pctMatch) {
    const changePercent = Number(pctMatch[1]);
    return { changePercent: Number.isFinite(changePercent) ? changePercent : undefined };
  }
  return {};
}

function extractTagAttributes(tag: string): Record<string, string> {
  const attrs: Record<string, string> = {};
  const attrRegex = /([a-zA-Z0-9_:-]+)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+))/g;
  let match: RegExpExecArray | null;
  while ((match = attrRegex.exec(tag)) !== null) {
    const key = match[1].toLowerCase();
    const val = match[2] ?? match[3] ?? match[4] ?? '';
    attrs[key] = sanitizeText(val, 400);
  }
  return attrs;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

// Linear-time scanner extracting decoded string payloads from Next.js App Router self.__next_f.push([1,"..."]) calls.
function collectNextFlightPayload(html: string, maxChars = 1_200_000): string {
  const marker = 'self.__next_f.push([1,"';
  const parts: string[] = [];
  let total = 0;
  let pos = 0;

  while (pos < html.length && total < maxChars) {
    const start = html.indexOf(marker, pos);
    if (start < 0) break;
    let i = start + marker.length;
    let escaped = false;
    while (i < html.length) {
      const ch = html[i];
      if (escaped) {
        escaped = false;
      } else if (ch === '\\') {
        escaped = true;
      } else if (ch === '"') {
        break;
      }
      i += 1;
    }
    if (i >= html.length) break;
    const rawLiteral = html.slice(start + marker.length - 1, i + 1);
    try {
      const decoded = JSON.parse(rawLiteral) as unknown;
      if (typeof decoded === 'string') {
        parts.push(decoded);
        total += decoded.length;
      }
    } catch {
      // Skip malformed chunk
    }
    pos = i + 1;
  }

  return parts.join('');
}

// Linear-time balanced JSON object extractor starting right after a given `"key":` marker.
function extractBalancedJsonObject(
  source: string,
  keyMarker: string,
  maxBytes = 120_000,
): Record<string, unknown> | null {
  let searchFrom = 0;
  while (searchFrom < source.length) {
    const keyIdx = source.indexOf(keyMarker, searchFrom);
    if (keyIdx < 0) return null;
    let braceStart = keyIdx + keyMarker.length;
    while (braceStart < source.length && source[braceStart] !== '{') {
      if (source[braceStart] !== ' ' && source[braceStart] !== '\t' && source[braceStart] !== '\n') {
        break;
      }
      braceStart += 1;
    }
    if (source[braceStart] !== '{') {
      searchFrom = keyIdx + keyMarker.length;
      continue;
    }

    let depth = 0;
    let inString = false;
    let escaped = false;
    const limit = Math.min(source.length, braceStart + maxBytes);
    let end = -1;

    for (let i = braceStart; i < limit; i += 1) {
      const ch = source[i];
      if (inString) {
        if (escaped) {
          escaped = false;
        } else if (ch === '\\') {
          escaped = true;
        } else if (ch === '"') {
          inString = false;
        }
      } else if (ch === '"') {
        inString = true;
      } else if (ch === '{') {
        depth += 1;
      } else if (ch === '}') {
        depth -= 1;
        if (depth === 0) {
          end = i + 1;
          break;
        }
      }
    }

    if (end > braceStart) {
      try {
        const parsed: unknown = JSON.parse(source.slice(braceStart, end));
        if (isRecord(parsed)) return parsed;
      } catch {
        // Continue searching
      }
    }
    searchFrom = keyIdx + keyMarker.length;
  }
  return null;
}

function detectDelayHintFromHtml(html: string): number | undefined {
  const boardIdx = html.indexOf('_BasePriceBoard_');
  const snippet = (boardIdx >= 0 ? html.slice(boardIdx, boardIdx + 4000) : html.slice(0, 6000))
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ');

  const delayMatch = snippet.match(/(\d{1,2})\s*分(?:ディレイ|遅れ|遅延)/);
  if (delayMatch) {
    const mins = Number(delayMatch[1]);
    if (Number.isFinite(mins)) return mins;
  }
  if (/リアルタイム(?:株価|表示|\s*\d{1,2}:\d{2})/.test(snippet)) {
    return 0;
  }
  return undefined;
}

function parseYahooJapanHtml(
  html: string,
  entries: ParsedMetaEntry[],
): Omit<ScrapedQuote, 'entries'> | null {
  if (!html.includes('self.__next_f.push')) return null;
  if (!html.includes('finance.yahoo.co.jp') && !html.includes('PriceBoard')) return null;

  const rsc = collectNextFlightPayload(html);
  if (!rsc) return null;

  const pushEntry = (key: string, value: string | number | undefined) => {
    if (value === undefined || value === '' || entries.length >= 60) return;
    entries.push({ source: 'Yahoo JP', key, value: sanitizeText(String(value), 200) });
  };

  // Case 1: FX page (mainFxPrice — real-time bid/ask/change)
  const fx = extractBalancedJsonObject(rsc, '"mainFxPrice":');
  if (fx && isRecord(fx.bid)) {
    const bid = parseNumeric(fx.bid.value);
    const ask = isRecord(fx.ask) ? parseNumeric(fx.ask.value) : undefined;
    const change = isRecord(fx.change) ? parseNumeric(fx.change.value) : undefined;
    if (bid !== undefined) {
      const name = sanitizeText(fx.name, 120) || undefined;
      const code = sanitizeText(fx.countryCode, 20);
      const symbol = code ? `${code}=FX` : undefined;
      let changePercent: number | undefined;
      if (change !== undefined) {
        const prev = bid - change;
        if (prev > 0) changePercent = Number(((change / prev) * 100).toFixed(2));
      }
      pushEntry('mainFxPrice.name', name);
      pushEntry('mainFxPrice.bid', bid);
      pushEntry('mainFxPrice.ask', ask);
      pushEntry('mainFxPrice.change', change);
      pushEntry('mainFxPrice.delayMinutes', 0);

      return {
        name,
        symbol,
        price: bid,
        change,
        changePercent,
        currency: code.endsWith('JPY') ? 'JPY' : undefined,
        delayMinutes: 0,
        sourceType: 'Yahoo!ファイナンス',
      };
    }
  }

  // Case 2: JP stock or domestic/overseas index or US stock (priceBoard)
  const priceBoard = extractBalancedJsonObject(rsc, '"priceBoard":');
  if (!priceBoard) return null;

  // Subcase 2a: JP Stock (`priceBoard.board`)
  if (isRecord(priceBoard.board)) {
    const board = priceBoard.board;
    const priceObj = isRecord(board.price) ? board.price : null;
    const price = priceObj ? parseNumeric(priceObj.value) : parseNumeric(board.price);
    if (price !== undefined) {
      const changeObj = isRecord(board.priceChange) ? board.priceChange : null;
      const rateObj = isRecord(board.priceChangeRate) ? board.priceChangeRate : null;
      const change = changeObj ? parseNumeric(changeObj.value) : undefined;
      const changePercent = rateObj ? parseNumeric(rateObj.value) : undefined;
      const name = sanitizeText(board.name, 120) || undefined;
      const code = sanitizeText(board.codeWithMarketExtension || board.code, 20) || undefined;
      const updatedAt = normalizeTimeLabel(sanitizeText(board.japanUpdateTime, 40));
      const delayMinutes =
        typeof board.delayMinutes === 'number' && Number.isFinite(board.delayMinutes)
          ? board.delayMinutes
          : detectDelayHintFromHtml(html);

      pushEntry('priceBoard.board.name', name);
      pushEntry('priceBoard.board.code', code);
      pushEntry('priceBoard.board.label', sanitizeText(board.label, 40));
      pushEntry('priceBoard.board.price', price);
      pushEntry('priceBoard.board.priceChange', change);
      pushEntry('priceBoard.board.priceChangeRate', changePercent !== undefined ? `${changePercent}%` : undefined);
      pushEntry('priceBoard.board.japanUpdateTime', updatedAt);
      pushEntry('priceBoard.board.delayMinutes', delayMinutes);

      return {
        name,
        symbol: code,
        price,
        change,
        changePercent,
        currency: 'JPY',
        updatedAt,
        delayMinutes,
        sourceType: 'Yahoo!ファイナンス',
      };
    }
  }

  // Subcase 2b: Index / US Stock / Interbank FX (`priceBoard.price`)
  if (isRecord(priceBoard.price)) {
    const p = priceBoard.price;
    const price = parseNumeric(p.value);
    if (price !== undefined) {
      const name = sanitizeText(priceBoard.name, 120) || undefined;
      const symbol = sanitizeText(priceBoard.code, 20) || undefined;
      const change = parseNumeric(p.changePrice);
      const changePercent = parseNumeric(p.changePriceRate);
      const updatedAt = normalizeTimeLabel(sanitizeText(p.updateDate, 40));
      const country = sanitizeText(priceBoard.countryCode, 10).toUpperCase();
      const market = sanitizeText(priceBoard.marketName, 40).toUpperCase();
      let currency: Currency | undefined;
      if (country === 'US' || /NASDAQ|NYSE|AMEX/.test(market)) {
        currency = 'USD';
      } else if (country === 'JP' || (symbol && /\.T$|\.O$/i.test(symbol))) {
        currency = 'JPY';
      }

      const explicitDelay =
        typeof p.delayMinutes === 'number' && Number.isFinite(p.delayMinutes)
          ? p.delayMinutes
          : undefined;
      const htmlDelay = detectDelayHintFromHtml(html);
      const delayMinutes =
        explicitDelay !== undefined
          ? explicitDelay
          : htmlDelay !== undefined
            ? htmlDelay
            : priceBoard.isDelayed === true
              ? 15
              : undefined;

      pushEntry('priceBoard.name', name);
      pushEntry('priceBoard.code', symbol);
      pushEntry('priceBoard.price.value', price);
      pushEntry('priceBoard.price.changePrice', change);
      pushEntry('priceBoard.price.changePriceRate', changePercent !== undefined ? `${changePercent}%` : undefined);
      pushEntry('priceBoard.price.updateDate', updatedAt);
      pushEntry('priceBoard.price.delayMinutes', delayMinutes);

      return {
        name,
        symbol,
        price,
        change,
        changePercent,
        currency,
        updatedAt,
        delayMinutes,
        sourceType: 'Yahoo!ファイナンス',
      };
    }
  }

  return null;
}

function readYahooUsRaw(field: unknown): number | undefined {
  if (typeof field === 'number' && Number.isFinite(field)) return field;
  if (isRecord(field) && typeof field.raw === 'number' && Number.isFinite(field.raw)) {
    return field.raw;
  }
  return parseNumeric(field);
}

function parseYahooUsHtml(
  html: string,
  entries: ParsedMetaEntry[],
  expectedSymbol?: string,
): Omit<ScrapedQuote, 'entries'> | null {
  if (!html.includes('data-sveltekit-fetched')) return null;

  const targetSym = expectedSymbol?.trim().toUpperCase();
  const scriptRegex =
    /<script\b[^>]*data-sveltekit-fetched[^>]*data-url\s*=\s*["']([^"']*\/v7\/finance\/quote[^"']*)["'][^>]*>([\s\S]*?)<\/script>/gi;

  let match: RegExpExecArray | null;
  let inspected = 0;
  let fallbackQuote: Record<string, unknown> | null = null;

  while ((match = scriptRegex.exec(html)) !== null && inspected < 12) {
    inspected += 1;
    const rawBody = match[2].trim();
    if (!rawBody || rawBody.length > 400_000) continue;
    try {
      const outer = JSON.parse(rawBody) as unknown;
      if (!isRecord(outer) || typeof outer.body !== 'string') continue;
      const inner = JSON.parse(outer.body) as unknown;
      if (!isRecord(inner) || !isRecord(inner.quoteResponse)) continue;
      const list = inner.quoteResponse.result;
      if (!Array.isArray(list)) continue;

      for (const item of list) {
        if (!isRecord(item)) continue;
        const sym = typeof item.symbol === 'string' ? item.symbol.toUpperCase() : '';
        const price = readYahooUsRaw(item.regularMarketPrice);
        if (price === undefined) continue;

        if (targetSym && sym === targetSym) {
          fallbackQuote = item;
          inspected = 99;
          break;
        }
        // Only accept single-symbol primary quote response when expectedSymbol wasn't passed
        if (!targetSym && list.length === 1 && !fallbackQuote) {
          fallbackQuote = item;
        }
      }
    } catch {
      // Ignore malformed SvelteKit hydration block
    }
  }

  if (!fallbackQuote) return null;

  const price = readYahooUsRaw(fallbackQuote.regularMarketPrice);
  if (price === undefined) return null;

  const name = sanitizeText(fallbackQuote.shortName || fallbackQuote.longName, 120) || undefined;
  const symbol = sanitizeText(fallbackQuote.symbol, 20) || undefined;
  const change = readYahooUsRaw(fallbackQuote.regularMarketChange);
  const changePercent = readYahooUsRaw(fallbackQuote.regularMarketChangePercent);
  const currencyRaw = sanitizeText(fallbackQuote.currency, 10).toUpperCase();
  const currency: Currency | undefined =
    currencyRaw === 'USD' ? 'USD' : currencyRaw === 'JPY' ? 'JPY' : undefined;
  const updatedAt = formatEpochJstHm(readYahooUsRaw(fallbackQuote.regularMarketTime));
  const delayMinutes =
    typeof fallbackQuote.exchangeDataDelayedBy === 'number' &&
    Number.isFinite(fallbackQuote.exchangeDataDelayedBy)
      ? fallbackQuote.exchangeDataDelayedBy
      : undefined;

  const pushEntry = (key: string, value: string | number | undefined) => {
    if (value === undefined || value === '' || entries.length >= 60) return;
    entries.push({ source: 'Yahoo US', key, value: sanitizeText(String(value), 200) });
  };

  pushEntry('quote.symbol', symbol);
  pushEntry('quote.shortName', name);
  pushEntry('quote.regularMarketPrice', price);
  pushEntry('quote.regularMarketChange', change !== undefined ? Number(change.toFixed(4)) : undefined);
  pushEntry(
    'quote.regularMarketChangePercent',
    changePercent !== undefined ? `${changePercent.toFixed(2)}%` : undefined,
  );
  pushEntry('quote.currency', currency);
  pushEntry('quote.marketState', sanitizeText(fallbackQuote.marketState, 30));
  pushEntry('quote.exchangeDataDelayedBy', delayMinutes);

  return {
    name,
    symbol,
    price,
    change: change !== undefined ? Number(change.toFixed(4)) : undefined,
    changePercent: changePercent !== undefined ? Number(changePercent.toFixed(2)) : undefined,
    currency,
    updatedAt,
    delayMinutes,
    sourceType: 'Yahoo Finance',
  };
}

const SKIPPED_JSONLD_TYPES = new Set(['WebSite', 'BreadcrumbList', 'Organization', 'SearchAction']);

function walkJsonLd(
  node: unknown,
  found: {
    name?: string;
    symbol?: string;
    price?: number;
    change?: number;
    changePercent?: number;
    currency?: Currency;
  },
  entries: ParsedMetaEntry[],
  prefix = '',
  depth = 0,
): void {
  if (depth > 6 || node === null || node === undefined || entries.length >= 60) return;

  if (Array.isArray(node)) {
    node.slice(0, 12).forEach((item, index) => {
      walkJsonLd(item, found, entries, prefix ? `${prefix}[${index}]` : `[${index}]`, depth + 1);
    });
    return;
  }

  if (!isRecord(node)) return;
  const nodeType = typeof node['@type'] === 'string' ? node['@type'] : '';
  const skipName = SKIPPED_JSONLD_TYPES.has(nodeType);

  for (const [key, value] of Object.entries(node)) {
    if (entries.length >= 60) break;
    const path = prefix ? `${prefix}.${key}` : key;
    const lowerKey = key.toLowerCase();

    if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') {
      const textVal = sanitizeText(String(value), 200);
      if (textVal && !lowerKey.startsWith('@context')) {
        entries.push({ source: 'JSON-LD', key: path, value: textVal });
      }

      if (!found.name && !skipName && lowerKey === 'name' && textVal.length >= 2) {
        found.name = textVal;
      }
      if (!found.symbol && (lowerKey === 'tickersymbol' || lowerKey === 'symbol' || lowerKey === 'ticker')) {
        const sym = textVal.split(':').pop()?.trim() ?? textVal;
        if (/^[A-Za-z0-9.\-^=]{1,20}$/.test(sym)) {
          found.symbol = sym;
        }
      }
      if (
        found.price === undefined &&
        (lowerKey === 'price' || lowerKey === 'regularmarketprice' || lowerKey === 'currentprice')
      ) {
        const num = parseNumeric(value);
        if (num !== undefined && num >= 0) {
          found.price = num;
          if (typeof value === 'string') {
            found.currency = detectCurrency(value, found.currency);
          }
        }
      }
      if (
        !found.currency &&
        (lowerKey === 'pricecurrency' || lowerKey === 'currency') &&
        textVal
      ) {
        found.currency = detectCurrency(textVal, found.currency);
      }
      if (found.change === undefined && (lowerKey === 'pricechange' || lowerKey === 'change')) {
        const num = parseNumeric(value);
        if (num !== undefined) found.change = num;
      }
      if (
        found.changePercent === undefined &&
        (lowerKey === 'pricechangepercent' || lowerKey === 'changepercent')
      ) {
        const num = parseNumeric(value);
        if (num !== undefined) found.changePercent = num;
      }
    } else if (typeof value === 'object') {
      walkJsonLd(value, found, entries, path, depth + 1);
    }
  }
}

export function parseHtmlQuoteMetadata(html: string, expectedSymbol?: string): ScrapedQuote {
  const safeHtml = html.slice(0, 2_500_000);
  const entries: ParsedMetaEntry[] = [];

  // 1. Prefer structured embedded state on Yahoo!ファイナンス JP and Yahoo Finance US
  const yahooJp = parseYahooJapanHtml(safeHtml, entries);
  if (yahooJp && yahooJp.price !== undefined) {
    return { ...yahooJp, entries };
  }

  const yahooUs = parseYahooUsHtml(safeHtml, entries, expectedSymbol);
  if (yahooUs && yahooUs.price !== undefined) {
    return { ...yahooUs, entries };
  }

  const found: {
    name?: string;
    symbol?: string;
    price?: number;
    change?: number;
    changePercent?: number;
    currency?: Currency;
  } = {};

  let usedJsonLd = false;
  let usedMeta = false;

  // 2. Extract <script type="application/ld+json">
  const scriptRegex =
    /<script\b[^>]*type\s*=\s*["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi;
  let scriptMatch: RegExpExecArray | null;
  let scriptCount = 0;
  while ((scriptMatch = scriptRegex.exec(safeHtml)) !== null && scriptCount < 10) {
    scriptCount += 1;
    const rawJson = scriptMatch[1].trim();
    if (!rawJson || rawJson.length > 250_000) continue;
    try {
      const parsed: unknown = JSON.parse(rawJson);
      const beforeCount = entries.length;
      walkJsonLd(parsed, found, entries);
      if (entries.length > beforeCount) {
        usedJsonLd = true;
      }
    } catch {
      // Ignore malformed JSON-LD blocks
    }
  }

  // Also support pasting raw JSON-LD directly without a <script> wrapper
  if (!usedJsonLd && /^\s*[\[{]/.test(safeHtml)) {
    try {
      const parsed: unknown = JSON.parse(safeHtml);
      const beforeCount = entries.length;
      walkJsonLd(parsed, found, entries);
      if (entries.length > beforeCount) {
        usedJsonLd = true;
      }
    } catch {
      // Not raw JSON
    }
  }

  // 3. Extract <meta ...> tags
  const metaRegex = /<meta\b[^>]*>/gi;
  const metaMap = new Map<string, string>();
  let metaMatch: RegExpExecArray | null;
  let metaCount = 0;
  while ((metaMatch = metaRegex.exec(safeHtml)) !== null && metaCount < 120) {
    metaCount += 1;
    const attrs = extractTagAttributes(metaMatch[0]);
    const key = attrs.property || attrs.name || attrs.itemprop;
    const content = attrs.content;
    if (!key || !content) continue;

    const lowerKey = key.toLowerCase();
    if (!metaMap.has(lowerKey)) {
      metaMap.set(lowerKey, content);
    }

    if (
      entries.length < 70 &&
      (lowerKey.startsWith('og:') ||
        lowerKey.startsWith('twitter:') ||
        lowerKey === 'description' ||
        lowerKey.includes('price') ||
        lowerKey.includes('ticker') ||
        lowerKey.includes('symbol') ||
        lowerKey.includes('currency') ||
        lowerKey.includes('change'))
    ) {
      entries.push({ source: 'Meta', key, value: content });
      usedMeta = true;
    }
  }

  // 4. Fill missing fields from Meta tags
  const metaTitle = metaMap.get('og:title') || metaMap.get('twitter:title') || '';
  const metaDesc = metaMap.get('og:description') || metaMap.get('description') || '';

  if (!found.symbol) {
    const directTicker = metaMap.get('tickersymbol') || metaMap.get('symbol');
    if (directTicker && /^[A-Za-z0-9.\-^=]{1,20}$/.test(directTicker)) {
      found.symbol = directTicker;
    } else if (metaTitle) {
      const jpCode = metaTitle.match(/【([0-9A-Za-z]{4,5})】/);
      const parenCode = metaTitle.match(/\(([A-Z0-9.^=-]{1,10})\)/);
      if (jpCode) {
        found.symbol = jpCode[1];
        found.currency = found.currency ?? 'JPY';
      } else if (parenCode) {
        found.symbol = parenCode[1];
      }
    }
  }

  if (!found.name && metaTitle) {
    const cleanedTitle = metaTitle
      .replace(/【[^】]+】.*$/, '')
      .replace(
        /\s*[|｜-]\s*(Yahoo!ファイナンス|Yahoo Finance|株探|みんかぶ|Google Finance|TradingView).*$/i,
        '',
      )
      .trim();
    if (cleanedTitle.length >= 2) {
      found.name = cleanedTitle.slice(0, 120);
    }
  }

  const priceCandidates = [
    metaMap.get('price'),
    metaMap.get('product:price:amount'),
    metaMap.get('twitter:data1'),
    metaMap.get('og:price:amount'),
  ];
  if (found.price === undefined) {
    for (const candidate of priceCandidates) {
      if (!candidate) continue;
      const num = parseNumeric(candidate);
      if (num !== undefined && num > 0) {
        found.price = num;
        found.currency = detectCurrency(candidate, found.currency);
        usedMeta = true;
        break;
      }
    }
  }

  const changeCandidates = [
    metaMap.get('pricechange'),
    metaMap.get('twitter:data2'),
    metaMap.get('change'),
  ];
  if (found.change === undefined || found.changePercent === undefined) {
    for (const candidate of changeCandidates) {
      if (!candidate) continue;
      const pair = parseChangePair(candidate);
      if (found.change === undefined && pair.change !== undefined) {
        found.change = pair.change;
      }
      if (found.changePercent === undefined && pair.changePercent !== undefined) {
        found.changePercent = pair.changePercent;
      }
    }
  }

  if (!found.currency) {
    const explicitCurr = metaMap.get('pricecurrency') || metaMap.get('product:price:currency') || '';
    found.currency = detectCurrency(`${explicitCurr} ${metaTitle} ${metaDesc}`);
    if (!found.currency && found.symbol && /^\d{3}[0-9A-Z](\.T)?$/i.test(found.symbol)) {
      found.currency = 'JPY';
    }
  }

  if (!found.name) {
    const titleMatch = safeHtml.match(/<title\b[^>]*>([\s\S]*?)<\/title>/i);
    if (titleMatch) {
      const cleaned = sanitizeText(titleMatch[1], 120)
        .replace(/【[^】]+】.*$/, '')
        .replace(
          /\s*[|｜-]\s*(Yahoo!ファイナンス|Yahoo Finance|株探|みんかぶ|Google Finance).*$/i,
          '',
        )
        .trim();
      if (cleaned.length >= 2) found.name = cleaned;
    }
  }

  if (found.price !== undefined && found.change !== undefined && found.changePercent === undefined) {
    const prev = found.price - found.change;
    if (prev > 0) {
      found.changePercent = Number(((found.change / prev) * 100).toFixed(2));
    }
  } else if (found.price !== undefined && found.changePercent !== undefined && found.change === undefined) {
    const prev = found.price / (1 + found.changePercent / 100);
    if (Number.isFinite(prev) && prev > 0) {
      found.change = Number((found.price - prev).toFixed(2));
    }
  }

  const sourceType =
    usedJsonLd && usedMeta
      ? 'JSON-LD + Meta'
      : usedJsonLd
        ? 'JSON-LD'
        : usedMeta
          ? 'Meta Tags'
          : 'None';

  return {
    ...found,
    sourceType,
    entries,
  };
}
