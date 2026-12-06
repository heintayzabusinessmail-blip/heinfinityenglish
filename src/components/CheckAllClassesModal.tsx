import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Layers,
  Loader2,
  ShieldCheck,
  Sparkles,
  X,
} from 'lucide-react';
import { useTranslation } from 'react-i18next';
import {
  AttendanceRecord,
  ClassCohort,
  ClassLessonDoc,
  ClassSession,
  ContentLessonDoc,
  HomeworkAssignment,
  LessonItem,
  UserProfile,
  UserRole,
} from '../types/hq';
import {
  applyClassAuditFixes,
  applyUnconfirmedDoneCleanup,
  buildCheckAllClassesAuditReport,
  buildUnconfirmedDoneCleanupReport,
  ClassAuditReport,
  UnconfirmedDoneCleanupReport,
} from '../services/firestoreService';
import { ensureEmpowerStructureLoaded } from '../utils/levelTemplateEngine';

interface CheckAllClassesModalProps {
  open: boolean;
  onClose: () => void;
  classes: ClassCohort[];
  sessions: ClassSession[];
  attendance: AttendanceRecord[];
  homework: HomeworkAssignment[];
  lessonItems: LessonItem[];
  classLessons: ClassLessonDoc[];
  contentLessons?: ContentLessonDoc[];
  users: UserProfile[];
  actor: { uid: string; email: string; role: UserRole };
  initialClassId?: string;
  onToast?: (msg: string) => void;
}

