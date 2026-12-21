import { useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  RefreshCw,
  ShieldAlert,
  TrendingUp,
} from 'lucide-react';
import { CORPORATE_EVENTS } from '../data/vnMarketData';
import type {
  GoldenWindow,
  MacroIndicator,
  MarketRegime,
  NavTab,
  PortfolioPosition,
  ScoredStock,
  SectorRsRecord,
  SmartMoneySession,
  UserRiskSettings,
  VnIndexSession,
  WatchlistItem,
} from '../types';
import type { PriceAlert } from '../utils/alertEngine';
import {
  calculateT25Settlement,
  formatPriceK,
  formatSignedPct,
  formatVnd,
  type PortfolioMetrics,
} from '../utils/vnMarketMath';
import { PriceAlertBanner } from './PriceAlertBanner';

interface OverviewDeskProps {
  goldenWindow: GoldenWindow;
  onChangeGoldenWindow: (w: GoldenWindow) => void;
  regime: MarketRegime;
  onChangeRegime: (r: MarketRegime) => void;
  macroIndicators: MacroIndicator[];
  vnIndexSessions: VnIndexSession[];
  smartMoneySessions: SmartMoneySession[];
  sectorRankings: SectorRsRecord[];
  latestTradingDate: string;
  distributionDays25: number;
  isLive: boolean;
  isFetching: boolean;
  fetchedAtLabel: string | null;
  onRefreshLive: () => void;
  scoredStocks: ScoredStock[];
  positions: PortfolioPosition[];
  watchlist: WatchlistItem[];
  priceAlerts: PriceAlert[];
  portfolioMetrics: PortfolioMetrics;
  settings: UserRiskSettings;
  onNavigate: (tab: NavTab) => void;
  onSelectSectorFilter: (sector: string) => void;
  onSelectStockDetail: (ticker: string) => void;
}

const REGIME_CONFIG: Record<
  MarketRegime,
  {
    label: string;
    signal: string;
    allocation: string;
    marginRule: string;
    textClass: string;
    borderAccent: string;
  }
> = {
  Uptrend: {
    label: 'Đèn xanh · Uptrend',
    signal: 'Xu hướng tăng xác nhận sau phiên FTD 27/11',
    allocation: '70% – 100% NAV',
    marginRule: 'Cho phép Margin kiểm soát (tối đa 1:0,3 trên mã dẫn dắt)',
    textClass: 'text-emerald-700 dark:text-emerald-400',
    borderAccent: 'bg-emerald-50/60 dark:bg-emerald-950/30',
  },
  Sideway: {
    label: 'Đèn vàng · Sideway / Thận trọng',
    signal: 'Thị trường đi ngang phân hóa — ưu tiên nhóm RS đứng đầu',
    allocation: '30% – 50% NAV',
    marginRule: 'Không sử dụng Margin · Hạ tỷ trọng mã dưới MA20',
    textClass: 'text-amber-700 dark:text-amber-400',
    borderAccent: 'bg-amber-50/60 dark:bg-amber-950/30',
  },
  Downtrend: {
    label: 'Đèn đỏ · Downtrend / Phòng thủ',
    signal: 'Áp lực phân phối diện rộng — ưu tiên bảo toàn vốn',
    allocation: '0% – 20% NAV',
    marginRule: 'Hạ sạch Margin · Kỷ luật cắt lỗ không bắt đáy',
    textClass: 'text-rose-700 dark:text-rose-400',
    borderAccent: 'bg-rose-50/60 dark:bg-rose-950/30',
  },
};

