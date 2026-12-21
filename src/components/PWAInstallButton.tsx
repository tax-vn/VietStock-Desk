import React, { useState } from 'react';
import { Download, MonitorSmartphone, Share, Smartphone, X } from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall';

export const PWAInstallButton: React.FC = () => {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showGuide, setShowGuide] = useState(false);

  // Automatically suppress when already running as an installed standalone PWA
  if (isInstalled) {
    return null;
  }

  // Native Chromium / Android / Desktop install prompt flow
  if (isInstallable) {
    return (
      <button
        type="button"
        onClick={() => void install()}
        aria-label="Cài Web App"
        title="Cài Web App"
        className="px-2 sm:px-3 py-2 text-xs font-medium rounded-lg border border-emerald-600/30 bg-emerald-600 text-white hover:bg-emerald-700 transition-colors inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
      >
        <Download className="w-3.5 h-3.5" />
        <span className="hidden sm:inline">Cài Web App</span>
      </button>
    );
  }

  // iOS Safari or browsers where native prompt hasn't fired yet (e.g. iframe preview / Safari desktop)
  return (
    <>
      <button
        type="button"
        onClick={() => setShowGuide(true)}
        aria-label={isIOS ? 'Cài trên iOS' : 'Cài Web App'}
        className="px-2 sm:px-3 py-2 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
        title="Cài VietStock Desk ra màn hình chính như ứng dụng độc lập"
      >
        <Smartphone className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
        <span className="hidden sm:inline">{isIOS ? 'Cài trên iOS' : 'Cài Web App'}</span>
      </button>

      {showGuide && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-xs"
          onClick={() => setShowGuide(false)}
        >
          <div
            className="w-full max-w-md rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 shadow-xl space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-lg bg-slate-900 text-emerald-400 flex items-center justify-center shrink-0">
                  <MonitorSmartphone className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                    Cài đặt VietStock Desk thành Web App
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Mở toàn màn hình không thanh địa chỉ, khởi chạy nhanh và giữ dữ liệu gần nhất khi mất mạng.
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowGuide(false)}
                className="p-1 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
                aria-label="Đóng hướng dẫn cài đặt"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {isIOS ? (
              <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/60 p-3.5 space-y-2 text-xs text-slate-700 dark:text-slate-300 leading-relaxed">
                <p className="font-semibold text-slate-900 dark:text-slate-100">
                  Hướng dẫn trên iPhone / iPad (Safari):
                </p>
                <ol className="list-decimal pl-4 space-y-1.5">
                  <li>
                    Mở ứng dụng trực tiếp bằng trình duyệt <strong>Safari</strong> (không mở trong khung xem trước).
                  </li>
                  <li className="flex items-center gap-1 flex-wrap">
                    Nhấn biểu tượng <strong>Chia sẻ (Share)</strong>{' '}
                    <Share className="w-3.5 h-3.5 inline text-emerald-600 dark:text-emerald-400" /> ở thanh dưới cùng.
                  </li>
                  <li>
                    Cuộn xuống và chọn <strong>Thêm vào MH chính (Add to Home Screen)</strong>, sau đó nhấn <strong>Thêm</strong>.
                  </li>
                </ol>
              </div>
            ) : (
              <div className="space-y-2.5 text-xs text-slate-700 dark:text-slate-300 leading-relaxed">
                <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/60 p-3.5 space-y-1.5">
                  <p className="font-semibold text-slate-900 dark:text-slate-100">
                    Trên Chrome / Edge (Máy tính &amp; Android):
                  </p>
                  <p>
                    1. Mở đường dẫn ứng dụng ở một <strong>tab trình duyệt độc lập</strong> (trình duyệt không hiện nút cài trực tiếp bên trong khung iframe).
                  </p>
                  <p>
                    2. Nhấn nút <strong>Cài Web App</strong> ngay trên thanh tiêu đề này, hoặc chọn biểu tượng <strong>Cài đặt</strong> ở góc phải thanh địa chỉ Chrome/Edge (hoặc menu ⋮ → <em>Cài đặt ứng dụng</em> trên Android).
                  </p>
                </div>
                <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/60 p-3.5 space-y-1">
                  <p className="font-semibold text-slate-900 dark:text-slate-100">
                    Trên iPhone / iPad (Safari):
                  </p>
                  <p>
                    Mở bằng <strong>Safari</strong> → nhấn nút <strong>Chia sẻ</strong> → chọn{' '}
                    <strong>Thêm vào MH chính</strong>.
                  </p>
                </div>
              </div>
            )}

            <button
              type="button"
              onClick={() => setShowGuide(false)}
              className="w-full py-2 rounded-lg bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900 text-xs font-medium hover:opacity-90 transition-opacity"
            >
              Đã hiểu
            </button>
          </div>
        </div>
      )}
    </>
  );
};
