import { useCallback, useEffect, useMemo, useState } from 'react';
import type { User } from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  type DocumentData,
} from 'firebase/firestore';
import {
  OperationType,
  db,
  handleFirestoreError,
  isFirestoreUnavailableError,
} from '../firebase';
import type { AiAccessRecord, AiAccessStatus } from '../types';

export const PRIMARY_ADMIN_EMAIL = 'thongbao.khaithue@gmail.com';
const VALID_DOC_ID_RE = /^[a-zA-Z0-9_-]{1,128}$/;

export interface EffectiveAiUsage {
  todayKey: string;
  monthKey: string;
  usedToday: number;
  usedThisMonth: number;
  remainingToday: number;
  remainingMonth: number;
}

export function getVietnamDateKeys(now: Date = new Date()): {
  todayKey: string;
  monthKey: string;
} {
  try {
    const formatter = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Asia/Ho_Chi_Minh',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    });
    const parts = formatter.formatToParts(now);
    const y = parts.find((p) => p.type === 'year')?.value ?? '2026';
    const m = parts.find((p) => p.type === 'month')?.value ?? '01';
    const d = parts.find((p) => p.type === 'day')?.value ?? '01';
    return {
      todayKey: `${y}-${m}-${d}`,
      monthKey: `${y}-${m}`,
    };
  } catch {
    const vn = new Date(now.getTime() + 7 * 60 * 60 * 1000);
    const iso = vn.toISOString();
    return {
      todayKey: iso.slice(0, 10),
      monthKey: iso.slice(0, 7),
    };
  }
}

export function getEffectiveAiUsage(
  record: Pick<
    AiAccessRecord,
    'dailyLimit' | 'monthlyLimit' | 'usedToday' | 'usedThisMonth' | 'lastUsageDate' | 'lastUsageMonth'
  >,
  now: Date = new Date()
): EffectiveAiUsage {
  const { todayKey, monthKey } = getVietnamDateKeys(now);
  const usedToday = record.lastUsageDate === todayKey ? Math.max(0, record.usedToday) : 0;
  const usedThisMonth = record.lastUsageMonth === monthKey ? Math.max(0, record.usedThisMonth) : 0;
  return {
    todayKey,
    monthKey,
    usedToday,
    usedThisMonth,
    remainingToday: Math.max(0, record.dailyLimit - usedToday),
    remainingMonth: Math.max(0, record.monthlyLimit - usedThisMonth),
  };
}

function clampInt(val: number, min: number, max: number): number {
  if (!Number.isFinite(val)) return min;
  return Math.max(min, Math.min(max, Math.round(val)));
}

function clampText(val: string, maxLen: number): string {
  return val.trim().slice(0, maxLen);
}

function timestampToMs(val: unknown): number {
  if (!val) return 0;
  if (typeof val === 'object' && val !== null && 'toMillis' in val) {
    const fn = (val as { toMillis?: unknown }).toMillis;
    if (typeof fn === 'function') {
      try {
        return Number(fn.call(val)) || 0;
      } catch {
        return 0;
      }
    }
  }
  if (typeof val === 'number' && Number.isFinite(val)) return val;
  return 0;
}

function parseAiAccessDoc(id: string, data: DocumentData): AiAccessRecord {
  const rawStatus = String(data.status ?? 'PENDING');
  const status: AiAccessStatus =
    rawStatus === 'APPROVED' || rawStatus === 'REJECTED' || rawStatus === 'REVOKED'
      ? rawStatus
      : 'PENDING';

  return {
    uid: String(data.uid ?? id),
    email: String(data.email ?? '').toLowerCase(),
    displayName: String(data.displayName ?? ''),
    status,
    requestReason: String(data.requestReason ?? ''),
    adminNote: String(data.adminNote ?? ''),
    approvedBy: String(data.approvedBy ?? ''),
    dailyLimit: clampInt(Number(data.dailyLimit ?? 0), 0, 500),
    monthlyLimit: clampInt(Number(data.monthlyLimit ?? 0), 0, 10000),
    usedToday: clampInt(Number(data.usedToday ?? 0), 0, 500),
    usedThisMonth: clampInt(Number(data.usedThisMonth ?? 0), 0, 10000),
    totalUsed: clampInt(Number(data.totalUsed ?? 0), 0, 1000000),
    lastUsageDate: String(data.lastUsageDate ?? ''),
    lastUsageMonth: String(data.lastUsageMonth ?? ''),
    requestedAtMs: timestampToMs(data.requestedAt),
    updatedAtMs: timestampToMs(data.updatedAt),
  };
}

