import { useCallback, useEffect, useState } from 'react';

export type ThemeMode = 'light' | 'dark' | 'system';
export type AccentPalette = 'slate' | 'emerald' | 'blue' | 'amber';
export type FontFamilyOption = 'default' | 'be-vietnam' | 'manrope' | 'editorial';
export type FontScale = 'sm' | 'md' | 'lg' | 'xl';
export type UiDensity = 'compact' | 'comfortable' | 'spacious';

export interface AppearanceSettings {
  themeMode: ThemeMode;
  accent: AccentPalette;
  fontFamily: FontFamilyOption;
  fontScale: FontScale;
  density: UiDensity;
  wideLayout: boolean;
  sidebarCollapsed: boolean;
}

export const DEFAULT_APPEARANCE: AppearanceSettings = {
  themeMode: 'light',
  accent: 'slate',
  fontFamily: 'default',
  fontScale: 'md',
  density: 'comfortable',
  wideLayout: false,
  sidebarCollapsed: false,
};

const STORAGE_KEY = 'vsd_ui_prefs_v1';
const LEGACY_THEME_KEY = 'vsd_theme';

const FONT_SCALE_PERCENT: Record<FontScale, string> = {
  sm: '92%',
  md: '100%',
  lg: '108%',
  xl: '115%',
};

function readInitialAppearance(): AppearanceSettings {
  if (typeof window === 'undefined') return DEFAULT_APPEARANCE;
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<AppearanceSettings>;
      return {
        themeMode:
          parsed.themeMode === 'dark' || parsed.themeMode === 'system' || parsed.themeMode === 'light'
            ? parsed.themeMode
            : DEFAULT_APPEARANCE.themeMode,
        accent:
          parsed.accent === 'emerald' ||
          parsed.accent === 'blue' ||
          parsed.accent === 'amber' ||
          parsed.accent === 'slate'
            ? parsed.accent
            : DEFAULT_APPEARANCE.accent,
        fontFamily:
          parsed.fontFamily === 'default' ||
          parsed.fontFamily === 'be-vietnam' ||
          parsed.fontFamily === 'manrope' ||
          parsed.fontFamily === 'editorial'
            ? parsed.fontFamily
            : DEFAULT_APPEARANCE.fontFamily,
        fontScale:
          parsed.fontScale === 'sm' ||
          parsed.fontScale === 'md' ||
          parsed.fontScale === 'lg' ||
          parsed.fontScale === 'xl'
            ? parsed.fontScale
            : DEFAULT_APPEARANCE.fontScale,
        density:
          parsed.density === 'compact' ||
          parsed.density === 'comfortable' ||
          parsed.density === 'spacious'
            ? parsed.density
            : DEFAULT_APPEARANCE.density,
        wideLayout: Boolean(parsed.wideLayout),
        sidebarCollapsed: Boolean(parsed.sidebarCollapsed),
      };
    }
    const legacy = window.localStorage.getItem(LEGACY_THEME_KEY);
    if (legacy === 'dark') {
      return { ...DEFAULT_APPEARANCE, themeMode: 'dark' };
    }
  } catch {
    // Ignore storage read errors
  }
  return DEFAULT_APPEARANCE;
}

export function useAppearanceSettings() {
  const [appearance, setAppearance] = useState<AppearanceSettings>(readInitialAppearance);
  const [systemPrefersDark, setSystemPrefersDark] = useState<boolean>(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return false;
    return window.matchMedia('(prefers-color-scheme: dark)').matches;
  });

  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return;
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const handleChange = (e: MediaQueryListEvent) => setSystemPrefersDark(e.matches);
    mq.addEventListener('change', handleChange);
    return () => mq.removeEventListener('change', handleChange);
  }, []);

  const isDark =
    appearance.themeMode === 'dark' ||
    (appearance.themeMode === 'system' && systemPrefersDark);

  useEffect(() => {
    const root = document.documentElement;
    if (isDark) {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
    root.dataset.accent = appearance.accent;
    root.dataset.font = appearance.fontFamily;
    root.dataset.density = appearance.density;
    root.style.fontSize = FONT_SCALE_PERCENT[appearance.fontScale];

    const themeColorMeta = document.querySelector('meta[name="theme-color"]');
    if (themeColorMeta) {
      themeColorMeta.setAttribute('content', isDark ? '#020617' : '#ffffff');
    }

    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(appearance));
      window.localStorage.setItem(LEGACY_THEME_KEY, isDark ? 'dark' : 'light');
    } catch {
      // Ignore storage quota errors
    }
  }, [appearance, isDark]);

  const updateAppearance = useCallback((patch: Partial<AppearanceSettings>) => {
    setAppearance((prev) => ({ ...prev, ...patch }));
  }, []);

  const resetAppearance = useCallback(() => {
    setAppearance(DEFAULT_APPEARANCE);
  }, []);

  return {
    appearance,
    isDark,
    updateAppearance,
    resetAppearance,
  };
}
