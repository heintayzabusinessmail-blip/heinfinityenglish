import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  CameraOff,
  Check,
  Clock,
  FilePlus2,
  Lock,
  Plus,
  RefreshCw,
  Shield,
  StopCircle,
  Trash2,
  Unlock,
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
  ExamProctorReportDoc,
  ExamResultDoc,
} from '../../types/exam';
import {
  createExamAssignment,
  createOrSeedSampleExam,
  deleteOldExamProctorPhotos,
  grantStudentExtraAttempt,
  loadExamContentAndKeyForStaff,
  loadStaffExamWorkspaceData,
  setStudentCameraException,
  teacherAddMinutesToAttempt,
  teacherEndAttempt,
  teacherUnlockAttempt,
  timestampToMs,
  updateExamAssignmentStudents,
} from '../../services/examService';
import { ExamMarkingWorkspace } from './ExamMarkingWorkspace';

interface StaffExamsWorkspaceProps {
  actorUid: string;
  actorName: string;
  isOwnerOrAdmin: boolean;
  classes: ClassCohort[];
  enrollments: Enrollment[];
  students: UserProfile[];
  levels: Level[];
}

function normalizeLevelTag(raw: string | undefined, levels: Level[]): string {
  if (!raw) return '';
  const trimmed = raw.trim();
  const match = levels.find(
    (l) =>
      l.id.toLowerCase() === trimmed.toLowerCase() ||
      l.code.toLowerCase() === trimmed.toLowerCase()
  );
  if (match) return match.code.toUpperCase();
  const ceMatch = trimmed.toUpperCase().match(/(A1|A2|B1\+|B1|B2|C1)/);
  return ceMatch ? ceMatch[1] : trimmed.toUpperCase();
}

