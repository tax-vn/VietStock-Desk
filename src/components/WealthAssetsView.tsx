import { useEffect, useMemo, useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import {
  AlertTriangle,
  Brain,
  CheckCircle2,
  ClipboardList,
  Download,
  Edit3,
  FileSpreadsheet,
  Layers,
  Plus,
  RefreshCw,
  Scale,
  ShieldAlert,
  Sparkles,
  Target,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { useWealthPrices } from '../hooks/useWealthPrices';
import type {
  AiAssetActionStance,
  AiReviewMode,
  AiWealthReviewResponse,
  AssetClass,
  AssetPlatform,
  AssetUnit,
  MarketRegime,
  WealthAsset,
} from '../types';
import { fetchProtectedJson, loadAiCache, saveAiCache } from '../utils/aiClient';
import { formatVnd } from '../utils/vnMarketMath';
import {
  applyExcelCostMode,
  downloadWealthExcelTemplate,
  parseWealthExcelFile,
  type ExcelCostMode,
  type ExcelParseResult,
} from '../utils/wealthExcel';

function formatPct(val: number): string {
  const sign = val > 0 ? '+' : '';
  return `${sign}${val.toFixed(2)}%`;
}

function formatExactVnd(val: number): string {
  if (!Number.isFinite(val)) return '0';
  const rounded = Math.round(val);
  return rounded.toLocaleString('en-US');
}

function formatSignedExactVnd(val: number): string {
  if (!Number.isFinite(val)) return '0';
  const rounded = Math.round(val);
  const sign = rounded > 0 ? '+' : '';
  return `${sign}${rounded.toLocaleString('en-US')}`;
}

function formatVndCompact(val: number): string {
  const abs = Math.abs(val);
  const sign = val < 0 ? '-' : '';
  if (abs >= 1_000_000_000) {
    return `${sign}${(abs / 1_000_000_000).toLocaleString('en-US', {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    })} tỷ`;
  }
  if (abs >= 1_000_000) {
    return `${sign}${(abs / 1_000_000).toLocaleString('en-US', {
      minimumFractionDigits: 1,
      maximumFractionDigits: 1,
    })} tr`;
  }
  return `${formatExactVnd(val)} đ`;
}

interface WealthAssetsViewProps {
  isAuthenticated: boolean;
  loadingCloud: boolean;
  regime: MarketRegime;
  latestVnIndex: number | null;
  marketStockPrices: Record<string, number>;
  assets: WealthAsset[];
  onSeedDemoToCloud: () => Promise<void>;
  onAddAsset: (asset: Omit<WealthAsset, 'id' | 'ownerId'>) => Promise<void>;
  onUpdateAsset: (
    id: string,
    patch: Partial<Omit<WealthAsset, 'id' | 'ownerId'>>
  ) => Promise<void>;
  onDeleteAsset: (id: string) => Promise<void>;
  onImportAssets: (
    rows: Omit<WealthAsset, 'id' | 'ownerId'>[],
    options?: { mergeExisting?: boolean }
  ) => Promise<{ added: number; updated: number }>;
}

const ASSET_CLASS_LABELS: Record<AssetClass, string> = {
  STOCK: 'Cổ phiếu',
  FUND: 'Chứng chỉ quỹ / ETF',
  GOLD: 'Vàng vật chất',
  CASH: 'Tiền mặt / Tiết kiệm',
};

const PLATFORM_LABELS: Record<AssetPlatform, string> = {
  VPS: 'VPS',
  SSI: 'SSI',
  ZALOPAY: 'ZaloPay',
  TCBS: 'TCBS',
  PHYSICAL_GOLD: 'Vàng vật chất',
  OTHER: 'Nơi khác',
};

const UNIT_LABELS: Record<AssetUnit, string> = {
  CP: 'CP',
  CCQ: 'CCQ',
  CHI: 'Chỉ',
  LUONG: 'Lượng',
  VND: 'VNĐ',
};

const CLASS_COLORS: Record<AssetClass, string> = {
  STOCK: '#0f766e',
  FUND: '#2563eb',
  GOLD: '#d97706',
  CASH: '#64748b',
};

const PLATFORM_COLORS: Record<AssetPlatform, string> = {
  VPS: '#0f172a',
  SSI: '#dc2626',
  ZALOPAY: '#0284c7',
  TCBS: '#059669',
  PHYSICAL_GOLD: '#d97706',
  OTHER: '#64748b',
};

const GOLD_PRESETS = [
  { code: 'GOLD_SJC', name: 'Vàng miếng SJC (Vật chất)', defaultUnit: 'LUONG' as AssetUnit },
  { code: 'GOLD_9999', name: 'Vàng nhẫn trơn 9999 (Vật chất)', defaultUnit: 'CHI' as AssetUnit },
  { code: 'GOLD_WORLD', name: 'Vàng quy đổi XAU/USD thế giới', defaultUnit: 'LUONG' as AssetUnit },
];

const QUICK_AI_QUESTIONS = [
  'Lên kịch bản xử lý từng mã đang lỗ sâu (>20%): mã nào nên cơ cấu giảm tỷ trọng, mã nào giữ hoặc trung bình giá có điều kiện?',
  'Lập kế hoạch thu mua tích lũy và vùng chốt lời từng phần cho các mã cổ phiếu, CCQ và vàng trong danh mục hiện tại.',
  'Tỷ trọng danh mục hiện tại có đang tập trung quá mức vào một mã/nhóm nào không và cần tái cân bằng thế nào?',
];

const STANCE_STYLE_MAP: Record<
  AiAssetActionStance,
  { badgeCls: string; defaultLabel: string }
> = {
  MUA_THEM_TICH_LUY: {
    badgeCls:
      'border-emerald-200 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300',
    defaultLabel: 'Thu mua tích lũy',
  },
  TRUNG_BINH_GIA_CO_DIEU_KIEN: {
    badgeCls:
      'border-blue-200 dark:border-blue-800 bg-blue-50 dark:bg-blue-950/40 text-blue-700 dark:text-blue-300',
    defaultLabel: 'Trung bình giá có điều kiện',
  },
  NAM_GIU_THEO_DOI: {
    badgeCls:
      'border-slate-200 dark:border-slate-700 bg-slate-100/80 dark:bg-slate-800/60 text-slate-700 dark:text-slate-300',
    defaultLabel: 'Nắm giữ theo dõi',
  },
  CHOT_LOI_TUNG_PHAN: {
    badgeCls:
      'border-amber-200 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/40 text-amber-700 dark:text-amber-300',
    defaultLabel: 'Chốt lời từng phần',
  },
  CO_CAU_CAT_LO: {
    badgeCls:
      'border-rose-200 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/40 text-rose-700 dark:text-rose-300',
    defaultLabel: 'Cơ cấu / Cắt lỗ kỷ luật',
  },
};

interface EnrichedAsset {
  asset: WealthAsset;
  currentPrice: number;
  changePct: number | null;
  sourceLabel: string;
  isLivePrice: boolean;
  costValueVnd: number;
  marketValueVnd: number;
  pnlVnd: number;
  pnlPct: number;
  weightPct: number;
}

interface ConsolidatedAssetRow {
  key: string;
  code: string;
  name: string;
  assetClass: AssetClass;
  unit: AssetUnit;
  platforms: AssetPlatform[];
  lotCount: number;
  totalQuantity: number;
  weightedAvgBuyPrice: number;
  totalCostVnd: number;
  currentPrice: number;
  totalMarketValueVnd: number;
  totalPnlVnd: number;
  totalPnlPct: number;
  weightPct: number;
  changePct: number | null;
  sourceLabel: string;
  latestBuyDate: string;
  lots: EnrichedAsset[];
}

function consolidateAssetRows(
  rows: EnrichedAsset[],
  grandTotalValueVnd: number
): ConsolidatedAssetRow[] {
  const groups = new Map<string, EnrichedAsset[]>();
  for (const row of rows) {
    const key = `${row.asset.code}__${row.asset.assetClass}__${row.asset.unit}`;
    const list = groups.get(key);
    if (list) {
      list.push(row);
    } else {
      groups.set(key, [row]);
    }
  }

  const out: ConsolidatedAssetRow[] = [];
  for (const [key, list] of groups.entries()) {
    const sortedLots = [...list].sort((a, b) => b.asset.buyDate.localeCompare(a.asset.buyDate));
    const primary = sortedLots[0];
    const bestName =
      sortedLots.find((l) => l.asset.name && l.asset.name !== l.asset.code)?.asset.name ||
      primary.asset.name;
    const platforms = Array.from(new Set(sortedLots.map((l) => l.asset.platform)));
    const totalQuantity = sortedLots.reduce((s, l) => s + l.asset.quantity, 0);
    const totalCostVnd = sortedLots.reduce((s, l) => s + l.costValueVnd, 0);
    const totalMarketValueVnd = sortedLots.reduce((s, l) => s + l.marketValueVnd, 0);
    const totalPnlVnd = totalMarketValueVnd - totalCostVnd;
    const totalPnlPct = totalCostVnd > 0 ? (totalPnlVnd / totalCostVnd) * 100 : 0;
    const weightedAvgBuyPrice =
      primary.asset.assetClass === 'CASH'
        ? 1
        : totalQuantity > 0
          ? totalCostVnd / totalQuantity
          : primary.asset.avgBuyPrice;
    const currentPrice =
      primary.asset.assetClass === 'CASH'
        ? 1
        : totalQuantity > 0
          ? totalMarketValueVnd / totalQuantity
          : primary.currentPrice;

    out.push({
      key,
      code: primary.asset.code,
      name: bestName,
      assetClass: primary.asset.assetClass,
      unit: primary.asset.unit,
      platforms,
      lotCount: sortedLots.length,
      totalQuantity,
      weightedAvgBuyPrice,
      totalCostVnd,
      currentPrice,
      totalMarketValueVnd,
      totalPnlVnd,
      totalPnlPct,
      weightPct: grandTotalValueVnd > 0 ? (totalMarketValueVnd / grandTotalValueVnd) * 100 : 0,
      changePct: primary.changePct,
      sourceLabel: primary.sourceLabel,
      latestBuyDate: primary.asset.buyDate,
      lots: sortedLots,
    });
  }

  return out.sort((a, b) => b.totalMarketValueVnd - a.totalMarketValueVnd);
}

function todayIso(): string {
  return new Date().toISOString().slice(0, 10);
}

export function WealthAssetsView({
  isAuthenticated,
  loadingCloud,
  regime,
  latestVnIndex,
  marketStockPrices,
  assets,
  onSeedDemoToCloud,
  onAddAsset,
  onUpdateAsset,
  onDeleteAsset,
  onImportAssets,
}: WealthAssetsViewProps) {
  const wealthFeed = useWealthPrices(assets, marketStockPrices);

  // Filters & Ledger Tabs
  const [ledgerTab, setLedgerTab] = useState<'SUMMARY' | 'JOURNAL'>('SUMMARY');
  const [journalCodeFilter, setJournalCodeFilter] = useState<string | null>(null);
  const [recentJournalNotice, setRecentJournalNotice] = useState<{
    code: string;
    qty: number;
    unit: AssetUnit;
    price: number;
  } | null>(null);
  const [platformFilter, setPlatformFilter] = useState<'ALL' | AssetPlatform>('ALL');
  const [classFilter, setClassFilter] = useState<'ALL' | AssetClass>('ALL');
  const [searchTerm, setSearchTerm] = useState('');

  // Form state (Add / Edit)
  const [showForm, setShowForm] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [formClass, setFormClass] = useState<AssetClass>('STOCK');
  const [formPlatform, setFormPlatform] = useState<AssetPlatform>('VPS');
  const [formCode, setFormCode] = useState('');
  const [formName, setFormName] = useState('');
  const [formUnit, setFormUnit] = useState<AssetUnit>('CP');
  const [formQty, setFormQty] = useState('1000');
  const [formAvgBuy, setFormAvgBuy] = useState('25000');
  const [formBuyDate, setFormBuyDate] = useState(todayIso());
  const [formManualPrice, setFormManualPrice] = useState('0');
  const [formNote, setFormNote] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [nameManuallyEdited, setNameManuallyEdited] = useState(false);
  const [tickerLookupLoading, setTickerLookupLoading] = useState(false);
  const [tickerLookupHint, setTickerLookupHint] = useState<string | null>(null);
  const [stockSuggestions, setStockSuggestions] = useState<
    Array<{ symbol: string; name: string; exchange: string }>
  >([]);

  // Excel import state
  const [showImportPanel, setShowImportPanel] = useState(false);
  const [importMergeExisting, setImportMergeExisting] = useState(true);
  const [importCostMode, setImportCostMode] = useState<ExcelCostMode>('UNIT_PRICE');
  const [importPreview, setImportPreview] = useState<ExcelParseResult | null>(null);
  const [importError, setImportError] = useState<string | null>(null);
  const [importing, setImporting] = useState(false);
  const [repairingCost, setRepairingCost] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const formRef = useRef<HTMLFormElement | null>(null);

  // AI Analysis & Action Plan state (hydrated from 24h local cache)
  const [aiMode, setAiMode] = useState<AiReviewMode>('ACTION_PLAN');
  const [aiQuestion, setAiQuestion] = useState('');
  const [aiLoading, setAiLoading] = useState(false);
  const [aiError, setAiError] = useState<string | null>(null);
  const [aiResult, setAiResult] = useState<AiWealthReviewResponse | null>(
    () => loadAiCache<AiWealthReviewResponse>('wealth-review')?.data ?? null
  );

  // Compute enriched rows & totals
  const computed = useMemo(() => {
    const rawRows = assets.map((asset) => {
      const resolved = wealthFeed.resolveAssetLivePrice(asset);
      const costValueVnd = asset.quantity * asset.avgBuyPrice;
      const marketValueVnd = asset.quantity * resolved.currentPrice;
      const pnlVnd = marketValueVnd - costValueVnd;
      const pnlPct = costValueVnd > 0 ? (pnlVnd / costValueVnd) * 100 : 0;
      return {
        asset,
        ...resolved,
        costValueVnd,
        marketValueVnd,
        pnlVnd,
        pnlPct,
        weightPct: 0,
      };
    });

    const totalValueVnd = rawRows.reduce((s, r) => s + r.marketValueVnd, 0);
    const totalCostVnd = rawRows.reduce((s, r) => s + r.costValueVnd, 0);
    const totalPnlVnd = totalValueVnd - totalCostVnd;
    const totalPnlPct = totalCostVnd > 0 ? (totalPnlVnd / totalCostVnd) * 100 : 0;

    const rows: EnrichedAsset[] = rawRows.map((r) => ({
      ...r,
      weightPct: totalValueVnd > 0 ? (r.marketValueVnd / totalValueVnd) * 100 : 0,
    }));

    // Allocation by asset class
    const classOrder: AssetClass[] = ['STOCK', 'FUND', 'GOLD', 'CASH'];
    const byAssetClass = classOrder.map((cls) => {
      const list = rows.filter((r) => r.asset.assetClass === cls);
      const valueVnd = list.reduce((s, r) => s + r.marketValueVnd, 0);
      const costVnd = list.reduce((s, r) => s + r.costValueVnd, 0);
      const pnlVnd = valueVnd - costVnd;
      return {
        key: cls,
        label: ASSET_CLASS_LABELS[cls],
        valueVnd,
        costVnd,
        pnlVnd,
        pnlPct: costVnd > 0 ? (pnlVnd / costVnd) * 100 : 0,
        pct: totalValueVnd > 0 ? Number(((valueVnd / totalValueVnd) * 100).toFixed(1)) : 0,
        count: list.length,
        color: CLASS_COLORS[cls],
      };
    });

    // Allocation by platform
    const platformOrder: AssetPlatform[] = [
      'VPS',
      'SSI',
      'ZALOPAY',
      'TCBS',
      'PHYSICAL_GOLD',
      'OTHER',
    ];
    const byPlatform = platformOrder
      .map((pf) => {
        const list = rows.filter((r) => r.asset.platform === pf);
        const valueVnd = list.reduce((s, r) => s + r.marketValueVnd, 0);
        const costVnd = list.reduce((s, r) => s + r.costValueVnd, 0);
        const pnlVnd = valueVnd - costVnd;
        return {
          key: pf,
          label: PLATFORM_LABELS[pf],
          valueVnd,
          costVnd,
          pnlVnd,
          pnlPct: costVnd > 0 ? (pnlVnd / costVnd) * 100 : 0,
          pct: totalValueVnd > 0 ? Number(((valueVnd / totalValueVnd) * 100).toFixed(1)) : 0,
          count: list.length,
          color: PLATFORM_COLORS[pf],
        };
      })
      .filter((p) => p.count > 0 || ['VPS', 'SSI', 'ZALOPAY', 'TCBS', 'PHYSICAL_GOLD'].includes(p.key));

    // Defensive ratio: Gold + Cash + Bond funds
    const defensiveVnd = rows.reduce((s, r) => {
      if (r.asset.assetClass === 'GOLD' || r.asset.assetClass === 'CASH') {
        return s + r.marketValueVnd;
      }
      if (r.asset.assetClass === 'FUND') {
        const liveFund = wealthFeed.prices.funds[r.asset.code.toUpperCase()];
        if (liveFund?.fundType === 'BOND' || r.asset.code.includes('BF') || r.asset.code === 'VFF') {
          return s + r.marketValueVnd;
        }
      }
      return s;
    }, 0);
    const defensivePct = totalValueVnd > 0 ? (defensiveVnd / totalValueVnd) * 100 : 0;

    return {
      rows,
      totalValueVnd,
      totalCostVnd,
      totalPnlVnd,
      totalPnlPct,
      defensiveVnd,
      defensivePct,
      byAssetClass,
      byPlatform,
    };
  }, [assets, wealthFeed]);

  const filteredRows = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return computed.rows.filter((r) => {
      if (platformFilter !== 'ALL' && r.asset.platform !== platformFilter) return false;
      if (classFilter !== 'ALL' && r.asset.assetClass !== classFilter) return false;
      if (q) {
        const hay = `${r.asset.code} ${r.asset.name} ${r.asset.note} ${PLATFORM_LABELS[r.asset.platform]}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [computed.rows, platformFilter, classFilter, searchTerm]);

  const filteredTotals = useMemo(() => {
    const val = filteredRows.reduce((s, r) => s + r.marketValueVnd, 0);
    const cost = filteredRows.reduce((s, r) => s + r.costValueVnd, 0);
    const pnl = val - cost;
    return {
      val,
      cost,
      pnl,
      pnlPct: cost > 0 ? (pnl / cost) * 100 : 0,
    };
  }, [filteredRows]);

  const allConsolidatedRows = useMemo(
    () => consolidateAssetRows(computed.rows, computed.totalValueVnd),
    [computed.rows, computed.totalValueVnd]
  );

  const filteredConsolidatedRows = useMemo(
    () => consolidateAssetRows(filteredRows, computed.totalValueVnd),
    [filteredRows, computed.totalValueVnd]
  );

  const journalRows = useMemo(() => {
    const base = journalCodeFilter
      ? filteredRows.filter((r) => r.asset.code === journalCodeFilter)
      : filteredRows;
    return [...base].sort((a, b) => {
      const dateDiff = b.asset.buyDate.localeCompare(a.asset.buyDate);
      if (dateDiff !== 0) return dateDiff;
      return b.asset.id.localeCompare(a.asset.id);
    });
  }, [filteredRows, journalCodeFilter]);

  const journalTotals = useMemo(() => {
    const qty = journalRows.reduce((s, r) => s + r.asset.quantity, 0);
    const val = journalRows.reduce((s, r) => s + r.marketValueVnd, 0);
    const cost = journalRows.reduce((s, r) => s + r.costValueVnd, 0);
    const pnl = val - cost;
    return {
      qty,
      val,
      cost,
      pnl,
      pnlPct: cost > 0 ? (pnl / cost) * 100 : 0,
    };
  }, [journalRows]);

  // Detect already-imported assets where user accidentally entered Total Cost into Unit Price
  const suspectedTotalCostRows = useMemo(() => {
    return computed.rows.filter((r) => {
      const { assetClass, quantity, avgBuyPrice } = r.asset;
      if (assetClass === 'CASH' || quantity < 2 || r.currentPrice <= 0) return false;
      const impliedUnit = avgBuyPrice / quantity;
      if (assetClass === 'STOCK' || assetClass === 'FUND') {
        if (quantity < 10) return false;
        return (
          avgBuyPrice >= r.currentPrice * 8 &&
          impliedUnit >= r.currentPrice * 0.1 &&
          impliedUnit <= r.currentPrice * 10
        );
      }
      if (assetClass === 'GOLD') {
        return (
          avgBuyPrice >= r.currentPrice * 1.8 &&
          impliedUnit >= r.currentPrice * 0.2 &&
          impliedUnit <= r.currentPrice * 3
        );
      }
      return false;
    });
  }, [computed.rows]);

  const previewRowsEffective = useMemo(() => {
    if (!importPreview) return [];
    return applyExcelCostMode(importPreview.validRows, importCostMode);
  }, [importPreview, importCostMode]);

  const previewTotalCostVnd = useMemo(
    () => previewRowsEffective.reduce((sum, r) => sum + r.quantity * r.avgBuyPrice, 0),
    [previewRowsEffective]
  );

  const resetFormForClass = (nextClass: AssetClass) => {
    setFormClass(nextClass);
    if (nextClass === 'STOCK') {
      setFormUnit('CP');
      if (formPlatform === 'PHYSICAL_GOLD' || formPlatform === 'ZALOPAY') setFormPlatform('VPS');
      setFormCode('');
      setFormName('');
      setFormQty('1000');
      setFormAvgBuy('25000');
    } else if (nextClass === 'FUND') {
      setFormUnit('CCQ');
      if (formPlatform === 'PHYSICAL_GOLD') setFormPlatform('ZALOPAY');
      setFormCode('VESAF');
      setFormName(wealthFeed.prices.funds.VESAF?.name || 'Quỹ mở cổ phiếu VESAF');
      setFormQty('1000');
      setFormAvgBuy(String(Math.round(wealthFeed.prices.funds.VESAF?.nav || 30000)));
    } else if (nextClass === 'GOLD') {
      setFormPlatform('PHYSICAL_GOLD');
      setFormUnit('CHI');
      setFormCode('GOLD_9999');
      setFormName('Vàng nhẫn trơn 9999 (Vật chất)');
      setFormQty('5');
      setFormAvgBuy(String(wealthFeed.prices.gold.ring9999VndPerChi || 8300000));
    } else {
      setFormUnit('VND');
      setFormCode('CASH_VND');
      setFormName('Tiền mặt dự phòng');
      setFormQty('50000000');
      setFormAvgBuy('1');
    }
    setFormManualPrice('0');
    setNameManuallyEdited(false);
    setTickerLookupHint(null);
  };

  useEffect(() => {
    if (!showForm || formClass !== 'STOCK') {
      setStockSuggestions([]);
      setTickerLookupHint(null);
      setTickerLookupLoading(false);
      return;
    }
    const clean = formCode.toUpperCase().replace(/[^A-Z0-9]/g, '').trim();
    if (clean.length < 2) {
      setStockSuggestions([]);
      setTickerLookupHint(null);
      setTickerLookupLoading(false);
      return;
    }

    let cancelled = false;
    const timer = window.setTimeout(async () => {
      setTickerLookupLoading(true);
      try {
        const [searchRes, quoteRes] = await Promise.all([
          fetch(`/api/market/search?q=${encodeURIComponent(clean)}`).then((r) =>
            r.ok ? r.json() : { items: [] }
          ),
          clean.length >= 3
            ? fetch(`/api/market/quote/${encodeURIComponent(clean)}`).then((r) =>
                r.ok ? r.json() : null
              )
            : Promise.resolve(null),
        ]);
        if (cancelled) return;

        const items = Array.isArray(searchRes?.items) ? searchRes.items : [];
        setStockSuggestions(items);

        const exactMatch = items.find(
          (it: { symbol: string; name: string; exchange: string }) => it.symbol === clean
        );
        const resolvedName = quoteRes?.name || exactMatch?.name;
        const resolvedExchange = quoteRes?.exchange || exactMatch?.exchange;
        const resolvedPrice = Number(quoteRes?.price || 0);

        if (resolvedName && resolvedName !== clean) {
          if (!nameManuallyEdited && !editingId) {
            setFormName(resolvedName);
          } else if (!formName.trim()) {
            setFormName(resolvedName);
          }
          setTickerLookupHint(
            resolvedPrice > 0
              ? `${resolvedName} (${resolvedExchange || 'HOSE'}) · Giá hiện tại ${formatVnd(resolvedPrice)}`
              : `${resolvedName} (${resolvedExchange || 'HOSE'})`
          );
        } else if (resolvedPrice > 0) {
          setTickerLookupHint(`Giá khớp hiện tại: ${formatVnd(resolvedPrice)}`);
        } else {
          setTickerLookupHint(null);
        }
      } catch {
        if (!cancelled) setTickerLookupHint(null);
      } finally {
        if (!cancelled) setTickerLookupLoading(false);
      }
    }, 320);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [showForm, formClass, formCode, editingId, nameManuallyEdited]);

  const openAddForm = () => {
    setEditingId(null);
    setShowForm(true);
    setFormClass('STOCK');
    setFormPlatform('VPS');
    setFormCode('');
    setFormName('');
    setFormUnit('CP');
    setFormQty('1000');
    setFormAvgBuy('25000');
    setFormBuyDate(todayIso());
    setFormManualPrice('0');
    setFormNote('');
    setNameManuallyEdited(false);
    setTickerLookupHint(null);
    window.requestAnimationFrame(() => {
      formRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    });
  };

  const openEditForm = (asset: WealthAsset) => {
    setEditingId(asset.id);
    setShowForm(true);
    setFormClass(asset.assetClass);
    setFormPlatform(asset.platform);
    setFormCode(asset.code);
    setFormName(asset.name);
    setFormUnit(asset.unit);
    setFormQty(String(asset.quantity));
    setFormAvgBuy(String(asset.avgBuyPrice));
    setFormBuyDate(asset.buyDate);
    setFormManualPrice(String(asset.manualPrice || 0));
    setFormNote(asset.note);
    setNameManuallyEdited(true);
    setTickerLookupHint(null);
    window.requestAnimationFrame(() => {
      formRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    });
  };

  const handleFundPick = (code: string) => {
    const clean = code.toUpperCase().trim();
    setFormCode(clean);
    const matched = wealthFeed.prices.funds[clean];
    if (matched) {
      setFormName(matched.name);
      setFormUnit('CCQ');
      if (!editingId) setFormAvgBuy(String(Math.round(matched.nav)));
    } else if (['E1VFVN30', 'FUEVFVND', 'FUESSVFL', 'FUEKIV30'].includes(clean)) {
      setFormName(`Chứng chỉ quỹ ETF ${clean}`);
      setFormUnit('CP');
      const liveEtf = wealthFeed.prices.stocks[clean];
      if (liveEtf && !editingId) setFormAvgBuy(String(liveEtf.price));
    }
  };

  const handleGoldPresetPick = (code: string) => {
    const preset = GOLD_PRESETS.find((p) => p.code === code);
    if (!preset) return;
    setFormCode(preset.code);
    setFormName(preset.name);
    setFormUnit(preset.defaultUnit);
    if (!editingId) {
      const refPrice =
        preset.code === 'GOLD_SJC'
          ? preset.defaultUnit === 'LUONG'
            ? wealthFeed.prices.gold.sjcVndPerLuong
            : wealthFeed.prices.gold.sjcVndPerChi
          : preset.code === 'GOLD_WORLD'
            ? preset.defaultUnit === 'LUONG'
              ? wealthFeed.prices.gold.worldVndPerLuong
              : wealthFeed.prices.gold.worldVndPerChi
            : preset.defaultUnit === 'LUONG'
              ? wealthFeed.prices.gold.ring9999VndPerLuong
              : wealthFeed.prices.gold.ring9999VndPerChi;
      setFormAvgBuy(String(refPrice));
    }
  };

  const openAddLotForTicker = (group: ConsolidatedAssetRow) => {
    setEditingId(null);
    setShowImportPanel(false);
    setShowForm(true);
    setFormClass(group.assetClass);
    setFormPlatform(group.platforms[0] ?? 'VPS');
    setFormCode(group.code);
    setFormName(group.name);
    setFormUnit(group.unit);
    setFormQty(group.assetClass === 'GOLD' ? '1' : '100');
    setFormAvgBuy(
      group.assetClass === 'CASH'
        ? '1'
        : String(Math.max(1, Math.round(group.currentPrice || group.weightedAvgBuyPrice)))
    );
    setFormBuyDate(todayIso());
    setFormManualPrice('0');
    setFormNote('');
    setNameManuallyEdited(true);
    setTickerLookupHint(null);
    window.requestAnimationFrame(() => {
      formRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    });
  };

  const handleSubmitForm = async (e: FormEvent) => {
    e.preventDefault();
    const cleanCode = formCode.toUpperCase().replace(/[^A-Z0-9_-]/g, '').trim();
    const qty = Number(formQty);
    const avgBuy = formClass === 'CASH' ? 1 : Number(formAvgBuy);
    const manualPrice = Number(formManualPrice) || 0;
    if (cleanCode.length < 2 || !Number.isFinite(qty) || qty <= 0 || !Number.isFinite(avgBuy) || avgBuy <= 0) {
      return;
    }

    setSubmitting(true);
    try {
      const payload: Omit<WealthAsset, 'id' | 'ownerId'> = {
        assetClass: formClass,
        platform: formPlatform,
        code: cleanCode,
        name: formName.trim() || cleanCode,
        unit: formUnit,
        quantity: qty,
        avgBuyPrice: avgBuy,
        buyDate: formBuyDate || todayIso(),
        manualPrice: manualPrice > 0 ? manualPrice : 0,
        note: formNote.trim(),
      };
      if (editingId) {
        await onUpdateAsset(editingId, payload);
      } else {
        await onAddAsset(payload);
        setRecentJournalNotice({
          code: cleanCode,
          qty,
          unit: formUnit,
          price: avgBuy,
        });
      }
      setShowForm(false);
      setEditingId(null);
    } finally {
      setSubmitting(false);
    }
  };

  const handleExportCsv = () => {
    const header = [
      'Ma',
      'Ten_Tai_San',
      'Loai',
      'San_Luu_Giu',
      'So_Luong',
      'Don_Vi',
      'Gia_Von_TB_VND',
      'Gia_Hien_Tai_VND',
      'Gia_Tri_VND',
      'Lai_Lo_VND',
      'Lai_Lo_Pct',
      'Ngay_Mua',
      'Ghi_Chu',
    ];
    const lines = [
      header.join(','),
      ...computed.rows.map((r) =>
        [
          r.asset.code,
          `"${r.asset.name.replace(/"/g, '""')}"`,
          ASSET_CLASS_LABELS[r.asset.assetClass],
          PLATFORM_LABELS[r.asset.platform],
          r.asset.quantity,
          UNIT_LABELS[r.asset.unit],
          Math.round(r.asset.avgBuyPrice),
          Math.round(r.currentPrice),
          Math.round(r.marketValueVnd),
          Math.round(r.pnlVnd),
          r.pnlPct.toFixed(2),
          r.asset.buyDate,
          `"${r.asset.note.replace(/"/g, '""')}"`,
        ].join(',')
      ),
    ];
    const blob = new Blob(['\uFEFF' + lines.join('\n')], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `vietstock-tong-tai-san-${todayIso()}.csv`;
    link.click();
    URL.revokeObjectURL(url);
  };

  const handleExcelFileChange = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setImportError(null);
    setImportPreview(null);
    try {
      const parsed = await parseWealthExcelFile(file);
      let livePriceSuspectedCount = 0;
      let livePriceCheckedCount = 0;

      // Auto-resolve missing Vietnamese names for stocks/funds left blank in Excel
      const enrichedRows = await Promise.all(
        parsed.validRows.map(async (row) => {
          let nextRow = row;
          let livePrice = 0;

          if (row.assetClass === 'FUND') {
            const matchedFund = wealthFeed.prices.funds[row.code.toUpperCase()];
            if (matchedFund?.nav) livePrice = matchedFund.nav;
            if ((!row.name || row.name === row.code) && matchedFund?.name) {
              nextRow = { ...row, name: matchedFund.name };
            }
          } else if (row.assetClass === 'STOCK') {
            livePrice =
              marketStockPrices[row.code.toUpperCase()] ||
              wealthFeed.prices.stocks[row.code.toUpperCase()]?.price ||
              0;
            if (!row.name || row.name === row.code || livePrice <= 0) {
              try {
                const r = await fetch(`/api/market/quote/${encodeURIComponent(row.code)}`);
                if (r.ok) {
                  const q = await r.json();
                  if (q?.price > 0) livePrice = Number(q.price);
                  if ((!row.name || row.name === row.code) && q?.name && q.name !== row.code) {
                    nextRow = { ...row, name: String(q.name) };
                  }
                }
              } catch {
                // keep ticker fallback
              }
            }
          }

          if (
            (row.assetClass === 'STOCK' || row.assetClass === 'FUND') &&
            row.quantity >= 10 &&
            livePrice > 0
          ) {
            livePriceCheckedCount += 1;
            const impliedUnit = row.avgBuyPrice / row.quantity;
            if (
              row.avgBuyPrice >= livePrice * 8 &&
              impliedUnit >= livePrice * 0.1 &&
              impliedUnit <= livePrice * 10
            ) {
              livePriceSuspectedCount += 1;
            }
          }
          return nextRow;
        })
      );

      let finalMode: ExcelCostMode = parsed.detectedCostMode;
      let finalReason = parsed.detectedCostReason;
      if (
        finalMode === 'UNIT_PRICE' &&
        livePriceCheckedCount > 0 &&
        livePriceSuspectedCount >= Math.ceil(livePriceCheckedCount * 0.5)
      ) {
        finalMode = 'TOTAL_COST';
        finalReason =
          'Đối chiếu với giá thị trường trực tuyến cho thấy cột Giá vốn trong file là Tổng số tiền vốn nên hệ thống đã tự bật chế độ chia cho Số lượng.';
      }

      setImportCostMode(finalMode);
      setImportPreview({
        ...parsed,
        validRows: enrichedRows,
        detectedCostMode: finalMode,
        detectedCostReason: finalReason,
      });
    } catch (err) {
      setImportError(
        err instanceof Error ? err.message : 'Không thể đọc file Excel. Vui lòng kiểm tra lại định dạng.'
      );
    } finally {
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const handleConfirmExcelImport = async () => {
    if (!importPreview || previewRowsEffective.length === 0) return;
    setImporting(true);
    try {
      await onImportAssets(previewRowsEffective, { mergeExisting: importMergeExisting });
      setImportPreview(null);
      setImportError(null);
      setShowImportPanel(false);
    } finally {
      setImporting(false);
    }
  };

  const handleRepairTotalCostAssets = async () => {
    if (suspectedTotalCostRows.length === 0) return;
    setRepairingCost(true);
    try {
      const fixedRows = suspectedTotalCostRows.map((r) => ({
        assetClass: r.asset.assetClass,
        platform: r.asset.platform,
        code: r.asset.code,
        name: r.asset.name,
        unit: r.asset.unit,
        quantity: r.asset.quantity,
        avgBuyPrice: Math.max(1, Math.round(r.asset.avgBuyPrice / r.asset.quantity)),
        buyDate: r.asset.buyDate,
        manualPrice: r.asset.manualPrice,
        note: r.asset.note,
      }));
      await onImportAssets(fixedRows, { mergeExisting: true });
    } finally {
      setRepairingCost(false);
    }
  };

  const handleRunAiReview = async (overrideMode?: AiReviewMode, overrideQuestion?: string) => {
    if (computed.rows.length === 0) return;
    const modeToUse = overrideMode ?? aiMode;
    const questionToUse = overrideQuestion !== undefined ? overrideQuestion : aiQuestion;
    if (overrideMode) setAiMode(overrideMode);
    if (overrideQuestion !== undefined) setAiQuestion(overrideQuestion);

    setAiLoading(true);
    setAiError(null);
    try {
      const data = await fetchProtectedJson<AiWealthReviewResponse>('/api/ai/wealth-review', {
        method: 'POST',
        body: {
          mode: modeToUse,
          userQuestion: questionToUse,
          marketContext: {
            regime,
            vnIndex: latestVnIndex,
            usdVnd: wealthFeed.prices.gold.usdVnd,
            goldUsdPerOz: wealthFeed.prices.gold.spotUsdPerOz,
          },
          summary: {
            totalValueVnd: Math.round(computed.totalValueVnd),
            totalCostVnd: Math.round(computed.totalCostVnd),
            totalPnlVnd: Math.round(computed.totalPnlVnd),
            totalPnlPct: Number(computed.totalPnlPct.toFixed(2)),
            defensivePct: Number(computed.defensivePct.toFixed(1)),
            byAssetClass: computed.byAssetClass.map((c) => ({
              label: c.label,
              valueVnd: Math.round(c.valueVnd),
              pct: c.pct,
            })),
            byPlatform: computed.byPlatform
              .filter((p) => p.valueVnd > 0)
              .map((p) => ({
                label: p.label,
                valueVnd: Math.round(p.valueVnd),
                pct: p.pct,
              })),
          },
          assets: allConsolidatedRows.map((g) => ({
            code: g.code,
            name: g.name,
            assetClass: ASSET_CLASS_LABELS[g.assetClass],
            platform: g.platforms.map((p) => PLATFORM_LABELS[p]).join(', '),
            quantity: g.totalQuantity,
            unit: UNIT_LABELS[g.unit],
            avgBuyPrice: Math.round(g.weightedAvgBuyPrice),
            currentPrice: Math.round(g.currentPrice),
            marketValueVnd: Math.round(g.totalMarketValueVnd),
            pnlVnd: Math.round(g.totalPnlVnd),
            pnlPct: Number(g.totalPnlPct.toFixed(2)),
            weightPct: Number(g.weightPct.toFixed(2)),
            buyDate: g.latestBuyDate,
            lotCount: g.lotCount,
          })),
        },
      });
      setAiResult(data);
      saveAiCache('wealth-review', data);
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

  const riskLabelMap: Record<AiWealthReviewResponse['riskLevel'], { text: string; cls: string }> = {
    THAP: { text: 'Rủi ro Thấp', cls: 'text-emerald-700 dark:text-emerald-400' },
    TRUNG_BINH: { text: 'Rủi ro Trung bình', cls: 'text-amber-700 dark:text-amber-400' },
    CAO: { text: 'Rủi ro Cao', cls: 'text-rose-700 dark:text-rose-400' },
    RAT_CAO: { text: 'Rủi ro Rất cao', cls: 'text-rose-700 dark:text-rose-400 font-bold' },
  };

  return (
    <div className="space-y-6">
      {/* Page Header & Actions */}
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
        <div>
          <h1 className="text-xl font-bold tracking-tight text-slate-900 dark:text-slate-100">
            Quản lý Tổng Tài sản &amp; Phản biện AI
          </h1>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
            Hợp nhất cổ phiếu, chứng chỉ quỹ mở/ETF tại VPS, SSI, ZaloPay, TCBS và vàng vật chất; tự động cập nhật giá trực tuyến và tính lãi/lỗ ròng.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => void wealthFeed.refreshPrices(true)}
            disabled={wealthFeed.isFetching}
            className="px-3 py-2 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 inline-flex items-center gap-1.5 disabled:opacity-60"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${wealthFeed.isFetching ? 'animate-spin' : ''}`} />
            Cập nhật giá ({wealthFeed.fetchedAtLabel})
          </button>
          <button
            type="button"
            onClick={() => {
              setShowImportPanel((v) => !v);
              setShowForm(false);
            }}
            className="px-3 py-2 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 inline-flex items-center gap-1.5"
          >
            <Upload className="w-3.5 h-3.5" />
            Import Excel
          </button>
          <button
            type="button"
            onClick={handleExportCsv}
            className="px-3 py-2 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 inline-flex items-center gap-1.5"
          >
            <Download className="w-3.5 h-3.5" />
            Xuất CSV
          </button>
        </div>
      </div>

      {/* Excel Import Panel */}
      {showImportPanel && (
        <div className="rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 p-5 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-200 dark:border-slate-800 pb-3">
            <div className="space-y-0.5">
              <div className="flex items-center gap-2">
                <FileSpreadsheet className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  Import Danh mục Tài sản từ Excel (.xlsx, .xls, .csv)
                </h3>
              </div>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Hỗ trợ tự nhận diện cột tiếng Việt/Anh (Mã, Tên, Loại, Sàn VPS/SSI/ZaloPay/TCBS/Vàng, Số lượng, Đơn vị, Giá vốn, Ngày mua). Tối đa 100 dòng/lần.
              </p>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={downloadWealthExcelTemplate}
                className="px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 inline-flex items-center gap-1.5"
              >
                <Download className="w-3.5 h-3.5" />
                Tải file mẫu (.xlsx)
              </button>
              <button
                type="button"
                onClick={() => {
                  setShowImportPanel(false);
                  setImportPreview(null);
                  setImportError(null);
                }}
                className="p-1.5 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
                aria-label="Đóng bảng Import Excel"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>

          <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
            <div className="flex flex-wrap items-center gap-3">
              <input
                ref={fileInputRef}
                type="file"
                accept=".xlsx,.xls,.csv"
                onChange={(e) => void handleExcelFileChange(e)}
                className="hidden"
                id="wealth-excel-upload"
              />
              <label
                htmlFor="wealth-excel-upload"
                className="cursor-pointer px-4 py-2 text-xs font-semibold rounded-lg bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900 hover:opacity-90 inline-flex items-center gap-2"
              >
                <Upload className="w-3.5 h-3.5" />
                Chọn file Excel từ máy
              </label>
              <span className="text-xs text-slate-500 dark:text-slate-400">
                {importPreview
                  ? `Đã đọc: ${importPreview.fileName} (${importPreview.validRows.length} dòng hợp lệ / ${importPreview.totalRows} dòng)`
                  : 'Hoặc tải file mẫu .xlsx rồi điền danh mục của bạn và tải lên.'}
              </span>
            </div>

            <label className="inline-flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={importMergeExisting}
                onChange={(e) => setImportMergeExisting(e.target.checked)}
                className="rounded border-slate-300 dark:border-slate-700"
              />
              <span>Cập nhật nếu trùng Mã + Sàn (bỏ chọn để thêm mới tất cả)</span>
            </label>
          </div>

          {importError && (
            <div className="rounded-lg border border-rose-200 dark:border-rose-900 bg-rose-50/70 dark:bg-rose-950/30 p-3 flex items-start gap-2 text-xs text-rose-800 dark:text-rose-300">
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{importError}</span>
            </div>
          )}

          {importPreview && importPreview.issues.length > 0 && (
            <div className="rounded-lg border border-amber-200 dark:border-amber-900 bg-amber-50/60 dark:bg-amber-950/20 p-3 space-y-1 text-xs text-amber-800 dark:text-amber-300">
              <p className="font-semibold">
                Có {importPreview.issues.length} dòng không hợp lệ sẽ được bỏ qua:
              </p>
              <ul className="list-disc pl-4 space-y-0.5 max-h-24 overflow-y-auto">
                {importPreview.issues.map((iss, i) => (
                  <li key={i}>
                    Dòng {iss.rowNumber}: {iss.message}
                  </li>
                ))}
              </ul>
            </div>
          )}

          {importPreview && previewRowsEffective.length > 0 && (
            <div className="space-y-3">
              {/* Cost Interpretation Mode Switch (Unit Price vs Total Cost) */}
              <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/50 p-3 space-y-2.5">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                    Ý nghĩa cột Giá vốn trong file Excel của bạn:
                  </span>
                  <div className="inline-flex rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 p-0.5 text-xs">
                    <button
                      type="button"
                      onClick={() => setImportCostMode('UNIT_PRICE')}
                      className={`px-2.5 py-1 rounded-md font-medium transition-colors ${
                        importCostMode === 'UNIT_PRICE'
                          ? 'bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900'
                          : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                      }`}
                    >
                      Đơn giá TB / 1 đơn vị
                    </button>
                    <button
                      type="button"
                      onClick={() => setImportCostMode('TOTAL_COST')}
                      className={`px-2.5 py-1 rounded-md font-medium transition-colors ${
                        importCostMode === 'TOTAL_COST'
                          ? 'bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900'
                          : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                      }`}
                    >
                      Tổng giá vốn (tự chia Số lượng)
                    </button>
                  </div>
                </div>

                {importPreview.detectedCostReason && (
                  <div className="flex items-start gap-2 text-xs text-amber-800 dark:text-amber-300">
                    <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                    <span>{importPreview.detectedCostReason}</span>
                  </div>
                )}
              </div>

              <div className="overflow-x-auto rounded-lg border border-slate-200 dark:border-slate-800 max-h-64 overflow-y-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead className="sticky top-0 bg-slate-50 dark:bg-slate-950 border-b border-slate-200 dark:border-slate-800 text-[11px] font-semibold text-slate-500">
                    <tr>
                      <th className="py-2 px-3">Mã</th>
                      <th className="py-2 px-3">Tên tài sản</th>
                      <th className="py-2 px-3">Loại</th>
                      <th className="py-2 px-3">Sàn</th>
                      <th className="py-2 px-3 text-right">Số lượng</th>
                      <th className="py-2 px-3 text-right">Giá vốn TB (đ/đv)</th>
                      <th className="py-2 px-3 text-right">Tổng vốn gốc</th>
                      <th className="py-2 px-3">Ngày mua</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {previewRowsEffective.map((row, idx) => (
                      <tr key={`${row.code}-${row.platform}-${idx}`}>
                        <td className="py-2 px-3 font-mono font-bold text-slate-900 dark:text-slate-100">
                          {row.code}
                        </td>
                        <td className="py-2 px-3 text-slate-700 dark:text-slate-300 max-w-[180px] truncate">
                          {row.name}
                        </td>
                        <td className="py-2 px-3 text-slate-600 dark:text-slate-400">
                          {ASSET_CLASS_LABELS[row.assetClass]}
                        </td>
                        <td className="py-2 px-3 text-slate-700 dark:text-slate-300">
                          {PLATFORM_LABELS[row.platform]}
                        </td>
                        <td className="py-2 px-3 text-right font-mono tabular-nums">
                          {row.quantity.toLocaleString('en-US')} {UNIT_LABELS[row.unit]}
                        </td>
                        <td className="py-2 px-3 text-right font-mono tabular-nums font-medium text-slate-900 dark:text-slate-100">
                          {formatExactVnd(row.avgBuyPrice)}
                        </td>
                        <td className="py-2 px-3 text-right font-mono tabular-nums text-slate-700 dark:text-slate-300">
                          {formatExactVnd(row.quantity * row.avgBuyPrice)}
                        </td>
                        <td className="py-2 px-3 font-mono text-slate-500">{row.buyDate}</td>
                      </tr>
                    ))}
                  </tbody>
                  <tfoot className="bg-slate-50 dark:bg-slate-950 border-t border-slate-200 dark:border-slate-800 font-semibold">
                    <tr>
                      <td colSpan={6} className="py-2 px-3 text-slate-700 dark:text-slate-300">
                        Tổng vốn gốc dự kiến ({previewRowsEffective.length} tài sản)
                      </td>
                      <td className="py-2 px-3 text-right font-mono tabular-nums text-slate-900 dark:text-slate-100">
                        {formatExactVnd(previewTotalCostVnd)}
                      </td>
                      <td className="py-2 px-3" />
                    </tr>
                  </tfoot>
                </table>
              </div>

              <div className="flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setImportPreview(null);
                    setImportError(null);
                  }}
                  className="px-3.5 py-2 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800"
                >
                  Chọn file khác
                </button>
                <button
                  type="button"
                  disabled={importing}
                  onClick={() => void handleConfirmExcelImport()}
                  className="px-4 py-2 text-xs font-semibold rounded-lg bg-emerald-700 text-white hover:bg-emerald-800 disabled:opacity-60"
                >
                  {importing
                    ? 'Đang nhập dữ liệu...'
                    : `Xác nhận Import (${previewRowsEffective.length} tài sản)`}
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Cloud Empty Prompt for newly signed-in user */}
      {isAuthenticated && !loadingCloud && assets.length === 0 && (
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="space-y-1">
            <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Tài khoản đám mây của bạn chưa có bản ghi Tổng tài sản nào
            </p>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Bạn có thể bấm &ldquo;Thêm tài sản&rdquo; để tự nhập danh mục thật, hoặc nạp nhanh bộ dữ liệu mẫu (VPS, SSI, ZaloPay, TCBS, Vàng vật chất) để trải nghiệm.
            </p>
          </div>
          <button
            type="button"
            onClick={() => void onSeedDemoToCloud()}
            className="px-4 py-2 text-xs font-medium rounded-lg bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900 hover:opacity-90 whitespace-nowrap shrink-0"
          >
            Nạp danh mục mẫu lên đám mây
          </button>
        </div>
      )}

      {/* Live Reference Ticker Bar (Gold & Mutual Funds Feed) */}
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-4 py-3 flex flex-wrap items-center justify-between gap-x-6 gap-y-2 text-xs">
        <div className="flex flex-wrap items-center gap-x-6 gap-y-1.5">
          <div>
            <span className="text-slate-500 dark:text-slate-400 mr-1.5">Vàng SJC (Mua / Bán):</span>
            <span className="font-mono tabular-nums font-semibold text-slate-900 dark:text-slate-100">
              {(wealthFeed.prices.gold.sjcVndPerLuong / 1_000_000).toLocaleString('vi-VN', {
                minimumFractionDigits: 1,
                maximumFractionDigits: 1,
              })}
              {' – '}
              {(wealthFeed.prices.gold.sjcSellVndPerLuong / 1_000_000).toLocaleString('vi-VN', {
                minimumFractionDigits: 1,
                maximumFractionDigits: 1,
              })}{' '}
              tr/lượng
            </span>
          </div>
          <div>
            <span className="text-slate-500 dark:text-slate-400 mr-1.5">Nhẫn 9999 (Mua / Bán):</span>
            <span className="font-mono tabular-nums font-semibold text-slate-900 dark:text-slate-100">
              {(wealthFeed.prices.gold.ring9999VndPerChi / 1_000_000).toLocaleString('vi-VN', {
                minimumFractionDigits: 2,
                maximumFractionDigits: 2,
              })}
              {' – '}
              {(wealthFeed.prices.gold.ring9999SellVndPerChi / 1_000_000).toLocaleString('vi-VN', {
                minimumFractionDigits: 2,
                maximumFractionDigits: 2,
              })}{' '}
              tr/chỉ
            </span>
          </div>
          <div>
            <span className="text-slate-500 dark:text-slate-400 mr-1.5">XAU/USD:</span>
            <span className="font-mono tabular-nums font-medium text-slate-800 dark:text-slate-200">
              ${wealthFeed.prices.gold.spotUsdPerOz.toLocaleString('en-US')}/oz
            </span>
            <span
              className={`ml-1 font-mono tabular-nums ${
                wealthFeed.prices.gold.changePct >= 0
                  ? 'text-emerald-600 dark:text-emerald-400'
                  : 'text-rose-600 dark:text-rose-400'
              }`}
            >
              ({formatPct(wealthFeed.prices.gold.changePct)})
            </span>
          </div>
          <div>
            <span className="text-slate-500 dark:text-slate-400 mr-1.5">Quỹ mở Fmarket:</span>
            <span className="font-mono tabular-nums font-semibold text-slate-900 dark:text-slate-100">
              {wealthFeed.prices.fundList.length} quỹ trực tuyến
            </span>
          </div>
        </div>
        {wealthFeed.error && (
          <span className="text-amber-600 dark:text-amber-400 text-[11px]">{wealthFeed.error}</span>
        )}
      </div>

      {/* Top 4 KPI Summary Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
          <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
            Tổng Giá trị Hiện tại (VNĐ)
          </p>
          <p className="text-xl sm:text-2xl font-bold font-mono tabular-nums text-slate-900 dark:text-slate-100 mt-1.5">
            {formatExactVnd(computed.totalValueVnd)}
          </p>
          <p className="text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400 mt-1">
            ~{formatVndCompact(computed.totalValueVnd)} · {computed.rows.length} khoản mục
          </p>
        </div>

        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
          <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
            Tổng Giá trị Vốn Gốc (VNĐ)
          </p>
          <p className="text-xl sm:text-2xl font-bold font-mono tabular-nums text-slate-900 dark:text-slate-100 mt-1.5">
            {formatExactVnd(computed.totalCostVnd)}
          </p>
          <p className="text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400 mt-1">
            ~{formatVndCompact(computed.totalCostVnd)}
          </p>
        </div>

        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
          <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
            Tổng Lãi / Lỗ Dự tính (VNĐ)
          </p>
          <p
            className={`text-xl sm:text-2xl font-bold font-mono tabular-nums mt-1.5 ${
              computed.totalPnlVnd >= 0
                ? 'text-emerald-600 dark:text-emerald-400'
                : 'text-rose-600 dark:text-rose-400'
            }`}
          >
            {formatSignedExactVnd(computed.totalPnlVnd)}
          </p>
          <p
            className={`text-[11px] font-mono tabular-nums mt-1 ${
              computed.totalPnlPct >= 0
                ? 'text-emerald-600 dark:text-emerald-400'
                : 'text-rose-600 dark:text-rose-400'
            }`}
          >
            {formatPct(computed.totalPnlPct)} trên tổng vốn gốc
          </p>
        </div>

        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
          <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
            Tài sản Phòng thủ (Vàng + Quỹ TP + Tiền)
          </p>
          <p className="text-xl sm:text-2xl font-bold font-mono tabular-nums text-slate-900 dark:text-slate-100 mt-1.5">
            {computed.defensivePct.toFixed(1)}%
          </p>
          <p className="text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400 mt-1">
            {formatExactVnd(computed.defensiveVnd)} đ · Cổ phiếu &amp; Quỹ CP:{' '}
            {(100 - computed.defensivePct).toFixed(1)}%
          </p>
        </div>
      </div>

      {/* Allocation Breakdown: Asset Class vs Platform */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {/* By Asset Class */}
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-4">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Cơ cấu theo Loại Tài sản
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Tỷ trọng % và hiệu suất lãi/lỗ từng lớp tài sản
              </p>
            </div>
          </div>

          <div className="h-44 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart
                data={computed.byAssetClass.filter((d) => d.valueVnd > 0)}
                layout="vertical"
                margin={{ top: 4, right: 20, left: 10, bottom: 4 }}
              >
                <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" horizontal={false} />
                <XAxis
                  type="number"
                  domain={[0, 100]}
                  tickFormatter={(v) => `${v}%`}
                  tick={{ fontSize: 11, fill: '#64748b' }}
                />
                <YAxis
                  type="category"
                  dataKey="label"
                  width={120}
                  tick={{ fontSize: 11, fill: '#475569' }}
                />
                <Tooltip
                  formatter={(value) => [`${Number(value ?? 0).toFixed(1)}%`, 'Tỷ trọng']}
                  contentStyle={{
                    fontSize: '12px',
                    borderRadius: '8px',
                    borderColor: '#cbd5e1',
                  }}
                />
                <Bar dataKey="pct" radius={[0, 4, 4, 0]} barSize={20}>
                  {computed.byAssetClass
                    .filter((d) => d.valueVnd > 0)
                    .map((entry) => (
                      <Cell key={entry.key} fill={entry.color} />
                    ))}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>

          <div className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
            {computed.byAssetClass.map((item) => (
              <div key={item.key} className="py-2 flex items-center justify-between gap-3">
                <div className="flex items-center gap-2 min-w-0">
                  <span
                    className="w-2.5 h-2.5 rounded-sm shrink-0"
                    style={{ backgroundColor: item.color }}
                  />
                  <span className="font-medium text-slate-800 dark:text-slate-200 truncate">
                    {item.label}
                  </span>
                  <span className="text-slate-400 font-mono tabular-nums">({item.count})</span>
                </div>
                <div className="flex items-center gap-4 font-mono tabular-nums shrink-0">
                  <span className="text-slate-900 dark:text-slate-100 font-medium">
                    {formatExactVnd(item.valueVnd)}
                  </span>
                  <span className="w-12 text-right text-slate-500 dark:text-slate-400">
                    {item.pct.toFixed(1)}%
                  </span>
                  <span
                    className={`w-16 text-right ${
                      item.pnlPct >= 0
                        ? 'text-emerald-600 dark:text-emerald-400'
                        : 'text-rose-600 dark:text-rose-400'
                    }`}
                  >
                    {item.costVnd > 0 ? formatPct(item.pnlPct) : '—'}
                  </span>
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* By Platform */}
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-4">
          <div>
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Phân bổ theo Sàn &amp; Nơi Lưu giữ
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Theo dõi tập trung tài sản tại VPS, SSI, ZaloPay, TCBS và Vàng vật chất
            </p>
          </div>

          <div className="h-44 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart
                data={computed.byPlatform.filter((d) => d.valueVnd > 0)}
                layout="vertical"
                margin={{ top: 4, right: 20, left: 10, bottom: 4 }}
              >
                <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" horizontal={false} />
                <XAxis
                  type="number"
                  domain={[0, 100]}
                  tickFormatter={(v) => `${v}%`}
                  tick={{ fontSize: 11, fill: '#64748b' }}
                />
                <YAxis
                  type="category"
                  dataKey="label"
                  width={100}
                  tick={{ fontSize: 11, fill: '#475569' }}
                />
                <Tooltip
                  formatter={(value) => [`${Number(value ?? 0).toFixed(1)}%`, 'Tỷ trọng']}
                  contentStyle={{
                    fontSize: '12px',
                    borderRadius: '8px',
                    borderColor: '#cbd5e1',
                  }}
                />
                <Bar dataKey="pct" radius={[0, 4, 4, 0]} barSize={20}>
                  {computed.byPlatform
                    .filter((d) => d.valueVnd > 0)
                    .map((entry) => (
                      <Cell key={entry.key} fill={entry.color} />
                    ))}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>

          <div className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
            {computed.byPlatform.map((item) => (
              <div key={item.key} className="py-2 flex items-center justify-between gap-3">
                <div className="flex items-center gap-2 min-w-0">
                  <span
                    className="w-2.5 h-2.5 rounded-sm shrink-0"
                    style={{ backgroundColor: item.color }}
                  />
                  <span className="font-medium text-slate-800 dark:text-slate-200 truncate">
                    {item.label}
                  </span>
                  <span className="text-slate-400 font-mono tabular-nums">({item.count})</span>
                </div>
                <div className="flex items-center gap-4 font-mono tabular-nums shrink-0">
                  <span className="text-slate-900 dark:text-slate-100 font-medium">
                    {formatExactVnd(item.valueVnd)}
                  </span>
                  <span className="w-12 text-right text-slate-500 dark:text-slate-400">
                    {item.pct.toFixed(1)}%
                  </span>
                  <span
                    className={`w-24 text-right ${
                      item.pnlVnd >= 0
                        ? 'text-emerald-600 dark:text-emerald-400'
                        : 'text-rose-600 dark:text-rose-400'
                    }`}
                  >
                    {item.costVnd > 0 ? formatSignedExactVnd(item.pnlVnd) : '—'}
                  </span>
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Add / Edit Asset Form */}
      {showForm && (
        <form
          ref={formRef}
          onSubmit={handleSubmitForm}
          className="rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 p-5 space-y-4"
        >
          <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 pb-3">
            <div>
              <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                {editingId ? 'Chỉnh sửa khoản mục tài sản' : 'Thêm tài sản mới vào Tổng danh mục'}
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Để trống hoặc nhập 0 ở ô Giá thị trường tự nhập để hệ thống tự động lấy giá trực tuyến.
              </p>
            </div>
            <button
              type="button"
              onClick={() => {
                setShowForm(false);
                setEditingId(null);
              }}
              className="p-1.5 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
              aria-label="Đóng biểu mẫu"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
            <label className="space-y-1">
              <span className="font-medium text-slate-700 dark:text-slate-300">Loại tài sản</span>
              <select
                value={formClass}
                onChange={(e) => resetFormForClass(e.target.value as AssetClass)}
                className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100"
              >
                <option value="STOCK">Cổ phiếu (HOSE / HNX / UPCoM)</option>
                <option value="FUND">Chứng chỉ quỹ mở / ETF</option>
                <option value="GOLD">Vàng vật chất (SJC / Nhẫn 9999)</option>
                <option value="CASH">Tiền mặt / Tiết kiệm</option>
              </select>
            </label>

            <label className="space-y-1">
              <span className="font-medium text-slate-700 dark:text-slate-300">Sàn / Nơi lưu giữ</span>
              <select
                value={formPlatform}
                onChange={(e) => setFormPlatform(e.target.value as AssetPlatform)}
                className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100"
              >
                <option value="VPS">VPS</option>
                <option value="SSI">SSI</option>
                <option value="ZALOPAY">ZaloPay</option>
                <option value="TCBS">TCBS</option>
                <option value="PHYSICAL_GOLD">Vàng vật chất (Tự lưu giữ)</option>
                <option value="OTHER">Ngân hàng / Nơi khác</option>
              </select>
            </label>

            {formClass === 'FUND' ? (
              <label className="space-y-1">
                <span className="font-medium text-slate-700 dark:text-slate-300">
                  Mã Chứng chỉ quỹ / ETF
                </span>
                <input
                  type="text"
                  list="vn-fmarket-funds"
                  value={formCode}
                  onChange={(e) => handleFundPick(e.target.value)}
                  placeholder="VD: VESAF, DCDS, VFF, E1VFVN30"
                  required
                  className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 font-mono uppercase"
                />
                <datalist id="vn-fmarket-funds">
                  {wealthFeed.prices.fundList.map((f) => (
                    <option key={f.code} value={f.code}>
                      {f.code} — {f.name} (NAV {formatVnd(f.nav)})
                    </option>
                  ))}
                  <option value="E1VFVN30">E1VFVN30 — ETF DCVFMVN30</option>
                  <option value="FUEVFVND">FUEVFVND — ETF VNDiamond</option>
                  <option value="FUESSVFL">FUESSVFL — ETF VNFIN Lead</option>
                </datalist>
              </label>
            ) : formClass === 'GOLD' ? (
              <label className="space-y-1">
                <span className="font-medium text-slate-700 dark:text-slate-300">Loại Vàng vật chất</span>
                <select
                  value={formCode}
                  onChange={(e) => handleGoldPresetPick(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                >
                  {GOLD_PRESETS.map((p) => (
                    <option key={p.code} value={p.code}>
                      {p.name}
                    </option>
                  ))}
                </select>
              </label>
            ) : (
              <label className="space-y-1">
                <span className="font-medium text-slate-700 dark:text-slate-300">
                  {formClass === 'STOCK' ? 'Mã Cổ phiếu' : 'Mã khoản mục'}
                </span>
                <input
                  type="text"
                  list={formClass === 'STOCK' ? 'vn-stock-suggestions' : undefined}
                  value={formCode}
                  onChange={(e) => {
                    const nextCode = e.target.value.toUpperCase();
                    setFormCode(nextCode);
                    setNameManuallyEdited(false);
                    const matched = stockSuggestions.find((s) => s.symbol === nextCode.trim());
                    if (matched) setFormName(matched.name);
                  }}
                  placeholder={formClass === 'STOCK' ? 'VD: BID, FPT, MBB, VCB' : 'CASH_VND'}
                  required
                  className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 font-mono uppercase"
                />
                {formClass === 'STOCK' && (
                  <datalist id="vn-stock-suggestions">
                    {stockSuggestions.map((s) => (
                      <option key={s.symbol} value={s.symbol}>
                        {s.symbol} — {s.name} ({s.exchange})
                      </option>
                    ))}
                  </datalist>
                )}
              </label>
            )}

            <label className="space-y-1">
              <div className="flex items-center justify-between gap-2">
                <span className="font-medium text-slate-700 dark:text-slate-300">Tên hiển thị</span>
                {tickerLookupLoading && (
                  <span className="text-[10px] text-emerald-600 dark:text-emerald-400">
                    Đang tự động tra tên...
                  </span>
                )}
              </div>
              <input
                type="text"
                value={formName}
                onChange={(e) => {
                  setFormName(e.target.value);
                  setNameManuallyEdited(e.target.value.trim().length > 0);
                }}
                placeholder={
                  formClass === 'STOCK'
                    ? 'Tự động điền khi nhập mã CP (VD: BID → Ngân hàng BIDV)'
                    : 'VD: Quỹ VESAF / Nhẫn 9999'
                }
                className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100"
              />
              {tickerLookupHint && (
                <p className="text-[11px] text-emerald-700 dark:text-emerald-400 truncate">
                  {tickerLookupHint}
                </p>
              )}
            </label>

            <label className="space-y-1">
              <span className="font-medium text-slate-700 dark:text-slate-300">
                Số lượng ({UNIT_LABELS[formUnit]})
              </span>
              <input
                type="number"
                step="any"
                min="0.0001"
                value={formQty}
                onChange={(e) => setFormQty(e.target.value)}
                required
                className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 font-mono tabular-nums"
              />
            </label>

            <label className="space-y-1">
              <span className="font-medium text-slate-700 dark:text-slate-300">Đơn vị tính</span>
              <select
                value={formUnit}
                onChange={(e) => setFormUnit(e.target.value as AssetUnit)}
                className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100"
              >
                <option value="CP">Cổ phiếu / ETF (CP)</option>
                <option value="CCQ">Chứng chỉ quỹ (CCQ)</option>
                <option value="CHI">Chỉ vàng (3,75g)</option>
                <option value="LUONG">Lượng / Cây vàng (10 chỉ)</option>
                <option value="VND">Đồng Việt Nam (VNĐ)</option>
              </select>
            </label>

            <label className="space-y-1">
              <span className="font-medium text-slate-700 dark:text-slate-300">
                Giá mua trung bình (VNĐ/{UNIT_LABELS[formUnit]})
              </span>
              <input
                type="number"
                step="any"
                min="1"
                value={formClass === 'CASH' ? '1' : formAvgBuy}
                onChange={(e) => setFormAvgBuy(e.target.value)}
                disabled={formClass === 'CASH'}
                required
                className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 font-mono tabular-nums disabled:opacity-60"
              />
            </label>

            <label className="space-y-1">
              <span className="font-medium text-slate-700 dark:text-slate-300">
                Giá hiện tại tự nhập (0 = Tự động)
              </span>
              <input
                type="number"
                step="any"
                min="0"
                value={formManualPrice}
                onChange={(e) => setFormManualPrice(e.target.value)}
                placeholder="0 để lấy giá trực tuyến"
                className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 font-mono tabular-nums"
              />
            </label>

            <label className="space-y-1">
              <span className="font-medium text-slate-700 dark:text-slate-300">Ngày mua</span>
              <input
                type="date"
                value={formBuyDate}
                onChange={(e) => setFormBuyDate(e.target.value)}
                required
                className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 font-mono"
              />
            </label>

            <label className="space-y-1 sm:col-span-2 lg:col-span-3">
              <span className="font-medium text-slate-700 dark:text-slate-300">
                Ghi chú mục tiêu / lý do nắm giữ
              </span>
              <input
                type="text"
                value={formNote}
                onChange={(e) => setFormNote(e.target.value)}
                placeholder="VD: Mua tích sản hàng tháng trên ZaloPay, mục tiêu nắm giữ >2 năm..."
                className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100"
              />
            </label>
          </div>

          <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
            <button
              type="button"
              onClick={() => {
                setShowForm(false);
                setEditingId(null);
              }}
              className="px-3.5 py-2 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800"
            >
              Hủy
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="px-4 py-2 text-xs font-medium rounded-lg bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900 hover:opacity-90 disabled:opacity-60"
            >
              {submitting
                ? 'Đang lưu...'
                : editingId
                  ? 'Lưu thay đổi'
                  : 'Thêm vào Tổng Tài sản'}
            </button>
          </div>
        </form>
      )}

      {/* One-Click Auto-Repair Banner when existing assets have Total Cost entered as Unit Price */}
      {suspectedTotalCostRows.length > 0 && (
        <div className="rounded-xl border border-amber-300 dark:border-amber-800 bg-amber-50/80 dark:bg-amber-950/30 p-4 flex flex-col md:flex-row md:items-center justify-between gap-3">
          <div className="flex items-start gap-2.5 text-xs text-amber-900 dark:text-amber-200">
            <AlertTriangle className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
            <div className="space-y-0.5">
              <p className="font-semibold">
                Phát hiện {suspectedTotalCostRows.length} tài sản đang nhập &ldquo;Tổng giá vốn&rdquo; vào ô &ldquo;Giá vốn TB / 1 đơn vị&rdquo;
              </p>
              <p className="text-amber-800/90 dark:text-amber-300/90 leading-relaxed">
                Ví dụ: <strong>{suspectedTotalCostRows[0].asset.code}</strong> ({suspectedTotalCostRows[0].asset.quantity.toLocaleString('en-US')} {UNIT_LABELS[suspectedTotalCostRows[0].asset.unit]}) đang ghi Giá vốn TB{' '}
                <span className="font-mono">{formatExactVnd(suspectedTotalCostRows[0].asset.avgBuyPrice)}</span> thay vì{' '}
                <span className="font-mono font-semibold">
                  {formatExactVnd(Math.round(suspectedTotalCostRows[0].asset.avgBuyPrice / suspectedTotalCostRows[0].asset.quantity))}
                </span>
                /{UNIT_LABELS[suspectedTotalCostRows[0].asset.unit]}, khiến Tổng vốn gốc và Lãi/Lỗ bị nhân lên gấp nhiều lần.
              </p>
            </div>
          </div>
          <button
            type="button"
            disabled={repairingCost}
            onClick={() => void handleRepairTotalCostAssets()}
            className="px-3.5 py-2 text-xs font-semibold rounded-lg bg-amber-600 text-white hover:bg-amber-700 disabled:opacity-60 whitespace-nowrap shrink-0"
          >
            {repairingCost
              ? 'Đang quy đổi...'
              : `Sửa ngay (${suspectedTotalCostRows.length} tài sản)`}
          </button>
        </div>
      )}

      {/* Filterable Asset Ledger: Tab 1 Consolidated Summary vs Tab 2 Reconciliation Journal */}
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
        {/* Primary Ledger View Tabs */}
        <div className="px-4 pt-3 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3 bg-slate-50/60 dark:bg-slate-950/30">
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => setLedgerTab('SUMMARY')}
              className={`px-3.5 py-2 text-xs font-semibold border-b-2 transition-colors inline-flex items-center gap-1.5 ${
                ledgerTab === 'SUMMARY'
                  ? 'border-slate-900 dark:border-slate-100 text-slate-900 dark:text-slate-100'
                  : 'border-transparent text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
              }`}
            >
              <Layers className="w-3.5 h-3.5" />
              Tổng hợp Tài sản Hiện có ({filteredConsolidatedRows.length} mã)
            </button>
            <button
              type="button"
              onClick={() => setLedgerTab('JOURNAL')}
              className={`px-3.5 py-2 text-xs font-semibold border-b-2 transition-colors inline-flex items-center gap-1.5 ${
                ledgerTab === 'JOURNAL'
                  ? 'border-slate-900 dark:border-slate-100 text-slate-900 dark:text-slate-100'
                  : 'border-transparent text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
              }`}
            >
              <ClipboardList className="w-3.5 h-3.5" />
              Nhật ký Ghi chép &amp; Đối chiếu ({filteredRows.length} đợt)
            </button>
          </div>

          <button
            type="button"
            onClick={() => {
              setShowImportPanel(false);
              if (showForm && !editingId) {
                setShowForm(false);
              } else {
                openAddForm();
              }
            }}
            className="mb-2 px-3 py-1.5 text-xs font-medium rounded-lg bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900 hover:opacity-90 inline-flex items-center gap-1.5 whitespace-nowrap"
          >
            <Plus className="w-3.5 h-3.5" />
            Thêm tài sản / Đợt mua
          </button>
        </div>

        {/* Inline Notice after logging a new buy lot */}
        {recentJournalNotice && (
          <div className="px-4 py-2.5 border-b border-emerald-200 dark:border-emerald-900/60 bg-emerald-50/70 dark:bg-emerald-950/30 flex flex-wrap items-center justify-between gap-2 text-xs text-emerald-900 dark:text-emerald-200">
            <span>
              Đã ghi nhận đợt mua{' '}
              <strong className="font-mono">
                {recentJournalNotice.qty.toLocaleString('en-US')} {UNIT_LABELS[recentJournalNotice.unit]} {recentJournalNotice.code}
              </strong>{' '}
              (giá {formatExactVnd(recentJournalNotice.price)} đ) vào <strong>Nhật ký Ghi chép</strong> và tự động tính lại Giá TB trên bảng Tổng hợp.
            </span>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => {
                  setJournalCodeFilter(recentJournalNotice.code);
                  setLedgerTab('JOURNAL');
                  setRecentJournalNotice(null);
                }}
                className="font-semibold underline underline-offset-2 hover:opacity-80"
              >
                Xem Nhật ký đối chiếu
              </button>
              <button
                type="button"
                onClick={() => setRecentJournalNotice(null)}
                className="p-0.5 opacity-70 hover:opacity-100"
                aria-label="Đóng thông báo"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        )}

        {/* Platform & Search Filters */}
        <div className="p-4 border-b border-slate-200 dark:border-slate-800 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-1.5">
            {(
              [
                ['ALL', 'Tất cả sàn'],
                ['VPS', 'VPS'],
                ['SSI', 'SSI'],
                ['ZALOPAY', 'ZaloPay'],
                ['TCBS', 'TCBS'],
                ['PHYSICAL_GOLD', 'Vàng vật chất'],
              ] as const
            ).map(([val, label]) => (
              <button
                key={val}
                type="button"
                onClick={() => setPlatformFilter(val)}
                className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors ${
                  platformFilter === val
                    ? 'bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900'
                    : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <select
              value={classFilter}
              onChange={(e) => setClassFilter(e.target.value as 'ALL' | AssetClass)}
              className="px-3 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-800 dark:text-slate-200"
              aria-label="Lọc theo loại tài sản"
            >
              <option value="ALL">Mọi loại tài sản</option>
              <option value="STOCK">Cổ phiếu</option>
              <option value="FUND">Chứng chỉ quỹ / ETF</option>
              <option value="GOLD">Vàng vật chất</option>
              <option value="CASH">Tiền mặt</option>
            </select>

            <input
              type="text"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              placeholder="Tìm mã, tên quỹ, ghi chú..."
              className="px-3 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-800 dark:text-slate-200 w-48"
            />
          </div>
        </div>

        {/* Journal Ticker Filter Pill Strip (when filtering Tab 2 by a specific code) */}
        {ledgerTab === 'JOURNAL' && journalCodeFilter && (
          <div className="px-4 py-2 border-b border-slate-200 dark:border-slate-800 bg-slate-100/80 dark:bg-slate-800/60 flex flex-wrap items-center justify-between gap-2 text-xs">
            <span className="text-slate-700 dark:text-slate-200">
              Đang đối chiếu nhật ký riêng mã{' '}
              <strong className="font-mono text-slate-900 dark:text-slate-100">{journalCodeFilter}</strong>{' '}
              ({journalRows.length} đợt · Tổng KL:{' '}
              <strong className="font-mono tabular-nums">{journalTotals.qty.toLocaleString('en-US')}</strong> · Tổng vốn:{' '}
              <strong className="font-mono tabular-nums">{formatExactVnd(journalTotals.cost)}</strong> đ)
            </span>
            <button
              type="button"
              onClick={() => setJournalCodeFilter(null)}
              className="text-xs font-medium text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-slate-100 underline underline-offset-2"
            >
              Xem toàn bộ nhật ký ({filteredRows.length} đợt)
            </button>
          </div>
        )}

        <div className="px-4 py-2 border-b border-slate-100 dark:border-slate-800/80 bg-slate-50/50 dark:bg-slate-950/30 text-[11px] text-slate-500 dark:text-slate-400 flex flex-wrap items-center justify-between gap-2">
          <span>
            {ledgerTab === 'SUMMARY'
              ? 'Bảng tổng hợp tự động gộp các đợt mua cùng mã (tính Giá TB bình quân gia quyền) · Đơn vị tiền: VNĐ'
              : 'Nhật ký ghi nhận chi tiết từng đợt mua/bổ sung để kiểm tra đối chiếu, chỉnh sửa hoặc xóa từng dòng riêng lẻ'}
          </span>
          <span>Lãi/Lỗ tạm tính theo giá khớp trực tuyến, chưa gồm thuế &amp; phí bán</span>
        </div>

        {/* TAB 1: CONSOLIDATED SUMMARY TABLE BY TICKER */}
        {ledgerTab === 'SUMMARY' ? (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 text-[11px] font-semibold text-slate-500 dark:text-slate-400 bg-slate-50/70 dark:bg-slate-950/40 whitespace-nowrap">
                  <th className="py-2.5 px-3 text-center w-9">STT</th>
                  <th className="py-2.5 px-3">Mã / Tài sản</th>
                  <th className="py-2.5 px-3">Sàn / Số đợt</th>
                  <th className="py-2.5 px-3 text-right">Tổng KL</th>
                  <th className="py-2.5 px-3 text-right">Giá TB</th>
                  <th className="py-2.5 px-3 text-right">Giá trị vốn</th>
                  <th className="py-2.5 px-3 text-right">Giá TT</th>
                  <th className="py-2.5 px-3 text-right">Giá trị TT</th>
                  <th className="py-2.5 px-3 text-right">Lãi/Lỗ dự tính</th>
                  <th className="py-2.5 px-3 text-right">% Lãi/Lỗ</th>
                  <th className="py-2.5 px-3 text-right">Tỷ trọng</th>
                  <th className="py-2.5 px-3 text-right">Thao tác</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {filteredConsolidatedRows.length === 0 ? (
                  <tr>
                    <td colSpan={12} className="py-10 text-center text-slate-500 dark:text-slate-400">
                      Không có khoản mục tài sản nào khớp bộ lọc hiện tại.
                    </td>
                  </tr>
                ) : (
                  <>
                    {/* Top Summary Row matching brokerage statement layout */}
                    <tr className="bg-slate-100/80 dark:bg-slate-800/60 font-mono tabular-nums font-bold text-xs border-b border-slate-200 dark:border-slate-700">
                      <td
                        colSpan={5}
                        className="py-2.5 px-3 text-slate-900 dark:text-slate-100 font-sans tracking-wide"
                      >
                        TỔNG CỘNG ({filteredConsolidatedRows.length} mã · {filteredRows.length} đợt mua)
                      </td>
                      <td className="py-2.5 px-3 text-right whitespace-nowrap text-slate-900 dark:text-slate-100">
                        {formatExactVnd(filteredTotals.cost)}
                      </td>
                      <td className="py-2.5 px-3" />
                      <td className="py-2.5 px-3 text-right whitespace-nowrap text-slate-900 dark:text-slate-100">
                        {formatExactVnd(filteredTotals.val)}
                      </td>
                      <td
                        className={`py-2.5 px-3 text-right whitespace-nowrap ${
                          filteredTotals.pnl >= 0
                            ? 'text-emerald-600 dark:text-emerald-400'
                            : 'text-rose-600 dark:text-rose-400'
                        }`}
                      >
                        {formatSignedExactVnd(filteredTotals.pnl)}
                      </td>
                      <td
                        className={`py-2.5 px-3 text-right whitespace-nowrap ${
                          filteredTotals.pnlPct >= 0
                            ? 'text-emerald-600 dark:text-emerald-400'
                            : 'text-rose-600 dark:text-rose-400'
                        }`}
                      >
                        {formatPct(filteredTotals.pnlPct)}
                      </td>
                      <td className="py-2.5 px-3 text-right whitespace-nowrap text-slate-600 dark:text-slate-300">
                        {computed.totalValueVnd > 0
                          ? `${((filteredTotals.val / computed.totalValueVnd) * 100).toFixed(1)}%`
                          : '—'}
                      </td>
                      <td className="py-2.5 px-3" />
                    </tr>

                    {filteredConsolidatedRows.map((group, index) => (
                      <tr
                        key={group.key}
                        className="hover:bg-slate-50/80 dark:hover:bg-slate-800/40 transition-colors"
                      >
                        <td className="py-2.5 px-3 text-center font-mono tabular-nums text-slate-400">
                          {index + 1}
                        </td>
                        <td className="py-2.5 px-3">
                          <div className="flex items-center gap-1.5">
                            <span className="font-mono font-bold text-slate-900 dark:text-slate-100">
                              {group.code}
                            </span>
                            <span className="text-[10px] text-slate-400">
                              {ASSET_CLASS_LABELS[group.assetClass]}
                            </span>
                          </div>
                          <p className="text-[11px] text-slate-600 dark:text-slate-400 mt-0.5 max-w-[200px] truncate">
                            {group.name}
                          </p>
                        </td>
                        <td className="py-2.5 px-3 whitespace-nowrap">
                          <span className="font-medium text-slate-800 dark:text-slate-200">
                            {group.platforms.map((p) => PLATFORM_LABELS[p]).join(', ')}
                          </span>
                          <div>
                            <button
                              type="button"
                              onClick={() => {
                                setJournalCodeFilter(group.code);
                                setLedgerTab('JOURNAL');
                              }}
                              className="text-[10px] font-medium text-emerald-700 dark:text-emerald-400 hover:underline"
                            >
                              {group.lotCount} đợt · Đối chiếu
                            </button>
                          </div>
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono tabular-nums whitespace-nowrap font-medium text-slate-900 dark:text-slate-100">
                          {group.totalQuantity.toLocaleString('en-US')}{' '}
                          <span className="text-[10px] text-slate-400 font-normal">
                            {UNIT_LABELS[group.unit]}
                          </span>
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono tabular-nums whitespace-nowrap text-slate-700 dark:text-slate-300">
                          {group.assetClass === 'CASH' ? '1' : formatExactVnd(group.weightedAvgBuyPrice)}
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono tabular-nums whitespace-nowrap font-medium text-slate-800 dark:text-slate-200">
                          {formatExactVnd(group.totalCostVnd)}
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono tabular-nums whitespace-nowrap">
                          <div className="font-semibold text-slate-900 dark:text-slate-100">
                            {group.assetClass === 'CASH' ? '1' : formatExactVnd(group.currentPrice)}
                          </div>
                          <div className="text-[10px] text-slate-400 truncate max-w-[120px] ml-auto">
                            {group.changePct !== null && group.assetClass !== 'CASH' && (
                              <span
                                className={`mr-1 ${
                                  group.changePct >= 0
                                    ? 'text-emerald-600 dark:text-emerald-400'
                                    : 'text-rose-600 dark:text-rose-400'
                                }`}
                              >
                                {formatPct(group.changePct)}
                              </span>
                            )}
                            <span>{group.sourceLabel}</span>
                          </div>
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono tabular-nums whitespace-nowrap font-semibold text-slate-900 dark:text-slate-100">
                          {formatExactVnd(group.totalMarketValueVnd)}
                        </td>
                        <td
                          className={`py-2.5 px-3 text-right font-mono tabular-nums whitespace-nowrap font-semibold ${
                            group.totalPnlVnd >= 0
                              ? 'text-emerald-600 dark:text-emerald-400'
                              : 'text-rose-600 dark:text-rose-400'
                          }`}
                        >
                          {formatSignedExactVnd(group.totalPnlVnd)}
                        </td>
                        <td
                          className={`py-2.5 px-3 text-right font-mono tabular-nums whitespace-nowrap font-semibold ${
                            group.totalPnlPct >= 0
                              ? 'text-emerald-600 dark:text-emerald-400'
                              : 'text-rose-600 dark:text-rose-400'
                          }`}
                        >
                          {formatPct(group.totalPnlPct)}
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono tabular-nums whitespace-nowrap text-slate-700 dark:text-slate-300">
                          {group.weightPct.toFixed(1)}%
                        </td>
                        <td className="py-2.5 px-3 text-right whitespace-nowrap">
                          <div className="inline-flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => openAddLotForTicker(group)}
                              className="p-1.5 rounded hover:bg-emerald-50 dark:hover:bg-emerald-950/40 text-slate-500 hover:text-emerald-700 dark:hover:text-emerald-400"
                              title={`Ghi thêm đợt mua ${group.code}`}
                              aria-label={`Ghi thêm đợt mua ${group.code}`}
                            >
                              <Plus className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setJournalCodeFilter(group.code);
                                setLedgerTab('JOURNAL');
                              }}
                              className="p-1.5 rounded hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-500 hover:text-slate-900 dark:hover:text-slate-100"
                              title={`Xem & sửa các đợt mua ${group.code} trong Nhật ký`}
                              aria-label={`Xem nhật ký ${group.code}`}
                            >
                              <ClipboardList className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </>
                )}
              </tbody>
            </table>
          </div>
        ) : (
          /* TAB 2: RECONCILIATION JOURNAL (ALL INDIVIDUAL LOTS) */
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 text-[11px] font-semibold text-slate-500 dark:text-slate-400 bg-slate-50/70 dark:bg-slate-950/40 whitespace-nowrap">
                  <th className="py-2.5 px-3 text-center w-9">STT</th>
                  <th className="py-2.5 px-3">Ngày ghi nhận</th>
                  <th className="py-2.5 px-3">Mã / Tài sản</th>
                  <th className="py-2.5 px-3">Sàn</th>
                  <th className="py-2.5 px-3 text-right">KL đợt</th>
                  <th className="py-2.5 px-3 text-right">Giá mua đợt</th>
                  <th className="py-2.5 px-3 text-right">Giá trị vốn đợt</th>
                  <th className="py-2.5 px-3 text-right">Giá TT</th>
                  <th className="py-2.5 px-3 text-right">Lãi/Lỗ đợt</th>
                  <th className="py-2.5 px-3">% Lãi/Lỗ</th>
                  <th className="py-2.5 px-3">Ghi chú</th>
                  <th className="py-2.5 px-3 text-right">Thao tác</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {journalRows.length === 0 ? (
                  <tr>
                    <td colSpan={12} className="py-10 text-center text-slate-500 dark:text-slate-400">
                      Chưa có bản ghi nhật ký nào khớp bộ lọc hiện tại.
                    </td>
                  </tr>
                ) : (
                  <>
                    <tr className="bg-slate-100/80 dark:bg-slate-800/60 font-mono tabular-nums font-bold text-xs border-b border-slate-200 dark:border-slate-700">
                      <td
                        colSpan={4}
                        className="py-2.5 px-3 text-slate-900 dark:text-slate-100 font-sans"
                      >
                        TỔNG NHẬT KÝ ({journalRows.length} đợt)
                      </td>
                      <td className="py-2.5 px-3 text-right whitespace-nowrap text-slate-900 dark:text-slate-100">
                        {journalCodeFilter ? journalTotals.qty.toLocaleString('en-US') : '—'}
                      </td>
                      <td className="py-2.5 px-3 text-right whitespace-nowrap text-slate-600 dark:text-slate-300">
                        {journalCodeFilter && journalTotals.qty > 0
                          ? `TB: ${formatExactVnd(journalTotals.cost / journalTotals.qty)}`
                          : ''}
                      </td>
                      <td className="py-2.5 px-3 text-right whitespace-nowrap text-slate-900 dark:text-slate-100">
                        {formatExactVnd(journalTotals.cost)}
                      </td>
                      <td className="py-2.5 px-3" />
                      <td
                        className={`py-2.5 px-3 text-right whitespace-nowrap ${
                          journalTotals.pnl >= 0
                            ? 'text-emerald-600 dark:text-emerald-400'
                            : 'text-rose-600 dark:text-rose-400'
                        }`}
                      >
                        {formatSignedExactVnd(journalTotals.pnl)}
                      </td>
                      <td
                        className={`py-2.5 px-3 text-right whitespace-nowrap ${
                          journalTotals.pnlPct >= 0
                            ? 'text-emerald-600 dark:text-emerald-400'
                            : 'text-rose-600 dark:text-rose-400'
                        }`}
                      >
                        {formatPct(journalTotals.pnlPct)}
                      </td>
                      <td colSpan={2} className="py-2.5 px-3" />
                    </tr>

                    {journalRows.map((row, idx) => (
                      <tr
                        key={row.asset.id}
                        className="hover:bg-slate-50/80 dark:hover:bg-slate-800/40 transition-colors"
                      >
                        <td className="py-2.5 px-3 text-center font-mono tabular-nums text-slate-400">
                          {idx + 1}
                        </td>
                        <td className="py-2.5 px-3 font-mono tabular-nums whitespace-nowrap text-slate-600 dark:text-slate-300">
                          {row.asset.buyDate}
                        </td>
                        <td className="py-2.5 px-3 whitespace-nowrap">
                          <span className="font-mono font-bold text-slate-900 dark:text-slate-100">
                            {row.asset.code}
                          </span>
                          <p className="text-[10px] text-slate-500 dark:text-slate-400 max-w-[160px] truncate">
                            {row.asset.name}
                          </p>
                        </td>
                        <td className="py-2.5 px-3 whitespace-nowrap text-slate-700 dark:text-slate-300">
                          {PLATFORM_LABELS[row.asset.platform]}
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono tabular-nums whitespace-nowrap text-slate-800 dark:text-slate-200">
                          {row.asset.quantity.toLocaleString('en-US')}{' '}
                          <span className="text-[10px] text-slate-400">
                            {UNIT_LABELS[row.asset.unit]}
                          </span>
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono tabular-nums whitespace-nowrap text-slate-700 dark:text-slate-300">
                          {row.asset.assetClass === 'CASH' ? '1' : formatExactVnd(row.asset.avgBuyPrice)}
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono tabular-nums whitespace-nowrap font-medium text-slate-800 dark:text-slate-200">
                          {formatExactVnd(row.costValueVnd)}
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono tabular-nums whitespace-nowrap text-slate-700 dark:text-slate-300">
                          {row.asset.assetClass === 'CASH' ? '1' : formatExactVnd(row.currentPrice)}
                        </td>
                        <td
                          className={`py-2.5 px-3 text-right font-mono tabular-nums whitespace-nowrap font-semibold ${
                            row.pnlVnd >= 0
                              ? 'text-emerald-600 dark:text-emerald-400'
                              : 'text-rose-600 dark:text-rose-400'
                          }`}
                        >
                          {formatSignedExactVnd(row.pnlVnd)}
                        </td>
                        <td
                          className={`py-2.5 px-3 text-right font-mono tabular-nums whitespace-nowrap font-semibold ${
                            row.pnlPct >= 0
                              ? 'text-emerald-600 dark:text-emerald-400'
                              : 'text-rose-600 dark:text-rose-400'
                          }`}
                        >
                          {formatPct(row.pnlPct)}
                        </td>
                        <td className="py-2.5 px-3 text-[11px] text-slate-500 dark:text-slate-400 max-w-[180px] truncate">
                          {row.asset.note || '—'}
                        </td>
                        <td className="py-2.5 px-3 text-right whitespace-nowrap">
                          <div className="inline-flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => openEditForm(row.asset)}
                              className="p-1.5 rounded hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-500 hover:text-slate-900 dark:hover:text-slate-100"
                              title="Chỉnh sửa đợt mua này"
                              aria-label={`Chỉnh sửa ${row.asset.code}`}
                            >
                              <Edit3 className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => void onDeleteAsset(row.asset.id)}
                              className="p-1.5 rounded hover:bg-rose-50 dark:hover:bg-rose-950/40 text-slate-400 hover:text-rose-600"
                              title="Xóa đợt mua này"
                              aria-label={`Xóa ${row.asset.code}`}
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </>
                )}
              </tbody>
            </table>
          </div>
        )}

        <div className="px-4 py-2.5 border-t border-slate-100 dark:border-slate-800 text-[11px] text-slate-500 dark:text-slate-400">
          {wealthFeed.prices.gold.pricingNote}
        </div>
      </div>

      {/* AI Portfolio Statistics, Action Plan & Devil's Advocate Critique Section */}
      <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-5">
        <div className="flex flex-col md:flex-row md:items-start justify-between gap-4 border-b border-slate-200 dark:border-slate-800 pb-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <Brain className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
              <h2 className="text-base font-bold text-slate-900 dark:text-slate-100">
                AI Phân tích, Thống kê &amp; Kịch bản Xử lý Từng Mã Tài sản
              </h2>
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              AI phân tích trực tiếp bảng tổng hợp hiện có ({allConsolidatedRows.length} mã), lập thống kê danh mục và đề xuất kịch bản thu mua/tích lũy, chốt lời từng phần hoặc cơ cấu cắt lỗ kỷ luật cho từng mã.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-1.5 shrink-0">
            {(
              [
                ['ACTION_PLAN', 'Kịch bản từng mã'],
                ['ANALYZE', 'Phân tích tổng thể'],
                ['CRITIQUE', 'Phản biện gay gắt'],
                ['STRESS_TEST', 'Stress Test vĩ mô'],
              ] as const
            ).map(([m, label]) => (
              <button
                key={m}
                type="button"
                onClick={() => setAiMode(m)}
                className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors ${
                  aiMode === m
                    ? 'bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900'
                    : 'border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        {/* Question Input & Quick Prompts */}
        <div className="space-y-3">
          <div className="flex flex-col sm:flex-row gap-2">
            <input
              type="text"
              value={aiQuestion}
              onChange={(e) => setAiQuestion(e.target.value)}
              placeholder="Đặt câu hỏi cụ thể cho AI (VD: Lên kịch bản xử lý các mã đang lỗ sâu >30% và vùng thu mua/chốt lời từng mã)..."
              className="flex-1 px-3.5 py-2.5 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100"
            />
            <button
              type="button"
              onClick={() => void handleRunAiReview()}
              disabled={aiLoading || allConsolidatedRows.length === 0}
              className="px-4 py-2.5 text-xs font-semibold rounded-lg bg-emerald-700 text-white hover:bg-emerald-800 disabled:opacity-60 inline-flex items-center justify-center gap-2 whitespace-nowrap shrink-0"
            >
              <Sparkles className={`w-3.5 h-3.5 ${aiLoading ? 'animate-spin' : ''}`} />
              {aiLoading ? 'AI đang lập thống kê & kịch bản...' : 'Chạy Phân tích & Kịch bản AI'}
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <span className="text-[11px] text-slate-400">Gợi ý nhanh:</span>
            {QUICK_AI_QUESTIONS.map((q) => (
              <button
                key={q}
                type="button"
                disabled={aiLoading}
                onClick={() => void handleRunAiReview(aiMode, q)}
                className="text-[11px] text-left text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-slate-100 underline decoration-slate-300 dark:decoration-slate-700 underline-offset-2 disabled:opacity-50"
              >
                {q}
              </button>
            ))}
          </div>
        </div>

        {/* AI Error Banner */}
        {aiError && (
          <div className="rounded-lg border border-rose-200 dark:border-rose-900 bg-rose-50/70 dark:bg-rose-950/30 p-3.5 flex items-start gap-2.5 text-xs text-rose-800 dark:text-rose-300">
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{aiError}</span>
          </div>
        )}

        {/* Loading Skeleton */}
        {aiLoading && (
          <div className="space-y-3 py-4">
            <div className="h-4 w-2/3 bg-slate-100 dark:bg-slate-800 rounded animate-pulse" />
            <div className="h-3 w-full bg-slate-100 dark:bg-slate-800 rounded animate-pulse" />
            <div className="h-3 w-5/6 bg-slate-100 dark:bg-slate-800 rounded animate-pulse" />
          </div>
        )}

        {/* Structured AI Output */}
        {aiResult && !aiLoading && (
          <div className="space-y-5 pt-2 border-t border-slate-100 dark:border-slate-800">
            {/* Verdict Summary */}
            <div className="grid grid-cols-1 lg:grid-cols-4 gap-4">
              <div className="lg:col-span-3 space-y-2">
                <p className="text-sm font-bold text-slate-900 dark:text-slate-100">
                  {aiResult.headline}
                </p>
                <p className="text-xs leading-relaxed text-slate-600 dark:text-slate-300">
                  {aiResult.overallAssessment}
                </p>
                {aiResult.directAnswer && (
                  <div className="pt-2 border-t border-slate-100 dark:border-slate-800">
                    <p className="text-[11px] font-semibold text-slate-500 dark:text-slate-400 uppercase tracking-wide">
                      Trả lời trực tiếp câu hỏi của bạn
                    </p>
                    <p className="text-xs leading-relaxed text-slate-800 dark:text-slate-200 mt-1">
                      {aiResult.directAnswer}
                    </p>
                  </div>
                )}
              </div>

              <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/40 p-4 flex flex-col justify-between gap-3">
                <div>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">
                    Điểm đa dạng hóa
                  </p>
                  <p className="text-2xl font-bold font-mono tabular-nums text-slate-900 dark:text-slate-100 mt-0.5">
                    {Math.round(aiResult.diversificationScore)}/100
                  </p>
                </div>
                <div>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">Mức độ rủi ro</p>
                  <p className={`text-xs font-semibold mt-0.5 ${riskLabelMap[aiResult.riskLevel].cls}`}>
                    {riskLabelMap[aiResult.riskLevel].text}
                  </p>
                </div>
              </div>
            </div>

            {/* AI Portfolio Statistics Summary */}
            {aiResult.portfolioStats && (
              <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-950/40 p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                    Thống kê Trạng thái Danh mục
                  </h3>
                  <span className="text-[11px] text-slate-500 dark:text-slate-400">
                    {aiResult.portfolioStats.summaryNote}
                  </span>
                </div>
                <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
                  <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-3 py-2.5">
                    <span className="text-[11px] text-slate-500 dark:text-slate-400">Số mã đang lãi</span>
                    <div className="text-lg font-bold font-mono tabular-nums text-emerald-600 dark:text-emerald-400 mt-0.5">
                      {aiResult.portfolioStats.winnerCount}
                    </div>
                  </div>
                  <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-3 py-2.5">
                    <span className="text-[11px] text-slate-500 dark:text-slate-400">Số mã đang lỗ</span>
                    <div className="text-lg font-bold font-mono tabular-nums text-rose-600 dark:text-rose-400 mt-0.5">
                      {aiResult.portfolioStats.loserCount}
                    </div>
                  </div>
                  <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-3 py-2.5">
                    <span className="text-[11px] text-slate-500 dark:text-slate-400">Tập trung lớn nhất</span>
                    <div className="text-lg font-bold font-mono tabular-nums text-slate-900 dark:text-slate-100 mt-0.5">
                      {aiResult.portfolioStats.maxConcentrationCode}{' '}
                      <span className="text-xs font-normal text-slate-500">
                        ({Number(aiResult.portfolioStats.maxConcentrationPct).toFixed(1)}%)
                      </span>
                    </div>
                  </div>
                  <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-3 py-2.5">
                    <span className="text-[11px] text-slate-500 dark:text-slate-400">Mã lỗ sâu (&ge;15%)</span>
                    <div className="text-lg font-bold font-mono tabular-nums text-amber-600 dark:text-amber-400 mt-0.5">
                      {aiResult.portfolioStats.deepLossAlertCount}
                    </div>
                  </div>
                </div>
              </div>
            )}

            {/* Per-Ticker Action Scenarios: Accumulate / Take Profit / Stop Loss */}
            {aiResult.assetActionPlans && aiResult.assetActionPlans.length > 0 && (
              <div className="space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-900 dark:text-slate-100">
                    <Target className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                    <span>
                      Kịch bản Thu mua, Chốt lời &amp; Cắt lỗ cho Từng Mã ({aiResult.assetActionPlans.length} mã)
                    </span>
                  </div>
                  <span className="text-[11px] text-slate-400">
                    Kịch bản định lượng tham khảo hỗ trợ kỷ luật quản trị vốn
                  </span>
                </div>

                <div className="space-y-2.5">
                  {aiResult.assetActionPlans.map((plan, idx) => {
                    const style = STANCE_STYLE_MAP[plan.stance] ?? STANCE_STYLE_MAP.NAM_GIU_THEO_DOI;
                    return (
                      <div
                        key={`${plan.code}-${idx}`}
                        className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/80 p-4 space-y-3 text-xs"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-slate-100 dark:border-slate-800">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-mono text-sm font-bold text-slate-900 dark:text-slate-100">
                              {plan.code}
                            </span>
                            <span className="text-[11px] text-slate-500 dark:text-slate-400">
                              {plan.assetClass} · Tỷ trọng{' '}
                              <strong className="font-mono tabular-nums text-slate-800 dark:text-slate-200">
                                {Number(plan.weightPct).toFixed(1)}%
                              </strong>
                            </span>
                            <span
                              className={`font-mono tabular-nums font-semibold ${
                                plan.currentPnlPct >= 0
                                  ? 'text-emerald-600 dark:text-emerald-400'
                                  : 'text-rose-600 dark:text-rose-400'
                              }`}
                            >
                              {formatPct(Number(plan.currentPnlPct))}
                            </span>
                          </div>
                          <span
                            className={`px-2.5 py-0.5 text-[11px] font-semibold rounded border ${style.badgeCls}`}
                          >
                            {plan.actionLabel || style.defaultLabel}
                          </span>
                        </div>

                        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                          <div className="rounded-lg bg-slate-50/80 dark:bg-slate-950/50 border border-slate-200/70 dark:border-slate-800 p-2.5 space-y-1">
                            <p className="text-[11px] font-semibold text-blue-700 dark:text-blue-400">
                              Kịch bản Thu mua / Tích lũy
                            </p>
                            <p className="text-slate-700 dark:text-slate-300 leading-relaxed">
                              {plan.accumulateZone}
                            </p>
                          </div>

                          <div className="rounded-lg bg-slate-50/80 dark:bg-slate-950/50 border border-slate-200/70 dark:border-slate-800 p-2.5 space-y-1">
                            <p className="text-[11px] font-semibold text-emerald-700 dark:text-emerald-400">
                              Kịch bản Chốt lời / Hạ tỷ trọng
                            </p>
                            <p className="text-slate-700 dark:text-slate-300 leading-relaxed">
                              {plan.takeProfitZone}
                            </p>
                          </div>

                          <div className="rounded-lg bg-slate-50/80 dark:bg-slate-950/50 border border-slate-200/70 dark:border-slate-800 p-2.5 space-y-1">
                            <p className="text-[11px] font-semibold text-rose-700 dark:text-rose-400">
                              Ngưỡng Cắt lỗ / Cơ cấu kỷ luật
                            </p>
                            <p className="text-slate-700 dark:text-slate-300 leading-relaxed">
                              {plan.stopLossOrCutZone}
                            </p>
                          </div>
                        </div>

                        <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-2 pt-1 text-[11px] text-slate-600 dark:text-slate-400 leading-relaxed">
                          <p>
                            <strong className="text-slate-800 dark:text-slate-200">Lý do &amp; Phân tích: </strong>
                            {plan.rationale}
                          </p>
                          <p className="sm:text-right shrink-0 font-medium text-slate-700 dark:text-slate-300">
                            {plan.positionSizingNote}
                          </p>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Strengths & Platform Custody Note */}
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              <div className="rounded-lg border border-slate-200 dark:border-slate-800 p-4 space-y-2.5">
                <div className="flex items-center gap-1.5 text-xs font-semibold text-emerald-700 dark:text-emerald-400">
                  <CheckCircle2 className="w-4 h-4" />
                  <span>Điểm mạnh trong cơ cấu hiện tại</span>
                </div>
                <ul className="space-y-1.5 text-xs text-slate-700 dark:text-slate-300 list-disc pl-4">
                  {aiResult.strengths.map((s, idx) => (
                    <li key={idx} className="leading-relaxed">
                      {s}
                    </li>
                  ))}
                </ul>
              </div>

              <div className="rounded-lg border border-slate-200 dark:border-slate-800 p-4 space-y-2.5">
                <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-900 dark:text-slate-100">
                  <Scale className="w-4 h-4 text-slate-500" />
                  <span>Đánh giá Sàn lưu giữ &amp; Thanh khoản (VPS / SSI / ZaloPay / TCBS / Vàng)</span>
                </div>
                <p className="text-xs leading-relaxed text-slate-600 dark:text-slate-300">
                  {aiResult.platformAndLiquidityNote}
                </p>
              </div>
            </div>

            {/* Devil's Advocate Critiques */}
            <div className="space-y-3">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-rose-700 dark:text-rose-400">
                <ShieldAlert className="w-4 h-4" />
                <span>Phản biện Trực diện &amp; Điểm mù Rủi ro ({aiResult.critiques.length} luận điểm)</span>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                {aiResult.critiques.map((c, idx) => (
                  <div
                    key={idx}
                    className="rounded-lg border border-slate-200 dark:border-slate-800 p-4 space-y-2 text-xs"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <h4 className="font-semibold text-slate-900 dark:text-slate-100">
                        {c.title}
                      </h4>
                      <span
                        className={`text-[11px] font-mono font-semibold shrink-0 ${
                          c.severity === 'CAO'
                            ? 'text-rose-600 dark:text-rose-400'
                            : c.severity === 'TRUNG_BINH'
                              ? 'text-amber-600 dark:text-amber-400'
                              : 'text-slate-500 dark:text-slate-400'
                        }`}
                      >
                        {c.severity === 'CAO'
                          ? 'Mức Cao'
                          : c.severity === 'TRUNG_BINH'
                            ? 'Trung bình'
                            : 'Lưu ý'}
                      </span>
                    </div>
                    <p className="text-slate-700 dark:text-slate-300 leading-relaxed">
                      <span className="font-medium text-slate-900 dark:text-slate-100">
                        Phản biện:{' '}
                      </span>
                      {c.counterArgument}
                    </p>
                    <p className="text-slate-600 dark:text-slate-400 leading-relaxed">
                      <span className="font-medium text-slate-800 dark:text-slate-200">
                        Điểm mù:{' '}
                      </span>
                      {c.blindSpot}
                    </p>
                    <p className="text-emerald-800 dark:text-emerald-300 leading-relaxed pt-1 border-t border-slate-100 dark:border-slate-800">
                      <span className="font-semibold">Kỷ luật kiểm soát: </span>
                      {c.disciplineAction}
                    </p>
                  </div>
                ))}
              </div>
            </div>

            {/* Stress Test Scenarios */}
            <div className="space-y-3">
              <h3 className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                Kịch bản Kiểm tra Sức chịu đựng (Macro Stress Test)
              </h3>
              <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                {aiResult.stressScenarios.map((sc, idx) => (
                  <div
                    key={idx}
                    className="rounded-lg border border-slate-200 dark:border-slate-800 p-4 space-y-2 text-xs"
                  >
                    <p className="font-semibold text-slate-900 dark:text-slate-100">{sc.scenario}</p>
                    <p className="text-rose-700 dark:text-rose-400 font-medium leading-relaxed">
                      {sc.estimatedImpact}
                    </p>
                    <p className="text-slate-600 dark:text-slate-400 leading-relaxed">
                      {sc.defenseChecklist}
                    </p>
                  </div>
                ))}
              </div>
            </div>

            <p className="text-[11px] text-slate-400 dark:text-slate-500">
              Lưu ý: Kết quả phân tích AI chỉ phục vụ rà soát cơ cấu tài sản và kỷ luật quản trị rủi ro; không phải khuyến nghị mua/bán mã cụ thể và không cam kết lợi nhuận.
            </p>
          </div>
        )}
      </section>
    </div>
  );
}
