import { useState } from 'react';
import {
  AlertTriangle,
  BookmarkCheck,
  Loader2,
  Plus,
  Search,
  Trash2,
  TrendingUp,
} from 'lucide-react';
import type { CustomTickerQuote } from '../hooks/useLiveMarketData';
import type { ScoredStock, WatchlistBucket, WatchlistItem } from '../types';
import { formatPriceK, formatSignedPct } from '../utils/vnMarketMath';

interface CustomWatchlistPanelProps {
  watchlist: WatchlistItem[];
  scoredStocks: ScoredStock[];
  customQuotes: Record<string, CustomTickerQuote>;
  onUpsertWatchlist: (item: {
    ticker: string;
    bucket: WatchlistBucket;
    pivotPrice: number;
    stopLossPrice: number;
    note: string;
  }) => Promise<void>;
  onRemoveWatchlist: (ticker: string) => Promise<void>;
  onSyncExtraTickers: (tickers: string[]) => Promise<void>;
}

const BUCKET_OPTIONS: { id: WatchlistBucket; label: string }[] = [
  { id: 'BUY_READY', label: 'Đạt điểm mua' },
  { id: 'WATCH', label: 'Theo dõi' },
  { id: 'RISK_ALERT', label: 'Cảnh báo rủi ro' },
];

