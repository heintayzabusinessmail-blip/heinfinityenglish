import React, { useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Check, CheckCircle2, Layers, Lock, Plus, RotateCcw, ShieldCheck, Trash2 } from 'lucide-react';
import { ClassCohort, Enrollment, UserProfile, UserRole } from '../types/hq';
import { updateStudentPracticeLevels } from '../services/firestoreService';
import { formatLevelDisplayCode, isSameLevel } from '../utils/quizEngine';

const ALL_PRACTICE_LEVELS: Array<{ id: string; code: string; label: string }> = [
  { id: 'A1', code: 'A1', label: 'Level 1 · A1 Starter' },
  { id: 'A2', code: 'A2', label: 'Level 2 · A2 Elementary' },
  { id: 'B1', code: 'B1', label: 'Level 3 · B1 Pre-Intermediate' },
  { id: 'B1P', code: 'B1+', label: 'Level 4 · B1+ Intermediate' },
  { id: 'B2', code: 'B2', label: 'Level 5 · B2 Upper-Intermediate' },
  { id: 'C1', code: 'C1', label: 'Level 6 · C1 Advanced' },
];

function normalizeLevelKey(raw: string): string {
  const disp = formatLevelDisplayCode(raw);
  return disp === 'B1+' ? 'B1P' : disp;
}

export interface StudentPracticeLevelsCardProps {
  student: UserProfile;
  classes: ClassCohort[];
  enrollments?: Enrollment[];
  actor: { uid: string; email: string; role: UserRole };
  compact?: boolean;
  onUpdated?: (nextLevels: string[]) => void;
  onNotify?: (msg: string) => void;
}