const STATUS_SORT_ORDER: Record<AiAccessStatus, number> = {
  PENDING: 0,
  APPROVED: 1,
  REVOKED: 2,
  REJECTED: 3,
};

export interface AiAccessState {
  isPrimaryAdmin: boolean;
  loading: boolean;
  busyUid: string | null;
  notice: string | null;
  error: string | null;
  myRecord: AiAccessRecord | null;
  allRecords: AiAccessRecord[];
  pendingCount: number;
  clearFeedback: () => void;
  submitAccessRequest: (reason: string) => Promise<boolean>;
  approveAccount: (
    uid: string,
    opts: { dailyLimit: number; monthlyLimit: number; adminNote: string }
  ) => Promise<boolean>;
  updateAccountQuota: (
    uid: string,
    opts: { dailyLimit: number; monthlyLimit: number; adminNote: string }
  ) => Promise<boolean>;
  setAccountStatus: (
    uid: string,
    status: 'APPROVED' | 'REJECTED' | 'REVOKED',
    adminNote: string
  ) => Promise<boolean>;
  resetAccountUsage: (uid: string) => Promise<boolean>;
  deleteAccountRecord: (uid: string) => Promise<boolean>;
}

export function useAiAccess(user: User | null, authReady: boolean): AiAccessState {
  const [loading, setLoading] = useState(false);
  const [busyUid, setBusyUid] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [myRecord, setMyRecord] = useState<AiAccessRecord | null>(null);
  const [allRecords, setAllRecords] = useState<AiAccessRecord[]>([]);

  const isPrimaryAdmin = useMemo(() => {
    if (!user || !user.email || !user.emailVerified) return false;
    return user.email.trim().toLowerCase() === PRIMARY_ADMIN_EMAIL;
  }, [user]);

  useEffect(() => {
    if (!authReady) return;
    if (!user || !user.uid || !VALID_DOC_ID_RE.test(user.uid)) {
      setMyRecord(null);
      setAllRecords([]);
      setLoading(false);
      setError(null);
      return;
    }

    setLoading(true);
    setError(null);

    if (isPrimaryAdmin) {
      const q = query(collection(db, 'aiAccess'), limit(100));
      const unsubscribe = onSnapshot(
        q,
        (snapshot) => {
          const rows = snapshot.docs
            .map((d) => parseAiAccessDoc(d.id, d.data()))
            .sort((a, b) => {
              const orderDiff = STATUS_SORT_ORDER[a.status] - STATUS_SORT_ORDER[b.status];
              if (orderDiff !== 0) return orderDiff;
              return b.updatedAtMs - a.updatedAtMs;
            });
          setAllRecords(rows);
          setMyRecord(rows.find((r) => r.uid === user.uid) ?? null);
          setLoading(false);
        },
        (err) => {
          setLoading(false);
          if (isFirestoreUnavailableError(err)) {
            setError('Không thể kết nối máy chủ quản trị Firestore lúc này.');
            return;
          }
          setError('Không thể tải danh sách quyền AI. Vui lòng kiểm tra quyền quản trị.');
          handleFirestoreError(err, OperationType.LIST, 'aiAccess');
        }
      );
      return () => unsubscribe();
    }

    // Non-admin user: watch only their own access document
    const ownRef = doc(db, 'aiAccess', user.uid);
    const unsubscribe = onSnapshot(
      ownRef,
      (snap) => {
        setAllRecords([]);
        setMyRecord(snap.exists() ? parseAiAccessDoc(snap.id, snap.data()) : null);
        setLoading(false);
      },
      (err) => {
        setLoading(false);
        if (isFirestoreUnavailableError(err)) {
          setError('Không thể kết nối máy chủ quyền AI. Kiểm tra mạng và thử lại.');
          return;
        }
        setError('Không thể tải trạng thái quyền AI của tài khoản.');
        handleFirestoreError(err, OperationType.GET, `aiAccess/${user.uid}`);
      }
    );

    return () => unsubscribe();
  }, [authReady, user, isPrimaryAdmin]);

  const clearFeedback = useCallback(() => {
    setNotice(null);
    setError(null);
  }, []);

  const submitAccessRequest = useCallback(
    async (reason: string): Promise<boolean> => {
      if (!user || !user.email || !user.emailVerified) {
        setError('Vui lòng đăng nhập tài khoản Google đã xác thực email trước khi gửi yêu cầu.');
        return false;
      }
      if (!VALID_DOC_ID_RE.test(user.uid)) {
        setError('Mã tài khoản không hợp lệ.');
        return false;
      }

      const cleanReason = clampText(reason, 300);
      if (cleanReason.length < 4) {
        setError('Vui lòng nhập lý do hoặc mục đích sử dụng AI (tối thiểu 4 ký tự).');
        return false;
      }

      setBusyUid(user.uid);
      setError(null);
      setNotice(null);

      try {
        const ref = doc(db, 'aiAccess', user.uid);
        if (myRecord && (myRecord.status === 'REJECTED' || myRecord.status === 'REVOKED')) {
          await updateDoc(ref, {
            displayName: clampText(user.displayName || '', 100),
            requestReason: cleanReason,
            status: 'PENDING',
            requestedAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        } else if (!myRecord) {
          await setDoc(ref, {
            uid: user.uid,
            email: user.email.trim().toLowerCase(),
            displayName: clampText(user.displayName || '', 100),
            status: 'PENDING',
            requestReason: cleanReason,
            adminNote: '',
            approvedBy: '',
            dailyLimit: 0,
            monthlyLimit: 0,
            usedToday: 0,
            usedThisMonth: 0,
            totalUsed: 0,
            lastUsageDate: '',
            lastUsageMonth: '',
            requestedAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        } else {
          setNotice('Yêu cầu của bạn đang chờ duyệt hoặc tài khoản đã được cấp quyền.');
          return true;
        }

        setNotice(
          `Đã gửi yêu cầu cấp quyền AI tới quản trị viên chính (${PRIMARY_ADMIN_EMAIL}).`
        );
        return true;
      } catch (err) {
        if (isFirestoreUnavailableError(err)) {
          setError('Không thể gửi yêu cầu do mất kết nối Firestore.');
          return false;
        }
        setError('Không thể gửi yêu cầu cấp quyền AI. Vui lòng thử lại sau.');
        handleFirestoreError(err, OperationType.WRITE, `aiAccess/${user.uid}`);
      } finally {
        setBusyUid(null);
      }
    },
    [user, myRecord]
  );

  const approveAccount = useCallback(
    async (
      uid: string,
      opts: { dailyLimit: number; monthlyLimit: number; adminNote: string }
    ): Promise<boolean> => {
      if (!isPrimaryAdmin) {
        setError('Chỉ tài khoản quản trị chính mới có quyền phê duyệt.');
        return false;
      }
      if (!VALID_DOC_ID_RE.test(uid)) return false;

      const daily = clampInt(opts.dailyLimit, 1, 500);
      const monthly = clampInt(Math.max(daily, opts.monthlyLimit), 1, 10000);
      const cleanNote = clampText(opts.adminNote, 300);

      setBusyUid(uid);
      setError(null);
      setNotice(null);

      try {
        await updateDoc(doc(db, 'aiAccess', uid), {
          status: 'APPROVED',
          dailyLimit: daily,
          monthlyLimit: monthly,
          adminNote: cleanNote,
          approvedBy: PRIMARY_ADMIN_EMAIL,
          updatedAt: serverTimestamp(),
        });
        setNotice(`Đã phê duyệt quyền AI (${daily} lượt/ngày · ${monthly} lượt/tháng).`);
        return true;
      } catch (err) {
        if (isFirestoreUnavailableError(err)) {
          setError('Không thể lưu phê duyệt do mất kết nối Firestore.');
          return false;
        }
        setError('Không thể phê duyệt tài khoản này.');
        handleFirestoreError(err, OperationType.UPDATE, `aiAccess/${uid}`);
      } finally {
        setBusyUid(null);
      }
    },
    [isPrimaryAdmin]
  );

  const updateAccountQuota = useCallback(
    async (
      uid: string,
      opts: { dailyLimit: number; monthlyLimit: number; adminNote: string }
    ): Promise<boolean> => {
      if (!isPrimaryAdmin) {
        setError('Chỉ tài khoản quản trị chính mới có quyền chỉnh hạn mức.');
        return false;
      }
      if (!VALID_DOC_ID_RE.test(uid)) return false;

      const daily = clampInt(opts.dailyLimit, 0, 500);
      const monthly = clampInt(opts.monthlyLimit, 0, 10000);
      const cleanNote = clampText(opts.adminNote, 300);

      setBusyUid(uid);
      setError(null);
      setNotice(null);

      try {
        await updateDoc(doc(db, 'aiAccess', uid), {
          dailyLimit: daily,
          monthlyLimit: monthly,
          adminNote: cleanNote,
          approvedBy: PRIMARY_ADMIN_EMAIL,
          updatedAt: serverTimestamp(),
        });
        setNotice(`Đã cập nhật hạn mức (${daily} lượt/ngày · ${monthly} lượt/tháng).`);
        return true;
      } catch (err) {
        if (isFirestoreUnavailableError(err)) {
          setError('Không thể cập nhật hạn mức do mất kết nối Firestore.');
          return false;
        }
        setError('Không thể cập nhật hạn mức tài khoản này.');
        handleFirestoreError(err, OperationType.UPDATE, `aiAccess/${uid}`);
      } finally {
        setBusyUid(null);
      }
    },
    [isPrimaryAdmin]
  );

  const setAccountStatus = useCallback(
    async (
      uid: string,
      status: 'APPROVED' | 'REJECTED' | 'REVOKED',
      adminNote: string
    ): Promise<boolean> => {
      if (!isPrimaryAdmin) {
        setError('Chỉ tài khoản quản trị chính mới có quyền thay đổi trạng thái.');
        return false;
      }
      if (!VALID_DOC_ID_RE.test(uid)) return false;

      setBusyUid(uid);
      setError(null);
      setNotice(null);

      try {
        await updateDoc(doc(db, 'aiAccess', uid), {
          status,
          adminNote: clampText(adminNote, 300),
          approvedBy: PRIMARY_ADMIN_EMAIL,
          updatedAt: serverTimestamp(),
        });
        const label =
          status === 'APPROVED'
            ? 'đã mở lại quyền sử dụng AI'
            : status === 'REJECTED'
              ? 'đã từ chối yêu cầu'
              : 'đã thu hồi quyền sử dụng AI';
        setNotice(`Cập nhật thành công: ${label}.`);
        return true;
      } catch (err) {
        if (isFirestoreUnavailableError(err)) {
          setError('Không thể thay đổi trạng thái do mất kết nối Firestore.');
          return false;
        }
        setError('Không thể thay đổi trạng thái tài khoản này.');
        handleFirestoreError(err, OperationType.UPDATE, `aiAccess/${uid}`);
      } finally {
        setBusyUid(null);
      }
    },
    [isPrimaryAdmin]
  );

  const resetAccountUsage = useCallback(
    async (uid: string): Promise<boolean> => {
      if (!isPrimaryAdmin) {
        setError('Chỉ tài khoản quản trị chính mới có quyền đặt lại lượt sử dụng.');
        return false;
      }
      if (!VALID_DOC_ID_RE.test(uid)) return false;

      setBusyUid(uid);
      setError(null);
      setNotice(null);

      try {
        await updateDoc(doc(db, 'aiAccess', uid), {
          usedToday: 0,
          usedThisMonth: 0,
          lastUsageDate: '',
          lastUsageMonth: '',
          updatedAt: serverTimestamp(),
        });
        setNotice('Đã đặt lại bộ đếm lượt AI trong ngày và trong tháng về 0.');
        return true;
      } catch (err) {
        if (isFirestoreUnavailableError(err)) {
          setError('Không thể đặt lại lượt sử dụng do mất kết nối Firestore.');
          return false;
        }
        setError('Không thể đặt lại lượt sử dụng của tài khoản này.');
        handleFirestoreError(err, OperationType.UPDATE, `aiAccess/${uid}`);
      } finally {
        setBusyUid(null);
      }
    },
    [isPrimaryAdmin]
  );

  const deleteAccountRecord = useCallback(
    async (uid: string): Promise<boolean> => {
      if (!isPrimaryAdmin) {
        setError('Chỉ tài khoản quản trị chính mới có quyền xóa hồ sơ.');
        return false;
      }
      if (!VALID_DOC_ID_RE.test(uid)) return false;

      setBusyUid(uid);
      setError(null);
      setNotice(null);

      try {
        await deleteDoc(doc(db, 'aiAccess', uid));
        setNotice('Đã xóa hồ sơ yêu cầu AI khỏi danh sách.');
        return true;
      } catch (err) {
        if (isFirestoreUnavailableError(err)) {
          setError('Không thể xóa hồ sơ do mất kết nối Firestore.');
          return false;
        }
        setError('Không thể xóa hồ sơ này.');
        handleFirestoreError(err, OperationType.DELETE, `aiAccess/${uid}`);
      } finally {
        setBusyUid(null);
      }
    },
    [isPrimaryAdmin]
  );

  const pendingCount = useMemo(
    () => allRecords.filter((r) => r.status === 'PENDING').length,
    [allRecords]
  );

  return {
    isPrimaryAdmin,
    loading,
    busyUid,
    notice,
    error,
    myRecord,
    allRecords,
    pendingCount,
    clearFeedback,
    submitAccessRequest,
    approveAccount,
    updateAccountQuota,
    setAccountStatus,
    resetAccountUsage,
    deleteAccountRecord,
  };
}
