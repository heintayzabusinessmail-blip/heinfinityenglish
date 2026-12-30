import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Camera,
  Check,
  Clock,
  FileCheck2,
  RefreshCw,
  ShieldCheck,
  Volume2,
} from 'lucide-react';
import type {
  ExamAssignmentDoc,
  ExamAttemptDoc,
  ExamContentChunkDoc,
  ExamResultDoc,
  ExamStudentItem,
} from '../../types/exam';
import {
  loadExamContentChunksForStudent,
  loadStudentExamPortalData,
  startOrResumeStudentAttempt,
  timestampToMs,
} from '../../services/examService';
import { detectInAppBrowser, playSoundCheckTone } from '../../utils/proctorEngine';
import { isFirestoreQuotaError } from '../../firebase/config';
import { ExamTakingScreen } from './ExamTakingScreen';
import { ExamResultView } from './ExamResultView';

interface StudentExamsWorkspaceProps {
  studentUid: string;
  studentName: string;
  onPracticeWeakPoint?: (unitTag?: string) => void;
  onOpenCountChange?: (count: number) => void;
}

const EXAM_TYPE_LABELS: Record<ExamAssignmentDoc['examType'], string> = {
  unit_progress: 'Unit Progress Test',
  mid_term: 'Mid-Term Exam',
  final: 'Final Exam',
};

