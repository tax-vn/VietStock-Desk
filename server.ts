import express from 'express';
import { GoogleGenAI } from '@google/genai';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT || 3000);
const IS_PROD = process.env.NODE_ENV === 'production';

const TRACKED_TICKERS = [
  { ticker: 'MBB', sector: 'Ngân hàng' },
  { ticker: 'SSI', sector: 'Chứng khoán' },
  { ticker: 'HPG', sector: 'Thép & Vật liệu' },
  { ticker: 'CTG', sector: 'Ngân hàng' },
  { ticker: 'MWG', sector: 'Bán lẻ & Tiêu dùng' },
  { ticker: 'MBS', sector: 'Chứng khoán' },
  { ticker: 'FTS', sector: 'Chứng khoán' },
  { ticker: 'TCB', sector: 'Ngân hàng' },
  { ticker: 'ACB', sector: 'Ngân hàng' },
  { ticker: 'VHC', sector: 'Xuất khẩu' },
  { ticker: 'CTD', sector: 'Đầu tư công' },
  { ticker: 'PVS', sector: 'Dầu khí & Hàng không' },
  { ticker: 'ACV', sector: 'Dầu khí & Hàng không' },
  { ticker: 'NKG', sector: 'Thép & Vật liệu' },
  { ticker: 'KDH', sector: 'Bất động sản' },
  { ticker: 'DXG', sector: 'Bất động sản' },
  { ticker: 'PDR', sector: 'Bất động sản' },
] as const;

interface DchartResponse {
  t?: number[];
  c?: number[];
  o?: number[];
  h?: number[];
  l?: number[];
  v?: number[];
  s?: string;
}

