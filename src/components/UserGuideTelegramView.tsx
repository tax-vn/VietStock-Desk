import { useEffect, useMemo, useState } from 'react';
import {
  ArrowRight,
  BookOpen,
  Check,
  Clock,
  Copy,
  Eye,
  EyeOff,
  Loader2,
  Search,
  Send,
  ShieldCheck,
  SlidersHorizontal,
  Trash2,
} from 'lucide-react';
import type {
  MarketRegime,
  NavTab,
  PortfolioPosition,
  ScoredStock,
  VnIndexSession,
  WealthAsset,
} from '../types';
import { fetchProtectedJson } from '../utils/aiClient';
import { formatVnd } from '../utils/vnMarketMath';

interface UserGuideTelegramViewProps {
  regime: MarketRegime;
  latestTradingDate: string;
  vnIndexSessions: VnIndexSession[];
  scoredStocks: ScoredStock[];
  positions: PortfolioPosition[];
  assets: WealthAsset[];
  onNavigate: (tab: NavTab) => void;
  onOpenAppearance: () => void;
}

type GuideSubTab = 'usage' | 'telegram';

interface DetectedChat {
  chatId: string;
  label: string;
  type: string;
}

const TELE_STORAGE_KEY = 'vsd_telegram_local_v1';

function loadSavedTelegramConfig(): { botToken: string; chatId: string } {
  if (typeof window === 'undefined') return { botToken: '', chatId: '' };
  try {
    const raw = window.localStorage.getItem(TELE_STORAGE_KEY);
    if (!raw) return { botToken: '', chatId: '' };
    const parsed = JSON.parse(raw) as { botToken?: string; chatId?: string };
    return {
      botToken: typeof parsed.botToken === 'string' ? parsed.botToken : '',
      chatId: typeof parsed.chatId === 'string' ? parsed.chatId : '',
    };
  } catch {
    return { botToken: '', chatId: '' };
  }
}

const MODULE_GUIDES: {
  tab: NavTab;
  zone: string;
  order: string;
  title: string;
  purpose: string;
  howToUse: string;
}[] = [
  {
    tab: 'overview',
    zone: 'Tin tức & Thị trường',
    order: '01',
    title: 'Tổng quan 2 Khung giờ vàng',
    purpose: 'Bàn điều khiển trung tâm cho 2 thời điểm quan trọng nhất trong ngày giao dịch (08:30 & sau 15:00).',
    howToUse:
      'Chuyển đổi giữa khung Trước phiên (kiểm tra Vĩ mô, tỷ trọng cổ phiếu, lịch hàng T+2.5) và Sau phiên (đếm ngày phân phối VN-Index, sóng ngành RS và Top mã đạt điểm Hợp lưu cao nhất).',
  },
  {
    tab: 'news',
    zone: 'Tin tức & Thị trường',
    order: '02',
    title: 'Tin tức & Gợi ý Cổ phiếu',
    purpose: 'Tổng hợp tự động tin tài chính chính thống từ CafeF, Vietstock, VnEconomy, VnExpress và chấm điểm tác động.',
    howToUse:
      'Gõ bất kỳ mã CP nào (VD: FPT, BID, MBB, DGC...) vào ô tra cứu để đọc tin riêng theo mã, hoặc bấm AI Tổng hợp chiến lược tin tức theo từng nhóm ngành. Bật công tắc cộng điểm tin tức để đồng bộ sang Bộ lọc.',
  },
  {
    tab: 'macro',
    zone: 'Tin tức & Thị trường',
    order: '03',
    title: 'Vĩ mô & Trạng thái thị trường',
    purpose: 'Đánh giá xu hướng chung VN-Index (Uptrend / Sideway / Downtrend) trước khi quyết định giải ngân.',
    howToUse:
      'Theo dõi tỷ giá USD/VND, chỉ số DXY, lợi suất US10Y, lãi suất OMO và số ngày phân phối trong 25 phiên gần nhất để kiểm soát tỷ trọng cổ phiếu/tiền mặt kỷ luật.',
  },
  {
    tab: 'flow',
    zone: 'Tin tức & Thị trường',
    order: '04',
    title: 'Dòng tiền & Sóng ngành',
    purpose: 'Nhận diện dòng tiền Khối ngoại, Tự doanh đang luân chuyển mạnh vào nhóm ngành dẫn dắt nào.',
    howToUse:
      'Sắp xếp nhóm ngành theo sức mạnh tương đối RS 1M/3M. Bấm trực tiếp vào tên ngành hoặc mã đầu ngành để mở nhanh sang Bộ lọc Hợp lưu.',
  },
  {
    tab: 'screener',
    zone: 'Tin tức & Thị trường',
    order: '05',
    title: 'Bộ lọc & Chấm điểm Hợp lưu (30 VN30 + Mã tự thêm)',
    purpose: 'Chấm điểm thang 100 đủ 30 mã VN30 + 10 mã Midcap theo 4 trụ cột (Vĩ mô · Ngành · BCTC · Kỹ thuật + Tin tức).',
    howToUse:
      'Bấm "+ Thêm mã vào Bộ lọc" để nạp thêm bất kỳ mã CP nào trên HOSE/HNX/UPCoM (hoặc nạp nhanh toàn bộ mã từ Tài sản & Watchlist) — hệ thống tự tải lịch sử 120 phiên, P/E, P/B, ROE và chấm điểm ngay. Bấm vào từng dòng để xem vùng Pivot/Cắt lỗ, tùy chỉnh trọng số hoặc dùng AI Gợi ý mã CP.',
  },
  {
    tab: 'fundamental',
    zone: 'Tin tức & Thị trường',
    order: '06',
    title: 'Cơ bản chuẩn VAS & Lịch sự kiện',
    purpose: 'Soi chất lượng lợi nhuận, dòng tiền doanh nghiệp theo chuẩn VAS và theo dõi lịch cổ tức/phát hành.',
    howToUse:
      'Kiểm tra tỷ lệ CFO/LNST, tăng trưởng doanh thu/lợi nhuận, định giá P/E–P/B (hoặc NIM, CASA, LLR với Ngân hàng) và lịch GDKHQ, cổ tức, giao dịch nội bộ.',
  },
  {
    tab: 'wealth',
    zone: 'Quản lý Tài sản',
    order: '07',
    title: 'Tổng Tài sản Đa sàn, Bán trừ tồn & AI Kịch bản',
    purpose: 'Gom toàn bộ cổ phiếu (VPS, SSI, TCBS...), chứng chỉ quỹ Fmarket (ZaloPay), Vàng vật chất và Tiền mặt vào một bảng chuẩn xác.',
    howToUse:
      'Tab 1 (Tổng hợp Tài sản Hiện có) tự gộp các đợt mua theo Giá TB bình quân gia quyền. Bấm "+ Thêm đợt mua" hoặc "Ghi nhận bán" (chọn nhanh 25%/50%/75%/100%) để hệ thống tự trừ khối lượng và tính Lãi/Lỗ đã chốt. Tab 2 (Nhật ký Ghi chép) lưu mọi giao dịch Mua/Bán để đối chiếu, sửa/xóa. Hỗ trợ Import Excel thông minh (tự phân biệt Tổng giá vốn hay Đơn giá) và AI lập kịch bản thu mua / chốt lời / cắt lỗ chi tiết từng mã.',
  },
  {
    tab: 'portfolio',
    zone: 'Quản lý Tài sản',
    order: '08',
    title: 'Danh mục, Margin & Nhật ký lệnh',
    purpose: 'Kiểm soát sức mua Margin, phí/thuế bán 0,1%, lãi vay margin, lịch hàng về T+2.5 và ngưỡng Call Margin.',
    howToUse:
      'Nhập các vị thế đang giao dịch cùng thông số NAV/Margin để theo dõi tỷ lệ ký quỹ Rtt, khoảng cách tới Call Margin/Force Sell và rút bài học sau mỗi lệnh đóng.',
  },
  {
    tab: 'ai-access',
    zone: 'Quản trị & Hệ thống',
    order: '09',
    title: 'Quản trị Quyền & Hạn mức sử dụng AI',
    purpose: 'Kiểm soát quyền truy cập các tính năng phân tích AI và định mức lượt gọi AI mỗi ngày theo từng tài khoản.',
    howToUse:
      'Tài khoản mới có thể gửi yêu cầu cấp quyền AI kèm lý do ngay tại đây và xem số lượt còn lại trong ngày. Tài khoản quản trị chính (thongbao.khaithue@gmail.com) duyệt/từ chối yêu cầu, bật/tắt quyền và điều chỉnh hạn mức ngày cho từng người dùng.',
  },
];

