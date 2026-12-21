// Runtime-agnostic Market, Symbol Lookup, Mutual Funds (Fmarket) & Gold Engine
// Compatible with both Node.js (server.ts) and Cloudflare Workers (worker.ts)

export const TRACKED_TICKERS = [
  // Full 30 official HOSE VN30 constituents
  { ticker: 'ACB', sector: 'Ngân hàng' },
  { ticker: 'BID', sector: 'Ngân hàng' },
  { ticker: 'BSR', sector: 'Dầu khí & Hàng không' },
  { ticker: 'CTG', sector: 'Ngân hàng' },
  { ticker: 'FPT', sector: 'Công nghệ & Viễn thông' },
  { ticker: 'GAS', sector: 'Dầu khí & Hàng không' },
  { ticker: 'GVR', sector: 'Thép & Vật liệu' },
  { ticker: 'HDB', sector: 'Ngân hàng' },
  { ticker: 'HPG', sector: 'Thép & Vật liệu' },
  { ticker: 'LPB', sector: 'Ngân hàng' },
  { ticker: 'MBB', sector: 'Ngân hàng' },
  { ticker: 'MCH', sector: 'Bán lẻ & Tiêu dùng' },
  { ticker: 'MSN', sector: 'Bán lẻ & Tiêu dùng' },
  { ticker: 'MWG', sector: 'Bán lẻ & Tiêu dùng' },
  { ticker: 'SAB', sector: 'Bán lẻ & Tiêu dùng' },
  { ticker: 'SHB', sector: 'Ngân hàng' },
  { ticker: 'SSB', sector: 'Ngân hàng' },
  { ticker: 'SSI', sector: 'Chứng khoán' },
  { ticker: 'STB', sector: 'Ngân hàng' },
  { ticker: 'TCB', sector: 'Ngân hàng' },
  { ticker: 'TCX', sector: 'Chứng khoán' },
  { ticker: 'VCB', sector: 'Ngân hàng' },
  { ticker: 'VHM', sector: 'Bất động sản' },
  { ticker: 'VIB', sector: 'Ngân hàng' },
  { ticker: 'VIC', sector: 'Bất động sản' },
  { ticker: 'VJC', sector: 'Dầu khí & Hàng không' },
  { ticker: 'VNM', sector: 'Bán lẻ & Tiêu dùng' },
  { ticker: 'VPB', sector: 'Ngân hàng' },
  { ticker: 'VPL', sector: 'Bán lẻ & Tiêu dùng' },
  { ticker: 'VRE', sector: 'Bán lẻ & Tiêu dùng' },
  // 10 liquid Midcap leaders across HOSE / HNX / UPCoM
  { ticker: 'MBS', sector: 'Chứng khoán' },
  { ticker: 'FTS', sector: 'Chứng khoán' },
  { ticker: 'VHC', sector: 'Xuất khẩu' },
  { ticker: 'CTD', sector: 'Đầu tư công' },
  { ticker: 'PVS', sector: 'Dầu khí & Hàng không' },
  { ticker: 'ACV', sector: 'Dầu khí & Hàng không' },
  { ticker: 'NKG', sector: 'Thép & Vật liệu' },
  { ticker: 'KDH', sector: 'Bất động sản' },
  { ticker: 'DXG', sector: 'Bất động sản' },
  { ticker: 'PDR', sector: 'Bất động sản' },
] as const;

export interface DchartResponse {
  t?: number[];
  c?: number[];
  o?: number[];
  h?: number[];
  l?: number[];
  v?: number[];
  s?: string;
}

export interface LiveStockPatch {
  ticker: string;
  price: number;
  refPrice: number;
  changePct: number;
  avgVal20dBil: number;
  volRatio20d: number;
  aboveMa20: boolean;
  aboveMa50: boolean;
  rs1M: number;
  rs3M: number;
  return1W: number;
  return1M: number;
  pivotPrice: number;
  stopLossRef: number;
  basePattern: string;
  technicalScoreRaw: number;
  lastDate: string;
}

export interface LiveSession {
  date: string;
  isoDate: string;
  vnIndex: number;
  vn30: number;
  changePct: number;
  valueBilVnd: number;
  advancers: number;
  decliners: number;
  unchanged: number;
  pctAboveMa20: number;
  pctAboveMa50: number;
  eventTag?: 'DISTRIBUTION' | 'FTD' | 'PULLBACK';
  eventNote?: string;
}

export interface LiveMacroPatch {
  id: string;
  value: string;
  delta: string;
  direction: 'positive' | 'neutral' | 'negative';
  updatedAt: string;
  source: string;
  history?: { label: string; value: number }[];
}

export interface LiveSectorPatch {
  sector: string;
  rs1M: number;
  rs3M: number;
  change1W: number;
  change1M: number;
  pctAboveMa20: number;
  waveStage: 'Tích lũy' | 'Dẫn dắt' | 'Mở rộng' | 'Phân phối';
}

export interface LiveFundamentalPatch {
  pe?: number;
  pb?: number;
  roe?: number;
}

export interface LiveForeignSession {
  date: string;
  isoDate: string;
  foreignNetBil: number;
}

export interface LiveMarketPayload {
  fetchedAt: string;
  latestTradingDate: string;
  sources: string[];
  liveTickerCount: number;
  suggestedRegime: 'Uptrend' | 'Sideway' | 'Downtrend';
  distributionDays25: number;
  vnIndexSessions: LiveSession[];
  stocks: Record<string, LiveStockPatch>;
  sectors: LiveSectorPatch[];
  macroPatches: Record<string, LiveMacroPatch>;
  fundamentalPatches: Record<string, LiveFundamentalPatch>;
  foreignSessions: LiveForeignSession[];
}

export interface VndirectSymbolInfo {
  symbol: string;
  name: string;
  exchange: string;
  type: string;
}

interface YahooChartResponse {
  chart?: {
    result?: Array<{
      meta?: {
        regularMarketPrice?: number;
        chartPreviousClose?: number;
      };
      timestamp?: number[];
      indicators?: {
        quote?: Array<{
          close?: (number | null)[];
        }>;
      };
    }>;
  };
}

interface FmarketRow {
  shortName?: string;
  code?: string;
  name?: string;
  nav?: number;
  productNavChange?: {
    navToPrevious?: number;
    navTo1Months?: number;
    navTo12Months?: number;
  };
  owner?: {
    shortName?: string;
  };
  dataFundAssetType?: {
    code?: string;
  };
}

export interface LiveFundQuote {
  code: string;
  internalCode: string;
  name: string;
  nav: number;
  changePct: number;
  return1M: number;
  return12M: number;
  issuer: string;
  fundType: string;
}

