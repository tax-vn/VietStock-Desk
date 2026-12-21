import { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Database,
  Download,
  Plus,
  Settings2,
  Trash2,
  X,
} from 'lucide-react';
import {
  CartesianGrid,
  Legend,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  EQUITY_CURVE_VS_VNINDEX,
  SECTOR_RS_RANKINGS,
} from '../data/vnMarketData';
import type {
  Exchange,
  MarketRegime,
  PortfolioPosition,
  ScoredStock,
  TradeJournalEntry,
  UserRiskSettings,
} from '../types';
import {
  calculateT25Settlement,
  computeJournalStats,
  exportRowsToCsv,
  formatPriceK,
  formatSignedPct,
  formatVnd,
  type PortfolioMetrics,
} from '../utils/vnMarketMath';

interface PortfolioRiskViewProps {
  isAuthenticated: boolean;
  loadingCloud: boolean;
  regime: MarketRegime;
  latestTradingDate: string;
  customPrices: Record<string, number>;
  onFetchCustomQuote: (ticker: string) => Promise<number | null>;
  scoredStocks: ScoredStock[];
  positions: PortfolioPosition[];
  trades: TradeJournalEntry[];
  settings: UserRiskSettings;
  portfolioMetrics: PortfolioMetrics;
  prefillStock?: ScoredStock | null;
  onClearPrefill: () => void;
  onSeedDemoToCloud: () => Promise<void>;
  onSaveSettings: (next: Omit<UserRiskSettings, 'ownerId'>) => Promise<void>;
  onAddPosition: (pos: Omit<PortfolioPosition, 'id' | 'ownerId'>) => Promise<void>;
  onDeletePosition: (id: string) => Promise<void>;
  onAddTrade: (trade: Omit<TradeJournalEntry, 'id' | 'ownerId'>) => Promise<void>;
  onDeleteTrade: (id: string) => Promise<void>;
}

