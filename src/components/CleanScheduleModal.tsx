import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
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
  applyScheduleCleanupFixes,
  applyUnconfirmedDoneCleanup,
  buildScheduleCleanupReport,
  buildUnconfirmedDoneCleanupReport,
  ScheduleCleanupActionRow,
  ScheduleCleanupReport,
  UnconfirmedDoneCleanupReport,
} from '../services/firestoreService';
import { ensureEmpowerStructureLoaded } from '../utils/levelTemplateEngine';
import { formatShortLevelBadge } from '../utils/sessionLessonResolver';

interface CleanScheduleModalProps {
  open: boolean;
  onClose: () => void;
  classes: ClassCohort[];
  sessions: ClassSession[];
  attendance: AttendanceRecord[];
  homework?: HomeworkAssignment[];
  lessonItems?: LessonItem[];
  classLessons?: ClassLessonDoc[];
  contentLessons?: ContentLessonDoc[];
  users?: UserProfile[];
  schoolTimeZone?: string;
  actor: { uid: string; email: string; role: UserRole };
  isDemoSandbox?: boolean;
  onDemoApplyCleanup?: (report: ScheduleCleanupReport) => void;
  onToast?: (msg: string) => void;
}

export const CleanScheduleModal: React.FC<CleanScheduleModalProps> = ({
  open,
  onClose,
  classes,
  sessions,
  attendance,
  homework = [],
  lessonItems = [],
  classLessons = [],
  contentLessons = [],
  users = [],
  schoolTimeZone,
  actor,
  isDemoSandbox = false,
  onDemoApplyCleanup,
  onToast,
}) => {
  const { t } = useTranslation();
  const [structureReady, setStructureReady] = useState(false);
  const [categoryFilter, setCategoryFilter] = useState<
    'all' | 'duplicate' | 'placeholder' | 'orphan' | 'stale_past_status'
  >('all');
  const [confirming, setConfirming] = useState(false);
  const [applying, setApplying] = useState(false);
  const [appliedSummary, setAppliedSummary] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setConfirming(false);
    let mounted = true;
    ensureEmpowerStructureLoaded().then(() => {
      if (mounted) setStructureReady(true);
    });
    return () => {
      mounted = false;
    };
  }, [open]);

  const report = useMemo<ScheduleCleanupReport>(() => {
    if (!open) {
      return {
        totalRawActiveSessions: 0,
        totalCleanActiveSessions: 0,
        duplicateSessionsCount: 0,
        placeholderSessionsCount: 0,
        orphanSessionsCount: 0,
        stalePastScheduledCount: 0,
        orphanClassIdsToArchive: [],
        actions: [],
        hasAnyChanges: false,
      };
    }
    void structureReady;
    return buildScheduleCleanupReport({
      classes,
      sessions,
      attendance,
      homework,
      lessonItems,
      classLessons,
      allLessons: contentLessons,
      schoolTimeZone,
    });
  }, [
    open,
    structureReady,
    classes,
    sessions,
    attendance,
    homework,
    lessonItems,
    classLessons,
    contentLessons,
    schoolTimeZone,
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

  if (!open) return null;

  const filteredActions = report.actions.filter((act) => {
    if (categoryFilter === 'all') return true;
    return act.category === categoryFilter;
  });

  const hasAnyCombinedChanges = report.hasAnyChanges || unconfirmedDoneReport.hasAnyChanges;

  const handleApply = async () => {
    setApplying(true);
    try {
      if (isDemoSandbox && onDemoApplyCleanup) {
        onDemoApplyCleanup(report);
        const msg = t(
          'schedule.cleanupAppliedSummary',
          'Merged/closed {{closed}} duplicate, placeholder & orphan session(s) and updated {{updated}} session status(es).',
          {
            closed:
              report.duplicateSessionsCount +
              report.placeholderSessionsCount +
              report.orphanSessionsCount,
            updated: report.stalePastScheduledCount + unconfirmedDoneReport.totalSessionsToReset,
          }
        );
        setAppliedSummary(msg);
        setConfirming(false);
        onToast?.(msg);
        return;
      }

      const res = await applyScheduleCleanupFixes({
        report,
        sessions,
        attendance,
        homework,
        lessonItems,
        classLessons,
        actor,
      });

      const doneRes = unconfirmedDoneReport.hasAnyChanges
        ? await applyUnconfirmedDoneCleanup({
            report: unconfirmedDoneReport,
            sessions,
            actor,
          })
        : { resetSessionsCount: 0, clearedStudentProfilesCount: 0 };

      const msg = `Merged/closed ${res.mergedOrClosedCount} duplicate, placeholder & orphan session(s), updated ${res.updatedSessionsCount} session(s), reset ${doneRes.resetSessionsCount} unconfirmed Done/Scheduled session(s), cleared ${doneRes.clearedStudentProfilesCount} student Done profile(s), preserved ${res.repointedRecordsCount} attendance/homework/material record(s), and archived ${res.archivedOrphanClassesCount} test/orphan class(es).`;
      setAppliedSummary(msg);
      setConfirming(false);
      onToast?.(msg);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to apply schedule cleanup';
      onToast?.(msg);
    } finally {
      setApplying(false);
    }
  };

  const renderCategoryLabel = (cat: ScheduleCleanupActionRow['category']) => {
    switch (cat) {
      case 'duplicate':
        return t('schedule.cleanupCatDuplicate', 'Duplicate session');
      case 'placeholder':
        return t('schedule.cleanupCatPlaceholder', 'Empty placeholder ("Session 1")');
      case 'orphan':
        return t('schedule.cleanupCatOrphan', 'Orphan / test class');
      case 'stale_past_status':
        return t('schedule.cleanupCatStaleStatus', 'Past stale "Scheduled"');
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-xs p-3 sm:p-6 overflow-y-auto">
      <div className="hq-card w-full max-w-5xl max-h-[92vh] flex flex-col overflow-hidden bg-white dark:bg-[#181517] border border-[#E8DFD5] dark:border-[#2E272A] shadow-2xl">
        {/* Header */}
        <div className="p-4 sm:p-6 border-b border-[#E8DFD5] dark:border-[#2E272A] flex items-start justify-between gap-4 bg-[#FFFDF9] dark:bg-[#1E191B]">
          <div className="space-y-1">
            <div className="text-xs font-semibold text-[#8A1F31] dark:text-[#E0596F] flex items-center gap-1.5">
              <ShieldCheck className="w-4 h-4" />
              <span>{t('schedule.cleanScheduleBadge', 'Schedule Audit & Safe Cleanup')}</span>
            </div>
            <h2 className="text-lg sm:text-xl font-bold text-[#1F1A1C] dark:text-white">
              {t('schedule.cleanScheduleTitle', 'Clean Schedule Preview')}
            </h2>
            <p className="text-xs text-[#6E6468] dark:text-[#A89CA0] max-w-3xl">
              {t(
                'schedule.cleanScheduleSubtitle',
                'Scans for duplicate sessions at the same start time, empty placeholder sessions ("Session 1" with no lesson), orphan sessions of deleted/test classes (like "Pre-Inter"), and past sessions still stored as "Scheduled". Attendance, teacher notes, materials, homework, and quiz results are never deleted.'
              )}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="hq-btn-ghost p-2 rounded-lg text-[#6E6468] hover:text-[#1F1A1C] dark:text-[#A89CA0] dark:hover:text-white cursor-pointer"
            aria-label="Close"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Summary KPI Strip */}
        <div className="px-4 sm:px-6 py-3.5 bg-[#FFF8F3] dark:bg-[#221C1E] border-b border-[#E8DFD5] dark:border-[#2E272A] grid grid-cols-2 sm:grid-cols-5 gap-3 text-xs">
          <div className="p-2.5 rounded-xl bg-white dark:bg-[#181517] border border-[#E8DFD5] dark:border-[#2E272A]">
            <div className="text-[11px] text-[#6E6468] dark:text-[#A89CA0]">
              {t('schedule.activeSessionsCountLabel', 'Active sessions')}
            </div>
            <div className="text-sm font-bold text-[#1F1A1C] dark:text-white tabular-nums mt-0.5">
              {report.totalRawActiveSessions} → {report.totalCleanActiveSessions}
            </div>
          </div>
          <div className="p-2.5 rounded-xl bg-white dark:bg-[#181517] border border-[#E8DFD5] dark:border-[#2E272A]">
            <div className="text-[11px] text-[#6E6468] dark:text-[#A89CA0]">
              {t('schedule.duplicatesFoundLabel', 'Duplicates found')}
            </div>
            <div className="text-sm font-bold text-[#8A1F31] dark:text-[#FF9EB0] tabular-nums mt-0.5">
              {report.duplicateSessionsCount}
            </div>
          </div>
          <div className="p-2.5 rounded-xl bg-white dark:bg-[#181517] border border-[#E8DFD5] dark:border-[#2E272A]">
            <div className="text-[11px] text-[#6E6468] dark:text-[#A89CA0]">
              {t('schedule.placeholdersFoundLabel', 'Empty placeholders')}
            </div>
            <div className="text-sm font-bold text-[#B7791F] dark:text-[#FFD23F] tabular-nums mt-0.5">
              {report.placeholderSessionsCount}
            </div>
          </div>
          <div className="p-2.5 rounded-xl bg-white dark:bg-[#181517] border border-[#E8DFD5] dark:border-[#2E272A]">
            <div className="text-[11px] text-[#6E6468] dark:text-[#A89CA0]">
              {t('schedule.orphansFoundLabel', 'Orphan / test sessions')}
            </div>
            <div className="text-sm font-bold text-[#C4342D] dark:text-[#FF948E] tabular-nums mt-0.5">
              {report.orphanSessionsCount}
            </div>
          </div>
          <div className="p-2.5 rounded-xl bg-white dark:bg-[#181517] border border-[#E8DFD5] dark:border-[#2E272A]">
            <div className="text-[11px] text-[#6E6468] dark:text-[#A89CA0]">
              {t('schedule.stalePastFoundLabel', 'Past stale "Scheduled"')}
            </div>
            <div className="text-sm font-bold text-[#1F6A41] dark:text-[#7BE0A8] tabular-nums mt-0.5">
              {report.stalePastScheduledCount}
            </div>
          </div>
        </div>

        {/* Applied Result Banner */}
        {appliedSummary && (
          <div className="mx-4 sm:mx-6 mt-4 p-3.5 rounded-xl bg-[#E8F5EE] dark:bg-[#2E8B57]/20 border border-[#2E8B57]/30 flex items-start gap-2.5 text-xs text-[#1F6A41] dark:text-[#7BE0A8]">
            <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
            <div className="space-y-0.5">
              <div className="font-bold">
                {t('schedule.cleanupCompleteTitle', 'Schedule cleanup applied')}
              </div>
              <div>{appliedSummary}</div>
            </div>
          </div>
        )}

        {/* Filter Tabs */}
        <div className="px-4 sm:px-6 pt-3 pb-2 flex flex-wrap items-center justify-between gap-2 border-b border-[#E8DFD5] dark:border-[#2E272A]">
          <div className="flex flex-wrap items-center gap-1.5 text-xs">
            {(
              [
                { id: 'all', label: `${t('schedule.filterAll', 'All')} (${report.actions.length})` },
                {
                  id: 'duplicate',
                  label: `${t('schedule.filterDuplicates', 'Duplicates')} (${
                    report.actions.filter((a) => a.category === 'duplicate').length
                  })`,
                },
                {
                  id: 'placeholder',
                  label: `${t('schedule.filterPlaceholders', 'Placeholders')} (${
                    report.actions.filter((a) => a.category === 'placeholder').length
                  })`,
                },
                {
                  id: 'orphan',
                  label: `${t('schedule.filterOrphans', 'Orphans / Test')} (${
                    report.actions.filter((a) => a.category === 'orphan').length
                  })`,
                },
                {
                  id: 'stale_past_status',
                  label: `${t('schedule.filterStaleStatus', 'Past Status')} (${
                    report.actions.filter((a) => a.category === 'stale_past_status').length
                  })`,
                },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setCategoryFilter(tab.id)}
                className={`px-3 py-1.5 rounded-lg font-semibold transition cursor-pointer whitespace-nowrap shrink-0 ${
                  categoryFilter === tab.id
                    ? 'bg-[#8A1F31] text-white'
                    : 'bg-[#F6F1EE] dark:bg-[#241E21] text-[#5C5256] dark:text-[#D5CBD0] hover:text-[#1F1A1C]'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
          <span className="text-[11px] text-[#6E6468] dark:text-[#A89CA0]">
            {t(
              'schedule.nonDestructiveNote',
              'Safe mode: merges or marks Cancelled/Completed/Not marked; never deletes attendance or results.'
            )}
          </span>
        </div>

        {/* Preview List */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-6 space-y-2.5">
          {filteredActions.length === 0 ? (
            <div className="p-8 text-center space-y-2">
              <CheckCircle2 className="w-8 h-8 text-[#2E8B57] mx-auto" />
              <div className="text-sm font-bold text-[#1F1A1C] dark:text-white">
                {t('schedule.cleanScheduleAllClean', 'Your schedule is clean!')}
              </div>
              <p className="text-xs text-[#6E6468] dark:text-[#A89CA0]">
                {t(
                  'schedule.cleanScheduleNoIssuesDesc',
                  'No duplicate sessions, empty "Session 1" placeholders, orphan test sessions, or stale past "Scheduled" statuses were found.'
                )}
              </p>
            </div>
          ) : (
            filteredActions.map((act) => (
              <div
                key={act.id}
                className="p-3.5 rounded-xl border border-[#E8DFD5] dark:border-[#2E272A] bg-[#FFFDF9] dark:bg-[#1E191B] space-y-2 text-xs"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2 font-semibold text-[#1F1A1C] dark:text-white">
                    <span>{act.className}</span>
                    <span className="text-[#6E6468]">·</span>
                    <span className="text-[#8A1F31] dark:text-[#FF9EB0]">
                      {formatShortLevelBadge(act.levelId)}
                    </span>
                    <span className="text-[#6E6468]">·</span>
                    <span className="font-mono tabular-nums text-[#5C5256] dark:text-[#D5CBD0]">
                      {act.date} ({act.startTimeMmt} MMT)
                    </span>
                  </div>
                  <span className="text-[11px] font-semibold text-[#8A1F31] dark:text-[#FF9EB0]">
                    {renderCategoryLabel(act.category)}
                  </span>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-11 gap-2 items-center text-xs">
                  <div className="md:col-span-5 p-2.5 rounded-lg bg-[#FCEBEA]/60 dark:bg-[#C4342D]/15 text-[#5C5256] dark:text-[#D5CBD0]">
                    <div className="text-[10px] font-semibold text-[#A42620] dark:text-[#FF948E]">
                      {t('classAudit.beforeLabel', 'Before')}
                    </div>
                    <div className="mt-0.5 break-words">{act.beforeSummary}</div>
                  </div>
                  <div className="md:col-span-1 flex justify-center">
                    <ArrowRight className="w-4 h-4 text-[#6E6468]" />
                  </div>
                  <div className="md:col-span-5 p-2.5 rounded-lg bg-[#E8F5EE]/70 dark:bg-[#2E8B57]/15 text-[#1F1A1C] dark:text-white">
                    <div className="text-[10px] font-semibold text-[#1F6A41] dark:text-[#7BE0A8]">
                      {t('classAudit.afterLabel', 'After')}
                    </div>
                    <div className="mt-0.5 font-medium break-words">{act.afterSummary}</div>
                  </div>
                </div>

                {act.preservedItems.length > 0 && (
                  <div className="text-[11px] text-[#1F6A41] dark:text-[#7BE0A8]">
                    {t('classAudit.keptSafeLabel', 'Preserved')}: {act.preservedItems.join(' · ')}
                  </div>
                )}
              </div>
            ))
          )}
          {/* Unconfirmed Done / Student completedLessonIds Per-Class Preview */}
          {unconfirmedDoneReport.hasAnyChanges && (
            <div className="p-4 rounded-xl border border-rose-200 dark:border-rose-800/50 bg-rose-50/70 dark:bg-rose-950/25 space-y-2.5 text-xs">
              <div className="font-bold text-rose-950 dark:text-rose-200">
                {t(
                  'classAudit.unconfirmedDoneCleanupTitle',
                  'Unconfirmed "Done" Sessions & Student Self-Marked Progress'
                )}{' '}
                ({unconfirmedDoneReport.totalSessionsToReset} session(s) ·{' '}
                {unconfirmedDoneReport.totalStudentsToClear} student profile(s))
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                {unconfirmedDoneReport.classSummaries.map((clsRow) => (
                  <div
                    key={clsRow.classId}
                    className="p-2.5 rounded-lg bg-white dark:bg-[#181517] border border-rose-200/70 dark:border-rose-900/50 space-y-0.5"
                  >
                    <div className="font-bold text-[#1F1A1C] dark:text-white">
                      {clsRow.className} ({formatShortLevelBadge(clsRow.levelId)})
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
        </div>

        {/* Footer / Confirmation */}
        <div className="p-4 sm:p-5 border-t border-[#E8DFD5] dark:border-[#2E272A] bg-[#FFFDF9] dark:bg-[#1E191B] flex flex-wrap items-center justify-between gap-3">
          <div className="text-xs text-[#6E6468] dark:text-[#A89CA0]">
            {hasAnyCombinedChanges ? (
              <span>
                {t(
                  'schedule.readyToApplyCount',
                  'Ready to apply {{count}} schedule cleanup action(s).',
                  {
                    count:
                      report.actions.length +
                      unconfirmedDoneReport.totalSessionsToReset +
                      unconfirmedDoneReport.totalStudentsToClear,
                  }
                )}
              </span>
            ) : (
              <span>{t('schedule.noChangesNeeded', 'No cleanup actions needed.')}</span>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="hq-btn-secondary text-xs cursor-pointer"
            >
              {t('common.close', 'Close')}
            </button>

            {hasAnyCombinedChanges && !confirming && (
              <button
                type="button"
                onClick={() => setConfirming(true)}
                className="hq-btn-primary text-xs inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Sparkles className="w-3.5 h-3.5" />
                <span>
                  {t('schedule.previewAndConfirmBtn', 'Apply cleanup ({{count}})', {
                    count:
                      report.actions.length +
                      unconfirmedDoneReport.totalSessionsToReset +
                      unconfirmedDoneReport.totalStudentsToClear,
                  })}
                </span>
              </button>
            )}

            {hasAnyCombinedChanges && confirming && (
              <div className="flex flex-wrap items-center gap-2 p-1.5 rounded-xl bg-[#FFF6E0] dark:bg-[#B7791F]/20 border border-[#B7791F]/40">
                <span className="text-xs font-semibold text-[#8F5B14] dark:text-[#FFD23F] px-2 flex items-center gap-1">
                  <AlertTriangle className="w-3.5 h-3.5" />
                  {t('schedule.confirmCleanupPrompt', 'Confirm merging duplicates & updating past statuses?')}
                </span>
                <button
                  type="button"
                  disabled={applying}
                  onClick={handleApply}
                  className="px-3 py-1.5 rounded-lg bg-[#8A1F31] text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
                >
                  {applying ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <CheckCircle2 className="w-3.5 h-3.5" />}
                  <span>{t('schedule.confirmApplyYes', 'Yes, apply now')}</span>
                </button>
                <button
                  type="button"
                  disabled={applying}
                  onClick={() => setConfirming(false)}
                  className="px-2.5 py-1.5 rounded-lg bg-white dark:bg-[#1F1A1D] text-xs font-semibold cursor-pointer"
                >
                  {t('common.cancel', 'Cancel')}
                </button>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
