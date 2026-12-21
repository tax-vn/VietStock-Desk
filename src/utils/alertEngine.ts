import type { PortfolioPosition, WatchlistItem } from '../types';

export type PriceAlertSeverity = 'CRITICAL' | 'WARNING' | 'OPPORTUNITY';

export type PriceAlertKind =
  | 'POS_STOP_BREACHED'
  | 'POS_STOP_NEAR'
  | 'POS_TARGET_HIT'
  | 'WATCH_PIVOT_HIT'
  | 'WATCH_STOP_BREACHED';

export interface PriceAlert {
  id: string;
  ticker: string;
  source: 'PORTFOLIO' | 'WATCHLIST';
  kind: PriceAlertKind;
  severity: PriceAlertSeverity;
  currentPrice: number;
  triggerPrice: number;
  diffPct: number;
  title: string;
  actionHint: string;
}

export function computePriceAlerts(
  positions: PortfolioPosition[],
  watchlist: WatchlistItem[],
  priceLookup: Record<string, number>
): PriceAlert[] {
  const alerts: PriceAlert[] = [];

  for (const pos of positions) {
    const currentPrice = priceLookup[pos.ticker];
    if (!currentPrice || currentPrice <= 0) continue;

    if (pos.stopLoss > 0) {
      const distPct = ((currentPrice - pos.stopLoss) / pos.stopLoss) * 100;
      if (currentPrice <= pos.stopLoss) {
        alerts.push({
          id: `pos-sl-hit-${pos.id}`,
          ticker: pos.ticker,
          source: 'PORTFOLIO',
          kind: 'POS_STOP_BREACHED',
          severity: 'CRITICAL',
          currentPrice,
          triggerPrice: pos.stopLoss,
          diffPct: Number(distPct.toFixed(2)),
          title: `${pos.ticker} đã thủng ngưỡng cắt lỗ (${currentPrice.toLocaleString('vi-VN')}đ ≤ ${pos.stopLoss.toLocaleString('vi-VN')}đ)`,
          actionHint: 'Kiểm tra kỷ luật hạ tỷ trọng / cắt lỗ theo kế hoạch trước khi rủi ro lan rộng.',
        });
      } else if (distPct <= 2.5) {
        alerts.push({
          id: `pos-sl-near-${pos.id}`,
          ticker: pos.ticker,
          source: 'PORTFOLIO',
          kind: 'POS_STOP_NEAR',
          severity: 'WARNING',
          currentPrice,
          triggerPrice: pos.stopLoss,
          diffPct: Number(distPct.toFixed(2)),
          title: `${pos.ticker} tiến sát ngưỡng cắt lỗ (còn +${distPct.toFixed(1)}% so với SL ${pos.stopLoss.toLocaleString('vi-VN')}đ)`,
          actionHint: 'Theo dõi chặt lực cung vùng hỗ trợ, không mua bình quân giá xuống.',
        });
      }
    }

    if (pos.targetPrice > 0 && currentPrice >= pos.targetPrice) {
      const abovePct = ((currentPrice - pos.targetPrice) / pos.targetPrice) * 100;
      alerts.push({
        id: `pos-tp-hit-${pos.id}`,
        ticker: pos.ticker,
        source: 'PORTFOLIO',
        kind: 'POS_TARGET_HIT',
        severity: 'OPPORTUNITY',
        currentPrice,
        triggerPrice: pos.targetPrice,
        diffPct: Number(abovePct.toFixed(2)),
        title: `${pos.ticker} đã đạt vùng mục tiêu chốt lời (${currentPrice.toLocaleString('vi-VN')}đ ≥ ${pos.targetPrice.toLocaleString('vi-VN')}đ)`,
        actionHint: 'Cân nhắc chốt lời từng phần hoặc dời chặn lãi (trailing stop) bảo toàn thành quả.',
      });
    }
  }

  for (const item of watchlist) {
    const currentPrice = priceLookup[item.ticker];
    if (!currentPrice || currentPrice <= 0) continue;

    if (item.pivotPrice > 0 && item.bucket !== 'RISK_ALERT' && currentPrice >= item.pivotPrice) {
      const abovePct = ((currentPrice - item.pivotPrice) / item.pivotPrice) * 100;
      alerts.push({
        id: `wl-pivot-${item.ticker}`,
        ticker: item.ticker,
        source: 'WATCHLIST',
        kind: 'WATCH_PIVOT_HIT',
        severity: 'OPPORTUNITY',
        currentPrice,
        triggerPrice: item.pivotPrice,
        diffPct: Number(abovePct.toFixed(2)),
        title: `${item.ticker} (Watchlist) vượt điểm Pivot (${currentPrice.toLocaleString('vi-VN')}đ ≥ ${item.pivotPrice.toLocaleString('vi-VN')}đ)`,
        actionHint:
          abovePct <= 5
            ? 'Nằm trong vùng mua hợp lệ (+0% đến +5% từ Pivot), kiểm tra khối lượng xác nhận.'
            : 'Đã vượt xa vùng Pivot (>5%), hạn chế mua đuổi — chờ nhịp kiểm định lại nền.',
      });
    } else if (item.stopLossPrice > 0 && currentPrice <= item.stopLossPrice) {
      const belowPct = ((currentPrice - item.stopLossPrice) / item.stopLossPrice) * 100;
      alerts.push({
        id: `wl-sl-${item.ticker}`,
        ticker: item.ticker,
        source: 'WATCHLIST',
        kind: 'WATCH_STOP_BREACHED',
        severity: 'WARNING',
        currentPrice,
        triggerPrice: item.stopLossPrice,
        diffPct: Number(belowPct.toFixed(2)),
        title: `${item.ticker} (Watchlist) gãy vùng hỗ trợ theo dõi (${currentPrice.toLocaleString('vi-VN')}đ ≤ ${item.stopLossPrice.toLocaleString('vi-VN')}đ)`,
        actionHint: 'Tạm hoãn giải ngân, chuyển sang trạng thái Cảnh báo rủi ro cho đến khi tạo nền mới.',
      });
    }
  }

  const severityRank: Record<PriceAlertSeverity, number> = {
    CRITICAL: 0,
    WARNING: 1,
    OPPORTUNITY: 2,
  };
  return alerts.sort((a, b) => severityRank[a.severity] - severityRank[b.severity]);
}

export function formatAlertsForTelegram(alerts: PriceAlert[], tradingDate: string): string {
  const lines = [
    `VIETSTOCK DESK · CẢNH BÁO GIÁ & CẮT LỖ (${tradingDate})`,
    `Phát hiện ${alerts.length} tín hiệu cần chú ý:`,
    '',
  ];
  for (const a of alerts.slice(0, 12)) {
    const tag =
      a.severity === 'CRITICAL'
        ? '[KHẨN CẮT LỖ]'
        : a.severity === 'WARNING'
        ? '[CẢNH BÁO]'
        : '[ĐIỂM MUA / CHỐT LỜI]';
    lines.push(`${tag} ${a.title}`);
    lines.push(`→ ${a.actionHint}`);
  }
  return lines.join('\n').slice(0, 3800);
}
