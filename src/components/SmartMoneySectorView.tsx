import { useState } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import type { SectorRsRecord, SmartMoneySession } from '../types';
import { formatSignedPct } from '../utils/vnMarketMath';

interface SmartMoneySectorViewProps {
  sectorRankings: SectorRsRecord[];
  smartMoneySessions: SmartMoneySession[];
  hasLiveForeignFlow: boolean;
  onSelectSectorFilter: (sector: string) => void;
  onSelectStockDetail: (ticker: string) => void;
}

export function SmartMoneySectorView({
  sectorRankings,
  smartMoneySessions,
  hasLiveForeignFlow,
  onSelectSectorFilter,
  onSelectStockDetail,
}: SmartMoneySectorViewProps) {
  const [windowDays, setWindowDays] = useState<1 | 5 | 10>(5);

  const slice = smartMoneySessions.slice(-windowDays);
  const sumForeign = slice.reduce((acc, s) => acc + s.foreignNetBil, 0);
  const sumProp = slice.reduce((acc, s) => acc + s.propNetBil, 0);
  const sumPutThrough = slice.reduce((acc, s) => acc + s.putThroughBil, 0);

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-100">
            Dòng tiền Thông minh &amp; Sóng ngành
          </h1>
          <p className="text-sm text-slate-600 dark:text-slate-400 mt-1">
            Theo dõi đồng thuận Khối ngoại{hasLiveForeignFlow ? ' (dữ liệu HOSE trực tuyến)' : ''}, Tự doanh CTCK, giao dịch thỏa thuận lớn và xếp hạng Sức mạnh Tương đối (RS) giữa các nhóm ngành dẫn dắt.
          </p>
        </div>

        <div className="inline-flex items-center p-1 rounded-lg bg-slate-200/70 dark:bg-slate-800/80 self-start">
          {([1, 5, 10] as const).map((days) => (
            <button
              key={days}
              type="button"
              onClick={() => setWindowDays(days)}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                windowDays === days
                  ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
              }`}
            >
              {days === 1 ? '1 phiên gần nhất' : `${days} phiên gần nhất`}
            </button>
          ))}
        </div>
      </div>

      {/* 3 Smart Money KPI Cards */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
          <div className="text-xs text-slate-500 dark:text-slate-400">
            Khối ngoại mua/bán ròng ({windowDays} phiên)
          </div>
          <div
            className={`mt-1.5 text-xl font-bold font-mono tabular-nums ${
              sumForeign >= 0
                ? 'text-emerald-600 dark:text-emerald-400'
                : 'text-rose-600 dark:text-rose-400'
            }`}
          >
            {sumForeign >= 0 ? '+' : ''}
            {sumForeign.toLocaleString('vi-VN')} tỷ
          </div>
          <div className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            Mua nổi bật: {slice[slice.length - 1].topForeignBuy}
          </div>
        </div>

        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
          <div className="text-xs text-slate-500 dark:text-slate-400">
            Tự doanh CTCK mua/bán ròng ({windowDays} phiên)
          </div>
          <div
            className={`mt-1.5 text-xl font-bold font-mono tabular-nums ${
              sumProp >= 0
                ? 'text-emerald-600 dark:text-emerald-400'
                : 'text-rose-600 dark:text-rose-400'
            }`}
          >
            {sumProp >= 0 ? '+' : ''}
            {sumProp.toLocaleString('vi-VN')} tỷ
          </div>
          <div className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            Tập trung chứng chỉ quỹ VN30 &amp; nhóm Ngân hàng
          </div>
        </div>

        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
          <div className="text-xs text-slate-500 dark:text-slate-400">
            Tổng giá trị Giao dịch Thỏa thuận ({windowDays} phiên)
          </div>
          <div className="mt-1.5 text-xl font-bold font-mono tabular-nums text-slate-900 dark:text-slate-100">
            {sumPutThrough.toLocaleString('vi-VN')} tỷ
          </div>
          <div className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            Theo dõi sang tay lô lớn ở nhóm VN30 &amp; Ngân hàng
          </div>
        </div>
      </div>

      {/* Smart Money 10-Session Chart + Daily Put-Through Table */}
      <div className="grid grid-cols-1 xl:grid-cols-3 gap-6">
        <section className="xl:col-span-2 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5">
          <div className="pb-4 border-b border-slate-200 dark:border-slate-800">
            <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
              Biến động Mua / Bán ròng Khối ngoại &amp; Tự doanh CTCK (Tỷ VNĐ)
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              10 phiên giao dịch gần nhất trên HOSE &amp; HNX
            </p>
          </div>
          <div className="h-72 mt-4">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={smartMoneySessions} margin={{ top: 10, right: 12, left: -8, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#94a3b8" opacity={0.2} />
                <XAxis dataKey="date" tick={{ fontSize: 11, fill: '#64748b' }} />
                <YAxis tick={{ fontSize: 11, fill: '#64748b' }} />
                <ReferenceLine y={0} stroke="#64748b" />
                <Tooltip
                  contentStyle={{
                    backgroundColor: '#0f172a',
                    border: '1px solid #334155',
                    borderRadius: '8px',
                    color: '#f8fafc',
                    fontSize: '12px',
                  }}
                />
                <Legend wrapperStyle={{ fontSize: '12px' }} />
                <Bar dataKey="foreignNetBil" name="Khối ngoại (tỷ)" fill="#059669" radius={[3, 3, 0, 0]} />
                <Bar dataKey="propNetBil" name="Tự doanh CTCK (tỷ)" fill="#0284c7" radius={[3, 3, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </section>

        <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5">
          <div className="pb-4 border-b border-slate-200 dark:border-slate-800">
            <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
              Dấu chân Khối ngoại theo phiên
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Top mã mua/bán ròng mạnh và quy mô thỏa thuận
            </p>
          </div>
          <div className="divide-y divide-slate-100 dark:divide-slate-800/80 max-h-72 overflow-y-auto">
            {[...smartMoneySessions].reverse().slice(0, 6).map((s) => (
              <div key={s.date} className="py-2.5 text-xs space-y-1">
                <div className="flex items-center justify-between font-mono tabular-nums">
                  <span className="font-semibold text-slate-900 dark:text-slate-100">{s.date}</span>
                  <span className="text-slate-500 dark:text-slate-400">
                    Thỏa thuận {s.putThroughBil.toLocaleString('vi-VN')} tỷ
                  </span>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-emerald-600 dark:text-emerald-400">
                    Mua: {s.topForeignBuy}
                  </span>
                  <span className="text-rose-600 dark:text-rose-400">
                    Bán: {s.topForeignSell}
                  </span>
                </div>
              </div>
            ))}
          </div>
        </section>
      </div>

      {/* Sector Relative Strength (RS) Ranking Table */}
      <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5">
        <div className="flex flex-wrap items-center justify-between gap-4 pb-4 border-b border-slate-200 dark:border-slate-800">
          <div>
            <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
              Bảng xếp hạng Dòng tiền &amp; Sức mạnh Tương đối (RS) Nhóm ngành
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Tối ưu nhận diện sóng ngành trung hạn 1–6 tháng · Bấm tên ngành để mở Bộ lọc hoặc bấm trực tiếp mã dẫn dắt
            </p>
          </div>
        </div>

        <div className="overflow-x-auto mt-3">
          <table className="w-full text-xs">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400">
                <th className="py-2.5 text-left font-medium">#</th>
                <th className="py-2.5 text-left font-medium">Nhóm ngành</th>
                <th className="py-2.5 text-left font-medium">Giai đoạn sóng</th>
                <th className="py-2.5 text-right font-medium">RS 1M</th>
                <th className="py-2.5 text-right font-medium">RS 3M</th>
                <th className="py-2.5 text-right font-medium">1 Tuần</th>
                <th className="py-2.5 text-right font-medium">1 Tháng</th>
                <th className="py-2.5 text-right font-medium">Ngoại (5p)</th>
                <th className="py-2.5 text-right font-medium">Tự doanh (5p)</th>
                <th className="py-2.5 text-right font-medium">&gt;MA20</th>
                <th className="py-2.5 text-left font-medium pl-4">Cổ phiếu dẫn dắt</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
              {sectorRankings.map((sec) => (
                <tr
                  key={sec.id}
                  className="hover:bg-slate-50 dark:hover:bg-slate-800/40 transition-colors"
                >
                  <td className="py-3 font-mono tabular-nums text-slate-400">{sec.rsRank}</td>
                  <td className="py-3">
                    <button
                      type="button"
                      onClick={() => onSelectSectorFilter(sec.sector)}
                      className="font-semibold text-slate-900 dark:text-slate-100 hover:text-emerald-600 dark:hover:text-emerald-400 text-left"
                    >
                      {sec.sector}
                    </button>
                  </td>
                  <td className="py-3">
                    <span
                      className={`font-medium ${
                        sec.waveStage === 'Dẫn dắt'
                          ? 'text-emerald-600 dark:text-emerald-400'
                          : sec.waveStage === 'Mở rộng'
                          ? 'text-sky-600 dark:text-sky-400'
                          : sec.waveStage === 'Tích lũy'
                          ? 'text-amber-600 dark:text-amber-400'
                          : 'text-rose-600 dark:text-rose-400'
                      }`}
                    >
                      {sec.waveStage}
                    </span>
                  </td>
                  <td className="py-3 text-right font-mono tabular-nums text-slate-700 dark:text-slate-300">
                    {sec.rs1M}
                  </td>
                  <td className="py-3 text-right font-mono tabular-nums font-bold text-slate-900 dark:text-slate-100">
                    {sec.rs3M}
                  </td>
                  <td
                    className={`py-3 text-right font-mono tabular-nums ${
                      sec.change1W >= 0
                        ? 'text-emerald-600 dark:text-emerald-400'
                        : 'text-rose-600 dark:text-rose-400'
                    }`}
                  >
                    {formatSignedPct(sec.change1W, 1)}
                  </td>
                  <td
                    className={`py-3 text-right font-mono tabular-nums ${
                      sec.change1M >= 0
                        ? 'text-emerald-600 dark:text-emerald-400'
                        : 'text-rose-600 dark:text-rose-400'
                    }`}
                  >
                    {formatSignedPct(sec.change1M, 1)}
                  </td>
                  <td
                    className={`py-3 text-right font-mono tabular-nums ${
                      sec.foreignNet5dBil >= 0
                        ? 'text-emerald-600 dark:text-emerald-400'
                        : 'text-rose-600 dark:text-rose-400'
                    }`}
                  >
                    {sec.foreignNet5dBil >= 0 ? '+' : ''}
                    {sec.foreignNet5dBil} tỷ
                  </td>
                  <td
                    className={`py-3 text-right font-mono tabular-nums ${
                      sec.propNet5dBil >= 0
                        ? 'text-emerald-600 dark:text-emerald-400'
                        : 'text-rose-600 dark:text-rose-400'
                    }`}
                  >
                    {sec.propNet5dBil >= 0 ? '+' : ''}
                    {sec.propNet5dBil} tỷ
                  </td>
                  <td className="py-3 text-right font-mono tabular-nums text-slate-700 dark:text-slate-300">
                    {sec.pctAboveMa20}%
                  </td>
                  <td className="py-3 pl-4">
                    <div className="flex items-center gap-2 font-mono">
                      {sec.leaders.map((tk) => (
                        <button
                          key={tk}
                          type="button"
                          onClick={() => onSelectStockDetail(tk)}
                          className="text-slate-700 dark:text-slate-300 hover:text-emerald-600 dark:hover:text-emerald-400 underline underline-offset-2"
                        >
                          {tk}
                        </button>
                      ))}
                    </div>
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
