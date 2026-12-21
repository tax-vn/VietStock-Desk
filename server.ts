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
  sjcVndPerChi: number;
  ring9999VndPerLuong: number;
  ring9999VndPerChi: number;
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

async function fetchGoldLiveSnapshot(usdVndInput: number | null): Promise<LiveGoldSnapshot> {
  const usdVnd = usdVndInput ?? 25450;
  let spotUsdPerOz = 2650;
  let changePct = 0;
  let source = 'Tham chiếu quy đổi (tạm thời)';

  const data = await fetchJsonWithTimeout<YahooChartResponse>(
    'https://query1.finance.yahoo.com/v8/finance/chart/GC=F?range=5d&interval=1d',
    7000
  );
  const meta = data?.chart?.result?.[0]?.meta;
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
    source = 'COMEX Gold Futures (GC=F) + ExchangeRate USD/VND';
  }

  // 1 lượng vàng VN = 37.5 gram = 1.20565 troy oz; 1 chỉ = 1/10 lượng
  const rawWorldLuong = spotUsdPerOz * usdVnd * 1.20565;
  const worldVndPerLuong = Math.round(rawWorldLuong / 50000) * 50000;
  const worldVndPerChi = Math.round(worldVndPerLuong / 10);
  // Ước tính giá mua vào nội địa tham chiếu (Nhẫn 9999 +2.5%, Vàng miếng SJC +5.5% so với giá quy đổi thế giới)
  const ring9999VndPerLuong = Math.round((rawWorldLuong * 1.025) / 50000) * 50000;
  const ring9999VndPerChi = Math.round(ring9999VndPerLuong / 10);
  const sjcVndPerLuong = Math.round((rawWorldLuong * 1.055) / 50000) * 50000;
  const sjcVndPerChi = Math.round(sjcVndPerLuong / 10);

  return {
    spotUsdPerOz,
    changePct,
    usdVnd,
    worldVndPerLuong,
    worldVndPerChi,
    sjcVndPerLuong,
    sjcVndPerChi,
    ring9999VndPerLuong,
    ring9999VndPerChi,
    source,
    pricingNote:
      'Giá vàng nội địa tham chiếu tự động quy đổi từ XAU/USD (COMEX) × USD/VND × 1,20565 lượng/oz kèm biên độ nội địa ước tính; bạn có thể nhập giá cửa hàng SJC/DOJI/PNJ cụ thể nếu muốn đối chiếu chính xác từng đồng.',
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