export interface LiveGoldSnapshot {
  spotUsdPerOz: number;
  changePct: number;
  usdVnd: number;
  worldVndPerLuong: number;
  worldVndPerChi: number;
  sjcVndPerLuong: number;
  sjcSellVndPerLuong: number;
  sjcVndPerChi: number;
  sjcSellVndPerChi: number;
  ring9999VndPerLuong: number;
  ring9999SellVndPerLuong: number;
  ring9999VndPerChi: number;
  ring9999SellVndPerChi: number;
  domesticUpdatedAt: string;
  source: string;
  pricingNote: string;
}

export interface WealthBaseSnapshot {
  fetchedAt: string;
  sources: string[];
  funds: Record<string, LiveFundQuote>;
  fundList: LiveFundQuote[];
  etfs: Record<string, { price: number; changePct: number; lastDate: string }>;
  gold: LiveGoldSnapshot;
}

interface PnjGoldItem {
  masp?: string;
  tensp?: string;
  giamua?: number | string;
  giaban?: number | string;
}

interface PnjGoldResponse {
  data?: PnjGoldItem[];
  updateDate?: string;
}

interface CafefGoldResponse {
  Data?: {
    goldPriceWorlds?: {
      price?: number;
      changePricePercent?: number;
      goldPriceWorldVND?: number;
    };
  };
}

export const CACHE_TTL_MS = 3 * 60 * 1000;
export const FORCE_COOLDOWN_MS = 15 * 1000;
const SYMBOL_CACHE_TTL_MS = 15 * 60 * 1000;
const DEFAULT_ETF_CODES = ['E1VFVN30', 'FUEVFVND', 'FUESSVFL', 'FUEKIV30'] as const;

let cachedPayload: LiveMarketPayload | null = null;
let lastFetchedMs = 0;
let inflightPromise: Promise<LiveMarketPayload> | null = null;

const symbolInfoCache = new Map<string, { info: VndirectSymbolInfo; fetchedAtMs: number }>();

let cachedWealthBase: WealthBaseSnapshot | null = null;
let lastWealthFetchedMs = 0;
let inflightWealthBase: Promise<WealthBaseSnapshot> | null = null;
const extraStockCache = new Map<
  string,
  { price: number; changePct: number; lastDate: string; fetchedAtMs: number }
>();

export function getCachedMarketPayload(): LiveMarketPayload | null {
  return cachedPayload;
}

export function formatDdMm(epochSec: number): string {
  const d = new Date(epochSec * 1000);
  const dd = String(d.getUTCDate()).padStart(2, '0');
  const mm = String(d.getUTCMonth() + 1).padStart(2, '0');
  return `${dd}/${mm}`;
}

export function formatIsoDate(epochSec: number): string {
  return new Date(epochSec * 1000).toISOString().slice(0, 10);
}

function avg(nums: number[]): number {
  if (nums.length === 0) return 0;
  return nums.reduce((a, b) => a + b, 0) / nums.length;
}

export function roundToStep(vndPrice: number): number {
  if (vndPrice < 10000) return Math.round(vndPrice / 10) * 10;
  if (vndPrice < 50000) return Math.round(vndPrice / 50) * 50;
  return Math.round(vndPrice / 100) * 100;
}

function clamp(val: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, val));
}

function computeRsScore(stockRetPct: number, indexRetPct: number): number {
  const alpha = stockRetPct - indexRetPct;
  return Math.round(clamp(65 + alpha * 1.8, 15, 99));
}

