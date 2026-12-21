import type {
  Exchange,
  MarketRegime,
  PortfolioPosition,
  ScoredStock,
  StockRecord,
  TradeJournalEntry,
  UserRiskSettings,
  WatchlistBucket,
} from '../types';

export function getExchangeBandPct(exchange: Exchange): number {
  if (exchange === 'HOSE') return 7;
  if (exchange === 'HNX') return 10;
  return 15;
}

export function getBandStatus(
  changePct: number,
  exchange: Exchange
): 'CEILING' | 'FLOOR' | 'NORMAL' {
  const band = getExchangeBandPct(exchange);
  if (changePct >= band - 0.15) return 'CEILING';
  if (changePct <= -(band - 0.15)) return 'FLOOR';
  return 'NORMAL';
}

/**
 * Calculates T+2.5 settlement date in Vietnam (skipping Saturday & Sunday).
 * Stocks bought on day T arrive in account and are sellable at 13:00 on T+2 trading days.
 */
export function calculateT25Settlement(buyDateStr: string, referenceDateStr: string): {
  availableDateStr: string;
  isAvailableNow: boolean;
  label: string;
} {
  const parts = buyDateStr.split('-').map(Number);
  if (parts.length !== 3 || parts.some(Number.isNaN)) {
    return { availableDateStr: buyDateStr, isAvailableNow: true, label: 'Đã về TK' };
  }
  const date = new Date(parts[0], parts[1] - 1, parts[2]);
  let tradingDaysAdded = 0;
  while (tradingDaysAdded < 2) {
    date.setDate(date.getDate() + 1);
    const day = date.getDay();
    if (day !== 0 && day !== 6) {
      tradingDaysAdded += 1;
    }
  }
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  const availableDateStr = `${y}-${m}-${d}`;
  const isAvailableNow = availableDateStr <= referenceDateStr;

  if (availableDateStr < referenceDateStr) {
    return { availableDateStr, isAvailableNow: true, label: 'Sẵn sàng bán' };
  }
  if (availableDateStr === referenceDateStr) {
    return { availableDateStr, isAvailableNow: true, label: `Về 13h00 (${d}/${m})` };
  }
  return { availableDateStr, isAvailableNow: false, label: `Chờ T+2.5 (${d}/${m})` };
}

export function getRegimeScoreNormalized(regime: MarketRegime): number {
  if (regime === 'Uptrend') return 100;
  if (regime === 'Sideway') return 53;
  return 0;
}

export function scoreStock(
  stock: StockRecord,
  regime: MarketRegime,
  settings: UserRiskSettings,
  newsAdjustment?: { delta: number; count: number }
): ScoredStock {
  const sumW =
    settings.weightMacro +
    settings.weightSector +
    settings.weightFundamental +
    settings.weightTechnical;
  const norm = sumW > 0 ? 100 / sumW : 1;

  const wMacro = settings.weightMacro * norm;
  const wSector = settings.weightSector * norm;
  const wFund = settings.weightFundamental * norm;
  const wTech = settings.weightTechnical * norm;

  const macroPoints = Math.round((getRegimeScoreNormalized(regime) * wMacro) / 100);
  const sectorPoints = Math.round((stock.sectorScoreRaw * wSector) / 100);
  const fundamentalPoints = Math.round((stock.fundamentalScoreRaw * wFund) / 100);
  const technicalPoints = Math.round((stock.technicalScoreRaw * wTech) / 100);
  const newsPoints = Math.max(-8, Math.min(8, Math.round(newsAdjustment?.delta ?? 0)));
  const newsCount = newsAdjustment?.count ?? 0;

  const totalScore = Math.min(
    100,
    Math.max(0, macroPoints + sectorPoints + fundamentalPoints + technicalPoints + newsPoints)
  );

  const distanceToStopPct =
    stock.price > 0 ? ((stock.price - stock.stopLossRef) / stock.price) * 100 : 0;

  let classification: WatchlistBucket = 'WATCH';
  if (stock.riskFlags.length > 0 || totalScore < 55 || (!stock.aboveMa50 && stock.changePct < -3)) {
    classification = 'RISK_ALERT';
  } else if (totalScore >= 75 && regime !== 'Downtrend' && stock.aboveMa20 && stock.aboveMa50) {
    classification = 'BUY_READY';
  } else {
    classification = 'WATCH';
  }

  return {
    ...stock,
    macroPoints,
    sectorPoints,
    fundamentalPoints,
    technicalPoints,
    newsPoints,
    newsCount,
    totalScore,
    classification,
    distanceToStopPct,
    bandStatus: getBandStatus(stock.changePct, stock.exchange),
  };
}