interface LiveStockPatch {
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

interface LiveSession {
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

interface LiveMacroPatch {
  id: string;
  value: string;
  delta: string;
  direction: 'positive' | 'neutral' | 'negative';
  updatedAt: string;
  source: string;
  history?: { label: string; value: number }[];
}

interface LiveSectorPatch {
  sector: string;
  rs1M: number;
  rs3M: number;
  change1W: number;
  change1M: number;
  pctAboveMa20: number;
  waveStage: 'Tích lũy' | 'Dẫn dắt' | 'Mở rộng' | 'Phân phối';
}

interface LiveMarketPayload {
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
}

const CACHE_TTL_MS = 3 * 60 * 1000;
const FORCE_COOLDOWN_MS = 15 * 1000;
let cachedPayload: LiveMarketPayload | null = null;
let lastFetchedMs = 0;
let inflightPromise: Promise<LiveMarketPayload> | null = null;

function formatDdMm(epochSec: number): string {
  const d = new Date(epochSec * 1000);
  const dd = String(d.getUTCDate()).padStart(2, '0');
  const mm = String(d.getUTCMonth() + 1).padStart(2, '0');
  return `${dd}/${mm}`;
}

function formatIsoDate(epochSec: number): string {
  return new Date(epochSec * 1000).toISOString().slice(0, 10);
}

function avg(nums: number[]): number {
  if (nums.length === 0) return 0;
  return nums.reduce((a, b) => a + b, 0) / nums.length;
}

function roundToStep(vndPrice: number): number {
  if (vndPrice < 10000) return Math.round(vndPrice / 10) * 10;
  if (vndPrice < 50000) return Math.round(vndPrice / 50) * 50;
  return Math.round(vndPrice / 100) * 100;
}

async function fetchJsonWithTimeout<T>(url: string, timeoutMs = 7000): Promise<T | null> {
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

async function fetchVndirectHistory(symbol: string, lookbackDays = 110): Promise<DchartResponse | null> {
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

interface VndirectSymbolInfo {
  symbol: string;
  name: string;
  exchange: string;
  type: string;
}

const symbolInfoCache = new Map<string, { info: VndirectSymbolInfo; fetchedAtMs: number }>();
const SYMBOL_CACHE_TTL_MS = 15 * 60 * 1000;

async function fetchVndirectSymbolInfo(symbol: string): Promise<VndirectSymbolInfo | null> {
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

function clamp(val: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, val));
}

function computeRsScore(stockRetPct: number, indexRetPct: number): number {
  const alpha = stockRetPct - indexRetPct;
  return Math.round(clamp(65 + alpha * 1.8, 15, 99));
}

async function buildLiveMarketSnapshot(): Promise<LiveMarketPayload> {
  const sources = new Set<string>();
  const nowVnTime = new Date().toLocaleTimeString('vi-VN', {
    hour: '2-digit',
    minute: '2-digit',
    timeZone: 'Asia/Ho_Chi_Minh',
  });

  // 1. Fetch VNINDEX, VN30, USD/VND, DXY, US10Y in parallel
  const [vnIndexRaw, vn30Raw, usdVnd, dxySeries, us10ySeries] = await Promise.all([
    fetchVndirectHistory('VNINDEX', 120),
    fetchVndirectHistory('VN30', 120),
    fetchUsdVndRate(),
    fetchYahooMacroSeries('DX-Y.NYB'),
    fetchYahooMacroSeries('^TNX'),
  ]);

  if (vnIndexRaw) sources.add('VNDirect DChart (HOSE/HNX/UPCoM)');
  if (usdVnd) sources.add('Open ExchangeRate API (USD/VND)');
  if (dxySeries || us10ySeries) sources.add('Yahoo Finance (DXY / US10Y)');

  // 2. Fetch tracked stocks in controlled parallel batches of 6
  const stockHistories = new Map<string, DchartResponse>();
  const batchSize = 6;
  for (let i = 0; i < TRACKED_TICKERS.length; i += batchSize) {
    const chunk = TRACKED_TICKERS.slice(i, i + batchSize);
    const results = await Promise.all(
      chunk.map(async (item) => ({
        ticker: item.ticker,
        hist: await fetchVndirectHistory(item.ticker, 120),
      }))
    );
    for (const r of results) {
      if (r.hist) stockHistories.set(r.ticker, r.hist);
    }
  }

  // Compute VN-Index reference returns (1M = 20 trading days, 3M = 60 trading days)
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

  // 3. Process every stock's live indicators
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

    // Estimated 20d avg trading value in billion VND (close is in thousands VND -> close * vol / 1e6 = billion VND)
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

  // 4. Build VN-Index 20-session history with algorithmic Distribution Days & FTD detection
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

      // Estimate HOSE matched value in billion VND from volume (VN average ~24k VND/share)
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

  // 5. Aggregate live Sector RS Rankings from tracked stocks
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

  // 6. Live Macro patches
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
  };
}

async function getMarketSnapshot(force = false): Promise<LiveMarketPayload> {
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

// ============================================================================
// WEALTH ASSETS LIVE PRICING (FMARKET FUNDS + ETF/STOCKS + GOLD) & AI CRITIQUE
// ============================================================================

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

interface LiveFundQuote {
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

interface LiveGoldSnapshot {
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

interface WealthBaseSnapshot {
  fetchedAt: string;
  sources: string[];
  funds: Record<string, LiveFundQuote>;
  fundList: LiveFundQuote[];
  etfs: Record<string, { price: number; changePct: number; lastDate: string }>;
  gold: LiveGoldSnapshot;
}

const DEFAULT_ETF_CODES = ['E1VFVN30', 'FUEVFVND', 'FUESSVFL', 'FUEKIV30'] as const;
let cachedWealthBase: WealthBaseSnapshot | null = null;
let lastWealthFetchedMs = 0;
let inflightWealthBase: Promise<WealthBaseSnapshot> | null = null;
const extraStockCache = new Map<
  string,
  { price: number; changePct: number; lastDate: string; fetchedAtMs: number }
>();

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

async function fetchGoldLiveSnapshot(usdVndInput: number | null): Promise<LiveGoldSnapshot> {
  const usdVnd = usdVndInput ?? 25450;
  let spotUsdPerOz = 3660;
  let changePct = 0;
  let worldVndPerLuong = Math.round((spotUsdPerOz * usdVnd * 1.20565) / 50000) * 50000;

  // Fetch real Vietnam domestic gold (PNJ/SJC live board) + CafeF/COMEX world spot in parallel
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
    if (typeof cafefWorld.goldPriceWorldVND === 'number' && cafefWorld.goldPriceWorldVND > 50_000_000) {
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

  // Extract real Vietnam SJC & Nhẫn 9999 buy/sell prices (PNJ API returns unit in thousand VND per chỉ)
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

  // Fallback to world converted if domestic feed temporarily unavailable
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

async function getWealthBaseSnapshot(force = false): Promise<WealthBaseSnapshot> {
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

const WEALTH_REVIEW_SCHEMA = {
  type: 'object',
  properties: {
    headline: { type: 'string' },
    overallAssessment: { type: 'string' },
    riskLevel: { type: 'string', enum: ['THAP', 'TRUNG_BINH', 'CAO', 'RAT_CAO'] },
    diversificationScore: { type: 'number' },
    strengths: {
      type: 'array',
      items: { type: 'string' },
    },
    critiques: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          title: { type: 'string' },
          severity: { type: 'string', enum: ['CAO', 'TRUNG_BINH', 'LUU_Y'] },
          counterArgument: { type: 'string' },
          blindSpot: { type: 'string' },
          disciplineAction: { type: 'string' },
        },
        required: ['title', 'severity', 'counterArgument', 'blindSpot', 'disciplineAction'],
      },
    },
    platformAndLiquidityNote: { type: 'string' },
    stressScenarios: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          scenario: { type: 'string' },
          estimatedImpact: { type: 'string' },
          defenseChecklist: { type: 'string' },
        },
        required: ['scenario', 'estimatedImpact', 'defenseChecklist'],
      },
    },
    directAnswer: { type: 'string' },
  },
  required: [
    'headline',
    'overallAssessment',
    'riskLevel',
    'diversificationScore',
    'strengths',
    'critiques',
    'platformAndLiquidityNote',
    'stressScenarios',
    'directAnswer',
  ],
};

async function startServer() {
  const app = express();
  app.disable('x-powered-by');
  app.use(express.json({ limit: '64kb' }));

  // Public read-only live market data endpoint (allowlisted upstream hosts only)
  app.get('/api/market/live', async (req, res) => {
    try {
      const force = req.query.force === '1';
      const data = await getMarketSnapshot(force);
      res.setHeader('Cache-Control', 'public, max-age=60');
      res.json(data);
    } catch (err) {
      console.error('Error building live market snapshot:', err);
      res.status(503).json({ error: 'Không thể tải dữ liệu thị trường lúc này.' });
    }
  });

  // Live single-ticker quote & Vietnamese company name lookup for HOSE/HNX/UPCoM tickers
  app.get('/api/market/quote/:ticker', async (req, res) => {
    const ticker = String(req.params.ticker || '').toUpperCase().trim();
    if (!/^[A-Z0-9]{2,10}$/.test(ticker)) {
      res.status(400).json({ error: 'Mã cổ phiếu không hợp lệ.' });
      return;
    }
    const [hist, info] = await Promise.all([
      fetchVndirectHistory(ticker, 30),
      fetchVndirectSymbolInfo(ticker),
    ]);
    if (!hist || !hist.c || !hist.t || hist.c.length < 2) {
      if (info) {
        res.json({
          ticker,
          name: info.name,
          exchange: info.exchange,
          type: info.type,
          price: 0,
          refPrice: 0,
          changePct: 0,
          lastDate: '',
        });
        return;
      }
      res.status(404).json({ error: `Không tìm thấy dữ liệu cho mã ${ticker}.` });
      return;
    }
    const n = hist.c.length;
    const lastK = hist.c[n - 1];
    const prevK = hist.c[n - 2];
    res.json({
      ticker,
      name: info?.name || ticker,
      exchange: info?.exchange || 'HOSE',
      type: info?.type || 'STOCK',
      price: roundToStep(lastK * 1000),
      refPrice: roundToStep(prevK * 1000),
      changePct: prevK > 0 ? Number((((lastK - prevK) / prevK) * 100).toFixed(2)) : 0,
      lastDate: formatIsoDate(hist.t[n - 1]),
    });
  });

  // Live VNDirect stock ticker autocomplete search
  app.get('/api/market/search', async (req, res) => {
    const q = String(req.query.q || '').toUpperCase().trim();
    if (!/^[A-Z0-9]{1,10}$/.test(q)) {
      res.json({ items: [] });
      return;
    }
    const url = `https://dchart-api.vndirect.com.vn/dchart/search?query=${encodeURIComponent(
      q
    )}&type=&exchange=&limit=8`;
    const raw = await fetchJsonWithTimeout<
      Array<{ symbol?: string; description?: string; exchange?: string; type?: string }>
    >(url, 5000);
    const items = (Array.isArray(raw) ? raw : [])
      .filter((x) => x.symbol && /^[A-Z0-9]{2,10}$/.test(String(x.symbol).toUpperCase()))
      .slice(0, 8)
      .map((x) => ({
        symbol: String(x.symbol).toUpperCase(),
        name: String(x.description || x.symbol).trim(),
        exchange: String(x.exchange || '').toUpperCase(),
        type: String(x.type || ''),
      }));
    res.setHeader('Cache-Control', 'public, max-age=300');
    res.json({ items });
  });

  // Live Wealth Prices: Fmarket Vietnam Mutual Funds + ETF/Stocks (VNDirect) + Physical Gold (COMEX + USD/VND)
  app.get('/api/wealth/prices', async (req, res) => {
    try {
      const force = req.query.force === '1';
      const base = await getWealthBaseSnapshot(force);

      const rawTickers = typeof req.query.tickers === 'string' ? req.query.tickers : '';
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

      // Reuse already-cached market snapshot stocks when available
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

      res.setHeader('Cache-Control', 'public, max-age=60');
      res.json({
        fetchedAt: base.fetchedAt,
        sources: base.sources,
        funds: base.funds,
        fundList: base.fundList,
        stocks,
        gold: base.gold,
      });
    } catch (err) {
      console.error('Error building wealth live prices:', err);
      res.status(503).json({ error: 'Không thể cập nhật giá tài sản trực tuyến lúc này.' });
    }
  });

  // Server-side Gemini AI Wealth Analysis & Devil's Advocate Critique
  app.post('/api/ai/wealth-review', async (req, res) => {
    const apiKey = process.env.GEMINI_API_KEY;
    if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
      res.status(503).json({
        error:
          'Chưa cấu hình GEMINI_API_KEY trên máy chủ. Vui lòng thiết lập khóa trong phần Settings > Secrets của AI Studio.',
      });
      return;
    }

    const body = req.body as {
      mode?: string;
      userQuestion?: string;
      marketContext?: {
        regime?: string;
        vnIndex?: number;
        usdVnd?: number;
        goldUsdPerOz?: number;
      };
      summary?: {
        totalValueVnd?: number;
        totalCostVnd?: number;
        totalPnlVnd?: number;
        totalPnlPct?: number;
        byAssetClass?: Array<{ label: string; valueVnd: number; pct: number }>;
        byPlatform?: Array<{ label: string; valueVnd: number; pct: number }>;
      };
      assets?: Array<{
        code: string;
        name: string;
        assetClass: string;
        platform: string;
        quantity: number;
        unit: string;
        avgBuyPrice: number;
        currentPrice: number;
        marketValueVnd: number;
        pnlVnd: number;
        pnlPct: number;
        weightPct: number;
        buyDate: string;
      }>;
    };

    if (!body || !Array.isArray(body.assets) || body.assets.length === 0) {
      res.status(400).json({ error: 'Danh mục tài sản đang trống, hãy thêm ít nhất 1 tài sản trước khi phân tích.' });
      return;
    }

    const mode =
      body.mode === 'CRITIQUE' || body.mode === 'STRESS_TEST' ? body.mode : 'ANALYZE';
    const userQuestion =
      typeof body.userQuestion === 'string' ? body.userQuestion.trim().slice(0, 400) : '';
    const sanitizedAssets = body.assets.slice(0, 60).map((a) => ({
      code: String(a.code || '').slice(0, 20),
      name: String(a.name || '').slice(0, 80),
      assetClass: String(a.assetClass || '').slice(0, 20),
      platform: String(a.platform || '').slice(0, 20),
      quantity: Number(a.quantity) || 0,
      unit: String(a.unit || '').slice(0, 10),
      avgBuyPrice: Math.round(Number(a.avgBuyPrice) || 0),
      currentPrice: Math.round(Number(a.currentPrice) || 0),
      marketValueVnd: Math.round(Number(a.marketValueVnd) || 0),
      pnlVnd: Math.round(Number(a.pnlVnd) || 0),
      pnlPct: Number((Number(a.pnlPct) || 0).toFixed(2)),
      weightPct: Number((Number(a.weightPct) || 0).toFixed(2)),
      buyDate: String(a.buyDate || '').slice(0, 10),
    }));

    const modeDirective =
      mode === 'CRITIQUE'
        ? 'CHẾ ĐỘ PHẢN BIỆN GAY GẮT (DEVIL’S ADVOCATE): Hãy đứng ở góc nhìn đối lập, nghi ngờ mọi giả định lạc quan của chủ tài khoản, chỉ thẳng những điểm mù, rủi ro tập trung, rủi ro thanh khoản/sàn lưu ký (VPS/SSI/ZaloPay/TCBS) và bẫy tâm lý đang tồn tại trong danh mục.'
        : mode === 'STRESS_TEST'
          ? 'CHẾ ĐỘ KIỂM TRA SỨC CHỊU ĐỰNG (STRESS TEST): Tập trung lượng hóa tác động của các cú sốc vĩ mô đặc thù Việt Nam (VN-Index giảm 15-20%, tỷ giá USD/VND tăng nóng, lãi suất tăng trở lại, chênh lệch mua-bán vàng SJC giãn rộng) lên tổng tài sản.'
          : 'CHẾ ĐỘ PHÂN TÍCH TỔNG THỂ & PHẢN BIỆN CÂN BẰNG: Đánh giá toàn diện cấu trúc tổng tài sản (Cổ phiếu, Chứng chỉ quỹ, Vàng vật chất, Tiền mặt), phân bổ giữa các sàn lưu ký, đồng thời đưa ra các luận điểm phản biện sắc bén để nhà đầu tư rà soát kỷ luật vốn.';

    const systemInstruction = `Bạn là Giám đốc Quản trị Rủi ro & Hoạch định Tài sản Cá nhân độc lập tại thị trường Việt Nam.
Nhiệm vụ: Phân tích và phản biện khách quan toàn bộ danh mục tài sản của người dùng (gồm Cổ phiếu, Chứng chỉ quỹ mở/ETF tại VPS, SSI, ZaloPay, TCBS và Vàng vật chất).

NGUYÊN TẮC BẮT BUỘC:
1. Trả lời 100% bằng tiếng Việt chuyên nghiệp, sắc sảo, đi thẳng vào số liệu thực tế từ danh mục người dùng gửi lên.
2. KHÔNG BAO GIỜ khuyến nghị mua hoặc bán một mã cổ phiếu/quỹ cụ thể nào và KHÔNG cam kết lợi nhuận. Chỉ đánh giá cấu trúc phân bổ tài sản, rủi ro tập trung, tương quan tài sản, rủi ro sàn lưu ký & thanh khoản (ví dụ: chu kỳ T+2.5 của cổ phiếu, thời gian rút tiền T+3..T+5 & phí bán ngắn hạn của chứng chỉ quỹ mở trên ZaloPay/TCBS/SSI, chênh lệch mua-bán của vàng vật chất SJC/nhẫn 9999), và đề xuất nguyên tắc tái cân bằng/quản trị rủi ro.
3. Trong mảng "critiques", phải có ít nhất 3 luận điểm phản biện sắc bén dựa trên con số thật của danh mục (tỷ trọng %, khoản lãi/lỗ, nền tảng lưu giữ).
4. Trong mảng "stressScenarios", ước lượng rõ tác động bằng % và số tiền VNĐ gần đúng lên tổng tài sản hiện có.
5. Trả về đúng JSON hợp lệ theo schema được yêu cầu.`;

    const promptInput = JSON.stringify(
      {
        cheDoPhanTich: modeDirective,
        cauHoiCuTheCuaNhaDauTu: userQuestion || 'Hãy phân tích tổng thể và phản biện thẳng thắn các rủi ro lớn nhất trong cơ cấu tài sản hiện tại của tôi.',
        boiCanhThiTruongVN: {
          trangThaiVnIndex: body.marketContext?.regime || 'Sideway',
          vnIndex: body.marketContext?.vnIndex ?? null,
          usdVnd: body.marketContext?.usdVnd ?? null,
          giaVangTheGioiUsdOz: body.marketContext?.goldUsdPerOz ?? null,
        },
        tongHopDanhMuc: body.summary ?? {},
        chiTietTaiSan: sanitizedAssets,
      },
      null,
      2
    );

    try {
      const ai = new GoogleGenAI({
        apiKey,
        httpOptions: {
          headers: { 'User-Agent': 'aistudio-build' },
        },
      });

      const interaction = await ai.interactions.create({
        model: 'gemini-helium',
        system_instruction: systemInstruction,
        input: promptInput,
        generation_config: {
          thinking_level: 'medium',
        },
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: WEALTH_REVIEW_SCHEMA,
        },
        store: false,
      });

      const rawText = interaction.output_text;
      if (!rawText) {
        res.status(502).json({ error: 'Mô hình AI không trả về nội dung phân tích. Vui lòng thử lại.' });
        return;
      }

      const parsed = JSON.parse(rawText);
      res.json({
        generatedAt: new Date().toISOString(),
        mode,
        ...parsed,
      });
    } catch (err: unknown) {
      const status =
        typeof err === 'object' && err !== null && 'status' in err
          ? Number((err as { status?: number }).status)
          : 500;
      const errMsg = err instanceof Error ? err.message : 'Lỗi kết nối tới dịch vụ AI.';
      console.error('Gemini wealth review error:', status, errMsg);

      if (status === 400 || status === 401 || status === 403) {
        res.status(status).json({
          error:
            'Khóa GEMINI_API_KEY không hợp lệ hoặc chưa đủ quyền truy cập. Vui lòng kiểm tra trong mục Settings > Secrets.',
        });
        return;
      }
      if (status === 429) {
        res.status(429).json({
          error: 'Hệ thống AI đang nhận quá nhiều yêu cầu. Vui lòng chờ vài giây rồi thử lại.',
        });
        return;
      }
      res.status(502).json({
        error: `Không thể hoàn tất phân tích AI lúc này (${errMsg.slice(0, 140)}).`,
      });
    }
  });

