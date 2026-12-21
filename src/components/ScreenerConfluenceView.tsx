import { useMemo, useState, type FormEvent } from 'react';
import {
  AlertTriangle,
  Bookmark,
  BookmarkCheck,
  Brain,
  Loader2,
  Plus,
  Search,
  ShieldAlert,
  SlidersHorizontal,
  Sparkles,
  Trash2,
  TrendingUp,
  X,
} from 'lucide-react';
import { SECTOR_RS_RANKINGS } from '../data/vnMarketData';
import type { CustomTickerQuote } from '../hooks/useLiveMarketData';
import type {
  AiScreenerResponse,
  AiScreenerStyle,
  Exchange,
  MarketRegime,
  ScoredStock,
  StockGroup,
  UserRiskSettings,
  WatchlistBucket,
  WatchlistItem,
} from '../types';
import { fetchProtectedJson, loadAiCache, saveAiCache } from '../utils/aiClient';
import {
  formatPriceK,
  formatSignedPct,
  getExchangeBandPct,
} from '../utils/vnMarketMath';
import { CustomWatchlistPanel } from './CustomWatchlistPanel';

interface ScreenerConfluenceViewProps {
  regime: MarketRegime;
  scoredStocks: ScoredStock[];
  settings: UserRiskSettings;
  watchlist: WatchlistItem[];
  customQuotes: Record<string, CustomTickerQuote>;
  initialSectorFilter: string;
  initialTicker?: string | null;
  onSaveSettings: (next: Omit<UserRiskSettings, 'ownerId'>) => Promise<void>;
  onUpsertWatchlist: (item: {
    ticker: string;
    bucket: WatchlistBucket;
    pivotPrice: number;
    stopLossPrice: number;
    note: string;
  }) => Promise<void>;
  onRemoveWatchlist: (ticker: string) => Promise<void>;
  onSyncExtraTickers: (tickers: string[]) => Promise<void>;
  onQuickAddPosition: (stock: ScoredStock) => void;
  portfolioAssetTickers?: string[];
  onAddCustomTicker: (
    ticker: string,
    preferredSector?: string
  ) => Promise<{ ok: boolean; message: string; ticker?: string }>;
  onRemoveCustomTicker: (ticker: string) => void;
}

const BUCKET_LABELS: Record<WatchlistBucket, string> = {
  BUY_READY: 'Đạt điểm mua',
  WATCH: 'Theo dõi (Watchlist)',
  RISK_ALERT: 'Cảnh báo rủi ro',
};

