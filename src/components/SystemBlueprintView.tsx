import { useState } from 'react';
import { Check, Copy } from 'lucide-react';
import { IMPLEMENTATION_ROADMAP, VN_DATA_SOURCES_MATRIX } from '../data/vnMarketData';

const PYTHON_VNSTOCK_TEMPLATE = `# Giai đoạn 2: Script EOD miễn phí dùng vnstock + Telegram Bot (Chạy trên GitHub Actions 15:30 T2-T6)
import os, requests
from vnstock import Vnstock

TELEGRAM_TOKEN = os.environ["TELEGRAM_BOT_TOKEN"]
CHAT_ID = os.environ["TELEGRAM_CHAT_ID"]
WATCH_TICKERS = ["MBB", "SSI", "HPG", "CTG", "MWG", "MBS", "FTS", "TCB"]

def fetch_eod_summary():
    stock = Vnstock().stock(symbol="VNINDEX", source="VCI")
    df = stock.quote.history(start="2026-11-01", end="2026-12-20", interval="1D")
    latest = df.iloc[-1]
    prev = df.iloc[-2]
    chg = (latest["close"] - prev["close"]) / prev["close"] * 100
    msg = (
        f"[VIETSTOCK DESK · EOD]\\n"
        f"VN-Index: {latest['close']:.1f} ({chg:+.2f}%)\\n"
        f"KLGD: {latest['volume']/1e6:.1f} triệu CP\\n"
        f"Theo dõi nhóm VN30 & Midcap: {', '.join(WATCH_TICKERS)}"
    )
    requests.post(
        f"https://api.telegram.org/bot{TELEGRAM_TOKEN}/sendMessage",
        json={"chat_id": CHAT_ID, "text": msg},
        timeout=10,
    )

if __name__ == "__main__":
    fetch_eod_summary()`;

const GOLDEN_CHECKLIST = [
  { id: 'pre1', window: '08:30–09:00', text: 'Kiểm tra Đèn tín hiệu Market Regime & tỷ giá USD/VND, OMO/Tín phiếu NHNN, DXY.' },
  { id: 'pre2', window: '08:30–09:00', text: 'Rà soát lịch GDKHQ, cổ tức và giao dịch cổ đông nội bộ các mã đang nắm giữ.' },
  { id: 'pre3', window: '08:30–09:00', text: 'Kiểm tra tỷ lệ ký quỹ Rtt, hàng về T+2.5 lúc 13h00 và mức cắt lỗ kỷ luật.' },
  { id: 'post1', window: 'Sau 15:00', text: 'Cập nhật số Ngày phân phối VN-Index, độ rộng >MA20/MA50 và dòng tiền Khối ngoại/Tự doanh.' },
  { id: 'post2', window: 'Sau 15:00', text: 'Xếp hạng lại RS nhóm ngành và lọc cổ phiếu đạt điểm Hợp lưu ≥ 75.' },
  { id: 'post3', window: 'Sau 15:00', text: 'Ghi nhật ký lệnh phát sinh trong ngày kèm lý do, phí/thuế và bài học kỷ luật.' },
];

