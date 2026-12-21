import { useEffect, useRef, useState } from 'react';
import {
  Check,
  Columns2,
  Maximize2,
  Monitor,
  Moon,
  RotateCcw,
  SlidersHorizontal,
  Sun,
  X,
} from 'lucide-react';
import {
  DEFAULT_APPEARANCE,
  type AccentPalette,
  type AppearanceSettings,
  type FontFamilyOption,
  type FontScale,
  type ThemeMode,
  type UiDensity,
} from '../hooks/useAppearanceSettings';

interface AppearanceMenuProps {
  appearance: AppearanceSettings;
  cloudSynced?: boolean;
  onUpdate: (patch: Partial<AppearanceSettings>) => void;
  onReset: () => void;
  open?: boolean;
  onOpenChange?: (next: boolean) => void;
}

const THEME_OPTIONS: { id: ThemeMode; label: string; icon: typeof Sun }[] = [
  { id: 'light', label: 'Sáng', icon: Sun },
  { id: 'dark', label: 'Tối', icon: Moon },
  { id: 'system', label: 'Hệ thống', icon: Monitor },
];

const ACCENT_OPTIONS: { id: AccentPalette; label: string; swatchClass: string }[] = [
  { id: 'slate', label: 'Chì chuẩn', swatchClass: 'bg-slate-900 dark:bg-slate-200' },
  { id: 'emerald', label: 'Xanh ngọc', swatchClass: 'bg-emerald-600' },
  { id: 'blue', label: 'Xanh dương', swatchClass: 'bg-blue-600' },
  { id: 'amber', label: 'Hổ phách', swatchClass: 'bg-amber-600' },
];

const FONT_FAMILY_OPTIONS: {
  id: FontFamilyOption;
  label: string;
  subtitle: string;
  previewClass: string;
}[] = [
  { id: 'default', label: 'Tiêu chuẩn', subtitle: 'Public Sans', previewClass: 'vsd-font-default' },
  { id: 'be-vietnam', label: 'Hiện đại', subtitle: 'Be Vietnam Pro', previewClass: 'vsd-font-be-vietnam' },
  { id: 'manrope', label: 'Gọn nét', subtitle: 'Manrope', previewClass: 'vsd-font-manrope' },
  { id: 'editorial', label: 'Báo chí', subtitle: 'Source Serif 4', previewClass: 'vsd-font-editorial' },
];

const FONT_SCALE_OPTIONS: { id: FontScale; label: string; sample: string }[] = [
  { id: 'sm', label: 'Nhỏ', sample: '92%' },
  { id: 'md', label: 'Chuẩn', sample: '100%' },
  { id: 'lg', label: 'Vừa', sample: '108%' },
  { id: 'xl', label: 'Lớn', sample: '115%' },
];

const DENSITY_OPTIONS: { id: UiDensity; label: string }[] = [
  { id: 'compact', label: 'Gọn' },
  { id: 'comfortable', label: 'Tiêu chuẩn' },
  { id: 'spacious', label: 'Thoáng' },
];

