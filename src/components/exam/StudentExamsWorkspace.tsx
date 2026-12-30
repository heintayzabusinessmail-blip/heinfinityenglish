import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  AlertTriangle,
  Camera,
  Check,
  Clock,
  Copy,
  FileCheck2,
  RefreshCw,
  RotateCcw,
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
  reloadSingleAssignmentForStudent,
  startOrResumeStudentAttempt,
  timestampToMs,
} from '../../services/examService';
import {
  type CameraDevicePlatform,
  type CameraErrorKind,
  captureCompactProctorPhoto,
  classifyCameraError,
  detectDevicePlatform,
  detectInAppBrowserName,
  playSoundCheckTone,
  stopMediaStream,
} from '../../utils/proctorEngine';
import { isFirestoreQuotaError } from '../../firebase/config';
import { ExamTakingScreen } from './ExamTakingScreen';
import { ExamResultView } from './ExamResultView';

interface StudentExamsWorkspaceProps {
  studentUid: string;
  studentName: string;
  onPracticeWeakPoint?: (unitTag?: string) => void;
  onOpenCountChange?: (count: number) => void;
}

function getExamTypeLabel(t: ExamAssignmentDoc['examType'], isMy: boolean): string {
  if (t === 'mid_term') return isMy ? 'ကာလလယ် စာမေးပွဲ' : 'Mid-Term Exam';
  if (t === 'final') return isMy ? 'အပြီးသတ် စာမေးပွဲ' : 'Final Exam';
  return isMy ? 'ယူနစ် စာမေးပွဲ' : 'Unit Progress Test';
}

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

function getPermissionStepsForDevice(
  platform: CameraDevicePlatform,
  isMy: boolean
): { title: string; steps: string[] } {
  if (platform === 'ios_safari') {
    return isMy
      ? {
          title: 'iPhone Safari မှာ ကင်မရာ ခွင့်ပြုနည်း',
          steps: [
            'Safari လိပ်စာဘားထဲက "aA" (သို့) ဆက်တင်ပုံလေးကို နှိပ်ပါ။',
            '"Website Settings" → "Camera" → "Allow" ကို ရွေးပါ။',
            'ပြီးရင် အောက်က "ပြန်စမ်းမယ်" ခလုတ်ကို နှိပ်ပါ။',
          ],
        }
      : {
          title: 'How to allow camera on iPhone Safari',
          steps: [
            'Tap "aA" (or the page settings icon) in the Safari address bar.',
            'Tap Website Settings → Camera → Allow.',
            'Then tap "Try again" below.',
          ],
        };
  }
  if (platform === 'android_chrome') {
    return isMy
      ? {
          title: 'Android Chrome မှာ ကင်မရာ ခွင့်ပြုနည်း',
          steps: [
            'Chrome အပေါ်ဆုံး ဝဘ်ဆိုက်လိပ်စာဘေးက သော့ခလောက်ပုံ (သို့) ဆက်တင်ပုံလေးကို နှိပ်ပါ။',
            '"Permissions" → "Camera" ကို ဖွင့် (Allow) ပေးပါ။',
            'ပြီးရင် အောက်က "ပြန်စမ်းမယ်" ခလုတ်ကို နှိပ်ပါ။',
          ],
        }
      : {
          title: 'How to allow camera on Android Chrome',
          steps: [
            'Tap the lock or settings icon next to the website address in Chrome.',
            'Tap Permissions → Camera → Allow.',
            'Then tap "Try again" below.',
          ],
        };
  }
  if (platform === 'mac') {
    return isMy
      ? {
          title: 'Mac မှာ ကင်မရာ ခွင့်ပြုနည်း',
          steps: [
            'ဘရောက်ဇာ လိပ်စာဘားဘေးက သော့ခလောက် (သို့) ကင်မရာပုံကို နှိပ်ပြီး "Allow" ရွေးပါ။',
            'မရသေးရင် Mac ရဲ့ System Settings → Privacy & Security → Camera မှာ ဒီဘရောက်ဇာကို ဖွင့်ပေးပါ။',
            'ပြီးရင် အောက်က "ပြန်စမ်းမယ်" ခလုတ်ကို နှိပ်ပါ။',
          ],
        }
      : {
          title: 'How to allow camera on Mac',
          steps: [
            'Click the lock or camera icon in the browser address bar and choose Allow.',
            'If still blocked, open System Settings → Privacy & Security → Camera and turn on your browser.',
            'Then click "Try again" below.',
          ],
        };
  }
  if (platform === 'windows') {
    return isMy
      ? {
          title: 'Windows မှာ ကင်မရာ ခွင့်ပြုနည်း',
          steps: [
            'ဘရောက်ဇာ လိပ်စာဘားဘေးက သော့ခလောက် (သို့) ကင်မရာပုံကို နှိပ်ပြီး "Allow" ရွေးပါ။',
            'မရသေးရင် Windows Settings → Privacy & security → Camera မှာ ဘရောက်ဇာအတွက် ဖွင့်ပေးပါ။',
            'ပြီးရင် အောက်က "ပြန်စမ်းမယ်" ခလုတ်ကို နှိပ်ပါ။',
          ],
        }
      : {
          title: 'How to allow camera on Windows',
          steps: [
            'Click the lock or camera icon in the browser address bar and choose Allow.',
            'If still blocked, open Settings → Privacy & security → Camera and allow browser access.',
            'Then click "Try again" below.',
          ],
        };
  }
  return isMy
    ? {
        title: 'ဘရောက်ဇာမှာ ကင်မရာ ခွင့်ပြုနည်း',
        steps: [
          'ဘရောက်ဇာ လိပ်စာဘားဘေးက သော့ခလောက်ပုံကို နှိပ်ပါ။',
          'Camera ကို "Allow" ပြောင်းပေးပါ။',
          'ပြီးရင် အောက်က "ပြန်စမ်းမယ်" ခလုတ်ကို နှိပ်ပါ။',
        ],
      }
    : {
        title: 'How to allow camera in your browser',
        steps: [
          'Tap or click the lock icon next to the website address.',
          'Change Camera to Allow.',
          'Then tap "Try again" below.',
        ],
      };
}

