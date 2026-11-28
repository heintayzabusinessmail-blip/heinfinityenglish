import React, { useEffect, useMemo, useState } from 'react';
import {
  CheckCircle2,
  Globe,
  Layers,
  Sparkles,
  X,
} from 'lucide-react';
import {
  ClassCohort,
  LessonItem,
  MyanmarHoliday,
  Quiz,
  SpeakingMode,
} from '../types/hq';
import {
  buildMissingTemplateDiffForClass,
  ensureEmpowerStructureLoaded,
  formatLevelDisplayCode,
  getLevelTemplateSummary,
} from '../utils/levelTemplateEngine';
import { formatSessionLocalTime } from '../utils/worldTime';

const STUDENT_PREVIEW_TIMEZONES = [
  { tz: 'Asia/Bangkok', label: 'Thailand / Vietnam (Bangkok · UTC+7)' },
  { tz: 'Asia/Singapore', label: 'Singapore / Malaysia (UTC+8)' },
  { tz: 'Asia/Tokyo', label: 'Japan / Korea (Tokyo · UTC+9)' },
  { tz: 'Asia/Dubai', label: 'UAE / Dubai (UTC+4)' },
  { tz: 'Europe/London', label: 'UK / London (GMT/BST)' },
  { tz: 'America/New_York', label: 'US Eastern (New York)' },
  { tz: 'Australia/Sydney', label: 'Australia (Sydney)' },
  { tz: 'Asia/Yangon', label: 'Myanmar (Yangon · UTC+6:30)' },
];

export interface ApplyLevelTemplateConfirmPayload {
  cohort: ClassCohort;
  missingLessons: LessonItem[];
  mergedLinkedPracticeSetIds: string[];
  mergedLessonSchedule: Record<string, string>;
  mergedTopics: string[];
  defaultReleaseMode: 'follow_schedule' | 'open_now' | 'hidden';
  defaultSpeakingMode: SpeakingMode;
  includeOptionalLessons: boolean;
}

