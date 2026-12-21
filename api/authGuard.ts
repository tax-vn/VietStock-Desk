// Web-Standards Firebase ID Token Verification & Rate Limiting Guard
// Runs identically on Node.js (server.ts) and Cloudflare Workers (worker.ts)

import firebaseConfig from '../firebase-applet-config.json' with { type: 'json' };

export interface AuthGuardEnv {
  FIREBASE_PROJECT_ID?: string;
  ALLOWED_AI_EMAILS?: string;
}

export interface VerifiedCaller {
  uid: string;
  email: string;
  emailVerified: boolean;
}

interface JwkKey extends JsonWebKey {
  kid?: string;
  alg?: string;
  kty?: string;
}

const GOOGLE_SECURETOKEN_JWKS_URL =
  'https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com';

let cachedJwks: Map<string, CryptoKey> | null = null;
let jwksExpiresAt = 0;

// Sliding-window rate limit buckets keyed by `${bucket}:${uid}`
const rateLimitBuckets = new Map<string, number[]>();

function base64UrlToUint8Array(input: string): Uint8Array {
  const padded = input.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (input.length % 4)) % 4);
  const binary = atob(padded);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

function decodeBase64UrlJson<T>(segment: string): T | null {
  try {
    const bytes = base64UrlToUint8Array(segment);
    const text = new TextDecoder().decode(bytes);
    return JSON.parse(text) as T;
  } catch {
    return null;
  }
}

