import { useState } from 'react';
import {
  Area,
  AreaChart,
  Bar,
  CartesianGrid,
  ComposedChart,
  Line,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import type { MacroIndicator, MarketRegime, VnIndexSession } from '../types';
import { formatSignedPct } from '../utils/vnMarketMath';

interface MacroRegimeViewProps {
  regime: MarketRegime;
  onChangeRegime: (r: MarketRegime) => void;
  macroIndicators: MacroIndicator[];
  vnIndexSessions: VnIndexSession[];
  distributionDays25: number;
  latestTradingDate: string;
}

const REGIME_RULES = [
  {
    regime: 'Uptrend' as MarketRegime,
    light: 'Đèn xanh — Tấn công có kỷ luật',
    condition: 'VN-Index > MA20 & MA50 hướng lên; xác nhận FTD; tỷ giá & LSLNH ổn định',
    breadth: '0–3 ngày phân phối (25 phiên) · >55% mã trên MA20',
    allocation: '70%–100% NAV · Margin tối đa 1:0,3',
    color: 'text-emerald-700 dark:text-emerald-400',
  },
  {
    regime: 'Sideway' as MarketRegime,
    light: 'Đèn vàng — Chọn lọc theo sóng ngành',
    condition: 'VN-Index đi ngang quanh MA20/MA50; áp lực tỷ giá hoặc NHNN hút tín phiếu',
    breadth: '4 ngày phân phối · Độ rộng phân hóa 35%–55% trên MA20',
    allocation: '30%–50% NAV · Không dùng Margin',
    color: 'text-amber-700 dark:text-amber-400',
  },
  {
    regime: 'Downtrend' as MarketRegime,
    light: 'Đèn đỏ — Phòng thủ bảo toàn vốn',
    condition: 'VN-Index thủng MA50 kèm thanh khoản cao; dòng tiền rút rộng; LSLNH tăng sốc',
    breadth: '≥5 ngày phân phối hoặc thủng đáy gần nhất · <35% trên MA20',
    allocation: '0%–20% NAV · Đưa Margin về 0%',
    color: 'text-rose-700 dark:text-rose-400',
  },
];

export function MacroRegimeView({
  regime,
  onChangeRegime,
  macroIndicators,
  vnIndexSessions,
  distributionDays25,
  latestTradingDate,
}: MacroRegimeViewProps) {
  const [selectedMacroId, setSelectedMacroId] = useState(macroIndicators[0]?.id ?? 'usdvnd');
  const selectedMacro =
    macroIndicators.find((m) => m.id === selectedMacroId) ?? macroIndicators[0];

  const latest = vnIndexSessions[vnIndexSessions.length - 1];
  const ftdSession = vnIndexSessions.find((s) => s.eventTag === 'FTD');

  const chartData = vnIndexSessions.map((s) => ({
    ...s,
    valueThousandBil: Number((s.valueBilVnd / 1000).toFixed(1)),
  }));

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-100">
          Vĩ mô &amp; Trạng thái Thị trường
        </h1>
        <p className="text-sm text-slate-600 dark:text-slate-400 mt-1">
          Theo dõi 6 biến số tiền tệ – tỷ giá tác động trực tiếp tới chứng khoán Việt Nam cùng bộ đếm Ngày phân phối &amp; Bùng nổ theo đà (FTD).
        </p>
      </div>

      {/* 6 Macro Variables + Interactive Detail Trend Chart */}
      <div className="grid grid-cols-1 xl:grid-cols-3 gap-6">
        <div className="xl:col-span-2 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {macroIndicators.map((ind) => {
            const active = ind.id === selectedMacro.id;
            return (
              <button
                key={ind.id}
                type="button"
                onClick={() => setSelectedMacroId(ind.id)}
                className={`text-left rounded-xl border p-4 transition-colors ${
                  active
                    ? 'bg-slate-900 text-white border-slate-900 dark:bg-slate-100 dark:text-slate-900 dark:border-slate-100'
                    : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700'
                }`}
              >
                <div
                  className={`text-xs ${
                    active ? 'text-slate-300 dark:text-slate-600' : 'text-slate-500 dark:text-slate-400'
                  }`}
                >
                  {ind.name}
                </div>
                <div className="mt-2 text-lg font-bold font-mono tabular-nums">{ind.value}</div>
                <div
                  className={`mt-1 text-xs font-mono tabular-nums ${
                    active
                      ? ind.direction === 'positive'
                        ? 'text-emerald-300 dark:text-emerald-700'
                        : 'text-amber-300 dark:text-amber-700'
                      : ind.direction === 'positive'
                      ? 'text-emerald-600 dark:text-emerald-400'
                      : ind.direction === 'negative'
                      ? 'text-rose-600 dark:text-rose-400'
                      : 'text-amber-600 dark:text-amber-400'
                  }`}
                >
                  {ind.delta}
                </div>
                <div
                  className={`mt-2 text-[11px] ${
                    active ? 'text-slate-400 dark:text-slate-600' : 'text-slate-400 dark:text-slate-500'
                  }`}
                >
                  {ind.source} · {ind.updatedAt}
                </div>
              </button>
            );
          })}
        </div>

        {/* Selected Macro Indicator Detail Chart */}
        <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 flex flex-col justify-between">
          <div>
            <div className="text-xs text-slate-500 dark:text-slate-400">
              Diễn biến chi tiết · {selectedMacro.source}
            </div>
            <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100 mt-0.5">
              {selectedMacro.name}
            </h2>
            <p className="text-xs text-slate-600 dark:text-slate-400 mt-1.5 leading-relaxed">
              {selectedMacro.impactNote}
            </p>
          </div>

          <div className="h-44 mt-4">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={selectedMacro.history} margin={{ top: 8, right: 8, left: -16, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#94a3b8" opacity={0.2} />
                <XAxis dataKey="label" tick={{ fontSize: 11, fill: '#64748b' }} />
                <YAxis domain={['auto', 'auto']} tick={{ fontSize: 11, fill: '#64748b' }} />
                <Tooltip
                  contentStyle={{
                    backgroundColor: '#0f172a',
                    border: '1px solid #334155',
                    borderRadius: '8px',
                    color: '#f8fafc',
                    fontSize: '12px',
                  }}
                />
                <Area
                  type="monotone"
                  dataKey="value"
                  stroke="#059669"
                  strokeWidth={2}
                  fill="#10b981"
                  fillOpacity={0.14}
                />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </section>
      </div>

      {/* VN-Index / VN30 & Liquidity + Distribution Day Tracker */}
      <div className="grid grid-cols-1 xl:grid-cols-3 gap-6">
        <section className="xl:col-span-2 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5">
          <div className="flex flex-wrap items-center justify-between gap-4 pb-4 border-b border-slate-200 dark:border-slate-800">
            <div>
              <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                Sức khỏe VN-Index, VN30 &amp; Thanh khoản 20 phiên
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                Đường VN-Index (trục trái) kết hợp cột Giá trị giao dịch nghìn tỷ VNĐ (trục phải)
              </p>
            </div>
            <div className="flex items-center gap-4 text-xs font-mono tabular-nums">
              <span className="text-emerald-600 dark:text-emerald-400 font-semibold">
                VN-Index: {latest.vnIndex.toFixed(1)} ({formatSignedPct(latest.changePct)})
              </span>
              <span className="text-slate-400">·</span>
              <span className="text-slate-600 dark:text-slate-300">
                FTD: {ftdSession?.date ?? '—'}
              </span>
              <span className="text-slate-400">·</span>
              <span className="text-rose-600 dark:text-rose-400">
                Phân phối: {distributionDays25}/5
              </span>
            </div>
          </div>

          <div className="h-72 mt-4">
            <ResponsiveContainer width="100%" height="100%">
              <ComposedChart data={chartData} margin={{ top: 10, right: 12, left: -8, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#94a3b8" opacity={0.2} />
                <XAxis dataKey="date" tick={{ fontSize: 11, fill: '#64748b' }} />
                <YAxis
                  yAxisId="left"
                  domain={['auto', 'auto']}
                  tick={{ fontSize: 11, fill: '#64748b' }}
                />
                <YAxis
                  yAxisId="right"
                  orientation="right"
                  domain={[0, 'auto']}
                  tick={{ fontSize: 11, fill: '#64748b' }}
                  unit="k"
                />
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
                  yAxisId="right"
                  dataKey="valueThousandBil"
                  name="GTGD (nghìn tỷ)"
                  fill="#94a3b8"
                  opacity={0.35}
                  radius={[3, 3, 0, 0]}
                />
                <Line
                  yAxisId="left"
                  type="monotone"
                  dataKey="vnIndex"
                  name="VN-Index"
                  stroke="#059669"
                  strokeWidth={2.5}
                  dot={{ r: 3 }}
                />
              </ComposedChart>
            </ResponsiveContainer>
          </div>
        </section>

        {/* Market Breadth & Distribution Log */}
        <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 flex flex-col justify-between">
          <div>
            <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
              Độ rộng thị trường &amp; Tín hiệu FTD / Phân phối
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Phiên {latestTradingDate} trên toàn sàn HOSE
            </p>

            <div className="mt-4 space-y-3 font-mono tabular-nums text-xs">
              <div>
                <div className="flex justify-between mb-1">
                  <span className="font-sans text-slate-600 dark:text-slate-300">Tỷ lệ mã nằm trên MA20</span>
                  <span className="font-semibold text-slate-900 dark:text-slate-100">{latest.pctAboveMa20}%</span>
                </div>
                <div className="h-2 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                  <div className="h-full bg-emerald-600 rounded-full" style={{ width: `${latest.pctAboveMa20}%` }} />
                </div>
              </div>

              <div>
                <div className="flex justify-between mb-1">
                  <span className="font-sans text-slate-600 dark:text-slate-300">Tỷ lệ mã nằm trên MA50</span>
                  <span className="font-semibold text-slate-900 dark:text-slate-100">{latest.pctAboveMa50}%</span>
                </div>
                <div className="h-2 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                  <div className="h-full bg-sky-600 rounded-full" style={{ width: `${latest.pctAboveMa50}%` }} />
                </div>
              </div>

              <div className="pt-2 flex items-center justify-between text-xs border-t border-slate-100 dark:border-slate-800">
                <span className="font-sans text-slate-500">Độ rộng phiên gần nhất</span>
                <span>
                  <strong className="text-emerald-600 dark:text-emerald-400">{latest.advancers} tăng</strong>
                  <span className="text-slate-400 mx-1">·</span>
                  <strong className="text-rose-600 dark:text-rose-400">{latest.decliners} giảm</strong>
                  <span className="text-slate-400 mx-1">·</span>
                  <span className="text-amber-600 dark:text-amber-400">{latest.unchanged} tham chiếu</span>
                </span>
              </div>
            </div>

            <div className="mt-5 pt-4 border-t border-slate-200 dark:border-slate-800 space-y-2.5">
              <div className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                Sự kiện cấu trúc xu hướng (25 phiên)
              </div>
              {vnIndexSessions.filter((s) => s.eventTag).map((ev) => (
                <div key={ev.date} className="text-xs space-y-0.5">
                  <div className="flex items-center justify-between">
                    <span
                      className={`font-semibold ${
                        ev.eventTag === 'FTD'
                          ? 'text-emerald-600 dark:text-emerald-400'
                          : ev.eventTag === 'DISTRIBUTION'
                          ? 'text-rose-600 dark:text-rose-400'
                          : 'text-amber-600 dark:text-amber-400'
                      }`}
                    >
                      {ev.date} · {ev.eventTag === 'FTD' ? 'FTD' : ev.eventTag === 'DISTRIBUTION' ? 'Ngày phân phối' : 'Rút chân'}
                    </span>
                    <span className="font-mono tabular-nums text-slate-500">
                      {formatSignedPct(ev.changePct)} · {(ev.valueBilVnd / 1000).toFixed(1)}k tỷ
                    </span>
                  </div>
                  <p className="text-slate-600 dark:text-slate-400">{ev.eventNote}</p>
                </div>
              ))}
            </div>
          </div>
        </section>
      </div>

      {/* Market Regime Traffic Light Reference Matrix */}
      <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5">
        <div className="flex flex-wrap items-center justify-between gap-4 pb-4 border-b border-slate-200 dark:border-slate-800">
          <div>
            <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
              Bộ quy tắc Đèn tín hiệu Market Regime (Bấm dòng để áp dụng mô phỏng)
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Trạng thái hiện chọn sẽ trực tiếp điều chỉnh điểm Vĩ mô và phân loại mua/phòng thủ trên toàn hệ thống
            </p>
          </div>
        </div>

        <div className="overflow-x-auto mt-3">
          <table className="w-full text-xs">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400">
                <th className="py-2.5 text-left font-medium">Trạng thái</th>
                <th className="py-2.5 text-left font-medium">Điều kiện nhận diện</th>
                <th className="py-2.5 text-left font-medium">Độ rộng &amp; Phân phối</th>
                <th className="py-2.5 text-left font-medium">Trần tỷ trọng &amp; Margin</th>
                <th className="py-2.5 text-right font-medium">Áp dụng</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
              {REGIME_RULES.map((row) => {
                const isSelected = regime === row.regime;
                return (
                  <tr
                    key={row.regime}
                    onClick={() => onChangeRegime(row.regime)}
                    className={`cursor-pointer transition-colors ${
                      isSelected
                        ? 'bg-slate-50 dark:bg-slate-800/60'
                        : 'hover:bg-slate-50/70 dark:hover:bg-slate-800/30'
                    }`}
                  >
                    <td className={`py-3 pr-4 font-semibold whitespace-nowrap ${row.color}`}>
                      {row.light}
                    </td>
                    <td className="py-3 pr-4 text-slate-700 dark:text-slate-300">{row.condition}</td>
                    <td className="py-3 pr-4 text-slate-600 dark:text-slate-400">{row.breadth}</td>
                    <td className="py-3 pr-4 font-medium text-slate-900 dark:text-slate-100">
                      {row.allocation}
                    </td>
                    <td className="py-3 text-right">
                      <span
                        className={`text-xs font-medium ${
                          isSelected
                            ? 'text-emerald-600 dark:text-emerald-400'
                            : 'text-slate-400 dark:text-slate-500'
                        }`}
                      >
                        {isSelected ? 'Đang kích hoạt' : 'Chọn thử'}
                      </span>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