export function AppearanceMenu({
  appearance,
  cloudSynced = false,
  onUpdate,
  onReset,
  open: controlledOpen,
  onOpenChange,
}: AppearanceMenuProps) {
  const [internalOpen, setInternalOpen] = useState(false);
  const open = controlledOpen !== undefined ? controlledOpen : internalOpen;
  const setOpen = (next: boolean | ((prev: boolean) => boolean)) => {
    const resolved = typeof next === 'function' ? next(open) : next;
    if (onOpenChange) {
      onOpenChange(resolved);
    } else {
      setInternalOpen(resolved);
    }
  };
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setOpen(false);
      }
    };

    const handlePointerDown = (event: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(event.target as Node)) {
        setOpen(false);
      }
    };

    document.addEventListener('keydown', handleKeyDown);
    document.addEventListener('mousedown', handlePointerDown);
    return () => {
      document.removeEventListener('keydown', handleKeyDown);
      document.removeEventListener('mousedown', handlePointerDown);
    };
  }, [open]);

  const isModified =
    appearance.themeMode !== DEFAULT_APPEARANCE.themeMode ||
    appearance.accent !== DEFAULT_APPEARANCE.accent ||
    appearance.fontFamily !== DEFAULT_APPEARANCE.fontFamily ||
    appearance.fontScale !== DEFAULT_APPEARANCE.fontScale ||
    appearance.density !== DEFAULT_APPEARANCE.density ||
    appearance.wideLayout !== DEFAULT_APPEARANCE.wideLayout ||
    appearance.sidebarCollapsed !== DEFAULT_APPEARANCE.sidebarCollapsed;

  return (
    <div ref={containerRef} className="relative">
      <button
        type="button"
        onClick={() => setOpen((prev) => !prev)}
        aria-expanded={open}
        aria-haspopup="dialog"
        aria-label="Tùy chỉnh giao diện"
        className={`px-2.5 sm:px-3 py-2 rounded-lg border text-xs font-medium inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--vsd-accent)] ${
          open
            ? 'border-[var(--vsd-accent)] bg-slate-100 dark:bg-slate-800 text-slate-900 dark:text-slate-100'
            : 'border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800'
        }`}
      >
        <SlidersHorizontal className="w-3.5 h-3.5 shrink-0" />
        <span className="hidden sm:inline">Giao diện</span>
      </button>

      {open && (
        <div
          role="dialog"
          aria-label="Cài đặt giao diện hiển thị"
          className="absolute right-0 mt-2 w-[min(calc(100vw-1.5rem),20rem)] max-h-[82vh] overflow-y-auto rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-lg z-50 p-4 space-y-4 text-left"
        >
          <div className="flex items-center justify-between gap-2 pb-3 border-b border-slate-200 dark:border-slate-800">
            <div>
              <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Tùy chỉnh giao diện
              </h3>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                {cloudSynced
                  ? 'Áp dụng tức thì · Đồng bộ theo tài khoản Google'
                  : 'Áp dụng tức thì và tự động lưu trên trình duyệt'}
              </p>
            </div>
            <button
              type="button"
              onClick={() => setOpen(false)}
              aria-label="Đóng bảng tùy chỉnh giao diện"
              className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          {/* 1. Theme Mode */}
          <div className="space-y-2">
            <span className="block text-xs font-medium text-slate-700 dark:text-slate-300">
              Chế độ màu
            </span>
            <div className="grid grid-cols-3 gap-1 p-1 rounded-lg bg-slate-100 dark:bg-slate-800/80">
              {THEME_OPTIONS.map((opt) => {
                const Icon = opt.icon;
                const active = appearance.themeMode === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => onUpdate({ themeMode: opt.id })}
                    className={`px-2 py-2 rounded-md text-xs font-medium inline-flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap ${
                      active
                        ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                        : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                    }`}
                  >
                    <Icon className="w-3.5 h-3.5 shrink-0" />
                    <span>{opt.label}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* 2. Accent Palette */}
          <div className="space-y-2">
            <span className="block text-xs font-medium text-slate-700 dark:text-slate-300">
              Màu nhấn điều hướng
            </span>
            <div className="grid grid-cols-2 gap-1.5">
              {ACCENT_OPTIONS.map((opt) => {
                const active = appearance.accent === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => onUpdate({ accent: opt.id })}
                    className={`px-2.5 py-2 rounded-lg border text-xs font-medium flex items-center justify-between gap-2 transition-colors whitespace-nowrap ${
                      active
                        ? 'border-[var(--vsd-accent)] bg-slate-50 dark:bg-slate-800/80 text-slate-900 dark:text-slate-100'
                        : 'border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-400 hover:border-slate-300 dark:hover:border-slate-700 hover:text-slate-900 dark:hover:text-slate-200'
                    }`}
                  >
                    <span className="inline-flex items-center gap-2 min-w-0">
                      <span
                        className={`w-3.5 h-3.5 rounded-full shrink-0 ${opt.swatchClass}`}
                        aria-hidden="true"
                      />
                      <span className="truncate">{opt.label}</span>
                    </span>
                    {active && <Check className="w-3.5 h-3.5 shrink-0 text-[var(--vsd-accent)]" />}
                  </button>
                );
              })}
            </div>
          </div>

          {/* 3. Font Family */}
          <div className="space-y-2">
            <div className="flex items-center justify-between text-xs">
              <span className="font-medium text-slate-700 dark:text-slate-300">Kiểu chữ (Font)</span>
              <span className="text-[11px] text-slate-500 dark:text-slate-400">
                Số liệu giữ cố định
              </span>
            </div>
            <div className="grid grid-cols-2 gap-1.5">
              {FONT_FAMILY_OPTIONS.map((opt) => {
                const active = appearance.fontFamily === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => onUpdate({ fontFamily: opt.id })}
                    className={`px-2.5 py-2 rounded-lg border text-left flex items-center justify-between gap-2 transition-colors ${
                      active
                        ? 'border-[var(--vsd-accent)] bg-slate-50 dark:bg-slate-800/80 text-slate-900 dark:text-slate-100'
                        : 'border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-400 hover:border-slate-300 dark:hover:border-slate-700 hover:text-slate-900 dark:hover:text-slate-200'
                    }`}
                  >
                    <span className={`min-w-0 ${opt.previewClass}`}>
                      <span className="block text-xs font-semibold leading-tight truncate">
                        {opt.label}
                      </span>
                      <span className="block text-[10px] text-slate-500 dark:text-slate-400 truncate mt-0.5">
                        {opt.subtitle}
                      </span>
                    </span>
                    {active && <Check className="w-3.5 h-3.5 shrink-0 text-[var(--vsd-accent)]" />}
                  </button>
                );
              })}
            </div>
          </div>

          {/* 4. Font Scale */}
          <div className="space-y-2">
            <div className="flex items-center justify-between text-xs">
              <span className="font-medium text-slate-700 dark:text-slate-300">Cỡ chữ hiển thị</span>
              <span className="text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
                {FONT_SCALE_OPTIONS.find((f) => f.id === appearance.fontScale)?.sample}
              </span>
            </div>
            <div className="grid grid-cols-4 gap-1 p-1 rounded-lg bg-slate-100 dark:bg-slate-800/80">
              {FONT_SCALE_OPTIONS.map((opt) => {
                const active = appearance.fontScale === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => onUpdate({ fontScale: opt.id })}
                    className={`px-2 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap ${
                      active
                        ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                        : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                    }`}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>
          </div>

          {/* 4. Data Density */}
          <div className="space-y-2">
            <span className="block text-xs font-medium text-slate-700 dark:text-slate-300">
              Mật độ bảng dữ liệu
            </span>
            <div className="grid grid-cols-3 gap-1 p-1 rounded-lg bg-slate-100 dark:bg-slate-800/80">
              {DENSITY_OPTIONS.map((opt) => {
                const active = appearance.density === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => onUpdate({ density: opt.id })}
                    className={`px-2 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap ${
                      active
                        ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                        : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                    }`}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>
          </div>

          {/* 5. Workspace Layout Toggles */}
          <div className="space-y-2 pt-2 border-t border-slate-200 dark:border-slate-800">
            <span className="block text-xs font-medium text-slate-700 dark:text-slate-300">
              Bố cục không gian làm việc
            </span>

            <button
              type="button"
              role="switch"
              aria-checked={appearance.wideLayout}
              onClick={() => onUpdate({ wideLayout: !appearance.wideLayout })}
              className="w-full px-2.5 py-2 rounded-lg border border-slate-200 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800/60 flex items-center justify-between gap-3 transition-colors"
            >
              <span className="flex items-center gap-2 text-xs text-slate-700 dark:text-slate-200">
                <Maximize2 className="w-3.5 h-3.5 text-slate-500 dark:text-slate-400 shrink-0" />
                <span>Mở rộng toàn màn hình</span>
              </span>
              <span
                className={`w-8 h-4.5 rounded-full transition-colors p-0.5 flex items-center ${
                  appearance.wideLayout
                    ? 'bg-[var(--vsd-accent)] justify-end'
                    : 'bg-slate-300 dark:bg-slate-700 justify-start'
                }`}
              >
                <span
                  className={`w-3.5 h-3.5 rounded-full shadow-xs ${
                    appearance.wideLayout ? 'bg-[var(--vsd-accent-fg)]' : 'bg-white dark:bg-slate-200'
                  }`}
                />
              </span>
            </button>

            <button
              type="button"
              role="switch"
              aria-checked={appearance.sidebarCollapsed}
              onClick={() => onUpdate({ sidebarCollapsed: !appearance.sidebarCollapsed })}
              className="hidden lg:flex w-full px-2.5 py-2 rounded-lg border border-slate-200 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800/60 items-center justify-between gap-3 transition-colors"
            >
              <span className="flex items-center gap-2 text-xs text-slate-700 dark:text-slate-200">
                <Columns2 className="w-3.5 h-3.5 text-slate-500 dark:text-slate-400 shrink-0" />
                <span>Thu gọn thanh menu trái</span>
              </span>
              <span
                className={`w-8 h-4.5 rounded-full transition-colors p-0.5 flex items-center ${
                  appearance.sidebarCollapsed
                    ? 'bg-[var(--vsd-accent)] justify-end'
                    : 'bg-slate-300 dark:bg-slate-700 justify-start'
                }`}
              >
                <span
                  className={`w-3.5 h-3.5 rounded-full shadow-xs ${
                    appearance.sidebarCollapsed ? 'bg-[var(--vsd-accent-fg)]' : 'bg-white dark:bg-slate-200'
                  }`}
                />
              </span>
            </button>
          </div>

          {/* 6. Reset Action */}
          <div className="pt-2 border-t border-slate-200 dark:border-slate-800 flex items-center justify-between">
            <button
              type="button"
              onClick={onReset}
              disabled={!isModified}
              className="text-xs font-medium text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100 inline-flex items-center gap-1.5 disabled:opacity-40 disabled:pointer-events-none transition-colors"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              Khôi phục mặc định
            </button>
            <button
              type="button"
              onClick={() => setOpen(false)}
              className="px-3 py-1.5 rounded-lg text-xs font-medium bg-[var(--vsd-accent)] text-[var(--vsd-accent-fg)] hover:opacity-90 transition-opacity"
            >
              Xong
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