const GITHUB_ACTIONS_CRON_SNIPPET = `# .github/workflows/vietstock-telegram-eod.yml
name: VietStock Desk Telegram EOD
on:
  schedule:
    - cron: '30 8 * * 1-5' # 15:30 giờ Việt Nam (UTC+7), Thứ 2 - Thứ 6
  workflow_dispatch:

jobs:
  send-report:
    runs-on: ubuntu-latest
    steps:
      - name: Gửi báo cáo VN-Index cuối phiên qua Telegram
        env:
          TELEGRAM_BOT_TOKEN: \${{ secrets.TELEGRAM_BOT_TOKEN }}
          TELEGRAM_CHAT_ID: \${{ secrets.TELEGRAM_CHAT_ID }}
        run: |
          python3 -c '
          import os, urllib.request, json
          token = os.environ["TELEGRAM_BOT_TOKEN"]
          chat_id = os.environ["TELEGRAM_CHAT_ID"]
          msg = "[VIETSTOCK DESK · 15:30]\\nĐã kết thúc phiên giao dịch. Mở VietStock Desk để kiểm tra Market Regime, RS ngành và điểm Hợp lưu cuối ngày."
          req = urllib.request.Request(
              f"https://api.telegram.org/bot{token}/sendMessage",
              data=json.dumps({"chat_id": chat_id, "text": msg}).encode(),
              headers={"Content-Type": "application/json"},
          )
          urllib.request.urlopen(req, timeout=10)
          '`;