export function ApplyLevelTemplateModal({
  open,
  cohort,
  existingClassLessons,
  allLessons,
  allQuizzes,
  holidays,
  onClose,
  onConfirm,
}: {
  open: boolean;
  cohort: ClassCohort | null;
  existingClassLessons: LessonItem[];
  allLessons: LessonItem[];
  allQuizzes: Quiz[];
  holidays: MyanmarHoliday[];
  onClose: () => void;
  onConfirm: (payload: ApplyLevelTemplateConfirmPayload) => Promise<void>;
}) {
  const [includeOptionalLessons, setIncludeOptionalLessons] = useState<boolean>(
    cohort?.includeOptionalLessons ?? true
  );
  const [defaultReleaseMode, setDefaultReleaseMode] = useState<'follow_schedule' | 'open_now' | 'hidden'>(
    cohort?.defaultReleaseMode || 'follow_schedule'
  );
  const [defaultSpeakingMode, setDefaultSpeakingMode] = useState<SpeakingMode>(
    cohort?.defaultSpeakingMode || 'optional'
  );
  const [previewStudentTz, setPreviewStudentTz] = useState<string>('Asia/Bangkok');
  const [applying, setApplying] = useState(false);
  const [doneResult, setDoneResult] = useState<{
    addedLessonsCount: number;
    addedPracticeLinksCount: number;
  } | null>(null);
  const [structureReadyTick, setStructureReadyTick] = useState(0);

  useEffect(() => {
    if (!open || !cohort) return;
    setIncludeOptionalLessons(cohort.includeOptionalLessons ?? true);
    setDefaultReleaseMode(cohort.defaultReleaseMode || 'follow_schedule');
    setDefaultSpeakingMode(cohort.defaultSpeakingMode || 'optional');
    setDoneResult(null);
    let mounted = true;
    ensureEmpowerStructureLoaded().then(() => {
      if (mounted) setStructureReadyTick((t) => t + 1);
    });
    return () => {
      mounted = false;
    };
  }, [open, cohort]);

  const holidayDates = useMemo(() => holidays.map((h) => h.date), [holidays]);

  const templateSummary = useMemo(() => {
    if (!cohort) return null;
    return getLevelTemplateSummary(cohort.levelId, includeOptionalLessons);
  }, [cohort, includeOptionalLessons, structureReadyTick]);

  const diffResult = useMemo(() => {
    if (!cohort) return null;
    return buildMissingTemplateDiffForClass({
      cohort,
      includeOptionalLessons,
      defaultReleaseMode,
      defaultSpeakingMode,
      skipHolidayDates: holidayDates,
      allLessons,
      allQuizzes,
    });
  }, [
    cohort,
    includeOptionalLessons,
    defaultReleaseMode,
    defaultSpeakingMode,
    holidayDates,
    allLessons,
    allQuizzes,
    structureReadyTick,
  ]);

  if (!open || !cohort || !templateSummary || !diffResult) return null;

  const levelDisplay = formatLevelDisplayCode(cohort.levelId);
  const existingLessonCodesSet = new Set(
    existingClassLessons
      .filter((l) => l.classId === cohort.id)
      .map((l) => (l.lessonCode || '').toUpperCase())
      .filter(Boolean)
  );
  const existingPracticeIdsSet = new Set(cohort.linkedPracticeSetIds || []);
  const newlyLinkedPracticeCount = diffResult.mergedPracticeSetIds.filter(
    (id: string) => !existingPracticeIdsSet.has(id)
  ).length;

  const handleApply = async () => {
    setApplying(true);
    try {
      await onConfirm({
        cohort,
        missingLessons: diffResult.missingLessonItems,
        mergedLinkedPracticeSetIds: diffResult.mergedPracticeSetIds,
        mergedLessonSchedule: diffResult.mergedLessonSchedule,
        mergedTopics: diffResult.mergedTopics,
        defaultReleaseMode,
        defaultSpeakingMode,
        includeOptionalLessons,
      });
      setDoneResult({
        addedLessonsCount: diffResult.missingLessonItems.length,
        addedPracticeLinksCount: newlyLinkedPracticeCount,
      });
    } finally {
      setApplying(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-3 md:p-5 backdrop-blur-[1px]">
      <div className="flex max-h-[90vh] w-full max-w-4xl flex-col overflow-hidden rounded-3xl bg-[#FFF2EC] shadow-2xl border border-black/10">
        {/* Header */}
        <div className="flex items-center justify-between gap-3 border-b border-black/10 bg-white px-5 py-4">
          <div className="flex items-center gap-2.5">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#8A1F31]/10 text-[#8A1F31]">
              <Layers className="h-5 w-5" />
            </div>
            <div>
              <h2 className="font-display text-lg font-semibold text-[#1F1A1C]">
                Apply {levelDisplay} Level Template · {cohort.name}
              </h2>
              <p className="text-xs text-[#1F1A1C]/65">
                Safe non-destructive merge — adds ONLY missing lessons &amp; master practice links. Never deletes or overwrites existing items.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close modal"
            className="flex h-10 w-10 items-center justify-center rounded-xl hover:bg-black/5 text-[#1F1A1C] cursor-pointer"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {doneResult ? (
          <div className="flex-1 overflow-y-auto p-6 md:p-8 text-center space-y-4">
            <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-2xl bg-emerald-100 text-emerald-700">
              <CheckCircle2 className="h-9 w-9" />
            </div>
            <h3 className="font-display text-2xl font-semibold text-[#1F1A1C]">
              {levelDisplay} Level Template Applied ✓
            </h3>
            <p className="text-sm text-[#1F1A1C]/75 max-w-lg mx-auto">
              Added <strong>{doneResult.addedLessonsCount}</strong> missing lesson(s) and linked{' '}
              <strong>{doneResult.addedPracticeLinksCount}</strong> new master practice set(s) into{' '}
              <strong>{cohort.name}</strong>. All existing teacher items and schedule overrides were preserved.
            </p>
            <div className="pt-2">
              <button
                type="button"
                onClick={onClose}
                className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-[#8A1F31] px-6 py-2.5 text-sm font-bold text-white hover:bg-[#701827] cursor-pointer"
              >
                Done
              </button>
            </div>
          </div>
        ) : (
          <>
            <div className="flex-1 overflow-y-auto p-5 md:p-6 space-y-4">
              {/* Green Summary Banner */}
              <div className="rounded-2xl bg-emerald-50 border border-emerald-200 p-4 text-emerald-950 space-y-1.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="text-sm font-bold">
                    {templateSummary.greenSummaryHeadline}
                  </p>
                  <span className="rounded-lg bg-emerald-100 px-2.5 py-0.5 text-[11px] font-bold text-emerald-800">
                    {diffResult.existingLessonCount} already in class (kept) · {diffResult.missingLessonItems.length} missing lesson(s) to add
                  </span>
                </div>
                <p className="text-xs font-semibold text-emerald-800">
                  {templateSummary.greenSummaryMeta} · +{newlyLinkedPracticeCount} missing practice link(s)
                </p>
              </div>

              {/* Per-class Template Controls */}
              <div className="grid grid-cols-1 md:grid-cols-3 gap-3 rounded-2xl border border-black/10 bg-white p-4">
                <label className="md:col-span-3 flex items-start justify-between gap-3 rounded-xl bg-[#FFF2EC]/50 p-3 border border-black/10 cursor-pointer">
                  <div>
                    <p className="text-xs font-bold text-[#1F1A1C]">
                      Include optional Everyday English (C) and Writing (D) lessons
                    </p>
                    <p className="text-[11px] text-[#1F1A1C]/65 mt-0.5">
                      {includeOptionalLessons
                        ? `ON: All ${templateSummary.lessonCount} lessons (A, B, C & D) are scheduled as class days.`
                        : `OFF: Only ${templateSummary.coreClassDayCount} core A/B lessons are scheduled as class days; C & D practice sets stay available as extra practice.`}
                    </p>
                  </div>
                  <input
                    type="checkbox"
                    checked={includeOptionalLessons}
                    onChange={(e) => setIncludeOptionalLessons(e.target.checked)}
                    className="mt-0.5 h-5 w-5 accent-[#8A1F31] shrink-0"
                  />
                </label>

                <div>
                  <label className="text-xs font-bold text-[#1F1A1C]">
                    Practice Release Mode
                  </label>
                  <select
                    value={defaultReleaseMode}
                    onChange={(e) =>
                      setDefaultReleaseMode(
                        e.target.value as 'follow_schedule' | 'open_now' | 'hidden'
                      )
                    }
                    className="mt-1 w-full rounded-xl border border-black/15 bg-white px-3 py-2 text-xs font-semibold"
                  >
                    <option value="follow_schedule">Follow schedule</option>
                    <option value="open_now">Open now</option>
                    <option value="hidden">Hidden</option>
                  </select>
                </div>

                <div>
                  <label className="text-xs font-bold text-[#1F1A1C]">
                    Speaking Questions Mode
                  </label>
                  <select
                    value={defaultSpeakingMode}
                    onChange={(e) => setDefaultSpeakingMode(e.target.value as SpeakingMode)}
                    className="mt-1 w-full rounded-xl border border-black/15 bg-white px-3 py-2 text-xs font-semibold"
                  >
                    <option value="optional">Optional (default)</option>
                    <option value="required">Required</option>
                    <option value="hidden">Hidden</option>
                  </select>
                </div>

                <div>
                  <label className="text-xs font-bold text-[#1F1A1C] flex items-center gap-1">
                    <Globe className="h-3.5 w-3.5 text-[#8A1F31]" />
                    Preview Student Time Zone
                  </label>
                  <select
                    value={previewStudentTz}
                    onChange={(e) => setPreviewStudentTz(e.target.value)}
                    className="mt-1 w-full rounded-xl border border-black/15 bg-white px-3 py-2 text-xs font-semibold"
                  >
                    {STUDENT_PREVIEW_TIMEZONES.map((tzOpt) => (
                      <option key={tzOpt.tz} value={tzOpt.tz}>
                        {tzOpt.label}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {/* Preview Table */}
              <div className="rounded-2xl border border-black/10 bg-white overflow-hidden">
                <div className="border-b border-black/10 bg-[#FFF2EC]/60 px-4 py-2.5 flex flex-wrap items-center justify-between gap-2">
                  <h4 className="text-xs font-bold text-[#1F1A1C]">
                    Template Preview ({cohort.scheduleDays?.join('/')} · {cohort.scheduleTimeMmt} MMT)
                  </h4>
                  <span className="text-[11px] text-[#1F1A1C]/65">
                    Existing lessons are untouched; missing lessons are highlighted in green.
                  </span>
                </div>
                <div className="max-h-72 overflow-y-auto">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead className="sticky top-0 bg-white border-b border-black/10 text-[11px] font-bold text-[#1F1A1C]/70">
                      <tr>
                        <th className="py-2 px-3">Day no</th>
                        <th className="py-2 px-3">Date (School Asia/Yangon &amp; Student TZ)</th>
                        <th className="py-2 px-3">Lesson code</th>
                        <th className="py-2 px-3">Lesson name</th>
                        <th className="py-2 px-3">Practice set</th>
                        <th className="py-2 px-3 text-right">Status</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-black/5">
                      {diffResult.allRows.map((row) => {
                        const alreadyExists = existingLessonCodesSet.has(
                          row.lessonCode.toUpperCase()
                        );
                        const finalDate =
                          cohort.lessonSchedule?.[row.lessonCode] || row.dateIso;
                        const dualTime = finalDate
                          ? formatSessionLocalTime({
                              date: finalDate,
                              startTimeMmt: cohort.scheduleTimeMmt || '19:00',
                              durationMinutes: cohort.durationMinutes || 90,
                              targetTimeZone: previewStudentTz,
                            })
                          : null;

                        return (
                          <tr
                            key={row.lessonCode}
                            className={alreadyExists ? 'bg-black/[0.015]' : 'bg-emerald-50/40'}
                          >
                            <td className="py-2 px-3 font-bold text-[#8A1F31] whitespace-nowrap">
                              {row.scheduledDayNo !== null ? `Day ${row.scheduledDayNo}` : 'Extra'}
                            </td>
                            <td className="py-2 px-3 whitespace-nowrap">
                              {finalDate && dualTime ? (
                                <div>
                                  <p className="font-semibold text-[#1F1A1C]">
                                    {finalDate} · {dualTime.schoolTimeShort} MMT
                                  </p>
                                  <p className="text-[10px] text-[#1F1A1C]/65">
                                    Student: {dualTime.localDateShort}, {dualTime.localTimeShort} ({dualTime.cityLabel})
                                  </p>
                                </div>
                              ) : (
                                <span className="text-[11px] text-amber-800 font-semibold">
                                  Extra practice
                                </span>
                              )}
                            </td>
                            <td className="py-2 px-3 font-mono text-[11px] font-bold text-[#1F1A1C]">
                              {row.lessonCode}
                            </td>
                            <td className="py-2 px-3">
                              <div className="font-semibold text-[#1F1A1C]">{row.lessonName}</div>
                              <div className="text-[10px] text-[#1F1A1C]/60">
                                Unit {row.unitNumber} · {row.unitName}
                              </div>
                            </td>
                            <td className="py-2 px-3 font-mono text-[11px] text-emerald-800">
                              {row.practiceSetId}
                            </td>
                            <td className="py-2 px-3 text-right whitespace-nowrap">
                              {alreadyExists ? (
                                <span className="inline-flex rounded-md bg-black/5 px-2 py-0.5 text-[10px] font-bold text-[#1F1A1C]/70">
                                  Already in class (kept)
                                </span>
                              ) : (
                                <span className="inline-flex rounded-md bg-emerald-100 px-2 py-0.5 text-[10px] font-bold text-emerald-800">
                                  + Will be added
                                </span>
                              )}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>

            {/* Footer */}
            <div className="flex items-center justify-between border-t border-black/10 bg-white px-5 py-4">
              <button
                type="button"
                onClick={onClose}
                className="inline-flex min-h-[44px] items-center rounded-xl border border-black/15 px-4 py-2 text-xs font-bold text-[#1F1A1C] hover:bg-black/5 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={applying}
                onClick={() => void handleApply()}
                className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-[#8A1F31] px-6 py-2.5 text-sm font-bold text-white hover:bg-[#701827] disabled:opacity-40 cursor-pointer"
              >
                <Sparkles className="h-4 w-4" />
                {applying
                  ? 'Applying template...'
                  : `Apply ${levelDisplay} Template (+${diffResult.missingLessonItems.length} lessons)`}
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
