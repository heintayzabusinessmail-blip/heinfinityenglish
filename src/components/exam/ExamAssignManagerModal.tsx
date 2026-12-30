import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { DateTime } from 'luxon';
import {
  AlertTriangle,
  Camera,
  CameraOff,
  Check,
  Clock,
  ExternalLink,
  Globe,
  Plus,
  Shield,
  StopCircle,
  UserCheck,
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
  setStudentParentProctorAgreed,
  teacherAddMinutesToAttempt,
  timestampToMs,
  updateExamAssignmentSettings,
  updateExamAssignmentStudents,
} from '../../services/examService';
import {
  classifyCameraError,
  clearPrivateCameraExceptionReason,
  getDefaultCameraModeForExam,
  isStudentUnder18,
  loadPrivateCameraExceptionReason,
  savePrivateCameraExceptionReason,
  stopMediaStream,
} from '../../utils/proctorEngine';
import { isSameLevel, normalizeLevelId } from '../../utils/quizEngine';

interface ExamAssignManagerModalProps {
  mode: 'assign' | 'manage';
  exam: ExamDoc;
  assignment?: ExamAssignmentDoc | null;
  allAssignments?: ExamAssignmentDoc[];
  attempts: ExamAttemptDoc[];
  results: ExamResultDoc[];
  classes: ClassCohort[];
  enrollments: Enrollment[];
  students: UserProfile[];
  levels: Level[];
  actorUid: string;
  actorEmail?: string;
  actorRole?: string;
  isOwnerOrAdmin: boolean;
  examPortalMode: 'off' | 'test_only' | 'on';
  onOpenStudentRecord?: (studentUid: string) => void;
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
    student: dt
      .setZone(studentZone || DateTime.local().zoneName || 'Asia/Yangon')
      .toFormat('d MMM yyyy, h:mm a'),
  };
}

function formatCameraModeLabel(mode: ExamCameraMode): string {
  if (mode === 'required') return 'Required';
  if (mode === 'optional') return 'Optional';
  return 'Off';
}

function formatProctorLevelLabel(level: ExamProctorLevel): string {
  if (level === 'strict') return 'Strict';
  if (level === 'live_supervised') return 'Live on Zoom';
  return 'Standard';
}

const CAMERA_MODE_OPTIONS: Array<{
  id: ExamCameraMode;
  label: string;
  desc: string;
}> = [
  {
    id: 'required',
    label: 'Required',
    desc: 'Students cannot start without a camera.',
  },
  {
    id: 'optional',
    label: 'Optional',
    desc: 'Students can choose.',
  },
  {
    id: 'off',
    label: 'Off',
    desc: 'No camera.',
  },
];

const SAFETY_LEVEL_OPTIONS: Array<{
  id: ExamProctorLevel;
  label: string;
  desc: string;
}> = [
  {
    id: 'standard',
    label: 'Standard',
    desc: 'Records screen exits and flags unusual activity for teacher review.',
  },
  {
    id: 'strict',
    label: 'Strict',
    desc: 'Pauses the exam after 3 screen exits until you unlock it.',
  },
  {
    id: 'live_supervised',
    label: 'Live on Zoom',
    desc: 'For live Zoom supervision; notes screen exits without locking students out.',
  },
];