export async function fetchJsonWithTimeout<T>(url: string, timeoutMs = 7000): Promise<T | null> {
  try {
    const res = await fetch(url, {
      headers: {
        'User-Agent': 'Mozilla/5.0 (compatible; VietStockDesk/1.0)',
        Accept: '*/*',
      },
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (!res.ok) return null;
    return (await res.json()) as T;
  } catch {
    return null;
  }
}

export async function fetchVndirectHistory(
  symbol: string,
  lookbackDays = 110
): Promise<DchartResponse | null> {
  if (!/^[A-Z0-9]{2,10}$/.test(symbol)) return null;
  const to = Math.floor(Date.now() / 1000);
  const from = to - lookbackDays * 86400;
  const url = `https://dchart-api.vndirect.com.vn/dchart/history?resolution=D&symbol=${encodeURIComponent(
    symbol
  )}&from=${from}&to=${to}`;
  const data = await fetchJsonWithTimeout<DchartResponse>(url, 7500);
  if (!data || !Array.isArray(data.t) || !Array.isArray(data.c) || data.t.length < 5) {
    return null;
  }
  return data;
}

interface FinfoStockPriceRow {
  code?: string;
  date?: string;
  close?: number;
  high?: number;
  low?: number;
  adClose?: number;
  adHigh?: number;
  adLow?: number;
  nmVolume?: number;
  ptVolume?: number;
}

async function fetchBatchedVndirectStockPrices(
  tickers: string[],
  lookbackDays = 125
): Promise<Map<string, DchartResponse>> {
  const resultMap = new Map<string, DchartResponse>();
  if (tickers.length === 0) return resultMap;

  const sinceIso = new Date(Date.now() - lookbackDays * 86400_000).toISOString().slice(0, 10);
  const chunkSize = 10;
  const chunks: string[][] = [];
  for (let i = 0; i < tickers.length; i += chunkSize) {
    chunks.push(tickers.slice(i, i + chunkSize));
  }

  const responses = await Promise.all(
    chunks.map(async (chunk) => {
      const url = `https://api-finfo.vndirect.com.vn/v4/stock_prices?sort=date:asc&q=code:${chunk.join(
        ','
      )}~date:gte:${sinceIso}&size=2000`;
      const resp = await fetchJsonWithTimeout<{ data?: FinfoStockPriceRow[] }>(url, 7500);
      return Array.isArray(resp?.data) ? resp.data : [];
    })
  );

  const grouped = new Map<string, FinfoStockPriceRow[]>();
  for (const rows of responses) {
    for (const row of rows) {
      const code = String(row.code || '').toUpperCase().trim();
      if (!code || !row.date) continue;
      const list = grouped.get(code);
      if (list) list.push(row);
      else grouped.set(code, [row]);
    }
  }

  for (const [code, rows] of grouped.entries()) {
    rows.sort((a, b) => String(a.date || '').localeCompare(String(b.date || '')));
    const t: number[] = [];
    const c: number[] = [];
    const h: number[] = [];
    const l: number[] = [];
    const v: number[] = [];
    for (const row of rows) {
      const closeVal = Number(row.adClose || row.close || 0);
      if (!Number.isFinite(closeVal) || closeVal <= 0) continue;
      const highVal = Number(row.adHigh || row.high || closeVal);
      const lowVal = Number(row.adLow || row.low || closeVal);
      const volVal = Number(row.nmVolume ?? row.ptVolume ?? 0);
      const ts = Math.floor(new Date(`${String(row.date).slice(0, 10)}T08:00:00Z`).getTime() / 1000);
      if (!Number.isFinite(ts)) continue;
      t.push(ts);
      c.push(closeVal);
      h.push(Number.isFinite(highVal) && highVal > 0 ? highVal : closeVal);
      l.push(Number.isFinite(lowVal) && lowVal > 0 ? lowVal : closeVal);
      v.push(Number.isFinite(volVal) && volVal >= 0 ? volVal : 0);
    }
    if (c.length >= 5) {
      resultMap.set(code, { t, c, h, l, v, s: 'ok' });
    }
  }

  return resultMap;
}

export async function fetchVndirectSymbolInfo(symbol: string): Promise<VndirectSymbolInfo | null> {
  if (!/^[A-Z0-9]{2,10}$/.test(symbol)) return null;
  const cached = symbolInfoCache.get(symbol);
  if (cached && Date.now() - cached.fetchedAtMs < SYMBOL_CACHE_TTL_MS) {
    return cached.info;
  }
  const url = `https://dchart-api.vndirect.com.vn/dchart/symbols?symbol=${encodeURIComponent(symbol)}`;
  const raw = await fetchJsonWithTimeout<{
    symbol?: string;
    description?: string;
    'exchange-listed'?: string;
    'exchange-traded'?: string;
    type?: string;
  }>(url, 5000);
  if (!raw || !raw.symbol) return null;
  const info: VndirectSymbolInfo = {
    symbol: String(raw.symbol).toUpperCase(),
    name: String(raw.description || raw.symbol).trim(),
    exchange: String(raw['exchange-listed'] || raw['exchange-traded'] || 'HOSE').toUpperCase(),
    type: String(raw.type || 'STOCK').toUpperCase(),
  };
  symbolInfoCache.set(symbol, { info, fetchedAtMs: Date.now() });
  return info;
}

async function fetchYahooMacroSeries(symbol: string): Promise<{
  latest: number;
  deltaPct: number;
  deltaAbs: number;
  history: { label: string; value: number }[];
} | null> {
  const url = `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(
    symbol
  )}?range=1mo&interval=1d`;
  const data = await fetchJsonWithTimeout<YahooChartResponse>(url, 7000);
  const res = data?.chart?.result?.[0];
  if (!res) return null;
  const timestamps = res.timestamp ?? [];
  const closes = res.indicators?.quote?.[0]?.close ?? [];
  const pts: { label: string; value: number }[] = [];
  for (let i = 0; i < timestamps.length; i += 1) {
    const val = closes[i];
    if (typeof val === 'number' && Number.isFinite(val)) {
      pts.push({ label: formatDdMm(timestamps[i]), value: Number(val.toFixed(2)) });
    }
  }
  if (pts.length < 2) return null;
  const latest = pts[pts.length - 1].value;
  const prev = pts[pts.length - 2].value;
  const weekBase = pts[Math.max(0, pts.length - 6)].value;
  return {
    latest,
    deltaPct: weekBase > 0 ? ((latest - weekBase) / weekBase) * 100 : 0,
    deltaAbs: latest - prev,
    history: pts.slice(-8),
  };
}

async function fetchUsdVndRate(): Promise<number | null> {
  const data = await fetchJsonWithTimeout<{ rates?: { VND?: number } }>(
    'https://open.er-api.com/v6/latest/USD',
    6500
  );
  const rate = data?.rates?.VND;
  return typeof rate === 'number' && rate > 15000 && rate < 40000 ? Math.round(rate) : null;
}

async function fetchVndirectRatios(
  tickers: string[]
): Promise<Record<string, LiveFundamentalPatch>> {
  const out: Record<string, LiveFundamentalPatch> = {};
  if (tickers.length === 0) return out;
  const codeList = tickers.join(',');
  const ratioCodes = 'PRICE_TO_EARNINGS,PRICE_TO_BOOK,ROAE_TR_AVG5Q';
  const url = `https://finfo-api.vndirect.com.vn/v4/ratios/latest?filter=ratioCode:${ratioCodes}&where=code:${codeList}&size=300`;
  const resp = await fetchJsonWithTimeout<{
    data?: Array<{ code?: string; ratioCode?: string; value?: number }>;
  }>(url, 4500);
  if (!resp || !Array.isArray(resp.data)) return out;
  for (const row of resp.data) {
    const ticker = String(row.code || '').toUpperCase().trim();
    const val = Number(row.value);
    if (!ticker || !Number.isFinite(val) || val <= 0) continue;
    if (!out[ticker]) out[ticker] = {};
    if (row.ratioCode === 'PRICE_TO_EARNINGS' && val < 200) {
      out[ticker].pe = Number(val.toFixed(1));
    } else if (row.ratioCode === 'PRICE_TO_BOOK' && val < 30) {
      out[ticker].pb = Number(val.toFixed(2));
    } else if (row.ratioCode === 'ROAE_TR_AVG5Q' && val < 2) {
      // VNDirect returns decimal ratio (e.g. 0.215 = 21.5%)
      out[ticker].roe = Number((val * 100).toFixed(1));
    } else if (row.ratioCode === 'ROAE_TR_AVG5Q' && val >= 2 && val < 120) {
      out[ticker].roe = Number(val.toFixed(1));
    }
  }
  return out;
}

async function fetchVndirectForeignFlow(): Promise<LiveForeignSession[]> {
  const url =
    'https://finfo-api.vndirect.com.vn/v4/foreigns?sort=tradingDate:desc&size=10&q=code:VNINDEX';
  const resp = await fetchJsonWithTimeout<{
    data?: Array<{ tradingDate?: string; netVal?: number }>;
  }>(url, 4500);
  if (!resp || !Array.isArray(resp.data) || resp.data.length === 0) return [];
  const rows: LiveForeignSession[] = [];
  for (const item of resp.data) {
    const iso = String(item.tradingDate || '').slice(0, 10);
    const netVal = Number(item.netVal);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(iso) || !Number.isFinite(netVal)) continue;
    const [, mm, dd] = iso.split('-');
    rows.push({
      date: `${dd}/${mm}`,
      isoDate: iso,
      foreignNetBil: Math.round(netVal / 1_000_000_000),
    });
  }
  return rows.reverse();
}

export interface BatchCustomQuote {
  ticker: string;
  name: string;
  exchange: string;
  price: number;
  refPrice: number;
  changePct: number;
  avgVal20dBil: number;
  aboveMa20: boolean;
  aboveMa50: boolean;
  rs3M: number;
  basePattern: string;
  technicalScoreRaw: number;
  pivotPrice: number;
  stopLossRef: number;
  volRatio20d: number;
  lastDate: string;
  pe?: number;
  pb?: number;
  roe?: number;
}

export async function fetchBatchTickerQuotes(
  rawTickers: string
): Promise<Record<string, BatchCustomQuote>> {
  const uniqueTickers = Array.from(
    new Set(
      rawTickers
        .split(',')
        .map((t) => t.trim().toUpperCase())
        .filter((t) => /^[A-Z0-9]{2,10}$/.test(t))
    )
  ).slice(0, 25);

  const out: Record<string, BatchCustomQuote> = {};
  if (uniqueTickers.length === 0) return out;

  const [ratiosMap, results] = await Promise.all([
    fetchVndirectRatios(uniqueTickers),
    Promise.all(
      uniqueTickers.map(async (ticker) => {
        const [hist, info] = await Promise.all([
          fetchVndirectHistory(ticker, 120),
          fetchVndirectSymbolInfo(ticker),
        ]);
        if (!hist || !hist.c || !hist.t || hist.c.length < 2) return null;
        const closes = hist.c;
        const highs = hist.h ?? closes;
        const lows = hist.l ?? closes;
        const vols = hist.v ?? [];
        const n = closes.length;
        const lastK = closes[n - 1];
        const prevK = closes[n - 2];
        const ma20 = avg(closes.slice(-20));
        const ma50 = avg(closes.slice(-50));
        const aboveMa20 = lastK >= ma20;
        const aboveMa50 = lastK >= ma50;

        const volSlice20 = vols.slice(-20);
        const avgVol20 = avg(volSlice20);
        const latestVol = vols[n - 1] || 0;
        const volRatio20d = avgVol20 > 0 ? Number((latestVol / avgVol20).toFixed(2)) : 1;

        const vals20 = closes
          .slice(-20)
          .map((c, idx) => (c * (volSlice20[idx] || 0)) / 1_000_000);
        const avgVal20dBil = Math.max(1, Math.round(avg(vals20)));

        const c3M = closes[Math.max(0, n - 61)];
        const return3M = c3M > 0 ? ((lastK - c3M) / c3M) * 100 : 0;
        const rs3M = computeRsScore(return3M, 0);

        const high20K = Math.max(...highs.slice(-20));
        const low10K = Math.min(...lows.slice(-10));
        const rawStopK = Math.max(low10K * 0.99, lastK * 0.93);
        const changePct = prevK > 0 ? Number((((lastK - prevK) / prevK) * 100).toFixed(2)) : 0;
        const distFromHigh20Pct = high20K > 0 ? ((high20K - lastK) / high20K) * 100 : 10;

        let basePattern = 'Đi ngang tích lũy';
        if (aboveMa20 && aboveMa50 && distFromHigh20Pct <= 1.5 && volRatio20d >= 1.3) {
          basePattern = 'Vượt đỉnh 20 phiên kèm Vol lớn';
        } else if (aboveMa20 && aboveMa50 && distFromHigh20Pct <= 4) {
          basePattern = 'Siết nền sát đỉnh 20 phiên';
        } else if (aboveMa20 && aboveMa50) {
          basePattern = 'Xu hướng tăng trên MA20/MA50';
        } else if (!aboveMa20 && aboveMa50) {
          basePattern = 'Kiểm định hỗ trợ MA50';
        } else if (!aboveMa20 && !aboveMa50 && changePct < -2) {
          basePattern = 'Suy yếu dưới MA20 & MA50';
        } else {
          basePattern = 'Tích lũy dưới đường MA20';
        }

        let techScore = 30;
        if (aboveMa20) techScore += 18;
        if (aboveMa50) techScore += 16;
        if (distFromHigh20Pct <= 3) techScore += 14;
        else if (distFromHigh20Pct <= 7) techScore += 8;
        if (volRatio20d >= 1.4 && changePct > 0) techScore += 12;
        else if (volRatio20d >= 1.1 && changePct >= 0) techScore += 6;
        if (rs3M >= 75) techScore += 10;
        else if (rs3M >= 60) techScore += 5;

        return {
          ticker,
          name: info?.name || ticker,
          exchange: info?.exchange || 'HOSE',
          price: roundToStep(lastK * 1000),
          refPrice: roundToStep(prevK * 1000),
          changePct,
          avgVal20dBil,
          aboveMa20,
          aboveMa50,
          rs3M,
          basePattern,
          technicalScoreRaw: clamp(Math.round(techScore), 15, 98),
          pivotPrice: roundToStep(high20K * 1000),
          stopLossRef: roundToStep(Math.min(rawStopK, lastK * 0.965) * 1000),
          volRatio20d,
          lastDate: formatIsoDate(hist.t[n - 1]),
        } satisfies BatchCustomQuote;
      })
    ),
  ]);

  for (const r of results) {
    if (!r) continue;
    const ratios = ratiosMap[r.ticker];
    out[r.ticker] = {
      ...r,
      pe: ratios?.pe,
      pb: ratios?.pb,
      roe: ratios?.roe,
    };
  }
  return out;
}

async function buildLiveMarketSnapshot(): Promise<LiveMarketPayload> {
  const sources = new Set<string>();
  const nowVnTime = new Date().toLocaleTimeString('vi-VN', {
    hour: '2-digit',
    minute: '2-digit',
    timeZone: 'Asia/Ho_Chi_Minh',
  });

  const [vnIndexRaw, vn30Raw, usdVnd, dxySeries, us10ySeries, fundamentalPatches, foreignSessions] =
    await Promise.all([
      fetchVndirectHistory('VNINDEX', 120),
      fetchVndirectHistory('VN30', 120),
      fetchUsdVndRate(),
      fetchYahooMacroSeries('DX-Y.NYB'),
      fetchYahooMacroSeries('^TNX'),
      fetchVndirectRatios(TRACKED_TICKERS.map((t) => t.ticker)),
      fetchVndirectForeignFlow(),
    ]);

  if (vnIndexRaw) sources.add('VNDirect DChart (HOSE/HNX/UPCoM)');
  if (Object.keys(fundamentalPatches).length > 0) sources.add('VNDirect Finfo Ratios (P/E, P/B, ROE)');
  if (foreignSessions.length > 0) sources.add('VNDirect Khối ngoại HOSE (Live)');
  if (usdVnd) sources.add('Open ExchangeRate API (USD/VND)');
  if (dxySeries || us10ySeries) sources.add('Yahoo Finance (DXY / US10Y)');

  // Batch fetch 125-day OHLCV for all 40 tracked tickers in just 4 HTTP requests (fast & Cloudflare Workers safe)
  const stockHistories = await fetchBatchedVndirectStockPrices(
    TRACKED_TICKERS.map((t) => t.ticker),
    125
  );

  // Fallback to DChart only for any ticker missing from Finfo batch (capped to keep subrequests low)
  const missingTickers = TRACKED_TICKERS.filter((t) => !stockHistories.has(t.ticker)).slice(0, 8);
  if (missingTickers.length > 0) {
    const fallbackResults = await Promise.all(
      missingTickers.map(async (item) => ({
        ticker: item.ticker,
        hist: await fetchVndirectHistory(item.ticker, 120),
      }))
    );
    for (const r of fallbackResults) {
      if (r.hist) stockHistories.set(r.ticker, r.hist);
    }
  }

  let vnRet1M = 0;
  let vnRet3M = 0;
  let latestTradingDate = new Date().toISOString().slice(0, 10);

  if (vnIndexRaw && vnIndexRaw.c && vnIndexRaw.t) {
    const n = vnIndexRaw.c.length;
    const lastC = vnIndexRaw.c[n - 1];
    const c1M = vnIndexRaw.c[Math.max(0, n - 21)];
    const c3M = vnIndexRaw.c[Math.max(0, n - 61)];
    vnRet1M = c1M > 0 ? ((lastC - c1M) / c1M) * 100 : 0;
    vnRet3M = c3M > 0 ? ((lastC - c3M) / c3M) * 100 : 0;
    latestTradingDate = formatIsoDate(vnIndexRaw.t[n - 1]);
  }

  const stocks: Record<string, LiveStockPatch> = {};
  let advCount = 0;
  let decCount = 0;
  let unchCount = 0;
  let aboveMa20Count = 0;
  let aboveMa50Count = 0;

  for (const item of TRACKED_TICKERS) {
    const hist = stockHistories.get(item.ticker);
    if (!hist || !hist.c || !hist.v || !hist.t || hist.c.length < 5) continue;

    const closes = hist.c;
    const highs = hist.h ?? closes;
    const lows = hist.l ?? closes;
    const vols = hist.v;
    const n = closes.length;

    const lastK = closes[n - 1];
    const prevK = closes[n - 2];
    const price = roundToStep(lastK * 1000);
    const refPrice = roundToStep(prevK * 1000);
    const changePct = prevK > 0 ? Number((((lastK - prevK) / prevK) * 100).toFixed(2)) : 0;

    if (changePct > 0.05) advCount += 1;
    else if (changePct < -0.05) decCount += 1;
    else unchCount += 1;

    const ma20 = avg(closes.slice(-20));
    const ma50 = avg(closes.slice(-50));
    const aboveMa20 = lastK >= ma20;
    const aboveMa50 = lastK >= ma50;
    if (aboveMa20) aboveMa20Count += 1;
    if (aboveMa50) aboveMa50Count += 1;

    const volSlice20 = vols.slice(-20);
    const avgVol20 = avg(volSlice20);
    const latestVol = vols[n - 1] || 0;
    const volRatio20d = avgVol20 > 0 ? Number((latestVol / avgVol20).toFixed(2)) : 1;

    const vals20 = closes.slice(-20).map((c, idx) => (c * (volSlice20[idx] || 0)) / 1_000_000);
    const avgVal20dBil = Math.max(1, Math.round(avg(vals20)));

    const c1W = closes[Math.max(0, n - 6)];
    const c1M = closes[Math.max(0, n - 21)];
    const c3M = closes[Math.max(0, n - 61)];
    const return1W = c1W > 0 ? Number((((lastK - c1W) / c1W) * 100).toFixed(2)) : 0;
    const return1M = c1M > 0 ? Number((((lastK - c1M) / c1M) * 100).toFixed(2)) : 0;
    const return3M = c3M > 0 ? Number((((lastK - c3M) / c3M) * 100).toFixed(2)) : 0;

    const rs1M = computeRsScore(return1M, vnRet1M);
    const rs3M = computeRsScore(return3M, vnRet3M);

    const high20K = Math.max(...highs.slice(-20));
    const low10K = Math.min(...lows.slice(-10));
    const pivotPrice = roundToStep(high20K * 1000);
    const rawStopK = Math.max(low10K * 0.99, lastK * 0.93);
    const stopLossRef = roundToStep(Math.min(rawStopK, lastK * 0.965) * 1000);

    const distFromHigh20Pct = high20K > 0 ? ((high20K - lastK) / high20K) * 100 : 10;

    let basePattern = 'Đi ngang tích lũy';
    if (aboveMa20 && aboveMa50 && distFromHigh20Pct <= 1.5 && volRatio20d >= 1.3) {
      basePattern = 'Vượt đỉnh 20 phiên kèm Vol lớn';
    } else if (aboveMa20 && aboveMa50 && distFromHigh20Pct <= 4) {
      basePattern = 'Siết nền sát đỉnh 20 phiên';
    } else if (aboveMa20 && aboveMa50) {
      basePattern = 'Xu hướng tăng trên MA20/MA50';
    } else if (!aboveMa20 && aboveMa50) {
      basePattern = 'Kiểm định hỗ trợ MA50';
    } else if (!aboveMa20 && !aboveMa50 && changePct < -2) {
      basePattern = 'Suy yếu dưới MA20 & MA50';
    } else {
      basePattern = 'Tích lũy dưới đường MA20';
    }

    let techScore = 30;
    if (aboveMa20) techScore += 18;
    if (aboveMa50) techScore += 16;
    if (distFromHigh20Pct <= 3) techScore += 14;
    else if (distFromHigh20Pct <= 7) techScore += 8;
    if (volRatio20d >= 1.4 && changePct > 0) techScore += 12;
    else if (volRatio20d >= 1.1 && changePct >= 0) techScore += 6;
    if (rs3M >= 75) techScore += 10;
    else if (rs3M >= 60) techScore += 5;

    stocks[item.ticker] = {
      ticker: item.ticker,
      price,
      refPrice,
      changePct,
      avgVal20dBil,
      volRatio20d,
      aboveMa20,
      aboveMa50,
      rs1M,
      rs3M,
      return1W,
      return1M,
      pivotPrice,
      stopLossRef,
      basePattern,
      technicalScoreRaw: clamp(Math.round(techScore), 15, 98),
      lastDate: formatIsoDate(hist.t[n - 1]),
    };
  }

  const liveTickerCount = Object.keys(stocks).length;
  const livePctAboveMa20 =
    liveTickerCount > 0 ? Math.round((aboveMa20Count / liveTickerCount) * 100) : 65;
  const livePctAboveMa50 =
    liveTickerCount > 0 ? Math.round((aboveMa50Count / liveTickerCount) * 100) : 60;

  const vnIndexSessions: LiveSession[] = [];
  let distributionDays25 = 0;
  let suggestedRegime: 'Uptrend' | 'Sideway' | 'Downtrend' = 'Sideway';

  if (vnIndexRaw && vnIndexRaw.t && vnIndexRaw.c && vnIndexRaw.v) {
    const vn30ByDate = new Map<string, number>();
    if (vn30Raw && vn30Raw.t && vn30Raw.c) {
      for (let i = 0; i < vn30Raw.t.length; i += 1) {
        vn30ByDate.set(formatIsoDate(vn30Raw.t[i]), Number(vn30Raw.c[i].toFixed(2)));
      }
    }

    const totalBars = vnIndexRaw.t.length;
    const startIdx = Math.max(1, totalBars - 25);
    const all25: LiveSession[] = [];

    for (let i = startIdx; i < totalBars; i += 1) {
      const c = vnIndexRaw.c[i];
      const prevC = vnIndexRaw.c[i - 1];
      const v = vnIndexRaw.v[i] || 0;
      const prevV = vnIndexRaw.v[i - 1] || 0;
      const changePct = prevC > 0 ? Number((((c - prevC) / prevC) * 100).toFixed(2)) : 0;
      const isoDate = formatIsoDate(vnIndexRaw.t[i]);
      const valueBilVnd = Math.max(4000, Math.round((v * 24) / 1_000_000));

      let eventTag: 'DISTRIBUTION' | 'FTD' | 'PULLBACK' | undefined;
      let eventNote: string | undefined;

      if (changePct <= -0.25 && v > prevV * 1.02) {
        eventTag = 'DISTRIBUTION';
        distributionDays25 += 1;
        eventNote = `Ngày phân phối #${distributionDays25}: VN-Index giảm ${changePct}% kèm khối lượng tăng so với phiên trước.`;
      } else if (changePct >= 1.25 && v > prevV * 1.1) {
        eventTag = 'FTD';
        eventNote = `Phiên Bùng nổ theo đà (FTD): VN-Index tăng +${changePct}% với dòng tiền mở rộng mạnh.`;
      }

      const isLatest = i === totalBars - 1;
      const estBreadthShift = Math.round(clamp(50 + changePct * 16, 15, 88));

      all25.push({
        date: formatDdMm(vnIndexRaw.t[i]),
        isoDate,
        vnIndex: Number(c.toFixed(2)),
        vn30: vn30ByDate.get(isoDate) ?? Number((c * 1.06).toFixed(2)),
        changePct,
        valueBilVnd,
        advancers: isLatest ? advCount * 16 : Math.round((estBreadthShift / 100) * 440),
        decliners: isLatest ? decCount * 16 : Math.round(((100 - estBreadthShift) / 100) * 440),
        unchanged: isLatest ? unchCount * 16 : 45,
        pctAboveMa20: isLatest ? livePctAboveMa20 : estBreadthShift,
        pctAboveMa50: isLatest ? livePctAboveMa50 : Math.round(clamp(livePctAboveMa50 - 3, 15, 88)),
        eventTag,
        eventNote,
      });
    }

    vnIndexSessions.push(...all25.slice(-20));

    const lastC = vnIndexRaw.c[totalBars - 1];
    const ma20 = avg(vnIndexRaw.c.slice(-20));
    const ma50 = avg(vnIndexRaw.c.slice(-50));

    if (lastC > ma20 && lastC > ma50 && distributionDays25 <= 3) {
      suggestedRegime = 'Uptrend';
    } else if (lastC < ma50 && (distributionDays25 >= 5 || livePctAboveMa20 < 35)) {
      suggestedRegime = 'Downtrend';
    } else {
      suggestedRegime = 'Sideway';
    }
  }

  const sectorGroups = new Map<string, LiveStockPatch[]>();
  for (const item of TRACKED_TICKERS) {
    const patch = stocks[item.ticker];
    if (!patch) continue;
    const list = sectorGroups.get(item.sector) ?? [];
    list.push(patch);
    sectorGroups.set(item.sector, list);
  }

  const sectors: LiveSectorPatch[] = Array.from(sectorGroups.entries()).map(([sector, list]) => {
    const rs1M = Math.round(avg(list.map((x) => x.rs1M)));
    const rs3M = Math.round(avg(list.map((x) => x.rs3M)));
    const change1W = Number(avg(list.map((x) => x.return1W)).toFixed(1));
    const change1M = Number(avg(list.map((x) => x.return1M)).toFixed(1));
    const pctAboveMa20 = Math.round(
      (list.filter((x) => x.aboveMa20).length / Math.max(1, list.length)) * 100
    );
    let waveStage: LiveSectorPatch['waveStage'] = 'Tích lũy';
    if (rs3M >= 80 && pctAboveMa20 >= 65) waveStage = 'Dẫn dắt';
    else if (rs3M >= 70 && change1M > 0) waveStage = 'Mở rộng';
    else if (rs3M < 55 || pctAboveMa20 < 40) waveStage = 'Phân phối';

    return { sector, rs1M, rs3M, change1W, change1M, pctAboveMa20, waveStage };
  });

  const macroPatches: Record<string, LiveMacroPatch> = {};
  if (usdVnd) {
    macroPatches.usdvnd = {
      id: 'usdvnd',
      value: `${usdVnd.toLocaleString('vi-VN')} đ`,
      delta: 'Tỷ giá thị trường trực tiếp',
      direction: usdVnd <= 25500 ? 'positive' : usdVnd <= 26000 ? 'neutral' : 'negative',
      updatedAt: `${nowVnTime} · Trực tiếp`,
      source: 'ExchangeRate API (Live)',
    };
  }
  if (dxySeries) {
    macroPatches.dxy = {
      id: 'dxy',
      value: dxySeries.latest.toLocaleString('vi-VN', {
        minimumFractionDigits: 2,
        maximumFractionDigits: 2,
      }),
      delta: `${dxySeries.deltaPct >= 0 ? '+' : ''}${dxySeries.deltaPct.toFixed(2)}% tuần`,
      direction: dxySeries.latest < 104 ? 'positive' : dxySeries.latest <= 106 ? 'neutral' : 'negative',
      updatedAt: `${nowVnTime} · Trực tiếp`,
      source: 'ICE / Yahoo Finance (Live)',
      history: dxySeries.history,
    };
  }
  if (us10ySeries) {
    const bps = Math.round(us10ySeries.deltaAbs * 100);
    macroPatches.us10y = {
      id: 'us10y',
      value: `${us10ySeries.latest.toFixed(2)}%`,
      delta: `${bps >= 0 ? '+' : ''}${bps} bps phiên`,
      direction: us10ySeries.latest < 4.2 ? 'positive' : us10ySeries.latest <= 4.5 ? 'neutral' : 'negative',
      updatedAt: `${nowVnTime} · Trực tiếp`,
      source: 'US Treasury / Yahoo (Live)',
      history: us10ySeries.history,
    };
  }

  return {
    fetchedAt: new Date().toISOString(),
    latestTradingDate,
    sources: Array.from(sources),
    liveTickerCount,
    suggestedRegime,
    distributionDays25,
    vnIndexSessions,
    stocks,
    sectors,
    macroPatches,
    fundamentalPatches,
    foreignSessions,
  };
}

export async function getMarketSnapshot(force = false): Promise<LiveMarketPayload> {
  const now = Date.now();
  if (!force && cachedPayload && now - lastFetchedMs < CACHE_TTL_MS) {
    return cachedPayload;
  }
  if (force && cachedPayload && now - lastFetchedMs < FORCE_COOLDOWN_MS) {
    return cachedPayload;
  }
  if (inflightPromise) return inflightPromise;

  inflightPromise = buildLiveMarketSnapshot()
    .then((payload) => {
      cachedPayload = payload;
      lastFetchedMs = Date.now();
      return payload;
    })
    .finally(() => {
      inflightPromise = null;
    });

  return inflightPromise;
}

async function fetchFmarketFunds(): Promise<LiveFundQuote[]> {
  try {
    const res = await fetch('https://api.fmarket.vn/res/products/filter', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
        'User-Agent': 'Mozilla/5.0 (compatible; VietStockDesk/1.0)',
      },
      body: JSON.stringify({
        types: ['NEW_FUND', 'TRADING_FUND'],
        issuerIds: [],
        sortOrder: 'DESC',
        sortField: 'navTo12Months',
        page: 1,
        pageSize: 100,
        isIpo: false,
        fundAssetTypes: [],
        bondRemainPeriods: [],
        searchField: '',
        isBuyByReward: false,
        thirdAppIds: [],
      }),
      signal: AbortSignal.timeout(8000),
    });
    if (!res.ok) return [];
    const json = (await res.json()) as { data?: { rows?: FmarketRow[] } };
    const rows = json?.data?.rows ?? [];
    const parsed: LiveFundQuote[] = [];
    for (const row of rows) {
      const code = String(row.shortName || row.code || '').toUpperCase().trim();
      const nav = Number(row.nav);
      if (!code || !Number.isFinite(nav) || nav <= 0) continue;
      parsed.push({
        code,
        internalCode: String(row.code || code).toUpperCase().trim(),
        name: String(row.name || code).trim(),
        nav: Number(nav.toFixed(2)),
        changePct: Number((row.productNavChange?.navToPrevious ?? 0).toFixed(2)),
        return1M: Number((row.productNavChange?.navTo1Months ?? 0).toFixed(2)),
        return12M: Number((row.productNavChange?.navTo12Months ?? 0).toFixed(2)),
        issuer: String(row.owner?.shortName || 'Quỹ mở VN').trim(),
        fundType: String(row.dataFundAssetType?.code || 'BALANCED').toUpperCase(),
      });
    }
    return parsed;
  } catch {
    return [];
  }
}

