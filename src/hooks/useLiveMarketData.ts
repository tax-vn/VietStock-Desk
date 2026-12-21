import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  CURRENT_TRADING_DATE,
  MACRO_INDICATORS,
  SECTOR_RS_RANKINGS,
  SMART_MONEY_SESSIONS,
  VNINDEX_SESSIONS,
  VN_STOCK_UNIVERSE,
} from '../data/vnMarketData';
import type {
  Exchange,
  MacroIndicator,
  MarketRegime,
  SectorRsRecord,
  SmartMoneySession,
  StockRecord,
  VnIndexSession,
} from '../types';

interface LiveApiStockPatch {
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

interface LiveApiMacroPatch {
  id: string;
  value: string;
  delta: string;
  direction: 'positive' | 'neutral' | 'negative';
  updatedAt: string;
  source: string;
  history?: { label: string; value: number }[];
}

interface LiveApiSectorPatch {
  sector: string;
  rs1M: number;
  rs3M: number;
  change1W: number;
  change1M: number;
  pctAboveMa20: number;
  waveStage: 'Tích lũy' | 'Dẫn dắt' | 'Mở rộng' | 'Phân phối';
}

interface LiveFundamentalPatch {
  pe?: number;
  pb?: number;
  roe?: number;
}

interface LiveForeignSession {
  date: string;
  isoDate: string;
  foreignNetBil: number;
}

export interface CustomTickerQuote {
  ticker: string;
  name: string;
  exchange: string;
  price: number;
  refPrice: number;
  changePct: number;
  avgVal20dBil?: number;
  aboveMa20: boolean;
  aboveMa50: boolean;
  rs3M?: number;
  basePattern?: string;
  technicalScoreRaw?: number;
  pivotPrice: number;
  stopLossRef: number;
  volRatio20d: number;
  lastDate: string;
  pe?: number;
  pb?: number;
  roe?: number;
}

export interface CustomScreenerEntry {
  ticker: string;
  sector: string;
}

const CUSTOM_SCREENER_STORAGE_KEY = 'vsd_custom_screener_v1';
const BUILT_IN_TICKER_SET = new Set(VN_STOCK_UNIVERSE.map((s) => s.ticker));

function loadCustomScreenerEntries(): CustomScreenerEntry[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(CUSTOM_SCREENER_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((x) => x && typeof x.ticker === 'string' && /^[A-Z0-9]{2,10}$/.test(x.ticker))
      .map((x) => ({
        ticker: String(x.ticker).toUpperCase(),
        sector: typeof x.sector === 'string' && x.sector.trim() ? x.sector.trim() : 'Cổ phiếu tự thêm',
      }))
      .slice(0, 25);
  } catch {
    return [];
  }
}

function normalizeExchange(raw?: string): Exchange {
  const up = (raw || 'HOSE').toUpperCase();
  if (up.includes('HNX')) return 'HNX';
  if (up.includes('UPCOM')) return 'UPCoM';
  return 'HOSE';
}

function inferSectorFromName(name: string): string {
  const lower = name.toLowerCase();
  if (lower.includes('ngân hàng') || lower.includes('bank')) return 'Ngân hàng';
  if (lower.includes('chứng khoán') || lower.includes('securities')) return 'Chứng khoán';
  if (lower.includes('bất động sản') || lower.includes('nhà') || lower.includes('khu công nghiệp') || lower.includes('đô thị'))
    return 'Bất động sản';
  if (lower.includes('thép') || lower.includes('tôn') || lower.includes('vật liệu')) return 'Thép & Vật liệu';
  if (lower.includes('công nghệ') || lower.includes('viễn thông') || lower.includes('phần mềm')) return 'Công nghệ & Viễn thông';
  if (lower.includes('xây dựng') || lower.includes('hạ tầng') || lower.includes('đầu tư')) return 'Đầu tư công';
  if (lower.includes('thủy sản') || lower.includes('dệt may') || lower.includes('xuất nhập khẩu')) return 'Xuất khẩu';
  if (lower.includes('bán lẻ') || lower.includes('thực phẩm') || lower.includes('sữa') || lower.includes('tiêu dùng'))
    return 'Bán lẻ & Tiêu dùng';
  return 'Cổ phiếu tự thêm';
}

function estimateFundamentalScore(pe?: number, pb?: number, roe?: number): number {
  let score = 62;
  if (typeof roe === 'number' && roe > 0) {
    if (roe >= 18) score += 16;
    else if (roe >= 12) score += 10;
    else if (roe < 6) score -= 12;
  }
  if (typeof pe === 'number' && pe > 0) {
    if (pe <= 12) score += 10;
    else if (pe <= 18) score += 5;
    else if (pe > 30) score -= 10;
  }
  if (typeof pb === 'number' && pb > 0) {
    if (pb <= 1.5) score += 6;
    else if (pb > 4) score -= 6;
  }
  return Math.max(25, Math.min(92, Math.round(score)));
}

interface LiveApiResponse {
  fetchedAt: string;
  latestTradingDate: string;
  sources: string[];
  liveTickerCount: number;
  suggestedRegime: MarketRegime;
  distributionDays25: number;
  vnIndexSessions: VnIndexSession[];
  stocks: Record<string, LiveApiStockPatch>;
  sectors: LiveApiSectorPatch[];
  macroPatches: Record<string, LiveMacroPatchCompat>;
  fundamentalPatches?: Record<string, LiveFundamentalPatch>;
  foreignSessions?: LiveForeignSession[];
}

type LiveMacroPatchCompat = LiveApiMacroPatch;

export interface LiveMarketState {
  isLive: boolean;
  isFetching: boolean;
  error: string | null;
  fetchedAtLabel: string | null;
  latestTradingDate: string;
  liveTickerCount: number;
  sources: string[];
  suggestedRegime: MarketRegime;
  distributionDays25: number;
  macroIndicators: MacroIndicator[];
  vnIndexSessions: VnIndexSession[];
  smartMoneySessions: SmartMoneySession[];
  hasLiveForeignFlow: boolean;
  hasLiveFundamentals: boolean;
  sectorRankings: SectorRsRecord[];
  stockUniverse: StockRecord[];
  customScreenerEntries: CustomScreenerEntry[];
  customPrices: Record<string, number>;
  customQuotes: Record<string, CustomTickerQuote>;
  refreshLive: (force?: boolean) => Promise<void>;
  fetchCustomQuote: (ticker: string) => Promise<number | null>;
  syncExtraTickers: (tickers: string[]) => Promise<void>;
  addCustomScreenerTicker: (
    ticker: string,
    preferredSector?: string
  ) => Promise<{ ok: boolean; message: string; ticker?: string }>;
  removeCustomScreenerTicker: (ticker: string) => void;
}

const AUTO_REFRESH_MS = 3 * 60 * 1000;

export function useLiveMarketData(onAutoRegime?: (r: MarketRegime) => void): LiveMarketState {
  const [isLive, setIsLive] = useState(false);
  const [isFetching, setIsFetching] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fetchedAtLabel, setFetchedAtLabel] = useState<string | null>(null);
  const [latestTradingDate, setLatestTradingDate] = useState(CURRENT_TRADING_DATE);
  const [liveTickerCount, setLiveTickerCount] = useState(0);
  const [sources, setSources] = useState<string[]>([]);
  const [suggestedRegime, setSuggestedRegime] = useState<MarketRegime>('Uptrend');
  const [distributionDays25, setDistributionDays25] = useState(
    VNINDEX_SESSIONS.filter((s) => s.eventTag === 'DISTRIBUTION').length
  );