export const CheckAllClassesModal: React.FC<CheckAllClassesModalProps> = ({
  open,
  onClose,
  classes,
  sessions,
  attendance,
  homework,
  lessonItems,
  classLessons,
  contentLessons,
  users,
  actor,
  initialClassId,
  onToast,
}) => {
  const { t } = useTranslation();
  const [structureReady, setStructureReady] = useState(false);
  const [expandedClassId, setExpandedClassId] = useState<string>('');
  const [showChangesOnly, setShowChangesOnly] = useState<boolean>(false);
  const [confirmingClassId, setConfirmingClassId] = useState<string | null>(null);
  const [applyingClassId, setApplyingClassId] = useState<string | null>(null);
  const [appliedSummaryByClass, setAppliedSummaryByClass] = useState<Record<string, string>>({});
  const [confirmingUnconfirmedDone, setConfirmingUnconfirmedDone] = useState(false);
  const [applyingUnconfirmedDone, setApplyingUnconfirmedDone] = useState(false);
  const [unconfirmedDoneAppliedMsg, setUnconfirmedDoneAppliedMsg] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    let mounted = true;
    ensureEmpowerStructureLoaded().then(() => {
      if (mounted) setStructureReady(true);
    });
    return () => {
      mounted = false;
    };
  }, [open]);

  const reports = useMemo<ClassAuditReport[]>(() => {
    if (!open) return [];
    void structureReady;
    return buildCheckAllClassesAuditReport({
      classes,
      sessions,
      attendance,
      lessonItems,
      classLessons,
      users,
      allLessons: contentLessons,
    });
  }, [
    open,
    structureReady,
    classes,
    sessions,
    attendance,
    lessonItems,
    classLessons,
    users,
    contentLessons,
  ]);

  const unconfirmedDoneReport = useMemo<UnconfirmedDoneCleanupReport>(() => {
    if (!open) {
      return {
        totalSessionsToReset: 0,
        totalFutureDoneSessions: 0,
        totalUnconfirmedCompletedSessions: 0,
        totalPastScheduledToUnmarked: 0,
        totalStudentsToClear: 0,
        totalStudentDoneKeysToClear: 0,
        classSummaries: [],
        studentsToClear: [],
        hasAnyChanges: false,
      };
    }
    return buildUnconfirmedDoneCleanupReport({
      classes,
      sessions,
      users,
    });
  }, [open, classes, sessions, users]);

  useEffect(() => {
    if (!open || reports.length === 0) return;
    if (initialClassId && reports.some((r) => r.classId === initialClassId)) {
      setExpandedClassId(initialClassId);
      return;
    }
    if (!expandedClassId || !reports.some((r) => r.classId === expandedClassId)) {
      const firstNeedingFix = reports.find((r) => r.needsAnyFix);
      setExpandedClassId(firstNeedingFix ? firstNeedingFix.classId : reports[0].classId);
    }
  }, [open, reports, initialClassId, expandedClassId]);

  if (!open) return null;

  const totalDuplicateSessions = reports.reduce(
    (sum, r) => sum + r.duplicateExtraSessionsCount,
    0
  );
  const totalOrderMismatches = reports.reduce((sum, r) => sum + r.orderMismatchCount, 0);
  const totalMissingLessons = reports.reduce((sum, r) => sum + r.missingLessonCount, 0);
  const totalWrongFutureDone = reports.reduce(
    (sum, r) => sum + r.wrongFutureDoneSessionCount + r.studentWrongDoneCleanups.length,
    0
  );
  const classesNeedingFixCount = reports.filter((r) => r.needsAnyFix).length;

  const handleApplyForClass = async (report: ClassAuditReport) => {
    const cohort = classes.find((c) => c.id === report.classId);
    if (!cohort) return;
    setApplyingClassId(report.classId);
    try {
      const res = await applyClassAuditFixes({
        report,
        cohort,
        sessions,
        attendance,
        homework,
        lessonItems,
        classLessons,
        users,
        actor,
      });
      const summary = `Merged ${res.mergedDuplicateSessions} duplicate session(s), updated ${res.updatedSessions} session(s) in Empower order, preserved ${res.repointedAttendance} attendance & ${res.repointedHomework} homework record(s), and cleaned ${res.cleanedStudentProfiles} student Done profile(s).`;
      setAppliedSummaryByClass((prev) => ({
        ...prev,
        [report.classId]: summary,
      }));
      setConfirmingClassId(null);
      if (onToast) {
        onToast(`${report.className}: ${summary}`);
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to apply class fixes';
      if (onToast) onToast(msg);
    } finally {
      setApplyingClassId(null);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-xs p-3 sm:p-6 overflow-y-auto">
      <div className="hq-card w-full max-w-6xl max-h-[92vh] flex flex-col overflow-hidden bg-white dark:bg-[#181517] border border-[#E8DFD5] dark:border-[#2E272A] shadow-2xl">
        {/* Header */}
        <div className="p-4 sm:p-6 border-b border-[#E8DFD5] dark:border-[#2E272A] flex items-start justify-between gap-4 bg-[#FFFDF9] dark:bg-[#1E191B]">
          <div className="space-y-1">
            <div className="inline-flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-[#8A1F31] dark:text-[#E0596F]">
              <ShieldCheck className="w-4 h-4" />
              <span>{t('classAudit.badge', 'All Classes Session & Order Audit')}</span>
            </div>
            <h2 className="text-lg sm:text-xl font-bold text-[#1F1A1C] dark:text-white">
              {t('classAudit.title', 'Check All Classes: Duplicates, Empower Order & Done Status')}
            </h2>
            <p className="text-xs text-[#6E6468] dark:text-[#A89CA0] max-w-3xl">
              {t(
                'classAudit.subtitle',
                'Scans every class for duplicate sessions (same date + time or same date + lesson code), Empower 1A→1B→1C→1D order mismatches, missing lessons, and wrong future "Done" flags. Preview each class and confirm before applying.'
              )}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="hq-btn-ghost p-2 rounded-lg text-[#6E6468] hover:text-[#1F1A1C] dark:text-[#A89CA0] dark:hover:text-white"
            aria-label="Close"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Top Summary Strip */}
        <div className="px-4 sm:px-6 py-3 bg-[#FFF8F3] dark:bg-[#221C1E] border-b border-[#E8DFD5] dark:border-[#2E272A] flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <span className="font-bold text-[#1F1A1C] dark:text-white">
              {reports.length} {t('classAudit.classesScanned', 'classes scanned')}:
            </span>
            <span
              className={`px-2.5 py-1 rounded-md font-bold ${
                totalDuplicateSessions > 0
                  ? 'bg-amber-100 text-amber-900 dark:bg-amber-950/60 dark:text-amber-300'
                  : 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-300'
              }`}
            >
              {totalDuplicateSessions} {t('classAudit.duplicateSessions', 'duplicate sessions')}
            </span>
            <span
              className={`px-2.5 py-1 rounded-md font-bold ${
                totalOrderMismatches > 0
                  ? 'bg-amber-100 text-amber-900 dark:bg-amber-950/60 dark:text-amber-300'
                  : 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-300'
              }`}
            >
              {totalOrderMismatches} {t('classAudit.orderMismatches', 'order mismatches')}
            </span>
            <span
              className={`px-2.5 py-1 rounded-md font-bold ${
                totalMissingLessons > 0
                  ? 'bg-amber-100 text-amber-900 dark:bg-amber-950/60 dark:text-amber-300'
                  : 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-300'
              }`}
            >
              {totalMissingLessons} {t('classAudit.missingLessons', 'sessions with no lesson')}
            </span>
            <span
              className={`px-2.5 py-1 rounded-md font-bold ${
                totalWrongFutureDone > 0
                  ? 'bg-rose-100 text-rose-900 dark:bg-rose-950/60 dark:text-rose-300'
                  : 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-300'
              }`}
            >
              {totalWrongFutureDone} {t('classAudit.wrongFutureDone', 'wrong future Done flags')}
            </span>
          </div>

          <label className="inline-flex items-center gap-2 text-xs font-semibold text-[#1F1A1C] dark:text-neutral-200 cursor-pointer select-none">
            <input
              type="checkbox"
              checked={showChangesOnly}
              onChange={(e) => setShowChangesOnly(e.target.checked)}
              className="rounded border-[#D4C5B9] text-[#8A1F31] focus:ring-[#8A1F31]"
            />
            <span>{t('classAudit.showChangesOnly', 'Show only changed / merged rows in preview')}</span>
          </label>
        </div>

        {/* Body: List of Classes */}
        <div className="p-4 sm:p-6 overflow-y-auto space-y-4 flex-1">
          {classesNeedingFixCount === 0 && (
            <div className="p-4 rounded-xl bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-800/50 flex items-center gap-3 text-emerald-900 dark:text-emerald-200 text-sm">
              <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0" />
              <div>
                <p className="font-bold">
                  {t(
                    'classAudit.allCleanTitle',
                    'Every class is in clean Empower order with zero duplicate sessions and zero future Done flags.'
                  )}
                </p>
                <p className="text-xs opacity-80">
                  {t(
                    'classAudit.allCleanDesc',
                    'You can still expand any class below to inspect its session plan and lesson mapping.'
                  )}
                </p>
              </div>
            </div>
          )}

          {/* Unconfirmed Done & Student Self-Marked Progress Cleanup Card */}
          {unconfirmedDoneReport.hasAnyChanges && (
            <div className="p-4 rounded-xl border border-rose-300 dark:border-rose-800/60 bg-rose-50/75 dark:bg-rose-950/30 space-y-3 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="space-y-0.5">
                  <div className="font-bold text-sm text-rose-950 dark:text-rose-200 flex items-center gap-1.5">
                    <AlertTriangle className="w-4 h-4 text-[#8A1F31]" />
                    <span>
                      {t(
                        'classAudit.unconfirmedDoneCleanupTitle',
                        'Unconfirmed "Done" Sessions & Student Self-Marked Progress'
                      )}{' '}
                      ({unconfirmedDoneReport.totalSessionsToReset} session(s) ·{' '}
                      {unconfirmedDoneReport.totalStudentsToClear} student profile(s))
                    </span>
                  </div>
                  <p className="text-[#5C5256] dark:text-[#D5CBD0]">
                    {t(
                      'classAudit.unconfirmedDoneCleanupDesc',
                      'Only a teacher or the owner may mark a session Completed (with completedBy). Resets unconfirmed or future Done sessions back to Scheduled / Not marked and clears student completedLessonIds while keeping all attendance, practice attempts, homework, and scores untouched.'
                    )}
                  </p>
                </div>

                {!confirmingUnconfirmedDone ? (
                  <button
                    type="button"
                    onClick={() => setConfirmingUnconfirmedDone(true)}
                    className="hq-btn-primary text-xs px-3.5 min-h-[36px]"
                  >
                    <Sparkles className="w-3.5 h-3.5" />
                    <span>
                      {t('classAudit.resetUnconfirmedDoneBtn', 'Reset unconfirmed Done flags')}
                    </span>
                  </button>
                ) : (
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      disabled={applyingUnconfirmedDone}
                      onClick={() => setConfirmingUnconfirmedDone(false)}
                      className="hq-btn-secondary text-xs px-3 min-h-[34px]"
                    >
                      {t('common.cancel', 'Cancel')}
                    </button>
                    <button
                      type="button"
                      disabled={applyingUnconfirmedDone}
                      onClick={async () => {
                        setApplyingUnconfirmedDone(true);
                        try {
                          const res = await applyUnconfirmedDoneCleanup({
                            report: unconfirmedDoneReport,
                            sessions,
                            actor,
                          });
                          const msg = `Reset ${res.resetSessionsCount} unconfirmed session(s) to Scheduled / Not marked and cleared ${res.clearedStudentProfilesCount} student Done profile(s). All attendance, practice attempts, homework, and scores were kept untouched.`;
                          setUnconfirmedDoneAppliedMsg(msg);
                          setConfirmingUnconfirmedDone(false);
                          onToast?.(msg);
                        } finally {
                          setApplyingUnconfirmedDone(false);
                        }
                      }}
                      className="hq-btn-primary text-xs px-3.5 min-h-[34px]"
                    >
                      {applyingUnconfirmedDone ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <CheckCircle2 className="w-3.5 h-3.5" />
                      )}
                      <span>{t('schedule.confirmApplyYes', 'Yes, apply now')}</span>
                    </button>
                  </div>
                )}
              </div>

              {unconfirmedDoneAppliedMsg && (
                <div className="p-2.5 rounded-lg bg-emerald-100 dark:bg-emerald-950/60 text-emerald-900 dark:text-emerald-200 font-semibold flex items-center gap-1.5">
                  <CheckCircle2 className="w-4 h-4 shrink-0" />
                  <span>{unconfirmedDoneAppliedMsg}</span>
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
                {unconfirmedDoneReport.classSummaries.map((clsRow) => (
                  <div
                    key={clsRow.classId}
                    className="p-2.5 rounded-lg bg-white dark:bg-[#181517] border border-rose-200/80 dark:border-rose-900/50 space-y-0.5"
                  >
                    <div className="font-bold text-[#1F1A1C] dark:text-white">
                      {clsRow.className} (Level {clsRow.levelId})
                    </div>
                    <div className="text-[11px] text-[#5C5256] dark:text-[#D5CBD0]">
                      {clsRow.teacherConfirmedCompletedCount} teacher-confirmed Completed ·{' '}
                      {clsRow.unconfirmedSessionsCount} unconfirmed Done ·{' '}
                      {clsRow.futureDoneSessionsCount} future Done ·{' '}
                      {clsRow.pastUnmarkedScheduledCount} past Scheduled → Not marked ·{' '}
                      {clsRow.studentsWithSelfMarkedDoneCount} student(s) with Done key(s)
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {reports.map((report) => {
            const isExpanded = expandedClassId === report.classId;
            const isConfirming = confirmingClassId === report.classId;
            const isApplying = applyingClassId === report.classId;
            const appliedMsg = appliedSummaryByClass[report.classId];

            const visibleRows = showChangesOnly
              ? report.previewRows.filter(
                  (r) =>
                    r.isDuplicateMerge ||
                    r.isOrderMismatch ||
                    r.wasMissingLesson ||
                    r.hadWrongFutureDone
                )
              : report.previewRows;

            return (
              <div
                key={report.classId}
                className={`rounded-xl border transition-all overflow-hidden ${
                  report.needsAnyFix
                    ? 'border-[#8A1F31]/40 bg-[#FFFDF9] dark:bg-[#1E191B]'
                    : 'border-[#E8DFD5] dark:border-[#2E272A] bg-white dark:bg-[#181517]'
                }`}
              >
                {/* Class Accordion Header */}
                <div className="p-4 flex flex-wrap items-center justify-between gap-3">
                  <button
                    type="button"
                    onClick={() =>
                      setExpandedClassId(isExpanded ? '' : report.classId)
                    }
                    className="flex items-center gap-3 text-left flex-1 min-w-[240px]"
                  >
                    <div className="p-2 rounded-lg bg-[#FFF2EC] dark:bg-white/10 text-[#8A1F31] dark:text-[#E0596F]">
                      <Layers className="w-4 h-4" />
                    </div>
                    <div>
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="font-bold text-base text-[#1F1A1C] dark:text-white">
                          {report.className}
                        </span>
                        <span className="px-2 py-0.5 rounded-md text-[11px] font-bold bg-[#8A1F31] text-white">
                          Level {report.levelId}
                        </span>
                        <span className="px-2 py-0.5 rounded-md text-[11px] font-semibold bg-[#F4ECE4] dark:bg-white/10 text-[#5C5256] dark:text-neutral-300">
                          {report.rawSessionCount !== report.cleanSessionCount
                            ? `${report.rawSessionCount} → ${report.cleanSessionCount} sessions`
                            : `${report.cleanSessionCount} sessions`}
                        </span>
                      </div>

                      <div className="flex flex-wrap items-center gap-2 mt-1.5 text-xs">
                        {report.duplicateExtraSessionsCount > 0 && (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-amber-100 text-amber-900 dark:bg-amber-950/60 dark:text-amber-300 font-semibold">
                            <AlertTriangle className="w-3 h-3" />
                            {report.duplicateExtraSessionsCount} duplicate session(s) to merge
                          </span>
                        )}
                        {report.orderMismatchCount > 0 && (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-amber-100 text-amber-900 dark:bg-amber-950/60 dark:text-amber-300 font-semibold">
                            <Sparkles className="w-3 h-3" />
                            {report.orderMismatchCount} Empower order / title fix(es)
                          </span>
                        )}
                        {report.missingLessonCount > 0 && (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-amber-100 text-amber-900 dark:bg-amber-950/60 dark:text-amber-300 font-semibold">
                            {report.missingLessonCount} missing lesson code(s)
                          </span>
                        )}
                        {(report.wrongFutureDoneSessionCount > 0 ||
                          report.studentWrongDoneCleanups.length > 0) && (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-rose-100 text-rose-900 dark:bg-rose-950/60 dark:text-rose-300 font-semibold">
                            {report.wrongFutureDoneSessionCount} future Done session(s) ·{' '}
                            {report.studentWrongDoneCleanups.length} student profile(s) to clean
                          </span>
                        )}
                        {!report.needsAnyFix && (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-emerald-100 text-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-300 font-semibold">
                            <CheckCircle2 className="w-3 h-3" />
                            All sessions clean & in Empower order
                          </span>
                        )}
                      </div>
                    </div>
                  </button>

                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() =>
                        setExpandedClassId(isExpanded ? '' : report.classId)
                      }
                      className="hq-btn-secondary text-xs px-3 min-h-[38px]"
                    >
                      <span>{isExpanded ? 'Hide preview' : 'Preview changes'}</span>
                      {isExpanded ? (
                        <ChevronUp className="w-4 h-4" />
                      ) : (
                        <ChevronDown className="w-4 h-4" />
                      )}
                    </button>

                    {report.needsAnyFix && !isConfirming && (
                      <button
                        type="button"
                        disabled={Boolean(applyingClassId)}
                        onClick={() => {
                          setExpandedClassId(report.classId);
                          setConfirmingClassId(report.classId);
                        }}
                        className="hq-btn-primary text-xs px-3.5 min-h-[38px]"
                      >
                        <Sparkles className="w-3.5 h-3.5" />
                        <span>Apply fixes for {report.className}</span>
                      </button>
                    )}
                  </div>
                </div>

                {/* Inline confirmation banner before applying */}
                {isConfirming && (
                  <div className="px-4 py-3 bg-[#FFF2EC] dark:bg-[#2A1D21] border-t border-b border-[#8A1F31]/30 flex flex-wrap items-center justify-between gap-3">
                    <div className="text-xs text-[#1F1A1C] dark:text-white space-y-0.5 max-w-3xl">
                      <p className="font-bold text-[#8A1F31] dark:text-[#E0596F]">
                        Confirm applying fixes to {report.className} ({report.levelId})?
                      </p>
                      <p className="text-[#5C5256] dark:text-neutral-300">
                        This will keep the session with attendance, teacher notes, custom materials, or Zoom link when merging duplicates, set lessons to canonical Empower order (1A, 1B, 1C, 1D…), and remove wrong future &ldquo;Done&rdquo; flags. Attendance, homework, and quiz results are never deleted.
                      </p>
                    </div>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        disabled={isApplying}
                        onClick={() => setConfirmingClassId(null)}
                        className="hq-btn-secondary text-xs px-3 min-h-[36px]"
                      >
                        Cancel
                      </button>
                      <button
                        type="button"
                        disabled={isApplying}
                        onClick={() => handleApplyForClass(report)}
                        className="hq-btn-primary text-xs px-4 min-h-[36px]"
                      >
                        {isApplying ? (
                          <>
                            <Loader2 className="w-3.5 h-3.5 animate-spin" />
                            <span>Applying…</span>
                          </>
                        ) : (
                          <>
                            <CheckCircle2 className="w-3.5 h-3.5" />
                            <span>Confirm & Apply now</span>
                          </>
                        )}
                      </button>
                    </div>
                  </div>
                )}

                {appliedMsg && (
                  <div className="px-4 py-2.5 bg-emerald-50 dark:bg-emerald-950/40 border-t border-emerald-200 dark:border-emerald-800/50 text-xs font-semibold text-emerald-900 dark:text-emerald-200 flex items-center gap-2">
                    <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                    <span>{appliedMsg}</span>
                  </div>
                )}

                {/* Expanded Preview Section */}
                {isExpanded && (
                  <div className="p-4 border-t border-[#E8DFD5] dark:border-[#2E272A] space-y-4 bg-white dark:bg-[#161315]">
                    {/* Duplicate groups detail */}
                    {report.duplicateGroups.length > 0 && (
                      <div className="p-3 rounded-lg bg-amber-50/80 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800/50 space-y-2">
                        <p className="text-xs font-bold text-amber-950 dark:text-amber-200">
                          Duplicate Session Merge Plan ({report.duplicateGroups.length} group(s)):
                        </p>
                        <div className="space-y-1.5">
                          {report.duplicateGroups.map((grp) => (
                            <div
                              key={grp.keptSession.id}
                              className="text-xs text-amber-900 dark:text-amber-200/90 flex flex-wrap items-center gap-2 bg-white/80 dark:bg-black/20 px-2.5 py-1.5 rounded border border-amber-200/60 dark:border-amber-800/40"
                            >
                              <span className="font-mono font-bold">
                                {grp.date} ({grp.startTimeMmt})
                              </span>
                              <span>·</span>
                              <span>
                                Keeping <code className="font-mono font-bold">{grp.keptSession.id}</code> ({grp.reasonKept})
                              </span>
                              <span>·</span>
                              <span>
                                Merging & removing duplicate ID(s):{' '}
                                <code className="font-mono">
                                  {grp.mergedSessions.map((m) => m.id).join(', ')}
                                </code>
                              </span>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}

                    {/* Student wrong Done cleanup detail */}
                    {report.studentWrongDoneCleanups.length > 0 && (
                      <div className="p-3 rounded-lg bg-rose-50/80 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-800/50 space-y-1.5">
                        <p className="text-xs font-bold text-rose-950 dark:text-rose-200">
                          Per-Student &ldquo;Done&rdquo; Status Cleanup (removing future-date or bare lesson-code flags):
                        </p>
                        {report.studentWrongDoneCleanups.map((stu) => (
                          <div
                            key={stu.studentId}
                            className="text-xs text-rose-900 dark:text-rose-200/90 flex flex-wrap items-center gap-2"
                          >
                            <span className="font-bold">{stu.studentName}:</span>
                            <span>
                              Removing wrong/bare key(s):{' '}
                              <code className="font-mono bg-white/80 dark:bg-black/30 px-1.5 py-0.5 rounded">
                                {stu.removedFutureOrBareKeys.join(', ')}
                              </code>
                            </span>
                            {stu.addedSessionKeys.length > 0 && (
                              <span>
                                → Preserving attended past session key(s):{' '}
                                <code className="font-mono bg-emerald-100 dark:bg-emerald-950 px-1.5 py-0.5 rounded text-emerald-900 dark:text-emerald-200">
                                  {stu.addedSessionKeys.join(', ')}
                                </code>
                              </span>
                            )}
                          </div>
                        ))}
                      </div>
                    )}

                    {/* Preview Table */}
                    <div className="overflow-x-auto rounded-lg border border-[#E8DFD5] dark:border-[#2E272A]">
                      <table className="w-full text-left border-collapse text-xs">
                        <thead>
                          <tr className="bg-[#FAF4EE] dark:bg-[#221C1E] text-[#5C5256] dark:text-neutral-300 border-b border-[#E8DFD5] dark:border-[#2E272A]">
                            <th className="py-2.5 px-3 font-bold">#</th>
                            <th className="py-2.5 px-3 font-bold">Date & MMT</th>
                            <th className="py-2.5 px-3 font-bold">Before (Lesson & Status)</th>
                            <th className="py-2.5 px-3 font-bold">After (Empower Order & Clean Title)</th>
                            <th className="py-2.5 px-3 font-bold">Preserved Data</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-[#E8DFD5]/60 dark:divide-[#2E272A]">
                          {visibleRows.length === 0 ? (
                            <tr>
                              <td
                                colSpan={5}
                                className="py-6 text-center text-[#6E6468] dark:text-neutral-400"
                              >
                                No changed rows for this filter. Uncheck &ldquo;Show only changed / merged rows&rdquo; to see all {report.previewRows.length} sessions.
                              </td>
                            </tr>
                          ) : (
                            visibleRows.map((row) => {
                              const anyRowChange =
                                row.isDuplicateMerge ||
                                row.isOrderMismatch ||
                                row.wasMissingLesson ||
                                row.hadWrongFutureDone;
                              return (
                                <tr
                                  key={row.keptSessionId}
                                  className={
                                    anyRowChange
                                      ? 'bg-[#FFF9F5] dark:bg-[#261D20]/60'
                                      : 'bg-white dark:bg-[#181517]'
                                  }
                                >
                                  <td className="py-2.5 px-3 font-bold tabular-nums whitespace-nowrap">
                                    Session #{row.sessionNumber}
                                  </td>
                                  <td className="py-2.5 px-3 font-mono whitespace-nowrap">
                                    <div>{row.date}</div>
                                    <div className="text-[11px] text-[#6E6468] dark:text-neutral-400">
                                      {row.startTimeMmt} MMT
                                    </div>
                                  </td>
                                  <td className="py-2.5 px-3">
                                    <div className="flex flex-wrap items-center gap-1.5">
                                      <span className="px-1.5 py-0.5 rounded bg-neutral-100 dark:bg-white/10 font-mono text-[11px]">
                                        {row.beforeLessonCode}
                                      </span>
                                      <span className="text-[#5C5256] dark:text-neutral-300">
                                        {row.beforeLessonTitle}
                                      </span>
                                    </div>
                                    <div className="flex flex-wrap items-center gap-1.5 mt-1">
                                      {row.isDuplicateMerge && (
                                        <span className="px-1.5 py-0.5 rounded bg-amber-100 text-amber-900 dark:bg-amber-950/70 dark:text-amber-300 font-semibold text-[10px]">
                                          +{row.mergedSessionIds.length} duplicate merged
                                        </span>
                                      )}
                                      {row.hadWrongFutureDone && (
                                        <span className="px-1.5 py-0.5 rounded bg-rose-100 text-rose-900 dark:bg-rose-950/70 dark:text-rose-300 font-semibold text-[10px]">
                                          {row.beforeStatus}
                                        </span>
                                      )}
                                    </div>
                                  </td>
                                  <td className="py-2.5 px-3">
                                    <div className="flex flex-wrap items-center gap-1.5">
                                      <ArrowRight className="w-3.5 h-3.5 text-[#8A1F31] shrink-0" />
                                      <span className="px-1.5 py-0.5 rounded bg-[#FFF2EC] dark:bg-white/10 text-[#8A1F31] dark:text-[#E0596F] font-mono font-bold text-[11px]">
                                        {row.afterLessonCode}
                                      </span>
                                      <span className="font-semibold text-[#1F1A1C] dark:text-white">
                                        {row.afterLessonTitle}
                                      </span>
                                    </div>
                                    <div className="text-[11px] text-[#6E6468] dark:text-neutral-400 mt-0.5">
                                      Unit {row.afterUnitNumber} · {row.afterUnitTitle} · Status:{' '}
                                      <span className="font-semibold">{row.afterStatus}</span>
                                    </div>
                                  </td>
                                  <td className="py-2.5 px-3">
                                    {row.preservedDetails.length > 0 ? (
                                      <div className="flex flex-wrap gap-1">
                                        {row.preservedDetails.map((d) => (
                                          <span
                                            key={d}
                                            className="px-1.5 py-0.5 rounded bg-emerald-50 dark:bg-emerald-950/50 text-emerald-800 dark:text-emerald-300 text-[10px] font-semibold"
                                          >
                                            {d}
                                          </span>
                                        ))}
                                      </div>
                                    ) : (
                                      <span className="text-[#A89CA0]">—</span>
                                    )}
                                  </td>
                                </tr>
                              );
                            })
                          )}
                        </tbody>
                      </table>
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>

        {/* Footer */}
        <div className="p-4 border-t border-[#E8DFD5] dark:border-[#2E272A] bg-[#FFFDF9] dark:bg-[#1E191B] flex items-center justify-between">
          <p className="text-xs text-[#6E6468] dark:text-[#A89CA0]">
            Deterministic session IDs (<code className="font-mono">classId_sess_YYYYMMDD_HHmm</code>) prevent duplicate sessions from being created again.
          </p>
          <button
            type="button"
            onClick={onClose}
            className="hq-btn-secondary text-xs px-4 min-h-[38px]"
          >
            Close
          </button>
        </div>
      </div>
    </div>
  );
};