async function getGooglePublicKeys(forceRefresh = false): Promise<Map<string, CryptoKey>> {
  const now = Date.now();
  if (!forceRefresh && cachedJwks && now < jwksExpiresAt) {
    return cachedJwks;
  }

  const resp = await fetch(GOOGLE_SECURETOKEN_JWKS_URL, {
    method: 'GET',
    signal: AbortSignal.timeout(6000),
  });
  if (!resp.ok) {
    if (cachedJwks) return cachedJwks;
    throw new Error(`Không thể tải khóa xác thực Google (${resp.status}).`);
  }

  const cacheControl = resp.headers.get('cache-control') || '';
  const maxAgeMatch = cacheControl.match(/max-age=(\d+)/i);
  const ttlSec = maxAgeMatch ? Math.max(300, Math.min(21600, Number(maxAgeMatch[1]))) : 3600;

  const body = (await resp.json()) as { keys?: JwkKey[] };
  const map = new Map<string, CryptoKey>();
  for (const jwk of body.keys || []) {
    if (!jwk.kid || jwk.kty !== 'RSA') continue;
    try {
      const cryptoKey = await crypto.subtle.importKey(
        'jwk',
        jwk,
        { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' },
        false,
        ['verify']
      );
      map.set(jwk.kid, cryptoKey);
    } catch {
      // Skip malformed key entry
    }
  }

  if (map.size > 0) {
    cachedJwks = map;
    jwksExpiresAt = now + ttlSec * 1000;
  }
  return map;
}

function getExpectedProjectId(env: AuthGuardEnv): string {
  const fromEnv = (env.FIREBASE_PROJECT_ID || '').trim();
  if (fromEnv) return fromEnv;
  return String(firebaseConfig.projectId || '').trim();
}

function parseAllowedEmails(env: AuthGuardEnv): Set<string> | null {
  const raw = (env.ALLOWED_AI_EMAILS || '').trim();
  if (!raw) return null;
  const list = raw
    .split(/[,;\s]+/)
    .map((e) => e.trim().toLowerCase())
    .filter((e) => e.includes('@'));
  return list.length > 0 ? new Set(list) : null;
}

export function checkRateLimit(
  bucket: string,
  uid: string,
  maxRequests: number,
  windowMs: number
): { allowed: boolean; retryAfterSec: number } {
  const now = Date.now();
  const key = `${bucket}:${uid}`;
  const prev = rateLimitBuckets.get(key) || [];
  const fresh = prev.filter((ts) => now - ts < windowMs);

  if (fresh.length >= maxRequests) {
    const oldest = fresh[0];
    const retryAfterSec = Math.max(1, Math.ceil((oldest + windowMs - now) / 1000));
    rateLimitBuckets.set(key, fresh);
    return { allowed: false, retryAfterSec };
  }

  fresh.push(now);
  rateLimitBuckets.set(key, fresh);

  // Opportunistic pruning if map grows
  if (rateLimitBuckets.size > 500) {
    for (const [k, list] of rateLimitBuckets.entries()) {
      if (list.every((ts) => now - ts >= windowMs)) {
        rateLimitBuckets.delete(k);
      }
    }
  }

  return { allowed: true, retryAfterSec: 0 };
}

export async function verifyFirebaseCaller(
  request: Request,
  env: AuthGuardEnv,
  options: {
    enforceEmailAllowlist?: boolean;
    rateLimitBucket?: string;
    maxRequests?: number;
    windowMs?: number;
  } = {}
): Promise<
  | { ok: true; caller: VerifiedCaller; rawToken: string }
  | { ok: false; status: number; error: string; retryAfterSec?: number }
> {
  const authHeader = request.headers.get('authorization') || '';
  const match = authHeader.match(/^Bearer\s+([A-Za-z0-9\-_]+\.[A-Za-z0-9\-_]+\.[A-Za-z0-9\-_]+)$/);
  if (!match) {
    return {
      ok: false,
      status: 401,
      error: 'Vui lòng đăng nhập tài khoản Google (góc trên bên phải) để sử dụng tính năng này.',
    };
  }

  const token = match[1];
  const parts = token.split('.');
  if (parts.length !== 3) {
    return { ok: false, status: 401, error: 'Phiên đăng nhập không hợp lệ. Vui lòng đăng nhập lại.' };
  }

  const header = decodeBase64UrlJson<{ alg?: string; kid?: string }>(parts[0]);
  const payload = decodeBase64UrlJson<{
    aud?: string;
    iss?: string;
    sub?: string;
    exp?: number;
    iat?: number;
    email?: string;
    email_verified?: boolean;
  }>(parts[1]);

  if (!header || !payload || header.alg !== 'RS256' || !header.kid) {
    return { ok: false, status: 401, error: 'Mã xác thực phiên không hợp lệ.' };
  }

  const projectId = getExpectedProjectId(env);
  if (!projectId) {
    return { ok: false, status: 500, error: 'Thiếu cấu hình dự án xác thực Firebase.' };
  }

  const nowSec = Math.floor(Date.now() / 1000);
  if (
    payload.aud !== projectId ||
    payload.iss !== `https://securetoken.google.com/${projectId}` ||
    typeof payload.sub !== 'string' ||
    payload.sub.length < 4 ||
    typeof payload.exp !== 'number' ||
    payload.exp <= nowSec ||
    typeof payload.iat !== 'number' ||
    payload.iat > nowSec + 300
  ) {
    return {
      ok: false,
      status: 401,
      error: 'Phiên đăng nhập đã hết hạn hoặc không hợp lệ. Vui lòng tải lại trang hoặc đăng nhập lại.',
    };
  }

  try {
    let keys = await getGooglePublicKeys(false);
    let cryptoKey = keys.get(header.kid);
    if (!cryptoKey) {
      keys = await getGooglePublicKeys(true);
      cryptoKey = keys.get(header.kid);
    }
    if (!cryptoKey) {
      return { ok: false, status: 401, error: 'Không xác minh được chữ ký phiên đăng nhập.' };
    }

    const signedData = new TextEncoder().encode(`${parts[0]}.${parts[1]}`);
    const signatureBytes = base64UrlToUint8Array(parts[2]);
    const valid = await crypto.subtle.verify(
      'RSASSA-PKCS1-v1_5',
      cryptoKey,
      signatureBytes.buffer.slice(
        signatureBytes.byteOffset,
        signatureBytes.byteOffset + signatureBytes.byteLength
      ) as ArrayBuffer,
      signedData
    );

    if (!valid) {
      return { ok: false, status: 401, error: 'Chữ ký phiên đăng nhập không hợp lệ.' };
    }
  } catch {
    return {
      ok: false,
      status: 503,
      error: 'Tạm thời không thể xác minh phiên đăng nhập Google. Vui lòng thử lại sau vài giây.',
    };
  }

  const email = String(payload.email || '').trim().toLowerCase();
  const emailVerified = payload.email_verified === true;
  if (!email || !emailVerified) {
    return {
      ok: false,
      status: 403,
      error: 'Tài khoản Google cần xác minh email để sử dụng tính năng này.',
    };
  }

  if (options.enforceEmailAllowlist && email !== 'thongbao.khaithue@gmail.com') {
    const allowedEmails = parseAllowedEmails(env);
    if (allowedEmails && !allowedEmails.has(email)) {
      return {
        ok: false,
        status: 403,
        error: `Tài khoản ${email} chưa nằm trong danh sách được cấp quyền chạy AI (ALLOWED_AI_EMAILS).`,
      };
    }
  }

  if (options.rateLimitBucket) {
    const check = checkRateLimit(
      options.rateLimitBucket,
      payload.sub,
      options.maxRequests ?? 12,
      options.windowMs ?? 5 * 60 * 1000
    );
    if (!check.allowed) {
      return {
        ok: false,
        status: 429,
        error: `Bạn gửi yêu cầu quá nhanh. Vui lòng chờ ${check.retryAfterSec} giây rồi thử lại.`,
        retryAfterSec: check.retryAfterSec,
      };
    }
  }

  return {
    ok: true,
    rawToken: token,
    caller: {
      uid: payload.sub,
      email,
      emailVerified,
    },
  };
}
