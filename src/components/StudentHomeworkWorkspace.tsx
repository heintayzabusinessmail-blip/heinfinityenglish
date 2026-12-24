import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useLocation } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  BookOpen,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  Download,
  ExternalLink,
  FileText,
  HelpCircle,
  Link2,
  Maximize2,
  Mic,
  Paperclip,
  PenTool,
  Play,
  RefreshCw,
  Send,
  Square,
  Upload,
  Video,
  Volume2,
  X,
} from 'lucide-react';
import {
  ClassCohort,
  HomeworkAssignment,
  HomeworkAttachment,
  HomeworkTaskType,
  Quiz,
  QuizAttempt,
  Submission,
} from '../types/hq';
import {
  formatMyanmarDateTime,
  getEmbedUrl,
  getGoogleDriveAudioDirectUrl,
} from '../utils/myanmar';
import {
  DEFAULT_SCHOOL_TIMEZONE,
  formatDeadlineInTimeZone,
} from '../utils/worldTime';
import { STUDENT_SAVE_ERROR_MSG, logStudentSaveError } from '../utils/firestoreQuotaGuard';

interface StudentHomeworkWorkspaceProps {
  studentId: string;
  studentName: string;
  guardianUid?: string;
  isGuardian?: boolean;
  hideHowToBox?: boolean;
  classes: ClassCohort[];
  selectedClassId?: string;
  onSelectClass?: (classId: string) => void;
  enrolledClassIds?: string[];
  homeworkList: HomeworkAssignment[];
  submissions: Submission[];
  quizzes: Quiz[];
  quizAttempts: QuizAttempt[];
  userTimeZone?: string;
  schoolTimeZone?: string;
  onGoToPractice: () => void;
  onOpenLinkedQuiz: (quizId: string) => void;
  onSubmitHomework: (params: {
    draftSubmissionId?: string;
    homework: HomeworkAssignment;
    cohort: ClassCohort;
    existingSubmission?: Submission;
    contentText: string;
    wordCount: number;
    linkUrl: string;
    attachmentUrl?: string;
    attachmentName?: string;
    attachmentMime?: string;
    isLate: boolean;
  }) => Promise<void>;
  onUploadFile: (params: {
    classId: string;
    homeworkId: string;
    studentId: string;
    file: File;
  }) => Promise<{ url: string; fileName: string; mimeType: string }>;
  onMarkFeedbackRead: (submissionId: string) => Promise<void>;
}

type HomeworkGroupKey = 'all' | 'todo' | 'overdue' | 'submitted' | 'marked';

const HOWTO_STORAGE_KEY = 'hf_student_homework_howto_closed';

function countWords(text: string): number {
  const cleaned = text.trim();
  if (!cleaned) return 0;
  return cleaned.split(/\s+/).filter(Boolean).length;
}

function getVisibleFromMs(hw: HomeworkAssignment): number | null {
  const vf = hw.visibleFrom as { toMillis?: () => number; seconds?: number } | string | number | null | undefined;
  if (vf && typeof vf === 'object' && typeof vf.toMillis === 'function') {
    return vf.toMillis();
  }
  if (vf && typeof vf === 'object' && typeof vf.seconds === 'number') {
    return vf.seconds * 1000;
  }
  if (typeof vf === 'number' && Number.isFinite(vf)) return vf;
  if (typeof hw.visibleFromIso === 'string' && hw.visibleFromIso.trim()) {
    const ms = Date.parse(hw.visibleFromIso);
    if (!Number.isNaN(ms)) return ms;
  }
  return null;
}

function getDueMs(dueAt?: string): number | null {
  if (!dueAt) return null;
  const ms = Date.parse(dueAt);
  return Number.isNaN(ms) ? null : ms;
}

function isImageMime(mime?: string, url?: string): boolean {
  if (mime && mime.startsWith('image/')) return true;
  return /\.(png|jpe?g|gif|webp|avif)(\?|$)/i.test(url || '');
}

function isAudioMime(mime?: string, url?: string): boolean {
  if (mime && (mime.startsWith('audio/') || mime === 'video/webm')) return true;
  return /\.(mp3|wav|m4a|ogg|webm|aac)(\?|$)/i.test(url || '');
}

function isPdfMime(mime?: string, url?: string): boolean {
  if (mime === 'application/pdf') return true;
  return /\.pdf(\?|$)/i.test(url || '');
}

