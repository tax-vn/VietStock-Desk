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

type NavZoneId = 'market' | 'management' | 'system';

interface NavItemConfig {
  id: NavTab;
  label: string;
  breadcrumb: string;
  zone: NavZoneId;
  icon: typeof LayoutDashboard;
}

interface NavGroupConfig {
  id: NavZoneId;
  label: string;
  shortLabel: string;
  defaultTab: NavTab;
  items: NavItemConfig[];
}

const NAV_GROUPS: NavGroupConfig[] = [
  {
    id: 'market',
    label: 'Tin tức & Thị trường',
    shortLabel: 'Tin tức & Thị trường',
    defaultTab: 'overview',
    items: [
      {
        id: 'overview',
        label: 'Tổng quan Thị trường',
        breadcrumb: 'Tổng quan 2 Khung giờ',
        zone: 'market',
        icon: LayoutDashboard,
      },
      {
        id: 'news',
        label: 'Tin tức & Gợi ý CP',
        breadcrumb: 'Tin tức Tin cậy & Gợi ý CP',
        zone: 'market',
        icon: Newspaper,
      },
      {
        id: 'macro',
        label: 'Vĩ mô & Xu hướng',
        breadcrumb: 'Vĩ mô & Trạng thái Thị trường',
        zone: 'market',
        icon: Activity,
      },
      {
        id: 'flow',
        label: 'Dòng tiền & Sóng ngành',
        breadcrumb: 'Dòng tiền Thông minh & Sóng ngành',
        zone: 'market',
        icon: BarChart3,
      },
      {
        id: 'screener',
        label: 'Bộ lọc & Chấm điểm',
        breadcrumb: 'Bộ lọc & Ma trận Hợp lưu',
        zone: 'market',
        icon: Filter,
      },
      {
        id: 'fundamental',
        label: 'Cơ bản VAS & Sự kiện',
        breadcrumb: 'Cơ bản VAS & Lịch Sự kiện',
        zone: 'market',
        icon: FileSpreadsheet,
      },
    ],
  },
  {
    id: 'management',
    label: 'Quản lý Tài sản',
    shortLabel: 'Quản lý Tài sản',
    defaultTab: 'wealth',
    items: [
      {
        id: 'wealth',
        label: 'Tổng Tài sản & AI',
        breadcrumb: 'Tổng Tài sản & Kịch bản AI',
        zone: 'management',
        icon: Wallet,
      },
      {
        id: 'portfolio',
        label: 'Danh mục, Margin & Log',
        breadcrumb: 'Danh mục, Margin & Nhật ký Lệnh',
        zone: 'management',
        icon: Briefcase,
      },
    ],
  },
  {
    id: 'system',
    label: 'Quản trị & Hệ thống',
    shortLabel: 'Hệ thống',
    defaultTab: 'ai-access',
    items: [
      {
        id: 'ai-access',
        label: 'Quyền & Hạn mức AI',
        breadcrumb: 'Quản trị Quyền & Hạn mức AI',
        zone: 'system',
        icon: ShieldCheck,
      },
      {
        id: 'guide',
        label: 'Hướng dẫn & Telegram',
        breadcrumb: 'Hướng dẫn & Kết nối Telegram',
        zone: 'system',
        icon: BookOpen,
      },
      {
        id: 'blueprint',
        label: 'Kiến trúc & Nguồn dữ liệu',
        breadcrumb: 'Kiến trúc Hệ thống & Nguồn dữ liệu',
        zone: 'system',
        icon: Layers,
      },
    ],
  },
];

const NAV_ITEMS: NavItemConfig[] = NAV_GROUPS.flatMap((g) => g.items);

