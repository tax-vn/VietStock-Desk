import { useCallback, useEffect, useRef, useState } from 'react';
import { doc, getDoc, serverTimestamp, setDoc, updateDoc } from 'firebase/firestore';
import { db, isFirestoreUnavailableError } from '../firebase';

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

function sanitizeAppearance(parsed: Partial<AppearanceSettings> | null | undefined): AppearanceSettings {
  if (!parsed) return DEFAULT_APPEARANCE;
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

function readInitialAppearance(): AppearanceSettings {
  if (typeof window === 'undefined') return DEFAULT_APPEARANCE;
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (raw) {
      return sanitizeAppearance(JSON.parse(raw) as Partial<AppearanceSettings>);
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

export function useAppearanceSettings(uid: string | null = null) {
  const [appearance, setAppearance] = useState<AppearanceSettings>(readInitialAppearance);
  const [cloudSynced, setCloudSynced] = useState(false);
  const [systemPrefersDark, setSystemPrefersDark] = useState<boolean>(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return false;
    return window.matchMedia('(prefers-color-scheme: dark)').matches;
  });

  // Track whether we already hydrated from Firestore for the current uid
  const loadedUidRef = useRef<string | null>(null);

  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return;
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const handleChange = (e: MediaQueryListEvent) => setSystemPrefersDark(e.matches);
    mq.addEventListener('change', handleChange);
    return () => mq.removeEventListener('change', handleChange);
  }, []);

  // Load saved appearance settings from Cloud Firestore on sign-in
  useEffect(() => {
    if (!uid) {
      loadedUidRef.current = null;
      setCloudSynced(false);
      return;
    }
    if (loadedUidRef.current === uid) return;
    loadedUidRef.current = uid;

    let active = true;
    const ref = doc(db, 'users', uid, 'settings', 'appearance');
    getDoc(ref)
      .then((snap) => {
        if (!active) return;
        if (snap.exists()) {
          const data = snap.data() as Partial<AppearanceSettings>;
          setAppearance(sanitizeAppearance(data));
          setCloudSynced(true);
        }
      })
      .catch((err) => {
        if (isFirestoreUnavailableError(err)) return;
        // Non-blocking: local appearance remains active
      });

    return () => {
      active = false;
    };
  }, [uid]);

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

  const persistToCloud = useCallback(
    async (next: AppearanceSettings) => {
      if (!uid) return;
      try {
        const ref = doc(db, 'users', uid, 'settings', 'appearance');
        const snap = await getDoc(ref);
        if (snap.exists()) {
          await updateDoc(ref, {
            themeMode: next.themeMode,
            accent: next.accent,
            fontFamily: next.fontFamily,
            fontScale: next.fontScale,
            density: next.density,
            wideLayout: next.wideLayout,
            sidebarCollapsed: next.sidebarCollapsed,
            updatedAt: serverTimestamp(),
          });
        } else {
          await setDoc(ref, {
            ownerId: uid,
            themeMode: next.themeMode,
            accent: next.accent,
            fontFamily: next.fontFamily,
            fontScale: next.fontScale,
            density: next.density,
            wideLayout: next.wideLayout,
            sidebarCollapsed: next.sidebarCollapsed,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        }
        setCloudSynced(true);
      } catch {
        // Keep local preference working even if temporarily offline
      }
    },
    [uid]
  );

  const updateAppearance = useCallback(
    (patch: Partial<AppearanceSettings>) => {
      setAppearance((prev) => {
        const next = sanitizeAppearance({ ...prev, ...patch });
        void persistToCloud(next);
        return next;
      });
    },
    [persistToCloud]
  );

  const resetAppearance = useCallback(() => {
    setAppearance(DEFAULT_APPEARANCE);
    void persistToCloud(DEFAULT_APPEARANCE);
  }, [persistToCloud]);

  return {
    appearance,
    isDark,
    cloudSynced,
    updateAppearance,
    resetAppearance,
  };
}
