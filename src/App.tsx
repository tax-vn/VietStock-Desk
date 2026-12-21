import { Suspense, lazy, useEffect, useMemo, useState } from 'react';
import {
  Activity,
  BarChart3,
  BookOpen,
  Briefcase,
  Cloud,
  FileSpreadsheet,
  Filter,
  Layers,
  LayoutDashboard,
  LogIn,
  LogOut,
  Menu,
  Newspaper,
  PanelLeftClose,
  PanelLeftOpen,
  RefreshCw,
  ShieldCheck,
  Wallet,
  X,
} from 'lucide-react';
import { AppearanceMenu } from './components/AppearanceMenu';
import { OfflineIndicator } from './components/OfflineIndicator';
import { OverviewDesk } from './components/OverviewDesk';
import { PWAInstallButton } from './components/PWAInstallButton';
import { useAiAccess } from './hooks/useAiAccess';
import { useAppearanceSettings } from './hooks/useAppearanceSettings';
import { useCloudDesk } from './hooks/useCloudDesk';
import { useLiveMarketData } from './hooks/useLiveMarketData';
import { useLiveNews } from './hooks/useLiveNews';
import type { GoldenWindow, MarketRegime, NavTab, ScoredStock } from './types';
import { computePriceAlerts } from './utils/alertEngine';
import { computePortfolioMetrics, scoreStock } from './utils/vnMarketMath';

const MacroRegimeView = lazy(() =>
  import('./components/MacroRegimeView').then((m) => ({ default: m.MacroRegimeView }))
);
const SmartMoneySectorView = lazy(() =>
  import('./components/SmartMoneySectorView').then((m) => ({ default: m.SmartMoneySectorView }))
);
const NewsIntelligenceView = lazy(() =>
  import('./components/NewsIntelligenceView').then((m) => ({ default: m.NewsIntelligenceView }))
);
const FundamentalEventsView = lazy(() =>
  import('./components/FundamentalEventsView').then((m) => ({ default: m.FundamentalEventsView }))
);
const ScreenerConfluenceView = lazy(() =>
  import('./components/ScreenerConfluenceView').then((m) => ({ default: m.ScreenerConfluenceView }))
);
const PortfolioRiskView = lazy(() =>
  import('./components/PortfolioRiskView').then((m) => ({ default: m.PortfolioRiskView }))
);
const WealthAssetsView = lazy(() =>
  import('./components/WealthAssetsView').then((m) => ({ default: m.WealthAssetsView }))
);
const UserGuideTelegramView = lazy(() =>
  import('./components/UserGuideTelegramView').then((m) => ({ default: m.UserGuideTelegramView }))
);
const AiAccessAdminView = lazy(() =>
  import('./components/AiAccessAdminView').then((m) => ({ default: m.AiAccessAdminView }))
);
const SystemBlueprintView = lazy(() =>
  import('./components/SystemBlueprintView').then((m) => ({ default: m.SystemBlueprintView }))
);

function TabLoadingFallback() {
  return (
    <div className="space-y-4 animate-pulse" aria-label="Đang tải phân hệ">
      <div className="h-8 w-64 rounded-lg bg-slate-200 dark:bg-slate-800" />
      <div className="h-40 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800" />
      <div className="h-64 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800" />
    </div>
  );
}

