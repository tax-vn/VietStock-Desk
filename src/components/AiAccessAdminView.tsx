import { useEffect, useMemo, useState, type FormEvent } from 'react';
import type { User } from 'firebase/auth';
import {
  Ban,
  CheckCircle2,
  Clock,
  LogIn,
  RotateCcw,
  Save,
  Search,
  Send,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import {
  PRIMARY_ADMIN_EMAIL,
  getEffectiveAiUsage,
  type AiAccessState,
} from '../hooks/useAiAccess';
import type { AiAccessRecord, AiAccessStatus } from '../types';

interface AiAccessAdminViewProps {
  user: User | null;
  onLogin: () => Promise<void>;
  aiAccess: AiAccessState;
}

type AdminFilter = 'ALL' | 'PENDING' | 'APPROVED' | 'INACTIVE';

const QUOTA_PRESETS = [
  { label: 'Cơ bản (5/60)', daily: 5, monthly: 60 },
  { label: 'Tiêu chuẩn (15/200)', daily: 15, monthly: 200 },
  { label: 'Chuyên sâu (40/600)', daily: 40, monthly: 600 },
];

function formatDateTimeVn(ms: number): string {
  if (!ms || !Number.isFinite(ms)) return '—';
  try {
    return new Intl.DateTimeFormat('vi-VN', {
      timeZone: 'Asia/Ho_Chi_Minh',
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    }).format(new Date(ms));
  } catch {
    return new Date(ms).toLocaleString('vi-VN');
  }
}

function getProgressWidthClass(used: number, limit: number): string {
  if (limit <= 0 || used <= 0) return 'w-0';
  const ratio = Math.min(1, used / limit);
  if (ratio >= 0.96) return 'w-full';
  if (ratio >= 0.88) return 'w-11/12';
  if (ratio >= 0.8) return 'w-10/12';
  if (ratio >= 0.72) return 'w-9/12';
  if (ratio >= 0.64) return 'w-8/12';
  if (ratio >= 0.56) return 'w-7/12';
  if (ratio >= 0.48) return 'w-6/12';
  if (ratio >= 0.4) return 'w-5/12';
  if (ratio >= 0.3) return 'w-4/12';
  if (ratio >= 0.2) return 'w-3/12';
  if (ratio >= 0.1) return 'w-2/12';
  return 'w-1/12';
}

function getStatusMeta(status: AiAccessStatus): {
  label: string;
  textClass: string;
  borderClass: string;
} {
  switch (status) {
    case 'APPROVED':
      return {
        label: 'Đang cấp quyền',
        textClass: 'text-emerald-700 dark:text-emerald-400',
        borderClass: 'border-emerald-200 dark:border-emerald-800/70 bg-emerald-50/70 dark:bg-emerald-950/30',
      };
    case 'PENDING':
      return {
        label: 'Chờ phê duyệt',
        textClass: 'text-amber-700 dark:text-amber-400',
        borderClass: 'border-amber-200 dark:border-amber-800/70 bg-amber-50/70 dark:bg-amber-950/30',
      };
    case 'REVOKED':
      return {
        label: 'Đã thu hồi quyền',
        textClass: 'text-rose-700 dark:text-rose-400',
        borderClass: 'border-rose-200 dark:border-rose-800/70 bg-rose-50/70 dark:bg-rose-950/30',
      };
    case 'REJECTED':
    default:
      return {
        label: 'Đã từ chối',
        textClass: 'text-slate-600 dark:text-slate-400',
        borderClass: 'border-slate-200 dark:border-slate-700 bg-slate-100/70 dark:bg-slate-800/50',
      };
  }
}

interface AccountQuotaCardProps {
  record: AiAccessRecord;
  busy: boolean;
  onApprove: (
    uid: string,
    opts: { dailyLimit: number; monthlyLimit: number; adminNote: string }
  ) => Promise<boolean>;
  onUpdateQuota: (
    uid: string,
    opts: { dailyLimit: number; monthlyLimit: number; adminNote: string }
  ) => Promise<boolean>;
  onSetStatus: (
    uid: string,
    status: 'APPROVED' | 'REJECTED' | 'REVOKED',
    adminNote: string
  ) => Promise<boolean>;
  onResetUsage: (uid: string) => Promise<boolean>;
  onDelete: (uid: string) => Promise<boolean>;
}

function AccountQuotaCard({
  record,
  busy,
  onApprove,
  onUpdateQuota,
  onSetStatus,
  onResetUsage,
  onDelete,
}: AccountQuotaCardProps) {
  const defaultDaily = record.dailyLimit > 0 ? record.dailyLimit : 10;
  const defaultMonthly = record.monthlyLimit > 0 ? record.monthlyLimit : 150;

  const [dailyDraft, setDailyDraft] = useState<string>(String(defaultDaily));
  const [monthlyDraft, setMonthlyDraft] = useState<string>(String(defaultMonthly));
  const [noteDraft, setNoteDraft] = useState<string>(record.adminNote);
  const [confirmDelete, setConfirmDelete] = useState(false);

  useEffect(() => {
    setDailyDraft(String(record.dailyLimit > 0 ? record.dailyLimit : 10));
    setMonthlyDraft(String(record.monthlyLimit > 0 ? record.monthlyLimit : 150));
    setNoteDraft(record.adminNote);
    setConfirmDelete(false);
  }, [record.uid, record.dailyLimit, record.monthlyLimit, record.adminNote, record.status]);

  const effective = getEffectiveAiUsage(record);
  const statusMeta = getStatusMeta(record.status);
  const parsedDaily = Math.max(0, Math.min(500, Math.round(Number(dailyDraft) || 0)));
  const parsedMonthly = Math.max(0, Math.min(10000, Math.round(Number(monthlyDraft) || 0)));

  const dayOver = record.dailyLimit > 0 && effective.usedToday >= record.dailyLimit;
  const monthOver = record.monthlyLimit > 0 && effective.usedThisMonth >= record.monthlyLimit;

  return (
    <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 sm:p-5 space-y-4">
      {/* Account Identity + Status */}
      <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
        <div className="min-w-0 space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100 break-all">
              {record.email}
            </h3>
            <span
              className={`px-2 py-0.5 text-[11px] font-medium rounded border ${statusMeta.borderClass} ${statusMeta.textClass}`}
            >
              {statusMeta.label}
            </span>
          </div>
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-500 dark:text-slate-400">
            {record.displayName && <span>Họ tên: {record.displayName}</span>}
            <span>Gửi lúc: {formatDateTimeVn(record.requestedAtMs)}</span>
            <span>Cập nhật: {formatDateTimeVn(record.updatedAtMs)}</span>
          </div>
        </div>

        <div className="text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400 shrink-0">
          Tổng đã dùng: <strong className="text-slate-900 dark:text-slate-100">{record.totalUsed}</strong> lượt
        </div>
      </div>

      {/* Request Reason */}
      <div className="rounded-lg bg-slate-50 dark:bg-slate-800/60 border border-slate-200/80 dark:border-slate-700/70 px-3.5 py-2.5 text-xs">
        <span className="font-medium text-slate-700 dark:text-slate-300">Mục đích / Yêu cầu: </span>
        <span className="text-slate-600 dark:text-slate-400">
          {record.requestReason || 'Không có ghi chú đính kèm.'}
        </span>
      </div>

      {/* Live Usage Meters */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <div className="rounded-lg border border-slate-200 dark:border-slate-800 p-3 space-y-1.5">
          <div className="flex items-center justify-between text-xs">
            <span className="text-slate-500 dark:text-slate-400">Hạn mức hôm nay ({effective.todayKey})</span>
            <span
              className={`font-mono tabular-nums font-semibold ${
                dayOver ? 'text-rose-600 dark:text-rose-400' : 'text-slate-900 dark:text-slate-100'
              }`}
            >
              {effective.usedToday} / {record.dailyLimit} lượt
            </span>
          </div>
          <div className="h-1.5 w-full rounded bg-slate-200 dark:bg-slate-800 overflow-hidden">
            <div
              className={`h-full transition-all ${
                dayOver ? 'bg-rose-500' : 'bg-emerald-600 dark:bg-emerald-500'
              } ${getProgressWidthClass(effective.usedToday, record.dailyLimit)}`}
            />
          </div>
          <p className="text-[11px] text-slate-500 dark:text-slate-400 font-mono tabular-nums">
            Còn lại: {effective.remainingToday} lượt
          </p>
        </div>

        <div className="rounded-lg border border-slate-200 dark:border-slate-800 p-3 space-y-1.5">
          <div className="flex items-center justify-between text-xs">
            <span className="text-slate-500 dark:text-slate-400">Hạn mức tháng ({effective.monthKey})</span>
            <span
              className={`font-mono tabular-nums font-semibold ${
                monthOver ? 'text-rose-600 dark:text-rose-400' : 'text-slate-900 dark:text-slate-100'
              }`}
            >
              {effective.usedThisMonth} / {record.monthlyLimit} lượt
            </span>
          </div>
          <div className="h-1.5 w-full rounded bg-slate-200 dark:bg-slate-800 overflow-hidden">
            <div
              className={`h-full transition-all ${
                monthOver ? 'bg-rose-500' : 'bg-blue-600 dark:bg-blue-500'
              } ${getProgressWidthClass(effective.usedThisMonth, record.monthlyLimit)}`}
            />
          </div>
          <p className="text-[11px] text-slate-500 dark:text-slate-400 font-mono tabular-nums">
            Còn lại: {effective.remainingMonth} lượt
          </p>
        </div>
      </div>

      {/* Quota & Note Configuration */}
      <div className="pt-2 border-t border-slate-200 dark:border-slate-800 space-y-3">
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs font-medium text-slate-600 dark:text-slate-400">
            Mức nhanh:
          </span>
          {QUOTA_PRESETS.map((preset) => (
            <button
              key={preset.label}
              type="button"
              disabled={busy}
              onClick={() => {
                setDailyDraft(String(preset.daily));
                setMonthlyDraft(String(preset.monthly));
              }}
              className="px-2.5 py-1 text-[11px] font-medium rounded border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-700 disabled:opacity-50"
            >
              {preset.label}
            </button>
          ))}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-12 gap-3">
          <label className="sm:col-span-3 block space-y-1">
            <span className="text-xs font-medium text-slate-700 dark:text-slate-300">
              Hạn mức / ngày
            </span>
            <input
              type="number"
              min={0}
              max={500}
              value={dailyDraft}
              onChange={(e) => setDailyDraft(e.target.value)}
              disabled={busy}
              className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs font-mono tabular-nums text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-slate-400"
            />
          </label>

          <label className="sm:col-span-3 block space-y-1">
            <span className="text-xs font-medium text-slate-700 dark:text-slate-300">
              Hạn mức / tháng
            </span>
            <input
              type="number"
              min={0}
              max={10000}
              value={monthlyDraft}
              onChange={(e) => setMonthlyDraft(e.target.value)}
              disabled={busy}
              className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs font-mono tabular-nums text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-slate-400"
            />
          </label>

          <label className="sm:col-span-6 block space-y-1">
            <span className="text-xs font-medium text-slate-700 dark:text-slate-300">
              Ghi chú của quản trị viên
            </span>
            <input
              type="text"
              maxLength={300}
              placeholder="Ví dụ: Cấp quyền gói tiêu chuẩn đến hết quý..."
              value={noteDraft}
              onChange={(e) => setNoteDraft(e.target.value)}
              disabled={busy}
              className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-slate-400"
            />
          </label>
        </div>

        {/* Action Buttons */}
        <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
          <div className="flex flex-wrap items-center gap-2">
            {record.status === 'PENDING' && (
              <>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() =>
                    void onApprove(record.uid, {
                      dailyLimit: Math.max(1, parsedDaily),
                      monthlyLimit: Math.max(1, parsedMonthly),
                      adminNote: noteDraft,
                    })
                  }
                  className="px-3.5 py-2 text-xs font-medium rounded-lg bg-[var(--vsd-accent)] text-[var(--vsd-accent-fg)] hover:opacity-90 disabled:opacity-50 inline-flex items-center gap-1.5"
                >
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  Phê duyệt &amp; Cấp quyền
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void onSetStatus(record.uid, 'REJECTED', noteDraft)}
                  className="px-3 py-2 text-xs font-medium rounded-lg border border-rose-300 dark:border-rose-800 text-rose-700 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 disabled:opacity-50 inline-flex items-center gap-1.5"
                >
                  <Ban className="w-3.5 h-3.5" />
                  Từ chối
                </button>
              </>
            )}

            {record.status === 'APPROVED' && (
              <>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() =>
                    void onUpdateQuota(record.uid, {
                      dailyLimit: parsedDaily,
                      monthlyLimit: parsedMonthly,
                      adminNote: noteDraft,
                    })
                  }
                  className="px-3.5 py-2 text-xs font-medium rounded-lg bg-[var(--vsd-accent)] text-[var(--vsd-accent-fg)] hover:opacity-90 disabled:opacity-50 inline-flex items-center gap-1.5"
                >
                  <Save className="w-3.5 h-3.5" />
                  Lưu hạn mức
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void onResetUsage(record.uid)}
                  className="px-3 py-2 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-50 inline-flex items-center gap-1.5"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  Đặt lại lượt (0)
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void onSetStatus(record.uid, 'REVOKED', noteDraft)}
                  className="px-3 py-2 text-xs font-medium rounded-lg border border-rose-300 dark:border-rose-800 text-rose-700 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 disabled:opacity-50 inline-flex items-center gap-1.5"
                >
                  <Ban className="w-3.5 h-3.5" />
                  Thu hồi quyền
                </button>
              </>
            )}

            {(record.status === 'REJECTED' || record.status === 'REVOKED') && (
              <button
                type="button"
                disabled={busy}
                onClick={() =>
                  void onApprove(record.uid, {
                    dailyLimit: Math.max(1, parsedDaily),
                    monthlyLimit: Math.max(1, parsedMonthly),
                    adminNote: noteDraft,
                  })
                }
                className="px-3.5 py-2 text-xs font-medium rounded-lg bg-[var(--vsd-accent)] text-[var(--vsd-accent-fg)] hover:opacity-90 disabled:opacity-50 inline-flex items-center gap-1.5"
              >
                <CheckCircle2 className="w-3.5 h-3.5" />
                Mở lại &amp; Cấp quyền
              </button>
            )}
          </div>

          <div className="flex items-center gap-2">
            {confirmDelete ? (
              <>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void onDelete(record.uid)}
                  className="px-2.5 py-1.5 text-xs font-medium rounded-lg bg-rose-600 text-white hover:bg-rose-700 disabled:opacity-50"
                >
                  Xác nhận xóa
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => setConfirmDelete(false)}
                  className="px-2.5 py-1.5 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 text-slate-600 dark:text-slate-300"
                >
                  Hủy
                </button>
              </>
            ) : (
              <button
                type="button"
                disabled={busy}
                onClick={() => setConfirmDelete(true)}
                className="px-2.5 py-1.5 text-xs font-medium rounded-lg text-slate-500 dark:text-slate-400 hover:text-rose-600 dark:hover:text-rose-400 hover:bg-slate-100 dark:hover:bg-slate-800 inline-flex items-center gap-1 disabled:opacity-50"
              >
                <Trash2 className="w-3.5 h-3.5" />
                Xóa hồ sơ
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

export function AiAccessAdminView({ user, onLogin, aiAccess }: AiAccessAdminViewProps) {
  const [filter, setFilter] = useState<AdminFilter>('ALL');
  const [searchText, setSearchText] = useState('');
  const [reasonInput, setReasonInput] = useState('');

  const {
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
  } = aiAccess;

  const adminStats = useMemo(() => {
    let approvedCount = 0;
    let inactiveCount = 0;
    let totalToday = 0;
    let totalMonth = 0;

    for (const rec of allRecords) {
      if (rec.status === 'APPROVED') approvedCount += 1;
      if (rec.status === 'REJECTED' || rec.status === 'REVOKED') inactiveCount += 1;
      const usage = getEffectiveAiUsage(rec);
      totalToday += usage.usedToday;
      totalMonth += usage.usedThisMonth;
    }

    return { approvedCount, inactiveCount, totalToday, totalMonth };
  }, [allRecords]);

  const filteredRecords = useMemo(() => {
    const q = searchText.trim().toLowerCase();
    return allRecords.filter((rec) => {
      if (filter === 'PENDING' && rec.status !== 'PENDING') return false;
      if (filter === 'APPROVED' && rec.status !== 'APPROVED') return false;
      if (filter === 'INACTIVE' && rec.status !== 'REJECTED' && rec.status !== 'REVOKED') {
        return false;
      }
      if (!q) return true;
      return (
        rec.email.toLowerCase().includes(q) ||
        rec.displayName.toLowerCase().includes(q) ||
        rec.requestReason.toLowerCase().includes(q)
      );
    });
  }, [allRecords, filter, searchText]);

  const handleRequestSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const ok = await submitAccessRequest(reasonInput);
    if (ok) {
      setReasonInput('');
    }
  };

  return (
    <div className="space-y-6">
      {/* Page Header */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 border-b border-slate-200 dark:border-slate-800 pb-4">
        <div className="space-y-1">
          <div className="flex items-center gap-2 text-xs font-medium text-slate-500 dark:text-slate-400">
            <ShieldCheck className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
            <span>Kiểm soát Quyền &amp; Hạn mức Gemini AI</span>
          </div>
          <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-100">
            {isPrimaryAdmin ? 'Quản trị Quyền & Hạn mức AI' : 'Quyền & Hạn mức sử dụng AI'}
          </h1>
          <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-400">
            {isPrimaryAdmin
              ? `Tài khoản quản trị chính (${PRIMARY_ADMIN_EMAIL}) có toàn quyền phê duyệt yêu cầu, cấp hoặc thu hồi quyền AI và tùy chỉnh hạn mức ngày/tháng cho từng tài khoản.`
              : `Mọi tính năng phân tích AI được kiểm soát trực tiếp bởi tài khoản quản trị chính (${PRIMARY_ADMIN_EMAIL}) để bảo vệ chi phí API.`}
          </p>
        </div>

        {isPrimaryAdmin && (
          <div className="rounded-lg border border-emerald-200 dark:border-emerald-800/70 bg-emerald-50/70 dark:bg-emerald-950/30 px-3.5 py-2 text-xs text-emerald-800 dark:text-emerald-300 shrink-0">
            <div className="font-semibold">Quản trị viên chính</div>
            <div className="font-mono text-[11px]">{PRIMARY_ADMIN_EMAIL} · AI không giới hạn</div>
          </div>
        )}
      </div>

      {/* Inline Feedback Banners */}
      {(notice || error) && (
        <div
          className={`rounded-lg border px-4 py-3 text-xs flex items-center justify-between gap-3 ${
            error
              ? 'border-rose-200 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/40 text-rose-800 dark:text-rose-200'
              : 'border-emerald-200 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-800 dark:text-emerald-200'
          }`}
        >
          <span>{error || notice}</span>
          <button
            type="button"
            onClick={clearFeedback}
            className="p-1 opacity-70 hover:opacity-100"
            aria-label="Đóng thông báo"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* CASE 1: PRIMARY ADMIN CONSOLE */}
      {isPrimaryAdmin ? (
        <div className="space-y-5">
          {/* 4 KPI Summary Cards */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-1">
              <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
                <span>Yêu cầu chờ duyệt</span>
                <Clock className="w-4 h-4 text-amber-600 dark:text-amber-400" />
              </div>
              <div className="text-2xl font-bold font-mono tabular-nums text-slate-900 dark:text-slate-100">
                {pendingCount}
              </div>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                Cần xem xét phê duyệt
              </p>
            </div>

            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-1">
              <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
                <span>Tài khoản đang cấp quyền</span>
                <Users className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
              </div>
              <div className="text-2xl font-bold font-mono tabular-nums text-slate-900 dark:text-slate-100">
                {adminStats.approvedCount}
              </div>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                Đang được gọi Gemini AI
              </p>
            </div>

            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-1">
              <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
                <span>Tổng lượt AI hôm nay</span>
                <Sparkles className="w-4 h-4 text-blue-600 dark:text-blue-400" />
              </div>
              <div className="text-2xl font-bold font-mono tabular-nums text-slate-900 dark:text-slate-100">
                {adminStats.totalToday}
              </div>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                Các tài khoản được cấp phép
              </p>
            </div>

            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-1">
              <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
                <span>Tổng lượt AI tháng này</span>
                <ShieldCheck className="w-4 h-4 text-slate-600 dark:text-slate-400" />
              </div>
              <div className="text-2xl font-bold font-mono tabular-nums text-slate-900 dark:text-slate-100">
                {adminStats.totalMonth}
              </div>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                Tự đặt lại ngày 01 hàng tháng
              </p>
            </div>
          </div>

          {/* Filter Bar + Search */}
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-1.5">
              {(
                [
                  { id: 'ALL', label: `Tất cả (${allRecords.length})` },
                  { id: 'PENDING', label: `Chờ duyệt (${pendingCount})` },
                  { id: 'APPROVED', label: `Đang cấp quyền (${adminStats.approvedCount})` },
                  { id: 'INACTIVE', label: `Từ chối / Thu hồi (${adminStats.inactiveCount})` },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setFilter(tab.id)}
                  className={`px-3 py-1.5 text-xs font-medium rounded-lg border transition-colors ${
                    filter === tab.id
                      ? 'bg-[var(--vsd-accent)] text-[var(--vsd-accent-fg)] border-transparent'
                      : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            <div className="relative w-full md:w-72">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="search"
                value={searchText}
                onChange={(e) => setSearchText(e.target.value)}
                placeholder="Tìm theo email, tên, lý do..."
                className="w-full pl-9 pr-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-slate-400"
              />
            </div>
          </div>

          {/* Account List */}
          {loading ? (
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-8 text-center text-xs text-slate-500">
              Đang tải danh sách yêu cầu và hạn mức AI...
            </div>
          ) : filteredRecords.length === 0 ? (
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-8 text-center space-y-2">
              <p className="text-sm font-medium text-slate-800 dark:text-slate-200">
                {allRecords.length === 0
                  ? 'Chưa có tài khoản nào gửi yêu cầu sử dụng AI'
                  : 'Không tìm thấy tài khoản phù hợp với bộ lọc hiện tại'}
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400 max-w-md mx-auto">
                Khi người dùng khác đăng nhập Google và gửi yêu cầu tại mục &ldquo;Quyền &amp; Hạn mức AI&rdquo;, hồ sơ của họ sẽ hiển thị ngay tại đây theo thời gian thực để bạn phê duyệt và đặt hạn mức.
              </p>
            </div>
          ) : (
            <div className="space-y-4">
              {filteredRecords.map((rec) => (
                <AccountQuotaCard
                  key={rec.uid}
                  record={rec}
                  busy={busyUid === rec.uid}
                  onApprove={approveAccount}
                  onUpdateQuota={updateAccountQuota}
                  onSetStatus={setAccountStatus}
                  onResetUsage={resetAccountUsage}
                  onDelete={deleteAccountRecord}
                />
              ))}
            </div>
          )}
        </div>
      ) : !user ? (
        /* CASE 2: GUEST (NOT SIGNED IN) */
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 sm:p-8 max-w-2xl space-y-4">
          <div className="flex items-start gap-3">
            <ShieldAlert className="w-5 h-5 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
            <div className="space-y-1.5">
              <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                Đăng nhập Google để gửi yêu cầu hoặc kiểm tra hạn mức AI
              </h2>
              <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
                Hệ thống phân tích Gemini AI được bảo vệ ở máy chủ theo từng tài khoản. Bạn cần đăng nhập Google để gửi yêu cầu cấp quyền tới quản trị viên chính ({PRIMARY_ADMIN_EMAIL}) hoặc xem số lượt AI còn lại trong ngày và tháng.
              </p>
            </div>
          </div>
          <div>
            <button
              type="button"
              onClick={() => void onLogin()}
              className="px-4 py-2.5 text-xs font-medium rounded-lg bg-[var(--vsd-accent)] text-[var(--vsd-accent-fg)] hover:opacity-90 inline-flex items-center gap-2"
            >
              <LogIn className="w-4 h-4" />
              Đăng nhập Google
            </button>
          </div>
        </div>
      ) : loading ? (
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-8 text-center text-xs text-slate-500">
          Đang kiểm tra trạng thái quyền AI của tài khoản...
        </div>
      ) : myRecord?.status === 'APPROVED' ? (
        /* CASE 3: SIGNED-IN APPROVED MEMBER */
        (() => {
          const effective = getEffectiveAiUsage(myRecord);
          const dayOver = myRecord.dailyLimit > 0 && effective.usedToday >= myRecord.dailyLimit;
          const monthOver =
            myRecord.monthlyLimit > 0 && effective.usedThisMonth >= myRecord.monthlyLimit;

          return (
            <div className="space-y-5 max-w-3xl">
              <div className="rounded-xl border border-emerald-200 dark:border-emerald-800/70 bg-white dark:bg-slate-900 p-5 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <CheckCircle2 className="w-5 h-5 text-emerald-600 dark:text-emerald-400" />
                    <div>
                      <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                        Tài khoản đã được cấp quyền sử dụng Gemini AI
                      </h2>
                      <p className="text-xs text-slate-500 dark:text-slate-400">
                        {user.email} · Phê duyệt bởi {myRecord.approvedBy || PRIMARY_ADMIN_EMAIL}
                      </p>
                    </div>
                  </div>
                  <span className="text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400">
                    Tổng đã dùng: <strong className="text-slate-900 dark:text-slate-100">{myRecord.totalUsed}</strong> lượt
                  </span>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div className="rounded-lg border border-slate-200 dark:border-slate-800 p-4 space-y-2">
                    <div className="flex items-center justify-between text-xs">
                      <span className="text-slate-500 dark:text-slate-400">
                        Hôm nay ({effective.todayKey})
                      </span>
                      <span
                        className={`font-mono tabular-nums font-semibold ${
                          dayOver
                            ? 'text-rose-600 dark:text-rose-400'
                            : 'text-slate-900 dark:text-slate-100'
                        }`}
                      >
                        {effective.usedToday} / {myRecord.dailyLimit} lượt
                      </span>
                    </div>
                    <div className="h-2 w-full rounded bg-slate-200 dark:bg-slate-800 overflow-hidden">
                      <div
                        className={`h-full transition-all ${
                          dayOver ? 'bg-rose-500' : 'bg-emerald-600 dark:bg-emerald-500'
                        } ${getProgressWidthClass(effective.usedToday, myRecord.dailyLimit)}`}
                      />
                    </div>
                    <p className="text-xs font-mono tabular-nums text-slate-600 dark:text-slate-400">
                      Còn lại hôm nay: <strong>{effective.remainingToday}</strong> lượt
                    </p>
                  </div>

                  <div className="rounded-lg border border-slate-200 dark:border-slate-800 p-4 space-y-2">
                    <div className="flex items-center justify-between text-xs">
                      <span className="text-slate-500 dark:text-slate-400">
                        Tháng này ({effective.monthKey})
                      </span>
                      <span
                        className={`font-mono tabular-nums font-semibold ${
                          monthOver
                            ? 'text-rose-600 dark:text-rose-400'
                            : 'text-slate-900 dark:text-slate-100'
                        }`}
                      >
                        {effective.usedThisMonth} / {myRecord.monthlyLimit} lượt
                      </span>
                    </div>
                    <div className="h-2 w-full rounded bg-slate-200 dark:bg-slate-800 overflow-hidden">
                      <div
                        className={`h-full transition-all ${
                          monthOver ? 'bg-rose-500' : 'bg-blue-600 dark:bg-blue-500'
                        } ${getProgressWidthClass(effective.usedThisMonth, myRecord.monthlyLimit)}`}
                      />
                    </div>
                    <p className="text-xs font-mono tabular-nums text-slate-600 dark:text-slate-400">
                      Còn lại tháng này: <strong>{effective.remainingMonth}</strong> lượt
                    </p>
                  </div>
                </div>

                {myRecord.adminNote && (
                  <div className="rounded-lg bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 px-3.5 py-2.5 text-xs text-slate-700 dark:text-slate-300">
                    <span className="font-medium">Ghi chú từ quản trị viên: </span>
                    {myRecord.adminNote}
                  </div>
                )}

                <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed">
                  Lượt AI theo ngày tự động làm mới vào 00:00 giờ Việt Nam (UTC+7); lượt theo tháng làm mới vào ngày 01 hàng tháng. Kết quả AI gần nhất còn được lưu cache 24 giờ trên máy để tiết kiệm hạn mức.
                </p>
              </div>
            </div>
          );
        })()
      ) : myRecord?.status === 'PENDING' ? (
        /* CASE 4: SIGNED-IN PENDING REQUEST */
        <div className="rounded-xl border border-amber-200 dark:border-amber-800/70 bg-white dark:bg-slate-900 p-6 max-w-2xl space-y-4">
          <div className="flex items-start gap-3">
            <Clock className="w-5 h-5 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
            <div className="space-y-1.5">
              <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                Yêu cầu cấp quyền AI đang chờ quản trị viên phê duyệt
              </h2>
              <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
                Tài khoản <strong className="text-slate-900 dark:text-slate-100">{user.email}</strong> đã gửi yêu cầu tới quản trị viên chính ({PRIMARY_ADMIN_EMAIL}). Ngay khi được phê duyệt, hạn mức AI sẽ tự động kích hoạt tại đây.
              </p>
            </div>
          </div>

          <div className="rounded-lg bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 p-3.5 space-y-1 text-xs">
            <div className="text-slate-500 dark:text-slate-400">
              Thời gian gửi: {formatDateTimeVn(myRecord.requestedAtMs)}
            </div>
            <div className="text-slate-700 dark:text-slate-200">
              <span className="font-medium">Nội dung yêu cầu: </span>
              {myRecord.requestReason}
            </div>
          </div>
        </div>
      ) : (
        /* CASE 5: SIGNED-IN WITHOUT RECORD OR REJECTED/REVOKED -> REQUEST FORM */
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 max-w-2xl space-y-5">
          <div className="space-y-1.5">
            <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
              {myRecord?.status === 'REVOKED'
                ? 'Quyền AI đã bị thu hồi — Gửi lại yêu cầu cấp quyền'
                : myRecord?.status === 'REJECTED'
                  ? 'Yêu cầu trước đó chưa được duyệt — Gửi lại yêu cầu'
                  : 'Gửi yêu cầu cấp quyền sử dụng Gemini AI'}
            </h2>
            <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
              Tài khoản đang đăng nhập:{' '}
              <strong className="text-slate-900 dark:text-slate-100">{user.email}</strong>. Gửi yêu cầu trực tiếp để quản trị viên chính ({PRIMARY_ADMIN_EMAIL}) phê duyệt và thiết lập hạn mức ngày/tháng cho bạn.
            </p>
          </div>

          {myRecord?.adminNote && (
            <div className="rounded-lg border border-rose-200 dark:border-rose-800/70 bg-rose-50/70 dark:bg-rose-950/30 px-3.5 py-2.5 text-xs text-rose-800 dark:text-rose-200">
              <span className="font-medium">Phản hồi từ quản trị viên: </span>
              {myRecord.adminNote}
            </div>
          )}

          <form onSubmit={(e) => void handleRequestSubmit(e)} className="space-y-4">
            <label className="block space-y-1.5">
              <span className="text-xs font-medium text-slate-700 dark:text-slate-300">
                Mục đích sử dụng AI &amp; nhu cầu hạn mức dự kiến
              </span>
              <textarea
                rows={3}
                maxLength={300}
                required
                value={reasonInput}
                onChange={(e) => setReasonInput(e.target.value)}
                placeholder="Ví dụ: Phân tích danh mục VN30, đọc tin tức sóng ngành và phản biện tài sản cá nhân (khoảng 10 lượt/ngày)."
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3.5 py-2.5 text-xs text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-slate-400"
              />
              <span className="block text-[11px] text-slate-400 text-right font-mono tabular-nums">
                {reasonInput.length}/300
              </span>
            </label>

            <button
              type="submit"
              disabled={busyUid === user.uid || reasonInput.trim().length < 4}
              className="px-4 py-2.5 text-xs font-medium rounded-lg bg-[var(--vsd-accent)] text-[var(--vsd-accent-fg)] hover:opacity-90 disabled:opacity-50 inline-flex items-center gap-2"
            >
              <Send className="w-3.5 h-3.5" />
              {busyUid === user.uid ? 'Đang gửi yêu cầu...' : 'Gửi yêu cầu cấp quyền AI'}
            </button>
          </form>
        </div>
      )}
    </div>
  );
}
