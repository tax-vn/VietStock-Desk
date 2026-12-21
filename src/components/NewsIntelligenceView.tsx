import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  BookmarkCheck,
  BookmarkPlus,
  ExternalLink,
  Newspaper,
  Plus,
  RefreshCw,
  Search,
  ShieldAlert,
  Sparkles,
  TrendingDown,
  TrendingUp,
} from 'lucide-react';
import type {
  AiNewsStrategyResponse,
  AiTickerNewsBriefResponse,
  LiveNewsSnapshot,
  MarketRegime,
  NewsSentiment,
  ScoredStock,
  TickerNewsResponse,
  WatchlistItem,
} from '../types';
import { formatPriceK, formatSignedPct } from '../utils/vnMarketMath';

interface NewsIntelligenceViewProps {
  regime: MarketRegime;
  news: LiveNewsSnapshot | null;
  isLoadingNews: boolean;
  newsError: string | null;
  fetchedAtLabel: string;
  applyNewsToScoring: boolean;
  onToggleApplyNewsToScoring: (enabled: boolean) => void;
  onRefreshNews: (force?: boolean) => void;
  onRecordTickerNewsDelta: (ticker: string, delta: number, count: number) => void;
  scoredStocks: ScoredStock[];
  watchlist: WatchlistItem[];
  onSelectStockDetail: (ticker: string) => void;
  onSelectSectorFilter: (sector: string) => void;
  onUpsertWatchlist: (item: Omit<WatchlistItem, 'ownerId'>) => Promise<void>;
  onQuickAddPosition: (stock: ScoredStock) => void;
}

const SECTORS_ORDER = [
  'Ngân hàng',
  'Chứng khoán',
  'Thép & Vật liệu',
  'Bán lẻ & Tiêu dùng',
  'Xuất khẩu',
  'Đầu tư công',
  'Dầu khí & Hàng không',
  'Bất động sản',
];

function formatRelativeVi(iso: string): string {
  const ts = new Date(iso).getTime();
  if (Number.isNaN(ts)) return '';
  const diffMin = Math.max(0, Math.round((Date.now() - ts) / 60000));
  if (diffMin < 1) return 'Vừa đăng';
  if (diffMin < 60) return `${diffMin} phút trước`;
  const diffHours = Math.round(diffMin / 60);
  if (diffHours < 24) return `${diffHours} giờ trước`;
  return new Date(iso).toLocaleDateString('vi-VN', { day: '2-digit', month: '2-digit' });
}

