import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  AlertCircle,
  Bell,
  BookOpen,
  Calendar,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  Download,
  Edit3,
  ExternalLink,
  FileText,
  HelpCircle,
  Link2,
  Mic,
  Paperclip,
  PenTool,
  Play,
  Plus,
  Send,
  Square,
  Trash2,
  Upload,
  Users,
  Volume2,
  X,
} from 'lucide-react';
import {
  ClassCohort,
  ClassLessonDoc,
  ClassSession,
  CommentBankItem,
  HomeworkAssignment,
  HomeworkAttachment,
  HomeworkSubmissionMethod,
  HomeworkTaskType,
  Quiz,
  QuizAttempt,
  RubricConfig,
  Submission,
  UserProfile,
} from '../types/hq';
import { formatMyanmarDateTime, sanitizeId } from '../utils/myanmar';
import {
  DEFAULT_SCHOOL_TIMEZONE,
  formatDeadlineInTimeZone,
  zonedDateTimeToUtcIso,
} from '../utils/worldTime';
import { AiFeedbackAssistant } from './AiFeedbackAssistant';

interface StaffHomeworkWorkspaceProps {
  role: 'teacher' | 'owner' | 'admin';
  actor: { uid: string; email: string; role: string; displayName?: string };
  classes: ClassCohort[];
  sessions: ClassSession[];
  classLessons: ClassLessonDoc[];
  students: UserProfile[];
  quizzes: Quiz[];
  quizAttempts: QuizAttempt[];
  homeworkList: HomeworkAssignment[];
  submissions: Submission[];
  rubrics: RubricConfig[];
  commentBank: CommentBankItem[];
  userTimeZone?: string;
  schoolTimeZone?: string;
  onSaveHomework: (params: {
    homework: Omit<HomeworkAssignment, 'id' | 'createdAt' | 'updatedAt' | 'visibleFrom'> & {
      id?: string;
      createdAt?: string;
    };
    cohort: ClassCohort;
    notifyStudents?: boolean;
  }) => Promise<HomeworkAssignment>;
  onDeleteHomework: (homeworkId: string) => Promise<void>;
  onRemindStudent: (params: {
    homework: HomeworkAssignment;
    studentUid: string;
    studentName: string;
  }) => Promise<void>;
  onGradeSubmission: (params: {
    submission: Submission;
    rubricScores?: Record<string, number>;
    score: number;
    maxScore: number;
    approvedFeedback: string;
    corrections?: string;
    audioFeedbackUrl?: string;
  }) => Promise<void>;
  onUploadFile: (params: {
    scope: 'attachment' | 'feedback';
    classId: string;
    homeworkId: string;
    studentId?: string;
    file: File;
    visibleFromMs?: number | null;
    assignedStudentIds?: string[];
  }) => Promise<{ url: string; fileName: string; mimeType: string }>;
}

const STAFF_HOWTO_KEY = 'hf_staff_homework_howto_closed';

function toLocalInputValue(iso?: string): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function defaultDueInputValue(): string {
  const d = new Date(Date.now() + 3 * 24 * 60 * 60 * 1000);
  d.setHours(21, 0, 0, 0);
  return toLocalInputValue(d.toISOString());
}

function isAudioMime(mime?: string, url?: string): boolean {
  if (mime && (mime.startsWith('audio/') || mime === 'video/webm')) return true;
  return /\.(mp3|wav|m4a|ogg|webm|aac)(\?|$)/i.test(url || '');
}

function isImageMime(mime?: string, url?: string): boolean {
  if (mime && mime.startsWith('image/')) return true;
  return /\.(png|jpe?g|gif|webp|avif)(\?|$)/i.test(url || '');
}