export const StudentExamsWorkspace: React.FC<StudentExamsWorkspaceProps> = ({
  studentUid,
  studentName,
  onPracticeWeakPoint,
  onOpenCountChange,
}) => {
  const { i18n } = useTranslation();
  const isMy = i18n.language === 'my';

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [assignments, setAssignments] = useState<ExamAssignmentDoc[]>([]);
  const [attempts, setAttempts] = useState<ExamAttemptDoc[]>([]);
  const [results, setResults] = useState<ExamResultDoc[]>([]);

  // Active pre-exam wizard (Step 1: privacy agreement, Step 2: open camera, Step 3: live preview & photo, Step 4: checklist & start)
  const [prepAssignment, setPrepAssignment] = useState<ExamAssignmentDoc | null>(null);
  const [prepStep, setPrepStep] = useState<1 | 2 | 3 | 4>(1);
  const [cameraConsented, setCameraConsented] = useState(false);
  const [optedOutOptionalCamera, setOptedOutOptionalCamera] = useState(false);
  const [openingCamera, setOpeningCamera] = useState(false);
  const [cameraErrorKind, setCameraErrorKind] = useState<CameraErrorKind | null>(null);
  const [copiedLink, setCopiedLink] = useState(false);
  const [recheckingTeacherAllow, setRecheckingTeacherAllow] = useState(false);
  const [recheckNotice, setRecheckNotice] = useState<string | null>(null);

  // Live preview & snapped start photo
  const previewVideoRef = useRef<HTMLVideoElement | null>(null);
  const previewStreamRef = useRef<MediaStream | null>(null);
  const [videoReady, setVideoReady] = useState(false);
  const [snappedPhotoUrl, setSnappedPhotoUrl] = useState<string | null>(null);
  const [confirmedStartPhotoUrl, setConfirmedStartPhotoUrl] = useState<string | null>(null);

  // Step 4 checklist
  const [soundTested, setSoundTested] = useState(false);
  const [checkAlone, setCheckAlone] = useState(false);
  const [checkAway, setCheckAway] = useState(false);
  const [checkBright, setCheckBright] = useState(false);
  const [startingExam, setStartingExam] = useState(false);
  const [startError, setStartError] = useState<string | null>(null);

  // Active exam runner session
  const [activeSession, setActiveSession] = useState<{
    assignment: ExamAssignmentDoc;
    attempt: ExamAttemptDoc;
    deviceConflict: boolean;
    chunks: ExamContentChunkDoc[];
    items: ExamStudentItem[];
    initialStartPhotoDataUrl?: string | null;
  } | null>(null);

  // Active result detail
  const [selectedResult, setSelectedResult] = useState<ExamResultDoc | null>(null);

  const inAppBrowserName = useMemo(() => detectInAppBrowserName(), []);
  const devicePlatform = useMemo(() => detectDevicePlatform(), []);

  const stopPreviewCamera = useCallback(() => {
    stopMediaStream(previewStreamRef.current, previewVideoRef.current);
    previewStreamRef.current = null;
    setVideoReady(false);
  }, []);

  // Ensure preview camera ALWAYS stops on unmount
  useEffect(() => {
    return () => {
      stopMediaStream(previewStreamRef.current, previewVideoRef.current);
      previewStreamRef.current = null;
    };
  }, []);

  // Attach active stream whenever Step 3 video element mounts (and no snapped photo is covering it)
  useEffect(() => {
    if (prepStep === 3 && !snappedPhotoUrl && previewStreamRef.current && previewVideoRef.current) {
      const video = previewVideoRef.current;
      video.srcObject = previewStreamRef.current;
      video.play().catch(() => undefined);
    }
  }, [prepStep, snappedPhotoUrl]);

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
          isMy
            ? 'ယနေ့ ဒေတာဘေ့စ် ဖတ်ရှုမှု ကန့်သတ်ချက် ပြည့်နေပါသည်။ ခဏကြာမှ ပြန်ဖွင့်ကြည့်ပါ။'
            : 'Exams are temporarily unavailable because the daily database read limit is full. It resets automatically at midnight Pacific time—please try again later.'
        );
      } else {
        setError(
          err instanceof Error
            ? err.message
            : isMy
              ? 'စာမေးပွဲများကို ယခု မဖွင့်နိုင်သေးပါ။'
              : 'Could not load exams right now.'
        );
      }
    } finally {
      setLoading(false);
    }
  }, [studentUid, isMy]);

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
    stopPreviewCamera();
    const hasCamException = asg.cameraExceptionsByStudent?.[studentUid] === true;
    const needsCameraFlow = asg.cameraMode !== 'off' && !hasCamException;
    setPrepAssignment(asg);
    setPrepStep(needsCameraFlow ? 1 : 4);
    setCameraConsented(false);
    setOptedOutOptionalCamera(false);
    setOpeningCamera(false);
    setCameraErrorKind(null);
    setCopiedLink(false);
    setRecheckNotice(null);
    setSnappedPhotoUrl(null);
    setConfirmedStartPhotoUrl(null);
    setSoundTested(false);
    setCheckAlone(false);
    setCheckAway(false);
    setCheckBright(false);
    setStartError(null);
  };

  const handleCancelPrep = () => {
    stopPreviewCamera();
    setPrepAssignment(null);
  };

  const handleCopyCurrentLink = async () => {
    try {
      await navigator.clipboard.writeText(window.location.href);
      setCopiedLink(true);
      window.setTimeout(() => setCopiedLink(false), 2500);
    } catch {
      // Fallback: select/copy not supported
      setCopiedLink(false);
    }
  };

  // Step 2 -> ask browser for camera permission ONLY after student taps "Open my camera"
  const handleOpenStudentCamera = async () => {
    setCameraErrorKind(null);
    setRecheckNotice(null);

    if (inAppBrowserName) {
      setCameraErrorKind('in_app');
      return;
    }

    if (!navigator.mediaDevices?.getUserMedia) {
      setCameraErrorKind('no_camera');
      return;
    }

    setOpeningCamera(true);
    stopPreviewCamera();
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: {
          facingMode: 'user',
          width: { ideal: 480 },
          height: { ideal: 360 },
        },
        audio: false,
      });
      previewStreamRef.current = stream;
      setSnappedPhotoUrl(null);
      setPrepStep(3);
    } catch (err) {
      setCameraErrorKind(classifyCameraError(err));
    } finally {
      setOpeningCamera(false);
    }
  };

  // Re-check Firestore assignment after asking teacher to allow no camera
  const handleCheckTeacherAllowedNoCamera = async () => {
    if (!prepAssignment) return;
    setRecheckingTeacherAllow(true);
    setRecheckNotice(null);
    try {
      const fresh = await reloadSingleAssignmentForStudent(prepAssignment.id);
      if (fresh) {
        setPrepAssignment(fresh);
        setAssignments((prev) => prev.map((a) => (a.id === fresh.id ? fresh : a)));
        const allowedNow =
          fresh.cameraMode === 'off' || fresh.cameraExceptionsByStudent?.[studentUid] === true;
        if (allowedNow) {
          stopPreviewCamera();
          setCameraErrorKind(null);
          setPrepStep(4);
          return;
        }
      }
      setRecheckNotice(
        isMy
          ? 'ဆရာ/ဆရာမဘက်က ခွင့်ပြုချက် မရသေးပါ။ ခွင့်ပြုပြီးပြီဆိုရင် ထပ်စစ်ကြည့်ပါ။'
          : 'Not updated yet. Once your teacher allows no camera for you, tap "Check again".'
      );
    } catch {
      setRecheckNotice(
        isMy
          ? 'အင်တာနက် ချိတ်ဆက်မှုကို စစ်ပြီး ပြန်စမ်းကြည့်ပါ။'
          : 'Could not check right now. Please check your connection and try again.'
      );
    } finally {
      setRecheckingTeacherAllow(false);
    }
  };

  const handleTakePreviewPhoto = () => {
    const dataUrl = captureCompactProctorPhoto(previewVideoRef.current);
    if (dataUrl) {
      setSnappedPhotoUrl(dataUrl);
    }
  };

  const handleUseSnappedPhoto = () => {
    if (!snappedPhotoUrl) return;
    setConfirmedStartPhotoUrl(snappedPhotoUrl);
    stopPreviewCamera();
    setPrepStep(4);
  };

  const handleContinueWithoutCamera = () => {
    stopPreviewCamera();
    setOptedOutOptionalCamera(true);
    setCameraConsented(false);
    setConfirmedStartPhotoUrl(null);
    setCameraErrorKind(null);
    setPrepStep(4);
  };

  const handleLaunchExam = async () => {
    if (!prepAssignment) return;
    stopPreviewCamera();
    setStartingExam(true);
    setStartError(null);
    try {
      const hasCamException = prepAssignment.cameraExceptionsByStudent?.[studentUid] === true;
      const usingCamera =
        prepAssignment.cameraMode === 'required'
          ? !hasCamException
          : prepAssignment.cameraMode === 'optional'
            ? !hasCamException && !optedOutOptionalCamera && cameraConsented
            : false;

      const started = await startOrResumeStudentAttempt({
        assignment: prepAssignment,
        studentUid,
        studentName,
        existingAttempts: attempts,
        essayTopicCount: 2,
        proctorConsented: usingCamera,
      });

      const content = await loadExamContentChunksForStudent(prepAssignment.contentChunkIds);
      if (content.items.length === 0) {
        throw new Error(
          isMy
            ? 'စာမေးပွဲမေးခွန်းများ ဖွင့်မရပါ။ ဆရာ/ဆရာမကို ဆက်သွယ်ပါ။'
            : 'Exam questions could not be loaded. Please ask your teacher.'
        );
      }

      const startPhoto = usingCamera ? confirmedStartPhotoUrl : null;
      setPrepAssignment(null);
      setActiveSession({
        assignment: prepAssignment,
        attempt: started.attempt,
        deviceConflict: started.deviceConflict,
        chunks: content.chunks,
        items: content.items,
        initialStartPhotoDataUrl: startPhoto,
      });
    } catch (err) {
      setStartError(
        err instanceof Error
          ? err.message
          : isMy
            ? 'စာမေးပွဲ မစတင်နိုင်ပါ။ အင်တာနက်စစ်ပြီး ပြန်စမ်းကြည့်ပါ။'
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
        initialStartPhotoDataUrl={activeSession.initialStartPhotoDataUrl}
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

  // ==================== PRE-EXAM STEP-BY-STEP WIZARD ====================
  if (prepAssignment) {
    const hasCamException = prepAssignment.cameraExceptionsByStudent?.[studentUid] === true;
    const isCameraOptional = prepAssignment.cameraMode === 'optional' && !hasCamException;
    const isCameraRequired = prepAssignment.cameraMode === 'required' && !hasCamException;
    const showCameraSteps = (isCameraRequired || isCameraOptional) && !optedOutOptionalCamera;

    const extraMin = prepAssignment.extraMinutesByStudent?.[studentUid] || 0;
    const totalMin = prepAssignment.durationMinutes + extraMin;
    const existingInProgress = attempts.find(
      (a) => a.examId === prepAssignment.examId && a.status === 'in_progress'
    );

    const allChecked = checkAlone && checkAway && checkBright;
    const deviceSteps = getPermissionStepsForDevice(devicePlatform, isMy);

    const totalSteps = showCameraSteps ? 4 : 1;
    const displayStepNum = showCameraSteps ? prepStep : 1;

    return (
      <div className="max-w-xl mx-auto space-y-5">
        <div className="flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={handleCancelPrep}
            className="text-sm font-medium text-stone-600 dark:text-slate-300 hover:text-stone-900 dark:hover:text-white min-h-[38px]"
          >
            {isMy ? '← စာမေးပွဲများသို့ ပြန်သွားမယ်' : '← Back to My Exams'}
          </button>

          {/* Language switcher (strictly one language shown at a time) */}
          <div className="inline-flex rounded-md border border-stone-300 dark:border-slate-600 overflow-hidden text-xs">
            <button
              type="button"
              onClick={() => void i18n.changeLanguage('en')}
              className={`px-2.5 py-1.5 font-medium ${
                !isMy
                  ? 'bg-rose-800 text-white'
                  : 'bg-white dark:bg-slate-900 text-stone-700 dark:text-slate-300'
              }`}
            >
              EN
            </button>
            <button
              type="button"
              onClick={() => void i18n.changeLanguage('my')}
              className={`px-2.5 py-1.5 font-medium ${
                isMy
                  ? 'bg-rose-800 text-white'
                  : 'bg-white dark:bg-slate-900 text-stone-700 dark:text-slate-300'
              }`}
            >
              မြန်မာ
            </button>
          </div>
        </div>

        <div className="bg-white dark:bg-slate-900 border border-stone-200 dark:border-slate-700 rounded-xl p-5 sm:p-6 space-y-5">
          {/* Header */}
          <div className="space-y-1">
            <p className="text-xs text-stone-500 dark:text-slate-400">
              {getExamTypeLabel(prepAssignment.examType, isMy)} · Level {prepAssignment.levelId} ·{' '}
              {isMy
                ? `အဆင့် ${displayStepNum} / ${totalSteps}`
                : `Step ${displayStepNum} of ${totalSteps}`}
            </p>
            <h2 className="text-xl font-semibold text-stone-900 dark:text-slate-100">
              {prepAssignment.title}
            </h2>
            <p className="text-xs text-stone-500 dark:text-slate-400 tabular-nums">
              {isMy
                ? `အချိန် ${totalMin} မိနစ် · မေးခွန်း ${prepAssignment.itemCount} ခု · အောင်မှတ် ${prepAssignment.passMarkPct}%`
                : `${totalMin} minutes · ${prepAssignment.itemCount} items · Pass mark ${prepAssignment.passMarkPct}%`}
            </p>
          </div>

          {/* In-app browser warning (Telegram, Facebook, Messenger) with Copy link button */}
          {inAppBrowserName && (
            <div className="p-4 border border-amber-300 dark:border-amber-700 bg-amber-50 dark:bg-amber-950/40 rounded-lg text-sm text-amber-950 dark:text-amber-100 space-y-3">
              <div className="flex gap-3">
                <AlertTriangle className="w-5 h-5 shrink-0 mt-0.5 text-amber-700 dark:text-amber-300" />
                <div>
                  <p className="font-semibold">
                    {isMy
                      ? 'ဒီစာမျက်နှာကို Chrome ဒါမှမဟုတ် Safari ထဲမှာ ဖွင့်ပေးပါ။'
                      : 'Please open this page in Chrome or Safari.'}
                  </p>
                  <p className="text-xs mt-1">
                    {isMy
                      ? `${inAppBrowserName} အတွင်းကနေ ဖွင့်ထားရင် ကင်မရာနဲ့ စာမေးပွဲက ကောင်းကောင်း အလုပ်မလုပ်တတ်ပါဘူး။ လင့်ခ်ကို ကူးပြီး Chrome သို့ Safari မှာ ဖွင့်ပါ။`
                      : `You opened this inside ${inAppBrowserName}. Camera and exams work safely only in Chrome or Safari.`}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => void handleCopyCurrentLink()}
                className="inline-flex items-center gap-2 px-4 py-2 bg-amber-900 hover:bg-amber-950 text-white rounded-md text-xs font-semibold min-h-[40px]"
              >
                <Copy className="w-3.5 h-3.5" />
                {copiedLink
                  ? isMy
                    ? 'လင့်ခ် ကူးပြီးပါပြီ'
                    : 'Link copied'
                  : isMy
                    ? 'လင့်ခ် ကူးယူမယ်'
                    : 'Copy link'}
              </button>
            </div>
          )}

          {/* ==================== STEP 1: PRIVACY & CONSENT ==================== */}
          {prepStep === 1 && showCameraSteps && (
            <div className="space-y-5">
              <div className="p-4 rounded-lg bg-stone-50 dark:bg-slate-800/70 border border-stone-200 dark:border-slate-700 space-y-3">
                <div className="flex items-center gap-2 text-sm font-semibold text-stone-900 dark:text-slate-100">
                  <Camera className="w-4 h-4 text-rose-800 dark:text-rose-300" />
                  <span>
                    {isMy ? 'ကင်မရာကို ဘယ်လိုသုံးမလဲ' : 'How the exam camera works'}
                  </span>
                </div>
                <p className="text-sm text-stone-800 dark:text-slate-200 leading-relaxed">
                  {isMy
                    ? 'စာမေးပွဲဖြေနေတုန်း ဓာတ်ပုံသေးသေးလေး နည်းနည်းပဲ ရိုက်ယူပြီး စာမျက်နှာကနေ ထွက်သွားတဲ့အချိန်ကို မှတ်ထားပါမယ်။ ဗီဒီယိုနဲ့ အသံကို မရိုက်ပါဘူး။ သင့်ဆရာ၊ ဆရာမတွေပဲ ကြည့်လို့ရပါတယ်။ ဓာတ်ပုံတွေကို ရက် ၃၀ ကြာရင် ဖျက်ပစ်ပါမယ်။'
                    : 'We take a few small photos and record when you leave the screen. We do not record video or sound. Only your teachers can see this. Photos are deleted after 30 days.'}
                </p>
              </div>

              <div className="flex flex-col sm:flex-row gap-2.5">
                <button
                  type="button"
                  onClick={() => {
                    setCameraConsented(true);
                    setPrepStep(2);
                  }}
                  className="flex-1 py-3 px-5 bg-rose-800 hover:bg-rose-900 text-white rounded-lg text-sm font-semibold min-h-[48px]"
                >
                  {isMy ? 'သဘောတူပါတယ်' : 'I agree'}
                </button>
                <button
                  type="button"
                  onClick={handleCancelPrep}
                  className="py-3 px-5 border border-stone-300 dark:border-slate-600 hover:bg-stone-50 dark:hover:bg-slate-800 text-stone-800 dark:text-slate-200 rounded-lg text-sm font-medium min-h-[48px]"
                >
                  {isMy ? 'အခု မဖြေသေးပါ' : 'Not now'}
                </button>
              </div>

              {isCameraOptional && (
                <div className="pt-2 border-t border-stone-200 dark:border-slate-700 text-center">
                  <button
                    type="button"
                    onClick={handleContinueWithoutCamera}
                    className="text-sm font-medium text-stone-600 dark:text-slate-300 hover:text-stone-900 dark:hover:text-white underline py-1.5"
                  >
                    {isMy ? 'ကင်မရာမပါဘဲ ဆက်သွားမယ်' : 'Continue without camera'}
                  </button>
                </div>
              )}
            </div>
          )}

          {/* ==================== STEP 2: OPEN MY CAMERA + ERROR HELP ==================== */}
          {prepStep === 2 && showCameraSteps && (
            <div className="space-y-5">
              <div className="p-5 rounded-lg border border-stone-200 dark:border-slate-700 bg-stone-50/70 dark:bg-slate-800/50 text-center space-y-4">
                <div className="w-12 h-12 rounded-full bg-rose-100 dark:bg-rose-950/60 text-rose-800 dark:text-rose-300 flex items-center justify-center mx-auto">
                  <Camera className="w-6 h-6" />
                </div>
                <div className="space-y-1">
                  <h3 className="text-base font-semibold text-stone-900 dark:text-slate-100">
                    {isMy ? 'သင့်ကင်မရာကို ဖွင့်ပါ' : 'Open your camera'}
                  </h3>
                  <p className="text-xs text-stone-600 dark:text-slate-400">
                    {isMy
                      ? 'အောက်က ခလုတ်ကို နှိပ်မှ ဘရောက်ဇာက ကင်မရာ ခွင့်ပြုချက် တောင်းပါမယ်။'
                      : 'Your browser will ask for camera permission only after you tap the button below.'}
                  </p>
                </div>
                <button
                  type="button"
                  disabled={openingCamera}
                  onClick={() => void handleOpenStudentCamera()}
                  className="inline-flex items-center justify-center gap-2 px-6 py-3 bg-rose-800 hover:bg-rose-900 disabled:opacity-60 text-white rounded-lg text-sm font-semibold min-h-[48px] w-full sm:w-auto"
                >
                  <Camera className="w-4 h-4" />
                  {openingCamera
                    ? isMy
                      ? 'ကင်မရာ ဖွင့်နေပါတယ်...'
                      : 'Opening camera...'
                    : isMy
                      ? 'ကင်မရာ ဖွင့်မယ်'
                      : 'Open my camera'}
                </button>
              </div>

              {/* Friendly, device-specific camera help (NEVER a blank box or technical error) */}
              {cameraErrorKind && (
                <div className="p-4 rounded-lg border border-rose-300 dark:border-rose-800 bg-rose-50/70 dark:bg-rose-950/30 space-y-3 text-sm text-stone-900 dark:text-slate-100">
                  {cameraErrorKind === 'in_app' && (
                    <>
                      <p className="font-semibold">
                        {isMy
                          ? 'ဒီစာမျက်နှာကို Chrome ဒါမှမဟုတ် Safari ထဲမှာ ဖွင့်ပေးပါ။'
                          : 'Please open this page in Chrome or Safari.'}
                      </p>
                      <div className="flex flex-wrap gap-2">
                        <button
                          type="button"
                          onClick={() => void handleCopyCurrentLink()}
                          className="inline-flex items-center gap-1.5 px-4 py-2 bg-rose-800 text-white rounded-md text-xs font-semibold min-h-[40px]"
                        >
                          <Copy className="w-3.5 h-3.5" />
                          {copiedLink
                            ? isMy
                              ? 'လင့်ခ် ကူးပြီးပါပြီ'
                              : 'Link copied'
                            : isMy
                              ? 'လင့်ခ် ကူးယူမယ်'
                              : 'Copy link'}
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleOpenStudentCamera()}
                          className="px-4 py-2 border border-stone-300 dark:border-slate-600 bg-white dark:bg-slate-900 rounded-md text-xs font-medium min-h-[40px]"
                        >
                          {isMy ? 'ပြန်စမ်းမယ်' : 'Try again'}
                        </button>
                      </div>
                    </>
                  )}

                  {cameraErrorKind === 'permission_denied' && (
                    <>
                      <p className="font-semibold">{deviceSteps.title}</p>
                      <ol className="list-decimal pl-5 space-y-1.5 text-xs text-stone-700 dark:text-slate-300">
                        {deviceSteps.steps.map((stepText, idx) => (
                          <li key={idx}>{stepText}</li>
                        ))}
                      </ol>
                      <button
                        type="button"
                        onClick={() => void handleOpenStudentCamera()}
                        className="inline-flex items-center gap-1.5 px-4 py-2 bg-rose-800 hover:bg-rose-900 text-white rounded-md text-xs font-semibold min-h-[40px]"
                      >
                        <RefreshCw className="w-3.5 h-3.5" />
                        {isMy ? 'ပြန်စမ်းမယ်' : 'Try again'}
                      </button>
                    </>
                  )}

                  {cameraErrorKind === 'in_use' && (
                    <>
                      <p className="font-semibold">
                        {isMy
                          ? 'Zoom ဒါမှမဟုတ် ကင်မရာသုံးနေတဲ့ တခြားအက်ပ်တွေကို ပိတ်ပြီး ပြန်စမ်းကြည့်ပါ။'
                          : 'Close Zoom or other camera apps, then try again.'}
                      </p>
                      <button
                        type="button"
                        onClick={() => void handleOpenStudentCamera()}
                        className="inline-flex items-center gap-1.5 px-4 py-2 bg-rose-800 hover:bg-rose-900 text-white rounded-md text-xs font-semibold min-h-[40px]"
                      >
                        <RefreshCw className="w-3.5 h-3.5" />
                        {isMy ? 'ပြန်စမ်းမယ်' : 'Try again'}
                      </button>
                    </>
                  )}

                  {(cameraErrorKind === 'no_camera' || cameraErrorKind === 'unsupported') && (
                    <>
                      <p className="font-semibold">
                        {isMy
                          ? 'ဒီစက်မှာ ကင်မရာ မတွေ့ပါဘူး။'
                          : 'No camera was found on this device.'}
                      </p>
                      <p className="text-xs text-stone-700 dark:text-slate-300">
                        {isMy
                          ? 'ဆရာ/ဆရာမကို ပြောပြီး ကင်မရာမပါဘဲ ဖြေခွင့်တောင်းပါ။ ဆရာ/ဆရာမက ခွင့်ပြုပြီးပြီဆိုရင် အောက်က "ပြန်စစ်မယ်" ကို နှိပ်ပြီး စာမေးပွဲ စနိုင်ပါတယ်။'
                          : 'Ask your teacher to allow no camera for your exam. Once your teacher turns it on, tap "Check again" below to start.'}
                      </p>
                      {recheckNotice && (
                        <p className="text-xs font-medium text-amber-800 dark:text-amber-300">
                          {recheckNotice}
                        </p>
                      )}
                      <div className="flex flex-wrap gap-2">
                        <button
                          type="button"
                          disabled={recheckingTeacherAllow}
                          onClick={() => void handleCheckTeacherAllowedNoCamera()}
                          className="inline-flex items-center gap-1.5 px-4 py-2 bg-rose-800 hover:bg-rose-900 disabled:opacity-50 text-white rounded-md text-xs font-semibold min-h-[40px]"
                        >
                          <RefreshCw
                            className={`w-3.5 h-3.5 ${recheckingTeacherAllow ? 'animate-spin' : ''}`}
                          />
                          {recheckingTeacherAllow
                            ? isMy
                              ? 'စစ်နေပါတယ်...'
                              : 'Checking...'
                            : isMy
                              ? 'ပြန်စစ်မယ်'
                              : 'Check again'}
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleOpenStudentCamera()}
                          className="px-4 py-2 border border-stone-300 dark:border-slate-600 bg-white dark:bg-slate-900 rounded-md text-xs font-medium min-h-[40px]"
                        >
                          {isMy ? 'ပြန်စမ်းမယ်' : 'Try again'}
                        </button>
                      </div>
                    </>
                  )}
                </div>
              )}

              <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setPrepStep(1)}
                  className="px-4 py-2 border border-stone-300 dark:border-slate-600 rounded-md text-xs font-medium min-h-[40px]"
                >
                  {isMy ? 'နောက်သို့' : 'Back'}
                </button>
                {isCameraOptional && (
                  <button
                    type="button"
                    onClick={handleContinueWithoutCamera}
                    className="text-xs font-medium text-stone-600 dark:text-slate-300 underline py-2"
                  >
                    {isMy ? 'ကင်မရာမပါဘဲ ဆက်သွားမယ်' : 'Continue without camera'}
                  </button>
                )}
              </div>
            </div>
          )}

          {/* ==================== STEP 3: LIVE PICTURE + TAKE / RETAKE / USE PHOTO ==================== */}
          {prepStep === 3 && showCameraSteps && (
            <div className="space-y-4">
              <div className="text-center space-y-1">
                <h3 className="text-base font-semibold text-stone-900 dark:text-slate-100">
                  {isMy
                    ? 'သင့်မျက်နှာကို ရှင်းရှင်းလင်းလင်း မြင်ရလား?'
                    : 'Can you see your face clearly?'}
                </h3>
                <p className="text-xs text-stone-500 dark:text-slate-400">
                  {isMy
                    ? 'မျက်နှာကို အလယ်တည့်တည့်မှာ ထားပြီး စတင်ဓာတ်ပုံ တစ်ပုံ ရိုက်ပါ။'
                    : 'Sit in a bright spot and take one small start photo.'}
                </p>
              </div>

              <div className="relative rounded-xl overflow-hidden bg-stone-900 border border-stone-300 dark:border-slate-700 aspect-[4/3] max-w-sm mx-auto flex items-center justify-center">
                {snappedPhotoUrl ? (
                  <img
                    src={snappedPhotoUrl}
                    alt={isMy ? 'စတင်ဓာတ်ပုံ' : 'Start photo preview'}
                    className="w-full h-full object-cover"
                  />
                ) : (
                  <>
                    <video
                      ref={previewVideoRef}
                      playsInline
                      muted
                      autoPlay
                      onLoadedMetadata={() => setVideoReady(true)}
                      onCanPlay={() => setVideoReady(true)}
                      className="w-full h-full object-cover"
                    />
                    {!videoReady && (
                      <div className="absolute inset-0 flex items-center justify-center bg-stone-900/80 text-white text-xs">
                        {isMy ? 'ကင်မရာ ပုံပေါ်နေပါတယ်...' : 'Starting camera picture...'}
                      </div>
                    )}
                  </>
                )}
              </div>

              {!snappedPhotoUrl ? (
                <div className="flex flex-col sm:flex-row items-center justify-center gap-2.5">
                  <button
                    type="button"
                    disabled={!videoReady}
                    onClick={handleTakePreviewPhoto}
                    className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-6 py-3 bg-rose-800 hover:bg-rose-900 disabled:opacity-50 text-white rounded-lg text-sm font-semibold min-h-[48px]"
                  >
                    <Camera className="w-4 h-4" />
                    {isMy ? 'ဓာတ်ပုံ ရိုက်မယ်' : 'Take photo'}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      stopPreviewCamera();
                      setPrepStep(2);
                    }}
                    className="w-full sm:w-auto px-4 py-3 border border-stone-300 dark:border-slate-600 rounded-lg text-sm font-medium min-h-[48px]"
                  >
                    {isMy ? 'နောက်သို့' : 'Back'}
                  </button>
                </div>
              ) : (
                <div className="flex flex-col sm:flex-row items-center justify-center gap-2.5">
                  <button
                    type="button"
                    onClick={handleUseSnappedPhoto}
                    className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-6 py-3 bg-rose-800 hover:bg-rose-900 text-white rounded-lg text-sm font-semibold min-h-[48px]"
                  >
                    <Check className="w-4 h-4" />
                    {isMy ? 'ဒီပုံကို သုံးမယ်' : 'Use this photo'}
                  </button>
                  <button
                    type="button"
                    onClick={() => setSnappedPhotoUrl(null)}
                    className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-5 py-3 border border-stone-300 dark:border-slate-600 hover:bg-stone-50 dark:hover:bg-slate-800 rounded-lg text-sm font-medium min-h-[48px]"
                  >
                    <RotateCcw className="w-4 h-4" />
                    {isMy ? 'ပြန်ရိုက်မယ်' : 'Take again'}
                  </button>
                </div>
              )}

              {isCameraOptional && (
                <div className="text-center pt-1">
                  <button
                    type="button"
                    onClick={handleContinueWithoutCamera}
                    className="text-xs font-medium text-stone-600 dark:text-slate-300 underline py-1.5"
                  >
                    {isMy ? 'ကင်မရာမပါဘဲ ဆက်သွားမယ်' : 'Continue without camera'}
                  </button>
                </div>
              )}
            </div>
          )}

          {/* ==================== STEP 4: TICK LIST & START EXAM ==================== */}
          {prepStep === 4 && (
            <div className="space-y-5">
              {hasCamException && prepAssignment.cameraMode !== 'off' && (
                <div className="p-3 rounded-md bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 text-xs text-emerald-900 dark:text-emerald-200">
                  {isMy
                    ? 'သင့်ဆရာ/ဆရာမက ဒီစာမေးပွဲအတွက် ကင်မရာမပါဘဲ ဖြေခွင့်ပေးထားပါတယ်။'
                    : 'Your teacher allowed no camera for this exam. You can start directly.'}
                </div>
              )}

              {optedOutOptionalCamera && isCameraOptional && (
                <div className="p-3 rounded-md bg-stone-50 dark:bg-slate-800 border border-stone-200 dark:border-slate-700 text-xs text-stone-700 dark:text-slate-300 flex items-center justify-between gap-2">
                  <span>
                    {isMy
                      ? 'ကင်မရာမပါဘဲ ဖြေဖို့ ရွေးထားပါတယ်။'
                      : 'Continuing without camera (optional).'}
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      setOptedOutOptionalCamera(false);
                      setPrepStep(1);
                    }}
                    className="underline font-medium text-rose-800 dark:text-rose-300"
                  >
                    {isMy ? 'ကင်မရာ သုံးမယ်' : 'Use camera instead'}
                  </button>
                </div>
              )}

              {/* Quick sound check */}
              <div className="flex flex-wrap items-center justify-between gap-3 p-3.5 border border-stone-200 dark:border-slate-700 rounded-lg">
                <div>
                  <p className="text-sm font-medium text-stone-900 dark:text-slate-100">
                    {isMy ? 'အသံ စမ်းသပ်ရန်' : 'Sound check'}
                  </p>
                  <p className="text-xs text-stone-500 dark:text-slate-400">
                    {isMy
                      ? 'Listening အသံဖိုင် ကြားရမရ အရင်စမ်းပါ။'
                      : 'Make sure you can hear listening questions clearly.'}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    playSoundCheckTone();
                    setSoundTested(true);
                  }}
                  className="inline-flex items-center gap-2 px-3.5 py-2 border border-stone-300 dark:border-slate-600 hover:bg-stone-50 dark:hover:bg-slate-800 rounded-md text-xs font-medium min-h-[40px]"
                >
                  <Volume2 className="w-4 h-4" />
                  {soundTested
                    ? isMy
                      ? 'အသံ စစ်ပြီးပြီ'
                      : 'Sound checked'
                    : isMy
                      ? 'အသံ စမ်းမယ်'
                      : 'Test my sound'}
                </button>
              </div>

              {/* 3-item tick list */}
              <div className="space-y-2.5">
                <div className="flex items-center gap-2 text-sm font-semibold text-stone-900 dark:text-slate-100">
                  <ShieldCheck className="w-4 h-4 text-rose-800 dark:text-rose-300" />
                  <span>
                    {isMy ? 'စာမေးပွဲမစခင် အမှန်ခြစ်ပါ' : 'Check these before you start'}
                  </span>
                </div>

                <label className="flex items-center gap-3 p-3.5 border border-stone-200 dark:border-slate-700 rounded-lg cursor-pointer hover:bg-stone-50 dark:hover:bg-slate-800/60">
                  <input
                    type="checkbox"
                    checked={checkAlone}
                    onChange={(e) => setCheckAlone(e.target.checked)}
                    className="w-4 h-4 accent-rose-800 shrink-0"
                  />
                  <span className="text-sm text-stone-800 dark:text-slate-200">
                    {isMy ? 'ကျွန်တော်/ကျွန်မ တစ်ယောက်တည်း ရှိနေပါတယ်။' : 'I am alone.'}
                  </span>
                </label>

                <label className="flex items-center gap-3 p-3.5 border border-stone-200 dark:border-slate-700 rounded-lg cursor-pointer hover:bg-stone-50 dark:hover:bg-slate-800/60">
                  <input
                    type="checkbox"
                    checked={checkAway}
                    onChange={(e) => setCheckAway(e.target.checked)}
                    className="w-4 h-4 accent-rose-800 shrink-0"
                  />
                  <span className="text-sm text-stone-800 dark:text-slate-200">
                    {isMy
                      ? 'စာအုပ်တွေနဲ့ ဖုန်းကို ဘေးဖယ်ထားပြီးပါပြီ။'
                      : 'My books and phone are away.'}
                  </span>
                </label>

                <label className="flex items-center gap-3 p-3.5 border border-stone-200 dark:border-slate-700 rounded-lg cursor-pointer hover:bg-stone-50 dark:hover:bg-slate-800/60">
                  <input
                    type="checkbox"
                    checked={checkBright}
                    onChange={(e) => setCheckBright(e.target.checked)}
                    className="w-4 h-4 accent-rose-800 shrink-0"
                  />
                  <span className="text-sm text-stone-800 dark:text-slate-200">
                    {isMy ? 'အခန်းထဲမှာ အလင်းရောင် ကောင်းကောင်းရှိပါတယ်။' : 'My room is bright.'}
                  </span>
                </label>
              </div>

              <p className="text-xs text-stone-500 dark:text-slate-400">
                {isMy
                  ? '"စာမေးပွဲ စမယ်" ကို နှိပ်မှပဲ စာမေးပွဲအချိန် စတင်ရေတွက်ပါမယ်။'
                  : 'Your exam timer starts only after you press "Start exam".'}
              </p>

              {startError && (
                <p className="text-sm text-rose-700 dark:text-rose-300 font-medium">{startError}</p>
              )}

              <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                {showCameraSteps ? (
                  <button
                    type="button"
                    onClick={() => void handleOpenStudentCamera()}
                    className="px-4 py-2.5 border border-stone-300 dark:border-slate-600 rounded-lg text-sm font-medium min-h-[46px]"
                  >
                    {isMy ? 'နောက်သို့' : 'Back'}
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={handleCancelPrep}
                    className="px-4 py-2.5 border border-stone-300 dark:border-slate-600 rounded-lg text-sm font-medium min-h-[46px]"
                  >
                    {isMy ? 'မဖြေသေးပါ' : 'Not now'}
                  </button>
                )}

                <button
                  type="button"
                  disabled={!allChecked || startingExam}
                  onClick={() => void handleLaunchExam()}
                  className="px-6 py-2.5 bg-rose-800 hover:bg-rose-900 disabled:opacity-50 text-white rounded-lg text-sm font-semibold min-h-[48px]"
                >
                  {startingExam
                    ? isMy
                      ? 'စာမေးပွဲ ပြင်ဆင်နေပါတယ်...'
                      : 'Preparing exam...'
                    : existingInProgress
                      ? isMy
                        ? 'စာမေးပွဲ ဆက်ဖြေမယ်'
                        : 'Continue exam'
                      : isMy
                        ? 'စာမေးပွဲ စမယ်'
                        : 'Start exam'}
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
          <h1 className="text-2xl font-semibold text-stone-900 dark:text-slate-100">
            {isMy ? 'ကျွန်ုပ်၏ စာမေးပွဲများ' : 'My Exams'}
          </h1>
          <p className="text-sm text-stone-600 dark:text-slate-400 mt-0.5">
            {isMy
              ? 'သင့်အတန်းနှင့် အဆင့်အတွက် သတ်မှတ်ထားသော စာမေးပွဲများ။'
              : 'Calm, timed exams assigned for your class and level.'}
          </p>
        </div>
        <button
          type="button"
          onClick={() => void loadData()}
          disabled={loading}
          className="inline-flex items-center gap-2 px-3.5 py-2 border border-stone-300 dark:border-slate-600 bg-white dark:bg-slate-900 hover:bg-stone-50 dark:hover:bg-slate-800 rounded-md text-sm font-medium text-stone-700 dark:text-slate-200 min-h-[40px]"
        >
          <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
          {isMy ? 'ပြန်ဖတ်မယ်' : 'Refresh'}
        </button>
      </div>

      {error && (
        <div className="p-4 border border-rose-300 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/40 rounded-md text-sm text-rose-900 dark:text-rose-200">
          {error}
        </div>
      )}

      {loading ? (
        <div className="bg-white dark:bg-slate-900 border border-stone-200 dark:border-slate-700 rounded-lg p-8 text-center text-sm text-stone-500">
          {isMy ? 'စာမေးပွဲများ ဖတ်နေပါတယ်...' : 'Loading your exams...'}
        </div>
      ) : assignments.length === 0 && results.length === 0 ? (
        <div className="bg-white dark:bg-slate-900 border border-stone-200 dark:border-slate-700 rounded-lg p-8 text-center space-y-2">
          <FileCheck2 className="w-8 h-8 text-stone-400 mx-auto" />
          <p className="text-sm font-medium text-stone-900 dark:text-slate-100">
            {isMy ? 'စာမေးပွဲ မချပေးသေးပါ' : 'No exams assigned yet'}
          </p>
          <p className="text-xs text-stone-500 dark:text-slate-400">
            {isMy
              ? 'ဆရာ/ဆရာမက စာမေးပွဲ သတ်မှတ်ပေးတဲ့အခါ ဒီမှာ ပေါ်လာပါမယ်။'
              : 'When your teacher schedules a Unit Progress Test, Mid-Term, or Final Exam, it will appear here.'}
          </p>
        </div>
      ) : (
        <div className="space-y-6">
          {/* Open now */}
          <section className="space-y-3">
            <h2 className="text-sm font-semibold text-stone-700 dark:text-slate-300">
              {isMy ? `ယခု ဖြေနိုင်သည် (${openNow.length})` : `Open now (${openNow.length})`}
            </h2>
            {openNow.length === 0 ? (
              <p className="text-sm text-stone-500 bg-white dark:bg-slate-900 border border-stone-200 dark:border-slate-700 rounded-lg p-5">
                {isMy ? 'ယခု ဖွင့်ထားသော စာမေးပွဲ မရှိသေးပါ။' : 'No exams are open right now.'}
              </p>
            ) : (
              <div className="space-y-3">
                {openNow.map((asg) => {
                  const inProg = attempts.find(
                    (a) => a.examId === asg.examId && a.status === 'in_progress'
                  );
                  const totalMin =
                    asg.durationMinutes + (asg.extraMinutesByStudent?.[studentUid] || 0);
                  const hasCamExc = asg.cameraExceptionsByStudent?.[studentUid] === true;
                  const camNote =
                    asg.cameraMode === 'off' || hasCamExc
                      ? null
                      : asg.cameraMode === 'required'
                        ? isMy
                          ? 'ကင်မရာ လိုအပ်သည်'
                          : 'Camera required'
                        : isMy
                          ? 'ကင်မရာ ရွေးချယ်နိုင်သည်'
                          : 'Camera optional';

                  return (
                    <div
                      key={asg.id}
                      className="bg-white dark:bg-slate-900 border border-stone-200 dark:border-slate-700 rounded-lg p-5 flex flex-wrap items-center justify-between gap-4"
                    >
                      <div className="space-y-1 min-w-0">
                        <p className="text-xs text-stone-500 dark:text-slate-400 flex flex-wrap items-center gap-x-1.5 gap-y-0.5">
                          <span>{getExamTypeLabel(asg.examType, isMy)}</span>
                          <span>·</span>
                          <span>{asg.levelId}</span>
                          <span>·</span>
                          <span>{isMy ? `${totalMin} မိနစ်` : `${totalMin} min`}</span>
                          <span>·</span>
                          <span>{isMy ? `မေးခွန်း ${asg.itemCount} ခု` : `${asg.itemCount} items`}</span>
                          {camNote && (
                            <>
                              <span>·</span>
                              <span className="inline-flex items-center gap-1 font-medium text-rose-800 dark:text-rose-300">
                                <Camera className="w-3 h-3" />
                                {camNote}
                              </span>
                            </>
                          )}
                        </p>
                        <h3 className="text-base font-semibold text-stone-900 dark:text-slate-100">
                          {asg.title}
                        </h3>
                        <p className="text-xs text-stone-500 dark:text-slate-400 flex items-center gap-1.5">
                          <Clock className="w-3.5 h-3.5" />
                          {isMy ? 'ပိတ်ချိန် - ' : 'Closes '}
                          {formatDateTime(timestampToMs(asg.closesAt))}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => handleOpenPrep(asg)}
                        className="px-5 py-2.5 bg-rose-800 hover:bg-rose-900 text-white rounded-md text-sm font-medium min-h-[46px]"
                      >
                        {inProg
                          ? isMy
                            ? 'စာမေးပွဲ ဆက်ဖြေမယ်'
                            : 'Continue exam'
                          : isMy
                            ? 'စာမေးပွဲ စမယ်'
                            : 'Start exam'}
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
              <h2 className="text-sm font-semibold text-stone-700 dark:text-slate-300">
                {isMy ? `မကြာမီ ဖွင့်မည် (${comingUp.length})` : `Coming up (${comingUp.length})`}
              </h2>
              <div className="space-y-2.5">
                {comingUp.map((asg) => (
                  <div
                    key={asg.id}
                    className="bg-white dark:bg-slate-900 border border-stone-200 dark:border-slate-700 rounded-lg p-5 flex flex-wrap items-center justify-between gap-4"
                  >
                    <div className="space-y-1">
                      <p className="text-xs text-stone-500 dark:text-slate-400">
                        {getExamTypeLabel(asg.examType, isMy)} · {asg.levelId} ·{' '}
                        {isMy ? `${asg.durationMinutes} မိနစ်` : `${asg.durationMinutes} min`}
                      </p>
                      <h3 className="text-base font-semibold text-stone-900 dark:text-slate-100">
                        {asg.title}
                      </h3>
                      <p className="text-xs text-stone-500 dark:text-slate-400">
                        {isMy ? 'ဖွင့်ချိန် - ' : 'Opens '}
                        {formatDateTime(timestampToMs(asg.opensAt))}
                      </p>
                    </div>
                    <span className="text-xs font-medium text-stone-500">
                      {isMy ? 'မဖွင့်သေးပါ' : 'Not open yet'}
                    </span>
                  </div>
                ))}
              </div>
            </section>
          )}

          {/* Finished & Returned Results */}
          {(finished.length > 0 || results.length > 0) && (
            <section className="space-y-3">
              <h2 className="text-sm font-semibold text-stone-700 dark:text-slate-300">
                {isMy ? 'ပြီးဆုံးသွားသော စာမေးပွဲများ' : 'Finished exams'}
              </h2>
              <div className="bg-white dark:bg-slate-900 border border-stone-200 dark:border-slate-700 rounded-lg divide-y divide-stone-200 dark:divide-slate-700">
                {finished.map((asg) => {
                  const examAttempts = attempts
                    .filter((a) => a.examId === asg.examId)
                    .sort((a, b) => b.attemptNo - a.attemptNo);
                  const latestAttempt = examAttempts[0];
                  const matchingResult =
                    results.find(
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
                        <p className="text-xs text-stone-500 dark:text-slate-400">
                          {getExamTypeLabel(asg.examType, isMy)} · {asg.levelId}
                          {latestAttempt?.receiptCode
                            ? ` · Receipt ${latestAttempt.receiptCode}`
                            : ''}
                        </p>
                        <h3 className="text-base font-semibold text-stone-900 dark:text-slate-100">
                          {asg.title}
                        </h3>
                        {matchingResult ? (
                          <p className="text-xs font-medium text-emerald-700 dark:text-emerald-300 flex items-center gap-1 tabular-nums">
                            <Check className="w-3.5 h-3.5" />
                            {isMy ? 'အမှတ်ထွက်ပြီး' : 'Returned'} · {matchingResult.totalScore} /{' '}
                            {matchingResult.maxScore} ({matchingResult.scorePct}%)
                          </p>
                        ) : latestAttempt?.status === 'submitted' ? (
                          <p className="text-xs text-stone-500 dark:text-slate-400">
                            {isMy
                              ? 'တင်ပြီးပြီ · ဆရာ/ဆရာမ အမှတ်စစ်နေပါတယ်'
                              : 'Submitted · Waiting for teacher marking'}
                          </p>
                        ) : (
                          <p className="text-xs text-stone-500 dark:text-slate-400">
                            {isMy ? 'ဖြေချိန် ပိတ်သွားပါပြီ' : 'Window closed'}
                          </p>
                        )}
                      </div>
                      {matchingResult && (
                        <button
                          type="button"
                          onClick={() => setSelectedResult(matchingResult)}
                          className="px-4 py-2 border border-stone-300 dark:border-slate-600 hover:bg-stone-50 dark:hover:bg-slate-800 text-stone-800 dark:text-slate-100 rounded-md text-sm font-medium min-h-[42px]"
                        >
                          {isMy ? 'အမှတ်ကြည့်မယ်' : 'View result'}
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

      <p className="text-center text-xs text-stone-500 pt-4 pb-2">
        Heinfinity English · Say it out loud.
      </p>
    </div>
  );
};