export function OverviewDesk({
  goldenWindow,
  onChangeGoldenWindow,
  regime,
  onChangeRegime,
  macroIndicators,
  vnIndexSessions,
  smartMoneySessions,
  sectorRankings,
  latestTradingDate,
  distributionDays25,
  isLive,
  isFetching,
  fetchedAtLabel,
  onRefreshLive,
  scoredStocks,
  positions,
  watchlist,
  priceAlerts,
  portfolioMetrics,
  settings,
  onNavigate,
  onSelectSectorFilter,
  onSelectStockDetail,
}: OverviewDeskProps) {
  const [copiedTelegram, setCopiedTelegram] = useState(false);

  const latestSession = vnIndexSessions[vnIndexSessions.length - 1];
  const prevSession = vnIndexSessions[Math.max(0, vnIndexSessions.length - 2)];
  const vn30ChangePct =
    prevSession && prevSession.vn30 > 0
      ? ((latestSession.vn30 - prevSession.vn30) / prevSession.vn30) * 100
      : 0;
  const latestFlow = smartMoneySessions[smartMoneySessions.length - 1];
  const distDaysCount = distributionDays25;
  const regimeInfo = REGIME_CONFIG[regime];

  const buyReadyStocks = scoredStocks
    .filter((s) => s.classification === 'BUY_READY')
    .sort((a, b) => b.totalScore - a.totalScore);
  const riskAlertStocks = scoredStocks
    .filter((s) => s.classification === 'RISK_ALERT')
    .sort((a, b) => a.totalScore - b.totalScore);

  const priceLookup = Object.fromEntries(scoredStocks.map((s) => [s.ticker, s.price]));
  const pendingT25 = positions
    .map((pos) => ({
      pos,
      settlement: calculateT25Settlement(pos.buyDate, latestTradingDate),
    }))
    .filter((item) => !item.settlement.isAvailableNow || item.settlement.label.includes('13h00'));

  const handleCopyTelegramBrief = async () => {
    const isPre = goldenWindow === 'PRE_MARKET';
    const lines = isPre
      ? [
          `[VIETSTOCK DESK · BẢN TIN TRƯỚC PHIÊN 08:30 · ${latestSession.date}]`,
          `• Trạng thái thị trường: ${regimeInfo.label} | Trần tỷ trọng: ${regimeInfo.allocation}`,
          `• VN-Index: ${latestSession.vnIndex.toLocaleString('vi-VN')} (${formatSignedPct(latestSession.changePct)}) | Ngày phân phối: ${distDaysCount}/5`,
          `• Vĩ mô qua đêm: USD/VND ${macroIndicators[0].value} | LSLNH ON ${macroIndicators[1].value} | OMO ${macroIndicators[2].value} | DXY ${macroIndicators[4].value}`,
          `• Danh mục & Margin: Rtt ${portfolioMetrics.rttRatio.toFixed(1)}% | Dư nợ ${formatVnd(portfolioMetrics.marginDebt)} | Cảnh báo: ${portfolioMetrics.positionAlerts.length}`,
          `• Watchlist ưu tiên: ${watchlist
            .filter((w) => w.bucket !== 'RISK_ALERT')
            .slice(0, 4)
            .map((w) => `${w.ticker} (Pivot ${formatPriceK(w.pivotPrice)})`)
            .join(', ')}`,
          `• Lưu ý: Dữ liệu định lượng khách quan — tuân thủ cắt lỗ theo kế hoạch.`,
        ]
      : [
          `[VIETSTOCK DESK · TỔNG KẾT SAU PHIÊN 15:30 · ${latestSession.date}]`,
          `• Trạng thái: ${regimeInfo.label} | VN-Index ${latestSession.vnIndex.toLocaleString('vi-VN')} (${formatSignedPct(latestSession.changePct)}) | GTGD ${(latestSession.valueBilVnd / 1000).toFixed(1)}k tỷ`,
          `• Độ rộng: ${latestSession.advancers} tăng / ${latestSession.decliners} giảm | >MA20: ${latestSession.pctAboveMa20}% | >MA50: ${latestSession.pctAboveMa50}%`,
          `• Dòng tiền: Khối ngoại ${latestFlow.foreignNetBil >= 0 ? '+' : ''}${latestFlow.foreignNetBil} tỷ | Tự doanh ${latestFlow.propNetBil >= 0 ? '+' : ''}${latestFlow.propNetBil} tỷ | Thỏa thuận ${latestFlow.putThroughBil} tỷ`,
          `• Top ngành RS 3M: ${sectorRankings.slice(0, 3)
            .map((s) => `${s.sector} (${s.rs3M})`)
            .join(' · ')}`,
          `• Nhóm Đạt điểm mua (>=75đ): ${buyReadyStocks
            .slice(0, 5)
            .map((s) => `${s.ticker} (${s.totalScore}đ)`)
            .join(', ')}`,
          `• Cảnh báo rủi ro: ${riskAlertStocks.map((s) => s.ticker).join(', ') || 'Không có'}`,
        ];

    try {
      await navigator.clipboard.writeText(lines.join('\n'));
      setCopiedTelegram(true);
      setTimeout(() => setCopiedTelegram(false), 2500);
    } catch {
      setCopiedTelegram(false);
    }
  };

  return (
    <div className="space-y-4 sm:space-y-6 min-w-0">
      {/* Workspace Toolbar: Golden-Window Switcher + Telegram Briefing Export */}
      <div className="flex flex-col xl:flex-row xl:items-end xl:justify-between gap-3.5 sm:gap-4 min-w-0">
        <div className="max-w-2xl min-w-0">
          <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-100">
            Bàn làm việc 2 Khung giờ vàng
          </h1>
          <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-400 mt-1">
            Quy trình Top-Down cho phong cách đánh sóng ngành trung hạn (1–6 tháng) trên nhóm VN30 &amp; Midcap thanh khoản cao.
          </p>
        </div>

        <div className="flex flex-col sm:flex-row sm:flex-wrap sm:items-center gap-2 sm:gap-2.5 w-full xl:w-auto min-w-0">
          <div
            role="tablist"
            aria-label="Chọn khung giờ làm việc"
            className="grid grid-cols-2 sm:inline-flex items-center p-1 rounded-lg bg-slate-200/70 dark:bg-slate-800/80 w-full sm:w-auto"
          >
            <button
              type="button"
              role="tab"
              aria-selected={goldenWindow === 'PRE_MARKET'}
              onClick={() => onChangeGoldenWindow('PRE_MARKET')}
              className={`px-2.5 sm:px-3.5 py-2 sm:py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap flex items-center justify-center gap-1.5 ${
                goldenWindow === 'PRE_MARKET'
                  ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
              }`}
            >
              <Clock className="w-3.5 h-3.5 shrink-0" />
              <span className="sm:hidden">Trước phiên (08:30)</span>
              <span className="hidden sm:inline">Trước phiên (08:30–09:00)</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={goldenWindow === 'POST_MARKET'}
              onClick={() => onChangeGoldenWindow('POST_MARKET')}
              className={`px-2.5 sm:px-3.5 py-2 sm:py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap flex items-center justify-center gap-1.5 ${
                goldenWindow === 'POST_MARKET'
                  ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
              }`}
            >
              <TrendingUp className="w-3.5 h-3.5 shrink-0" />
              <span className="sm:hidden">Sau phiên (15:00)</span>
              <span className="hidden sm:inline">Sau phiên (Sau 15:00)</span>
            </button>
          </div>

          <div className="grid grid-cols-2 sm:flex items-center gap-2 w-full sm:w-auto">
            <button
              type="button"
              onClick={onRefreshLive}
              disabled={isFetching}
              className="px-2.5 sm:px-3.5 py-2 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors whitespace-nowrap inline-flex items-center justify-center gap-1.5 disabled:opacity-60"
            >
              <RefreshCw className={`w-3.5 h-3.5 shrink-0 ${isFetching ? 'animate-spin' : ''}`} />
              <span className="truncate">{isFetching ? 'Đang tải...' : 'Cập nhật giá'}</span>
            </button>

            <button
              type="button"
              onClick={handleCopyTelegramBrief}
              className="px-2.5 sm:px-3.5 py-2 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors whitespace-nowrap inline-flex items-center justify-center gap-1.5"
            >
              {copiedTelegram ? (
                <>
                  <Check className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                  <span className="truncate">Đã sao chép</span>
                </>
              ) : (
                <>
                  <Copy className="w-3.5 h-3.5 shrink-0" />
                  <span className="sm:hidden truncate">Mẫu Telegram</span>
                  <span className="hidden sm:inline">Sao chép mẫu Telegram</span>
                </>
              )}
            </button>
          </div>
        </div>
      </div>

      {/* Focal Anchor: Market Regime Traffic Light Banner */}
      <section
        aria-label="Đèn tín hiệu trạng thái thị trường"
        className={`rounded-xl border border-slate-200 dark:border-slate-800 p-4 sm:p-5 ${regimeInfo.borderAccent}`}
      >
        <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-4 sm:gap-5 min-w-0">
          <div className="space-y-1.5 min-w-0">
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs font-medium text-slate-500 dark:text-slate-400">
              <span>Đèn tín hiệu thị trường chung</span>
              <span aria-hidden="true">·</span>
              <span>Phiên {latestTradingDate}</span>
              <span aria-hidden="true">·</span>
              <span className="font-mono tabular-nums">
                Ngày phân phối: {distDaysCount}/5 (25 phiên)
              </span>
              {isLive && fetchedAtLabel && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="text-emerald-700 dark:text-emerald-400">
                    Dữ liệu trực tuyến {fetchedAtLabel}
                  </span>
                </>
              )}
            </div>
            <div className="flex flex-wrap items-baseline gap-x-4 gap-y-1">
              <h2 className={`text-lg sm:text-xl font-bold tracking-tight ${regimeInfo.textClass}`}>
                {regimeInfo.label}
              </h2>
              <span className="text-xs sm:text-sm text-slate-700 dark:text-slate-300">
                {regimeInfo.signal}
              </span>
            </div>
            <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
              Trần tỷ trọng cổ phiếu: <strong className="text-slate-900 dark:text-slate-100">{regimeInfo.allocation}</strong>
              <span className="mx-1.5 sm:mx-2" aria-hidden="true">·</span>
              Kỷ luật Margin: <strong className="text-slate-900 dark:text-slate-100">{regimeInfo.marginRule}</strong>
            </p>
          </div>

          {/* Interactive Regime Test Switcher + Key Index Readout */}
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3.5 sm:gap-6 w-full xl:w-auto min-w-0">
            <div className="grid grid-cols-3 gap-2 sm:gap-5 font-mono tabular-nums text-left sm:text-right w-full sm:w-auto">
              <div className="min-w-0">
                <div className="text-[11px] sm:text-xs font-sans text-slate-500 dark:text-slate-400">VN-Index</div>
                <div className="text-sm sm:text-base font-bold text-slate-900 dark:text-slate-100 truncate">
                  {latestSession.vnIndex.toLocaleString('vi-VN', { minimumFractionDigits: 1 })}
                </div>
                <div
                  className={`text-[11px] sm:text-xs ${
                    latestSession.changePct >= 0
                      ? 'text-emerald-600 dark:text-emerald-400'
                      : 'text-rose-600 dark:text-rose-400'
                  }`}
                >
                  {formatSignedPct(latestSession.changePct)}
                </div>
              </div>
              <div className="min-w-0">
                <div className="text-[11px] sm:text-xs font-sans text-slate-500 dark:text-slate-400">VN30</div>
                <div className="text-sm sm:text-base font-bold text-slate-900 dark:text-slate-100 truncate">
                  {latestSession.vn30.toLocaleString('vi-VN', { minimumFractionDigits: 1 })}
                </div>
                <div
                  className={`text-[11px] sm:text-xs ${
                    vn30ChangePct >= 0
                      ? 'text-emerald-600 dark:text-emerald-400'
                      : 'text-rose-600 dark:text-rose-400'
                  }`}
                >
                  {formatSignedPct(vn30ChangePct)}
                </div>
              </div>
              <div className="min-w-0">
                <div className="text-[11px] sm:text-xs font-sans text-slate-500 dark:text-slate-400">Thanh khoản</div>
                <div className="text-sm sm:text-base font-bold text-slate-900 dark:text-slate-100 truncate">
                  {(latestSession.valueBilVnd / 1000).toFixed(1)}k tỷ
                </div>
                <div className="text-[11px] sm:text-xs text-slate-500 dark:text-slate-400 truncate">
                  {latestSession.pctAboveMa20}% &gt;MA20
                </div>
              </div>
            </div>

            <div className="flex flex-col gap-1 w-full sm:w-auto">
              <span className="text-[11px] text-slate-500 dark:text-slate-400">
                Giả lập kịch bản thị trường
              </span>
              <div className="grid grid-cols-3 sm:inline-flex items-center p-0.5 rounded-lg bg-white/80 dark:bg-slate-900/80 border border-slate-200 dark:border-slate-700 w-full sm:w-auto">
                {(['Uptrend', 'Sideway', 'Downtrend'] as MarketRegime[]).map((r) => (
                  <button
                    key={r}
                    type="button"
                    onClick={() => onChangeRegime(r)}
                    className={`px-2 sm:px-2.5 py-1.5 sm:py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap text-center ${
                      regime === r
                        ? 'bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900'
                        : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                    }`}
                  >
                    {r}
                  </button>
                ))}
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Proactive Portfolio Stop-Loss / Target & Watchlist Pivot Alerts */}
      <PriceAlertBanner
        alerts={priceAlerts}
        latestTradingDate={latestTradingDate}
        onNavigate={onNavigate}
      />

      {/* Full-width 4-Column KPI Summary Strip (2x2 on mobile) */}
      <div className="grid grid-cols-2 xl:grid-cols-4 gap-2.5 sm:gap-4 items-stretch">
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-3 sm:p-4 flex flex-col justify-between min-w-0">
          <div className="text-[11px] sm:text-xs text-slate-500 dark:text-slate-400 leading-snug">
            Sức khỏe Danh mục (NAV ròng)
          </div>
          <div className="mt-1 sm:mt-1.5 text-base sm:text-xl font-bold font-mono tabular-nums text-slate-900 dark:text-slate-100 truncate">
            {formatVnd(portfolioMetrics.netEquity)}
          </div>
          <div className="mt-1 text-[11px] sm:text-xs font-mono tabular-nums flex flex-wrap items-center gap-x-1.5 gap-y-0.5">
            <span
              className={
                portfolioMetrics.unrealizedPnl >= 0
                  ? 'text-emerald-600 dark:text-emerald-400'
                  : 'text-rose-600 dark:text-rose-400'
              }
            >
              {portfolioMetrics.unrealizedPnl >= 0 ? '+' : ''}
              {formatVnd(portfolioMetrics.unrealizedPnl)} ({formatSignedPct(portfolioMetrics.unrealizedPnlPct)})
            </span>
            <span className="text-slate-400">·</span>
            <span className="text-slate-500 dark:text-slate-400">{positions.length} mã</span>
          </div>
        </div>

        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-3 sm:p-4 flex flex-col justify-between min-w-0">
          <div className="text-[11px] sm:text-xs text-slate-500 dark:text-slate-400 leading-snug">
            An toàn Margin (Tỷ lệ Rtt)
          </div>
          <div className="mt-1 sm:mt-1.5 text-base sm:text-xl font-bold font-mono tabular-nums text-slate-900 dark:text-slate-100 truncate">
            {portfolioMetrics.rttRatio.toFixed(1)}%
          </div>
          <div className="mt-1 text-[11px] sm:text-xs flex flex-wrap items-center gap-x-1.5 gap-y-0.5">
            <span
              className={
                portfolioMetrics.marginStatus === 'SAFE'
                  ? 'text-emerald-600 dark:text-emerald-400 font-medium'
                  : portfolioMetrics.marginStatus === 'CAUTION'
                  ? 'text-amber-600 dark:text-amber-400 font-medium'
                  : 'text-rose-600 dark:text-rose-400 font-medium'
              }
            >
              {portfolioMetrics.marginStatus === 'SAFE'
                ? 'Vùng an toàn'
                : portfolioMetrics.marginStatus === 'CAUTION'
                ? 'Cần theo dõi'
                : portfolioMetrics.marginStatus === 'CALL_MARGIN'
                ? 'Cảnh báo Call Margin'
                : 'Nguy cơ Force Sell'}
            </span>
            <span className="text-slate-400">·</span>
            <span className="font-mono tabular-nums text-slate-500 dark:text-slate-400">
              Nợ {formatVnd(portfolioMetrics.marginDebt)}
            </span>
          </div>
        </div>

        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-3 sm:p-4 flex flex-col justify-between min-w-0">
          <div className="text-[11px] sm:text-xs text-slate-500 dark:text-slate-400 leading-snug">
            Dòng tiền Khối ngoại &amp; Tự doanh
          </div>
          <div
            className={`mt-1 sm:mt-1.5 text-base sm:text-xl font-bold font-mono tabular-nums truncate ${
              latestFlow.foreignNetBil + latestFlow.propNetBil >= 0
                ? 'text-emerald-600 dark:text-emerald-400'
                : 'text-rose-600 dark:text-rose-400'
            }`}
          >
            {latestFlow.foreignNetBil + latestFlow.propNetBil >= 0 ? '+' : ''}
            {latestFlow.foreignNetBil + latestFlow.propNetBil} tỷ
          </div>
          <div className="mt-1 text-[11px] sm:text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400 leading-snug">
            Ngoại {latestFlow.foreignNetBil >= 0 ? '+' : ''}{latestFlow.foreignNetBil} tỷ · Tự doanh {latestFlow.propNetBil >= 0 ? '+' : ''}{latestFlow.propNetBil} tỷ
          </div>
        </div>

        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-3 sm:p-4 flex flex-col justify-between min-w-0">
          <div className="text-[11px] sm:text-xs text-slate-500 dark:text-slate-400 leading-snug">
            Bộ lọc Hợp lưu (VN30 &amp; Midcap)
          </div>
          <div className="mt-1 sm:mt-1.5 text-base sm:text-xl font-bold font-mono tabular-nums text-slate-900 dark:text-slate-100 truncate">
            {buyReadyStocks.length} Đạt điểm mua
          </div>
          <div className="mt-1 text-[11px] sm:text-xs text-slate-500 dark:text-slate-400 font-mono tabular-nums leading-snug">
            {scoredStocks.filter((s) => s.classification === 'WATCH').length} Theo dõi ·{' '}
            <span className="text-rose-600 dark:text-rose-400">
              {riskAlertStocks.length} Rủi ro
            </span>
          </div>
        </div>
      </div>

      {/* MODE A: PRE-MARKET (08:30 - 09:00) */}
      {goldenWindow === 'PRE_MARKET' ? (
        <div className="grid grid-cols-1 xl:grid-cols-2 gap-4 sm:gap-6 items-stretch">
          {/* Left Top: Overnight Macro Pulse */}
          <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 sm:p-5 min-w-0">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 sm:gap-4 pb-3.5 sm:pb-4 border-b border-slate-200 dark:border-slate-800">
              <div className="min-w-0">
                <h3 className="text-sm sm:text-base font-semibold text-slate-900 dark:text-slate-100">
                  1. Xung lực Vĩ mô &amp; Tiền tệ trước phiên
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  Kiểm tra tỷ giá, thanh khoản liên ngân hàng và DXY/US10Y trước 09h00
                </p>
              </div>
              <button
                type="button"
                onClick={() => onNavigate('macro')}
                className="text-xs font-medium text-slate-700 dark:text-slate-300 hover:text-emerald-600 dark:hover:text-emerald-400 inline-flex items-center gap-1 whitespace-nowrap shrink-0 self-start sm:self-auto"
              >
                Chi tiết Vĩ mô <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>

            <div className="divide-y divide-slate-100 dark:divide-slate-800/80">
              {macroIndicators.map((ind) => (
                <div key={ind.id} className="py-3 flex items-start justify-between gap-4">
                  <div className="min-w-0">
                    <div className="text-sm font-medium text-slate-900 dark:text-slate-100">
                      {ind.name}
                    </div>
                    <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                      {ind.impactNote}
                    </p>
                  </div>
                  <div className="text-right shrink-0 font-mono tabular-nums">
                    <div className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                      {ind.value}
                    </div>
                    <div
                      className={`text-xs ${
                        ind.direction === 'positive'
                          ? 'text-emerald-600 dark:text-emerald-400'
                          : ind.direction === 'negative'
                          ? 'text-rose-600 dark:text-rose-400'
                          : 'text-amber-600 dark:text-amber-400'
                      }`}
                    >
                      {ind.delta}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </section>

          {/* Right Top: Portfolio Discipline, T+2.5 & Margin Check */}
          <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 sm:p-5 flex flex-col justify-between min-w-0">
            <div>
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 sm:gap-4 pb-3.5 sm:pb-4 border-b border-slate-200 dark:border-slate-800">
                <div className="min-w-0">
                  <h3 className="text-sm sm:text-base font-semibold text-slate-900 dark:text-slate-100">
                    2. Kiểm tra Kỷ luật Danh mục, Margin &amp; T+2.5
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                    Rà soát ngưỡng cắt lỗ, hàng về lúc 13h00 và tỷ trọng tối đa trước khi đặt lệnh
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => onNavigate('portfolio')}
                  className="text-xs font-medium text-slate-700 dark:text-slate-300 hover:text-emerald-600 dark:hover:text-emerald-400 inline-flex items-center gap-1 whitespace-nowrap shrink-0 self-start sm:self-auto"
                >
                  Quản trị Danh mục <ArrowRight className="w-3.5 h-3.5" />
                </button>
              </div>

              {/* Risk Alerts */}
              <div className="py-4 border-b border-slate-100 dark:border-slate-800/80 space-y-2.5">
                <div className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                  Cảnh báo vi phạm tỷ trọng &amp; cắt lỗ
                </div>
                {portfolioMetrics.positionAlerts.length === 0 ? (
                  <div className="flex items-center gap-2 text-xs text-emerald-700 dark:text-emerald-400">
                    <CheckCircle2 className="w-4 h-4 shrink-0" />
                    <span>
                      Danh mục tuân thủ giới hạn ≤{settings.maxSingleStockPct}%/mã, ≤{settings.maxSectorPct}%/ngành và không có mã vi phạm cắt lỗ.
                    </span>
                  </div>
                ) : (
                  <ul className="space-y-1.5">
                    {portfolioMetrics.positionAlerts.map((alert, idx) => (
                      <li
                        key={idx}
                        className="flex items-start gap-2 text-xs text-amber-700 dark:text-amber-400"
                      >
                        <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                        <span>{alert}</span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>

              {/* T+2.5 Pending / Arriving Today */}
              <div className="py-4 space-y-2.5">
                <div className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                  Lịch hàng về theo chu kỳ T+2.5
                </div>
                {pendingT25.length === 0 ? (
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Toàn bộ cổ phiếu trong danh mục đã về tài khoản và sẵn sàng giao dịch.
                  </p>
                ) : (
                  <div className="divide-y divide-slate-100 dark:divide-slate-800/80">
                    {pendingT25.map(({ pos, settlement }) => {
                      const mktPrice = priceLookup[pos.ticker] ?? pos.avgPrice;
                      const pnlPct = ((mktPrice - pos.avgPrice) / pos.avgPrice) * 100;
                      return (
                        <div
                          key={pos.id}
                          className="py-2 flex flex-wrap items-center justify-between gap-x-3 gap-y-1 text-xs"
                        >
                          <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                            <span className="font-mono font-semibold text-slate-900 dark:text-slate-100">
                              {pos.ticker}
                            </span>
                            <span className="text-slate-400">·</span>
                            <span className="font-mono tabular-nums text-slate-600 dark:text-slate-400">
                              {pos.shares.toLocaleString('vi-VN')} CP
                            </span>
                            <span className="text-slate-400">·</span>
                            <span className="text-slate-500 dark:text-slate-400">
                              Mua {pos.buyDate}
                            </span>
                          </div>
                          <div className="flex items-center gap-3 font-mono tabular-nums">
                            <span
                              className={
                                pnlPct >= 0
                                  ? 'text-emerald-600 dark:text-emerald-400'
                                  : 'text-rose-600 dark:text-rose-400'
                              }
                            >
                              {formatSignedPct(pnlPct)}
                            </span>
                            <span className="text-amber-700 dark:text-amber-400 font-sans font-medium">
                              {settlement.label}
                            </span>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>

            <div className="pt-3 border-t border-slate-100 dark:border-slate-800/80 flex flex-col sm:flex-row sm:items-center justify-between gap-1 text-xs text-slate-500 dark:text-slate-400 font-mono tabular-nums">
              <span>Sức mua còn lại: {formatVnd(portfolioMetrics.buyingPower)}</span>
              <span>Lãi Margin ước tính: {formatVnd(portfolioMetrics.dailyMarginInterest)}/ngày</span>
            </div>
          </section>

          {/* Left Bottom: Upcoming Corporate Events & Insider Activity */}
          <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 sm:p-5 min-w-0">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 sm:gap-4 pb-3.5 sm:pb-4 border-b border-slate-200 dark:border-slate-800">
              <div className="min-w-0">
                <h3 className="text-sm sm:text-base font-semibold text-slate-900 dark:text-slate-100">
                  3. Sự kiện GDKHQ, Cổ tức &amp; Giao dịch Nội bộ
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  Tránh bất ngờ về điều chỉnh giá kỹ thuật hoặc pha loãng cổ phiếu
                </p>
              </div>
              <button
                type="button"
                onClick={() => onNavigate('fundamental')}
                className="text-xs font-medium text-slate-700 dark:text-slate-300 hover:text-emerald-600 dark:hover:text-emerald-400 inline-flex items-center gap-1 whitespace-nowrap shrink-0 self-start sm:self-auto"
              >
                Lịch sự kiện đầy đủ <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>

            <div className="divide-y divide-slate-100 dark:divide-slate-800/80">
              {CORPORATE_EVENTS.slice(0, 5).map((ev) => (
                <div key={ev.id} className="py-3 flex items-start justify-between gap-4">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                      <span className="font-mono tabular-nums font-semibold text-slate-900 dark:text-slate-100">
                        {ev.ticker}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono tabular-nums">{ev.date}</span>
                      <span aria-hidden="true">·</span>
                      <span>{ev.type.replace('_', ' ')}</span>
                    </div>
                    <div className="text-sm font-medium text-slate-900 dark:text-slate-100 mt-0.5">
                      {ev.title}
                    </div>
                  </div>
                  <span
                    className={`text-xs font-medium shrink-0 whitespace-nowrap ${
                      ev.impact === 'Tích cực'
                        ? 'text-emerald-600 dark:text-emerald-400'
                        : ev.impact === 'Cần lưu ý'
                        ? 'text-rose-600 dark:text-rose-400'
                        : 'text-slate-500 dark:text-slate-400'
                    }`}
                  >
                    {ev.impact}
                  </span>
                </div>
              ))}
            </div>
          </section>

          {/* Right Bottom: Pre-Market Watchlist Pivot Triggers */}
          <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 sm:p-5 min-w-0">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 sm:gap-4 pb-3.5 sm:pb-4 border-b border-slate-200 dark:border-slate-800">
              <div className="min-w-0">
                <h3 className="text-sm sm:text-base font-semibold text-slate-900 dark:text-slate-100">
                  4. Kịch bản Hành động Watchlist hôm nay
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  Vùng giá chờ vượt nền (Pivot) và ngưỡng cắt lỗ đã lên kế hoạch sẵn
                </p>
              </div>
              <button
                type="button"
                onClick={() => onNavigate('screener')}
                className="text-xs font-medium text-slate-700 dark:text-slate-300 hover:text-emerald-600 dark:hover:text-emerald-400 inline-flex items-center gap-1 whitespace-nowrap shrink-0 self-start sm:self-auto"
              >
                Mở Bộ lọc <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>

            {watchlist.length === 0 ? (
              <div className="py-8 text-center text-xs text-slate-500 dark:text-slate-400">
                Chưa có cổ phiếu nào trong Watchlist. Chọn mã từ phân hệ Bộ lọc &amp; Chấm điểm để theo dõi.
              </div>
            ) : (
              <div className="divide-y divide-slate-100 dark:divide-slate-800/80">
                {watchlist.map((item) => {
                  const stock = scoredStocks.find((s) => s.ticker === item.ticker);
                  return (
                    <div
                      key={item.id}
                      onClick={() => stock && onSelectStockDetail(stock.ticker)}
                      className="py-3 px-1.5 sm:px-2 flex items-start justify-between gap-3 cursor-pointer hover:bg-slate-50 dark:hover:bg-slate-800/40 rounded-lg transition-colors"
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-2 text-xs">
                          <span className="font-mono font-bold text-sm text-slate-900 dark:text-slate-100">
                            {item.ticker}
                          </span>
                          <span className="text-slate-400">·</span>
                          <span
                            className={
                              item.bucket === 'BUY_READY'
                                ? 'text-emerald-600 dark:text-emerald-400 font-medium'
                                : item.bucket === 'RISK_ALERT'
                                ? 'text-rose-600 dark:text-rose-400 font-medium'
                                : 'text-amber-600 dark:text-amber-400 font-medium'
                            }
                          >
                            {item.bucket === 'BUY_READY'
                              ? 'Đạt điểm mua'
                              : item.bucket === 'RISK_ALERT'
                              ? 'Cảnh báo rủi ro'
                              : 'Chờ xác nhận'}
                          </span>
                          {stock && (
                            <>
                              <span className="text-slate-400">·</span>
                              <span className="font-mono tabular-nums text-slate-500 dark:text-slate-400">
                                Điểm {stock.totalScore}/100
                              </span>
                            </>
                          )}
                        </div>
                        <p className="text-xs text-slate-600 dark:text-slate-400 mt-1 line-clamp-2">
                          {item.note}
                        </p>
                      </div>
                      <div className="text-right font-mono tabular-nums text-xs shrink-0 space-y-0.5">
                        <div className="text-slate-900 dark:text-slate-100 font-medium">
                          Pivot: {formatPriceK(item.pivotPrice)}
                        </div>
                        <div className="text-rose-600 dark:text-rose-400">
                          SL: {formatPriceK(item.stopLossPrice)}
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        </div>
      ) : (
        /* MODE B: POST-MARKET (AFTER 15:00) */
        <div className="space-y-4 sm:space-y-6 min-w-0">
          <div className="grid grid-cols-1 xl:grid-cols-2 gap-4 sm:gap-6 items-stretch">
            {/* Post-Market Breadth & Distribution Days */}
            <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 sm:p-5 min-w-0">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 sm:gap-4 pb-3.5 sm:pb-4 border-b border-slate-200 dark:border-slate-800">
                <div className="min-w-0">
                  <h3 className="text-sm sm:text-base font-semibold text-slate-900 dark:text-slate-100">
                    1. Độ rộng Thị trường &amp; Nhật ký Phân phối / FTD
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                    Tổng kết cuối phiên 15h00 giúp xác định sức bền xu hướng VN-Index
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => onNavigate('macro')}
                  className="text-xs font-medium text-slate-700 dark:text-slate-300 hover:text-emerald-600 dark:hover:text-emerald-400 inline-flex items-center gap-1 whitespace-nowrap shrink-0 self-start sm:self-auto"
                >
                  Biểu đồ VN-Index <ArrowRight className="w-3.5 h-3.5" />
                </button>
              </div>

              <div className="grid grid-cols-3 gap-2 sm:gap-4 py-3.5 sm:py-4 border-b border-slate-100 dark:border-slate-800/80 font-mono tabular-nums">
                <div className="min-w-0">
                  <div className="text-[11px] sm:text-xs font-sans text-slate-500 dark:text-slate-400">Tăng / Giảm</div>
                  <div className="text-sm sm:text-base font-bold mt-0.5">
                    <span className="text-emerald-600 dark:text-emerald-400">
                      {latestSession.advancers}
                    </span>
                    <span className="text-slate-400 mx-1">/</span>
                    <span className="text-rose-600 dark:text-rose-400">
                      {latestSession.decliners}
                    </span>
                  </div>
                </div>
                <div className="min-w-0">
                  <div className="text-[11px] sm:text-xs font-sans text-slate-500 dark:text-slate-400">Mã &gt; MA20</div>
                  <div className="text-sm sm:text-base font-bold text-slate-900 dark:text-slate-100 mt-0.5">
                    {latestSession.pctAboveMa20}%
                  </div>
                </div>
                <div className="min-w-0">
                  <div className="text-[11px] sm:text-xs font-sans text-slate-500 dark:text-slate-400">Mã &gt; MA50</div>
                  <div className="text-sm sm:text-base font-bold text-slate-900 dark:text-slate-100 mt-0.5">
                    {latestSession.pctAboveMa50}%
                  </div>
                </div>
              </div>

              <div className="divide-y divide-slate-100 dark:divide-slate-800/80">
                {vnIndexSessions.filter((s) => s.eventTag).map((ev) => (
                  <div key={ev.date} className="py-3 flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs">
                        <span className="font-mono tabular-nums font-semibold text-slate-900 dark:text-slate-100">
                          {ev.date}
                        </span>
                        <span className="text-slate-400">·</span>
                        <span
                          className={`font-semibold ${
                            ev.eventTag === 'FTD'
                              ? 'text-emerald-600 dark:text-emerald-400'
                              : ev.eventTag === 'DISTRIBUTION'
                              ? 'text-rose-600 dark:text-rose-400'
                              : 'text-amber-600 dark:text-amber-400'
                          }`}
                        >
                          {ev.eventTag === 'FTD'
                            ? 'Bùng nổ theo đà (FTD)'
                            : ev.eventTag === 'DISTRIBUTION'
                            ? 'Ngày phân phối'
                            : 'Rút chân kiểm định'}
                        </span>
                      </div>
                      <p className="text-xs text-slate-600 dark:text-slate-400 mt-0.5">
                        {ev.eventNote}
                      </p>
                    </div>
                    <span className="font-mono tabular-nums text-xs text-slate-500 dark:text-slate-400 shrink-0">
                      {(ev.valueBilVnd / 1000).toFixed(1)}k tỷ
                    </span>
                  </div>
                ))}
              </div>
            </section>

            {/* Post-Market Sector RS Rotation */}
            <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 sm:p-5 min-w-0">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 sm:gap-4 pb-3.5 sm:pb-4 border-b border-slate-200 dark:border-slate-800">
                <div className="min-w-0">
                  <h3 className="text-sm sm:text-base font-semibold text-slate-900 dark:text-slate-100">
                    2. Xếp hạng Sức mạnh Ngành (RS 3 tháng)
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                    Bấm vào một nhóm ngành để lọc nhanh cổ phiếu dẫn dắt trong Bộ lọc
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => onNavigate('flow')}
                  className="text-xs font-medium text-slate-700 dark:text-slate-300 hover:text-emerald-600 dark:hover:text-emerald-400 inline-flex items-center gap-1 whitespace-nowrap shrink-0 self-start sm:self-auto"
                >
                  Dòng tiền chi tiết <ArrowRight className="w-3.5 h-3.5" />
                </button>
              </div>

              <div className="divide-y divide-slate-100 dark:divide-slate-800/80">
                {sectorRankings.slice(0, 6).map((sec) => (
                  <button
                    key={sec.id}
                    type="button"
                    onClick={() => onSelectSectorFilter(sec.sector)}
                    className="w-full py-2.5 px-1.5 sm:px-2 flex items-center justify-between gap-2.5 sm:gap-4 text-left hover:bg-slate-50 dark:hover:bg-slate-800/40 rounded-lg transition-colors"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-2 text-xs mb-1">
                        <span className="font-medium text-slate-900 dark:text-slate-100 truncate">
                          {sec.rsRank}. {sec.sector}
                        </span>
                        <span className="font-mono tabular-nums text-[11px] sm:text-xs text-slate-600 dark:text-slate-400 shrink-0">
                          RS {sec.rs3M}
                          <span className="hidden sm:inline"> · {sec.waveStage}</span>
                        </span>
                      </div>
                      <div className="h-1.5 w-full rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                        <div
                          className={`h-full rounded-full ${
                            sec.rs3M >= 80
                              ? 'bg-emerald-600'
                              : sec.rs3M >= 65
                              ? 'bg-amber-500'
                              : 'bg-rose-500'
                          }`}
                          style={{ width: `${sec.rs3M}%` }}
                        />
                      </div>
                    </div>
                    <div className="text-right font-mono tabular-nums text-[11px] sm:text-xs shrink-0 w-20 sm:w-24">
                      <div
                        className={`font-medium ${
                          sec.change1M >= 0
                            ? 'text-emerald-600 dark:text-emerald-400'
                            : 'text-rose-600 dark:text-rose-400'
                        }`}
                      >
                        {formatSignedPct(sec.change1M, 1)} (1M)
                      </div>
                      <div className="text-slate-500 dark:text-slate-400 truncate">
                        {sec.leaders.slice(0, 3).join(', ')}
                      </div>
                    </div>
                  </button>
                ))}
              </div>
            </section>
          </div>

          {/* Post-Market Screener Highlight Split: Buy Ready vs Risk Alerts */}
          <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 sm:p-5 min-w-0">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 sm:gap-4 pb-3.5 sm:pb-4 border-b border-slate-200 dark:border-slate-800">
              <div className="min-w-0">
                <h3 className="text-sm sm:text-base font-semibold text-slate-900 dark:text-slate-100">
                  3. Kết quả Lọc Hợp lưu Sau phiên (Top Điểm cao &amp; Cảnh báo Rủi ro)
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  Tổng hợp tự động theo trọng số: Vĩ mô {settings.weightMacro}% · Ngành {settings.weightSector}% · BCTC VAS {settings.weightFundamental}% · Kỹ thuật {settings.weightTechnical}%
                </p>
              </div>
              <button
                type="button"
                onClick={() => onNavigate('screener')}
                className="text-xs font-medium text-slate-700 dark:text-slate-300 hover:text-emerald-600 dark:hover:text-emerald-400 inline-flex items-center gap-1 whitespace-nowrap shrink-0 self-start sm:self-auto"
              >
                Mở Ma trận đầy đủ <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-3 gap-5 sm:gap-6 pt-4">
              <div className="lg:col-span-2 min-w-0">
                <div className="text-xs font-semibold text-emerald-700 dark:text-emerald-400 mb-2">
                  Nhóm Đạt điểm mua (Điểm ≥ 75 · Xu hướng &gt; MA20/MA50)
                </div>

                {/* Mobile Card List for Buy-Ready Stocks */}
                <div className="md:hidden space-y-2">
                  {buyReadyStocks.slice(0, 6).map((s) => (
                    <div
                      key={s.ticker}
                      onClick={() => onSelectStockDetail(s.ticker)}
                      className="rounded-lg border border-slate-200 dark:border-slate-800 p-3 cursor-pointer active:bg-slate-50 dark:active:bg-slate-800/50 transition-colors"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-1.5 min-w-0">
                          <span className="font-mono font-bold text-sm text-slate-900 dark:text-slate-100">
                            {s.ticker}
                          </span>
                          <span className="text-[11px] text-slate-400">{s.exchange}</span>
                          <span className="text-xs text-slate-500 dark:text-slate-400 truncate">
                            · {s.sector}
                          </span>
                        </div>
                        <span className="font-mono tabular-nums text-xs font-bold text-emerald-700 dark:text-emerald-400 shrink-0">
                          {s.totalScore}đ
                        </span>
                      </div>
                      <div className="mt-1.5 flex items-center justify-between gap-2 text-xs font-mono tabular-nums">
                        <div>
                          <span className="text-slate-900 dark:text-slate-100 font-medium">
                            {formatPriceK(s.price)}
                          </span>{' '}
                          <span
                            className={
                              s.bandStatus === 'CEILING'
                                ? 'text-purple-600 dark:text-purple-400 font-semibold'
                                : s.changePct >= 0
                                ? 'text-emerald-600 dark:text-emerald-400'
                                : 'text-rose-600 dark:text-rose-400'
                            }
                          >
                            {formatSignedPct(s.changePct)}
                          </span>
                        </div>
                        <span className="text-slate-500 dark:text-slate-400">
                          Vol {s.volRatio20d.toFixed(2)}x
                        </span>
                      </div>
                      <div className="mt-1 text-[11px] text-slate-500 dark:text-slate-400 truncate">
                        {s.basePattern}
                      </div>
                    </div>
                  ))}
                  {buyReadyStocks.length === 0 && (
                    <div className="py-5 px-3 text-center text-xs text-slate-500 dark:text-slate-400 rounded-lg border border-dashed border-slate-200 dark:border-slate-800">
                      Trạng thái thị trường hiện tại ({regime}) tạm khóa tín hiệu mở mua mới để bảo toàn vốn.
                    </div>
                  )}
                </div>

                {/* Desktop Table for Buy-Ready Stocks */}
                <div className="hidden md:block overflow-x-auto">
                  <table className="w-full text-xs">
                    <thead>
                      <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400">
                        <th className="py-2 text-left font-medium">Mã / Sàn</th>
                        <th className="py-2 text-left font-medium">Ngành</th>
                        <th className="py-2 text-right font-medium">Giá đóng cửa</th>
                        <th className="py-2 text-right font-medium">Vol / TB20</th>
                        <th className="py-2 text-left font-medium pl-3">Mẫu hình</th>
                        <th className="py-2 text-right font-medium">Điểm</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                      {buyReadyStocks.slice(0, 6).map((s) => (
                        <tr
                          key={s.ticker}
                          onClick={() => onSelectStockDetail(s.ticker)}
                          className="cursor-pointer hover:bg-slate-50 dark:hover:bg-slate-800/40 transition-colors"
                        >
                          <td className="py-2.5">
                            <span className="font-mono font-bold text-slate-900 dark:text-slate-100">
                              {s.ticker}
                            </span>
                            <span className="text-slate-400 ml-1.5">{s.exchange}</span>
                          </td>
                          <td className="py-2.5 text-slate-600 dark:text-slate-300">{s.sector}</td>
                          <td className="py-2.5 text-right font-mono tabular-nums">
                            <span className="text-slate-900 dark:text-slate-100 font-medium">
                              {formatPriceK(s.price)}
                            </span>{' '}
                            <span
                              className={
                                s.bandStatus === 'CEILING'
                                  ? 'text-purple-600 dark:text-purple-400 font-semibold'
                                  : s.changePct >= 0
                                  ? 'text-emerald-600 dark:text-emerald-400'
                                  : 'text-rose-600 dark:text-rose-400'
                              }
                            >
                              {formatSignedPct(s.changePct)}
                            </span>
                          </td>
                          <td className="py-2.5 text-right font-mono tabular-nums text-slate-700 dark:text-slate-300">
                            {s.volRatio20d.toFixed(2)}x
                          </td>
                          <td className="py-2.5 pl-3 text-slate-600 dark:text-slate-400">
                            {s.basePattern}
                          </td>
                          <td className="py-2.5 text-right font-mono tabular-nums font-bold text-emerald-700 dark:text-emerald-400">
                            {s.totalScore}
                          </td>
                        </tr>
                      ))}
                      {buyReadyStocks.length === 0 && (
                        <tr>
                          <td colSpan={6} className="py-6 text-center text-slate-500 dark:text-slate-400">
                            Trạng thái thị trường hiện tại ({regime}) tạm khóa tín hiệu mở mua mới để bảo toàn vốn.
                          </td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                </div>
              </div>

              <div className="border-t lg:border-t-0 lg:border-l border-slate-200 dark:border-slate-800 pt-4 lg:pt-0 lg:pl-6 min-w-0">
                <div className="text-xs font-semibold text-rose-700 dark:text-rose-400 mb-2 flex items-center gap-1.5">
                  <ShieldAlert className="w-3.5 h-3.5 shrink-0" />
                  Cảnh báo Rủi ro (Kỹ thuật / BCTC)
                </div>
                <div className="divide-y divide-slate-100 dark:divide-slate-800/80">
                  {riskAlertStocks.slice(0, 8).map((s) => (
                    <div
                      key={s.ticker}
                      onClick={() => onSelectStockDetail(s.ticker)}
                      className="py-2.5 px-1.5 sm:px-2 cursor-pointer hover:bg-slate-50 dark:hover:bg-slate-800/40 rounded-lg transition-colors"
                    >
                      <div className="flex items-center justify-between gap-2 font-mono tabular-nums text-xs">
                        <span className="font-bold text-slate-900 dark:text-slate-100 truncate">
                          {s.ticker}{' '}
                          <span className="font-sans font-normal text-slate-500">· {s.sector}</span>
                        </span>
                        <span className="text-rose-600 dark:text-rose-400 font-semibold shrink-0">
                          {formatSignedPct(s.changePct)} · {s.totalScore}đ
                        </span>
                      </div>
                      <ul className="mt-1 space-y-0.5 text-xs text-slate-600 dark:text-slate-400">
                        {s.riskFlags.slice(0, 2).map((flag, i) => (
                          <li key={i}>– {flag}</li>
                        ))}
                      </ul>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </section>
        </div>
      )}
    </div>
  );
}