export function PortfolioRiskView({
  isAuthenticated,
  loadingCloud,
  regime,
  latestTradingDate,
  customPrices,
  onFetchCustomQuote,
  scoredStocks,
  positions,
  trades,
  settings,
  portfolioMetrics,
  prefillStock,
  onClearPrefill,
  onSeedDemoToCloud,
  onSaveSettings,
  onAddPosition,
  onDeletePosition,
  onAddTrade,
  onDeleteTrade,
}: PortfolioRiskViewProps) {
  const [subTab, setSubTab] = useState<'POSITIONS' | 'JOURNAL'>('POSITIONS');
  const [showRiskConfig, setShowRiskConfig] = useState(false);
  const [showAddPos, setShowAddPos] = useState(false);
  const [showAddTrade, setShowAddTrade] = useState(false);

  const [riskDraft, setRiskDraft] = useState(settings);
  useEffect(() => {
    setRiskDraft(settings);
  }, [settings]);

  const [posForm, setPosForm] = useState({
    ticker: 'MBB',
    exchange: 'HOSE' as Exchange,
    sector: 'Ngân hàng',
    shares: 2000,
    avgPrice: 26500,
    buyDate: latestTradingDate,
    stopLoss: 25100,
    targetPrice: 30000,
    marginRatio: 50,
    thesis: '',
  });

  useEffect(() => {
    if (prefillStock) {
      setSubTab('POSITIONS');
      setShowAddPos(true);
      setPosForm({
        ticker: prefillStock.ticker,
        exchange: prefillStock.exchange,
        sector: prefillStock.sector,
        shares: 2000,
        avgPrice: prefillStock.price,
        buyDate: latestTradingDate,
        stopLoss: prefillStock.stopLossRef,
        targetPrice: Math.round((prefillStock.price * 1.15) / 100) * 100,
        marginRatio: prefillStock.marginRatio,
        thesis: `${prefillStock.basePattern} · Điểm hợp lưu ${prefillStock.totalScore}/100.`,
      });
      onClearPrefill();
    }
  }, [prefillStock, onClearPrefill, latestTradingDate]);

  const [tradeForm, setTradeForm] = useState({
    ticker: 'SSI',
    exchange: 'HOSE' as Exchange,
    sector: 'Chứng khoán',
    side: 'SELL' as 'BUY' | 'SELL',
    tradeDate: latestTradingDate,
    price: 28900,
    costPriceForSell: 27400,
    shares: 4000,
    holdingDays: 14,
    usedMarginPct: 30,
    rMultiple: 1.8,
    marketRegime: regime,
    reason: '',
    lesson: '',
  });

  const priceLookup = useMemo(
    () => ({
      ...customPrices,
      ...Object.fromEntries(scoredStocks.map((s) => [s.ticker, s.price])),
    }),
    [scoredStocks, customPrices]
  );

  useEffect(() => {
    for (const pos of positions) {
      if (!priceLookup[pos.ticker]) {
        void onFetchCustomQuote(pos.ticker);
      }
    }
  }, [positions, priceLookup, onFetchCustomQuote]);

  const journalStats = useMemo(() => computeJournalStats(trades), [trades]);

  // Live VN trade cost preview (fee + 0.1% PIT sell tax + margin interest)
  const tradePreview = useMemo(() => {
    const grossVal = tradeForm.price * tradeForm.shares;
    const feeRate = tradeForm.side === 'BUY' ? settings.buyFeeRate : settings.sellFeeRate;
    const feeVnd = Math.round((grossVal * feeRate) / 100);
    const taxVnd =
      tradeForm.side === 'SELL' ? Math.round((grossVal * settings.sellTaxRate) / 100) : 0;
    const buyFeeApprox =
      tradeForm.side === 'SELL'
        ? Math.round((tradeForm.costPriceForSell * tradeForm.shares * settings.buyFeeRate) / 100)
        : 0;
    const marginBorrowed =
      tradeForm.side === 'SELL'
        ? (tradeForm.costPriceForSell * tradeForm.shares * tradeForm.usedMarginPct) / 100
        : 0;
    const marginInterestVnd =
      tradeForm.side === 'SELL'
        ? Math.round(
            (marginBorrowed * (settings.marginInterestRate / 100) * tradeForm.holdingDays) / 365
          )
        : 0;
    const realizedPnlVnd =
      tradeForm.side === 'SELL'
        ? Math.round(
            (tradeForm.price - tradeForm.costPriceForSell) * tradeForm.shares -
              feeVnd -
              buyFeeApprox -
              taxVnd -
              marginInterestVnd
          )
        : 0;

    return { feeVnd, taxVnd, marginInterestVnd, realizedPnlVnd };
  }, [tradeForm, settings]);

  const handleTickerAutoFill = (ticker: string) => {
    const clean = ticker.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 10);
    const match = scoredStocks.find((s) => s.ticker === clean);
    if (match) {
      setPosForm((prev) => ({
        ...prev,
        ticker: match.ticker,
        exchange: match.exchange,
        sector: match.sector,
        avgPrice: match.price,
        stopLoss: match.stopLossRef,
        targetPrice: Math.round((match.price * 1.15) / 100) * 100,
        marginRatio: match.marginRatio,
      }));
    } else {
      setPosForm((prev) => ({ ...prev, ticker: clean }));
    }
  };

  const handleSubmitPosition = async (e: React.FormEvent) => {
    e.preventDefault();
    if (posForm.ticker.trim().length < 2 || posForm.shares <= 0 || posForm.avgPrice <= 0) return;
    await onAddPosition({
      ticker: posForm.ticker,
      exchange: posForm.exchange,
      sector: posForm.sector,
      shares: Number(posForm.shares),
      avgPrice: Number(posForm.avgPrice),
      buyDate: posForm.buyDate,
      stopLoss: Number(posForm.stopLoss),
      targetPrice: Number(posForm.targetPrice),
      marginRatio: Number(posForm.marginRatio),
      thesis: posForm.thesis || 'Theo sóng ngành trung hạn',
    });
    setShowAddPos(false);
  };

  const handleSubmitTrade = async (e: React.FormEvent) => {
    e.preventDefault();
    if (tradeForm.ticker.trim().length < 2 || tradeForm.shares <= 0 || tradeForm.price <= 0) return;
    await onAddTrade({
      ticker: tradeForm.ticker,
      exchange: tradeForm.exchange,
      sector: tradeForm.sector,
      side: tradeForm.side,
      tradeDate: tradeForm.tradeDate,
      price: Number(tradeForm.price),
      shares: Number(tradeForm.shares),
      feeVnd: tradePreview.feeVnd,
      taxVnd: tradePreview.taxVnd,
      marginInterestVnd: tradePreview.marginInterestVnd,
      realizedPnlVnd: tradePreview.realizedPnlVnd,
      rMultiple: tradeForm.side === 'SELL' ? Number(tradeForm.rMultiple) : 0,
      marketRegime: tradeForm.marketRegime,
      reason: tradeForm.reason || 'Tuân thủ điểm vào/ra theo hệ thống',
      lesson: tradeForm.lesson,
    });
    setShowAddTrade(false);
    setTradeForm((prev) => ({ ...prev, reason: '', lesson: '' }));
  };

  const handleQuickClosePosition = (pos: PortfolioPosition) => {
    const currentPrice = priceLookup[pos.ticker] ?? pos.avgPrice;
    const riskPerShare = Math.max(100, pos.avgPrice - pos.stopLoss);
    const estR = Number(((currentPrice - pos.avgPrice) / riskPerShare).toFixed(2));
    setSubTab('JOURNAL');
    setShowAddTrade(true);
    setTradeForm({
      ticker: pos.ticker,
      exchange: pos.exchange,
      sector: pos.sector,
      side: 'SELL',
      tradeDate: latestTradingDate,
      price: currentPrice,
      costPriceForSell: pos.avgPrice,
      shares: pos.shares,
      holdingDays: 12,
      usedMarginPct: portfolioMetrics.marginDebt > 0 ? 30 : 0,
      rMultiple: estR,
      marketRegime: regime,
      reason: `Chốt / đóng vị thế ${pos.ticker} theo kế hoạch giao dịch.`,
      lesson: '',
    });
  };

  const handleSaveRiskSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    await onSaveSettings({
      cashNav: Number(riskDraft.cashNav),
      marginLimit: Number(riskDraft.marginLimit),
      marginInterestRate: Number(riskDraft.marginInterestRate),
      buyFeeRate: Number(riskDraft.buyFeeRate),
      sellFeeRate: Number(riskDraft.sellFeeRate),
      sellTaxRate: Number(riskDraft.sellTaxRate),
      callMarginThreshold: Number(riskDraft.callMarginThreshold),
      forceSellThreshold: Number(riskDraft.forceSellThreshold),
      maxSingleStockPct: Number(riskDraft.maxSingleStockPct),
      maxSectorPct: Number(riskDraft.maxSectorPct),
      weightMacro: settings.weightMacro,
      weightSector: settings.weightSector,
      weightFundamental: settings.weightFundamental,
      weightTechnical: settings.weightTechnical,
    });
    setShowRiskConfig(false);
  };

  const handleExportPortfolioCsv = () => {
    const headers = [
      'Ma',
      'San',
      'Nganh',
      'Khoi_luong',
      'Gia_von_VND',
      'Gia_thi_truong_VND',
      'Ngay_mua',
      'Trang_thai_T25',
      'Cat_lo_VND',
      'Muc_tieu_VND',
      'Ghi_chu',
    ];
    const rows = positions.map((p) => {
      const mkt = priceLookup[p.ticker] ?? p.avgPrice;
      const t25 = calculateT25Settlement(p.buyDate, latestTradingDate);
      return [
        p.ticker,
        p.exchange,
        p.sector,
        p.shares,
        p.avgPrice,
        mkt,
        p.buyDate,
        t25.label,
        p.stopLoss,
        p.targetPrice,
        p.thesis,
      ];
    });
    exportRowsToCsv(`vietstock-danh-muc-${latestTradingDate}.csv`, headers, rows);
  };

  const handleExportTradesCsv = () => {
    const headers = [
      'Ngay',
      'Ma',
      'Chieu',
      'Gia_khop',
      'Khoi_luong',
      'Phi_VND',
      'Thue_TNCN_VND',
      'Lai_margin_VND',
      'Lai_lo_rong_VND',
      'R_Multiple',
      'Trang_thai_VNIndex',
      'Ly_do',
      'Bai_hoc',
    ];
    const rows = trades.map((t) => [
      t.tradeDate,
      t.ticker,
      t.side,
      t.price,
      t.shares,
      t.feeVnd,
      t.taxVnd,
      t.marginInterestVnd,
      t.realizedPnlVnd,
      t.rMultiple,
      t.marketRegime,
      t.reason,
      t.lesson,
    ]);
    exportRowsToCsv(`vietstock-nhat-ky-lenh-${latestTradingDate}.csv`, headers, rows);
  };

  const baseNav = Math.max(portfolioMetrics.netEquity, settings.cashNav, 1);

  return (
    <div className="space-y-6">
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-100">
            Quản trị Danh mục, Margin, T+2.5 &amp; Nhật ký Lệnh
          </h1>
          <p className="text-sm text-slate-600 dark:text-slate-400 mt-1">
            Kiểm soát tỷ trọng tối đa mã/ngành, cảnh báo Call Margin, tự động hạch toán phí ({settings.buyFeeRate}%), thuế bán ({settings.sellTaxRate}%), lãi vay ({settings.marginInterestRate}%/năm) và chu kỳ T+2.5.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={() => setShowRiskConfig((v) => !v)}
            className="px-3 py-2 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 inline-flex items-center gap-1.5 whitespace-nowrap"
          >
            <Settings2 className="w-3.5 h-3.5" />
            Cấu hình Margin &amp; Phí
          </button>

          <button
            type="button"
            onClick={subTab === 'POSITIONS' ? handleExportPortfolioCsv : handleExportTradesCsv}
            className="px-3 py-2 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 inline-flex items-center gap-1.5 whitespace-nowrap"
          >
            <Download className="w-3.5 h-3.5" />
            Xuất CSV
          </button>

          <button
            type="button"
            onClick={() => {
              if (subTab === 'POSITIONS') setShowAddPos(true);
              else setShowAddTrade(true);
            }}
            className="px-3.5 py-2 text-xs font-medium rounded-lg bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900 hover:opacity-90 inline-flex items-center gap-1.5 whitespace-nowrap"
          >
            <Plus className="w-3.5 h-3.5" />
            {subTab === 'POSITIONS' ? 'Thêm vị thế' : 'Ghi nhật ký lệnh'}
          </button>
        </div>
      </div>

      {/* Empty Cloud Onboarding Helper */}
      {isAuthenticated && !loadingCloud && positions.length === 0 && trades.length === 0 && (
        <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Tài khoản đám mây của bạn chưa có dữ liệu danh mục
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Bạn có thể bắt đầu nhập vị thế thực tế của mình hoặc nạp nhanh bộ dữ liệu mẫu VN30 &amp; Midcap để dùng thử.
            </p>
          </div>
          <div className="flex items-center gap-2.5 shrink-0">
            <button
              type="button"
              onClick={() => void onSeedDemoToCloud()}
              className="px-3.5 py-2 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 hover:bg-slate-50 dark:hover:bg-slate-700 inline-flex items-center gap-1.5 whitespace-nowrap"
            >
              <Database className="w-3.5 h-3.5" />
              Nạp bộ dữ liệu mẫu
            </button>
            <button
              type="button"
              onClick={() => setShowAddPos(true)}
              className="px-3.5 py-2 text-xs font-medium rounded-lg bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900 whitespace-nowrap"
            >
              Nhập vị thế đầu tiên
            </button>
          </div>
        </section>
      )}

      {/* 4 Portfolio & Risk KPI Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
          <div className="text-xs text-slate-500 dark:text-slate-400">Tổng giá trị CP / NAV ròng</div>
          <div className="mt-1.5 text-xl font-bold font-mono tabular-nums text-slate-900 dark:text-slate-100">
            {formatVnd(portfolioMetrics.totalMarketValue)}
          </div>
          <div className="mt-1 text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400">
            NAV ròng: {formatVnd(portfolioMetrics.netEquity)} ·{' '}
            <span
              className={
                portfolioMetrics.unrealizedPnl >= 0
                  ? 'text-emerald-600 dark:text-emerald-400'
                  : 'text-rose-600 dark:text-rose-400'
              }
            >
              {formatSignedPct(portfolioMetrics.unrealizedPnlPct)}
            </span>
          </div>
        </div>

        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
          <div className="text-xs text-slate-500 dark:text-slate-400">
            Tỷ lệ Ký quỹ Rtt (Call {settings.callMarginThreshold}% · Force {settings.forceSellThreshold}%)
          </div>
          <div className="mt-1.5 text-xl font-bold font-mono tabular-nums text-slate-900 dark:text-slate-100">
            {portfolioMetrics.rttRatio.toFixed(1)}%
          </div>
          <div className="mt-1 text-xs font-mono tabular-nums">
            <span
              className={
                portfolioMetrics.marginStatus === 'SAFE'
                  ? 'text-emerald-600 dark:text-emerald-400 font-sans font-medium'
                  : portfolioMetrics.marginStatus === 'CAUTION'
                  ? 'text-amber-600 dark:text-amber-400 font-sans font-medium'
                  : 'text-rose-600 dark:text-rose-400 font-sans font-medium'
              }
            >
              {portfolioMetrics.marginStatus === 'SAFE'
                ? 'An toàn'
                : portfolioMetrics.marginStatus === 'CAUTION'
                ? 'Thận trọng'
                : portfolioMetrics.marginStatus === 'CALL_MARGIN'
                ? 'Cảnh báo Call Margin'
                : 'Cảnh báo Force Sell'}
            </span>
            <span className="text-slate-400 mx-1.5">·</span>
            <span className="text-slate-500 dark:text-slate-400">
              Dư nợ {formatVnd(portfolioMetrics.marginDebt)}
            </span>
          </div>
        </div>

        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
          <div className="text-xs text-slate-500 dark:text-slate-400">Sức mua &amp; Chi phí Margin</div>
          <div className="mt-1.5 text-xl font-bold font-mono tabular-nums text-slate-900 dark:text-slate-100">
            {formatVnd(portfolioMetrics.buyingPower)}
          </div>
          <div className="mt-1 text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400">
            Lãi vay: {formatVnd(portfolioMetrics.dailyMarginInterest)}/ngày ({settings.marginInterestRate}%/năm)
          </div>
        </div>

        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
          <div className="text-xs text-slate-500 dark:text-slate-400">Hiệu suất Nhật ký ({journalStats.closedCount} lệnh chốt)</div>
          <div className="mt-1.5 text-xl font-bold font-mono tabular-nums text-slate-900 dark:text-slate-100">
            Win {journalStats.winrate.toFixed(0)}% · {journalStats.avgWinR.toFixed(1)}R
          </div>
          <div className="mt-1 text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400">
            Lãi thực nhận:{' '}
            <span
              className={
                journalStats.totalRealizedPnl >= 0
                  ? 'text-emerald-600 dark:text-emerald-400'
                  : 'text-rose-600 dark:text-rose-400'
              }
            >
              {formatVnd(journalStats.totalRealizedPnl)}
            </span>
          </div>
        </div>
      </div>

      {/* Collapsible Risk & Margin Settings Form */}
      {showRiskConfig && (
        <form
          onSubmit={handleSaveRiskSettings}
          className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4"
        >
          <div className="flex items-center justify-between pb-3 border-b border-slate-200 dark:border-slate-800">
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Cấu hình Vốn, Margin, Biểu phí CTCK &amp; Trần Tỷ trọng
            </h2>
            <button
              type="button"
              onClick={() => setShowRiskConfig(false)}
              className="text-slate-400 hover:text-slate-700"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4 text-xs">
            <label className="space-y-1">
              <span className="text-slate-600 dark:text-slate-400">Vốn tiền mặt gốc (VNĐ)</span>
              <input
                type="number"
                step={10000000}
                min={0}
                value={riskDraft.cashNav}
                onChange={(e) => setRiskDraft((d) => ({ ...d, cashNav: Number(e.target.value) }))}
                className="w-full px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 font-mono"
              />
            </label>
            <label className="space-y-1">
              <span className="text-slate-600 dark:text-slate-400">Hạn mức Margin (VNĐ)</span>
              <input
                type="number"
                step={10000000}
                min={0}
                value={riskDraft.marginLimit}
                onChange={(e) => setRiskDraft((d) => ({ ...d, marginLimit: Number(e.target.value) }))}
                className="w-full px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 font-mono"
              />
            </label>
            <label className="space-y-1">
              <span className="text-slate-600 dark:text-slate-400">Lãi Margin (%/năm)</span>
              <input
                type="number"
                step={0.1}
                min={0}
                max={30}
                value={riskDraft.marginInterestRate}
                onChange={(e) =>
                  setRiskDraft((d) => ({ ...d, marginInterestRate: Number(e.target.value) }))
                }
                className="w-full px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 font-mono"
              />
            </label>
            <label className="space-y-1">
              <span className="text-slate-600 dark:text-slate-400">Phí mua / bán (%)</span>
              <input
                type="number"
                step={0.01}
                min={0}
                max={1}
                value={riskDraft.buyFeeRate}
                onChange={(e) =>
                  setRiskDraft((d) => ({
                    ...d,
                    buyFeeRate: Number(e.target.value),
                    sellFeeRate: Number(e.target.value),
                  }))
                }
                className="w-full px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 font-mono"
              />
            </label>
            <label className="space-y-1">
              <span className="text-slate-600 dark:text-slate-400">Thuế TNCN khi bán (%)</span>
              <input
                type="number"
                step={0.01}
                min={0}
                max={1}
                value={riskDraft.sellTaxRate}
                onChange={(e) => setRiskDraft((d) => ({ ...d, sellTaxRate: Number(e.target.value) }))}
                className="w-full px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 font-mono"
              />
            </label>

            <label className="space-y-1">
              <span className="text-slate-600 dark:text-slate-400">Ngưỡng Call Margin (%)</span>
              <input
                type="number"
                min={15}
                max={75}
                value={riskDraft.callMarginThreshold}
                onChange={(e) =>
                  setRiskDraft((d) => ({ ...d, callMarginThreshold: Number(e.target.value) }))
                }
                className="w-full px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 font-mono"
              />
            </label>
            <label className="space-y-1">
              <span className="text-slate-600 dark:text-slate-400">Ngưỡng Force Sell (%)</span>
              <input
                type="number"
                min={5}
                max={65}
                value={riskDraft.forceSellThreshold}
                onChange={(e) =>
                  setRiskDraft((d) => ({ ...d, forceSellThreshold: Number(e.target.value) }))
                }
                className="w-full px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 font-mono"
              />
            </label>
            <label className="space-y-1">
              <span className="text-slate-600 dark:text-slate-400">Trần tỷ trọng / 1 mã (%)</span>
              <input
                type="number"
                min={5}
                max={100}
                value={riskDraft.maxSingleStockPct}
                onChange={(e) =>
                  setRiskDraft((d) => ({ ...d, maxSingleStockPct: Number(e.target.value) }))
                }
                className="w-full px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 font-mono"
              />
            </label>
            <label className="space-y-1">
              <span className="text-slate-600 dark:text-slate-400">Trần tỷ trọng / 1 ngành (%)</span>
              <input
                type="number"
                min={10}
                max={100}
                value={riskDraft.maxSectorPct}
                onChange={(e) =>
                  setRiskDraft((d) => ({ ...d, maxSectorPct: Number(e.target.value) }))
                }
                className="w-full px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 font-mono"
              />
            </label>
            <div className="flex items-end">
              <button
                type="submit"
                className="w-full px-4 py-2 text-xs font-medium rounded-lg bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900 hover:opacity-90"
              >
                Lưu cấu hình
              </button>
            </div>
          </div>
        </form>
      )}

      {/* Sub-navigation Tabs */}
      <div className="inline-flex items-center p-1 rounded-lg bg-slate-200/70 dark:bg-slate-800/80">
        <button
          type="button"
          onClick={() => setSubTab('POSITIONS')}
          className={`px-3.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
            subTab === 'POSITIONS'
              ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
              : 'text-slate-600 dark:text-slate-400'
          }`}
        >
          Danh mục nắm giữ &amp; T+2.5 ({positions.length})
        </button>
        <button
          type="button"
          onClick={() => setSubTab('JOURNAL')}
          className={`px-3.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
            subTab === 'JOURNAL'
              ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
              : 'text-slate-600 dark:text-slate-400'
          }`}
        >
          Nhật ký Lệnh &amp; Hiệu suất vs VN-Index ({trades.length})
        </button>
      </div>

      {/* SUB-TAB 1: POSITIONS & SECTOR RISK */}
      {subTab === 'POSITIONS' && (
        <div className="space-y-6">
          {showAddPos && (
            <form
              onSubmit={handleSubmitPosition}
              className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4"
            >
              <div className="flex items-center justify-between pb-3 border-b border-slate-200 dark:border-slate-800">
                <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  Thêm vị thế mới vào Danh mục
                </h2>
                <button
                  type="button"
                  onClick={() => setShowAddPos(false)}
                  className="text-slate-400 hover:text-slate-700"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3.5 text-xs">
                <label className="space-y-1">
                  <span className="text-slate-600 dark:text-slate-400">Mã CP</span>
                  <input
                    type="text"
                    required
                    value={posForm.ticker}
                    onChange={(e) => handleTickerAutoFill(e.target.value)}
                    placeholder="MBB, SSI..."
                    className="w-full px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 font-mono uppercase"
                  />
                </label>
                <label className="space-y-1">
                  <span className="text-slate-600 dark:text-slate-400">Sàn</span>
                  <select
                    value={posForm.exchange}
                    onChange={(e) =>
                      setPosForm((p) => ({ ...p, exchange: e.target.value as Exchange }))
                    }
                    className="w-full px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
                  >
                    <option value="HOSE">HOSE</option>
                    <option value="HNX">HNX</option>
                    <option value="UPCoM">UPCoM</option>
                  </select>
                </label>
                <label className="space-y-1">
                  <span className="text-slate-600 dark:text-slate-400">Nhóm ngành</span>
                  <select
                    value={posForm.sector}
                    onChange={(e) => setPosForm((p) => ({ ...p, sector: e.target.value }))}
                    className="w-full px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
                  >
                    {SECTOR_RS_RANKINGS.map((sec) => (
                      <option key={sec.id} value={sec.sector}>
                        {sec.sector}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="space-y-1">
                  <span className="text-slate-600 dark:text-slate-400">Khối lượng (CP)</span>
                  <input
                    type="number"
                    required
                    min={100}
                    step={100}
                    value={posForm.shares}
                    onChange={(e) => setPosForm((p) => ({ ...p, shares: Number(e.target.value) }))}
                    className="w-full px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 font-mono"
                  />
                </label>
                <label className="space-y-1">
                  <span className="text-slate-600 dark:text-slate-400">Giá vốn (VNĐ/CP)</span>
                  <input
                    type="number"
                    required
                    min={100}
                    step={50}
                    value={posForm.avgPrice}
                    onChange={(e) => setPosForm((p) => ({ ...p, avgPrice: Number(e.target.value) }))}
                    className="w-full px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 font-mono"
                  />
                </label>

                <label className="space-y-1">
                  <span className="text-slate-600 dark:text-slate-400">Ngày mua (Tính T+2.5)</span>
                  <input
                    type="date"
                    required
                    value={posForm.buyDate}
                    onChange={(e) => setPosForm((p) => ({ ...p, buyDate: e.target.value }))}
                    className="w-full px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 font-mono"
                  />
                </label>
                <label className="space-y-1">
                  <span className="text-slate-600 dark:text-slate-400">Cắt lỗ (VNĐ)</span>
                  <input
                    type="number"
                    min={0}
                    step={50}
                    value={posForm.stopLoss}
                    onChange={(e) => setPosForm((p) => ({ ...p, stopLoss: Number(e.target.value) }))}
                    className="w-full px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 font-mono"
                  />
                </label>
                <label className="space-y-1">
                  <span className="text-slate-600 dark:text-slate-400">Mục tiêu (VNĐ)</span>
                  <input
                    type="number"
                    min={0}
                    step={50}
                    value={posForm.targetPrice}
                    onChange={(e) =>
                      setPosForm((p) => ({ ...p, targetPrice: Number(e.target.value) }))
                    }
                    className="w-full px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 font-mono"
                  />
                </label>
                <label className="space-y-1 sm:col-span-2">
                  <span className="text-slate-600 dark:text-slate-400">Luận điểm đầu tư sóng ngành</span>
                  <input
                    type="text"
                    maxLength={500}
                    value={posForm.thesis}
                    onChange={(e) => setPosForm((p) => ({ ...p, thesis: e.target.value }))}
                    placeholder="Lý do mở vị thế và kịch bản chốt lời..."
                    className="w-full px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
                  />
                </label>
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowAddPos(false)}
                  className="px-3.5 py-2 text-xs font-medium text-slate-600 dark:text-slate-400"
                >
                  Hủy
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 text-xs font-medium rounded-lg bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900"
                >
                  Lưu vị thế
                </button>
              </div>
            </form>
          )}

          {/* Positions Table */}
          <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5">
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400">
                    <th className="py-2.5 text-left font-medium">Mã / Ngành</th>
                    <th className="py-2.5 text-right font-medium">Khối lượng</th>
                    <th className="py-2.5 text-right font-medium">Giá vốn</th>
                    <th className="py-2.5 text-right font-medium">Thị giá</th>
                    <th className="py-2.5 text-right font-medium">Lãi/Lỗ ròng (sau phí/thuế)</th>
                    <th className="py-2.5 text-right font-medium">Tỷ trọng NAV</th>
                    <th className="py-2.5 text-right font-medium">Cắt lỗ / Mục tiêu</th>
                    <th className="py-2.5 text-left font-medium pl-3">Trạng thái T+2.5</th>
                    <th className="py-2.5 text-right font-medium">Thao tác</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                  {positions.map((pos) => {
                    const mktPrice = priceLookup[pos.ticker] ?? pos.avgPrice;
                    const grossValue = mktPrice * pos.shares;
                    const costWithBuyFee =
                      pos.avgPrice * pos.shares * (1 + settings.buyFeeRate / 100);
                    const estSellCosts =
                      grossValue * ((settings.sellFeeRate + settings.sellTaxRate) / 100);
                    const netPnl = grossValue - costWithBuyFee - estSellCosts;
                    const netPnlPct = costWithBuyFee > 0 ? (netPnl / costWithBuyFee) * 100 : 0;
                    const weightPct = (grossValue / baseNav) * 100;
                    const overWeight = weightPct > settings.maxSingleStockPct;
                    const t25 = calculateT25Settlement(pos.buyDate, latestTradingDate);

                    return (
                      <tr key={pos.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/30">
                        <td className="py-3 pr-3">
                          <div className="font-mono font-bold text-slate-900 dark:text-slate-100">
                            {pos.ticker}{' '}
                            <span className="font-sans font-normal text-slate-500">
                              · {pos.sector}
                            </span>
                          </div>
                          {pos.thesis && (
                            <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate max-w-xs">
                              {pos.thesis}
                            </div>
                          )}
                        </td>
                        <td className="py-3 text-right font-mono tabular-nums text-slate-800 dark:text-slate-200">
                          {pos.shares.toLocaleString('vi-VN')}
                        </td>
                        <td className="py-3 text-right font-mono tabular-nums text-slate-600 dark:text-slate-400">
                          {formatPriceK(pos.avgPrice)}
                        </td>
                        <td className="py-3 text-right font-mono tabular-nums font-medium text-slate-900 dark:text-slate-100">
                          {formatPriceK(mktPrice)}
                        </td>
                        <td
                          className={`py-3 text-right font-mono tabular-nums font-semibold ${
                            netPnl >= 0
                              ? 'text-emerald-600 dark:text-emerald-400'
                              : 'text-rose-600 dark:text-rose-400'
                          }`}
                        >
                          {netPnl >= 0 ? '+' : ''}
                          {formatVnd(netPnl)} ({formatSignedPct(netPnlPct)})
                        </td>
                        <td
                          className={`py-3 text-right font-mono tabular-nums ${
                            overWeight
                              ? 'text-amber-600 dark:text-amber-400 font-bold'
                              : 'text-slate-700 dark:text-slate-300'
                          }`}
                        >
                          {weightPct.toFixed(1)}%
                          {overWeight ? ' (!)' : ''}
                        </td>
                        <td className="py-3 text-right font-mono tabular-nums whitespace-nowrap">
                          <span className="text-rose-600 dark:text-rose-400">
                            {formatPriceK(pos.stopLoss)}
                          </span>
                          <span className="text-slate-400 mx-1">/</span>
                          <span className="text-emerald-600 dark:text-emerald-400">
                            {formatPriceK(pos.targetPrice)}
                          </span>
                        </td>
                        <td className="py-3 pl-3 whitespace-nowrap">
                          <span
                            className={`font-medium ${
                              t25.isAvailableNow
                                ? 'text-emerald-600 dark:text-emerald-400'
                                : 'text-amber-600 dark:text-amber-400'
                            }`}
                          >
                            {t25.label}
                          </span>
                        </td>
                        <td className="py-3 text-right whitespace-nowrap">
                          <div className="inline-flex items-center gap-2">
                            <button
                              type="button"
                              onClick={() => handleQuickClosePosition(pos)}
                              className="text-xs font-medium text-slate-700 dark:text-slate-300 hover:text-emerald-600 dark:hover:text-emerald-400 underline underline-offset-2"
                            >
                              Chốt lệnh
                            </button>
                            <button
                              type="button"
                              onClick={() => void onDeletePosition(pos.id)}
                              aria-label={`Xóa ${pos.ticker}`}
                              className="p-1 text-slate-400 hover:text-rose-600 transition-colors"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                  {positions.length === 0 && (
                    <tr>
                      <td colSpan={9} className="py-8 text-center text-slate-500 dark:text-slate-400">
                        Chưa có vị thế nào. Bấm &quot;Thêm vị thế&quot; để theo dõi danh mục, sức mua Margin và chu kỳ T+2.5.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </section>

          {/* Sector Exposure & Risk Guardrails */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5">
              <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100 pb-3 border-b border-slate-200 dark:border-slate-800">
                Phân bổ Tỷ trọng Nhóm ngành (Trần tối đa {settings.maxSectorPct}% NAV)
              </h3>
              <div className="mt-4 space-y-3 text-xs">
                {portfolioMetrics.sectorWeights.map((sw) => (
                  <div key={sw.sector} className="space-y-1 font-mono tabular-nums">
                    <div className="flex justify-between">
                      <span className="font-sans text-slate-700 dark:text-slate-300">{sw.sector}</span>
                      <span
                        className={
                          sw.exceedsLimit
                            ? 'text-amber-600 dark:text-amber-400 font-bold'
                            : 'text-slate-900 dark:text-slate-100 font-semibold'
                        }
                      >
                        {sw.pct.toFixed(1)}% ({formatVnd(sw.value)})
                      </span>
                    </div>
                    <div className="h-2 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                      <div
                        className={`h-full rounded-full ${
                          sw.exceedsLimit ? 'bg-amber-500' : 'bg-emerald-600'
                        }`}
                        style={{ width: `${Math.min(100, sw.pct)}%` }}
                      />
                    </div>
                  </div>
                ))}
                {portfolioMetrics.sectorWeights.length === 0 && (
                  <p className="text-slate-500 dark:text-slate-400">
                    Chưa có phân bổ ngành.
                  </p>
                )}
              </div>
            </section>

            <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5">
              <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100 pb-3 border-b border-slate-200 dark:border-slate-800">
                Kiểm tra Kỷ luật Rủi ro Tự động
              </h3>
              <div className="mt-4 space-y-2.5 text-xs">
                {portfolioMetrics.positionAlerts.length === 0 ? (
                  <div className="flex items-start gap-2 text-emerald-700 dark:text-emerald-400">
                    <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
                    <span>
                      Tất cả vị thế đều nằm trong giới hạn tỷ trọng (≤{settings.maxSingleStockPct}%/mã, ≤{settings.maxSectorPct}%/ngành) và tỷ lệ ký quỹ Rtt đang ở vùng an toàn.
                    </span>
                  </div>
                ) : (
                  portfolioMetrics.positionAlerts.map((al, i) => (
                    <div key={i} className="flex items-start gap-2 text-amber-700 dark:text-amber-400">
                      <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                      <span>{al}</span>
                    </div>
                  ))
                )}
              </div>
            </section>
          </div>
        </div>
      )}

      {/* SUB-TAB 2: TRADE JOURNAL & BENCHMARK PERFORMANCE */}
      {subTab === 'JOURNAL' && (
        <div className="space-y-6">
          {showAddTrade && (
            <form
              onSubmit={handleSubmitTrade}
              className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4"
            >
              <div className="flex items-center justify-between pb-3 border-b border-slate-200 dark:border-slate-800">
                <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  Ghi Nhật ký Lệnh (Tự động hạch toán Phí, Thuế TNCN {settings.sellTaxRate}% &amp; Lãi Margin)
                </h2>
                <button
                  type="button"
                  onClick={() => setShowAddTrade(false)}
                  className="text-slate-400 hover:text-slate-700"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5 text-xs">
                <label className="space-y-1">
                  <span className="text-slate-600 dark:text-slate-400">Chiều lệnh</span>
                  <select
                    value={tradeForm.side}
                    onChange={(e) =>
                      setTradeForm((f) => ({ ...f, side: e.target.value as 'BUY' | 'SELL' }))
                    }
                    className="w-full px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 font-semibold"
                  >
                    <option value="SELL">BÁN (Chốt lời / Cắt lỗ)</option>
                    <option value="BUY">MUA (Mở / Gia tăng vị thế)</option>
                  </select>
                </label>
                <label className="space-y-1">
                  <span className="text-slate-600 dark:text-slate-400">Mã cổ phiếu</span>
                  <input
                    type="text"
                    required
                    value={tradeForm.ticker}
                    onChange={(e) =>
                      setTradeForm((f) => ({
                        ...f,
                        ticker: e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 10),
                      }))
                    }
                    className="w-full px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 font-mono uppercase"
                  />
                </label>
                <label className="space-y-1">
                  <span className="text-slate-600 dark:text-slate-400">Ngày giao dịch</span>
                  <input
                    type="date"
                    required
                    value={tradeForm.tradeDate}
                    onChange={(e) => setTradeForm((f) => ({ ...f, tradeDate: e.target.value }))}
                    className="w-full px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 font-mono"
                  />
                </label>
                <label className="space-y-1">
                  <span className="text-slate-600 dark:text-slate-400">Trạng thái VN-Index</span>
                  <select
                    value={tradeForm.marketRegime}
                    onChange={(e) =>
                      setTradeForm((f) => ({
                        ...f,
                        marketRegime: e.target.value as MarketRegime,
                      }))
                    }
                    className="w-full px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
                  >
                    <option value="Uptrend">Uptrend</option>
                    <option value="Sideway">Sideway</option>
                    <option value="Downtrend">Downtrend</option>
                  </select>
                </label>

                <label className="space-y-1">
                  <span className="text-slate-600 dark:text-slate-400">Giá khớp (VNĐ)</span>
                  <input
                    type="number"
                    required
                    min={100}
                    step={50}
                    value={tradeForm.price}
                    onChange={(e) => setTradeForm((f) => ({ ...f, price: Number(e.target.value) }))}
                    className="w-full px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 font-mono"
                  />
                </label>
                <label className="space-y-1">
                  <span className="text-slate-600 dark:text-slate-400">Khối lượng (CP)</span>
                  <input
                    type="number"
                    required
                    min={100}
                    step={100}
                    value={tradeForm.shares}
                    onChange={(e) => setTradeForm((f) => ({ ...f, shares: Number(e.target.value) }))}
                    className="w-full px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 font-mono"
                  />
                </label>

                {tradeForm.side === 'SELL' && (
                  <>
                    <label className="space-y-1">
                      <span className="text-slate-600 dark:text-slate-400">Giá vốn bình quân (VNĐ)</span>
                      <input
                        type="number"
                        min={100}
                        step={50}
                        value={tradeForm.costPriceForSell}
                        onChange={(e) =>
                          setTradeForm((f) => ({ ...f, costPriceForSell: Number(e.target.value) }))
                        }
                        className="w-full px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 font-mono"
                      />
                    </label>
                    <label className="space-y-1">
                      <span className="text-slate-600 dark:text-slate-400">Tỷ lệ R thực đạt (R:R)</span>
                      <input
                        type="number"
                        step={0.1}
                        value={tradeForm.rMultiple}
                        onChange={(e) =>
                          setTradeForm((f) => ({ ...f, rMultiple: Number(e.target.value) }))
                        }
                        className="w-full px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 font-mono"
                      />
                    </label>
                  </>
                )}

                <label className="space-y-1 sm:col-span-2">
                  <span className="text-slate-600 dark:text-slate-400">Lý do mua / bán theo hệ thống</span>
                  <input
                    type="text"
                    required
                    maxLength={600}
                    value={tradeForm.reason}
                    onChange={(e) => setTradeForm((f) => ({ ...f, reason: e.target.value }))}
                    placeholder="Ghi rõ tín hiệu vĩ mô, ngành, mẫu hình kỹ thuật..."
                    className="w-full px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
                  />
                </label>
                <label className="space-y-1 sm:col-span-2">
                  <span className="text-slate-600 dark:text-slate-400">Bài học rút ra sau lệnh</span>
                  <input
                    type="text"
                    maxLength={600}
                    value={tradeForm.lesson}
                    onChange={(e) => setTradeForm((f) => ({ ...f, lesson: e.target.value }))}
                    placeholder="Điểm làm tốt hoặc lỗi kỷ luật cần khắc phục..."
                    className="w-full px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
                  />
                </label>
              </div>

              <div className="pt-3 border-t border-slate-100 dark:border-slate-800 flex flex-wrap items-center justify-between gap-4 text-xs font-mono tabular-nums">
                <div className="text-slate-600 dark:text-slate-400">
                  Phí GD: <strong className="text-slate-900 dark:text-slate-100">{formatVnd(tradePreview.feeVnd)}</strong>
                  <span className="mx-2">·</span>
                  Thuế bán 0,1%: <strong className="text-slate-900 dark:text-slate-100">{formatVnd(tradePreview.taxVnd)}</strong>
                  <span className="mx-2">·</span>
                  Lãi Margin: <strong className="text-slate-900 dark:text-slate-100">{formatVnd(tradePreview.marginInterestVnd)}</strong>
                  {tradeForm.side === 'SELL' && (
                    <>
                      <span className="mx-2">·</span>
                      Lãi/lỗ ròng:{' '}
                      <strong
                        className={
                          tradePreview.realizedPnlVnd >= 0
                            ? 'text-emerald-600 dark:text-emerald-400'
                            : 'text-rose-600 dark:text-rose-400'
                        }
                      >
                        {formatVnd(tradePreview.realizedPnlVnd)}
                      </strong>
                    </>
                  )}
                </div>

                <div className="flex items-center gap-2 font-sans">
                  <button
                    type="button"
                    onClick={() => setShowAddTrade(false)}
                    className="px-3 py-1.5 text-slate-600 dark:text-slate-400"
                  >
                    Hủy
                  </button>
                  <button
                    type="submit"
                    className="px-4 py-2 rounded-lg bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900 font-medium"
                  >
                    Lưu vào Nhật ký
                  </button>
                </div>
              </div>
            </form>
          )}

          {/* Performance Benchmark Chart vs VN-Index */}
          <div className="grid grid-cols-1 xl:grid-cols-3 gap-6">
            <section className="xl:col-span-2 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5">
              <div className="pb-4 border-b border-slate-200 dark:border-slate-800">
                <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                  So sánh Hiệu suất Danh mục lũy kế với VN-Index (%)
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  Đánh giá Alpha tạo ra từ chiến lược đánh sóng ngành trung hạn sau khi trừ phí, thuế và lãi margin
                </p>
              </div>
              <div className="h-60 mt-4">
                <ResponsiveContainer width="100%" height="100%">
                  <LineChart data={EQUITY_CURVE_VS_VNINDEX} margin={{ top: 8, right: 12, left: -12, bottom: 0 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#94a3b8" opacity={0.2} />
                    <XAxis dataKey="month" tick={{ fontSize: 11, fill: '#64748b' }} />
                    <YAxis tick={{ fontSize: 11, fill: '#64748b' }} unit="%" />
                    <Tooltip
                      contentStyle={{
                        backgroundColor: '#0f172a',
                        border: '1px solid #334155',
                        borderRadius: '8px',
                        color: '#f8fafc',
                        fontSize: '12px',
                      }}
                    />
                    <Legend wrapperStyle={{ fontSize: '12px' }} />
                    <Line
                      type="monotone"
                      dataKey="portfolioPct"
                      name="Danh mục cá nhân (%)"
                      stroke="#059669"
                      strokeWidth={2.5}
                      dot={{ r: 3 }}
                    />
                    <Line
                      type="monotone"
                      dataKey="vnIndexPct"
                      name="VN-Index (%)"
                      stroke="#64748b"
                      strokeWidth={2}
                      strokeDasharray="4 4"
                      dot={{ r: 3 }}
                    />
                  </LineChart>
                </ResponsiveContainer>
              </div>
            </section>

            <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 flex flex-col justify-between">
              <div>
                <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100 pb-3 border-b border-slate-200 dark:border-slate-800">
                  Thống kê Kỷ luật Giao dịch
                </h2>
                <div className="divide-y divide-slate-100 dark:divide-slate-800/80 text-xs font-mono tabular-nums mt-1">
                  <div className="py-2.5 flex justify-between">
                    <span className="font-sans text-slate-500">Tỷ lệ thắng (Winrate)</span>
                    <span className="font-semibold text-slate-900 dark:text-slate-100">
                      {journalStats.winrate.toFixed(1)}% ({journalStats.winCount}W / {journalStats.lossCount}L)
                    </span>
                  </div>
                  <div className="py-2.5 flex justify-between">
                    <span className="font-sans text-slate-500">Tỷ lệ Lãi / Lỗ TB (R:R)</span>
                    <span className="font-semibold text-emerald-600 dark:text-emerald-400">
                      +{journalStats.avgWinR.toFixed(2)}R / -{journalStats.avgLossR.toFixed(2)}R
                    </span>
                  </div>
                  <div className="py-2.5 flex justify-between">
                    <span className="font-sans text-slate-500">Sụt giảm tối đa (Max DD)</span>
                    <span className="font-semibold text-rose-600 dark:text-rose-400">
                      -{formatVnd(journalStats.maxDdVnd)}
                    </span>
                  </div>
                  <div className="py-2.5 flex justify-between">
                    <span className="font-sans text-slate-500">Tổng phí, thuế 0,1% &amp; lãi vay</span>
                    <span className="font-semibold text-slate-700 dark:text-slate-300">
                      {formatVnd(journalStats.totalFeesAndTax)}
                    </span>
                  </div>
                </div>
              </div>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 pt-3 border-t border-slate-100 dark:border-slate-800">
                Mục tiêu kỷ luật: Giữ R:R trung bình ≥ 2,0R và không bao giờ mở rộng quy mô vị thế khi thị trường ở trạng thái Đèn đỏ.
              </p>
            </section>
          </div>

          {/* Trade Ledger Table */}
          <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5">
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400">
                    <th className="py-2.5 text-left font-medium">Ngày / Mã</th>
                    <th className="py-2.5 text-left font-medium">Lệnh / Regime</th>
                    <th className="py-2.5 text-right font-medium">Giá / KL</th>
                    <th className="py-2.5 text-right font-medium">Phí + Thuế + Margin</th>
                    <th className="py-2.5 text-right font-medium">Lãi/Lỗ ròng</th>
                    <th className="py-2.5 text-right font-medium">R:R</th>
                    <th className="py-2.5 text-left font-medium pl-4">Lý do &amp; Bài học</th>
                    <th className="py-2.5 text-right font-medium">Xóa</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                  {trades.map((tr) => (
                    <tr key={tr.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/30">
                      <td className="py-3 pr-3 whitespace-nowrap font-mono tabular-nums">
                        <div className="font-bold text-slate-900 dark:text-slate-100">{tr.ticker}</div>
                        <div className="text-[11px] text-slate-500">{tr.tradeDate}</div>
                      </td>
                      <td className="py-3 pr-3 whitespace-nowrap">
                        <span
                          className={`font-semibold ${
                            tr.side === 'BUY'
                              ? 'text-sky-600 dark:text-sky-400'
                              : 'text-slate-900 dark:text-slate-100'
                          }`}
                        >
                          {tr.side === 'BUY' ? 'MUA' : 'BÁN'}
                        </span>
                        <span className="text-slate-400 mx-1">·</span>
                        <span className="text-slate-500">{tr.marketRegime}</span>
                      </td>
                      <td className="py-3 text-right font-mono tabular-nums whitespace-nowrap">
                        <div className="text-slate-900 dark:text-slate-100">
                          {formatPriceK(tr.price)}
                        </div>
                        <div className="text-[11px] text-slate-500">
                          {tr.shares.toLocaleString('vi-VN')} CP
                        </div>
                      </td>
                      <td className="py-3 text-right font-mono tabular-nums text-slate-600 dark:text-slate-400 whitespace-nowrap">
                        {formatVnd(tr.feeVnd + tr.taxVnd + tr.marginInterestVnd)}
                      </td>
                      <td
                        className={`py-3 text-right font-mono tabular-nums font-semibold whitespace-nowrap ${
                          tr.side === 'BUY'
                            ? 'text-slate-400'
                            : tr.realizedPnlVnd >= 0
                            ? 'text-emerald-600 dark:text-emerald-400'
                            : 'text-rose-600 dark:text-rose-400'
                        }`}
                      >
                        {tr.side === 'BUY'
                          ? '—'
                          : `${tr.realizedPnlVnd >= 0 ? '+' : ''}${formatVnd(tr.realizedPnlVnd)}`}
                      </td>
                      <td
                        className={`py-3 text-right font-mono tabular-nums whitespace-nowrap ${
                          tr.side === 'BUY'
                            ? 'text-slate-400'
                            : tr.rMultiple >= 0
                            ? 'text-emerald-600 dark:text-emerald-400'
                            : 'text-rose-600 dark:text-rose-400'
                        }`}
                      >
                        {tr.side === 'BUY' ? '—' : `${tr.rMultiple >= 0 ? '+' : ''}${tr.rMultiple}R`}
                      </td>
                      <td className="py-3 pl-4 max-w-md">
                        <div className="text-slate-800 dark:text-slate-200">{tr.reason}</div>
                        {tr.lesson && (
                          <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                            Bài học: {tr.lesson}
                          </div>
                        )}
                      </td>
                      <td className="py-3 text-right">
                        <button
                          type="button"
                          onClick={() => void onDeleteTrade(tr.id)}
                          aria-label={`Xóa lệnh ${tr.ticker}`}
                          className="p-1 text-slate-400 hover:text-rose-600 transition-colors"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </td>
                    </tr>
                  ))}
                  {trades.length === 0 && (
                    <tr>
                      <td colSpan={8} className="py-8 text-center text-slate-500 dark:text-slate-400">
                        Chưa có bản ghi nhật ký giao dịch nào.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </section>
        </div>
      )}
    </div>
  );
}