export const StaffHomeworkWorkspace: React.FC<StaffHomeworkWorkspaceProps> = ({
  actor,
  classes,
  sessions,
  classLessons,
  students,
  quizzes,
  quizAttempts,
  homeworkList,
  submissions,
  rubrics,
  commentBank,
  userTimeZone = DEFAULT_SCHOOL_TIMEZONE,
  schoolTimeZone = DEFAULT_SCHOOL_TIMEZONE,
  onSaveHomework,
  onDeleteHomework,
  onRemindStudent,
  onGradeSubmission,
  onUploadFile,
}) => {
  const { t } = useTranslation();

  const [howToOpen, setHowToOpen] = useState<boolean>(() => {
    try {
      return localStorage.getItem(STAFF_HOWTO_KEY) !== '1';
    } catch {
      return true;
    }
  });

  const toggleHowTo = () => {
    setHowToOpen((prev) => {
      const next = !prev;
      try {
        localStorage.setItem(STAFF_HOWTO_KEY, next ? '0' : '1');
      } catch {
        // ignore
      }
      return next;
    });
  };

  // Filters
  const [classFilter, setClassFilter] = useState<string>('ALL');
  const [statusFilter, setStatusFilter] = useState<'all' | 'published' | 'draft'>('all');
  const [selectedHomeworkId, setSelectedHomeworkId] = useState<string | null>(null);
  const [showForm, setShowForm] = useState(false);
  const [editingHomework, setEditingHomework] = useState<HomeworkAssignment | null>(null);

  // Create/Edit Form State
  const [formClassId, setFormClassId] = useState<string>(classes[0]?.id || '');
  const [formSessionId, setFormSessionId] = useState<string>('');
  const [formLessonCode, setFormLessonCode] = useState<string>('');
  const [formTitle, setFormTitle] = useState<string>('');
  const [formInstructions, setFormInstructions] = useState<string>('');
  const [formWordLimit, setFormWordLimit] = useState<string>('');
  const [formExample, setFormExample] = useState<string>('');
  const [formTaskType, setFormTaskType] = useState<HomeworkTaskType>('writing');
  const [formSubTypes, setFormSubTypes] = useState<HomeworkSubmissionMethod[]>(['text', 'file']);
  const [formLinkedQuizId, setFormLinkedQuizId] = useState<string>('');
  const [formDueInput, setFormDueInput] = useState<string>(defaultDueInputValue());
  const [formVisibleFromInput, setFormVisibleFromInput] = useState<string>('');
  const [formMaxScore, setFormMaxScore] = useState<number>(20);
  const [formRubricType, setFormRubricType] = useState<'writing' | 'speaking' | 'none'>('writing');
  const [formAllowResubmit, setFormAllowResubmit] = useState<boolean>(true);
  const [formAssignMode, setFormAssignMode] = useState<'all' | 'specific'>('all');
  const [formAssignedStudentIds, setFormAssignedStudentIds] = useState<string[]>([]);
  const [formAttachments, setFormAttachments] = useState<HomeworkAttachment[]>([]);
  const [newAttTitle, setNewAttTitle] = useState('');
  const [newAttKind, setNewAttKind] = useState<HomeworkAttachment['kind']>('pdf');
  const [newAttUrl, setNewAttUrl] = useState('');
  const [uploadingAttachment, setUploadingAttachment] = useState(false);
  const [savingForm, setSavingForm] = useState(false);
  const [formNotice, setFormNotice] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  // Reminder feedback map
  const [remindedMap, setRemindedMap] = useState<Record<string, boolean>>({});
  const [remindingUid, setRemindingUid] = useState<string | null>(null);

  // Marking Modal State
  const [markingTarget, setMarkingTarget] = useState<{
    homework: HomeworkAssignment;
    submission: Submission;
  } | null>(null);
  const [markScore, setMarkScore] = useState<number>(0);
  const [markRubricScores, setMarkRubricScores] = useState<Record<string, number>>({});
  const [markComment, setMarkComment] = useState<string>('');
  const [markCorrections, setMarkCorrections] = useState<string>('');
  const [markAudioUrl, setMarkAudioUrl] = useState<string>('');
  const [uploadingAudioFeedback, setUploadingAudioFeedback] = useState(false);
  const [savingMark, setSavingMark] = useState(false);
  const [markNotice, setMarkNotice] = useState<string | null>(null);

  // Voice feedback recorder
  const [recordingFeedback, setRecordingFeedback] = useState(false);
  const [recordingSec, setRecordingSec] = useState(0);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const timerRef = useRef<number | null>(null);

  useEffect(() => {
    if (!formClassId && classes[0]?.id) setFormClassId(classes[0].id);
  }, [classes, formClassId]);

  useEffect(() => {
    return () => {
      if (timerRef.current) window.clearInterval(timerRef.current);
      if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
        mediaRecorderRef.current.stop();
      }
    };
  }, []);

  const classById = useMemo(() => {
    const m = new Map<string, ClassCohort>();
    classes.forEach((c) => m.set(c.id, c));
    return m;
  }, [classes]);

  const studentById = useMemo(() => {
    const m = new Map<string, UserProfile>();
    students.forEach((s) => m.set(s.uid, s));
    return m;
  }, [students]);

  const myClassIds = useMemo(() => new Set(classes.map((c) => c.id)), [classes]);

  const scopedHomework = useMemo(() => {
    return homeworkList
      .filter((hw) => {
        if (!myClassIds.has(hw.classId)) return false;
        if (classFilter !== 'ALL' && hw.classId !== classFilter) return false;
        if (statusFilter !== 'all' && hw.status !== statusFilter) return false;
        return true;
      })
      .sort((a, b) => (b.updatedAt || '').localeCompare(a.updatedAt || ''));
  }, [homeworkList, myClassIds, classFilter, statusFilter]);

  const selectedHomework = useMemo(() => {
    if (selectedHomeworkId) {
      const found = scopedHomework.find((h) => h.id === selectedHomeworkId);
      if (found) return found;
    }
    return scopedHomework[0] || null;
  }, [scopedHomework, selectedHomeworkId]);

  const formCohort = classById.get(formClassId);
  const formSessions = useMemo(
    () =>
      sessions
        .filter((s) => s.classId === formClassId)
        .sort((a, b) => `${a.date}_${a.startTimeMmt}`.localeCompare(`${b.date}_${b.startTimeMmt}`)),
    [sessions, formClassId]
  );
  const formClassLessons = useMemo(
    () => classLessons.filter((cl) => cl.classId === formClassId),
    [classLessons, formClassId]
  );
  const formClassStudents = useMemo(() => {
    if (!formCohort) return [];
    return (formCohort.studentIds || []).map((uid) => ({
      uid,
      name: studentById.get(uid)?.displayName || uid,
    }));
  }, [formCohort, studentById]);

  const formAvailableQuizzes = useMemo(() => {
    if (!formCohort) return quizzes;
    return quizzes.filter(
      (q) =>
        q.published !== false &&
        (q.classId === formCohort.id || !q.classId) &&
        (!formCohort.levelId || q.levelId === formCohort.levelId)
    );
  }, [quizzes, formCohort]);

  const resetCreateForm = () => {
    setEditingHomework(null);
    setFormClassId(classFilter !== 'ALL' ? classFilter : classes[0]?.id || '');
    setFormSessionId('');
    setFormLessonCode('');
    setFormTitle('');
    setFormInstructions('');
    setFormWordLimit('');
    setFormExample('');
    setFormTaskType('writing');
    setFormSubTypes(['text', 'file']);
    setFormLinkedQuizId('');
    setFormDueInput(defaultDueInputValue());
    setFormVisibleFromInput('');
    setFormMaxScore(20);
    setFormRubricType('writing');
    setFormAllowResubmit(true);
    setFormAssignMode('all');
    setFormAssignedStudentIds([]);
    setFormAttachments([]);
    setNewAttTitle('');
    setNewAttUrl('');
    setFormNotice(null);
    setShowForm(true);
  };

  const openEditForm = (hw: HomeworkAssignment) => {
    setEditingHomework(hw);
    setFormClassId(hw.classId);
    setFormSessionId(hw.sessionId || '');
    setFormLessonCode(hw.lessonCode || '');
    setFormTitle(hw.title);
    setFormInstructions(hw.instructions);
    setFormWordLimit(hw.wordLimitHint || '');
    setFormExample(hw.exampleText || '');
    setFormTaskType(hw.taskType);
    setFormSubTypes(hw.submissionTypes?.length ? hw.submissionTypes : ['text']);
    setFormLinkedQuizId(hw.linkedQuizId || '');
    setFormDueInput(toLocalInputValue(hw.dueAt));
    setFormVisibleFromInput(toLocalInputValue(hw.visibleFromIso));
    setFormMaxScore(hw.maxScore || 20);
    setFormRubricType(hw.rubricType || 'none');
    setFormAllowResubmit(Boolean(hw.allowResubmit));
    if (hw.assignedStudentIds && hw.assignedStudentIds.length > 0) {
      setFormAssignMode('specific');
      setFormAssignedStudentIds(hw.assignedStudentIds);
    } else {
      setFormAssignMode('all');
      setFormAssignedStudentIds([]);
    }
    setFormAttachments(hw.attachments || []);
    setFormNotice(null);
    setShowForm(true);
  };

  const handleTaskTypeChange = (next: HomeworkTaskType) => {
    setFormTaskType(next);
    if (next === 'writing') {
      setFormSubTypes(['text', 'file']);
      setFormRubricType('writing');
    } else if (next === 'speaking') {
      setFormSubTypes(['audio', 'link']);
      setFormRubricType('speaking');
    } else if (next === 'worksheet_pdf') {
      setFormSubTypes(['file', 'text']);
      setFormRubricType('none');
    } else if (next === 'link') {
      setFormSubTypes(['link', 'text']);
      setFormRubricType('none');
    } else if (next === 'quiz_linked') {
      setFormSubTypes(['quiz']);
      setFormRubricType('none');
    }
  };

  const handleUploadAttachmentFile = async (file: File) => {
    if (!formClassId) return;
    const mimeLower = (file.type || '').toLowerCase();
    const nameLower = (file.name || '').toLowerCase();
    const isAudio = mimeLower.startsWith('audio/') || /\.(mp3|m4a|wav|ogg|webm)$/i.test(nameLower);
    const isImage = mimeLower.startsWith('image/') || /\.(png|jpe?g|webp|gif)$/i.test(nameLower);
    if (!isAudio && !isImage) {
      setFormNotice({
        type: 'err',
        text: 'For PDFs, slides, documents, or videos, please paste a Google Drive or YouTube link below instead of uploading the file.',
      });
      return;
    }
    if (isAudio && file.size > 2 * 1024 * 1024) {
      setFormNotice({
        type: 'err',
        text: 'Audio files must be under 2 MB. Please paste a Google Drive link below for larger audio.',
      });
      return;
    }
    if (isImage && file.size > 1.5 * 1024 * 1024) {
      setFormNotice({
        type: 'err',
        text: 'Images must be under 1.5 MB. Please choose a smaller image or paste a Google Drive link below.',
      });
      return;
    }
    setUploadingAttachment(true);
    setFormNotice(null);
    try {
      const tempHwId = editingHomework?.id || sanitizeId(`hw_${formClassId}_${Date.now()}`);
      const visibleMs = formVisibleFromInput
        ? Date.parse(zonedDateTimeToUtcIso(formVisibleFromInput.slice(0, 10), formVisibleFromInput.slice(11, 16) || '00:00', schoolTimeZone))
        : null;
      const res = await onUploadFile({
        scope: 'attachment',
        classId: formClassId,
        homeworkId: tempHwId,
        file,
        visibleFromMs: Number.isFinite(visibleMs) ? visibleMs : null,
        assignedStudentIds: formAssignMode === 'specific' ? formAssignedStudentIds : [],
      });
      const kind: HomeworkAttachment['kind'] = file.type.startsWith('audio/')
        ? 'audio'
        : file.type === 'application/pdf'
          ? 'pdf'
          : 'file';
      setFormAttachments((prev) => [
        ...prev,
        {
          id: `att_${Date.now()}`,
          title: file.name,
          kind,
          url: res.url,
        },
      ]);
    } catch (err) {
      setFormNotice({
        type: 'err',
        text: err instanceof Error ? err.message : t('homework.uploadFailed', 'Upload failed.'),
      });
    } finally {
      setUploadingAttachment(false);
    }
  };

  const handleSaveForm = async (publishStatus: 'draft' | 'published') => {
    const cohort = classById.get(formClassId);
    if (!cohort) {
      setFormNotice({ type: 'err', text: t('homework.pickClassErr', 'Please select a class.') });
      return;
    }
    if (!formTitle.trim() || !formInstructions.trim()) {
      setFormNotice({
        type: 'err',
        text: t(
          'homework.titleInstructionsRequired',
          'Please enter a title and clear "What to do" instructions.'
        ),
      });
      return;
    }
    if (!formDueInput) {
      setFormNotice({ type: 'err', text: t('homework.dueRequired', 'Please set a due date and time.') });
      return;
    }
    if (formTaskType === 'quiz_linked' && !formLinkedQuizId) {
      setFormNotice({
        type: 'err',
        text: t('homework.linkedQuizRequired', 'Please pick which quiz to link as homework.'),
      });
      return;
    }

    const dueIso = zonedDateTimeToUtcIso(
      formDueInput.slice(0, 10),
      formDueInput.slice(11, 16) || '23:59',
      userTimeZone
    );
    const visibleFromIso = formVisibleFromInput
      ? zonedDateTimeToUtcIso(
          formVisibleFromInput.slice(0, 10),
          formVisibleFromInput.slice(11, 16) || '00:00',
          userTimeZone
        )
      : undefined;

    const chosenSession = formSessions.find((s) => s.id === formSessionId);
    const matchedClassLesson = formClassLessons.find(
      (cl) =>
        (formSessionId && cl.sessionId === formSessionId) ||
        (formLessonCode && cl.lessonCode === formLessonCode)
    );
    const linkedQuiz = quizzes.find((q) => q.id === formLinkedQuizId);

    setSavingForm(true);
    setFormNotice(null);
    try {
      const saved = await onSaveHomework({
        homework: {
          id: editingHomework?.id,
          createdAt: editingHomework?.createdAt,
          classId: cohort.id,
          className: cohort.name,
          levelId: cohort.levelId,
          sessionId: chosenSession?.id || undefined,
          sessionLabel: chosenSession
            ? `${chosenSession.date} · ${chosenSession.topic}`
            : undefined,
          lessonCode: formLessonCode || matchedClassLesson?.lessonCode || chosenSession?.lessonCode || undefined,
          lessonTitle: matchedClassLesson?.title || chosenSession?.topic || undefined,
          title: formTitle.trim(),
          instructions: formInstructions.trim(),
          wordLimitHint: formWordLimit.trim() || undefined,
          exampleText: formExample.trim() || undefined,
          taskType: formTaskType,
          submissionTypes: formSubTypes.length ? formSubTypes : ['text'],
          attachments: formAttachments,
          linkedQuizId: formTaskType === 'quiz_linked' ? formLinkedQuizId : undefined,
          linkedQuizTitle: formTaskType === 'quiz_linked' ? linkedQuiz?.title : undefined,
          dueAt: dueIso,
          dueTimeZone: userTimeZone,
          visibleFromIso,
          allowResubmit: formAllowResubmit,
          maxScore: Math.max(1, Math.min(500, Number(formMaxScore) || 20)),
          rubricType: formRubricType,
          status: publishStatus,
          teacherIds: cohort.teacherIds || [actor.uid],
          studentIds: cohort.studentIds || [],
          guardianIds: cohort.guardianIds || [],
          assignedStudentIds: formAssignMode === 'specific' ? formAssignedStudentIds : [],
          createdBy: editingHomework?.createdBy || actor.uid,
          createdByName: editingHomework?.createdByName || actor.displayName || actor.email,
        },
        cohort,
        notifyStudents: publishStatus === 'published' && (!editingHomework || editingHomework.status === 'draft'),
      });
      setSelectedHomeworkId(saved.id);
      setShowForm(false);
      setEditingHomework(null);
    } catch (err) {
      setFormNotice({
        type: 'err',
        text: err instanceof Error ? err.message : t('homework.saveFailed', 'Could not save homework.'),
      });
    } finally {
      setSavingForm(false);
    }
  };

  // Submissions table rows for the selected homework
  const selectedHomeworkRows = useMemo(() => {
    if (!selectedHomework) return [];
    const cohort = classById.get(selectedHomework.classId);
    const targetUids =
      selectedHomework.assignedStudentIds && selectedHomework.assignedStudentIds.length > 0
        ? selectedHomework.assignedStudentIds
        : cohort?.studentIds || selectedHomework.studentIds || [];

    const hwSubs = submissions
      .filter((s) => s.homeworkId === selectedHomework.id)
      .sort((a, b) => b.submittedAt.localeCompare(a.submittedAt));

    const dueMs = Date.parse(selectedHomework.dueAt);

    return targetUids.map((uid) => {
      const stu = studentById.get(uid);
      const sub = hwSubs.find((s) => s.studentId === uid);
      const linkedAttempt =
        selectedHomework.taskType === 'quiz_linked' && selectedHomework.linkedQuizId
          ? quizAttempts
              .filter((qa) => qa.quizId === selectedHomework.linkedQuizId && qa.studentId === uid)
              .sort((a, b) => b.scorePct - a.scorePct)[0]
          : undefined;
      const submittedMs = sub ? Date.parse(sub.submittedAt) : linkedAttempt ? Date.parse(linkedAttempt.submittedAt) : null;
      const isLate =
        sub?.isLate ?? (submittedMs !== null && !Number.isNaN(dueMs) && submittedMs > dueMs);

      return {
        studentUid: uid,
        studentName: stu?.displayName || sub?.studentName || linkedAttempt?.studentName || uid,
        submission: sub,
        linkedAttempt,
        isLate,
      };
    });
  }, [selectedHomework, classById, submissions, studentById, quizAttempts]);

  const openMarkingScreen = (hw: HomeworkAssignment, sub: Submission) => {
    setMarkingTarget({ homework: hw, submission: sub });
    setMarkScore(sub.score ?? Math.round((hw.maxScore || sub.maxScore || 20) * 0.8));
    setMarkRubricScores(sub.rubricScores || {});
    setMarkComment(sub.approvedFeedback || '');
    setMarkCorrections(sub.corrections || '');
    setMarkAudioUrl(sub.audioFeedbackUrl || '');
    setMarkNotice(null);
  };

  const activeRubricCriteria = useMemo(() => {
    if (!markingTarget) return [];
    const rType = markingTarget.homework.rubricType || markingTarget.submission.rubricType;
    if (!rType || rType === 'none') return [];
    const cfg = rubrics.find((r) => r.levelId === markingTarget.homework.levelId) || rubrics[0];
    if (!cfg) return [];
    return rType === 'speaking' ? cfg.speakingCriteria || [] : cfg.writingCriteria || [];
  }, [markingTarget, rubrics]);

  const handleUploadFeedbackAudio = async (file: File) => {
    if (!markingTarget) return;
    setUploadingAudioFeedback(true);
    setMarkNotice(null);
    try {
      const res = await onUploadFile({
        scope: 'feedback',
        classId: markingTarget.homework.classId,
        homeworkId: markingTarget.homework.id,
        studentId: markingTarget.submission.studentId,
        file,
      });
      setMarkAudioUrl(res.url);
    } catch (err) {
      setMarkNotice(err instanceof Error ? err.message : t('homework.uploadFailed', 'Upload failed.'));
    } finally {
      setUploadingAudioFeedback(false);
    }
  };

  const toggleRecordFeedbackAudio = async () => {
    if (recordingFeedback) {
      if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
        mediaRecorderRef.current.stop();
      }
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const mimeType =
        typeof MediaRecorder !== 'undefined' && typeof MediaRecorder.isTypeSupported === 'function'
          ? MediaRecorder.isTypeSupported('audio/webm;codecs=opus')
            ? 'audio/webm;codecs=opus'
            : MediaRecorder.isTypeSupported('audio/webm')
              ? 'audio/webm'
              : MediaRecorder.isTypeSupported('audio/mp4')
                ? 'audio/mp4'
                : ''
          : '';
      const recorder = mimeType
        ? new MediaRecorder(stream, { mimeType, audioBitsPerSecond: 32000 })
        : new MediaRecorder(stream);
      chunksRef.current = [];
      recorder.ondataavailable = (ev) => {
        if (ev.data.size > 0) chunksRef.current.push(ev.data);
      };
      recorder.onstop = async () => {
        stream.getTracks().forEach((tr) => tr.stop());
        if (timerRef.current) {
          window.clearInterval(timerRef.current);
          timerRef.current = null;
        }
        setRecordingFeedback(false);
        const resolvedMime = recorder.mimeType || mimeType || 'audio/mp4';
        const ext = resolvedMime.includes('mp4') ? 'm4a' : 'webm';
        const blob = new Blob(chunksRef.current, { type: resolvedMime });
        if (blob.size === 0) return;
        const file = new File([blob], `teacher_feedback_${Date.now()}.${ext}`, {
          type: resolvedMime,
        });
        await handleUploadFeedbackAudio(file);
      };
      mediaRecorderRef.current = recorder;
      setRecordingSec(0);
      setRecordingFeedback(true);
      recorder.start();
      timerRef.current = window.setInterval(() => setRecordingSec((s) => s + 1), 1000);
    } catch {
      setMarkNotice(
        t('homework.micPermissionError', 'Microphone permission is required to record voice feedback.')
      );
    }
  };

  const handleReturnMark = async () => {
    if (!markingTarget) return;
    if (!markComment.trim()) {
      setMarkNotice(t('homework.feedbackRequired', 'Please write a short comment before returning.'));
      return;
    }
    setSavingMark(true);
    setMarkNotice(null);
    try {
      await onGradeSubmission({
        submission: markingTarget.submission,
        rubricScores: Object.keys(markRubricScores).length > 0 ? markRubricScores : undefined,
        score: markScore,
        maxScore: markingTarget.homework.maxScore || markingTarget.submission.maxScore || 20,
        approvedFeedback: markComment.trim(),
        corrections: markCorrections.trim() || undefined,
        audioFeedbackUrl: markAudioUrl || undefined,
      });
      setMarkingTarget(null);
    } catch (err) {
      setMarkNotice(err instanceof Error ? err.message : t('homework.markFailed', 'Could not save mark.'));
    } finally {
      setSavingMark(false);
    }
  };

  return (
    <div className="space-y-5">
      {/* Header Row */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold text-[#1F1A1C] dark:text-[#F4EDEF]">
            {t('nav.homework', 'Homework')}
          </h2>
          <p className="text-xs sm:text-sm text-[#6E6468] dark:text-[#A89CA0]">
            {t(
              'homework.staffSubtitle',
              'Set class homework with clear steps, track who submitted, send reminders, and return marked feedback. Quizzes stay managed in Content Studio.'
            )}
          </p>
        </div>

        <button
          type="button"
          onClick={resetCreateForm}
          disabled={classes.length === 0}
          className="hq-btn-primary text-xs sm:text-sm min-h-[42px] whitespace-nowrap disabled:opacity-50"
        >
          <Plus className="w-4 h-4" />
          {t('homework.createBtn', 'Create homework')}
        </button>
      </div>

      {/* Collapsible "How to set homework" Guide Box */}
      <div className="rounded-xl border border-[#EFE5E3] dark:border-[#2E272B] bg-white dark:bg-[#1F1A1D] overflow-hidden">
        <button
          type="button"
          onClick={toggleHowTo}
          className="w-full px-4 sm:px-5 py-3.5 flex items-center justify-between gap-3 text-left hover:bg-[#FCF8F7] dark:hover:bg-white/5 transition-colors cursor-pointer"
        >
          <div className="flex items-center gap-2.5 min-w-0">
            <HelpCircle className="w-4 h-4 text-[#8A1F31] shrink-0" />
            <span className="text-sm font-semibold text-[#1F1A1C] dark:text-[#F4EDEF]">
              {t('homework.howToSetTitle', 'How to set homework')}
            </span>
          </div>
          <span className="inline-flex items-center gap-1 text-xs font-medium text-[#6E6468] dark:text-[#A89CA0] shrink-0">
            {howToOpen ? t('homework.hideGuide', 'Hide') : t('homework.showGuide', 'Show')}
            {howToOpen ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
          </span>
        </button>
        {howToOpen && (
          <div className="px-4 sm:px-5 pb-4 pt-1 border-t border-[#EFE5E3] dark:border-[#2E272B]">
            <ol className="grid grid-cols-1 sm:grid-cols-3 lg:grid-cols-6 gap-2.5 pt-3 text-xs">
              {[
                t('homework.staffStep1', '1) Choose class and lesson.'),
                t('homework.staffStep2', '2) Write clear steps.'),
                t('homework.staffStep3', '3) Add materials.'),
                t('homework.staffStep4', '4) Set deadline.'),
                t('homework.staffStep5', '5) Publish.'),
                t('homework.staffStep6', '6) Mark and give feedback.'),
              ].map((step, i) => (
                <li
                  key={i}
                  className="rounded-lg bg-[#FCF8F7] dark:bg-[#181417] border border-[#EFE5E3] dark:border-[#2E272B] p-3 text-[#1F1A1C] dark:text-[#F4EDEF] leading-snug"
                >
                  {step}
                </li>
              ))}
            </ol>
          </div>
        )}
      </div>

      {/* Create / Edit Homework Form */}
      {showForm && (
        <div className="hq-card p-5 sm:p-6 space-y-5">
          <div className="flex items-center justify-between gap-2 border-b border-[#EFE5E3] dark:border-[#2E272B] pb-3">
            <h3 className="text-base sm:text-lg font-semibold text-[#1F1A1C] dark:text-[#F4EDEF]">
              {editingHomework
                ? t('homework.editHomeworkTitle', 'Edit homework')
                : t('homework.newHomeworkTitle', 'New homework assignment')}
            </h3>
            <button
              type="button"
              onClick={() => {
                setShowForm(false);
                setEditingHomework(null);
              }}
              className="p-1.5 rounded-lg text-[#6E6468] hover:text-[#1F1A1C] dark:hover:text-white cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div>
              <label className="block text-xs font-semibold mb-1">
                {t('homework.classLabel', 'Class')} *
              </label>
              <select
                value={formClassId}
                onChange={(e) => {
                  setFormClassId(e.target.value);
                  setFormSessionId('');
                  setFormAssignedStudentIds([]);
                }}
                className="hq-input text-xs"
              >
                {classes.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.levelId} · {c.name}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-semibold mb-1">
                {t('homework.sessionLessonLabel', 'Lesson / Session (optional)')}
              </label>
              <select
                value={formSessionId}
                onChange={(e) => {
                  setFormSessionId(e.target.value);
                  const found = formSessions.find((s) => s.id === e.target.value);
                  if (found?.lessonCode) setFormLessonCode(found.lessonCode);
                }}
                className="hq-input text-xs"
              >
                <option value="">{t('homework.generalClassHomework', 'General class homework')}</option>
                {formSessions.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.date} · {s.lessonCode ? `${s.lessonCode} — ` : ''}
                    {s.topic}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-semibold mb-1">
                {t('homework.taskTypeLabel', 'Task type')}
              </label>
              <select
                value={formTaskType}
                onChange={(e) => handleTaskTypeChange(e.target.value as HomeworkTaskType)}
                className="hq-input text-xs"
              >
                <option value="writing">{t('homework.typeWriting', 'Writing')}</option>
                <option value="speaking">{t('homework.typeSpeaking', 'Speaking recording')}</option>
                <option value="worksheet_pdf">{t('homework.typeWorksheet', 'Worksheet / PDF upload')}</option>
                <option value="link">{t('homework.typeLink', 'Link')}</option>
                <option value="quiz_linked">{t('homework.typeQuizLinked', 'Quiz-linked')}</option>
              </select>
            </div>
          </div>

          {/* Assign to All vs Specific Students */}
          <div className="rounded-xl border border-[#EFE5E3] dark:border-[#2E272B] bg-[#FCF8F7] dark:bg-[#181417] p-3.5 space-y-2.5">
            <div className="flex flex-wrap items-center gap-4">
              <span className="text-xs font-semibold text-[#1F1A1C] dark:text-[#F4EDEF] inline-flex items-center gap-1.5">
                <Users className="w-3.5 h-3.5 text-[#8A1F31]" />
                {t('homework.assignToLabel', 'Assign to')}:
              </span>
              <label className="inline-flex items-center gap-1.5 text-xs cursor-pointer">
                <input
                  type="radio"
                  checked={formAssignMode === 'all'}
                  onChange={() => {
                    setFormAssignMode('all');
                    setFormAssignedStudentIds([]);
                  }}
                />
                {t('homework.allStudentsInClass', 'All students in this class')} ({formClassStudents.length})
              </label>
              <label className="inline-flex items-center gap-1.5 text-xs cursor-pointer">
                <input
                  type="radio"
                  checked={formAssignMode === 'specific'}
                  onChange={() => setFormAssignMode('specific')}
                />
                {t('homework.specificStudents', 'Specific students')}
              </label>
            </div>

            {formAssignMode === 'specific' && (
              <div className="flex flex-wrap gap-2 pt-1">
                {formClassStudents.length === 0 ? (
                  <p className="text-xs text-[#6E6468]">
                    {t('homework.noStudentsEnrolled', 'No students enrolled in this class yet.')}
                  </p>
                ) : (
                  formClassStudents.map((st) => {
                    const checked = formAssignedStudentIds.includes(st.uid);
                    return (
                      <label
                        key={st.uid}
                        className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border text-xs cursor-pointer ${
                          checked
                            ? 'border-[#8A1F31] bg-[#8A1F31]/10 text-[#8A1F31] font-medium'
                            : 'border-[#EFE5E3] dark:border-[#2E272B] bg-white dark:bg-[#1F1A1D]'
                        }`}
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={(e) => {
                            setFormAssignedStudentIds((prev) =>
                              e.target.checked ? [...prev, st.uid] : prev.filter((id) => id !== st.uid)
                            );
                          }}
                        />
                        {st.name}
                      </label>
                    );
                  })
                )}
              </div>
            )}
          </div>

          {/* Title & Instructions */}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div className="md:col-span-2">
              <label className="block text-xs font-semibold mb-1">
                {t('homework.titleLabel', 'Homework title')} *
              </label>
              <input
                type="text"
                value={formTitle}
                onChange={(e) => setFormTitle(e.target.value)}
                placeholder={t('homework.titlePlaceholder', 'e.g. Unit 3 Writing — Describe your favourite weekend')}
                className="hq-input text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold mb-1">
                {t('homework.wordLimitLabel', 'Word limit (optional)')}
              </label>
              <input
                type="text"
                value={formWordLimit}
                onChange={(e) => setFormWordLimit(e.target.value)}
                placeholder={t('homework.wordLimitPlaceholder', 'e.g. 120–150 words')}
                className="hq-input text-xs"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold mb-1">
              {t('homework.whatToDoInstructionsLabel', 'Instructions ("What to do")')} *
            </label>
            <textarea
              rows={4}
              value={formInstructions}
              onChange={(e) => setFormInstructions(e.target.value)}
              placeholder={t(
                'homework.instructionsPlaceholder',
                '1. Review pages 14–15.\n2. Write two short paragraphs using past simple.\n3. Check spelling before submitting.'
              )}
              className="hq-input text-sm leading-relaxed"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold mb-1">
              {t('homework.exampleOptionalLabel', 'Example answer (optional)')}
            </label>
            <textarea
              rows={2}
              value={formExample}
              onChange={(e) => setFormExample(e.target.value)}
              placeholder={t('homework.examplePlaceholder', 'Show a 2–3 sentence model answer so students know what good work looks like.')}
              className="hq-input text-xs"
            />
          </div>

          {/* Quiz-linked picker */}
          {formTaskType === 'quiz_linked' && (
            <div className="rounded-xl border border-[#EFE5E3] dark:border-[#2E272B] bg-[#FCF8F7] dark:bg-[#181417] p-3.5 space-y-2">
              <label className="block text-xs font-semibold">
                {t('homework.pickLinkedQuiz', 'Select an existing quiz to link as homework')} *
              </label>
              <select
                value={formLinkedQuizId}
                onChange={(e) => setFormLinkedQuizId(e.target.value)}
                className="hq-input text-xs"
              >
                <option value="">{t('homework.chooseQuizOption', 'Choose a quiz...')}</option>
                {formAvailableQuizzes.map((q) => (
                  <option key={q.id} value={q.id}>
                    {q.levelId} · Unit {q.unitNumber} · {q.title}
                  </option>
                ))}
              </select>
            </div>
          )}

          {/* Submission Methods */}
          {formTaskType !== 'quiz_linked' && (
            <div className="space-y-1.5">
              <label className="block text-xs font-semibold">
                {t('homework.submissionTypesLabel', 'How students can submit')}
              </label>
              <div className="flex flex-wrap gap-3 text-xs">
                {(
                  [
                    { id: 'text', label: t('homework.methodText', 'Typed text') },
                    { id: 'file', label: t('homework.methodFile', 'Photo / PDF upload') },
                    { id: 'audio', label: t('homework.methodAudio', 'Voice / Audio recording') },
                    { id: 'link', label: t('homework.methodLink', 'Paste link') },
                  ] as const
                ).map((m) => {
                  const checked = formSubTypes.includes(m.id);
                  return (
                    <label key={m.id} className="inline-flex items-center gap-1.5 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={(e) => {
                          setFormSubTypes((prev) =>
                            e.target.checked
                              ? Array.from(new Set([...prev, m.id]))
                              : prev.filter((x) => x !== m.id)
                          );
                        }}
                      />
                      {m.label}
                    </label>
                  );
                })}
              </div>
            </div>
          )}

          {/* Attachments */}
          <div className="rounded-xl border border-[#EFE5E3] dark:border-[#2E272B] bg-[#FCF8F7] dark:bg-[#181417] p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-semibold text-[#1F1A1C] dark:text-[#F4EDEF]">
                {t('homework.attachmentsHeading', 'Attached materials (paste Google Drive or YouTube link below for PDFs, slides & videos)')}
              </span>
              <label className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[#EFE5E3] dark:border-[#2E272B] bg-white dark:bg-[#1F1A1D] text-xs font-medium hover:border-[#8A1F31] cursor-pointer">
                <Upload className="w-3.5 h-3.5 text-[#8A1F31]" />
                {uploadingAttachment
                  ? t('homework.uploading', 'Uploading...')
                  : t('homework.uploadMaterialBtn', 'Upload photo / audio (max 2 MB)')}
                <input
                  type="file"
                  accept="image/*,audio/*"
                  className="hidden"
                  disabled={uploadingAttachment}
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f) void handleUploadAttachmentFile(f);
                    e.target.value = '';
                  }}
                />
              </label>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-12 gap-2">
              <select
                value={newAttKind}
                onChange={(e) => setNewAttKind(e.target.value as HomeworkAttachment['kind'])}
                className="hq-input text-xs sm:col-span-2"
              >
                <option value="pdf">PDF</option>
                <option value="slides">Slides</option>
                <option value="audio">Audio</option>
                <option value="video">Video</option>
                <option value="link">Link</option>
              </select>
              <input
                type="text"
                value={newAttTitle}
                onChange={(e) => setNewAttTitle(e.target.value)}
                placeholder={t('homework.attTitlePlaceholder', 'Material title')}
                className="hq-input text-xs sm:col-span-4"
              />
              <input
                type="url"
                value={newAttUrl}
                onChange={(e) => setNewAttUrl(e.target.value)}
                placeholder="https://..."
                className="hq-input text-xs sm:col-span-4"
              />
              <button
                type="button"
                onClick={() => {
                  if (!newAttUrl.trim()) return;
                  setFormAttachments((prev) => [
                    ...prev,
                    {
                      id: `att_${Date.now()}`,
                      title: newAttTitle.trim() || newAttKind.toUpperCase(),
                      kind: newAttKind,
                      url: newAttUrl.trim(),
                    },
                  ]);
                  setNewAttTitle('');
                  setNewAttUrl('');
                }}
                className="hq-btn-secondary text-xs sm:col-span-2 justify-center"
              >
                <Plus className="w-3.5 h-3.5" />
                {t('homework.addLinkBtn', 'Add')}
              </button>
            </div>

            {formAttachments.length > 0 && (
              <div className="space-y-1.5">
                {formAttachments.map((att) => (
                  <div
                    key={att.id}
                    className="flex items-center justify-between gap-2 px-3 py-2 rounded-lg bg-white dark:bg-[#1F1A1D] border border-[#EFE5E3] dark:border-[#2E272B] text-xs"
                  >
                    <span className="truncate">
                      <span className="font-semibold uppercase text-[#8A1F31] mr-1.5">{att.kind}</span>
                      {att.title}
                    </span>
                    <button
                      type="button"
                      onClick={() => setFormAttachments((prev) => prev.filter((a) => a.id !== att.id))}
                      className="text-[#C4342D] hover:underline shrink-0 cursor-pointer"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Deadline, Visible From, Max Score, Rubric, Resubmit */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <div>
              <label className="block text-xs font-semibold mb-1">
                {t('homework.dueDateTimeLabel', 'Due date & time')} *
              </label>
              <input
                type="datetime-local"
                value={formDueInput}
                onChange={(e) => setFormDueInput(e.target.value)}
                className="hq-input text-xs"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold mb-1">
                {t('homework.visibleFromLabel', 'Visible from (optional)')}
              </label>
              <input
                type="datetime-local"
                value={formVisibleFromInput}
                onChange={(e) => setFormVisibleFromInput(e.target.value)}
                className="hq-input text-xs"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold mb-1">
                {t('homework.maxScoreLabel', 'Max score')}
              </label>
              <input
                type="number"
                min={1}
                max={500}
                value={formMaxScore}
                onChange={(e) => setFormMaxScore(Number(e.target.value) || 20)}
                className="hq-input text-xs tabular-nums"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold mb-1">
                {t('homework.rubricLabel', 'Rubric')}
              </label>
              <select
                value={formRubricType}
                onChange={(e) =>
                  setFormRubricType(e.target.value as 'writing' | 'speaking' | 'none')
                }
                className="hq-input text-xs"
              >
                <option value="writing">{t('homework.rubricWriting', 'Writing rubric')}</option>
                <option value="speaking">{t('homework.rubricSpeaking', 'Speaking rubric')}</option>
                <option value="none">{t('homework.rubricNone', 'Simple score only')}</option>
              </select>
            </div>
          </div>

          <label className="inline-flex items-center gap-2 text-xs font-medium cursor-pointer">
            <input
              type="checkbox"
              checked={formAllowResubmit}
              onChange={(e) => setFormAllowResubmit(e.target.checked)}
            />
            {t('homework.allowResubmitLabel', 'Allow students to re-submit until the due time')}
          </label>

          {formNotice && (
            <div
              className={`rounded-xl border px-3.5 py-2.5 text-xs font-medium ${
                formNotice.type === 'ok'
                  ? 'border-[#2E8B57]/40 bg-[#2E8B57]/10 text-[#1E633D]'
                  : 'border-[#C4342D]/40 bg-[#C4342D]/10 text-[#9E1F19]'
              }`}
            >
              {formNotice.text}
            </div>
          )}

          <div className="flex flex-wrap items-center justify-end gap-2.5 pt-2 border-t border-[#EFE5E3] dark:border-[#2E272B]">
            <button
              type="button"
              disabled={savingForm}
              onClick={() => void handleSaveForm('draft')}
              className="hq-btn-secondary text-xs min-h-[42px]"
            >
              {t('homework.saveDraftBtn', 'Save as draft')}
            </button>
            <button
              type="button"
              disabled={savingForm}
              onClick={() => void handleSaveForm('published')}
              className="hq-btn-primary text-xs min-h-[42px]"
            >
              <Send className="w-3.5 h-3.5" />
              {savingForm
                ? t('homework.saving', 'Saving...')
                : t('homework.publishBtn', 'Publish homework')}
            </button>
          </div>
        </div>
      )}

      {/* Filter Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <select
            value={classFilter}
            onChange={(e) => setClassFilter(e.target.value)}
            className="hq-input text-xs w-auto min-w-[180px]"
          >
            <option value="ALL">{t('homework.allClasses', 'All classes')}</option>
            {classes.map((c) => (
              <option key={c.id} value={c.id}>
                {c.levelId} · {c.name}
              </option>
            ))}
          </select>

          <div className="flex items-center gap-1 p-1 bg-[#F4ECEA] dark:bg-[#181417] rounded-lg">
            {(
              [
                { id: 'all', label: t('homework.filterAll', 'All') },
                { id: 'published', label: t('homework.statusPublished', 'Published') },
                { id: 'draft', label: t('homework.statusDraft', 'Draft') },
              ] as const
            ).map((s) => (
              <button
                key={s.id}
                type="button"
                onClick={() => setStatusFilter(s.id)}
                className={`px-3 py-1.5 rounded-md text-xs font-medium cursor-pointer transition-colors ${
                  statusFilter === s.id
                    ? 'bg-white dark:bg-[#1F1A1D] text-[#1F1A1C] dark:text-[#F4EDEF] shadow-sm'
                    : 'text-[#6E6468] dark:text-[#A89CA0]'
                }`}
              >
                {s.label}
              </button>
            ))}
          </div>
        </div>

        <span className="text-xs text-[#6E6468] dark:text-[#A89CA0] tabular-nums">
          {scopedHomework.length} {t('homework.assignmentsCount', 'homework assignments')}
        </span>
      </div>

      {/* Main Split: Homework List + Selected Homework Submissions Table */}
      {scopedHomework.length === 0 ? (
        <div className="hq-card p-8 text-center space-y-3">
          <p className="text-sm font-medium text-[#1F1A1C] dark:text-[#F4EDEF]">
            {t('homework.staffEmptyTitle', 'No homework set yet')}
          </p>
          <p className="text-xs text-[#6E6468] dark:text-[#A89CA0]">
            {t(
              'homework.staffEmptySubtitle',
              'Click "Create homework" above to assign clear writing, speaking, worksheet, link, or quiz-linked homework to your class.'
            )}
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
          {/* Left: Homework List */}
          <div className="lg:col-span-5 space-y-2.5">
            {scopedHomework.map((hw) => {
              const active = selectedHomework?.id === hw.id;
              const cohort = classById.get(hw.classId);
              const totalAssigned =
                hw.assignedStudentIds && hw.assignedStudentIds.length > 0
                  ? hw.assignedStudentIds.length
                  : (cohort?.studentIds || hw.studentIds || []).length;
              const hwSubs = submissions.filter((s) => s.homeworkId === hw.id);
              const markedCount = hwSubs.filter((s) => s.status === 'Graded').length;
              const dueInfo = formatDeadlineInTimeZone(hw.dueAt, userTimeZone, schoolTimeZone);

              return (
                <div
                  key={hw.id}
                  onClick={() => setSelectedHomeworkId(hw.id)}
                  role="button"
                  tabIndex={0}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') setSelectedHomeworkId(hw.id);
                  }}
                  className={`rounded-xl border p-4 space-y-2 transition-colors cursor-pointer ${
                    active
                      ? 'border-[#8A1F31] bg-[#FCF8F7] dark:bg-[#261D21]'
                      : 'border-[#EFE5E3] dark:border-[#2E272B] bg-white dark:bg-[#1F1A1D] hover:border-[#8A1F31]/40'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="text-[11px] text-[#6E6468] dark:text-[#A89CA0] flex flex-wrap items-center gap-1.5">
                        <span className="font-semibold text-[#8A1F31] dark:text-[#FF8FA3]">
                          {hw.className}
                        </span>
                        {hw.lessonCode && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span>{hw.lessonCode}</span>
                          </>
                        )}
                        <span aria-hidden="true">·</span>
                        <span
                          className={
                            hw.status === 'published'
                              ? 'text-[#1E633D] dark:text-[#7BE0A8] font-medium'
                              : 'text-[#9A5B13] font-medium'
                          }
                        >
                          {hw.status === 'published'
                            ? t('homework.statusPublished', 'Published')
                            : t('homework.statusDraft', 'Draft')}
                        </span>
                      </div>
                      <h3 className="text-sm font-semibold text-[#1F1A1C] dark:text-[#F4EDEF] mt-0.5 truncate">
                        {hw.title}
                      </h3>
                    </div>

                    <div
                      className="flex items-center gap-1 shrink-0"
                      onClick={(e) => e.stopPropagation()}
                    >
                      <button
                        type="button"
                        onClick={() => openEditForm(hw)}
                        title={t('common.edit', 'Edit')}
                        className="p-1.5 rounded-lg text-[#6E6468] hover:text-[#8A1F31] hover:bg-white dark:hover:bg-white/10 cursor-pointer"
                      >
                        <Edit3 className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => void onDeleteHomework(hw.id)}
                        title={t('common.delete', 'Delete')}
                        className="p-1.5 rounded-lg text-[#6E6468] hover:text-[#C4342D] hover:bg-white dark:hover:bg-white/10 cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[#6E6468] dark:text-[#A89CA0] tabular-nums">
                    <span className="inline-flex items-center gap-1">
                      <Calendar className="w-3.5 h-3.5" />
                      {t('homework.dueLabel', 'Due')}: {dueInfo?.localLabel || hw.dueAt}
                    </span>
                    <span className="font-medium text-[#1F1A1C] dark:text-[#F4EDEF]">
                      {hwSubs.length}/{totalAssigned} {t('homework.submittedShort', 'submitted')} ·{' '}
                      {markedCount} {t('homework.markedShort', 'marked')}
                    </span>
                  </div>
                </div>
              );
            })}
          </div>

          {/* Right: Submissions Table for Selected Homework */}
          {selectedHomework && (
            <div className="lg:col-span-7 hq-card p-5 space-y-4">
              <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[#EFE5E3] dark:border-[#2E272B] pb-3.5">
                <div className="space-y-1 min-w-0">
                  <div className="text-xs text-[#6E6468] dark:text-[#A89CA0]">
                    {selectedHomework.className}
                    {selectedHomework.sessionLabel ? ` · ${selectedHomework.sessionLabel}` : ''}
                  </div>
                  <h3 className="text-base sm:text-lg font-semibold text-[#1F1A1C] dark:text-[#F4EDEF]">
                    {selectedHomework.title}
                  </h3>
                  <p className="text-xs text-[#6E6468] dark:text-[#A89CA0] line-clamp-2">
                    {selectedHomework.instructions}
                  </p>
                  <div className="pt-1 text-xs font-medium text-[#1E633D] dark:text-[#7BE0A8]">
                    {selectedHomework.status === 'published' ? (
                      <span>
                        Visible to:{' '}
                        {selectedHomeworkRows.length > 0
                          ? selectedHomeworkRows.map((r) => r.studentName).join(', ')
                          : selectedHomework.className}{' '}
                        ✅
                      </span>
                    ) : (
                      <span className="text-[#9A5B13]">
                        Draft — publish to make visible to students
                      </span>
                    )}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => openEditForm(selectedHomework)}
                  className="hq-btn-secondary text-xs min-h-[38px] shrink-0"
                >
                  <Edit3 className="w-3.5 h-3.5" />
                  {t('common.edit', 'Edit')}
                </button>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs sm:text-sm">
                  <thead>
                    <tr className="border-b border-[#EFE5E3] dark:border-[#2E272B] text-xs text-[#6E6468] dark:text-[#A89CA0]">
                      <th className="py-2.5 pr-3 font-semibold">{t('homework.colStudent', 'Student')}</th>
                      <th className="py-2.5 pr-3 font-semibold">{t('homework.colSubmittedTime', 'Submitted')}</th>
                      <th className="py-2.5 pr-3 font-semibold">{t('homework.colTiming', 'Timing')}</th>
                      <th className="py-2.5 pr-3 font-semibold">{t('homework.colStatus', 'Status')}</th>
                      <th className="py-2.5 text-right font-semibold">{t('homework.colAction', 'Action')}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#EFE5E3] dark:divide-[#2E272B]">
                    {selectedHomeworkRows.length === 0 ? (
                      <tr>
                        <td colSpan={5} className="py-6 text-center text-xs text-[#6E6468]">
                          {t('homework.noStudentsAssigned', 'No students assigned to this homework yet.')}
                        </td>
                      </tr>
                    ) : (
                      selectedHomeworkRows.map((row) => {
                        const sub = row.submission;
                        const qa = row.linkedAttempt;
                        const remindKey = `${selectedHomework.id}_${row.studentUid}`;
                        const alreadyReminded = remindedMap[remindKey];

                        return (
                          <tr key={row.studentUid}>
                            <td className="py-3 pr-3 font-medium text-[#1F1A1C] dark:text-[#F4EDEF] whitespace-nowrap">
                              {row.studentName}
                            </td>
                            <td className="py-3 pr-3 text-xs text-[#6E6468] dark:text-[#A89CA0] tabular-nums whitespace-nowrap">
                              {sub
                                ? formatMyanmarDateTime(sub.submittedAt, userTimeZone)
                                : qa
                                  ? formatMyanmarDateTime(qa.submittedAt, userTimeZone)
                                  : '—'}
                            </td>
                            <td className="py-3 pr-3 text-xs whitespace-nowrap">
                              {sub || qa ? (
                                row.isLate ? (
                                  <span className="inline-flex items-center gap-1 font-medium text-[#C4342D] dark:text-[#FF948E]">
                                    <AlertCircle className="w-3.5 h-3.5" />
                                    {t('homework.lateTag', 'Late')}
                                  </span>
                                ) : (
                                  <span className="inline-flex items-center gap-1 font-medium text-[#1E633D] dark:text-[#7BE0A8]">
                                    <CheckCircle2 className="w-3.5 h-3.5" />
                                    {t('homework.onTimeTag', 'On time')}
                                  </span>
                                )
                              ) : (
                                <span className="text-[#6E6468]">—</span>
                              )}
                            </td>
                            <td className="py-3 pr-3 text-xs tabular-nums whitespace-nowrap">
                              {sub?.status === 'Graded' ? (
                                <span className="font-semibold text-[#1E633D] dark:text-[#7BE0A8]">
                                  {t('homework.markedShort', 'Marked')} · {sub.score}/{sub.maxScore}
                                </span>
                              ) : sub ? (
                                <span className="font-medium text-[#9A5B13] dark:text-[#F3C677]">
                                  {t('homework.waitingMark', 'Waiting to mark')}
                                </span>
                              ) : qa ? (
                                <span className="font-semibold text-[#1E633D] dark:text-[#7BE0A8]">
                                  {t('homework.quizDone', 'Quiz done')} · {qa.scorePct}%
                                </span>
                              ) : (
                                <span className="text-[#6E6468] dark:text-[#A89CA0]">
                                  {t('homework.notSubmitted', 'Not submitted')}
                                </span>
                              )}
                            </td>
                            <td className="py-3 text-right whitespace-nowrap">
                              {sub ? (
                                <button
                                  type="button"
                                  onClick={() => openMarkingScreen(selectedHomework, sub)}
                                  className="hq-btn-primary text-xs min-h-[36px] px-3 py-1.5"
                                >
                                  {sub.status === 'Graded'
                                    ? t('homework.editMarkBtn', 'Edit mark')
                                    : t('homework.markBtn', 'Mark')}
                                </button>
                              ) : qa ? (
                                <span className="text-xs text-[#6E6468]">{t('homework.autoMarked', 'Auto-marked')}</span>
                              ) : (
                                <button
                                  type="button"
                                  disabled={remindingUid === row.studentUid || alreadyReminded}
                                  onClick={async () => {
                                    setRemindingUid(row.studentUid);
                                    try {
                                      await onRemindStudent({
                                        homework: selectedHomework,
                                        studentUid: row.studentUid,
                                        studentName: row.studentName,
                                      });
                                      setRemindedMap((prev) => ({ ...prev, [remindKey]: true }));
                                    } finally {
                                      setRemindingUid(null);
                                    }
                                  }}
                                  className="inline-flex items-center gap-1.5 min-h-[36px] px-3 py-1.5 rounded-lg border border-[#EFE5E3] dark:border-[#2E272B] bg-[#FCF8F7] dark:bg-[#181417] text-xs font-medium text-[#1F1A1C] dark:text-[#F4EDEF] hover:border-[#8A1F31] disabled:opacity-60 cursor-pointer"
                                >
                                  {alreadyReminded ? (
                                    <>
                                      <Check className="w-3.5 h-3.5 text-[#1E633D]" />
                                      {t('homework.remindedLabel', 'Reminded')}
                                    </>
                                  ) : (
                                    <>
                                      <Bell className="w-3.5 h-3.5 text-[#8A1F31]" />
                                      {t('homework.remindBtn', 'Remind')}
                                    </>
                                  )}
                                </button>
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
      )}

      {/* ===================================================================== */}
      {/* MARKING SCREEN MODAL                                                  */}
      {/* ===================================================================== */}
      {markingTarget && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-3 sm:p-6 overflow-y-auto">
          <div className="w-full max-w-3xl max-h-[92vh] overflow-y-auto rounded-2xl border border-[#EFE5E3] dark:border-[#2E272B] bg-white dark:bg-[#1F1A1D] p-5 sm:p-6 space-y-5 shadow-2xl">
            <div className="flex items-start justify-between gap-3 border-b border-[#EFE5E3] dark:border-[#2E272B] pb-3.5">
              <div>
                <p className="text-xs text-[#6E6468] dark:text-[#A89CA0]">
                  {markingTarget.homework.className} · {markingTarget.homework.title}
                </p>
                <h3 className="text-lg font-bold text-[#1F1A1C] dark:text-[#F4EDEF]">
                  {t('homework.markingHeading', 'Mark submission')}: {markingTarget.submission.studentName}
                </h3>
                <p className="text-xs text-[#6E6468] dark:text-[#A89CA0] tabular-nums mt-0.5">
                  {t('homework.submittedOn', 'Submitted on {{date}}', {
                    date: formatMyanmarDateTime(markingTarget.submission.submittedAt, userTimeZone),
                  })}
                  {markingTarget.submission.wordCount
                    ? ` · ${markingTarget.submission.wordCount} ${t('homework.wordsUnit', 'words')}`
                    : ''}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setMarkingTarget(null)}
                className="p-1.5 rounded-lg text-[#6E6468] hover:text-[#1F1A1C] dark:hover:text-white cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Student's Submission Content */}
            <div className="rounded-xl border border-[#EFE5E3] dark:border-[#2E272B] bg-[#FCF8F7] dark:bg-[#181417] p-4 space-y-3">
              <h4 className="text-xs font-semibold text-[#8A1F31] dark:text-[#FF8FA3]">
                {t('homework.studentWorkLabel', "Student's submission")}
              </h4>
              {markingTarget.submission.contentText && (
                <p className="text-sm leading-relaxed text-[#1F1A1C] dark:text-[#F4EDEF] whitespace-pre-wrap">
                  {markingTarget.submission.contentText}
                </p>
              )}
              {markingTarget.submission.attachmentUrl && (
                <div className="space-y-2">
                  <a
                    href={markingTarget.submission.attachmentUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1.5 text-xs font-medium text-[#8A1F31] hover:underline"
                  >
                    <Download className="w-3.5 h-3.5" />
                    {markingTarget.submission.attachmentName || t('homework.downloadOpen', 'Open / Download')}
                  </a>
                  {isAudioMime(markingTarget.submission.attachmentMime, markingTarget.submission.attachmentUrl) && (
                    <audio controls src={markingTarget.submission.attachmentUrl} className="w-full h-10" />
                  )}
                  {isImageMime(markingTarget.submission.attachmentMime, markingTarget.submission.attachmentUrl) && (
                    <img
                      src={markingTarget.submission.attachmentUrl}
                      alt={markingTarget.submission.attachmentName || 'Submission'}
                      referrerPolicy="no-referrer"
                      className="max-h-64 rounded-lg border border-[#EFE5E3] dark:border-[#2E272B] object-contain"
                    />
                  )}
                </div>
              )}
              {markingTarget.submission.linkUrl && (
                <a
                  href={markingTarget.submission.linkUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1.5 text-xs font-medium text-[#8A1F31] hover:underline break-all"
                >
                  <ExternalLink className="w-3.5 h-3.5 shrink-0" />
                  {markingTarget.submission.linkUrl}
                </a>
              )}
            </div>

            {/* Rubric & Score */}
            <div className="space-y-3">
              {activeRubricCriteria.length > 0 && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {activeRubricCriteria.map((crit) => {
                    const current = markRubricScores[crit.key] ?? 4;
                    return (
                      <div
                        key={crit.key}
                        className="rounded-lg border border-[#EFE5E3] dark:border-[#2E272B] p-3 flex items-center justify-between gap-2"
                      >
                        <span className="text-xs font-medium">{crit.label}</span>
                        <div className="flex items-center gap-1.5">
                          <input
                            type="number"
                            min={0}
                            max={crit.maxPoints || 5}
                            value={current}
                            onChange={(e) => {
                              const nextVal = Math.max(0, Math.min(crit.maxPoints || 5, Number(e.target.value) || 0));
                              const updated = { ...markRubricScores, [crit.key]: nextVal };
                              setMarkRubricScores(updated);
                              const total = activeRubricCriteria.reduce(
                                (sum, c) => sum + (updated[c.key] ?? 0),
                                0
                              );
                              setMarkScore(total);
                            }}
                            className="hq-input text-xs w-16 text-center tabular-nums"
                          />
                          <span className="text-xs text-[#6E6468] tabular-nums">/{crit.maxPoints || 5}</span>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}

              <div className="flex items-center gap-3">
                <label className="text-xs font-semibold">
                  {t('homework.scoreLabel', 'Score')}
                </label>
                <input
                  type="number"
                  min={0}
                  max={markingTarget.homework.maxScore || 20}
                  value={markScore}
                  onChange={(e) => setMarkScore(Number(e.target.value) || 0)}
                  className="hq-input text-sm w-24 tabular-nums"
                />
                <span className="text-xs text-[#6E6468] tabular-nums">
                  / {markingTarget.homework.maxScore || markingTarget.submission.maxScore || 20}
                </span>
              </div>
            </div>

            {/* AI Feedback Assistant (works for text, audio, photo, file & link homework) */}
            <AiFeedbackAssistant
              contextKey={`hw_${markingTarget.homework.id}_${markingTarget.submission.id}`}
              studentName={markingTarget.submission.studentName}
              levelId={markingTarget.homework.levelId}
              assignmentTitle={markingTarget.homework.title}
              assessmentType={`Homework (${markingTarget.homework.taskType || 'assignment'})`}
              taskInstructions={markingTarget.homework.instructions}
              studentText={markingTarget.submission.contentText || ''}
              attachmentInfo={[
                markingTarget.submission.attachmentName
                  ? `Attached file: ${markingTarget.submission.attachmentName} (${markingTarget.submission.attachmentMime || 'file'})`
                  : '',
                markingTarget.submission.linkUrl
                  ? `Submitted link: ${markingTarget.submission.linkUrl}`
                  : '',
              ]
                .filter(Boolean)
                .join(' · ')}
              mediaUrl={
                markingTarget.submission.attachmentUrl &&
                (markingTarget.submission.attachmentUrl.startsWith('data:image/') ||
                  markingTarget.submission.attachmentUrl.startsWith('data:audio/') ||
                  markingTarget.submission.attachmentUrl.startsWith('blob:'))
                  ? markingTarget.submission.attachmentUrl
                  : undefined
              }
              scoreSummary={`${markScore} / ${markingTarget.homework.maxScore || markingTarget.submission.maxScore || 20}`}
              currentScores={markRubricScores}
              rubricCriteria={activeRubricCriteria.map((c) => ({
                key: c.key,
                label: c.label,
                maxPoints: c.maxPoints || 5,
              }))}
              currentFeedback={markComment}
              onChangeFeedback={(next) => setMarkComment(next)}
              onApplyCorrections={(corr) => setMarkCorrections(corr)}
              onApplySuggestedScores={
                activeRubricCriteria.length > 0
                  ? (scores) => {
                      const updated: Record<string, number> = { ...markRubricScores };
                      activeRubricCriteria.forEach((c) => {
                        if (typeof scores[c.key] === 'number') {
                          updated[c.key] = Math.max(
                            0,
                            Math.min(c.maxPoints || 5, Math.round(scores[c.key]))
                          );
                        }
                      });
                      setMarkRubricScores(updated);
                      const total = activeRubricCriteria.reduce(
                        (sum, c) => sum + (updated[c.key] ?? 0),
                        0
                      );
                      setMarkScore(total);
                    }
                  : undefined
              }
              disabled={savingMark}
            />

            {/* Comment + Comment Bank */}
            <div className="space-y-2">
              <label className="block text-xs font-semibold">
                {t('homework.teacherCommentLabel', 'Teacher comment')} *
              </label>
              {commentBank.length > 0 && (
                <div className="flex flex-wrap gap-1.5">
                  {commentBank.slice(0, 6).map((cb) => (
                    <button
                      key={cb.id}
                      type="button"
                      onClick={() =>
                        setMarkComment((prev) => (prev ? `${prev}\n${cb.text}` : cb.text))
                      }
                      className="px-2.5 py-1 rounded-lg border border-[#EFE5E3] dark:border-[#2E272B] bg-[#FCF8F7] dark:bg-[#181417] text-[11px] font-medium hover:border-[#8A1F31] cursor-pointer"
                    >
                      #{cb.shortcut}
                    </button>
                  ))}
                </div>
              )}
              <textarea
                rows={3}
                value={markComment}
                onChange={(e) => setMarkComment(e.target.value)}
                placeholder={t('homework.commentPlaceholder', 'Write encouraging, specific feedback for the student...')}
                className="hq-input text-sm"
              />
            </div>

            {/* Corrections */}
            <div className="space-y-1.5">
              <label className="block text-xs font-semibold">
                {t('homework.correctionsLabel', 'Corrections & improved sentences (optional)')}
              </label>
              <textarea
                rows={2}
                value={markCorrections}
                onChange={(e) => setMarkCorrections(e.target.value)}
                placeholder={t('homework.correctionsPlaceholder', 'e.g. "I go yesterday" → "I went yesterday"')}
                className="hq-input text-xs"
              />
            </div>

            {/* Optional Audio Feedback */}
            <div className="space-y-2">
              <label className="block text-xs font-semibold">
                {t('homework.audioFeedbackOptional', 'Optional voice feedback')}
              </label>
              <div className="flex flex-wrap items-center gap-2">
                {typeof window !== 'undefined' && 'MediaRecorder' in window && (
                  <button
                    type="button"
                    disabled={uploadingAudioFeedback}
                    onClick={() => void toggleRecordFeedbackAudio()}
                    className={`inline-flex items-center gap-1.5 min-h-[38px] px-3 py-1.5 rounded-lg border text-xs font-medium cursor-pointer ${
                      recordingFeedback
                        ? 'border-[#C4342D] bg-[#C4342D]/10 text-[#C4342D]'
                        : 'border-[#EFE5E3] dark:border-[#2E272B] bg-[#FCF8F7] dark:bg-[#181417]'
                    }`}
                  >
                    {recordingFeedback ? (
                      <>
                        <Square className="w-3.5 h-3.5 fill-current" />
                        {t('homework.stopRecording', 'Stop recording')} ({recordingSec}s)
                      </>
                    ) : (
                      <>
                        <Mic className="w-3.5 h-3.5 text-[#8A1F31]" />
                        {t('homework.recordVoiceBtn', 'Record voice')}
                      </>
                    )}
                  </button>
                )}

                <label className="inline-flex items-center gap-1.5 min-h-[38px] px-3 py-1.5 rounded-lg border border-[#EFE5E3] dark:border-[#2E272B] bg-[#FCF8F7] dark:bg-[#181417] text-xs font-medium cursor-pointer">
                  <Upload className="w-3.5 h-3.5 text-[#8A1F31]" />
                  {uploadingAudioFeedback
                    ? t('homework.uploading', 'Uploading...')
                    : t('homework.uploadAudioBtn', 'Upload audio')}
                  <input
                    type="file"
                    accept="audio/*"
                    className="hidden"
                    disabled={uploadingAudioFeedback}
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      if (f) void handleUploadFeedbackAudio(f);
                      e.target.value = '';
                    }}
                  />
                </label>
              </div>
              {markAudioUrl && (
                <div className="flex items-center gap-2">
                  <audio controls src={markAudioUrl} className="w-full h-9" />
                  <button
                    type="button"
                    onClick={() => setMarkAudioUrl('')}
                    className="text-xs text-[#C4342D] hover:underline shrink-0 cursor-pointer"
                  >
                    {t('homework.removeFile', 'Remove')}
                  </button>
                </div>
              )}
            </div>

            {markNotice && (
              <div className="rounded-xl border border-[#C4342D]/40 bg-[#C4342D]/10 px-3.5 py-2 text-xs text-[#9E1F19]">
                {markNotice}
              </div>
            )}

            <div className="flex items-center justify-end gap-2.5 pt-2 border-t border-[#EFE5E3] dark:border-[#2E272B]">
              <button
                type="button"
                onClick={() => setMarkingTarget(null)}
                className="hq-btn-secondary text-xs min-h-[42px]"
              >
                {t('common.cancel', 'Cancel')}
              </button>
              <button
                type="button"
                disabled={savingMark || uploadingAudioFeedback || recordingFeedback}
                onClick={() => void handleReturnMark()}
                className="hq-btn-primary text-xs min-h-[42px] disabled:opacity-50"
              >
                <Send className="w-3.5 h-3.5" />
                {savingMark
                  ? t('homework.returning', 'Returning...')
                  : t('homework.returnToStudentBtn', 'Return to student')}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
