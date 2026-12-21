import { useCallback, useEffect, useState } from 'react';
import {
  CURRENT_TRADING_DATE,
  MACRO_INDICATORS,
  SECTOR_RS_RANKINGS,
  SMART_MONEY_SESSIONS,
  VNINDEX_SESSIONS,
  VN_STOCK_UNIVERSE,
} from '../data/vnMarketData';
import type {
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
  aboveMa20: boolean;
  aboveMa50: boolean;
  pivotPrice: number;
  stopLossRef: number;
  volRatio20d: number;
  lastDate: string;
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
  customPrices: Record<string, number>;
  customQuotes: Record<string, CustomTickerQuote>;
  refreshLive: (force?: boolean) => Promise<void>;
  fetchCustomQuote: (ticker: string) => Promise<number | null>;
  syncExtraTickers: (tickers: string[]) => Promise<void>;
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
  const [stockUniverse, setStockUniverse] = useState<StockRecord[]>(VN_STOCK_UNIVERSE);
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
        setStockUniverse(mergedStocks);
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
    ).slice(0, 15);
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
    customPrices,
    customQuotes,
    refreshLive,
    fetchCustomQuote,
    syncExtraTickers,
  };
}