function formatDateTime(ms: number): string {
  if (!ms) return '-';
  return new Date(ms).toLocaleString([], {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export const StudentExamsWorkspace: React.FC<StudentExamsWorkspaceProps> = ({
  studentUid,
  studentName,
  onPracticeWeakPoint,
  onOpenCountChange,
}) => {
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [assignments, setAssignments] = useState<ExamAssignmentDoc[]>([]);
  const [attempts, setAttempts] = useState<ExamAttemptDoc[]>([]);
  const [results, setResults] = useState<ExamResultDoc[]>([]);

  // Active pre-exam check flow
  const [prepAssignment, setPrepAssignment] = useState<ExamAssignmentDoc | null>(null);
  const [prepStep, setPrepStep] = useState<1 | 2>(1);
  const [soundTested, setSoundTested] = useState(false);
  const [cameraVerified, setCameraVerified] = useState(false);
  const [cameraCheckError, setCameraCheckError] = useState<string | null>(null);
  const [rulesAccepted, setRulesAccepted] = useState(false);
  const [startingExam, setStartingExam] = useState(false);
  const [startError, setStartError] = useState<string | null>(null);

  // Active exam runner session
  const [activeSession, setActiveSession] = useState<{
    assignment: ExamAssignmentDoc;
    attempt: ExamAttemptDoc;
    deviceConflict: boolean;
    chunks: ExamContentChunkDoc[];
    items: ExamStudentItem[];
  } | null>(null);

  // Active result detail
  const [selectedResult, setSelectedResult] = useState<ExamResultDoc | null>(null);

  const isInAppBrowser = useMemo(() => detectInAppBrowser(), []);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await loadStudentExamPortalData(studentUid);
      setAssignments(data.assignments);
      setAttempts(data.attempts);
      setResults(data.results);
    } catch (err) {
      if (isFirestoreQuotaError(err)) {
        setError(
          'Exams are temporarily unavailable because the daily database read limit is full. It resets automatically at midnight Pacific time—please try again later.'
        );
      } else {
        setError(err instanceof Error ? err.message : 'Could not load exams right now.');
      }
    } finally {
      setLoading(false);
    }
  }, [studentUid]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  // Categorise assignments into Open now / Coming up / Finished
  const { openNow, comingUp, finished } = useMemo(() => {
    const now = Date.now();
    const open: ExamAssignmentDoc[] = [];
    const upcoming: ExamAssignmentDoc[] = [];
    const done: ExamAssignmentDoc[] = [];

    assignments.forEach((asg) => {
      const opensMs = timestampToMs(asg.opensAt);
      const closesMs = timestampToMs(asg.closesAt);
      const myAttempts = attempts.filter((a) => a.examId === asg.examId);
      const inProgress = myAttempts.find((a) => a.status === 'in_progress');
      const submittedCount = myAttempts.filter((a) => a.status === 'submitted').length;
      const maxAllowed =
        asg.attemptsAllowed + (asg.extraAttemptsByStudent?.[studentUid] || 0);

      if (asg.status === 'closed' || asg.status === 'archived') {
        done.push(asg);
      } else if (now < opensMs) {
        upcoming.push(asg);
      } else if (now > closesMs && !inProgress) {
        done.push(asg);
      } else if (!inProgress && submittedCount >= maxAllowed) {
        done.push(asg);
      } else {
        open.push(asg);
      }
    });

    return { openNow: open, comingUp: upcoming, finished: done };
  }, [assignments, attempts, studentUid]);

  useEffect(() => {
    onOpenCountChange?.(openNow.length);
  }, [openNow.length, onOpenCountChange]);

  const handleOpenPrep = (asg: ExamAssignmentDoc) => {
    setPrepAssignment(asg);
    setPrepStep(1);
    setSoundTested(false);
    setCameraVerified(false);
    setCameraCheckError(null);
    setRulesAccepted(false);
    setStartError(null);
  };

  const handleTestCamera = async () => {
    setCameraCheckError(null);
    try {
      if (!navigator.mediaDevices?.getUserMedia) {
        setCameraCheckError('This browser does not support camera checks.');
        return;
      }
      const stream = await navigator.mediaDevices.getUserMedia({ video: true, audio: false });
      stream.getTracks().forEach((t) => t.stop());
      setCameraVerified(true);
    } catch {
      setCameraCheckError(
        'Camera permission was denied or no camera was found. Please allow camera access or ask your teacher.'
      );
    }
  };

  const handleLaunchExam = async () => {
    if (!prepAssignment) return;
    setStartingExam(true);
    setStartError(null);
    try {
      const started = await startOrResumeStudentAttempt({
        assignment: prepAssignment,
        studentUid,
        studentName,
        existingAttempts: attempts,
        essayTopicCount: 2,
        proctorConsented: rulesAccepted,
      });

      const content = await loadExamContentChunksForStudent(prepAssignment.contentChunkIds);
      if (content.items.length === 0) {
        throw new Error('Exam questions could not be loaded. Please ask your teacher.');
      }

      setPrepAssignment(null);
      setActiveSession({
        assignment: prepAssignment,
        attempt: started.attempt,
        deviceConflict: started.deviceConflict,
        chunks: content.chunks,
        items: content.items,
      });
    } catch (err) {
      setStartError(
        err instanceof Error
          ? err.message
          : 'Could not start the exam. Please check your connection and try again.'
      );
    } finally {
      setStartingExam(false);
    }
  };

  // Full-screen exam runner
  if (activeSession) {
    return (
      <ExamTakingScreen
        assignment={activeSession.assignment}
        initialAttempt={activeSession.attempt}
        initialDeviceConflict={activeSession.deviceConflict}
        chunks={activeSession.chunks}
        items={activeSession.items}
        onExitToPortal={() => {
          setActiveSession(null);
          void loadData();
        }}
      />
    );
  }

  // Returned exam result view
  if (selectedResult) {
    return (
      <ExamResultView
        result={selectedResult}
        onBack={() => setSelectedResult(null)}
        onPracticeWeakPoint={onPracticeWeakPoint}
      />
    );
  }

  // Pre-exam 2-step calm check before entering
  if (prepAssignment) {
    const hasCamException = prepAssignment.cameraExceptionsByStudent?.[studentUid] === true;
    const requiresCameraCheck = prepAssignment.cameraMode === 'required' && !hasCamException;
    const extraMin = prepAssignment.extraMinutesByStudent?.[studentUid] || 0;
    const totalMin = prepAssignment.durationMinutes + extraMin;
    const existingInProgress = attempts.find(
      (a) => a.examId === prepAssignment.examId && a.status === 'in_progress'
    );

    return (
      <div className="max-w-2xl mx-auto space-y-6">
        <button
          type="button"
          onClick={() => setPrepAssignment(null)}
          className="text-sm font-medium text-stone-600 hover:text-stone-900 min-h-[38px]"
        >
          ← Back to My Exams
        </button>

        <div className="bg-white border border-stone-200 rounded-lg p-6 space-y-6">
          <div>
            <p className="text-xs text-stone-500">
              {EXAM_TYPE_LABELS[prepAssignment.examType]} · Level {prepAssignment.levelId} · Step {prepStep} of 2
            </p>
            <h2 className="text-xl font-semibold text-stone-900 mt-1">{prepAssignment.title}</h2>
          </div>

          {isInAppBrowser && (
            <div className="p-4 border border-amber-300 bg-amber-50 rounded-md text-sm text-amber-950 flex gap-3">
              <AlertTriangle className="w-5 h-5 shrink-0 mt-0.5 text-amber-700" />
              <div>
                <p className="font-medium">Open in Chrome or Safari for the safest exam</p>
                <p className="text-xs mt-1">
                  In-app browsers (such as Messenger or Viber) can close unexpectedly. Please copy
                  this link and open it in Chrome or Safari before starting.
                </p>
              </div>
            </div>
          )}

          {prepStep === 1 ? (
            <div className="space-y-5">
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-4 py-4 border-y border-stone-200 text-sm">
                <div>
                  <p className="text-xs text-stone-500">Time allowed</p>
                  <p className="font-semibold tabular-nums mt-0.5">{totalMin} minutes</p>
                </div>
                <div>
                  <p className="text-xs text-stone-500">Structure</p>
                  <p className="font-semibold tabular-nums mt-0.5">
                    {prepAssignment.partCount} parts · {prepAssignment.itemCount} items
                  </p>
                </div>
                <div>
                  <p className="text-xs text-stone-500">Pass mark</p>
                  <p className="font-semibold tabular-nums mt-0.5">{prepAssignment.passMarkPct}%</p>
                </div>
              </div>

              {/* Sound check */}
              <div className="flex flex-wrap items-center justify-between gap-3 p-4 border border-stone-200 rounded-md">
                <div>
                  <p className="text-sm font-medium text-stone-900">Audio check</p>
                  <p className="text-xs text-stone-500 mt-0.5">
                    Make sure you can hear the listening recording clearly.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    playSoundCheckTone();
                    setSoundTested(true);
                  }}
                  className="inline-flex items-center gap-2 px-4 py-2 border border-stone-300 hover:bg-stone-50 rounded-md text-sm font-medium min-h-[44px]"
                >
                  <Volume2 className="w-4 h-4" />
                  {soundTested ? 'Sound checked' : 'Test my sound'}
                </button>
              </div>

              {/* Camera check (if required & no exception) */}
              {requiresCameraCheck ? (
                <div className="p-4 border border-stone-200 rounded-md space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <p className="text-sm font-medium text-stone-900">Camera check (required)</p>
                      <p className="text-xs text-stone-500 mt-0.5">
                        A small check-in photo is taken quietly during the exam for your teacher only.
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={handleTestCamera}
                      className="inline-flex items-center gap-2 px-4 py-2 border border-stone-300 hover:bg-stone-50 rounded-md text-sm font-medium min-h-[44px]"
                    >
                      <Camera className="w-4 h-4" />
                      {cameraVerified ? 'Camera ready' : 'Check camera'}
                    </button>
                  </div>
                  {cameraCheckError && (
                    <p className="text-xs text-rose-700 font-medium">{cameraCheckError}</p>
                  )}
                </div>
              ) : hasCamException && prepAssignment.cameraMode === 'required' ? (
                <p className="text-xs text-stone-500">
                  Your teacher has set a camera exception for your account. No camera check is needed.
                </p>
              ) : null}

              <div className="flex justify-end">
                <button
                  type="button"
                  disabled={requiresCameraCheck && !cameraVerified}
                  onClick={() => setPrepStep(2)}
                  className="px-5 py-2.5 bg-rose-800 hover:bg-rose-900 disabled:opacity-50 text-white rounded-md text-sm font-medium min-h-[48px]"
                >
                  Next: Exam rules →
                </button>
              </div>
            </div>
          ) : (
            <div className="space-y-5">
              <div className="p-4 bg-stone-50 border border-stone-200 rounded-md space-y-3 text-sm text-stone-800 leading-relaxed">
                <div className="flex items-center gap-2 font-semibold text-stone-900">
                  <ShieldCheck className="w-4 h-4 text-rose-800" />
                  <span>Exam Rules · စာမေးပွဲစည်းကမ်းများ</span>
                </div>
                <ul className="list-disc pl-5 space-y-1.5 text-sm">
                  <li>
                    Complete this exam on your own without outside help, notes, or translators.
                    <br />
                    <span className="text-xs text-stone-600">
                      ဤစာမေးပွဲကို မှတ်စုများ၊ ဘာသာပြန်ကိရိယာများနှင့် အခြားသူအကူအညီမပါဘဲ ကိုယ်တိုင်ဖြေဆိုပါ။
                    </span>
                  </li>
                  <li>
                    Stay on the exam page until you submit. Leaving the page is recorded for your teacher.
                    <br />
                    <span className="text-xs text-stone-600">
                      စာမေးပွဲမပြီးမချင်း ဤစာမျက်နှာမှ မထွက်ပါနှင့်။ စာမျက်နှာမှထွက်ခွာပါက ဆရာ/ဆရာမထံ မှတ်တမ်းတင်ထားမည်ဖြစ်သည်။
                    </span>
                  </li>
                  <li>
                    Your answers save automatically. If your internet drops, keep working — they stay safe on your device.
                    <br />
                    <span className="text-xs text-stone-600">
                      အဖြေများကို အလိုအလျောက်သိမ်းဆည်းပေးပါသည်။ အင်တာနက်ပြတ်တောက်ပါကလည်း စက်ထဲတွင် လုံခြုံစွာသိမ်းထားပေးပါမည်။
                    </span>
                  </li>
                </ul>
              </div>

              <label className="flex items-start gap-3 cursor-pointer p-3 border border-stone-200 rounded-md">
                <input
                  type="checkbox"
                  checked={rulesAccepted}
                  onChange={(e) => setRulesAccepted(e.target.checked)}
                  className="mt-1 w-4 h-4 accent-rose-800"
                />
                <span className="text-sm text-stone-800">
                  I have read the exam rules and agree to do this exam honestly by myself.
                </span>
              </label>

              {startError && (
                <p className="text-sm text-rose-700 font-medium">{startError}</p>
              )}

              <div className="flex items-center justify-between gap-3">
                <button
                  type="button"
                  onClick={() => setPrepStep(1)}
                  className="px-4 py-2.5 border border-stone-300 rounded-md text-sm font-medium min-h-[48px]"
                >
                  Back
                </button>
                <button
                  type="button"
                  disabled={!rulesAccepted || startingExam}
                  onClick={handleLaunchExam}
                  className="px-6 py-2.5 bg-rose-800 hover:bg-rose-900 disabled:opacity-50 text-white rounded-md text-sm font-medium min-h-[48px]"
                >
                  {startingExam
                    ? 'Preparing exam...'
                    : existingInProgress
                      ? 'Continue exam'
                      : 'Start exam now'}
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    );
  }

  // ==================== MAIN STUDENT EXAMS LIST ====================
  return (
    <div className="max-w-4xl mx-auto space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold text-stone-900">My Exams</h1>
          <p className="text-sm text-stone-600 mt-0.5">
            Calm, timed exams assigned for your class and level.
          </p>
        </div>
        <button
          type="button"
          onClick={() => void loadData()}
          disabled={loading}
          className="inline-flex items-center gap-2 px-3.5 py-2 border border-stone-300 bg-white hover:bg-stone-50 rounded-md text-sm font-medium text-stone-700 min-h-[40px]"
        >
          <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
          Refresh
        </button>
      </div>

      {error && (
        <div className="p-4 border border-rose-300 bg-rose-50 rounded-md text-sm text-rose-900">
          {error}
        </div>
      )}

      {loading ? (
        <div className="bg-white border border-stone-200 rounded-lg p-8 text-center text-sm text-stone-500">
          Loading your exams...
        </div>
      ) : assignments.length === 0 && results.length === 0 ? (
        <div className="bg-white border border-stone-200 rounded-lg p-8 text-center space-y-2">
          <FileCheck2 className="w-8 h-8 text-stone-400 mx-auto" />
          <p className="text-sm font-medium text-stone-900">No exams assigned yet</p>
          <p className="text-xs text-stone-500">
            When your teacher schedules a Unit Progress Test, Mid-Term, or Final Exam, it will appear here.
          </p>
        </div>
      ) : (
        <div className="space-y-6">
          {/* Open now */}
          <section className="space-y-3">
            <h2 className="text-sm font-semibold text-stone-700">Open now ({openNow.length})</h2>
            {openNow.length === 0 ? (
              <p className="text-sm text-stone-500 bg-white border border-stone-200 rounded-lg p-5">
                No exams are open right now.
              </p>
            ) : (
              <div className="space-y-3">
                {openNow.map((asg) => {
                  const inProg = attempts.find(
                    (a) => a.examId === asg.examId && a.status === 'in_progress'
                  );
                  const totalMin =
                    asg.durationMinutes + (asg.extraMinutesByStudent?.[studentUid] || 0);
                  return (
                    <div
                      key={asg.id}
                      className="bg-white border border-stone-200 rounded-lg p-5 flex flex-wrap items-center justify-between gap-4"
                    >
                      <div className="space-y-1 min-w-0">
                        <p className="text-xs text-stone-500">
                          {EXAM_TYPE_LABELS[asg.examType]} · {asg.levelId} · {totalMin} min ·{' '}
                          {asg.itemCount} items
                        </p>
                        <h3 className="text-base font-semibold text-stone-900">{asg.title}</h3>
                        <p className="text-xs text-stone-500 flex items-center gap-1.5">
                          <Clock className="w-3.5 h-3.5" />
                          Closes {formatDateTime(timestampToMs(asg.closesAt))}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => handleOpenPrep(asg)}
                        className="px-5 py-2.5 bg-rose-800 hover:bg-rose-900 text-white rounded-md text-sm font-medium min-h-[46px]"
                      >
                        {inProg ? 'Continue exam' : 'Start exam'}
                      </button>
                    </div>
                  );
                })}
              </div>
            )}
          </section>

          {/* Coming up */}
          {comingUp.length > 0 && (
            <section className="space-y-3">
              <h2 className="text-sm font-semibold text-stone-700">Coming up ({comingUp.length})</h2>
              <div className="space-y-2.5">
                {comingUp.map((asg) => (
                  <div
                    key={asg.id}
                    className="bg-white border border-stone-200 rounded-lg p-5 flex flex-wrap items-center justify-between gap-4"
                  >
                    <div className="space-y-1">
                      <p className="text-xs text-stone-500">
                        {EXAM_TYPE_LABELS[asg.examType]} · {asg.levelId} · {asg.durationMinutes} min
                      </p>
                      <h3 className="text-base font-semibold text-stone-900">{asg.title}</h3>
                      <p className="text-xs text-stone-500">
                        Opens {formatDateTime(timestampToMs(asg.opensAt))}
                      </p>
                    </div>
                    <span className="text-xs font-medium text-stone-500">Not open yet</span>
                  </div>
                ))}
              </div>
            </section>
          )}

          {/* Finished & Returned Results */}
          {(finished.length > 0 || results.length > 0) && (
            <section className="space-y-3">
              <h2 className="text-sm font-semibold text-stone-700">Finished exams</h2>
              <div className="bg-white border border-stone-200 rounded-lg divide-y divide-stone-200">
                {finished.map((asg) => {
                  const examAttempts = attempts
                    .filter((a) => a.examId === asg.examId)
                    .sort((a, b) => b.attemptNo - a.attemptNo);
                  const latestAttempt = examAttempts[0];
                  const matchingResult = results.find(
                    (r) =>
                      r.examId === asg.examId &&
                      (!latestAttempt || r.attemptId === latestAttempt.id)
                  ) || results.find((r) => r.examId === asg.examId);

                  return (
                    <div
                      key={asg.id}
                      className="p-5 flex flex-wrap items-center justify-between gap-4"
                    >
                      <div className="space-y-1">
                        <p className="text-xs text-stone-500">
                          {EXAM_TYPE_LABELS[asg.examType]} · {asg.levelId}
                          {latestAttempt?.receiptCode ? ` · Receipt ${latestAttempt.receiptCode}` : ''}
                        </p>
                        <h3 className="text-base font-semibold text-stone-900">{asg.title}</h3>
                        {matchingResult ? (
                          <p className="text-xs font-medium text-emerald-700 flex items-center gap-1 tabular-nums">
                            <Check className="w-3.5 h-3.5" />
                            Returned · {matchingResult.totalScore} / {matchingResult.maxScore} (
                            {matchingResult.scorePct}%)
                          </p>
                        ) : latestAttempt?.status === 'submitted' ? (
                          <p className="text-xs text-stone-500">
                            Submitted · Waiting for teacher marking
                          </p>
                        ) : (
                          <p className="text-xs text-stone-500">Window closed</p>
                        )}
                      </div>
                      {matchingResult && (
                        <button
                          type="button"
                          onClick={() => setSelectedResult(matchingResult)}
                          className="px-4 py-2 border border-stone-300 hover:bg-stone-50 text-stone-800 rounded-md text-sm font-medium min-h-[42px]"
                        >
                          View result
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>
            </section>
          )}
        </div>
      )}

      <p className="text-center text-xs text-stone-500 pt-4 pb-2">Heinfinity English · Say it out loud.</p>
    </div>
  );
};