export const StudentHomeworkWorkspace: React.FC<StudentHomeworkWorkspaceProps> = ({
  studentId,
  isGuardian = false,
  hideHowToBox = false,
  classes,
  selectedClassId,
  onSelectClass,
  enrolledClassIds: enrolledClassIdsProp = [],
  homeworkList,
  submissions,
  quizzes,
  quizAttempts,
  userTimeZone = DEFAULT_SCHOOL_TIMEZONE,
  schoolTimeZone = DEFAULT_SCHOOL_TIMEZONE,
  onGoToPractice,
  onOpenLinkedQuiz,
  onSubmitHomework,
  onUploadFile,
  onMarkFeedbackRead,
}) => {
  const { t } = useTranslation();
  const location = useLocation();

  const [howToOpen, setHowToOpen] = useState<boolean>(() => {
    try {
      return localStorage.getItem(HOWTO_STORAGE_KEY) !== '1';
    } catch {
      return true;
    }
  });

  const toggleHowTo = () => {
    setHowToOpen((prev) => {
      const next = !prev;
      try {
        localStorage.setItem(HOWTO_STORAGE_KEY, next ? '0' : '1');
      } catch {
        // ignore storage restrictions
      }
      return next;
    });
  };

  const [activeFilter, setActiveFilter] = useState<HomeworkGroupKey>('all');
  const [selectedHomeworkId, setSelectedHomeworkId] = useState<string | null>(null);
  const [fullscreenEmbed, setFullscreenEmbed] = useState<{ title: string; url: string } | null>(null);
  const lastHandledSearchRef = useRef<string>('');

  // Submission composer state
  const [answerText, setAnswerText] = useState('');
  const [answerLink, setAnswerLink] = useState('');
  const [attachmentUrl, setAttachmentUrl] = useState('');
  const [attachmentName, setAttachmentName] = useState('');
  const [attachmentMime, setAttachmentMime] = useState('');
  const [uploadingFile, setUploadingFile] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const submittingRef = useRef(false);
  const draftSubmissionIdRef = useRef<string>(
    `sub_hw_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`
  );
  const [submitNotice, setSubmitNotice] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [markingRead, setMarkingRead] = useState(false);

  useEffect(() => {
    draftSubmissionIdRef.current = `sub_hw_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
  }, [selectedHomeworkId]);

  // Voice recorder state
  const [recording, setRecording] = useState(false);
  const [recordingSeconds, setRecordingSeconds] = useState(0);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const recordChunksRef = useRef<Blob[]>([]);
  const recordTimerRef = useRef<number | null>(null);

  const classById = useMemo(() => {
    const m = new Map<string, ClassCohort>();
    classes.forEach((c) => m.set(c.id, c));
    return m;
  }, [classes]);

  const allEnrolledClassIds = useMemo(() => {
    const set = new Set<string>();
    classes.forEach((c) => {
      if (c.id) set.add(c.id);
    });
    (enrolledClassIdsProp || []).forEach((cid) => {
      if (cid) set.add(cid);
    });
    return set;
  }, [classes, enrolledClassIdsProp]);

  // Strictly student's own class/assigned homework, published, and visible now
  const visibleHomework = useMemo(() => {
    const nowMs = Date.now();
    return homeworkList
      .filter((hw) => {
        if (hw.status !== 'published') return false;
        const visMs = getVisibleFromMs(hw);
        if (visMs !== null && visMs > nowMs) return false;
        const isInStudentIds = Array.isArray(hw.studentIds) && hw.studentIds.includes(studentId);
        const isInAssignedIds =
          Array.isArray(hw.assignedStudentIds) && hw.assignedStudentIds.includes(studentId);
        const isInClass = allEnrolledClassIds.has(hw.classId) || allEnrolledClassIds.size === 0;
        if (!isInClass && !isInStudentIds && !isInAssignedIds) return false;
        if (
          Array.isArray(hw.assignedStudentIds) &&
          hw.assignedStudentIds.length > 0 &&
          !hw.assignedStudentIds.includes(studentId)
        ) {
          return false;
        }
        if (classes.length > 1 && selectedClassId && hw.classId && hw.classId !== selectedClassId) {
          return false;
        }
        return true;
      })
      .sort((a, b) => (a.dueAt || '').localeCompare(b.dueAt || ''));
  }, [homeworkList, allEnrolledClassIds, studentId, classes.length, selectedClassId]);

  // Deep-link support when clicking a homework notification ("New homework", "Homework reminder", "Homework marked")
  useEffect(() => {
    if (visibleHomework.length === 0) return;
    const params = new URLSearchParams(location.search);
    const hwIdParam = (params.get('homeworkId') || '').trim();
    const hwTitleParam = (params.get('hwTitle') || '').trim().toLowerCase();
    const notifParam = (params.get('n') || '').trim();
    if (!hwIdParam && !hwTitleParam && !notifParam) return;

    const searchKey = `${hwIdParam}|${hwTitleParam}|${notifParam}|${visibleHomework.length}`;
    if (lastHandledSearchRef.current === searchKey) return;

    let matched: HomeworkAssignment | undefined;
    if (hwIdParam) {
      matched = visibleHomework.find((hw) => hw.id === hwIdParam);
    }
    if (!matched && hwTitleParam) {
      matched =
        visibleHomework.find((hw) => hw.title.trim().toLowerCase() === hwTitleParam) ||
        visibleHomework.find(
          (hw) =>
            hwTitleParam.includes(hw.title.trim().toLowerCase()) ||
            hw.title.trim().toLowerCase().includes(hwTitleParam)
        );
    }
    if (!matched && visibleHomework.length === 1) {
      matched = visibleHomework[0];
    }

    if (matched) {
      lastHandledSearchRef.current = searchKey;
      setSelectedHomeworkId(matched.id);
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  }, [location.search, visibleHomework]);

  const submissionByHomeworkId = useMemo(() => {
    const m = new Map<string, Submission>();
    const sorted = [...submissions].sort((a, b) => b.submittedAt.localeCompare(a.submittedAt));
    for (const s of sorted) {
      if (s.homeworkId && !m.has(s.homeworkId)) {
        m.set(s.homeworkId, s);
      }
    }
    return m;
  }, [submissions]);

  const quizAttemptByQuizId = useMemo(() => {
    const m = new Map<string, QuizAttempt>();
    const sorted = [...quizAttempts].sort((a, b) => b.scorePct - a.scorePct);
    for (const qa of sorted) {
      if (!m.has(qa.quizId)) m.set(qa.quizId, qa);
    }
    return m;
  }, [quizAttempts]);

  const categorized = useMemo(() => {
    const nowMs = Date.now();
    const todo: HomeworkAssignment[] = [];
    const overdue: HomeworkAssignment[] = [];
    const submitted: HomeworkAssignment[] = [];
    const marked: HomeworkAssignment[] = [];

    for (const hw of visibleHomework) {
      const sub = submissionByHomeworkId.get(hw.id);
      const linkedAttempt =
        hw.taskType === 'quiz_linked' && hw.linkedQuizId
          ? quizAttemptByQuizId.get(hw.linkedQuizId)
          : undefined;

      if (sub?.status === 'Graded' || (hw.taskType === 'quiz_linked' && linkedAttempt)) {
        marked.push(hw);
      } else if (sub && sub.status === 'Submitted') {
        submitted.push(hw);
      } else {
        const dueMs = getDueMs(hw.dueAt);
        if (dueMs !== null && dueMs < nowMs) {
          overdue.push(hw);
        } else {
          todo.push(hw);
        }
      }
    }
    return { todo, overdue, submitted, marked };
  }, [visibleHomework, submissionByHomeworkId, quizAttemptByQuizId]);

  const selectedHomework = useMemo(
    () => visibleHomework.find((hw) => hw.id === selectedHomeworkId) || null,
    [visibleHomework, selectedHomeworkId]
  );

  const selectedSubmission = selectedHomework
    ? submissionByHomeworkId.get(selectedHomework.id)
    : undefined;

  // Populate composer when opening a homework item
  useEffect(() => {
    if (!selectedHomework) return;
    const existing = submissionByHomeworkId.get(selectedHomework.id);
    setAnswerText(existing?.contentText || '');
    setAnswerLink(existing?.linkUrl || '');
    setAttachmentUrl(existing?.attachmentUrl || '');
    setAttachmentName(existing?.attachmentName || '');
    setAttachmentMime(existing?.attachmentMime || '');
    setSubmitNotice(null);
  }, [selectedHomework?.id, selectedSubmission?.id]);

  // Cleanup voice recorder on unmount
  useEffect(() => {
    return () => {
      if (recordTimerRef.current) window.clearInterval(recordTimerRef.current);
      if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
        mediaRecorderRef.current.stop();
      }
    };
  }, []);

  const taskTypeLabel = (type: HomeworkTaskType): string => {
    switch (type) {
      case 'writing':
        return t('homework.typeWriting', 'Writing');
      case 'speaking':
        return t('homework.typeSpeaking', 'Speaking recording');
      case 'worksheet_pdf':
        return t('homework.typeWorksheet', 'Worksheet / PDF upload');
      case 'link':
        return t('homework.typeLink', 'Link');
      case 'quiz_linked':
        return t('homework.typeQuizLinked', 'Quiz-linked');
      default:
        return t('homework.typeWriting', 'Writing');
    }
  };

  const taskTypeIcon = (type: HomeworkTaskType) => {
    switch (type) {
      case 'speaking':
        return <Mic className="w-3.5 h-3.5 text-[#8A1F31]" />;
      case 'worksheet_pdf':
        return <FileText className="w-3.5 h-3.5 text-[#8A1F31]" />;
      case 'link':
        return <Link2 className="w-3.5 h-3.5 text-[#8A1F31]" />;
      case 'quiz_linked':
        return <Play className="w-3.5 h-3.5 text-[#8A1F31]" />;
      default:
        return <PenTool className="w-3.5 h-3.5 text-[#8A1F31]" />;
    }
  };

  const handleFileUpload = async (file: File) => {
    if (!selectedHomework) return;
    const mimeLower = (file.type || '').toLowerCase();
    const nameLower = (file.name || '').toLowerCase();
    const isAudio = mimeLower.startsWith('audio/') || /\.(mp3|m4a|wav|ogg|webm)$/i.test(nameLower);
    const isImage = mimeLower.startsWith('image/') || /\.(png|jpe?g|webp|gif)$/i.test(nameLower);
    if (!isAudio && !isImage) {
      setSubmitNotice({
        type: 'err',
        text: 'For PDFs, slides, documents, or videos, please paste a Google Drive or YouTube link in the link box above.',
      });
      return;
    }
    if (isAudio && file.size > 2 * 1024 * 1024) {
      setSubmitNotice({
        type: 'err',
        text: 'Voice recordings must be under 2 MB. Please record a shorter clip or paste a Google Drive link above.',
      });
      return;
    }
    if (isImage && file.size > 1.5 * 1024 * 1024) {
      setSubmitNotice({
        type: 'err',
        text: 'Photos must be under 1.5 MB. Please choose a smaller image or paste a Google Drive link above.',
      });
      return;
    }
    setUploadingFile(true);
    setSubmitNotice(null);
    try {
      const res = await onUploadFile({
        classId: selectedHomework.classId,
        homeworkId: selectedHomework.id,
        studentId,
        file,
      });
      setAttachmentUrl(res.url);
      setAttachmentName(res.fileName);
      setAttachmentMime(res.mimeType);
    } catch (err) {
      setSubmitNotice({
        type: 'err',
        text:
          err instanceof Error
            ? err.message
            : t('homework.uploadFailed', 'Could not upload file. Please try again.'),
      });
    } finally {
      setUploadingFile(false);
    }
  };

  const startVoiceRecording = async () => {
    if (!selectedHomework || recording) return;
    setSubmitNotice(null);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const mimeType = MediaRecorder.isTypeSupported('audio/webm;codecs=opus')
        ? 'audio/webm;codecs=opus'
        : MediaRecorder.isTypeSupported('audio/webm')
          ? 'audio/webm'
          : MediaRecorder.isTypeSupported('audio/mp4')
            ? 'audio/mp4'
            : '';
      const recorder = mimeType
        ? new MediaRecorder(stream, { mimeType, audioBitsPerSecond: 32000 })
        : new MediaRecorder(stream);
      recordChunksRef.current = [];
      recorder.ondataavailable = (ev) => {
        if (ev.data.size > 0) recordChunksRef.current.push(ev.data);
      };
      recorder.onstop = async () => {
        stream.getTracks().forEach((tr) => tr.stop());
        if (recordTimerRef.current) {
          window.clearInterval(recordTimerRef.current);
          recordTimerRef.current = null;
        }
        setRecording(false);
        const blob = new Blob(recordChunksRef.current, {
          type: recorder.mimeType || 'audio/webm',
        });
        if (blob.size === 0) return;
        const ext = (recorder.mimeType || '').includes('mp4') ? 'm4a' : 'webm';
        const file = new File([blob], `speaking_recording_${Date.now()}.${ext}`, {
          type: recorder.mimeType || 'audio/webm',
        });
        await handleFileUpload(file);
      };
      mediaRecorderRef.current = recorder;
      setRecordingSeconds(0);
      setRecording(true);
      recorder.start();
      recordTimerRef.current = window.setInterval(() => {
        setRecordingSeconds((s) => s + 1);
      }, 1000);
    } catch {
      setSubmitNotice({
        type: 'err',
        text: t(
          'homework.micPermissionError',
          'Microphone permission is required to record audio. You can also upload an audio file instead.'
        ),
      });
    }
  };

  const stopVoiceRecording = () => {
    if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
      mediaRecorderRef.current.stop();
    }
  };

  const handleSubmitForm = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedHomework || isGuardian || submittingRef.current || submitting) return;
    const cohort: ClassCohort = classById.get(selectedHomework.classId) || {
      id: selectedHomework.classId,
      name: selectedHomework.className || 'Class',
      levelId: selectedHomework.levelId,
      courseId: selectedHomework.levelId,
      teacherIds: selectedHomework.teacherIds || [],
      studentIds: selectedHomework.studentIds || [studentId],
      guardianIds: selectedHomework.guardianIds || [],
      type: 'group',
      capacity: 15,
      enrolledCount: 1,
      waitlistEnabled: false,
      scheduleDays: [],
      scheduleTimeMmt: '19:00',
      durationMinutes: 60,
      startDate: '',
      endDate: '',
      joinCode: '',
      joinCodeActive: true,
      status: 'Active',
      published: true,
    };

    const trimmedText = answerText.trim();
    const trimmedLink = answerLink.trim();
    if (!trimmedText && !trimmedLink && !attachmentUrl) {
      setSubmitNotice({
        type: 'err',
        text: t(
          'homework.enterSomethingBeforeSubmit',
          'Please type your answer, upload a file/audio, or paste a link before submitting.'
        ),
      });
      return;
    }

    const dueMs = getDueMs(selectedHomework.dueAt);
    const isLate = dueMs !== null && Date.now() > dueMs;

    submittingRef.current = true;
    setSubmitting(true);
    setSubmitNotice(null);
    try {
      await onSubmitHomework({
        draftSubmissionId: selectedSubmission ? selectedSubmission.id : draftSubmissionIdRef.current,
        homework: selectedHomework,
        cohort,
        existingSubmission: selectedSubmission,
        contentText: trimmedText,
        wordCount: countWords(trimmedText),
        linkUrl: trimmedLink,
        attachmentUrl: attachmentUrl || undefined,
        attachmentName: attachmentName || undefined,
        attachmentMime: attachmentMime || undefined,
        isLate,
      });
      draftSubmissionIdRef.current = `sub_hw_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
      setSubmitNotice({
        type: 'ok',
        text: selectedSubmission
          ? t('homework.resubmittedSuccess', 'Homework updated and sent to your teacher.')
          : t('homework.submittedSuccess', 'Homework submitted! Your teacher will review it soon.'),
      });
    } catch (err) {
      // Keep form answers and draftSubmissionIdRef so retrying sends the same record
      logStudentSaveError(`StudentHomeworkWorkspace.submit:${selectedHomework.id}`, err);
      setSubmitNotice({
        type: 'err',
        text: STUDENT_SAVE_ERROR_MSG,
      });
    } finally {
      submittingRef.current = false;
      setSubmitting(false);
    }
  };

  const renderAttachment = (att: HomeworkAttachment) => {
    const embed = getEmbedUrl(att.kind === 'slides' ? 'Slides' : att.kind === 'video' ? 'Video' : att.kind === 'pdf' ? 'PDF' : 'Link', att.url);
    const directAudio = att.kind === 'audio' ? getGoogleDriveAudioDirectUrl(att.url) : null;

    return (
      <div
        key={att.id}
        className="rounded-xl border border-[#EFE5E3] dark:border-[#2E272B] bg-[#FCF8F7] dark:bg-[#181417] p-3.5 space-y-2.5"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            {att.kind === 'video' ? (
              <Video className="w-4 h-4 text-[#8A1F31] shrink-0" />
            ) : att.kind === 'audio' ? (
              <Volume2 className="w-4 h-4 text-[#8A1F31] shrink-0" />
            ) : att.kind === 'pdf' ? (
              <FileText className="w-4 h-4 text-[#8A1F31] shrink-0" />
            ) : att.kind === 'slides' ? (
              <BookOpen className="w-4 h-4 text-[#8A1F31] shrink-0" />
            ) : (
              <Paperclip className="w-4 h-4 text-[#8A1F31] shrink-0" />
            )}
            <span className="text-sm font-medium text-[#1F1A1C] dark:text-[#F4EDEF] truncate">
              {att.title}
            </span>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            {embed.canEmbed && (att.kind === 'slides' || att.kind === 'pdf') && (
              <button
                type="button"
                onClick={() => setFullscreenEmbed({ title: att.title, url: embed.embedUrl })}
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-[#EFE5E3] dark:border-[#2E272B] bg-white dark:bg-[#1F1A1D] text-xs font-medium text-[#1F1A1C] dark:text-[#F4EDEF] hover:border-[#8A1F31] transition-colors cursor-pointer"
              >
                <Maximize2 className="w-3.5 h-3.5" />
                {t('homework.fullScreen', 'Full screen')}
              </button>
            )}
            <a
              href={att.url}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-[#EFE5E3] dark:border-[#2E272B] bg-white dark:bg-[#1F1A1D] text-xs font-medium text-[#8A1F31] dark:text-[#FF8FA3] hover:border-[#8A1F31] transition-colors"
            >
              {att.kind === 'pdf' || att.kind === 'file' ? (
                <Download className="w-3.5 h-3.5" />
              ) : (
                <ExternalLink className="w-3.5 h-3.5" />
              )}
              {att.kind === 'pdf' || att.kind === 'file'
                ? t('homework.downloadOpen', 'Open / Download')
                : t('homework.openLink', 'Open')}
            </a>
          </div>
        </div>

        {att.kind === 'audio' && directAudio && (
          <audio controls src={directAudio.streamUrl} className="w-full h-10" />
        )}

        {(att.kind === 'slides' || att.kind === 'video' || att.kind === 'pdf') && embed.canEmbed && (
          <div className="rounded-lg overflow-hidden border border-[#EFE5E3] dark:border-[#2E272B] bg-black/5 aspect-video">
            <iframe
              src={embed.embedUrl}
              title={att.title}
              className="w-full h-full border-0"
              allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; fullscreen"
              allowFullScreen
            />
          </div>
        )}
      </div>
    );
  };

  // =========================================================================
  // DETAIL VIEW FOR A SINGLE HOMEWORK
  // =========================================================================
  if (selectedHomework) {
    const dueInfo = formatDeadlineInTimeZone(selectedHomework.dueAt, userTimeZone, schoolTimeZone);
    const dueMs = getDueMs(selectedHomework.dueAt);
    const isPastDue = dueMs !== null && Date.now() > dueMs;
    const isGraded = selectedSubmission?.status === 'Graded';
    const canResubmitNow =
      !isGuardian &&
      selectedSubmission &&
      !isGraded &&
      selectedHomework.allowResubmit &&
      !isPastDue;
    const showComposer =
      !isGuardian &&
      selectedHomework.taskType !== 'quiz_linked' &&
      (!selectedSubmission || canResubmitNow);

    const linkedQuiz = selectedHomework.linkedQuizId
      ? quizzes.find((q) => q.id === selectedHomework.linkedQuizId)
      : undefined;
    const linkedAttempt = selectedHomework.linkedQuizId
      ? quizAttemptByQuizId.get(selectedHomework.linkedQuizId)
      : undefined;

    return (
      <div className="space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <button
            type="button"
            onClick={() => setSelectedHomeworkId(null)}
            className="inline-flex items-center gap-2 min-h-[40px] px-3.5 py-2 rounded-xl border border-[#EFE5E3] dark:border-[#2E272B] bg-white dark:bg-[#1F1A1D] text-sm font-medium text-[#1F1A1C] dark:text-[#F4EDEF] hover:border-[#8A1F31] transition-colors cursor-pointer"
          >
            <ArrowLeft className="w-4 h-4" />
            {t('homework.backToList', 'Back to Homework')}
          </button>

          <div className="flex items-center gap-2 text-xs text-[#6E6468] dark:text-[#A89CA0]">
            <span>{selectedHomework.className}</span>
            {(selectedHomework.lessonCode || selectedHomework.sessionLabel) && (
              <>
                <span aria-hidden="true">·</span>
                <span>{selectedHomework.lessonCode || selectedHomework.sessionLabel}</span>
              </>
            )}
            <span aria-hidden="true">·</span>
            <span className="inline-flex items-center gap-1">
              {taskTypeIcon(selectedHomework.taskType)}
              {taskTypeLabel(selectedHomework.taskType)}
            </span>
          </div>
        </div>

        {/* Main Header + What to do */}
        <div className="hq-card p-5 sm:p-6 space-y-5">
          <div className="flex flex-wrap items-start justify-between gap-4 border-b border-[#EFE5E3] dark:border-[#2E272B] pb-4">
            <div className="space-y-1.5 min-w-0">
              <h2 className="text-xl sm:text-2xl font-bold text-[#1F1A1C] dark:text-[#F4EDEF] text-balance">
                {selectedHomework.title}
              </h2>
              <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-[#6E6468] dark:text-[#A89CA0] tabular-nums">
                <span className="inline-flex items-center gap-1 font-medium text-[#1F1A1C] dark:text-[#F4EDEF]">
                  <Clock className="w-3.5 h-3.5 text-[#8A1F31]" />
                  {t('homework.dueLabel', 'Due')}: {dueInfo?.localLabel || selectedHomework.dueAt}
                </span>
                <span aria-hidden="true">·</span>
                <span>
                  {t('homework.maxScoreLabel', 'Max score')}: {selectedHomework.maxScore}
                </span>
                {selectedHomework.allowResubmit && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span>{t('homework.resubmitAllowedHint', 'Re-submit allowed until due time')}</span>
                  </>
                )}
              </div>
            </div>

            <div className="shrink-0">
              {isGraded ? (
                <div className="inline-flex items-center gap-1.5 text-sm font-semibold text-[#1E633D] dark:text-[#7BE0A8]">
                  <CheckCircle2 className="w-4 h-4" />
                  {t('homework.statusMarked', 'Marked / Feedback ready')}
                </div>
              ) : selectedHomework.taskType === 'quiz_linked' && linkedAttempt ? (
                <div className="inline-flex items-center gap-1.5 text-sm font-semibold text-[#1E633D] dark:text-[#7BE0A8] tabular-nums">
                  <CheckCircle2 className="w-4 h-4" />
                  {t('homework.quizCompletedScore', 'Completed · {{pct}}%', {
                    pct: linkedAttempt.scorePct,
                  })}
                </div>
              ) : selectedSubmission ? (
                <div className="inline-flex items-center gap-1.5 text-sm font-semibold text-[#9A5B13] dark:text-[#F3C677]">
                  <Clock className="w-4 h-4" />
                  {t('homework.statusSubmittedWaiting', 'Submitted – waiting for feedback')}
                </div>
              ) : isPastDue ? (
                <div className="inline-flex items-center gap-1.5 text-sm font-semibold text-[#C4342D] dark:text-[#FF948E]">
                  <AlertCircle className="w-4 h-4" />
                  {t('homework.statusOverdue', 'Overdue')}
                </div>
              ) : (
                <div className="inline-flex items-center gap-1.5 text-sm font-semibold text-[#8A1F31] dark:text-[#FF8FA3]">
                  <PenTool className="w-4 h-4" />
                  {t('homework.statusTodo', 'To do')}
                </div>
              )}
            </div>
          </div>

          {/* What to do Box */}
          <div className="rounded-xl border border-[#EFE5E3] dark:border-[#2E272B] bg-[#FCF8F7] dark:bg-[#181417] p-4 sm:p-5 space-y-3">
            <h3 className="text-sm font-semibold text-[#8A1F31] dark:text-[#FF8FA3]">
              {t('homework.whatToDoTitle', 'What to do')}
            </h3>
            <p className="text-sm sm:text-[15px] leading-relaxed text-[#1F1A1C] dark:text-[#F4EDEF] whitespace-pre-wrap">
              {selectedHomework.instructions}
            </p>

            {(selectedHomework.wordLimitHint || selectedHomework.exampleText) && (
              <div className="pt-3 border-t border-[#EFE5E3] dark:border-[#2E272B] space-y-2.5 text-xs sm:text-sm">
                {selectedHomework.wordLimitHint && (
                  <p className="text-[#1F1A1C] dark:text-[#F4EDEF]">
                    <span className="font-semibold text-[#6E6468] dark:text-[#A89CA0]">
                      {t('homework.wordLimitLabel', 'Word limit')}:{' '}
                    </span>
                    {selectedHomework.wordLimitHint}
                  </p>
                )}
                {selectedHomework.exampleText && (
                  <div className="space-y-1">
                    <p className="font-semibold text-[#6E6468] dark:text-[#A89CA0]">
                      {t('homework.exampleLabel', 'Example')}:
                    </p>
                    <p className="text-[#1F1A1C] dark:text-[#F4EDEF] whitespace-pre-wrap bg-white dark:bg-[#1F1A1D] rounded-lg border border-[#EFE5E3] dark:border-[#2E272B] p-3">
                      {selectedHomework.exampleText}
                    </p>
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Attached Materials */}
          {selectedHomework.attachments && selectedHomework.attachments.length > 0 && (
            <div className="space-y-3">
              <h3 className="text-sm font-semibold text-[#1F1A1C] dark:text-[#F4EDEF]">
                {t('homework.attachedMaterials', 'Attached materials')} ({selectedHomework.attachments.length})
              </h3>
              <div className="space-y-3">
                {selectedHomework.attachments.map(renderAttachment)}
              </div>
            </div>
          )}
        </div>

        {/* Quiz-linked Homework Card */}
        {selectedHomework.taskType === 'quiz_linked' && (
          <div className="hq-card p-5 sm:p-6 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="space-y-1">
                <h3 className="text-base font-semibold text-[#1F1A1C] dark:text-[#F4EDEF]">
                  {selectedHomework.linkedQuizTitle ||
                    linkedQuiz?.title ||
                    t('homework.linkedQuizHeading', 'Linked Quiz Homework')}
                </h3>
                <p className="text-xs text-[#6E6468] dark:text-[#A89CA0]">
                  {linkedAttempt
                    ? t(
                        'homework.linkedQuizResultSummary',
                        'Best recorded score: {{pct}}% ({{score}}/{{max}}). Your result updates this homework automatically.',
                        {
                          pct: linkedAttempt.scorePct,
                          score: linkedAttempt.score,
                          max: linkedAttempt.maxScore,
                        }
                      )
                    : t(
                        'homework.linkedQuizPrompt',
                        'Complete the linked quiz below. Your score will automatically update this homework.'
                      )}
                </p>
              </div>
              {!isGuardian && selectedHomework.linkedQuizId && (
                <button
                  type="button"
                  onClick={() => onOpenLinkedQuiz(selectedHomework.linkedQuizId!)}
                  className="hq-btn-primary text-sm min-h-[42px] whitespace-nowrap"
                >
                  <Play className="w-4 h-4" />
                  {linkedAttempt
                    ? t('homework.retakeLinkedQuiz', 'Open quiz again')
                    : t('homework.openLinkedQuiz', 'Open quiz')}
                </button>
              )}
            </div>
          </div>
        )}

        {/* Teacher Feedback View (when graded) */}
        {isGraded && selectedSubmission && (
          <div className="hq-card p-5 sm:p-6 space-y-4 border-[#2E8B57]/40">
            <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[#EFE5E3] dark:border-[#2E272B] pb-3.5">
              <div>
                <h3 className="text-base sm:text-lg font-semibold text-[#1E633D] dark:text-[#7BE0A8]">
                  {t('homework.teacherFeedbackTitle', "Teacher's feedback")}
                </h3>
                {selectedSubmission.gradedAt && (
                  <p className="text-xs text-[#6E6468] dark:text-[#A89CA0] tabular-nums mt-0.5">
                    {t('homework.markedOn', 'Marked on {{date}}', {
                      date: formatMyanmarDateTime(selectedSubmission.gradedAt, userTimeZone),
                    })}
                  </p>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-3">
                <div className="text-right tabular-nums">
                  <div className="text-xl font-bold text-[#1E633D] dark:text-[#7BE0A8]">
                    {selectedSubmission.score ?? 0}/{selectedSubmission.maxScore}
                  </div>
                  {typeof selectedSubmission.scorePct === 'number' && (
                    <div className="text-xs text-[#6E6468] dark:text-[#A89CA0]">
                      {selectedSubmission.scorePct}%
                    </div>
                  )}
                </div>

                {!isGuardian &&
                  (selectedSubmission.feedbackReadAt ? (
                    <span className="inline-flex items-center gap-1.5 text-xs font-medium text-[#1E633D] dark:text-[#7BE0A8]">
                      <Check className="w-4 h-4" />
                      {t('homework.markedAsRead', 'Read')}
                    </span>
                  ) : (
                    <button
                      type="button"
                      disabled={markingRead}
                      onClick={async () => {
                        setMarkingRead(true);
                        try {
                          await onMarkFeedbackRead(selectedSubmission.id);
                        } finally {
                          setMarkingRead(false);
                        }
                      }}
                      className="hq-btn-primary text-xs min-h-[40px] whitespace-nowrap disabled:opacity-50"
                    >
                      <Check className="w-4 h-4" />
                      {t('homework.markAsRead', 'Mark as read')}
                    </button>
                  ))}
              </div>
            </div>

            {selectedSubmission.approvedFeedback && (
              <div className="space-y-1">
                <p className="text-xs font-semibold text-[#6E6468] dark:text-[#A89CA0]">
                  {t('homework.teacherCommentLabel', 'Comment')}
                </p>
                <p className="text-sm leading-relaxed text-[#1F1A1C] dark:text-[#F4EDEF] whitespace-pre-wrap">
                  {selectedSubmission.approvedFeedback}
                </p>
              </div>
            )}

            {selectedSubmission.corrections && (
              <div className="rounded-xl border border-[#EFE5E3] dark:border-[#2E272B] bg-[#FCF8F7] dark:bg-[#181417] p-3.5 space-y-1">
                <p className="text-xs font-semibold text-[#8A1F31] dark:text-[#FF8FA3]">
                  {t('homework.correctionsLabel', 'Corrections & notes')}
                </p>
                <p className="text-sm leading-relaxed text-[#1F1A1C] dark:text-[#F4EDEF] whitespace-pre-wrap">
                  {selectedSubmission.corrections}
                </p>
              </div>
            )}

            {selectedSubmission.rubricScores &&
              Object.keys(selectedSubmission.rubricScores).length > 0 && (
                <div className="space-y-1.5">
                  <p className="text-xs font-semibold text-[#6E6468] dark:text-[#A89CA0]">
                    {t('homework.rubricBreakdown', 'Rubric breakdown')}
                  </p>
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                    {Object.entries(selectedSubmission.rubricScores).map(([key, val]) => (
                      <div
                        key={key}
                        className="rounded-lg border border-[#EFE5E3] dark:border-[#2E272B] bg-[#FCF8F7] dark:bg-[#181417] px-3 py-2"
                      >
                        <div className="text-xs text-[#6E6468] dark:text-[#A89CA0] capitalize truncate">
                          {key.replace(/_/g, ' ')}
                        </div>
                        <div className="text-sm font-semibold tabular-nums text-[#1F1A1C] dark:text-[#F4EDEF]">
                          {val}/5
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}

            {selectedSubmission.audioFeedbackUrl && (
              <div className="space-y-1.5">
                <p className="text-xs font-semibold text-[#6E6468] dark:text-[#A89CA0] inline-flex items-center gap-1.5">
                  <Volume2 className="w-3.5 h-3.5 text-[#8A1F31]" />
                  {t('homework.audioFeedbackLabel', 'Teacher voice feedback')}
                </p>
                <audio controls src={selectedSubmission.audioFeedbackUrl} className="w-full h-10" />
              </div>
            )}
          </div>
        )}

        {/* Current Submitted Work Summary (always visible once submitted) */}
        {selectedSubmission && (
          <div className="hq-card p-5 sm:p-6 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-base font-semibold text-[#1F1A1C] dark:text-[#F4EDEF]">
                {t('homework.yourSubmissionTitle', 'Your submission')}
              </h3>
              <span className="text-xs text-[#6E6468] dark:text-[#A89CA0] tabular-nums">
                {t('homework.submittedOn', 'Submitted on {{date}}', {
                  date: formatMyanmarDateTime(selectedSubmission.submittedAt, userTimeZone),
                })}
                {selectedSubmission.isLate
                  ? ` · ${t('homework.lateTag', 'Late')}`
                  : ''}
              </span>
            </div>

            {selectedSubmission.contentText && (
              <div className="rounded-xl border border-[#EFE5E3] dark:border-[#2E272B] bg-[#FCF8F7] dark:bg-[#181417] p-3.5 text-sm leading-relaxed text-[#1F1A1C] dark:text-[#F4EDEF] whitespace-pre-wrap">
                {selectedSubmission.contentText}
              </div>
            )}

            {selectedSubmission.attachmentUrl && (
              <div className="rounded-xl border border-[#EFE5E3] dark:border-[#2E272B] bg-[#FCF8F7] dark:bg-[#181417] p-3.5 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-medium text-[#1F1A1C] dark:text-[#F4EDEF] truncate">
                    {selectedSubmission.attachmentName || t('homework.uploadedFile', 'Uploaded file')}
                  </span>
                  <a
                    href={selectedSubmission.attachmentUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="text-xs font-medium text-[#8A1F31] dark:text-[#FF8FA3] inline-flex items-center gap-1 hover:underline shrink-0"
                  >
                    <Download className="w-3.5 h-3.5" />
                    {t('homework.downloadOpen', 'Open / Download')}
                  </a>
                </div>
                {isAudioMime(selectedSubmission.attachmentMime, selectedSubmission.attachmentUrl) && (
                  <audio controls src={selectedSubmission.attachmentUrl} className="w-full h-10" />
                )}
                {isImageMime(selectedSubmission.attachmentMime, selectedSubmission.attachmentUrl) && (
                  <img
                    src={selectedSubmission.attachmentUrl}
                    alt={selectedSubmission.attachmentName || 'Submission'}
                    referrerPolicy="no-referrer"
                    className="max-h-72 rounded-lg border border-[#EFE5E3] dark:border-[#2E272B] object-contain"
                  />
                )}
              </div>
            )}

            {selectedSubmission.linkUrl && (
              <a
                href={selectedSubmission.linkUrl}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1.5 text-xs font-medium text-[#8A1F31] dark:text-[#FF8FA3] hover:underline break-all"
              >
                <ExternalLink className="w-3.5 h-3.5 shrink-0" />
                {selectedSubmission.linkUrl}
              </a>
            )}
          </div>
        )}

        {/* Submit / Re-submit Area */}
        {showComposer && (
          <form onSubmit={handleSubmitForm} className="hq-card p-5 sm:p-6 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-base font-semibold text-[#1F1A1C] dark:text-[#F4EDEF]">
                {selectedSubmission
                  ? t('homework.resubmitTitle', 'Update & re-submit homework')
                  : t('homework.submitWorkTitle', 'Submit your homework')}
              </h3>
              <span className="text-xs font-medium text-[#6E6468] dark:text-[#A89CA0] tabular-nums">
                {countWords(answerText)} {t('homework.wordsUnit', 'words')}
              </span>
            </div>

            {/* Typed Answer */}
            <div className="space-y-1.5">
              <label className="block text-xs font-semibold text-[#1F1A1C] dark:text-[#F4EDEF]">
                {t('homework.typeAnswerLabel', 'Type your answer')}
              </label>
              <textarea
                rows={5}
                value={answerText}
                onChange={(e) => setAnswerText(e.target.value)}
                placeholder={t(
                  'homework.typeAnswerPlaceholder',
                  'Write your answer, essay, or notes for your teacher here...'
                )}
                className="hq-input text-sm leading-relaxed"
              />
            </div>

            {/* File / Photo / PDF / Audio Upload + Voice Recording */}
            <div className="space-y-2">
              <label className="block text-xs font-semibold text-[#1F1A1C] dark:text-[#F4EDEF]">
                {t('homework.uploadLabel', 'Upload a photo (max 1.5 MB) or voice recording (max 2 MB), or paste a Google Drive / YouTube link above')}
              </label>

              <div className="flex flex-wrap items-center gap-2.5">
                <label className="inline-flex items-center gap-2 min-h-[42px] px-3.5 py-2 rounded-xl border border-[#EFE5E3] dark:border-[#2E272B] bg-[#FCF8F7] dark:bg-[#181417] text-xs font-medium text-[#1F1A1C] dark:text-[#F4EDEF] hover:border-[#8A1F31] transition-colors cursor-pointer">
                  <Upload className="w-4 h-4 text-[#8A1F31]" />
                  {uploadingFile
                    ? t('homework.uploading', 'Uploading...')
                    : t('homework.chooseFileBtn', 'Choose photo / audio')}
                  <input
                    type="file"
                    accept="image/*,audio/*"
                    className="hidden"
                    disabled={uploadingFile}
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      if (f) void handleFileUpload(f);
                      e.target.value = '';
                    }}
                  />
                </label>

                {typeof window !== 'undefined' && 'MediaRecorder' in window && (
                  <button
                    type="button"
                    disabled={uploadingFile}
                    onClick={recording ? stopVoiceRecording : startVoiceRecording}
                    className={`inline-flex items-center gap-2 min-h-[42px] px-3.5 py-2 rounded-xl border text-xs font-medium transition-colors cursor-pointer ${
                      recording
                        ? 'border-[#C4342D] bg-[#C4342D]/10 text-[#C4342D]'
                        : 'border-[#EFE5E3] dark:border-[#2E272B] bg-[#FCF8F7] dark:bg-[#181417] text-[#1F1A1C] dark:text-[#F4EDEF] hover:border-[#8A1F31]'
                    }`}
                  >
                    {recording ? (
                      <>
                        <Square className="w-3.5 h-3.5 fill-current" />
                        {t('homework.stopRecording', 'Stop recording')} ({recordingSeconds}s)
                      </>
                    ) : (
                      <>
                        <Mic className="w-4 h-4 text-[#8A1F31]" />
                        {t('homework.recordVoiceBtn', 'Record voice')}
                      </>
                    )}
                  </button>
                )}
              </div>

              {attachmentUrl && (
                <div className="rounded-xl border border-[#EFE5E3] dark:border-[#2E272B] bg-[#FCF8F7] dark:bg-[#181417] p-3 flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    <Paperclip className="w-4 h-4 text-[#8A1F31] shrink-0" />
                    <span className="text-xs font-medium text-[#1F1A1C] dark:text-[#F4EDEF] truncate">
                      {attachmentName || t('homework.attachedFile', 'Attached file')}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setAttachmentUrl('');
                      setAttachmentName('');
                      setAttachmentMime('');
                    }}
                    className="text-xs text-[#C4342D] hover:underline inline-flex items-center gap-1 cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" />
                    {t('homework.removeFile', 'Remove')}
                  </button>
                  {isAudioMime(attachmentMime, attachmentUrl) && (
                    <audio controls src={attachmentUrl} className="w-full h-9 mt-1" />
                  )}
                  {isPdfMime(attachmentMime, attachmentUrl) && (
                    <a
                      href={attachmentUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="w-full text-xs text-[#8A1F31] hover:underline"
                    >
                      {t('homework.previewPdf', 'Preview uploaded PDF')}
                    </a>
                  )}
                </div>
              )}
            </div>

            {/* Paste Link */}
            <div className="space-y-1.5">
              <label className="block text-xs font-semibold text-[#1F1A1C] dark:text-[#F4EDEF]">
                {t('homework.pasteLinkLabel', 'Or paste a link (Google Doc, Drive, Vocaroo, etc.)')}
              </label>
              <input
                type="url"
                value={answerLink}
                onChange={(e) => setAnswerLink(e.target.value)}
                placeholder="https://docs.google.com/..."
                className="hq-input text-xs"
              />
            </div>

            {submitNotice && (
              <div
                className={`rounded-xl border px-3.5 py-2.5 text-xs font-medium break-words min-w-0 leading-relaxed ${
                  submitNotice.type === 'ok'
                    ? 'border-[#2E8B57]/40 bg-[#2E8B57]/10 text-[#1E633D] dark:text-[#7BE0A8]'
                    : 'border-[#C4342D]/40 bg-[#C4342D]/10 text-[#9E1F19] dark:text-[#FF948E]'
                }`}
              >
                {submitNotice.text}
              </div>
            )}

            <div className="flex justify-end">
              <button
                type="submit"
                disabled={submitting || uploadingFile || recording}
                className="hq-btn-primary text-sm min-h-[44px] disabled:opacity-50"
              >
                {selectedSubmission ? (
                  <RefreshCw className="w-4 h-4" />
                ) : (
                  <Send className="w-4 h-4" />
                )}
                {submitting
                  ? t('homework.submitting', 'Submitting...')
                  : selectedSubmission
                    ? t('homework.resubmitBtn', 'Re-submit homework')
                    : t('homework.submitBtn', 'Submit homework')}
              </button>
            </div>
          </form>
        )}

        {/* Fullscreen Embed Modal */}
        {fullscreenEmbed && (
          <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex flex-col p-3 sm:p-6">
            <div className="flex items-center justify-between gap-3 pb-3 text-white">
              <h3 className="text-sm sm:text-base font-semibold truncate">{fullscreenEmbed.title}</h3>
              <button
                type="button"
                onClick={() => setFullscreenEmbed(null)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white/15 hover:bg-white/25 text-xs font-medium cursor-pointer"
              >
                <X className="w-4 h-4" />
                {t('common.close', 'Close')}
              </button>
            </div>
            <div className="flex-1 rounded-xl overflow-hidden bg-white">
              <iframe
                src={fullscreenEmbed.url}
                title={fullscreenEmbed.title}
                className="w-full h-full border-0"
                allowFullScreen
              />
            </div>
          </div>
        )}
      </div>
    );
  }

  // =========================================================================
  // HOMEWORK LIST VIEW (GROUPED: TO DO / OVERDUE / SUBMITTED / MARKED)
  // =========================================================================
  const renderHomeworkCard = (hw: HomeworkAssignment, group: 'todo' | 'overdue' | 'submitted' | 'marked') => {
    const sub = submissionByHomeworkId.get(hw.id);
    const linkedAttempt =
      hw.taskType === 'quiz_linked' && hw.linkedQuizId
        ? quizAttemptByQuizId.get(hw.linkedQuizId)
        : undefined;
    const dueInfo = formatDeadlineInTimeZone(hw.dueAt, userTimeZone, schoolTimeZone);

    let actionLabel = t('homework.actionStart', 'Start');
    if (group === 'marked') {
      actionLabel = t('homework.actionViewFeedback', 'View feedback');
    } else if (group === 'submitted') {
      actionLabel = hw.allowResubmit
        ? t('homework.actionContinue', 'Continue')
        : t('homework.actionView', 'Open');
    } else if (hw.taskType === 'quiz_linked') {
      actionLabel = t('homework.openLinkedQuiz', 'Open quiz');
    }

    return (
      <div
        key={hw.id}
        className="rounded-xl border border-[#EFE5E3] dark:border-[#2E272B] bg-white dark:bg-[#1F1A1D] p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4 hover:border-[#8A1F31]/40 transition-colors"
      >
        <div className="space-y-1.5 min-w-0">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-[#6E6468] dark:text-[#A89CA0]">
            <span className="font-medium text-[#8A1F31] dark:text-[#FF8FA3]">{hw.className}</span>
            {(hw.lessonCode || hw.sessionLabel || hw.lessonTitle) && (
              <>
                <span aria-hidden="true">·</span>
                <span>{hw.lessonCode || hw.sessionLabel || hw.lessonTitle}</span>
              </>
            )}
            <span aria-hidden="true">·</span>
            <span className="inline-flex items-center gap-1">
              {taskTypeIcon(hw.taskType)}
              {taskTypeLabel(hw.taskType)}
            </span>
          </div>

          <h3 className="text-base font-semibold text-[#1F1A1C] dark:text-[#F4EDEF] leading-snug">
            {hw.title}
          </h3>

          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs tabular-nums">
            <span
              className={`inline-flex items-center gap-1 ${
                group === 'overdue'
                  ? 'text-[#C4342D] dark:text-[#FF948E] font-medium'
                  : 'text-[#6E6468] dark:text-[#A89CA0]'
              }`}
            >
              <Clock className="w-3.5 h-3.5 shrink-0" />
              {t('homework.dueLabel', 'Due')}: {dueInfo?.localLabel || hw.dueAt}
            </span>

            {group === 'overdue' && (
              <span className="inline-flex items-center gap-1 font-semibold text-[#C4342D] dark:text-[#FF948E]">
                <AlertCircle className="w-3.5 h-3.5" />
                {t('homework.statusOverdue', 'Overdue')}
              </span>
            )}

            {group === 'submitted' && sub && (
              <span className="inline-flex items-center gap-1 font-medium text-[#9A5B13] dark:text-[#F3C677]">
                <Clock className="w-3.5 h-3.5" />
                {t('homework.submittedOn', 'Submitted on {{date}}', {
                  date: formatMyanmarDateTime(sub.submittedAt, userTimeZone),
                })}
              </span>
            )}

            {group === 'marked' && (
              <span className="inline-flex items-center gap-1 font-semibold text-[#1E633D] dark:text-[#7BE0A8]">
                <CheckCircle2 className="w-3.5 h-3.5" />
                {sub
                  ? `${sub.score ?? 0}/${sub.maxScore} (${sub.scorePct ?? 0}%)`
                  : linkedAttempt
                    ? `${linkedAttempt.scorePct}%`
                    : t('homework.statusMarked', 'Marked / Feedback ready')}
                {sub && !sub.feedbackReadAt && !isGuardian && (
                  <span className="text-[#8A1F31] dark:text-[#FF8FA3] font-semibold">
                    · {t('homework.unreadFeedback', 'New feedback')}
                  </span>
                )}
              </span>
            )}
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => setSelectedHomeworkId(hw.id)}
            className={`min-h-[42px] px-4 py-2 rounded-xl text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap transition-colors cursor-pointer ${
              group === 'todo' || group === 'overdue'
                ? 'hq-btn-primary'
                : 'border border-[#EFE5E3] dark:border-[#2E272B] bg-[#FCF8F7] dark:bg-[#181417] text-[#1F1A1C] dark:text-[#F4EDEF] hover:border-[#8A1F31]'
            }`}
          >
            {actionLabel}
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>
    );
  };

  const sections: Array<{
    key: Exclude<HomeworkGroupKey, 'all'>;
    title: string;
    items: HomeworkAssignment[];
    accentClass: string;
  }> = [
    {
      key: 'todo',
      title: t('homework.groupTodo', 'To do'),
      items: categorized.todo,
      accentClass: 'text-[#8A1F31] dark:text-[#FF8FA3]',
    },
    {
      key: 'overdue',
      title: t('homework.groupOverdue', 'Overdue'),
      items: categorized.overdue,
      accentClass: 'text-[#C4342D] dark:text-[#FF948E]',
    },
    {
      key: 'submitted',
      title: t('homework.groupSubmitted', 'Submitted – waiting for feedback'),
      items: categorized.submitted,
      accentClass: 'text-[#9A5B13] dark:text-[#F3C677]',
    },
    {
      key: 'marked',
      title: t('homework.groupMarked', 'Marked / Feedback ready'),
      items: categorized.marked,
      accentClass: 'text-[#1E633D] dark:text-[#7BE0A8]',
    },
  ];

  const visibleSections = sections.filter(
    (s) => (activeFilter === 'all' ? s.items.length > 0 : s.key === activeFilter)
  );

  return (
    <div className="space-y-5">
      {/* Top Small Banner: Looking for quizzes? Go to Practice & Quizzes */}
      <div className="rounded-xl border border-[#EFE5E3] dark:border-[#2E272B] bg-[#FCF8F7] dark:bg-[#1F1A1D] px-4 py-3 flex flex-wrap items-center justify-between gap-2.5">
        <p className="text-xs sm:text-sm text-[#1F1A1C] dark:text-[#F4EDEF]">
          {t('homework.lookingForQuizzes', 'Looking for quizzes?')}{' '}
          <span className="text-[#6E6468] dark:text-[#A89CA0]">
            {t(
              'homework.quizzesLiveInPractice',
              'All lesson quizzes and practice sets live in Practice & Quizzes.'
            )}
          </span>
        </p>
        <button
          type="button"
          onClick={onGoToPractice}
          className="inline-flex items-center gap-1.5 text-xs sm:text-sm font-semibold text-[#8A1F31] dark:text-[#FF8FA3] hover:underline whitespace-nowrap cursor-pointer min-h-[36px]"
        >
          {t('homework.goToPracticeQuizzes', 'Go to Practice & Quizzes')}
          <ArrowRight className="w-3.5 h-3.5" />
        </button>
      </div>

      {classes.length > 1 && onSelectClass && (
        <div className="rounded-xl border border-[#EFE5E3] dark:border-[#2E272B] bg-white dark:bg-[#1F1A1D] p-3.5 flex flex-wrap items-center justify-between gap-2.5">
          <span className="text-xs font-bold text-[#6E6468] dark:text-[#A89CA0]">
            {t('student.classSelectorLabel', 'Class')}:
          </span>
          <div className="flex flex-wrap items-center gap-1.5">
            {classes.map((cls) => (
              <button
                key={cls.id}
                type="button"
                onClick={() => onSelectClass(cls.id)}
                className={`px-3 py-1.5 rounded-lg text-xs font-bold border transition cursor-pointer ${
                  selectedClassId === cls.id
                    ? 'bg-[#8A1F31] text-white border-[#8A1F31]'
                    : 'bg-[#FCF8F7] dark:bg-[#181417] text-[#1F1A1C] dark:text-white border-[#EFE5E3] dark:border-[#2E272B] hover:border-[#8A1F31]'
                }`}
              >
                {cls.name} (Level {cls.levelId})
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Collapsible "How homework works" Box (remembers closed; merged into StudentTabHelpBox for students) */}
      {!hideHowToBox && (
        <div className="rounded-xl border border-[#EFE5E3] dark:border-[#2E272B] bg-white dark:bg-[#1F1A1D] overflow-hidden">
          <button
            type="button"
            onClick={toggleHowTo}
            aria-expanded={howToOpen}
            className="w-full px-4 sm:px-5 py-3.5 flex items-center justify-between gap-3 text-left hover:bg-[#FCF8F7] dark:hover:bg-white/5 transition-colors cursor-pointer"
          >
            <div className="flex items-center gap-2.5 min-w-0">
              <HelpCircle className="w-4 h-4 text-[#8A1F31] shrink-0" />
              <span className="text-sm font-semibold text-[#1F1A1C] dark:text-[#F4EDEF]">
                {t('homework.howItWorksTitle', 'How homework works')}
              </span>
            </div>
            <span className="inline-flex items-center gap-1 text-xs font-medium text-[#6E6468] dark:text-[#A89CA0] shrink-0">
              {howToOpen ? t('homework.hideGuide', 'Hide') : t('homework.showGuide', 'Show')}
              {howToOpen ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
            </span>
          </button>

          {howToOpen && (
            <div className="px-4 sm:px-5 pb-4 pt-1 border-t border-[#EFE5E3] dark:border-[#2E272B]">
              <ol className="grid grid-cols-1 sm:grid-cols-5 gap-3 pt-3 text-xs sm:text-sm">
                {[
                  t('homework.studentStep1', '1) Open the homework.'),
                  t('homework.studentStep2', '2) Read What to do.'),
                  t('homework.studentStep3', '3) Do the task.'),
                  t('homework.studentStep4', '4) Submit before the due time.'),
                  t('homework.studentStep5', "5) Read your teacher's feedback."),
                ].map((stepText, idx) => (
                  <li
                    key={idx}
                    className="rounded-lg bg-[#FCF8F7] dark:bg-[#181417] border border-[#EFE5E3] dark:border-[#2E272B] p-3 text-[#1F1A1C] dark:text-[#F4EDEF] leading-snug"
                  >
                    {stepText}
                  </li>
                ))}
              </ol>
            </div>
          )}
        </div>
      )}

      {/* Empty State when no homework assigned yet */}
      {visibleHomework.length === 0 ? (
        <div className="hq-card p-8 sm:p-10 text-center space-y-4">
          <div className="space-y-1.5 max-w-md mx-auto">
            <h2 className="text-lg sm:text-xl font-semibold text-[#1F1A1C] dark:text-[#F4EDEF]">
              {t('homework.emptyTitle', 'No homework right now 🎉')}
            </h2>
            <p className="text-sm text-[#6E6468] dark:text-[#A89CA0]">
              {t(
                'homework.emptySubtitle',
                'Check Practice & Quizzes for extra practice'
              )}
            </p>
          </div>
          <div>
            <button
              type="button"
              onClick={onGoToPractice}
              className="hq-btn-primary text-sm min-h-[44px]"
            >
              {t('homework.goToPracticeQuizzes', 'Go to Practice & Quizzes')}
              <ArrowRight className="w-4 h-4" />
            </button>
          </div>
        </div>
      ) : (
        <>
          {/* Filter Segmented Control */}
          <div className="flex flex-wrap items-center gap-1.5 p-1 bg-[#F4ECEA] dark:bg-[#181417] rounded-xl w-fit max-w-full overflow-x-auto">
            {(
              [
                { key: 'all', label: t('homework.filterAll', 'All'), count: visibleHomework.length },
                { key: 'todo', label: t('homework.groupTodo', 'To do'), count: categorized.todo.length },
                { key: 'overdue', label: t('homework.groupOverdue', 'Overdue'), count: categorized.overdue.length },
                { key: 'submitted', label: t('homework.filterSubmitted', 'Submitted'), count: categorized.submitted.length },
                { key: 'marked', label: t('homework.filterMarked', 'Marked'), count: categorized.marked.length },
              ] as const
            ).map((tab) => (
              <button
                key={tab.key}
                type="button"
                onClick={() => setActiveFilter(tab.key)}
                className={`px-3 py-2 rounded-lg text-xs font-medium whitespace-nowrap shrink-0 transition-colors tabular-nums cursor-pointer ${
                  activeFilter === tab.key
                    ? 'bg-white dark:bg-[#1F1A1D] text-[#1F1A1C] dark:text-[#F4EDEF] shadow-sm'
                    : 'text-[#6E6468] dark:text-[#A89CA0] hover:text-[#1F1A1C] dark:hover:text-[#F4EDEF]'
                }`}
              >
                {tab.label} ({tab.count})
              </button>
            ))}
          </div>

          {/* Grouped Sections */}
          <div className="space-y-6">
            {visibleSections.map((sec) => (
              <section key={sec.key} className="space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <h2 className={`text-sm font-semibold ${sec.accentClass} tabular-nums`}>
                    {sec.title} ({sec.items.length})
                  </h2>
                </div>
                {sec.items.length === 0 ? (
                  <p className="text-xs text-[#6E6468] dark:text-[#A89CA0] py-3">
                    {t('homework.noneInGroup', 'No homework in this group.')}
                  </p>
                ) : (
                  <div className="space-y-3">
                    {sec.items.map((hw) => renderHomeworkCard(hw, sec.key))}
                  </div>
                )}
              </section>
            ))}
          </div>
        </>
      )}
    </div>
  );
};