const NAV_ITEMS: { id: NavTab; label: string; breadcrumb: string; icon: typeof LayoutDashboard }[] = [
  { id: 'overview', label: 'Tổng quan 2 Khung giờ', breadcrumb: 'Tổng quan 2 Khung giờ', icon: LayoutDashboard },
  { id: 'macro', label: 'Vĩ mô & Thị trường', breadcrumb: 'Phân hệ 1 · Vĩ mô & Market Regime', icon: Activity },
  { id: 'flow', label: 'Dòng tiền & Sóng ngành', breadcrumb: 'Phân hệ 2 · Dòng tiền & Sóng ngành', icon: BarChart3 },
  { id: 'news', label: 'Tin tức & Gợi ý CP', breadcrumb: 'Tin tức Tin cậy · Chấm điểm & Gợi ý theo Nhóm & Mã CP', icon: Newspaper },
  { id: 'fundamental', label: 'Cơ bản VAS & Sự kiện', breadcrumb: 'Phân hệ 3 · Cơ bản VAS & Sự kiện', icon: FileSpreadsheet },
  { id: 'screener', label: 'Bộ lọc & Chấm điểm', breadcrumb: 'Phân hệ 4 · Lọc & Chấm điểm Hợp lưu', icon: Filter },
  { id: 'portfolio', label: 'Danh mục, Margin & Log', breadcrumb: 'Phân hệ 5 · Danh mục, Margin & Nhật ký', icon: Briefcase },
  { id: 'wealth', label: 'Tổng Tài sản & AI', breadcrumb: 'Quản lý Tổng Tài sản (VPS/SSI/ZaloPay/TCBS/Vàng) & Phản biện AI', icon: Wallet },
  { id: 'guide', label: 'Hướng dẫn & Telegram', breadcrumb: 'Hướng dẫn sử dụng & Kết nối Telegram Bot', icon: BookOpen },
  { id: 'ai-access', label: 'Quyền & Hạn mức AI', breadcrumb: 'Quản trị Quyền & Hạn mức sử dụng AI', icon: ShieldCheck },
  { id: 'blueprint', label: 'Kiến trúc & Nguồn dữ liệu', breadcrumb: 'Kiến trúc Hệ thống & Lộ trình 3 Giai đoạn', icon: Layers },
];

