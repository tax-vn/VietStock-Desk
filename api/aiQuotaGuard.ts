// Server-side AI Access Approval & Daily/Monthly Quota Enforcer
// Uses Firestore REST API v1 with the caller's verified Firebase ID Token
// Runs identically on Node.js (server.ts) and Cloudflare Workers (worker.ts)

import firebaseConfig from '../firebase-applet-config.json' with { type: 'json' };
import type { VerifiedCaller } from './authGuard.ts';

export const PRIMARY_ADMIN_EMAIL = 'thongbao.khaithue@gmail.com';

export interface AiQuotaResult {
  ok: true;
  isAdmin: boolean;
  dailyLimit: number | null;
  monthlyLimit: number | null;
  usedToday: number;
  usedThisMonth: number;
  remainingToday: number | null;
  remainingMonth: number | null;
}

export interface AiQuotaDenied {
  ok: false;
  status: number;
  code:
    | 'AI_NOT_REQUESTED'
    | 'AI_PENDING'
    | 'AI_DENIED'
    | 'AI_DAILY_QUOTA_EXCEEDED'
    | 'AI_MONTHLY_QUOTA_EXCEEDED'
    | 'AI_QUOTA_CONFLICT'
    | 'AI_QUOTA_UNAVAILABLE';
  error: string;
}

interface FirestoreValue {
  stringValue?: string;
  integerValue?: string;
  doubleValue?: number;
  timestampValue?: string;
}

interface FirestoreDoc {
  name?: string;
  fields?: Record<string, FirestoreValue>;
  updateTime?: string;
}

function getVietnamDateAndMonth(): { today: string; month: string } {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Ho_Chi_Minh',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(new Date());

  const year = parts.find((p) => p.type === 'year')?.value || '2026';
  const month = parts.find((p) => p.type === 'month')?.value || '01';
  const day = parts.find((p) => p.type === 'day')?.value || '01';
  return {
    today: `${year}-${month}-${day}`,
    month: `${year}-${month}`,
  };
}

function readStr(fields: Record<string, FirestoreValue> | undefined, key: string): string {
  return String(fields?.[key]?.stringValue ?? '');
}

function readInt(fields: Record<string, FirestoreValue> | undefined, key: string): number {
  const v = fields?.[key];
  if (!v) return 0;
  if (v.integerValue !== undefined) return Number.parseInt(v.integerValue, 10) || 0;
  if (v.doubleValue !== undefined) return Math.floor(v.doubleValue) || 0;
  return 0;
}

export function isPrimaryAdminEmail(email: string): boolean {
  return email.trim().toLowerCase() === PRIMARY_ADMIN_EMAIL;
}