  const [macroIndicators, setMacroIndicators] = useState<MacroIndicator[]>(MACRO_INDICATORS);
  const [vnIndexSessions, setVnIndexSessions] = useState<VnIndexSession[]>(VNINDEX_SESSIONS);
  const [smartMoneySessions, setSmartMoneySessions] =
    useState<SmartMoneySession[]>(SMART_MONEY_SESSIONS);
  const [hasLiveForeignFlow, setHasLiveForeignFlow] = useState(false);
  const [hasLiveFundamentals, setHasLiveFundamentals] = useState(false);
  const [sectorRankings, setSectorRankings] = useState<SectorRsRecord[]>(SECTOR_RS_RANKINGS);
  const [baseStockUniverse, setBaseStockUniverse] = useState<StockRecord[]>(VN_STOCK_UNIVERSE);
  const [customScreenerEntries, setCustomScreenerEntries] = useState<CustomScreenerEntry[]>(() =>
    loadCustomScreenerEntries()
  );
  const [customPrices, setCustomPrices] = useState<Record<string, number>>({});
  const [customQuotes, setCustomQuotes] = useState<Record<string, CustomTickerQuote>>({});
  const [hasAppliedInitialRegime, setHasAppliedInitialRegime] = useState(false);

  const applyPayload = useCallback(
    (payload: LiveApiResponse) => {
      const liveSectorMap = new Map(payload.sectors.map((s) => [s.sector, s]));
      const fundPatches = payload.fundamentalPatches || {};
      const fundPatchCount = Object.keys(fundPatches).length;

      if (payload.vnIndexSessions.length >= 5) {
        setVnIndexSessions(payload.vnIndexSessions);
      }

      if (Array.isArray(payload.foreignSessions) && payload.foreignSessions.length >= 3) {
        const mergedForeign: SmartMoneySession[] = payload.foreignSessions.map((fs, idx) => {
          const fallback = SMART_MONEY_SESSIONS[idx % SMART_MONEY_SESSIONS.length];
          return {
            date: fs.date,
            foreignNetBil: fs.foreignNetBil,
            propNetBil: fallback?.propNetBil ?? 0,
            putThroughBil: fallback?.putThroughBil ?? 1200,
            topForeignBuy: fallback?.topForeignBuy ?? 'Nhóm dẫn dắt HOSE',
            topForeignSell: fallback?.topForeignSell ?? 'Chốt lời luân phiên',
          };
        });
        setSmartMoneySessions(mergedForeign);
        setHasLiveForeignFlow(true);
      }

      if (payload.sectors.length > 0) {
        const mergedSectors = SECTOR_RS_RANKINGS.map((base) => {
          const live = liveSectorMap.get(base.sector);
          if (!live) return base;
          return {
            ...base,
            rs1M: live.rs1M,
            rs3M: live.rs3M,
            change1W: live.change1W,
            change1M: live.change1M,
            pctAboveMa20: live.pctAboveMa20,
            waveStage: live.waveStage,
          };
        })
          .sort((a, b) => b.rs3M - a.rs3M)
          .map((sec, idx) => ({ ...sec, rsRank: idx + 1 }));
        setSectorRankings(mergedSectors);
      }

      if (payload.liveTickerCount > 0) {
        const mergedStocks = VN_STOCK_UNIVERSE.map((base) => {
          const live = payload.stocks[base.ticker];
          const fund = fundPatches[base.ticker];
          if (!live && !fund) return base;
          const secLive = liveSectorMap.get(base.sector);
          const dynamicRiskFlags = [...base.riskFlags.filter((f) => !f.includes('MA50'))];
          if (live && !live.aboveMa50 && live.changePct <= -2.5) {
            dynamicRiskFlags.unshift(
              `Đang suy yếu dưới MA50 (${live.changePct.toFixed(2)}%, Vol ${live.volRatio20d}x TB20)`
            );
          }

          const nextNonFinancial =
            base.nonFinancial && fund
              ? {
                  ...base.nonFinancial,
                  pe: fund.pe ?? base.nonFinancial.pe,
                  pb: fund.pb ?? base.nonFinancial.pb,
                  roe: fund.roe ?? base.nonFinancial.roe,
                }
              : base.nonFinancial;

          const nextBank =
            base.bank && fund
              ? {
                  ...base.bank,
                  pb: fund.pb ?? base.bank.pb,
                  roe: fund.roe ?? base.bank.roe,
                }
              : base.bank;

          return {
            ...base,
            ...(live
              ? {
                  price: live.price,
                  refPrice: live.refPrice,
                  changePct: live.changePct,
                  avgVal20dBil: live.avgVal20dBil,
                  volRatio20d: live.volRatio20d,
                  aboveMa20: live.aboveMa20,
                  aboveMa50: live.aboveMa50,
                  rs3M: live.rs3M,
                  pivotPrice: live.pivotPrice,
                  stopLossRef: live.stopLossRef,
                  basePattern: live.basePattern,
                  technicalScoreRaw: live.technicalScoreRaw,
                }
              : {}),
            sectorScoreRaw: secLive ? secLive.rs3M : base.sectorScoreRaw,
            riskFlags: dynamicRiskFlags,
            nonFinancial: nextNonFinancial,
            bank: nextBank,
          };
        });
        setBaseStockUniverse(mergedStocks);
        setHasLiveFundamentals(fundPatchCount > 0);
      }

      if (Object.keys(payload.macroPatches).length > 0) {
        setMacroIndicators(
          MACRO_INDICATORS.map((base) => {
            const patch = payload.macroPatches[base.id];
            if (!patch) return base;
            return {
              ...base,
              value: patch.value,
              delta: patch.delta,
              direction: patch.direction,
              updatedAt: patch.updatedAt,
              source: patch.source,
              history: patch.history && patch.history.length >= 2 ? patch.history : base.history,
            };
          })
        );
      }

      setLatestTradingDate(payload.latestTradingDate || CURRENT_TRADING_DATE);
      setLiveTickerCount(payload.liveTickerCount);
      setSources(payload.sources);
      setSuggestedRegime(payload.suggestedRegime);
      setDistributionDays25(payload.distributionDays25);
      setIsLive(payload.liveTickerCount > 0 || payload.vnIndexSessions.length > 0);
      setFetchedAtLabel(
        new Date(payload.fetchedAt).toLocaleTimeString('vi-VN', {
          hour: '2-digit',
          minute: '2-digit',
          second: '2-digit',
        })
      );

      if (!hasAppliedInitialRegime && onAutoRegime) {
        onAutoRegime(payload.suggestedRegime);
        setHasAppliedInitialRegime(true);
      }
    },
    [hasAppliedInitialRegime, onAutoRegime]
  );

