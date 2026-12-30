import React, { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { DateTime } from 'luxon';
import {
  AlertTriangle,
  CameraOff,
  Clock,
  Globe,
  Plus,
  Shield,
  StopCircle,
  Users,
  X,
} from 'lucide-react';
import type { ClassCohort, Enrollment, Level, UserProfile } from '../../types/hq';
import type {
  ExamAssignmentDoc,
  ExamAttemptDoc,
  ExamCameraMode,
  ExamDoc,
  ExamProctorLevel,
  ExamResultDoc,
} from '../../types/exam';
import {
  createExamAssignment,
  grantStudentExtraAttempt,
  loadExamContentAndKeyForStaff,
  setStudentCameraException,
  teacherAddMinutesToAttempt,
  timestampToMs,
  updateExamAssignmentSettings,
  updateExamAssignmentStudents,
} from '../../services/examService';
import { isSameLevel, normalizeLevelId } from '../../utils/quizEngine';

interface ExamAssignManagerModalProps {
  mode: 'assign' | 'manage';
  exam: ExamDoc;
  assignment?: ExamAssignmentDoc | null;
  attempts: ExamAttemptDoc[];
  results: ExamResultDoc[];
  classes: ClassCohort[];
  enrollments: Enrollment[];
  students: UserProfile[];
  levels: Level[];
  actorUid: string;
  isOwnerOrAdmin: boolean;
  examPortalMode: 'off' | 'test_only' | 'on';
  onSaved: (message: string) => Promise<void>;
  onClose: () => void;
}

function normalizeLevelTag(raw: string | undefined, levels: Level[]): string {
  if (!raw) return '';
  const trimmed = raw.trim();
  const match = levels.find(
    (l) =>
      l.id.toLowerCase() === trimmed.toLowerCase() ||
      l.code.toLowerCase() === trimmed.toLowerCase()
  );
  if (match) {
    return normalizeLevelId(match.code || match.id);
  }
  const upper = trimmed.toUpperCase();
  if (/^(A1|A2|B1\+|B1P|B1|B2|C1|L[1-6]|LEVEL\s*[1-6])$/.test(upper)) {
    return normalizeLevelId(upper);
  }
  const ceMatch = upper.match(/(A1|A2|B1\+|B1P|B1|B2|C1)/);
  if (ceMatch) return normalizeLevelId(ceMatch[1]);
  const lvlNumMatch = upper.match(/(?:^|[\s_-])L(?:EVEL)?[\s_-]*([1-6])(?:$|[\s_-])/);
  if (lvlNumMatch) return normalizeLevelId(`L${lvlNumMatch[1]}`);
  return upper;
}

function toDatetimeLocalValue(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(
    date.getHours()
  )}:${pad(date.getMinutes())}`;
}

function formatThreeZones(date: Date, studentZone: string): {
  jakarta: string;
  myanmar: string;
  student: string;
} {
  if (Number.isNaN(date.getTime())) {
    return { jakarta: '—', myanmar: '—', student: '—' };
  }
  const dt = DateTime.fromJSDate(date);
  return {
    jakarta: dt.setZone('Asia/Jakarta').toFormat('d MMM yyyy, h:mm a'),
    myanmar: dt.setZone('Asia/Yangon').toFormat('d MMM yyyy, h:mm a'),
    student: dt.setZone(studentZone || DateTime.local().zoneName || 'Asia/Yangon').toFormat('d MMM yyyy, h:mm a'),
  };
}

export const ExamAssignManagerModal: React.FC<ExamAssignManagerModalProps> = ({
  mode,
  exam,
  assignment,
  attempts,
  results,
  classes,
  enrollments,
  students,
  levels,
  actorUid,
  isOwnerOrAdmin,
  examPortalMode,
  onSaved,
  onClose,
}) => {
  const { i18n } = useTranslation();
  const isMy = i18n.language === 'my';

  // Assign form state
  const [selectedClassId, setSelectedClassId] = useState('');
  const [selectedStudentIds, setSelectedStudentIds] = useState<string[]>([]);
  const [cameraExcIds, setCameraExcIds] = useState<string[]>([]);
  const [showAllLevels, setShowAllLevels] = useState(false);
  const [opensAtLocal, setOpensAtLocal] = useState(() => toDatetimeLocalValue(new Date()));
  const [closesAtLocal, setClosesAtLocal] = useState(() =>
    toDatetimeLocalValue(new Date(Date.now() + 7 * 24 * 60 * 60 * 1000))
  );
  const [durationMinutes, setDurationMinutes] = useState(exam.durationMinutes || 60);
  const [attemptsAllowed, setAttemptsAllowed] = useState(1);
  const [proctorLevel, setProctorLevel] = useState<ExamProctorLevel>('standard');
  const [cameraMode, setCameraMode] = useState<ExamCameraMode>('off');
  const [showAnswersAfterReturn, setShowAnswersAfterReturn] = useState(false);

  // Manage mode state
  const [editClosesAtLocal, setEditClosesAtLocal] = useState(() =>
    assignment ? toDatetimeLocalValue(new Date(timestampToMs(assignment.closesAt) || Date.now())) : ''
  );
  const [camReasonByStudent, setCamReasonByStudent] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const studentMap = useMemo(() => {
    const m = new Map<string, UserProfile>();
    students.forEach((s) => m.set(s.uid, s));
    return m;
  }, [students]);

  const getClassStudentIds = (cls: ClassCohort): string[] => {
    const fromCohort = Array.isArray(cls.studentIds) ? cls.studentIds : [];
    const fromEnroll = enrollments
      .filter((e) => e.classId === cls.id && e.status === 'Active')
      .map((e) => e.studentId);
    return Array.from(new Set([...fromCohort, ...fromEnroll])).filter(Boolean);
  };

  const matchingClasses = useMemo(() => {
    const examLvl = normalizeLevelTag(exam.levelId, levels);
    return classes.filter((c) => {
      if (!isOwnerOrAdmin && !(c.teacherIds || []).includes(actorUid) && c.teacherUid !== actorUid) {
        return false;
      }
      if (showAllLevels) return true;
      const clsLvl = normalizeLevelTag(c.levelId, levels);
      if (examLvl && clsLvl && !isSameLevel(examLvl, clsLvl) && examLvl !== clsLvl) return false;
      return true;
    });
  }, [exam.levelId, classes, levels, isOwnerOrAdmin, actorUid, showAllLevels]);

  const eligibleStudents = useMemo(() => {
    const examLvl = normalizeLevelTag(exam.levelId, levels);
    return students.filter((s) => {
      if (s.role !== 'student' || s.status !== 'Active') return false;
      if (showAllLevels || !examLvl) return true;
      const lvlMatch = (s.activeLevelIds || []).some((id) => {
        const stuLvl = normalizeLevelTag(id, levels);
        return stuLvl === examLvl || isSameLevel(stuLvl, examLvl);
      });
      if (lvlMatch) return true;
      if (matchingClasses.some((c) => getClassStudentIds(c).includes(s.uid))) return true;
      return enrollments.some(
        (e) =>
          e.studentId === s.uid &&
          e.status === 'Active' &&
          (normalizeLevelTag(e.levelId, levels) === examLvl || isSameLevel(e.levelId, examLvl))
      );
    });
  }, [exam.levelId, students, levels, matchingClasses, enrollments, showAllLevels]);

  // Under-18 parentProctorAgreed check
  const under18MissingConsent = useMemo(() => {
    if (cameraMode === 'off') return [];
    return selectedStudentIds
      .map((uid) => studentMap.get(uid))
      .filter((s): s is UserProfile => {
        if (!s) return false;
        const ext = s as UserProfile & {
          isUnder18?: boolean;
          parentProctorAgreed?: boolean;
          age?: number;
        };
        const isMinor = ext.isUnder18 === true || (typeof ext.age === 'number' && ext.age < 18);
        return isMinor && ext.parentProctorAgreed !== true;
      });
  }, [selectedStudentIds, studentMap, cameraMode]);

  const studentDisplayZone = useMemo(() => {
    const firstPicked = selectedStudentIds.map((id) => studentMap.get(id)).find((s) => s?.timeZone);
    return firstPicked?.timeZone || DateTime.local().zoneName || 'Asia/Yangon';
  }, [selectedStudentIds, studentMap]);

  const opensZones = useMemo(
    () => formatThreeZones(new Date(opensAtLocal), studentDisplayZone),
    [opensAtLocal, studentDisplayZone]
  );
  const closesZones = useMemo(
    () => formatThreeZones(new Date(closesAtLocal), studentDisplayZone),
    [closesAtLocal, studentDisplayZone]
  );

  const handleAssignSubmit = async () => {
    if (selectedStudentIds.length === 0) {
      setErrorMsg('Please select at least one student of the same level.');
      return;
    }
    const opensAt = new Date(opensAtLocal);
    const closesAt = new Date(closesAtLocal);
    if (Number.isNaN(opensAt.getTime()) || Number.isNaN(closesAt.getTime()) || closesAt <= opensAt) {
      setErrorMsg('Close time must be after open time.');
      return;
    }

    setBusy(true);
    setErrorMsg(null);
    try {
      const content = await loadExamContentAndKeyForStaff(exam.id);
      const chunkIds = content.chunks.map((c) => c.id);
      if (chunkIds.length === 0) {
        throw new Error('This exam has no questions saved yet.');
      }
      const cls = matchingClasses.find((c) => c.id === selectedClassId);
      const teacherIds = Array.from(
        new Set([...(exam.teacherIds || []), actorUid, ...(cls?.teacherIds || [])])
      ).filter(Boolean);

      const created = await createExamAssignment({
        exam,
        contentChunkIds: chunkIds,
        actorUid,
        teacherIds,
        studentIds: selectedStudentIds,
        classId: cls?.id,
        className: cls?.name,
        opensAt,
        closesAt,
        durationMinutes,
        attemptsAllowed,
        proctorLevel,
        cameraMode,
        showAnswersAfterReturn,
        cameraExceptionStudentIds: cameraExcIds,
      });
      await onSaved(
        created.reducedPhotosNotice
          ? 'Exam assigned. More than 40 students have exams that day, so camera photos are set to 6 per student.'
          : `Assigned "${exam.title}" to ${selectedStudentIds.length} student(s).`
      );
      onClose();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Could not assign exam.');
    } finally {
      setBusy(false);
    }
  };

  // Manage mode helpers
  const assignmentAttempts = useMemo(
    () => (assignment ? attempts.filter((a) => a.assignmentId === assignment.id) : []),
    [assignment, attempts]
  );

  const getStudentStatusLabel = (uid: string): { label: string; tone: string; latestAttempt?: ExamAttemptDoc } => {
    const stuAtts = assignmentAttempts
      .filter((a) => a.studentId === uid)
      .sort((a, b) => b.attemptNo - a.attemptNo);
    const latest = stuAtts[0];
    if (!latest) return { label: 'Not started', tone: 'text-stone-500' };
    if (latest.status === 'in_progress') {
      return { label: 'In progress', tone: 'text-sky-700 dark:text-sky-300', latestAttempt: latest };
    }
    const res = results.find((r) => r.attemptId === latest.id);
    if (res?.returnedToStudent || res?.markingStatus === 'returned') {
      return { label: 'Returned', tone: 'text-emerald-700 dark:text-emerald-300', latestAttempt: latest };
    }
    if (res) {
      return { label: 'Marked (draft)', tone: 'text-indigo-700 dark:text-indigo-300', latestAttempt: latest };
    }
    return { label: 'Submitted', tone: 'text-amber-700 dark:text-amber-300', latestAttempt: latest };
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4 overflow-y-auto">
      <div className="bg-white dark:bg-slate-900 border border-stone-200 dark:border-slate-700 rounded-lg max-w-2xl w-full p-5 sm:p-6 space-y-5 my-8 max-h-[92vh] overflow-y-auto">
        <div className="flex items-start justify-between gap-3">
          <div>
            <p className="text-xs text-stone-500 dark:text-slate-400">
              {mode === 'assign'
                ? `Assign exam · Level ${exam.levelId}`
                : `Exam progress · Level ${exam.levelId}`}
            </p>
            <h2 className="text-lg font-semibold text-stone-900 dark:text-slate-100 mt-0.5">
              {exam.title}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 text-stone-500 hover:text-stone-900"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {errorMsg && (
          <div className="p-3 rounded-md bg-rose-50 dark:bg-rose-950/40 border border-rose-300 dark:border-rose-800 text-xs text-rose-900 dark:text-rose-200">
            {errorMsg}
          </div>
        )}

        {mode === 'assign' ? (
          <>
            {/* Warnings: Student Exam Portal Off or Under-18 consent */}
            {examPortalMode !== 'on' && (
              <div className="p-3 rounded-md bg-amber-50 dark:bg-amber-950/40 border border-amber-300 dark:border-amber-800 text-xs text-amber-950 dark:text-amber-100 flex items-start gap-2">
                <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>
                  {examPortalMode === 'off'
                    ? 'Student Exam Portal is currently Off in Settings. Students cannot see assigned exams until you turn it On.'
                    : 'Student Exam Portal is in Test Only mode. Only allowed test students will see this exam until switched On.'}
                </span>
              </div>
            )}

            {under18MissingConsent.length > 0 && (
              <div className="p-3 rounded-md bg-amber-50 dark:bg-amber-950/40 border border-amber-300 dark:border-amber-800 text-xs text-amber-950 dark:text-amber-100 flex items-start gap-2">
                <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>
                  {under18MissingConsent.length} under-18 student(s) do not have parent camera
                  agreement saved yet (
                  {under18MissingConsent.map((s) => s.displayName || s.name).join(', ')}). Consider
                  camera exception or turning camera Off.
                </span>
              </div>
            )}

            {/* Class Picker */}
            <div className="space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <label className="block text-xs font-medium text-stone-700 dark:text-slate-300">
                  {isMy
                    ? 'အတန်း ရွေးပါ (အဆင့်တူကျောင်းသားများ)'
                    : showAllLevels
                      ? 'Choose a class (All levels)'
                      : `Choose a class (Level ${exam.levelId})`}
                </label>
                <label className="inline-flex items-center gap-1.5 text-[11px] text-stone-600 dark:text-slate-400 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={showAllLevels}
                    onChange={(e) => setShowAllLevels(e.target.checked)}
                    className="accent-rose-800"
                  />
                  Show all levels
                </label>
              </div>
              <select
                value={selectedClassId}
                onChange={(e) => {
                  const cid = e.target.value;
                  setSelectedClassId(cid);
                  const cls = matchingClasses.find((c) => c.id === cid);
                  if (cls) setSelectedStudentIds(getClassStudentIds(cls));
                }}
                className="w-full px-3 py-2 border border-stone-300 dark:border-slate-600 rounded-md text-sm bg-white dark:bg-slate-800 min-h-[42px]"
              >
                <option value="">-- Pick a class or tick individual students below --</option>
                {matchingClasses.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name} ({getClassStudentIds(c).length} students)
                  </option>
                ))}
              </select>
              {classes.length === 0 && (
                <p className="text-[11px] text-amber-800 dark:text-amber-200">
                  No classes could be loaded from Firebase right now (if the daily read limit is full, classes will reappear after it resets at midnight Pacific).
                </p>
              )}
            </div>

            {/* Students Picker */}
            <div className="space-y-1.5">
              <div className="flex items-center justify-between text-xs">
                <span className="font-medium text-stone-700 dark:text-slate-300">
                  {showAllLevels ? 'All active students' : 'Same-level students'} ({selectedStudentIds.length} selected)
                </span>
                {eligibleStudents.length > 0 && (
                  <button
                    type="button"
                    onClick={() =>
                      setSelectedStudentIds(
                        selectedStudentIds.length === eligibleStudents.length
                          ? []
                          : eligibleStudents.map((s) => s.uid)
                      )
                    }
                    className="text-rose-800 dark:text-rose-300 hover:underline"
                  >
                    {selectedStudentIds.length === eligibleStudents.length
                      ? 'Clear all'
                      : 'Select all'}
                  </button>
                )}
              </div>
              <div className="border border-stone-200 dark:border-slate-700 rounded-md max-h-40 overflow-y-auto divide-y divide-stone-100 dark:divide-slate-800">
                {eligibleStudents.length === 0 ? (
                  <p className="p-3 text-xs text-stone-500">
                    {students.length === 0
                      ? 'No students could be loaded from Firebase right now.'
                      : showAllLevels
                        ? 'No active students found.'
                        : `No active students matched Level ${exam.levelId}. Tick "Show all levels" above to pick from other levels.`}
                  </p>
                ) : (
                  eligibleStudents.map((s) => {
                    const checked = selectedStudentIds.includes(s.uid);
                    return (
                      <div
                        key={s.uid}
                        className="px-3 py-2 flex items-center justify-between gap-2 text-xs"
                      >
                        <label className="flex items-center gap-2 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={(e) =>
                              setSelectedStudentIds((prev) =>
                                e.target.checked
                                  ? [...prev, s.uid]
                                  : prev.filter((id) => id !== s.uid)
                              )
                            }
                            className="accent-rose-800"
                          />
                          <span className="font-medium text-stone-800 dark:text-slate-200">
                            {s.displayName || s.name || s.email}
                          </span>
                        </label>
                        {checked && cameraMode !== 'off' && (
                          <label className="flex items-center gap-1 text-[11px] text-stone-600 dark:text-slate-400 cursor-pointer">
                            <input
                              type="checkbox"
                              checked={cameraExcIds.includes(s.uid)}
                              onChange={(e) =>
                                setCameraExcIds((prev) =>
                                  e.target.checked
                                    ? [...prev, s.uid]
                                    : prev.filter((id) => id !== s.uid)
                                )
                              }
                            />
                            Allow no camera
                          </label>
                        )}
                      </div>
                    );
                  })
                )}
              </div>
            </div>

            {/* Schedule & Rules */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
              <div>
                <label className="block font-medium text-stone-700 dark:text-slate-300 mb-1">
                  Opens at
                </label>
                <input
                  type="datetime-local"
                  value={opensAtLocal}
                  onChange={(e) => setOpensAtLocal(e.target.value)}
                  className="w-full px-3 py-2 border border-stone-300 dark:border-slate-600 rounded text-sm bg-white dark:bg-slate-800"
                />
              </div>
              <div>
                <label className="block font-medium text-stone-700 dark:text-slate-300 mb-1">
                  Closes at
                </label>
                <input
                  type="datetime-local"
                  value={closesAtLocal}
                  onChange={(e) => setClosesAtLocal(e.target.value)}
                  className="w-full px-3 py-2 border border-stone-300 dark:border-slate-600 rounded text-sm bg-white dark:bg-slate-800"
                />
              </div>
            </div>

            {/* 3-Timezone Display (Jakarta, Myanmar, Student time) */}
            <div className="p-3 rounded-md bg-stone-50 dark:bg-slate-800/60 border border-stone-200 dark:border-slate-700 text-xs space-y-1.5 tabular-nums">
              <div className="flex items-center gap-1.5 font-semibold text-stone-700 dark:text-slate-200">
                <Globe className="w-3.5 h-3.5" /> Time check across zones
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                <div>
                  <span className="text-stone-500 block">Jakarta (WIB)</span>
                  <span>{opensZones.jakarta}</span>
                  <span className="block text-stone-500">→ {closesZones.jakarta}</span>
                </div>
                <div>
                  <span className="text-stone-500 block">Myanmar (MMT)</span>
                  <span>{opensZones.myanmar}</span>
                  <span className="block text-stone-500">→ {closesZones.myanmar}</span>
                </div>
                <div>
                  <span className="text-stone-500 block">
                    Student's time ({studentDisplayZone.split('/').pop()?.replace('_', ' ')})
                  </span>
                  <span>{opensZones.student}</span>
                  <span className="block text-stone-500">→ {closesZones.student}</span>
                </div>
              </div>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
              <div>
                <label className="block font-medium text-stone-700 dark:text-slate-300 mb-1">
                  Minutes
                </label>
                <input
                  type="number"
                  min={5}
                  max={300}
                  value={durationMinutes}
                  onChange={(e) => setDurationMinutes(Number(e.target.value) || 60)}
                  className="w-full px-2.5 py-2 border border-stone-300 dark:border-slate-600 rounded text-sm bg-white dark:bg-slate-800 tabular-nums"
                />
              </div>
              <div>
                <label className="block font-medium text-stone-700 dark:text-slate-300 mb-1">
                  Attempts
                </label>
                <input
                  type="number"
                  min={1}
                  max={5}
                  value={attemptsAllowed}
                  onChange={(e) => setAttemptsAllowed(Number(e.target.value) || 1)}
                  className="w-full px-2.5 py-2 border border-stone-300 dark:border-slate-600 rounded text-sm bg-white dark:bg-slate-800 tabular-nums"
                />
              </div>
              <div>
                <label className="block font-medium text-stone-700 dark:text-slate-300 mb-1">
                  Proctor
                </label>
                <select
                  value={proctorLevel}
                  onChange={(e) => setProctorLevel(e.target.value as ExamProctorLevel)}
                  className="w-full px-2.5 py-2 border border-stone-300 dark:border-slate-600 rounded text-sm bg-white dark:bg-slate-800"
                >
                  <option value="standard">Standard</option>
                  <option value="strict">Strict</option>
                  <option value="live_supervised">Live</option>
                </select>
              </div>
              <div>
                <label className="block font-medium text-stone-700 dark:text-slate-300 mb-1">
                  Camera
                </label>
                <select
                  value={cameraMode}
                  onChange={(e) => setCameraMode(e.target.value as ExamCameraMode)}
                  className="w-full px-2.5 py-2 border border-stone-300 dark:border-slate-600 rounded text-sm bg-white dark:bg-slate-800"
                >
                  <option value="off">Off</option>
                  <option value="optional">Optional</option>
                  <option value="required">Required</option>
                </select>
              </div>
            </div>

            <label className="flex items-center gap-2 text-xs text-stone-700 dark:text-slate-300 cursor-pointer">
              <input
                type="checkbox"
                checked={showAnswersAfterReturn}
                onChange={(e) => setShowAnswersAfterReturn(e.target.checked)}
                className="accent-rose-800"
              />
              Show right answers after teacher returns the marked paper
            </label>

            {/* Clear 1-line confirmation summary */}
            <div className="p-3 rounded-md bg-rose-50/70 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-800 text-xs text-stone-800 dark:text-slate-200">
              <strong>Summary:</strong> {exam.title} · {selectedStudentIds.length} student(s) ·{' '}
              {durationMinutes} min · {attemptsAllowed} attempt(s) · Opens {opensZones.myanmar} MMT
              → Closes {closesZones.myanmar} MMT · Camera: {cameraMode}
            </div>

            <div className="flex justify-end gap-2 pt-2 border-t border-stone-200 dark:border-slate-700">
              <button
                type="button"
                onClick={onClose}
                className="px-4 py-2 border border-stone-300 dark:border-slate-600 rounded-md text-sm font-medium min-h-[42px]"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={busy || selectedStudentIds.length === 0}
                onClick={() => void handleAssignSubmit()}
                className="px-5 py-2 bg-rose-800 hover:bg-rose-900 disabled:opacity-50 text-white rounded-md text-sm font-medium min-h-[42px]"
              >
                {busy ? 'Assigning...' : 'Confirm & assign'}
              </button>
            </div>
          </>
        ) : assignment ? (
          /* MANAGE & SEE PROGRESS MODE */
          <div className="space-y-4">
            {/* Assignment controls: Change closing time, Sync class, Close exam */}
            <div className="p-3.5 rounded-md bg-stone-50 dark:bg-slate-800/60 border border-stone-200 dark:border-slate-700 space-y-3">
              <div className="flex flex-wrap items-end justify-between gap-3">
                <div className="flex-1 min-w-[200px]">
                  <label className="block text-xs font-medium text-stone-700 dark:text-slate-300 mb-1">
                    Closing time ({assignment.status === 'closed' ? 'Closed' : 'Open'})
                  </label>
                  <div className="flex gap-2">
                    <input
                      type="datetime-local"
                      value={editClosesAtLocal}
                      onChange={(e) => setEditClosesAtLocal(e.target.value)}
                      className="flex-1 px-2.5 py-1.5 border border-stone-300 dark:border-slate-600 rounded text-xs bg-white dark:bg-slate-900"
                    />
                    <button
                      type="button"
                      disabled={busy}
                      onClick={async () => {
                        const nextClose = new Date(editClosesAtLocal);
                        if (Number.isNaN(nextClose.getTime())) return;
                        setBusy(true);
                        await updateExamAssignmentSettings({
                          assignmentId: assignment.id,
                          closesAt: nextClose,
                        });
                        setBusy(false);
                        await onSaved('Updated exam closing time.');
                      }}
                      className="px-3 py-1.5 bg-stone-800 text-white rounded text-xs font-medium"
                    >
                      Save time
                    </button>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  {assignment.classId && (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={async () => {
                        const cls = classes.find((c) => c.id === assignment.classId);
                        if (!cls) return;
                        setBusy(true);
                        const nextIds = getClassStudentIds(cls);
                        await updateExamAssignmentStudents(assignment.id, nextIds);
                        setBusy(false);
                        await onSaved(`Updated class roster (${nextIds.length} students).`);
                      }}
                      className="inline-flex items-center gap-1 px-3 py-1.5 border border-stone-300 dark:border-slate-600 rounded text-xs font-medium"
                    >
                      <Users className="w-3.5 h-3.5" /> Update students
                    </button>
                  )}
                  {assignment.status !== 'closed' && (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={async () => {
                        setBusy(true);
                        await updateExamAssignmentSettings({
                          assignmentId: assignment.id,
                          status: 'closed',
                        });
                        setBusy(false);
                        await onSaved('Exam assignment closed.');
                      }}
                      className="inline-flex items-center gap-1 px-3 py-1.5 border border-rose-300 text-rose-800 dark:text-rose-300 rounded text-xs font-medium"
                    >
                      <StopCircle className="w-3.5 h-3.5" /> Close exam
                    </button>
                  )}
                </div>
              </div>
            </div>

            {/* Per-student progress list */}
            <div className="border border-stone-200 dark:border-slate-700 rounded-md divide-y divide-stone-200 dark:divide-slate-700 max-h-80 overflow-y-auto">
              {assignment.studentIds.map((uid) => {
                const st = studentMap.get(uid);
                const { label, tone, latestAttempt } = getStudentStatusLabel(uid);
                const extraMin = assignment.extraMinutesByStudent?.[uid] || 0;
                const extraAtt = assignment.extraAttemptsByStudent?.[uid] || 0;
                const camExc = assignment.cameraExceptionsByStudent?.[uid] === true;
                return (
                  <div
                    key={uid}
                    className="p-3 flex flex-wrap items-center justify-between gap-2 text-xs"
                  >
                    <div>
                      <div className="font-medium text-stone-900 dark:text-slate-100">
                        {st?.displayName || st?.name || uid.slice(0, 10)}
                      </div>
                      <div className={`font-medium ${tone}`}>
                        {label}
                        {extraMin > 0 ? ` · +${extraMin}m` : ''}
                        {extraAtt > 0 ? ` · +${extraAtt} attempt` : ''}
                        {camExc ? ' · No camera allowed' : ''}
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5">
                      <button
                        type="button"
                        disabled={busy}
                        onClick={async () => {
                          setBusy(true);
                          const nextExtra = {
                            ...(assignment.extraMinutesByStudent || {}),
                            [uid]: Math.min(180, extraMin + 10),
                          };
                          await updateExamAssignmentSettings({
                            assignmentId: assignment.id,
                            extraMinutesByStudent: nextExtra,
                          });
                          if (latestAttempt && latestAttempt.status === 'in_progress') {
                            await teacherAddMinutesToAttempt(latestAttempt, 10);
                          }
                          setBusy(false);
                          await onSaved('Added +10 minutes for student.');
                        }}
                        className="inline-flex items-center gap-1 px-2 py-1 border border-stone-300 dark:border-slate-600 rounded hover:bg-stone-50 dark:hover:bg-slate-800"
                      >
                        <Clock className="w-3 h-3" /> +10 min
                      </button>

                      <button
                        type="button"
                        disabled={busy}
                        onClick={async () => {
                          setBusy(true);
                          await grantStudentExtraAttempt(assignment, uid, 1);
                          setBusy(false);
                          await onSaved('Granted +1 extra attempt.');
                        }}
                        className="inline-flex items-center gap-1 px-2 py-1 border border-stone-300 dark:border-slate-600 rounded hover:bg-stone-50 dark:hover:bg-slate-800"
                      >
                        <Plus className="w-3 h-3" /> Attempt
                      </button>

                      {assignment.cameraMode !== 'off' && (
                        <div className="flex items-center gap-1">
                          {!camExc && (
                            <input
                              type="text"
                              value={camReasonByStudent[uid] || ''}
                              onChange={(e) =>
                                setCamReasonByStudent((prev) => ({
                                  ...prev,
                                  [uid]: e.target.value,
                                }))
                              }
                              placeholder="Reason (private)"
                              className="w-28 px-2 py-1 border border-stone-300 dark:border-slate-600 rounded text-[11px] bg-white dark:bg-slate-800"
                            />
                          )}
                          <button
                            type="button"
                            disabled={busy}
                            onClick={async () => {
                              setBusy(true);
                              await setStudentCameraException(assignment, uid, !camExc);
                              setBusy(false);
                              await onSaved(
                                !camExc
                                  ? 'Allowed no camera for student (private reason kept off student document).'
                                  : 'Removed no-camera exception.'
                              );
                            }}
                            className="inline-flex items-center gap-1 px-2 py-1 border border-stone-300 dark:border-slate-600 rounded hover:bg-stone-50 dark:hover:bg-slate-800"
                          >
                            <CameraOff className="w-3 h-3" />
                            {camExc ? 'Require cam' : 'No cam'}
                          </button>
                        </div>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>

            <p className="text-[11px] text-stone-500 flex items-center gap-1.5">
              <Shield className="w-3.5 h-3.5 shrink-0" />
              Camera exceptions store only a private flag so classmates never see personal reasons.
            </p>
          </div>
        ) : null}
      </div>
    </div>
  );
};
