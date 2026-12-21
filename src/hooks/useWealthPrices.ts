import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { LiveFundQuote, WealthAsset, WealthLivePrices } from '../types';

const REFRESH_INTERVAL_MS = 3 * 60 * 1000;

const FALLBACK_GOLD = {
  spotUsdPerOz: 3660,
  changePct: 0,
  usdVnd: 25450,
  worldVndPerLuong: 116_150_000,
  worldVndPerChi: 11_615_000,
  sjcVndPerLuong: 131_500_000,
  sjcSellVndPerLuong: 135_500_000,
  sjcVndPerChi: 13_150_000,
  sjcSellVndPerChi: 13_550_000,
  ring9999VndPerLuong: 127_000_000,
  ring9999SellVndPerLuong: 131_500_000,
  ring9999VndPerChi: 12_700_000,
  ring9999SellVndPerChi: 13_150_000,
  domesticUpdatedAt: '',
  source: 'Bảng giá vàng nội địa (đang kết nối...)',
  pricingNote:
    'Giá vàng SJC & Nhẫn 9999 cập nhật trực tiếp từ bảng giá nội địa; tài sản vàng đang nắm giữ được định giá theo giá mua vào thực tế.',
};

export interface WealthPriceHookState {
  prices: WealthLivePrices;
  isLive: boolean;
  isFetching: boolean;
  fetchedAtLabel: string;
  error: string | null;
  refreshPrices: (force?: boolean) => Promise<void>;
  resolveAssetLivePrice: (asset: WealthAsset) => {
    currentPrice: number;
    changePct: number | null;
    sourceLabel: string;
    isLivePrice: boolean;
  };
}

function formatVnClock(iso?: string): string {
  const d = iso ? new Date(iso) : new Date();
  return d.toLocaleTimeString('vi-VN', {
    hour: '2-digit',
    minute: '2-digit',
    timeZone: 'Asia/Ho_Chi_Minh',
  });
}

export function useWealthPrices(
  assets: WealthAsset[],
  marketStockPrices: Record<string, number>
): WealthPriceHookState {
  const [prices, setPrices] = useState<WealthLivePrices>({
    fetchedAt: '',
    sources: [],
    funds: {},
    fundList: [],
    stocks: {},
    gold: FALLBACK_GOLD,
  });
  const [isLive, setIsLive] = useState(false);
  const [isFetching, setIsFetching] = useState(false);
  const [fetchedAtLabel, setFetchedAtLabel] = useState('Đang kết nối...');
  const [error, setError] = useState<string | null>(null);

  const tickersParam = useMemo(() => {
    const set = new Set<string>();
    for (const a of assets) {
      if (a.assetClass === 'STOCK' || (a.assetClass === 'FUND' && a.unit === 'CP')) {
        const clean = a.code.toUpperCase().trim();
        if (/^[A-Z0-9]{2,10}$/.test(clean)) set.add(clean);
      }
    }
    return Array.from(set).sort().join(',');
  }, [assets]);

  const tickersRef = useRef(tickersParam);
  tickersRef.current = tickersParam;

  const refreshPrices = useCallback(async (force = false) => {
    setIsFetching(true);
    try {
      const qs = new URLSearchParams();
      if (tickersRef.current) qs.set('tickers', tickersRef.current);
      if (force) qs.set('force', '1');
      const res = await fetch(`/api/wealth/prices?${qs.toString()}`);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = (await res.json()) as WealthLivePrices;
      setPrices(data);
      setIsLive(true);
      setFetchedAtLabel(formatVnClock(data.fetchedAt));
      setError(null);
    } catch {
      setError('Không thể tải giá tài sản trực tuyến lúc này. Đang dùng giá tham chiếu gần nhất.');
    } finally {
      setIsFetching(false);
    }
  }, []);

  useEffect(() => {
    void refreshPrices(false);
  }, [tickersParam, refreshPrices]);

  useEffect(() => {
    const timer = window.setInterval(() => {
      void refreshPrices(false);
    }, REFRESH_INTERVAL_MS);
    return () => window.clearInterval(timer);
  }, [refreshPrices]);

  const resolveAssetLivePrice = useCallback(
    (asset: WealthAsset) => {
      if (asset.manualPrice > 0) {
        return {
          currentPrice: asset.manualPrice,
          changePct: null,
          sourceLabel: 'Giá tự cập nhật',
          isLivePrice: false,
        };
      }

      if (asset.assetClass === 'CASH') {
        return {
          currentPrice: 1,
          changePct: 0,
          sourceLabel: 'Tiền mặt (VNĐ)',
          isLivePrice: true,
        };
      }

      const code = asset.code.toUpperCase().trim();

      if (asset.assetClass === 'GOLD') {
        const isLuong = asset.unit === 'LUONG';
        const isSjc = code.includes('SJC');
        const isWorld = code.includes('WORLD') || code.includes('XAU');
        let goldPrice = isLuong ? prices.gold.ring9999VndPerLuong : prices.gold.ring9999VndPerChi;
        let label = 'Nhẫn 9999 nội địa (mua vào)';
        if (isSjc) {
          goldPrice = isLuong ? prices.gold.sjcVndPerLuong : prices.gold.sjcVndPerChi;
          label = 'Vàng SJC nội địa (mua vào)';
        } else if (isWorld) {
          goldPrice = isLuong ? prices.gold.worldVndPerLuong : prices.gold.worldVndPerChi;
          label = 'Vàng thế giới XAU/USD quy đổi';
        }
        return {
          currentPrice: goldPrice,
          changePct: prices.gold.changePct,
          sourceLabel: label,
          isLivePrice: isLive,
        };
      }

      if (asset.assetClass === 'FUND') {
        const fund: LiveFundQuote | undefined = prices.funds[code];
        if (fund && fund.nav > 0) {
          return {
            currentPrice: fund.nav,
            changePct: fund.changePct,
            sourceLabel: `Fmarket NAV (${fund.issuer})`,
            isLivePrice: true,
          };
        }
        const etfQuote = prices.stocks[code];
        if (etfQuote && etfQuote.price > 0) {
          return {
            currentPrice: etfQuote.price,
            changePct: etfQuote.changePct,
            sourceLabel: 'VNDirect ETF trực tuyến',
            isLivePrice: true,
          };
        }
        return {
          currentPrice: asset.avgBuyPrice,
          changePct: null,
          sourceLabel: 'Chưa khớp mã NAV (dùng giá vốn)',
          isLivePrice: false,
        };
      }

      // STOCK
      const liveQuote = prices.stocks[code];
      if (liveQuote && liveQuote.price > 0) {
        return {
          currentPrice: liveQuote.price,
          changePct: liveQuote.changePct,
          sourceLabel: 'VNDirect trực tuyến',
          isLivePrice: true,
        };
      }

      const fallbackMarketPrice = marketStockPrices[code];
      if (fallbackMarketPrice && fallbackMarketPrice > 0) {
        return {
          currentPrice: fallbackMarketPrice,
          changePct: null,
          sourceLabel: 'Bảng giá VN30/Midcap',
          isLivePrice: isLive,
        };
      }

      return {
        currentPrice: asset.avgBuyPrice,
        changePct: null,
        sourceLabel: 'Đang chờ đồng bộ giá',
        isLivePrice: false,
      };
    },
    [prices, isLive, marketStockPrices]
  );

  return {
    prices,
    isLive,
    isFetching,
    fetchedAtLabel,
    error,
    refreshPrices,
    resolveAssetLivePrice,
  };
}