export function ScreenerConfluenceView({
  regime,
  scoredStocks,
  settings,
  watchlist,
  customQuotes,
  initialSectorFilter,
  initialTicker,
  onSaveSettings,
  onUpsertWatchlist,
  onRemoveWatchlist,
  onSyncExtraTickers,
  onQuickAddPosition,
  portfolioAssetTickers = [],
  onAddCustomTicker,
  onRemoveCustomTicker,
}: ScreenerConfluenceViewProps) {
  const [search, setSearch] = useState('');
  const [exchangeFilter, setExchangeFilter] = useState<'ALL' | Exchange>('ALL');
  const [groupFilter, setGroupFilter] = useState<'ALL' | StockGroup | 'CUSTOM'>('ALL');
  const [sectorFilter, setSectorFilter] = useState<string>(initialSectorFilter || 'ALL');
  const [bucketFilter, setBucketFilter] = useState<'ALL' | WatchlistBucket>('ALL');
  const [showWeights, setShowWeights] = useState(false);

  // Quick-add custom ticker directly into Screener matrix
  const [showAddTickerBar, setShowAddTickerBar] = useState(false);
  const [newTickerInput, setNewTickerInput] = useState('');
  const [newTickerSector, setNewTickerSector] = useState('AUTO');
  const [addingTicker, setAddingTicker] = useState(false);
  const [importingUserTickers, setImportingUserTickers] = useState(false);
  const [addTickerMsg, setAddTickerMsg] = useState<{ kind: 'success' | 'error'; text: string } | null>(
    null
  );

  const [draftWeights, setDraftWeights] = useState({
    weightMacro: settings.weightMacro,
    weightSector: settings.weightSector,
    weightFundamental: settings.weightFundamental,
    weightTechnical: settings.weightTechnical,
  });

  const [selectedTicker, setSelectedTicker] = useState<string | null>(initialTicker ?? null);
  const [watchNote, setWatchNote] = useState('');

  // AI Screener Advisor state (hydrated from 24h local cache)
  const [aiStyle, setAiStyle] = useState<AiScreenerStyle>('SECTOR_WAVE');
  const [aiPrompt, setAiPrompt] = useState('');
  const [aiLoading, setAiLoading] = useState(false);
  const [aiError, setAiError] = useState<string | null>(null);
  const [aiResult, setAiResult] = useState<AiScreenerResponse | null>(
    () => loadAiCache<AiScreenerResponse>('screener-advisor')?.data ?? null
  );

  const watchlistSet = useMemo(() => new Set(watchlist.map((w) => w.ticker)), [watchlist]);
  const existingTickerSet = useMemo(() => new Set(scoredStocks.map((s) => s.ticker)), [scoredStocks]);

  const missingUserTickers = useMemo(
    () =>
      Array.from(
        new Set(
          portfolioAssetTickers
            .map((t) => t.toUpperCase().replace(/[^A-Z0-9]/g, '').trim())
            .filter((t) => /^[A-Z0-9]{2,10}$/.test(t) && !existingTickerSet.has(t))
        )
      ),
    [portfolioAssetTickers, existingTickerSet]
  );

  const filtered = useMemo(() => {
    const q = search.trim().toUpperCase();
    return scoredStocks
      .filter((s) => {
        if (q && !s.ticker.includes(q) && !s.name.toUpperCase().includes(q)) return false;
        if (exchangeFilter !== 'ALL' && s.exchange !== exchangeFilter) return false;
        if (groupFilter === 'CUSTOM') {
          if (!s.isCustom) return false;
        } else if (groupFilter !== 'ALL' && s.group !== groupFilter) {
          return false;
        }
        if (sectorFilter !== 'ALL' && s.sector !== sectorFilter) return false;
        if (bucketFilter !== 'ALL' && s.classification !== bucketFilter) return false;
        return true;
      })
      .sort((a, b) => b.totalScore - a.totalScore);
  }, [scoredStocks, search, exchangeFilter, groupFilter, sectorFilter, bucketFilter]);

  const handleSubmitAddTicker = async (e: FormEvent) => {
    e.preventDefault();
    const clean = newTickerInput.toUpperCase().replace(/[^A-Z0-9]/g, '').trim();
    if (clean.length < 2) {
      setAddTickerMsg({ kind: 'error', text: 'Vui lòng nhập mã cổ phiếu hợp lệ (VD: DGC, NLG, FRT, VCI).' });
      return;
    }
    setAddingTicker(true);
    setAddTickerMsg(null);
    try {
      const res = await onAddCustomTicker(clean, newTickerSector);
      setAddTickerMsg({ kind: res.ok ? 'success' : 'error', text: res.message });
      if (res.ok) {
        setNewTickerInput('');
        if (res.ticker) setSelectedTicker(res.ticker);
      }
    } finally {
      setAddingTicker(false);
    }
  };

  const handleImportMissingUserTickers = async () => {
    if (missingUserTickers.length === 0) return;
    setImportingUserTickers(true);
    setAddTickerMsg(null);
    let added = 0;
    try {
      for (const ticker of missingUserTickers.slice(0, 12)) {
        const res = await onAddCustomTicker(ticker, 'AUTO');
        if (res.ok) added += 1;
      }
      setAddTickerMsg({
        kind: added > 0 ? 'success' : 'error',
        text:
          added > 0
            ? `Đã nạp và chấm điểm thêm ${added} mã cổ phiếu từ danh mục tài sản / Watchlist của bạn.`
            : 'Không thể tải dữ liệu cho các mã còn thiếu lúc này. Vui lòng thử lại.',
      });
    } finally {
      setImportingUserTickers(false);
    }
  };

  const activeStock = useMemo(
    () => (selectedTicker ? scoredStocks.find((s) => s.ticker === selectedTicker) ?? null : null),
    [selectedTicker, scoredStocks]
  );

  const totalDraftWeight =
    draftWeights.weightMacro +
    draftWeights.weightSector +
    draftWeights.weightFundamental +
    draftWeights.weightTechnical;

  const handleSaveWeights = async () => {
    await onSaveSettings({
      cashNav: settings.cashNav,
      marginLimit: settings.marginLimit,
      marginInterestRate: settings.marginInterestRate,
      buyFeeRate: settings.buyFeeRate,
      sellFeeRate: settings.sellFeeRate,
      sellTaxRate: settings.sellTaxRate,
      callMarginThreshold: settings.callMarginThreshold,
      forceSellThreshold: settings.forceSellThreshold,
      maxSingleStockPct: settings.maxSingleStockPct,
      maxSectorPct: settings.maxSectorPct,
      ...draftWeights,
    });
    setShowWeights(false);
  };

  const handleToggleWatchlist = async (stock: ScoredStock) => {
    if (watchlistSet.has(stock.ticker)) {
      await onRemoveWatchlist(stock.ticker);
    } else {
      await onUpsertWatchlist({
        ticker: stock.ticker,
        bucket: stock.classification,
        pivotPrice: stock.pivotPrice,
        stopLossPrice: stock.stopLossRef,
        note:
          watchNote.trim() ||
          `${stock.basePattern} · RS3M ${stock.rs3M} · Điểm hợp lưu ${stock.totalScore}/100.`,
      });
      setWatchNote('');
    }
  };

  const handleRunAiScreener = async (overrideStyle?: AiScreenerStyle, overridePrompt?: string) => {
    const styleToUse = overrideStyle ?? aiStyle;
    const promptToUse = overridePrompt !== undefined ? overridePrompt : aiPrompt;
    if (overrideStyle) setAiStyle(overrideStyle);
    if (overridePrompt !== undefined) setAiPrompt(overridePrompt);

    setAiLoading(true);
    setAiError(null);
    try {
      const universeToSend = (filtered.length >= 4 ? filtered : scoredStocks).map((s) => {
        const fundamentalSummary = s.bank
          ? `Ngân hàng: TD +${s.bank.creditGrowthYoY}%, LNST +${s.bank.npatGrowthYoY}%, NIM ${s.bank.nim}%, CASA ${s.bank.casa}%, NPL ${s.bank.nplRatio}%, LLR ${s.bank.llrRatio}%, ROE ${s.bank.roe}%, P/B ${s.bank.pb}`
          : s.nonFinancial
            ? `Phi TC: DT +${s.nonFinancial.revGrowthYoY}%, LNST +${s.nonFinancial.npatGrowthYoY}%, BLG ${s.nonFinancial.grossMargin}%, ROE ${s.nonFinancial.roe}%, P/E ${s.nonFinancial.pe}, P/B ${s.nonFinancial.pb}, CFO/LNST ${s.nonFinancial.cfoToNpat}x`
            : '';
        return {
          ticker: s.ticker,
          name: s.name,
          exchange: s.exchange,
          group: s.group,
          sector: s.sector,
          price: s.price,
          changePct: s.changePct,
          avgVal20dBil: s.avgVal20dBil,
          volRatio20d: s.volRatio20d,
          aboveMa20: s.aboveMa20,
          aboveMa50: s.aboveMa50,
          rs3M: s.rs3M,
          basePattern: s.basePattern,
          pivotPrice: s.pivotPrice,
          stopLossRef: s.stopLossRef,
          distanceToStopPct: s.distanceToStopPct,
          foreignNet5dBil: s.foreignNet5dBil,
          propNet5dBil: s.propNet5dBil,
          totalScore: s.totalScore,
          macroPoints: s.macroPoints,
          sectorPoints: s.sectorPoints,
          fundamentalPoints: s.fundamentalPoints,
          technicalPoints: s.technicalPoints,
          classification: s.classification,
          riskFlags: s.riskFlags,
          fundamentalSummary,
        };
      });

      const data = await fetchProtectedJson<AiScreenerResponse>('/api/ai/screener-advisor', {
        method: 'POST',
        body: {
          strategyStyle: styleToUse,
          userPrompt: promptToUse,
          regime,
          weights: {
            weightMacro: settings.weightMacro,
            weightSector: settings.weightSector,
            weightFundamental: settings.weightFundamental,
            weightTechnical: settings.weightTechnical,
          },
          stocks: universeToSend,
        },
      });
      setAiResult(data);
      saveAiCache('screener-advisor', data);
    } catch (err) {
      setAiError(
        err instanceof Error
          ? err.message
          : 'Mất kết nối tới máy chủ phân tích AI. Vui lòng thử lại.'
      );
    } finally {
      setAiLoading(false);
    }
  };

  const buyCount = scoredStocks.filter((s) => s.classification === 'BUY_READY').length;
  const watchCount = scoredStocks.filter((s) => s.classification === 'WATCH').length;
  const riskCount = scoredStocks.filter((s) => s.classification === 'RISK_ALERT').length;
  const vn30Count = scoredStocks.filter((s) => s.group === 'VN30').length;
  const midcapCount = scoredStocks.filter((s) => s.group === 'MIDCAP' && !s.isCustom).length;
  const customCount = scoredStocks.filter((s) => s.isCustom).length;

  return (
    <div className="space-y-6">
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-100">
            Bộ lọc &amp; Ma trận Chấm điểm Hợp lưu
          </h1>
          <p className="text-sm text-slate-600 dark:text-slate-400 mt-1">
            Chấm điểm thang 100 kết hợp Market Regime ({regime}), Sức mạnh ngành, BCTC VAS và Kỹ thuật theo biên độ sàn HOSE ±7% · HNX ±10% · UPCoM ±15%.
          </p>
        </div>

        <button
          type="button"
          onClick={() => {
            setDraftWeights({
              weightMacro: settings.weightMacro,
              weightSector: settings.weightSector,
              weightFundamental: settings.weightFundamental,
              weightTechnical: settings.weightTechnical,
            });
            setShowWeights((v) => !v);
          }}
          className="px-3.5 py-2 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors inline-flex items-center gap-1.5 self-start whitespace-nowrap shrink-0"
        >
          <SlidersHorizontal className="w-3.5 h-3.5" />
          Tùy chỉnh trọng số ({settings.weightMacro}/{settings.weightSector}/{settings.weightFundamental}/{settings.weightTechnical})
        </button>
      </div>

      {/* Custom Watchlist & Proactive Pivot / Stop-Loss Tracker */}
      <CustomWatchlistPanel
        watchlist={watchlist}
        scoredStocks={scoredStocks}
        customQuotes={customQuotes}
        onUpsertWatchlist={onUpsertWatchlist}
        onRemoveWatchlist={onRemoveWatchlist}
        onSyncExtraTickers={onSyncExtraTickers}
      />

      {/* Collapsible Weight Editor */}
      {showWeights && (
        <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4">
          <div className="flex items-center justify-between">
            <div>
              <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Điều chỉnh Trọng số Ma trận Chấm điểm (Tự chuẩn hóa về thang 100)
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Tổng hiện tại: <strong className="font-mono">{totalDraftWeight}%</strong> (Khuyến nghị tổng = 100% cho phong cách đánh sóng ngành trung hạn)
              </p>
            </div>
            <button
              type="button"
              onClick={() => setShowWeights(false)}
              className="text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
              aria-label="Đóng chỉnh trọng số"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            {(
              [
                ['weightMacro', 'Trạng thái VN-Index (Vĩ mô)', 40],
                ['weightSector', 'Sức mạnh Ngành & Dòng tiền', 40],
                ['weightFundamental', 'Sức khỏe BCTC chuẩn VAS', 50],
                ['weightTechnical', 'Kỹ thuật, Nền giá & Vol', 50],
              ] as const
            ).map(([field, label, maxVal]) => (
              <label key={field} className="block space-y-1.5">
                <div className="flex justify-between text-xs">
                  <span className="text-slate-700 dark:text-slate-300">{label}</span>
                  <span className="font-mono font-semibold text-slate-900 dark:text-slate-100">
                    {draftWeights[field]}%
                  </span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={maxVal}
                  step={5}
                  value={draftWeights[field]}
                  onChange={(e) =>
                    setDraftWeights((prev) => ({ ...prev, [field]: Number(e.target.value) }))
                  }
                  className="w-full accent-emerald-600"
                />
              </label>
            ))}
          </div>

          <div className="flex items-center justify-end gap-3 pt-2 border-t border-slate-100 dark:border-slate-800">
            <button
              type="button"
              onClick={() =>
                setDraftWeights({
                  weightMacro: 15,
                  weightSector: 25,
                  weightFundamental: 30,
                  weightTechnical: 30,
                })
              }
              className="px-3 py-1.5 text-xs font-medium text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100"
            >
              Khôi phục mặc định (15/25/30/30)
            </button>
            <button
              type="button"
              onClick={handleSaveWeights}
              className="px-4 py-2 text-xs font-medium rounded-lg bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900 hover:opacity-90 transition-opacity"
            >
              Lưu trọng số
            </button>
          </div>
        </section>
      )}

      {/* AI Screener & Confluence Stock Suggestion Panel */}
      <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-start justify-between gap-4 border-b border-slate-200 dark:border-slate-800 pb-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <Brain className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
              <h2 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                AI Chấm điểm Hợp lưu &amp; Gợi ý Mã Cổ phiếu Đầu tư
              </h2>
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              AI tổng hợp trực tiếp bảng điểm định lượng (Vĩ mô {regime}, RS ngành, BCTC chuẩn VAS, dòng tiền Ngoại/Tự doanh và nền giá kỹ thuật) để đề xuất top mã theo dõi kèm vùng giá kích hoạt, cắt lỗ và điểm phản biện.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-1.5 shrink-0">
            {(
              [
                ['SECTOR_WAVE', 'Sóng ngành 1–6T'],
                ['GROWTH_VAS', 'Tăng trưởng VAS'],
                ['DEFENSIVE_VALUE', 'An toàn & Định giá'],
              ] as const
            ).map(([style, label]) => (
              <button
                key={style}
                type="button"
                onClick={() => setAiStyle(style)}
                className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors ${
                  aiStyle === style
                    ? 'bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900'
                    : 'border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        <div className="flex flex-col sm:flex-row gap-2">
          <input
            type="text"
            value={aiPrompt}
            onChange={(e) => setAiPrompt(e.target.value)}
            placeholder="Nhập tiêu chí thêm cho AI (VD: Ưu tiên Ngân hàng & Chứng khoán đang gần điểm Pivot, cắt lỗ dưới 6%)..."
            className="flex-1 px-3.5 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100"
          />
          <button
            type="button"
            disabled={aiLoading}
            onClick={() => void handleRunAiScreener()}
            className="px-4 py-2 text-xs font-semibold rounded-lg bg-emerald-700 text-white hover:bg-emerald-800 disabled:opacity-60 inline-flex items-center justify-center gap-1.5 whitespace-nowrap shrink-0"
          >
            <Sparkles className={`w-3.5 h-3.5 ${aiLoading ? 'animate-spin' : ''}`} />
            {aiLoading ? 'AI đang lọc & chấm điểm...' : 'AI Lọc & Gợi ý Mã CP'}
          </button>
        </div>

        {aiError && (
          <div className="rounded-lg border border-rose-200 dark:border-rose-900 bg-rose-50/70 dark:bg-rose-950/30 p-3 flex items-start gap-2 text-xs text-rose-800 dark:text-rose-300">
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{aiError}</span>
          </div>
        )}

        {aiLoading && (
          <div className="space-y-2.5 py-3">
            <div className="h-4 w-2/3 bg-slate-100 dark:bg-slate-800 rounded animate-pulse" />
            <div className="h-3 w-full bg-slate-100 dark:bg-slate-800 rounded animate-pulse" />
            <div className="h-3 w-4/5 bg-slate-100 dark:bg-slate-800 rounded animate-pulse" />
          </div>
        )}

        {aiResult && !aiLoading && (
          <div className="space-y-4 pt-2 border-t border-slate-100 dark:border-slate-800">
            {/* Strategy Verdict */}
            <div className="grid grid-cols-1 lg:grid-cols-4 gap-4">
              <div className="lg:col-span-3 space-y-1.5">
                <p className="text-sm font-bold text-slate-900 dark:text-slate-100">
                  {aiResult.headline}
                </p>
                <p className="text-xs leading-relaxed text-slate-600 dark:text-slate-300">
                  {aiResult.marketActionPlan}
                </p>
              </div>
              <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/40 p-3.5 flex flex-col justify-center">
                <span className="text-[11px] text-slate-500 dark:text-slate-400">
                  Tỷ trọng cổ phiếu gợi ý ({regime})
                </span>
                <span className="text-2xl font-bold font-mono tabular-nums text-emerald-700 dark:text-emerald-400 mt-0.5">
                  {Math.min(100, Math.max(0, Math.round(aiResult.suggestedEquityAllocationPct)))}% NAV
                </span>
              </div>
            </div>

            {/* Priority Sectors */}
            {aiResult.topSectors.length > 0 && (
              <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                {aiResult.topSectors.map((sec, idx) => (
                  <div
                    key={idx}
                    className="rounded-lg border border-slate-200 dark:border-slate-800 p-3 space-y-1 text-xs"
                  >
                    <div className="flex items-center gap-1.5 font-semibold text-slate-900 dark:text-slate-100">
                      <TrendingUp className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
                      <span>{sec.sector}</span>
                    </div>
                    <p className="text-slate-600 dark:text-slate-400 leading-relaxed">{sec.reason}</p>
                  </div>
                ))}
              </div>
            )}

            {/* Suggested Stocks Grid */}
            <div className="space-y-2.5">
              <div className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                Top Cổ phiếu Gợi ý Theo dõi &amp; Giải ngân Có kỷ luật ({aiResult.suggestedStocks.length} mã)
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                {aiResult.suggestedStocks.map((item, idx) => {
                  const matched = scoredStocks.find(
                    (s) => s.ticker === item.ticker.toUpperCase().trim()
                  );
                  const inWatch = matched ? watchlistSet.has(matched.ticker) : false;
                  return (
                    <div
                      key={`${item.ticker}-${idx}`}
                      className="rounded-lg border border-slate-200 dark:border-slate-800 p-4 space-y-2.5 text-xs"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <div className="flex items-center gap-2">
                            <span className="font-mono font-bold text-sm text-slate-900 dark:text-slate-100">
                              {item.ticker}
                            </span>
                            <span className="text-slate-500 dark:text-slate-400">
                              {item.sector}
                            </span>
                            {matched && (
                              <span className="font-mono tabular-nums text-slate-700 dark:text-slate-300">
                                · {formatPriceK(matched.price)}
                              </span>
                            )}
                          </div>
                          <p className="text-[11px] font-medium text-emerald-700 dark:text-emerald-400 mt-0.5">
                            {item.setupLabel}
                          </p>
                        </div>
                        <div className="text-right font-mono tabular-nums shrink-0">
                          <div className="font-bold text-slate-900 dark:text-slate-100">
                            {Math.round(item.confluenceScore)}/100
                          </div>
                          <div className="text-[10px] text-slate-500">
                            {item.priorityLevel === 'UU_TIEN_1'
                              ? 'Ưu tiên #1'
                              : item.priorityLevel === 'THEO_DOI_SAT'
                                ? 'Theo dõi sát'
                                : 'Tích lũy'}
                          </div>
                        </div>
                      </div>

                      <p className="text-slate-700 dark:text-slate-300 leading-relaxed">
                        {item.thesis}
                      </p>

                      <div className="grid grid-cols-2 gap-2 pt-2 border-t border-slate-100 dark:border-slate-800 text-[11px]">
                        <div>
                          <span className="text-slate-500 block">Vùng giá theo dõi / Pivot</span>
                          <span className="font-mono font-semibold text-slate-900 dark:text-slate-100">
                            {item.entryWatchZone}
                          </span>
                        </div>
                        <div>
                          <span className="text-slate-500 block">Ngưỡng cắt lỗ tham chiếu</span>
                          <span className="font-mono font-semibold text-rose-600 dark:text-rose-400">
                            {item.stopLossZone}
                          </span>
                        </div>
                      </div>

                      <p className="text-[11px] text-amber-800 dark:text-amber-300 leading-relaxed">
                        <span className="font-semibold">Rủi ro phản biện: </span>
                        {item.keyRisk}
                      </p>

                      {matched && (
                        <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
                          <button
                            type="button"
                            onClick={() => setSelectedTicker(matched.ticker)}
                            className="px-2.5 py-1 text-[11px] font-medium rounded border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800"
                          >
                            Xem chi tiết mã
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleToggleWatchlist(matched)}
                            className="px-2.5 py-1 text-[11px] font-medium rounded border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800"
                          >
                            {inWatch ? 'Đã lưu Watchlist' : '+ Lưu Watchlist'}
                          </button>
                          <button
                            type="button"
                            onClick={() => onQuickAddPosition(matched)}
                            className="px-2.5 py-1 text-[11px] font-medium rounded bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900 hover:opacity-90"
                          >
                            + Mở vị thế
                          </button>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Caution Stocks */}
            {aiResult.cautionStocks.length > 0 && (
              <div className="rounded-lg border border-rose-200/80 dark:border-rose-900/60 p-3.5 space-y-1.5 text-xs">
                <div className="flex items-center gap-1.5 font-semibold text-rose-700 dark:text-rose-400">
                  <ShieldAlert className="w-4 h-4" />
                  <span>Nhóm mã cần thận trọng / Loại khỏi danh sách mua đuổi</span>
                </div>
                <ul className="space-y-1 text-slate-700 dark:text-slate-300">
                  {aiResult.cautionStocks.map((c, idx) => (
                    <li key={idx}>
                      <span className="font-mono font-bold text-rose-700 dark:text-rose-400">
                        {c.ticker}
                      </span>
                      : {c.reason}
                    </li>
                  ))}
                </ul>
              </div>
            )}

            <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed">
              {aiResult.disciplineNote}
            </p>
          </div>
        )}
      </section>

      {/* Bucket Summary & Filter Bar */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-3.5 sm:p-4 space-y-4">
        <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-3">
          <div className="flex items-center gap-1 p-1 rounded-lg bg-slate-100 dark:bg-slate-800/80 overflow-x-auto max-w-full">
            <button
              type="button"
              onClick={() => setBucketFilter('ALL')}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                bucketFilter === 'ALL'
                  ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                  : 'text-slate-600 dark:text-slate-400'
              }`}
            >
              Tất cả ({scoredStocks.length})
            </button>
            <button
              type="button"
              onClick={() => setBucketFilter('BUY_READY')}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                bucketFilter === 'BUY_READY'
                  ? 'bg-white dark:bg-slate-900 text-emerald-700 dark:text-emerald-400 shadow-xs'
                  : 'text-slate-600 dark:text-slate-400'
              }`}
            >
              Đạt điểm mua ({buyCount})
            </button>
            <button
              type="button"
              onClick={() => setBucketFilter('WATCH')}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                bucketFilter === 'WATCH'
                  ? 'bg-white dark:bg-slate-900 text-amber-700 dark:text-amber-400 shadow-xs'
                  : 'text-slate-600 dark:text-slate-400'
              }`}
            >
              Theo dõi ({watchCount})
            </button>
            <button
              type="button"
              onClick={() => setBucketFilter('RISK_ALERT')}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                bucketFilter === 'RISK_ALERT'
                  ? 'bg-white dark:bg-slate-900 text-rose-700 dark:text-rose-400 shadow-xs'
                  : 'text-slate-600 dark:text-slate-400'
              }`}
            >
              Cảnh báo rủi ro ({riskCount})
            </button>
          </div>

          <div className="grid grid-cols-2 sm:flex sm:flex-wrap items-center gap-2">
            <div className="relative col-span-2 sm:col-span-1">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Tìm mã cổ phiếu..."
                className="pl-8 pr-3 py-2 sm:py-1.5 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-emerald-500/40 w-full sm:w-40"
              />
            </div>

            <select
              aria-label="Lọc theo nhóm cổ phiếu"
              value={groupFilter}
              onChange={(e) => setGroupFilter(e.target.value as 'ALL' | StockGroup | 'CUSTOM')}
              className="px-2.5 py-2 sm:py-1.5 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-800 dark:text-slate-200"
            >
              <option value="ALL">VN30 &amp; Midcap ({scoredStocks.length})</option>
              <option value="VN30">Chỉ VN30 ({vn30Count})</option>
              <option value="MIDCAP">Chỉ Midcap ({midcapCount})</option>
              {customCount > 0 && <option value="CUSTOM">Mã tự thêm ({customCount})</option>}
            </select>

            <select
              aria-label="Lọc theo sàn giao dịch"
              value={exchangeFilter}
              onChange={(e) => setExchangeFilter(e.target.value as 'ALL' | Exchange)}
              className="px-2.5 py-2 sm:py-1.5 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-800 dark:text-slate-200"
            >
              <option value="ALL">Tất cả sàn</option>
              <option value="HOSE">HOSE (±7%)</option>
              <option value="HNX">HNX (±10%)</option>
              <option value="UPCoM">UPCoM (±15%)</option>
            </select>

            <select
              aria-label="Lọc theo nhóm ngành"
              value={sectorFilter}
              onChange={(e) => setSectorFilter(e.target.value)}
              className="px-2.5 py-2 sm:py-1.5 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-800 dark:text-slate-200 col-span-2 sm:col-span-1"
            >
              <option value="ALL">Tất cả ngành</option>
              {SECTOR_RS_RANKINGS.map((sec) => (
                <option key={sec.id} value={sec.sector}>
                  {sec.sector}
                </option>
              ))}
              <option value="Cổ phiếu tự thêm">Cổ phiếu tự thêm</option>
            </select>

            <button
              type="button"
              onClick={() => {
                setShowAddTickerBar((v) => !v);
                setAddTickerMsg(null);
              }}
              className="col-span-2 sm:col-span-1 px-3 py-2 sm:py-1.5 text-xs font-semibold rounded-lg bg-[var(--vsd-accent)] text-[var(--vsd-accent-fg)] hover:opacity-90 transition-opacity inline-flex items-center justify-center gap-1.5 whitespace-nowrap shrink-0"
            >
              <Plus className="w-3.5 h-3.5" />
              Thêm mã vào Bộ lọc
            </button>
          </div>
        </div>

        {/* Collapsible Quick-Add Custom Ticker Bar */}
        {showAddTickerBar && (
          <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/80 dark:bg-slate-950/60 p-3.5 space-y-3">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div>
                <div className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                  Thêm mã cổ phiếu bất kỳ (HOSE / HNX / UPCoM) vào Bảng chấm điểm Hợp lưu
                </div>
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  Hệ thống tự tải giá khớp trực tuyến, lịch sử 120 phiên (MA20/MA50, RS3M, Pivot, Cắt lỗ) và chỉ số P/E, P/B, ROE từ VNDirect.
                </p>
              </div>
              {missingUserTickers.length > 0 && (
                <button
                  type="button"
                  disabled={importingUserTickers}
                  onClick={() => void handleImportMissingUserTickers()}
                  className="px-3 py-1.5 text-xs font-medium rounded-lg border border-emerald-300 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-800 dark:text-emerald-300 hover:bg-emerald-100 dark:hover:bg-emerald-950/70 disabled:opacity-60 inline-flex items-center gap-1.5 whitespace-nowrap self-start sm:self-auto"
                >
                  {importingUserTickers ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Plus className="w-3.5 h-3.5" />
                  )}
                  Nạp nhanh {missingUserTickers.length} mã từ Tài sản &amp; Watchlist
                </button>
              )}
            </div>

            <form
              onSubmit={(e) => void handleSubmitAddTicker(e)}
              className="grid grid-cols-1 sm:grid-cols-12 gap-2"
            >
              <input
                type="text"
                value={newTickerInput}
                onChange={(e) => setNewTickerInput(e.target.value.toUpperCase())}
                placeholder="Nhập mã CP (VD: DGC, NLG, FRT, VCI, TNG...)"
                maxLength={10}
                className="sm:col-span-5 px-3 py-2 text-xs font-mono uppercase rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-[var(--vsd-accent)]"
              />
              <select
                aria-label="Chọn nhóm ngành cho mã tự thêm"
                value={newTickerSector}
                onChange={(e) => setNewTickerSector(e.target.value)}
                className="sm:col-span-4 px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-200"
              >
                <option value="AUTO">Tự nhận diện ngành theo tên DN</option>
                {SECTOR_RS_RANKINGS.map((sec) => (
                  <option key={sec.id} value={sec.sector}>
                    {sec.sector}
                  </option>
                ))}
                <option value="Cổ phiếu tự thêm">Cổ phiếu tự thêm</option>
              </select>
              <button
                type="submit"
                disabled={addingTicker}
                className="sm:col-span-3 px-4 py-2 text-xs font-semibold rounded-lg bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900 hover:opacity-90 disabled:opacity-60 inline-flex items-center justify-center gap-1.5 whitespace-nowrap"
              >
                {addingTicker ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Plus className="w-3.5 h-3.5" />
                )}
                {addingTicker ? 'Đang tải & chấm...' : 'Thêm & Chấm điểm'}
              </button>
            </form>

            {addTickerMsg && (
              <div
                role="status"
                className={`rounded-lg border px-3 py-2 text-xs ${
                  addTickerMsg.kind === 'success'
                    ? 'border-emerald-200 dark:border-emerald-900/70 bg-emerald-50/80 dark:bg-emerald-950/30 text-emerald-800 dark:text-emerald-300'
                    : 'border-rose-200 dark:border-rose-900/70 bg-rose-50/80 dark:bg-rose-950/30 text-rose-800 dark:text-rose-300'
                }`}
              >
                {addTickerMsg.text}
              </div>
            )}
          </div>
        )}

        {/* Mobile Touch-Friendly Card List (< md) */}
        <div className="md:hidden space-y-2.5">
          {filtered.map((s) => {
            const inWatch = watchlistSet.has(s.ticker);
            const isSelected = selectedTicker === s.ticker;
            return (
              <div
                key={s.ticker}
                onClick={() => setSelectedTicker(s.ticker)}
                className={`rounded-xl border p-3.5 space-y-2.5 transition-colors cursor-pointer ${
                  isSelected
                    ? 'border-emerald-500/70 bg-emerald-50/60 dark:bg-emerald-950/25'
                    : 'border-slate-200 dark:border-slate-800 bg-slate-50/40 dark:bg-slate-950/40 active:bg-slate-100 dark:active:bg-slate-800/60'
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <span className="font-mono font-bold text-sm text-slate-900 dark:text-slate-100">
                        {s.ticker}
                      </span>
                      <span className="text-[11px] text-slate-500 dark:text-slate-400">
                        {s.exchange} · {s.group}
                      </span>
                      {s.isCustom && (
                        <span className="text-[10px] font-medium px-1.5 py-0.5 rounded bg-slate-200 dark:bg-slate-800 text-slate-700 dark:text-slate-300">
                          Tự thêm
                        </span>
                      )}
                    </div>
                    <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate mt-0.5">
                      {s.sector} · {s.basePattern}
                    </div>
                  </div>

                  <div className="text-right font-mono tabular-nums shrink-0">
                    <div className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                      {formatPriceK(s.price)}
                    </div>
                    <div
                      className={`text-[11px] font-medium ${
                        s.bandStatus === 'CEILING'
                          ? 'text-purple-600 dark:text-purple-400'
                          : s.bandStatus === 'FLOOR'
                            ? 'text-sky-600 dark:text-sky-400'
                            : s.changePct >= 0
                              ? 'text-emerald-600 dark:text-emerald-400'
                              : 'text-rose-600 dark:text-rose-400'
                      }`}
                    >
                      {formatSignedPct(s.changePct)}
                    </div>
                  </div>
                </div>

                <div className="grid grid-cols-4 gap-1.5 pt-2 border-t border-slate-200/70 dark:border-slate-800 text-[11px] font-mono tabular-nums">
                  <div>
                    <span className="font-sans text-[10px] text-slate-500 block">Tổng điểm</span>
                    <span className="font-bold text-slate-900 dark:text-slate-100">
                      {s.totalScore}/100
                    </span>
                  </div>
                  <div>
                    <span className="font-sans text-[10px] text-slate-500 block">GTGD 20p</span>
                    <span className="text-slate-700 dark:text-slate-300">{s.avgVal20dBil} tỷ</span>
                  </div>
                  <div>
                    <span className="font-sans text-[10px] text-slate-500 block">Vol/TB20</span>
                    <span
                      className={
                        s.volRatio20d >= 1.5
                          ? 'text-emerald-600 dark:text-emerald-400 font-semibold'
                          : 'text-slate-700 dark:text-slate-300'
                      }
                    >
                      {s.volRatio20d.toFixed(2)}x
                    </span>
                  </div>
                  <div>
                    <span className="font-sans text-[10px] text-slate-500 block">Cách SL</span>
                    <span className="text-slate-700 dark:text-slate-300">
                      -{s.distanceToStopPct.toFixed(1)}%
                    </span>
                  </div>
                </div>

                <div className="flex items-center justify-between gap-2 pt-1.5">
                  <span
                    className={`text-xs font-semibold ${
                      s.classification === 'BUY_READY'
                        ? 'text-emerald-600 dark:text-emerald-400'
                        : s.classification === 'RISK_ALERT'
                          ? 'text-rose-600 dark:text-rose-400'
                          : 'text-amber-600 dark:text-amber-400'
                    }`}
                  >
                    {BUCKET_LABELS[s.classification]}
                  </span>

                  <div className="flex items-center gap-1">
                    {s.isCustom && (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onRemoveCustomTicker(s.ticker);
                          if (selectedTicker === s.ticker) setSelectedTicker(null);
                        }}
                        aria-label={`Gỡ mã ${s.ticker}`}
                        className="p-2 rounded-lg text-slate-400 hover:text-rose-600 dark:hover:text-rose-400 hover:bg-slate-100 dark:hover:bg-slate-800"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        void handleToggleWatchlist(s);
                      }}
                      aria-label={inWatch ? `Gỡ ${s.ticker} khỏi Watchlist` : `Lưu ${s.ticker} vào Watchlist`}
                      className="p-2 rounded-lg text-slate-500 hover:text-emerald-600 dark:hover:text-emerald-400 hover:bg-slate-100 dark:hover:bg-slate-800"
                    >
                      {inWatch ? (
                        <BookmarkCheck className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                      ) : (
                        <Bookmark className="w-4 h-4" />
                      )}
                    </button>
                  </div>
                </div>
              </div>
            );
          })}
          {filtered.length === 0 && (
            <div className="py-8 text-center text-xs text-slate-500 dark:text-slate-400">
              Không có cổ phiếu nào khớp điều kiện lọc hiện tại. Hãy nới lỏng bộ lọc hoặc bấm &ldquo;Thêm mã vào Bộ lọc&rdquo;.
            </div>
          )}
        </div>

        {/* High-Density Screener Table (Desktop >= md) */}
        <div className="hidden md:block overflow-x-auto">
          <table className="w-full text-xs">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400">
                <th className="py-2.5 text-left font-medium">Mã / Sàn / Nhóm</th>
                <th className="py-2.5 text-left font-medium">Ngành</th>
                <th className="py-2.5 text-right font-medium">Giá / %</th>
                <th className="py-2.5 text-right font-medium">GTGD TB20</th>
                <th className="py-2.5 text-right font-medium">Vol/TB20</th>
                <th className="py-2.5 text-right font-medium">Cách SL</th>
                <th className="py-2.5 text-right font-medium">Vĩ mô</th>
                <th className="py-2.5 text-right font-medium">Ngành</th>
                <th className="py-2.5 text-right font-medium">BCTC</th>
                <th className="py-2.5 text-right font-medium">Kỹ thuật</th>
                <th className="py-2.5 text-right font-medium">Tin tức</th>
                <th className="py-2.5 text-right font-medium">Tổng điểm</th>
                <th className="py-2.5 text-left font-medium pl-3">Phân loại</th>
                <th className="py-2.5 text-right font-medium">Thao tác</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
              {filtered.map((s) => {
                const inWatch = watchlistSet.has(s.ticker);
                const isSelected = selectedTicker === s.ticker;
                return (
                  <tr
                    key={s.ticker}
                    onClick={() => setSelectedTicker(s.ticker)}
                    className={`cursor-pointer transition-colors ${
                      isSelected
                        ? 'bg-emerald-50/70 dark:bg-emerald-950/30'
                        : 'hover:bg-slate-50 dark:hover:bg-slate-800/40'
                    }`}
                  >
                    <td className="py-2.5 pr-3 whitespace-nowrap">
                      <span className="font-mono font-bold text-slate-900 dark:text-slate-100">
                        {s.ticker}
                      </span>
                      <span className="text-slate-400 mx-1">·</span>
                      <span className="text-slate-500 dark:text-slate-400">
                        {s.exchange} ±{getExchangeBandPct(s.exchange)}%
                      </span>
                      <span className="text-slate-400 mx-1">·</span>
                      <span className="text-slate-500 dark:text-slate-400">{s.group}</span>
                      {s.isCustom && (
                        <span className="ml-1.5 text-[10px] font-medium px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300">
                          Tự thêm
                        </span>
                      )}
                    </td>
                    <td className="py-2.5 pr-3 text-slate-700 dark:text-slate-300 whitespace-nowrap">
                      {s.sector}
                    </td>
                    <td className="py-2.5 text-right font-mono tabular-nums whitespace-nowrap">
                      <span className="font-medium text-slate-900 dark:text-slate-100">
                        {formatPriceK(s.price)}
                      </span>{' '}
                      <span
                        className={
                          s.bandStatus === 'CEILING'
                            ? 'text-purple-600 dark:text-purple-400 font-semibold'
                            : s.bandStatus === 'FLOOR'
                            ? 'text-sky-600 dark:text-sky-400 font-semibold'
                            : s.changePct >= 0
                            ? 'text-emerald-600 dark:text-emerald-400'
                            : 'text-rose-600 dark:text-rose-400'
                        }
                      >
                        {formatSignedPct(s.changePct)}
                        {s.bandStatus === 'CEILING' ? ' Trần' : s.bandStatus === 'FLOOR' ? ' Sàn' : ''}
                      </span>
                    </td>
                    <td className="py-2.5 text-right font-mono tabular-nums text-slate-600 dark:text-slate-400">
                      {s.avgVal20dBil} tỷ
                    </td>
                    <td
                      className={`py-2.5 text-right font-mono tabular-nums ${
                        s.volRatio20d >= 1.5
                          ? 'text-emerald-600 dark:text-emerald-400 font-semibold'
                          : 'text-slate-600 dark:text-slate-400'
                      }`}
                    >
                      {s.volRatio20d.toFixed(2)}x
                    </td>
                    <td className="py-2.5 text-right font-mono tabular-nums text-slate-600 dark:text-slate-400">
                      -{s.distanceToStopPct.toFixed(1)}%
                    </td>
                    <td className="py-2.5 text-right font-mono tabular-nums text-slate-600 dark:text-slate-400">
                      {s.macroPoints}
                    </td>
                    <td className="py-2.5 text-right font-mono tabular-nums text-slate-600 dark:text-slate-400">
                      {s.sectorPoints}
                    </td>
                    <td className="py-2.5 text-right font-mono tabular-nums text-slate-600 dark:text-slate-400">
                      {s.fundamentalPoints}
                    </td>
                    <td className="py-2.5 text-right font-mono tabular-nums text-slate-600 dark:text-slate-400">
                      {s.technicalPoints}
                    </td>
                    <td
                      className={`py-2.5 text-right font-mono tabular-nums font-semibold ${
                        s.newsPoints > 0
                          ? 'text-emerald-600 dark:text-emerald-400'
                          : s.newsPoints < 0
                            ? 'text-rose-600 dark:text-rose-400'
                            : 'text-slate-400'
                      }`}
                      title={`Tác động từ ${s.newsCount} bản tin ngành & mã ${s.ticker}`}
                    >
                      {s.newsPoints > 0 ? `+${s.newsPoints}` : s.newsPoints}
                    </td>
                    <td className="py-2.5 text-right font-mono tabular-nums font-bold text-slate-900 dark:text-slate-100">
                      {s.totalScore}
                    </td>
                    <td className="py-2.5 pl-3 whitespace-nowrap">
                      <span
                        className={`font-semibold ${
                          s.classification === 'BUY_READY'
                            ? 'text-emerald-600 dark:text-emerald-400'
                            : s.classification === 'RISK_ALERT'
                            ? 'text-rose-600 dark:text-rose-400'
                            : 'text-amber-600 dark:text-amber-400'
                        }`}
                      >
                        {BUCKET_LABELS[s.classification]}
                      </span>
                    </td>
                    <td className="py-2.5 text-right whitespace-nowrap">
                      <div className="inline-flex items-center justify-end gap-0.5">
                        {s.isCustom && (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              onRemoveCustomTicker(s.ticker);
                              if (selectedTicker === s.ticker) setSelectedTicker(null);
                            }}
                            title="Gỡ mã tự thêm khỏi Bộ lọc"
                            className="p-1.5 rounded-md text-slate-400 hover:text-rose-600 dark:hover:text-rose-400 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            void handleToggleWatchlist(s);
                          }}
                          title={inWatch ? 'Gỡ khỏi Watchlist' : 'Thêm vào Watchlist'}
                          className="p-1.5 rounded-md text-slate-500 hover:text-emerald-600 dark:hover:text-emerald-400 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
                        >
                          {inWatch ? (
                            <BookmarkCheck className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                          ) : (
                            <Bookmark className="w-4 h-4" />
                          )}
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })}
              {filtered.length === 0 && (
                <tr>
                  <td colSpan={14} className="py-8 text-center text-slate-500 dark:text-slate-400">
                    Không có cổ phiếu nào khớp điều kiện lọc hiện tại. Hãy nới lỏng bộ lọc ngành/sàn hoặc bấm &ldquo;Thêm mã vào Bộ lọc&rdquo;.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Selected Stock Deep-Dive Confluence Drawer */}
      {activeStock && (
        <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-5">
          <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4 pb-4 border-b border-slate-200 dark:border-slate-800">
            <div>
              <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                <span className="font-mono font-bold text-base text-slate-900 dark:text-slate-100">
                  {activeStock.ticker}
                </span>
                <span>·</span>
                <span>{activeStock.name}</span>
                <span>·</span>
                <span>
                  {activeStock.exchange} (±{getExchangeBandPct(activeStock.exchange)}%)
                </span>
                <span>·</span>
                <span>Tỷ lệ ký quỹ tối đa: {activeStock.marginRatio}%</span>
              </div>
              <div className="mt-1.5 flex flex-wrap items-center gap-3 text-xs">
                <span
                  className={`font-semibold ${
                    activeStock.classification === 'BUY_READY'
                      ? 'text-emerald-600 dark:text-emerald-400'
                      : activeStock.classification === 'RISK_ALERT'
                      ? 'text-rose-600 dark:text-rose-400'
                      : 'text-amber-600 dark:text-amber-400'
                  }`}
                >
                  Phân loại: {BUCKET_LABELS[activeStock.classification]} ({activeStock.totalScore}/100 điểm)
                </span>
                <span className="text-slate-400">·</span>
                <span className="text-slate-600 dark:text-slate-300">
                  Mẫu hình: {activeStock.basePattern}
                </span>
              </div>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => onQuickAddPosition(activeStock)}
                className="px-3.5 py-2 text-xs font-medium rounded-lg bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900 hover:opacity-90 transition-opacity inline-flex items-center gap-1.5 whitespace-nowrap"
              >
                <Plus className="w-3.5 h-3.5" />
                Mở vị thế trong Danh mục
              </button>
              <button
                type="button"
                onClick={() => setSelectedTicker(null)}
                className="p-2 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
                aria-label="Đóng chi tiết mã"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
            {/* 4 Pillars Breakdown */}
            <div className="space-y-3 text-xs">
              <div className="font-semibold text-slate-800 dark:text-slate-200">
                Phân rã 4 trụ cột Hợp lưu
              </div>
              {[
                { label: '1. Trạng thái VN-Index', val: activeStock.macroPoints, max: settings.weightMacro },
                { label: '2. Sức mạnh Ngành & Dòng tiền', val: activeStock.sectorPoints, max: settings.weightSector },
                { label: '3. Sức khỏe BCTC chuẩn VAS', val: activeStock.fundamentalPoints, max: settings.weightFundamental },
                { label: '4. Kỹ thuật, Nền giá & Vol', val: activeStock.technicalPoints, max: settings.weightTechnical },
              ].map((p) => (
                <div key={p.label} className="space-y-1 font-mono tabular-nums">
                  <div className="flex justify-between">
                    <span className="font-sans text-slate-600 dark:text-slate-400">{p.label}</span>
                    <span className="font-semibold text-slate-900 dark:text-slate-100">
                      {p.val} / {p.max}
                    </span>
                  </div>
                  <div className="h-1.5 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                    <div
                      className="h-full bg-emerald-600 rounded-full"
                      style={{ width: `${p.max > 0 ? Math.min(100, (p.val / p.max) * 100) : 0}%` }}
                    />
                  </div>
                </div>
              ))}
            </div>

            {/* Technical & Smart Money Snapshot */}
            <div className="space-y-2 text-xs font-mono tabular-nums">
              <div className="font-sans font-semibold text-slate-800 dark:text-slate-200 mb-2">
                Thông số Kỹ thuật &amp; Dòng tiền
              </div>
              <div className="flex justify-between py-1 border-b border-slate-100 dark:border-slate-800">
                <span className="font-sans text-slate-500">Vùng Pivot / Cắt lỗ</span>
                <span className="text-slate-900 dark:text-slate-100">
                  {formatPriceK(activeStock.pivotPrice)} /{' '}
                  <span className="text-rose-600 dark:text-rose-400">
                    {formatPriceK(activeStock.stopLossRef)}
                  </span>
                </span>
              </div>
              <div className="flex justify-between py-1 border-b border-slate-100 dark:border-slate-800">
                <span className="font-sans text-slate-500">Xu hướng MA20 / MA50</span>
                <span className="text-slate-900 dark:text-slate-100">
                  {activeStock.aboveMa20 ? 'Trên MA20' : 'Dưới MA20'} ·{' '}
                  {activeStock.aboveMa50 ? 'Trên MA50' : 'Dưới MA50'}
                </span>
              </div>
              <div className="flex justify-between py-1 border-b border-slate-100 dark:border-slate-800">
                <span className="font-sans text-slate-500">Khối ngoại / Tự doanh (5p)</span>
                <span>
                  <span
                    className={
                      activeStock.foreignNet5dBil >= 0
                        ? 'text-emerald-600 dark:text-emerald-400'
                        : 'text-rose-600 dark:text-rose-400'
                    }
                  >
                    {activeStock.foreignNet5dBil >= 0 ? '+' : ''}
                    {activeStock.foreignNet5dBil} tỷ
                  </span>{' '}
                  /{' '}
                  <span
                    className={
                      activeStock.propNet5dBil >= 0
                        ? 'text-emerald-600 dark:text-emerald-400'
                        : 'text-rose-600 dark:text-rose-400'
                    }
                  >
                    {activeStock.propNet5dBil >= 0 ? '+' : ''}
                    {activeStock.propNet5dBil} tỷ
                  </span>
                </span>
              </div>
              {activeStock.riskFlags.length > 0 && (
                <div className="pt-2 font-sans space-y-1 text-rose-600 dark:text-rose-400">
                  <div className="font-semibold">Cờ cảnh báo rủi ro đang kích hoạt:</div>
                  {activeStock.riskFlags.map((flag, i) => (
                    <div key={i}>– {flag}</div>
                  ))}
                </div>
              )}
            </div>

            {/* Watchlist Save Action */}
            <div className="space-y-3 text-xs">
              <div className="font-semibold text-slate-800 dark:text-slate-200">
                Ghi chú &amp; Đồng bộ Watchlist
              </div>
              <textarea
                rows={3}
                maxLength={500}
                value={watchNote}
                onChange={(e) => setWatchNote(e.target.value)}
                placeholder={`Nhập kịch bản theo dõi cho ${activeStock.ticker} (ví dụ: chờ vượt ${formatPriceK(activeStock.pivotPrice)} với Vol > 1,5x TB20)...`}
                className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 p-2.5 text-xs text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-emerald-500/40"
              />
              <button
                type="button"
                onClick={() => void handleToggleWatchlist(activeStock)}
                className="w-full px-3.5 py-2 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 hover:bg-slate-50 dark:hover:bg-slate-700 transition-colors"
              >
                {watchlistSet.has(activeStock.ticker)
                  ? `Gỡ ${activeStock.ticker} khỏi Watchlist`
                  : `Lưu ${activeStock.ticker} vào Watchlist đám mây`}
              </button>
            </div>
          </div>
        </section>
      )}
    </div>
  );
}