async function fetchGoldLiveSnapshot(usdVndInput: number | null): Promise<LiveGoldSnapshot> {
  const usdVnd = usdVndInput ?? 25450;
  let spotUsdPerOz = 3660;
  let changePct = 0;
  let worldVndPerLuong = Math.round((spotUsdPerOz * usdVnd * 1.20565) / 50000) * 50000;

  const [pnjData, cafefData, comexData] = await Promise.all([
    fetchJsonWithTimeout<PnjGoldResponse>(
      'https://edge-api.pnj.io/ecom-frontend/v1/get-gold-price?zone=00',
      6500
    ),
    fetchJsonWithTimeout<CafefGoldResponse>(
      'https://cafef.vn/du-lieu/Ajax/ajaxgoldpricehistory.ashx?index=1m',
      6500
    ),
    fetchJsonWithTimeout<YahooChartResponse>(
      'https://query1.finance.yahoo.com/v8/finance/chart/GC=F?range=5d&interval=1d',
      6500
    ),
  ]);

  const cafefWorld = cafefData?.Data?.goldPriceWorlds;
  if (cafefWorld && typeof cafefWorld.price === 'number' && cafefWorld.price > 1000) {
    spotUsdPerOz = Number(cafefWorld.price.toFixed(2));
    changePct = Number((cafefWorld.changePricePercent ?? 0).toFixed(2));
    if (
      typeof cafefWorld.goldPriceWorldVND === 'number' &&
      cafefWorld.goldPriceWorldVND > 50_000_000
    ) {
      worldVndPerLuong = Math.round(cafefWorld.goldPriceWorldVND / 50000) * 50000;
    } else {
      worldVndPerLuong = Math.round((spotUsdPerOz * usdVnd * 1.20565) / 50000) * 50000;
    }
  } else {
    const meta = comexData?.chart?.result?.[0]?.meta;
    if (
      meta &&
      typeof meta.regularMarketPrice === 'number' &&
      Number.isFinite(meta.regularMarketPrice) &&
      meta.regularMarketPrice > 1000
    ) {
      spotUsdPerOz = Number(meta.regularMarketPrice.toFixed(2));
      const prev =
        typeof meta.chartPreviousClose === 'number' && meta.chartPreviousClose > 0
          ? meta.chartPreviousClose
          : spotUsdPerOz;
      changePct = prev > 0 ? Number((((spotUsdPerOz - prev) / prev) * 100).toFixed(2)) : 0;
      worldVndPerLuong = Math.round((spotUsdPerOz * usdVnd * 1.20565) / 50000) * 50000;
    }
  }

  const worldVndPerChi = Math.round(worldVndPerLuong / 10);

  const pnjItems = Array.isArray(pnjData?.data) ? pnjData.data : [];
  const sjcItem = pnjItems.find((x) => String(x.masp || '').toUpperCase() === 'SJC');
  const ringItem = pnjItems.find((x) => String(x.masp || '').toUpperCase() === 'N24K');

  const sjcBuyChi = Number(sjcItem?.giamua) > 1000 ? Number(sjcItem?.giamua) * 1000 : 0;
  const sjcSellChi = Number(sjcItem?.giaban) > 1000 ? Number(sjcItem?.giaban) * 1000 : 0;
  const ringBuyChi = Number(ringItem?.giamua) > 1000 ? Number(ringItem?.giamua) * 1000 : 0;
  const ringSellChi = Number(ringItem?.giaban) > 1000 ? Number(ringItem?.giaban) * 1000 : 0;

  if (sjcBuyChi > 0 && ringBuyChi > 0) {
    const domesticUpdatedAt = String(pnjData?.updateDate || '').trim();
    return {
      spotUsdPerOz,
      changePct,
      usdVnd,
      worldVndPerLuong,
      worldVndPerChi,
      sjcVndPerLuong: sjcBuyChi * 10,
      sjcSellVndPerLuong: sjcSellChi > 0 ? sjcSellChi * 10 : sjcBuyChi * 10,
      sjcVndPerChi: sjcBuyChi,
      sjcSellVndPerChi: sjcSellChi > 0 ? sjcSellChi : sjcBuyChi,
      ring9999VndPerLuong: ringBuyChi * 10,
      ring9999SellVndPerLuong: ringSellChi > 0 ? ringSellChi * 10 : ringBuyChi * 10,
      ring9999VndPerChi: ringBuyChi,
      ring9999SellVndPerChi: ringSellChi > 0 ? ringSellChi : ringBuyChi,
      domesticUpdatedAt,
      source: 'Bảng giá vàng nội địa trực tiếp (SJC / PNJ 999.9)',
      pricingNote: `Giá vàng SJC & Nhẫn 9999 cập nhật trực tiếp từ bảng giá nội địa${
        domesticUpdatedAt ? ` (${domesticUpdatedAt})` : ''
      }. Tài sản vàng đang nắm giữ được định giá theo giá MUA VÀO thực tế (giá thu mua khi bạn bán lại); có thể nhập giá cửa hàng riêng nếu muốn đối chiếu khác.`,
    };
  }

  const ring9999VndPerLuong = Math.round((worldVndPerLuong * 1.1) / 50000) * 50000;
  const ring9999VndPerChi = Math.round(ring9999VndPerLuong / 10);
  const sjcVndPerLuong = Math.round((worldVndPerLuong * 1.13) / 50000) * 50000;
  const sjcVndPerChi = Math.round(sjcVndPerLuong / 10);

  return {
    spotUsdPerOz,
    changePct,
    usdVnd,
    worldVndPerLuong,
    worldVndPerChi,
    sjcVndPerLuong,
    sjcSellVndPerLuong: sjcVndPerLuong + 4_000_000,
    sjcVndPerChi,
    sjcSellVndPerChi: sjcVndPerChi + 400_000,
    ring9999VndPerLuong,
    ring9999SellVndPerLuong: ring9999VndPerLuong + 4_000_000,
    ring9999VndPerChi,
    ring9999SellVndPerChi: ring9999VndPerChi + 400_000,
    domesticUpdatedAt: '',
    source: 'XAU/USD (COMEX) quy đổi tạm thời',
    pricingNote:
      'Nguồn bảng giá nội địa tạm gián đoạn; đang hiển thị giá quy đổi ước tính từ XAU/USD × USD/VND.',
  };
}