export const ExamAssignManagerModal: React.FC<ExamAssignManagerModalProps> = ({
  mode,
  exam,
  assignment,
  allAssignments = [],
  attempts,
  results,
  classes,
  enrollments,
  students,
  levels,
  actorUid,
  actorEmail,
  actorRole,
  isOwnerOrAdmin,
  examPortalMode,
  onOpenStudentRecord,
  onSaved,
  onClose,
}) => {
  const { i18n } = useTranslation();
  const isMy = i18n.language === 'my';

  // Default camera mode: Required for Unit Progress, Mid-Term, Final; Optional for quick practice
  const defaultCamMode = useMemo(() => getDefaultCameraModeForExam(exam), [exam]);

  // Assign form state
  const [selectedClassId, setSelectedClassId] = useState('');
  const [selectedStudentIds, setSelectedStudentIds] = useState<string[]>([]);
  const [cameraExcIds, setCameraExcIds] = useState<string[]>([]);
  const [assignCamReasonByStudent, setAssignCamReasonByStudent] = useState<Record<string, string>>(
    {}
  );
  const [showAllLevels, setShowAllLevels] = useState(false);
  const [opensAtLocal, setOpensAtLocal] = useState(() => toDatetimeLocalValue(new Date()));
  const [closesAtLocal, setClosesAtLocal] = useState(() =>
    toDatetimeLocalValue(new Date(Date.now() + 7 * 24 * 60 * 60 * 1000))
  );
  const [durationMinutes, setDurationMinutes] = useState(exam.durationMinutes || 60);
  const [attemptsAllowed, setAttemptsAllowed] = useState(1);
  const [proctorLevel, setProctorLevel] = useState<ExamProctorLevel>('standard');
  const [cameraMode, setCameraMode] = useState<ExamCameraMode>(defaultCamMode);
  const [requestedMaxPhotos, setRequestedMaxPhotos] = useState<6 | 12>(12);
  const [showAnswersAfterReturn, setShowAnswersAfterReturn] = useState(false);

  // Manage mode state
  const [editClosesAtLocal, setEditClosesAtLocal] = useState(() =>
    assignment
      ? toDatetimeLocalValue(new Date(timestampToMs(assignment.closesAt) || Date.now()))
      : ''
  );
  const [editCameraMode, setEditCameraMode] = useState<ExamCameraMode>(
    assignment?.cameraMode || defaultCamMode
  );
  const [editProctorLevel, setEditProctorLevel] = useState<ExamProctorLevel>(
    assignment?.proctorLevel || 'standard'
  );
  const [editMaxPhotos, setEditMaxPhotos] = useState<6 | 12>(
    assignment && assignment.maxPhotosPerAttempt > 0 && assignment.maxPhotosPerAttempt <= 6 ? 6 : 12
  );
  const [camReasonByStudent, setCamReasonByStudent] = useState<Record<string, string>>(() => {
    if (!assignment) return {};
    const initial: Record<string, string> = {};
    (assignment.studentIds || []).forEach((uid) => {
      const cached = loadPrivateCameraExceptionReason(assignment.id, uid);
      if (cached) initial[uid] = cached;
    });
    return initial;
  });

  // Under-18 student record inline drawer (lets teacher/admin turn parentProctorAgreed on directly)
  const [parentConsentOverrides, setParentConsentOverrides] = useState<Record<string, boolean>>({});
  const [studentRecordDrawerUid, setStudentRecordDrawerUid] = useState<string | null>(null);
  const [savingParentConsent, setSavingParentConsent] = useState(false);

  // Teacher "Test my camera" preview (NEVER saves any photo!)
  const [testCamOpen, setTestCamOpen] = useState(false);
  const [testCamLoading, setTestCamLoading] = useState(false);
  const [testCamError, setTestCamError] = useState<string | null>(null);
  const testVideoRef = useRef<HTMLVideoElement | null>(null);
  const testStreamRef = useRef<MediaStream | null>(null);

  const [busy, setBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [localNotice, setLocalNotice] = useState<string | null>(null);

  const stopTestCamera = () => {
    stopMediaStream(testStreamRef.current, testVideoRef.current);
    testStreamRef.current = null;
    setTestCamOpen(false);
    setTestCamError(null);
  };

  useEffect(() => {
    return () => {
      stopMediaStream(testStreamRef.current, testVideoRef.current);
      testStreamRef.current = null;
    };
  }, []);

  const handleOpenTestCamera = async () => {
    setTestCamOpen(true);
    setTestCamError(null);
    setTestCamLoading(true);
    stopMediaStream(testStreamRef.current, testVideoRef.current);
    testStreamRef.current = null;
    try {
      if (!navigator.mediaDevices?.getUserMedia) {
        setTestCamError('Your browser does not support camera preview.');
        return;
      }
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { width: { ideal: 320 }, height: { ideal: 240 }, facingMode: 'user' },
        audio: false,
      });
      testStreamRef.current = stream;
      window.setTimeout(() => {
        if (testVideoRef.current) {
          testVideoRef.current.srcObject = stream;
          testVideoRef.current.play().catch(() => undefined);
        }
      }, 40);
    } catch (err) {
      const kind = classifyCameraError(err);
      if (kind === 'permission_denied') {
        setTestCamError('Camera permission was blocked. Allow camera access in your browser bar and try again.');
      } else if (kind === 'in_use') {
        setTestCamError('Your camera is being used by another app (like Zoom). Close it and try again.');
      } else if (kind === 'no_camera') {
        setTestCamError('No camera was found on this device.');
      } else {
        setTestCamError('Could not open camera preview on this browser.');
      }
    } finally {
      setTestCamLoading(false);
    }
  };

  const studentMap = useMemo(() => {
    const m = new Map<string, UserProfile>();
    students.forEach((s) => m.set(s.uid, s));
    return m;
  }, [students]);

  const hasParentAgreed = (s: UserProfile | undefined): boolean => {
    if (!s) return false;
    if (typeof parentConsentOverrides[s.uid] === 'boolean') {
      return parentConsentOverrides[s.uid];
    }
    return s.parentProctorAgreed === true;
  };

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

  // Estimate students with exams on the chosen opening day (>40 forces 6 photos)
  const totalStudentsOnChosenDay = useMemo(() => {
    const chosen = new Date(opensAtLocal);
    if (Number.isNaN(chosen.getTime())) return selectedStudentIds.length;
    const dayKey = `${chosen.getFullYear()}-${chosen.getMonth()}-${chosen.getDate()}`;
    let existing = 0;
    allAssignments.forEach((asg) => {
      if (asg.status !== 'open') return;
      const ms = timestampToMs(asg.opensAt);
      if (!ms) return;
      const d = new Date(ms);
      if (`${d.getFullYear()}-${d.getMonth()}-${d.getDate()}` === dayKey) {
        existing += Array.isArray(asg.studentIds) ? asg.studentIds.length : 0;
      }
    });
    return existing + selectedStudentIds.length;
  }, [opensAtLocal, allAssignments, selectedStudentIds.length]);

  const forcedSixPhotos = totalStudentsOnChosenDay > 40;
  const effectiveAssignPhotos: 0 | 6 | 12 =
    cameraMode === 'off' ? 0 : forcedSixPhotos ? 6 : requestedMaxPhotos;

  useEffect(() => {
    if (forcedSixPhotos && requestedMaxPhotos === 12) {
      setRequestedMaxPhotos(6);
    }
  }, [forcedSixPhotos, requestedMaxPhotos]);

  // Under-18 parentProctorAgreed check
  const under18SelectedStudents = useMemo(() => {
    return selectedStudentIds
      .map((uid) => studentMap.get(uid))
      .filter((s): s is UserProfile => Boolean(s && isStudentUnder18(s)));
  }, [selectedStudentIds, studentMap]);

  const under18MissingConsent = useMemo(() => {
    if (cameraMode === 'off') return [];
    return under18SelectedStudents.filter((s) => !hasParentAgreed(s));
  }, [under18SelectedStudents, cameraMode, parentConsentOverrides]);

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

  const handleToggleParentConsent = async (student: UserProfile, agreed: boolean) => {
    setSavingParentConsent(true);
    setErrorMsg(null);
    try {
      await setStudentParentProctorAgreed(student.uid, agreed);
      setParentConsentOverrides((prev) => ({ ...prev, [student.uid]: agreed }));
      setLocalNotice(
        agreed
          ? `Saved parent camera agreement for ${student.displayName || student.name || 'student'}.`
          : `Turned off parent camera agreement for ${student.displayName || student.name || 'student'}.`
      );
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Could not update parent agreement on student record.'
      );
    } finally {
      setSavingParentConsent(false);
    }
  };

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

    stopTestCamera();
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
        actorEmail,
        actorRole,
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
        requestedMaxPhotos: forcedSixPhotos ? 6 : requestedMaxPhotos,
        showAnswersAfterReturn,
        cameraExceptionStudentIds: cameraExcIds,
        cameraExceptionReasonsByStudent: assignCamReasonByStudent,
      });

      // Cache private exception reasons locally for this teacher so they stay visible immediately
      cameraExcIds.forEach((uid) => {
        const reason = (assignCamReasonByStudent[uid] || '').trim();
        if (reason) {
          savePrivateCameraExceptionReason(created.assignment.id, uid, reason);
        }
      });

      await onSaved(
        created.reducedPhotosNotice
          ? `Assigned "${exam.title}" (Camera: ${formatCameraModeLabel(cameraMode)}). More than 40 students have exams that day, so photos are set to 6 per student.`
          : `Assigned "${exam.title}" to ${selectedStudentIds.length} student(s) · Camera: ${formatCameraModeLabel(cameraMode)}.`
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

  const getStudentStatusLabel = (
    uid: string
  ): { label: string; tone: string; latestAttempt?: ExamAttemptDoc } => {
    const stuAtts = assignmentAttempts
      .filter((a) => a.studentId === uid)
      .sort((a, b) => b.attemptNo - a.attemptNo);
    const latest = stuAtts[0];
    if (!latest) return { label: 'Not started', tone: 'text-stone-500' };
    if (latest.status === 'in_progress') {
      return {
        label: 'In progress',
        tone: 'text-sky-700 dark:text-sky-300',
        latestAttempt: latest,
      };
    }
    const res = results.find((r) => r.attemptId === latest.id);
    if (res?.returnedToStudent || res?.markingStatus === 'returned') {
      return {
        label: 'Returned',
        tone: 'text-emerald-700 dark:text-emerald-300',
        latestAttempt: latest,
      };
    }
    if (res) {
      return {
        label: 'Marked (draft)',
        tone: 'text-indigo-700 dark:text-indigo-300',
        latestAttempt: latest,
      };
    }
    return {
      label: 'Submitted',
      tone: 'text-amber-700 dark:text-amber-300',
      latestAttempt: latest,
    };
  };

  const drawerStudent = studentRecordDrawerUid ? studentMap.get(studentRecordDrawerUid) || null : null;

  return (
    <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4 overflow-y-auto">
      <div className="bg-white dark:bg-slate-900 border border-stone-200 dark:border-slate-700 rounded-lg max-w-2xl w-full p-5 sm:p-6 space-y-5 my-8 max-h-[92vh] overflow-y-auto">
        <div className="flex items-start justify-between gap-3">
          <div>
            <p className="text-xs text-stone-500 dark:text-slate-400">
              {mode === 'assign'
                ? `Assign exam · Level ${exam.levelId}`
                : `Exam progress & camera settings · Level ${exam.levelId}`}
            </p>
            <h2 className="text-lg font-semibold text-stone-900 dark:text-slate-100 mt-0.5">
              {exam.title}
            </h2>
          </div>
          <button
            type="button"
            onClick={() => {
              stopTestCamera();
              onClose();
            }}
            className="p-1.5 text-stone-500 hover:text-stone-900 dark:hover:text-white"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {errorMsg && (
          <div className="p-3 rounded-md bg-rose-50 dark:bg-rose-950/40 border border-rose-300 dark:border-rose-800 text-xs text-rose-900 dark:text-rose-200">
            {errorMsg}
          </div>
        )}
        {localNotice && (
          <div className="p-3 rounded-md bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-300 dark:border-emerald-800 text-xs text-emerald-900 dark:text-emerald-200 flex items-center justify-between gap-2">
            <span className="flex items-center gap-1.5">
              <Check className="w-4 h-4 shrink-0" />
              {localNotice}
            </span>
            <button
              type="button"
              onClick={() => setLocalNotice(null)}
              className="underline text-[11px]"
            >
              Dismiss
            </button>
          </div>
        )}

        {/* Inline Student Record Drawer for Under-18 parentProctorAgreed */}
        {drawerStudent && (
          <div className="p-4 rounded-lg border-2 border-rose-300 dark:border-rose-700 bg-rose-50/50 dark:bg-rose-950/30 space-y-3 text-xs">
            <div className="flex items-start justify-between gap-2">
              <div>
                <p className="font-semibold text-sm text-stone-900 dark:text-slate-100 flex items-center gap-1.5">
                  <UserCheck className="w-4 h-4 text-rose-800 dark:text-rose-300" />
                  Student record: {drawerStudent.displayName || drawerStudent.name}
                </p>
                <p className="text-stone-600 dark:text-slate-400 mt-0.5">
                  {drawerStudent.email}
                  {drawerStudent.ageGroup ? ` · Age group: ${drawerStudent.ageGroup}` : ' · Under 18'}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setStudentRecordDrawerUid(null)}
                className="p-1 text-stone-500 hover:text-stone-900"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-rose-200 dark:border-rose-800/60">
              <div>
                <p className="font-medium text-stone-900 dark:text-slate-100">
                  Parent agreed to exam camera
                </p>
                <p className="text-[11px] text-stone-600 dark:text-slate-400">
                  Turn this on once the parent or guardian agrees to small check-in exam photos.
                </p>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={savingParentConsent}
                  onClick={() =>
                    void handleToggleParentConsent(drawerStudent, !hasParentAgreed(drawerStudent))
                  }
                  className={`px-3.5 py-2 rounded-md text-xs font-semibold border min-h-[38px] ${
                    hasParentAgreed(drawerStudent)
                      ? 'bg-emerald-700 border-emerald-700 text-white hover:bg-emerald-800'
                      : 'bg-white dark:bg-slate-800 border-stone-300 dark:border-slate-600 text-stone-900 dark:text-slate-100 hover:bg-stone-50'
                  }`}
                >
                  {savingParentConsent
                    ? 'Saving...'
                    : hasParentAgreed(drawerStudent)
                      ? 'Parent agreed: On (click to turn off)'
                      : 'Turn on parent agreement'}
                </button>
                {onOpenStudentRecord && (
                  <button
                    type="button"
                    onClick={() => {
                      stopTestCamera();
                      onClose();
                      onOpenStudentRecord(drawerStudent.uid);
                    }}
                    className="inline-flex items-center gap-1 px-3 py-2 border border-stone-300 dark:border-slate-600 rounded-md text-xs font-medium text-stone-700 dark:text-slate-200 hover:bg-stone-50 dark:hover:bg-slate-800 min-h-[38px]"
                  >
                    <ExternalLink className="w-3.5 h-3.5" />
                    Full record
                  </button>
                )}
              </div>
            </div>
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
              <div className="p-3 rounded-md bg-amber-50 dark:bg-amber-950/40 border border-amber-300 dark:border-amber-800 text-xs text-amber-950 dark:text-amber-100 space-y-2">
                <div className="flex items-start gap-2">
                  <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>
                    {under18MissingConsent.length} under-18 student(s) do not have parent camera
                    agreement turned on yet. Open each student&apos;s record below to turn it on, or
                    allow no camera for them.
                  </span>
                </div>
                <div className="flex flex-wrap gap-1.5 pl-6">
                  {under18MissingConsent.map((s) => (
                    <button
                      key={s.uid}
                      type="button"
                      onClick={() => setStudentRecordDrawerUid(s.uid)}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-amber-400 dark:border-amber-700 bg-white dark:bg-slate-900 text-amber-950 dark:text-amber-100 font-medium hover:bg-amber-100 dark:hover:bg-slate-800"
                    >
                      <UserCheck className="w-3.5 h-3.5" />
                      {s.displayName || s.name}: Open record
                    </button>
                  ))}
                </div>
              </div>
            )}

            {/* CLEAR BOX: CAMERA AND SAFETY (NOT HIDDEN UNDER ADVANCED) */}
            <section className="p-4 rounded-lg border-2 border-stone-300 dark:border-slate-600 bg-stone-50/70 dark:bg-slate-800/50 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="text-sm font-semibold text-stone-900 dark:text-slate-100 flex items-center gap-2">
                    <Camera className="w-4 h-4 text-rose-800 dark:text-rose-300" />
                    Camera and safety
                  </h3>
                  <p className="text-xs text-stone-600 dark:text-slate-400 mt-0.5">
                    Choose whether students use a camera and how closely the exam checks screen exits.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => (testCamOpen ? stopTestCamera() : void handleOpenTestCamera())}
                  className="inline-flex items-center gap-1.5 px-3 py-2 border border-stone-300 dark:border-slate-600 bg-white dark:bg-slate-900 hover:bg-stone-100 dark:hover:bg-slate-800 rounded-md text-xs font-semibold text-stone-800 dark:text-slate-100 min-h-[38px]"
                >
                  <Camera className="w-3.5 h-3.5" />
                  {testCamOpen ? 'Close camera test' : 'Test my camera'}
                </button>
              </div>

              {/* Teacher Test My Camera preview (never saved!) */}
              {testCamOpen && (
                <div className="p-3 rounded-md border border-stone-300 dark:border-slate-600 bg-white dark:bg-slate-900 space-y-2">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-semibold text-stone-900 dark:text-slate-100">
                      Teacher camera preview (nothing is saved)
                    </span>
                    <button
                      type="button"
                      onClick={stopTestCamera}
                      className="text-stone-500 hover:text-stone-900 dark:hover:text-white underline"
                    >
                      Stop camera
                    </button>
                  </div>
                  {testCamError ? (
                    <p className="text-xs text-rose-700 dark:text-rose-300">{testCamError}</p>
                  ) : (
                    <div className="flex flex-col sm:flex-row items-center gap-3">
                      <video
                        ref={testVideoRef}
                        muted
                        playsInline
                        autoPlay
                        className="w-48 h-36 rounded-md bg-black object-cover border border-stone-300 dark:border-slate-700"
                      />
                      <p className="text-xs text-stone-600 dark:text-slate-400 leading-relaxed">
                        {testCamLoading
                          ? 'Opening your camera...'
                          : 'This is how students check their camera before the exam starts. No photo is saved from this test.'}
                      </p>
                    </div>
                  )}
                </div>
              )}

              {/* Camera: 3 BIG BUTTONS */}
              <div className="space-y-1.5">
                <span className="block text-xs font-semibold text-stone-800 dark:text-slate-200">
                  Camera
                </span>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                  {CAMERA_MODE_OPTIONS.map((opt) => {
                    const active = cameraMode === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => setCameraMode(opt.id)}
                        className={`text-left p-3.5 rounded-lg border-2 transition-colors min-h-[78px] ${
                          active
                            ? 'border-rose-800 bg-rose-50/80 dark:bg-rose-950/50 dark:border-rose-500'
                            : 'border-stone-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:border-stone-400 dark:hover:border-slate-500'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-sm font-semibold text-stone-900 dark:text-slate-100">
                            {opt.label}
                          </span>
                          {active && (
                            <Check className="w-4 h-4 text-rose-800 dark:text-rose-300 shrink-0" />
                          )}
                        </div>
                        <p className="text-xs text-stone-600 dark:text-slate-400 mt-1 leading-snug">
                          {opt.desc}
                        </p>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Safety level: Standard / Strict / Live on Zoom */}
              <div className="space-y-1.5">
                <span className="block text-xs font-semibold text-stone-800 dark:text-slate-200">
                  Safety level
                </span>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                  {SAFETY_LEVEL_OPTIONS.map((opt) => {
                    const active = proctorLevel === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => setProctorLevel(opt.id)}
                        className={`text-left p-3 rounded-md border transition-colors ${
                          active
                            ? 'border-rose-800 bg-rose-50/70 dark:bg-rose-950/40 dark:border-rose-500'
                            : 'border-stone-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:border-stone-400'
                        }`}
                      >
                        <div className="text-xs font-semibold text-stone-900 dark:text-slate-100">
                          {opt.label}
                        </div>
                        <p className="text-[11px] text-stone-600 dark:text-slate-400 mt-0.5 leading-snug">
                          {opt.desc}
                        </p>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Number of photos: 6 or 12 */}
              {cameraMode !== 'off' && (
                <div className="space-y-1.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-stone-800 dark:text-slate-200">
                      Number of photos per student
                    </span>
                    <span className="text-[11px] text-stone-500 dark:text-slate-400">
                      Small check-in photos (deleted after 30 days)
                    </span>
                  </div>
                  <div className="grid grid-cols-2 gap-2.5">
                    {([6, 12] as const).map((count) => {
                      const disabled = count === 12 && forcedSixPhotos;
                      const active = effectiveAssignPhotos === count;
                      return (
                        <button
                          key={count}
                          type="button"
                          disabled={disabled}
                          onClick={() => setRequestedMaxPhotos(count)}
                          className={`px-3.5 py-2.5 rounded-md border text-xs font-semibold text-left transition-colors disabled:opacity-45 ${
                            active
                              ? 'border-rose-800 bg-rose-50/80 dark:bg-rose-950/40 text-rose-900 dark:text-rose-200 dark:border-rose-500'
                              : 'border-stone-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-stone-800 dark:text-slate-200'
                          }`}
                        >
                          {count} photos
                          <span className="block text-[11px] font-normal text-stone-500 dark:text-slate-400 mt-0.5">
                            {count === 6
                              ? 'Lighter storage (auto-used when >40 students have exams that day)'
                              : 'More checkpoints during longer exams'}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                  {forcedSixPhotos && (
                    <p className="text-[11px] text-amber-800 dark:text-amber-200">
                      More than 40 students have exams on this day ({totalStudentsOnChosenDay} total),
                      so 6 photos per student is used automatically.
                    </p>
                  )}
                </div>
              )}
            </section>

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
                  No classes could be loaded from Firebase right now (if the daily read limit is full,
                  classes will reappear after it resets at midnight Pacific).
                </p>
              )}
            </div>

            {/* Students Picker (with under-18 status + Allow no camera & private reason) */}
            <div className="space-y-1.5">
              <div className="flex items-center justify-between text-xs">
                <span className="font-medium text-stone-700 dark:text-slate-300">
                  {showAllLevels ? 'All active students' : 'Same-level students'} (
                  {selectedStudentIds.length} selected)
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
              <div className="border border-stone-200 dark:border-slate-700 rounded-md max-h-56 overflow-y-auto divide-y divide-stone-100 dark:divide-slate-800">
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
                    const isExc = cameraExcIds.includes(s.uid);
                    const minor = isStudentUnder18(s);
                    const parentOk = hasParentAgreed(s);
                    return (
                      <div key={s.uid} className="px-3 py-2.5 space-y-1.5 text-xs">
                        <div className="flex flex-wrap items-center justify-between gap-2">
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
                            {minor && (
                              <span
                                className={`text-[10px] font-semibold px-1.5 py-0.5 rounded border ${
                                  parentOk
                                    ? 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-800 dark:text-emerald-200 border-emerald-300 dark:border-emerald-700'
                                    : 'bg-amber-50 dark:bg-amber-950/40 text-amber-800 dark:text-amber-200 border-amber-300 dark:border-amber-700'
                                }`}
                              >
                                Under 18 · {parentOk ? 'Parent agreed' : 'Parent not agreed'}
                              </span>
                            )}
                          </label>

                          <div className="flex flex-wrap items-center gap-2">
                            {minor && (
                              <button
                                type="button"
                                onClick={() => setStudentRecordDrawerUid(s.uid)}
                                className="text-[11px] font-medium text-rose-800 dark:text-rose-300 hover:underline"
                              >
                                Student record
                              </button>
                            )}
                            {checked && cameraMode !== 'off' && (
                              <label className="flex items-center gap-1 text-[11px] text-stone-600 dark:text-slate-400 cursor-pointer">
                                <input
                                  type="checkbox"
                                  checked={isExc}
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
                        </div>

                        {checked && cameraMode !== 'off' && isExc && (
                          <div className="pl-6">
                            <input
                              type="text"
                              value={assignCamReasonByStudent[s.uid] || ''}
                              onChange={(e) =>
                                setAssignCamReasonByStudent((prev) => ({
                                  ...prev,
                                  [s.uid]: e.target.value,
                                }))
                              }
                              placeholder="Private reason for teachers (never shown to students)..."
                              className="w-full px-2.5 py-1.5 border border-stone-300 dark:border-slate-600 rounded text-[11px] bg-white dark:bg-slate-800"
                            />
                          </div>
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
                    Student&apos;s time ({studentDisplayZone.split('/').pop()?.replace('_', ' ')})
                  </span>
                  <span>{opensZones.student}</span>
                  <span className="block text-stone-500">→ {closesZones.student}</span>
                </div>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3 text-xs">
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

            {/* Final confirmation summary (clearly shows camera & safety choice) */}
            <div className="p-3.5 rounded-md bg-rose-50/70 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-800 text-xs text-stone-800 dark:text-slate-200 space-y-1">
              <div>
                <strong>Summary:</strong> {exam.title} · {selectedStudentIds.length} student(s) ·{' '}
                {durationMinutes} min · {attemptsAllowed} attempt(s)
              </div>
              <div>
                Opens {opensZones.myanmar} MMT → Closes {closesZones.myanmar} MMT
              </div>
              <div className="font-semibold text-rose-900 dark:text-rose-200">
                Camera: {formatCameraModeLabel(cameraMode)}
                {cameraMode !== 'off' ? ` (${effectiveAssignPhotos} photos)` : ''} · Safety:{' '}
                {formatProctorLevelLabel(proctorLevel)}
                {cameraExcIds.length > 0 ? ` · ${cameraExcIds.length} no-camera exception(s)` : ''}
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-2 border-t border-stone-200 dark:border-slate-700">
              <button
                type="button"
                onClick={() => {
                  stopTestCamera();
                  onClose();
                }}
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
            {/* Editable Camera & Safety settings after assigning (affects new attempts only) */}
            <div className="p-4 rounded-lg bg-stone-50 dark:bg-slate-800/60 border border-stone-200 dark:border-slate-700 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="text-sm font-semibold text-stone-900 dark:text-slate-100 flex items-center gap-1.5">
                    <Camera className="w-4 h-4 text-rose-800 dark:text-rose-300" />
                    Camera and safety
                  </h3>
                  <p className="text-[11px] text-stone-500 dark:text-slate-400">
                    Current: Camera {formatCameraModeLabel(assignment.cameraMode)}
                    {assignment.cameraMode !== 'off'
                      ? ` (${assignment.maxPhotosPerAttempt} photos)`
                      : ''}{' '}
                    · Safety: {formatProctorLevelLabel(assignment.proctorLevel)}. Changes affect only
                    new attempts.
                  </p>
                </div>
              </div>

              <div className="grid grid-cols-3 gap-2">
                {CAMERA_MODE_OPTIONS.map((opt) => {
                  const active = editCameraMode === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => setEditCameraMode(opt.id)}
                      className={`p-2.5 rounded-md border text-left text-xs transition-colors ${
                        active
                          ? 'border-rose-800 bg-rose-50 dark:bg-rose-950/40 text-rose-900 dark:text-rose-200 font-semibold dark:border-rose-500'
                          : 'border-stone-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-stone-700 dark:text-slate-300'
                      }`}
                    >
                      <div>{opt.label}</div>
                      <div className="text-[10px] font-normal text-stone-500 dark:text-slate-400 mt-0.5">
                        {opt.desc}
                      </div>
                    </button>
                  );
                })}
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                <div className="flex flex-wrap items-center gap-2 text-xs">
                  <select
                    value={editProctorLevel}
                    onChange={(e) => setEditProctorLevel(e.target.value as ExamProctorLevel)}
                    className="px-2.5 py-1.5 border border-stone-300 dark:border-slate-600 rounded bg-white dark:bg-slate-900 text-xs"
                  >
                    <option value="standard">Safety: Standard</option>
                    <option value="strict">Safety: Strict</option>
                    <option value="live_supervised">Safety: Live on Zoom</option>
                  </select>
                  {editCameraMode !== 'off' && (
                    <select
                      value={editMaxPhotos}
                      onChange={(e) => setEditMaxPhotos(Number(e.target.value) === 6 ? 6 : 12)}
                      className="px-2.5 py-1.5 border border-stone-300 dark:border-slate-600 rounded bg-white dark:bg-slate-900 text-xs"
                    >
                      <option value={6}>6 photos</option>
                      <option value={12}>12 photos</option>
                    </select>
                  )}
                </div>

                <button
                  type="button"
                  disabled={busy}
                  onClick={async () => {
                    setBusy(true);
                    setErrorMsg(null);
                    try {
                      await updateExamAssignmentSettings({
                        assignmentId: assignment.id,
                        cameraMode: editCameraMode,
                        proctorLevel: editProctorLevel,
                        maxPhotosPerAttempt: editCameraMode === 'off' ? 0 : editMaxPhotos,
                      });
                      await onSaved(
                        `Updated camera setting to ${formatCameraModeLabel(editCameraMode)} (applies to new attempts).`
                      );
                      setLocalNotice(
                        `Camera setting updated to ${formatCameraModeLabel(editCameraMode)}. Changes affect only new attempts.`
                      );
                    } catch (err) {
                      setErrorMsg(
                        err instanceof Error ? err.message : 'Could not update camera setting.'
                      );
                    } finally {
                      setBusy(false);
                    }
                  }}
                  className="px-3.5 py-1.5 bg-rose-800 hover:bg-rose-900 disabled:opacity-50 text-white rounded text-xs font-medium min-h-[34px]"
                >
                  Save camera setting
                </button>
              </div>
            </div>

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
                const minor = isStudentUnder18(st);
                const parentOk = hasParentAgreed(st);
                const savedPrivateReason = camReasonByStudent[uid] || '';

                return (
                  <div
                    key={uid}
                    className="p-3 flex flex-wrap items-center justify-between gap-2 text-xs"
                  >
                    <div className="space-y-0.5">
                      <div className="flex flex-wrap items-center gap-1.5 font-medium text-stone-900 dark:text-slate-100">
                        <span>{st?.displayName || st?.name || uid.slice(0, 10)}</span>
                        {minor && (
                          <button
                            type="button"
                            onClick={() => setStudentRecordDrawerUid(uid)}
                            className={`text-[10px] font-semibold px-1.5 py-0.5 rounded border hover:underline ${
                              parentOk
                                ? 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-800 dark:text-emerald-200 border-emerald-300 dark:border-emerald-700'
                                : 'bg-amber-50 dark:bg-amber-950/40 text-amber-800 dark:text-amber-200 border-amber-300 dark:border-amber-700'
                            }`}
                          >
                            Under 18 · {parentOk ? 'Parent agreed' : 'Parent not agreed'} (record)
                          </button>
                        )}
                      </div>
                      <div className={`font-medium ${tone}`}>
                        {label}
                        {extraMin > 0 ? ` · +${extraMin}m` : ''}
                        {extraAtt > 0 ? ` · +${extraAtt} attempt` : ''}
                        {camExc ? ' · No camera allowed' : ''}
                      </div>
                      {camExc && savedPrivateReason && (
                        <div className="text-[11px] text-stone-500 dark:text-slate-400">
                          Private reason: {savedPrivateReason}
                        </div>
                      )}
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
                              className="w-32 px-2 py-1 border border-stone-300 dark:border-slate-600 rounded text-[11px] bg-white dark:bg-slate-800"
                            />
                          )}
                          <button
                            type="button"
                            disabled={busy}
                            onClick={async () => {
                              setBusy(true);
                              const privateReason = (camReasonByStudent[uid] || '').trim();
                              await setStudentCameraException(assignment, uid, !camExc, {
                                reason: privateReason,
                                actorUid,
                                actorEmail,
                                actorRole,
                                latestAttempt: latestAttempt || null,
                              });
                              if (!camExc) {
                                savePrivateCameraExceptionReason(assignment.id, uid, privateReason);
                              } else {
                                clearPrivateCameraExceptionReason(assignment.id, uid);
                              }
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
                            {camExc ? 'Require cam' : 'Allow no camera'}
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
              Camera exceptions store only a yes/no flag on the assignment; private reasons are kept
              strictly for teachers.
            </p>
          </div>
        ) : null}
      </div>
    </div>
  );
};