export const StudentPracticeLevelsCard: React.FC<StudentPracticeLevelsCardProps> = ({
  student,
  classes,
  enrollments = [],
  actor,
  compact = false,
  onUpdated,
  onNotify,
}) => {
  const { t } = useTranslation();

  // Compute which classes & levels the student is actually enrolled in
  const studentEnrolledClasses = useMemo(() => {
    const enrolledIds = new Set<string>(
      enrollments
        .filter((e) => e.studentId === student.uid && e.status !== 'Dropped')
        .map((e) => e.classId)
    );
    return classes.filter(
      (c) =>
        c.status !== 'Archived' &&
        ((c.studentIds || []).includes(student.uid) || enrolledIds.has(c.id))
    );
  }, [classes, enrollments, student.uid]);

  const classLevelsMap = useMemo(() => {
    const map = new Map<string, string[]>();
    studentEnrolledClasses.forEach((cls) => {
      const key = normalizeLevelKey(cls.levelId);
      const list = map.get(key) || [];
      if (!list.includes(cls.name)) list.push(cls.name);
      map.set(key, list);
    });
    return map;
  }, [studentEnrolledClasses]);

  const enrolledClassLevelIds = useMemo(
    () => Array.from(classLevelsMap.keys()),
    [classLevelsMap]
  );

  const currentStoredLevels = useMemo(() => {
    const list: string[] = [];
    (student.activeLevelIds || []).forEach((lvl) => {
      const norm = normalizeLevelKey(lvl);
      if (norm && !list.includes(norm)) list.push(norm);
    });
    if (list.length === 0 && enrolledClassLevelIds.length > 0) {
      return enrolledClassLevelIds;
    }
    return list;
  }, [student.activeLevelIds, enrolledClassLevelIds]);

  const [selectedLevels, setSelectedLevels] = useState<string[]>(currentStoredLevels);
  const [saving, setSaving] = useState(false);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  useEffect(() => {
    setSelectedLevels(currentStoredLevels);
  }, [student.uid, currentStoredLevels.join(',')]);

  const previousAuditNote = useMemo(() => {
    if (student.customFields?.previousActiveLevelIds) {
      return student.customFields.previousActiveLevelIds;
    }
    const extraNonEnrolled = (student.activeLevelIds || []).filter(
      (lvl) => !enrolledClassLevelIds.some((cLvl) => isSameLevel(lvl, cLvl))
    );
    if (extraNonEnrolled.length > 0 && student.customFields?.practiceLevelsCleanedV2 !== 'true') {
      return (student.activeLevelIds || []).join(', ');
    }
    return null;
  }, [student.customFields, student.activeLevelIds, enrolledClassLevelIds]);

  const handleSaveLevels = async (levelsToSave: string[], actionLabel?: string) => {
    const finalLevels =
      levelsToSave.length > 0
        ? levelsToSave
        : enrolledClassLevelIds.length > 0
          ? enrolledClassLevelIds
          : ['B2'];
    setSaving(true);
    setErrorMessage(null);
    setStatusMessage(null);
    try {
      const saved = await updateStudentPracticeLevels({
        student,
        nextActiveLevelIds: finalLevels,
        previousActiveLevelIds: student.activeLevelIds || [],
        actor,
      });
      setSelectedLevels(saved);
      const msg =
        actionLabel ||
        `${t('practiceLevels.savedToast', 'Updated Practice & Quizzes levels')}: ${saved
          .map((l) => formatLevelDisplayCode(l))
          .join(', ')} ✓`;
      setStatusMessage(msg);
      onUpdated?.(saved);
      onNotify?.(msg);
    } catch (err) {
      setErrorMessage(
        err instanceof Error ? err.message : 'Failed to update student practice levels.'
      );
    } finally {
      setSaving(false);
    }
  };

  const handleToggleCheckbox = (levelKey: string) => {
    setSelectedLevels((prev) =>
      prev.some((l) => isSameLevel(l, levelKey))
        ? prev.filter((l) => !isSameLevel(l, levelKey))
        : [...prev, levelKey]
    );
  };

  return (
    <div
      className={`rounded-2xl border border-[#EFE5E3] dark:border-[#2E272B] bg-white dark:bg-[#1F1A1D] ${
        compact ? 'p-4' : 'p-5'
      } space-y-3.5`}
    >
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <div className="inline-flex items-center gap-1.5 text-xs font-extrabold uppercase tracking-wider text-[#8A1F31] dark:text-[#FF8FA3]">
            <Layers className="w-3.5 h-3.5" />
            <span>{t('practiceLevels.title', 'Practice levels')}</span>
          </div>
          <h4 className="text-sm font-bold text-[#1F1A1C] dark:text-white mt-0.5">
            {t('practiceLevels.subtitle', {
              name: student.displayName,
              defaultValue: `Control which levels appear in Practice & Quizzes for ${student.displayName}.`,
            })}
          </h4>
          <p className="text-xs text-[#6E6468] dark:text-neutral-400 mt-0.5">
            {t(
              'practiceLevels.helperNote',
              'Students can only practise levels ticked below. Removing a level hides it from the student selector without deleting any past quiz results or scores.'
            )}
          </p>
        </div>

        {enrolledClassLevelIds.length > 0 && (
          <button
            type="button"
            disabled={saving}
            onClick={() =>
              void handleSaveLevels(
                enrolledClassLevelIds,
                `Reset ${student.displayName} to enrolled class level(s) only: [${enrolledClassLevelIds
                  .map((l) => formatLevelDisplayCode(l))
                  .join(', ')}] (had [${(student.activeLevelIds || []).join(', ')}]) ✓`
              )
            }
            className="inline-flex items-center gap-1 rounded-xl border border-[#8A1F31]/30 bg-[#FFF2EC] dark:bg-[#2A1D21] px-3 py-1.5 text-xs font-bold text-[#8A1F31] dark:text-[#FF8FA3] hover:bg-[#8A1F31] hover:text-white transition cursor-pointer"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            {t('practiceLevels.onlyClassLevelsBtn', 'Use enrolled class level(s) only')}
          </button>
        )}
      </div>

      {/* Note showing which levels come from enrolled classes */}
      <div className="rounded-xl border border-[#EFE5E3] dark:border-[#2E272B] bg-[#FCF8F7] dark:bg-[#181417] px-3.5 py-2.5 text-xs space-y-1">
        <div className="flex flex-wrap items-center gap-2">
          <span className="font-bold text-[#1F1A1C] dark:text-neutral-200">
            {t('practiceLevels.fromEnrolledClasses', 'Levels from enrolled classes:')}
          </span>
          {studentEnrolledClasses.length > 0 ? (
            studentEnrolledClasses.map((cls) => (
              <span
                key={cls.id}
                className="inline-flex items-center gap-1 rounded-lg bg-[#8A1F31]/10 border border-[#8A1F31]/25 px-2.5 py-0.5 font-bold text-[#8A1F31] dark:text-[#FF8FA3]"
              >
                <ShieldCheck className="w-3.5 h-3.5" />
                {formatLevelDisplayCode(cls.levelId)} · {cls.name}
              </span>
            ))
          ) : (
            <span className="text-[#6E6468] italic">
              {t('practiceLevels.noEnrolledClasses', 'No active class enrollment found')}
            </span>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-3 text-[11px] text-[#6E6468] dark:text-neutral-400">
          <span>
            <strong>Current activeLevelIds:</strong>{' '}
            <code className="font-mono font-bold text-[#1F1A1C] dark:text-white">
              [{(student.activeLevelIds || []).map((l) => formatLevelDisplayCode(l)).join(', ') || '—'}]
            </code>
          </span>
          {previousAuditNote && (
            <span>
              <strong>Previously had:</strong>{' '}
              <code className="font-mono text-amber-800 dark:text-amber-300">
                [{previousAuditNote}]
              </code>
            </span>
          )}
        </div>
      </div>

      {/* Checkboxes per level (A1..C1) with Add level / Remove level quick actions */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
        {ALL_PRACTICE_LEVELS.map((lvl) => {
          const isChecked = selectedLevels.some((s) => isSameLevel(s, lvl.id));
          const isSavedActive = currentStoredLevels.some((s) => isSameLevel(s, lvl.id));
          const classNamesForLevel = classLevelsMap.get(lvl.id) || [];
          const isFromEnrolledClass = classNamesForLevel.length > 0;

          return (
            <div
              key={lvl.id}
              className={`rounded-xl border p-2.5 flex flex-col justify-between gap-2 transition ${
                isChecked
                  ? 'border-[#8A1F31] bg-[#FFF2EC]/70 dark:bg-[#2A1D21]/80'
                  : 'border-[#EFE5E3] dark:border-[#2E272B] bg-white dark:bg-[#181417]'
              }`}
            >
              <label className="flex items-start gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={isChecked}
                  onChange={() => handleToggleCheckbox(lvl.id)}
                  className="mt-0.5 h-4 w-4 accent-[#8A1F31] rounded"
                />
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="font-bold text-xs text-[#1F1A1C] dark:text-white">
                      {lvl.code}
                    </span>
                    <span className="text-[11px] text-[#6E6468] dark:text-neutral-300 truncate">
                      {lvl.label.replace(/^Level \d · [A-Z0-9+]+ /, '')}
                    </span>
                  </div>
                  {isFromEnrolledClass ? (
                    <p className="text-[10px] font-bold text-emerald-800 dark:text-emerald-300 mt-0.5 truncate">
                      Enrolled class: {classNamesForLevel.join(', ')}
                    </p>
                  ) : isSavedActive ? (
                    <p className="text-[10px] font-semibold text-amber-800 dark:text-amber-300 mt-0.5">
                      Added manually
                    </p>
                  ) : (
                    <p className="text-[10px] text-[#6E6468] dark:text-neutral-500 mt-0.5">
                      Locked for student
                    </p>
                  )}
                </div>
              </label>

              <div className="flex items-center justify-end gap-1.5 pt-1 border-t border-black/5 dark:border-white/5">
                {isSavedActive ? (
                  <button
                    type="button"
                    disabled={saving || (currentStoredLevels.length <= 1 && isFromEnrolledClass)}
                    onClick={() => {
                      const next = currentStoredLevels.filter((s) => !isSameLevel(s, lvl.id));
                      void handleSaveLevels(
                        next,
                        `Removed Level ${lvl.code} from ${student.displayName}'s Practice Hub (past results preserved) ✓`
                      );
                    }}
                    className="inline-flex items-center gap-1 rounded-lg border border-red-200 dark:border-red-900/50 bg-white dark:bg-[#1F1A1D] px-2 py-1 text-[10px] font-bold text-red-700 dark:text-red-300 hover:bg-red-50 disabled:opacity-40 cursor-pointer"
                  >
                    <Trash2 className="w-3 h-3" />
                    {t('practiceLevels.removeLevelBtn', 'Remove level')}
                  </button>
                ) : (
                  <button
                    type="button"
                    disabled={saving}
                    onClick={() => {
                      const next = Array.from(new Set([...currentStoredLevels, lvl.id]));
                      void handleSaveLevels(
                        next,
                        `Added Level ${lvl.code} to ${student.displayName}'s Practice Hub ✓`
                      );
                    }}
                    className="inline-flex items-center gap-1 rounded-lg border border-[#8A1F31]/30 bg-white dark:bg-[#1F1A1D] px-2 py-1 text-[10px] font-bold text-[#8A1F31] dark:text-[#FF8FA3] hover:bg-[#FFF2EC] disabled:opacity-40 cursor-pointer"
                  >
                    <Plus className="w-3 h-3" />
                    {t('practiceLevels.addLevelBtn', 'Add level')}
                  </button>
                )}
              </div>
            </div>
          );
        })}
      </div>

      {/* Save checkbox changes bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
        <div className="text-[11px] text-[#6E6468] dark:text-neutral-400 flex items-center gap-1">
          <Lock className="w-3.5 h-3.5 text-[#8A1F31]" />
          <span>
            {selectedLevels.length === 1
              ? `Single level (${formatLevelDisplayCode(selectedLevels[0])}): Student sees a fixed level label with no dropdown.`
              : `${selectedLevels.length} levels selected (${selectedLevels
                  .map((l) => formatLevelDisplayCode(l))
                  .join(', ')}): Student can switch between these levels.`}
          </span>
        </div>

        <button
          type="button"
          disabled={saving || selectedLevels.length === 0}
          onClick={() => void handleSaveLevels(selectedLevels)}
          className="inline-flex items-center gap-1.5 rounded-xl bg-[#8A1F31] px-4 py-2 text-xs font-bold text-white hover:bg-[#701827] disabled:opacity-40 cursor-pointer"
        >
          <Check className="w-3.5 h-3.5" />
          {saving
            ? t('common.saving', 'Saving...')
            : t('practiceLevels.saveBtn', 'Save practice levels')}
        </button>
      </div>

      {statusMessage && (
        <div className="rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 px-3 py-2 text-xs font-bold text-emerald-900 dark:text-emerald-200 flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-700" />
          <span>{statusMessage}</span>
        </div>
      )}
      {errorMessage && (
        <div className="rounded-xl bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-800 px-3 py-2 text-xs font-bold text-red-800 dark:text-red-200">
          {errorMessage}
        </div>
      )}
    </div>
  );
};