export const NewsIntelligenceView: React.FC<NewsIntelligenceViewProps> = ({
  regime,
  news,
  isLoadingNews,
  newsError,
  fetchedAtLabel,
  applyNewsToScoring,
  onToggleApplyNewsToScoring,
  onRefreshNews,
  onRecordTickerNewsDelta,
  scoredStocks,
  watchlist,
  onSelectStockDetail,
  onSelectSectorFilter,
  onUpsertWatchlist,
  onQuickAddPosition,
}) => {
  const [selectedSector, setSelectedSector] = useState<string>('ALL');
  const [selectedSource, setSelectedSource] = useState<string>('ALL');
  const [selectedSentiment, setSelectedSentiment] = useState<'ALL' | NewsSentiment>('ALL');
  const [searchQuery, setSearchQuery] = useState<string>('');

  // Per-ticker live news lookup & AI brief state
  const [tickerInput, setTickerInput] = useState<string>('MBB');
  const [tickerNews, setTickerNews] = useState<TickerNewsResponse | null>(null);
  const [tickerLoading, setTickerLoading] = useState<boolean>(false);
  const [tickerError, setTickerError] = useState<string | null>(null);
  const [tickerAiBrief, setTickerAiBrief] = useState<AiTickerNewsBriefResponse | null>(null);
  const [tickerAiLoading, setTickerAiLoading] = useState<boolean>(false);
  const [tickerAiError, setTickerAiError] = useState<string | null>(null);

  const [aiFocusInput, setAiFocusInput] = useState<string>('');
  const [aiResult, setAiResult] = useState<AiNewsStrategyResponse | null>(null);
  const [aiLoading, setAiLoading] = useState<boolean>(false);
  const [aiError, setAiError] = useState<string | null>(null);

  const stockLookup = useMemo(
    () => Object.fromEntries(scoredStocks.map((s) => [s.ticker, s])),
    [scoredStocks]
  );

  const watchlistSet = useMemo(
    () => new Set(watchlist.map((w) => w.ticker)),
    [watchlist]
  );

  const handleFetchTickerNews = async (rawCode?: string, force = false) => {
    const code = (rawCode ?? tickerInput).toUpperCase().trim();
    if (!/^[A-Z0-9]{2,10}$/.test(code)) {
      setTickerError('Vui lòng nhập mã cổ phiếu hợp lệ (VD: MBB, HPG, SSI, FPT, VCB).');
      return;
    }
    setTickerInput(code);
    setTickerLoading(true);
    setTickerError(null);
    setTickerAiBrief(null);
    setTickerAiError(null);
    try {
      const resp = await fetch(`/api/news/ticker/${encodeURIComponent(code)}${force ? '?force=1' : ''}`, {
        cache: 'no-store',
      });
      const data = await resp.json();
      if (!resp.ok) {
        throw new Error(data.error || `Không thể tải tin tức cho mã ${code}.`);
      }
      const parsed = data as TickerNewsResponse;
      setTickerNews(parsed);
      onRecordTickerNewsDelta(parsed.ticker, parsed.scoreDelta, parsed.newsCount);
    } catch (err) {
      setTickerError(
        err instanceof Error ? err.message : `Lỗi tải tin tức cho mã ${code}.`
      );
    } finally {
      setTickerLoading(false);
    }
  };

  const handleRunTickerAiBrief = async () => {
    const code = (tickerNews?.ticker || tickerInput).toUpperCase().trim();
    if (!/^[A-Z0-9]{2,10}$/.test(code)) return;
    setTickerAiLoading(true);
    setTickerAiError(null);
    try {
      const matched = stockLookup[code];
      const resp = await fetch('/api/ai/ticker-news-brief', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ticker: code,
          regime,
          stockMetrics: matched
            ? {
                sector: matched.sector,
                price: matched.price,
                changePct: matched.changePct,
                totalScore: matched.totalScore,
                pivotPrice: matched.pivotPrice,
                stopLossRef: matched.stopLossRef,
                aboveMa20: matched.aboveMa20,
                aboveMa50: matched.aboveMa50,
                rs3M: matched.rs3M,
                riskFlags: matched.riskFlags,
              }
            : undefined,
        }),
      });
      const data = await resp.json();
      if (!resp.ok) {
        throw new Error(data.error || `Không thể chạy AI cho mã ${code}.`);
      }
      const brief = data as AiTickerNewsBriefResponse;
      setTickerAiBrief(brief);
      onRecordTickerNewsDelta(brief.ticker, brief.newsScoreDelta, tickerNews?.newsCount ?? 1);
    } catch (err) {
      setTickerAiError(
        err instanceof Error ? err.message : `Lỗi kết nối AI khi phân tích mã ${code}.`
      );
    } finally {
      setTickerAiLoading(false);
    }
  };

  const sectorCards = useMemo(() => {
    return SECTORS_ORDER.map((sector) => {
      const impact = news?.sectorImpacts?.[sector];
      const sectorStocks = scoredStocks
        .filter((s) => s.sector === sector)
        .sort((a, b) => b.totalScore - a.totalScore);
      const avgScore =
        sectorStocks.length > 0
          ? Math.round(
              sectorStocks.reduce((acc, s) => acc + s.totalScore, 0) / sectorStocks.length
            )
          : 0;
      return {
        sector,
        newsCount: impact?.newsCount ?? 0,
        positiveCount: impact?.positiveCount ?? 0,
        negativeCount: impact?.negativeCount ?? 0,
        sentimentScore: impact?.sentimentScore ?? 0,
        scoreDelta: impact?.scoreDelta ?? 0,
        signalLabel: impact?.signalLabel ?? 'Trung tính',
        topHeadlines: impact?.topHeadlines ?? [],
        avgScore,
        topStocks: sectorStocks.slice(0, 3),
      };
    }).sort((a, b) => b.scoreDelta - a.scoreDelta || b.avgScore - a.avgScore);
  }, [news, scoredStocks]);

  const filteredArticles = useMemo(() => {
    const list = news?.articles ?? [];
    const q = searchQuery.trim().toLowerCase();
    return list.filter((art) => {
      if (selectedSector !== 'ALL' && !art.sectors.includes(selectedSector)) return false;
      if (selectedSource !== 'ALL' && art.source !== selectedSource) return false;
      if (selectedSentiment !== 'ALL' && art.sentiment !== selectedSentiment) return false;
      if (q) {
        const hay = `${art.title} ${art.summary} ${art.tickers.join(' ')} ${art.sectors.join(' ')}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [news, selectedSector, selectedSource, selectedSentiment, searchQuery]);

  const activeSourcesCount = useMemo(
    () => (news?.sources ?? []).filter((s) => s.status === 'OK').length,
    [news]
  );

  const handleRunAiNewsStrategy = async () => {
    setAiLoading(true);
    setAiError(null);
    try {
      const payload = {
        regime,
        focusSector: selectedSector,
        userFocus: aiFocusInput.trim(),
        stocks: scoredStocks.map((s) => ({
          ticker: s.ticker,
          name: s.name,
          sector: s.sector,
          price: s.price,
          changePct: s.changePct,
          totalScore: s.totalScore,
          newsPoints: s.newsPoints,
          pivotPrice: s.pivotPrice,
          stopLossRef: s.stopLossRef,
          aboveMa20: s.aboveMa20,
          aboveMa50: s.aboveMa50,
          rs3M: s.rs3M,
          classification: s.classification,
          riskFlags: s.riskFlags,
        })),
      };

      const resp = await fetch('/api/ai/news-strategy', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = await resp.json();
      if (!resp.ok) {
        throw new Error(data.error || 'Không thể chạy AI phân tích tin tức lúc này.');
      }
      setAiResult(data as AiNewsStrategyResponse);
    } catch (err) {
      setAiError(
        err instanceof Error ? err.message : 'Lỗi kết nối khi phân tích tin tức bằng AI.'
      );
    } finally {
      setAiLoading(false);
    }
  };

  const marketSentiment = news?.marketSentimentScore ?? 0;

  return (
    <div className="space-y-6">
      {/* Header & Controls */}
      <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <Newspaper className="w-5 h-5 text-emerald-600 dark:text-emerald-400" />
              <h1 className="text-lg font-bold tracking-tight text-slate-900 dark:text-slate-100">
                Trung tâm Tin tức Tin cậy, Chấm điểm &amp; Gợi ý theo Nhóm Cổ phiếu
              </h1>
            </div>
            <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
              Tự động tổng hợp tin tức trực tuyến từ CafeF, Vietstock, VnEconomy và VnExpress (làm mới mỗi 5 phút), tự chấm điểm tác động lên 8 nhóm ngành &amp; từng mã cổ phiếu để cập nhật thẳng vào điểm hợp lưu.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            <label className="inline-flex items-center gap-2 px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/60 text-xs text-slate-700 dark:text-slate-200 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={applyNewsToScoring}
                onChange={(e) => onToggleApplyNewsToScoring(e.target.checked)}
                className="rounded border-slate-300 text-emerald-600 focus:ring-emerald-500"
              />
              <span>Tự động cộng/trừ điểm tin vào Bộ lọc</span>
            </label>

            <button
              type="button"
              onClick={() => onRefreshNews(true)}
              disabled={isLoadingNews}
              className="px-3.5 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 inline-flex items-center gap-1.5 disabled:opacity-60"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${isLoadingNews ? 'animate-spin' : ''}`} />
              Quét tin mới{fetchedAtLabel ? ` (${fetchedAtLabel})` : ''}
            </button>
          </div>
        </div>

        {/* Live Source & Market Sentiment Strip */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-1">
          <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/50 p-3.5">
            <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
              Nguồn tin cậy đang kết nối
            </div>
            <div className="mt-1 flex items-baseline justify-between gap-2">
              <span className="text-lg font-bold font-mono text-slate-900 dark:text-slate-100">
                {activeSourcesCount}/6 kênh
              </span>
              <span className="text-xs font-mono text-emerald-700 dark:text-emerald-400">
                {news?.totalArticles ?? 0} bài viết mới
              </span>
            </div>
            <div className="mt-1.5 text-[11px] text-slate-500 dark:text-slate-400 truncate">
              CafeF · Vietstock · VnEconomy · VnExpress
            </div>
          </div>

          <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/50 p-3.5">
            <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
              Chỉ số Tâm lý Tin tức Toàn thị trường
            </div>
            <div className="mt-1 flex items-baseline justify-between gap-2">
              <span
                className={`text-lg font-bold font-mono ${
                  marketSentiment >= 15
                    ? 'text-emerald-600 dark:text-emerald-400'
                    : marketSentiment <= -15
                      ? 'text-rose-600 dark:text-rose-400'
                      : 'text-slate-900 dark:text-slate-100'
                }`}
              >
                {marketSentiment > 0 ? `+${marketSentiment}` : marketSentiment} / 100
              </span>
              <span className="text-xs font-medium text-slate-600 dark:text-slate-300">
                {marketSentiment >= 15
                  ? 'Nghiêng tích cực'
                  : marketSentiment <= -15
                    ? 'Nhiều tin thận trọng'
                    : 'Cân bằng / Phân hóa'}
              </span>
            </div>
            <div className="mt-2 h-1.5 w-full rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
              <div
                className={`h-full transition-all ${
                  marketSentiment >= 0 ? 'bg-emerald-500' : 'bg-rose-500'
                }`}
                style={{ width: `${Math.min(100, Math.max(8, Math.round((marketSentiment + 100) / 2)))}%` }}
              />
            </div>
          </div>

          <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/50 p-3.5">
            <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
              Nhóm ngành hưởng lợi tin tức mạnh nhất
            </div>
            <div className="mt-1 flex items-baseline justify-between gap-2">
              <span className="text-sm font-bold text-slate-900 dark:text-slate-100 truncate">
                {sectorCards[0]?.sector || 'Đang tổng hợp...'}
              </span>
              <span
                className={`text-xs font-mono font-semibold ${
                  (sectorCards[0]?.scoreDelta ?? 0) > 0
                    ? 'text-emerald-600 dark:text-emerald-400'
                    : (sectorCards[0]?.scoreDelta ?? 0) < 0
                      ? 'text-rose-600 dark:text-rose-400'
                      : 'text-slate-500'
                }`}
              >
                {(sectorCards[0]?.scoreDelta ?? 0) > 0
                  ? `+${sectorCards[0].scoreDelta}đ`
                  : `${sectorCards[0]?.scoreDelta ?? 0}đ`}
              </span>
            </div>
            <div className="mt-1.5 text-[11px] text-slate-500 dark:text-slate-400">
              Regime hiện tại: <strong className="text-slate-700 dark:text-slate-200">{regime}</strong> ·{' '}
              {applyNewsToScoring ? 'Đã cộng trực tiếp vào điểm CP' : 'Đang tạm tắt cộng điểm'}
            </div>
          </div>
        </div>

        {newsError && (
          <div className="rounded-lg border border-rose-200 dark:border-rose-900/60 bg-rose-50 dark:bg-rose-950/40 px-3.5 py-2.5 text-xs text-rose-700 dark:text-rose-300 flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            <span>{newsError}</span>
          </div>
        )}
      </section>

      {/* Per-Ticker Live Trusted News Lookup & AI Deep-Dive */}
      <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <Search className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
              <h2 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                Tra cứu Tin tức Tin cậy &amp; AI Phân tích theo từng Mã Cổ phiếu
              </h2>
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Chọn nhanh mã trong rổ theo dõi hoặc nhập bất kỳ mã HOSE / HNX / UPCoM nào (VD: FPT, VCB, BID, HPG, MBB, SSI) để quét riêng tin từ CafeF, Vietstock, VnEconomy, VnExpress, Báo Đầu tư và cập nhật ngay điểm tin tức cho mã đó.
            </p>
          </div>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              void handleFetchTickerNews(tickerInput, false);
            }}
            className="flex items-center gap-2 shrink-0"
          >
            <input
              type="text"
              value={tickerInput}
              onChange={(e) => setTickerInput(e.target.value.toUpperCase())}
              placeholder="Nhập mã CP (VD: FPT)"
              maxLength={10}
              className="w-36 px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono text-xs font-semibold uppercase text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-emerald-500/40"
            />
            <button
              type="submit"
              disabled={tickerLoading}
              className="px-3.5 py-2 rounded-lg bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900 text-xs font-semibold hover:opacity-90 disabled:opacity-60 whitespace-nowrap"
            >
              {tickerLoading ? 'Đang quét...' : 'Quét tin mã CP'}
            </button>
          </form>
        </div>

        {/* Quick 1-click chips for all tracked stocks */}
        <div className="flex flex-wrap items-center gap-1.5">
          {scoredStocks.slice(0, 17).map((st) => {
            const isSelected = tickerNews?.ticker === st.ticker;
            return (
              <button
                key={st.ticker}
                type="button"
                onClick={() => void handleFetchTickerNews(st.ticker, false)}
                className={`px-2.5 py-1 rounded-lg border text-[11px] font-mono transition-colors inline-flex items-center gap-1.5 ${
                  isSelected
                    ? 'border-emerald-600 bg-emerald-600 text-white'
                    : 'border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950/60 text-slate-700 dark:text-slate-200 hover:border-slate-400 dark:hover:border-slate-500'
                }`}
              >
                <span className="font-bold">{st.ticker}</span>
                {st.newsPoints !== 0 && (
                  <span
                    className={
                      isSelected
                        ? 'text-emerald-100'
                        : st.newsPoints > 0
                          ? 'text-emerald-600 dark:text-emerald-400'
                          : 'text-rose-600 dark:text-rose-400'
                    }
                  >
                    {st.newsPoints > 0 ? `+${st.newsPoints}đ` : `${st.newsPoints}đ`}
                  </span>
                )}
              </button>
            );
          })}
        </div>

        {tickerError && (
          <div className="rounded-lg border border-rose-200 dark:border-rose-900/60 bg-rose-50 dark:bg-rose-950/40 px-3.5 py-2.5 text-xs text-rose-700 dark:text-rose-300 flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            <span>{tickerError}</span>
          </div>
        )}

        {tickerNews && (
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/50 p-4 space-y-4">
            <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
              <div className="space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-base font-bold font-mono text-slate-900 dark:text-slate-100">
                    {tickerNews.ticker}
                  </span>
                  <span className="px-2 py-0.5 rounded bg-slate-200/80 dark:bg-slate-800 text-[11px] font-mono text-slate-700 dark:text-slate-300">
                    {tickerNews.exchange}
                  </span>
                  <span className="text-xs font-medium text-slate-700 dark:text-slate-300">
                    {tickerNews.companyName}
                  </span>
                </div>
                <div className="flex flex-wrap items-center gap-3 text-xs font-mono">
                  {tickerNews.price > 0 && (
                    <span>
                      Giá:{' '}
                      <strong className="text-slate-900 dark:text-slate-100">
                        {formatPriceK(tickerNews.price)}
                      </strong>{' '}
                      <span
                        className={
                          tickerNews.changePct >= 0
                            ? 'text-emerald-600 dark:text-emerald-400'
                            : 'text-rose-600 dark:text-rose-400'
                        }
                      >
                        ({formatSignedPct(tickerNews.changePct)})
                      </span>
                    </span>
                  )}
                  <span className="text-slate-500 dark:text-slate-400">
                    {tickerNews.newsCount} tin mới (+{tickerNews.positiveCount} / -{tickerNews.negativeCount})
                  </span>
                  <span
                    className={`px-2 py-0.5 rounded font-semibold ${
                      tickerNews.scoreDelta > 0
                        ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-900/50 dark:text-emerald-300'
                        : tickerNews.scoreDelta < 0
                          ? 'bg-rose-100 text-rose-800 dark:bg-rose-900/50 dark:text-rose-300'
                          : 'bg-slate-200 text-slate-700 dark:bg-slate-800 dark:text-slate-300'
                    }`}
                  >
                    Điểm tin riêng mã: {tickerNews.scoreDelta > 0 ? `+${tickerNews.scoreDelta}đ` : `${tickerNews.scoreDelta}đ`} ({tickerNews.signalLabel})
                  </span>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => void handleRunTickerAiBrief()}
                  disabled={tickerAiLoading}
                  className="px-3.5 py-2 rounded-lg bg-emerald-700 text-white text-xs font-semibold hover:bg-emerald-800 disabled:opacity-60 inline-flex items-center gap-1.5"
                >
                  <Sparkles className={`w-3.5 h-3.5 ${tickerAiLoading ? 'animate-pulse' : ''}`} />
                  {tickerAiLoading ? 'AI đang đọc tin mã này...' : `AI Phân tích & Gợi ý ${tickerNews.ticker}`}
                </button>
                {stockLookup[tickerNews.ticker] && (
                  <button
                    type="button"
                    onClick={() => onSelectStockDetail(tickerNews.ticker)}
                    className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800"
                  >
                    Mở BCTC &amp; Kỹ thuật
                  </button>
                )}
              </div>
            </div>

            {tickerAiError && (
              <div className="rounded-lg border border-rose-200 dark:border-rose-900/60 bg-rose-50 dark:bg-rose-950/40 px-3 py-2 text-xs text-rose-700 dark:text-rose-300">
                {tickerAiError}
              </div>
            )}

            {tickerAiBrief && (
              <div className="rounded-xl border border-emerald-200 dark:border-emerald-900/50 bg-white dark:bg-slate-900 p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="text-sm font-bold text-slate-900 dark:text-slate-100">
                    Báo cáo AI Tin tức riêng mã {tickerAiBrief.ticker}
                  </div>
                  <span
                    className={`px-2.5 py-0.5 rounded text-[11px] font-semibold ${
                      tickerAiBrief.verdict === 'TICH_CUC_UU_TIEN'
                        ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-900/50 dark:text-emerald-300'
                        : tickerAiBrief.verdict === 'THAN_TRONG'
                          ? 'bg-rose-100 text-rose-800 dark:bg-rose-900/50 dark:text-rose-300'
                          : 'bg-amber-100 text-amber-800 dark:bg-amber-900/50 dark:text-amber-300'
                    }`}
                  >
                    {tickerAiBrief.verdict === 'TICH_CUC_UU_TIEN'
                      ? 'Tích cực · Ưu tiên theo dõi giải ngân'
                      : tickerAiBrief.verdict === 'THAN_TRONG'
                        ? 'Thận trọng · Tránh mua đuổi'
                        : 'Theo dõi tích lũy'}
                  </span>
                </div>

                <p className="text-xs text-slate-700 dark:text-slate-300 leading-relaxed">
                  {tickerAiBrief.headlineSummary}
                </p>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
                  <div className="rounded-lg border border-emerald-200/70 dark:border-emerald-900/40 bg-emerald-50/40 dark:bg-emerald-950/20 p-3 space-y-1">
                    <div className="font-semibold text-emerald-800 dark:text-emerald-300">
                      Động lực tin tức hỗ trợ
                    </div>
                    <ul className="list-disc pl-4 space-y-1 text-slate-700 dark:text-slate-300">
                      {tickerAiBrief.catalystDrivers.map((d, i) => (
                        <li key={i}>{d}</li>
                      ))}
                    </ul>
                  </div>
                  <div className="rounded-lg border border-rose-200/70 dark:border-rose-900/40 bg-rose-50/40 dark:bg-rose-950/20 p-3 space-y-1">
                    <div className="font-semibold text-rose-800 dark:text-rose-300">
                      Cảnh báo &amp; Rủi ro phản biện
                    </div>
                    <ul className="list-disc pl-4 space-y-1 text-slate-700 dark:text-slate-300">
                      {tickerAiBrief.riskWarnings.map((r, i) => (
                        <li key={i}>{r}</li>
                      ))}
                    </ul>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1 text-xs">
                  <div className="rounded-lg border border-slate-200 dark:border-slate-800 p-2.5">
                    <span className="text-[11px] text-slate-500 block">Vùng giá theo dõi / kích hoạt</span>
                    <span className="font-mono font-semibold text-emerald-700 dark:text-emerald-400">
                      {tickerAiBrief.watchZone}
                    </span>
                  </div>
                  <div className="rounded-lg border border-slate-200 dark:border-slate-800 p-2.5">
                    <span className="text-[11px] text-slate-500 block">Ngưỡng cắt lỗ quản trị rủi ro</span>
                    <span className="font-mono font-semibold text-rose-600 dark:text-rose-400">
                      {tickerAiBrief.stopLossZone}
                    </span>
                  </div>
                </div>

                <p className="text-xs text-slate-700 dark:text-slate-300 leading-relaxed">
                  <strong>Kế hoạch hành động:</strong> {tickerAiBrief.actionPlan}
                </p>
                <p className="text-[11px] text-amber-800 dark:text-amber-300">
                  {tickerAiBrief.disciplineNote}
                </p>
              </div>
            )}

            {/* Top Live Articles Specifically for This Ticker */}
            <div className="space-y-2">
              <div className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                Tin tức mới nhất về mã {tickerNews.ticker} từ nguồn tin cậy ({tickerNews.articles.length} bài)
              </div>
              {tickerNews.articles.length === 0 ? (
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Chưa có bản tin mới trong khung thời gian gần đây cho mã {tickerNews.ticker}.
                </p>
              ) : (
                <div className="divide-y divide-slate-200/70 dark:divide-slate-800 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
                  {tickerNews.articles.slice(0, 8).map((art) => (
                    <div key={art.id} className="p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs">
                      <div className="min-w-0 space-y-0.5">
                        {art.link ? (
                          <a
                            href={art.link}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="font-semibold text-slate-900 dark:text-slate-100 hover:text-emerald-700 dark:hover:text-emerald-400 inline-flex items-start gap-1.5"
                          >
                            <span>{art.title}</span>
                            <ExternalLink className="w-3 h-3 shrink-0 mt-0.5 opacity-60" />
                          </a>
                        ) : (
                          <div className="font-semibold text-slate-900 dark:text-slate-100">{art.title}</div>
                        )}
                        <div className="flex flex-wrap items-center gap-2 text-[11px] text-slate-500 dark:text-slate-400">
                          <span>{art.source}</span>
                          <span>·</span>
                          <span>{formatRelativeVi(art.publishedAt)}</span>
                          {art.matchedSignals.slice(0, 2).map((sig, i) => (
                            <span
                              key={i}
                              className={
                                sig.startsWith('+')
                                  ? 'text-emerald-700 dark:text-emerald-400'
                                  : 'text-rose-600 dark:text-rose-400'
                              }
                            >
                              {sig}
                            </span>
                          ))}
                        </div>
                      </div>
                      <span
                        className={`px-2 py-0.5 rounded font-mono text-[11px] font-semibold shrink-0 self-start sm:self-center ${
                          art.sentiment === 'POSITIVE'
                            ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-900/50 dark:text-emerald-300'
                            : art.sentiment === 'NEGATIVE'
                              ? 'bg-rose-100 text-rose-800 dark:bg-rose-900/50 dark:text-rose-300'
                              : 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300'
                        }`}
                      >
                        {art.sentiment === 'POSITIVE'
                          ? `+${art.sentimentScore}`
                          : art.sentiment === 'NEGATIVE'
                            ? `${art.sentimentScore}`
                            : '0'}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}
      </section>

      {/* Section 1: 8-Sector News Impact & Auto-Scoring Matrix */}
      <section className="space-y-3">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-bold text-slate-900 dark:text-slate-100">
              1. Chấm điểm Tin tức &amp; Dòng tiền theo 8 Nhóm Cổ phiếu
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Nhấn vào một nhóm ngành để lọc dòng tin và cho AI tập trung phân tích nhóm cổ phiếu đó.
            </p>
          </div>
          {selectedSector !== 'ALL' && (
            <button
              type="button"
              onClick={() => setSelectedSector('ALL')}
              className="text-xs font-medium text-emerald-700 dark:text-emerald-400 hover:underline self-start sm:self-auto"
            >
              Xem tất cả 8 nhóm ngành
            </button>
          )}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          {sectorCards.map((card) => {
            const isSelected = selectedSector === card.sector;
            return (
              <div
                key={card.sector}
                onClick={() => setSelectedSector(isSelected ? 'ALL' : card.sector)}
                role="button"
                tabIndex={0}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    setSelectedSector(isSelected ? 'ALL' : card.sector);
                  }
                }}
                className={`rounded-xl border p-4 text-left transition-all cursor-pointer space-y-2.5 ${
                  isSelected
                    ? 'border-emerald-500 bg-emerald-50/40 dark:bg-emerald-950/20 ring-1 ring-emerald-500/40'
                    : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 hover:border-slate-300 dark:hover:border-slate-700'
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="text-xs font-bold text-slate-900 dark:text-slate-100 truncate">
                      {card.sector}
                    </div>
                    <div className="text-[11px] text-slate-500 dark:text-slate-400">
                      {card.newsCount} tin · +{card.positiveCount} / -{card.negativeCount}
                    </div>
                  </div>
                  <span
                    className={`px-2 py-0.5 rounded text-[11px] font-mono font-semibold shrink-0 ${
                      card.scoreDelta > 0
                        ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-900/50 dark:text-emerald-300'
                        : card.scoreDelta < 0
                          ? 'bg-rose-100 text-rose-800 dark:bg-rose-900/50 dark:text-rose-300'
                          : 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300'
                    }`}
                  >
                    {card.scoreDelta > 0 ? `+${card.scoreDelta}đ` : `${card.scoreDelta}đ`}
                  </span>
                </div>

                <div className="flex items-center justify-between text-[11px]">
                  <span
                    className={`font-medium ${
                      card.scoreDelta >= 2
                        ? 'text-emerald-700 dark:text-emerald-400'
                        : card.scoreDelta <= -2
                          ? 'text-rose-700 dark:text-rose-400'
                          : 'text-slate-500 dark:text-slate-400'
                    }`}
                  >
                    {card.signalLabel}
                  </span>
                  <span className="font-mono text-slate-600 dark:text-slate-300">
                    TB ngành: <strong>{card.avgScore}/100</strong>
                  </span>
                </div>

                {card.topStocks.length > 0 && (
                  <div className="pt-2 border-t border-slate-100 dark:border-slate-800 flex flex-wrap gap-1.5">
                    {card.topStocks.map((st) => (
                      <button
                        key={st.ticker}
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onSelectStockDetail(st.ticker);
                        }}
                        className="px-2 py-0.5 rounded bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-[11px] font-mono text-slate-800 dark:text-slate-200 inline-flex items-center gap-1"
                        title={`Xem chi tiết ${st.ticker}`}
                      >
                        <span className="font-semibold">{st.ticker}</span>
                        <span className="text-emerald-700 dark:text-emerald-400">{st.totalScore}đ</span>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </section>

      {/* Section 2: Gemini AI News Processing & Sector-Grouped Stock Investment Suggestions */}
      <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-5">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <Sparkles className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
              <h2 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                2. AI Xử lý Tin tức &amp; Đưa ra Gợi ý Đầu tư theo Nhóm Cổ phiếu
              </h2>
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              AI đọc trực tiếp {news?.totalArticles ?? 0} bản tin mới nhất từ CafeF, Vietstock, VnEconomy, VnExpress, kết hợp điểm hợp lưu kỹ thuật – cơ bản VAS để lọc ra các nhóm cổ phiếu đáng ưu tiên nhất.
            </p>
          </div>
          <div className="text-xs text-slate-500 dark:text-slate-400">
            Phạm vi phân tích:{' '}
            <strong className="text-slate-800 dark:text-slate-200">
              {selectedSector === 'ALL' ? 'Toàn bộ 8 nhóm ngành' : `Trọng tâm ${selectedSector}`}
            </strong>
          </div>
        </div>

        <div className="flex flex-col sm:flex-row gap-2.5">
          <input
            type="text"
            value={aiFocusInput}
            onChange={(e) => setAiFocusInput(e.target.value)}
            placeholder="Yêu cầu thêm (tùy chọn), VD: Ưu tiên nhóm Ngân hàng & Chứng khoán hưởng lợi tin KRX/tín dụng, tránh mã có rủi ro trái phiếu..."
            className="flex-1 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3.5 py-2 text-xs text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-emerald-500/40"
          />
          <button
            type="button"
            onClick={() => void handleRunAiNewsStrategy()}
            disabled={aiLoading || isLoadingNews}
            className="px-4 py-2 rounded-lg bg-slate-900 text-white dark:bg-emerald-600 dark:text-white text-xs font-semibold hover:opacity-90 transition-opacity inline-flex items-center justify-center gap-2 whitespace-nowrap disabled:opacity-60"
          >
            <Sparkles className={`w-3.5 h-3.5 ${aiLoading ? 'animate-pulse' : ''}`} />
            {aiLoading ? 'AI đang đọc tin & chấm điểm...' : 'Phân tích Tin tức & Gợi ý Nhóm CP'}
          </button>
        </div>

        {aiError && (
          <div className="rounded-lg border border-rose-200 dark:border-rose-900/60 bg-rose-50 dark:bg-rose-950/40 px-3.5 py-2.5 text-xs text-rose-700 dark:text-rose-300 flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            <span>{aiError}</span>
          </div>
        )}

        {aiResult && (
          <div className="space-y-5 pt-2 border-t border-slate-200 dark:border-slate-800">
            {/* Macro News Digest & Bias */}
            <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/60 p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                  {aiResult.headline}
                </h3>
                <span
                  className={`px-2.5 py-0.5 rounded text-[11px] font-semibold ${
                    aiResult.marketBias === 'TICH_CUC'
                      ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-900/50 dark:text-emerald-300'
                      : aiResult.marketBias === 'THAN_TRONG'
                        ? 'bg-rose-100 text-rose-800 dark:bg-rose-900/50 dark:text-rose-300'
                        : 'bg-amber-100 text-amber-800 dark:bg-amber-900/50 dark:text-amber-300'
                  }`}
                >
                  {aiResult.marketBias === 'TICH_CUC'
                    ? 'Mạch tin Tích cực'
                    : aiResult.marketBias === 'THAN_TRONG'
                      ? 'Mạch tin Thận trọng'
                      : 'Mạch tin Phân hóa / Trung tính'}
                </span>
              </div>

              <p className="text-xs text-slate-700 dark:text-slate-300 leading-relaxed">
                {aiResult.macroNewsDigest}
              </p>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-3 pt-1">
                <div className="rounded-lg border border-emerald-200/70 dark:border-emerald-900/40 bg-emerald-50/50 dark:bg-emerald-950/20 p-3 space-y-1.5">
                  <div className="text-[11px] font-semibold text-emerald-800 dark:text-emerald-300 flex items-center gap-1.5">
                    <TrendingUp className="w-3.5 h-3.5" />
                    Chất xúc tác hỗ trợ chính
                  </div>
                  <ul className="list-disc pl-4 space-y-1 text-xs text-slate-700 dark:text-slate-300">
                    {aiResult.keyCatalysts.map((item, idx) => (
                      <li key={idx}>{item}</li>
                    ))}
                  </ul>
                </div>

                <div className="rounded-lg border border-rose-200/70 dark:border-rose-900/40 bg-rose-50/50 dark:bg-rose-950/20 p-3 space-y-1.5">
                  <div className="text-[11px] font-semibold text-rose-800 dark:text-rose-300 flex items-center gap-1.5">
                    <TrendingDown className="w-3.5 h-3.5" />
                    Rủi ro tin tức cần canh phòng
                  </div>
                  <ul className="list-disc pl-4 space-y-1 text-xs text-slate-700 dark:text-slate-300">
                    {aiResult.keyRisks.map((item, idx) => (
                      <li key={idx}>{item}</li>
                    ))}
                  </ul>
                </div>
              </div>
            </div>

            {/* Grouped Stock Investment Suggestions by Sector */}
            <div className="space-y-4">
              {aiResult.sectorGroups.map((group) => (
                <div
                  key={group.sector}
                  className="rounded-xl border border-slate-200 dark:border-slate-800 overflow-hidden"
                >
                  <div className="bg-slate-50 dark:bg-slate-950/70 px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <h4 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                        Nhóm {group.sector}
                      </h4>
                      <span
                        className={`px-2 py-0.5 rounded text-[11px] font-semibold ${
                          group.stance === 'UU_TIEN_GIAI_NGAN'
                            ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-900/50 dark:text-emerald-300'
                            : group.stance === 'THAN_TRONG'
                              ? 'bg-rose-100 text-rose-800 dark:bg-rose-900/50 dark:text-rose-300'
                              : 'bg-amber-100 text-amber-800 dark:bg-amber-900/50 dark:text-amber-300'
                        }`}
                      >
                        {group.stance === 'UU_TIEN_GIAI_NGAN'
                          ? 'Ưu tiên giải ngân có chọn lọc'
                          : group.stance === 'THAN_TRONG'
                            ? 'Thận trọng / Hạ tỷ trọng'
                            : 'Theo dõi tích lũy'}
                      </span>
                      <span className="text-[11px] font-mono text-slate-600 dark:text-slate-400">
                        Điểm tin: {group.newsScoreDelta > 0 ? `+${group.newsScoreDelta}đ` : `${group.newsScoreDelta}đ`}
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => onSelectSectorFilter(group.sector)}
                      className="text-xs font-medium text-emerald-700 dark:text-emerald-400 hover:underline self-start sm:self-auto"
                    >
                      Mở bộ lọc nhóm {group.sector} →
                    </button>
                  </div>

                  <div className="p-4 space-y-3.5">
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
                      <div>
                        <span className="font-semibold text-slate-700 dark:text-slate-200">
                          Động lực tin tức:{' '}
                        </span>
                        <span className="text-slate-600 dark:text-slate-300 leading-relaxed">
                          {group.newsDriver}
                        </span>
                      </div>
                      <div>
                        <span className="font-semibold text-slate-700 dark:text-slate-200">
                          Chiến lược hành động:{' '}
                        </span>
                        <span className="text-slate-600 dark:text-slate-300 leading-relaxed">
                          {group.strategyAction}
                        </span>
                      </div>
                    </div>

                    <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
                      {group.stocks.map((pick) => {
                        const liveStock = stockLookup[pick.ticker.toUpperCase()];
                        const inWatchlist = watchlistSet.has(pick.ticker.toUpperCase());
                        return (
                          <div
                            key={`${group.sector}-${pick.ticker}`}
                            className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-3.5 flex flex-col justify-between gap-3"
                          >
                            <div className="space-y-2">
                              <div className="flex items-start justify-between gap-2">
                                <div>
                                  <div className="flex items-center gap-2">
                                    <span className="text-sm font-bold font-mono text-slate-900 dark:text-slate-100">
                                      {pick.ticker}
                                    </span>
                                    <span className="px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-[10px] font-medium text-slate-700 dark:text-slate-300">
                                      {pick.role}
                                    </span>
                                  </div>
                                  {liveStock && (
                                    <div className="mt-0.5 text-[11px] font-mono text-slate-500 dark:text-slate-400">
                                      Giá: <strong className="text-slate-800 dark:text-slate-200">{formatPriceK(liveStock.price)}</strong>{' '}
                                      <span
                                        className={
                                          liveStock.changePct >= 0
                                            ? 'text-emerald-600 dark:text-emerald-400'
                                            : 'text-rose-600 dark:text-rose-400'
                                        }
                                      >
                                        ({formatSignedPct(liveStock.changePct)})
                                      </span>
                                    </div>
                                  )}
                                </div>
                                <span className="px-2 py-0.5 rounded bg-emerald-100 dark:bg-emerald-900/50 text-emerald-800 dark:text-emerald-300 text-xs font-mono font-bold">
                                  {liveStock ? liveStock.totalScore : pick.confluenceScore}đ
                                </span>
                              </div>

                              <p className="text-xs text-slate-700 dark:text-slate-300 leading-relaxed">
                                {pick.catalystReason}
                              </p>

                              <div className="space-y-1 text-[11px] pt-1 border-t border-slate-100 dark:border-slate-800">
                                <div>
                                  <span className="text-slate-500 dark:text-slate-400">Vùng theo dõi: </span>
                                  <span className="font-mono font-medium text-emerald-700 dark:text-emerald-400">
                                    {pick.watchZone}
                                  </span>
                                </div>
                                <div>
                                  <span className="text-slate-500 dark:text-slate-400">Ngưỡng cắt lỗ: </span>
                                  <span className="font-mono font-medium text-rose-600 dark:text-rose-400">
                                    {pick.stopLossZone}
                                  </span>
                                </div>
                                <div className="text-amber-700 dark:text-amber-400 flex items-start gap-1 pt-0.5">
                                  <ShieldAlert className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                                  <span>{pick.riskNote}</span>
                                </div>
                              </div>
                            </div>

                            {liveStock && (
                              <div className="flex items-center gap-1.5 pt-2 border-t border-slate-100 dark:border-slate-800">
                                <button
                                  type="button"
                                  onClick={() => onSelectStockDetail(liveStock.ticker)}
                                  className="flex-1 py-1.5 px-2 rounded border border-slate-200 dark:border-slate-700 text-[11px] font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800"
                                >
                                  Chi tiết
                                </button>
                                <button
                                  type="button"
                                  onClick={() =>
                                    void onUpsertWatchlist({
                                      id: liveStock.ticker,
                                      ticker: liveStock.ticker,
                                      bucket: liveStock.classification,
                                      pivotPrice: liveStock.pivotPrice,
                                      stopLossPrice: liveStock.stopLossRef,
                                      note: `[Tin tức AI · ${group.sector}] ${pick.role}: ${pick.catalystReason.slice(0, 120)}`,
                                    })
                                  }
                                  className={`py-1.5 px-2 rounded border text-[11px] font-medium inline-flex items-center gap-1 ${
                                    inWatchlist
                                      ? 'border-emerald-500/40 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300'
                                      : 'border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800'
                                  }`}
                                >
                                  {inWatchlist ? (
                                    <BookmarkCheck className="w-3 h-3" />
                                  ) : (
                                    <BookmarkPlus className="w-3 h-3" />
                                  )}
                                  Watch
                                </button>
                                <button
                                  type="button"
                                  onClick={() => onQuickAddPosition(liveStock)}
                                  className="py-1.5 px-2 rounded bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900 text-[11px] font-medium inline-flex items-center gap-0.5 hover:opacity-90"
                                >
                                  <Plus className="w-3 h-3" />
                                  Vị thế
                                </button>
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  </div>
                </div>
              ))}
            </div>

            <div className="rounded-lg border border-amber-200 dark:border-amber-900/50 bg-amber-50/60 dark:bg-amber-950/20 px-3.5 py-2.5 text-xs text-amber-900 dark:text-amber-200 leading-relaxed">
              <strong>Kỷ luật giao dịch theo tin tức:</strong> {aiResult.disciplineNote}
            </div>
          </div>
        )}
      </section>

      {/* Section 3: Live Scored Financial News Feed */}
      <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-4">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
          <div>
            <h2 className="text-sm font-bold text-slate-900 dark:text-slate-100">
              3. Dòng Tin tức Trực tuyến đã Xử lý &amp; Chấm điểm ({filteredArticles.length} bài)
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Tự động gắn thẻ mã cổ phiếu, phân loại nhóm ngành và chấm điểm sắc thái (-10 đến +10).
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Tìm mã CP, từ khóa..."
                className="pl-8 pr-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs text-slate-800 dark:text-slate-200 w-44 focus:outline-none focus:ring-2 focus:ring-emerald-500/30"
              />
            </div>

            <select
              value={selectedSource}
              onChange={(e) => setSelectedSource(e.target.value)}
              className="px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs text-slate-700 dark:text-slate-200"
            >
              <option value="ALL">Mọi nguồn tin cậy</option>
              <option value="CafeF">CafeF</option>
              <option value="Vietstock">Vietstock</option>
              <option value="VnEconomy">VnEconomy</option>
              <option value="VnExpress">VnExpress</option>
            </select>

            <select
              value={selectedSentiment}
              onChange={(e) => setSelectedSentiment(e.target.value as 'ALL' | NewsSentiment)}
              className="px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs text-slate-700 dark:text-slate-200"
            >
              <option value="ALL">Mọi sắc thái</option>
              <option value="POSITIVE">Tin Tích cực (+)</option>
              <option value="NEGATIVE">Tin Tiêu cực (-)</option>
              <option value="NEUTRAL">Tin Trung tính</option>
            </select>
          </div>
        </div>

        {isLoadingNews && !news ? (
          <div className="py-10 text-center text-xs text-slate-500 dark:text-slate-400">
            Đang quét và chấm điểm tin tức từ CafeF, Vietstock, VnEconomy, VnExpress...
          </div>
        ) : filteredArticles.length === 0 ? (
          <div className="py-10 text-center text-xs text-slate-500 dark:text-slate-400">
            Không có bản tin nào khớp bộ lọc hiện tại.
          </div>
        ) : (
          <div className="divide-y divide-slate-100 dark:divide-slate-800">
            {filteredArticles.slice(0, 30).map((art) => (
              <article key={art.id} className="py-3.5 flex flex-col gap-2">
                <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="px-2 py-0.5 rounded bg-slate-100 dark:bg-slate-800 font-semibold text-slate-700 dark:text-slate-200">
                      {art.source} · {art.sourceCategory}
                    </span>
                    <span className="text-slate-400">{formatRelativeVi(art.publishedAt)}</span>
                    {art.sectors.map((sec) => (
                      <button
                        key={sec}
                        type="button"
                        onClick={() => setSelectedSector(sec === 'Vĩ mô & Thị trường' ? 'ALL' : sec)}
                        className="px-2 py-0.5 rounded border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800"
                      >
                        {sec}
                      </button>
                    ))}
                  </div>

                  <span
                    className={`px-2 py-0.5 rounded font-mono font-semibold ${
                      art.sentiment === 'POSITIVE'
                        ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-900/50 dark:text-emerald-300'
                        : art.sentiment === 'NEGATIVE'
                          ? 'bg-rose-100 text-rose-800 dark:bg-rose-900/50 dark:text-rose-300'
                          : 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300'
                    }`}
                  >
                    {art.sentiment === 'POSITIVE'
                      ? `Tích cực +${art.sentimentScore}`
                      : art.sentiment === 'NEGATIVE'
                        ? `Tiêu cực ${art.sentimentScore}`
                        : 'Trung tính 0'}
                  </span>
                </div>

                <div className="flex items-start justify-between gap-3">
                  <div className="space-y-1 min-w-0">
                    {art.link ? (
                      <a
                        href={art.link}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="text-sm font-semibold text-slate-900 dark:text-slate-100 hover:text-emerald-700 dark:hover:text-emerald-400 inline-flex items-start gap-1.5 leading-snug"
                      >
                        <span>{art.title}</span>
                        <ExternalLink className="w-3.5 h-3.5 shrink-0 mt-0.5 opacity-60" />
                      </a>
                    ) : (
                      <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100 leading-snug">
                        {art.title}
                      </h3>
                    )}
                    {art.summary && (
                      <p className="text-xs text-slate-600 dark:text-slate-400 line-clamp-2 leading-relaxed">
                        {art.summary}
                      </p>
                    )}
                  </div>
                </div>

                {(art.tickers.length > 0 || art.matchedSignals.length > 0) && (
                  <div className="flex flex-wrap items-center gap-1.5">
                    {art.tickers.map((ticker) => {
                      const inUniverse = Boolean(stockLookup[ticker]);
                      return (
                        <button
                          key={ticker}
                          type="button"
                          onClick={() => inUniverse && onSelectStockDetail(ticker)}
                          className={`px-2 py-0.5 rounded font-mono text-[11px] font-semibold ${
                            inUniverse
                              ? 'bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900 hover:opacity-90'
                              : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 cursor-default'
                          }`}
                        >
                          {ticker}
                        </button>
                      );
                    })}
                    {art.matchedSignals.map((sig, idx) => (
                      <span
                        key={idx}
                        className={`text-[11px] px-1.5 py-0.5 rounded ${
                          sig.startsWith('+')
                            ? 'text-emerald-700 dark:text-emerald-400 bg-emerald-50 dark:bg-emerald-950/30'
                            : 'text-rose-700 dark:text-rose-400 bg-rose-50 dark:bg-rose-950/30'
                        }`}
                      >
                        {sig}
                      </span>
                    ))}
                  </div>
                )}
              </article>
            ))}
          </div>
        )}
      </section>
    </div>
  );
};
