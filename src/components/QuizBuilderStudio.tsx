import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  BarChart3,
  BookOpen,
  Check,
  CheckCircle2,
  ClipboardPaste,
  Copy,
  Download,
  Edit3,
  Eye,
  FileCheck2,
  FileSpreadsheet,
  GripVertical,
  Library,
  Plus,
  Printer,
  RefreshCw,
  Search,
  ShieldCheck,
  Shuffle,
  Sparkles,
  Trash2,
  Upload,
  Wand2,
} from 'lucide-react';
import {
  ClassCohort,
  Level,
  QuestionBankItem,
  QuestionDifficulty,
  QuestionSkill,
  QuestionType,
  Quiz,
  QuizAttempt,
  QuizQuestion,
  SpeakingMode,
  UserProfile,
} from '../types/hq';
import { parseQuizLines } from '../utils/assessment';
import {
  buildVersionBQuiz,
  computeClassMasteryHeatmap,
  computeQuestionAnalysis,
  computeQuizMaxPoints,
  computeStudentMastery,
  exportHeatmapCsv,
  exportQuestionsToCsv,
  flattenQuizQuestions,
  isQuestionOptional,
  normalizeQuestionType,
  parseQuestionCsvOrSheet,
  QUESTION_TYPE_META,
} from '../utils/quizEngine';
import { PrintableQuizSheet } from './PrintableQuizSheet';
import { createBlankQuestion, QuestionEditorForm } from './QuestionEditorForm';
import { StatusChip } from './StatusChip';
import { EmptyState } from './UxPrimitives';

export interface QuizBuilderStudioProps {
  levels: Level[];
  classes: ClassCohort[];
  quizzes: Quiz[];
  students?: UserProfile[];
  questionBank?: QuestionBankItem[];
  questionDrafts?: QuestionBankItem[];
  quizAttempts?: QuizAttempt[];
  onSaveQuiz: (quiz: Omit<Quiz, 'id' | 'createdAt' | 'updatedAt'> & { id?: string; createdAt?: string }) => Promise<void>;
  onDeleteQuiz?: (quizId: string) => Promise<void>;
  onPreviewQuiz?: (quiz: Quiz) => void;
  onSaveBankItem?: (item: QuestionBankItem) => Promise<void>;
  onDeleteBankItem?: (itemId: string) => Promise<void>;
  onSaveDraft?: (draft: QuestionBankItem) => Promise<void>;
  onDeleteDraft?: (draftId: string) => Promise<void>;
  onApproveDraft?: (draft: QuestionBankItem) => Promise<void>;
  onOverrideAttemptScore?: (params: {
    attempt: QuizAttempt;
    newScore: number;
    reason: string;
  }) => Promise<void>;
  defaultTeacherIds?: string[];
  createdByUid?: string;
}

interface QualityFinding {
  questionIndex: number;
  issueType: string;
  severity: 'low' | 'medium' | 'high';
  explanation: string;
  suggestedFix: string;
  patchedPrompt?: string;
  patchedOptions?: string[];
  patchedCorrectLetter?: string;
}

const SAMPLE_QUICK_PASTE = `By the time we arrived at the station, the train ___ . | leaves | was leaving | had already left | has left | C
Which phrase means "to recover from a setback"? | bounce back | break off | look down | pass out | A
Complete the phrasal verb: Don't give ___ on speaking out loud every day! | up
Fill in the blank: If I ___ (know) about the class earlier, I would have joined. | had known/'d known`;

const AI_PICKABLE_TYPES: QuestionType[] = [
  'mcq',
  'multi_select',
  'true_false',
  'fill_blank',
  'dropdown_gaps',
  'matching',
  'ordering',
  'categorise',
  'word_formation',
  'error_correction',
  'short_answer',
  'writing',
  'speaking',
  'reading_set',
];