export interface PortfolioMetrics {
  totalMarketValue: number;
  totalCostBasis: number;
  unrealizedPnl: number;
  unrealizedPnlPct: number;
  marginDebt: number;
  netEquity: number;
  rttRatio: number; // Real margin ratio %
  buyingPower: number;
  marginStatus: 'SAFE' | 'CAUTION' | 'CALL_MARGIN' | 'FORCE_SELL';
  dailyMarginInterest: number;
  sectorWeights: { sector: string; value: number; pct: number; exceedsLimit: boolean }[];
  positionAlerts: string[];
}

export function computePortfolioMetrics(
  positions: PortfolioPosition[],
  priceLookup: Record<string, number>,
  settings: UserRiskSettings
): PortfolioMetrics {
  let totalMarketValue = 0;
  let totalCostBasis = 0;
  const sectorMap = new Map<string, number>();

  for (const pos of positions) {
    const marketPrice = priceLookup[pos.ticker] ?? pos.avgPrice;
    const mv = marketPrice * pos.shares;
    const cost = pos.avgPrice * pos.shares * (1 + settings.buyFeeRate / 100);
    totalMarketValue += mv;
    totalCostBasis += cost;
    sectorMap.set(pos.sector, (sectorMap.get(pos.sector) ?? 0) + mv);
  }

  const marginDebt = Math.max(0, totalCostBasis - settings.cashNav);
  const cashRemaining = Math.max(0, settings.cashNav - totalCostBasis);
  const totalAssets = totalMarketValue + cashRemaining;
  const netEquity = Math.max(0, totalAssets - marginDebt);
  const unrealizedPnl = totalMarketValue - totalCostBasis;
  const unrealizedPnlPct = totalCostBasis > 0 ? (unrealizedPnl / totalCostBasis) * 100 : 0;

  // Rtt = Net Equity / Total Market Value (100% if no margin debt)
  const rttRatio =
    marginDebt <= 0
      ? 100
      : totalMarketValue > 0
      ? Math.max(0, Math.min(100, (netEquity / totalMarketValue) * 100))
      : 100;

  let marginStatus: PortfolioMetrics['marginStatus'] = 'SAFE';
  if (marginDebt > 0) {
    if (rttRatio <= settings.forceSellThreshold) marginStatus = 'FORCE_SELL';
    else if (rttRatio <= settings.callMarginThreshold) marginStatus = 'CALL_MARGIN';
    else if (rttRatio <= settings.callMarginThreshold + 10) marginStatus = 'CAUTION';
  }

  const maxAdditionalDebt = Math.max(0, settings.marginLimit - marginDebt);
  const buyingPower = cashRemaining + maxAdditionalDebt;
  const dailyMarginInterest = (marginDebt * (settings.marginInterestRate / 100)) / 365;

  const baseNav = Math.max(netEquity, settings.cashNav, 1);
  const sectorWeights = Array.from(sectorMap.entries())
    .map(([sector, value]) => {
      const pct = (value / baseNav) * 100;
      return { sector, value, pct, exceedsLimit: pct > settings.maxSectorPct };
    })
    .sort((a, b) => b.pct - a.pct);

  const positionAlerts: string[] = [];
  for (const pos of positions) {
    const marketPrice = priceLookup[pos.ticker] ?? pos.avgPrice;
    const mv = marketPrice * pos.shares;
    const pct = (mv / baseNav) * 100;
    if (pct > settings.maxSingleStockPct) {
      positionAlerts.push(
        `${pos.ticker} chiếm ${pct.toFixed(1)}% NAV (vượt trần ${settings.maxSingleStockPct}%/mã).`
      );
    }
    if (pos.stopLoss > 0 && marketPrice <= pos.stopLoss * 1.015) {
      positionAlerts.push(
        `${pos.ticker} (${formatPriceK(marketPrice)}) đang sát hoặc vi phạm ngưỡng cắt lỗ ${formatPriceK(pos.stopLoss)}.`
      );
    }
  }
  for (const sw of sectorWeights) {
    if (sw.exceedsLimit) {
      positionAlerts.push(
        `Nhóm ${sw.sector} chiếm ${sw.pct.toFixed(1)}% NAV (vượt trần ${settings.maxSectorPct}%/ngành).`
      );
    }
  }

  return {
    totalMarketValue,
    totalCostBasis,
    unrealizedPnl,
    unrealizedPnlPct,
    marginDebt,
    netEquity,
    rttRatio,
    buyingPower,
    marginStatus,
    dailyMarginInterest,
    sectorWeights,
    positionAlerts,
  };
}

