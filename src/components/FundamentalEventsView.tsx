import { useMemo, useState } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { CORPORATE_EVENTS } from '../data/vnMarketData';
import type { CorporateEvent, FundamentalType, ScoredStock } from '../types';
import { formatSignedPct } from '../utils/vnMarketMath';

interface FundamentalEventsViewProps {
  stocks: ScoredStock[];
  initialTicker?: string | null;
}

const EVENT_TYPE_LABELS: Record<CorporateEvent['type'], string> = {
  GDKHQ: 'Ngày GDKHQ',
  CO_TUC: 'Cổ tức',
  PHAT_HANH: 'Phát hành thêm',
  DHDCD: 'ĐHĐCĐ / Cập nhật',
  NOI_BO: 'Giao dịch nội bộ',
};

export function FundamentalEventsView({ stocks, initialTicker }: FundamentalEventsViewProps) {
  const initialStock = initialTicker
    ? stocks.find((s) => s.ticker === initialTicker)
    : undefined;

  const [mode, setMode] = useState<FundamentalType>(
    initialStock?.fundamentalType ?? 'NON_FINANCIAL'
  );
  const [selectedTicker, setSelectedTicker] = useState<string>(
    initialStock?.ticker ??
      (mode === 'BANK'
        ? stocks.find((s) => s.fundamentalType === 'BANK')?.ticker ?? 'MBB'
        : stocks.find((s) => s.fundamentalType === 'NON_FINANCIAL')?.ticker ?? 'HPG')
  );
  const [eventFilter, setEventFilter] = useState<'ALL' | CorporateEvent['type']>('ALL');

  const filteredStocks = useMemo(
    () => stocks.filter((s) => s.fundamentalType === mode),
    [stocks, mode]
  );

  const activeStock =
    filteredStocks.find((s) => s.ticker === selectedTicker) ?? filteredStocks[0];

  const handleSwitchMode = (nextMode: FundamentalType) => {
    setMode(nextMode);
    const first = stocks.find((s) => s.fundamentalType === nextMode);
    if (first) setSelectedTicker(first.ticker);
  };

  const filteredEvents = useMemo(
    () =>
      eventFilter === 'ALL'
        ? CORPORATE_EVENTS
        : CORPORATE_EVENTS.filter((e) => e.type === eventFilter),
    [eventFilter]
  );

  const vasDiagnostics = useMemo(() => {
    if (!activeStock) return [];
    const notes: { tone: 'good' | 'warn' | 'bad'; text: string }[] = [];
    if (activeStock.fundamentalType === 'NON_FINANCIAL' && activeStock.nonFinancial) {
      const f = activeStock.nonFinancial;
      if (f.cfoToNpat >= 1) {
        notes.push({
          tone: 'good',
          text: `Chất lượng lợi nhuận thực cao: CFO/LNST đạt ${f.cfoToNpat.toFixed(2)}x (tiền thật chảy về doanh nghiệp).`,
        });
      } else if (f.cfoToNpat < 0) {
        notes.push({
          tone: 'bad',
          text: `Cảnh báo dòng tiền VAS: CFO/LNST âm (${f.cfoToNpat.toFixed(2)}x), lợi nhuận kế toán chưa chuyển hóa thành tiền mặt.`,
        });
      } else {
        notes.push({
          tone: 'warn',
          text: `CFO/LNST ở mức ${f.cfoToNpat.toFixed(2)}x — cần theo dõi vòng quay vốn lưu động các quý tới.`,
        });
      }

      if (f.customerAdvancesYoY >= 20) {
        notes.push({
          tone: 'good',
          text: `Người mua trả tiền trước tăng mạnh ${formatSignedPct(f.customerAdvancesYoY, 1)} YoY — chỉ báo sớm cho doanh thu ghi nhận các quý sau.`,
        });
      }

      if (f.receivablesYoY > f.revGrowthYoY + 12) {
        notes.push({
          tone: 'bad',
          text: `Khoản phải thu tăng ${formatSignedPct(f.receivablesYoY, 1)} nhanh hơn nhiều so với tăng trưởng doanh thu (${formatSignedPct(f.revGrowthYoY, 1)}) — lưu ý rủi ro trích lập dự phòng.`,
        });
      } else {
        notes.push({
          tone: 'good',
          text: `Tỷ lệ Nợ vay/VCSH ở mức ${f.debtToEquity.toFixed(2)}x và biên lãi gộp thay đổi ${formatSignedPct(f.grossMarginDelta, 1)}.`,
        });
      }
    } else if (activeStock.fundamentalType === 'BANK' && activeStock.bank) {
      const b = activeStock.bank;
      if (b.llrRatio >= 100 && b.nplRatio <= 1.6) {
        notes.push({
          tone: 'good',
          text: `Bộ đệm dự phòng vững: Tỷ lệ bao phủ nợ xấu LLR đạt ${b.llrRatio.toFixed(1)}% trong khi NPL kiểm soát ở ${b.nplRatio.toFixed(2)}%.`,
        });
      } else {
        notes.push({
          tone: 'warn',
          text: `Nợ xấu NPL ${b.nplRatio.toFixed(2)}% và LLR ${b.llrRatio.toFixed(1)}% — theo dõi chi phí tín dụng các quý tới.`,
        });
      }
      if (b.casa >= 30) {
        notes.push({
          tone: 'good',
          text: `Lợi thế chi phí vốn rẻ: CASA đạt ${b.casa.toFixed(1)}% (${formatSignedPct(b.casaDelta, 1)} QoQ), hỗ trợ duy trì NIM ${b.nim.toFixed(2)}%.`,
        });
      } else {
        notes.push({
          tone: 'good',
          text: `Tăng trưởng tín dụng đạt ${b.creditGrowthYoY.toFixed(1)}% YoY; NIM cải thiện ${formatSignedPct(b.nimDelta, 2)}.`,
        });
      }
      if (b.pb < b.pb5yAvg) {
        notes.push({
          tone: 'good',
          text: `Định giá P/B hiện tại ${b.pb.toFixed(2)}x vẫn thấp hơn trung bình 5 năm (${b.pb5yAvg.toFixed(2)}x) với ROE ${b.roe.toFixed(1)}%.`,
        });
      }
    }
    return notes;
  }, [activeStock]);

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-100">
            Cơ bản theo chuẩn VAS, BCTC &amp; Sự kiện Doanh nghiệp
          </h1>
          <p className="text-sm text-slate-600 dark:text-slate-400 mt-1">
            Tách biệt hoàn toàn bộ chỉ tiêu cho Doanh nghiệp Phi tài chính và Ngân hàng theo chuẩn kế toán Việt Nam, kèm lịch sự kiện doanh nghiệp.
          </p>
        </div>

        <div className="inline-flex items-center p-1 rounded-lg bg-slate-200/70 dark:bg-slate-800/80 self-start">
          <button
            type="button"
            onClick={() => handleSwitchMode('NON_FINANCIAL')}
            className={`px-3.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
              mode === 'NON_FINANCIAL'
                ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
            }`}
          >
            Nhóm Phi tài chính ({stocks.filter((s) => s.fundamentalType === 'NON_FINANCIAL').length})
          </button>
          <button
            type="button"
            onClick={() => handleSwitchMode('BANK')}
            className={`px-3.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
              mode === 'BANK'
                ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
            }`}
          >
            Nhóm Ngân hàng ({stocks.filter((s) => s.fundamentalType === 'BANK').length})
          </button>
        </div>
      </div>

      {/* Specialized VAS Financial Table */}
      <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5">
        <div className="pb-4 border-b border-slate-200 dark:border-slate-800">
          <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
            {mode === 'NON_FINANCIAL'
              ? 'Bộ chỉ số BCTC Phi tài chính chuẩn VAS (Quý 3/2026)'
              : 'Bộ chỉ số Chuyên biệt Ngân hàng (NIM · CASA · NPL · LLR · P/B)'}
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            Bấm vào một dòng bất kỳ để xem biểu đồ tăng trưởng 4 quý và chẩn đoán chất lượng lợi nhuận VAS bên dưới
          </p>
        </div>

        <div className="overflow-x-auto mt-3">
          {mode === 'NON_FINANCIAL' ? (
            <table className="w-full text-xs">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400">
                  <th className="py-2.5 text-left font-medium">Mã / Ngành</th>
                  <th className="py-2.5 text-right font-medium">DT YoY</th>
                  <th className="py-2.5 text-right font-medium">LNST YoY</th>
                  <th className="py-2.5 text-right font-medium">Biên gộp</th>
                  <th className="py-2.5 text-right font-medium">ROE</th>
                  <th className="py-2.5 text-right font-medium">P/E</th>
                  <th className="py-2.5 text-right font-medium">P/B</th>
                  <th className="py-2.5 text-right font-medium">Nợ/VCSH</th>
                  <th className="py-2.5 text-right font-medium">CFO/LNST</th>
                  <th className="py-2.5 text-right font-medium">Tồn kho YoY</th>
                  <th className="py-2.5 text-right font-medium">Phải thu YoY</th>
                  <th className="py-2.5 text-right font-medium">Trả trước YoY</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                {filteredStocks.map((s) => {
                  const f = s.nonFinancial!;
                  const selected = activeStock?.ticker === s.ticker;
                  return (
                    <tr
                      key={s.ticker}
                      onClick={() => setSelectedTicker(s.ticker)}
                      className={`cursor-pointer transition-colors ${
                        selected
                          ? 'bg-emerald-50/70 dark:bg-emerald-950/30'
                          : 'hover:bg-slate-50 dark:hover:bg-slate-800/40'
                      }`}
                    >
                      <td className="py-2.5 pr-3">
                        <span className="font-mono font-bold text-slate-900 dark:text-slate-100">
                          {s.ticker}
                        </span>
                        <span className="text-slate-400 mx-1">·</span>
                        <span className="text-slate-600 dark:text-slate-400">{s.sector}</span>
                      </td>
                      <td
                        className={`py-2.5 text-right font-mono tabular-nums ${
                          f.revGrowthYoY >= 0
                            ? 'text-emerald-600 dark:text-emerald-400'
                            : 'text-rose-600 dark:text-rose-400'
                        }`}
                      >
                        {formatSignedPct(f.revGrowthYoY, 1)}
                      </td>
                      <td
                        className={`py-2.5 text-right font-mono tabular-nums font-semibold ${
                          f.npatGrowthYoY >= 0
                            ? 'text-emerald-600 dark:text-emerald-400'
                            : 'text-rose-600 dark:text-rose-400'
                        }`}
                      >
                        {formatSignedPct(f.npatGrowthYoY, 1)}
                      </td>
                      <td className="py-2.5 text-right font-mono tabular-nums text-slate-800 dark:text-slate-200">
                        {f.grossMargin.toFixed(1)}%
                      </td>
                      <td className="py-2.5 text-right font-mono tabular-nums text-slate-800 dark:text-slate-200">
                        {f.roe.toFixed(1)}%
                      </td>
                      <td className="py-2.5 text-right font-mono tabular-nums text-slate-700 dark:text-slate-300">
                        {f.pe.toFixed(1)}x
                      </td>
                      <td className="py-2.5 text-right font-mono tabular-nums text-slate-700 dark:text-slate-300">
                        {f.pb.toFixed(2)}x
                      </td>
                      <td className="py-2.5 text-right font-mono tabular-nums text-slate-700 dark:text-slate-300">
                        {f.debtToEquity.toFixed(2)}x
                      </td>
                      <td
                        className={`py-2.5 text-right font-mono tabular-nums font-semibold ${
                          f.cfoToNpat >= 1
                            ? 'text-emerald-600 dark:text-emerald-400'
                            : f.cfoToNpat < 0
                            ? 'text-rose-600 dark:text-rose-400'
                            : 'text-amber-600 dark:text-amber-400'
                        }`}
                      >
                        {f.cfoToNpat.toFixed(2)}x
                      </td>
                      <td className="py-2.5 text-right font-mono tabular-nums text-slate-600 dark:text-slate-400">
                        {f.inventoryYoY === 0 ? '—' : formatSignedPct(f.inventoryYoY, 1)}
                      </td>
                      <td
                        className={`py-2.5 text-right font-mono tabular-nums ${
                          f.receivablesYoY > f.revGrowthYoY + 12
                            ? 'text-rose-600 dark:text-rose-400 font-semibold'
                            : 'text-slate-600 dark:text-slate-400'
                        }`}
                      >
                        {formatSignedPct(f.receivablesYoY, 1)}
                      </td>
                      <td
                        className={`py-2.5 text-right font-mono tabular-nums ${
                          f.customerAdvancesYoY >= 20
                            ? 'text-emerald-600 dark:text-emerald-400 font-semibold'
                            : 'text-slate-600 dark:text-slate-400'
                        }`}
                      >
                        {formatSignedPct(f.customerAdvancesYoY, 1)}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          ) : (
            <table className="w-full text-xs">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400">
                  <th className="py-2.5 text-left font-medium">Ngân hàng</th>
                  <th className="py-2.5 text-right font-medium">Tín dụng YoY</th>
                  <th className="py-2.5 text-right font-medium">LNST YoY</th>
                  <th className="py-2.5 text-right font-medium">NIM</th>
                  <th className="py-2.5 text-right font-medium">CASA</th>
                  <th className="py-2.5 text-right font-medium">Nợ xấu (NPL)</th>
                  <th className="py-2.5 text-right font-medium">Bao phủ (LLR)</th>
                  <th className="py-2.5 text-right font-medium">ROE</th>
                  <th className="py-2.5 text-right font-medium">P/B hiện tại</th>
                  <th className="py-2.5 text-right font-medium">P/B TB 5 năm</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                {filteredStocks.map((s) => {
                  const b = s.bank!;
                  const selected = activeStock?.ticker === s.ticker;
                  return (
                    <tr
                      key={s.ticker}
                      onClick={() => setSelectedTicker(s.ticker)}
                      className={`cursor-pointer transition-colors ${
                        selected
                          ? 'bg-emerald-50/70 dark:bg-emerald-950/30'
                          : 'hover:bg-slate-50 dark:hover:bg-slate-800/40'
                      }`}
                    >
                      <td className="py-2.5 pr-3">
                        <span className="font-mono font-bold text-slate-900 dark:text-slate-100">
                          {s.ticker}
                        </span>
                        <span className="text-slate-400 mx-1">·</span>
                        <span className="text-slate-600 dark:text-slate-400">{s.name}</span>
                      </td>
                      <td className="py-2.5 text-right font-mono tabular-nums text-emerald-600 dark:text-emerald-400">
                        {formatSignedPct(b.creditGrowthYoY, 1)}
                      </td>
                      <td className="py-2.5 text-right font-mono tabular-nums font-semibold text-emerald-600 dark:text-emerald-400">
                        {formatSignedPct(b.npatGrowthYoY, 1)}
                      </td>
                      <td className="py-2.5 text-right font-mono tabular-nums text-slate-900 dark:text-slate-100">
                        {b.nim.toFixed(2)}%
                      </td>
                      <td className="py-2.5 text-right font-mono tabular-nums text-slate-900 dark:text-slate-100 font-medium">
                        {b.casa.toFixed(1)}%
                      </td>
                      <td
                        className={`py-2.5 text-right font-mono tabular-nums ${
                          b.nplRatio <= 1.6
                            ? 'text-emerald-600 dark:text-emerald-400'
                            : 'text-rose-600 dark:text-rose-400'
                        }`}
                      >
                        {b.nplRatio.toFixed(2)}%
                      </td>
                      <td
                        className={`py-2.5 text-right font-mono tabular-nums font-semibold ${
                          b.llrRatio >= 100
                            ? 'text-emerald-600 dark:text-emerald-400'
                            : 'text-amber-600 dark:text-amber-400'
                        }`}
                      >
                        {b.llrRatio.toFixed(1)}%
                      </td>
                      <td className="py-2.5 text-right font-mono tabular-nums text-slate-800 dark:text-slate-200">
                        {b.roe.toFixed(1)}%
                      </td>
                      <td className="py-2.5 text-right font-mono tabular-nums font-semibold text-slate-900 dark:text-slate-100">
                        {b.pb.toFixed(2)}x
                      </td>
                      <td className="py-2.5 text-right font-mono tabular-nums text-slate-500 dark:text-slate-400">
                        {b.pb5yAvg.toFixed(2)}x
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </div>
      </section>

      {/* Quarterly NPAT Chart + VAS Quality Diagnostics */}
      {activeStock && (
        <div className="grid grid-cols-1 xl:grid-cols-2 gap-6">
          <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5">
            <div className="pb-4 border-b border-slate-200 dark:border-slate-800">
              <div className="text-xs text-slate-500 dark:text-slate-400">
                Xu hướng Lợi nhuận sau thuế 4 quý gần nhất (Tỷ VNĐ)
              </div>
              <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100 mt-0.5">
                {activeStock.ticker} — {activeStock.name}
              </h3>
            </div>
            <div className="h-56 mt-4">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart
                  data={(activeStock.fundamentalType === 'BANK'
                    ? activeStock.bank?.quarterlyNpat ?? []
                    : activeStock.nonFinancial?.quarterlyNpat ?? []
                  ).map((q) => ({ quarter: q.quarter, npatBil: q.npatBil }))}
                  margin={{ top: 8, right: 12, left: -8, bottom: 0 }}
                >
                  <CartesianGrid strokeDasharray="3 3" stroke="#94a3b8" opacity={0.2} />
                  <XAxis dataKey="quarter" tick={{ fontSize: 11, fill: '#64748b' }} />
                  <YAxis tick={{ fontSize: 11, fill: '#64748b' }} />
                  <Tooltip
                    contentStyle={{
                      backgroundColor: '#0f172a',
                      border: '1px solid #334155',
                      borderRadius: '8px',
                      color: '#f8fafc',
                      fontSize: '12px',
                    }}
                  />
                  <Bar
                    dataKey="npatBil"
                    name="LNST (tỷ VNĐ)"
                    fill="#059669"
                    radius={[4, 4, 0, 0]}
                    maxBarSize={48}
                  />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </section>

          <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5">
            <div className="pb-4 border-b border-slate-200 dark:border-slate-800">
              <div className="text-xs text-slate-500 dark:text-slate-400">
                Đọc nhanh chất lượng BCTC chuẩn VAS
              </div>
              <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100 mt-0.5">
                Chẩn đoán Cơ bản · {activeStock.ticker} (Điểm BCTC: {activeStock.fundamentalScoreRaw}/100)
              </h3>
            </div>
            <ul className="divide-y divide-slate-100 dark:divide-slate-800/80 mt-1">
              {vasDiagnostics.map((d, i) => (
                <li key={i} className="py-3 text-xs leading-relaxed flex items-start gap-2.5">
                  <span
                    className={`font-semibold shrink-0 ${
                      d.tone === 'good'
                        ? 'text-emerald-600 dark:text-emerald-400'
                        : d.tone === 'bad'
                        ? 'text-rose-600 dark:text-rose-400'
                        : 'text-amber-600 dark:text-amber-400'
                    }`}
                  >
                    {d.tone === 'good' ? 'Tích cực' : d.tone === 'bad' ? 'Rủi ro' : 'Lưu ý'}
                  </span>
                  <span className="text-slate-700 dark:text-slate-300">{d.text}</span>
                </li>
              ))}
            </ul>
          </section>
        </div>
      )}

      {/* Corporate Events Calendar */}
      <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 pb-4 border-b border-slate-200 dark:border-slate-800">
          <div>
            <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
              Lịch Sự kiện Doanh nghiệp &amp; Giao dịch Cổ đông Nội bộ
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Theo dõi ngày GDKHQ, chia cổ tức tiền/cổ phiếu, phát hành thêm, họp ĐHĐCĐ và đăng ký mua/bán của lãnh đạo
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-1 p-1 rounded-lg bg-slate-100 dark:bg-slate-800/80">
            {(
              ['ALL', 'GDKHQ', 'CO_TUC', 'PHAT_HANH', 'DHDCD', 'NOI_BO'] as const
            ).map((key) => (
              <button
                key={key}
                type="button"
                onClick={() => setEventFilter(key)}
                className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                  eventFilter === key
                    ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                }`}
              >
                {key === 'ALL' ? 'Tất cả' : EVENT_TYPE_LABELS[key]}
              </button>
            ))}
          </div>
        </div>

        <div className="overflow-x-auto mt-3">
          <table className="w-full text-xs">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400">
                <th className="py-2.5 text-left font-medium">Ngày</th>
                <th className="py-2.5 text-left font-medium">Mã / Sàn</th>
                <th className="py-2.5 text-left font-medium">Phân loại</th>
                <th className="py-2.5 text-left font-medium">Sự kiện &amp; Chi tiết</th>
                <th className="py-2.5 text-right font-medium">Đánh giá</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
              {filteredEvents.map((ev) => (
                <tr key={ev.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/30">
                  <td className="py-3 pr-4 font-mono tabular-nums text-slate-600 dark:text-slate-400 whitespace-nowrap">
                    {ev.date}
                  </td>
                  <td className="py-3 pr-4 whitespace-nowrap">
                    <span className="font-mono font-bold text-slate-900 dark:text-slate-100">
                      {ev.ticker}
                    </span>
                    <span className="text-slate-400 ml-1.5">{ev.exchange}</span>
                  </td>
                  <td className="py-3 pr-4 text-slate-600 dark:text-slate-400 whitespace-nowrap">
                    {EVENT_TYPE_LABELS[ev.type]}
                  </td>
                  <td className="py-3 pr-4">
                    <div className="font-medium text-slate-900 dark:text-slate-100">{ev.title}</div>
                    <div className="text-slate-500 dark:text-slate-400 mt-0.5">{ev.detail}</div>
                  </td>
                  <td
                    className={`py-3 text-right font-medium whitespace-nowrap ${
                      ev.impact === 'Tích cực'
                        ? 'text-emerald-600 dark:text-emerald-400'
                        : ev.impact === 'Cần lưu ý'
                        ? 'text-rose-600 dark:text-rose-400'
                        : 'text-slate-500 dark:text-slate-400'
                    }`}
                  >
                    {ev.impact}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