async function buildWealthBaseSnapshot(): Promise<WealthBaseSnapshot> {
  const sources = new Set<string>();
  const [fundList, usdVnd, ...etfHists] = await Promise.all([
    fetchFmarketFunds(),
    fetchUsdVndRate(),
    ...DEFAULT_ETF_CODES.map((code) => fetchVndirectHistory(code, 25)),
  ]);

  if (fundList.length > 0) sources.add(`Fmarket (${fundList.length} chứng chỉ quỹ mở VN)`);
  const gold = await fetchGoldLiveSnapshot(usdVnd);
  sources.add(gold.source);

  const funds: Record<string, LiveFundQuote> = {};
  for (const f of fundList) {
    funds[f.code] = f;
    if (f.internalCode && !funds[f.internalCode]) {
      funds[f.internalCode] = f;
    }
  }

  const etfs: Record<string, { price: number; changePct: number; lastDate: string }> = {};
  DEFAULT_ETF_CODES.forEach((code, idx) => {
    const hist = etfHists[idx];
    if (hist && hist.c && hist.t && hist.c.length >= 2) {
      const n = hist.c.length;
      const lastK = hist.c[n - 1];
      const prevK = hist.c[n - 2];
      etfs[code] = {
        price: roundToStep(lastK * 1000),
        changePct: prevK > 0 ? Number((((lastK - prevK) / prevK) * 100).toFixed(2)) : 0,
        lastDate: formatIsoDate(hist.t[n - 1]),
      };
      sources.add('VNDirect DChart (Cổ phiếu & ETF VN)');
    }
  });

  return {
    fetchedAt: new Date().toISOString(),
    sources: Array.from(sources),
    funds,
    fundList,
    etfs,
    gold,
  };
}

