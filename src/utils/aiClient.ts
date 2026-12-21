import { auth } from '../firebase';

const AI_CACHE_PREFIX = 'vsd_ai_cache_v1';
const AI_CACHE_TTL_MS = 24 * 60 * 60 * 1000;

export async function getAuthHeaders(): Promise<Record<string, string>> {
  const user = auth.currentUser;
  if (!user) {
    throw new Error(
      'Vui lòng bấm "Đăng nhập Google" ở góc trên bên phải để sử dụng tính năng AI và Telegram.'
    );
  }
  const token = await user.getIdToken();
  return {
    Authorization: `Bearer ${token}`,
  };
}

export async function fetchProtectedJson<T>(
  url: string,
  options: { method?: 'GET' | 'POST'; body?: unknown } = {}
): Promise<T> {
  const authHeaders = await getAuthHeaders();
  const method = options.method || (options.body !== undefined ? 'POST' : 'GET');
  const headers: Record<string, string> = {
    ...authHeaders,
    ...(options.body !== undefined ? { 'Content-Type': 'application/json' } : {}),
  };

  const resp = await fetch(url, {
    method,
    headers,
    body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
  });

  const data = (await resp.json().catch(() => ({}))) as T & { error?: string };
  if (!resp.ok) {
    throw new Error(data.error || `Yêu cầu thất bại (HTTP ${resp.status}).`);
  }
  return data;
}

interface CachedEntry<T> {
  savedAt: number;
  uid: string;
  data: T;
}

function makeCacheKey(scope: string): string {
  const uid = auth.currentUser?.uid || 'guest';
  return `${AI_CACHE_PREFIX}:${uid}:${scope}`;
}

export function loadAiCache<T>(scope: string): { data: T; savedAt: number } | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(makeCacheKey(scope));
    if (!raw) return null;
    const parsed = JSON.parse(raw) as CachedEntry<T>;
    if (!parsed || typeof parsed.savedAt !== 'number' || !parsed.data) return null;
    if (Date.now() - parsed.savedAt > AI_CACHE_TTL_MS) {
      window.localStorage.removeItem(makeCacheKey(scope));
      return null;
    }
    return { data: parsed.data, savedAt: parsed.savedAt };
  } catch {
    return null;
  }
}

export function saveAiCache<T>(scope: string, data: T): void {
  if (typeof window === 'undefined') return;
  try {
    const uid = auth.currentUser?.uid || 'guest';
    const entry: CachedEntry<T> = {
      savedAt: Date.now(),
      uid,
      data,
    };
    window.localStorage.setItem(makeCacheKey(scope), JSON.stringify(entry));
  } catch {
    // Ignore storage quota errors
  }
}