  const refreshLive = useCallback(
    async (force = false) => {
      setIsFetching(true);
      setError(null);
      try {
        const res = await fetch(force ? '/api/market/live?force=1' : '/api/market/live');
        if (!res.ok) {
          throw new Error(`HTTP ${res.status}`);
        }
        const payload = (await res.json()) as LiveApiResponse;
        applyPayload(payload);
      } catch {
        setError('Chưa kết nối được nguồn dữ liệu trực tuyến; đang dùng dữ liệu gần nhất.');
      } finally {
        setIsFetching(false);
      }
    },
    [applyPayload]
  );

  const fetchCustomQuote = useCallback(async (ticker: string): Promise<number | null> => {
    const clean = ticker.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 10);
    if (clean.length < 2) return null;
    try {
      const res = await fetch(`/api/market/quote/${encodeURIComponent(clean)}`);
      if (!res.ok) return null;
      const data = (await res.json()) as { price?: number };
      if (typeof data.price === 'number' && data.price > 0) {
        setCustomPrices((prev) => ({ ...prev, [clean]: data.price! }));
        return data.price;
      }
      return null;
    } catch {
      return null;
    }
  }, []);

  const syncExtraTickers = useCallback(async (tickers: string[]) => {
    const cleanList = Array.from(
      new Set(
        tickers
          .map((t) => t.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 10))
          .filter((t) => t.length >= 2)
      )
    ).slice(0, 25);
    if (cleanList.length === 0) return;

    try {
      const res = await fetch(
        `/api/market/quotes?tickers=${encodeURIComponent(cleanList.join(','))}`
      );
      if (!res.ok) return;
      const data = (await res.json()) as { quotes?: Record<string, CustomTickerQuote> };
      if (!data.quotes) return;
      const pricePatch: Record<string, number> = {};
      for (const [tk, q] of Object.entries(data.quotes)) {
        if (q.price > 0) pricePatch[tk] = q.price;
      }
      setCustomQuotes((prev) => ({ ...prev, ...data.quotes }));
      if (Object.keys(pricePatch).length > 0) {
        setCustomPrices((prev) => ({ ...prev, ...pricePatch }));
      }
    } catch {
      // Non-blocking background sync
    }
  }, []);

  const persistCustomEntries = useCallback((next: CustomScreenerEntry[]) => {
    try {
      window.localStorage.setItem(CUSTOM_SCREENER_STORAGE_KEY, JSON.stringify(next));
    } catch {
      // ignore storage quota errors
    }
  }, []);

  const addCustomScreenerTicker = useCallback(
    async (
      rawTicker: string,
      preferredSector?: string
    ): Promise<{ ok: boolean; message: string; ticker?: string }> => {
      const clean = rawTicker.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 10);
      if (clean.length < 2) {
        return { ok: false, message: 'Vui lòng nhập mã cổ phiếu hợp lệ (VD: BID, NLG, DXG, DGC).' };
      }
      if (BUILT_IN_TICKER_SET.has(clean)) {
        return {
          ok: true,
          ticker: clean,
          message: `Mã ${clean} đã có sẵn trong danh sách Bộ lọc & Chấm điểm.`,
        };
      }

      try {
        const res = await fetch(`/api/market/quotes?tickers=${encodeURIComponent(clean)}`);
        if (!res.ok) {
          return { ok: false, message: `Không kết nối được nguồn giá trực tuyến cho mã ${clean}.` };
        }
        const data = (await res.json()) as { quotes?: Record<string, CustomTickerQuote> };
        const q = data.quotes?.[clean];
        if (!q || q.price <= 0) {
          return {
            ok: false,
            message: `Không tìm thấy dữ liệu khớp lệnh cho mã ${clean} trên HOSE/HNX/UPCoM.`,
          };
        }

        setCustomQuotes((prev) => ({ ...prev, [clean]: q }));
        setCustomPrices((prev) => ({ ...prev, [clean]: q.price }));

        const resolvedSector =
          preferredSector && preferredSector !== 'AUTO'
            ? preferredSector
            : inferSectorFromName(q.name || clean);

        setCustomScreenerEntries((prev) => {
          const exists = prev.some((e) => e.ticker === clean);
          const next = exists
            ? prev.map((e) => (e.ticker === clean ? { ticker: clean, sector: resolvedSector } : e))
            : [{ ticker: clean, sector: resolvedSector }, ...prev].slice(0, 25);
          persistCustomEntries(next);
          return next;
        });

        return {
          ok: true,
          ticker: clean,
          message: `Đã thêm ${clean} (${q.exchange} · ${q.price.toLocaleString('vi-VN')} đ) vào Bộ lọc & Chấm điểm.`,
        };
      } catch {
        return { ok: false, message: 'Lỗi kết nối khi tra cứu mã cổ phiếu. Vui lòng thử lại.' };
      }
    },
    [persistCustomEntries]
  );

  const removeCustomScreenerTicker = useCallback(
    (ticker: string) => {
      const clean = ticker.toUpperCase().trim();
      setCustomScreenerEntries((prev) => {
        const next = prev.filter((e) => e.ticker !== clean);
        persistCustomEntries(next);
        return next;
      });
    },
    [persistCustomEntries]
  );

  // Sync live quotes for all saved custom screener entries on mount and refresh
  const customScreenerKey = useMemo(
    () => customScreenerEntries.map((e) => e.ticker).sort().join(','),
    [customScreenerEntries]
  );

  useEffect(() => {
    if (!customScreenerKey) return;
    void syncExtraTickers(customScreenerKey.split(','));
  }, [customScreenerKey, syncExtraTickers]);

  // Merge built-in 17 universe + custom-added screener tickers into a unified StockRecord[]
  const stockUniverse = useMemo<StockRecord[]>(() => {
    if (customScreenerEntries.length === 0) return baseStockUniverse;
    const existingSet = new Set(baseStockUniverse.map((s) => s.ticker));
    const sectorScoreMap = new Map(sectorRankings.map((s) => [s.sector, s.rs3M]));

    const synthesized: StockRecord[] = [];
    for (const entry of customScreenerEntries) {
      if (existingSet.has(entry.ticker)) continue;
      const q = customQuotes[entry.ticker];
      if (!q || q.price <= 0) continue;

      const sector =
        entry.sector && entry.sector !== 'Cổ phiếu tự thêm'
          ? entry.sector
          : inferSectorFromName(q.name || entry.ticker);
      const isBank = sector === 'Ngân hàng';
      const sectorScoreRaw = sectorScoreMap.get(sector) ?? 64;
      const fundamentalScoreRaw = estimateFundamentalScore(q.pe, q.pb, q.roe);
      const technicalScoreRaw = q.technicalScoreRaw ?? (q.aboveMa20 && q.aboveMa50 ? 72 : 48);
      const riskFlags: string[] = [];
      if (!q.aboveMa50 && q.changePct <= -2.5) {
        riskFlags.push(
          `Đang suy yếu dưới MA50 (${q.changePct.toFixed(2)}%, Vol ${q.volRatio20d}x TB20)`
        );
      }

      synthesized.push({
        ticker: q.ticker,
        name: q.name || q.ticker,
        exchange: normalizeExchange(q.exchange),
        group: 'MIDCAP',
        sector,
        fundamentalType: isBank ? 'BANK' : 'NON_FINANCIAL',
        price: q.price,
        refPrice: q.refPrice || q.price,
        changePct: q.changePct,
        avgVal20dBil: q.avgVal20dBil ?? 10,
        volRatio20d: q.volRatio20d,
        aboveMa20: q.aboveMa20,
        aboveMa50: q.aboveMa50,
        rs3M: q.rs3M ?? 65,
        basePattern: q.basePattern || (q.aboveMa20 ? 'Tích lũy trên MA20' : 'Tích lũy dưới đường MA20'),
        pivotPrice: q.pivotPrice || q.price,
        stopLossRef: q.stopLossRef || Math.round(q.price * 0.93),
        foreignNet5dBil: 0,
        propNet5dBil: 0,
        marginRatio: normalizeExchange(q.exchange) === 'UPCoM' ? 0 : 40,
        riskFlags,
        sectorScoreRaw,
        fundamentalScoreRaw,
        technicalScoreRaw,
        isCustom: true,
        ...(isBank
          ? {
              bank: {
                creditGrowthYoY: 14,
                npatGrowthYoY: 15,
                nim: 3.4,
                nimDelta: 0,
                casa: 22,
                casaDelta: 0,
                nplRatio: 1.6,
                llrRatio: 95,
                roe: q.roe ?? 17.5,
                pb: q.pb ?? 1.4,
                pb5yAvg: 1.6,
                quarterlyNpat: [],
              },
            }
          : {
              nonFinancial: {
                revGrowthYoY: 10,
                npatGrowthYoY: 12,
                grossMargin: 18,
                grossMarginDelta: 0,
                roe: q.roe ?? 14,
                pe: q.pe ?? 13.5,
                pb: q.pb ?? 1.6,
                debtToEquity: 0.8,
                cfoToNpat: 1.0,
                inventoryYoY: 5,
                receivablesYoY: 5,
                customerAdvancesYoY: 5,
                quarterlyNpat: [],
              },
            }),
      });
    }

    return [...baseStockUniverse, ...synthesized];
  }, [baseStockUniverse, customScreenerEntries, customQuotes, sectorRankings]);

  useEffect(() => {
    void refreshLive(false);
    const timer = window.setInterval(() => {
      void refreshLive(false);
    }, AUTO_REFRESH_MS);
    return () => window.clearInterval(timer);
  }, [refreshLive]);

  return {
    isLive,
    isFetching,
    error,
    fetchedAtLabel,
    latestTradingDate,
    liveTickerCount,
    sources,
    suggestedRegime,
    distributionDays25,
    macroIndicators,
    vnIndexSessions,
    smartMoneySessions,
    hasLiveForeignFlow,
    hasLiveFundamentals,
    sectorRankings,
    stockUniverse,
    customScreenerEntries,
    customPrices,
    customQuotes,
    refreshLive,
    fetchCustomQuote,
    syncExtraTickers,
    addCustomScreenerTicker,
    removeCustomScreenerTicker,
  };
}