export function UserGuideTelegramView({
  regime,
  latestTradingDate,
  vnIndexSessions,
  scoredStocks,
  positions,
  assets,
  onNavigate,
  onOpenAppearance,
}: UserGuideTelegramViewProps) {
  const [subTab, setSubTab] = useState<GuideSubTab>('usage');

  const initialTele = useMemo(() => loadSavedTelegramConfig(), []);
  const [botToken, setBotToken] = useState(initialTele.botToken);
  const [chatId, setChatId] = useState(initialTele.chatId);
  const [showToken, setShowToken] = useState(false);

  const [detecting, setDetecting] = useState(false);
  const [detectedChats, setDetectedChats] = useState<DetectedChat[]>([]);
  const [sendingType, setSendingType] = useState<'test' | 'report' | null>(null);
  const [feedback, setFeedback] = useState<{ kind: 'success' | 'error' | 'info'; text: string } | null>(
    null
  );
  const [copiedCron, setCopiedCron] = useState(false);
  const [cronStatus, setCronStatus] = useState<{
    cronConfigured: boolean;
    hasBotSecret: boolean;
    hasChatSecret: boolean;
    aiAllowlistActive: boolean;
    schedules: string[];
  } | null>(null);
  const [cronTesting, setCronTesting] = useState(false);
  const [cronTestMsg, setCronTestMsg] = useState<{ kind: 'success' | 'error'; text: string } | null>(
    null
  );

  useEffect(() => {
    if (subTab !== 'telegram') return;
    let active = true;
    fetchProtectedJson<{
      cronConfigured: boolean;
      hasBotSecret: boolean;
      hasChatSecret: boolean;
      aiAllowlistActive: boolean;
      schedules: string[];
    }>('/api/telegram/cron-status', { method: 'GET' })
      .then((res) => {
        if (active) setCronStatus(res);
      })
      .catch(() => {
        // User may not be signed in yet
      });
    return () => {
      active = false;
    };
  }, [subTab]);

  const defaultReportText = useMemo(() => {
    const latestSession =
      vnIndexSessions.length > 0 ? vnIndexSessions[vnIndexSessions.length - 1] : null;
    const topStocks = [...scoredStocks]
      .sort((a, b) => b.totalScore - a.totalScore)
      .slice(0, 5);
    const totalWealthCost = Math.max(
      0,
      assets.reduce((sum, a) => {
        const amount = (Number(a.quantity) || 0) * (Number(a.avgBuyPrice) || 0);
        return a.transactionType === 'SELL' ? sum - amount : sum + amount;
      }, 0)
    );

    const lines: string[] = [
      `[VIETSTOCK DESK · BÁO CÁO NHANH]`,
      `Ngày dữ liệu: ${latestTradingDate || 'Phiên gần nhất'}`,
      `Market Regime: ${regime}`,
    ];

    if (latestSession) {
      const sign = latestSession.changePct >= 0 ? '+' : '';
      lines.push(
        `VN-Index: ${latestSession.vnIndex.toFixed(1)} (${sign}${latestSession.changePct.toFixed(2)}%) · GTGD: ${Math.round(latestSession.valueBilVnd).toLocaleString('vi-VN')} tỷ`
      );
    }

    if (topStocks.length > 0) {
      lines.push('');
      lines.push('Top 5 cổ phiếu điểm Hợp lưu cao nhất:');
      for (const s of topStocks) {
        const sign = s.changePct >= 0 ? '+' : '';
        lines.push(
          `• ${s.ticker} (${s.sector}): ${s.totalScore}đ | Giá ${formatVnd(s.price)} (${sign}${s.changePct.toFixed(1)}%) | Cắt lỗ tham chiếu ${formatVnd(s.stopLossRef)}`
        );
      }
    }

    lines.push('');
    lines.push(
      `Danh mục theo dõi: ${positions.length} vị thế CP · ${assets.length} tài sản (giá vốn ${formatVnd(totalWealthCost)})`
    );
    lines.push('Lưu ý: Dữ liệu hỗ trợ kỷ luật quản trị vốn, không khuyến nghị mua/bán.');
    return lines.join('\n');
  }, [vnIndexSessions, scoredStocks, latestTradingDate, regime, positions.length, assets]);

  const [customReport, setCustomReport] = useState<string>('');
  const activeReportMessage = customReport.trim().length > 0 ? customReport : defaultReportText;

  const handleSaveLocal = () => {
    try {
      window.localStorage.setItem(
        TELE_STORAGE_KEY,
        JSON.stringify({ botToken: botToken.trim(), chatId: chatId.trim() })
      );
      setFeedback({
        kind: 'success',
        text: 'Đã lưu Bot Token và Chat ID cục bộ trên trình duyệt này (không đồng bộ lên máy chủ công khai).',
      });
    } catch {
      setFeedback({ kind: 'error', text: 'Không thể lưu vào bộ nhớ trình duyệt.' });
    }
  };

  const handleClearLocal = () => {
    setBotToken('');
    setChatId('');
    setDetectedChats([]);
    try {
      window.localStorage.removeItem(TELE_STORAGE_KEY);
    } catch {
      // ignore
    }
    setFeedback({ kind: 'info', text: 'Đã xóa Bot Token và Chat ID khỏi trình duyệt.' });
  };

  const handleDetectChatId = async () => {
    const cleanToken = botToken.trim();
    if (!cleanToken) {
      setFeedback({
        kind: 'error',
        text: 'Vui lòng dán Bot Token lấy từ @BotFather trước khi bấm Tự động dò Chat ID.',
      });
      return;
    }
    setDetecting(true);
    setFeedback(null);
    setDetectedChats([]);
    try {
      const data = await fetchProtectedJson<{
        chats?: DetectedChat[];
        hint?: string;
      }>('/api/telegram/detect-chat', {
        method: 'POST',
        body: { botToken: cleanToken },
      });
      const list = data.chats || [];
      setDetectedChats(list);
      if (list.length === 0) {
        setFeedback({
          kind: 'info',
          text:
            data.hint ||
            'Chưa thấy tin nhắn mới tới Bot. Hãy mở Telegram, nhắn /start cho Bot rồi bấm dò lại.',
        });
      } else {
        setChatId(list[0].chatId);
        setFeedback({
          kind: 'success',
          text: `Đã tìm thấy ${list.length} cuộc trò chuyện và tự điền Chat ID: ${list[0].chatId} (${list[0].label}).`,
        });
      }
    } catch (err) {
      setFeedback({
        kind: 'error',
        text: err instanceof Error ? err.message : 'Lỗi kết nối mạng khi dò Chat ID. Vui lòng thử lại.',
      });
    } finally {
      setDetecting(false);
    }
  };

  const handleSendTelegram = async (kind: 'test' | 'report') => {
    const cleanToken = botToken.trim();
    const cleanChatId = chatId.trim();
    if (!cleanToken || !cleanChatId) {
      setFeedback({
        kind: 'error',
        text: 'Vui lòng nhập đầy đủ Bot Token và Chat ID trước khi gửi.',
      });
      return;
    }

    const message =
      kind === 'test'
        ? `[VIETSTOCK DESK] Kết nối Telegram thành công lúc ${new Date().toLocaleTimeString('vi-VN')}!\nBạn đã sẵn sàng nhận báo cáo thị trường, điểm Hợp lưu và nhắc nhở kỷ luật danh mục.`
        : activeReportMessage;

    setSendingType(kind);
    setFeedback(null);
    try {
      await fetchProtectedJson<{ ok?: boolean }>('/api/telegram/send', {
        method: 'POST',
        body: {
          botToken: cleanToken,
          chatId: cleanChatId,
          message,
        },
      });
      // Save working credentials locally so user doesn't have to re-enter next time
      try {
        window.localStorage.setItem(
          TELE_STORAGE_KEY,
          JSON.stringify({ botToken: cleanToken, chatId: cleanChatId })
        );
      } catch {
        // ignore
      }
      setFeedback({
        kind: 'success',
        text:
          kind === 'test'
            ? 'Đã gửi tin kiểm tra thành công! Hãy mở ứng dụng Telegram để xem tin nhắn vừa nhận.'
            : 'Đã gửi bản tin Thị trường & Danh mục sang Telegram thành công!',
      });
    } catch (err) {
      setFeedback({
        kind: 'error',
        text: err instanceof Error ? err.message : 'Lỗi kết nối khi gửi tin nhắn sang Telegram.',
      });
    } finally {
      setSendingType(null);
    }
  };

  const handleRunCronTest = async (slot: 'PRE_MARKET' | 'POST_MARKET') => {
    setCronTesting(true);
    setCronTestMsg(null);
    try {
      await fetchProtectedJson<{ ok: boolean }>('/api/telegram/run-cron-test', {
        method: 'POST',
        body: { slot },
      });
      setCronTestMsg({
        kind: 'success',
        text:
          slot === 'PRE_MARKET'
            ? 'Đã bắn thử Bản tin Trước phiên (08:35) từ Cloudflare Secrets về Telegram thành công!'
            : 'Đã bắn thử Bản tin Sau phiên (15:15) từ Cloudflare Secrets về Telegram thành công!',
      });
    } catch (err) {
      setCronTestMsg({
        kind: 'error',
        text: err instanceof Error ? err.message : 'Không thể chạy thử Cron Telegram lúc này.',
      });
    } finally {
      setCronTesting(false);
    }
  };

  const handleCopyCron = async () => {
    try {
      await navigator.clipboard.writeText(GITHUB_ACTIONS_CRON_SNIPPET);
      setCopiedCron(true);
      setTimeout(() => setCopiedCron(false), 2500);
    } catch {
      setCopiedCron(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Page Header + Clean Segmented Switcher */}
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-100">
            Hướng dẫn sử dụng &amp; Kết nối Telegram
          </h1>
          <p className="text-sm text-slate-600 dark:text-slate-400 mt-1">
            Quy trình vận hành hằng ngày cho nhà đầu tư cá nhân và hướng dẫn cấu hình Bot Telegram nhận báo cáo tức thì.
          </p>
        </div>

        <div className="grid grid-cols-2 sm:inline-flex items-center gap-1 p-1 rounded-lg bg-slate-200/70 dark:bg-slate-800/80 w-full sm:w-auto">
          <button
            type="button"
            onClick={() => setSubTab('usage')}
            className={`px-3.5 py-2 rounded-md text-xs font-medium inline-flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap ${
              subTab === 'usage'
                ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
            }`}
          >
            <BookOpen className="w-3.5 h-3.5" />
            Hướng dẫn sử dụng
          </button>
          <button
            type="button"
            onClick={() => setSubTab('telegram')}
            className={`px-3.5 py-2 rounded-md text-xs font-medium inline-flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap ${
              subTab === 'telegram'
                ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
            }`}
          >
            <Send className="w-3.5 h-3.5" />
            Kết nối Telegram Bot
          </button>
        </div>
      </div>

      {subTab === 'usage' ? (
        <div className="space-y-6">
          {/* 1. Daily Routine */}
          <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-3 border-b border-slate-200 dark:border-slate-800">
              <div>
                <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                  1. Quy trình sử dụng 2 Khung giờ vàng (15 phút mỗi ngày)
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  Giữ kỷ luật giao dịch mà không cần bám bảng điện tử cả ngày.
                </p>
              </div>
              <button
                type="button"
                onClick={() => onNavigate('overview')}
                className="text-xs font-medium text-slate-700 dark:text-slate-300 hover:underline inline-flex items-center gap-1 whitespace-nowrap self-start sm:self-auto"
              >
                Mở Tổng quan 2 Khung giờ
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-6 text-xs">
              <div className="space-y-2.5">
                <div className="flex items-center justify-between">
                  <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                    Trước giờ mở cửa (08:30 – 09:00)
                  </h3>
                  <span className="font-mono tabular-nums text-[11px] text-slate-500 dark:text-slate-400">
                    5–7 phút
                  </span>
                </div>
                <ol className="space-y-2 text-slate-600 dark:text-slate-300 list-decimal list-inside leading-relaxed">
                  <li>
                    Kiểm tra <strong>Trạng thái thị trường (Market Regime)</strong>, tỷ giá USD/VND và chỉ số DXY để chốt giới hạn tỷ trọng cổ phiếu trong ngày.
                  </li>
                  <li>
                    Đọc nhanh mục <strong>Tin tức &amp; Gợi ý CP</strong> xem có tin đột biến cho nhóm ngành hoặc mã đang nắm giữ.
                  </li>
                  <li>
                    Kiểm tra tab <strong>Danh mục &amp; Margin</strong>: xem hàng T+2.5 về lúc 13:00, tỷ lệ ký quỹ Rtt và ghi nhớ sẵn mức giá cắt lỗ nếu thị trường đảo chiều.
                  </li>
                </ol>
              </div>

              <div className="space-y-2.5 md:border-l md:border-slate-200 md:dark:border-slate-800 md:pl-6">
                <div className="flex items-center justify-between">
                  <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                    Sau giờ đóng cửa (15:00 – 15:30)
                  </h3>
                  <span className="font-mono tabular-nums text-[11px] text-slate-500 dark:text-slate-400">
                    8–10 phút
                  </span>
                </div>
                <ol className="space-y-2 text-slate-600 dark:text-slate-300 list-decimal list-inside leading-relaxed">
                  <li>
                    Bấm <strong>Làm mới</strong> ở cột trái để cập nhật giá chốt phiên VN-Index, số ngày phân phối và dòng tiền Khối ngoại/Tự doanh.
                  </li>
                  <li>
                    Mở <strong>Bộ lọc &amp; Chấm điểm</strong> lọc các mã đạt Hợp lưu cao, đưa ứng viên vào Watchlist kèm vùng giá Pivot &amp; cắt lỗ.
                  </li>
                  <li>
                    Cập nhật lệnh phát sinh trong ngày, kiểm tra lãi/lỗ tại <strong>Tổng Tài sản &amp; AI</strong> và bấm gửi bản tin tổng kết qua <strong>Telegram</strong>.
                  </li>
                </ol>
              </div>
            </div>
          </section>

          {/* 2. Module-by-Module Guide Table */}
          <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
            <div className="px-4 sm:px-5 py-4 border-b border-slate-200 dark:border-slate-800">
              <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                2. Hướng dẫn thao tác từng phân hệ (3 Khu vực chính)
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                Menu được chia rõ thành 3 nhóm: Tin tức &amp; Thị trường, Quản lý Tài sản, và Quản trị &amp; Hệ thống. Bấm nút mở nhanh để đi thẳng tới phân hệ tương ứng.
              </p>
            </div>

            <div className="divide-y divide-slate-200 dark:divide-slate-800">
              {MODULE_GUIDES.map((item) => (
                <div
                  key={item.tab}
                  className="px-4 sm:px-5 py-4 flex flex-col lg:flex-row lg:items-center justify-between gap-3 hover:bg-slate-50/70 dark:hover:bg-slate-800/30 transition-colors"
                >
                  <div className="space-y-1 max-w-4xl">
                    <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
                      <span className="font-mono tabular-nums text-xs text-slate-400 dark:text-slate-500">
                        {item.order}.
                      </span>
                      <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                        {item.title}
                      </h3>
                      <span className="text-[11px] font-medium text-slate-400 dark:text-slate-500">
                        · {item.zone}
                      </span>
                    </div>
                    <p className="text-xs text-slate-500 dark:text-slate-400 pl-0 sm:pl-6">
                      {item.purpose}
                    </p>
                    <p className="text-xs text-slate-700 dark:text-slate-300 pl-0 sm:pl-6 leading-relaxed">
                      <span className="font-medium text-slate-900 dark:text-slate-100">Cách dùng: </span>
                      {item.howToUse}
                    </p>
                  </div>

                  <button
                    type="button"
                    onClick={() => onNavigate(item.tab)}
                    className="sm:ml-6 lg:ml-0 px-3.5 py-2 sm:py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 inline-flex items-center justify-center gap-1.5 whitespace-nowrap shrink-0 self-start lg:self-center transition-colors"
                  >
                    Mở phân hệ
                    <ArrowRight className="w-3.5 h-3.5" />
                  </button>
                </div>
              ))}
            </div>
          </section>

          {/* 3. Appearance, Cloud Sync & Mobile PWA Tips */}
          <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 sm:p-5 space-y-4">
            <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
              3. Tùy chỉnh Giao diện, Đồng bộ đám mây &amp; Trải nghiệm trên Điện thoại
            </h2>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-6 text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
              <div className="space-y-2">
                <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  Tùy chỉnh Giao diện &amp; Font chữ
                </h3>
                <p>
                  Bấm biểu tượng <strong>Giao diện</strong> ở góc trên bên phải để đổi Sáng/Tối/Hệ thống, chọn 4 màu nhấn, đổi 4 bộ font chữ (Public Sans, Be Vietnam Pro, Manrope, Source Serif 4), tăng giảm cỡ chữ (92%–115%) và mật độ bảng. Thiết lập tự đồng bộ theo tài khoản Google.
                </p>
                <button
                  type="button"
                  onClick={onOpenAppearance}
                  className="px-3.5 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-medium text-slate-800 dark:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800 inline-flex items-center gap-1.5 transition-colors"
                >
                  <SlidersHorizontal className="w-3.5 h-3.5" />
                  Mở bảng chỉnh Giao diện ngay
                </button>
              </div>

              <div className="space-y-2 md:border-l md:border-slate-200 md:dark:border-slate-800 md:pl-6">
                <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  Đồng bộ Google, Import Excel &amp; Đối chiếu
                </h3>
                <p>
                  Đăng nhập Google để đồng bộ riêng tư Danh mục, Margin, Watchlist và Tổng Tài sản trên Cloud Firestore giữa máy tính và điện thoại. Tại <strong>Tổng Tài sản &amp; AI</strong>, bạn có thể nhập file Excel danh mục (tự động nhận diện cột Tổng giá vốn hay Đơn giá), ghi nhận lệnh Bán tự trừ tồn và kiểm tra lại trong tab <strong>Nhật ký Ghi chép</strong>.
                </p>
              </div>

              <div className="space-y-2 md:border-l md:border-slate-200 md:dark:border-slate-800 md:pl-6">
                <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  Sử dụng trên Điện thoại &amp; Cài ứng dụng (PWA)
                </h3>
                <p>
                  Trên điện thoại, thanh điều hướng cố định ở cạnh dưới giúp chuyển nhanh bằng một tay giữa <strong>Tổng quan · Tin tức · Bộ lọc · Tài sản · Menu</strong>; bảng cổ phiếu và tài sản tự chuyển sang dạng thẻ gọn gàng. Bấm <strong>Cài ứng dụng</strong> (hoặc Chia sẻ → Thêm vào Màn hình chính trên Safari) để mở toàn màn hình như app di động.
                </p>
              </div>
            </div>
          </section>
        </div>
      ) : (
        <div className="space-y-6">
          {/* 1. Step-by-Step Telegram Bot Setup */}
          <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4">
            <div>
              <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                1. Hướng dẫn tạo Telegram Bot &amp; Lấy Chat ID (chỉ mất 2 phút)
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                Thực hiện đúng 4 bước dưới đây trên ứng dụng Telegram điện thoại hoặc máy tính.
              </p>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-5 pt-1 text-xs">
              <div className="space-y-1.5">
                <div className="font-mono text-[11px] text-slate-400 dark:text-slate-500">
                  Bước 01 · Tạo Bot
                </div>
                <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  Nhắn cho @BotFather
                </h3>
                <p className="text-slate-600 dark:text-slate-300 leading-relaxed">
                  Mở Telegram, tìm <strong>@BotFather</strong> (tài khoản có dấu tích xanh chính chủ). Gửi lệnh <code className="font-mono bg-slate-100 dark:bg-slate-800 px-1 py-0.5 rounded">/newbot</code>.
                </p>
              </div>

              <div className="space-y-1.5 lg:border-l lg:border-slate-200 lg:dark:border-slate-800 lg:pl-5">
                <div className="font-mono text-[11px] text-slate-400 dark:text-slate-500">
                  Bước 02 · Lấy Token
                </div>
                <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  Đặt tên &amp; Copy HTTP API Token
                </h3>
                <p className="text-slate-600 dark:text-slate-300 leading-relaxed">
                  Nhập tên hiển thị (VD: <em>VietStock Của Tôi</em>), sau đó nhập username kết thúc bằng <strong>bot</strong> (VD: <code className="font-mono bg-slate-100 dark:bg-slate-800 px-1 py-0.5 rounded">vietstock_abc_bot</code>). Copy chuỗi Token dạng <code className="font-mono">123456:AAH...</code>.
                </p>
              </div>

              <div className="space-y-1.5 lg:border-l lg:border-slate-200 lg:dark:border-slate-800 lg:pl-5">
                <div className="font-mono text-[11px] text-slate-400 dark:text-slate-500">
                  Bước 03 · Kích hoạt (Quan trọng)
                </div>
                <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  Mở Bot và nhấn Start
                </h3>
                <p className="text-slate-600 dark:text-slate-300 leading-relaxed">
                  Bấm vào đường link <code className="font-mono">t.me/ten_bot_cua_ban</code> mà BotFather vừa gửi, nhấn nút <strong>Start</strong> (hoặc nhắn chữ <em>hi</em>). Nếu muốn gửi vào Nhóm, thêm Bot vào nhóm đó và nhắn 1 tin.
                </p>
              </div>

              <div className="space-y-1.5 lg:border-l lg:border-slate-200 lg:dark:border-slate-800 lg:pl-5">
                <div className="font-mono text-[11px] text-slate-400 dark:text-slate-500">
                  Bước 04 · Lấy Chat ID &amp; Kiểm thử
                </div>
                <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  Tự động dò ngay bên dưới
                </h3>
                <p className="text-slate-600 dark:text-slate-300 leading-relaxed">
                  Dán Bot Token vào ô bên dưới rồi bấm <strong>Tự động dò Chat ID</strong> (hoặc nhắn <code className="font-mono">@userinfobot</code> để lấy dãy số ID). Sau đó bấm <strong>Gửi tin kiểm tra</strong>.
                </p>
              </div>
            </div>
          </section>

          {/* 2. Live Interactive Telegram Connector & Instant Report Sender */}
          <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-5">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-3 border-b border-slate-200 dark:border-slate-800">
              <div>
                <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                  2. Kết nối &amp; Gửi Báo cáo trực tiếp sang Telegram
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 flex items-center gap-1.5">
                  <ShieldCheck className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
                  Bot Token chỉ lưu cục bộ trên trình duyệt của bạn, không lưu lên cơ sở dữ liệu công khai.
                </p>
              </div>
              {(botToken || chatId) && (
                <button
                  type="button"
                  onClick={handleClearLocal}
                  className="text-xs font-medium text-red-600 dark:text-red-400 hover:underline inline-flex items-center gap-1 self-start sm:self-auto"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  Xóa cấu hình đã lưu
                </button>
              )}
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
              {/* Left Form: Credentials & Actions */}
              <div className="lg:col-span-6 space-y-4">
                <div className="space-y-1.5">
                  <label
                    htmlFor="tele-bot-token"
                    className="block text-xs font-medium text-slate-700 dark:text-slate-300"
                  >
                    Telegram Bot Token (từ @BotFather)
                  </label>
                  <div className="relative">
                    <input
                      id="tele-bot-token"
                      type={showToken ? 'text' : 'password'}
                      value={botToken}
                      onChange={(e) => setBotToken(e.target.value)}
                      placeholder="VD: 7412345678:AAHxxxxxxxxxxxxxxxxxxxxxxxxxxxxx"
                      autoComplete="off"
                      className="w-full px-3 py-2 pr-10 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs font-mono text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[var(--vsd-accent)]"
                    />
                    <button
                      type="button"
                      onClick={() => setShowToken((s) => !s)}
                      aria-label={showToken ? 'Ẩn Bot Token' : 'Hiện Bot Token'}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
                    >
                      {showToken ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                </div>

                <div className="space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <label
                      htmlFor="tele-chat-id"
                      className="block text-xs font-medium text-slate-700 dark:text-slate-300"
                    >
                      Telegram Chat ID (cá nhân hoặc nhóm)
                    </label>
                    <button
                      type="button"
                      onClick={() => void handleDetectChatId()}
                      disabled={detecting}
                      className="text-xs font-medium text-emerald-700 dark:text-emerald-400 hover:underline inline-flex items-center gap-1 disabled:opacity-50"
                    >
                      {detecting ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <Search className="w-3.5 h-3.5" />
                      )}
                      Tự động dò Chat ID
                    </button>
                  </div>
                  <input
                    id="tele-chat-id"
                    type="text"
                    value={chatId}
                    onChange={(e) => setChatId(e.target.value)}
                    placeholder="VD: 987654321 (hoặc -1001234567890 nếu là Nhóm)"
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs font-mono text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[var(--vsd-accent)]"
                  />
                </div>

                {detectedChats.length > 0 && (
                  <div className="space-y-1.5">
                    <span className="block text-[11px] font-medium text-slate-500 dark:text-slate-400">
                      Chọn nhanh cuộc trò chuyện vừa tìm thấy:
                    </span>
                    <div className="flex flex-wrap gap-1.5">
                      {detectedChats.map((c) => (
                        <button
                          key={c.chatId}
                          type="button"
                          onClick={() => setChatId(c.chatId)}
                          className={`px-2.5 py-1.5 rounded-lg border text-xs transition-colors ${
                            chatId === c.chatId
                              ? 'border-[var(--vsd-accent)] bg-slate-100 dark:bg-slate-800 text-slate-900 dark:text-slate-100 font-medium'
                              : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800'
                          }`}
                        >
                          {c.label} · <span className="font-mono">{c.chatId}</span>
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                <div className="flex flex-wrap items-center gap-2 pt-1">
                  <button
                    type="button"
                    onClick={handleSaveLocal}
                    className="px-3.5 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-medium text-slate-800 dark:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors whitespace-nowrap"
                  >
                    Lưu trên máy này
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleSendTelegram('test')}
                    disabled={sendingType !== null}
                    className="px-3.5 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-medium text-slate-800 dark:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800 inline-flex items-center gap-1.5 disabled:opacity-50 transition-colors whitespace-nowrap"
                  >
                    {sendingType === 'test' ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <Send className="w-3.5 h-3.5" />
                    )}
                    Gửi tin kiểm tra
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleSendTelegram('report')}
                    disabled={sendingType !== null}
                    className="px-4 py-2 rounded-lg bg-[var(--vsd-accent)] text-[var(--vsd-accent-fg)] text-xs font-medium hover:opacity-90 inline-flex items-center gap-1.5 disabled:opacity-50 transition-opacity whitespace-nowrap"
                  >
                    {sendingType === 'report' ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <Send className="w-3.5 h-3.5" />
                    )}
                    Gửi Báo cáo Thị trường ngay
                  </button>
                </div>

                {feedback && (
                  <div
                    role="status"
                    className={`rounded-lg border px-3.5 py-2.5 text-xs leading-relaxed ${
                      feedback.kind === 'success'
                        ? 'border-emerald-200 dark:border-emerald-900/60 bg-emerald-50/70 dark:bg-emerald-950/30 text-emerald-800 dark:text-emerald-300'
                        : feedback.kind === 'error'
                          ? 'border-red-200 dark:border-red-900/60 bg-red-50/70 dark:bg-red-950/30 text-red-800 dark:text-red-300'
                          : 'border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/50 text-slate-700 dark:text-slate-200'
                    }`}
                  >
                    {feedback.text}
                  </div>
                )}
              </div>

              {/* Right Preview: Editable Report Content */}
              <div className="lg:col-span-6 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <label
                    htmlFor="tele-report-preview"
                    className="block text-xs font-medium text-slate-700 dark:text-slate-300"
                  >
                    Xem trước nội dung bản tin sẽ gửi (có thể chỉnh sửa)
                  </label>
                  {customReport.trim().length > 0 && (
                    <button
                      type="button"
                      onClick={() => setCustomReport('')}
                      className="text-[11px] font-medium text-slate-500 hover:text-slate-900 dark:hover:text-slate-100 underline"
                    >
                      Khôi phục bản tự động
                    </button>
                  )}
                </div>
                <textarea
                  id="tele-report-preview"
                  rows={10}
                  value={activeReportMessage}
                  onChange={(e) => setCustomReport(e.target.value)}
                  className="w-full px-3 py-2.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 text-xs font-mono text-slate-800 dark:text-slate-200 leading-relaxed focus:outline-none focus:ring-2 focus:ring-[var(--vsd-accent)]"
                />
              </div>
            </div>
          </section>

          {/* 3. Built-in Cloudflare Workers Cron Triggers & Security Secrets */}
          <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4">
            <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
              <div>
                <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100 flex items-center gap-2">
                  <Clock className="w-4 h-4 text-[var(--vsd-accent)]" />
                  3. Tự động gửi 2 khung giờ 08:35 &amp; 15:15 ngay trên Cloudflare Workers
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  Hệ thống đã gắn sẵn lịch Cron Trigger (Thứ 2 – Thứ 6 giờ VN). Bạn chỉ cần thêm 2 biến bí mật trên Cloudflare Workers để nhận báo cáo tự động ngay cả khi tắt máy.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => void handleRunCronTest('PRE_MARKET')}
                  disabled={cronTesting}
                  className="px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-50 transition-colors whitespace-nowrap"
                >
                  Chạy thử bản 08:35
                </button>
                <button
                  type="button"
                  onClick={() => void handleRunCronTest('POST_MARKET')}
                  disabled={cronTesting}
                  className="px-3 py-1.5 rounded-lg bg-[var(--vsd-accent)] text-[var(--vsd-accent-fg)] text-xs font-medium hover:opacity-90 disabled:opacity-50 transition-opacity whitespace-nowrap"
                >
                  {cronTesting ? 'Đang gửi...' : 'Chạy thử bản 15:15'}
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-xs">
              <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/50 p-3.5 space-y-1">
                <div className="font-mono font-semibold text-slate-900 dark:text-slate-100">
                  TELEGRAM_BOT_TOKEN
                </div>
                <div className="text-slate-600 dark:text-slate-400">
                  Secret chứa mã Bot từ @BotFather.{' '}
                  {cronStatus && (
                    <strong className={cronStatus.hasBotSecret ? 'text-emerald-600 dark:text-emerald-400' : 'text-amber-600 dark:text-amber-400'}>
                      {cronStatus.hasBotSecret ? 'Đã cấu hình' : 'Chưa cài đặt'}
                    </strong>
                  )}
                </div>
              </div>
              <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/50 p-3.5 space-y-1">
                <div className="font-mono font-semibold text-slate-900 dark:text-slate-100">
                  TELEGRAM_CHAT_ID
                </div>
                <div className="text-slate-600 dark:text-slate-400">
                  Secret chứa Chat ID của bạn/nhóm.{' '}
                  {cronStatus && (
                    <strong className={cronStatus.hasChatSecret ? 'text-emerald-600 dark:text-emerald-400' : 'text-amber-600 dark:text-amber-400'}>
                      {cronStatus.hasChatSecret ? 'Đã cấu hình' : 'Chưa cài đặt'}
                    </strong>
                  )}
                </div>
              </div>
              <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/50 p-3.5 space-y-1">
                <div className="font-mono font-semibold text-slate-900 dark:text-slate-100">
                  ALLOWED_AI_EMAILS <span className="font-sans font-normal text-slate-500">(Tùy chọn)</span>
                </div>
                <div className="text-slate-600 dark:text-slate-400">
                  Điền Gmail của bạn (cách nhau dấu phẩy) nếu chỉ muốn riêng bạn dùng được AI.{' '}
                  {cronStatus && (
                    <strong className="text-slate-800 dark:text-slate-200">
                      {cronStatus.aiAllowlistActive ? 'Đang khóa theo danh sách' : 'Mở cho tài khoản đã đăng nhập'}
                    </strong>
                  )}
                </div>
              </div>
            </div>

            <div className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
              <strong>Cách cài đặt (1 phút):</strong> Vào Cloudflare Dashboard → <strong>Workers &amp; Pages → vietstock-desk → Settings → Variables and Secrets → Add</strong> → chọn loại <strong>Secret</strong>, nhập tên và giá trị các biến trên rồi bấm <strong>Save</strong>.
            </div>

            {cronTestMsg && (
              <div
                role="status"
                className={`rounded-lg border px-3.5 py-2.5 text-xs ${
                  cronTestMsg.kind === 'success'
                    ? 'border-emerald-200 dark:border-emerald-900/60 bg-emerald-50/70 dark:bg-emerald-950/30 text-emerald-800 dark:text-emerald-300'
                    : 'border-amber-200 dark:border-amber-900/60 bg-amber-50/70 dark:bg-amber-950/30 text-amber-800 dark:text-amber-300'
                }`}
              >
                {cronTestMsg.text}
              </div>
            )}

            <details className="pt-2 border-t border-slate-200 dark:border-slate-800">
              <summary className="text-xs font-medium text-slate-600 dark:text-slate-400 cursor-pointer hover:text-slate-900 dark:hover:text-slate-100">
                Phương án dự phòng: Cấu hình lịch nhắc bằng GitHub Actions YAML
              </summary>
              <div className="mt-3 space-y-2">
                <div className="flex justify-end">
                  <button
                    type="button"
                    onClick={() => void handleCopyCron()}
                    className="px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 inline-flex items-center gap-1.5 transition-colors"
                  >
                    {copiedCron ? (
                      <>
                        <Check className="w-3.5 h-3.5 text-emerald-600" />
                        Đã sao chép YAML
                      </>
                    ) : (
                      <>
                        <Copy className="w-3.5 h-3.5" />
                        Sao chép cấu hình mẫu
                      </>
                    )}
                  </button>
                </div>
                <pre className="p-4 rounded-lg bg-slate-950 text-slate-100 text-[11px] font-mono overflow-x-auto leading-relaxed">
                  {GITHUB_ACTIONS_CRON_SNIPPET}
                </pre>
              </div>
            </details>
          </section>
        </div>
      )}
    </div>
  );
}