export default function App() {
  const desk = useCloudDesk();
  const aiAccess = useAiAccess(desk.user, desk.authReady);

  const [activeTab, setActiveTab] = useState<NavTab>('overview');
  const [lastTabByZone, setLastTabByZone] = useState<Record<NavZoneId, NavTab>>({
    market: 'overview',
    management: 'wealth',
    system: 'ai-access',
  });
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

  const navigateToTab = (tab: NavTab) => {
    const target = NAV_ITEMS.find((n) => n.id === tab);
    if (target) {
      setLastTabByZone((prev) => ({ ...prev, [target.zone]: tab }));
    }
    setActiveTab(tab);
    setMobileMenuOpen(false);
  };

  const navigateToZone = (zone: NavZoneId) => {
    const group = NAV_GROUPS.find((g) => g.id === zone);
    const targetTab = lastTabByZone[zone] ?? group?.defaultTab ?? 'overview';
    setActiveTab(targetTab);
    setMobileMenuOpen(false);
  };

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
    navigateToTab('screener');
  };

  const handleSelectStockDetail = (ticker: string) => {
    setScreenerSector('ALL');
    setFocusedTicker(ticker);
    navigateToTab('screener');
  };

  const handleQuickAddPosition = (stock: ScoredStock) => {
    setPrefillPositionStock(stock);
    navigateToTab('portfolio');
  };

  const currentNav = NAV_ITEMS.find((n) => n.id === activeTab) ?? NAV_ITEMS[0];
  const currentGroup = NAV_GROUPS.find((g) => g.id === currentNav.zone) ?? NAV_GROUPS[0];
  const containerMaxWidth = appearance.wideLayout ? 'max-w-none' : 'max-w-[1400px]';

  return (
    <div className="min-h-screen w-full max-w-full overflow-x-clip flex bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100">
      {/* Mobile Sidebar Backdrop */}
      {mobileMenuOpen && (
        <div
          className="fixed inset-0 z-40 bg-slate-950/50 backdrop-blur-[1px] lg:hidden"
          onClick={() => setMobileMenuOpen(false)}
        />
      )}

      {/* Left Sidebar Navigation (260px expanded / 72px collapsed on desktop) */}
      <aside
        className={`fixed lg:sticky top-0 left-0 z-50 h-screen shrink-0 bg-white dark:bg-slate-900 border-r border-slate-200 dark:border-slate-800 flex flex-col transition-all duration-200 ${
          appearance.sidebarCollapsed ? 'w-[264px] lg:w-[72px]' : 'w-[264px]'
        } ${mobileMenuOpen ? 'translate-x-0' : '-translate-x-full lg:translate-x-0'}`}
      >
        {/* Brand Header */}
        <div
          className={`h-14 shrink-0 flex items-center border-b border-slate-200 dark:border-slate-800 ${
            appearance.sidebarCollapsed
              ? 'px-5 lg:px-0 lg:justify-center justify-between'
              : 'px-5 justify-between'
          }`}
        >
          <button
            type="button"
            onClick={() => navigateToTab('overview')}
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
            className="lg:hidden p-1.5 rounded-lg text-slate-500 hover:text-slate-900 dark:hover:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800"
            aria-label="Đóng thanh điều hướng"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Scrollable Grouped Navigation */}
        <nav
          className="flex-1 min-h-0 overflow-y-auto px-3 py-3.5 space-y-4"
          aria-label="Điều hướng phân hệ"
        >
          {NAV_GROUPS.map((group, groupIndex) => (
            <div
              key={group.id}
              className={
                groupIndex > 0
                  ? 'pt-3 border-t border-slate-100 dark:border-slate-800/80'
                  : ''
              }
            >
              {/* Zone Heading (hidden into a crisp divider when collapsed on desktop) */}
              <div
                className={`px-3 mb-1.5 text-[11px] font-semibold tracking-normal text-slate-400 dark:text-slate-500 whitespace-nowrap ${
                  appearance.sidebarCollapsed ? 'lg:hidden' : ''
                }`}
              >
                {group.label}
              </div>

              <div className="space-y-0.5">
                {group.items.map((item) => {
                  const Icon = item.icon;
                  const isActive = activeTab === item.id;
                  const pendingBadge =
                    item.id === 'ai-access' && aiAccess.isPrimaryAdmin && aiAccess.pendingCount > 0
                      ? aiAccess.pendingCount
                      : 0;
                  const displayLabel =
                    item.id === 'ai-access' && aiAccess.isPrimaryAdmin
                      ? 'Quản trị AI'
                      : item.label;

                  return (
                    <button
                      key={item.id}
                      type="button"
                      title={
                        appearance.sidebarCollapsed
                          ? `${group.label} · ${displayLabel}`
                          : undefined
                      }
                      onClick={() => navigateToTab(item.id)}
                      className={`w-full rounded-lg text-[13px] font-medium flex items-center transition-colors duration-150 whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--vsd-accent)] ${
                        appearance.sidebarCollapsed
                          ? 'px-3 py-2.5 gap-2.5 lg:px-0 lg:py-2.5 lg:justify-center'
                          : 'px-3 py-2 gap-2.5 justify-between'
                      } ${
                        isActive
                          ? 'bg-[var(--vsd-accent)] text-[var(--vsd-accent-fg)]'
                          : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800/80 hover:text-slate-900 dark:hover:text-slate-100'
                      }`}
                    >
                      <span className="flex items-center gap-2.5 min-w-0">
                        <Icon className="w-4 h-4 shrink-0" />
                        <span
                          className={`truncate ${
                            appearance.sidebarCollapsed ? 'lg:hidden' : ''
                          }`}
                        >
                          {displayLabel}
                        </span>
                      </span>
                      {pendingBadge > 0 && (
                        <span
                          className={`font-mono tabular-nums text-[11px] font-semibold shrink-0 ${
                            appearance.sidebarCollapsed ? 'lg:hidden' : ''
                          } ${
                            isActive
                              ? 'text-[var(--vsd-accent-fg)] opacity-90'
                              : 'text-amber-700 dark:text-amber-400'
                          }`}
                        >
                          {pendingBadge}
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            </div>
          ))}
        </nav>

        {/* Compact Anchored Live Feed & Sync Footer */}
        <div className="shrink-0 p-3 border-t border-slate-200 dark:border-slate-800 text-xs">
          {appearance.sidebarCollapsed ? (
            <div className="hidden lg:flex flex-col items-center gap-1.5">
              <button
                type="button"
                onClick={() => void liveMarket.refreshLive(true)}
                disabled={liveMarket.isFetching}
                title={
                  liveMarket.isLive
                    ? `Làm mới dữ liệu (${liveMarket.liveTickerCount} mã · ${liveMarket.fetchedAtLabel})`
                    : 'Làm mới dữ liệu trực tuyến'
                }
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

          <div className={`space-y-2 ${appearance.sidebarCollapsed ? 'lg:hidden' : ''}`}>
            <div
              className="flex items-center justify-between gap-2 px-1"
              title={
                liveMarket.isLive
                  ? `Đã cập nhật ${liveMarket.liveTickerCount} mã VN30/Midcap, VN-Index, USD/VND & DXY lúc ${liveMarket.fetchedAtLabel} (tự động mỗi 3 phút).`
                  : liveMarket.error || 'Đang tải dữ liệu thị trường từ VNDirect & ExchangeRate API'
              }
            >
              <div className="min-w-0">
                <div className="text-[11px] font-medium text-slate-700 dark:text-slate-200 truncate">
                  {liveMarket.isLive
                    ? `Giá trực tuyến · ${liveMarket.fetchedAtLabel}`
                    : 'Đang kết nối nguồn giá'}
                </div>
                <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate font-mono tabular-nums">
                  {liveMarket.isLive
                    ? `${liveMarket.liveTickerCount} mã · Tự động 3 phút`
                    : 'VNDirect & Tỷ giá'}
                </div>
              </div>
              <button
                type="button"
                onClick={() => void liveMarket.refreshLive(true)}
                disabled={liveMarket.isFetching}
                title="Làm mới dữ liệu thị trường"
                aria-label="Làm mới dữ liệu thị trường"
                className="p-1.5 rounded-lg text-emerald-700 dark:text-emerald-400 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-50 shrink-0"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${liveMarket.isFetching ? 'animate-spin' : ''}`} />
              </button>
            </div>

            <div className="pt-2 border-t border-slate-100 dark:border-slate-800/80 flex items-center justify-between gap-2 px-1">
              <div className="flex items-center gap-2 min-w-0">
                <Cloud className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
                <span className="text-[11px] text-slate-600 dark:text-slate-400 truncate">
                  {desk.user
                    ? desk.user.email || desk.user.displayName || 'Đã đồng bộ đám mây'
                    : 'Chế độ cục bộ'}
                </span>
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
        {/* Top Header Bar: 3 balanced zones (Breadcrumb + Zone Switcher + Actions) */}
        <header className="sticky top-0 z-30 h-14 bg-white/95 dark:bg-slate-900/95 backdrop-blur border-b border-slate-200 dark:border-slate-800 px-3 sm:px-6 lg:px-8">
          <div className={`${containerMaxWidth} mx-auto h-full flex items-center justify-between gap-2 sm:gap-6`}>
            {/* Zone 1: Sidebar Toggle + Contextual 2-level Breadcrumb */}
            <div className="flex items-center gap-2 min-w-0">
              <button
                type="button"
                onClick={() => setMobileMenuOpen(true)}
                className="lg:hidden p-2 -ml-1.5 rounded-lg text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800 shrink-0"
                aria-label="Mở menu điều hướng"
              >
                <Menu className="w-5 h-5" />
              </button>
              <button
                type="button"
                onClick={() =>
                  updateAppearance({ sidebarCollapsed: !appearance.sidebarCollapsed })
                }
                title={
                  appearance.sidebarCollapsed
                    ? 'Mở rộng thanh điều hướng'
                    : 'Thu gọn thanh điều hướng'
                }
                aria-label={
                  appearance.sidebarCollapsed
                    ? 'Mở rộng thanh điều hướng'
                    : 'Thu gọn thanh điều hướng'
                }
                className="hidden lg:inline-flex p-1.5 -ml-1.5 rounded-lg text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors shrink-0"
              >
                {appearance.sidebarCollapsed ? (
                  <PanelLeftOpen className="w-4 h-4" />
                ) : (
                  <PanelLeftClose className="w-4 h-4" />
                )}
              </button>

              <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400 min-w-0">
                <span className="hidden sm:inline font-medium text-slate-700 dark:text-slate-300 whitespace-nowrap shrink-0">
                  {currentGroup.label}
                </span>
                <span className="hidden sm:inline text-slate-300 dark:text-slate-600" aria-hidden="true">
                  /
                </span>
                <span className="sm:hidden font-semibold text-sm text-slate-900 dark:text-slate-100 truncate">
                  {currentNav.label}
                </span>
                <span className="hidden sm:inline font-medium text-slate-900 dark:text-slate-100 truncate">
                  {currentNav.breadcrumb}
                </span>
              </div>
            </div>

            {/* Zone 2: Clean Quick-Zone Text Links (Desktop XL+) */}
            <nav
              aria-label="Chuyển nhanh khu vực"
              className="hidden xl:flex items-center gap-6 h-full shrink-0"
            >
              {NAV_GROUPS.map((group) => {
                const isActiveZone = currentNav.zone === group.id;
                return (
                  <button
                    key={group.id}
                    type="button"
                    onClick={() => navigateToZone(group.id)}
                    className={`relative h-full inline-flex items-center text-xs font-medium whitespace-nowrap shrink-0 transition-colors duration-150 ${
                      isActiveZone
                        ? 'text-slate-900 dark:text-slate-100'
                        : 'text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                    }`}
                  >
                    <span>{group.shortLabel}</span>
                    {isActiveZone && (
                      <span
                        aria-hidden="true"
                        className="absolute bottom-0 left-0 right-0 h-0.5 bg-[var(--vsd-accent)]"
                      />
                    )}
                  </button>
                );
              })}
            </nav>

            {/* Zone 3: Workspace Controls & Auth Action */}
            <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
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
                  aria-label="Đăng xuất"
                  className="px-2.5 sm:px-3.5 py-2 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
                >
                  <LogOut className="w-3.5 h-3.5" />
                  <span className="hidden sm:inline">Đăng xuất</span>
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => void desk.login()}
                  className="px-2.5 sm:px-3.5 py-2 text-xs font-medium rounded-lg bg-[var(--vsd-accent)] text-[var(--vsd-accent-fg)] hover:opacity-90 transition-opacity inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
                >
                  <LogIn className="w-3.5 h-3.5" />
                  <span className="sm:hidden">Đăng nhập</span>
                  <span className="hidden sm:inline">Đăng nhập Google</span>
                </button>
              )}
            </div>
          </div>
        </header>

        {/* Subtle Sync Notification Toast */}
        {desk.syncNotice && (
          <div className="px-4 sm:px-6 lg:px-8 pt-4">
            <div
              className={`${containerMaxWidth} mx-auto rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-4 py-2.5 flex items-center justify-between gap-3 text-xs text-slate-700 dark:text-slate-200`}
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
        <main className="flex-1 min-w-0 w-full px-3 sm:px-6 lg:px-8 py-4 sm:py-6 lg:py-7">
          <div className={`${containerMaxWidth} mx-auto w-full min-w-0`}>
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
                onNavigate={navigateToTab}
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
                portfolioAssetTickers={[
                  ...desk.assets
                    .filter((a) => a.assetClass === 'STOCK')
                    .map((a) => a.code),
                  ...desk.positions.map((p) => p.ticker),
                  ...desk.watchlist.map((w) => w.ticker),
                ]}
                onAddCustomTicker={liveMarket.addCustomScreenerTicker}
                onRemoveCustomTicker={liveMarket.removeCustomScreenerTicker}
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
                onNavigate={navigateToTab}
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

        {/* Quiet Institutional Disclaimer Footer (clears mobile bottom bar on < lg) */}
        <footer className="border-t border-slate-200 dark:border-slate-800 px-3 sm:px-6 lg:px-8 pt-4 pb-20 lg:pb-4 text-xs text-slate-500 dark:text-slate-400">
          <div
            className={`${containerMaxWidth} mx-auto flex flex-col sm:flex-row sm:items-center justify-between gap-2`}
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

      {/* Fixed Mobile Bottom Navigation Bar (< lg) */}
      <nav
        aria-label="Điều hướng nhanh trên điện thoại"
        className="lg:hidden fixed bottom-0 inset-x-0 z-40 border-t border-slate-200 dark:border-slate-800 bg-white/95 dark:bg-slate-900/95 backdrop-blur pb-[env(safe-area-inset-bottom)]"
      >
        <div className="grid grid-cols-5">
          {(
            [
              { id: 'overview', label: 'Tổng quan', icon: LayoutDashboard },
              { id: 'news', label: 'Tin tức', icon: Newspaper },
              { id: 'screener', label: 'Bộ lọc', icon: Filter },
              { id: 'wealth', label: 'Tài sản', icon: Wallet },
            ] as const
          ).map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => navigateToTab(item.id)}
                className={`relative min-h-[56px] flex flex-col items-center justify-center gap-0.5 text-[10px] font-medium transition-colors ${
                  active
                    ? 'text-[var(--vsd-accent)] font-semibold'
                    : 'text-slate-500 dark:text-slate-400'
                }`}
              >
                {active && (
                  <span
                    aria-hidden="true"
                    className="absolute top-0 left-3 right-3 h-0.5 rounded-full bg-[var(--vsd-accent)]"
                  />
                )}
                <Icon className="w-5 h-5" />
                <span className="truncate">{item.label}</span>
              </button>
            );
          })}

          <button
            type="button"
            onClick={() => setMobileMenuOpen(true)}
            className={`relative min-h-[56px] flex flex-col items-center justify-center gap-0.5 text-[10px] font-medium transition-colors ${
              !['overview', 'news', 'screener', 'wealth'].includes(activeTab)
                ? 'text-[var(--vsd-accent)] font-semibold'
                : 'text-slate-500 dark:text-slate-400'
            }`}
          >
            {!['overview', 'news', 'screener', 'wealth'].includes(activeTab) && (
              <span
                aria-hidden="true"
                className="absolute top-0 left-3 right-3 h-0.5 rounded-full bg-[var(--vsd-accent)]"
              />
            )}
            <Menu className="w-5 h-5" />
            <span>Menu</span>
          </button>
        </div>
      </nav>

      <OfflineIndicator />
    </div>
  );
}