export async function getWealthBaseSnapshot(force = false): Promise<WealthBaseSnapshot> {
  const now = Date.now();
  if (!force && cachedWealthBase && now - lastWealthFetchedMs < CACHE_TTL_MS) {
    return cachedWealthBase;
  }
  if (force && cachedWealthBase && now - lastWealthFetchedMs < FORCE_COOLDOWN_MS) {
    return cachedWealthBase;
  }
  if (inflightWealthBase) return inflightWealthBase;

  inflightWealthBase = buildWealthBaseSnapshot()
    .then((snap) => {
      cachedWealthBase = snap;
      lastWealthFetchedMs = Date.now();
      return snap;
    })
    .finally(() => {
      inflightWealthBase = null;
    });

  return inflightWealthBase;
}

export async function buildWealthPricesPayload(rawTickers: string, force: boolean) {
  const base = await getWealthBaseSnapshot(force);
  const requested = Array.from(
    new Set(
      rawTickers
        .split(',')
        .map((t) => t.toUpperCase().trim())
        .filter((t) => /^[A-Z0-9]{2,10}$/.test(t))
    )
  ).slice(0, 25);

  const stocks: Record<string, { price: number; changePct: number; lastDate: string }> = {
    ...base.etfs,
  };

  if (cachedPayload) {
    for (const [k, v] of Object.entries(cachedPayload.stocks)) {
      stocks[k] = { price: v.price, changePct: v.changePct, lastDate: v.lastDate };
    }
  }

  const now = Date.now();
  const toFetch: string[] = [];
  for (const ticker of requested) {
    if (stocks[ticker] && !force) continue;
    const cachedExtra = extraStockCache.get(ticker);
    if (!force && cachedExtra && now - cachedExtra.fetchedAtMs < CACHE_TTL_MS) {
      stocks[ticker] = {
        price: cachedExtra.price,
        changePct: cachedExtra.changePct,
        lastDate: cachedExtra.lastDate,
      };
      continue;
    }
    toFetch.push(ticker);
  }

  if (toFetch.length > 0) {
    const batchSize = 6;
    for (let i = 0; i < toFetch.length; i += batchSize) {
      const chunk = toFetch.slice(i, i + batchSize);
      const fetched = await Promise.all(
        chunk.map(async (ticker) => {
          const hist = await fetchVndirectHistory(ticker, 25);
          if (!hist || !hist.c || !hist.t || hist.c.length < 2) return null;
          const n = hist.c.length;
          const lastK = hist.c[n - 1];
          const prevK = hist.c[n - 2];
          return {
            ticker,
            price: roundToStep(lastK * 1000),
            changePct: prevK > 0 ? Number((((lastK - prevK) / prevK) * 100).toFixed(2)) : 0,
            lastDate: formatIsoDate(hist.t[n - 1]),
          };
        })
      );
      for (const item of fetched) {
        if (!item) continue;
        stocks[item.ticker] = {
          price: item.price,
          changePct: item.changePct,
          lastDate: item.lastDate,
        };
        extraStockCache.set(item.ticker, {
          price: item.price,
          changePct: item.changePct,
          lastDate: item.lastDate,
          fetchedAtMs: Date.now(),
        });
      }
    }
  }

  return {
    fetchedAt: base.fetchedAt,
    sources: base.sources,
    funds: base.funds,
    fundList: base.fundList,
    stocks,
    gold: base.gold,
  };
}