export function CustomWatchlistPanel({
  watchlist,
  scoredStocks,
  customQuotes,
  onUpsertWatchlist,
  onRemoveWatchlist,
  onSyncExtraTickers,
}: CustomWatchlistPanelProps) {
  const [tickerInput, setTickerInput] = useState('');
  const [bucket, setBucket] = useState<WatchlistBucket>('WATCH');
  const [pivotInput, setPivotInput] = useState('');
  const [stopInput, setStopInput] = useState('');
  const [noteInput, setNoteInput] = useState('');
  const [lookupLoading, setLookupLoading] = useState(false);
  const [lookupHint, setLookupHint] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const stockMap = new Map(scoredStocks.map((s) => [s.ticker, s]));

  const handleLookupTicker = async () => {
    const clean = tickerInput.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 10);
    if (clean.length < 2) {
      setLookupHint('Nhập mã cổ phiếu hợp lệ (VD: FPT, VCB, DGC, GMD).');
      return;
    }
    setTickerInput(clean);

    const existingBuiltIn = stockMap.get(clean);
    if (existingBuiltIn) {
      setPivotInput(String(existingBuiltIn.pivotPrice));
      setStopInput(String(existingBuiltIn.stopLossRef));
      setLookupHint(
        `${existingBuiltIn.ticker} (${existingBuiltIn.exchange}): Giá ${existingBuiltIn.price.toLocaleString('vi-VN')}đ · Đã điền sẵn Pivot & Cắt lỗ tham chiếu.`
      );
      return;
    }

    setLookupLoading(true);
    setLookupHint(null);
    try {
      const resp = await fetch(`/api/market/quotes?tickers=${encodeURIComponent(clean)}`);
      const data = (await resp.json()) as {
        quotes?: Record<string, CustomTickerQuote>;
        error?: string;
      };
      const q = data.quotes?.[clean];
      if (!resp.ok || !q || q.price <= 0) {
        setLookupHint(`Không tìm thấy giá trực tuyến cho mã ${clean}. Bạn vẫn có thể tự nhập mốc giá.`);
        return;
      }
      setPivotInput(String(q.pivotPrice || q.price));
      setStopInput(String(q.stopLossRef || Math.round(q.price * 0.93)));
      setLookupHint(
        `${q.ticker} (${q.exchange} · ${q.name}): Giá ${q.price.toLocaleString('vi-VN')}đ (${formatSignedPct(q.changePct)}) · ${q.aboveMa20 ? 'Trên MA20' : 'Dưới MA20'}.`
      );
    } catch {
      setLookupHint('Không thể tra cứu mã lúc này. Vui lòng thử lại.');
    } finally {
      setLookupLoading(false);
    }
  };

  const handleAddWatchlist = async (e: React.FormEvent) => {
    e.preventDefault();
    const clean = tickerInput.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 10);
    if (clean.length < 2) {
      setLookupHint('Vui lòng nhập mã cổ phiếu trước khi lưu.');
      return;
    }
    setSaving(true);
    try {
      await onUpsertWatchlist({
        ticker: clean,
        bucket,
        pivotPrice: Math.max(0, Number(pivotInput) || 0),
        stopLossPrice: Math.max(0, Number(stopInput) || 0),
        note: noteInput.trim() || 'Theo dõi điểm mua / quản trị rủi ro theo kỷ luật',
      });
      if (!stockMap.has(clean)) {
        void onSyncExtraTickers([clean]);
      }
      setTickerInput('');
      setPivotInput('');
      setStopInput('');
      setNoteInput('');
      setLookupHint(`Đã lưu ${clean} vào Watchlist và bật cảnh báo chạm ngưỡng.`);
    } finally {
      setSaving(false);
    }
  };

  return (
    <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
        <div>
          <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100 flex items-center gap-2">
            <BookmarkCheck className="w-4 h-4 text-[var(--vsd-accent)]" />
            Watchlist tùy chỉnh &amp; Cảnh báo điểm Pivot / Cắt lỗ ({watchlist.length} mã)
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            Thêm bất kỳ mã chứng khoán VN nào (kể cả ngoài 17 mã VN30 mặc định). Hệ thống tự cập nhật giá live và báo động khi vượt Pivot hoặc thủng vùng hỗ trợ.
          </p>
        </div>
      </div>

      {/* Add any VN ticker form */}
      <form
        onSubmit={(e) => void handleAddWatchlist(e)}
        className="grid grid-cols-1 md:grid-cols-12 gap-2.5 p-3.5 rounded-lg bg-slate-50 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800"
      >
        <div className="md:col-span-3 flex gap-1.5">
          <input
            type="text"
            value={tickerInput}
            onChange={(e) => setTickerInput(e.target.value.toUpperCase())}
            placeholder="Mã CP (VD: FPT, VCB)"
            maxLength={10}
            className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-mono font-semibold text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-[var(--vsd-accent)]"
          />
          <button
            type="button"
            onClick={() => void handleLookupTicker()}
            disabled={lookupLoading}
            title="Tra giá trực tuyến và gợi ý Pivot/SL"
            className="px-2.5 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 shrink-0 transition-colors"
          >
            {lookupLoading ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <Search className="w-3.5 h-3.5" />
            )}
          </button>
        </div>

        <div className="md:col-span-2">
          <select
            value={bucket}
            onChange={(e) => setBucket(e.target.value as WatchlistBucket)}
            aria-label="Phân nhóm Watchlist"
            className="w-full px-2.5 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs text-slate-900 dark:text-slate-100"
          >
            {BUCKET_OPTIONS.map((b) => (
              <option key={b.id} value={b.id}>
                {b.label}
              </option>
            ))}
          </select>
        </div>

        <div className="md:col-span-2">
          <input
            type="number"
            min={0}
            step={100}
            value={pivotInput}
            onChange={(e) => setPivotInput(e.target.value)}
            placeholder="Giá Pivot (đ)"
            className="w-full px-2.5 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-mono text-slate-900 dark:text-slate-100"
          />
        </div>

        <div className="md:col-span-2">
          <input
            type="number"
            min={0}
            step={100}
            value={stopInput}
            onChange={(e) => setStopInput(e.target.value)}
            placeholder="Cắt lỗ / Hỗ trợ (đ)"
            className="w-full px-2.5 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-mono text-slate-900 dark:text-slate-100"
          />
        </div>

        <div className="md:col-span-3 flex gap-1.5">
          <input
            type="text"
            value={noteInput}
            onChange={(e) => setNoteInput(e.target.value)}
            placeholder="Ghi chú kịch bản..."
            maxLength={200}
            className="w-full px-2.5 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs text-slate-900 dark:text-slate-100"
          />
          <button
            type="submit"
            disabled={saving}
            className="px-3 py-2 rounded-lg bg-[var(--vsd-accent)] text-[var(--vsd-accent-fg)] text-xs font-medium hover:opacity-90 inline-flex items-center gap-1 whitespace-nowrap shrink-0 disabled:opacity-50"
          >
            <Plus className="w-3.5 h-3.5" />
            Lưu
          </button>
        </div>

        {lookupHint && (
          <div className="md:col-span-12 text-[11px] text-slate-600 dark:text-slate-300">
            {lookupHint}
          </div>
        )}
      </form>

      {/* Watchlist Live Table */}
      {watchlist.length === 0 ? (
        <p className="text-xs text-slate-500 dark:text-slate-400">
          Chưa có mã nào trong Watchlist. Hãy nhập mã phía trên hoặc bấm biểu tượng lưu trên bảng lọc.
        </p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 text-[11px] uppercase tracking-wider text-slate-500 dark:text-slate-400">
                <th className="py-2 pr-3 font-medium">Mã CP</th>
                <th className="py-2 px-2 font-medium text-right">Giá live</th>
                <th className="py-2 px-2 font-medium text-right">Pivot mua</th>
                <th className="py-2 px-2 font-medium text-right">Cắt lỗ / Hỗ trợ</th>
                <th className="py-2 px-2 font-medium">Trạng thái tín hiệu</th>
                <th className="py-2 px-2 font-medium">Ghi chú</th>
                <th className="py-2 pl-2 font-medium text-right">Gỡ</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800/70">
              {watchlist.map((item) => {
                const builtIn = stockMap.get(item.ticker);
                const customQ = customQuotes[item.ticker];
                const livePrice = builtIn?.price ?? customQ?.price ?? 0;
                const changePct = builtIn?.changePct ?? customQ?.changePct ?? 0;
                const aboveMa20 = builtIn?.aboveMa20 ?? customQ?.aboveMa20;

                const isPivotHit =
                  livePrice > 0 &&
                  item.pivotPrice > 0 &&
                  item.bucket !== 'RISK_ALERT' &&
                  livePrice >= item.pivotPrice;
                const isStopHit =
                  livePrice > 0 && item.stopLossPrice > 0 && livePrice <= item.stopLossPrice;

                return (
                  <tr
                    key={item.ticker}
                    className="hover:bg-slate-50 dark:hover:bg-slate-800/40 transition-colors"
                  >
                    <td className="py-2.5 pr-3">
                      <div className="font-mono font-semibold text-slate-900 dark:text-slate-100">
                        {item.ticker}
                      </div>
                      <div className="text-[11px] text-slate-500 dark:text-slate-400">
                        {builtIn?.sector || customQ?.exchange || 'Mã tùy chỉnh'}
                      </div>
                    </td>
                    <td className="py-2.5 px-2 text-right font-mono tabular-nums">
                      {livePrice > 0 ? (
                        <>
                          <div className="font-semibold text-slate-900 dark:text-slate-100">
                            {formatPriceK(livePrice)}
                          </div>
                          <div
                            className={`text-[11px] ${
                              changePct > 0
                                ? 'text-emerald-600 dark:text-emerald-400'
                                : changePct < 0
                                  ? 'text-rose-600 dark:text-rose-400'
                                  : 'text-slate-500'
                            }`}
                          >
                            {formatSignedPct(changePct)}
                          </div>
                        </>
                      ) : (
                        <span className="text-slate-400">Đang lấy giá...</span>
                      )}
                    </td>
                    <td className="py-2.5 px-2 text-right font-mono tabular-nums text-slate-700 dark:text-slate-300">
                      {item.pivotPrice > 0 ? formatPriceK(item.pivotPrice) : '—'}
                    </td>
                    <td className="py-2.5 px-2 text-right font-mono tabular-nums text-rose-600 dark:text-rose-400">
                      {item.stopLossPrice > 0 ? formatPriceK(item.stopLossPrice) : '—'}
                    </td>
                    <td className="py-2.5 px-2">
                      {isPivotHit ? (
                        <span className="inline-flex items-center gap-1 font-medium text-emerald-700 dark:text-emerald-400">
                          <TrendingUp className="w-3.5 h-3.5" />
                          Đã vượt Pivot
                        </span>
                      ) : isStopHit ? (
                        <span className="inline-flex items-center gap-1 font-medium text-rose-700 dark:text-rose-400">
                          <AlertTriangle className="w-3.5 h-3.5" />
                          Thủng hỗ trợ theo dõi
                        </span>
                      ) : (
                        <span className="text-slate-600 dark:text-slate-400">
                          {item.bucket === 'BUY_READY'
                            ? 'Sẵn sàng mua'
                            : item.bucket === 'RISK_ALERT'
                              ? 'Cảnh báo rủi ro'
                              : aboveMa20 === false
                                ? 'Theo dõi (Dưới MA20)'
                                : 'Đang theo dõi'}
                        </span>
                      )}
                    </td>
                    <td className="py-2.5 px-2 text-slate-600 dark:text-slate-400 max-w-xs truncate">
                      {item.note || '—'}
                    </td>
                    <td className="py-2.5 pl-2 text-right">
                      <button
                        type="button"
                        onClick={() => void onRemoveWatchlist(item.ticker)}
                        aria-label={`Gỡ ${item.ticker} khỏi Watchlist`}
                        className="p-1.5 rounded-md text-slate-400 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40 transition-colors"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
