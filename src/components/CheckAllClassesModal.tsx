import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Calendar,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Layers,
  Loader2,
  ShieldCheck,
  Sparkles,
  Unlock,
  X,
} from 'lucide-react';
import { useTranslation } from 'react-i18next';
import {
  AttendanceRecord,
  ClassCohort,
  ClassLessonDoc,
  ClassSession,
  ContentLessonDoc,
  ErrorLogEntry,
  HomeworkAssignment,
  LessonItem,
  Quiz,
  UserProfile,
  UserRole,
} from '../types/hq';
import {
  applyClassAuditFixes,
  applyMissingArrayFieldsRepair,
  applyPracticeOpenNowMigration,
  applyUnconfirmedDoneCleanup,
  buildCheckAllClassesAuditReport,
  buildPracticeOpenNowMigrationReport,
  buildUnconfirmedDoneCleanupReport,
  ClassAuditReport,
  fetchMissingArrayFieldsAuditFromFirestore,
  fetchRecentErrorLogs,
  MissingArrayFieldsAuditReport,
  PracticeOpenNowMigrationReport,
  UnconfirmedDoneCleanupReport,
} from '../services/firestoreService';
import { ensureEmpowerStructureLoaded } from '../utils/levelTemplateEngine';
import { formatFullCanonicalLevelLabel } from '../utils/sessionLessonResolver';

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
  quizzes?: Quiz[];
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
  quizzes = [],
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

  const [showPracticeMigrationDetails, setShowPracticeMigrationDetails] = useState(false);
  const [keepOwnerHiddenSets, setKeepOwnerHiddenSets] = useState(true);
  const [confirmingPracticeMigration, setConfirmingPracticeMigration] = useState(false);
  const [applyingPracticeMigration, setApplyingPracticeMigration] = useState(false);
  const [practiceMigrationAppliedMsg, setPracticeMigrationAppliedMsg] = useState<string | null>(
    null
  );

  const [missingArrayReport, setMissingArrayReport] = useState<MissingArrayFieldsAuditReport | null>(
    null
  );
  const [showMissingArrayDetails, setShowMissingArrayDetails] = useState(false);
  const [confirmingMissingArrayRepair, setConfirmingMissingArrayRepair] = useState(false);
  const [applyingMissingArrayRepair, setApplyingMissingArrayRepair] = useState(false);
  const [missingArrayAppliedMsg, setMissingArrayAppliedMsg] = useState<string | null>(null);

  const [recentErrorLogs, setRecentErrorLogs] = useState<ErrorLogEntry[]>([]);
  const [showErrorLogsPanel, setShowErrorLogsPanel] = useState(false);

  useEffect(() => {
    if (!open) return;
    let mounted = true;
    ensureEmpowerStructureLoaded().then(() => {
      if (mounted) setStructureReady(true);
    });
    fetchMissingArrayFieldsAuditFromFirestore().then((rep) => {
      if (mounted) setMissingArrayReport(rep);
    });
    fetchRecentErrorLogs(25).then((logs) => {
      if (mounted) setRecentErrorLogs(logs);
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

  const practiceMigrationReport = useMemo<PracticeOpenNowMigrationReport>(() => {
    if (!open) {
      return {
        totalQuizzesToOpen: 0,
        totalClassesToOpen: 0,
        totalSessionsToOpen: 0,
        totalLessonItemsToOpen: 0,
        totalWrongDec31Dates: 0,
        ownerDeliberateHiddenQuizzes: [],
        quizRows: [],
        levelSummaries: [],
        classSummaries: [],
        sessionIdsToOpen: [],
        lessonItemIdsToOpen: [],
        hasAnyChanges: false,
      };
    }
    return buildPracticeOpenNowMigrationReport({
      quizzes,
      classes,
      sessions,
      lessonItems,
    });
  }, [open, quizzes, classes, sessions, lessonItems]);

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

  const totalPreStartSessions = reports.reduce(
    (sum, r) => sum + r.preStartSessionsToArchive.length,
    0
  );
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
      const summary = `Archived ${res.archivedPreStartSessions} pre-start unheld session(s), merged ${res.mergedDuplicateSessions} duplicate session(s), updated ${res.updatedSessions} session(s) in Empower order (starting from Unit 1 · 1A on ${report.effectiveStartDate || cohort.startDate}), preserved ${res.repointedAttendance} attendance & ${res.repointedHomework} homework record(s), and cleaned ${res.cleanedStudentProfiles} student Done profile(s).`;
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
              {t(
                'classAudit.title',
                'Check All Classes: Start Date, Empower Order, Duplicates & Open Practice'
              )}
            </h2>
            <p className="text-xs text-[#6E6468] dark:text-[#A89CA0] max-w-3xl">
              {t(
                'classAudit.subtitle',
                'Scans every class for pre-start unheld sessions before the real Start Date, duplicate sessions, Empower 1A→1B→1C→1D order mismatches (progressing only by taught lessons), wrong future Done flags, and scheduled/locked practice sets. Preview each change and confirm before applying.'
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
                totalPreStartSessions > 0
                  ? 'bg-amber-100 text-amber-900 dark:bg-amber-950/60 dark:text-amber-300'
                  : 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-300'
              }`}
            >
              {totalPreStartSessions}{' '}
              {t('classAudit.preStartSessions', 'pre-start unheld sessions')}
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

        {/* Body: List of Classes & Migrations */}
        <div className="p-4 sm:p-6 overflow-y-auto space-y-4 flex-1">
          {/* Practice Open-Now Migration Card (Preview First, Apply After Confirmation) */}
          {(practiceMigrationReport.hasAnyChanges || practiceMigrationAppliedMsg) && (
            <div className="p-4 rounded-xl border border-[#8A1F31]/40 bg-[#FFF8F5] dark:bg-[#221A1D] space-y-3 text-xs">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="space-y-1 max-w-3xl">
                  <div className="font-bold text-sm text-[#8A1F31] dark:text-[#FF8FA3] flex items-center gap-1.5">
                    <Unlock className="w-4 h-4" />
                    <span>
                      {t(
                        'practice.openNowMigrationTitle',
                        'Practice Release Migration: Open All Practice Sets Now (No Pending / Locked Sets)'
                      )}
                    </span>
                  </div>
                  <p className="text-[#5C5256] dark:text-[#D5CBD0]">
                    {t(
                      'practice.openNowMigrationDesc',
                      'Lists all practice sets, sessions, and class overrides that still have practiceReleaseMode = follow_schedule / follow_session_date or future release dates (including wrong 31 Dec dates), and sets them all to open_now. Student attempts, scores, and results are never touched.'
                    )}
                  </p>
                  <div className="flex flex-wrap items-center gap-2 pt-1">
                    <span className="px-2 py-0.5 rounded bg-white dark:bg-black/30 border border-[#E8DFD5] dark:border-white/10 font-bold">
                      {practiceMigrationReport.totalQuizzesToOpen} practice set(s) to set open_now
                    </span>
                    <span className="px-2 py-0.5 rounded bg-white dark:bg-black/30 border border-[#E8DFD5] dark:border-white/10 font-bold">
                      {practiceMigrationReport.totalClassesToOpen} class default(s) to set open_now
                    </span>
                    <span className="px-2 py-0.5 rounded bg-white dark:bg-black/30 border border-[#E8DFD5] dark:border-white/10 font-bold">
                      {practiceMigrationReport.totalSessionsToOpen} session(s) to set open_now
                    </span>
                    <span className="px-2 py-0.5 rounded bg-white dark:bg-black/30 border border-[#E8DFD5] dark:border-white/10 font-bold">
                      {practiceMigrationReport.totalLessonItemsToOpen} future release date(s) to clear
                    </span>
                    {practiceMigrationReport.totalWrongDec31Dates > 0 && (
                      <span className="px-2 py-0.5 rounded bg-amber-100 text-amber-900 dark:bg-amber-950/60 dark:text-amber-300 font-bold">
                        {practiceMigrationReport.totalWrongDec31Dates} wrong 31 Dec date(s) found
                      </span>
                    )}
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setShowPracticeMigrationDetails((prev) => !prev)}
                    className="hq-btn-secondary text-xs px-3 min-h-[36px]"
                  >
                    <span>
                      {showPracticeMigrationDetails ? 'Hide preview counts' : 'Preview counts by class & level'}
                    </span>
                    {showPracticeMigrationDetails ? (
                      <ChevronUp className="w-3.5 h-3.5" />
                    ) : (
                      <ChevronDown className="w-3.5 h-3.5" />
                    )}
                  </button>

                  {practiceMigrationReport.hasAnyChanges && !confirmingPracticeMigration && (
                    <button
                      type="button"
                      onClick={() => {
                        setShowPracticeMigrationDetails(true);
                        setConfirmingPracticeMigration(true);
                      }}
                      className="hq-btn-primary text-xs px-3.5 min-h-[36px]"
                    >
                      <Unlock className="w-3.5 h-3.5" />
                      <span>
                        {t('practice.setAllOpenNowBtn', 'Set all practice sets to Open Now')}
                      </span>
                    </button>
                  )}

                  {confirmingPracticeMigration && (
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        disabled={applyingPracticeMigration}
                        onClick={() => setConfirmingPracticeMigration(false)}
                        className="hq-btn-secondary text-xs px-3 min-h-[34px]"
                      >
                        {t('common.cancel', 'Cancel')}
                      </button>
                      <button
                        type="button"
                        disabled={applyingPracticeMigration}
                        onClick={async () => {
                          setApplyingPracticeMigration(true);
                          try {
                            const res = await applyPracticeOpenNowMigration({
                              report: practiceMigrationReport,
                              quizzes,
                              classes,
                              keepOwnerHidden: keepOwnerHiddenSets,
                              actor,
                            });
                            const msg = `Migrated ${res.migratedQuizzesCount} practice set(s), ${res.migratedClassesCount} class default(s), ${res.migratedSessionsCount} session(s), and cleared ${res.migratedLessonItemsCount} future release date(s) to open_now. All student attempts and scores were kept untouched.`;
                            setPracticeMigrationAppliedMsg(msg);
                            setConfirmingPracticeMigration(false);
                            onToast?.(msg);
                          } catch (err) {
                            onToast?.(
                              err instanceof Error
                                ? err.message
                                : 'Failed to apply practice open_now migration'
                            );
                          } finally {
                            setApplyingPracticeMigration(false);
                          }
                        }}
                        className="hq-btn-primary text-xs px-3.5 min-h-[34px]"
                      >
                        {applyingPracticeMigration ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : (
                          <CheckCircle2 className="w-3.5 h-3.5" />
                        )}
                        <span>{t('practice.confirmOpenNowYes', 'Confirm & Open All Now')}</span>
                      </button>
                    </div>
                  )}
                </div>
              </div>

              {practiceMigrationAppliedMsg && (
                <div className="p-2.5 rounded-lg bg-emerald-100 dark:bg-emerald-950/60 text-emerald-900 dark:text-emerald-200 font-semibold flex items-center gap-1.5">
                  <CheckCircle2 className="w-4 h-4 shrink-0" />
                  <span>{practiceMigrationAppliedMsg}</span>
                </div>
              )}

              {showPracticeMigrationDetails && (
                <div className="space-y-3 pt-2 border-t border-[#E8DFD5] dark:border-white/10">
                  {/* Counts per Class */}
                  <div className="space-y-1.5">
                    <div className="font-bold text-[#1F1A1C] dark:text-white">
                      Counts per Class ({practiceMigrationReport.classSummaries.length} active class(es)):
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
                      {practiceMigrationReport.classSummaries.map((cs) => (
                        <div
                          key={cs.classId}
                          className="p-2.5 rounded-lg bg-white dark:bg-[#181517] border border-[#E8DFD5] dark:border-[#2E272A] space-y-1"
                        >
                          <div className="font-bold text-[#1F1A1C] dark:text-white flex items-center justify-between gap-2">
                            <span>{cs.className}</span>
                            <span className="px-1.5 py-0.5 rounded bg-[#FFF2EC] dark:bg-white/10 text-[#8A1F31] dark:text-[#FF8FA3] text-[10px]">
                              {cs.levelLabel}
                            </span>
                          </div>
                          <div className="text-[11px] text-[#5C5256] dark:text-[#D5CBD0]">
                            Default mode: <code className="font-mono font-bold">{cs.beforeDefaultReleaseMode}</code> →{' '}
                            <code className="font-mono font-bold text-emerald-700 dark:text-emerald-400">open_now</code>
                          </div>
                          <div className="text-[11px] text-[#5C5256] dark:text-[#D5CBD0]">
                            {cs.scheduledSessionsCount} scheduled session mode(s) ·{' '}
                            {cs.futureLessonItemsCount} future release item(s)
                            {cs.wrongDec31DatesCount > 0
                              ? ` · ${cs.wrongDec31DatesCount} wrong 31 Dec date(s)`
                              : ''}
                          </div>
                          {cs.sampleLessonCodes.length > 0 && (
                            <div className="text-[10px] font-mono text-[#6E6468] dark:text-neutral-400 truncate">
                              Lessons: {cs.sampleLessonCodes.join(', ')}
                            </div>
                          )}
                        </div>
                      ))}
                    </div>
                  </div>

                  {/* Counts per Level */}
                  {practiceMigrationReport.levelSummaries.length > 0 && (
                    <div className="space-y-1.5">
                      <div className="font-bold text-[#1F1A1C] dark:text-white">
                        Counts per Official Level:
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
                        {practiceMigrationReport.levelSummaries.map((ls) => (
                          <div
                            key={ls.levelId}
                            className="p-2 rounded-lg bg-white dark:bg-[#181517] border border-[#E8DFD5] dark:border-[#2E272A] flex items-center justify-between gap-2"
                          >
                            <span className="font-semibold text-[#1F1A1C] dark:text-white">
                              {ls.levelLabel}
                            </span>
                            <span className="text-[11px] text-[#5C5256] dark:text-[#D5CBD0]">
                              {ls.quizzesToOpenCount} set(s) · {ls.sessionsToOpenCount} session(s) ·{' '}
                              {ls.lessonItemsToOpenCount} item(s)
                            </span>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  {/* Owner-deliberate hidden sets */}
                  {practiceMigrationReport.ownerDeliberateHiddenQuizzes.length > 0 && (
                    <div className="p-2.5 rounded-lg bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800/50 space-y-1.5">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="font-bold text-amber-950 dark:text-amber-200">
                          Sets explicitly set to &ldquo;Hidden&rdquo; by Owner ({practiceMigrationReport.ownerDeliberateHiddenQuizzes.length}):
                        </span>
                        <label className="inline-flex items-center gap-1.5 font-semibold text-amber-950 dark:text-amber-200 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={keepOwnerHiddenSets}
                            onChange={(e) => setKeepOwnerHiddenSets(e.target.checked)}
                            className="rounded border-amber-400 text-[#8A1F31]"
                          />
                          <span>Keep owner-hidden sets hidden</span>
                        </label>
                      </div>
                      <div className="flex flex-wrap gap-1.5">
                        {practiceMigrationReport.ownerDeliberateHiddenQuizzes.map((hq) => (
                          <span
                            key={hq.quizId}
                            className="px-2 py-0.5 rounded bg-white dark:bg-black/30 font-mono text-[11px]"
                          >
                            {hq.lessonCode} · {hq.title}
                          </span>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              )}
            </div>
          )}

          {classesNeedingFixCount === 0 && (
            <div className="p-4 rounded-xl bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-800/50 flex items-center gap-3 text-emerald-900 dark:text-emerald-200 text-sm">
              <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0" />
              <div>
                <p className="font-bold">
                  {t(
                    'classAudit.allCleanTitle',
                    'Every class is in clean Empower order starting from Unit 1 · 1A on its real start date, with zero duplicate sessions and zero future Done flags.'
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
                      {clsRow.className} ({formatFullCanonicalLevelLabel(clsRow.levelId)})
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

          {/* Missing Array Fields & Join-Code Document Repair (Preview & Apply) */}
          {missingArrayReport && (
            <div className="p-4 rounded-xl border border-[#8A1F31]/30 bg-[#FFF9F6] dark:bg-[#221A1D] space-y-3 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="space-y-0.5">
                  <div className="font-bold text-sm text-[#1F1A1C] dark:text-white flex items-center gap-1.5">
                    <ShieldCheck className="w-4 h-4 text-[#8A1F31]" />
                    <span>
                      Missing Array Fields &amp; Join-Code Document Check (
                      {missingArrayReport.usersMissingCount} user(s) ·{' '}
                      {missingArrayReport.classesMissingCount} class(es) ·{' '}
                      {missingArrayReport.enrollmentsMissingCount} enrollment(s) ·{' '}
                      {missingArrayReport.sessionsMissingCount} session(s))
                    </span>
                  </div>
                  <p className="text-[#5C5256] dark:text-[#D5CBD0]">
                    Ensures every document in Firestore has valid arrays for{' '}
                    <code className="font-mono">activeLevelIds</code>,{' '}
                    <code className="font-mono">levelHistory</code>,{' '}
                    <code className="font-mono">completedLessonIds</code>,{' '}
                    <code className="font-mono">scheduleDays</code>,{' '}
                    <code className="font-mono">teacherIds</code>,{' '}
                    <code className="font-mono">teacherNames</code>, and{' '}
                    <code className="font-mono">studentIds</code> so no student or class ever hits an{' '}
                    <code className="font-mono">undefined.join</code> error. Never deletes any data.
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  {missingArrayReport.totalDocsNeedingRepair > 0 && (
                    <button
                      type="button"
                      onClick={() => setShowMissingArrayDetails((v) => !v)}
                      className="hq-btn-secondary text-xs px-3 min-h-[34px]"
                    >
                      {showMissingArrayDetails
                        ? 'Hide preview'
                        : `Preview ${missingArrayReport.totalDocsNeedingRepair} doc(s)`}
                    </button>
                  )}
                  {missingArrayReport.totalDocsNeedingRepair === 0 ? (
                    <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-100 dark:bg-emerald-950/50 text-emerald-900 dark:text-emerald-200 font-semibold">
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      All array fields complete
                    </span>
                  ) : !confirmingMissingArrayRepair ? (
                    <button
                      type="button"
                      onClick={() => setConfirmingMissingArrayRepair(true)}
                      className="hq-btn-primary text-xs px-3.5 min-h-[34px]"
                    >
                      <Sparkles className="w-3.5 h-3.5" />
                      <span>
                        Repair {missingArrayReport.totalDocsNeedingRepair} document(s)
                      </span>
                    </button>
                  ) : (
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        disabled={applyingMissingArrayRepair}
                        onClick={() => setConfirmingMissingArrayRepair(false)}
                        className="hq-btn-secondary text-xs px-3 min-h-[34px]"
                      >
                        Cancel
                      </button>
                      <button
                        type="button"
                        disabled={applyingMissingArrayRepair}
                        onClick={async () => {
                          setApplyingMissingArrayRepair(true);
                          try {
                            const res = await applyMissingArrayFieldsRepair({
                              report: missingArrayReport,
                              actor,
                            });
                            const msg = `Repaired missing array fields on ${res.repairedUsers} user(s), ${res.repairedClasses} class(es), ${res.repairedEnrollments} enrollment(s), and ${res.repairedSessions} session(s).`;
                            setMissingArrayAppliedMsg(msg);
                            setConfirmingMissingArrayRepair(false);
                            onToast?.(msg);
                            const refreshed = await fetchMissingArrayFieldsAuditFromFirestore();
                            setMissingArrayReport(refreshed);
                          } finally {
                            setApplyingMissingArrayRepair(false);
                          }
                        }}
                        className="hq-btn-primary text-xs px-3.5 min-h-[34px]"
                      >
                        {applyingMissingArrayRepair ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : (
                          <CheckCircle2 className="w-3.5 h-3.5" />
                        )}
                        <span>Confirm &amp; repair now</span>
                      </button>
                    </div>
                  )}
                </div>
              </div>

              {missingArrayAppliedMsg && (
                <div className="p-2.5 rounded-lg bg-emerald-100 dark:bg-emerald-950/60 text-emerald-900 dark:text-emerald-200 font-semibold flex items-center gap-1.5">
                  <CheckCircle2 className="w-4 h-4 shrink-0" />
                  <span>{missingArrayAppliedMsg}</span>
                </div>
              )}

              {showMissingArrayDetails && missingArrayReport.issues.length > 0 && (
                <div className="max-h-48 overflow-y-auto rounded-lg border border-[#E8DFD5] dark:border-[#2E272A] bg-white dark:bg-[#181517] p-2.5 space-y-1.5">
                  {missingArrayReport.issues.map((iss) => (
                    <div
                      key={`${iss.collection}_${iss.docId}`}
                      className="flex flex-wrap items-center justify-between gap-2 text-[11px] border-b border-[#EFE5E3]/60 dark:border-[#2E272B]/60 pb-1 last:border-b-0 last:pb-0"
                    >
                      <span className="font-semibold text-[#1F1A1C] dark:text-white">
                        [{iss.collection}/{iss.docId}] {iss.label}
                      </span>
                      <span className="font-mono text-[#8A1F31] dark:text-[#FF8FA3]">
                        Missing: {iss.missingFields.join(', ')}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* Owner View of Client Error Logs (/errorLogs) */}
          <div className="p-4 rounded-xl border border-[#E8DFD5] dark:border-[#2E272A] bg-white dark:bg-[#181517] space-y-2.5 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <AlertTriangle className="w-4 h-4 text-[#8A1F31]" />
                <span className="font-bold text-sm text-[#1F1A1C] dark:text-white">
                  Recent Student &amp; App Error Logs ({recentErrorLogs.length})
                </span>
              </div>
              <button
                type="button"
                onClick={() => setShowErrorLogsPanel((v) => !v)}
                className="hq-btn-secondary text-xs px-3 min-h-[32px]"
              >
                {showErrorLogsPanel ? 'Hide logs' : 'View errorLogs'}
              </button>
            </div>
            {showErrorLogsPanel && (
              <div className="space-y-2 pt-1">
                {recentErrorLogs.length === 0 ? (
                  <p className="text-[#6E6468] dark:text-[#A89CA0]">
                    No client errors logged in <code className="font-mono">/errorLogs</code>.
                  </p>
                ) : (
                  <div className="max-h-56 overflow-y-auto space-y-2">
                    {recentErrorLogs.map((log) => (
                      <div
                        key={log.id}
                        className="p-2.5 rounded-lg border border-[#EFE5E3] dark:border-[#2E272B] bg-[#FCF8F7] dark:bg-[#1E191B] space-y-1"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="font-bold text-[#C4342D] dark:text-[#FF8FA3]">
                            {log.message}
                          </span>
                          <span className="text-[11px] font-mono text-[#6E6468]">
                            {log.createdAt}
                          </span>
                        </div>
                        <div className="text-[11px] text-[#5C5256] dark:text-[#D5CBD0]">
                          User: <strong>{log.userEmail || log.userId}</strong> ({log.userRole}) · Route:{' '}
                          <code className="font-mono">{log.route}</code> · Component:{' '}
                          <code className="font-mono">{log.componentName}</code>
                        </div>
                        {log.stack && (
                          <pre className="text-[10px] font-mono text-[#6E6468] dark:text-[#A89CA0] overflow-x-auto whitespace-pre-wrap max-h-24">
                            {log.stack}
                          </pre>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>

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
                          {formatFullCanonicalLevelLabel(report.levelId)}
                        </span>
                        <span className="px-2 py-0.5 rounded-md text-[11px] font-semibold bg-[#F4ECE4] dark:bg-white/10 text-[#5C5256] dark:text-neutral-300">
                          {report.rawSessionCount !== report.cleanSessionCount
                            ? `${report.rawSessionCount} → ${report.cleanSessionCount} sessions`
                            : `${report.cleanSessionCount} sessions`}
                        </span>
                        {(report.effectiveStartDate || report.currentStartDate) && (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-semibold bg-[#FAF5F4] dark:bg-white/10 text-[#1F1A1C] dark:text-neutral-200 border border-[#E8DFD5] dark:border-white/10">
                            <Calendar className="w-3 h-3 text-[#8A1F31]" />
                            {report.startDateNeedsUpdate
                              ? `Start Date: ${report.currentStartDate || 'unset'} → ${report.effectiveStartDate}`
                              : `Start Date: ${report.effectiveStartDate || report.currentStartDate}`}
                          </span>
                        )}
                      </div>

                      <div className="flex flex-wrap items-center gap-2 mt-1.5 text-xs">
                        {report.preStartSessionsToArchive.length > 0 && (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-amber-100 text-amber-900 dark:bg-amber-950/60 dark:text-amber-300 font-semibold">
                            <AlertTriangle className="w-3 h-3" />
                            {report.preStartSessionsToArchive.length} pre-start unheld session(s) to archive (
                            {report.preStartSessionsToArchive.map((s) => s.date).join(', ')})
                          </span>
                        )}
                        {report.untaughtPastSessionsSkippedCount > 0 && (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-amber-100 text-amber-900 dark:bg-amber-950/60 dark:text-amber-300 font-semibold">
                            <Sparkles className="w-3 h-3" />
                            {report.untaughtPastSessionsSkippedCount} untaught past session(s) did not consume a lesson
                          </span>
                        )}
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
                        Confirm applying fixes to {report.className} ({formatFullCanonicalLevelLabel(report.levelId)})?
                      </p>
                      <p className="text-[#5C5256] dark:text-neutral-300">
                        This will archive {report.preStartSessionsToArchive.length} unheld pre-start session(s) before {report.effectiveStartDate || report.currentStartDate}, start Session #1 from Unit 1 · 1A on the real first day, keep attendance/teacher notes/custom materials when merging duplicates, and remove wrong future &ldquo;Done&rdquo; flags. Attendance, homework, and quiz results are never deleted.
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
                    {/* Pre-start unheld sessions to archive detail */}
                    {report.preStartSessionsToArchive.length > 0 && (
                      <div className="p-3 rounded-lg bg-amber-50/80 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800/50 space-y-2">
                        <p className="text-xs font-bold text-amber-950 dark:text-amber-200">
                          Pre-Start Unheld Sessions to Archive ({report.preStartSessionsToArchive.length} session(s) before Start Date {report.effectiveStartDate} — 0 attendance, not taught):
                        </p>
                        <div className="space-y-1.5">
                          {report.preStartSessionsToArchive.map((pre) => (
                            <div
                              key={pre.sessionId}
                              className="text-xs text-amber-900 dark:text-amber-200/90 flex flex-wrap items-center gap-2 bg-white/80 dark:bg-black/20 px-2.5 py-1.5 rounded border border-amber-200/60 dark:border-amber-800/40"
                            >
                              <span className="font-mono font-bold">
                                {pre.date} ({pre.startTimeMmt} MMT)
                              </span>
                              <span>·</span>
                              <span>
                                {pre.lessonCode ? `${pre.lessonCode} · ` : ''}
                                {pre.title}
                              </span>
                              <span>·</span>
                              <span className="font-semibold text-[#8A1F31] dark:text-[#FF8FA3]">
                                → Archive (hidden from students, kept in Owner history, does not consume a lesson)
                              </span>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}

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
                                Merging & closing duplicate ID(s):{' '}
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
                                      {row.afterUnitTitle} · Status:{' '}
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
