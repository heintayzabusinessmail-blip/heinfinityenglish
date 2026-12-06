import React, { useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  History,
  RotateCcw,
  Sparkles,
  XCircle,
} from 'lucide-react';
import { useTranslation } from 'react-i18next';
import {
  AttendanceRecord,
  ClassCohort,
  ClassSession,
  UserRole,
} from '../types/hq';
import { updateSessionCompletionStatus } from '../services/firestoreService';
import {
  isSessionTeacherConfirmedCompleted,
  shouldSuggestMarkSessionCompleted,
} from '../utils/sessionLessonResolver';
import { formatMyanmarDateTime, getMyanmarTodayIso } from '../utils/myanmar';

export interface SessionStatusControlProps {
  session: ClassSession;
  cohort?: ClassCohort | null;
  attendance?: AttendanceRecord[];
  actor: {
    uid: string;
    email?: string;
    displayName?: string;
    role: UserRole;
  };
  isDemoSandbox?: boolean;
  compact?: boolean;
  onSessionUpdated?: (updated: ClassSession) => void;
  onUpdated?: (updated: ClassSession, message?: string) => void;
  onToast?: (msg: string) => void;
}

export const SessionStatusControl: React.FC<SessionStatusControlProps> = ({
  session,
  cohort,
  attendance = [],
  actor,
  isDemoSandbox = false,
  compact = false,
  onSessionUpdated,
  onUpdated,
  onToast,
}) => {
  const { t } = useTranslation();
  const [busy, setBusy] = useState(false);
  const [confirmEarlyOpen, setConfirmEarlyOpen] = useState(false);
  const [showHistory, setShowHistory] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const isOwnerOrAdmin = actor.role === 'owner' || actor.role === 'admin';
  const isAssignedTeacher =
    actor.role === 'teacher' &&
    ((session.teacherIds || []).includes(actor.uid) ||
      (cohort?.teacherIds || []).includes(actor.uid));
  const canManageStatus = isOwnerOrAdmin || isAssignedTeacher;

  const todayMmtIso = getMyanmarTodayIso();
  const isFutureDate = session.date > todayMmtIso;
  const isTeacherCompleted = isSessionTeacherConfirmedCompleted(session);
  const suggestComplete = shouldSuggestMarkSessionCompleted(session, attendance);

  if (!canManageStatus) {
    return null;
  }

  const applyStatusChange = async (
    nextStatus: 'Scheduled' | 'Completed' | 'Missed' | 'Cancelled' | 'Not marked',
    earlyConfirmed: boolean = false
  ) => {
    if (nextStatus === 'Completed' && isFutureDate && !earlyConfirmed) {
      setConfirmEarlyOpen(true);
      return;
    }

    setBusy(true);
    setErrorMsg(null);
    try {
      if (isDemoSandbox) {
        const nowIso = new Date().toISOString();
        const actorName = actor.displayName || actor.email || 'Teacher';
        const historyEntry = {
          status: nextStatus,
          fromStatus: session.status,
          toStatus: nextStatus,
          changedBy: actor.uid,
          changedByName: actorName,
          changedByRole: actor.role,
          changedAt: nowIso,
          ...(isFutureDate && nextStatus === 'Completed' ? { earlyConfirmed: true } : {}),
        };
        const updated: ClassSession = {
          ...session,
          status: nextStatus,
          statusHistory: [...(session.statusHistory || []), historyEntry].slice(-25),
          updatedAt: nowIso,
          ...(nextStatus === 'Completed'
            ? {
                completedBy: actor.uid,
                completedByName: actorName,
                completedByRole: actor.role,
                completedAt: nowIso,
                completedEarlyConfirmed: Boolean(isFutureDate && earlyConfirmed),
              }
            : {
                completedBy: undefined,
                completedByName: undefined,
                completedByRole: undefined,
                completedAt: undefined,
                completedEarlyConfirmed: undefined,
              }),
        };
        const toastMsg =
          nextStatus === 'Completed'
            ? `Session marked Completed by ${actorName}.`
            : `Session status updated to "${nextStatus}".`;
        onSessionUpdated?.(updated);
        onUpdated?.(updated, toastMsg);
        setConfirmEarlyOpen(false);
        onToast?.(toastMsg);
        return;
      }

      const updated = await updateSessionCompletionStatus({
        session,
        cohort,
        nextStatus,
        actor,
        earlyConfirmed,
      });
      const toastMsg =
        nextStatus === 'Completed'
          ? `Session marked Completed by ${updated.completedByName || 'Teacher'}.`
          : `Session status updated to "${nextStatus}".`;
      onSessionUpdated?.(updated);
      onUpdated?.(updated, toastMsg);
      setConfirmEarlyOpen(false);
      onToast?.(toastMsg);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to update session status.';
      setErrorMsg(msg);
      onToast?.(msg);
    } finally {
      setBusy(false);
    }
  };

  const undoTargetStatus: 'Scheduled' | 'Not marked' =
    session.date < todayMmtIso ? 'Not marked' : 'Scheduled';

  return (
    <div className="space-y-1.5" onClick={(e) => e.stopPropagation()}>
      <div className="flex flex-wrap items-center gap-1.5">
        {/* Optional automatic suggestion after class time passes and attendance shows present */}
        {suggestComplete && !isTeacherCompleted && (
          <button
            type="button"
            disabled={busy}
            onClick={() => void applyStatusChange('Completed', false)}
            className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-bold shadow-xs transition cursor-pointer"
            title={t(
              'sessionStatus.suggestTooltip',
              'Class time has passed and attendance is recorded — tap to confirm session completed'
            )}
          >
            <Sparkles className="w-3 h-3" />
            {t('sessionStatus.markAsCompletedQuestion', 'Mark as completed?')}
          </button>
        )}

        {/* Primary "Mark session completed" or "Undo" button */}
        {isTeacherCompleted ? (
          <button
            type="button"
            disabled={busy}
            onClick={() => void applyStatusChange(undoTargetStatus, false)}
            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white dark:bg-[#1F1A1D] hover:bg-[#FFF2EC] dark:hover:bg-white/10 text-[#8A1F31] dark:text-[#FF8FA3] border border-[#8A1F31]/30 text-[11px] font-bold transition cursor-pointer"
          >
            <RotateCcw className="w-3 h-3" />
            {t('sessionStatus.undoCompleted', 'Undo')}
          </button>
        ) : (
          !suggestComplete && (
            <button
              type="button"
              disabled={busy}
              onClick={() => void applyStatusChange('Completed', false)}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#2E8B57]/15 hover:bg-[#2E8B57]/25 text-[#1E633D] dark:text-[#7BE0A8] border border-[#2E8B57]/40 text-[11px] font-bold transition cursor-pointer"
            >
              <CheckCircle2 className="w-3.5 h-3.5" />
              {t('sessionStatus.markSessionCompleted', 'Mark session completed')}
            </button>
          )
        )}

        {/* Status selector: Scheduled -> Completed / Cancelled / Missed */}
        <select
          aria-label={t('sessionStatus.statusSelectAria', 'Session completion status')}
          disabled={busy}
          value={
            isTeacherCompleted
              ? 'Completed'
              : session.status === 'Completed'
                ? undoTargetStatus
                : session.status
          }
          onChange={(e) => {
            const val = e.target.value as
              | 'Scheduled'
              | 'Completed'
              | 'Missed'
              | 'Cancelled'
              | 'Not marked';
            void applyStatusChange(val, false);
          }}
          className="px-2 py-1 rounded-lg border border-[#EFE5E3] dark:border-[#2E272B] bg-white dark:bg-[#1F1A1D] text-[11px] font-bold text-[#1B1B1F] dark:text-white cursor-pointer"
        >
          <option value="Scheduled">{t('sessionStatus.scheduled', 'Scheduled')}</option>
          {session.date < todayMmtIso && (
            <option value="Not marked">{t('sessionStatus.notMarked', 'Not marked')}</option>
          )}
          <option value="Completed">{t('sessionStatus.completed', 'Completed')}</option>
          <option value="Missed">{t('sessionStatus.missed', 'Missed')}</option>
          <option value="Cancelled">{t('sessionStatus.cancelled', 'Cancelled')}</option>
        </select>

        {/* History toggle button for Teacher / Owner */}
        {((session.statusHistory && session.statusHistory.length > 0) || isTeacherCompleted) && (
          <button
            type="button"
            onClick={() => setShowHistory((prev) => !prev)}
            className="inline-flex items-center gap-1 px-2 py-1 rounded-lg border border-[#EFE5E3] dark:border-[#2E272B] bg-[#FAF5F4] dark:bg-white/5 text-[11px] font-semibold text-[#6E6468] dark:text-neutral-300 hover:border-[#8A1F31]/40 cursor-pointer"
            title={t('sessionStatus.viewHistory', 'View status history')}
          >
            <History className="w-3 h-3" />
            {!compact && t('sessionStatus.history', 'History')}
          </button>
        )}
      </div>

      {/* Who marked it Completed & when (visible to Teacher & Owner only) */}
      {isTeacherCompleted && session.completedByName && (
        <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-[#1E633D] dark:text-[#7BE0A8] font-medium">
          <CheckCircle2 className="w-3 h-3 shrink-0" />
          <span>
            {t('sessionStatus.completedByLabel', 'Completed by')}{' '}
            <strong>{session.completedByName}</strong>
            {session.completedAt ? ` · ${formatMyanmarDateTime(session.completedAt)}` : ''}
            {session.completedEarlyConfirmed ? ' (Early confirmed)' : ''}
          </span>
        </div>
      )}

      {/* Future session early-completion confirmation prompt */}
      {confirmEarlyOpen && (
        <div className="rounded-xl border border-amber-300 dark:border-amber-700/70 bg-amber-50/95 dark:bg-amber-950/60 p-3 space-y-2 text-xs">
          <div className="flex items-start gap-2 text-amber-950 dark:text-amber-200 font-semibold">
            <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
            <div>
              {t(
                'sessionStatus.futureConfirmPrompt',
                'This session is scheduled on a future date ({{date}}). Are you sure you want to mark it Completed early? This action will be logged.',
                { date: session.date }
              )}
            </div>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={busy}
              onClick={() => void applyStatusChange('Completed', true)}
              className="px-3 py-1 rounded-lg bg-[#8A1F31] text-white text-[11px] font-bold cursor-pointer"
            >
              {t('sessionStatus.confirmEarlyBtn', 'Yes, mark Completed early & log')}
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => setConfirmEarlyOpen(false)}
              className="px-2.5 py-1 rounded-lg border border-amber-300 dark:border-amber-700 bg-white dark:bg-[#1F1A1D] text-[11px] font-semibold cursor-pointer"
            >
              {t('common.cancel', 'Cancel')}
            </button>
          </div>
        </div>
      )}

      {/* Error feedback if any */}
      {errorMsg && (
        <div className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-[#C4342D] dark:text-[#FF8FA3]">
          <XCircle className="w-3.5 h-3.5 shrink-0" />
          <span>{errorMsg}</span>
        </div>
      )}

      {/* Expandable status change history for Teacher / Owner */}
      {showHistory && (
        <div className="rounded-xl border border-[#EFE5E3] dark:border-[#2E272B] bg-[#FAF5F4] dark:bg-[#181417] p-2.5 space-y-1.5 text-[11px]">
          <div className="font-bold text-[#1B1B1F] dark:text-white flex items-center justify-between">
            <span className="inline-flex items-center gap-1">
              <Clock className="w-3 h-3 text-[#8A1F31]" />
              {t('sessionStatus.historyHeading', 'Session Status History (Staff Only)')}
            </span>
            <button
              type="button"
              onClick={() => setShowHistory(false)}
              className="text-[10px] underline text-[#6E6468] cursor-pointer"
            >
              {t('common.close', 'Close')}
            </button>
          </div>
          {session.statusHistory && session.statusHistory.length > 0 ? (
            <div className="space-y-1 max-h-36 overflow-y-auto">
              {[...session.statusHistory].reverse().map((entry, idx) => (
                <div
                  key={`${entry.changedAt}_${idx}`}
                  className="flex flex-wrap items-center justify-between gap-2 py-1 border-b border-[#EFE5E3]/70 dark:border-[#2E272B] last:border-none"
                >
                  <span>
                    <strong>{entry.fromStatus || 'Scheduled'}</strong> →{' '}
                    <strong className="text-[#8A1F31] dark:text-[#FF8FA3]">{entry.toStatus}</strong>{' '}
                    by {entry.changedByName || entry.changedBy} ({entry.changedByRole})
                    {entry.earlyConfirmed ? ' [Early confirmed]' : ''}
                  </span>
                  <span className="text-[10px] text-[#6E6468] dark:text-neutral-400 tabular-nums">
                    {formatMyanmarDateTime(entry.changedAt)}
                  </span>
                </div>
              ))}
            </div>
          ) : (
            <div className="text-[#6E6468] dark:text-neutral-400">
              {isTeacherCompleted
                ? `Completed by ${session.completedByName || session.completedBy} on ${formatMyanmarDateTime(session.completedAt || '')}`
                : 'No status changes recorded yet.'}
            </div>
          )}
        </div>
      )}
    </div>
  );
};
