import { useState } from 'react';
import { AlertTriangle, BellRing, Check, Loader2, Send, TrendingUp } from 'lucide-react';
import type { NavTab } from '../types';
import { fetchProtectedJson } from '../utils/aiClient';
import { formatAlertsForTelegram, type PriceAlert } from '../utils/alertEngine';

interface PriceAlertBannerProps {
  alerts: PriceAlert[];
  latestTradingDate: string;
  onNavigate: (tab: NavTab) => void;
}

const TELE_STORAGE_KEY = 'vsd_telegram_local_v1';

export function PriceAlertBanner({
  alerts,
  latestTradingDate,
  onNavigate,
}: PriceAlertBannerProps) {
  const [sending, setSending] = useState(false);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  if (alerts.length === 0) return null;

  const criticalCount = alerts.filter((a) => a.severity === 'CRITICAL').length;

  const handleSendAlertsTelegram = async () => {
    setStatusMsg(null);
    let botToken = '';
    let chatId = '';
    try {
      const raw = window.localStorage.getItem(TELE_STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as { botToken?: string; chatId?: string };
        botToken = String(parsed.botToken || '').trim();
        chatId = String(parsed.chatId || '').trim();
      }
    } catch {
      // ignore
    }

    if (!botToken || !chatId) {
      setStatusMsg('Chưa lưu Bot Telegram trên máy này — bấm sang mục Hướng dẫn & Telegram để cấu hình.');
      return;
    }

    setSending(true);
    try {
      await fetchProtectedJson('/api/telegram/send', {
        method: 'POST',
        body: {
          botToken,
          chatId,
          message: formatAlertsForTelegram(alerts, latestTradingDate),
        },
      });
      setStatusMsg('Đã gửi danh sách cảnh báo giá & cắt lỗ sang Telegram thành công.');
    } catch (err) {
      setStatusMsg(err instanceof Error ? err.message : 'Không thể gửi cảnh báo sang Telegram.');
    } finally {
      setSending(false);
    }
  };

  return (
    <section
      className={`rounded-xl border p-4 space-y-3 ${
        criticalCount > 0
          ? 'border-rose-300 dark:border-rose-900/70 bg-rose-50/70 dark:bg-rose-950/30'
          : 'border-amber-300 dark:border-amber-900/70 bg-amber-50/60 dark:bg-amber-950/25'
      }`}
    >
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <BellRing
            className={`w-4 h-4 shrink-0 ${
              criticalCount > 0
                ? 'text-rose-600 dark:text-rose-400'
                : 'text-amber-600 dark:text-amber-400'
            }`}
          />
          <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            Cảnh báo chủ động Danh mục &amp; Watchlist ({alerts.length} tín hiệu chạm ngưỡng)
          </h2>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => void handleSendAlertsTelegram()}
            disabled={sending}
            className="px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-medium text-slate-800 dark:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800 inline-flex items-center gap-1.5 disabled:opacity-50 transition-colors whitespace-nowrap"
          >
            {sending ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <Send className="w-3.5 h-3.5" />
            )}
            Bắn cảnh báo Telegram
          </button>
          <button
            type="button"
            onClick={() => onNavigate('guide')}
            className="text-xs font-medium text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-slate-100 underline whitespace-nowrap"
          >
            Cài Telegram
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
        {alerts.slice(0, 6).map((alert) => (
          <div
            key={alert.id}
            className="rounded-lg border border-slate-200/80 dark:border-slate-800 bg-white/90 dark:bg-slate-900/90 px-3 py-2.5 flex items-start gap-2.5"
          >
            {alert.severity === 'OPPORTUNITY' ? (
              <TrendingUp className="w-4 h-4 shrink-0 mt-0.5 text-emerald-600 dark:text-emerald-400" />
            ) : (
              <AlertTriangle
                className={`w-4 h-4 shrink-0 mt-0.5 ${
                  alert.severity === 'CRITICAL'
                    ? 'text-rose-600 dark:text-rose-400'
                    : 'text-amber-600 dark:text-amber-400'
                }`}
              />
            )}
            <div className="min-w-0">
              <div className="text-xs font-semibold text-slate-900 dark:text-slate-100 leading-snug">
                {alert.title}
              </div>
              <div className="text-[11px] text-slate-600 dark:text-slate-400 mt-0.5 leading-snug">
                {alert.actionHint}
              </div>
            </div>
          </div>
        ))}
      </div>

      {statusMsg && (
        <div className="flex items-center gap-1.5 text-xs text-slate-700 dark:text-slate-200">
          <Check className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
          <span>{statusMsg}</span>
        </div>
      )}
    </section>
  );
}