function toDatetimeLocalValue(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(
    date.getHours()
  )}:${pad(date.getMinutes())}`;
}

export const StaffExamsWorkspace: React.FC<StaffExamsWorkspaceProps> = ({
  actorUid,
  actorName,
  isOwnerOrAdmin,
  classes,
  enrollments,
  students,
  levels,
}) => {
  const [activeTab, setActiveTab] = useState<'exams' | 'marking' | 'monitor'>('exams');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [exams, setExams] = useState<ExamDoc[]>([]);
  const [assignments, setAssignments] = useState<ExamAssignmentDoc[]>([]);
  const [attempts, setAttempts] = useState<ExamAttemptDoc[]>([]);
  const [results, setResults] = useState<ExamResultDoc[]>([]);
  const [reports, setReports] = useState<ExamProctorReportDoc[]>([]);

  // SAMPLE seeding state
  const [seedingSample, setSeedingSample] = useState(false);
  const [sampleErrorStep, setSampleErrorStep] = useState<string | null>(null);

  // Assign exam modal state
  const [assigningExam, setAssigningExam] = useState<ExamDoc | null>(null);
  const [selectedClassId, setSelectedClassId] = useState('');
  const [selectedStudentIds, setSelectedStudentIds] = useState<string[]>([]);
  const [cameraExcStudentIds, setCameraExcStudentIds] = useState<string[]>([]);
  const [opensAtLocal, setOpensAtLocal] = useState('');
  const [closesAtLocal, setClosesAtLocal] = useState('');
  const [durationMinutes, setDurationMinutes] = useState(60);
  const [attemptsAllowed, setAttemptsAllowed] = useState(1);
  const [proctorLevel, setProctorLevel] = useState<ExamProctorLevel>('standard');
  const [cameraMode, setCameraMode] = useState<ExamCameraMode>('off');
  const [showAnswersAfterReturn, setShowAnswersAfterReturn] = useState(false);
  const [savingAssignment, setSavingAssignment] = useState(false);

  // Monitor actions & photo cleanup
  const [monitorBusyId, setMonitorBusyId] = useState<string | null>(null);
  const [cleaningPhotos, setCleaningPhotos] = useState(false);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await loadStaffExamWorkspaceData({ actorUid, isOwnerOrAdmin });
      setExams(data.exams);
      setAssignments(data.assignments);
      setAttempts(data.attempts);
      setResults(data.results);
      setReports(data.reports);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load exams right now.');
    } finally {
      setLoading(false);
    }
  }, [actorUid, isOwnerOrAdmin]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  // Monitor tab: refresh every 60 seconds ONLY when visible (zero live listeners)
  useEffect(() => {
    if (activeTab !== 'monitor') return;
    const timer = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        void loadData();
      }
    }, 60 * 1000);
    return () => window.clearInterval(timer);
  }, [activeTab, loadData]);

  const studentMap = useMemo(() => {
    const map = new Map<string, UserProfile>();
    students.forEach((s) => map.set(s.uid, s));
    return map;
  }, [students]);

  const toMarkCount = useMemo(() => {
    const resultIds = new Set(results.filter((r) => r.markingStatus === 'returned').map((r) => r.attemptId));
    return attempts.filter((a) => a.status === 'submitted' && !resultIds.has(a.id)).length;
  }, [attempts, results]);

  const inProgressAttempts = useMemo(
    () => attempts.filter((a) => a.status === 'in_progress'),
    [attempts]
  );

  // Students eligible for an exam's level
  const getClassStudentIds = useCallback(
    (cls: ClassCohort): string[] => {
      const fromCohort = Array.isArray(cls.studentIds) ? cls.studentIds : [];
      const fromEnroll = enrollments
        .filter((e) => e.classId === cls.id && e.status === 'Active')
        .map((e) => e.studentId);
      return Array.from(new Set([...fromCohort, ...fromEnroll])).filter(Boolean);
    },
    [enrollments]
  );

  const matchingClassesForAssign = useMemo(() => {
    if (!assigningExam) return [];
    const examLvl = normalizeLevelTag(assigningExam.levelId, levels);
    return classes.filter((c) => {
      const clsLvl = normalizeLevelTag(c.levelId, levels);
      if (examLvl && clsLvl && examLvl !== clsLvl) return false;
      if (!isOwnerOrAdmin && !(c.teacherIds || []).includes(actorUid) && c.teacherUid !== actorUid) {
        return false;
      }
      return true;
    });
  }, [assigningExam, classes, levels, isOwnerOrAdmin, actorUid]);

  const eligibleStudentsForAssign = useMemo(() => {
    if (!assigningExam) return [];
    const examLvl = normalizeLevelTag(assigningExam.levelId, levels);
    return students.filter((s) => {
      if (s.role !== 'student' || s.status !== 'Active') return false;
      if (!examLvl) return true;
      const lvlMatches = (s.activeLevelIds || []).some(
        (id) => normalizeLevelTag(id, levels) === examLvl
      );
      if (lvlMatches) return true;
      // Also allow if enrolled in a matching-level class
      return matchingClassesForAssign.some((c) => getClassStudentIds(c).includes(s.uid));
    });
  }, [assigningExam, students, levels, matchingClassesForAssign, getClassStudentIds]);

  const handleSeedSampleExam = async () => {
    setSeedingSample(true);
    setSampleErrorStep(null);
    setNotice(null);
    try {
      const res = await createOrSeedSampleExam({
        actorUid,
        teacherIds: [actorUid],
        levelId: 'B1',
      });
      if (res.errorStep) {
        setSampleErrorStep(res.errorStep);
      } else {
        setNotice(
          'SAMPLE exam ("SAMPLE - do not use · B1 Progress Exam") is ready to assign for testing.'
        );
      }
      await loadData();
    } catch (err) {
      setSampleErrorStep(err instanceof Error ? err.message : 'Failed to create SAMPLE exam.');
    } finally {
      setSeedingSample(false);
    }
  };

  const openAssignModal = (exam: ExamDoc) => {
    setAssigningExam(exam);
    setSelectedClassId('');
    setSelectedStudentIds([]);
    setCameraExcStudentIds([]);
    const now = new Date();
    const closes = new Date(now.getTime() + 7 * 24 * 60 * 60 * 1000);
    setOpensAtLocal(toDatetimeLocalValue(now));
    setClosesAtLocal(toDatetimeLocalValue(closes));
    setDurationMinutes(exam.durationMinutes || 60);
    setAttemptsAllowed(1);
    setProctorLevel('standard');
    setCameraMode('off');
    setShowAnswersAfterReturn(false);
    setNotice(null);
  };

  const handlePickClass = (classId: string) => {
    setSelectedClassId(classId);
    const cls = matchingClassesForAssign.find((c) => c.id === classId);
    if (cls) {
      setSelectedStudentIds(getClassStudentIds(cls));
    }
  };

  const handleCreateAssignment = async () => {
    if (!assigningExam) return;
    if (selectedStudentIds.length === 0) {
      setNotice('Please select at least one student of the matching level.');
      return;
    }
    const opensAt = new Date(opensAtLocal);
    const closesAt = new Date(closesAtLocal);
    if (Number.isNaN(opensAt.getTime()) || Number.isNaN(closesAt.getTime()) || closesAt <= opensAt) {
      setNotice('Close date/time must be after open date/time.');
      return;
    }

    setSavingAssignment(true);
    setNotice(null);
    try {
      const content = await loadExamContentAndKeyForStaff(assigningExam.id);
      const chunkIds = content.chunks.map((c) => c.id);
      if (chunkIds.length === 0) {
        throw new Error('This exam has no question content chunks yet.');
      }

      const cls = matchingClassesForAssign.find((c) => c.id === selectedClassId);
      const teacherIds = Array.from(
        new Set([...(assigningExam.teacherIds || []), actorUid, ...(cls?.teacherIds || [])])
      ).filter(Boolean);

      const created = await createExamAssignment({
        exam: assigningExam,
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
        cameraExceptionStudentIds: cameraExcStudentIds,
      });

      setAssigningExam(null);
      setNotice(
        created.reducedPhotosNotice
          ? 'Exam assigned. More than 40 students have exams on that day, so camera photos are capped at 6 per student to stay within daily limits.'
          : 'Exam assigned successfully.'
      );
      await loadData();
    } catch (err) {
      setNotice(err instanceof Error ? err.message : 'Could not assign exam.');
    } finally {
      setSavingAssignment(false);
    }
  };

  const handleSyncClassStudents = async (asg: ExamAssignmentDoc) => {
    if (!asg.classId) return;
    const cls = classes.find((c) => c.id === asg.classId);
    if (!cls) return;
    const nextIds = getClassStudentIds(cls);
    await updateExamAssignmentStudents(asg.id, nextIds);
    setNotice(`Updated students for "${asg.title}" (${nextIds.length} students).`);
    await loadData();
  };

  const handleCleanupOldPhotos = async () => {
    setCleaningPhotos(true);
    try {
      const count = await deleteOldExamProctorPhotos(30);
      setNotice(
        count > 0
          ? `Deleted ${count} proctor photos older than 30 days.`
          : 'No proctor photos older than 30 days found.'
      );
    } catch (err) {
      setNotice(err instanceof Error ? err.message : 'Could not delete old photos.');
    } finally {
      setCleaningPhotos(false);
    }
  };

  return (
    <div className="max-w-6xl mx-auto space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold text-stone-900">Exams</h1>
          <p className="text-sm text-stone-600 mt-0.5">
            Assign timed Cambridge-style exams, monitor live sessions, and mark papers.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={seedingSample}
            onClick={() => void handleSeedSampleExam()}
            className="inline-flex items-center gap-2 px-3.5 py-2 border border-stone-300 bg-white hover:bg-stone-50 rounded-md text-sm font-medium text-stone-800 min-h-[40px]"
          >
            <FilePlus2 className="w-4 h-4" />
            {seedingSample ? 'Creating SAMPLE...' : 'Create SAMPLE exam'}
          </button>
          <button
            type="button"
            disabled={loading}
            onClick={() => void loadData()}
            className="inline-flex items-center gap-2 px-3.5 py-2 border border-stone-300 bg-white hover:bg-stone-50 rounded-md text-sm font-medium text-stone-700 min-h-[40px]"
          >
            <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
            Refresh
          </button>
        </div>
      </div>

      {/* Tabs */}
      <div className="flex flex-wrap items-center gap-1 border-b border-stone-200">
        {(
          [
            { id: 'exams', label: `All exams (${exams.length})` },
            { id: 'marking', label: `Marking (${toMarkCount})` },
            { id: 'monitor', label: `Live monitor (${inProgressAttempts.length})` },
          ] as const
        ).map((tab) => (
          <button
            key={tab.id}
            type="button"
            onClick={() => setActiveTab(tab.id)}
            className={`px-4 py-2.5 text-sm font-medium border-b-2 transition-colors ${
              activeTab === tab.id
                ? 'border-rose-800 text-rose-900'
                : 'border-transparent text-stone-600 hover:text-stone-900'
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {error && (
        <div className="p-4 border border-rose-300 bg-rose-50 rounded-md text-sm text-rose-900">
          {error}
        </div>
      )}
      {sampleErrorStep && (
        <div className="p-4 border border-amber-300 bg-amber-50 rounded-md text-sm text-amber-950 flex flex-wrap items-center justify-between gap-3">
          <span>
            The SAMPLE exam stayed in draft because saving content/keys failed: {sampleErrorStep}
          </span>
          <button
            type="button"
            onClick={() => void handleSeedSampleExam()}
            className="px-3 py-1.5 bg-amber-800 text-white rounded text-xs font-medium"
          >
            Try again
          </button>
        </div>
      )}
      {notice && (
        <div className="p-3.5 border border-stone-300 bg-stone-50 rounded-md text-sm text-stone-800 flex items-center justify-between gap-2">
          <span className="flex items-center gap-2">
            <Check className="w-4 h-4 text-emerald-700 shrink-0" />
            {notice}
          </span>
          <button type="button" onClick={() => setNotice(null)} className="text-xs underline">
            Dismiss
          </button>
        </div>
      )}

      {/* TAB 1: ALL EXAMS & ASSIGNMENTS */}
      {activeTab === 'exams' && (
        <div className="space-y-6">
          <section className="space-y-3">
            <h2 className="text-sm font-semibold text-stone-700">Exam Library</h2>
            {loading ? (
              <div className="bg-white border border-stone-200 rounded-lg p-6 text-sm text-stone-500">
                Loading exams...
              </div>
            ) : exams.length === 0 ? (
              <div className="bg-white border border-stone-200 rounded-lg p-8 text-center space-y-2">
                <p className="text-sm font-medium text-stone-900">No exams created yet</p>
                <p className="text-xs text-stone-500">
                  Click "Create SAMPLE exam" above to seed the built-in B1 SAMPLE exam and test the complete student-to-teacher workflow.
                </p>
              </div>
            ) : (
              <div className="bg-white border border-stone-200 rounded-lg divide-y divide-stone-200">
                {exams.map((exam) => {
                  const attCount = attempts.filter((a) => a.examId === exam.id).length;
                  return (
                    <div
                      key={exam.id}
                      className="p-5 flex flex-wrap items-center justify-between gap-4"
                    >
                      <div className="space-y-1 min-w-0">
                        <p className="text-xs text-stone-500">
                          Level {exam.levelId} · {exam.partCount} parts · {exam.itemCount} items ·{' '}
                          {exam.totalPoints} pts · {exam.durationMinutes} min · Status: {exam.status}
                          {attCount > 0 ? ` · ${attCount} attempt(s) (locked for editing)` : ''}
                        </p>
                        <h3 className="text-base font-semibold text-stone-900">{exam.title}</h3>
                      </div>
                      <button
                        type="button"
                        onClick={() => openAssignModal(exam)}
                        className="inline-flex items-center gap-1.5 px-4 py-2 bg-rose-800 hover:bg-rose-900 text-white rounded-md text-sm font-medium min-h-[42px]"
                      >
                        <Plus className="w-4 h-4" />
                        Assign
                      </button>
                    </div>
                  );
                })}
              </div>
            )}
          </section>

          {/* Active & Past Assignments */}
          <section className="space-y-3">
            <h2 className="text-sm font-semibold text-stone-700">
              Assigned Exams ({assignments.length})
            </h2>
            {assignments.length === 0 ? (
              <div className="bg-white border border-stone-200 rounded-lg p-6 text-sm text-stone-500">
                No exam assignments yet. Click "Assign" on an exam above to open it for a class or test student.
              </div>
            ) : (
              <div className="space-y-3">
                {assignments.map((asg) => {
                  const asgAttempts = attempts.filter((a) => a.assignmentId === asg.id);
                  return (
                    <div
                      key={asg.id}
                      className="bg-white border border-stone-200 rounded-lg p-5 space-y-3"
                    >
                      <div className="flex flex-wrap items-start justify-between gap-3">
                        <div className="space-y-1">
                          <p className="text-xs text-stone-500">
                            Level {asg.levelId} · {asg.className || 'Selected students'} ·{' '}
                            {asg.studentIds.length} student(s) · Proctor: {asg.proctorLevel} · Camera:{' '}
                            {asg.cameraMode}
                          </p>
                          <h3 className="text-base font-semibold text-stone-900">{asg.title}</h3>
                          <p className="text-xs text-stone-500 tabular-nums">
                            {new Date(timestampToMs(asg.opensAt)).toLocaleString()} →{' '}
                            {new Date(timestampToMs(asg.closesAt)).toLocaleString()} ·{' '}
                            {asg.durationMinutes} min · {asgAttempts.length} attempt(s)
                          </p>
                        </div>
                        {asg.classId && (
                          <button
                            type="button"
                            onClick={() => void handleSyncClassStudents(asg)}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 border border-stone-300 hover:bg-stone-50 rounded text-xs font-medium"
                          >
                            <Users className="w-3.5 h-3.5" />
                            Update students
                          </button>
                        )}
                      </div>

                      {/* Quick student controls: Extra attempt & Camera exception */}
                      {asg.studentIds.length > 0 && (
                        <div className="pt-3 border-t border-stone-200 space-y-1.5">
                          <p className="text-xs font-medium text-stone-600">
                            Assigned students (quick exceptions & retakes)
                          </p>
                          <div className="flex flex-wrap gap-2">
                            {asg.studentIds.slice(0, 12).map((uid) => {
                              const st = studentMap.get(uid);
                              const hasCamExc = asg.cameraExceptionsByStudent?.[uid] === true;
                              const extraAtt = asg.extraAttemptsByStudent?.[uid] || 0;
                              return (
                                <div
                                  key={uid}
                                  className="px-2.5 py-1.5 border border-stone-200 bg-stone-50 rounded text-xs flex items-center gap-2"
                                >
                                  <span className="font-medium text-stone-800">
                                    {st?.displayName || st?.name || uid.slice(0, 8)}
                                  </span>
                                  <button
                                    type="button"
                                    onClick={async () => {
                                      await grantStudentExtraAttempt(asg, uid, 1);
                                      setNotice('Granted +1 extra attempt.');
                                      await loadData();
                                    }}
                                    className="text-[11px] text-rose-800 hover:underline"
                                    title="Allow an extra attempt"
                                  >
                                    +1 attempt{extraAtt > 0 ? ` (${extraAtt})` : ''}
                                  </button>
                                  {asg.cameraMode !== 'off' && (
                                    <button
                                      type="button"
                                      onClick={async () => {
                                        await setStudentCameraException(asg, uid, !hasCamExc);
                                        setNotice(
                                          !hasCamExc
                                            ? 'Camera exception enabled for student (reason can be logged in Teacher Proctor Report).'
                                            : 'Camera exception removed.'
                                        );
                                        await loadData();
                                      }}
                                      className="inline-flex items-center gap-1 text-[11px] text-stone-700 hover:underline"
                                    >
                                      <CameraOff className="w-3 h-3" />
                                      {hasCamExc ? 'Cam exempt' : 'Exempt cam'}
                                    </button>
                                  )}
                                </div>
                              );
                            })}
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </section>

          {/* Owner-only 30-day photo cleanup */}
          {isOwnerOrAdmin && (
            <section className="bg-white border border-stone-200 rounded-lg p-5 flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="text-sm font-semibold text-stone-900">Proctor photo retention</h3>
                <p className="text-xs text-stone-500 mt-0.5">
                  Delete exam check-in photos older than 30 days to keep database storage lean.
                </p>
              </div>
              <button
                type="button"
                disabled={cleaningPhotos}
                onClick={() => void handleCleanupOldPhotos()}
                className="inline-flex items-center gap-2 px-3.5 py-2 border border-stone-300 hover:bg-stone-50 rounded-md text-xs font-medium text-stone-800"
              >
                <Trash2 className="w-3.5 h-3.5" />
                {cleaningPhotos ? 'Cleaning...' : 'Delete exam photos older than 30 days'}
              </button>
            </section>
          )}
        </div>
      )}

      {/* TAB 2: MARKING */}
      {activeTab === 'marking' && (
        <ExamMarkingWorkspace
          exams={exams}
          assignments={assignments}
          attempts={attempts}
          results={results}
          reports={reports}
          actorUid={actorUid}
          actorName={actorName}
          onDataUpdated={() => void loadData()}
        />
      )}

      {/* TAB 3: LIVE MONITOR */}
      {activeTab === 'monitor' && (
        <div className="bg-white border border-stone-200 rounded-lg overflow-hidden">
          <div className="p-4 border-b border-stone-200 flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-semibold text-stone-900">Active Exam Sessions</h2>
              <p className="text-xs text-stone-500">
                Auto-refreshes every 60 seconds while this page is open. Click Refresh anytime.
              </p>
            </div>
            <span className="text-xs text-stone-500 tabular-nums">
              {inProgressAttempts.length} active
            </span>
          </div>

          {inProgressAttempts.length === 0 ? (
            <div className="p-8 text-center text-sm text-stone-500">
              No students are taking an exam right now.
            </div>
          ) : (
            <div className="divide-y divide-stone-200">
              {inProgressAttempts.map((att) => {
                const ex = exams.find((e) => e.id === att.examId);
                const answered = Object.keys(att.answers || {}).length;
                const busy = monitorBusyId === att.id;
                return (
                  <div
                    key={att.id}
                    className="p-4 flex flex-wrap items-center justify-between gap-4 text-sm"
                  >
                    <div className="space-y-0.5">
                      <div className="flex items-center gap-2 font-semibold text-stone-900">
                        <span>{att.studentName}</span>
                        {att.lockedByProctor && (
                          <span className="inline-flex items-center gap-1 text-xs font-medium text-rose-800">
                            <Lock className="w-3.5 h-3.5" /> Locked
                          </span>
                        )}
                      </div>
                      <p className="text-xs text-stone-500 tabular-nums">
                        {ex?.title || att.examId} · {answered} answered · {att.allowedMinutes} min ·
                        Exits: {att.screenExitCount} ({att.totalAwaySeconds}s) · Switches:{' '}
                        {att.deviceSwitchCount}
                      </p>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      {att.lockedByProctor && (
                        <button
                          type="button"
                          disabled={busy}
                          onClick={async () => {
                            setMonitorBusyId(att.id);
                            await teacherUnlockAttempt(att.id);
                            setMonitorBusyId(null);
                            await loadData();
                          }}
                          className="inline-flex items-center gap-1 px-3 py-1.5 bg-emerald-700 hover:bg-emerald-800 text-white rounded text-xs font-medium"
                        >
                          <Unlock className="w-3.5 h-3.5" /> Unlock
                        </button>
                      )}
                      <button
                        type="button"
                        disabled={busy}
                        onClick={async () => {
                          setMonitorBusyId(att.id);
                          await teacherAddMinutesToAttempt(att, 10);
                          setMonitorBusyId(null);
                          await loadData();
                        }}
                        className="inline-flex items-center gap-1 px-3 py-1.5 border border-stone-300 hover:bg-stone-50 rounded text-xs font-medium"
                      >
                        <Clock className="w-3.5 h-3.5" /> +10 min
                      </button>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={async () => {
                          setMonitorBusyId(att.id);
                          await teacherEndAttempt(att.id);
                          setMonitorBusyId(null);
                          await loadData();
                        }}
                        className="inline-flex items-center gap-1 px-3 py-1.5 border border-rose-300 text-rose-800 hover:bg-rose-50 rounded text-xs font-medium"
                      >
                        <StopCircle className="w-3.5 h-3.5" /> End exam
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* ASSIGN EXAM MODAL */}
      {assigningExam && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-white border border-stone-200 rounded-lg max-w-2xl w-full p-6 space-y-5 my-8 max-h-[90vh] overflow-y-auto">
            <div className="flex items-start justify-between gap-3">
              <div>
                <p className="text-xs text-stone-500">Assign Exam · Level {assigningExam.levelId}</p>
                <h2 className="text-lg font-semibold text-stone-900 mt-0.5">
                  {assigningExam.title}
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setAssigningExam(null)}
                className="p-1.5 text-stone-500 hover:text-stone-900"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Class selector */}
            <div className="space-y-2">
              <label className="block text-xs font-medium text-stone-700">
                Assign to a class (copies students of level {assigningExam.levelId})
              </label>
              <select
                value={selectedClassId}
                onChange={(e) => handlePickClass(e.target.value)}
                className="w-full px-3 py-2 border border-stone-300 rounded text-sm bg-white"
              >
                <option value="">-- Choose a class (or pick individual students below) --</option>
                {matchingClassesForAssign.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name} ({getClassStudentIds(c).length} students)
                  </option>
                ))}
              </select>
            </div>

            {/* Student checklist */}
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <label className="text-xs font-medium text-stone-700">
                  Students ({selectedStudentIds.length} selected)
                </label>
                {eligibleStudentsForAssign.length > 0 && (
                  <button
                    type="button"
                    onClick={() =>
                      setSelectedStudentIds(
                        selectedStudentIds.length === eligibleStudentsForAssign.length
                          ? []
                          : eligibleStudentsForAssign.map((s) => s.uid)
                      )
                    }
                    className="text-xs text-rose-800 hover:underline"
                  >
                    {selectedStudentIds.length === eligibleStudentsForAssign.length
                      ? 'Clear all'
                      : 'Select all eligible'}
                  </button>
                )}
              </div>
              <div className="border border-stone-200 rounded max-h-40 overflow-y-auto divide-y divide-stone-100">
                {eligibleStudentsForAssign.length === 0 ? (
                  <p className="p-3 text-xs text-stone-500">
                    No active students matched level {assigningExam.levelId}. You can also assign any active student below.
                  </p>
                ) : (
                  eligibleStudentsForAssign.map((s) => {
                    const checked = selectedStudentIds.includes(s.uid);
                    const hasPriorAttempt = attempts.some(
                      (a) => a.examId === assigningExam.id && a.studentId === s.uid
                    );
                    const camExc = cameraExcStudentIds.includes(s.uid);
                    return (
                      <div key={s.uid} className="px-3 py-2 flex items-center justify-between gap-2 text-xs">
                        <label className="flex items-center gap-2 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={(e) => {
                              setSelectedStudentIds((prev) =>
                                e.target.checked
                                  ? [...prev, s.uid]
                                  : prev.filter((id) => id !== s.uid)
                              );
                            }}
                            className="accent-rose-800"
                          />
                          <span className="font-medium text-stone-800">
                            {s.displayName || s.name || s.email}
                          </span>
                          {hasPriorAttempt && (
                            <span className="text-amber-700">(already attempted — grant +1 attempt if retake)</span>
                          )}
                        </label>
                        {checked && cameraMode !== 'off' && (
                          <label className="flex items-center gap-1 text-[11px] text-stone-600 cursor-pointer">
                            <input
                              type="checkbox"
                              checked={camExc}
                              onChange={(e) =>
                                setCameraExcStudentIds((prev) =>
                                  e.target.checked
                                    ? [...prev, s.uid]
                                    : prev.filter((id) => id !== s.uid)
                                )
                              }
                            />
                            Camera exception
                          </label>
                        )}
                      </div>
                    );
                  })
                )}
              </div>
              {eligibleStudentsForAssign.length === 0 && students.filter((s) => s.role === 'student').length > 0 && (
                <div className="border border-stone-200 rounded max-h-36 overflow-y-auto divide-y divide-stone-100">
                  {students
                    .filter((s) => s.role === 'student' && s.status === 'Active')
                    .map((s) => (
                      <label
                        key={s.uid}
                        className="px-3 py-2 flex items-center gap-2 text-xs cursor-pointer"
                      >
                        <input
                          type="checkbox"
                          checked={selectedStudentIds.includes(s.uid)}
                          onChange={(e) =>
                            setSelectedStudentIds((prev) =>
                              e.target.checked
                                ? [...prev, s.uid]
                                : prev.filter((id) => id !== s.uid)
                            )
                          }
                          className="accent-rose-800"
                        />
                        <span>{s.displayName || s.name || s.email}</span>
                      </label>
                    ))}
                </div>
              )}
            </div>

            {/* Timing & Proctor settings */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
              <div>
                <label className="block font-medium text-stone-700 mb-1">Opens at</label>
                <input
                  type="datetime-local"
                  value={opensAtLocal}
                  onChange={(e) => setOpensAtLocal(e.target.value)}
                  className="w-full px-3 py-2 border border-stone-300 rounded text-sm"
                />
              </div>
              <div>
                <label className="block font-medium text-stone-700 mb-1">Closes at</label>
                <input
                  type="datetime-local"
                  value={closesAtLocal}
                  onChange={(e) => setClosesAtLocal(e.target.value)}
                  className="w-full px-3 py-2 border border-stone-300 rounded text-sm"
                />
              </div>
              <div>
                <label className="block font-medium text-stone-700 mb-1">Duration (minutes)</label>
                <input
                  type="number"
                  min={5}
                  max={300}
                  value={durationMinutes}
                  onChange={(e) => setDurationMinutes(Number(e.target.value) || 60)}
                  className="w-full px-3 py-2 border border-stone-300 rounded text-sm tabular-nums"
                />
              </div>
              <div>
                <label className="block font-medium text-stone-700 mb-1">Attempts allowed</label>
                <input
                  type="number"
                  min={1}
                  max={5}
                  value={attemptsAllowed}
                  onChange={(e) => setAttemptsAllowed(Number(e.target.value) || 1)}
                  className="w-full px-3 py-2 border border-stone-300 rounded text-sm tabular-nums"
                />
              </div>
              <div>
                <label className="block font-medium text-stone-700 mb-1">Proctor level</label>
                <select
                  value={proctorLevel}
                  onChange={(e) => setProctorLevel(e.target.value as ExamProctorLevel)}
                  className="w-full px-3 py-2 border border-stone-300 rounded text-sm bg-white"
                >
                  <option value="standard">Standard (warnings + log)</option>
                  <option value="strict">Strict (locks on 3rd exit)</option>
                  <option value="live_supervised">Live supervised</option>
                </select>
              </div>
              <div>
                <label className="block font-medium text-stone-700 mb-1">Camera mode</label>
                <select
                  value={cameraMode}
                  onChange={(e) => setCameraMode(e.target.value as ExamCameraMode)}
                  className="w-full px-3 py-2 border border-stone-300 rounded text-sm bg-white"
                >
                  <option value="off">Off</option>
                  <option value="optional">Optional</option>
                  <option value="required">Required (with consent & check)</option>
                </select>
              </div>
            </div>

            <label className="flex items-center gap-2 text-xs text-stone-700 cursor-pointer">
              <input
                type="checkbox"
                checked={showAnswersAfterReturn}
                onChange={(e) => setShowAnswersAfterReturn(e.target.checked)}
                className="accent-rose-800"
              />
              Show correct answers and explanations after teacher returns the exam
            </label>

            {cameraExcStudentIds.length > 0 && (
              <p className="text-xs text-stone-500 flex items-center gap-1.5">
                <Shield className="w-3.5 h-3.5 shrink-0" />
                Camera exceptions save only a boolean on the assignment so classmates cannot see private reasons.
              </p>
            )}

            <div className="flex justify-end gap-2.5 pt-2 border-t border-stone-200">
              <button
                type="button"
                onClick={() => setAssigningExam(null)}
                className="px-4 py-2 border border-stone-300 rounded-md text-sm font-medium"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={savingAssignment || selectedStudentIds.length === 0}
                onClick={() => void handleCreateAssignment()}
                className="px-5 py-2 bg-rose-800 hover:bg-rose-900 disabled:opacity-50 text-white rounded-md text-sm font-medium"
              >
                {savingAssignment ? 'Assigning...' : 'Assign exam'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
