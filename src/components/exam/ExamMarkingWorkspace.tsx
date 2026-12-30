import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Camera,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  Eye,
  Save,
  Send,
  ShieldAlert,
  ShieldCheck,
  Trash2,
  XCircle,
} from 'lucide-react';
import type {
  ExamAssignmentDoc,
  ExamAttemptDoc,
  ExamContentChunkDoc,
  ExamDoc,
  ExamEssayRubricScores,
  ExamFinalDecision,
  ExamKeyDoc,
  ExamProctorPhotoDoc,
  ExamProctorReportDoc,
  ExamResultDoc,
  ExamStudentItem,
} from '../../types/exam';
import {
  buildProctorSummaryFromAttempt,
  computeClassEssaySimilarity,
  countEssayWords,
  gradeExamAttempt,
  sumEssayRubric,
} from '../../utils/examGrading';
import { excuseAudioKey, getExcusedAudioIds } from '../../utils/youtubeListening';
import {
  loadExamContentAndKeyForStaff,
  loadProctorPhotosForAttempt,
  saveOrReturnExamMarking,
  timestampToMs,
} from '../../services/examService';

import { loadPrivateCameraExceptionReason } from '../../utils/proctorEngine';
import { AiFeedbackAssistant } from '../AiFeedbackAssistant';

interface ExamMarkingWorkspaceProps {
  exams: ExamDoc[];
  assignments: ExamAssignmentDoc[];
  attempts: ExamAttemptDoc[];
  results: ExamResultDoc[];
  reports: ExamProctorReportDoc[];
  actorUid: string;
  actorName: string;
  isOwner?: boolean;
  isOwnerOrAdmin?: boolean;
  hasOldPhotos?: boolean;
  cleaningPhotos?: boolean;
  onCleanupOldPhotos?: () => void;
  onDataUpdated: () => void;
}

const EMPTY_RUBRIC: ExamEssayRubricScores = {
  taskAndContent: null,
  organisation: null,
  grammarAndAccuracy: null,
  vocabularyAndTone: null,
};