  const SCREENER_AI_SCHEMA = {
    type: 'object',
    properties: {
      headline: { type: 'string' },
      marketActionPlan: { type: 'string' },
      suggestedEquityAllocationPct: { type: 'number' },
      topSectors: {
        type: 'array',
        items: {
          type: 'object',
          properties: {
            sector: { type: 'string' },
            reason: { type: 'string' },
          },
          required: ['sector', 'reason'],
        },
      },
      suggestedStocks: {
        type: 'array',
        items: {
          type: 'object',
          properties: {
            ticker: { type: 'string' },
            sector: { type: 'string' },
            confluenceScore: { type: 'number' },
            priorityLevel: { type: 'string', enum: ['UU_TIEN_1', 'THEO_DOI_SAT', 'TICH_LUY'] },
            setupLabel: { type: 'string' },
            thesis: { type: 'string' },
            entryWatchZone: { type: 'string' },
            stopLossZone: { type: 'string' },
            keyRisk: { type: 'string' },
          },
          required: [
            'ticker',
            'sector',
            'confluenceScore',
            'priorityLevel',
            'setupLabel',
            'thesis',
            'entryWatchZone',
            'stopLossZone',
            'keyRisk',
          ],
        },
      },
      cautionStocks: {
        type: 'array',
        items: {
          type: 'object',
          properties: {
            ticker: { type: 'string' },
            reason: { type: 'string' },
          },
          required: ['ticker', 'reason'],
        },
      },
      disciplineNote: { type: 'string' },
    },
    required: [
      'headline',
      'marketActionPlan',
      'suggestedEquityAllocationPct',
      'topSectors',
      'suggestedStocks',
      'cautionStocks',
      'disciplineNote',
    ],
  };