export function computeJournalStats(trades: TradeJournalEntry[]) {
  const closed = trades.filter((t) => t.side === 'SELL');
  const wins = closed.filter((t) => t.realizedPnlVnd > 0);
  const losses = closed.filter((t) => t.realizedPnlVnd < 0);
  const winrate = closed.length > 0 ? (wins.length / closed.length) * 100 : 0;
  const avgWinR =
    wins.length > 0 ? wins.reduce((acc, t) => acc + t.rMultiple, 0) / wins.length : 0;
  const avgLossR =
    losses.length > 0
      ? Math.abs(losses.reduce((acc, t) => acc + t.rMultiple, 0) / losses.length)
      : 0;
  const profitFactor =
    avgLossR > 0 ? (avgWinR * (winrate / 100)) / (avgLossR * (1 - winrate / 100 || 0.01)) : avgWinR;
  const totalRealizedPnl = closed.reduce((acc, t) => acc + t.realizedPnlVnd, 0);
  const totalFeesAndTax = trades.reduce(
    (acc, t) => acc + t.feeVnd + t.taxVnd + t.marginInterestVnd,
    0
  );

  // Max drawdown across cumulative realized equity
  let peak = 0;
  let running = 0;
  let maxDdVnd = 0;
  const sorted = [...closed].sort((a, b) => a.tradeDate.localeCompare(b.tradeDate));
  for (const t of sorted) {
    running += t.realizedPnlVnd;
    if (running > peak) peak = running;
    const dd = peak - running;
    if (dd > maxDdVnd) maxDdVnd = dd;
  }

  return {
    closedCount: closed.length,
    winCount: wins.length,
    lossCount: losses.length,
    winrate,
    avgWinR,
    avgLossR,
    profitFactor,
    totalRealizedPnl,
    totalFeesAndTax,
    maxDdVnd,
  };
}

export function formatVnd(amount: number): string {
  const abs = Math.abs(amount);
  const sign = amount < 0 ? '-' : '';
  if (abs >= 1_000_000_000) {
    return `${sign}${(abs / 1_000_000_000).toLocaleString('vi-VN', {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    })} tỷ`;
  }
  if (abs >= 1_000_000) {
    return `${sign}${(abs / 1_000_000).toLocaleString('vi-VN', {
      minimumFractionDigits: 1,
      maximumFractionDigits: 1,
    })} tr`;
  }
  return `${sign}${Math.round(abs).toLocaleString('vi-VN')} đ`;
}

export function formatPriceK(priceVnd: number): string {
  return (priceVnd / 1000).toLocaleString('vi-VN', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}

export function formatSignedPct(val: number, digits = 2): string {
  const prefix = val > 0 ? '+' : '';
  return `${prefix}${val.toFixed(digits)}%`;
}

export function exportRowsToCsv(filename: string, headers: string[], rows: (string | number)[][]) {
  const escape = (cell: string | number) => {
    const str = String(cell ?? '');
    if (str.includes(',') || str.includes('"') || str.includes('\n')) {
      return `"${str.replace(/"/g, '""')}"`;
    }
    return str;
  };
  const csv = [headers.map(escape).join(','), ...rows.map((r) => r.map(escape).join(','))].join(
    '\n'
  );
  const blob = new Blob(['\uFEFF' + csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}