export const ExamMarkingWorkspace: React.FC<ExamMarkingWorkspaceProps> = ({
  exams,
  assignments,
  attempts,
  results,
  reports,
  actorUid,
  actorName,
  isOwner = false,
  isOwnerOrAdmin = false,
  hasOldPhotos = false,
  cleaningPhotos = false,
  onCleanupOldPhotos,
  onDataUpdated,
}) => {
  const [queueTab, setQueueTab] = useState<'to_mark' | 'draft' | 'returned'>('to_mark');
  const [selectedAttemptId, setSelectedAttemptId] = useState<string | null>(null);

  // Loaded exam content & authoritative key for selected attempt
  const [loadingPaper, setLoadingPaper] = useState(false);
  const [paperError, setPaperError] = useState<string | null>(null);
  const [loadedChunks, setLoadedChunks] = useState<ExamContentChunkDoc[]>([]);
  const [loadedItems, setLoadedItems] = useState<ExamStudentItem[]>([]);
  const [loadedKey, setLoadedKey] = useState<ExamKeyDoc | null>(null);

  // Marking form state
  const [essayRubric, setEssayRubric] = useState<ExamEssayRubricScores>(EMPTY_RUBRIC);
  const [essayFeedback, setEssayFeedback] = useState('');
  const [fillBlankOverrides, setFillBlankOverrides] = useState<
    Record<string, { accepted: boolean; note?: string }>
  >({});
  const [finalDecision, setFinalDecision] = useState<ExamFinalDecision>('pending');
  const [finalDecisionReason, setFinalDecisionReason] = useState('');
  const [speakingQuestions, setSpeakingQuestions] = useState<string[]>(['', '', '']);
  const [speakingNotes, setSpeakingNotes] = useState('');
  const [privateNotes, setPrivateNotes] = useState('');

  // On-demand proctor photos (lazy-loaded ONLY when teacher opens the Camera section)
  const [cameraSectionOpen, setCameraSectionOpen] = useState(false);
  const [photos, setPhotos] = useState<ExamProctorPhotoDoc[] | null>(null);
  const [loadingPhotos, setLoadingPhotos] = useState(false);
  const [photoLoadError, setPhotoLoadError] = useState<string | null>(null);

  // Saving state
  const [saving, setSaving] = useState(false);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);

  const resultByAttemptId = useMemo(() => {
    const map = new Map<string, ExamResultDoc>();
    results.forEach((r) => map.set(r.attemptId, r));
    return map;
  }, [results]);

  const reportByAttemptId = useMemo(() => {
    const map = new Map<string, ExamProctorReportDoc>();
    reports.forEach((r) => map.set(r.attemptId, r));
    return map;
  }, [reports]);

  const submittedAttempts = useMemo(
    () =>
      attempts
        .filter((a) => a.status === 'submitted')
        .sort((a, b) => timestampToMs(b.submittedAt) - timestampToMs(a.submittedAt)),
    [attempts]
  );

  const grouped = useMemo(() => {
    const toMark: ExamAttemptDoc[] = [];
    const draft: ExamAttemptDoc[] = [];
    const returned: ExamAttemptDoc[] = [];
    submittedAttempts.forEach((att) => {
      const res = resultByAttemptId.get(att.id);
      if (!res || res.markingStatus === 'to_mark') toMark.push(att);
      else if (res.markingStatus === 'draft') draft.push(att);
      else returned.push(att);
    });
    return { to_mark: toMark, draft, returned };
  }, [submittedAttempts, resultByAttemptId]);

  const visibleList = grouped[queueTab];

  const selectedAttempt = useMemo(
    () => submittedAttempts.find((a) => a.id === selectedAttemptId) || null,
    [submittedAttempts, selectedAttemptId]
  );
  const selectedExam = useMemo(
    () => (selectedAttempt ? exams.find((e) => e.id === selectedAttempt.examId) || null : null),
    [exams, selectedAttempt]
  );
  const selectedAssignment = useMemo(
    () =>
      selectedAttempt
        ? assignments.find((a) => a.id === selectedAttempt.assignmentId) || null
        : null,
    [assignments, selectedAttempt]
  );
  const existingResult = selectedAttempt ? resultByAttemptId.get(selectedAttempt.id) || null : null;
  const existingReport = selectedAttempt ? reportByAttemptId.get(selectedAttempt.id) || null : null;

  // Load content & key whenever teacher picks an attempt
  useEffect(() => {
    if (!selectedAttempt) {
      setLoadedChunks([]);
      setLoadedItems([]);
      setLoadedKey(null);
      setCameraSectionOpen(false);
      setPhotos(null);
      setPhotoLoadError(null);
      return;
    }

    let active = true;
    setLoadingPaper(true);
    setPaperError(null);
    setStatusMessage(null);
    setCameraSectionOpen(false);
    setPhotos(null);
    setPhotoLoadError(null);

    const res = resultByAttemptId.get(selectedAttempt.id);
    const rep = reportByAttemptId.get(selectedAttempt.id);

    setEssayRubric(res?.essayRubric ? { ...res.essayRubric } : { ...EMPTY_RUBRIC });
    setEssayFeedback(res?.essayFeedback || '');
    setFillBlankOverrides(res?.fillBlankOverrides ? { ...res.fillBlankOverrides } : {});
    setFinalDecision(res?.finalDecision || rep?.decision || 'pending');
    setFinalDecisionReason(res?.finalDecisionReason || rep?.decisionReason || '');
    setSpeakingNotes(rep?.speakingCheckNotes || '');
    setPrivateNotes(rep?.privateTeacherNotes || '');

    loadExamContentAndKeyForStaff(selectedAttempt.examId)
      .then((data) => {
        if (!active) return;
        setLoadedChunks(data.chunks);
        setLoadedItems(data.items);
        setLoadedKey(data.keyDoc);

        const defaultSummary = buildProctorSummaryFromAttempt(selectedAttempt, []);
        setSpeakingQuestions(
          rep?.speakingCheckQuestions && rep.speakingCheckQuestions.length > 0
            ? [...rep.speakingCheckQuestions]
            : defaultSummary.speakingCheckQuestions
        );
      })
      .catch((err) => {
        if (active) {
          setPaperError(err instanceof Error ? err.message : 'Could not load exam answer key.');
        }
      })
      .finally(() => {
        if (active) setLoadingPaper(false);
      });

    return () => {
      active = false;
    };
  }, [selectedAttempt, resultByAttemptId, reportByAttemptId]);

  const essayItem = useMemo(() => loadedItems.find((i) => i.type === 'essay'), [loadedItems]);
  const essayTopics = useMemo(
    () => loadedChunks.flatMap((c) => c.essayTopics || []),
    [loadedChunks]
  );
  const loadedAudioAssets = useMemo(
    () => loadedChunks.flatMap((c) => c.audioAssets || []),
    [loadedChunks]
  );
  const excusedAudioIds = useMemo(
    () => getExcusedAudioIds(fillBlankOverrides),
    [fillBlankOverrides]
  );

  const similarityMatches = useMemo(() => {
    if (!selectedAttempt || !essayItem) return [];
    const text =
      typeof selectedAttempt.answers?.[essayItem.id] === 'string'
        ? (selectedAttempt.answers[essayItem.id] as string)
        : '';
    return computeClassEssaySimilarity(
      selectedAttempt.id,
      text,
      submittedAttempts
        .filter((a) => a.examId === selectedAttempt.examId && a.id !== selectedAttempt.id)
        .map((a) => ({
          attemptId: a.id,
          studentName: a.studentName,
          essay: typeof a.answers?.[essayItem.id] === 'string' ? (a.answers[essayItem.id] as string) : '',
        }))
    );
  }, [selectedAttempt, essayItem, submittedAttempts]);

  const proctorSummary = useMemo(
    () =>
      selectedAttempt
        ? buildProctorSummaryFromAttempt(selectedAttempt, similarityMatches)
        : null,
    [selectedAttempt, similarityMatches]
  );

  const liveGraded = useMemo(() => {
    if (!selectedAttempt || !selectedExam || !selectedAssignment || !loadedKey || loadedItems.length === 0) {
      return null;
    }
    return gradeExamAttempt({
      items: loadedItems,
      blueprint: selectedExam.blueprint,
      keyDoc: loadedKey,
      attempt: selectedAttempt,
      essayRubric,
      fillBlankOverrides,
      passMarkPct: selectedAssignment.passMarkPct,
      showAnswersAfterReturn: true, // Staff preview always shows correct answer
    });
  }, [selectedAttempt, selectedExam, selectedAssignment, loadedKey, loadedItems, essayRubric, fillBlankOverrides]);

  const canViewPhotos = Boolean(
    selectedAttempt && (isOwnerOrAdmin || selectedAttempt.teacherIds.includes(actorUid))
  );

  const handleLoadPhotos = async () => {
    if (!selectedAttempt || !canViewPhotos) return;
    setLoadingPhotos(true);
    setPhotoLoadError(null);
    try {
      const list = await loadProctorPhotosForAttempt(selectedAttempt.id);
      setPhotos(list);
    } catch {
      setPhotoLoadError('Could not open camera photos. Please check your permissions or try again.');
      setPhotos([]);
    } finally {
      setLoadingPhotos(false);
    }
  };

  const handleToggleCameraSection = () => {
    const nextOpen = !cameraSectionOpen;
    setCameraSectionOpen(nextOpen);
    if (
      nextOpen &&
      selectedAttempt &&
      canViewPhotos &&
      photos === null &&
      selectedAttempt.photoCount > 0
    ) {
      void handleLoadPhotos();
    }
  };

  const formatPhotoReason = (reason: ExamProctorPhotoDoc['reason']): string => {
    switch (reason) {
      case 'start':
        return 'Start photo';
      case 'periodic':
        return 'Scheduled check-in';
      case 'screen_exit':
        return 'After screen exit';
      case 'dark_camera':
        return 'Camera covered / dark';
      case 'manual_check':
        return 'Teacher check';
      case 'face_away':
        return 'Camera check';
      case 'multi_face':
        return 'Camera check';
      default:
        return 'Check-in';
    }
  };

  const formatEventTime = (ms: number): string => {
    if (!ms || !Number.isFinite(ms)) return '—';
    return new Date(ms).toLocaleTimeString([], {
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    });
  };

  const handleSave = async (returnToStudent: boolean) => {
    if (!selectedAttempt || !selectedExam || !selectedAssignment || !loadedKey) return;
    setStatusMessage(null);

    if (returnToStudent) {
      const rubricCheck = sumEssayRubric(essayRubric);
      if (essayItem && !rubricCheck.isComplete) {
        setStatusMessage('Please fill in all 4 essay rubric scores before returning to the student.');
        return;
      }
      if (
        proctorSummary &&
        proctorSummary.flagLevel !== 'clear' &&
        finalDecision === 'pending'
      ) {
        setStatusMessage(
          'This submission has a Check or Serious check note. Please choose a final decision before returning.'
        );
        return;
      }
    }

    setSaving(true);
    try {
      await saveOrReturnExamMarking({
        exam: selectedExam,
        assignment: selectedAssignment,
        attempt: selectedAttempt,
        items: loadedItems,
        keyDoc: loadedKey,
        classAttempts: submittedAttempts,
        essayRubric,
        essayFeedback,
        fillBlankOverrides,
        finalDecision,
        finalDecisionReason,
        speakingCheckQuestions: speakingQuestions.filter((q) => q.trim().length > 0),
        speakingCheckNotes: speakingNotes,
        privateTeacherNotes: privateNotes,
        returnToStudent,
        actorUid,
        actorName,
        existingResult,
        existingReport,
      });
      setStatusMessage(
        returnToStudent
          ? 'Marked exam returned to student.'
          : 'Draft marking saved.'
      );
      onDataUpdated();
    } catch (err) {
      setStatusMessage(err instanceof Error ? err.message : 'Could not save marking.');
    } finally {
      setSaving(false);
    }
  };

  const updateRubricField = (field: keyof ExamEssayRubricScores, raw: string, max: number) => {
    if (raw === '') {
      setEssayRubric((prev) => ({ ...prev, [field]: null }));
      return;
    }
    const n = Number(raw);
    if (!Number.isFinite(n)) return;
    setEssayRubric((prev) => ({ ...prev, [field]: Math.max(0, Math.min(max, n)) }));
  };

  const flagStyle = (level: 'clear' | 'check' | 'serious_check') =>
    level === 'serious_check'
      ? 'border-rose-300 bg-rose-50 text-rose-900'
      : level === 'check'
        ? 'border-amber-300 bg-amber-50 text-amber-950'
        : 'border-emerald-300 bg-emerald-50 text-emerald-900';

  const flagLabel = (level: 'clear' | 'check' | 'serious_check') =>
    level === 'serious_check' ? 'Serious check' : level === 'check' ? 'Check' : 'Clear';

  return (
    <div className="space-y-4">
      {/* Owner-only 30-day photo cleanup reminder */}
      {isOwner && hasOldPhotos && onCleanupOldPhotos && (
        <div className="p-3.5 rounded-lg border border-amber-300 bg-amber-50 flex flex-wrap items-center justify-between gap-3 text-sm text-amber-950">
          <div className="flex items-center gap-2">
            <Clock className="w-4 h-4 text-amber-700 shrink-0" />
            <span>
              Some exam camera photos are older than 30 days. Delete them to keep student privacy protected.
            </span>
          </div>
          <button
            type="button"
            disabled={cleaningPhotos}
            onClick={onCleanupOldPhotos}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-amber-900 hover:bg-amber-950 disabled:opacity-60 text-white rounded-md text-xs font-semibold min-h-[36px]"
          >
            <Trash2 className="w-3.5 h-3.5" />
            {cleaningPhotos ? 'Deleting...' : 'Delete photos older than 30 days'}
          </button>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
      {/* Left Queue Column */}
      <div className="lg:col-span-4 bg-white border border-stone-200 rounded-lg overflow-hidden">
        <div className="grid grid-cols-3 border-b border-stone-200 text-xs font-medium">
          {(
            [
              { id: 'to_mark', label: `To mark (${grouped.to_mark.length})` },
              { id: 'draft', label: `Draft (${grouped.draft.length})` },
              { id: 'returned', label: `Returned (${grouped.returned.length})` },
            ] as const
          ).map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setQueueTab(t.id)}
              className={`py-3 px-2 text-center border-b-2 transition-colors ${
                queueTab === t.id
                  ? 'border-rose-800 text-rose-900 font-semibold bg-stone-50'
                  : 'border-transparent text-stone-600 hover:bg-stone-50'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>

        <div className="divide-y divide-stone-200 max-h-[680px] overflow-y-auto">
          {visibleList.length === 0 ? (
            <div className="p-6 text-center text-sm text-stone-500">
              No exam papers in this folder.
            </div>
          ) : (
            visibleList.map((att) => {
              const ex = exams.find((e) => e.id === att.examId);
              const res = resultByAttemptId.get(att.id);
              const summary = buildProctorSummaryFromAttempt(att, []);
              const isSelected = selectedAttemptId === att.id;
              return (
                <button
                  key={att.id}
                  type="button"
                  onClick={() => setSelectedAttemptId(att.id)}
                  className={`w-full text-left p-4 transition-colors ${
                    isSelected ? 'bg-rose-50/70' : 'hover:bg-stone-50'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="text-sm font-semibold text-stone-900 truncate">
                        {att.studentName}
                      </p>
                      <p className="text-xs text-stone-500 truncate mt-0.5">
                        {ex?.title || att.examId} · Attempt #{att.attemptNo}
                      </p>
                    </div>
                    <span
                      className={`text-[11px] font-medium px-2 py-0.5 border rounded shrink-0 ${flagStyle(
                        summary.flagLevel
                      )}`}
                    >
                      {flagLabel(summary.flagLevel)}
                    </span>
                  </div>
                  <div className="flex items-center justify-between text-xs text-stone-500 mt-2 tabular-nums">
                    <span>
                      {att.submittedAt
                        ? new Date(timestampToMs(att.submittedAt)).toLocaleDateString()
                        : 'Submitted'}
                    </span>
                    {res && (
                      <span className="font-medium text-stone-800">
                        {res.totalScore}/{res.maxScore} ({res.scorePct}%)
                      </span>
                    )}
                  </div>
                </button>
              );
            })
          )}
        </div>
      </div>

      {/* Right Marking & Proctor Detail */}
      <div className="lg:col-span-8 space-y-5">
        {!selectedAttempt ? (
          <div className="bg-white border border-stone-200 rounded-lg p-10 text-center text-sm text-stone-500">
            Select a submitted exam paper on the left to review Parts 1–7, mark the Essay, and inspect the Teacher Proctor Report.
          </div>
        ) : loadingPaper ? (
          <div className="bg-white border border-stone-200 rounded-lg p-10 text-center text-sm text-stone-500">
            Loading exam questions and answer key...
          </div>
        ) : paperError || !liveGraded || !selectedExam || !selectedAssignment ? (
          <div className="bg-white border border-rose-200 rounded-lg p-6 text-sm text-rose-800">
            {paperError || 'Exam metadata or answer key could not be loaded for this attempt.'}
          </div>
        ) : (
          <>
            {/* Paper Header & Score Summary */}
            <div className="bg-white border border-stone-200 rounded-lg p-5 space-y-4">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <p className="text-xs text-stone-500">
                    {selectedExam.title} · Level {selectedExam.levelId} · Receipt{' '}
                    {selectedAttempt.receiptCode || '-'}
                  </p>
                  <h2 className="text-lg font-semibold text-stone-900 mt-0.5">
                    {selectedAttempt.studentName}
                  </h2>
                </div>
                <div className="text-right tabular-nums">
                  <div className="text-2xl font-semibold text-stone-900">
                    {liveGraded.totalScore} / {liveGraded.maxScore} ({liveGraded.scorePct}%)
                  </div>
                  <p className="text-xs text-stone-500">
                    Parts 1–7: {liveGraded.autoScore}/{liveGraded.autoMaxScore} · Essay:{' '}
                    {liveGraded.essayScore}/{liveGraded.essayMaxScore}
                  </p>
                </div>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 pt-3 border-t border-stone-200 text-xs">
                {liveGraded.partScores.map((p) => (
                  <div key={p.partNumber} className="p-2.5 bg-stone-50 border border-stone-200 rounded">
                    <p className="text-stone-500 truncate">
                      P{p.partNumber} · {p.partCode}
                    </p>
                    <p className="font-semibold text-stone-900 tabular-nums mt-0.5">
                      {p.earned} / {p.max}
                    </p>
                  </div>
                ))}
              </div>
            </div>

            {/* Part 8: Essay Marking */}
            {essayItem && (
              <div className="bg-white border border-stone-200 rounded-lg p-5 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="text-base font-semibold text-stone-900">
                    Part 8 · Essay Marking (10 points)
                  </h3>
                  <span className="text-xs text-stone-500 tabular-nums">
                    {countEssayWords(selectedAttempt.answers?.[essayItem.id])} words
                  </span>
                </div>

                {essayTopics[selectedAttempt.assignedEssayTopicIndex] && (
                  <div className="p-3 bg-stone-50 border border-stone-200 rounded text-xs text-stone-700">
                    <span className="font-semibold">Topic: </span>
                    {essayTopics[selectedAttempt.assignedEssayTopicIndex].title} —{' '}
                    {essayTopics[selectedAttempt.assignedEssayTopicIndex].prompt}
                  </div>
                )}

                <div className="p-4 border border-stone-200 rounded bg-stone-50/50 text-sm text-stone-900 whitespace-pre-wrap leading-relaxed max-h-72 overflow-y-auto">
                  {typeof selectedAttempt.answers?.[essayItem.id] === 'string' &&
                  (selectedAttempt.answers[essayItem.id] as string).trim()
                    ? (selectedAttempt.answers[essayItem.id] as string)
                    : '(No essay written)'}
                </div>

                {/* Empty 4-part rubric */}
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                  <div>
                    <label className="block text-xs font-medium text-stone-700 mb-1">
                      Task & Content (0–3)
                    </label>
                    <input
                      type="number"
                      min={0}
                      max={3}
                      step={0.5}
                      value={essayRubric.taskAndContent ?? ''}
                      onChange={(e) => updateRubricField('taskAndContent', e.target.value, 3)}
                      className="w-full px-3 py-2 border border-stone-300 rounded text-sm tabular-nums"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-stone-700 mb-1">
                      Organisation (0–2)
                    </label>
                    <input
                      type="number"
                      min={0}
                      max={2}
                      step={0.5}
                      value={essayRubric.organisation ?? ''}
                      onChange={(e) => updateRubricField('organisation', e.target.value, 2)}
                      className="w-full px-3 py-2 border border-stone-300 rounded text-sm tabular-nums"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-stone-700 mb-1">
                      Grammar & Accuracy (0–3)
                    </label>
                    <input
                      type="number"
                      min={0}
                      max={3}
                      step={0.5}
                      value={essayRubric.grammarAndAccuracy ?? ''}
                      onChange={(e) => updateRubricField('grammarAndAccuracy', e.target.value, 3)}
                      className="w-full px-3 py-2 border border-stone-300 rounded text-sm tabular-nums"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-stone-700 mb-1">
                      Vocabulary & Tone (0–2)
                    </label>
                    <input
                      type="number"
                      min={0}
                      max={2}
                      step={0.5}
                      value={essayRubric.vocabularyAndTone ?? ''}
                      onChange={(e) => updateRubricField('vocabularyAndTone', e.target.value, 2)}
                      className="w-full px-3 py-2 border border-stone-300 rounded text-sm tabular-nums"
                    />
                  </div>
                </div>

                <AiFeedbackAssistant
                  contextKey={`exam_${selectedAttempt.id}`}
                  studentName={selectedAttempt.studentName}
                  levelId={selectedExam.levelId}
                  assignmentTitle={`${selectedExam.title} — Part 8 Essay`}
                  assessmentType="Exam Essay"
                  taskInstructions={
                    essayTopics[selectedAttempt.assignedEssayTopicIndex]
                      ? `${essayTopics[selectedAttempt.assignedEssayTopicIndex].title}: ${essayTopics[selectedAttempt.assignedEssayTopicIndex].prompt}`
                      : essayItem.prompt
                  }
                  studentText={
                    typeof selectedAttempt.answers?.[essayItem.id] === 'string'
                      ? (selectedAttempt.answers[essayItem.id] as string)
                      : ''
                  }
                  scoreSummary={`Parts 1–7: ${liveGraded.autoScore}/${liveGraded.autoMaxScore} · Essay: ${liveGraded.essayScore}/${liveGraded.essayMaxScore} · Total: ${liveGraded.totalScore}/${liveGraded.maxScore} (${liveGraded.scorePct}%)`}
                  currentScores={{
                    taskAndContent: essayRubric.taskAndContent,
                    organisation: essayRubric.organisation,
                    grammarAndAccuracy: essayRubric.grammarAndAccuracy,
                    vocabularyAndTone: essayRubric.vocabularyAndTone,
                  }}
                  rubricCriteria={[
                    { key: 'taskAndContent', label: 'Task & Content', maxPoints: 3, step: 0.5 },
                    { key: 'organisation', label: 'Organisation', maxPoints: 2, step: 0.5 },
                    { key: 'grammarAndAccuracy', label: 'Grammar & Accuracy', maxPoints: 3, step: 0.5 },
                    { key: 'vocabularyAndTone', label: 'Vocabulary & Tone', maxPoints: 2, step: 0.5 },
                  ]}
                  currentFeedback={essayFeedback}
                  onChangeFeedback={(next) => setEssayFeedback(next)}
                  onApplySuggestedScores={(scores) => {
                    setEssayRubric((prev) => ({
                      taskAndContent:
                        typeof scores.taskAndContent === 'number'
                          ? Math.max(0, Math.min(3, Math.round(scores.taskAndContent * 2) / 2))
                          : prev.taskAndContent,
                      organisation:
                        typeof scores.organisation === 'number'
                          ? Math.max(0, Math.min(2, Math.round(scores.organisation * 2) / 2))
                          : prev.organisation,
                      grammarAndAccuracy:
                        typeof scores.grammarAndAccuracy === 'number'
                          ? Math.max(0, Math.min(3, Math.round(scores.grammarAndAccuracy * 2) / 2))
                          : prev.grammarAndAccuracy,
                      vocabularyAndTone:
                        typeof scores.vocabularyAndTone === 'number'
                          ? Math.max(0, Math.min(2, Math.round(scores.vocabularyAndTone * 2) / 2))
                          : prev.vocabularyAndTone,
                    }));
                  }}
                  disabled={saving}
                />

                <div>
                  <label className="block text-xs font-medium text-stone-700 mb-1">
                    Written feedback for student
                  </label>
                  <textarea
                    rows={3}
                    value={essayFeedback}
                    onChange={(e) => setEssayFeedback(e.target.value)}
                    placeholder="Share strengths and 1–2 concrete tips for next time..."
                    className="w-full p-3 border border-stone-300 rounded text-sm"
                  />
                </div>
              </div>
            )}

            {/* Parts 1-7 Auto-marked Review + Fill-blank Overrides */}
            <div className="bg-white border border-stone-200 rounded-lg p-5 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-base font-semibold text-stone-900">
                  Parts 1–7 · Auto-marked Items ({liveGraded.autoScore} / {liveGraded.autoMaxScore})
                </h3>
              </div>

              {loadedAudioAssets.length > 0 && (
                <div className="p-3 rounded-md bg-stone-50 border border-stone-200 space-y-2 text-xs">
                  <div className="font-semibold text-stone-700">
                    Listening parts (if video/audio failed for this student)
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {loadedAudioAssets.map((aud) => {
                      const isExcused = excusedAudioIds.has(aud.id);
                      return (
                        <button
                          key={aud.id}
                          type="button"
                          onClick={() => {
                            const key = excuseAudioKey(aud.id);
                            setFillBlankOverrides((prev) => {
                              const next = { ...prev };
                              if (isExcused) {
                                delete next[key];
                              } else {
                                next[key] = {
                                  accepted: true,
                                  note: `Removed ${aud.title} (video/audio failed)`,
                                };
                              }
                              return next;
                            });
                          }}
                          className={`px-2.5 py-1.5 rounded border text-xs font-medium ${
                            isExcused
                              ? 'border-amber-600 bg-amber-50 text-amber-900'
                              : 'border-stone-300 bg-white text-stone-700 hover:bg-stone-100'
                          }`}
                        >
                          {isExcused
                            ? `Restore "${aud.title}"`
                            : `Remove "${aud.title}" for this student`}
                        </button>
                      );
                    })}
                  </div>
                  {excusedAudioIds.size > 0 && (
                    <p className="text-[11px] text-amber-800">
                      Totals are calculated from the remaining points only. Press Save draft or Return to save.
                    </p>
                  )}
                </div>
              )}

              <div className="divide-y divide-stone-200 max-h-80 overflow-y-auto">
                {liveGraded.questionOutcomes
                  .filter((q) => q.type !== 'essay')
                  .map((q, idx) => (
                    <div
                      key={q.questionId}
                      className="py-2.5 flex flex-wrap items-start justify-between gap-2 text-xs"
                    >
                      <div className="space-y-0.5 min-w-0 flex-1">
                        <div className="flex items-center gap-1.5 font-medium text-stone-900">
                          {q.correct ? (
                            <CheckCircle2 className="w-3.5 h-3.5 text-emerald-700 shrink-0" />
                          ) : (
                            <XCircle className="w-3.5 h-3.5 text-rose-700 shrink-0" />
                          )}
                          <span>
                            Q{idx + 1} · Part {q.partNumber} ({q.partCode}) · {q.type.replace(/_/g, ' ')}
                          </span>
                        </div>
                        <p className="text-stone-600">Student: {q.studentDisplay}</p>
                        {q.correctDisplay && (
                          <p className="text-stone-800">Key: {q.correctDisplay}</p>
                        )}
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        <span className="tabular-nums font-semibold">
                          {q.earned}/{q.max}
                        </span>
                        {q.type === 'fill_blank' && (
                          <button
                            type="button"
                            onClick={() =>
                              setFillBlankOverrides((prev) => ({
                                ...prev,
                                [q.questionId]: { accepted: !q.correct },
                              }))
                            }
                            className="px-2.5 py-1 border border-stone-300 hover:bg-stone-50 rounded text-[11px] font-medium"
                          >
                            {q.correct ? 'Mark wrong' : 'Accept answer'}
                          </button>
                        )}
                      </div>
                    </div>
                  ))}
              </div>
            </div>

            {/* Staff-only Teacher Proctor Report */}
            {proctorSummary && (
              <div className="bg-white border border-stone-200 rounded-lg p-5 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    {proctorSummary.flagLevel === 'clear' ? (
                      <ShieldCheck className="w-5 h-5 text-emerald-700" />
                    ) : (
                      <ShieldAlert className="w-5 h-5 text-amber-700" />
                    )}
                    <h3 className="text-base font-semibold text-stone-900">
                      Teacher Proctor Report (Staff only)
                    </h3>
                  </div>
                  <span
                    className={`text-xs font-semibold px-2.5 py-1 border rounded ${flagStyle(
                      proctorSummary.flagLevel
                    )}`}
                  >
                    {flagLabel(proctorSummary.flagLevel)}
                  </span>
                </div>

                {/* Neutral factual reasons */}
                <ul className="list-disc pl-5 text-sm text-stone-800 space-y-1">
                  {proctorSummary.reasons.map((r, i) => (
                    <li key={i}>{r}</li>
                  ))}
                </ul>

                {/* Quick metrics */}
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs pt-2 border-t border-stone-200 tabular-nums">
                  <div>
                    <p className="text-stone-500">Screen exits</p>
                    <p className="font-semibold text-stone-900 mt-0.5">
                      {selectedAttempt.screenExitCount} ({selectedAttempt.totalAwaySeconds}s)
                    </p>
                  </div>
                  <div>
                    <p className="text-stone-500">Device switches</p>
                    <p className="font-semibold text-stone-900 mt-0.5">
                      {selectedAttempt.deviceSwitchCount}
                    </p>
                  </div>
                  <div>
                    <p className="text-stone-500">Camera mode</p>
                    <p className="font-semibold text-stone-900 mt-0.5">
                      {selectedAttempt.cameraMode} ({selectedAttempt.photoCount} photos)
                    </p>
                  </div>
                  <div>
                    <p className="text-stone-500">Late reconnect</p>
                    <p className="font-semibold text-stone-900 mt-0.5">
                      {selectedAttempt.submittedOfflineLate ? 'Yes (check)' : 'No'}
                    </p>
                  </div>
                </div>

                {selectedAttempt.studentExplanation && (
                  <div className="p-3 bg-stone-50 border border-stone-200 rounded text-sm">
                    <p className="text-xs font-semibold text-stone-600">Student note:</p>
                    <p className="text-stone-800 mt-1">{selectedAttempt.studentExplanation}</p>
                  </div>
                )}

                {/* Essay writing log summary */}
                {selectedAttempt.essayWritingLog && selectedAttempt.essayWritingLog.length > 0 && (
                  <div className="text-xs space-y-1.5">
                    <p className="font-semibold text-stone-700">Essay writing log (per minute)</p>
                    <div className="flex flex-wrap gap-1.5">
                      {selectedAttempt.essayWritingLog.slice(-15).map((entry) => (
                        <span
                          key={entry.id}
                          className="px-2 py-1 border border-stone-200 bg-stone-50 rounded tabular-nums"
                        >
                          Min {entry.minuteIndex}: {entry.wordCount}w
                          {entry.pasteAttempts > 0 ? ` (${entry.pasteAttempts} paste blocked)` : ''}
                        </span>
                      ))}
                    </div>
                  </div>
                )}

                {/* Dedicated Collapsible Camera Section (Lazy-loads photos only when teacher opens it) */}
                {(() => {
                  const cameraProblemEvents = (selectedAttempt.proctorEvents || []).filter(
                    (e) => e.type === 'camera_off' || e.type === 'camera_dark'
                  );
                  const screenExitEvents = (selectedAttempt.proctorEvents || []).filter(
                    (e) => e.type === 'screen_exit'
                  );
                  const hasCameraOffFlag = cameraProblemEvents.some((e) => e.type === 'camera_off');
                  const hasNoCameraException = Boolean(
                    selectedAssignment?.cameraExceptionsByStudent?.[selectedAttempt.studentId]
                  );
                  const cachedExceptionReason = loadPrivateCameraExceptionReason(
                    selectedAttempt.assignmentId,
                    selectedAttempt.studentId
                  );
                  const startPhoto =
                    photos?.find((p) => p.reason === 'start' || p.photoIndex === 0) || null;
                  const otherPhotos = (photos || []).filter((p) => p.id !== startPhoto?.id);
                  const cameraModeDisplay =
                    selectedAttempt.cameraMode === 'required'
                      ? 'Required'
                      : selectedAttempt.cameraMode === 'optional'
                        ? selectedAttempt.proctorConsentAt
                          ? 'Optional (camera used)'
                          : 'Optional (no camera)'
                        : 'Off';

                  return (
                    <div className="border border-stone-200 rounded-lg overflow-hidden">
                      <div className="p-3.5 bg-stone-50 flex flex-wrap items-center justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-2">
                          <Camera className="w-4 h-4 text-rose-800 shrink-0" />
                          <span className="text-sm font-semibold text-stone-900">Camera</span>
                          <span className="text-xs px-2 py-0.5 rounded border border-stone-300 bg-white text-stone-700">
                            {cameraModeDisplay} · {selectedAttempt.photoCount}{' '}
                            {selectedAttempt.photoCount === 1 ? 'photo' : 'photos'}
                          </span>
                          {hasCameraOffFlag && (
                            <span className="text-xs font-semibold px-2 py-0.5 rounded border border-rose-300 bg-rose-50 text-rose-900">
                              Camera off - check
                            </span>
                          )}
                          {hasNoCameraException && (
                            <span className="text-xs font-medium px-2 py-0.5 rounded border border-amber-300 bg-amber-50 text-amber-900">
                              No-camera allowed
                            </span>
                          )}
                        </div>
                        <button
                          type="button"
                          onClick={handleToggleCameraSection}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-white hover:bg-stone-100 border border-stone-300 rounded-md text-xs font-semibold text-stone-800 min-h-[34px]"
                        >
                          {cameraSectionOpen ? (
                            <>
                              Hide camera <ChevronUp className="w-3.5 h-3.5" />
                            </>
                          ) : (
                            <>
                              Open camera ({selectedAttempt.photoCount}){' '}
                              <ChevronDown className="w-3.5 h-3.5" />
                            </>
                          )}
                        </button>
                      </div>

                      {cameraSectionOpen && (
                        <div className="p-4 space-y-4 bg-white border-t border-stone-200">
                          {hasNoCameraException && (
                            <div className="p-2.5 rounded border border-amber-200 bg-amber-50/70 text-xs text-amber-950">
                              <span className="font-semibold">Teacher allowed no camera.</span>
                              {cachedExceptionReason && (
                                <span> Private reason: {cachedExceptionReason}</span>
                              )}
                            </div>
                          )}

                          {/* Photos (role-gated + lazy-loaded) */}
                          {!canViewPhotos ? (
                            <div className="p-3 rounded border border-stone-200 bg-stone-50 text-xs text-stone-600">
                              Only the school Owner, Admin, or assigned class teacher can open exam camera photos.
                            </div>
                          ) : selectedAttempt.photoCount === 0 ? (
                            <p className="text-xs text-stone-500">
                              No camera photos were captured for this attempt.
                            </p>
                          ) : loadingPhotos ? (
                            <p className="text-xs text-stone-500">Loading camera photos...</p>
                          ) : photoLoadError ? (
                            <div className="p-3 rounded border border-rose-200 bg-rose-50 text-xs text-rose-800 flex items-center justify-between gap-2">
                              <span>{photoLoadError}</span>
                              <button
                                type="button"
                                onClick={() => void handleLoadPhotos()}
                                className="px-2.5 py-1 bg-white border border-rose-300 rounded font-medium"
                              >
                                Try again
                              </button>
                            </div>
                          ) : photos && photos.length === 0 ? (
                            <p className="text-xs text-stone-500">
                              No photos remain stored for this attempt (photos older than 30 days are deleted).
                            </p>
                          ) : photos ? (
                            <div className="space-y-4">
                              {/* Start Photo Highlight */}
                              {startPhoto && (
                                <div className="space-y-1.5">
                                  <p className="text-xs font-semibold text-stone-700">
                                    Start photo
                                  </p>
                                  <div className="inline-flex flex-col sm:flex-row items-start sm:items-center gap-3 p-2.5 rounded-lg border-2 border-rose-200 bg-rose-50/40 max-w-md">
                                    <img
                                      src={startPhoto.imageDataUrl}
                                      alt="Start check-in photo"
                                      className="w-36 h-28 object-cover rounded border border-stone-200 bg-stone-900 shrink-0"
                                    />
                                    <div className="text-xs space-y-1">
                                      <p className="font-semibold text-stone-900">
                                        {formatPhotoReason(startPhoto.reason)}
                                      </p>
                                      <p className="text-stone-600 tabular-nums">
                                        Time:{' '}
                                        {startPhoto.capturedAt
                                          ? new Date(timestampToMs(startPhoto.capturedAt)).toLocaleString()
                                          : 'At exam start'}
                                      </p>
                                      <p className="text-[11px] text-stone-500">
                                        Teacher review only · Deleted after 30 days
                                      </p>
                                    </div>
                                  </div>
                                </div>
                              )}

                              {/* Other Check-in Photos */}
                              {otherPhotos.length > 0 && (
                                <div className="space-y-1.5">
                                  <p className="text-xs font-semibold text-stone-700">
                                    Exam check-in photos ({otherPhotos.length})
                                  </p>
                                  <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-2.5">
                                    {otherPhotos.map((p) => (
                                      <div
                                        key={p.id}
                                        className="border border-stone-200 rounded-md overflow-hidden bg-stone-50"
                                      >
                                        <img
                                          src={p.imageDataUrl}
                                          alt={`Check-in ${p.photoIndex + 1}`}
                                          className="w-full h-24 object-cover bg-stone-900"
                                        />
                                        <div className="px-2 py-1.5 space-y-0.5">
                                          <p className="text-[11px] font-medium text-stone-800 truncate">
                                            #{p.photoIndex + 1} · {formatPhotoReason(p.reason)}
                                          </p>
                                          <p className="text-[10px] text-stone-500 tabular-nums">
                                            {p.capturedAt
                                              ? formatEventTime(timestampToMs(p.capturedAt))
                                              : 'Recorded'}
                                          </p>
                                        </div>
                                      </div>
                                    ))}
                                  </div>
                                </div>
                              )}
                            </div>
                          ) : null}

                          {/* Camera problems & Screen exits timeline */}
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-3 border-t border-stone-200 text-xs">
                            <div className="p-3 rounded-md bg-stone-50 border border-stone-200 space-y-1.5">
                              <p className="font-semibold text-stone-800">
                                Camera problems ({cameraProblemEvents.length})
                              </p>
                              {cameraProblemEvents.length === 0 ? (
                                <p className="text-stone-500">No camera problems recorded.</p>
                              ) : (
                                <ul className="space-y-1">
                                  {cameraProblemEvents.map((ev) => (
                                    <li key={ev.id} className="text-rose-900 flex items-start gap-1.5">
                                      <span className="tabular-nums font-medium shrink-0">
                                        {formatEventTime(ev.atMs)}
                                      </span>
                                      <span>
                                        ·{' '}
                                        {ev.type === 'camera_off'
                                          ? 'Camera off - check'
                                          : 'Camera image very dark / covered'}
                                        {ev.detail ? ` (${ev.detail})` : ''}
                                      </span>
                                    </li>
                                  ))}
                                </ul>
                              )}
                            </div>

                            <div className="p-3 rounded-md bg-stone-50 border border-stone-200 space-y-1.5">
                              <p className="font-semibold text-stone-800">
                                Screen exits ({selectedAttempt.screenExitCount} ·{' '}
                                {selectedAttempt.totalAwaySeconds}s away)
                              </p>
                              {screenExitEvents.length === 0 ? (
                                <p className="text-stone-500">No screen exits recorded.</p>
                              ) : (
                                <ul className="space-y-1 max-h-32 overflow-y-auto">
                                  {screenExitEvents.map((ev) => (
                                    <li key={ev.id} className="text-stone-700 tabular-nums">
                                      {formatEventTime(ev.atMs)} · Left screen
                                      {typeof ev.awaySeconds === 'number'
                                        ? ` (${ev.awaySeconds}s)`
                                        : ''}
                                    </li>
                                  ))}
                                </ul>
                              )}
                            </div>
                          </div>

                          {/* Owner-only 30-day cleanup control */}
                          {isOwner && onCleanupOldPhotos && (
                            <div className="pt-3 border-t border-stone-200 flex flex-wrap items-center justify-between gap-2 text-xs">
                              <span className="text-stone-500">
                                Photos are for teacher review only and should be removed after 30 days.
                              </span>
                              <button
                                type="button"
                                disabled={cleaningPhotos}
                                onClick={onCleanupOldPhotos}
                                className="inline-flex items-center gap-1.5 px-3 py-1.5 border border-stone-300 hover:bg-stone-50 disabled:opacity-60 rounded text-xs font-medium text-stone-800"
                              >
                                <Trash2 className="w-3.5 h-3.5 text-rose-700" />
                                {cleaningPhotos ? 'Deleting...' : 'Delete photos older than 30 days'}
                              </button>
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })()}

                {/* Editable 3-question Speaking Check */}
                {proctorSummary.flagLevel !== 'clear' && (
                  <div className="space-y-2 pt-3 border-t border-stone-200">
                    <p className="text-xs font-semibold text-stone-700">
                      Optional 2-minute Speaking Check questions (editable)
                    </p>
                    {speakingQuestions.map((q, idx) => (
                      <input
                        key={idx}
                        type="text"
                        value={q}
                        onChange={(e) => {
                          const next = [...speakingQuestions];
                          next[idx] = e.target.value;
                          setSpeakingQuestions(next);
                        }}
                        className="w-full px-3 py-2 border border-stone-300 rounded text-xs"
                      />
                    ))}
                    <textarea
                      rows={2}
                      value={speakingNotes}
                      onChange={(e) => setSpeakingNotes(e.target.value)}
                      placeholder="Speaking check notes (staff only)..."
                      className="w-full p-2.5 border border-stone-300 rounded text-xs"
                    />
                  </div>
                )}

                {/* Private teacher notes & Decision */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-3 border-t border-stone-200">
                  <div>
                    <label className="block text-xs font-medium text-stone-700 mb-1">
                      Final decision
                    </label>
                    <select
                      value={finalDecision}
                      onChange={(e) => setFinalDecision(e.target.value as ExamFinalDecision)}
                      className="w-full px-3 py-2 border border-stone-300 rounded text-sm bg-white"
                    >
                      <option value="pending">Pending (auto-accepted if Clear)</option>
                      <option value="accepted">Accepted</option>
                      <option value="speaking_check_passed">Speaking check passed</option>
                      <option value="retake_required">Retake required</option>
                      <option value="invalidated">Invalidated (not counted)</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-stone-700 mb-1">
                      Decision note for student (optional)
                    </label>
                    <input
                      type="text"
                      value={finalDecisionReason}
                      onChange={(e) => setFinalDecisionReason(e.target.value)}
                      placeholder="e.g. Verified after speaking check"
                      className="w-full px-3 py-2 border border-stone-300 rounded text-sm"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-medium text-stone-700 mb-1">
                    Private teacher notes (never shown to student)
                  </label>
                  <textarea
                    rows={2}
                    value={privateNotes}
                    onChange={(e) => setPrivateNotes(e.target.value)}
                    placeholder="Private notes..."
                    className="w-full p-2.5 border border-stone-300 rounded text-xs"
                  />
                </div>
              </div>
            )}

            {/* Save Draft / Return Actions */}
            <div className="bg-white border border-stone-200 rounded-lg p-5 space-y-3">
              {statusMessage && (
                <div className="p-3 bg-stone-50 border border-stone-300 rounded text-sm text-stone-800 flex items-center gap-2">
                  {statusMessage.includes('returned') || statusMessage.includes('saved') ? (
                    <Check className="w-4 h-4 text-emerald-700 shrink-0" />
                  ) : (
                    <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0" />
                  )}
                  <span>{statusMessage}</span>
                </div>
              )}

              <div className="flex flex-wrap items-center justify-between gap-3">
                <span className="text-xs text-stone-500 flex items-center gap-1.5">
                  <Eye className="w-3.5 h-3.5" />
                  Answer review after return:{' '}
                  {selectedAssignment.showAnswersAfterReturn ? 'On' : 'Off (scores & feedback only)'}
                </span>
                <div className="flex flex-wrap gap-2.5">
                  <button
                    type="button"
                    disabled={saving}
                    onClick={() => void handleSave(false)}
                    className="inline-flex items-center gap-2 px-4 py-2.5 border border-stone-300 hover:bg-stone-50 text-stone-800 rounded-md text-sm font-medium min-h-[44px]"
                  >
                    <Save className="w-4 h-4" />
                    Save draft
                  </button>
                  <button
                    type="button"
                    disabled={saving}
                    onClick={() => void handleSave(true)}
                    className="inline-flex items-center gap-2 px-5 py-2.5 bg-rose-800 hover:bg-rose-900 disabled:opacity-60 text-white rounded-md text-sm font-medium min-h-[44px]"
                  >
                    <Send className="w-4 h-4" />
                    {saving ? 'Saving...' : 'Return to student'}
                  </button>
                </div>
              </div>
            </div>
          </>
        )}
      </div>
      </div>
    </div>
  );
};