  // Server-side Gemini AI Screener & Confluence Stock Suggestion Engine
  app.post('/api/ai/screener-advisor', async (req, res) => {
    const apiKey = process.env.GEMINI_API_KEY;
    if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
      res.status(503).json({
        error:
          'Chưa cấu hình GEMINI_API_KEY trên máy chủ. Vui lòng thiết lập khóa trong phần Settings > Secrets của AI Studio.',
      });
      return;
    }

    const body = req.body as {
      strategyStyle?: string;
      userPrompt?: string;
      regime?: string;
      weights?: {
        weightMacro?: number;
        weightSector?: number;
        weightFundamental?: number;
        weightTechnical?: number;
      };
      stocks?: Array<{
        ticker: string;
        name: string;
        exchange: string;
        group: string;
        sector: string;
        price: number;
        changePct: number;
        avgVal20dBil: number;
        volRatio20d: number;
        aboveMa20: boolean;
        aboveMa50: boolean;
        rs3M: number;
        basePattern: string;
        pivotPrice: number;
        stopLossRef: number;
        distanceToStopPct: number;
        foreignNet5dBil: number;
        propNet5dBil: number;
        totalScore: number;
        macroPoints: number;
        sectorPoints: number;
        fundamentalPoints: number;
        technicalPoints: number;
        classification: string;
        riskFlags: string[];
        fundamentalSummary: string;
      }>;
    };

    if (!body || !Array.isArray(body.stocks) || body.stocks.length === 0) {
      res.status(400).json({ error: 'Chưa có danh sách cổ phiếu đã chấm điểm để AI sàng lọc.' });
      return;
    }

    const strategyStyle =
      body.strategyStyle === 'GROWTH_VAS' || body.strategyStyle === 'DEFENSIVE_VALUE'
        ? body.strategyStyle
        : 'SECTOR_WAVE';
    const userPrompt =
      typeof body.userPrompt === 'string' ? body.userPrompt.trim().slice(0, 400) : '';

    const sanitizedStocks = body.stocks.slice(0, 40).map((s) => ({
      ticker: String(s.ticker || '').toUpperCase().slice(0, 10),
      name: String(s.name || '').slice(0, 80),
      exchange: String(s.exchange || 'HOSE').slice(0, 10),
      group: String(s.group || 'VN30').slice(0, 15),
      sector: String(s.sector || '').slice(0, 40),
      price: Math.round(Number(s.price) || 0),
      changePct: Number((Number(s.changePct) || 0).toFixed(2)),
      avgVal20dBil: Math.round(Number(s.avgVal20dBil) || 0),
      volRatio20d: Number((Number(s.volRatio20d) || 1).toFixed(2)),
      aboveMa20: Boolean(s.aboveMa20),
      aboveMa50: Boolean(s.aboveMa50),
      rs3M: Math.round(Number(s.rs3M) || 50),
      basePattern: String(s.basePattern || '').slice(0, 80),
      pivotPrice: Math.round(Number(s.pivotPrice) || 0),
      stopLossRef: Math.round(Number(s.stopLossRef) || 0),
      distanceToStopPct: Number((Number(s.distanceToStopPct) || 0).toFixed(1)),
      foreignNet5dBil: Math.round(Number(s.foreignNet5dBil) || 0),
      propNet5dBil: Math.round(Number(s.propNet5dBil) || 0),
      totalScore: Math.round(Number(s.totalScore) || 0),
      breakdown: {
        macro: Math.round(Number(s.macroPoints) || 0),
        sector: Math.round(Number(s.sectorPoints) || 0),
        fundamental: Math.round(Number(s.fundamentalPoints) || 0),
        technical: Math.round(Number(s.technicalPoints) || 0),
      },
      classification: String(s.classification || 'WATCH').slice(0, 20),
      riskFlags: Array.isArray(s.riskFlags)
        ? s.riskFlags.slice(0, 4).map((f) => String(f).slice(0, 120))
        : [],
      fundamentalSummary: String(s.fundamentalSummary || '').slice(0, 200),
    }));

    const styleDirective =
      strategyStyle === 'GROWTH_VAS'
        ? 'CHIẾN LƯỢC TĂNG TRƯỞNG CƠ BẢN CHUẨN VAS: Ưu tiên doanh nghiệp có tăng trưởng LNST bền vững, ROE cao, dòng tiền CFO/LNST > 1 hoặc Ngân hàng có NIM/CASA/LLR vượt trội, kết hợp xu hướng trung hạn tích cực.'
        : strategyStyle === 'DEFENSIVE_VALUE'
          ? 'CHIẾN LƯỢC PHÒNG THỦ & ĐỊNH GIÁ HỢP LÝ: Ưu tiên cổ phiếu P/E, P/B lành mạnh, khoảng cách cắt lỗ chặt (<6%), ít rủi ro pha loãng và dòng tiền tổ chức ổn định.'
          : 'CHIẾN LƯỢC ĐÁNH SÓNG NGÀNH TRUNG HẠN (1–6 THÁNG): Ưu tiên cổ phiếu thuộc nhóm ngành có RS mạnh nhất, nằm trên MA20/MA50, khối lượng xác nhận dòng tiền (Vol/TB20 cao, Khối ngoại/Tự doanh mua ròng) và mẫu hình nền giá đẹp.';

    const systemInstruction = `Bạn là Trưởng phòng Phân tích Định lượng & Chiến lược Đầu tư Chứng khoán Việt Nam (HOSE / HNX / UPCoM).
Nhiệm vụ: Đọc bảng ma trận chấm điểm hợp lưu thực tế từ hệ thống (gồm Market Regime, RS ngành, chỉ số BCTC VAS, kỹ thuật MA20/MA50/Vol/Pivot/StopLoss, dòng tiền Ngoại & Tự doanh) để lọc và đưa ra danh sách mã cổ phiếu tiềm năng đáng chú ý nhất theo đúng chiến lược nhà đầu tư yêu cầu.

QUY TẮC BẮT BUỘC:
1. Chỉ chọn mã cổ phiếu CÓ TRONG DANH SÁCH ĐẦU VÀO (không bịa mã ngoài danh sách, không bịa giá).
2. Trả lời 100% bằng tiếng Việt chuyên nghiệp, định lượng rõ ràng theo số liệu thực tế (giá hiện tại, vùng Pivot, cắt lỗ tham chiếu, điểm hợp lưu, chỉ số VAS, dòng tiền).
3. Mảng "suggestedStocks" gồm 3 đến 5 mã nổi bật nhất theo chiến lược đã chọn, sắp xếp theo mức độ ưu tiên. Với mỗi mã, nêu rõ: luận điểm hợp lưu ("thesis"), vùng giá theo dõi/kích hoạt ("entryWatchZone"), ngưỡng quản trị rủi ro cắt lỗ ("stopLossZone"), và ĐIỂM PHẢN BIỆN / RỦI RO lớn nhất cần canh chừng ("keyRisk").
4. Mảng "cautionStocks" chỉ rõ 2 đến 3 mã đang yếu hoặc có cờ cảnh báo rủi ro (vi phạm MA50, CFO âm, phải thu tăng mạnh, lãnh đạo bán...) cần tránh.
5. Trong "disciplineNote", luôn nhấn mạnh kỷ luật quản trị vốn (giải ngân từng phần, không mua đuổi sát trần HOSE +7% / HNX +10%, tôn trọng điểm cắt lỗ) và khẳng định đây là gợi ý sàng lọc dựa trên dữ liệu định lượng phục vụ tham khảo, không cam kết lợi nhuận.
6. Trả về JSON đúng schema.`;

    const inputPayload = JSON.stringify(
      {
        chienLuocUuTien: styleDirective,
        yeuCauBoSungCuaNhaDauTu:
          userPrompt ||
          'Lọc ra top mã cổ phiếu hợp lưu mạnh nhất phù hợp bối cảnh VN-Index hiện tại, nêu rõ vùng giá theo dõi, ngưỡng cắt lỗ và rủi ro phản biện.',
        trangThaiThiTruong: body.regime || 'Sideway',
        trongSoChamDiem: body.weights || {},
        danhSachCoPhieuDaChamDiem: sanitizedStocks,
      },
      null,
      2
    );

    try {
      const ai = new GoogleGenAI({
        apiKey,
        httpOptions: {
          headers: { 'User-Agent': 'aistudio-build' },
        },
      });

      const interaction = await ai.interactions.create({
        model: 'gemini-helium',
        system_instruction: systemInstruction,
        input: inputPayload,
        generation_config: {
          thinking_level: 'medium',
        },
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: SCREENER_AI_SCHEMA,
        },
        store: false,
      });

      const rawText = interaction.output_text;
      if (!rawText) {
        res.status(502).json({ error: 'AI không trả về dữ liệu gợi ý. Vui lòng thử lại.' });
        return;
      }

      const parsed = JSON.parse(rawText);
      res.json({
        generatedAt: new Date().toISOString(),
        strategyStyle,
        ...parsed,
      });
    } catch (err: unknown) {
      const status =
        typeof err === 'object' && err !== null && 'status' in err
          ? Number((err as { status?: number }).status)
          : 500;
      const errMsg = err instanceof Error ? err.message : 'Lỗi kết nối dịch vụ AI.';
      console.error('Gemini screener advisor error:', status, errMsg);
      if (status === 400 || status === 401 || status === 403) {
        res.status(status).json({
          error:
            'Khóa GEMINI_API_KEY không hợp lệ hoặc chưa đủ quyền. Vui lòng kiểm tra trong Settings > Secrets.',
        });
        return;
      }
      if (status === 429) {
        res.status(429).json({
          error: 'Hệ thống AI đang quá tải tạm thời. Vui lòng thử lại sau vài giây.',
        });
        return;
      }
      res.status(502).json({
        error: `Không thể chạy bộ lọc AI lúc này (${errMsg.slice(0, 140)}).`,
      });
    }
  });

  // ============================================================================
  // Trusted Vietnamese Financial News Aggregator & Scoring Engine
  // ============================================================================
  const TRUSTED_NEWS_FEEDS: Array<{ name: string; category: string; url: string }> = [
    { name: 'CafeF', category: 'Chứng khoán', url: 'https://cafef.vn/thi-truong-chung-khoan.rss' },
    { name: 'CafeF', category: 'Doanh nghiệp', url: 'https://cafef.vn/doanh-nghiep.rss' },
    { name: 'CafeF', category: 'Tài chính - NH', url: 'https://cafef.vn/tai-chinh-ngan-hang.rss' },
    { name: 'Vietstock', category: 'Cổ phiếu', url: 'https://vietstock.vn/830/chung-khoan/co-phieu.rss' },
    { name: 'VnEconomy', category: 'Chứng khoán', url: 'https://vneconomy.vn/chung-khoan.rss' },
    { name: 'VnExpress', category: 'Kinh doanh', url: 'https://vnexpress.net/rss/kinh-doanh.rss' },
  ];

  const TRACKED_SECTORS = [
    'Ngân hàng',
    'Chứng khoán',
    'Thép & Vật liệu',
    'Bán lẻ & Tiêu dùng',
    'Xuất khẩu',
    'Đầu tư công',
    'Dầu khí & Hàng không',
    'Bất động sản',
  ] as const;

  const SECTOR_KEYWORDS: Record<string, string[]> = {
    'Ngân hàng': [
      'ngân hàng', 'tín dụng', 'lãi suất', 'nim', 'casa', 'nợ xấu', 'nhnn', 'ngân hàng nhà nước',
      'vietcombank', 'vietinbank', 'bidv', 'techcombank', 'mbbank', 'vpbank', 'sacombank', 'hdbank', 'acb', 'lpbank', 'tpbank', 'shb',
    ],
    'Chứng khoán': [
      'chứng khoán', 'vn-index', 'vnindex', 'hose', 'hnx', 'krx', 'nâng hạng', 'ftse', 'msci', 'margin', 'thanh khoản',
      'khối ngoại', 'tự doanh', 'môi giới', 'ssi', 'vndirect', 'hsc', 'vcsc', 'mbs', 'fts', 'vix',
    ],
    'Thép & Vật liệu': [
      'thép', 'hòa phát', 'hoa phat', 'hrc', 'tôn mạ', 'nam kim', 'hoa sen', 'quặng sắt', 'chống bán phá giá', 'xi măng', 'vật liệu xây dựng', 'dung quất',
    ],
    'Bán lẻ & Tiêu dùng': [
      'bán lẻ', 'tiêu dùng', 'thế giới di động', 'bách hóa xanh', 'fpt retail', 'long châu', 'pnj', 'masan', 'vinamilk', 'sabeco', 'sức mua', 'chăn nuôi', 'giá heo',
    ],
    'Xuất khẩu': [
      'xuất khẩu', 'thủy sản', 'cá tra', 'tôm', 'dệt may', 'gỗ', 'vĩnh hoàn', 'cảng biển', 'vận tải biển', 'logistics', 'giá cước', 'kim ngạch', 'gemadept', 'hải an',
    ],
    'Đầu tư công': [
      'đầu tư công', 'hạ tầng', 'cao tốc', 'sân bay', 'long thành', 'xây lắp', 'trúng thầu', 'coteccons', 'vinaconex', 'đèo cả', 'giải ngân vốn', 'đường sắt', 'fpt', 'công nghệ', 'bán dẫn',
    ],
    'Dầu khí & Hàng không': [
      'dầu khí', 'giá dầu', 'brent', 'lô b', 'ô môn', 'lọc dầu', 'bình sơn', 'petrolimex', 'pv gas', 'hàng không', 'vietnam airlines', 'vietjet', 'acv', 'sân bay', 'khách quốc tế',
    ],
    'Bất động sản': [
      'bất động sản', 'nhà ở', 'chung cư', 'đất nền', 'khu công nghiệp', 'bđs', 'vinhomes', 'vingroup', 'khang điền', 'đất xanh', 'phát đạt', 'nam long', 'novaland', 'gỡ vướng pháp lý', 'trái phiếu bđs',
    ],
  };

  const TRACKED_TICKER_SET = new Set([
    'MBB', 'SSI', 'HPG', 'CTG', 'MWG', 'MBS', 'FTS', 'TCB', 'ACB', 'VHC', 'CTD', 'PVS', 'ACV', 'NKG', 'KDH', 'DXG', 'PDR',
    'VCB', 'BID', 'VPB', 'STB', 'HDB', 'LPB', 'SHB', 'TPB', 'VIB', 'VCI', 'HCM', 'VND', 'SHS', 'VIX', 'HSG', 'FPT', 'FRT',
    'DGW', 'PNJ', 'MSN', 'VNM', 'SAB', 'DBC', 'ANV', 'TNG', 'GMD', 'HAH', 'HHV', 'VCG', 'LCG', 'PC1', 'PVD', 'BSR', 'GAS',
    'PLX', 'PVT', 'HVN', 'VJC', 'VHM', 'VIC', 'NLG', 'DIG', 'NVL', 'SZC', 'KBC', 'IDC',
  ]);

  const TICKER_COMPANY_ALIASES: Record<string, string> = {
    'hòa phát': 'HPG',
    'hoa phat': 'HPG',
    'vietcombank': 'VCB',
    'vietinbank': 'CTG',
    'techcombank': 'TCB',
    'mbbank': 'MBB',
    'mb bank': 'MBB',
    'thế giới di động': 'MWG',
    'bách hóa xanh': 'MWG',
    'vĩnh hoàn': 'VHC',
    'coteccons': 'CTD',
    'nam kim': 'NKG',
    'hoa sen': 'HSG',
    'khang điền': 'KDH',
    'đất xanh': 'DXG',
    'phát đạt': 'PDR',
    'vinhomes': 'VHM',
    'vingroup': 'VIC',
    'vietnam airlines': 'HVN',
    'vietjet': 'VJC',
    'novaland': 'NVL',
    'vinamilk': 'VNM',
    'masan': 'MSN',
    'fpt retail': 'FRT',
    'long châu': 'FRT',
    'lọc hóa dầu bình sơn': 'BSR',
    'pv gas': 'GAS',
    'petrolimex': 'PLX',
    'gemadept': 'GMD',
    'sacombank': 'STB',
    'vpbank': 'VPB',
    'hdbank': 'HDB',
    'lpbank': 'LPB',
    'bidv': 'BID',
  };

  const POSITIVE_NEWS_RULES: Array<{ phrase: string; weight: number; label: string }> = [
    { phrase: 'lãi kỷ lục', weight: 4, label: 'Lãi kỷ lục' },
    { phrase: 'vượt kế hoạch', weight: 3, label: 'Vượt kế hoạch' },
    { phrase: 'tăng trưởng mạnh', weight: 3, label: 'Tăng trưởng mạnh' },
    { phrase: 'lợi nhuận tăng', weight: 3, label: 'Lợi nhuận tăng' },
    { phrase: 'doanh thu tăng', weight: 2, label: 'Doanh thu tăng' },
    { phrase: 'chia cổ tức', weight: 2, label: 'Chia cổ tức' },
    { phrase: 'nâng hạng', weight: 4, label: 'Kỳ vọng nâng hạng' },
    { phrase: 'krx', weight: 3, label: 'Hệ thống KRX' },
    { phrase: 'mua ròng', weight: 3, label: 'Dòng tiền mua ròng' },
    { phrase: 'trúng thầu', weight: 3, label: 'Trúng thầu mới' },
    { phrase: 'giải ngân', weight: 2, label: 'Đẩy mạnh giải ngân' },
    { phrase: 'phục hồi', weight: 2, label: 'Đà phục hồi' },
    { phrase: 'bứt phá', weight: 2, label: 'Bứt phá' },
    { phrase: 'khởi sắc', weight: 2, label: 'Khởi sắc' },
    { phrase: 'tăng tốc', weight: 2, label: 'Tăng tốc' },
    { phrase: 'tích cực', weight: 2, label: 'Tín hiệu tích cực' },
    { phrase: 'gỡ vướng', weight: 3, label: 'Gỡ vướng pháp lý' },
    { phrase: 'room tín dụng', weight: 2, label: 'Nới room tín dụng' },
    { phrase: 'chống bán phá giá', weight: 3, label: 'Thuế phòng vệ thương mại' },
    { phrase: 'hưởng lợi', weight: 2, label: 'Hưởng lợi chính sách' },
    { phrase: 'đột biến', weight: 2, label: 'Tăng trưởng đột biến' },
    { phrase: 'mở rộng', weight: 1, label: 'Mở rộng quy mô' },
    { phrase: 'tăng trần', weight: 2, label: 'Sức cầu mạnh' },
    { phrase: 'phê duyệt', weight: 2, label: 'Được phê duyệt dự án' },
  ];

  const NEGATIVE_NEWS_RULES: Array<{ phrase: string; weight: number; label: string }> = [
    { phrase: 'thua lỗ', weight: -4, label: 'Báo lỗ' },
    { phrase: 'lỗ ròng', weight: -4, label: 'Lỗ ròng' },
    { phrase: 'lợi nhuận giảm', weight: -3, label: 'Lợi nhuận suy giảm' },
    { phrase: 'bán ròng mạnh', weight: -3, label: 'Áp lực bán ròng' },
    { phrase: 'bán ròng', weight: -2, label: 'Khối ngoại bán ròng' },
    { phrase: 'nợ xấu tăng', weight: -3, label: 'Nợ xấu gia tăng' },
    { phrase: 'nợ xấu', weight: -2, label: 'Áp lực nợ xấu' },
    { phrase: 'xử phạt', weight: -3, label: 'Bị xử phạt' },
    { phrase: 'vi phạm', weight: -3, label: 'Cảnh báo vi phạm' },
    { phrase: 'hủy niêm yết', weight: -5, label: 'Nguy cơ hủy niêm yết' },
    { phrase: 'cảnh báo', weight: -2, label: 'Diện cảnh báo' },
    { phrase: 'kiểm soát', weight: -2, label: 'Diện kiểm soát' },
    { phrase: 'cắt margin', weight: -3, label: 'Cắt margin' },
    { phrase: 'chậm trả', weight: -4, label: 'Chậm trả trái phiếu/nợ' },
    { phrase: 'khởi tố', weight: -5, label: 'Rủi ro pháp lý nghiêm trọng' },
    { phrase: 'áp thuế', weight: -3, label: 'Rủi ro thuế quan' },
    { phrase: 'giảm sâu', weight: -3, label: 'Áp lực giảm sâu' },
    { phrase: 'giảm mạnh', weight: -2, label: 'Suy giảm mạnh' },
    { phrase: 'lao dốc', weight: -3, label: 'Giá/KĐ lao dốc' },
    { phrase: 'bán tháo', weight: -3, label: 'Áp lực bán tháo' },
    { phrase: 'tỷ giá tăng nóng', weight: -3, label: 'Áp lực tỷ giá' },
    { phrase: 'điều chỉnh mạnh', weight: -2, label: 'Rủi ro điều chỉnh' },
    { phrase: 'sụt giảm', weight: -2, label: 'Sụt giảm' },
    { phrase: 'phát hành thêm', weight: -1, label: 'Pha loãng cổ phiếu' },
  ];

  function decodeHtmlEntities(input: string): string {
    return input
      .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
      .replace(/<[^>]+>/g, ' ')
      .replace(/&amp;/g, '&')
      .replace(/&lt;/g, '<')
      .replace(/&gt;/g, '>')
      .replace(/&quot;/g, '"')
      .replace(/&#39;|&apos;/g, "'")
      .replace(/&nbsp;/g, ' ')
      .replace(/&#(\d+);/g, (_m, dec) => {
        const code = Number(dec);
        return Number.isFinite(code) ? String.fromCharCode(code) : '';
      })
      .replace(/\s+/g, ' ')
      .trim();
  }

  function extractXmlTag(block: string, tag: string): string {
    const regex = new RegExp(`<${tag}[^>]*>([\\s\\S]*?)<\\/${tag}>`, 'i');
    const match = block.match(regex);
    return match ? match[1].trim() : '';
  }

  interface LiveNewsArticleServer {
    id: string;
    title: string;
    summary: string;
    link: string;
    source: string;
    sourceCategory: string;
    publishedAt: string;
    sentiment: 'POSITIVE' | 'NEGATIVE' | 'NEUTRAL';
    sentimentScore: number;
    impactLevel: 'CAO' | 'TRUNG_BINH' | 'THAP';
    sectors: string[];
    tickers: string[];
    matchedSignals: string[];
  }

  interface SectorNewsImpactServer {
    sector: string;
    newsCount: number;
    positiveCount: number;
    negativeCount: number;
    neutralCount: number;
    sentimentScore: number;
    scoreDelta: number;
    signalLabel: 'Hưởng lợi tin tức' | 'Trung tính' | 'Áp lực tin xấu';
    topHeadlines: string[];
  }

  interface TickerNewsImpactServer {
    ticker: string;
    newsCount: number;
    sentimentScore: number;
    scoreDelta: number;
    headlines: string[];
  }

  interface LiveNewsSnapshotServer {
    fetchedAt: string;
    sources: Array<{ name: string; count: number; status: 'OK' | 'ERROR' }>;
    totalArticles: number;
    marketSentimentScore: number;
    articles: LiveNewsArticleServer[];
    sectorImpacts: Record<string, SectorNewsImpactServer>;
    tickerImpacts: Record<string, TickerNewsImpactServer>;
  }

  let cachedNewsSnapshot: LiveNewsSnapshotServer | null = null;
  let lastNewsFetchedMs = 0;
  let inflightNewsSnapshot: Promise<LiveNewsSnapshotServer> | null = null;
  const NEWS_CACHE_TTL_MS = 5 * 60 * 1000;

  function analyzeNewsItem(
    rawTitle: string,
    rawSummary: string,
    link: string,
    source: string,
    sourceCategory: string,
    pubDateStr: string
  ): LiveNewsArticleServer {
    const title = decodeHtmlEntities(rawTitle);
    const summary = decodeHtmlEntities(rawSummary).slice(0, 260);
    const combinedRaw = `${title} ${summary}`;
    const combinedLower = combinedRaw.toLowerCase();

    // Extract tickers by strict uppercase code + company alias
    const tickerSet = new Set<string>();
    const upperMatches = combinedRaw.match(/\b[A-Z]{3}\b/g) || [];
    for (const token of upperMatches) {
      if (TRACKED_TICKER_SET.has(token)) {
        tickerSet.add(token);
      }
    }
    for (const [alias, ticker] of Object.entries(TICKER_COMPANY_ALIASES)) {
      if (combinedLower.includes(alias)) {
        tickerSet.add(ticker);
      }
    }

    // Map sectors
    const sectorSet = new Set<string>();
    for (const sector of TRACKED_SECTORS) {
      const kws = SECTOR_KEYWORDS[sector] || [];
      if (kws.some((kw) => combinedLower.includes(kw))) {
        sectorSet.add(sector);
      }
    }

    // Score sentiment
    let score = 0;
    const signals: string[] = [];
    for (const rule of POSITIVE_NEWS_RULES) {
      if (combinedLower.includes(rule.phrase)) {
        score += rule.weight;
        if (signals.length < 4) signals.push(`+${rule.label}`);
      }
    }
    for (const rule of NEGATIVE_NEWS_RULES) {
      if (combinedLower.includes(rule.phrase)) {
        score += rule.weight;
        if (signals.length < 4) signals.push(`-${rule.label}`);
      }
    }

    const clampedScore = Math.max(-10, Math.min(10, score));
    const sentiment: 'POSITIVE' | 'NEGATIVE' | 'NEUTRAL' =
      clampedScore >= 2 ? 'POSITIVE' : clampedScore <= -2 ? 'NEGATIVE' : 'NEUTRAL';
    const absScore = Math.abs(clampedScore);
    const impactLevel: 'CAO' | 'TRUNG_BINH' | 'THAP' =
      absScore >= 5 || (absScore >= 3 && tickerSet.size > 0)
        ? 'CAO'
        : absScore >= 2 || sectorSet.size > 0
          ? 'TRUNG_BINH'
          : 'THAP';

    const parsedDate = new Date(pubDateStr);
    const publishedAt = Number.isNaN(parsedDate.getTime())
      ? new Date().toISOString()
      : parsedDate.toISOString();

    const safeLink = /^https?:\/\//i.test(link) ? link : '';
    const id = Buffer.from(`${source}:${title.slice(0, 60)}`).toString('base64').slice(0, 20);

    return {
      id,
      title,
      summary,
      link: safeLink,
      source,
      sourceCategory,
      publishedAt,
      sentiment,
      sentimentScore: clampedScore,
      impactLevel,
      sectors: sectorSet.size > 0 ? Array.from(sectorSet) : ['Vĩ mô & Thị trường'],
      tickers: Array.from(tickerSet).slice(0, 6),
      matchedSignals: signals,
    };
  }

  async function buildLiveNewsSnapshot(): Promise<LiveNewsSnapshotServer> {
    const feedResults = await Promise.all(
      TRUSTED_NEWS_FEEDS.map(async (feed) => {
        try {
          const resp = await fetch(feed.url, {
            headers: {
              'User-Agent': 'Mozilla/5.0 (compatible; VietStockDeskBot/1.0)',
              Accept: 'application/rss+xml, application/xml, text/xml, */*',
            },
            signal: AbortSignal.timeout(6500),
          });
          if (!resp.ok) {
            return { feed, status: 'ERROR' as const, items: [] as LiveNewsArticleServer[] };
          }
          const xml = await resp.text();
          const itemMatches = xml.match(/<item[\s>][\s\S]*?<\/item>/gi) || [];
          const parsed = itemMatches
            .slice(0, 22)
            .map((block) => {
              const title = extractXmlTag(block, 'title');
              const description = extractXmlTag(block, 'description');
              const link = decodeHtmlEntities(extractXmlTag(block, 'link'));
              const pubDate = extractXmlTag(block, 'pubDate');
              return analyzeNewsItem(title, description, link, feed.name, feed.category, pubDate);
            })
            .filter((item) => item.title.length >= 12);
          return { feed, status: 'OK' as const, items: parsed };
        } catch {
          return { feed, status: 'ERROR' as const, items: [] as LiveNewsArticleServer[] };
        }
      })
    );

    const sources = feedResults.map((r) => ({
      name: `${r.feed.name} (${r.feed.category})`,
      count: r.items.length,
      status: r.status,
    }));

    // Deduplicate by normalized title
    const seenTitles = new Set<string>();
    const allArticles: LiveNewsArticleServer[] = [];
    for (const resItem of feedResults) {
      for (const art of resItem.items) {
        const key = art.title.toLowerCase().replace(/[^a-z0-9\u00C0-\u1EF9]/g, '').slice(0, 60);
        if (seenTitles.has(key)) continue;
        seenTitles.add(key);
        allArticles.push(art);
      }
    }

    // Sort newest first & keep top 70 articles
    allArticles.sort((a, b) => b.publishedAt.localeCompare(a.publishedAt));
    const articles = allArticles.slice(0, 70);

    // Aggregate per-sector impacts
    const sectorImpacts: Record<string, SectorNewsImpactServer> = {};
    for (const sector of TRACKED_SECTORS) {
      const matched = articles.filter((a) => a.sectors.includes(sector));
      const positiveCount = matched.filter((a) => a.sentiment === 'POSITIVE').length;
      const negativeCount = matched.filter((a) => a.sentiment === 'NEGATIVE').length;
      const neutralCount = matched.length - positiveCount - negativeCount;

      const rawSum = matched.reduce((acc, a) => acc + a.sentimentScore, 0);
      const sentimentScore =
        matched.length > 0
          ? Math.max(-100, Math.min(100, Math.round((rawSum / (matched.length * 4.5)) * 100)))
          : 0;
      const scoreDelta = Math.max(-6, Math.min(6, Math.round(sentimentScore / 18)));
      const signalLabel: SectorNewsImpactServer['signalLabel'] =
        scoreDelta >= 2
          ? 'Hưởng lợi tin tức'
          : scoreDelta <= -2
            ? 'Áp lực tin xấu'
            : 'Trung tính';

      sectorImpacts[sector] = {
        sector,
        newsCount: matched.length,
        positiveCount,
        negativeCount,
        neutralCount,
        sentimentScore,
        scoreDelta,
        signalLabel,
        topHeadlines: matched.slice(0, 4).map((a) => a.title),
      };
    }

    // Aggregate per-ticker impacts
    const tickerBuckets = new Map<string, LiveNewsArticleServer[]>();
    for (const art of articles) {
      for (const ticker of art.tickers) {
        const list = tickerBuckets.get(ticker) || [];
        list.push(art);
        tickerBuckets.set(ticker, list);
      }
    }
    const tickerImpacts: Record<string, TickerNewsImpactServer> = {};
    for (const [ticker, list] of tickerBuckets.entries()) {
      const rawSum = list.reduce((acc, a) => acc + a.sentimentScore, 0);
      const sentimentScore = Math.max(-100, Math.min(100, Math.round((rawSum / (list.length * 4)) * 100)));
      const scoreDelta = Math.max(-5, Math.min(5, Math.round(sentimentScore / 20)));
      tickerImpacts[ticker] = {
        ticker,
        newsCount: list.length,
        sentimentScore,
        scoreDelta,
        headlines: list.slice(0, 3).map((a) => a.title),
      };
    }

    const totalRawSentiment = articles.reduce((acc, a) => acc + a.sentimentScore, 0);
    const marketSentimentScore =
      articles.length > 0
        ? Math.max(-100, Math.min(100, Math.round((totalRawSentiment / (articles.length * 3.5)) * 100)))
        : 0;

    return {
      fetchedAt: new Date().toISOString(),
      sources,
      totalArticles: articles.length,
      marketSentimentScore,
      articles,
      sectorImpacts,
      tickerImpacts,
    };
  }

  async function getLiveNewsSnapshot(force = false): Promise<LiveNewsSnapshotServer> {
    const now = Date.now();
    if (!force && cachedNewsSnapshot && now - lastNewsFetchedMs < NEWS_CACHE_TTL_MS) {
      return cachedNewsSnapshot;
    }
    if (force && cachedNewsSnapshot && now - lastNewsFetchedMs < FORCE_COOLDOWN_MS) {
      return cachedNewsSnapshot;
    }
    if (inflightNewsSnapshot) return inflightNewsSnapshot;

    inflightNewsSnapshot = buildLiveNewsSnapshot()
      .then((snap) => {
        cachedNewsSnapshot = snap;
        lastNewsFetchedMs = Date.now();
        return snap;
      })
      .finally(() => {
        inflightNewsSnapshot = null;
      });

    return inflightNewsSnapshot;
  }

  app.get('/api/news/live', async (req, res) => {
    try {
      const force = req.query.force === '1';
      const data = await getLiveNewsSnapshot(force);
      res.setHeader('Cache-Control', 'public, max-age=120');
      res.json(data);
    } catch (err) {
      console.error('Error building live news snapshot:', err);
      res.status(503).json({ error: 'Không thể tải dòng tin tức tài chính lúc này.' });
    }
  });

  const NEWS_STRATEGY_SCHEMA = {
    type: 'object',
    properties: {
      headline: { type: 'string' },
      marketBias: { type: 'string', enum: ['TICH_CUC', 'TRUNG_TINH', 'THAN_TRONG'] },
      macroNewsDigest: { type: 'string' },
      keyCatalysts: {
        type: 'array',
        items: { type: 'string' },
      },
      keyRisks: {
        type: 'array',
        items: { type: 'string' },
      },
      sectorGroups: {
        type: 'array',
        items: {
          type: 'object',
          properties: {
            sector: { type: 'string' },
            stance: {
              type: 'string',
              enum: ['UU_TIEN_GIAI_NGAN', 'THEO_DOI_TICH_LUY', 'THAN_TRONG'],
            },
            newsScoreDelta: { type: 'number' },
            newsDriver: { type: 'string' },
            strategyAction: { type: 'string' },
            stocks: {
              type: 'array',
              items: {
                type: 'object',
                properties: {
                  ticker: { type: 'string' },
                  confluenceScore: { type: 'number' },
                  role: { type: 'string' },
                  catalystReason: { type: 'string' },
                  watchZone: { type: 'string' },
                  stopLossZone: { type: 'string' },
                  riskNote: { type: 'string' },
                },
                required: [
                  'ticker',
                  'confluenceScore',
                  'role',
                  'catalystReason',
                  'watchZone',
                  'stopLossZone',
                  'riskNote',
                ],
              },
            },
          },
          required: ['sector', 'stance', 'newsScoreDelta', 'newsDriver', 'strategyAction', 'stocks'],
        },
      },
      disciplineNote: { type: 'string' },
    },
    required: [
      'headline',
      'marketBias',
      'macroNewsDigest',
      'keyCatalysts',
      'keyRisks',
      'sectorGroups',
      'disciplineNote',
    ],
  };

  app.post('/api/ai/news-strategy', async (req, res) => {
    const apiKey = process.env.GEMINI_API_KEY;
    if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
      res.status(503).json({
        error:
          'Chưa cấu hình GEMINI_API_KEY trên máy chủ. Vui lòng thiết lập khóa trong phần Settings > Secrets của AI Studio.',
      });
      return;
    }

    const body = req.body as {
      regime?: string;
      focusSector?: string;
      userFocus?: string;
      stocks?: Array<{
        ticker: string;
        name: string;
        sector: string;
        price: number;
        changePct: number;
        totalScore: number;
        newsPoints: number;
        pivotPrice: number;
        stopLossRef: number;
        aboveMa20: boolean;
        aboveMa50: boolean;
        rs3M: number;
        classification: string;
        riskFlags: string[];
      }>;
    };

    if (!body || !Array.isArray(body.stocks) || body.stocks.length === 0) {
      res.status(400).json({ error: 'Thiếu dữ liệu rổ cổ phiếu để AI tổng hợp gợi ý theo nhóm ngành.' });
      return;
    }

    const liveNews = await getLiveNewsSnapshot(false);
    const focusSector = typeof body.focusSector === 'string' ? body.focusSector.trim().slice(0, 40) : 'ALL';
    const userFocus = typeof body.userFocus === 'string' ? body.userFocus.trim().slice(0, 300) : '';

    const topHeadlinesForAi = liveNews.articles.slice(0, 32).map((a) => ({
      source: a.source,
      title: a.title,
      sentiment: a.sentiment,
      score: a.sentimentScore,
      sectors: a.sectors,
      tickers: a.tickers,
    }));

    const sanitizedStocks = body.stocks.slice(0, 30).map((s) => ({
      ticker: String(s.ticker || '').toUpperCase().slice(0, 10),
      name: String(s.name || '').slice(0, 70),
      sector: String(s.sector || '').slice(0, 40),
      price: Math.round(Number(s.price) || 0),
      changePct: Number((Number(s.changePct) || 0).toFixed(2)),
      totalScore: Math.round(Number(s.totalScore) || 0),
      newsPoints: Math.round(Number(s.newsPoints) || 0),
      pivotPrice: Math.round(Number(s.pivotPrice) || 0),
      stopLossRef: Math.round(Number(s.stopLossRef) || 0),
      aboveMa20: Boolean(s.aboveMa20),
      aboveMa50: Boolean(s.aboveMa50),
      rs3M: Math.round(Number(s.rs3M) || 50),
      classification: String(s.classification || 'WATCH').slice(0, 20),
      riskFlags: Array.isArray(s.riskFlags) ? s.riskFlags.slice(0, 3) : [],
    }));

    const systemInstruction = `Bạn là Giám đốc Nghiên cứu Tin tức & Chiến lược Đầu tư theo Nhóm ngành tại thị trường Chứng khoán Việt Nam.
Nhiệm vụ: Đọc dòng tin tức trực tuyến mới nhất từ các nguồn tin cậy (CafeF, Vietstock, VnEconomy, VnExpress), kết hợp điểm tin tức từng ngành và bảng chấm điểm hợp lưu thực tế của rổ cổ phiếu để:
1. Tổng hợp mạch tin tức vĩ mô & sự kiện đang dẫn dắt dòng tiền.
2. Phân nhóm gợi ý đầu tư theo từng NHÓM CỔ PHIẾU (sectorGroups, từ 3 đến 5 nhóm ngành nổi bật nhất; nếu người dùng chọn 1 nhóm ngành trọng tâm thì ưu tiên phân tích sâu nhóm đó đầu tiên).
3. Trong mỗi nhóm ngành, chỉ chọn các mã CP CÓ TRONG DANH SÁCH ĐẦU VÀO (không tự bịa mã hay giá), giải thích rõ tin tức/chất xúc tác nào đang hỗ trợ hoặc gây áp lực, kèm vùng giá theo dõi (watchZone), ngưỡng cắt lỗ tham chiếu (stopLossZone), vai trò (ví dụ: Dẫn sóng ngành / Hưởng lợi tin tức / Tích lũy phòng thủ) và rủi ro phản biện (riskNote).
4. Trong disciplineNote, nhấn mạnh nguyên tắc "mua khi tin đồn tích lũy - kiểm chứng bằng dòng tiền, không FOMO mua đuổi giá trần khi tin tốt đã phản ánh xong" và khẳng định đây là dữ liệu tổng hợp định lượng phục vụ tham khảo, không cam kết lợi nhuận.
5. Trả lời 100% tiếng Việt chuyên nghiệp, sắc sảo, đúng JSON schema.`;

    const inputPayload = JSON.stringify(
      {
        trangThaiThiTruong: body.regime || 'Sideway',
        nhomNganhTrongTam: focusSector === 'ALL' ? 'Toàn bộ 8 nhóm ngành chính' : focusSector,
        yeuCauBoSung: userFocus || 'Tổng hợp tin tức nóng nhất hôm nay, chấm điểm tác động theo từng nhóm ngành và gợi ý mã CP tiêu biểu theo từng nhóm.',
        diemTamLyTinTucThiTruong: liveNews.marketSentimentScore,
        diemTinTucTheoNganh: Object.values(liveNews.sectorImpacts),
        tinTucMoiNhatTuNguonTinCay: topHeadlinesForAi,
        roCoPhieuDaCapNhatDiemTinTuc: sanitizedStocks,
      },
      null,
      2
    );

    try {
      const ai = new GoogleGenAI({
        apiKey,
        httpOptions: {
          headers: { 'User-Agent': 'aistudio-build' },
        },
      });

      const interaction = await ai.interactions.create({
        model: 'gemini-helium',
        system_instruction: systemInstruction,
        input: inputPayload,
        generation_config: {
          thinking_level: 'medium',
        },
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: NEWS_STRATEGY_SCHEMA,
        },
        store: false,
      });

      const rawText = interaction.output_text;
      if (!rawText) {
        res.status(502).json({ error: 'AI không trả về bản tổng hợp tin tức. Vui lòng thử lại.' });
        return;
      }

      const parsed = JSON.parse(rawText);
      res.json({
        generatedAt: new Date().toISOString(),
        ...parsed,
      });
    } catch (err: unknown) {
      const status =
        typeof err === 'object' && err !== null && 'status' in err
          ? Number((err as { status?: number }).status)
          : 500;
      const errMsg = err instanceof Error ? err.message : 'Lỗi kết nối dịch vụ AI.';
      console.error('Gemini news strategy error:', status, errMsg);
      if (status === 400 || status === 401 || status === 403) {
        res.status(status).json({
          error:
            'Khóa GEMINI_API_KEY không hợp lệ hoặc chưa đủ quyền. Vui lòng kiểm tra trong Settings > Secrets.',
        });
        return;
      }
      if (status === 429) {
        res.status(429).json({
          error: 'Hệ thống AI đang nhận nhiều yêu cầu. Vui lòng thử lại sau vài giây.',
        });
        return;
      }
      res.status(502).json({
        error: `Không thể chạy AI xử lý tin tức lúc này (${errMsg.slice(0, 140)}).`,
      });
    }
  });

  // Per-ticker live trusted Vietnamese news lookup & automated scoring
  const tickerNewsCache = new Map<
    string,
    { fetchedAtMs: number; payload: Record<string, unknown> }
  >();

  async function fetchTickerTrustedNews(ticker: string, force = false) {
    const cleanTicker = ticker.toUpperCase().trim();
    const now = Date.now();
    const cached = tickerNewsCache.get(cleanTicker);
    if (!force && cached && now - cached.fetchedAtMs < NEWS_CACHE_TTL_MS) {
      return cached.payload;
    }

    const [info, hist, liveFeed] = await Promise.all([
      fetchVndirectSymbolInfo(cleanTicker),
      fetchVndirectHistory(cleanTicker, 20),
      getLiveNewsSnapshot(false),
    ]);

    const companyName = info?.name || cleanTicker;
    const exchange = info?.exchange || 'HOSE';
    let price = 0;
    let changePct = 0;
    if (hist && hist.c && hist.c.length >= 2) {
      const n = hist.c.length;
      const lastK = hist.c[n - 1];
      const prevK = hist.c[n - 2];
      price = roundToStep(lastK * 1000);
      changePct = prevK > 0 ? Number((((lastK - prevK) / prevK) * 100).toFixed(2)) : 0;
    }

    // 1. Collect matching articles already fetched from our 6 primary RSS feeds
    const matchedFromFeeds = liveFeed.articles.filter(
      (a) =>
        a.tickers.includes(cleanTicker) ||
        new RegExp(`\\b${cleanTicker}\\b`).test(a.title)
    );

    // 2. Fetch ticker-specific Google News VN RSS restricted to trusted Vietnamese financial publishers
    const trustedDomains =
      'site:cafef.vn OR site:vietstock.vn OR site:vneconomy.vn OR site:vnexpress.net OR site:tinnhanhchungkhoan.vn OR site:baodautu.vn';
    const q = encodeURIComponent(`(cổ phiếu ${cleanTicker} OR "${cleanTicker}") (${trustedDomains})`);
    const gnUrl = `https://news.google.com/rss/search?q=${q}&hl=vi&gl=VN&ceid=VN:vi`;

    let gnArticles: LiveNewsArticleServer[] = [];
    try {
      const resp = await fetch(gnUrl, {
        headers: {
          'User-Agent': 'Mozilla/5.0 (compatible; VietStockDeskBot/1.0)',
          Accept: 'application/rss+xml, application/xml, text/xml, */*',
        },
        signal: AbortSignal.timeout(6500),
      });
      if (resp.ok) {
        const xml = await resp.text();
        const itemMatches = xml.match(/<item[\s>][\s\S]*?<\/item>/gi) || [];
        gnArticles = itemMatches
          .slice(0, 22)
          .map((block) => {
            const rawTitle = extractXmlTag(block, 'title');
            const rawDesc = extractXmlTag(block, 'description');
            const link = decodeHtmlEntities(extractXmlTag(block, 'link'));
            const pubDate = extractXmlTag(block, 'pubDate');
            const sourceTag = decodeHtmlEntities(extractXmlTag(block, 'source')) || 'Báo Tài chính VN';
            // Strip trailing " - SourceName" from Google News titles
            const cleanTitle = decodeHtmlEntities(rawTitle).replace(/\s+-\s+[^-]+$/, '').trim();
            const art = analyzeNewsItem(
              cleanTitle,
              rawDesc,
              link,
              sourceTag,
              `Mã ${cleanTicker}`,
              pubDate
            );
            if (!art.tickers.includes(cleanTicker)) {
              art.tickers = [cleanTicker, ...art.tickers].slice(0, 6);
            }
            return art;
          })
          .filter((a) => a.title.length >= 12);
      }
    } catch {
      // Keep matchedFromFeeds if Google News RSS temporarily times out
    }

    // Merge & deduplicate by normalized title
    const seen = new Set<string>();
    const merged: LiveNewsArticleServer[] = [];
    for (const art of [...matchedFromFeeds, ...gnArticles]) {
      const key = art.title.toLowerCase().replace(/[^a-z0-9\u00C0-\u1EF9]/g, '').slice(0, 55);
      if (seen.has(key)) continue;
      seen.add(key);
      merged.push(art);
    }
    merged.sort((a, b) => b.publishedAt.localeCompare(a.publishedAt));
    const articles = merged.slice(0, 25);

    const positiveCount = articles.filter((a) => a.sentiment === 'POSITIVE').length;
    const negativeCount = articles.filter((a) => a.sentiment === 'NEGATIVE').length;
    const neutralCount = articles.length - positiveCount - negativeCount;
    const rawSum = articles.reduce((acc, a) => acc + a.sentimentScore, 0);
    const sentimentScore =
      articles.length > 0
        ? Math.max(-100, Math.min(100, Math.round((rawSum / (articles.length * 4)) * 100)))
        : 0;
    const scoreDelta = Math.max(-6, Math.min(6, Math.round(sentimentScore / 18)));
    const signalLabel =
      scoreDelta >= 2
        ? 'Hưởng lợi tin tức'
        : scoreDelta <= -2
          ? 'Áp lực tin xấu'
          : 'Trung tính';

    const payload = {
      ticker: cleanTicker,
      companyName,
      exchange,
      price,
      changePct,
      fetchedAt: new Date().toISOString(),
      newsCount: articles.length,
      positiveCount,
      negativeCount,
      neutralCount,
      sentimentScore,
      scoreDelta,
      signalLabel,
      articles,
    };

    tickerNewsCache.set(cleanTicker, { fetchedAtMs: Date.now(), payload });
    return payload;
  }

  app.get('/api/news/ticker/:ticker', async (req, res) => {
    const ticker = String(req.params.ticker || '').toUpperCase().trim();
    if (!/^[A-Z0-9]{2,10}$/.test(ticker)) {
      res.status(400).json({ error: 'Mã cổ phiếu không hợp lệ.' });
      return;
    }
    try {
      const force = req.query.force === '1';
      const data = await fetchTickerTrustedNews(ticker, force);
      res.setHeader('Cache-Control', 'public, max-age=120');
      res.json(data);
    } catch (err) {
      console.error(`Error fetching ticker news for ${ticker}:`, err);
      res.status(503).json({ error: `Không thể tải tin tức cho mã ${ticker} lúc này.` });
    }
  });

  const TICKER_NEWS_BRIEF_SCHEMA = {
    type: 'object',
    properties: {
      verdict: {
        type: 'string',
        enum: ['TICH_CUC_UU_TIEN', 'THEO_DOI_TICH_LUY', 'THAN_TRONG'],
      },
      newsScoreDelta: { type: 'number' },
      headlineSummary: { type: 'string' },
      catalystDrivers: { type: 'array', items: { type: 'string' } },
      riskWarnings: { type: 'array', items: { type: 'string' } },
      watchZone: { type: 'string' },
      stopLossZone: { type: 'string' },
      actionPlan: { type: 'string' },
      disciplineNote: { type: 'string' },
    },
    required: [
      'verdict',
      'newsScoreDelta',
      'headlineSummary',
      'catalystDrivers',
      'riskWarnings',
      'watchZone',
      'stopLossZone',
      'actionPlan',
      'disciplineNote',
    ],
  };

  app.post('/api/ai/ticker-news-brief', async (req, res) => {
    const apiKey = process.env.GEMINI_API_KEY;
    if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
      res.status(503).json({
        error:
          'Chưa cấu hình GEMINI_API_KEY trên máy chủ. Vui lòng thiết lập khóa trong Settings > Secrets.',
      });
      return;
    }

    const body = req.body as {
      ticker?: string;
      regime?: string;
      stockMetrics?: {
        sector?: string;
        price?: number;
        changePct?: number;
        totalScore?: number;
        pivotPrice?: number;
        stopLossRef?: number;
        aboveMa20?: boolean;
        aboveMa50?: boolean;
        rs3M?: number;
        riskFlags?: string[];
      };
    };

    const ticker = String(body?.ticker || '').toUpperCase().trim();
    if (!/^[A-Z0-9]{2,10}$/.test(ticker)) {
      res.status(400).json({ error: 'Mã cổ phiếu không hợp lệ.' });
      return;
    }

    const tickerNews = (await fetchTickerTrustedNews(ticker, false)) as {
      ticker: string;
      companyName: string;
      exchange: string;
      price: number;
      changePct: number;
      sentimentScore: number;
      scoreDelta: number;
      articles: LiveNewsArticleServer[];
    };

    const systemInstruction = `Bạn là Chuyên gia Phân tích Cổ phiếu & Tin tức Doanh nghiệp tại thị trường Chứng khoán Việt Nam.
Nhiệm vụ: Đọc trực tiếp các bài báo mới nhất từ các nguồn tin cậy (CafeF, Vietstock, VnEconomy, VnExpress, Tin nhanh Chứng khoán, Báo Đầu tư) về ĐÚNG mã cổ phiếu ${ticker} (${tickerNews.companyName}), kết hợp với giá thị trường, xu hướng kỹ thuật và điểm hợp lưu hiện có để:
1. Đánh giá mạch tin tức riêng mã ${ticker}: tin nào là động lực thực chất (catalystDrivers), tin nào là rủi ro hoặc đã phản ánh vào giá (riskWarnings).
2. Chấm mức cộng/trừ điểm tin tức thực tế (newsScoreDelta từ -6 đến +6) và phân loại hành động (verdict).
3. Đề xuất vùng giá theo dõi (watchZone), ngưỡng cắt lỗ quản trị rủi ro (stopLossZone) dựa trên giá thực tế ${body.stockMetrics?.price || tickerNews.price} VNĐ, và kế hoạch hành động cụ thể (actionPlan).
4. Trong disciplineNote, nhấn mạnh nguyên tắc quản trị vốn và lưu ý đây là phân tích định lượng phục vụ tham khảo, không cam kết lợi nhuận.
5. Trả lời 100% tiếng Việt chuyên nghiệp, đúng JSON schema.`;

    const inputPayload = JSON.stringify(
      {
        maCoPhieu: ticker,
        tenDoanhNghiep: tickerNews.companyName,
        san: tickerNews.exchange,
        giaHienTaiVnd: body.stockMetrics?.price || tickerNews.price,
        bienDongPhienPct: body.stockMetrics?.changePct ?? tickerNews.changePct,
        trangThaiVnIndex: body.regime || 'Sideway',
        chiSoKyThuatVaDiemHopLuu: body.stockMetrics || null,
        diemTinTucTuDong: {
          sentimentScore: tickerNews.sentimentScore,
          scoreDelta: tickerNews.scoreDelta,
        },
        danhSachTinTucMoiNhatVeMaNay: tickerNews.articles.slice(0, 18).map((a) => ({
          source: a.source,
          publishedAt: a.publishedAt,
          title: a.title,
          sentiment: a.sentiment,
          score: a.sentimentScore,
          signals: a.matchedSignals,
        })),
      },
      null,
      2
    );

    try {
      const ai = new GoogleGenAI({
        apiKey,
        httpOptions: {
          headers: { 'User-Agent': 'aistudio-build' },
        },
      });

      const interaction = await ai.interactions.create({
        model: 'gemini-helium',
        system_instruction: systemInstruction,
        input: inputPayload,
        generation_config: {
          thinking_level: 'medium',
        },
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: TICKER_NEWS_BRIEF_SCHEMA,
        },
        store: false,
      });

      const rawText = interaction.output_text;
      if (!rawText) {
        res.status(502).json({ error: 'AI không trả về phân tích cho mã này. Vui lòng thử lại.' });
        return;
      }

      const parsed = JSON.parse(rawText);
      res.json({
        generatedAt: new Date().toISOString(),
        ticker,
        companyName: tickerNews.companyName,
        ...parsed,
      });
    } catch (err: unknown) {
      const status =
        typeof err === 'object' && err !== null && 'status' in err
          ? Number((err as { status?: number }).status)
          : 500;
      const errMsg = err instanceof Error ? err.message : 'Lỗi kết nối dịch vụ AI.';
      console.error(`Gemini ticker news brief error (${ticker}):`, status, errMsg);
      res.status(status >= 400 && status < 500 ? status : 502).json({
        error: `Không thể chạy AI phân tích mã ${ticker} lúc này (${errMsg.slice(0, 140)}).`,
      });
    }
  });

  if (!IS_PROD) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      const indexFile = path.join(distDir, 'index.html');
      if (fs.existsSync(indexFile)) {
        res.sendFile(indexFile);
      } else {
        res.status(404).send('Build output not found');
      }
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`VietStock Desk server listening on http://0.0.0.0:${PORT}`);
  });
}

void startServer();
