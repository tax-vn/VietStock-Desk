// Automated Cloudflare Workers Cron Telegram Briefing Module
// Triggered at 08:35 (pre-market) and 15:15 (post-market) Mon-Fri Vietnam time (UTC+7)

import { getMarketSnapshot } from './marketWealth.ts';
import { getLiveNewsSnapshot } from './newsEngine.ts';

export interface TelegramCronEnv {
  TELEGRAM_BOT_TOKEN?: string;
  TELEGRAM_CHAT_ID?: string;
}

const TELEGRAM_BOT_TOKEN_REGEX = /^\d{6,15}:[A-Za-z0-9_-]{30,60}$/;
const TELEGRAM_CHAT_ID_REGEX = /^-?\d{4,20}$/;

function formatSigned(num: number, suffix = '%'): string {
  const fixed = num.toFixed(2);
  return `${num > 0 ? '+' : ''}${fixed}${suffix}`;
}

export async function buildScheduledBriefingMessage(
  slot: 'PRE_MARKET' | 'POST_MARKET'
): Promise<string> {
  const [market, news] = await Promise.all([
    getMarketSnapshot(true),
    getLiveNewsSnapshot(true).catch(() => null),
  ]);

  const latest = market.vnIndexSessions[market.vnIndexSessions.length - 1];
  const regimeLabel =
    market.suggestedRegime === 'Uptrend'
      ? 'Đèn xanh · Uptrend (Ưu tiên nhóm dẫn sóng)'
      : market.suggestedRegime === 'Sideway'
      ? 'Đèn vàng · Sideway (Chọn lọc & quản trị chặt)'
      : 'Đèn đỏ · Downtrend / Phòng thủ (Bảo toàn vốn)';

  const topSectors = [...market.sectors]
    .sort((a, b) => b.rs3M - a.rs3M)
    .slice(0, 3)
    .map((s) => `• ${s.sector}: RS 3M ${s.rs3M} (${formatSigned(s.change1W)} tuần · ${s.waveStage})`)
    .join('\n');

  const topStocks = Object.values(market.stocks)
    .sort((a, b) => b.technicalScoreRaw + b.rs3M - (a.technicalScoreRaw + a.rs3M))
    .slice(0, 5)
    .map(
      (st) =>
        `• ${st.ticker}: ${st.price.toLocaleString('vi-VN')}đ (${formatSigned(st.changePct)}) · Pivot ${st.pivotPrice.toLocaleString('vi-VN')} · SL ${st.stopLossRef.toLocaleString('vi-VN')}`
    )
    .join('\n');

  const usdVnd = market.macroPatches['usdvnd']?.value || 'N/A';
  const dxy = market.macroPatches['dxy']?.value || 'N/A';
  const us10y = market.macroPatches['us10y']?.value || 'N/A';

  const topHeadlines = (news?.articles || [])
    .slice(0, 3)
    .map((a) => `• [${a.source}] ${a.title}`)
    .join('\n');

  const title =
    slot === 'PRE_MARKET'
      ? `VIETSTOCK DESK · BẢN TIN TRƯỚC PHIÊN (08:35)`
      : `VIETSTOCK DESK · TỔNG KẾT SAU PHIÊN (15:15)`;

  const sections = [
    `${title}`,
    `Phiên dữ liệu: ${market.latestTradingDate}`,
    ``,
    `1) ĐÈN TÍN HIỆU & CHỈ SỐ`,
    `• Trạng thái: ${regimeLabel}`,
    latest
      ? `• VN-Index: ${latest.vnIndex.toLocaleString('vi-VN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} (${formatSigned(latest.changePct)}) | VN30: ${latest.vn30.toLocaleString('vi-VN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
      : `• VN-Index: Đang cập nhật`,
    latest
      ? `• Thanh khoản: ~${latest.valueBilVnd.toLocaleString('vi-VN')} tỷ | Ngày phân phối (25 phiên): ${market.distributionDays25}/5`
      : `• Ngày phân phối (25 phiên): ${market.distributionDays25}/5`,
    `• Vĩ mô: USD/VND ${usdVnd} · DXY ${dxy} · US10Y ${us10y}`,
    ``,
    `2) TOP NHÓM NGÀNH DẪN SÓNG`,
    topSectors || '• Chưa đủ dữ liệu nhóm ngành.',
    ``,
    `3) TOP MÃ KỸ THUẬT & SỨC MẠNH GIÁ`,
    topStocks || '• Chưa đủ dữ liệu cổ phiếu.',
  ];

  if (topHeadlines) {
    sections.push(``, `4) TIN TỨC TÀI CHÍNH NỔI BẬT`, topHeadlines);
  }

  sections.push(
    ``,
    slot === 'PRE_MARKET'
      ? `Kỷ luật trước phiên: Không mua đuổi ATO, kiểm tra điểm cắt lỗ danh mục & tỷ lệ Margin trước 09:00.`
      : `Kỷ luật sau phiên: Rà soát danh mục cuối ngày, cập nhật Watchlist cho phiên kế tiếp tại vn30.dulieu.top.`
  );

  return sections.join('\n').slice(0, 3800);
}

export async function runScheduledTelegramBriefing(
  env: TelegramCronEnv,
  cronExpression?: string
): Promise<{ sent: boolean; reason?: string; slot: 'PRE_MARKET' | 'POST_MARKET' }> {
  // 35 1 * * 1-5 UTC = 08:35 UTC+7 (PRE_MARKET)
  // 15 8 * * 1-5 UTC = 15:15 UTC+7 (POST_MARKET)
  const slot: 'PRE_MARKET' | 'POST_MARKET' =
    cronExpression && cronExpression.startsWith('35 1 ')
      ? 'PRE_MARKET'
      : new Date().getUTCHours() < 5
      ? 'PRE_MARKET'
      : 'POST_MARKET';

  const botToken = String(env.TELEGRAM_BOT_TOKEN || '').trim();
  const chatId = String(env.TELEGRAM_CHAT_ID || '').trim();

  if (!TELEGRAM_BOT_TOKEN_REGEX.test(botToken) || !TELEGRAM_CHAT_ID_REGEX.test(chatId)) {
    return {
      sent: false,
      slot,
      reason: 'Chưa cấu hình TELEGRAM_BOT_TOKEN hoặc TELEGRAM_CHAT_ID hợp lệ trong Cloudflare Secrets.',
    };
  }

  const text = await buildScheduledBriefingMessage(slot);

  const resp = await fetch(`https://api.telegram.org/bot${botToken}/sendMessage`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      chat_id: chatId,
      text,
      disable_web_page_preview: true,
    }),
    signal: AbortSignal.timeout(10000),
  });

  const data = (await resp.json().catch(() => ({}))) as { ok?: boolean; description?: string };
  if (!resp.ok || !data.ok) {
    return {
      sent: false,
      slot,
      reason: data.description || `Telegram HTTP ${resp.status}`,
    };
  }

  return { sent: true, slot };
}