export async function enforceAndConsumeAiQuota(
  caller: VerifiedCaller,
  rawIdToken: string,
  env: { FIREBASE_PROJECT_ID?: string; ALLOWED_AI_EMAILS?: string } = {}
): Promise<AiQuotaResult | AiQuotaDenied> {
  // Primary Admin always has full unlimited AI access
  if (isPrimaryAdminEmail(caller.email)) {
    return {
      ok: true,
      isAdmin: true,
      dailyLimit: null,
      monthlyLimit: null,
      usedToday: 0,
      usedThisMonth: 0,
      remainingToday: null,
      remainingMonth: null,
    };
  }

  const projectId = (env.FIREBASE_PROJECT_ID || firebaseConfig.projectId || '').trim();
  const databaseId = String(firebaseConfig.firestoreDatabaseId || '(default)').trim();
  if (!projectId || !/^[a-zA-Z0-9_-]{1,128}$/.test(caller.uid)) {
    return {
      ok: false,
      status: 400,
      code: 'AI_QUOTA_UNAVAILABLE',
      error: 'Cấu hình hoặc mã tài khoản Firebase không hợp lệ.',
    };
  }

  const docName = `projects/${projectId}/databases/${databaseId}/documents/aiAccess/${caller.uid}`;
  const docUrl = `https://firestore.googleapis.com/v1/${docName}`;
  const commitUrl = `https://firestore.googleapis.com/v1/projects/${projectId}/databases/${databaseId}/documents:commit`;

  let docData: FirestoreDoc;
  try {
    const getResp = await fetch(docUrl, {
      method: 'GET',
      headers: {
        Authorization: `Bearer ${rawIdToken}`,
        Accept: 'application/json',
      },
      signal: AbortSignal.timeout(7000),
    });

    if (getResp.status === 404) {
      return {
        ok: false,
        status: 403,
        code: 'AI_NOT_REQUESTED',
        error: `Tài khoản ${caller.email} chưa được cấp quyền sử dụng AI. Hãy vào mục "Quyền & Hạn mức AI" để gửi yêu cầu tới quản trị viên (${PRIMARY_ADMIN_EMAIL}).`,
      };
    }

    if (!getResp.ok) {
      return {
        ok: false,
        status: 503,
        code: 'AI_QUOTA_UNAVAILABLE',
        error: 'Không thể kiểm tra quyền sử dụng AI lúc này. Vui lòng thử lại sau vài giây.',
      };
    }

    docData = (await getResp.json()) as FirestoreDoc;
  } catch {
    return {
      ok: false,
      status: 503,
      code: 'AI_QUOTA_UNAVAILABLE',
      error: 'Không thể kết nối máy chủ kiểm tra hạn mức AI. Vui lòng thử lại.',
    };
  }

  const fields = docData.fields;
  const status = readStr(fields, 'status');
  const dailyLimit = readInt(fields, 'dailyLimit');
  const monthlyLimit = readInt(fields, 'monthlyLimit');
  const usedToday = readInt(fields, 'usedToday');
  const usedThisMonth = readInt(fields, 'usedThisMonth');
  const totalUsed = readInt(fields, 'totalUsed');
  const lastUsageDate = readStr(fields, 'lastUsageDate');
  const lastUsageMonth = readStr(fields, 'lastUsageMonth');

  if (status === 'PENDING') {
    return {
      ok: false,
      status: 403,
      code: 'AI_PENDING',
      error: `Yêu cầu cấp quyền AI của ${caller.email} đang chờ quản trị viên (${PRIMARY_ADMIN_EMAIL}) phê duyệt.`,
    };
  }

  if (status !== 'APPROVED') {
    return {
      ok: false,
      status: 403,
      code: 'AI_DENIED',
      error: `Quyền sử dụng AI của tài khoản ${caller.email} hiện chưa được mở hoặc đã tạm thu hồi. Vui lòng gửi lại yêu cầu trong mục "Quyền & Hạn mức AI".`,
    };
  }

  const { today, month } = getVietnamDateAndMonth();
  // Ensure date/month never move backwards if server/client clocks differ slightly
  const effectiveDate = lastUsageDate && lastUsageDate > today ? lastUsageDate : today;
  const effectiveMonth = lastUsageMonth && lastUsageMonth > month ? lastUsageMonth : month;

  const currentDayCount = lastUsageDate === effectiveDate ? usedToday : 0;
  const currentMonthCount = lastUsageMonth === effectiveMonth ? usedThisMonth : 0;

  if (dailyLimit <= 0 || currentDayCount >= dailyLimit) {
    return {
      ok: false,
      status: 429,
      code: 'AI_DAILY_QUOTA_EXCEEDED',
      error: `Bạn đã dùng hết hạn mức AI trong ngày (${currentDayCount}/${dailyLimit} lượt). Hạn mức sẽ tự làm mới vào 00:00 ngày mai hoặc liên hệ ${PRIMARY_ADMIN_EMAIL} để nâng hạn mức.`,
    };
  }

  if (monthlyLimit <= 0 || currentMonthCount >= monthlyLimit) {
    return {
      ok: false,
      status: 429,
      code: 'AI_MONTHLY_QUOTA_EXCEEDED',
      error: `Bạn đã dùng hết hạn mức AI trong tháng (${currentMonthCount}/${monthlyLimit} lượt). Vui lòng liên hệ ${PRIMARY_ADMIN_EMAIL} để nâng hạn mức.`,
    };
  }

  const nextUsedToday = currentDayCount + 1;
  const nextUsedMonth = currentMonthCount + 1;
  const nextTotalUsed = totalUsed + 1;

  try {
    const commitResp = await fetch(commitUrl, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${rawIdToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        writes: [
          {
            update: {
              name: docName,
              fields: {
                usedToday: { integerValue: String(nextUsedToday) },
                usedThisMonth: { integerValue: String(nextUsedMonth) },
                totalUsed: { integerValue: String(nextTotalUsed) },
                lastUsageDate: { stringValue: effectiveDate },
                lastUsageMonth: { stringValue: effectiveMonth },
              },
            },
            updateMask: {
              fieldPaths: [
                'usedToday',
                'usedThisMonth',
                'totalUsed',
                'lastUsageDate',
                'lastUsageMonth',
              ],
            },
            updateTransforms: [
              {
                fieldPath: 'updatedAt',
                setToServerValue: 'REQUEST_TIME',
              },
            ],
            ...(docData.updateTime
              ? { currentDocument: { updateTime: docData.updateTime } }
              : { currentDocument: { exists: true } }),
          },
        ],
      }),
      signal: AbortSignal.timeout(7000),
    });

    if (commitResp.status === 409 || commitResp.status === 412) {
      return {
        ok: false,
        status: 429,
        code: 'AI_QUOTA_CONFLICT',
        error: 'Hệ thống đang xử lý một lượt AI khác của bạn. Vui lòng chờ vài giây rồi thử lại.',
      };
    }

    if (!commitResp.ok) {
      return {
        ok: false,
        status: 403,
        code: 'AI_QUOTA_UNAVAILABLE',
        error: 'Không thể cập nhật hạn mức sử dụng AI. Vui lòng kiểm tra trạng thái quyền của tài khoản.',
      };
    }
  } catch {
    return {
      ok: false,
      status: 503,
      code: 'AI_QUOTA_UNAVAILABLE',
      error: 'Không thể ghi nhận lượt sử dụng AI lúc này. Vui lòng thử lại.',
    };
  }

  return {
    ok: true,
    isAdmin: false,
    dailyLimit,
    monthlyLimit,
    usedToday: nextUsedToday,
    usedThisMonth: nextUsedMonth,
    remainingToday: Math.max(0, dailyLimit - nextUsedToday),
    remainingMonth: Math.max(0, monthlyLimit - nextUsedMonth),
  };
}