export default function App() {
  const desk = useCloudDesk();
  const aiAccess = useAiAccess(desk.user, desk.authReady);

  const [activeTab, setActiveTab] = useState<NavTab>('overview');
  const [goldenWindow, setGoldenWindow] = useState<GoldenWindow>('POST_MARKET');
  const [regime, setRegime] = useState<MarketRegime>('Uptrend');
  const liveMarket = useLiveMarketData(setRegime);
  const liveNews = useLiveNews();
  const [applyNewsToScoring, setApplyNewsToScoring] = useState<boolean>(true);
  const [customTickerNewsDeltas, setCustomTickerNewsDeltas] = useState<
    Record<string, { delta: number; count: number }>
  >({});

  const { appearance, cloudSynced, updateAppearance, resetAppearance } = useAppearanceSettings(
    desk.user?.uid ?? null
  );
  const [appearanceOpen, setAppearanceOpen] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const [screenerSector, setScreenerSector] = useState<string>('ALL');
  const [focusedTicker, setFocusedTicker] = useState<string | null>(null);
  const [prefillPositionStock, setPrefillPositionStock] = useState<ScoredStock | null>(null);

  useEffect(() => {
    if (!desk.syncNotice) return;
    const t = setTimeout(() => desk.clearNotice(), 4500);
    return () => clearTimeout(t);
  }, [desk.syncNotice, desk.clearNotice]);

  const handleRecordTickerNewsDelta = (ticker: string, delta: number, count: number) => {
    setCustomTickerNewsDeltas((prev) => ({
      ...prev,
      [ticker.toUpperCase()]: { delta, count },
    }));
  };

  const scoredStocks = useMemo(
    () =>
      liveMarket.stockUniverse.map((s) => {
        if (!applyNewsToScoring) {
          return scoreStock(s, regime, desk.settings);
        }
        const sectorImpact = liveNews.news?.sectorImpacts?.[s.sector];
        const tickerImpact = liveNews.news?.tickerImpacts?.[s.ticker];
        const customImpact = customTickerNewsDeltas[s.ticker];
        const sectorDelta = sectorImpact?.scoreDelta ?? 0;
        const directDelta = customImpact?.delta ?? tickerImpact?.scoreDelta ?? 0;
        const combinedDelta = Math.max(-8, Math.min(8, sectorDelta + directDelta));
        const totalNewsCount =
          (customImpact?.count ?? tickerImpact?.newsCount ?? 0) +
          (sectorImpact?.newsCount ?? 0);
        return scoreStock(s, regime, desk.settings, {
          delta: combinedDelta,
          count: totalNewsCount,
        });
      }),
    [
      liveMarket.stockUniverse,
      regime,
      desk.settings,
      applyNewsToScoring,
      liveNews.news,
      customTickerNewsDeltas,
    ]
  );

  // Auto-sync live quotes for any custom Watchlist / Portfolio ticker outside the default 17 VN30/Midcap stocks
  const extraTickersKey = useMemo(() => {
    const builtIn = new Set(liveMarket.stockUniverse.map((s) => s.ticker));
    const extras = new Set<string>();
    for (const w of desk.watchlist) {
      if (!builtIn.has(w.ticker)) extras.add(w.ticker);
    }
    for (const p of desk.positions) {
      if (!builtIn.has(p.ticker)) extras.add(p.ticker);
    }
    return Array.from(extras).sort().join(',');
  }, [liveMarket.stockUniverse, desk.watchlist, desk.positions]);

  useEffect(() => {
    if (!extraTickersKey) return;
    void liveMarket.syncExtraTickers(extraTickersKey.split(','));
  }, [extraTickersKey, liveMarket.syncExtraTickers]);

  const priceLookup = useMemo(
    () => ({
      ...liveMarket.customPrices,
      ...Object.fromEntries(scoredStocks.map((s) => [s.ticker, s.price])),
    }),
    [scoredStocks, liveMarket.customPrices]
  );

  const priceAlerts = useMemo(
    () => computePriceAlerts(desk.positions, desk.watchlist, priceLookup),
    [desk.positions, desk.watchlist, priceLookup]
  );

  const portfolioMetrics = useMemo(
    () => computePortfolioMetrics(desk.positions, priceLookup, desk.settings),
    [desk.positions, priceLookup, desk.settings]
  );

  const handleSelectSectorFilter = (sector: string) => {
    setScreenerSector(sector);
    setFocusedTicker(null);
    setActiveTab('screener');
  };

  const handleSelectStockDetail = (ticker: string) => {
    setScreenerSector('ALL');
    setFocusedTicker(ticker);
    setActiveTab('screener');
  };

  const handleQuickAddPosition = (stock: ScoredStock) => {
    setPrefillPositionStock(stock);
    setActiveTab('portfolio');
  };

  const currentNav = NAV_ITEMS.find((n) => n.id === activeTab) ?? NAV_ITEMS[0];

  return (
    <div className="min-h-screen flex bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100">
      {/* Mobile Sidebar Backdrop */}
      {mobileMenuOpen && (
        <div
          className="fixed inset-0 z-40 bg-slate-950/50 lg:hidden"
          onClick={() => setMobileMenuOpen(false)}
        />
      )}

      {/* Left Sidebar Navigation (256px expanded / 68px collapsed on desktop) */}
      <aside
        className={`fixed lg:sticky top-0 left-0 z-50 h-screen shrink-0 bg-white dark:bg-slate-900 border-r border-slate-200 dark:border-slate-800 flex flex-col justify-between transition-all duration-200 ${
          appearance.sidebarCollapsed ? 'w-64 lg:w-[68px]' : 'w-64'
        } ${mobileMenuOpen ? 'translate-x-0' : '-translate-x-full lg:translate-x-0'}`}
      >
        <div>
          <div
            className={`h-14 flex items-center border-b border-slate-200 dark:border-slate-800 ${
              appearance.sidebarCollapsed ? 'px-5 lg:px-0 lg:justify-center justify-between' : 'px-5 justify-between'
            }`}
          >
            <button
              type="button"
              onClick={() => {
                setActiveTab('overview');
                setMobileMenuOpen(false);
              }}
              title="VietStock Desk"
              className="text-base font-bold tracking-tight text-slate-900 dark:text-slate-100 whitespace-nowrap"
            >
              {appearance.sidebarCollapsed ? (
                <>
                  <span className="lg:hidden">VietStock Desk</span>
                  <span className="hidden lg:inline">VS</span>
                </>
              ) : (
                'VietStock Desk'
              )}
            </button>
            <button
              type="button"
              onClick={() => setMobileMenuOpen(false)}
              className="lg:hidden p-1.5 text-slate-500 hover:text-slate-900 dark:hover:text-slate-100"
              aria-label="Đóng thanh điều hướng"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <nav className="p-3 space-y-1" aria-label="Điều hướng phân hệ">
            {NAV_ITEMS.map((item) => {
              const Icon = item.icon;
              const isActive = activeTab === item.id;
              const displayLabel =
                item.id === 'ai-access'
                  ? aiAccess.isPrimaryAdmin
                    ? aiAccess.pendingCount > 0
                      ? `Quản trị AI (${aiAccess.pendingCount})`
                      : 'Quản trị AI'
                    : item.label
                  : item.label;
              return (
                <button
                  key={item.id}
                  type="button"
                  title={appearance.sidebarCollapsed ? displayLabel : undefined}
                  onClick={() => {
                    setActiveTab(item.id);
                    setMobileMenuOpen(false);
                  }}
                  className={`w-full rounded-lg text-xs font-medium flex items-center transition-colors whitespace-nowrap ${
                    appearance.sidebarCollapsed
                      ? 'px-3 py-2.5 gap-2.5 lg:px-0 lg:justify-center'
                      : 'px-3 py-2.5 gap-2.5'
                  } ${
                    isActive
                      ? 'bg-[var(--vsd-accent)] text-[var(--vsd-accent-fg)]'
                      : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 hover:text-slate-900 dark:hover:text-slate-100'
                  }`}
                >
                  <Icon className="w-4 h-4 shrink-0" />
                  <span className={`truncate ${appearance.sidebarCollapsed ? 'lg:hidden' : ''}`}>
                    {displayLabel}
                  </span>
                </button>
              );
            })}
          </nav>
        </div>

        {/* Sidebar Live Feed & Cloud Sync Summary */}
        <div className="p-4 border-t border-slate-200 dark:border-slate-800 space-y-3 text-xs">
          {appearance.sidebarCollapsed ? (
            <div className="hidden lg:flex flex-col items-center gap-2">
              <button
                type="button"
                onClick={() => void liveMarket.refreshLive(true)}
                disabled={liveMarket.isFetching}
                title="Làm mới dữ liệu trực tuyến"
                aria-label="Làm mới dữ liệu trực tuyến"
                className="p-2 rounded-lg text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 hover:text-slate-900 dark:hover:text-slate-100 disabled:opacity-50"
              >
                <RefreshCw className={`w-4 h-4 ${liveMarket.isFetching ? 'animate-spin' : ''}`} />
              </button>
              <button
                type="button"
                onClick={() => updateAppearance({ sidebarCollapsed: false })}
                title="Mở rộng thanh điều hướng"
                aria-label="Mở rộng thanh điều hướng"
                className="p-2 rounded-lg text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 hover:text-slate-900 dark:hover:text-slate-100"
              >
                <PanelLeftOpen className="w-4 h-4" />
              </button>
            </div>
          ) : null}

          <div className={`space-y-3 ${appearance.sidebarCollapsed ? 'lg:hidden' : ''}`}>
            <div className="space-y-1.5 pb-3 border-b border-slate-200 dark:border-slate-800">
              <div className="flex items-center justify-between gap-2">
                <span className="font-medium text-slate-800 dark:text-slate-200">
                  {liveMarket.isLive ? 'Nguồn giá trực tuyến' : 'Nguồn dữ liệu phiên'}
                </span>
                <button
                  type="button"
                  onClick={() => void liveMarket.refreshLive(true)}
                  disabled={liveMarket.isFetching}
                  className="text-[11px] font-medium text-emerald-700 dark:text-emerald-400 hover:underline inline-flex items-center gap-1 disabled:opacity-60"
                >
                  <RefreshCw className={`w-3 h-3 ${liveMarket.isFetching ? 'animate-spin' : ''}`} />
                  Làm mới
                </button>
              </div>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed">
                {liveMarket.isLive
                  ? `Đã cập nhật ${liveMarket.liveTickerCount} mã VN30/Midcap, VN-Index, USD/VND & DXY lúc ${liveMarket.fetchedAtLabel} (tự động mỗi 3 phút).`
                  : liveMarket.error || 'Đang tải dữ liệu thị trường từ VNDirect & ExchangeRate API...'}
              </p>
            </div>

            <div className="flex items-start justify-between gap-2">
              <div className="space-y-1 min-w-0">
                <div className="flex items-center gap-2 text-slate-700 dark:text-slate-300 font-medium">
                  <Cloud className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
                  <span className="truncate">
                    {desk.user ? 'Đã đồng bộ đám mây' : 'Chế độ xem thử cục bộ'}
                  </span>
                </div>
                <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed truncate">
                  {desk.user
                    ? desk.user.email || desk.user.displayName || 'Tài khoản Google đã xác thực'
                    : 'Đăng nhập Google để đồng bộ danh mục, Margin, Nhật ký lệnh và Watchlist riêng tư.'}
                </p>
              </div>
              <button
                type="button"
                onClick={() => updateAppearance({ sidebarCollapsed: true })}
                title="Thu gọn thanh điều hướng"
                aria-label="Thu gọn thanh điều hướng"
                className="hidden lg:inline-flex p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 shrink-0"
              >
                <PanelLeftClose className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        </div>
      </aside>

      {/* Main Content Area */}
      <div className="flex-1 min-w-0 flex flex-col">
        {/* Top Header Bar (Breadcrumb + Account/Theme Action) */}
        <header className="sticky top-0 z-30 h-14 bg-white/95 dark:bg-slate-900/95 backdrop-blur border-b border-slate-200 dark:border-slate-800 px-4 lg:px-8 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              className="lg:hidden p-2 -ml-2 text-slate-600 dark:text-slate-300 hover:text-slate-900"
              aria-label="Mở menu điều hướng"
            >
              <Menu className="w-5 h-5" />
            </button>
            <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400 truncate">
              <span className="hidden sm:inline font-medium text-slate-800 dark:text-slate-200">
                VietStock Desk
              </span>
              <span className="hidden sm:inline" aria-hidden="true">
                /
              </span>
              <span className="truncate">{currentNav.breadcrumb}</span>
            </div>
          </div>

          <div className="flex items-center gap-2 sm:gap-2.5 shrink-0">
            <PWAInstallButton />
            <AppearanceMenu
              appearance={appearance}
              cloudSynced={cloudSynced}
              onUpdate={updateAppearance}
              onReset={resetAppearance}
              open={appearanceOpen}
              onOpenChange={setAppearanceOpen}
            />

            {desk.user ? (
              <button
                type="button"
                onClick={() => void desk.logout()}
                className="px-3.5 py-2 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
              >
                <LogOut className="w-3.5 h-3.5" />
                Đăng xuất
              </button>
            ) : (
              <button
                type="button"
                onClick={() => void desk.login()}
                className="px-3.5 py-2 text-xs font-medium rounded-lg bg-[var(--vsd-accent)] text-[var(--vsd-accent-fg)] hover:opacity-90 transition-opacity inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
              >
                <LogIn className="w-3.5 h-3.5" />
                Đăng nhập Google
              </button>
            )}
          </div>
        </header>

        {/* Subtle Sync Notification Toast */}
        {desk.syncNotice && (
          <div className="px-4 lg:px-8 pt-4">
            <div
              className={`${
                appearance.wideLayout ? 'max-w-none' : 'max-w-7xl'
              } mx-auto rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-4 py-2.5 flex items-center justify-between gap-3 text-xs text-slate-700 dark:text-slate-200`}
            >
              <span>{desk.syncNotice}</span>
              <button
                type="button"
                onClick={desk.clearNotice}
                className="text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
                aria-label="Đóng thông báo"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        )}

        {/* Active Module Viewport */}
        <main className="flex-1 px-4 lg:px-8 py-6">
          <div className={`${appearance.wideLayout ? 'max-w-none' : 'max-w-7xl'} mx-auto`}>
            {activeTab === 'overview' && (
              <OverviewDesk
                goldenWindow={goldenWindow}
                onChangeGoldenWindow={setGoldenWindow}
                regime={regime}
                onChangeRegime={setRegime}
                macroIndicators={liveMarket.macroIndicators}
                vnIndexSessions={liveMarket.vnIndexSessions}
                smartMoneySessions={liveMarket.smartMoneySessions}
                sectorRankings={liveMarket.sectorRankings}
                latestTradingDate={liveMarket.latestTradingDate}
                distributionDays25={liveMarket.distributionDays25}
                isLive={liveMarket.isLive}
                isFetching={liveMarket.isFetching}
                fetchedAtLabel={liveMarket.fetchedAtLabel}
                onRefreshLive={() => void liveMarket.refreshLive(true)}
                scoredStocks={scoredStocks}
                positions={desk.positions}
                watchlist={desk.watchlist}
                priceAlerts={priceAlerts}
                portfolioMetrics={portfolioMetrics}
                settings={desk.settings}
                onNavigate={setActiveTab}
                onSelectSectorFilter={handleSelectSectorFilter}
                onSelectStockDetail={handleSelectStockDetail}
              />
            )}

            {activeTab !== 'overview' && (
              <Suspense fallback={<TabLoadingFallback />}>
                {activeTab === 'macro' && (
              <MacroRegimeView
                regime={regime}
                onChangeRegime={setRegime}
                macroIndicators={liveMarket.macroIndicators}
                vnIndexSessions={liveMarket.vnIndexSessions}
                distributionDays25={liveMarket.distributionDays25}
                latestTradingDate={liveMarket.latestTradingDate}
              />
            )}

            {activeTab === 'flow' && (
              <SmartMoneySectorView
                sectorRankings={liveMarket.sectorRankings}
                smartMoneySessions={liveMarket.smartMoneySessions}
                hasLiveForeignFlow={liveMarket.hasLiveForeignFlow}
                onSelectSectorFilter={handleSelectSectorFilter}
                onSelectStockDetail={handleSelectStockDetail}
              />
            )}

            {activeTab === 'news' && (
              <NewsIntelligenceView
                regime={regime}
                news={liveNews.news}
                isLoadingNews={liveNews.isLoading}
                newsError={liveNews.error}
                fetchedAtLabel={liveNews.fetchedAtLabel}
                applyNewsToScoring={applyNewsToScoring}
                onToggleApplyNewsToScoring={setApplyNewsToScoring}
                onRefreshNews={(force) => void liveNews.refreshNews(force)}
                onRecordTickerNewsDelta={handleRecordTickerNewsDelta}
                scoredStocks={scoredStocks}
                watchlist={desk.watchlist}
                onSelectStockDetail={handleSelectStockDetail}
                onSelectSectorFilter={handleSelectSectorFilter}
                onUpsertWatchlist={desk.upsertWatchlist}
                onQuickAddPosition={handleQuickAddPosition}
              />
            )}

            {activeTab === 'fundamental' && (
              <FundamentalEventsView stocks={scoredStocks} initialTicker={focusedTicker} />
            )}

            {activeTab === 'screener' && (
              <ScreenerConfluenceView
                regime={regime}
                scoredStocks={scoredStocks}
                settings={desk.settings}
                watchlist={desk.watchlist}
                customQuotes={liveMarket.customQuotes}
                initialSectorFilter={screenerSector}
                initialTicker={focusedTicker}
                onSaveSettings={desk.saveSettings}
                onUpsertWatchlist={desk.upsertWatchlist}
                onRemoveWatchlist={desk.removeWatchlist}
                onSyncExtraTickers={liveMarket.syncExtraTickers}
                onQuickAddPosition={handleQuickAddPosition}
              />
            )}

            {activeTab === 'portfolio' && (
              <PortfolioRiskView
                isAuthenticated={Boolean(desk.user)}
                loadingCloud={desk.loadingCloud}
                regime={regime}
                latestTradingDate={liveMarket.latestTradingDate}
                customPrices={liveMarket.customPrices}
                onFetchCustomQuote={liveMarket.fetchCustomQuote}
                scoredStocks={scoredStocks}
                positions={desk.positions}
                trades={desk.trades}
                settings={desk.settings}
                portfolioMetrics={portfolioMetrics}
                prefillStock={prefillPositionStock}
                onClearPrefill={() => setPrefillPositionStock(null)}
                onSeedDemoToCloud={desk.seedDemoToCloud}
                onSaveSettings={desk.saveSettings}
                onAddPosition={desk.addPosition}
                onDeletePosition={desk.deletePosition}
                onAddTrade={desk.addTrade}
                onDeleteTrade={desk.deleteTrade}
              />
            )}

            {activeTab === 'wealth' && (
              <WealthAssetsView
                isAuthenticated={Boolean(desk.user)}
                loadingCloud={desk.loadingCloud}
                regime={regime}
                latestVnIndex={
                  liveMarket.vnIndexSessions.length > 0
                    ? liveMarket.vnIndexSessions[liveMarket.vnIndexSessions.length - 1].vnIndex
                    : null
                }
                marketStockPrices={priceLookup}
                assets={desk.assets}
                onSeedDemoToCloud={desk.seedDemoToCloud}
                onAddAsset={desk.addAsset}
                onUpdateAsset={desk.updateAsset}
                onDeleteAsset={desk.deleteAsset}
                onImportAssets={desk.importAssetsBatch}
              />
            )}

            {activeTab === 'guide' && (
              <UserGuideTelegramView
                regime={regime}
                latestTradingDate={liveMarket.latestTradingDate}
                vnIndexSessions={liveMarket.vnIndexSessions}
                scoredStocks={scoredStocks}
                positions={desk.positions}
                assets={desk.assets}
                onNavigate={setActiveTab}
                onOpenAppearance={() => setAppearanceOpen(true)}
              />
            )}

            {activeTab === 'ai-access' && (
              <AiAccessAdminView
                user={desk.user}
                onLogin={desk.login}
                aiAccess={aiAccess}
              />
            )}

                {activeTab === 'blueprint' && <SystemBlueprintView />}
              </Suspense>
            )}
          </div>
        </main>

        {/* Quiet Institutional Disclaimer Footer */}
        <footer className="border-t border-slate-200 dark:border-slate-800 px-4 lg:px-8 py-4 text-xs text-slate-500 dark:text-slate-400">
          <div
            className={`${
              appearance.wideLayout ? 'max-w-none' : 'max-w-7xl'
            } mx-auto flex flex-col sm:flex-row sm:items-center justify-between gap-2`}
          >
            <span>
              VietStock Desk · Hệ thống hỗ trợ thông tin &amp; kỷ luật quản trị vốn thị trường chứng khoán Việt Nam (HOSE / HNX / UPCoM).
            </span>
            <span>
              Không khuyến nghị mua/bán cổ phiếu cụ thể và không cam kết lợi nhuận.
            </span>
          </div>
        </footer>
      </div>
      <OfflineIndicator />
    </div>
  );
}