function downloadCsvFile(filename: string, csvText: string) {
  const blob = new Blob([csvText], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

export const QuizBuilderStudio: React.FC<QuizBuilderStudioProps> = ({
  levels,
  classes,
  quizzes,
  students = [],
  questionBank = [],
  questionDrafts = [],
  quizAttempts = [],
  onSaveQuiz,
  onDeleteQuiz,
  onPreviewQuiz,
  onSaveBankItem,
  onDeleteBankItem,
  onSaveDraft,
  onDeleteDraft,
  onApproveDraft,
  onOverrideAttemptScore,
  defaultTeacherIds = [],
  createdByUid = '',
}) => {
  const [activeTab, setActiveTab] = useState<'builder' | 'bank' | 'ai' | 'analysis'>('builder');
  const [notice, setNotice] = useState<{ tone: 'success' | 'error'; text: string } | null>(null);
  const [printableQuiz, setPrintableQuiz] = useState<Quiz | null>(null);

  // ==========================
  // TAB 1: QUIZ & TEST BUILDER
  // ==========================
  const [editingQuizId, setEditingQuizId] = useState<string | undefined>(undefined);
  const [editingCreatedAt, setEditingCreatedAt] = useState<string | undefined>(undefined);
  const [title, setTitle] = useState('');
  const [levelId, setLevelId] = useState(levels[0]?.id || 'B2');
  const [unitNumber, setUnitNumber] = useState(1);
  const [skill, setSkill] = useState<QuestionSkill>('Mixed');
  const [mode, setMode] = useState<'practice' | 'test'>('practice');
  const [displayMode, setDisplayMode] = useState<'all_on_one' | 'one_per_page'>('one_per_page');
  const [shuffleQuestions, setShuffleQuestions] = useState(false);
  const [shuffleOptions, setShuffleOptions] = useState(false);
  const [timeLimitMode, setTimeLimitMode] = useState<'none' | 'quiz' | 'per_question'>('quiz');
  const [timeLimitMinutes, setTimeLimitMinutes] = useState(15);
  const [perQuestionSeconds, setPerQuestionSeconds] = useState(45);
  const [attemptsAllowed, setAttemptsAllowed] = useState(0); // 0 = unlimited
  const [openAt, setOpenAt] = useState('');
  const [closeAt, setCloseAt] = useState('');
  const [assignedTarget, setAssignedTarget] = useState<'level' | 'class' | 'group' | 'students'>('level');
  const [classId, setClassId] = useState('');
  const [assignedGroupLabel, setAssignedGroupLabel] = useState('');
  const [assignedStudentIds, setAssignedStudentIds] = useState<string[]>([]);
  const [passingScorePct, setPassingScorePct] = useState(60);
  const [showAnswersMode, setShowAnswersMode] = useState<'after_submit' | 'after_close' | 'never'>('after_submit');
  const [autoReleaseAiScores, setAutoReleaseAiScores] = useState(false);
  const [countsTowardGrade, setCountsTowardGrade] = useState(true);
  const [speakingMode, setSpeakingMode] = useState<SpeakingMode>('optional');
  const [speakingModeByClass, setSpeakingModeByClass] = useState<Record<string, SpeakingMode>>({});
  const [instructions, setInstructions] = useState(
    'Read each question carefully. Take your time and answer clearly.'
  );
  const [questions, setQuestions] = useState<QuizQuestion[]>([]);
  const [creationMode, setCreationMode] = useState<'form' | 'quick_paste' | 'csv' | 'bank'>('form');
  const [draftQuestion, setDraftQuestion] = useState<QuizQuestion>(() => createBlankQuestion('mcq', 'B2', 1));
  const [editingQuestionIdx, setEditingQuestionIdx] = useState<number | null>(null);
  const [bankUpdatePrompt, setBankUpdatePrompt] = useState<{
    question: QuizQuestion;
    idx: number;
  } | null>(null);
  const [dragIdx, setDragIdx] = useState<number | null>(null);

  // Quick paste & CSV state
  const [quickPasteText, setQuickPasteText] = useState('');
  const [csvText, setCsvText] = useState('');
  const [savingQuiz, setSavingQuiz] = useState(false);

  // Bank picker filters inside Builder
  const [pickerLevel, setPickerLevel] = useState('');
  const [pickerUnit, setPickerUnit] = useState('');
  const [pickerSkill, setPickerSkill] = useState('');
  const [pickerTag, setPickerTag] = useState('');

  // ==========================
  // TAB 2: QUESTION BANK STATE
  // ==========================
  const [bankLevel, setBankLevel] = useState('');
  const [bankUnit, setBankUnit] = useState('');
  const [bankSkill, setBankSkill] = useState('');
  const [bankSearch, setBankSearch] = useState('');
  const [bankEditorItem, setBankEditorItem] = useState<QuizQuestion | null>(null);
  const [bankCsvImportOpen, setBankCsvImportOpen] = useState(false);
  const [bankCsvText, setBankCsvText] = useState('');

  // ==========================
  // TAB 3: AI ASSISTANT & DRAFTS TRAY
  // ==========================
  const [aiLevel, setAiLevel] = useState('B2');
  const [aiUnit, setAiUnit] = useState(1);
  const [aiSkill, setAiSkill] = useState<QuestionSkill>('Grammar');
  const [aiTypes, setAiTypes] = useState<QuestionType[]>(['mcq', 'fill_blank']);
  const [aiCount, setAiCount] = useState(5);
  const [aiDifficulty, setAiDifficulty] = useState<QuestionDifficulty>('Medium');
  const [aiSourceMode, setAiSourceMode] = useState<'topic' | 'passage' | 'wordlist' | 'grammar'>('topic');
  const [aiSourceText, setAiSourceText] = useState('');
  const [aiBusy, setAiBusy] = useState(false);
  const [reviewedDraftIds, setReviewedDraftIds] = useState<Record<string, boolean>>({});
  const [editingDraftId, setEditingDraftId] = useState<string | null>(null);
  const [editingDraftQuestion, setEditingDraftQuestion] = useState<QuizQuestion | null>(null);

  // Quality Check findings
  const [qcFindings, setQcFindings] = useState<QualityFinding[]>([]);
  const [qcBusy, setQcBusy] = useState(false);
  const [qcTarget, setQcTarget] = useState<'builder' | 'drafts'>('builder');
  const [ignoredQcKeys, setIgnoredQcKeys] = useState<Record<string, boolean>>({});

  // ==========================
  // TAB 4: RESULTS & ANALYSIS
  // ==========================
  const [analysisQuizId, setAnalysisQuizId] = useState<string>(quizzes[0]?.id || '');
  const [analysisStudentId, setAnalysisStudentId] = useState<string>(students[0]?.uid || '');
  const [heatmapLevel, setHeatmapLevel] = useState<string>('B2');
  const [overrideTarget, setOverrideTarget] = useState<{
    attempt: QuizAttempt;
    newScore: string;
    reason: string;
  } | null>(null);

  const filteredClasses = useMemo(
    () => classes.filter((c) => !levelId || c.levelId === levelId),
    [classes, levelId]
  );

  const quickParsed = useMemo(() => parseQuizLines(quickPasteText), [quickPasteText]);
  const csvParsed = useMemo(() => parseQuestionCsvOrSheet(csvText), [csvText]);
  const bankCsvParsed = useMemo(() => parseQuestionCsvOrSheet(bankCsvText), [bankCsvText]);

  const pickerBankMatches = useMemo(() => {
    return questionBank.filter((q) => {
      if (pickerLevel && q.levelId !== pickerLevel) return false;
      if (pickerUnit && String(q.unitNumber) !== pickerUnit) return false;
      if (pickerSkill && q.skill !== pickerSkill) return false;
      if (pickerTag) {
        const needle = pickerTag.toLowerCase();
        const tagMatch = (q.tags || []).some((t) => t.toLowerCase().includes(needle));
        const promptMatch = q.prompt.toLowerCase().includes(needle);
        if (!tagMatch && !promptMatch) return false;
      }
      return true;
    });
  }, [questionBank, pickerLevel, pickerUnit, pickerSkill, pickerTag]);

  const filteredBankItems = useMemo(() => {
    return questionBank.filter((q) => {
      if (bankLevel && q.levelId !== bankLevel) return false;
      if (bankUnit && String(q.unitNumber) !== bankUnit) return false;
      if (bankSkill && q.skill !== bankSkill) return false;
      if (bankSearch.trim()) {
        const s = bankSearch.toLowerCase();
        const hay = `${q.prompt} ${(q.tags || []).join(' ')} ${q.skill} ${q.explanation || ''}`.toLowerCase();
        if (!hay.includes(s)) return false;
      }
      return true;
    });
  }, [questionBank, bankLevel, bankUnit, bankSkill, bankSearch]);

  const allBankTags = useMemo(() => {
    const set = new Set<string>();
    questionBank.forEach((q) => (q.tags || []).forEach((t) => set.add(t)));
    return Array.from(set).sort();
  }, [questionBank]);

  const showNotice = (tone: 'success' | 'error', text: string) => {
    setNotice({ tone, text });
  };

  // Switch Mode helper (auto-adjusts sensible defaults for Practice vs Test)
  const applyModeDefaults = (nextMode: 'practice' | 'test') => {
    setMode(nextMode);
    if (nextMode === 'practice') {
      setAttemptsAllowed(0);
      setShowAnswersMode('after_submit');
      setTimeLimitMode('none');
      setCountsTowardGrade(false);
    } else {
      setAttemptsAllowed(1);
      setShowAnswersMode('after_close');
      setTimeLimitMode('quiz');
      setCountsTowardGrade(true);
    }
  };

  const resetBuilder = () => {
    setEditingQuizId(undefined);
    setEditingCreatedAt(undefined);
    setTitle('');
    setQuestions([]);
    setSpeakingMode('optional');
    setSpeakingModeByClass({});
    setEditingQuestionIdx(null);
    setDraftQuestion(createBlankQuestion('mcq', levelId, unitNumber));
  };

  const loadQuizIntoBuilder = (qz: Quiz) => {
    setEditingQuizId(qz.id);
    setEditingCreatedAt(qz.createdAt);
    setTitle(qz.title);
    setLevelId(qz.levelId);
    setUnitNumber(qz.unitNumber);
    setSkill(qz.skill || 'Mixed');
    setMode(qz.mode || 'practice');
    setDisplayMode(qz.displayMode || 'all_on_one');
    setShuffleQuestions(Boolean(qz.shuffleQuestions));
    setShuffleOptions(Boolean(qz.shuffleOptions));
    const rawTimeMode = qz.timeLimitMode || (qz.timeLimitMinutes ? 'quiz' : 'none');
    setTimeLimitMode(rawTimeMode === 'per_quiz' ? 'quiz' : rawTimeMode);
    setTimeLimitMinutes(qz.timeLimitMinutes || 15);
    setPerQuestionSeconds(qz.perQuestionSeconds || 45);
    setAttemptsAllowed(qz.attemptsAllowed ?? 0);
    setOpenAt(qz.openAt || '');
    setCloseAt(qz.closeAt || '');
    const rawTarget = qz.assignedTarget || (qz.classId ? 'class' : 'level');
    setAssignedTarget(rawTarget === 'all_level' ? 'level' : rawTarget);
    setClassId(qz.classId || '');
    setAssignedGroupLabel(qz.assignedGroupLabel || '');
    setAssignedStudentIds(qz.assignedStudentIds || []);
    setPassingScorePct(qz.passingScorePct ?? 60);
    setShowAnswersMode(qz.showAnswersMode || 'after_submit');
    setAutoReleaseAiScores(Boolean(qz.autoReleaseAiScores));
    setCountsTowardGrade(qz.countsTowardGrade !== false);
    setSpeakingMode(qz.speakingMode || 'optional');
    setSpeakingModeByClass(qz.speakingModeByClass || {});
    setInstructions(qz.instructions || '');
    setQuestions(qz.questions || []);
    setActiveTab('builder');
    showNotice('success', `Loaded "${qz.title}" into the editor.`);
  };

  const buildCurrentQuizObject = (publish: boolean): Omit<Quiz, 'id' | 'createdAt' | 'updatedAt'> & { id?: string; createdAt?: string } => {
    const selectedClass = classes.find((c) => c.id === classId);
    const maxScore = computeQuizMaxPoints(questions);
    return {
      ...(editingQuizId ? { id: editingQuizId } : {}),
      ...(editingCreatedAt ? { createdAt: editingCreatedAt } : {}),
      levelId,
      classId: assignedTarget === 'class' ? classId : '',
      unitNumber,
      skill,
      mode,
      title: title.trim() || `Untitled ${levelId} Unit ${unitNumber} ${mode === 'test' ? 'Test' : 'Practice'}`,
      instructions: instructions.trim(),
      questions,
      maxScore: Math.max(1, maxScore),
      timeLimitMode,
      timeLimitMinutes: timeLimitMode === 'quiz' ? timeLimitMinutes : 0,
      perQuestionSeconds: timeLimitMode === 'per_question' ? perQuestionSeconds : 0,
      shuffleQuestions,
      shuffleOptions,
      displayMode,
      attemptsAllowed,
      openAt: openAt || '',
      closeAt: closeAt || '',
      assignedTarget,
      assignedGroupLabel: assignedTarget === 'group' ? assignedGroupLabel.trim() : '',
      assignedStudentIds: assignedTarget === 'students' ? assignedStudentIds : [],
      passingScorePct,
      showAnswersMode,
      autoReleaseAiScores,
      countsTowardGrade,
      speakingMode,
      ...(Object.keys(speakingModeByClass).length > 0 ? { speakingModeByClass } : {}),
      resultsReleased: mode === 'practice' ? true : false,
      status: publish ? 'Approved' : 'Draft',
      authorName: 'Teacher Hein',
      teacherIds: selectedClass?.teacherIds || defaultTeacherIds,
      published: publish,
      createdBy: createdByUid,
    };
  };

  const handleSaveOrPublishQuiz = async (publish: boolean) => {
    if (!title.trim() || questions.length === 0) {
      showNotice('error', 'Please enter a title and add at least 1 question.');
      return;
    }
    setSavingQuiz(true);
    try {
      const payload = buildCurrentQuizObject(publish);
      await onSaveQuiz(payload);
      showNotice(
        'success',
        publish
          ? `Published "${payload.title}" (${questions.length} items · ${payload.maxScore} pts).`
          : `Saved "${payload.title}" as a private draft.`
      );
      if (publish) {
        resetBuilder();
      }
    } catch (err) {
      showNotice('error', err instanceof Error ? err.message : 'Failed to save quiz.');
    } finally {
      setSavingQuiz(false);
    }
  };

  const handleSaveDraftQuestionIntoQuiz = () => {
    if (!draftQuestion.prompt.trim()) return;
    if (editingQuestionIdx !== null) {
      // If linked to Question Bank, ask: Update everywhere or only this quiz?
      if (draftQuestion.bankQuestionId && onSaveBankItem) {
        setBankUpdatePrompt({ question: draftQuestion, idx: editingQuestionIdx });
        return;
      }
      setQuestions((prev) => prev.map((q, i) => (i === editingQuestionIdx ? draftQuestion : q)));
      setEditingQuestionIdx(null);
      setDraftQuestion(createBlankQuestion('mcq', levelId, unitNumber));
    } else {
      setQuestions((prev) => [...prev, { ...draftQuestion, authorName: 'Teacher Hein', status: 'Approved' }]);
      setDraftQuestion(createBlankQuestion(draftQuestion.type, levelId, unitNumber));
    }
  };

  const resolveBankUpdatePrompt = async (updateEverywhere: boolean) => {
    if (!bankUpdatePrompt) return;
    const { question: edited, idx } = bankUpdatePrompt;
    setQuestions((prev) => prev.map((q, i) => (i === idx ? edited : q)));
    if (updateEverywhere && edited.bankQuestionId && onSaveBankItem) {
      const existing = questionBank.find((b) => b.id === edited.bankQuestionId);
      const bankPayload: QuestionBankItem = {
        ...edited,
        id: edited.bankQuestionId,
        levelId: edited.levelId || existing?.levelId || levelId,
        unitNumber: edited.unitNumber || existing?.unitNumber || unitNumber,
        skill: edited.skill || existing?.skill || 'Grammar',
        difficulty: edited.difficulty || existing?.difficulty || 'Medium',
        tags: edited.tags || existing?.tags || [],
        authorName: 'Teacher Hein',
        status: 'Approved',
        createdAt: existing?.createdAt || new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      };
      await onSaveBankItem(bankPayload);
      showNotice('success', 'Updated question in both the Question Bank and this quiz.');
    } else {
      // Unlink from bank if only editing this quiz copy
      setQuestions((prev) =>
        prev.map((q, i) => (i === idx ? { ...edited, bankQuestionId: undefined } : q))
      );
      showNotice('success', 'Updated only in this quiz (Question Bank kept unchanged).');
    }
    setBankUpdatePrompt(null);
    setEditingQuestionIdx(null);
    setDraftQuestion(createBlankQuestion('mcq', levelId, unitNumber));
  };

  const moveQuestion = (idx: number, dir: -1 | 1) => {
    const nextIdx = idx + dir;
    if (nextIdx < 0 || nextIdx >= questions.length) return;
    setQuestions((prev) => {
      const copy = [...prev];
      const [item] = copy.splice(idx, 1);
      copy.splice(nextIdx, 0, item);
      return copy;
    });
  };

  const handleDropQuestion = (targetIdx: number) => {
    if (dragIdx === null || dragIdx === targetIdx) {
      setDragIdx(null);
      return;
    }
    setQuestions((prev) => {
      const copy = [...prev];
      const [moved] = copy.splice(dragIdx, 1);
      copy.splice(targetIdx, 0, moved);
      return copy;
    });
    setDragIdx(null);
  };

  const handleRandom10FromBank = () => {
    if (pickerBankMatches.length === 0) {
      showNotice('error', 'No approved Question Bank items match the current filters.');
      return;
    }
    const pool = [...pickerBankMatches].sort(() => Math.random() - 0.5);
    const chosen = pool.slice(0, Math.min(10, pool.length)).map((item) => ({
      ...item,
      id: `q_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      bankQuestionId: item.id,
    }));
    setQuestions((prev) => [...prev, ...chosen]);
    showNotice('success', `Added ${chosen.length} random question(s) from the Question Bank.`);
  };

  const handleDuplicateQuiz = async (qz: Quiz) => {
    const { id: _id, createdAt: _c, updatedAt: _u, ...rest } = qz;
    await onSaveQuiz({
      ...rest,
      title: `${qz.title} (Copy)`,
      published: false,
      status: 'Draft',
    });
    showNotice('success', `Duplicated "${qz.title}" as a draft copy.`);
  };

  const handleMakeVersionB = async (qz: Quiz) => {
    const versionB = buildVersionBQuiz(qz);
    await onSaveQuiz({
      ...versionB,
      published: false,
      status: 'Draft',
    });
    showNotice('success', `Created "${versionB.title}" with re-ordered questions and shuffled options.`);
  };

  const handleToggleReleaseResults = async (qz: Quiz) => {
    await onSaveQuiz({
      ...qz,
      resultsReleased: !qz.resultsReleased,
      showAnswersMode: !qz.resultsReleased ? 'after_submit' : 'after_close',
    });
    showNotice(
      'success',
      !qz.resultsReleased
        ? `Released test results for "${qz.title}". Students can now view their scores.`
        : `Hid test results for "${qz.title}" until you release them again.`
    );
  };

  // ==========================
  // AI ASSISTANT & QUALITY CHECK
  // ==========================
  const callAiDraftEndpoint = async (payload: Record<string, unknown>) => {
    const resp = await fetch('/api/gemini/draft-questions', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    const data = await resp.json();
    if (!resp.ok) {
      throw new Error(
        data.error || 'AI is not available right now — you can still create questions by hand'
      );
    }
    if (data.aiUnavailableNotice) {
      showNotice('error', data.aiUnavailableNotice);
    }
    return (data.drafts || data.questions || []) as QuizQuestion[];
  };

  const handleGenerateAiDrafts = async (overrideAction?: string) => {
    if (!onSaveDraft) {
      showNotice('error', 'Drafts tray storage is not connected.');
      return;
    }
    setAiBusy(true);
    try {
      const generated = await callAiDraftEndpoint({
        action: overrideAction || 'generate',
        levelId: aiLevel,
        unitNumber: aiUnit,
        skill: aiSkill,
        questionTypes: aiTypes.length > 0 ? aiTypes : ['mcq'],
        count: overrideAction === 'passage_to_8' ? 8 : aiCount,
        difficulty: aiDifficulty,
        sourceMode: overrideAction === 'passage_to_8' ? 'passage' : aiSourceMode,
        sourceText: aiSourceText.trim() || `${aiLevel} Unit ${aiUnit} ${aiSkill}`,
      });
      const now = new Date().toISOString();
      for (const q of generated) {
        const draftItem: QuestionBankItem = {
          ...q,
          id: q.id || `draft_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
          levelId: q.levelId || aiLevel,
          unitNumber: q.unitNumber || aiUnit,
          skill: (q.skill as QuestionSkill) || aiSkill,
          difficulty: (q.difficulty as QuestionDifficulty) || aiDifficulty,
          tags: q.tags || [`unit-${aiUnit}`, aiSkill.toLowerCase()],
          authorName: 'Teacher Hein',
          status: 'Draft',
          aiAssisted: true,
          aiDraftNote: 'AI-assisted draft (private staff history — awaits Teacher Hein approval)',
          createdAt: now,
          updatedAt: now,
        };
        await onSaveDraft(draftItem);
      }
      showNotice(
        'success',
        `Added ${generated.length} draft question(s) to the Drafts Tray. Review and approve before students can ever see them.`
      );
    } catch (err) {
      showNotice('error', err instanceof Error ? err.message : 'Could not draft questions right now.');
    } finally {
      setAiBusy(false);
    }
  };

  const handleInlineAiHelper = async (
    action: 'distractors' | 'explanation' | 'more_like_this',
    q: QuizQuestion
  ) => {
    setAiBusy(true);
    try {
      const results = await callAiDraftEndpoint({
        action,
        levelId: q.levelId || levelId,
        unitNumber: q.unitNumber || unitNumber,
        skill: q.skill || 'Grammar',
        existingQuestion: q,
        count: action === 'more_like_this' ? 5 : 1,
      });
      if (!results || results.length === 0) return;

      if (action === 'distractors') {
        setDraftQuestion((prev) => ({
          ...prev,
          options: results[0].options && results[0].options.length >= 2 ? results[0].options : prev.options,
          correctLetter: results[0].correctLetter || prev.correctLetter,
        }));
        showNotice('success', 'Suggested 3 plausible distractors. Review them before saving.');
      } else if (action === 'explanation') {
        setDraftQuestion((prev) => ({
          ...prev,
          explanation: results[0].explanation || prev.explanation,
        }));
        showNotice('success', 'Drafted a plain-English explanation. Edit if needed.');
      } else if (action === 'more_like_this' && onSaveDraft) {
        const now = new Date().toISOString();
        for (const item of results) {
          await onSaveDraft({
            ...item,
            id: `draft_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
            levelId: q.levelId || levelId,
            unitNumber: q.unitNumber || unitNumber,
            skill: q.skill || 'Grammar',
            difficulty: q.difficulty || 'Medium',
            tags: q.tags || [],
            authorName: 'Teacher Hein',
            status: 'Draft',
            aiAssisted: true,
            aiDraftNote: 'AI-assisted draft (Make 5 more like this)',
            createdAt: now,
            updatedAt: now,
          });
        }
        showNotice('success', `Sent ${results.length} similar drafts to the Drafts Tray for your review.`);
      }
    } catch (err) {
      showNotice('error', err instanceof Error ? err.message : 'AI helper unavailable right now.');
    } finally {
      setAiBusy(false);
    }
  };

  const handleDraftTransform = async (
    draft: QuestionBankItem,
    action: 'regenerate' | 'easier' | 'harder' | 'distractors' | 'explanation'
  ) => {
    if (!onSaveDraft) return;
    setAiBusy(true);
    try {
      const results = await callAiDraftEndpoint({
        action,
        levelId: draft.levelId,
        unitNumber: draft.unitNumber,
        skill: draft.skill,
        existingQuestion: draft,
        count: 1,
      });
      if (results && results[0]) {
        const updated: QuestionBankItem = {
          ...draft,
          ...results[0],
          id: draft.id,
          levelId: draft.levelId,
          unitNumber: draft.unitNumber,
          authorName: 'Teacher Hein',
          status: 'Draft',
          aiAssisted: true,
          aiDraftNote: `AI-assisted draft (${action})`,
          updatedAt: new Date().toISOString(),
        };
        await onSaveDraft(updated);
        setReviewedDraftIds((prev) => ({ ...prev, [draft.id]: true }));
        showNotice('success', `Updated draft (${action}).`);
      }
    } catch (err) {
      showNotice('error', err instanceof Error ? err.message : 'Could not update draft.');
    } finally {
      setAiBusy(false);
    }
  };

  const handleRunQualityCheck = async (target: 'builder' | 'drafts') => {
    const list = target === 'builder' ? questions : questionDrafts;
    if (list.length === 0) {
      showNotice('error', `Add at least 1 question in ${target === 'builder' ? 'the Quiz Builder' : 'the Drafts Tray'} first.`);
      return;
    }
    setQcBusy(true);
    setQcTarget(target);
    setIgnoredQcKeys({});
    try {
      const resp = await fetch('/api/gemini/quality-check', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ levelId, questions: list }),
      });
      const data = await resp.json();
      if (!resp.ok) {
        throw new Error(
          data.error || 'AI is not available right now — you can still create questions by hand'
        );
      }
      setQcFindings(data.findings || []);
      if (data.aiUnavailableNotice) {
        showNotice('error', data.aiUnavailableNotice);
      } else {
        showNotice(
          'success',
          (data.findings || []).length === 0
            ? 'Quality Check passed with zero issues found!'
            : `Quality Check found ${data.findings.length} suggestion(s) to review.`
        );
      }
    } catch (err) {
      showNotice(
        'error',
        err instanceof Error && err.message
          ? err.message
          : 'AI is not available right now — you can still review questions by hand.'
      );
    } finally {
      setQcBusy(false);
    }
  };

  const handleAcceptQcFinding = async (finding: QualityFinding, key: string) => {
    if (qcTarget === 'builder') {
      setQuestions((prev) =>
        prev.map((q, idx) => {
          if (idx !== finding.questionIndex) return q;
          return {
            ...q,
            prompt: finding.patchedPrompt || q.prompt,
            options: finding.patchedOptions && finding.patchedOptions.length >= 2 ? finding.patchedOptions : q.options,
            correctLetter:
              (finding.patchedCorrectLetter as QuizQuestion['correctLetter']) || q.correctLetter,
          };
        })
      );
    } else if (onSaveDraft) {
      const targetDraft = questionDrafts[finding.questionIndex];
      if (targetDraft) {
        await onSaveDraft({
          ...targetDraft,
          prompt: finding.patchedPrompt || targetDraft.prompt,
          options:
            finding.patchedOptions && finding.patchedOptions.length >= 2
              ? finding.patchedOptions
              : targetDraft.options,
          correctLetter:
            (finding.patchedCorrectLetter as QuizQuestion['correctLetter']) ||
            targetDraft.correctLetter,
          updatedAt: new Date().toISOString(),
        });
      }
    }
    setIgnoredQcKeys((prev) => ({ ...prev, [key]: true }));
    showNotice('success', 'Applied Quality Check suggestion.');
  };

  const reviewedCount = questionDrafts.filter((d) => reviewedDraftIds[d.id]).length;
  const allDraftsReviewed = questionDrafts.length > 0 && reviewedCount === questionDrafts.length;

  const handleApproveAllReviewed = async () => {
    if (!onApproveDraft || !allDraftsReviewed) return;
    for (const d of questionDrafts) {
      await onApproveDraft(d);
    }
    setReviewedDraftIds({});
    showNotice('success', `Approved ${questionDrafts.length} reviewed question(s) into Teacher Hein's Question Bank.`);
  };

  // ==========================
  // TAB 4 COMPUTATIONS
  // ==========================
  const selectedAnalysisQuiz = useMemo(
    () => quizzes.find((q) => q.id === analysisQuizId) || quizzes[0] || null,
    [quizzes, analysisQuizId]
  );

  const quizSpecificAttempts = useMemo(
    () =>
      selectedAnalysisQuiz
        ? quizAttempts.filter((a) => a.quizId === selectedAnalysisQuiz.id)
        : [],
    [quizAttempts, selectedAnalysisQuiz]
  );

  const quizStats = useMemo(() => {
    if (quizSpecificAttempts.length === 0) {
      return { avgPct: 0, highestPct: 0, lowestPct: 0, avgSec: 0 };
    }
    const pcts = quizSpecificAttempts.map((a) => a.scorePct);
    const avgPct = Math.round(pcts.reduce((s, p) => s + p, 0) / pcts.length);
    const avgSec = Math.round(
      quizSpecificAttempts.reduce((s, a) => s + (a.timeTakenSeconds || 0), 0) /
        quizSpecificAttempts.length
    );
    return {
      avgPct,
      highestPct: Math.max(...pcts),
      lowestPct: Math.min(...pcts),
      avgSec,
    };
  }, [quizSpecificAttempts]);

  const questionAnalysisRows = useMemo(
    () =>
      selectedAnalysisQuiz
        ? computeQuestionAnalysis(selectedAnalysisQuiz, quizSpecificAttempts)
        : [],
    [selectedAnalysisQuiz, quizSpecificAttempts]
  );

  const selectedStudentMastery = useMemo(() => {
    const uid = analysisStudentId || students[0]?.uid;
    if (!uid) return { bySkill: [], byTag: [], weakTags: [] };
    return computeStudentMastery(uid, quizzes, quizAttempts);
  }, [analysisStudentId, students, quizzes, quizAttempts]);

  const heatmapData = useMemo(
    () => computeClassMasteryHeatmap(heatmapLevel, quizzes, quizAttempts),
    [heatmapLevel, quizzes, quizAttempts]
  );

  const handleAssignTagPractice = async (tag: string) => {
    const student = students.find((s) => s.uid === (analysisStudentId || students[0]?.uid));
    const matchingBank = questionBank.filter(
      (b) =>
        (b.tags || []).some((t) => t.toLowerCase() === tag.toLowerCase()) ||
        b.skill.toLowerCase() === tag.toLowerCase()
    );
    const picked = (matchingBank.length > 0 ? matchingBank : questionBank).slice(0, 6).map((b) => ({
      ...b,
      id: `q_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      bankQuestionId: b.id,
    }));
    if (picked.length === 0) {
      showNotice('error', 'Add approved questions to the Question Bank first to auto-assign practice.');
      return;
    }
    const maxPts = computeQuizMaxPoints(picked);
    await onSaveQuiz({
      levelId: picked[0].levelId || 'B2',
      classId: '',
      unitNumber: picked[0].unitNumber || 1,
      skill: picked[0].skill || 'Mixed',
      mode: 'practice',
      title: `Targeted Practice: ${tag}${student ? ` (${student.displayName})` : ''}`,
      instructions: `Extra practice on "${tag}". Unlimited tries with instant feedback — say answers out loud as you go!`,
      questions: picked,
      maxScore: Math.max(1, maxPts),
      timeLimitMode: 'none',
      timeLimitMinutes: 0,
      attemptsAllowed: 0,
      assignedTarget: student ? 'students' : 'level',
      assignedStudentIds: student ? [student.uid] : [],
      passingScorePct: 70,
      showAnswersMode: 'after_submit',
      autoReleaseAiScores: false,
      countsTowardGrade: false,
      resultsReleased: true,
      authorName: 'Teacher Hein',
      status: 'Approved',
      teacherIds: defaultTeacherIds,
      published: true,
      createdBy: createdByUid,
    });
    showNotice(
      'success',
      `Created & assigned targeted Practice quiz on "${tag}" (${picked.length} questions)${student ? ` for ${student.displayName}` : ''}.`
    );
  };

  return (
    <div className="space-y-5">
      {/* Studio Header & 4-Tab Bar */}
      <div className="hq-card p-4 sm:p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <p className="text-xs font-medium text-[#8A1F31] dark:text-[#E0596F]">
              Heinfinity English · Quiz &amp; Test Studio
            </p>
            <h3 className="font-heading text-lg sm:text-xl font-bold text-[#1F1A1C] dark:text-[#F4EDEF]">
              Quizzes, Tests, Question Bank &amp; Mastery Analysis
            </h3>
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            {(
              [
                { id: 'builder', label: 'Quiz Builder', icon: FileCheck2, badge: quizzes.length },
                { id: 'bank', label: 'Question Bank', icon: Library, badge: questionBank.length },
                { id: 'ai', label: 'AI Drafts Tray', icon: Sparkles, badge: questionDrafts.length },
                { id: 'analysis', label: 'Results & Mastery', icon: BarChart3, badge: quizAttempts.length },
              ] as const
            ).map((tab) => {
              const Icon = tab.icon;
              const active = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setActiveTab(tab.id)}
                  className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-medium border transition-colors cursor-pointer ${
                    active
                      ? 'bg-[#8A1F31] text-white border-[#8A1F31]'
                      : 'bg-white dark:bg-[#1F1A1D] text-[#1F1A1C] dark:text-[#F4EDEF] border-[#EFE5E3] dark:border-[#2E272B] hover:border-[#8A1F31]/40'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5" />
                  <span>{tab.label}</span>
                  <span
                    className={`px-1.5 py-0.5 rounded-md text-[10px] font-semibold ${
                      active ? 'bg-white/20 text-white' : 'bg-[#FAF5F4] dark:bg-white/10 text-[#6E6468] dark:text-[#CFC3C7]'
                    }`}
                  >
                    {tab.badge}
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        {notice && (
          <div
            className={`rounded-xl border px-4 py-2.5 text-xs font-medium flex items-center justify-between gap-2 ${
              notice.tone === 'success'
                ? 'border-[#2E8B57]/35 bg-[#E8F5EE] text-[#1F6A41] dark:bg-[#2E8B57]/15 dark:text-[#86E2B0]'
                : 'border-[#C4342D]/35 bg-[#FCEBEA] text-[#9E1F19] dark:bg-[#C4342D]/15 dark:text-[#FF948E]'
            }`}
          >
            <span className="flex items-center gap-2">
              {notice.tone === 'success' ? (
                <CheckCircle2 className="w-4 h-4 shrink-0" />
              ) : (
                <AlertTriangle className="w-4 h-4 shrink-0" />
              )}
              {notice.text}
            </span>
            <button
              type="button"
              onClick={() => setNotice(null)}
              className="text-xs underline cursor-pointer shrink-0"
            >
              Dismiss
            </button>
          </div>
        )}
      </div>

      {/* ================================================= */}
      {/* TAB 1: QUIZ & TEST BUILDER                        */}
      {/* ================================================= */}
      {activeTab === 'builder' && (
        <div className="space-y-6">
          {/* Quiz Settings Card */}
          <div className="hq-card p-5 sm:p-6 space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h4 className="font-heading font-semibold text-base text-[#1F1A1C] dark:text-[#F4EDEF]">
                  {editingQuizId ? 'Editing Quiz / Test' : 'Create a New Quiz or Test'}
                </h4>
                <p className="text-xs text-[#6E6468] dark:text-[#A89CA0]">
                  Choose Practice (instant help &amp; retries) or Test (timed, limited attempts, teacher-released results).
                </p>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => applyModeDefaults('practice')}
                  className={`px-3.5 py-1.5 rounded-xl text-xs font-semibold border cursor-pointer ${
                    mode === 'practice'
                      ? 'bg-[#2E8B57] text-white border-[#2E8B57]'
                      : 'bg-white dark:bg-[#1F1A1D] border-[#EFE5E3] dark:border-[#2E272B]'
                  }`}
                >
                  Practice mode
                </button>
                <button
                  type="button"
                  onClick={() => applyModeDefaults('test')}
                  className={`px-3.5 py-1.5 rounded-xl text-xs font-semibold border cursor-pointer ${
                    mode === 'test'
                      ? 'bg-[#8A1F31] text-white border-[#8A1F31]'
                      : 'bg-white dark:bg-[#1F1A1D] border-[#EFE5E3] dark:border-[#2E272B]'
                  }`}
                >
                  Test mode
                </button>
                {editingQuizId && (
                  <button type="button" onClick={resetBuilder} className="hq-btn-secondary text-xs">
                    Start fresh
                  </button>
                )}
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
              <div className="sm:col-span-2">
                <label className="block text-xs font-medium text-[#6E6468] mb-1">Title</label>
                <input
                  type="text"
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="e.g. B2 Unit 1 Progress Test — Tenses & Character"
                  className="hq-input text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-[#6E6468] mb-1">Level</label>
                <select
                  value={levelId}
                  onChange={(e) => {
                    setLevelId(e.target.value);
                    setClassId('');
                  }}
                  className="hq-input text-xs"
                >
                  {levels.map((l) => (
                    <option key={l.id} value={l.id}>
                      {l.code} — {l.name}
                    </option>
                  ))}
                </select>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block text-xs font-medium text-[#6E6468] mb-1">Unit #</label>
                  <input
                    type="number"
                    min={1}
                    max={50}
                    value={unitNumber}
                    onChange={(e) => setUnitNumber(Number(e.target.value) || 1)}
                    className="hq-input text-xs"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-[#6E6468] mb-1">Skill</label>
                  <select
                    value={skill}
                    onChange={(e) => setSkill(e.target.value as QuestionSkill)}
                    className="hq-input text-xs"
                  >
                    {(['Mixed', 'Grammar', 'Vocabulary', 'Reading', 'Listening', 'Writing', 'Speaking', 'Pronunciation'] as QuestionSkill[]).map(
                      (s) => (
                        <option key={s} value={s}>
                          {s}
                        </option>
                      )
                    )}
                  </select>
                </div>
              </div>
            </div>

            {/* Settings Row 2: Timer, Display, Attempts, Passing Score, Show Answers */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
              <div>
                <label className="block text-xs font-medium text-[#6E6468] mb-1">Timer</label>
                <select
                  value={timeLimitMode}
                  onChange={(e) => setTimeLimitMode(e.target.value as 'none' | 'quiz' | 'per_question')}
                  className="hq-input text-xs"
                >
                  <option value="none">No timer</option>
                  <option value="quiz">Whole quiz (mins)</option>
                  <option value="per_question">Per question (secs)</option>
                </select>
              </div>
              {timeLimitMode === 'quiz' && (
                <div>
                  <label className="block text-xs font-medium text-[#6E6468] mb-1">Minutes</label>
                  <input
                    type="number"
                    min={1}
                    max={180}
                    value={timeLimitMinutes}
                    onChange={(e) => setTimeLimitMinutes(Number(e.target.value) || 10)}
                    className="hq-input text-xs"
                  />
                </div>
              )}
              {timeLimitMode === 'per_question' && (
                <div>
                  <label className="block text-xs font-medium text-[#6E6468] mb-1">Seconds / Q</label>
                  <input
                    type="number"
                    min={10}
                    max={600}
                    value={perQuestionSeconds}
                    onChange={(e) => setPerQuestionSeconds(Number(e.target.value) || 45)}
                    className="hq-input text-xs"
                  />
                </div>
              )}
              <div>
                <label className="block text-xs font-medium text-[#6E6468] mb-1">Layout</label>
                <select
                  value={displayMode}
                  onChange={(e) => setDisplayMode(e.target.value as 'all_on_one' | 'one_per_page')}
                  className="hq-input text-xs"
                >
                  <option value="one_per_page">1 question per page</option>
                  <option value="all_on_one">All on one page</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-[#6E6468] mb-1">
                  Attempts (0 = unlimited)
                </label>
                <input
                  type="number"
                  min={0}
                  max={20}
                  value={attemptsAllowed}
                  onChange={(e) => setAttemptsAllowed(Math.max(0, Number(e.target.value) || 0))}
                  className="hq-input text-xs"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-[#6E6468] mb-1">Show answers</label>
                <select
                  value={showAnswersMode}
                  onChange={(e) =>
                    setShowAnswersMode(e.target.value as 'after_submit' | 'after_close' | 'never')
                  }
                  className="hq-input text-xs"
                >
                  <option value="after_submit">Right after submit</option>
                  <option value="after_close">After close / teacher release</option>
                  <option value="never">Never show answers</option>
                </select>
              </div>
            </div>

            {/* Settings Row 3: Dates, Assignment, Passing Score */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
              <div>
                <label className="block text-xs font-medium text-[#6E6468] mb-1">Assign to</label>
                <select
                  value={assignedTarget}
                  onChange={(e) =>
                    setAssignedTarget(e.target.value as 'level' | 'class' | 'group' | 'students')
                  }
                  className="hq-input text-xs"
                >
                  <option value="level">All {levelId} classes</option>
                  <option value="class">One specific class</option>
                  <option value="group">Named group</option>
                  <option value="students">Selected students</option>
                </select>
              </div>
              {assignedTarget === 'class' && (
                <div>
                  <label className="block text-xs font-medium text-[#6E6468] mb-1">Class</label>
                  <select
                    value={classId}
                    onChange={(e) => setClassId(e.target.value)}
                    className="hq-input text-xs"
                  >
                    <option value="">Choose class…</option>
                    {filteredClasses.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                  </select>
                </div>
              )}
              {assignedTarget === 'group' && (
                <div>
                  <label className="block text-xs font-medium text-[#6E6468] mb-1">Group label</label>
                  <input
                    type="text"
                    value={assignedGroupLabel}
                    onChange={(e) => setAssignedGroupLabel(e.target.value)}
                    placeholder="e.g. Speaking Club A"
                    className="hq-input text-xs"
                  />
                </div>
              )}
              {assignedTarget === 'students' && (
                <div className="sm:col-span-2">
                  <label className="block text-xs font-medium text-[#6E6468] mb-1">
                    Pick students ({assignedStudentIds.length} selected)
                  </label>
                  <div className="flex flex-wrap gap-1.5 max-h-20 overflow-y-auto p-1.5 rounded-xl border border-[#EFE5E3] dark:border-[#2E272B]">
                    {students.map((st) => {
                      const picked = assignedStudentIds.includes(st.uid);
                      return (
                        <button
                          key={st.uid}
                          type="button"
                          onClick={() =>
                            setAssignedStudentIds((prev) =>
                              picked ? prev.filter((id) => id !== st.uid) : [...prev, st.uid]
                            )
                          }
                          className={`px-2 py-0.5 rounded-lg text-[11px] border cursor-pointer ${
                            picked
                              ? 'bg-[#8A1F31] text-white border-[#8A1F31]'
                              : 'bg-white dark:bg-[#1F1A1D] border-[#EFE5E3]'
                          }`}
                        >
                          {st.displayName}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}
              <div>
                <label className="block text-xs font-medium text-[#6E6468] mb-1">Open date (optional)</label>
                <input
                  type="date"
                  value={openAt}
                  onChange={(e) => setOpenAt(e.target.value)}
                  className="hq-input text-xs"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-[#6E6468] mb-1">Close date (optional)</label>
                <input
                  type="date"
                  value={closeAt}
                  onChange={(e) => setCloseAt(e.target.value)}
                  className="hq-input text-xs"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-[#6E6468] mb-1">Passing score (%)</label>
                <input
                  type="number"
                  min={0}
                  max={100}
                  value={passingScorePct}
                  onChange={(e) => setPassingScorePct(Math.max(0, Math.min(100, Number(e.target.value) || 60)))}
                  className="hq-input text-xs"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-[#6E6468] mb-1">
                  Speaking questions
                </label>
                <select
                  value={speakingMode}
                  onChange={(e) => setSpeakingMode(e.target.value as SpeakingMode)}
                  className="hq-input text-xs"
                >
                  <option value="optional">Optional (default)</option>
                  <option value="required">Required</option>
                  <option value="hidden">Hidden</option>
                </select>
              </div>
            </div>

            {/* Toggles Row */}
            <div className="flex flex-wrap items-center gap-x-5 gap-y-2 text-xs text-[#6E6468] dark:text-[#CFC3C7] pt-1">
              <label className="inline-flex items-center gap-1.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={shuffleQuestions}
                  onChange={(e) => setShuffleQuestions(e.target.checked)}
                />
                Shuffle question order
              </label>
              <label className="inline-flex items-center gap-1.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={shuffleOptions}
                  onChange={(e) => setShuffleOptions(e.target.checked)}
                />
                Shuffle MCQ options
              </label>
              <label className="inline-flex items-center gap-1.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={countsTowardGrade}
                  onChange={(e) => setCountsTowardGrade(e.target.checked)}
                />
                Counts toward Continuous Work grade
              </label>
              <label className="inline-flex items-center gap-1.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={autoReleaseAiScores}
                  onChange={(e) => setAutoReleaseAiScores(e.target.checked)}
                />
                Auto-release AI scores for open answers (default OFF — teacher approval first)
              </label>
            </div>

            <div>
              <label className="block text-xs font-medium text-[#6E6468] mb-1">Student instructions</label>
              <input
                type="text"
                value={instructions}
                onChange={(e) => setInstructions(e.target.value)}
                className="hq-input text-xs"
              />
            </div>
          </div>

          {/* 4 Ways to Add Questions */}
          <div className="hq-card p-5 sm:p-6 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h4 className="font-heading font-semibold text-base">
                Add Questions ({questions.length} in this quiz · {computeQuizMaxPoints(questions)} pts)
              </h4>
              <div className="flex flex-wrap gap-1.5">
                {(
                  [
                    { id: 'form', label: 'Form editor', icon: Edit3 },
                    { id: 'quick_paste', label: 'Quick paste', icon: ClipboardPaste },
                    { id: 'csv', label: 'CSV / Sheet paste', icon: FileSpreadsheet },
                    { id: 'bank', label: 'Pick from Bank', icon: Library },
                  ] as const
                ).map((m) => {
                  const Icon = m.icon;
                  return (
                    <button
                      key={m.id}
                      type="button"
                      onClick={() => setCreationMode(m.id)}
                      className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-medium border cursor-pointer ${
                        creationMode === m.id
                          ? 'bg-[#8A1F31] text-white border-[#8A1F31]'
                          : 'bg-white dark:bg-[#1F1A1D] border-[#EFE5E3] dark:border-[#2E272B]'
                      }`}
                    >
                      <Icon className="w-3.5 h-3.5" />
                      {m.label}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Mode 1: Form Editor (All 16 Types) */}
            {creationMode === 'form' && (
              <div className="rounded-2xl border border-[#EFE5E3] dark:border-[#2E272B] bg-white dark:bg-[#181417] p-4">
                <QuestionEditorForm
                  question={draftQuestion}
                  onChange={setDraftQuestion}
                  onSave={handleSaveDraftQuestionIntoQuiz}
                  onCancel={
                    editingQuestionIdx !== null
                      ? () => {
                          setEditingQuestionIdx(null);
                          setDraftQuestion(createBlankQuestion('mcq', levelId, unitNumber));
                        }
                      : undefined
                  }
                  onAiHelper={handleInlineAiHelper}
                  aiBusy={aiBusy}
                  saveLabel={editingQuestionIdx !== null ? 'Update question' : 'Add to quiz'}
                />
              </div>
            )}

            {/* Mode 2: Quick Paste */}
            {creationMode === 'quick_paste' && (
              <div className="space-y-3">
                <div className="flex items-center justify-between text-xs text-[#6E6468]">
                  <span>Paste 1 question per line: <code className="font-mono">Prompt | A | B | C | D | B</code> or <code className="font-mono">Prompt ___ | ans1/ans2</code></span>
                  <button
                    type="button"
                    onClick={() => setQuickPasteText(SAMPLE_QUICK_PASTE)}
                    className="text-[#8A1F31] font-medium hover:underline cursor-pointer"
                  >
                    Load sample lines
                  </button>
                </div>
                <textarea
                  rows={5}
                  value={quickPasteText}
                  onChange={(e) => setQuickPasteText(e.target.value)}
                  placeholder="Paste lines here..."
                  className="hq-input font-mono text-xs"
                />
                <div className="flex items-center justify-between">
                  <span className="text-xs text-[#6E6468]">
                    {quickParsed.questions.length} valid · {quickParsed.errors.length} errors
                  </span>
                  <button
                    type="button"
                    disabled={quickParsed.questions.length === 0}
                    onClick={() => {
                      setQuestions((prev) => [
                        ...prev,
                        ...quickParsed.questions.map((q) => ({
                          ...q,
                          id: `q_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
                          levelId,
                          unitNumber,
                          skill,
                          authorName: 'Teacher Hein',
                          status: 'Approved' as const,
                        })),
                      ]);
                      setQuickPasteText('');
                      showNotice('success', `Added ${quickParsed.questions.length} quick-pasted question(s).`);
                    }}
                    className="hq-btn-primary text-xs disabled:opacity-50"
                  >
                    <Plus className="w-4 h-4" />
                    Add {quickParsed.questions.length} parsed question(s)
                  </button>
                </div>
              </div>
            )}

            {/* Mode 3: CSV / Google Sheet Paste */}
            {creationMode === 'csv' && (
              <div className="space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[#6E6468]">
                  <span>
                    Paste rows from Google Sheets or upload a CSV file (compatible with the 28-column Heinfinity Question Bank format).
                  </span>
                  <label className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-[#EFE5E3] bg-white dark:bg-[#1F1A1D] font-medium text-[#8A1F31] cursor-pointer">
                    <Upload className="w-3.5 h-3.5" />
                    Upload .csv file
                    <input
                      type="file"
                      accept=".csv,.tsv,.txt"
                      className="hidden"
                      onChange={(e) => {
                        const file = e.target.files?.[0];
                        if (!file) return;
                        const reader = new FileReader();
                        reader.onload = () => setCsvText(String(reader.result || ''));
                        reader.readAsText(file);
                      }}
                    />
                  </label>
                </div>
                <textarea
                  rows={5}
                  value={csvText}
                  onChange={(e) => setCsvText(e.target.value)}
                  placeholder="Paste CSV or tab-separated Google Sheet rows here (include header row)..."
                  className="hq-input font-mono text-xs"
                />
                {csvParsed.errors.length > 0 && (
                  <p className="text-xs text-[#C4342D]">{csvParsed.errors.slice(0, 3).join(' · ')}</p>
                )}
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs text-[#6E6468]">
                    Detected {csvParsed.items.length} question(s)
                  </span>
                  <div className="flex items-center gap-2">
                    {onSaveBankItem && (
                      <button
                        type="button"
                        disabled={csvParsed.items.length === 0}
                        onClick={async () => {
                          for (const item of csvParsed.items) {
                            await onSaveBankItem(item);
                          }
                          showNotice('success', `Imported ${csvParsed.items.length} question(s) into the Question Bank.`);
                          setCsvText('');
                        }}
                        className="hq-btn-secondary text-xs disabled:opacity-50"
                      >
                        Save to Question Bank
                      </button>
                    )}
                    <button
                      type="button"
                      disabled={csvParsed.items.length === 0}
                      onClick={() => {
                        setQuestions((prev) => [...prev, ...csvParsed.items]);
                        showNotice('success', `Added ${csvParsed.items.length} CSV question(s) to this quiz.`);
                        setCsvText('');
                      }}
                      className="hq-btn-primary text-xs disabled:opacity-50"
                    >
                      Add to quiz ({csvParsed.items.length})
                    </button>
                  </div>
                </div>
              </div>
            )}

            {/* Mode 4: Pick from Question Bank */}
            {creationMode === 'bank' && (
              <div className="space-y-3">
                <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
                  <select
                    value={pickerLevel}
                    onChange={(e) => setPickerLevel(e.target.value)}
                    className="hq-input text-xs"
                  >
                    <option value="">All levels</option>
                    {levels.map((l) => (
                      <option key={l.id} value={l.id}>{l.code}</option>
                    ))}
                  </select>
                  <input
                    type="number"
                    min={1}
                    max={20}
                    value={pickerUnit}
                    onChange={(e) => setPickerUnit(e.target.value)}
                    placeholder="Unit #"
                    className="hq-input text-xs"
                  />
                  <select
                    value={pickerSkill}
                    onChange={(e) => setPickerSkill(e.target.value)}
                    className="hq-input text-xs"
                  >
                    <option value="">All skills</option>
                    {(['Grammar', 'Vocabulary', 'Reading', 'Listening', 'Writing', 'Speaking'] as QuestionSkill[]).map(
                      (s) => (
                        <option key={s} value={s}>{s}</option>
                      )
                    )}
                  </select>
                  <input
                    type="text"
                    value={pickerTag}
                    onChange={(e) => setPickerTag(e.target.value)}
                    placeholder="Filter by tag..."
                    className="hq-input text-xs"
                  />
                  <button
                    type="button"
                    onClick={handleRandom10FromBank}
                    className="inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl bg-[#FFF2EC] dark:bg-[#2C1A1F] border border-[#8A1F31]/30 text-xs font-semibold text-[#8A1F31] dark:text-[#E0596F] cursor-pointer"
                  >
                    <Shuffle className="w-3.5 h-3.5" />
                    Random 10
                  </button>
                </div>

                {allBankTags.length > 0 && (
                  <div className="flex flex-wrap gap-1.5">
                    {allBankTags.slice(0, 12).map((t) => (
                      <button
                        key={t}
                        type="button"
                        onClick={() => setPickerTag(pickerTag === t ? '' : t)}
                        className={`px-2 py-0.5 rounded-lg text-[11px] border cursor-pointer ${
                          pickerTag === t
                            ? 'bg-[#8A1F31] text-white border-[#8A1F31]'
                            : 'bg-[#FAF5F4] dark:bg-white/5 border-[#EFE5E3] dark:border-[#2E272B] text-[#6E6468]'
                        }`}
                      >
                        #{t}
                      </button>
                    ))}
                  </div>
                )}

                <div className="max-h-64 overflow-y-auto space-y-2 pr-1">
                  {pickerBankMatches.length === 0 ? (
                    <p className="text-xs text-[#6E6468] py-4 text-center">
                      No matching questions in the Question Bank yet.
                    </p>
                  ) : (
                    pickerBankMatches.map((item) => (
                      <div
                        key={item.id}
                        className="rounded-xl border border-[#EFE5E3] dark:border-[#2E272B] bg-white dark:bg-[#1F1A1D] p-3 flex items-start justify-between gap-3"
                      >
                        <div className="min-w-0 space-y-1">
                          <div className="flex flex-wrap items-center gap-1.5 text-[10px]">
                            <StatusChip label={item.levelId} tone="crimson" className="text-[10px] py-0 px-2" />
                            <StatusChip label={`U${item.unitNumber}`} tone="neutral" className="text-[10px] py-0 px-2" />
                            <StatusChip
                              label={QUESTION_TYPE_META[normalizeQuestionType(item.type)].shortLabel}
                              tone="gold"
                              className="text-[10px] py-0 px-2"
                            />
                            <span className="text-[#6E6468]">{item.skill}</span>
                          </div>
                          <p className="text-xs font-medium text-[#1F1A1C] dark:text-[#F4EDEF] line-clamp-2">
                            {item.prompt}
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={() => {
                            setQuestions((prev) => [
                              ...prev,
                              {
                                ...item,
                                id: `q_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
                                bankQuestionId: item.id,
                              },
                            ]);
                            showNotice('success', 'Added bank question to quiz.');
                          }}
                          className="hq-btn-secondary text-xs shrink-0"
                        >
                          <Plus className="w-3.5 h-3.5" />
                          Add
                        </button>
                      </div>
                    ))
                  )}
                </div>
              </div>
            )}

            {/* Update Everywhere vs Only This Quiz Prompt */}
            {bankUpdatePrompt && (
              <div className="rounded-2xl border border-[#8A1F31] bg-[#FFF2EC] dark:bg-[#2C1A1F] p-4 flex flex-wrap items-center justify-between gap-3">
                <div className="space-y-0.5">
                  <p className="text-xs font-semibold text-[#8A1F31] dark:text-[#E0596F]">
                    This question comes from the Question Bank
                  </p>
                  <p className="text-xs text-[#1F1A1C] dark:text-[#F4EDEF]">
                    Do you want to update it everywhere (Question Bank + this quiz) or only inside this quiz?
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => resolveBankUpdatePrompt(false)}
                    className="hq-btn-secondary text-xs"
                  >
                    Only this quiz
                  </button>
                  <button
                    type="button"
                    onClick={() => resolveBankUpdatePrompt(true)}
                    className="hq-btn-primary text-xs"
                  >
                    Update everywhere
                  </button>
                </div>
              </div>
            )}

            {/* Current Quiz Questions List (Drag & Drop + Reorder) */}
            {questions.length > 0 && (
              <div className="space-y-2.5 pt-3 border-t border-[#EFE5E3] dark:border-[#2E272B]">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="text-xs font-semibold text-[#6E6468] dark:text-[#A89CA0]">
                    Questions in this quiz (drag to reorder or use arrows)
                  </p>
                  <button
                    type="button"
                    disabled={qcBusy}
                    onClick={() => handleRunQualityCheck('builder')}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-[#EFE5E3] dark:border-[#2E272B] bg-white dark:bg-[#1F1A1D] text-xs font-medium text-[#8A1F31] hover:border-[#8A1F31] disabled:opacity-50 cursor-pointer"
                  >
                    <ShieldCheck className="w-3.5 h-3.5" />
                    {qcBusy && qcTarget === 'builder' ? 'Checking quality…' : 'Quality Check (AI)'}
                  </button>
                </div>

                {/* Quality Check Findings Banner */}
                {qcTarget === 'builder' && qcFindings.length > 0 && (
                  <div className="rounded-xl border border-[#B7791F]/35 bg-[#FFF6E0] dark:bg-[#B7791F]/15 p-3.5 space-y-2">
                    <p className="text-xs font-semibold text-[#8A5A12] dark:text-[#F6D58E]">
                      Quality Check Suggestions
                    </p>
                    {qcFindings.map((f, fi) => {
                      const key = `b_${fi}`;
                      if (ignoredQcKeys[key]) return null;
                      return (
                        <div
                          key={key}
                          className="rounded-lg bg-white dark:bg-[#1F1A1D] border border-[#EFE5E3] dark:border-[#2E272B] p-2.5 text-xs flex flex-wrap items-start justify-between gap-2"
                        >
                          <div className="space-y-0.5 flex-1 min-w-[200px]">
                            <p className="font-semibold">
                              Q{f.questionIndex + 1} · {f.issueType} ({f.severity})
                            </p>
                            <p className="text-[#6E6468] dark:text-[#A89CA0]">{f.explanation}</p>
                            <p className="text-[#1F6A41] dark:text-[#86E2B0]">Fix: {f.suggestedFix}</p>
                          </div>
                          <div className="flex items-center gap-1.5">
                            {(f.patchedPrompt || f.patchedOptions || f.patchedCorrectLetter) && (
                              <button
                                type="button"
                                onClick={() => handleAcceptQcFinding(f, key)}
                                className="px-2.5 py-1 rounded-lg bg-[#2E8B57] text-white text-[11px] font-medium cursor-pointer"
                              >
                                Accept
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => setIgnoredQcKeys((p) => ({ ...p, [key]: true }))}
                              className="px-2.5 py-1 rounded-lg border border-[#EFE5E3] text-[11px] cursor-pointer"
                            >
                              Ignore
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}

                <div className="space-y-2">
                  {questions.map((q, idx) => {
                    const norm = normalizeQuestionType(q.type);
                    return (
                      <div
                        key={q.id}
                        draggable
                        onDragStart={() => setDragIdx(idx)}
                        onDragOver={(e) => e.preventDefault()}
                        onDrop={() => handleDropQuestion(idx)}
                        className="rounded-xl border border-[#EFE5E3] dark:border-[#2E272B] bg-white dark:bg-[#1F1A1D] p-3 flex items-start justify-between gap-3"
                      >
                        <div className="flex items-start gap-2.5 min-w-0">
                          <GripVertical className="w-4 h-4 text-[#A89CA0] mt-0.5 shrink-0 cursor-grab" />
                          <div className="min-w-0 space-y-1">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span className="text-xs font-bold text-[#8A1F31]">Q{idx + 1}</span>
                              <StatusChip
                                label={QUESTION_TYPE_META[norm].shortLabel}
                                tone="neutral"
                                className="text-[10px] py-0 px-2"
                              />
                              <span className="text-[11px] text-[#6E6468]">
                                {q.subQuestions && q.subQuestions.length > 0
                                  ? `${q.subQuestions.length} sub-Qs`
                                  : `${q.points ?? 1} pt${(q.points ?? 1) === 1 ? '' : 's'}`}
                              </span>
                              {(() => {
                                const isOpt = isQuestionOptional(q, { speakingMode });
                                return (
                                  <button
                                    type="button"
                                    onClick={() =>
                                      setQuestions((prev) =>
                                        prev.map((item, i) =>
                                          i === idx ? { ...item, isOptional: !isOpt } : item
                                        )
                                      )
                                    }
                                    title="Switch between Required and Optional"
                                    className={`text-[10px] px-2 py-0.5 rounded border font-medium cursor-pointer transition-colors ${
                                      isOpt
                                        ? 'border-[#8A1F31]/30 bg-[#FFF2EC] text-[#8A1F31] dark:bg-[#2C1A1F] dark:text-[#FF9EB0]'
                                        : 'border-[#EFE5E3] dark:border-[#2E272B] bg-[#FAF5F4] dark:bg-white/5 text-[#6E6468]'
                                    }`}
                                  >
                                    {isOpt ? 'Optional' : 'Required'}
                                  </button>
                                );
                              })()}
                              {q.bankQuestionId && (
                                <span className="text-[10px] px-1.5 py-0.5 rounded bg-[#FAF5F4] dark:bg-white/10 text-[#6E6468]">
                                  Linked to Bank
                                </span>
                              )}
                            </div>
                            <p className="text-xs sm:text-sm font-medium text-[#1F1A1C] dark:text-[#F4EDEF] line-clamp-2">
                              {q.prompt}
                            </p>
                          </div>
                        </div>

                        <div className="flex items-center gap-1 shrink-0">
                          <button
                            type="button"
                            onClick={() => moveQuestion(idx, -1)}
                            disabled={idx === 0}
                            className="p-1.5 rounded-lg hover:bg-[#FAF5F4] disabled:opacity-30 cursor-pointer"
                            title="Move up"
                          >
                            <ArrowUp className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => moveQuestion(idx, 1)}
                            disabled={idx === questions.length - 1}
                            className="p-1.5 rounded-lg hover:bg-[#FAF5F4] disabled:opacity-30 cursor-pointer"
                            title="Move down"
                          >
                            <ArrowDown className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setDraftQuestion(q);
                              setEditingQuestionIdx(idx);
                              setCreationMode('form');
                            }}
                            className="p-1.5 rounded-lg hover:bg-[#FAF5F4] text-[#8A1F31] cursor-pointer"
                            title="Edit question"
                          >
                            <Edit3 className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => setQuestions((prev) => prev.filter((_, i) => i !== idx))}
                            className="p-1.5 rounded-lg hover:bg-[#FCEBEA] text-[#C4342D] cursor-pointer"
                            title="Remove"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Save / Preview / Print Action Footer */}
            <div className="flex flex-wrap items-center justify-between gap-3 pt-3 border-t border-[#EFE5E3] dark:border-[#2E272B]">
              <div className="flex flex-wrap items-center gap-2">
                {onPreviewQuiz && questions.length > 0 && (
                  <button
                    type="button"
                    onClick={() =>
                      onPreviewQuiz({
                        ...buildCurrentQuizObject(false),
                        id: editingQuizId || 'preview_temp',
                        createdAt: new Date().toISOString(),
                        updatedAt: new Date().toISOString(),
                      })
                    }
                    className="hq-btn-secondary text-xs"
                  >
                    <Eye className="w-3.5 h-3.5" />
                    Preview as student
                  </button>
                )}
                {questions.length > 0 && (
                  <button
                    type="button"
                    onClick={() =>
                      setPrintableQuiz({
                        ...buildCurrentQuizObject(false),
                        id: editingQuizId || 'print_temp',
                        createdAt: new Date().toISOString(),
                        updatedAt: new Date().toISOString(),
                      })
                    }
                    className="hq-btn-secondary text-xs"
                  >
                    <Printer className="w-3.5 h-3.5" />
                    Print / Save PDF
                  </button>
                )}
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={savingQuiz || !title.trim() || questions.length === 0}
                  onClick={() => handleSaveOrPublishQuiz(false)}
                  className="hq-btn-secondary text-xs disabled:opacity-50"
                >
                  Save Draft
                </button>
                <button
                  type="button"
                  disabled={savingQuiz || !title.trim() || questions.length === 0}
                  onClick={() => handleSaveOrPublishQuiz(true)}
                  className="hq-btn-primary text-xs disabled:opacity-50"
                >
                  <Check className="w-4 h-4" />
                  {savingQuiz ? 'Saving…' : editingQuizId ? 'Save & Publish Changes' : 'Publish to Students'}
                </button>
              </div>
            </div>
          </div>

          {/* Saved Quizzes & Tests List */}
          <div className="hq-card p-5 sm:p-6 space-y-4">
            <h4 className="font-heading font-semibold text-base flex items-center gap-2">
              <FileCheck2 className="w-5 h-5 text-[#8A1F31]" />
              Saved Quizzes &amp; Tests ({quizzes.length})
            </h4>

            {quizzes.length === 0 ? (
              <EmptyState
                icon={<FileCheck2 className="w-6 h-6" />}
                title="No quizzes or tests yet"
                description="Build your first Practice quiz or timed Test above using any of the 16 question types."
              />
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
                {quizzes.map((qz) => {
                  const flatCount = flattenQuizQuestions(qz.questions).length;
                  return (
                    <div
                      key={qz.id}
                      className="rounded-2xl border border-[#EFE5E3] dark:border-[#2E272B] bg-[#FCF8F7]/70 dark:bg-white/5 p-4 flex flex-col justify-between gap-3"
                    >
                      <div className="space-y-1.5">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <StatusChip label={qz.levelId} tone="crimson" />
                          <StatusChip label={`Unit ${qz.unitNumber}`} tone="neutral" />
                          <StatusChip
                            label={qz.mode === 'test' ? 'Test' : 'Practice'}
                            tone={qz.mode === 'test' ? 'warning' : 'success'}
                          />
                          {!qz.published && <StatusChip label="Draft" tone="neutral" />}
                          {qz.versionLabel && <StatusChip label={qz.versionLabel} tone="gold" />}
                        </div>
                        <h5 className="font-semibold text-sm sm:text-base text-[#1F1A1C] dark:text-[#F4EDEF]">
                          {qz.title}
                        </h5>
                        <p className="text-xs text-[#6E6468] dark:text-[#A89CA0]">
                          {flatCount} item{flatCount === 1 ? '' : 's'} · {qz.maxScore} pts
                          {qz.timeLimitMinutes ? ` · ${qz.timeLimitMinutes} min` : ' · Untimed'}
                          {' · '}Author: {qz.authorName || 'Teacher Hein'}
                        </p>
                      </div>

                      <div className="flex flex-wrap items-center gap-1.5 pt-2.5 border-t border-[#EFE5E3] dark:border-[#2E272B] text-xs">
                        <button
                          type="button"
                          onClick={() => loadQuizIntoBuilder(qz)}
                          className="px-2.5 py-1 rounded-lg border border-[#EFE5E3] dark:border-[#2E272B] bg-white dark:bg-[#1F1A1D] font-medium hover:border-[#8A1F31] cursor-pointer"
                        >
                          Edit
                        </button>
                        {onPreviewQuiz && (
                          <button
                            type="button"
                            onClick={() => onPreviewQuiz(qz)}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-[#EFE5E3] dark:border-[#2E272B] bg-white dark:bg-[#1F1A1D] font-medium hover:border-[#8A1F31] cursor-pointer"
                          >
                            <Eye className="w-3.5 h-3.5 text-[#8A1F31]" />
                            Preview
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => setPrintableQuiz(qz)}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-[#EFE5E3] dark:border-[#2E272B] bg-white dark:bg-[#1F1A1D] font-medium hover:border-[#8A1F31] cursor-pointer"
                        >
                          <Printer className="w-3.5 h-3.5" />
                          Print
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDuplicateQuiz(qz)}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-[#EFE5E3] dark:border-[#2E272B] bg-white dark:bg-[#1F1A1D] font-medium hover:border-[#8A1F31] cursor-pointer"
                        >
                          <Copy className="w-3.5 h-3.5" />
                          Duplicate
                        </button>
                        <button
                          type="button"
                          onClick={() => handleMakeVersionB(qz)}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-[#EFE5E3] dark:border-[#2E272B] bg-white dark:bg-[#1F1A1D] font-medium hover:border-[#8A1F31] cursor-pointer"
                        >
                          <Shuffle className="w-3.5 h-3.5" />
                          Version B
                        </button>
                        {qz.mode === 'test' && (
                          <button
                            type="button"
                            onClick={() => handleToggleReleaseResults(qz)}
                            className="px-2.5 py-1 rounded-lg border border-[#2E8B57]/40 bg-[#E8F5EE] text-[#1F6A41] font-medium cursor-pointer"
                          >
                            {qz.resultsReleased ? 'Results released' : 'Release results'}
                          </button>
                        )}
                        {onDeleteQuiz && (
                          <button
                            type="button"
                            onClick={() => onDeleteQuiz(qz.id)}
                            className="ml-auto text-[#C4342D] hover:underline font-medium px-1.5 cursor-pointer"
                          >
                            Delete
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}

      {/* ================================================= */}
      {/* TAB 2: QUESTION BANK                              */}
      {/* ================================================= */}
      {activeTab === 'bank' && (
        <div className="space-y-5">
          <div className="hq-card p-5 sm:p-6 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h4 className="font-heading font-semibold text-base">
                  Teacher Hein&apos;s Question Bank ({filteredBankItems.length} approved)
                </h4>
                <p className="text-xs text-[#6E6468] dark:text-[#A89CA0]">
                  Private staff library organized by level, unit, skill, and tags. Students never see the Question Bank.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => setBankCsvImportOpen((v) => !v)}
                  className="hq-btn-secondary text-xs"
                >
                  <Upload className="w-3.5 h-3.5" />
                  Import CSV
                </button>
                <button
                  type="button"
                  disabled={filteredBankItems.length === 0}
                  onClick={() =>
                    downloadCsvFile(
                      `Heinfinity_Question_Bank_${bankLevel || 'ALL'}.csv`,
                      exportQuestionsToCsv(filteredBankItems)
                    )
                  }
                  className="hq-btn-secondary text-xs disabled:opacity-50"
                >
                  <Download className="w-3.5 h-3.5" />
                  Export CSV
                </button>
                {onSaveBankItem && (
                  <button
                    type="button"
                    onClick={() => setBankEditorItem(createBlankQuestion('mcq', bankLevel || 'B2', Number(bankUnit) || 1))}
                    className="hq-btn-primary text-xs"
                  >
                    <Plus className="w-4 h-4" />
                    New Bank Question
                  </button>
                )}
              </div>
            </div>

            {bankCsvImportOpen && onSaveBankItem && (
              <div className="rounded-xl border border-[#EFE5E3] dark:border-[#2E272B] bg-[#FCF8F7] dark:bg-white/5 p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                  <span className="font-semibold">Import CSV or Google Sheet rows into Question Bank</span>
                  <label className="text-[#8A1F31] font-medium underline cursor-pointer">
                    Choose .csv file
                    <input
                      type="file"
                      accept=".csv,.tsv,.txt"
                      className="hidden"
                      onChange={(e) => {
                        const f = e.target.files?.[0];
                        if (!f) return;
                        const r = new FileReader();
                        r.onload = () => setBankCsvText(String(r.result || ''));
                        r.readAsText(f);
                      }}
                    />
                  </label>
                </div>
                <textarea
                  rows={4}
                  value={bankCsvText}
                  onChange={(e) => setBankCsvText(e.target.value)}
                  placeholder="Paste CSV rows including the header row..."
                  className="hq-input font-mono text-xs"
                />
                <div className="flex items-center justify-between">
                  <span className="text-xs text-[#6E6468]">
                    Parsed {bankCsvParsed.items.length} question(s)
                  </span>
                  <button
                    type="button"
                    disabled={bankCsvParsed.items.length === 0}
                    onClick={async () => {
                      for (const item of bankCsvParsed.items) {
                        await onSaveBankItem(item);
                      }
                      showNotice('success', `Imported ${bankCsvParsed.items.length} question(s) into Teacher Hein's Question Bank.`);
                      setBankCsvText('');
                      setBankCsvImportOpen(false);
                    }}
                    className="hq-btn-primary text-xs disabled:opacity-50"
                  >
                    Import {bankCsvParsed.items.length} question(s)
                  </button>
                </div>
              </div>
            )}

            {bankEditorItem && onSaveBankItem && (
              <div className="rounded-2xl border border-[#8A1F31]/30 bg-white dark:bg-[#181417] p-4 space-y-3">
                <div className="flex items-center justify-between">
                  <h5 className="font-semibold text-sm text-[#8A1F31]">Edit Question Bank Item</h5>
                  <div className="flex items-center gap-2 text-xs">
                    <select
                      value={bankEditorItem.levelId || 'B2'}
                      onChange={(e) => setBankEditorItem({ ...bankEditorItem, levelId: e.target.value })}
                      className="hq-input text-xs py-1"
                    >
                      {levels.map((l) => (
                        <option key={l.id} value={l.id}>{l.code}</option>
                      ))}
                    </select>
                    <input
                      type="number"
                      min={1}
                      max={20}
                      value={bankEditorItem.unitNumber || 1}
                      onChange={(e) => setBankEditorItem({ ...bankEditorItem, unitNumber: Number(e.target.value) || 1 })}
                      className="hq-input text-xs py-1 w-20"
                    />
                  </div>
                </div>
                <QuestionEditorForm
                  question={bankEditorItem}
                  onChange={setBankEditorItem}
                  onCancel={() => setBankEditorItem(null)}
                  onSave={async () => {
                    const now = new Date().toISOString();
                    await onSaveBankItem({
                      ...bankEditorItem,
                      id: bankEditorItem.id || `qb_${Date.now()}`,
                      levelId: bankEditorItem.levelId || 'B2',
                      unitNumber: bankEditorItem.unitNumber || 1,
                      skill: bankEditorItem.skill || 'Grammar',
                      difficulty: bankEditorItem.difficulty || 'Medium',
                      tags: bankEditorItem.tags || [],
                      authorName: 'Teacher Hein',
                      status: 'Approved',
                      createdAt: now,
                      updatedAt: now,
                    });
                    setBankEditorItem(null);
                    showNotice('success', 'Saved question to Teacher Hein’s Question Bank.');
                  }}
                  saveLabel="Save to Bank"
                />
              </div>
            )}

            {/* Filters */}
            <div className="grid grid-cols-1 sm:grid-cols-4 gap-2.5">
              <div className="relative">
                <Search className="w-3.5 h-3.5 text-[#6E6468] absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={bankSearch}
                  onChange={(e) => setBankSearch(e.target.value)}
                  placeholder="Search prompt or tag…"
                  className="hq-input text-xs pl-8"
                />
              </div>
              <select
                value={bankLevel}
                onChange={(e) => setBankLevel(e.target.value)}
                className="hq-input text-xs"
              >
                <option value="">All levels</option>
                {levels.map((l) => (
                  <option key={l.id} value={l.id}>{l.code} — {l.name}</option>
                ))}
              </select>
              <input
                type="number"
                min={1}
                max={20}
                value={bankUnit}
                onChange={(e) => setBankUnit(e.target.value)}
                placeholder="Filter by Unit #"
                className="hq-input text-xs"
              />
              <select
                value={bankSkill}
                onChange={(e) => setBankSkill(e.target.value)}
                className="hq-input text-xs"
              >
                <option value="">All skills</option>
                {(['Grammar', 'Vocabulary', 'Reading', 'Listening', 'Writing', 'Speaking', 'Pronunciation'] as QuestionSkill[]).map(
                  (s) => (
                    <option key={s} value={s}>{s}</option>
                  )
                )}
              </select>
            </div>

            {/* Bank Items List */}
            {filteredBankItems.length === 0 ? (
              <EmptyState
                icon={<Library className="w-6 h-6" />}
                title="No matching questions in the bank"
                description="Add a new question, import a CSV sheet, or approve drafts from the AI Drafts Tray."
              />
            ) : (
              <div className="space-y-2.5">
                {filteredBankItems.map((item) => {
                  const norm = normalizeQuestionType(item.type);
                  return (
                    <div
                      key={item.id}
                      className="rounded-xl border border-[#EFE5E3] dark:border-[#2E272B] bg-white dark:bg-[#1F1A1D] p-4 flex flex-wrap items-start justify-between gap-3"
                    >
                      <div className="space-y-1.5 flex-1 min-w-[240px]">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <StatusChip label={item.levelId} tone="crimson" />
                          <StatusChip label={`Unit ${item.unitNumber}`} tone="neutral" />
                          <StatusChip label={item.skill} tone="neutral" />
                          <StatusChip label={QUESTION_TYPE_META[norm].shortLabel} tone="gold" />
                          <span className="text-[11px] text-[#6E6468]">
                            {item.difficulty} · {item.points} pt{item.points === 1 ? '' : 's'} · Author: {item.authorName || 'Teacher Hein'}
                          </span>
                          {item.aiAssisted && (
                            <span className="text-[10px] px-2 py-0.5 rounded bg-[#FAF5F4] dark:bg-white/10 text-[#6E6468]">
                              Staff note: AI-assisted draft
                            </span>
                          )}
                        </div>
                        <p className="text-sm font-medium text-[#1F1A1C] dark:text-[#F4EDEF]">
                          {item.prompt}
                        </p>
                        {item.tags && item.tags.length > 0 && (
                          <div className="flex flex-wrap gap-1">
                            {item.tags.map((t) => (
                              <span
                                key={t}
                                className="text-[10px] px-2 py-0.5 rounded-md bg-[#FAF5F4] dark:bg-white/5 text-[#6E6468]"
                              >
                                #{t}
                              </span>
                            ))}
                          </div>
                        )}
                      </div>

                      <div className="flex items-center gap-1.5 shrink-0 text-xs">
                        <button
                          type="button"
                          onClick={() => {
                            setQuestions((prev) => [
                              ...prev,
                              {
                                ...item,
                                id: `q_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
                                bankQuestionId: item.id,
                              },
                            ]);
                            showNotice('success', 'Added bank question to your current quiz in the Builder tab.');
                          }}
                          className="px-2.5 py-1.5 rounded-lg border border-[#EFE5E3] dark:border-[#2E272B] hover:border-[#8A1F31] font-medium cursor-pointer"
                        >
                          + Quiz
                        </button>
                        {onSaveBankItem && (
                          <button
                            type="button"
                            onClick={() => setBankEditorItem(item)}
                            className="p-1.5 rounded-lg border border-[#EFE5E3] dark:border-[#2E272B] hover:border-[#8A1F31] cursor-pointer"
                            title="Edit"
                          >
                            <Edit3 className="w-3.5 h-3.5" />
                          </button>
                        )}
                        {onDeleteBankItem && (
                          <button
                            type="button"
                            onClick={() => onDeleteBankItem(item.id)}
                            className="p-1.5 rounded-lg border border-[#EFE5E3] dark:border-[#2E272B] text-[#C4342D] hover:bg-[#FCEBEA] cursor-pointer"
                            title="Delete"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}

      {/* ================================================= */}
      {/* TAB 3: AI ASSISTANT & DRAFTS TRAY (B3)            */}
      {/* ================================================= */}
      {activeTab === 'ai' && (
        <div className="space-y-5">
          {/* AI Question Generator */}
          <div className="hq-card p-5 sm:p-6 space-y-4">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <p className="text-xs font-medium text-[#8A1F31] dark:text-[#E0596F]">
                  Private Teacher Tool · Never Published Automatically
                </p>
                <h4 className="font-heading font-semibold text-base sm:text-lg">
                  AI Question Assistant
                </h4>
                <p className="text-xs text-[#6E6468] dark:text-[#A89CA0]">
                  Drafts always go to your private Drafts Tray first. Nothing is ever shown to students until Teacher Hein reviews and approves it.
                </p>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
              <div>
                <label className="block text-xs font-medium text-[#6E6468] mb-1">Level</label>
                <select
                  value={aiLevel}
                  onChange={(e) => setAiLevel(e.target.value)}
                  className="hq-input text-xs"
                >
                  {['A1', 'A2', 'B1', 'B1+', 'B2', 'C1'].map((lvl) => (
                    <option key={lvl} value={lvl}>{lvl}</option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-[#6E6468] mb-1">Unit #</label>
                <input
                  type="number"
                  min={1}
                  max={20}
                  value={aiUnit}
                  onChange={(e) => setAiUnit(Number(e.target.value) || 1)}
                  className="hq-input text-xs"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-[#6E6468] mb-1">Skill</label>
                <select
                  value={aiSkill}
                  onChange={(e) => setAiSkill(e.target.value as QuestionSkill)}
                  className="hq-input text-xs"
                >
                  {(['Grammar', 'Vocabulary', 'Reading', 'Listening', 'Writing', 'Speaking', 'Pronunciation'] as QuestionSkill[]).map(
                    (s) => (
                      <option key={s} value={s}>{s}</option>
                    )
                  )}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-[#6E6468] mb-1">Count</label>
                <input
                  type="number"
                  min={1}
                  max={15}
                  value={aiCount}
                  onChange={(e) => setAiCount(Math.max(1, Math.min(15, Number(e.target.value) || 5)))}
                  className="hq-input text-xs"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-[#6E6468] mb-1">Difficulty</label>
                <select
                  value={aiDifficulty}
                  onChange={(e) => setAiDifficulty(e.target.value as QuestionDifficulty)}
                  className="hq-input text-xs"
                >
                  <option value="Easy">Easy</option>
                  <option value="Medium">Medium</option>
                  <option value="Hard">Hard</option>
                </select>
              </div>
            </div>

            {/* Question Types Multi-Select */}
            <div className="space-y-1.5">
              <label className="block text-xs font-medium text-[#6E6468]">
                Question type(s) to draft
              </label>
              <div className="flex flex-wrap gap-1.5">
                {AI_PICKABLE_TYPES.map((t) => {
                  const picked = aiTypes.includes(t);
                  return (
                    <button
                      key={t}
                      type="button"
                      onClick={() =>
                        setAiTypes((prev) =>
                          picked
                            ? prev.length > 1
                              ? prev.filter((x) => x !== t)
                              : prev
                            : [...prev, t]
                        )
                      }
                      className={`px-2.5 py-1 rounded-lg text-xs border transition-colors cursor-pointer ${
                        picked
                          ? 'bg-[#8A1F31] text-white border-[#8A1F31]'
                          : 'bg-white dark:bg-[#1F1A1D] border-[#EFE5E3] dark:border-[#2E272B] text-[#6E6468]'
                      }`}
                    >
                      {QUESTION_TYPE_META[normalizeQuestionType(t)].shortLabel}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Source Mode + Input */}
            <div className="space-y-2">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-xs font-medium text-[#6E6468]">Source:</span>
                {(
                  [
                    { id: 'topic', label: 'Topic' },
                    { id: 'passage', label: 'Pasted passage' },
                    { id: 'wordlist', label: 'Word list' },
                    { id: 'grammar', label: 'Grammar point + examples' },
                  ] as const
                ).map((s) => (
                  <button
                    key={s.id}
                    type="button"
                    onClick={() => setAiSourceMode(s.id)}
                    className={`px-3 py-1 rounded-lg text-xs border cursor-pointer ${
                      aiSourceMode === s.id
                        ? 'bg-[#FFF2EC] dark:bg-[#2C1A1F] border-[#8A1F31] text-[#8A1F31] dark:text-[#E0596F] font-semibold'
                        : 'bg-white dark:bg-[#1F1A1D] border-[#EFE5E3] dark:border-[#2E272B]'
                    }`}
                  >
                    {s.label}
                  </button>
                ))}
              </div>
              <textarea
                rows={4}
                value={aiSourceText}
                onChange={(e) => setAiSourceText(e.target.value)}
                placeholder={
                  aiSourceMode === 'passage'
                    ? 'Paste a reading passage here (then click "Generate Drafts" or "Turn this passage into 8 questions")...'
                    : aiSourceMode === 'wordlist'
                      ? 'Paste vocabulary words separated by commas or lines (e.g. stubborn, optimistic, resilient, give up, look up to)...'
                      : aiSourceMode === 'grammar'
                        ? 'Enter grammar point + examples (e.g. Narrative tenses: past simple, past continuous, past perfect)...'
                        : 'Describe the lesson topic (e.g. Outstanding people, job interviews, describing character)...'
                }
                className="hq-input text-xs leading-relaxed"
              />
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2">
              <button
                type="button"
                disabled={aiBusy || !aiSourceText.trim()}
                onClick={() => handleGenerateAiDrafts('passage_to_8')}
                className="hq-btn-secondary text-xs disabled:opacity-50"
              >
                <BookOpen className="w-3.5 h-3.5 text-[#8A1F31]" />
                Turn this passage into 8 questions
              </button>
              <button
                type="button"
                disabled={aiBusy}
                onClick={() => handleGenerateAiDrafts('generate')}
                className="hq-btn-primary text-xs disabled:opacity-50"
              >
                <Wand2 className="w-4 h-4" />
                {aiBusy ? 'Drafting questions…' : `Draft ${aiCount} question(s) to Tray`}
              </button>
            </div>
          </div>

          {/* Drafts Tray */}
          <div className="hq-card p-5 sm:p-6 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h4 className="font-heading font-semibold text-base">
                  Drafts Tray ({questionDrafts.length} waiting for review)
                </h4>
                <p className="text-xs text-[#6E6468] dark:text-[#A89CA0]">
                  Reviewed {reviewedCount} of {questionDrafts.length}. Review every draft before approving into Teacher Hein&apos;s Question Bank.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={qcBusy || questionDrafts.length === 0}
                  onClick={() => handleRunQualityCheck('drafts')}
                  className="hq-btn-secondary text-xs disabled:opacity-50"
                >
                  <ShieldCheck className="w-3.5 h-3.5 text-[#8A1F31]" />
                  {qcBusy && qcTarget === 'drafts' ? 'Checking…' : 'Quality Check Tray'}
                </button>
                {onApproveDraft && (
                  <button
                    type="button"
                    disabled={!allDraftsReviewed}
                    onClick={handleApproveAllReviewed}
                    title={
                      allDraftsReviewed
                        ? 'Approve all reviewed drafts to Question Bank'
                        : 'Open or mark every draft as reviewed first'
                    }
                    className="hq-btn-primary text-xs disabled:opacity-45"
                  >
                    <CheckCircle2 className="w-4 h-4" />
                    Approve all ({reviewedCount}/{questionDrafts.length} reviewed)
                  </button>
                )}
              </div>
            </div>

            {/* Quality Check findings for Drafts Tray */}
            {qcTarget === 'drafts' && qcFindings.length > 0 && (
              <div className="rounded-xl border border-[#B7791F]/35 bg-[#FFF6E0] dark:bg-[#B7791F]/15 p-3.5 space-y-2">
                <p className="text-xs font-semibold text-[#8A5A12] dark:text-[#F6D58E]">
                  Quality Check Suggestions for Drafts Tray
                </p>
                {qcFindings.map((f, fi) => {
                  const key = `d_${fi}`;
                  if (ignoredQcKeys[key]) return null;
                  return (
                    <div
                      key={key}
                      className="rounded-lg bg-white dark:bg-[#1F1A1D] border border-[#EFE5E3] p-2.5 text-xs flex flex-wrap items-start justify-between gap-2"
                    >
                      <div className="space-y-0.5 flex-1">
                        <p className="font-semibold">
                          Draft #{f.questionIndex + 1} · {f.issueType}
                        </p>
                        <p className="text-[#6E6468]">{f.explanation}</p>
                        <p className="text-[#1F6A41]">Fix: {f.suggestedFix}</p>
                      </div>
                      <div className="flex items-center gap-1.5">
                        {(f.patchedPrompt || f.patchedOptions || f.patchedCorrectLetter) && (
                          <button
                            type="button"
                            onClick={() => handleAcceptQcFinding(f, key)}
                            className="px-2.5 py-1 rounded-lg bg-[#2E8B57] text-white text-[11px] font-medium cursor-pointer"
                          >
                            Accept
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => setIgnoredQcKeys((p) => ({ ...p, [key]: true }))}
                          className="px-2.5 py-1 rounded-lg border border-[#EFE5E3] text-[11px] cursor-pointer"
                        >
                          Ignore
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}

            {questionDrafts.length === 0 ? (
              <EmptyState
                icon={<Sparkles className="w-6 h-6" />}
                title="Drafts Tray is clear"
                description="Use the AI Question Assistant above to draft new questions for Teacher Hein to review."
              />
            ) : (
              <div className="space-y-3">
                {questionDrafts.map((draft, idx) => {
                  const isReviewed = Boolean(reviewedDraftIds[draft.id]);
                  const isEditing = editingDraftId === draft.id && editingDraftQuestion;
                  const norm = normalizeQuestionType(draft.type);

                  return (
                    <div
                      key={draft.id}
                      className={`rounded-2xl border p-4 space-y-3 transition-colors ${
                        isReviewed
                          ? 'border-[#2E8B57]/40 bg-[#E8F5EE]/30 dark:bg-[#2E8B57]/10'
                          : 'border-[#EFE5E3] dark:border-[#2E272B] bg-white dark:bg-[#1F1A1D]'
                      }`}
                    >
                      {isEditing ? (
                        <QuestionEditorForm
                          question={editingDraftQuestion}
                          onChange={setEditingDraftQuestion}
                          onCancel={() => {
                            setEditingDraftId(null);
                            setEditingDraftQuestion(null);
                          }}
                          onSave={async () => {
                            if (onSaveDraft && editingDraftQuestion) {
                              await onSaveDraft({
                                ...draft,
                                ...editingDraftQuestion,
                                id: draft.id,
                                updatedAt: new Date().toISOString(),
                              });
                              setReviewedDraftIds((p) => ({ ...p, [draft.id]: true }));
                              setEditingDraftId(null);
                              setEditingDraftQuestion(null);
                              showNotice('success', 'Saved edits to draft and marked as reviewed.');
                            }
                          }}
                          saveLabel="Save draft edits"
                        />
                      ) : (
                        <>
                          <div className="flex flex-wrap items-start justify-between gap-2">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span className="text-xs font-bold text-[#8A1F31]">Draft #{idx + 1}</span>
                              <StatusChip label={draft.levelId} tone="crimson" />
                              <StatusChip label={`Unit ${draft.unitNumber}`} tone="neutral" />
                              <StatusChip label={QUESTION_TYPE_META[norm].shortLabel} tone="gold" />
                              <StatusChip label={draft.difficulty || 'Medium'} tone="neutral" />
                              <span className="text-[11px] px-2 py-0.5 rounded bg-[#FFF6E0] dark:bg-[#B7791F]/20 text-[#8A5A12] dark:text-[#F6D58E]">
                                AI-assisted draft · Private
                              </span>
                            </div>
                            <label className="inline-flex items-center gap-1.5 text-xs font-medium text-[#1F6A41] cursor-pointer">
                              <input
                                type="checkbox"
                                checked={isReviewed}
                                onChange={(e) =>
                                  setReviewedDraftIds((p) => ({ ...p, [draft.id]: e.target.checked }))
                                }
                              />
                              Reviewed
                            </label>
                          </div>

                          <p className="text-sm font-medium text-[#1F1A1C] dark:text-[#F4EDEF]">
                            {draft.prompt}
                          </p>

                          {draft.options && draft.options.length > 0 && (
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 text-xs">
                              {draft.options.map((opt, oi) => {
                                const letter = ['A', 'B', 'C', 'D', 'E', 'F'][oi];
                                const isAns =
                                  draft.correctLetter === letter ||
                                  (draft.correctLetters || []).includes(letter);
                                return (
                                  <div
                                    key={oi}
                                    className={`px-2.5 py-1.5 rounded-lg border ${
                                      isAns
                                        ? 'border-[#2E8B57]/40 bg-[#E8F5EE] text-[#1F6A41] font-medium'
                                        : 'border-[#EFE5E3] dark:border-[#2E272B] text-[#6E6468]'
                                    }`}
                                  >
                                    {letter}. {opt}
                                  </div>
                                );
                              })}
                            </div>
                          )}

                          {draft.acceptedAnswers && draft.acceptedAnswers.length > 0 && (
                            <p className="text-xs text-[#1F6A41] font-medium">
                              Key: {draft.acceptedAnswers.join(' | ')}
                            </p>
                          )}

                          {draft.explanation && (
                            <p className="text-xs text-[#6E6468] dark:text-[#A89CA0]">
                              <strong>Explanation:</strong> {draft.explanation}
                            </p>
                          )}

                          <div className="flex flex-wrap items-center gap-1.5 pt-2 border-t border-[#EFE5E3] dark:border-[#2E272B] text-xs">
                            <button
                              type="button"
                              onClick={() => {
                                setEditingDraftId(draft.id);
                                setEditingDraftQuestion(draft);
                                setReviewedDraftIds((p) => ({ ...p, [draft.id]: true }));
                              }}
                              className="px-2.5 py-1 rounded-lg border border-[#EFE5E3] bg-white dark:bg-[#1F1A1D] font-medium hover:border-[#8A1F31] cursor-pointer"
                            >
                              Edit
                            </button>
                            {onApproveDraft && (
                              <button
                                type="button"
                                onClick={async () => {
                                  await onApproveDraft(draft);
                                  showNotice('success', 'Approved into Teacher Hein’s Question Bank.');
                                }}
                                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#2E8B57] text-white font-medium cursor-pointer"
                              >
                                <Check className="w-3.5 h-3.5" />
                                Approve to Bank
                              </button>
                            )}
                            <button
                              type="button"
                              disabled={aiBusy}
                              onClick={() => handleDraftTransform(draft, 'regenerate')}
                              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-[#EFE5E3] bg-white dark:bg-[#1F1A1D] hover:border-[#8A1F31] disabled:opacity-50 cursor-pointer"
                            >
                              <RefreshCw className="w-3 h-3" />
                              Regenerate
                            </button>
                            <button
                              type="button"
                              disabled={aiBusy}
                              onClick={() => handleDraftTransform(draft, 'easier')}
                              className="px-2.5 py-1 rounded-lg border border-[#EFE5E3] bg-white dark:bg-[#1F1A1D] hover:border-[#8A1F31] disabled:opacity-50 cursor-pointer"
                            >
                              Make easier
                            </button>
                            <button
                              type="button"
                              disabled={aiBusy}
                              onClick={() => handleDraftTransform(draft, 'harder')}
                              className="px-2.5 py-1 rounded-lg border border-[#EFE5E3] bg-white dark:bg-[#1F1A1D] hover:border-[#8A1F31] disabled:opacity-50 cursor-pointer"
                            >
                              Make harder
                            </button>
                            {onDeleteDraft && (
                              <button
                                type="button"
                                onClick={() => onDeleteDraft(draft.id)}
                                className="ml-auto text-[#C4342D] hover:underline font-medium px-1.5 cursor-pointer"
                              >
                                Delete
                              </button>
                            )}
                          </div>
                        </>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}

      {/* ================================================= */}
      {/* TAB 4: RESULTS, QUESTION ANALYSIS & MASTERY (B5)  */}
      {/* ================================================= */}
      {activeTab === 'analysis' && (
        <div className="space-y-6">
          {/* Quiz Report + Per-Question Analysis */}
          <div className="hq-card p-5 sm:p-6 space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h4 className="font-heading font-semibold text-base">
                  Quiz Report &amp; Question Analysis
                </h4>
                <p className="text-xs text-[#6E6468] dark:text-[#A89CA0]">
                  Review scores, inspect tough questions, or override any auto-marked score with an audit note.
                </p>
              </div>
              <select
                value={selectedAnalysisQuiz?.id || ''}
                onChange={(e) => setAnalysisQuizId(e.target.value)}
                className="hq-input text-xs max-w-xs"
              >
                {quizzes.map((qz) => (
                  <option key={qz.id} value={qz.id}>
                    {qz.levelId} U{qz.unitNumber} · {qz.title}
                  </option>
                ))}
              </select>
            </div>

            {/* Summary KPI Strip */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              <div className="rounded-xl border border-[#EFE5E3] dark:border-[#2E272B] bg-[#FCF8F7] dark:bg-white/5 p-3.5">
                <p className="text-xs text-[#6E6468]">Average score</p>
                <p className="font-heading text-2xl font-bold text-[#8A1F31] dark:text-[#E0596F] tabular-nums">
                  {quizStats.avgPct}%
                </p>
              </div>
              <div className="rounded-xl border border-[#EFE5E3] dark:border-[#2E272B] bg-[#FCF8F7] dark:bg-white/5 p-3.5">
                <p className="text-xs text-[#6E6468]">Highest / Lowest</p>
                <p className="font-heading text-2xl font-bold text-[#1F1A1C] dark:text-[#F4EDEF] tabular-nums">
                  {quizStats.highestPct}% / {quizStats.lowestPct}%
                </p>
              </div>
              <div className="rounded-xl border border-[#EFE5E3] dark:border-[#2E272B] bg-[#FCF8F7] dark:bg-white/5 p-3.5">
                <p className="text-xs text-[#6E6468]">Avg time taken</p>
                <p className="font-heading text-2xl font-bold text-[#1F1A1C] dark:text-[#F4EDEF] tabular-nums">
                  {Math.floor(quizStats.avgSec / 60)}m {quizStats.avgSec % 60}s
                </p>
              </div>
              <div className="rounded-xl border border-[#EFE5E3] dark:border-[#2E272B] bg-[#FCF8F7] dark:bg-white/5 p-3.5">
                <p className="text-xs text-[#6E6468]">Attempts recorded</p>
                <p className="font-heading text-2xl font-bold text-[#1F1A1C] dark:text-[#F4EDEF] tabular-nums">
                  {quizSpecificAttempts.length}
                </p>
              </div>
            </div>

            {/* Per-Student Attempts Table with Manual Override */}
            {quizSpecificAttempts.length > 0 && (
              <div className="space-y-2">
                <p className="text-xs font-semibold text-[#6E6468]">Student attempts</p>
                <div className="overflow-x-auto rounded-xl border border-[#EFE5E3] dark:border-[#2E272B]">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-[#FAF5F4] dark:bg-white/5 text-[#6E6468]">
                      <tr>
                        <th className="py-2.5 px-3 font-medium">Student</th>
                        <th className="py-2.5 px-3 font-medium">Score</th>
                        <th className="py-2.5 px-3 font-medium">Time</th>
                        <th className="py-2.5 px-3 font-medium">Status</th>
                        <th className="py-2.5 px-3 font-medium text-right">Override</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#EFE5E3] dark:divide-[#2E272B]">
                      {quizSpecificAttempts.map((att) => (
                        <tr key={att.id}>
                          <td className="py-2.5 px-3 font-medium">{att.studentName}</td>
                          <td className="py-2.5 px-3 tabular-nums">
                            <strong>
                              {att.score}/{att.maxScore}
                            </strong>{' '}
                            ({att.scorePct}%)
                            {att.overrideHistory && att.overrideHistory.length > 0 && (
                              <span className="ml-1.5 text-[10px] text-[#8A1F31]">
                                · Overridden
                              </span>
                            )}
                          </td>
                          <td className="py-2.5 px-3 tabular-nums">
                            {Math.floor((att.timeTakenSeconds || 0) / 60)}m {(att.timeTakenSeconds || 0) % 60}s
                          </td>
                          <td className="py-2.5 px-3">
                            <StatusChip
                              label={att.teacherReviewNeeded ? 'Waiting for teacher' : 'Graded'}
                              tone={att.teacherReviewNeeded ? 'warning' : 'success'}
                            />
                          </td>
                          <td className="py-2.5 px-3 text-right">
                            {onOverrideAttemptScore && (
                              <button
                                type="button"
                                onClick={() =>
                                  setOverrideTarget({
                                    attempt: att,
                                    newScore: String(att.score),
                                    reason: '',
                                  })
                                }
                                className="text-[#8A1F31] font-medium hover:underline cursor-pointer"
                              >
                                Override score
                              </button>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}

            {/* Inline Manual Score Override Box */}
            {overrideTarget && onOverrideAttemptScore && (
              <div className="rounded-xl border border-[#8A1F31]/40 bg-[#FFF2EC] dark:bg-[#2C1A1F] p-4 space-y-3">
                <p className="text-xs font-semibold text-[#8A1F31]">
                  Override score for {overrideTarget.attempt.studentName} (current: {overrideTarget.attempt.score}/{overrideTarget.attempt.maxScore})
                </p>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                  <input
                    type="number"
                    min={0}
                    max={overrideTarget.attempt.maxScore}
                    step={0.5}
                    value={overrideTarget.newScore}
                    onChange={(e) =>
                      setOverrideTarget({ ...overrideTarget, newScore: e.target.value })
                    }
                    placeholder="New score"
                    className="hq-input text-xs"
                  />
                  <input
                    type="text"
                    value={overrideTarget.reason}
                    onChange={(e) =>
                      setOverrideTarget({ ...overrideTarget, reason: e.target.value })
                    }
                    placeholder="Reason for override (saved in history)"
                    className="hq-input text-xs sm:col-span-2"
                  />
                </div>
                <div className="flex items-center justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setOverrideTarget(null)}
                    className="hq-btn-secondary text-xs"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    disabled={!overrideTarget.reason.trim()}
                    onClick={async () => {
                      await onOverrideAttemptScore({
                        attempt: overrideTarget.attempt,
                        newScore: Number(overrideTarget.newScore) || 0,
                        reason: overrideTarget.reason.trim(),
                      });
                      setOverrideTarget(null);
                      showNotice('success', 'Score updated and override reason saved in history.');
                    }}
                    className="hq-btn-primary text-xs disabled:opacity-50"
                  >
                    Save override
                  </button>
                </div>
              </div>
            )}

            {/* Question Analysis Table */}
            {questionAnalysisRows.length > 0 && (
              <div className="space-y-2">
                <p className="text-xs font-semibold text-[#6E6468]">
                  Question analysis (% correct · flags tricky questions below 35%)
                </p>
                <div className="space-y-2">
                  {questionAnalysisRows.map((row, idx) => (
                    <div
                      key={row.questionId}
                      className={`rounded-xl border p-3 text-xs flex flex-wrap items-center justify-between gap-3 ${
                        row.possiblyFaulty
                          ? 'border-[#C4342D]/40 bg-[#FCEBEA]/50 dark:bg-[#C4342D]/15'
                          : 'border-[#EFE5E3] dark:border-[#2E272B] bg-white dark:bg-[#1F1A1D]'
                      }`}
                    >
                      <div className="flex-1 min-w-[220px] space-y-0.5">
                        <p className="font-medium text-[#1F1A1C] dark:text-[#F4EDEF]">
                          Q{idx + 1}. {row.prompt}
                        </p>
                        {row.mostChosenWrongOption && (
                          <p className="text-[11px] text-[#6E6468]">
                            Most chosen wrong answer: <strong>{row.mostChosenWrongOption}</strong>
                          </p>
                        )}
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        <span className="font-semibold tabular-nums">
                          {row.correctPct}% correct ({row.totalAttempts} tries)
                        </span>
                        {row.possiblyFaulty && (
                          <StatusChip label="Review question (<35%)" tone="danger" />
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>

          {/* Student Skill & Tag Mastery + One-Click Assign Practice */}
          <div className="hq-card p-5 sm:p-6 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h4 className="font-heading font-semibold text-base">
                  Student Skill &amp; Tag Mastery
                </h4>
                <p className="text-xs text-[#6E6468] dark:text-[#A89CA0]">
                  Spot weak grammar or vocabulary tags and assign targeted practice in one click.
                </p>
              </div>
              <select
                value={analysisStudentId || students[0]?.uid || ''}
                onChange={(e) => setAnalysisStudentId(e.target.value)}
                className="hq-input text-xs max-w-xs"
              >
                {students.map((s) => (
                  <option key={s.uid} value={s.uid}>
                    {s.displayName} ({s.email})
                  </option>
                ))}
              </select>
            </div>

            {selectedStudentMastery.bySkill.length === 0 ? (
              <p className="text-xs text-[#6E6468]">
                No quiz attempts recorded for this student yet.
              </p>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="space-y-2.5">
                  <p className="text-xs font-semibold text-[#6E6468]">By skill</p>
                  {selectedStudentMastery.bySkill.map((sk) => (
                    <div key={sk.label} className="space-y-1">
                      <div className="flex items-center justify-between text-xs">
                        <span className="font-medium">{sk.label}</span>
                        <span className="tabular-nums font-semibold">{sk.pct}%</span>
                      </div>
                      <div className="h-2 rounded-full bg-[#F4ECEA] dark:bg-white/10 overflow-hidden">
                        <div
                          className={`h-full rounded-full ${
                            sk.pct >= 80
                              ? 'bg-[#2E8B57]'
                              : sk.pct >= 60
                                ? 'bg-[#B7791F]'
                                : 'bg-[#C4342D]'
                          }`}
                          style={{ width: `${sk.pct}%` }}
                        />
                      </div>
                    </div>
                  ))}
                </div>

                <div className="space-y-2.5">
                  <p className="text-xs font-semibold text-[#6E6468]">
                    Weak areas (&lt; 70%) — one-click targeted practice
                  </p>
                  {selectedStudentMastery.weakTags.length === 0 ? (
                    <div className="rounded-xl border border-[#2E8B57]/30 bg-[#E8F5EE] p-3 text-xs text-[#1F6A41]">
                      Great work! No weak tags under 70% detected right now.
                    </div>
                  ) : (
                    <div className="space-y-2">
                      {selectedStudentMastery.weakTags.map((wt) => (
                        <div
                          key={wt.label}
                          className="rounded-xl border border-[#EFE5E3] dark:border-[#2E272B] bg-white dark:bg-[#1F1A1D] p-3 flex items-center justify-between gap-2"
                        >
                          <div>
                            <p className="text-xs font-semibold">#{wt.label}</p>
                            <p className="text-[11px] text-[#C4342D]">
                              {wt.pct}% mastery ({wt.earned}/{wt.possible} pts)
                            </p>
                          </div>
                          <button
                            type="button"
                            onClick={() => handleAssignTagPractice(wt.label)}
                            className="hq-btn-secondary text-[11px] shrink-0"
                          >
                            Assign practice on this tag
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            )}
          </div>

          {/* Class Mastery Heat-Map (Unit × Skill) + Export CSV */}
          <div className="hq-card p-5 sm:p-6 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h4 className="font-heading font-semibold text-base">
                  Class Mastery Heat-Map (Unit × Skill)
                </h4>
                <p className="text-xs text-[#6E6468] dark:text-[#A89CA0]">
                  See where the class shines and which units need a quick revision session.
                </p>
              </div>
              <div className="flex items-center gap-2">
                <select
                  value={heatmapLevel}
                  onChange={(e) => setHeatmapLevel(e.target.value)}
                  className="hq-input text-xs"
                >
                  {levels.map((l) => (
                    <option key={l.id} value={l.id}>{l.code}</option>
                  ))}
                </select>
                <button
                  type="button"
                  onClick={() =>
                    downloadCsvFile(
                      `Heinfinity_Mastery_Heatmap_${heatmapLevel}.csv`,
                      exportHeatmapCsv(heatmapLevel, heatmapData)
                    )
                  }
                  className="hq-btn-secondary text-xs shrink-0"
                >
                  <Download className="w-3.5 h-3.5" />
                  Export CSV
                </button>
              </div>
            </div>

            <div className="overflow-x-auto rounded-xl border border-[#EFE5E3] dark:border-[#2E272B]">
              <table className="w-full text-center text-xs">
                <thead className="bg-[#FAF5F4] dark:bg-white/5 text-[#6E6468]">
                  <tr>
                    <th className="py-2.5 px-3 text-left font-medium">Unit</th>
                    {heatmapData.skills.map((sk) => (
                      <th key={sk} className="py-2.5 px-3 font-medium">
                        {sk}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#EFE5E3] dark:divide-[#2E272B]">
                  {heatmapData.units.map((u) => (
                    <tr key={u}>
                      <td className="py-2 px-3 text-left font-semibold">Unit {u}</td>
                      {heatmapData.skills.map((sk) => {
                        const cell = heatmapData.cells.find((c) => c.unitNumber === u && c.skill === sk);
                        const pct = cell?.avgPct ?? null;
                        const cellCls =
                          pct === null
                            ? 'bg-[#FCF8F7] dark:bg-white/5 text-[#A89CA0]'
                            : pct >= 80
                              ? 'bg-[#E8F5EE] text-[#1F6A41] font-semibold'
                              : pct >= 60
                                ? 'bg-[#FFF6E0] text-[#8A5A12] font-semibold'
                                : 'bg-[#FCEBEA] text-[#9E1F19] font-semibold';
                        return (
                          <td key={sk} className={`py-2 px-3 tabular-nums ${cellCls}`}>
                            {pct === null ? '—' : `${pct}%`}
                          </td>
                        );
                      })}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* Printable Quiz Sheet Modal */}
      {printableQuiz && (
        <PrintableQuizSheet quiz={printableQuiz} onClose={() => setPrintableQuiz(null)} />
      )}
    </div>
  );
};