export function SystemBlueprintView() {
  const [checkedSteps, setCheckedSteps] = useState<Record<string, boolean>>({});
  const [copiedCode, setCopiedCode] = useState(false);

  const toggleStep = (id: string) => {
    setCheckedSteps((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  const handleCopyScript = async () => {
    try {
      await navigator.clipboard.writeText(PYTHON_VNSTOCK_TEMPLATE);
      setCopiedCode(true);
      setTimeout(() => setCopiedCode(false), 2500);
    } catch {
      setCopiedCode(false);
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-100">
          Kiến trúc Hệ thống, Nguồn dữ liệu VN &amp; Lộ trình 3 Giai đoạn
        </h1>
        <p className="text-sm text-slate-600 dark:text-slate-400 mt-1">
          Tài liệu chuẩn hóa luồng dữ liệu, bảng nguồn API miễn phí/trả phí tại Việt Nam và lộ trình tự động hóa chi phí thấp cho nhà đầu tư không chuyên code.
        </p>
      </div>

      {/* 1. End-to-End Data Flow */}
      <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4">
        <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
          1. Kiến trúc tổng thể &amp; Luồng dữ liệu (Data Flow)
        </h2>
        <div className="grid grid-cols-1 md:grid-cols-4 gap-4 text-xs">
          {[
            {
              step: '01. Thu thập dữ liệu',
              detail:
                'Lấy giá EOD VN30 & Midcap (vnstock/FireAnt), BCTC chuẩn VAS theo quý (CafeF/Vietstock), dòng tiền Khối ngoại/Tự doanh và vĩ mô NHNN/DXY.',
            },
            {
              step: '02. Làm sạch & Chuẩn hóa',
              detail:
                'Tách riêng mô hình Phi tài chính (CFO/LNST, Tồn kho, Phải thu, Trả trước) và Ngân hàng (NIM, CASA, NPL, LLR); chuẩn hóa biên độ HOSE/HNX/UPCoM.',
            },
            {
              step: '03. Động cơ Chấm điểm',
              detail:
                'Tổng hợp Đèn Market Regime + RS Ngành + BCTC VAS + Nền giá/Vol thành thang 100 điểm; tự động gắn cờ rủi ro và phân loại 3 nhóm hành động.',
            },
            {
              step: '04. Hiển thị & Cảnh báo',
              detail:
                'Phân phối qua Web Dashboard 2 khung giờ vàng (08:30 & sau 15:00), đồng bộ danh mục/margin lên Firebase và đẩy bản tin Telegram tự động.',
            },
          ].map((item) => (
            <div
              key={item.step}
              className="p-4 rounded-lg bg-slate-50 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800 space-y-1.5"
            >
              <div className="font-semibold text-slate-900 dark:text-slate-100">{item.step}</div>
              <p className="text-slate-600 dark:text-slate-400 leading-relaxed">{item.detail}</p>
            </div>
          ))}
        </div>
      </section>

      {/* 2. Vietnam Data Sources Free vs Paid Table */}
      <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5">
        <div className="pb-4 border-b border-slate-200 dark:border-slate-800">
          <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
            2. Bảng Đề xuất Nguồn dữ liệu / API / Công cụ tại Việt Nam
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            Tối ưu chi phí bằng bộ công cụ miễn phí (vnstock, CafeF, FireAnt, Firebase, Telegram) trước khi nâng cấp API trả phí
          </p>
        </div>

        <div className="overflow-x-auto mt-3">
          <table className="w-full text-xs">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400">
                <th className="py-2.5 text-left font-medium">Nhóm dữ liệu</th>
                <th className="py-2.5 text-left font-medium">Phương án Miễn phí / Chi phí thấp</th>
                <th className="py-2.5 text-left font-medium">Phương án Trả phí Chuyên nghiệp</th>
                <th className="py-2.5 text-right font-medium">Tần suất cập nhật</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
              {VN_DATA_SOURCES_MATRIX.map((row) => (
                <tr key={row.domain} className="hover:bg-slate-50 dark:hover:bg-slate-800/30">
                  <td className="py-3 pr-4 font-semibold text-slate-900 dark:text-slate-100">
                    {row.domain}
                  </td>
                  <td className="py-3 pr-4 text-emerald-700 dark:text-emerald-400">
                    {row.freeTier}
                  </td>
                  <td className="py-3 pr-4 text-slate-600 dark:text-slate-400">{row.paidTier}</td>
                  <td className="py-3 text-right font-mono tabular-nums text-slate-600 dark:text-slate-400 whitespace-nowrap">
                    {row.cadence}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {/* 3. Interactive Daily Discipline Checklist + 4. Phase 2 Python vnstock/Telegram Template */}
      <div className="grid grid-cols-1 xl:grid-cols-2 gap-6">
        <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5">
          <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100 pb-3 border-b border-slate-200 dark:border-slate-800">
            3. Quy trình Kỷ luật 2 Khung giờ vàng (Checklist hàng ngày)
          </h2>
          <div className="divide-y divide-slate-100 dark:divide-slate-800/80 mt-2">
            {GOLDEN_CHECKLIST.map((item) => {
              const done = Boolean(checkedSteps[item.id]);
              return (
                <label
                  key={item.id}
                  className="py-3 flex items-start gap-3 cursor-pointer text-xs select-none"
                >
                  <input
                    type="checkbox"
                    checked={done}
                    onChange={() => toggleStep(item.id)}
                    className="mt-0.5 rounded border-slate-300 accent-emerald-600"
                  />
                  <div className={done ? 'line-through text-slate-400' : 'text-slate-700 dark:text-slate-300'}>
                    <span className="font-mono font-semibold text-slate-900 dark:text-slate-100 mr-2">
                      [{item.window}]
                    </span>
                    {item.text}
                  </div>
                </label>
              );
            })}
          </div>
        </section>

        <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 flex flex-col justify-between">
          <div>
            <div className="flex items-center justify-between pb-3 border-b border-slate-200 dark:border-slate-800">
              <div>
                <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                  4. Mẫu tự động hóa EOD miễn phí (vnstock + Telegram)
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  Chạy định kỳ bằng GitHub Actions (0 đ/tháng) để tự bắn cảnh báo cuối phiên
                </p>
              </div>
              <button
                type="button"
                onClick={handleCopyScript}
                className="px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 inline-flex items-center gap-1.5 shrink-0"
              >
                {copiedCode ? (
                  <>
                    <Check className="w-3.5 h-3.5 text-emerald-600" /> Đã sao chép
                  </>
                ) : (
                  <>
                    <Copy className="w-3.5 h-3.5" /> Sao chép mã
                  </>
                )}
              </button>
            </div>
            <pre className="mt-3 p-3.5 rounded-lg bg-slate-950 text-slate-100 font-mono text-[11px] leading-relaxed overflow-x-auto">
              <code>{PYTHON_VNSTOCK_TEMPLATE}</code>
            </pre>
          </div>
        </section>
      </div>

      {/* 5. 3-Phase Implementation Roadmap */}
      <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4">
        <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
          5. Lộ trình Triển khai 3 Giai đoạn
        </h2>
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
          {IMPLEMENTATION_ROADMAP.map((phase) => (
            <div
              key={phase.phase}
              className="p-4 rounded-xl bg-slate-50 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800 space-y-3"
            >
              <div>
                <div className="flex items-center justify-between text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400">
                  <span>{phase.timeline}</span>
                  <span className="text-emerald-600 dark:text-emerald-400 font-semibold">
                    {phase.budget}
                  </span>
                </div>
                <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100 mt-1">
                  {phase.phase}
                </h3>
              </div>
              <ul className="space-y-2 text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
                {phase.deliverables.map((d, i) => (
                  <li key={i}>• {d}</li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}
