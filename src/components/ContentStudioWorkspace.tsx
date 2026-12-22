import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Archive,
  BookOpen,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Clock,
  Copy,
  Download,
  Edit3,
  Eye,
  FilePlus2,
  FileText,
  Folder,
  FolderOpen,
  HelpCircle,
  History,
  Layers,
  LayoutTemplate,
  Lock,
  MessageSquare,
  Monitor,
  MoreHorizontal,
  Plus,
  RotateCcw,
  Save,
  Search,
  Send,
  Settings2,
  ShieldCheck,
  Smartphone,
  Sparkles,
  Trash2,
  Undo2,
  Unlock,
  Upload,
  UserCheck,
  Users,
  X,
} from 'lucide-react';
import {
  ClassCohort,
  ContentApprovalDoc,
  ContentLessonDoc,
  ContentStatus,
  ContentVisibilityScope,
  Course,
  Grade,
  ImportJobDoc,
  Level,
  LessonTemplateDoc,
  QuestionBankItem,
  QuestionDifficulty,
  QuestionSkill,
  QuestionType,
  Quiz,
  QuizAttempt,
  ReusableRubric,
  StudioAssessment,
  Submission,
  TestBlueprintDoc,
  UserProfile,
  VersionSnapshot,
} from '../types/hq';
import {
  BUILT_IN_LESSON_TEMPLATES,
  BUILT_IN_TEST_BLUEPRINTS,
  computeLessonChecklist,
  createAssessmentFromBlueprint,
  createBlankLessonBlock,
  createBlankSkillAssessment,
  ensureAllCanonicalLevels,
  getStatusDisplay,
  makeBlockId,
  normalizeLessonRecord,
} from '../utils/contentStudio';
import { auditAndRepairCurriculumMismatches } from '../services/firestoreService';
import { LessonBlockEditor, LessonBlockStudentView } from './LessonBlockEditor';
import { AssessmentStudentRunner, SkillAssessmentEditor } from './SkillAssessmentEditor';
import {
  ContentExportModal,
  ContentImportWizardModal,
  ContentStudioHelpDrawer,
} from './ContentImportExportModals';
import { StarterBankStudioPanel } from './StarterBankStudioPanel';
import { CANONICAL_LEVEL_FILTER_OPTIONS, isSameLevel } from '../utils/sessionLessonResolver';

type SelectedStudioItem =
  | { kind: 'lesson'; id: string }
  | { kind: 'assessment'; id: string }
  | null;

type EditorTab = 'edit' | 'preview' | 'results';

interface ContentStudioWorkspaceProps {
  role: 'owner' | 'admin' | 'teacher';
  isTrustedTeacher?: boolean;
  actor: { uid: string; email: string; displayName: string; role: string };
  levels: Level[];
  courses: Course[];
  classes: ClassCohort[];
  students: UserProfile[];
  teachers?: UserProfile[];
  contentLessons: ContentLessonDoc[];
  assessments: StudioAssessment[];
  lessonTemplates: LessonTemplateDoc[];
  testBlueprints: TestBlueprintDoc[];
  quizzes: Quiz[];
  questionBank: QuestionBankItem[];
  rubrics: ReusableRubric[];
  quizAttempts: QuizAttempt[];
  submissions: Submission[];
  versionHistory: VersionSnapshot[];
  importJobs?: ImportJobDoc[];
  approvals?: ContentApprovalDoc[];
  grades?: Grade[];
  questionDrafts?: QuestionBankItem[];
  allowedPracticeDomains?: string[];
  onSaveLesson: (lesson: ContentLessonDoc, recordVersion?: boolean) => Promise<ContentLessonDoc>;
  onDeleteLessonToTrash: (lesson: ContentLessonDoc) => Promise<void>;
  onSaveAssessment: (
    assessment: StudioAssessment,
    recordVersion?: boolean
  ) => Promise<StudioAssessment>;
  onDeleteAssessmentToTrash: (assessment: StudioAssessment) => Promise<void>;
  onSaveTemplate: (tpl: LessonTemplateDoc) => Promise<LessonTemplateDoc>;
  onDeleteTemplate?: (tplId: string) => Promise<void>;
  onSaveBlueprint: (bp: TestBlueprintDoc) => Promise<TestBlueprintDoc>;
  onImportQuestionsToBank?: (items: QuestionBankItem[]) => Promise<number>;
  onImportQuestionsAndQuizzes?: (
    payload: {
      bankItems: QuestionBankItem[];
      quizzes: Quiz[];
      job: ImportJobDoc;
    },
    onProgress?: (completed: number, total: number, label: string) => void
  ) => Promise<void>;
  onImportLessons?: (
    payload: {
      lessons: ContentLessonDoc[];
      job: ImportJobDoc;
    },
    onProgress?: (completed: number, total: number, label: string) => void
  ) => Promise<void>;
  onSaveApproval?: (approval: ContentApprovalDoc) => Promise<ContentApprovalDoc>;
  onToggleTrustedTeacher?: (teacherUid: string, trusted: boolean) => Promise<void>;
  onOpenLegacyQuiz?: (quizId: string) => void;
  onSaveQuestionDraft?: (draft: QuestionBankItem) => Promise<void>;
  onApproveQuestionDraft?: (draft: QuestionBankItem) => Promise<void>;
  onDeleteQuestionDraft?: (draftId: string) => Promise<void>;
  onEnsureB2LevelAndCourse?: (removeCustomLevelL1?: boolean) => Promise<void>;
  onDeleteLevel?: (levelId: string) => Promise<void>;
  onLogAiUsage?: (feature: string, details: string) => Promise<void>;
  onSavePracticeQuiz?: (quiz: Quiz) => Promise<void>;
  onDeletePracticeQuiz?: (quiz: Quiz) => Promise<void>;
}

const ALL_SKILLS: Array<QuestionSkill | 'Mixed'> = [
  'Reading',
  'Listening',
  'Writing',
  'Speaking',
  'Grammar',
  'Vocabulary',
  'Pronunciation',
  'Mixed',
];

const STATUS_FILTERS: Array<{ value: 'all' | ContentStatus; label: string }> = [
  { value: 'all', label: 'All statuses' },
  { value: 'draft', label: 'Draft' },
  { value: 'waiting_approval', label: 'Waiting for approval' },
  { value: 'published', label: 'Published' },
  { value: 'scheduled', label: 'Scheduled' },
  { value: 'archived', label: 'Archived' },
];

export const ContentStudioWorkspace: React.FC<ContentStudioWorkspaceProps> = ({
  role,
  isTrustedTeacher = false,
  actor,
  levels,
  courses,
  classes,
  students,
  teachers = [],
  contentLessons,
  assessments,
  lessonTemplates,
  testBlueprints,
  quizzes,
  questionBank,
  rubrics,
  quizAttempts,
  submissions,
  versionHistory,
  importJobs = [],
  approvals = [],
  grades = [],
  questionDrafts = [],
  allowedPracticeDomains = [],
  onSaveLesson,
  onDeleteLessonToTrash,
  onSaveAssessment,
  onDeleteAssessmentToTrash,
  onSaveTemplate,
  onDeleteTemplate,
  onSaveBlueprint,
  onImportQuestionsToBank,
  onImportQuestionsAndQuizzes,
  onImportLessons,
  onSaveApproval,
  onToggleTrustedTeacher,
  onOpenLegacyQuiz,
  onSaveQuestionDraft,
  onApproveQuestionDraft,
  onDeleteQuestionDraft,
  onEnsureB2LevelAndCourse,
  onDeleteLevel,
  onLogAiUsage,
  onSavePracticeQuiz,
  onDeletePracticeQuiz,
}) => {
  const isOwnerOrAdmin = role === 'owner' || role === 'admin';
  const canPublishDirectly = isOwnerOrAdmin || isTrustedTeacher;
  const [practiceSetsOpen, setPracticeSetsOpen] = useState(false);

  // B7: Always include all 6 canonical CEFR levels (A1, A2, B1, B1P, B2, C1) so L1-A1 lessons never fall back to A2
  const canonicalLevels = useMemo(() => ensureAllCanonicalLevels(levels), [levels]);
  // B7: Normalize all loaded contentLessons in memory so L1=A1, L2=A2, L3=B1, L4=B1+, L5=B2, L6=C1
  const normalizedContentLessons = useMemo(
    () => contentLessons.map((l) => normalizeLessonRecord(l).item),
    [contentLessons]
  );
  const [curriculumAuditSummary, setCurriculumAuditSummary] = useState<{
    checkedCount: number;
    fixedCount: number;
  } | null>(null);

  // Top bar search & filters
  const [searchQuery, setSearchQuery] = useState('');
  const [levelFilter, setLevelFilter] = useState('all');
  const [unitFilter, setUnitFilter] = useState('all');
  const [skillFilter, setSkillFilter] = useState('all');
  const [typeFilter, setTypeFilter] = useState<'all' | 'lesson' | 'assessment'>('all');
  const [statusFilter, setStatusFilter] = useState<'all' | ContentStatus>('all');
  const [authorFilter, setAuthorFilter] = useState('all');

  // Tree expansion state
  const [expandedNodes, setExpandedNodes] = useState<Record<string, boolean>>({});
  const [selected, setSelected] = useState<SelectedStudioItem>(null);
  const [editorTab, setEditorTab] = useState<EditorTab>('edit');
  const [previewDevice, setPreviewDevice] = useState<'desktop' | 'phone'>('desktop');
  const [previewClassId, setPreviewClassId] = useState<string>('');
  const [previewStudentUid, setPreviewStudentUid] = useState<string>('');
  const [previewStage, setPreviewStage] = useState<'before_class' | 'during_class' | 'after_class'>('during_class');
  const [mobilePanel, setMobilePanel] = useState<'tree' | 'editor' | 'settings'>('editor');

  // Auto-run B7 curriculum mismatch check & repair once on load for Owner/Admin
  const ranAuditRef = useRef(false);
  useEffect(() => {
    if (!isOwnerOrAdmin || ranAuditRef.current) return;
    ranAuditRef.current = true;
    auditAndRepairCurriculumMismatches(actor)
      .then((res) => {
        setCurriculumAuditSummary({
          checkedCount: res.checkedCount,
          fixedCount: res.fixedCount,
        });
      })
      .catch(() => {
        // non-blocking
      });
  }, [isOwnerOrAdmin, actor]);

  // Draft working copy, Undo stack & autosave state
  const [draftLesson, setDraftLesson] = useState<ContentLessonDoc | null>(null);
  const [draftAssessment, setDraftAssessment] = useState<StudioAssessment | null>(null);
  const [undoStack, setUndoStack] = useState<Array<{ kind: 'lesson' | 'assessment'; snapshot: string }>>([]);
  const [undoToast, setUndoToast] = useState<{ label: string; onUndo: () => Promise<void> } | null>(null);
  const undoToastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [saveState, setSaveState] = useState<'idle' | 'saving' | 'saved' | 'error'>('idle');
  const [statusBanner, setStatusBanner] = useState<string | null>(null);
  const autosaveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const dirtyRef = useRef(false);

  // Context menu & modals
  const [contextMenu, setContextMenu] = useState<{
    x: number;
    y: number;
    kind: 'lesson' | 'assessment';
    id: string;
  } | null>(null);
  const [openDotMenuKey, setOpenDotMenuKey] = useState<string | null>(null);
  const [dragPayload, setDragPayload] = useState<{
    kind: 'lesson' | 'assessment';
    id: string;
  } | null>(null);
  const [dragOverUnitKey, setDragOverUnitKey] = useState<string | null>(null);

  const [newLessonModalOpen, setNewLessonModalOpen] = useState(false);
  const [newAssessmentModalOpen, setNewAssessmentModalOpen] = useState(false);
  const [templatesModalOpen, setTemplatesModalOpen] = useState(false);
  const [importModalOpen, setImportModalOpen] = useState(false);
  const [exportModalOpen, setExportModalOpen] = useState(false);
  const [helpDrawerOpen, setHelpDrawerOpen] = useState(false);
  const [approvalsModalOpen, setApprovalsModalOpen] = useState(false);
  const [approvalCommentDrafts, setApprovalCommentDrafts] = useState<Record<string, string>>({});
  const [copyModalItem, setCopyModalItem] = useState<
    | { kind: 'lesson' | 'assessment'; id: string }
    | { kind: 'unit'; levelId: string; courseId: string; unitNumber: number }
    | { kind: 'course'; levelId: string; courseId: string; courseTitle: string }
    | null
  >(null);
  const [renameModalItem, setRenameModalItem] = useState<{
    kind: 'lesson' | 'assessment';
    id: string;
    title: string;
  } | null>(null);
  const [saveTemplateModalOpen, setSaveTemplateModalOpen] = useState(false);
  const [newTemplateName, setNewTemplateName] = useState('');
  const [newTemplateDesc, setNewTemplateDesc] = useState('');

  // AI Question Assistant + Drafts Tray + Quality Check modal state inside Content Studio
  const [aiModalOpen, setAiModalOpen] = useState(false);
  const [aiModalTab, setAiModalTab] = useState<'assistant' | 'drafts' | 'quality'>('assistant');
  const [aiLevelId, setAiLevelId] = useState('B2');
  const [aiUnitNumber, setAiUnitNumber] = useState(2);
  const [aiSkill, setAiSkill] = useState<QuestionSkill>('Grammar');
  const [aiTypes, setAiTypes] = useState<QuestionType[]>(['multiple_choice']);
  const [aiCount, setAiCount] = useState(5);
  const [aiDifficulty, setAiDifficulty] = useState<QuestionDifficulty>('medium');
  const [aiSourceMode, setAiSourceMode] = useState<'topic' | 'grammar' | 'wordlist' | 'passage'>('grammar');
  const [aiSourceText, setAiSourceText] = useState('narrative tenses (past simple, past continuous, past perfect)');
  const [aiLoading, setAiLoading] = useState(false);
  const [aiNotice, setAiNotice] = useState<string | null>(null);
  const [localAiDrafts, setLocalAiDrafts] = useState<QuestionBankItem[]>([]);
  const [editingAiDraftId, setEditingAiDraftId] = useState<string | null>(null);
  const [qualityCheckLoading, setQualityCheckLoading] = useState(false);
  const [qualityFindings, setQualityFindings] = useState<
    Array<{
      questionId: string;
      status: string;
      category?: string;
      issue: string;
      suggestedFix: string;
      patchedPrompt?: string;
      patchedExplanation?: string;
      patchedCorrectLetter?: string;
    }>
  >([]);

  // Combined drafts (Firestore questionDrafts + local session drafts)
  const effectiveAiDrafts = useMemo(() => {
    const map = new Map<string, QuestionBankItem>();
    questionDrafts.forEach((d) => map.set(d.id, d));
    localAiDrafts.forEach((d) => map.set(d.id, d));
    return Array.from(map.values());
  }, [questionDrafts, localAiDrafts]);

  // New item target defaults (prefer B2 whenever available)
  const defaultLevelId = canonicalLevels.find((l) => l.id === 'B2')?.id || canonicalLevels[0]?.id || 'B2';
  const defaultCourseId =
    courses.find((c) => c.levelId === defaultLevelId)?.id || courses[0]?.id || 'course_b2';
  const [newItemLevelId, setNewItemLevelId] = useState(defaultLevelId);
  const [newItemCourseId, setNewItemCourseId] = useState(defaultCourseId);
  const [newItemUnit, setNewItemUnit] = useState(1);

  // Copy to another class/level modal fields
  const [copyTargetLevelId, setCopyTargetLevelId] = useState(defaultLevelId);
  const [copyTargetCourseId, setCopyTargetCourseId] = useState(defaultCourseId);
  const [copyTargetUnit, setCopyTargetUnit] = useState(1);
  const [copyTargetClassIds, setCopyTargetClassIds] = useState<string[]>([]);

  // Tag input
  const [tagDraft, setTagDraft] = useState('');

  // Merge built-in + Firestore custom templates & blueprints
  const allLessonTemplates = useMemo(() => {
    const map = new Map<string, LessonTemplateDoc>();
    BUILT_IN_LESSON_TEMPLATES.forEach((t) => map.set(t.id, t));
    lessonTemplates.forEach((t) => map.set(t.id, t));
    return Array.from(map.values());
  }, [lessonTemplates]);

  const allTestBlueprints = useMemo(() => {
    const map = new Map<string, TestBlueprintDoc>();
    BUILT_IN_TEST_BLUEPRINTS.forEach((bp) => map.set(bp.id, bp));
    testBlueprints.forEach((bp) => map.set(bp.id, bp));
    return Array.from(map.values());
  }, [testBlueprints]);

  // Distinct authors & units for filter dropdowns
  const allAuthors = useMemo(() => {
    const set = new Map<string, string>();
    contentLessons.forEach((l) => set.set(l.authorUid, l.authorName || l.authorUid));
    assessments.forEach((a) => set.set(a.authorUid, a.authorName || a.authorUid));
    return Array.from(set.entries());
  }, [contentLessons, assessments]);

  const allUnitNumbers = useMemo(() => {
    const set = new Set<number>([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
    contentLessons.forEach((l) => set.add(l.unitNumber));
    assessments.forEach((a) => set.add(a.unitNumber));
    return Array.from(set).sort((a, b) => a - b);
  }, [contentLessons, assessments]);

  // Auto-select first item on initial load & expand its branch
  useEffect(() => {
    if (selected) return;
    if (contentLessons.length > 0) {
      const first = contentLessons[0];
      setSelected({ kind: 'lesson', id: first.id });
      setExpandedNodes((prev) => ({
        ...prev,
        [`lvl_${first.levelId}`]: true,
        [`crs_${first.courseId}`]: true,
        [`unit_${first.courseId}_${first.unitNumber}`]: true,
      }));
    } else if (assessments.length > 0) {
      const first = assessments[0];
      setSelected({ kind: 'assessment', id: first.id });
      setExpandedNodes((prev) => ({
        ...prev,
        [`lvl_${first.levelId}`]: true,
        [`crs_${first.courseId}`]: true,
        [`unit_${first.courseId}_${first.unitNumber}`]: true,
      }));
    }
  }, [contentLessons, assessments, selected]);

  // Sync draft copy & clear per-item undo stack when selected item changes
  useEffect(() => {
    dirtyRef.current = false;
    setUndoStack([]);
    if (autosaveTimerRef.current) clearTimeout(autosaveTimerRef.current);
    setSaveState('idle');
    if (!selected) {
      setDraftLesson(null);
      setDraftAssessment(null);
      return;
    }
    if (selected.kind === 'lesson') {
      const found = normalizedContentLessons.find((l) => l.id === selected.id) || null;
      setDraftLesson(found ? { ...found } : null);
      setDraftAssessment(null);
    } else {
      const found = assessments.find((a) => a.id === selected.id) || null;
      setDraftAssessment(found ? { ...found } : null);
      setDraftLesson(null);
    }
  }, [selected?.kind, selected?.id, normalizedContentLessons]);

  // Close context menu on window click
  useEffect(() => {
    const close = () => {
      setContextMenu(null);
      setOpenDotMenuKey(null);
    };
    window.addEventListener('click', close);
    return () => window.removeEventListener('click', close);
  }, []);

  // Determine whether current user can edit selected item
  const isCurrentReadOnly = useMemo(() => {
    if (isOwnerOrAdmin) return false;
    const item = draftLesson || draftAssessment;
    if (!item) return true;
    if (item.locked) return true;
    if (item.authorUid !== actor.uid) return true;
    if (!isTrustedTeacher && (item.status === 'published' || item.status === 'archived')) return true;
    return false;
  }, [isOwnerOrAdmin, isTrustedTeacher, draftLesson, draftAssessment, actor.uid]);

  // Pending approvals queue (items in waiting_approval + explicit approvals docs)
  const pendingApprovalItems = useMemo(() => {
    const list: Array<{
      kind: 'lesson' | 'assessment';
      item: ContentLessonDoc | StudioAssessment;
      approval?: ContentApprovalDoc;
    }> = [];
    contentLessons
      .filter((l) => l.status === 'waiting_approval')
      .forEach((l) => {
        list.push({
          kind: 'lesson',
          item: l,
          approval: approvals.find((a) => a.itemId === l.id),
        });
      });
    assessments
      .filter((a) => a.status === 'waiting_approval')
      .forEach((a) => {
        list.push({
          kind: 'assessment',
          item: a,
          approval: approvals.find((ap) => ap.itemId === a.id),
        });
      });
    return list;
  }, [contentLessons, assessments, approvals]);

  // Helper: check if an item has student submissions or quiz attempts (cannot be deleted — only hidden/archived)
  const itemHasStudentWork = (kind: 'lesson' | 'assessment', id: string): boolean => {
    if (quizAttempts.some((a) => a.quizId === id)) return true;
    const title = (
      kind === 'lesson'
        ? contentLessons.find((l) => l.id === id)?.title
        : assessments.find((a) => a.id === id)?.title
    )?.toLowerCase();
    return submissions.some(
      (s) => s.quizId === id || (title && s.title.toLowerCase().includes(title))
    );
  };

  const showNotice = (msg: string) => {
    setStatusBanner(msg);
    setTimeout(() => {
      setStatusBanner((curr) => (curr === msg ? null : curr));
    }, 4000);
  };

  const triggerUndoToast = (label: string, onUndo: () => Promise<void>) => {
    if (undoToastTimerRef.current) clearTimeout(undoToastTimerRef.current);
    setUndoToast({ label, onUndo });
    undoToastTimerRef.current = setTimeout(() => {
      setUndoToast(null);
    }, 8000);
  };

  // Immediate save helper
  const persistCurrentNow = async (recordVersion = false) => {
    if (isCurrentReadOnly) return;
    if (autosaveTimerRef.current) clearTimeout(autosaveTimerRef.current);
    setSaveState('saving');
    try {
      if (draftLesson) {
        const saved = await onSaveLesson(draftLesson, recordVersion);
        setDraftLesson(saved);
      } else if (draftAssessment) {
        const saved = await onSaveAssessment(draftAssessment, recordVersion);
        setDraftAssessment(saved);
      }
      dirtyRef.current = false;
      setSaveState('saved');
      if (recordVersion) showNotice('Saved with a version history snapshot.');
    } catch {
      setSaveState('error');
    }
  };

  // Undo last in-editor change (Ctrl+Z)
  const handleUndoEdit = async () => {
    if (isCurrentReadOnly || undoStack.length === 0) return;
    const last = undoStack[undoStack.length - 1];
    setUndoStack((prev) => prev.slice(0, -1));
    try {
      const parsed = JSON.parse(last.snapshot);
      if (last.kind === 'lesson') {
        setDraftLesson(parsed);
        await onSaveLesson(parsed, false);
        showNotice('Undid last lesson edit.');
      } else {
        setDraftAssessment(parsed);
        await onSaveAssessment(parsed, false);
        showNotice('Undid last assessment edit.');
      }
    } catch {
      // ignore malformed snapshot
    }
  };

  // Keyboard shortcuts: Ctrl+S save snapshot, Ctrl+Z undo (when not inside a text input)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
        e.preventDefault();
        void persistCurrentNow(true);
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z' && !e.shiftKey) {
        const target = e.target as HTMLElement | null;
        const isTyping =
          target &&
          (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable);
        if (!isTyping && undoStack.length > 0) {
          e.preventDefault();
          void handleUndoEdit();
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  });

  // Debounced autosave triggers (recording undo history)
  const handleLessonDraftChange = (updated: ContentLessonDoc) => {
    if (draftLesson) {
      setUndoStack((prev) => [
        ...prev.slice(-24),
        { kind: 'lesson', snapshot: JSON.stringify(draftLesson) },
      ]);
    }
    setDraftLesson(updated);
    if (isCurrentReadOnly) return;
    dirtyRef.current = true;
    setSaveState('saving');
    if (autosaveTimerRef.current) clearTimeout(autosaveTimerRef.current);
    autosaveTimerRef.current = setTimeout(async () => {
      try {
        await onSaveLesson(updated, false);
        dirtyRef.current = false;
        setSaveState('saved');
      } catch {
        setSaveState('error');
      }
    }, 1100);
  };

  const handleAssessmentDraftChange = (updated: StudioAssessment) => {
    if (draftAssessment) {
      setUndoStack((prev) => [
        ...prev.slice(-24),
        { kind: 'assessment', snapshot: JSON.stringify(draftAssessment) },
      ]);
    }
    setDraftAssessment(updated);
    if (isCurrentReadOnly) return;
    dirtyRef.current = true;
    setSaveState('saving');
    if (autosaveTimerRef.current) clearTimeout(autosaveTimerRef.current);
    autosaveTimerRef.current = setTimeout(async () => {
      try {
        await onSaveAssessment(updated, false);
        dirtyRef.current = false;
        setSaveState('saved');
      } catch {
        setSaveState('error');
      }
    }, 1100);
  };

  // Filtered lessons & assessments
  const filteredLessons = useMemo(() => {
    if (typeFilter === 'assessment') return [];
    const q = searchQuery.trim().toLowerCase();
    return normalizedContentLessons.filter((l) => {
      if (levelFilter !== 'all' && !isSameLevel(l.levelId, levelFilter)) return false;
      if (unitFilter !== 'all' && String(l.unitNumber) !== unitFilter) return false;
      if (skillFilter !== 'all' && l.skill !== skillFilter) return false;
      if (statusFilter !== 'all' && l.status !== statusFilter) return false;
      if (authorFilter !== 'all' && l.authorUid !== authorFilter) return false;
      if (q) {
        const hay = `${l.title} ${l.summary} ${(l.tags || []).join(' ')} ${l.templateName || ''} ${l.levelId} unit ${l.unitNumber} ${l.lessonCode || ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [normalizedContentLessons, typeFilter, searchQuery, levelFilter, unitFilter, skillFilter, statusFilter, authorFilter]);

  const filteredAssessments = useMemo(() => {
    if (typeFilter === 'lesson') return [];
    const q = searchQuery.trim().toLowerCase();
    return assessments.filter((a) => {
      if (levelFilter !== 'all' && !isSameLevel(a.levelId, levelFilter)) return false;
      if (unitFilter !== 'all' && String(a.unitNumber) !== unitFilter) return false;
      if (skillFilter !== 'all' && a.skill !== skillFilter) return false;
      if (statusFilter !== 'all' && a.status !== statusFilter) return false;
      if (authorFilter !== 'all' && a.authorUid !== authorFilter) return false;
      if (q) {
        const hay = `${a.title} ${a.instructions} ${(a.tags || []).join(' ')} ${a.blueprintName || ''} ${a.levelId} unit ${a.unitNumber}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [assessments, typeFilter, searchQuery, levelFilter, unitFilter, skillFilter, statusFilter, authorFilter]);

  // Build hierarchical tree: Level -> Course -> Unit -> Lessons + Assessments + Quizzes
  const treeHierarchy = useMemo(() => {
    const levelList: Level[] = canonicalLevels;
    return levelList
      .filter((lvl) => levelFilter === 'all' || isSameLevel(lvl.id, levelFilter))
      .map((lvl) => {
        const lvlCourses = courses.filter((c) => isSameLevel(c.levelId, lvl.id));
        const effectiveCourses: Course[] =
          lvlCourses.length > 0
            ? lvlCourses
            : [
                {
                  id: lvl.id === 'B2' ? 'course_b2' : `course_${lvl.id.toLowerCase()}`,
                  levelId: lvl.id,
                  title: lvl.id === 'B2' ? 'Empower B2 General English' : `${lvl.name} Course`,
                  courseType: 'Group',
                  durationWeeks: 12,
                  priceMmk: 0,
                  description: '',
                  published: true,
                },
              ];

        const courseNodes = effectiveCourses.map((course) => {
          const courseLessons = filteredLessons.filter(
            (l) => isSameLevel(l.levelId, lvl.id) && (l.courseId === course.id || lvlCourses.length <= 1)
          );
          const courseAssessments = filteredAssessments.filter(
            (a) => isSameLevel(a.levelId, lvl.id) && (a.courseId === course.id || lvlCourses.length <= 1)
          );
          const courseQuizzes = quizzes.filter(
            (qz) =>
              isSameLevel(qz.levelId, lvl.id) &&
              (unitFilter === 'all' || String(qz.unitNumber) === unitFilter) &&
              (!searchQuery.trim() ||
                qz.title.toLowerCase().includes(searchQuery.trim().toLowerCase()))
          );

          const unitSet = new Set<number>();
          courseLessons.forEach((l) => unitSet.add(l.unitNumber));
          courseAssessments.forEach((a) => unitSet.add(a.unitNumber));
          courseQuizzes.forEach((qz) => unitSet.add(qz.unitNumber));

          if (!searchQuery.trim() && statusFilter === 'all') {
            if (lvl.id === 'B2' || courseQuizzes.length > 0) {
              const targetUnits = Math.max(10, Math.min(12, lvl.unitCount || 10));
              for (let u = 1; u <= targetUnits; u += 1) {
                if (unitFilter === 'all' || String(u) === unitFilter) {
                  unitSet.add(u);
                }
              }
            } else if (unitSet.size === 0) {
              unitSet.add(1);
            }
          }

          const units = Array.from(unitSet)
            .sort((a, b) => a - b)
            .map((unitNum) => ({
              unitNumber: unitNum,
              lessons: courseLessons
                .filter((l) => l.unitNumber === unitNum)
                .sort((a, b) => (a.order || 0) - (b.order || 0)),
              assessments: courseAssessments
                .filter((a) => a.unitNumber === unitNum)
                .sort((a, b) => (a.order || 0) - (b.order || 0)),
              linkedQuizzes: courseQuizzes.filter((qz) => qz.unitNumber === unitNum),
            }));

          return { course, units };
        });

        const totalCount = courseNodes.reduce(
          (acc, cn) =>
            acc +
            cn.units.reduce(
              (uAcc, u) => uAcc + u.lessons.length + u.assessments.length + u.linkedQuizzes.length,
              0
            ),
          0
        );

        return { level: lvl, courses: courseNodes, totalCount };
      });
  }, [canonicalLevels, courses, filteredLessons, filteredAssessments, quizzes, levelFilter, unitFilter, searchQuery, statusFilter]);

  const toggleNode = (key: string) => {
    setExpandedNodes((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  const expandOrCollapseAll = (expand: boolean) => {
    const next: Record<string, boolean> = {};
    treeHierarchy.forEach((lvlNode) => {
      next[`lvl_${lvlNode.level.id}`] = expand;
      lvlNode.courses.forEach((cNode) => {
        next[`crs_${cNode.course.id}`] = expand;
        cNode.units.forEach((uNode) => {
          next[`unit_${cNode.course.id}_${uNode.unitNumber}`] = expand;
        });
      });
    });
    setExpandedNodes(next);
  };

  // Create new lesson (blank or from template)
  const createNewLesson = async (template?: LessonTemplateDoc) => {
    const now = new Date().toISOString();
    const courseId =
      courses.find((c) => c.levelId === newItemLevelId)?.id || newItemCourseId || `course_${newItemLevelId.toLowerCase()}`;
    const existingInUnit = contentLessons.filter(
      (l) => l.levelId === newItemLevelId && l.unitNumber === newItemUnit
    );
    const clonedBlocks = template
      ? template.blocks.map((b, idx) => ({ ...b, id: makeBlockId('blk'), order: idx + 1 }))
      : [
          createBlankLessonBlock('goals', 1),
          createBlankLessonBlock('heading', 2, { title: '1. Lead-in', stageLabel: 'Lead-in' }),
          createBlankLessonBlock('text', 3, { stageLabel: 'Lead-in' }),
        ];

    const newLesson: ContentLessonDoc = {
      id: makeBlockId('cl'),
      nodeType: 'lesson',
      levelId: newItemLevelId,
      courseId,
      unitNumber: newItemUnit,
      title: template
        ? `${newItemLevelId} Unit ${newItemUnit} — ${template.name}`
        : `${newItemLevelId} Unit ${newItemUnit} — New Lesson`,
      summary: template?.description || '',
      skill: template?.skill || 'Mixed',
      order: existingInUnit.length + 1,
      status: 'draft',
      templateName: template?.name || '',
      blocks: clonedBlocks,
      visibilityScope: 'all_level',
      assignedClassIds: [],
      assignedStudentIds: [],
      points: 10,
      attemptsAllowed: 0,
      completionRequirement: 'view',
      tags: [newItemLevelId, `Unit ${newItemUnit}`, ...(template ? [template.category] : [])],
      authorUid: actor.uid,
      authorName: actor.displayName || actor.email,
      teacherIds: [actor.uid],
      locked: false,
      createdAt: now,
      updatedAt: now,
    };

    const saved = await onSaveLesson(newLesson, true);
    setExpandedNodes((prev) => ({
      ...prev,
      [`lvl_${saved.levelId}`]: true,
      [`crs_${saved.courseId}`]: true,
      [`unit_${saved.courseId}_${saved.unitNumber}`]: true,
    }));
    setSelected({ kind: 'lesson', id: saved.id });
    setDraftLesson(saved);
    setEditorTab('edit');
    setMobilePanel('editor');
    setNewLessonModalOpen(false);
    showNotice(`Created "${saved.title}"`);
  };

  // Create new assessment (skill or blueprint)
  const createNewAssessment = async (
    opts: { skill?: QuestionSkill; blueprint?: TestBlueprintDoc }
  ) => {
    const courseId =
      courses.find((c) => c.levelId === newItemLevelId)?.id || newItemCourseId || `course_${newItemLevelId.toLowerCase()}`;
    const defaults = {
      levelId: newItemLevelId,
      courseId,
      unitNumber: newItemUnit,
      authorUid: actor.uid,
      authorName: actor.displayName || actor.email,
      teacherIds: [actor.uid],
    };
    const created = opts.blueprint
      ? createAssessmentFromBlueprint(opts.blueprint, defaults)
      : createBlankSkillAssessment(opts.skill || 'Reading', defaults);

    const existingInUnit = assessments.filter(
      (a) => a.levelId === newItemLevelId && a.unitNumber === newItemUnit
    );
    created.order = existingInUnit.length + 1;

    const saved = await onSaveAssessment(created, true);
    setExpandedNodes((prev) => ({
      ...prev,
      [`lvl_${saved.levelId}`]: true,
      [`crs_${saved.courseId}`]: true,
      [`unit_${saved.courseId}_${saved.unitNumber}`]: true,
    }));
    setSelected({ kind: 'assessment', id: saved.id });
    setDraftAssessment(saved);
    setEditorTab('edit');
    setMobilePanel('editor');
    setNewAssessmentModalOpen(false);
    showNotice(`Created "${saved.title}"`);
  };

  // Tree item actions (Duplicate, Rename, Copy to another class/level, Publish/Unpublish, Archive, Delete to Trash)
  const handleDuplicateItem = async (kind: 'lesson' | 'assessment', id: string) => {
    const now = new Date().toISOString();
    if (kind === 'lesson') {
      const src = contentLessons.find((l) => l.id === id);
      if (!src) return;
      const copy: ContentLessonDoc = {
        ...src,
        id: makeBlockId('cl'),
        title: `${src.title} (Copy)`,
        status: 'draft',
        locked: false,
        authorUid: actor.uid,
        authorName: actor.displayName || actor.email,
        blocks: src.blocks.map((b, idx) => ({ ...b, id: makeBlockId('blk'), order: idx + 1 })),
        createdAt: now,
        updatedAt: now,
      };
      const saved = await onSaveLesson(copy, false);
      setSelected({ kind: 'lesson', id: saved.id });
      setDraftLesson(saved);
      showNotice(`Duplicated "${src.title}" as your draft.`);
    } else {
      const src = assessments.find((a) => a.id === id);
      if (!src) return;
      const copy: StudioAssessment = {
        ...src,
        id: makeBlockId('asm'),
        title: `${src.title} (Copy)`,
        status: 'draft',
        locked: false,
        authorUid: actor.uid,
        authorName: actor.displayName || actor.email,
        createdAt: now,
        updatedAt: now,
      };
      const saved = await onSaveAssessment(copy, false);
      setSelected({ kind: 'assessment', id: saved.id });
      setDraftAssessment(saved);
      showNotice(`Duplicated "${src.title}" as your draft.`);
    }
  };

  const handleQuickStatusChange = async (
    kind: 'lesson' | 'assessment',
    id: string,
    nextStatus: ContentStatus
  ) => {
    const now = new Date().toISOString();
    if (kind === 'lesson') {
      const src = contentLessons.find((l) => l.id === id);
      if (!src) return;
      const prevStatus = src.status;
      const saved = await onSaveLesson({ ...src, status: nextStatus }, true);
      if (draftLesson?.id === saved.id) setDraftLesson(saved);
      if (nextStatus === 'waiting_approval' && onSaveApproval) {
        await onSaveApproval({
          id: `apr_${saved.id}`,
          itemKind: 'lesson',
          itemId: saved.id,
          itemTitle: saved.title,
          levelId: saved.levelId,
          unitNumber: saved.unitNumber,
          authorUid: actor.uid,
          authorName: actor.displayName || actor.email,
          status: 'pending',
          submittedAt: now,
        });
      }
      showNotice(`"${saved.title}" is now ${getStatusDisplay(nextStatus).label}.`);
      triggerUndoToast(`Changed "${saved.title}" to ${getStatusDisplay(nextStatus).label}.`, async () => {
        const reverted = await onSaveLesson({ ...saved, status: prevStatus }, false);
        if (draftLesson?.id === reverted.id) setDraftLesson(reverted);
        showNotice(`Restored "${reverted.title}" to ${getStatusDisplay(prevStatus).label}.`);
      });
    } else {
      const src = assessments.find((a) => a.id === id);
      if (!src) return;
      const prevStatus = src.status;
      const saved = await onSaveAssessment({ ...src, status: nextStatus }, true);
      if (draftAssessment?.id === saved.id) setDraftAssessment(saved);
      if (nextStatus === 'waiting_approval' && onSaveApproval) {
        await onSaveApproval({
          id: `apr_${saved.id}`,
          itemKind: 'assessment',
          itemId: saved.id,
          itemTitle: saved.title,
          levelId: saved.levelId,
          unitNumber: saved.unitNumber,
          authorUid: actor.uid,
          authorName: actor.displayName || actor.email,
          status: 'pending',
          submittedAt: now,
        });
      }
      showNotice(`"${saved.title}" is now ${getStatusDisplay(nextStatus).label}.`);
      triggerUndoToast(`Changed "${saved.title}" to ${getStatusDisplay(nextStatus).label}.`, async () => {
        const reverted = await onSaveAssessment({ ...saved, status: prevStatus }, false);
        if (draftAssessment?.id === reverted.id) setDraftAssessment(reverted);
        showNotice(`Restored "${reverted.title}" to ${getStatusDisplay(prevStatus).label}.`);
      });
    }
  };

  const handleTrashItem = async (kind: 'lesson' | 'assessment', id: string) => {
    const hasWork = itemHasStudentWork(kind, id);
    if (kind === 'lesson') {
      const src = contentLessons.find((l) => l.id === id);
      if (!src) return;
      if (hasWork) {
        const archived = await onSaveLesson({ ...src, status: 'archived' }, true);
        if (draftLesson?.id === archived.id) setDraftLesson(archived);
        showNotice(
          `"${src.title}" has student submissions and cannot be deleted — hidden/archived instead so grades stay safe.`
        );
        return;
      }
      await onDeleteLessonToTrash(src);
      if (selected?.kind === 'lesson' && selected.id === id) {
        setSelected(null);
        setDraftLesson(null);
      }
      showNotice(`Moved "${src.title}" to Trash (30-day recovery).`);
      triggerUndoToast(`Moved "${src.title}" to Trash.`, async () => {
        const restored = await onSaveLesson(src, false);
        setSelected({ kind: 'lesson', id: restored.id });
        setDraftLesson(restored);
        showNotice(`Restored "${restored.title}" from Trash.`);
      });
    } else {
      const src = assessments.find((a) => a.id === id);
      if (!src) return;
      if (hasWork) {
        const archived = await onSaveAssessment({ ...src, status: 'archived' }, true);
        if (draftAssessment?.id === archived.id) setDraftAssessment(archived);
        showNotice(
          `"${src.title}" has student attempts/submissions and cannot be deleted — hidden/archived instead so grades stay safe.`
        );
        return;
      }
      await onDeleteAssessmentToTrash(src);
      if (selected?.kind === 'assessment' && selected.id === id) {
        setSelected(null);
        setDraftAssessment(null);
      }
      showNotice(`Moved "${src.title}" to Trash (30-day recovery).`);
      triggerUndoToast(`Moved "${src.title}" to Trash.`, async () => {
        const restored = await onSaveAssessment(src, false);
        setSelected({ kind: 'assessment', id: restored.id });
        setDraftAssessment(restored);
        showNotice(`Restored "${restored.title}" from Trash.`);
      });
    }
  };

  const handleBulkUnitStatus = async (
    levelId: string,
    courseId: string,
    unitNumber: number,
    nextStatus: 'published' | 'draft'
  ) => {
    if (!canPublishDirectly) {
      showNotice('Only Teacher Hein or a Trusted Teacher can publish/unpublish a whole unit.');
      return;
    }
    const unitLessons = contentLessons.filter(
      (l) =>
        l.levelId === levelId &&
        l.courseId === courseId &&
        l.unitNumber === unitNumber &&
        (isOwnerOrAdmin || (!l.locked && l.authorUid === actor.uid))
    );
    const unitAssessments = assessments.filter(
      (a) =>
        a.levelId === levelId &&
        a.courseId === courseId &&
        a.unitNumber === unitNumber &&
        (isOwnerOrAdmin || (!a.locked && a.authorUid === actor.uid))
    );
    const total = unitLessons.length + unitAssessments.length;
    if (total === 0) {
      showNotice(`No editable items in ${levelId} Unit ${unitNumber}.`);
      return;
    }
    const prevLessonStates = unitLessons.map((l) => ({ item: l, prevStatus: l.status }));
    const prevAsmStates = unitAssessments.map((a) => ({ item: a, prevStatus: a.status }));

    for (const l of unitLessons) {
      const saved = await onSaveLesson({ ...l, status: nextStatus }, false);
      if (draftLesson?.id === saved.id) setDraftLesson(saved);
    }
    for (const a of unitAssessments) {
      const saved = await onSaveAssessment({ ...a, status: nextStatus }, false);
      if (draftAssessment?.id === saved.id) setDraftAssessment(saved);
    }
    const actionWord = nextStatus === 'published' ? 'Published' : 'Unpublished';
    showNotice(`${actionWord} ${total} item(s) in ${levelId} Unit ${unitNumber}.`);
    triggerUndoToast(`${actionWord} ${levelId} Unit ${unitNumber} (${total} items).`, async () => {
      for (const p of prevLessonStates) {
        const saved = await onSaveLesson({ ...p.item, status: p.prevStatus }, false);
        if (draftLesson?.id === saved.id) setDraftLesson(saved);
      }
      for (const p of prevAsmStates) {
        const saved = await onSaveAssessment({ ...p.item, status: p.prevStatus }, false);
        if (draftAssessment?.id === saved.id) setDraftAssessment(saved);
      }
      showNotice(`Reverted ${levelId} Unit ${unitNumber} statuses.`);
    });
  };

  const handleApproveOrReject = async (
    kind: 'lesson' | 'assessment',
    item: ContentLessonDoc | StudioAssessment,
    decision: 'approved' | 'rejected'
  ) => {
    if (!isOwnerOrAdmin) return;
    const now = new Date().toISOString();
    const comment = (approvalCommentDrafts[item.id] || '').trim();
    const nextStatus: ContentStatus = decision === 'approved' ? 'published' : 'draft';
    const note =
      comment ||
      (decision === 'approved'
        ? 'Approved and published by Teacher Hein.'
        : 'Returned to draft for quick edits.');

    if (kind === 'lesson') {
      const saved = await onSaveLesson(
        { ...(item as ContentLessonDoc), status: nextStatus, approvalComment: note },
        true
      );
      if (draftLesson?.id === saved.id) setDraftLesson(saved);
    } else {
      const saved = await onSaveAssessment(
        { ...(item as StudioAssessment), status: nextStatus, approvalComment: note },
        true
      );
      if (draftAssessment?.id === saved.id) setDraftAssessment(saved);
    }

    if (onSaveApproval) {
      const existingApr = approvals.find((a) => a.itemId === item.id);
      await onSaveApproval({
        id: existingApr?.id || `apr_${item.id}`,
        itemKind: kind,
        itemId: item.id,
        itemTitle: item.title,
        levelId: item.levelId,
        unitNumber: item.unitNumber,
        authorUid: item.authorUid,
        authorName: item.authorName || item.authorUid,
        status: decision,
        comment: note,
        submittedAt: existingApr?.submittedAt || item.updatedAt || now,
        reviewedAt: now,
        reviewerUid: actor.uid,
        reviewerName: actor.displayName || actor.email,
      });
    }

    setApprovalCommentDrafts((prev) => {
      const next = { ...prev };
      delete next[item.id];
      return next;
    });
    showNotice(
      decision === 'approved'
        ? `Approved and published "${item.title}".`
        : `Returned "${item.title}" to Draft with your comment.`
    );
  };

  const handleCreateDifferentiatedVersion = async () => {
    const now = new Date().toISOString();
    const currentLabel = activeSettingsItem?.differentiationGroup?.trim();
    const nextGroupLabel = currentLabel ? `${currentLabel} — Variant B` : 'Group B (Support / Extension)';
    if (draftLesson) {
      const copy: ContentLessonDoc = {
        ...draftLesson,
        id: makeBlockId('cl'),
        title: `${draftLesson.title} (${nextGroupLabel})`,
        differentiationGroup: nextGroupLabel,
        visibilityScope: 'chosen_classes',
        status: 'draft',
        locked: false,
        releaseAt: '',
        dueAt: '',
        closeAt: '',
        authorUid: actor.uid,
        authorName: actor.displayName || actor.email,
        blocks: draftLesson.blocks.map((b, idx) => ({ ...b, id: makeBlockId('blk'), order: idx + 1 })),
        createdAt: now,
        updatedAt: now,
      };
      const saved = await onSaveLesson(copy, false);
      setSelected({ kind: 'lesson', id: saved.id });
      setDraftLesson(saved);
      showNotice(`Created differentiated version "${saved.title}". Choose its group/students in Settings.`);
    } else if (draftAssessment) {
      const copy: StudioAssessment = {
        ...draftAssessment,
        id: makeBlockId('asm'),
        title: `${draftAssessment.title} (${nextGroupLabel})`,
        differentiationGroup: nextGroupLabel,
        visibilityScope: 'chosen_classes',
        status: 'draft',
        locked: false,
        releaseAt: '',
        dueAt: '',
        closeAt: '',
        authorUid: actor.uid,
        authorName: actor.displayName || actor.email,
        createdAt: now,
        updatedAt: now,
      };
      const saved = await onSaveAssessment(copy, false);
      setSelected({ kind: 'assessment', id: saved.id });
      setDraftAssessment(saved);
      showNotice(`Created differentiated version "${saved.title}". Choose its group/students in Settings.`);
    }
  };

  const handleDropOnUnit = async (targetLevelId: string, targetCourseId: string, targetUnit: number) => {
    setDragOverUnitKey(null);
    if (!dragPayload) return;
    if (dragPayload.kind === 'lesson') {
      const src = contentLessons.find((l) => l.id === dragPayload.id);
      if (!src) return;
      if (!isOwnerOrAdmin && (src.locked || src.authorUid !== actor.uid)) {
        showNotice('Only Teacher Hein or the lesson author can move this item.');
        setDragPayload(null);
        return;
      }
      const saved = await onSaveLesson(
        { ...src, levelId: targetLevelId, courseId: targetCourseId, unitNumber: targetUnit },
        false
      );
      if (draftLesson?.id === saved.id) setDraftLesson(saved);
      showNotice(`Moved "${saved.title}" to ${targetLevelId} Unit ${targetUnit}.`);
    } else {
      const src = assessments.find((a) => a.id === dragPayload.id);
      if (!src) return;
      if (!isOwnerOrAdmin && (src.locked || src.authorUid !== actor.uid)) {
        showNotice('Only Teacher Hein or the assessment author can move this item.');
        setDragPayload(null);
        return;
      }
      const saved = await onSaveAssessment(
        { ...src, levelId: targetLevelId, courseId: targetCourseId, unitNumber: targetUnit },
        false
      );
      if (draftAssessment?.id === saved.id) setDraftAssessment(saved);
      showNotice(`Moved "${saved.title}" to ${targetLevelId} Unit ${targetUnit}.`);
    }
    setDragPayload(null);
  };

  const handleCopyToAnotherConfirm = async () => {
    if (!copyModalItem) return;
    const now = new Date().toISOString();
    const targetCourse =
      courses.find((c) => c.levelId === copyTargetLevelId)?.id || copyTargetCourseId;
    const scope: ContentVisibilityScope =
      copyTargetClassIds.length > 0 ? 'chosen_classes' : 'all_level';

    if (copyModalItem.kind === 'lesson') {
      const src = contentLessons.find((l) => l.id === copyModalItem.id);
      if (!src) return;
      const copy: ContentLessonDoc = {
        ...src,
        id: makeBlockId('cl'),
        levelId: copyTargetLevelId,
        courseId: targetCourse,
        unitNumber: copyTargetUnit,
        visibilityScope: scope,
        assignedClassIds: copyTargetClassIds,
        status: 'draft',
        locked: false,
        releaseAt: '',
        dueAt: '',
        closeAt: '',
        blocks: src.blocks.map((b, idx) => ({ ...b, id: makeBlockId('blk'), order: idx + 1 })),
        authorUid: actor.uid,
        authorName: actor.displayName || actor.email,
        createdAt: now,
        updatedAt: now,
      };
      const saved = await onSaveLesson(copy, false);
      setSelected({ kind: 'lesson', id: saved.id });
      setDraftLesson(saved);
      showNotice(`Copied "${src.title}" to ${copyTargetLevelId} Unit ${copyTargetUnit} (dates reset).`);
    } else if (copyModalItem.kind === 'assessment') {
      const src = assessments.find((a) => a.id === copyModalItem.id);
      if (!src) return;
      const copy: StudioAssessment = {
        ...src,
        id: makeBlockId('asm'),
        levelId: copyTargetLevelId,
        courseId: targetCourse,
        unitNumber: copyTargetUnit,
        visibilityScope: scope,
        assignedClassIds: copyTargetClassIds,
        status: 'draft',
        locked: false,
        releaseAt: '',
        dueAt: '',
        closeAt: '',
        authorUid: actor.uid,
        authorName: actor.displayName || actor.email,
        createdAt: now,
        updatedAt: now,
      };
      const saved = await onSaveAssessment(copy, false);
      setSelected({ kind: 'assessment', id: saved.id });
      setDraftAssessment(saved);
      showNotice(`Copied "${src.title}" to ${copyTargetLevelId} Unit ${copyTargetUnit} (dates reset).`);
    } else if (copyModalItem.kind === 'unit') {
      const unitLessons = contentLessons.filter(
        (l) =>
          l.levelId === copyModalItem.levelId &&
          l.courseId === copyModalItem.courseId &&
          l.unitNumber === copyModalItem.unitNumber
      );
      const unitAssessments = assessments.filter(
        (a) =>
          a.levelId === copyModalItem.levelId &&
          a.courseId === copyModalItem.courseId &&
          a.unitNumber === copyModalItem.unitNumber
      );
      for (const src of unitLessons) {
        await onSaveLesson(
          {
            ...src,
            id: makeBlockId('cl'),
            levelId: copyTargetLevelId,
            courseId: targetCourse,
            unitNumber: copyTargetUnit,
            visibilityScope: scope,
            assignedClassIds: copyTargetClassIds,
            status: 'draft',
            locked: false,
            releaseAt: '',
            dueAt: '',
            closeAt: '',
            blocks: src.blocks.map((b, idx) => ({ ...b, id: makeBlockId('blk'), order: idx + 1 })),
            authorUid: actor.uid,
            authorName: actor.displayName || actor.email,
            createdAt: now,
            updatedAt: now,
          },
          false
        );
      }
      for (const src of unitAssessments) {
        await onSaveAssessment(
          {
            ...src,
            id: makeBlockId('asm'),
            levelId: copyTargetLevelId,
            courseId: targetCourse,
            unitNumber: copyTargetUnit,
            visibilityScope: scope,
            assignedClassIds: copyTargetClassIds,
            status: 'draft',
            locked: false,
            releaseAt: '',
            dueAt: '',
            closeAt: '',
            authorUid: actor.uid,
            authorName: actor.displayName || actor.email,
            createdAt: now,
            updatedAt: now,
          },
          false
        );
      }
      showNotice(
        `Copied Unit ${copyModalItem.unitNumber} (${unitLessons.length} lessons, ${unitAssessments.length} assessments) to ${copyTargetLevelId} Unit ${copyTargetUnit} with dates reset.`
      );
    } else if (copyModalItem.kind === 'course') {
      const courseLessons = contentLessons.filter(
        (l) => l.levelId === copyModalItem.levelId && l.courseId === copyModalItem.courseId
      );
      const courseAssessments = assessments.filter(
        (a) => a.levelId === copyModalItem.levelId && a.courseId === copyModalItem.courseId
      );
      for (const src of courseLessons) {
        await onSaveLesson(
          {
            ...src,
            id: makeBlockId('cl'),
            levelId: copyTargetLevelId,
            courseId: targetCourse,
            visibilityScope: scope,
            assignedClassIds: copyTargetClassIds,
            status: 'draft',
            locked: false,
            releaseAt: '',
            dueAt: '',
            closeAt: '',
            blocks: src.blocks.map((b, idx) => ({ ...b, id: makeBlockId('blk'), order: idx + 1 })),
            authorUid: actor.uid,
            authorName: actor.displayName || actor.email,
            createdAt: now,
            updatedAt: now,
          },
          false
        );
      }
      for (const src of courseAssessments) {
        await onSaveAssessment(
          {
            ...src,
            id: makeBlockId('asm'),
            levelId: copyTargetLevelId,
            courseId: targetCourse,
            visibilityScope: scope,
            assignedClassIds: copyTargetClassIds,
            status: 'draft',
            locked: false,
            releaseAt: '',
            dueAt: '',
            closeAt: '',
            authorUid: actor.uid,
            authorName: actor.displayName || actor.email,
            createdAt: now,
            updatedAt: now,
          },
          false
        );
      }
      showNotice(
        `Copied full course "${copyModalItem.courseTitle}" (${courseLessons.length} lessons, ${courseAssessments.length} assessments) to ${copyTargetLevelId} with all dates reset.`
      );
    }

    setCopyModalItem(null);
    setCopyTargetClassIds([]);
  };

  const handleRenameConfirm = async () => {
    if (!renameModalItem || !renameModalItem.title.trim()) return;
    if (renameModalItem.kind === 'lesson') {
      const src = contentLessons.find((l) => l.id === renameModalItem.id);
      if (src) {
        const saved = await onSaveLesson({ ...src, title: renameModalItem.title.trim() }, false);
        if (draftLesson?.id === saved.id) setDraftLesson(saved);
      }
    } else {
      const src = assessments.find((a) => a.id === renameModalItem.id);
      if (src) {
        const saved = await onSaveAssessment({ ...src, title: renameModalItem.title.trim() }, false);
        if (draftAssessment?.id === saved.id) setDraftAssessment(saved);
      }
    }
    setRenameModalItem(null);
    showNotice('Renamed item.');
  };

  // Export selected item or filtered tree as JSON backup
  const handleExportJson = () => {
    const payload = draftLesson
      ? { exportedAt: new Date().toISOString(), type: 'content_lesson', item: draftLesson }
      : draftAssessment
        ? { exportedAt: new Date().toISOString(), type: 'studio_assessment', item: draftAssessment }
        : {
            exportedAt: new Date().toISOString(),
            type: 'content_studio_bundle',
            lessons: filteredLessons,
            assessments: filteredAssessments,
          };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `heinfinity-content-${draftLesson?.id || draftAssessment?.id || 'export'}.json`;
    a.click();
    URL.revokeObjectURL(url);
    showNotice('Exported Content Studio JSON backup.');
  };

  // Version history for currently selected item
  const currentItemId = draftLesson?.id || draftAssessment?.id || '';
  const currentVersions = useMemo(
    () =>
      versionHistory
        .filter((v) => v.entityId === currentItemId)
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
    [versionHistory, currentItemId]
  );

  const handleRestoreVersion = async (ver: VersionSnapshot) => {
    if (isCurrentReadOnly) return;
    try {
      const parsed = JSON.parse(ver.snapshotJson);
      if (draftLesson && parsed.blocks) {
        const restored = await onSaveLesson({ ...parsed, id: draftLesson.id }, true);
        setDraftLesson(restored);
        showNotice(`Restored version from ${new Date(ver.createdAt).toLocaleString()}.`);
      } else if (draftAssessment && parsed.sections) {
        const restored = await onSaveAssessment({ ...parsed, id: draftAssessment.id }, true);
        setDraftAssessment(restored);
        showNotice(`Restored version from ${new Date(ver.createdAt).toLocaleString()}.`);
      }
    } catch {
      showNotice('Could not parse that version snapshot.');
    }
  };

  // Results tab metrics for selected item
  const currentAttempts = useMemo(() => {
    if (!currentItemId) return [];
    return quizAttempts.filter((a) => a.quizId === currentItemId);
  }, [quizAttempts, currentItemId]);

  const currentSubmissions = useMemo(() => {
    if (!currentItemId) return [];
    const title = (draftLesson?.title || draftAssessment?.title || '').toLowerCase();
    return submissions.filter(
      (s) => s.quizId === currentItemId || (title && s.title.toLowerCase().includes(title))
    );
  }, [submissions, currentItemId, draftLesson?.title, draftAssessment?.title]);

  // All studio items for Prerequisite dropdown
  const prerequisiteOptions = useMemo(() => {
    const list: Array<{ id: string; label: string }> = [];
    contentLessons.forEach((l) => {
      if (l.id !== currentItemId) list.push({ id: l.id, label: `Lesson: ${l.title}` });
    });
    assessments.forEach((a) => {
      if (a.id !== currentItemId) list.push({ id: a.id, label: `Assessment: ${a.title}` });
    });
    return list;
  }, [contentLessons, assessments, currentItemId]);

  // Shared right-panel settings updater
  const activeSettingsItem = draftLesson || draftAssessment;
  const updateActiveSettings = (
    patch: Partial<
      Pick<
        ContentLessonDoc,
        | 'status'
        | 'visibilityScope'
        | 'assignedClassIds'
        | 'assignedStudentIds'
        | 'releaseAt'
        | 'dueAt'
        | 'closeAt'
        | 'points'
        | 'attemptsAllowed'
        | 'prerequisiteItemId'
        | 'prerequisiteLabel'
        | 'prerequisiteMinPct'
        | 'prerequisiteOverrides'
        | 'differentiationGroup'
        | 'completionRequirement'
        | 'completionMinPct'
        | 'tags'
        | 'locked'
        | 'levelId'
        | 'unitNumber'
        | 'skill'
      >
    >
  ) => {
    if (isCurrentReadOnly) return;
    if (draftLesson) {
      handleLessonDraftChange({ ...draftLesson, ...patch });
    } else if (draftAssessment) {
      handleAssessmentDraftChange({ ...draftAssessment, ...patch });
    }
  };

  const renderItemContextMenu = (kind: 'lesson' | 'assessment', id: string) => {
    const item =
      kind === 'lesson'
        ? contentLessons.find((l) => l.id === id)
        : assessments.find((a) => a.id === id);
    if (!item) return null;
    const canModify = isOwnerOrAdmin || (!item.locked && item.authorUid === actor.uid);
    const hasWork = itemHasStudentWork(kind, id);

    return (
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-60 rounded-2xl border border-[#EFE5E3] dark:border-[#342C30] bg-white dark:bg-[#1F1A1D] shadow-xl py-1.5 text-xs z-50"
      >
        <button
          type="button"
          onClick={() => {
            setNewItemLevelId(item.levelId);
            setNewItemCourseId(item.courseId);
            setNewItemUnit(item.unitNumber);
            setNewLessonModalOpen(true);
            setContextMenu(null);
            setOpenDotMenuKey(null);
          }}
          className="w-full text-left px-3 py-2 hover:bg-[#FAF5F4] dark:hover:bg-white/5 flex items-center gap-2 cursor-pointer"
        >
          <Plus className="w-3.5 h-3.5 text-[#8A1F31]" /> Add lesson to Unit {item.unitNumber}
        </button>
        {canModify && (
          <button
            type="button"
            onClick={() => {
              setRenameModalItem({ kind, id, title: item.title });
              setContextMenu(null);
              setOpenDotMenuKey(null);
            }}
            className="w-full text-left px-3 py-2 hover:bg-[#FAF5F4] dark:hover:bg-white/5 flex items-center gap-2 cursor-pointer"
          >
            <Edit3 className="w-3.5 h-3.5" /> Rename
          </button>
        )}
        <button
          type="button"
          onClick={() => {
            void handleDuplicateItem(kind, id);
            setContextMenu(null);
            setOpenDotMenuKey(null);
          }}
          className="w-full text-left px-3 py-2 hover:bg-[#FAF5F4] dark:hover:bg-white/5 flex items-center gap-2 cursor-pointer"
        >
          <Copy className="w-3.5 h-3.5" /> Duplicate
        </button>
        <button
          type="button"
          onClick={() => {
            setCopyTargetLevelId(item.levelId);
            setCopyTargetCourseId(item.courseId);
            setCopyTargetUnit(item.unitNumber);
            setCopyTargetClassIds([]);
            setCopyModalItem({ kind, id });
            setContextMenu(null);
            setOpenDotMenuKey(null);
          }}
          className="w-full text-left px-3 py-2 hover:bg-[#FAF5F4] dark:hover:bg-white/5 flex items-center gap-2 cursor-pointer"
        >
          <Layers className="w-3.5 h-3.5" /> Copy to another class or level
        </button>
        <div className="my-1 border-t border-[#EFE5E3] dark:border-[#2E272B]" />
        {canPublishDirectly && canModify ? (
          <>
            <button
              type="button"
              onClick={() => {
                void handleQuickStatusChange(
                  kind,
                  id,
                  item.status === 'published' ? 'draft' : 'published'
                );
                setContextMenu(null);
                setOpenDotMenuKey(null);
              }}
              className="w-full text-left px-3 py-2 hover:bg-[#FAF5F4] dark:hover:bg-white/5 flex items-center gap-2 cursor-pointer text-[#1E633D] dark:text-[#7BE0A8]"
            >
              <CheckCircle2 className="w-3.5 h-3.5" />
              {item.status === 'published' ? 'Unpublish (back to Draft)' : 'Publish now'}
            </button>
            <button
              type="button"
              onClick={() => {
                void handleQuickStatusChange(kind, id, 'archived');
                setContextMenu(null);
                setOpenDotMenuKey(null);
              }}
              className="w-full text-left px-3 py-2 hover:bg-[#FAF5F4] dark:hover:bg-white/5 flex items-center gap-2 cursor-pointer"
            >
              <Archive className="w-3.5 h-3.5" /> Hide / Archive
            </button>
          </>
        ) : (
          canModify && (
            <button
              type="button"
              onClick={() => {
                void handleQuickStatusChange(kind, id, 'waiting_approval');
                setContextMenu(null);
                setOpenDotMenuKey(null);
              }}
              className="w-full text-left px-3 py-2 hover:bg-[#FAF5F4] dark:hover:bg-white/5 flex items-center gap-2 cursor-pointer text-[#9A5B13]"
            >
              <Send className="w-3.5 h-3.5" /> Submit for approval
            </button>
          )
        )}
        {canModify && (
          <button
            type="button"
            onClick={() => {
              void handleTrashItem(kind, id);
              setContextMenu(null);
              setOpenDotMenuKey(null);
            }}
            className="w-full text-left px-3 py-2 hover:bg-[#FDECEC] text-[#C4342D] flex items-center gap-2 cursor-pointer"
          >
            {hasWork ? (
              <>
                <Archive className="w-3.5 h-3.5" /> Hide / Archive (has grades)
              </>
            ) : (
              <>
                <Trash2 className="w-3.5 h-3.5" /> Delete (to Trash)
              </>
            )}
          </button>
        )}
      </div>
    );
  };

  const checklist = draftLesson ? computeLessonChecklist(draftLesson) : null;

  return (
    <div className="space-y-4">
      {/* Top Studio Bar */}
      <div className="rounded-2xl border border-[#EFE5E3] dark:border-[#2E272B] bg-white dark:bg-[#1F1A1D] p-3.5 space-y-3 shadow-[0_1px_2px_rgba(31,26,28,0.03)]">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-lg font-semibold text-[#1F1A1C] dark:text-[#F4EDEF]">
                Content Studio
              </h2>
              <span className="text-xs text-[#6E6468] dark:text-[#A99EA2]">
                {contentLessons.length} lessons · {assessments.length} assessments · {quizzes.length} practice sets
              </span>
              {!isOwnerOrAdmin && isTrustedTeacher && (
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-[#EEF7F1] text-[#1E633D] text-[11px] font-semibold">
                  <ShieldCheck className="w-3 h-3" /> Trusted teacher (direct publish)
                </span>
              )}
            </div>
            <p className="text-xs text-[#6E6468] dark:text-[#A99EA2]">
              {isOwnerOrAdmin
                ? 'One workspace to build lessons, 4-skill assessments, starter practice sets, CSV/Excel imports, and approvals across every level.'
                : isTrustedTeacher
                  ? 'Build lessons, manage practice sets, import CSV/Excel sheets, and publish your own drafts directly as a Trusted Teacher.'
                  : 'Build lesson drafts and assessments for your classes, then submit for Teacher Hein to publish.'}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setPracticeSetsOpen((prev) => !prev)}
              className={
                practiceSetsOpen
                  ? 'hq-btn-primary text-xs'
                  : 'hq-btn-secondary text-xs border-[#8A1F31]/30 text-[#8A1F31] dark:text-[#F4A6B4]'
              }
            >
              <Layers className="w-3.5 h-3.5" />
              {practiceSetsOpen
                ? '← Back to Lesson Tree'
                : `Practice Sets (${quizzes.length})`}
            </button>
            <button
              type="button"
              onClick={() => setNewLessonModalOpen(true)}
              className="hq-btn-primary text-xs"
            >
              <Plus className="w-3.5 h-3.5" /> New lesson
            </button>
            <button
              type="button"
              onClick={() => setNewAssessmentModalOpen(true)}
              className="hq-btn-secondary text-xs"
            >
              <FilePlus2 className="w-3.5 h-3.5" /> New assessment
            </button>
            <button
              type="button"
              onClick={() => setImportModalOpen(true)}
              className="hq-btn-secondary text-xs"
            >
              <Upload className="w-3.5 h-3.5" /> Import
            </button>
            <button
              type="button"
              onClick={() => setExportModalOpen(true)}
              className="hq-btn-secondary text-xs"
            >
              <Download className="w-3.5 h-3.5" /> Export
            </button>
            <button
              type="button"
              onClick={() => {
                if (levels.some((l) => l.id === 'B2')) {
                  setNewItemLevelId('B2');
                  const b2Course = courses.find((c) => c.levelId === 'B2');
                  if (b2Course) setNewItemCourseId(b2Course.id);
                }
                setTemplatesModalOpen(true);
              }}
              className="hq-btn-secondary text-xs"
            >
              <LayoutTemplate className="w-3.5 h-3.5" /> Templates
            </button>
            <button
              type="button"
              onClick={() => {
                setAiModalTab('assistant');
                setAiModalOpen(true);
              }}
              className="hq-btn-secondary text-xs"
            >
              <Sparkles className="w-3.5 h-3.5 text-[#8A1F31]" /> AI Question Assistant
              {effectiveAiDrafts.length > 0 && (
                <span className="ml-1 px-1.5 py-0.5 rounded-md bg-[#8A1F31] text-white text-[10px] font-bold tabular-nums">
                  {effectiveAiDrafts.length}
                </span>
              )}
            </button>
            <button
              type="button"
              onClick={() => {
                setAiModalTab('quality');
                setAiModalOpen(true);
              }}
              className="hq-btn-secondary text-xs"
            >
              <ShieldCheck className="w-3.5 h-3.5 text-[#1E633D]" /> Quality check
            </button>
            {isOwnerOrAdmin && (
              <button
                type="button"
                onClick={() => setApprovalsModalOpen(true)}
                className={`hq-btn-secondary text-xs relative ${
                  pendingApprovalItems.length > 0
                    ? 'border-[#D97706]/50 text-[#9A5B13] bg-[#FFF6E0]/60'
                    : ''
                }`}
              >
                <UserCheck className="w-3.5 h-3.5" /> Approvals
                {pendingApprovalItems.length > 0 && (
                  <span className="ml-1 px-1.5 py-0.2 rounded-md bg-[#D97706] text-white text-[10px] font-bold tabular-nums">
                    {pendingApprovalItems.length}
                  </span>
                )}
              </button>
            )}
            <button
              type="button"
              onClick={() => setHelpDrawerOpen(true)}
              className="hq-btn-secondary text-xs"
              title="Shortcuts, roles & CSV rules"
            >
              <HelpCircle className="w-3.5 h-3.5" /> Help
            </button>
          </div>
        </div>

        {/* Search + 6 Readable Filters (never truncated) */}
        {!practiceSetsOpen && (
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative flex-1 min-w-[240px]">
            <Search className="w-3.5 h-3.5 text-[#9A8F93] absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search lessons, assessments, quizzes, tags, templates…"
              className="hq-input text-xs pl-8 w-full"
            />
          </div>
          <select
            value={levelFilter}
            onChange={(e) => setLevelFilter(e.target.value)}
            className="hq-input text-xs w-auto min-w-[164px]"
            aria-label="Filter by level"
          >
            {CANONICAL_LEVEL_FILTER_OPTIONS.map((opt) => (
              <option key={opt.value} value={opt.value === 'ALL' ? 'all' : opt.value}>
                {opt.fullLabel}
              </option>
            ))}
          </select>
          <select
            value={unitFilter}
            onChange={(e) => setUnitFilter(e.target.value)}
            className="hq-input text-xs w-auto min-w-[126px]"
            aria-label="Filter by unit"
          >
            <option value="all">All units</option>
            {allUnitNumbers.map((u) => (
              <option key={u} value={String(u)}>
                Unit {u}
              </option>
            ))}
          </select>
          <select
            value={skillFilter}
            onChange={(e) => setSkillFilter(e.target.value)}
            className="hq-input text-xs w-auto min-w-[132px]"
            aria-label="Filter by skill"
          >
            <option value="all">All skills</option>
            {ALL_SKILLS.map((sk) => (
              <option key={sk} value={sk}>
                {sk}
              </option>
            ))}
          </select>
          <select
            value={typeFilter}
            onChange={(e) => setTypeFilter(e.target.value as 'all' | 'lesson' | 'assessment')}
            className="hq-input text-xs w-auto min-w-[132px]"
            aria-label="Filter by type"
          >
            <option value="all">All types</option>
            <option value="lesson">Lessons</option>
            <option value="assessment">Assessments</option>
          </select>
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value as 'all' | ContentStatus)}
            className="hq-input text-xs w-auto min-w-[144px]"
            aria-label="Filter by status"
          >
            {STATUS_FILTERS.map((sf) => (
              <option key={sf.value} value={sf.value}>
                {sf.label}
              </option>
            ))}
          </select>
          <select
            value={authorFilter}
            onChange={(e) => setAuthorFilter(e.target.value)}
            className="hq-input text-xs w-auto min-w-[136px]"
            aria-label="Filter by author"
          >
            <option value="all">All authors</option>
            {allAuthors.map(([uid, name]) => (
              <option key={uid} value={uid}>
                {name}
              </option>
            ))}
          </select>
        </div>
        )}

        {statusBanner && (
          <div className="px-3 py-2 rounded-xl bg-[#EEF7F1] dark:bg-[#193024] border border-[#2E8B57]/30 text-xs text-[#1E633D] dark:text-[#86E0AF] flex items-center justify-between gap-2">
            <span>{statusBanner}</span>
            <button type="button" onClick={() => setStatusBanner(null)} className="cursor-pointer">
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}
      </div>

      {practiceSetsOpen ? (
        <StarterBankStudioPanel
          role={role}
          levels={levels}
          classes={classes}
          quizzes={quizzes}
          onSaveQuiz={async (updatedQuiz) => {
            if (onSavePracticeQuiz) {
              await onSavePracticeQuiz(updatedQuiz);
              setStatusBanner(`Saved practice set "${updatedQuiz.title}".`);
            } else {
              setStatusBanner('Practice set save handler is not connected in this view.');
            }
          }}
          onDeleteQuiz={
            onDeletePracticeQuiz
              ? async (quiz) => {
                  await onDeletePracticeQuiz(quiz);
                  setStatusBanner(`Deleted practice set "${quiz.title}".`);
                }
              : undefined
          }
          onNotify={(msg) => setStatusBanner(msg)}
        />
      ) : (
      <>
      {/* Mobile Panel Switcher */}
      <div className="flex lg:hidden rounded-xl border border-[#EFE5E3] dark:border-[#2E272B] bg-white dark:bg-[#1F1A1D] p-1 gap-1">
        {(
          [
            { id: 'tree', label: 'Course tree' },
            { id: 'editor', label: 'Editor' },
            { id: 'settings', label: 'Settings' },
          ] as const
        ).map((tab) => (
          <button
            key={tab.id}
            type="button"
            onClick={() => setMobilePanel(tab.id)}
            className={`flex-1 py-2 rounded-lg text-xs font-medium cursor-pointer ${
              mobilePanel === tab.id
                ? 'bg-[#8A1F31] text-white'
                : 'text-[#6E6468] dark:text-[#A99EA2]'
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {/* Three-Panel Explorer Layout */}
      <div className="grid grid-cols-1 lg:grid-cols-[270px_minmax(0,1fr)_285px] gap-4 items-start">
        {/* LEFT PANEL: Course Tree */}
        <aside
          className={`${
            mobilePanel === 'tree' ? 'block' : 'hidden'
          } lg:block rounded-2xl border border-[#EFE5E3] dark:border-[#2E272B] bg-white dark:bg-[#1F1A1D] overflow-hidden`}
        >
          <div className="px-3.5 py-2.5 border-b border-[#EFE5E3] dark:border-[#2E272B] flex items-center justify-between gap-2 bg-[#FCF8F7] dark:bg-[#181417]">
            <span className="text-xs font-semibold text-[#1F1A1C] dark:text-[#F4EDEF]">
              Course tree
            </span>
            <div className="flex items-center gap-1.5 text-[11px] text-[#6E6468]">
              <button
                type="button"
                onClick={() => expandOrCollapseAll(true)}
                className="hover:text-[#8A1F31] cursor-pointer"
              >
                Expand
              </button>
              <span>·</span>
              <button
                type="button"
                onClick={() => expandOrCollapseAll(false)}
                className="hover:text-[#8A1F31] cursor-pointer"
              >
                Collapse
              </button>
            </div>
          </div>

          <div className="p-2 max-h-[78vh] overflow-y-auto space-y-1 text-xs">
            {isOwnerOrAdmin &&
              (levels.some((l) => l.id === 'L1') || !levels.some((l) => l.id === 'B2')) && (
                <div className="mb-2 p-2.5 rounded-xl bg-[#FFF6E0] dark:bg-[#2B2112] border border-[#D97706]/35 space-y-1.5">
                  <div className="text-[11px] font-semibold text-[#9A5B13] dark:text-[#FBBF24]">
                    {levels.some((l) => l.id === 'L1')
                      ? 'Found placeholder "L1 — Custom Level L1"'
                      : 'Setup B2 Upper-Intermediate'}
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {onEnsureB2LevelAndCourse && (
                      <button
                        type="button"
                        onClick={async () => {
                          await onEnsureB2LevelAndCourse(true);
                          setNewItemLevelId('B2');
                          setNewItemCourseId('course_b2');
                          setExpandedNodes((prev) => ({
                            ...prev,
                            lvl_B2: true,
                            crs_course_b2: true,
                            unit_course_b2_1: true,
                          }));
                          showNotice(
                            'Replaced Custom Level L1 with B2 — B2 Upper-Intermediate (Empower B2 General English, Units 1–10).'
                          );
                        }}
                        className="px-2 py-1 rounded-lg bg-[#8A1F31] text-white text-[10px] font-semibold cursor-pointer"
                      >
                        Rename L1 → B2 (Empower B2 Units 1–10)
                      </button>
                    )}
                    {levels.some((l) => l.id === 'L1') && onDeleteLevel && (
                      <button
                        type="button"
                        onClick={async () => {
                          await onDeleteLevel('L1');
                          showNotice('Deleted placeholder level L1.');
                        }}
                        className="px-2 py-1 rounded-lg border border-[#C4342D]/40 text-[#C4342D] text-[10px] font-semibold cursor-pointer"
                      >
                        Delete L1
                      </button>
                    )}
                  </div>
                </div>
              )}
            {treeHierarchy.map(({ level, courses: cNodes, totalCount }) => {
              const lvlKey = `lvl_${level.id}`;
              const lvlOpen = Boolean(expandedNodes[lvlKey]);
              return (
                <div key={level.id}>
                  <div className="flex items-center justify-between gap-1 px-2 py-1.5 rounded-lg hover:bg-[#FAF5F4] dark:hover:bg-white/5">
                    <button
                      type="button"
                      onClick={() => toggleNode(lvlKey)}
                      className="flex-1 flex items-center gap-1.5 font-semibold text-[#1F1A1C] dark:text-[#F4EDEF] truncate text-left cursor-pointer"
                    >
                      {lvlOpen ? (
                        <ChevronDown className="w-3.5 h-3.5 text-[#8A1F31] shrink-0" />
                      ) : (
                        <ChevronRight className="w-3.5 h-3.5 text-[#9A8F93] shrink-0" />
                      )}
                      {lvlOpen ? (
                        <FolderOpen className="w-3.5 h-3.5 text-[#8A1F31] shrink-0" />
                      ) : (
                        <Folder className="w-3.5 h-3.5 text-[#9A8F93] shrink-0" />
                      )}
                      <span className="truncate">
                        {level.id} — {level.name}
                      </span>
                    </button>
                    <div className="flex items-center gap-1 shrink-0">
                      <span className="text-[10px] text-[#9A8F93] tabular-nums">
                        {totalCount}
                      </span>
                      {isOwnerOrAdmin && level.id === 'L1' && onDeleteLevel && (
                        <button
                          type="button"
                          title="Delete Custom Level L1"
                          onClick={() => void onDeleteLevel('L1')}
                          className="p-0.5 rounded text-[#C4342D] hover:bg-[#FDECEC] cursor-pointer"
                        >
                          <Trash2 className="w-3 h-3" />
                        </button>
                      )}
                    </div>
                  </div>

                  {lvlOpen && (
                    <div className="pl-3 mt-0.5 space-y-1">
                      {cNodes.map(({ course, units }) => {
                        const crsKey = `crs_${course.id}`;
                        const crsOpen = expandedNodes[crsKey] ?? true;
                        return (
                          <div key={course.id}>
                            <div className="relative group flex items-center justify-between gap-1 px-2 py-1 rounded-lg hover:bg-[#FAF5F4] dark:hover:bg-white/5">
                              <button
                                type="button"
                                onClick={() => toggleNode(crsKey)}
                                className="flex-1 flex items-center gap-1.5 text-left cursor-pointer text-[#4E464A] dark:text-[#D5CBD0] font-medium min-w-0"
                              >
                                {crsOpen ? (
                                  <ChevronDown className="w-3 h-3 shrink-0" />
                                ) : (
                                  <ChevronRight className="w-3 h-3 shrink-0" />
                                )}
                                <span className="truncate">{course.title}</span>
                              </button>
                              <button
                                type="button"
                                title={`Copy full course "${course.title}" to another class/level`}
                                onClick={(e) => {
                                  e.stopPropagation();
                                  setOpenDotMenuKey(
                                    openDotMenuKey === `course_${course.id}`
                                      ? null
                                      : `course_${course.id}`
                                  );
                                }}
                                className="p-0.5 rounded opacity-60 group-hover:opacity-100 hover:bg-[#EFE5E3] cursor-pointer"
                              >
                                <MoreHorizontal className="w-3 h-3" />
                              </button>
                              {openDotMenuKey === `course_${course.id}` && (
                                <div
                                  onClick={(e) => e.stopPropagation()}
                                  className="absolute right-1 top-7 z-40 w-56 rounded-2xl border border-[#EFE5E3] dark:border-[#342C30] bg-white dark:bg-[#1F1A1D] shadow-xl py-1.5 text-xs"
                                >
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setCopyTargetLevelId(level.id);
                                      setCopyTargetCourseId(course.id);
                                      setCopyTargetUnit(1);
                                      setCopyTargetClassIds([]);
                                      setCopyModalItem({
                                        kind: 'course',
                                        levelId: level.id,
                                        courseId: course.id,
                                        courseTitle: course.title,
                                      });
                                      setOpenDotMenuKey(null);
                                    }}
                                    className="w-full text-left px-3 py-2 hover:bg-[#FAF5F4] dark:hover:bg-white/5 flex items-center gap-2 cursor-pointer"
                                  >
                                    <Layers className="w-3.5 h-3.5 text-[#8A1F31]" /> Copy full course (resets dates)
                                  </button>
                                </div>
                              )}
                            </div>

                            {crsOpen && (
                              <div className="pl-3 mt-0.5 space-y-1">
                                {units.map((u) => {
                                  const unitKey = `unit_${course.id}_${u.unitNumber}`;
                                  const unitOpen = expandedNodes[unitKey] ?? true;
                                  const isDropTarget = dragOverUnitKey === unitKey;
                                  return (
                                    <div
                                      key={unitKey}
                                      onDragOver={(e) => {
                                        e.preventDefault();
                                        setDragOverUnitKey(unitKey);
                                      }}
                                      onDragLeave={() => {
                                        if (dragOverUnitKey === unitKey) setDragOverUnitKey(null);
                                      }}
                                      onDrop={(e) => {
                                        e.preventDefault();
                                        void handleDropOnUnit(level.id, course.id, u.unitNumber);
                                      }}
                                      className={`rounded-xl transition-colors ${
                                        isDropTarget
                                          ? 'bg-[#FFF2EC] ring-1 ring-[#8A1F31]'
                                          : ''
                                      }`}
                                    >
                                      <div className="relative group flex items-center justify-between gap-1 px-2 py-1 rounded-lg hover:bg-[#FAF5F4] dark:hover:bg-white/5">
                                        <button
                                          type="button"
                                          onClick={() => toggleNode(unitKey)}
                                          className="flex items-center gap-1.5 font-medium text-[#5C5256] dark:text-[#C4B9BD] cursor-pointer flex-1 text-left"
                                        >
                                          {unitOpen ? (
                                            <ChevronDown className="w-3 h-3 shrink-0" />
                                          ) : (
                                            <ChevronRight className="w-3 h-3 shrink-0" />
                                          )}
                                          <span>Unit {u.unitNumber}</span>
                                        </button>
                                        <div className="flex items-center gap-0.5">
                                          <button
                                            type="button"
                                            title={`Add lesson to ${level.id} Unit ${u.unitNumber}`}
                                            onClick={() => {
                                              setNewItemLevelId(level.id);
                                              setNewItemCourseId(course.id);
                                              setNewItemUnit(u.unitNumber);
                                              setNewLessonModalOpen(true);
                                            }}
                                            className="p-0.5 rounded hover:bg-[#EFE5E3] text-[#8A1F31] cursor-pointer"
                                          >
                                            <Plus className="w-3 h-3" />
                                          </button>
                                          <button
                                            type="button"
                                            title={`Unit ${u.unitNumber} actions`}
                                            onClick={(e) => {
                                              e.stopPropagation();
                                              setOpenDotMenuKey(
                                                openDotMenuKey === unitKey ? null : unitKey
                                              );
                                            }}
                                            className="p-0.5 rounded opacity-65 group-hover:opacity-100 hover:bg-[#EFE5E3] cursor-pointer"
                                          >
                                            <MoreHorizontal className="w-3 h-3" />
                                          </button>
                                        </div>
                                        {openDotMenuKey === unitKey && (
                                          <div
                                            onClick={(e) => e.stopPropagation()}
                                            className="absolute right-1 top-7 z-40 w-56 rounded-2xl border border-[#EFE5E3] dark:border-[#342C30] bg-white dark:bg-[#1F1A1D] shadow-xl py-1.5 text-xs"
                                          >
                                            {canPublishDirectly && (
                                              <>
                                                <button
                                                  type="button"
                                                  onClick={() => {
                                                    void handleBulkUnitStatus(
                                                      level.id,
                                                      course.id,
                                                      u.unitNumber,
                                                      'published'
                                                    );
                                                    setOpenDotMenuKey(null);
                                                  }}
                                                  className="w-full text-left px-3 py-2 hover:bg-[#FAF5F4] dark:hover:bg-white/5 flex items-center gap-2 cursor-pointer text-[#1E633D] dark:text-[#7BE0A8]"
                                                >
                                                  <CheckCircle2 className="w-3.5 h-3.5" /> Publish whole Unit {u.unitNumber}
                                                </button>
                                                <button
                                                  type="button"
                                                  onClick={() => {
                                                    void handleBulkUnitStatus(
                                                      level.id,
                                                      course.id,
                                                      u.unitNumber,
                                                      'draft'
                                                    );
                                                    setOpenDotMenuKey(null);
                                                  }}
                                                  className="w-full text-left px-3 py-2 hover:bg-[#FAF5F4] dark:hover:bg-white/5 flex items-center gap-2 cursor-pointer"
                                                >
                                                  <Archive className="w-3.5 h-3.5" /> Unpublish whole Unit {u.unitNumber}
                                                </button>
                                              </>
                                            )}
                                            <button
                                              type="button"
                                              onClick={() => {
                                                setCopyTargetLevelId(level.id);
                                                setCopyTargetCourseId(course.id);
                                                setCopyTargetUnit(u.unitNumber);
                                                setCopyTargetClassIds([]);
                                                setCopyModalItem({
                                                  kind: 'unit',
                                                  levelId: level.id,
                                                  courseId: course.id,
                                                  unitNumber: u.unitNumber,
                                                });
                                                setOpenDotMenuKey(null);
                                              }}
                                              className="w-full text-left px-3 py-2 hover:bg-[#FAF5F4] dark:hover:bg-white/5 flex items-center gap-2 cursor-pointer"
                                            >
                                              <Layers className="w-3.5 h-3.5 text-[#8A1F31]" /> Copy Unit {u.unitNumber} (resets dates)
                                            </button>
                                          </div>
                                        )}
                                      </div>

                                      {unitOpen && (
                                        <div className="pl-3 space-y-0.5 pb-1">
                                          {u.lessons.map((lesson) => {
                                            const st = getStatusDisplay(lesson.status);
                                            const isActive =
                                              selected?.kind === 'lesson' &&
                                              selected.id === lesson.id;
                                            const dotMenuKey = `lesson_${lesson.id}`;
                                            return (
                                              <div
                                                key={lesson.id}
                                                draggable
                                                onDragStart={() =>
                                                  setDragPayload({ kind: 'lesson', id: lesson.id })
                                                }
                                                onContextMenu={(e) => {
                                                  e.preventDefault();
                                                  setContextMenu({
                                                    x: Math.min(e.clientX, window.innerWidth - 240),
                                                    y: Math.min(e.clientY, window.innerHeight - 280),
                                                    kind: 'lesson',
                                                    id: lesson.id,
                                                  });
                                                }}
                                                className={`relative group flex items-center justify-between gap-1 px-2 py-1.5 rounded-lg transition-colors ${
                                                  isActive
                                                    ? 'bg-[#F9ECEE] dark:bg-[#8A1F31]/25 text-[#8A1F31] dark:text-[#FF9EB0] font-semibold'
                                                    : 'hover:bg-[#FAF5F4] dark:hover:bg-white/5 text-[#1F1A1C] dark:text-[#F4EDEF]'
                                                }`}
                                              >
                                                <button
                                                  type="button"
                                                  onClick={() => {
                                                    setSelected({ kind: 'lesson', id: lesson.id });
                                                    setMobilePanel('editor');
                                                  }}
                                                  className="flex items-center gap-1.5 min-w-0 flex-1 text-left cursor-pointer"
                                                >
                                                  <span
                                                    className={`w-2 h-2 rounded-full shrink-0 ${st.dotClass}`}
                                                    title={st.label}
                                                  />
                                                  <BookOpen className="w-3 h-3 shrink-0 opacity-75" />
                                                  <span className="truncate">{lesson.title}</span>
                                                </button>
                                                <button
                                                  type="button"
                                                  onClick={(e) => {
                                                    e.stopPropagation();
                                                    setOpenDotMenuKey(
                                                      openDotMenuKey === dotMenuKey
                                                        ? null
                                                        : dotMenuKey
                                                    );
                                                  }}
                                                  className="p-0.5 rounded opacity-60 group-hover:opacity-100 hover:bg-black/5 cursor-pointer"
                                                  aria-label="Lesson actions"
                                                >
                                                  <MoreHorizontal className="w-3.5 h-3.5" />
                                                </button>
                                                {openDotMenuKey === dotMenuKey && (
                                                  <div className="absolute right-1 top-8 z-40">
                                                    {renderItemContextMenu('lesson', lesson.id)}
                                                  </div>
                                                )}
                                              </div>
                                            );
                                          })}

                                          {u.assessments.map((asm) => {
                                            const st = getStatusDisplay(asm.status);
                                            const isActive =
                                              selected?.kind === 'assessment' &&
                                              selected.id === asm.id;
                                            const dotMenuKey = `assessment_${asm.id}`;
                                            return (
                                              <div
                                                key={asm.id}
                                                draggable
                                                onDragStart={() =>
                                                  setDragPayload({ kind: 'assessment', id: asm.id })
                                                }
                                                onContextMenu={(e) => {
                                                  e.preventDefault();
                                                  setContextMenu({
                                                    x: Math.min(e.clientX, window.innerWidth - 240),
                                                    y: Math.min(e.clientY, window.innerHeight - 280),
                                                    kind: 'assessment',
                                                    id: asm.id,
                                                  });
                                                }}
                                                className={`relative group flex items-center justify-between gap-1 px-2 py-1.5 rounded-lg transition-colors ${
                                                  isActive
                                                    ? 'bg-[#F9ECEE] dark:bg-[#8A1F31]/25 text-[#8A1F31] dark:text-[#FF9EB0] font-semibold'
                                                    : 'hover:bg-[#FAF5F4] dark:hover:bg-white/5 text-[#1F1A1C] dark:text-[#F4EDEF]'
                                                }`}
                                              >
                                                <button
                                                  type="button"
                                                  onClick={() => {
                                                    setSelected({ kind: 'assessment', id: asm.id });
                                                    setMobilePanel('editor');
                                                  }}
                                                  className="flex items-center gap-1.5 min-w-0 flex-1 text-left cursor-pointer"
                                                >
                                                  <span
                                                    className={`w-2 h-2 rounded-full shrink-0 ${st.dotClass}`}
                                                    title={st.label}
                                                  />
                                                  <FileText className="w-3 h-3 shrink-0 text-[#8A1F31]" />
                                                  <span className="truncate">{asm.title}</span>
                                                </button>
                                                <button
                                                  type="button"
                                                  onClick={(e) => {
                                                    e.stopPropagation();
                                                    setOpenDotMenuKey(
                                                      openDotMenuKey === dotMenuKey
                                                        ? null
                                                        : dotMenuKey
                                                    );
                                                  }}
                                                  className="p-0.5 rounded opacity-60 group-hover:opacity-100 hover:bg-black/5 cursor-pointer"
                                                  aria-label="Assessment actions"
                                                >
                                                  <MoreHorizontal className="w-3.5 h-3.5" />
                                                </button>
                                                {openDotMenuKey === dotMenuKey && (
                                                  <div className="absolute right-1 top-8 z-40">
                                                    {renderItemContextMenu('assessment', asm.id)}
                                                  </div>
                                                )}
                                              </div>
                                            );
                                          })}

                                          {/* Linked Part 5 Quizzes */}
                                          {u.linkedQuizzes.map((qz) => (
                                            <button
                                              key={qz.id}
                                              type="button"
                                              onClick={() => onOpenLegacyQuiz?.(qz.id)}
                                              className="w-full flex items-center gap-1.5 px-2 py-1 rounded-lg text-[11px] text-[#6E6468] hover:bg-[#FAF5F4] dark:hover:bg-white/5 text-left cursor-pointer"
                                              title="Open in Part 5 Quiz Builder"
                                            >
                                              <span
                                                className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                                                  qz.published ? 'bg-[#2E8B57]' : 'bg-[#9CA3AF]'
                                                }`}
                                              />
                                              <Sparkles className="w-3 h-3 shrink-0 text-[#8F5B14]" />
                                              <span className="truncate">Quiz: {qz.title}</span>
                                            </button>
                                          ))}
                                        </div>
                                      )}
                                    </div>
                                  );
                                })}
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              );
            })}
          </div>

          {/* Status Legend */}
          <div className="px-3 py-2 border-t border-[#EFE5E3] dark:border-[#2E272B] bg-[#FCF8F7] dark:bg-[#181417] flex flex-wrap gap-x-3 gap-y-1 text-[10px] text-[#6E6468]">
            <span className="inline-flex items-center gap-1">
              <span className="w-2 h-2 rounded-full bg-[#9CA3AF]" /> Draft
            </span>
            <span className="inline-flex items-center gap-1">
              <span className="w-2 h-2 rounded-full bg-[#D97706]" /> Waiting
            </span>
            <span className="inline-flex items-center gap-1">
              <span className="w-2 h-2 rounded-full bg-[#2E8B57]" /> Published
            </span>
            <span className="inline-flex items-center gap-1">
              <span className="w-2 h-2 rounded-full bg-[#2563EB]" /> Scheduled
            </span>
          </div>
        </aside>

        {/* CENTRE PANEL: Editor / Preview / Results */}
        <section
          className={`${
            mobilePanel === 'editor' ? 'block' : 'hidden'
          } lg:block rounded-2xl border border-[#EFE5E3] dark:border-[#2E272B] bg-white dark:bg-[#1F1A1D] overflow-hidden min-h-[70vh]`}
        >
          {!activeSettingsItem ? (
            <div className="p-10 text-center space-y-3">
              <BookOpen className="w-10 h-10 text-[#8A1F31]/40 mx-auto" />
              <h3 className="text-base font-semibold text-[#1F1A1C] dark:text-[#F4EDEF]">
                Select a lesson or assessment from the Course tree
              </h3>
              <p className="text-xs text-[#6E6468] max-w-md mx-auto">
                Or start right away with one of the 8 CELTA/TESOL lesson templates or 5 ready-made test blueprints.
              </p>
              <div className="flex flex-wrap justify-center gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setNewLessonModalOpen(true)}
                  className="hq-btn-primary text-xs"
                >
                  <Plus className="w-3.5 h-3.5" /> New lesson
                </button>
                <button
                  type="button"
                  onClick={() => setNewAssessmentModalOpen(true)}
                  className="hq-btn-secondary text-xs"
                >
                  <FilePlus2 className="w-3.5 h-3.5" /> New assessment
                </button>
              </div>
            </div>
          ) : (
            <div>
              {/* Editor Header */}
              <div className="px-4 py-3 border-b border-[#EFE5E3] dark:border-[#2E272B] space-y-2.5 bg-[#FCF8F7]/80 dark:bg-[#181417]">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="flex-1 min-w-[220px] space-y-1">
                    <div className="flex flex-wrap items-center gap-2 text-[11px] text-[#6E6468]">
                      <span className="font-semibold text-[#8A1F31] dark:text-[#FF8FA3]">
                        {draftLesson ? 'Lesson' : 'Assessment'}
                      </span>
                      <span>·</span>
                      <span>
                        {activeSettingsItem.levelId} · Unit {activeSettingsItem.unitNumber} ·{' '}
                        {activeSettingsItem.skill}
                      </span>
                      <span>·</span>
                      <span
                        className={`inline-flex items-center gap-1 font-medium ${
                          getStatusDisplay(activeSettingsItem.status).textClass
                        }`}
                      >
                        <span
                          className={`w-1.5 h-1.5 rounded-full ${
                            getStatusDisplay(activeSettingsItem.status).dotClass
                          }`}
                        />
                        {getStatusDisplay(activeSettingsItem.status).label}
                      </span>
                    </div>

                    <input
                      type="text"
                      value={activeSettingsItem.title}
                      disabled={isCurrentReadOnly}
                      onChange={(e) => {
                        if (draftLesson) {
                          handleLessonDraftChange({ ...draftLesson, title: e.target.value });
                        } else if (draftAssessment) {
                          handleAssessmentDraftChange({ ...draftAssessment, title: e.target.value });
                        }
                      }}
                      className="w-full bg-transparent text-lg font-semibold text-[#1F1A1C] dark:text-[#F4EDEF] focus:outline-none border-b border-transparent focus:border-[#8A1F31] pb-0.5"
                      placeholder="Item title…"
                    />
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-xs text-[#6E6468] inline-flex items-center gap-1">
                      {saveState === 'saving' && 'Saving…'}
                      {saveState === 'saved' && (
                        <>
                          <Check className="w-3.5 h-3.5 text-[#2E8B57]" /> Saved ✓
                        </>
                      )}
                      {saveState === 'error' && (
                        <span className="text-[#C4342D]">Save error</span>
                      )}
                    </span>

                    {!isCurrentReadOnly && (
                      <>
                        <button
                          type="button"
                          disabled={undoStack.length === 0}
                          onClick={() => void handleUndoEdit()}
                          className="hq-btn-secondary text-xs disabled:opacity-40"
                          title="Undo last edit (Ctrl+Z)"
                        >
                          <Undo2 className="w-3.5 h-3.5" /> Undo
                        </button>
                        <button
                          type="button"
                          onClick={() => void persistCurrentNow(true)}
                          className="hq-btn-secondary text-xs"
                          title="Save now and store a version history snapshot (Ctrl+S)"
                        >
                          <Save className="w-3.5 h-3.5" /> Save snapshot
                        </button>
                      </>
                    )}

                    {draftLesson && (
                      <button
                        type="button"
                        onClick={() => {
                          setNewTemplateName(`${draftLesson.title} Template`);
                          setNewTemplateDesc(draftLesson.summary || '');
                          setSaveTemplateModalOpen(true);
                        }}
                        className="hq-btn-secondary text-xs"
                      >
                        <LayoutTemplate className="w-3.5 h-3.5" /> Save as template
                      </button>
                    )}
                  </div>
                </div>

                {/* Teacher Read-only Banner */}
                {isCurrentReadOnly && (
                  <div className="px-3 py-2 rounded-xl bg-[#FFF6E0] dark:bg-[#2A2315] border border-[#F0D999] text-xs text-[#8F5B14] dark:text-[#FFD23F] flex flex-wrap items-center justify-between gap-2">
                    <span className="flex items-center gap-1.5">
                      <Lock className="w-3.5 h-3.5" />
                      This master content is view-only for teachers. Duplicate it to create your own editable draft.
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        void handleDuplicateItem(
                          draftLesson ? 'lesson' : 'assessment',
                          activeSettingsItem.id
                        )
                      }
                      className="px-2.5 py-1 rounded-lg bg-white dark:bg-[#1F1A1D] text-[#8A1F31] font-semibold border border-[#EFE5E3] cursor-pointer"
                    >
                      Duplicate as my draft
                    </button>
                  </div>
                )}

                {/* Approval / Rejection Comment Banner */}
                {activeSettingsItem.approvalComment && (
                  <div className="px-3 py-2 rounded-xl bg-[#FCF8F7] dark:bg-[#181417] border border-[#EFE5E3] dark:border-[#2E272B] text-xs text-[#4E464A] dark:text-[#D5CBD0] flex items-center gap-2">
                    <MessageSquare className="w-3.5 h-3.5 text-[#8A1F31] shrink-0" />
                    <span>
                      <strong>Review note:</strong> {activeSettingsItem.approvalComment}
                    </span>
                  </div>
                )}

                {/* Lesson Readiness Checklist (for lessons) */}
                {checklist && (
                  <div className="flex flex-wrap items-center gap-2 text-[11px] text-[#6E6468]">
                    <span className={checklist.hasGoals ? 'text-[#1E633D] font-medium' : ''}>
                      Has goals {checklist.hasGoals ? '✓' : '○'}
                    </span>
                    <span>·</span>
                    <span className={checklist.hasPractice ? 'text-[#1E633D] font-medium' : ''}>
                      Has practice {checklist.hasPractice ? '✓' : '○'}
                    </span>
                    <span>·</span>
                    <span className={checklist.hasHomework ? 'text-[#1E633D] font-medium' : ''}>
                      Has homework {checklist.hasHomework ? '✓' : '○'}
                    </span>
                    <span>·</span>
                    <span className={checklist.hasReleaseDate ? 'text-[#1E633D] font-medium' : ''}>
                      Release date set {checklist.hasReleaseDate ? '✓' : '○'}
                    </span>
                  </div>
                )}

                {/* Centre Panel Tabs: Edit | Preview as student | Results */}
                <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                  <div className="flex items-center gap-1">
                    {(
                      [
                        { id: 'edit', label: 'Edit', icon: Edit3 },
                        { id: 'preview', label: 'Preview as student', icon: Eye },
                        { id: 'results', label: 'Results', icon: Users },
                      ] as const
                    ).map((t) => {
                      const Icon = t.icon;
                      return (
                        <button
                          key={t.id}
                          type="button"
                          onClick={() => setEditorTab(t.id)}
                          className={`px-3 py-1.5 rounded-xl text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer transition-colors ${
                            editorTab === t.id
                              ? 'bg-[#8A1F31] text-white'
                              : 'text-[#6E6468] hover:bg-[#EFE5E3]/60 dark:hover:bg-white/5'
                          }`}
                        >
                          <Icon className="w-3.5 h-3.5" /> {t.label}
                        </button>
                      );
                    })}
                  </div>

                  {editorTab === 'preview' && (
                    <div className="inline-flex items-center rounded-xl border border-[#EFE5E3] dark:border-[#2E272B] bg-white dark:bg-[#1F1A1D] p-0.5 text-xs">
                      <button
                        type="button"
                        onClick={() => setPreviewDevice('desktop')}
                        className={`px-2.5 py-1 rounded-lg inline-flex items-center gap-1 cursor-pointer ${
                          previewDevice === 'desktop'
                            ? 'bg-[#F9ECEE] text-[#8A1F31] font-semibold'
                            : 'text-[#6E6468]'
                        }`}
                      >
                        <Monitor className="w-3.5 h-3.5" /> Desktop
                      </button>
                      <button
                        type="button"
                        onClick={() => setPreviewDevice('phone')}
                        className={`px-2.5 py-1 rounded-lg inline-flex items-center gap-1 cursor-pointer ${
                          previewDevice === 'phone'
                            ? 'bg-[#F9ECEE] text-[#8A1F31] font-semibold'
                            : 'text-[#6E6468]'
                        }`}
                      >
                        <Smartphone className="w-3.5 h-3.5" /> Phone
                      </button>
                    </div>
                  )}
                </div>
              </div>

              {/* Centre Panel Body */}
              <div className="p-4 sm:p-5">
                {editorTab === 'edit' && draftLesson && (
                  <div className="space-y-4">
                    <div>
                      <label className="text-[11px] font-medium text-[#6E6468] block mb-1">
                        Short lesson summary (shown to students at the top)
                      </label>
                      <input
                        type="text"
                        value={draftLesson.summary || ''}
                        disabled={isCurrentReadOnly}
                        onChange={(e) =>
                          handleLessonDraftChange({ ...draftLesson, summary: e.target.value })
                        }
                        placeholder="e.g. Practise narrative tenses and write a short personal story."
                        className="hq-input text-xs"
                      />
                    </div>
                    <LessonBlockEditor
                      lesson={draftLesson}
                      quizzes={quizzes}
                      rubrics={rubrics}
                      readOnly={isCurrentReadOnly}
                      onChange={handleLessonDraftChange}
                      onSelectQuizToOpen={onOpenLegacyQuiz}
                    />
                  </div>
                )}

                {editorTab === 'edit' && draftAssessment && (
                  <SkillAssessmentEditor
                    assessment={draftAssessment}
                    questionBank={questionBank}
                    rubrics={rubrics}
                    blueprints={allTestBlueprints}
                    readOnly={isCurrentReadOnly}
                    onChange={handleAssessmentDraftChange}
                    onSaveBlueprint={async (bp) => {
                      await onSaveBlueprint(bp);
                      showNotice(`Saved test blueprint "${bp.name}".`);
                    }}
                    onCreateFromBlueprint={(bp) => {
                      setNewItemLevelId(draftAssessment.levelId);
                      setNewItemCourseId(draftAssessment.courseId);
                      setNewItemUnit(draftAssessment.unitNumber);
                      void createNewAssessment({ blueprint: bp });
                    }}
                  />
                )}

                {editorTab === 'preview' && draftLesson && (
                  <div className="space-y-4">
                    {/* B6: Preview as Student with Class, Student & Time Slider */}
                    <div className="p-3.5 rounded-2xl bg-[#FCF8F7] dark:bg-[#181417] border border-[#EFE5E3] dark:border-[#2E272B] flex flex-wrap items-center justify-between gap-3">
                      <div className="flex flex-wrap items-center gap-2.5">
                        <div className="flex items-center gap-1.5">
                          <span className="text-xs font-semibold text-[#1F1A1C] dark:text-[#F4EDEF]">
                            Class:
                          </span>
                          <select
                            value={previewClassId}
                            onChange={(e) => {
                              setPreviewClassId(e.target.value);
                              setPreviewStudentUid('');
                            }}
                            className="hq-input text-xs py-1 max-w-[180px]"
                          >
                            <option value="">All {draftLesson.levelId} classes</option>
                            {classes.map((c) => (
                              <option key={c.id} value={c.id}>
                                {c.name} ({c.levelId})
                              </option>
                            ))}
                          </select>
                        </div>

                        <div className="flex items-center gap-1.5">
                          <span className="text-xs font-semibold text-[#1F1A1C] dark:text-[#F4EDEF]">
                            Student:
                          </span>
                          <select
                            value={previewStudentUid}
                            onChange={(e) => setPreviewStudentUid(e.target.value)}
                            className="hq-input text-xs py-1 max-w-[190px]"
                          >
                            <option value="">Default student view</option>
                            {students
                              .filter((s) => {
                                if (!previewClassId) return true;
                                const cls = classes.find((c) => c.id === previewClassId);
                                return cls ? (cls.studentIds || []).includes(s.uid) : true;
                              })
                              .map((s) => (
                                <option key={s.uid} value={s.uid}>
                                  {s.displayName || s.email} ({s.timeZone || 'Asia/Yangon'})
                                </option>
                              ))}
                          </select>
                        </div>

                        <div className="flex items-center gap-1.5">
                          <span className="text-xs font-semibold text-[#1F1A1C] dark:text-[#F4EDEF]">
                            Time slider:
                          </span>
                          <div className="inline-flex rounded-xl border border-[#EFE5E3] dark:border-[#2E272B] bg-white dark:bg-[#1F1A1D] p-0.5">
                            {(
                              [
                                { id: 'before_class', label: 'Before class' },
                                { id: 'during_class', label: 'During class' },
                                { id: 'after_class', label: 'After class' },
                              ] as const
                            ).map((st) => (
                              <button
                                key={st.id}
                                type="button"
                                onClick={() => setPreviewStage(st.id)}
                                className={`px-2.5 py-1 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                                  previewStage === st.id
                                    ? 'bg-[#8A1F31] text-white'
                                    : 'text-[#6E6468] hover:text-[#1F1A1C]'
                                }`}
                              >
                                {st.label}
                              </button>
                            ))}
                          </div>
                        </div>
                      </div>
                      {curriculumAuditSummary && (
                        <span className="text-[11px] font-medium text-[#1E633D]">
                          Curriculum verified ({curriculumAuditSummary.checkedCount} checked · {curriculumAuditSummary.fixedCount} auto-fixed)
                        </span>
                      )}
                    </div>

                    <LessonBlockStudentView
                      lesson={draftLesson}
                      quizzes={quizzes}
                      studentName={
                        students.find((s) => s.uid === previewStudentUid)?.displayName || 'Preview Student'
                      }
                      studentUid={previewStudentUid || undefined}
                      studentTimeZone={
                        students.find((s) => s.uid === previewStudentUid)?.timeZone || 'Asia/Yangon'
                      }
                      sessionStage={previewStage}
                      classNameLabel={
                        classes.find((c) => c.id === previewClassId)?.name ||
                        `${draftLesson.levelId} Class Preview`
                      }
                      allowedDomains={allowedPracticeDomains}
                      deviceFrame={previewDevice}
                      isPreview
                    />
                  </div>
                )}

                {editorTab === 'preview' && draftAssessment && (
                  <AssessmentStudentRunner
                    assessment={draftAssessment}
                    studentName="Preview Student"
                    deviceFrame={previewDevice}
                    isPreview
                  />
                )}

                {editorTab === 'results' && (
                  <div className="space-y-4">
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                      <div className="rounded-xl border border-[#EFE5E3] dark:border-[#2E272B] p-3.5">
                        <div className="text-xs text-[#6E6468]">Recorded attempts</div>
                        <div className="text-2xl font-semibold text-[#1F1A1C] dark:text-[#F4EDEF] mt-1 tabular-nums">
                          {currentAttempts.length}
                        </div>
                      </div>
                      <div className="rounded-xl border border-[#EFE5E3] dark:border-[#2E272B] p-3.5">
                        <div className="text-xs text-[#6E6468]">Average score</div>
                        <div className="text-2xl font-semibold text-[#8A1F31] mt-1 tabular-nums">
                          {currentAttempts.length > 0
                            ? `${Math.round(
                                currentAttempts.reduce((s, a) => s + a.scorePct, 0) /
                                  currentAttempts.length
                              )}%`
                            : '—'}
                        </div>
                      </div>
                      <div className="rounded-xl border border-[#EFE5E3] dark:border-[#2E272B] p-3.5">
                        <div className="text-xs text-[#6E6468]">Writing / Speaking submissions</div>
                        <div className="text-2xl font-semibold text-[#1F1A1C] dark:text-[#F4EDEF] mt-1 tabular-nums">
                          {currentSubmissions.length}
                        </div>
                      </div>
                    </div>

                    {currentAttempts.length === 0 && currentSubmissions.length === 0 ? (
                      <div className="rounded-2xl border border-dashed border-[#DECFC9] p-6 text-center text-xs text-[#6E6468]">
                        No student attempts or submissions yet for this item. Once published, student results appear here automatically.
                      </div>
                    ) : (
                      <div className="overflow-x-auto rounded-xl border border-[#EFE5E3] dark:border-[#2E272B]">
                        <table className="w-full text-xs text-left">
                          <thead className="bg-[#FCF8F7] dark:bg-[#181417] text-[#6E6468]">
                            <tr>
                              <th className="px-3 py-2 font-semibold">Student</th>
                              <th className="px-3 py-2 font-semibold">Score</th>
                              <th className="px-3 py-2 font-semibold">Status</th>
                              <th className="px-3 py-2 font-semibold">Submitted</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-[#EFE5E3] dark:divide-[#2E272B]">
                            {currentAttempts.map((at) => (
                              <tr key={at.id}>
                                <td className="px-3 py-2 font-medium">{at.studentName}</td>
                                <td className="px-3 py-2 tabular-nums">
                                  {at.score}/{at.maxScore} ({at.scorePct}%)
                                </td>
                                <td className="px-3 py-2">
                                  {at.teacherReviewNeeded ? 'Needs marking' : 'Graded'}
                                </td>
                                <td className="px-3 py-2 text-[#6E6468]">
                                  {new Date(at.submittedAt).toLocaleDateString()}
                                </td>
                              </tr>
                            ))}
                            {currentSubmissions.map((sub) => (
                              <tr key={sub.id}>
                                <td className="px-3 py-2 font-medium">{sub.studentName}</td>
                                <td className="px-3 py-2 tabular-nums">
                                  {sub.score !== undefined ? `${sub.score}/${sub.maxScore}` : 'Pending'}
                                </td>
                                <td className="px-3 py-2">{sub.status}</td>
                                <td className="px-3 py-2 text-[#6E6468]">
                                  {new Date(sub.submittedAt).toLocaleDateString()}
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    )}
                  </div>
                )}
              </div>
            </div>
          )}
        </section>

        {/* RIGHT PANEL: Settings & Version History */}
        <aside
          className={`${
            mobilePanel === 'settings' ? 'block' : 'hidden'
          } lg:block rounded-2xl border border-[#EFE5E3] dark:border-[#2E272B] bg-white dark:bg-[#1F1A1D] overflow-hidden`}
        >
          <div className="px-3.5 py-2.5 border-b border-[#EFE5E3] dark:border-[#2E272B] flex items-center gap-2 bg-[#FCF8F7] dark:bg-[#181417]">
            <Settings2 className="w-3.5 h-3.5 text-[#8A1F31]" />
            <span className="text-xs font-semibold text-[#1F1A1C] dark:text-[#F4EDEF]">
              Settings
            </span>
          </div>

          {!activeSettingsItem ? (
            <div className="p-4 text-xs text-[#6E6468]">
              Select a lesson or assessment to configure visibility, schedule, points, prerequisites, and version history.
            </div>
          ) : (
            <div className="p-3.5 space-y-4 max-h-[78vh] overflow-y-auto text-xs">
              {/* Status */}
              <div className="space-y-1.5">
                <label className="font-semibold text-[#1F1A1C] dark:text-[#F4EDEF] block">
                  Publishing status
                </label>
                <select
                  value={activeSettingsItem.status}
                  disabled={isCurrentReadOnly}
                  onChange={(e) => {
                    const nextStatus = e.target.value as ContentStatus;
                    updateActiveSettings({ status: nextStatus });
                    if (nextStatus === 'waiting_approval' && onSaveApproval) {
                      void onSaveApproval({
                        id: `apr_${activeSettingsItem.id}`,
                        itemKind: draftLesson ? 'lesson' : 'assessment',
                        itemId: activeSettingsItem.id,
                        itemTitle: activeSettingsItem.title,
                        levelId: activeSettingsItem.levelId,
                        unitNumber: activeSettingsItem.unitNumber,
                        authorUid: actor.uid,
                        authorName: actor.displayName || actor.email,
                        status: 'pending',
                        submittedAt: new Date().toISOString(),
                      });
                    }
                  }}
                  className="hq-input text-xs"
                >
                  <option value="draft">Draft</option>
                  <option value="waiting_approval">Waiting for approval</option>
                  {canPublishDirectly && <option value="published">Published</option>}
                  {canPublishDirectly && <option value="scheduled">Scheduled</option>}
                  {canPublishDirectly && <option value="archived">Archived</option>}
                </select>
                {!canPublishDirectly && (
                  <p className="text-[11px] text-[#6E6468]">
                    Submit as “Waiting for approval” for Teacher Hein to review and publish.
                  </p>
                )}
                {!isOwnerOrAdmin && isTrustedTeacher && (
                  <p className="text-[11px] text-[#1E633D]">
                    Trusted teacher enabled: you can publish or schedule your own drafts directly.
                  </p>
                )}
              </div>

              {/* Placement: Level / Unit / Skill */}
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="text-[11px] text-[#6E6468] block mb-1">Level</label>
                  <select
                    value={activeSettingsItem.levelId}
                    disabled={isCurrentReadOnly}
                    onChange={(e) => updateActiveSettings({ levelId: e.target.value })}
                    className="hq-input text-xs"
                  >
                    {canonicalLevels.map((l) => (
                      <option key={l.id} value={l.id}>
                        {l.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="text-[11px] text-[#6E6468] block mb-1">Unit</label>
                  <input
                    type="number"
                    min={1}
                    max={50}
                    value={activeSettingsItem.unitNumber}
                    disabled={isCurrentReadOnly}
                    onChange={(e) =>
                      updateActiveSettings({ unitNumber: Math.max(1, Number(e.target.value) || 1) })
                    }
                    className="hq-input text-xs"
                  />
                </div>
                <div className="col-span-2">
                  <label className="text-[11px] text-[#6E6468] block mb-1">Skill</label>
                  <select
                    value={activeSettingsItem.skill}
                    disabled={isCurrentReadOnly}
                    onChange={(e) =>
                      updateActiveSettings({ skill: e.target.value as QuestionSkill | 'Mixed' })
                    }
                    className="hq-input text-xs"
                  >
                    {ALL_SKILLS.map((sk) => (
                      <option key={sk} value={sk}>
                        {sk}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {/* Who sees it */}
              <div className="space-y-2 pt-2 border-t border-[#EFE5E3] dark:border-[#2E272B]">
                <label className="font-semibold text-[#1F1A1C] dark:text-[#F4EDEF] block">
                  Who sees it
                </label>
                <select
                  value={activeSettingsItem.visibilityScope}
                  disabled={isCurrentReadOnly}
                  onChange={(e) =>
                    updateActiveSettings({
                      visibilityScope: e.target.value as ContentVisibilityScope,
                    })
                  }
                  className="hq-input text-xs"
                >
                  <option value="all_level">All classes of this level ({activeSettingsItem.levelId})</option>
                  <option value="chosen_classes">Chosen classes</option>
                  <option value="chosen_students">Chosen students</option>
                </select>

                {activeSettingsItem.visibilityScope === 'chosen_classes' && (
                  <div className="max-h-32 overflow-y-auto space-y-1 p-2 rounded-xl bg-[#FCF8F7] dark:bg-[#151214] border border-[#EFE5E3] dark:border-[#2E272B]">
                    {classes.map((cls) => {
                      const checked = (activeSettingsItem.assignedClassIds || []).includes(cls.id);
                      return (
                        <label key={cls.id} className="flex items-center gap-2 cursor-pointer">
                          <input
                            type="checkbox"
                            disabled={isCurrentReadOnly}
                            checked={checked}
                            onChange={() => {
                              const current = activeSettingsItem.assignedClassIds || [];
                              const next = checked
                                ? current.filter((x) => x !== cls.id)
                                : [...current, cls.id];
                              updateActiveSettings({ assignedClassIds: next });
                            }}
                          />
                          <span className="truncate">
                            {cls.name} ({cls.levelId})
                          </span>
                        </label>
                      );
                    })}
                  </div>
                )}

                {activeSettingsItem.visibilityScope === 'chosen_students' && (
                  <div className="max-h-32 overflow-y-auto space-y-1 p-2 rounded-xl bg-[#FCF8F7] dark:bg-[#151214] border border-[#EFE5E3] dark:border-[#2E272B]">
                    {students.map((st) => {
                      const checked = (activeSettingsItem.assignedStudentIds || []).includes(st.uid);
                      return (
                        <label key={st.uid} className="flex items-center gap-2 cursor-pointer">
                          <input
                            type="checkbox"
                            disabled={isCurrentReadOnly}
                            checked={checked}
                            onChange={() => {
                              const current = activeSettingsItem.assignedStudentIds || [];
                              const next = checked
                                ? current.filter((x) => x !== st.uid)
                                : [...current, st.uid];
                              updateActiveSettings({ assignedStudentIds: next });
                            }}
                          />
                          <span className="truncate">{st.displayName}</span>
                        </label>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* Dates (Myanmar Time) */}
              <div className="space-y-2 pt-2 border-t border-[#EFE5E3] dark:border-[#2E272B]">
                <div className="font-semibold text-[#1F1A1C] dark:text-[#F4EDEF] flex items-center gap-1.5">
                  <Clock className="w-3.5 h-3.5 text-[#8A1F31]" /> Schedule (Myanmar Time)
                </div>
                <div>
                  <label className="text-[11px] text-[#6E6468] block mb-1">Release date &amp; time</label>
                  <input
                    type="datetime-local"
                    disabled={isCurrentReadOnly}
                    value={activeSettingsItem.releaseAt || ''}
                    onChange={(e) => updateActiveSettings({ releaseAt: e.target.value })}
                    className="hq-input text-xs"
                  />
                </div>
                <div>
                  <label className="text-[11px] text-[#6E6468] block mb-1">Due date</label>
                  <input
                    type="datetime-local"
                    disabled={isCurrentReadOnly}
                    value={activeSettingsItem.dueAt || ''}
                    onChange={(e) => updateActiveSettings({ dueAt: e.target.value })}
                    className="hq-input text-xs"
                  />
                </div>
                <div>
                  <label className="text-[11px] text-[#6E6468] block mb-1">Close date</label>
                  <input
                    type="datetime-local"
                    disabled={isCurrentReadOnly}
                    value={activeSettingsItem.closeAt || ''}
                    onChange={(e) => updateActiveSettings({ closeAt: e.target.value })}
                    className="hq-input text-xs"
                  />
                </div>
              </div>

              {/* Points, Attempts, Prerequisites, Completion */}
              <div className="space-y-2.5 pt-2 border-t border-[#EFE5E3] dark:border-[#2E272B]">
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="text-[11px] text-[#6E6468] block mb-1">Points</label>
                    {draftLesson ? (
                      <input
                        type="number"
                        min={0}
                        max={500}
                        disabled={isCurrentReadOnly}
                        value={draftLesson.points ?? 0}
                        onChange={(e) =>
                          updateActiveSettings({ points: Number(e.target.value) || 0 })
                        }
                        className="hq-input text-xs"
                      />
                    ) : (
                      <div className="hq-input text-xs bg-[#FAF5F4] dark:bg-[#151214] tabular-nums">
                        {draftAssessment?.totalPoints || 0} (auto)
                      </div>
                    )}
                  </div>
                  <div>
                    <label className="text-[11px] text-[#6E6468] block mb-1">Attempts (0 = ∞)</label>
                    <input
                      type="number"
                      min={0}
                      max={50}
                      disabled={isCurrentReadOnly}
                      value={activeSettingsItem.attemptsAllowed ?? 0}
                      onChange={(e) =>
                        updateActiveSettings({ attemptsAllowed: Number(e.target.value) || 0 })
                      }
                      className="hq-input text-xs"
                    />
                  </div>
                </div>

                <div>
                  <label className="text-[11px] text-[#6E6468] block mb-1">Prerequisite</label>
                  <select
                    value={activeSettingsItem.prerequisiteItemId || ''}
                    disabled={isCurrentReadOnly}
                    onChange={(e) => {
                      const found = prerequisiteOptions.find((p) => p.id === e.target.value);
                      updateActiveSettings({
                        prerequisiteItemId: e.target.value,
                        prerequisiteLabel: found?.label || '',
                      });
                    }}
                    className="hq-input text-xs"
                  >
                    <option value="">None</option>
                    {prerequisiteOptions.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.label}
                      </option>
                    ))}
                  </select>
                  {activeSettingsItem.prerequisiteItemId && (
                    <div className="mt-1.5 space-y-2">
                      <div className="flex items-center gap-2">
                        <span className="text-[11px] text-[#6E6468]">Min score %:</span>
                        <input
                          type="number"
                          min={0}
                          max={100}
                          disabled={isCurrentReadOnly}
                          value={activeSettingsItem.prerequisiteMinPct || 0}
                          onChange={(e) =>
                            updateActiveSettings({ prerequisiteMinPct: Number(e.target.value) || 0 })
                          }
                          className="hq-input text-xs w-20"
                        />
                      </div>
                      {isOwnerOrAdmin && students.length > 0 && (
                        <div className="p-2 rounded-xl bg-[#FCF8F7] dark:bg-[#151214] border border-[#EFE5E3] dark:border-[#2E272B] space-y-1">
                          <div className="text-[10px] font-semibold text-[#6E6468]">
                            Owner override — unlock manually for student:
                          </div>
                          <div className="max-h-24 overflow-y-auto space-y-1">
                            {students.map((st) => {
                              const unlocked = Boolean(
                                activeSettingsItem.prerequisiteOverrides?.[st.uid]
                              );
                              return (
                                <label
                                  key={st.uid}
                                  className="flex items-center gap-1.5 text-[11px] cursor-pointer"
                                >
                                  <input
                                    type="checkbox"
                                    checked={unlocked}
                                    onChange={() => {
                                      const nextOverrides = {
                                        ...(activeSettingsItem.prerequisiteOverrides || {}),
                                      };
                                      if (unlocked) delete nextOverrides[st.uid];
                                      else nextOverrides[st.uid] = true;
                                      updateActiveSettings({ prerequisiteOverrides: nextOverrides });
                                    }}
                                  />
                                  <span className="truncate">{st.displayName}</span>
                                </label>
                              );
                            })}
                          </div>
                        </div>
                      )}
                    </div>
                  )}
                </div>

                {/* Differentiation */}
                <div className="space-y-1.5 pt-2 border-t border-[#EFE5E3] dark:border-[#2E272B]">
                  <label className="text-[11px] font-semibold text-[#1F1A1C] dark:text-[#F4EDEF] block">
                    Differentiation group / version
                  </label>
                  <input
                    type="text"
                    disabled={isCurrentReadOnly}
                    value={activeSettingsItem.differentiationGroup || ''}
                    onChange={(e) =>
                      updateActiveSettings({ differentiationGroup: e.target.value })
                    }
                    placeholder="e.g. Core, Support Group B, Fast-track"
                    className="hq-input text-xs"
                  />
                  <button
                    type="button"
                    onClick={() => void handleCreateDifferentiatedVersion()}
                    className="w-full px-2.5 py-1.5 rounded-xl border border-[#EFE5E3] dark:border-[#2E272B] hover:border-[#8A1F31]/50 text-[11px] font-medium text-[#8A1F31] inline-flex items-center justify-center gap-1.5 cursor-pointer"
                  >
                    <Copy className="w-3 h-3" /> Create differentiated version
                  </button>
                </div>

                <div>
                  <label className="text-[11px] text-[#6E6468] block mb-1">Completion requirement</label>
                  <select
                    value={activeSettingsItem.completionRequirement || 'view'}
                    disabled={isCurrentReadOnly}
                    onChange={(e) =>
                      updateActiveSettings({
                        completionRequirement: e.target.value as 'view' | 'submit' | 'min_score',
                      })
                    }
                    className="hq-input text-xs"
                  >
                    <option value="view">View lesson</option>
                    <option value="submit">Submit task / assessment</option>
                    <option value="min_score">Reach minimum score (%)</option>
                  </select>
                  {activeSettingsItem.completionRequirement === 'min_score' && (
                    <div className="mt-1.5 flex items-center gap-2">
                      <span className="text-[11px] text-[#6E6468]">Target %:</span>
                      <input
                        type="number"
                        min={1}
                        max={100}
                        disabled={isCurrentReadOnly}
                        value={activeSettingsItem.completionMinPct || 60}
                        onChange={(e) =>
                          updateActiveSettings({ completionMinPct: Number(e.target.value) || 60 })
                        }
                        className="hq-input text-xs w-20"
                      />
                    </div>
                  )}
                </div>
              </div>

              {/* Tags */}
              <div className="space-y-1.5 pt-2 border-t border-[#EFE5E3] dark:border-[#2E272B]">
                <label className="font-semibold text-[#1F1A1C] dark:text-[#F4EDEF] block">Tags</label>
                <div className="flex flex-wrap gap-1.5">
                  {(activeSettingsItem.tags || []).map((t) => (
                    <span
                      key={t}
                      className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-[#FAF5F4] dark:bg-[#151214] border border-[#EFE5E3] dark:border-[#2E272B] text-[11px]"
                    >
                      {t}
                      {!isCurrentReadOnly && (
                        <button
                          type="button"
                          onClick={() =>
                            updateActiveSettings({
                              tags: (activeSettingsItem.tags || []).filter((x) => x !== t),
                            })
                          }
                          className="text-[#9A8F93] hover:text-[#C4342D] cursor-pointer"
                        >
                          <X className="w-3 h-3" />
                        </button>
                      )}
                    </span>
                  ))}
                </div>
                {!isCurrentReadOnly && (
                  <div className="flex gap-1.5">
                    <input
                      type="text"
                      value={tagDraft}
                      onChange={(e) => setTagDraft(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' && tagDraft.trim()) {
                          e.preventDefault();
                          const next = Array.from(
                            new Set([...(activeSettingsItem.tags || []), tagDraft.trim()])
                          );
                          updateActiveSettings({ tags: next });
                          setTagDraft('');
                        }
                      }}
                      placeholder="Add tag + Enter"
                      className="hq-input text-xs flex-1"
                    />
                  </div>
                )}
              </div>

              {/* Lock toggle (Owner/Admin only) */}
              {isOwnerOrAdmin && (
                <div className="pt-2 border-t border-[#EFE5E3] dark:border-[#2E272B]">
                  <button
                    type="button"
                    onClick={() => updateActiveSettings({ locked: !activeSettingsItem.locked })}
                    className={`w-full px-3 py-2 rounded-xl border text-xs font-medium flex items-center justify-between cursor-pointer ${
                      activeSettingsItem.locked
                        ? 'border-[#8A1F31]/40 bg-[#F9ECEE]/70 text-[#8A1F31]'
                        : 'border-[#EFE5E3] dark:border-[#2E272B] text-[#5C5256]'
                    }`}
                  >
                    <span className="inline-flex items-center gap-1.5">
                      {activeSettingsItem.locked ? (
                        <Lock className="w-3.5 h-3.5" />
                      ) : (
                        <Unlock className="w-3.5 h-3.5" />
                      )}
                      {activeSettingsItem.locked ? 'Locked (Owner master)' : 'Unlocked for edits'}
                    </span>
                    <span className="text-[10px] underline">Toggle</span>
                  </button>
                </div>
              )}

              {/* Author & Edit Info */}
              <div className="pt-2 border-t border-[#EFE5E3] dark:border-[#2E272B] text-[11px] text-[#6E6468] space-y-0.5">
                <div>
                  Author: <strong className="text-[#1F1A1C] dark:text-[#F4EDEF]">{activeSettingsItem.authorName || activeSettingsItem.authorUid}</strong>
                </div>
                {activeSettingsItem.updatedAt && (
                  <div>Last updated: {new Date(activeSettingsItem.updatedAt).toLocaleString()}</div>
                )}
              </div>

              {/* Version History */}
              <div className="space-y-2 pt-2 border-t border-[#EFE5E3] dark:border-[#2E272B]">
                <div className="font-semibold text-[#1F1A1C] dark:text-[#F4EDEF] flex items-center gap-1.5">
                  <History className="w-3.5 h-3.5 text-[#8A1F31]" /> Version history (
                  {currentVersions.length})
                </div>
                {currentVersions.length === 0 ? (
                  <p className="text-[11px] text-[#6E6468]">
                    Click “Save snapshot” (or press Ctrl+S) to save a restorable version.
                  </p>
                ) : (
                  <div className="space-y-1.5">
                    {currentVersions.slice(0, 6).map((ver) => (
                      <div
                        key={ver.id}
                        className="p-2 rounded-xl bg-[#FCF8F7] dark:bg-[#151214] border border-[#EFE5E3] dark:border-[#2E272B] flex items-center justify-between gap-2"
                      >
                        <div className="min-w-0">
                          <div className="text-[11px] font-medium truncate">
                            {new Date(ver.createdAt).toLocaleString()}
                          </div>
                          <div className="text-[10px] text-[#6E6468] truncate">
                            {ver.changedByEmail}
                          </div>
                        </div>
                        {!isCurrentReadOnly && (
                          <button
                            type="button"
                            onClick={() => void handleRestoreVersion(ver)}
                            className="text-[11px] font-semibold text-[#8A1F31] hover:underline inline-flex items-center gap-0.5 shrink-0 cursor-pointer"
                          >
                            <RotateCcw className="w-3 h-3" /> Restore
                          </button>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}
        </aside>
      </div>
      </>
      )}

      {/* Right-Click Floating Context Menu */}
      {contextMenu && (
        <div
          style={{ position: 'fixed', left: contextMenu.x, top: contextMenu.y, zIndex: 60 }}
        >
          {renderItemContextMenu(contextMenu.kind, contextMenu.id)}
        </div>
      )}

      {/* Modal: + New Lesson (Blank or 8 Templates) */}
      {newLessonModalOpen && (
        <div className="fixed inset-0 z-50 bg-black/45 flex items-center justify-center p-4">
          <div className="w-full max-w-2xl max-h-[86vh] overflow-y-auto rounded-2xl bg-white dark:bg-[#1F1A1D] border border-[#EFE5E3] dark:border-[#2E272B] p-5 space-y-4">
            <div className="flex items-center justify-between">
              <div>
                <h3 className="text-base font-semibold">Create a new lesson</h3>
                <p className="text-xs text-[#6E6468]">
                  Start blank or choose one of the 8 one-click CELTA / TESOL lesson templates.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setNewLessonModalOpen(false)}
                className="p-1.5 rounded-lg hover:bg-[#FAF5F4] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="text-xs font-medium block mb-1">Level</label>
                <select
                  value={newItemLevelId}
                  onChange={(e) => setNewItemLevelId(e.target.value)}
                  className="hq-input text-xs"
                >
                  {canonicalLevels.map((l) => (
                    <option key={l.id} value={l.id}>
                      {l.name}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="text-xs font-medium block mb-1">Unit number</label>
                <input
                  type="number"
                  min={1}
                  max={50}
                  value={newItemUnit}
                  onChange={(e) => setNewItemUnit(Math.max(1, Number(e.target.value) || 1))}
                  className="hq-input text-xs"
                />
              </div>
            </div>

            <button
              type="button"
              onClick={() => void createNewLesson(undefined)}
              className="w-full text-left p-3.5 rounded-xl border border-[#8A1F31]/30 bg-[#FFF2EC]/60 dark:bg-[#2A1D21] hover:border-[#8A1F31] flex items-center justify-between cursor-pointer"
            >
              <div>
                <div className="text-sm font-semibold text-[#8A1F31] dark:text-[#FF9EB0]">
                  Blank lesson
                </div>
                <div className="text-xs text-[#6E6468]">
                  Start with lesson goals and build your own block sequence.
                </div>
              </div>
              <Plus className="w-4 h-4 text-[#8A1F31]" />
            </button>

            <div className="space-y-2">
              <div className="text-xs font-semibold text-[#6E6468]">
                Lesson templates ({allLessonTemplates.length})
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                {allLessonTemplates.map((tpl) => (
                  <button
                    key={tpl.id}
                    type="button"
                    onClick={() => void createNewLesson(tpl)}
                    className="text-left p-3 rounded-xl border border-[#EFE5E3] dark:border-[#2E272B] hover:border-[#8A1F31]/50 hover:bg-[#FCF8F7] dark:hover:bg-white/5 transition-colors cursor-pointer"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-semibold text-[#1F1A1C] dark:text-[#F4EDEF]">
                        {tpl.name}
                      </span>
                      <span className="text-[10px] text-[#8A1F31] font-medium">
                        {tpl.blocks.length} blocks
                      </span>
                    </div>
                    <p className="text-[11px] text-[#6E6468] mt-1 line-clamp-2">
                      {tpl.description}
                    </p>
                  </button>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Modal: + New Assessment (4 Skills + Vocab/Grammar/Pron + 5 Blueprints) */}
      {newAssessmentModalOpen && (
        <div className="fixed inset-0 z-50 bg-black/45 flex items-center justify-center p-4">
          <div className="w-full max-w-2xl max-h-[86vh] overflow-y-auto rounded-2xl bg-white dark:bg-[#1F1A1D] border border-[#EFE5E3] dark:border-[#2E272B] p-5 space-y-4">
            <div className="flex items-center justify-between">
              <div>
                <h3 className="text-base font-semibold">Create a new assessment or full test</h3>
                <p className="text-xs text-[#6E6468]">
                  Choose a single skill task or launch a multi-section test from a ready-made blueprint.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setNewAssessmentModalOpen(false)}
                className="p-1.5 rounded-lg hover:bg-[#FAF5F4] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="text-xs font-medium block mb-1">Level</label>
                <select
                  value={newItemLevelId}
                  onChange={(e) => setNewItemLevelId(e.target.value)}
                  className="hq-input text-xs"
                >
                  {canonicalLevels.map((l) => (
                    <option key={l.id} value={l.id}>
                      {l.name}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="text-xs font-medium block mb-1">Unit number</label>
                <input
                  type="number"
                  min={1}
                  max={50}
                  value={newItemUnit}
                  onChange={(e) => setNewItemUnit(Math.max(1, Number(e.target.value) || 1))}
                  className="hq-input text-xs"
                />
              </div>
            </div>

            <div className="space-y-2">
              <div className="text-xs font-semibold text-[#6E6468]">Single-skill assessment</div>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                {(
                  [
                    'Reading',
                    'Listening',
                    'Writing',
                    'Speaking',
                    'Grammar',
                    'Vocabulary',
                    'Pronunciation',
                  ] as QuestionSkill[]
                ).map((sk) => (
                  <button
                    key={sk}
                    type="button"
                    onClick={() => void createNewAssessment({ skill: sk })}
                    className="p-2.5 rounded-xl border border-[#EFE5E3] dark:border-[#2E272B] hover:border-[#8A1F31] hover:bg-[#FFF2EC]/50 text-xs font-semibold text-[#1F1A1C] dark:text-[#F4EDEF] cursor-pointer"
                  >
                    {sk}
                  </button>
                ))}
              </div>
            </div>

            <div className="space-y-2 pt-2 border-t border-[#EFE5E3] dark:border-[#2E272B]">
              <div className="text-xs font-semibold text-[#6E6468]">
                Ready-made Test Blueprints ({allTestBlueprints.length})
              </div>
              <div className="space-y-2">
                {allTestBlueprints.map((bp) => (
                  <button
                    key={bp.id}
                    type="button"
                    onClick={() => void createNewAssessment({ blueprint: bp })}
                    className="w-full text-left p-3 rounded-xl border border-[#EFE5E3] dark:border-[#2E272B] hover:border-[#8A1F31]/60 hover:bg-[#FCF8F7] dark:hover:bg-white/5 cursor-pointer"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-semibold text-[#1F1A1C] dark:text-[#F4EDEF]">
                        {bp.name}
                      </span>
                      <span className="text-[11px] text-[#8A1F31] font-medium tabular-nums">
                        {bp.totalPoints} pts · {bp.sections.length} sections
                        {bp.examModeDefault ? ' · Exam Mode' : ''}
                      </span>
                    </div>
                    <p className="text-[11px] text-[#6E6468] mt-0.5">{bp.description}</p>
                  </button>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Modal: Templates & Blueprints Manager */}
      {templatesModalOpen && (
        <div className="fixed inset-0 z-50 bg-black/45 flex items-center justify-center p-4">
          <div className="w-full max-w-2xl max-h-[85vh] overflow-y-auto rounded-2xl bg-white dark:bg-[#1F1A1D] border border-[#EFE5E3] dark:border-[#2E272B] p-5 space-y-4">
            <div className="flex items-center justify-between">
              <div>
                <h3 className="text-base font-semibold">Lesson Templates &amp; Test Blueprints</h3>
                <p className="text-xs text-[#6E6468]">
                  Choose destination Level &amp; Unit, then click &ldquo;Use template&rdquo; to create a new draft lesson or test and open it in the editor.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setTemplatesModalOpen(false)}
                className="p-1.5 rounded-lg hover:bg-[#FAF5F4] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Destination Level & Unit selector for templates */}
            <div className="p-3 rounded-xl bg-[#FCF8F7] dark:bg-[#181417] border border-[#EFE5E3] dark:border-[#2E272B] grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
              <div>
                <label className="text-[11px] font-semibold text-[#6E6468] block mb-1">
                  Target Level
                </label>
                <select
                  value={newItemLevelId}
                  onChange={(e) => {
                    const nextLvl = e.target.value;
                    setNewItemLevelId(nextLvl);
                    const matchedCourse = courses.find((c) => c.levelId === nextLvl);
                    setNewItemCourseId(matchedCourse?.id || `course_${nextLvl.toLowerCase()}`);
                  }}
                  className="hq-input text-xs"
                >
                  {(levels.length > 0
                    ? levels
                    : [
                        {
                          id: 'B2',
                          name: 'B2 Upper-Intermediate',
                          code: 'B2',
                          order: 1,
                          unitCount: 10,
                          published: true,
                        },
                      ]
                  ).map((l) => (
                    <option key={l.id} value={l.id}>
                      {l.id} — {l.name}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="text-[11px] font-semibold text-[#6E6468] block mb-1">
                  Target Unit
                </label>
                <select
                  value={newItemUnit}
                  onChange={(e) => setNewItemUnit(Math.max(1, Number(e.target.value) || 1))}
                  className="hq-input text-xs"
                >
                  {Array.from({ length: 12 }, (_, idx) => idx + 1).map((u) => (
                    <option key={u} value={u}>
                      Unit {u}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="space-y-2">
              <div className="text-xs font-semibold text-[#8A1F31]">
                Built-in Lesson Templates ({allLessonTemplates.filter((t) => t.isBuiltIn).length})
              </div>
              {allLessonTemplates
                .filter((t) => t.isBuiltIn)
                .map((tpl) => (
                  <div
                    key={tpl.id}
                    className="p-3 rounded-xl border border-[#EFE5E3] dark:border-[#2E272B] flex items-center justify-between gap-3"
                  >
                    <div>
                      <div className="text-xs font-semibold">
                        {tpl.name}{' '}
                        <span className="text-[10px] font-normal text-[#6E6468]">
                          (Built-in · {tpl.blocks.length} blocks)
                        </span>
                      </div>
                      <p className="text-[11px] text-[#6E6468]">{tpl.description}</p>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setTemplatesModalOpen(false);
                        void createNewLesson(tpl);
                      }}
                      className="hq-btn-primary text-xs shrink-0"
                    >
                      Use template
                    </button>
                  </div>
                ))}
            </div>

            <div className="space-y-2 pt-3 border-t border-[#EFE5E3] dark:border-[#2E272B]">
              <div className="text-xs font-semibold text-[#8A1F31]">
                My Templates ({allLessonTemplates.filter((t) => !t.isBuiltIn).length})
              </div>
              {allLessonTemplates.filter((t) => !t.isBuiltIn).length === 0 ? (
                <div className="p-3 rounded-xl border border-dashed border-[#DECFC9] text-[11px] text-[#6E6468]">
                  No custom templates saved yet. Click &ldquo;Save as template&rdquo; on any lesson in the editor to add it here.
                </div>
              ) : (
                allLessonTemplates
                  .filter((t) => !t.isBuiltIn)
                  .map((tpl) => (
                    <div
                      key={tpl.id}
                      className="p-3 rounded-xl border border-[#EFE5E3] dark:border-[#2E272B] flex items-center justify-between gap-3"
                    >
                      <div>
                        <div className="text-xs font-semibold">
                          {tpl.name}{' '}
                          <span className="text-[10px] font-normal text-[#6E6468]">
                            (My template · {tpl.blocks.length} blocks)
                          </span>
                        </div>
                        <p className="text-[11px] text-[#6E6468]">{tpl.description}</p>
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          onClick={() => {
                            setTemplatesModalOpen(false);
                            void createNewLesson(tpl);
                          }}
                          className="hq-btn-primary text-xs"
                        >
                          Use template
                        </button>
                        {onDeleteTemplate && (
                          <button
                            type="button"
                            onClick={() => void onDeleteTemplate(tpl.id)}
                            className="p-1.5 rounded-lg text-[#C4342D] hover:bg-[#FDECEC] cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    </div>
                  ))
              )}
            </div>

            <div className="space-y-2 pt-3 border-t border-[#EFE5E3] dark:border-[#2E272B]">
              <div className="text-xs font-semibold text-[#8A1F31]">
                Test Blueprints ({allTestBlueprints.length})
              </div>
              {allTestBlueprints.map((bp) => (
                <div
                  key={bp.id}
                  className="p-3 rounded-xl border border-[#EFE5E3] dark:border-[#2E272B] flex items-center justify-between gap-3"
                >
                  <div>
                    <div className="text-xs font-semibold">
                      {bp.name} ({bp.totalPoints} pts)
                    </div>
                    <p className="text-[11px] text-[#6E6468]">{bp.description}</p>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setTemplatesModalOpen(false);
                      void createNewAssessment({ blueprint: bp });
                    }}
                    className="hq-btn-secondary text-xs shrink-0"
                  >
                    Use template
                  </button>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* Modal: Save Lesson As My Template */}
      {saveTemplateModalOpen && draftLesson && (
        <div className="fixed inset-0 z-50 bg-black/45 flex items-center justify-center p-4">
          <div className="w-full max-w-md rounded-2xl bg-white dark:bg-[#1F1A1D] border border-[#EFE5E3] dark:border-[#2E272B] p-5 space-y-3">
            <h3 className="text-base font-semibold">Save lesson as my template</h3>
            <input
              type="text"
              value={newTemplateName}
              onChange={(e) => setNewTemplateName(e.target.value)}
              placeholder="Template name"
              className="hq-input text-xs"
            />
            <textarea
              rows={2}
              value={newTemplateDesc}
              onChange={(e) => setNewTemplateDesc(e.target.value)}
              placeholder="Short description of when to use this template"
              className="hq-input text-xs"
            />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setSaveTemplateModalOpen(false)}
                className="hq-btn-secondary text-xs"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={async () => {
                  if (!newTemplateName.trim()) return;
                  const now = new Date().toISOString();
                  await onSaveTemplate({
                    id: makeBlockId('ltpl'),
                    name: newTemplateName.trim(),
                    description: newTemplateDesc.trim(),
                    category: 'Custom',
                    skill: draftLesson.skill,
                    isBuiltIn: false,
                    blocks: draftLesson.blocks.map((b, idx) => ({
                      ...b,
                      id: makeBlockId('blk'),
                      order: idx + 1,
                    })),
                    authorUid: actor.uid,
                    authorName: actor.displayName || actor.email,
                    createdAt: now,
                    updatedAt: now,
                  });
                  setSaveTemplateModalOpen(false);
                  showNotice(`Saved "${newTemplateName.trim()}" to your Lesson Templates.`);
                }}
                className="hq-btn-primary text-xs"
              >
                Save template
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal: Copy Lesson / Unit / Full Course to Another Class or Level (resets dates) */}
      {copyModalItem && (
        <div className="fixed inset-0 z-50 bg-black/45 flex items-center justify-center p-4">
          <div className="w-full max-w-md rounded-2xl bg-white dark:bg-[#1F1A1D] border border-[#EFE5E3] dark:border-[#2E272B] p-5 space-y-3">
            <div>
              <h3 className="text-base font-semibold">
                {copyModalItem.kind === 'course'
                  ? `Copy full course "${copyModalItem.courseTitle}"`
                  : copyModalItem.kind === 'unit'
                    ? `Copy Unit ${copyModalItem.unitNumber} to another class or level`
                    : 'Copy to another class or level'}
              </h3>
              <p className="text-xs text-[#6E6468] mt-0.5">
                Keeps all lesson blocks, rubrics, and linked quizzes, and resets release/due/close dates automatically.
              </p>
            </div>
            <div className={`grid gap-2 ${copyModalItem.kind === 'course' ? 'grid-cols-1' : 'grid-cols-2'}`}>
              <div>
                <label className="text-xs text-[#6E6468] block mb-1">Target level</label>
                <select
                  value={copyTargetLevelId}
                  onChange={(e) => setCopyTargetLevelId(e.target.value)}
                  className="hq-input text-xs"
                >
                  {canonicalLevels.map((l) => (
                    <option key={l.id} value={l.id}>
                      {l.name}
                    </option>
                  ))}
                </select>
              </div>
              {copyModalItem.kind !== 'course' && (
                <div>
                  <label className="text-xs text-[#6E6468] block mb-1">Target unit</label>
                  <input
                    type="number"
                    min={1}
                    max={50}
                    value={copyTargetUnit}
                    onChange={(e) => setCopyTargetUnit(Math.max(1, Number(e.target.value) || 1))}
                    className="hq-input text-xs"
                  />
                </div>
              )}
            </div>
            <div>
              <label className="text-xs text-[#6E6468] block mb-1">
                Optional: assign only to specific classes
              </label>
              <div className="max-h-36 overflow-y-auto space-y-1 p-2 rounded-xl border border-[#EFE5E3] dark:border-[#2E272B] text-xs">
                {classes.map((cls) => {
                  const checked = copyTargetClassIds.includes(cls.id);
                  return (
                    <label key={cls.id} className="flex items-center gap-2 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() =>
                          setCopyTargetClassIds((prev) =>
                            checked ? prev.filter((x) => x !== cls.id) : [...prev, cls.id]
                          )
                        }
                      />
                      <span>
                        {cls.name} ({cls.levelId})
                      </span>
                    </label>
                  );
                })}
              </div>
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setCopyModalItem(null)}
                className="hq-btn-secondary text-xs"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => void handleCopyToAnotherConfirm()}
                className="hq-btn-primary text-xs"
              >
                Create copy
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal: Rename */}
      {renameModalItem && (
        <div className="fixed inset-0 z-50 bg-black/45 flex items-center justify-center p-4">
          <div className="w-full max-w-sm rounded-2xl bg-white dark:bg-[#1F1A1D] border border-[#EFE5E3] dark:border-[#2E272B] p-5 space-y-3">
            <h3 className="text-base font-semibold">Rename item</h3>
            <input
              type="text"
              value={renameModalItem.title}
              onChange={(e) =>
                setRenameModalItem({ ...renameModalItem, title: e.target.value })
              }
              className="hq-input text-xs"
              autoFocus
            />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setRenameModalItem(null)}
                className="hq-btn-secondary text-xs"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => void handleRenameConfirm()}
                className="hq-btn-primary text-xs"
              >
                Rename
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal: Approvals Queue & Trusted Teachers (Owner/Admin) */}
      {approvalsModalOpen && isOwnerOrAdmin && (
        <div className="fixed inset-0 z-50 bg-black/45 flex items-center justify-center p-4">
          <div className="w-full max-w-2xl max-h-[86vh] overflow-y-auto rounded-2xl bg-white dark:bg-[#1F1A1D] border border-[#EFE5E3] dark:border-[#2E272B] shadow-2xl p-5 space-y-5">
            <div className="flex items-center justify-between">
              <div>
                <h3 className="text-base font-semibold flex items-center gap-2">
                  <UserCheck className="w-4 h-4 text-[#8A1F31]" /> Teacher Approvals &amp; Trusted Teachers
                </h3>
                <p className="text-xs text-[#6E6468]">
                  Review teacher drafts waiting for approval, add comments, or grant direct publishing rights.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setApprovalsModalOpen(false)}
                className="p-1.5 rounded-lg hover:bg-[#FAF5F4] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Pending Approvals */}
            <div className="space-y-2.5">
              <div className="text-xs font-semibold text-[#1F1A1C] dark:text-[#F4EDEF]">
                Waiting for approval ({pendingApprovalItems.length})
              </div>
              {pendingApprovalItems.length === 0 ? (
                <div className="p-4 rounded-xl border border-dashed border-[#DECFC9] text-xs text-[#6E6468] text-center space-y-2">
                  <div>All caught up! No teacher drafts are currently waiting for approval.</div>
                  <button
                    type="button"
                    onClick={async () => {
                      if (draftLesson) {
                        await handleQuickStatusChange('lesson', draftLesson.id, 'waiting_approval');
                      } else {
                        const tpl = BUILT_IN_LESSON_TEMPLATES[0];
                        const now = new Date().toISOString();
                        const sample: ContentLessonDoc = {
                          id: makeBlockId('cl'),
                          nodeType: 'lesson',
                          levelId: defaultLevelId,
                          courseId: defaultCourseId,
                          unitNumber: 1,
                          order: contentLessons.length + 1,
                          title: `${defaultLevelId} Unit 1 — Teacher Draft (Narrative Tenses)`,
                          summary: 'Submitted by Teacher Su for approval review.',
                          skill: 'Grammar',
                          status: 'waiting_approval',
                          blocks: tpl.blocks.map((b, idx) => ({
                            ...b,
                            id: makeBlockId('blk'),
                            order: idx + 1,
                          })),
                          visibilityScope: 'all_level',
                          assignedClassIds: [],
                          assignedStudentIds: [],
                          points: 10,
                          attemptsAllowed: 0,
                          completionRequirement: 'view',
                          tags: [defaultLevelId, 'Unit 1', 'Grammar'],
                          authorUid: 'teacher_su',
                          authorName: 'Tr. Su Myat',
                          teacherIds: ['teacher_su'],
                          locked: false,
                          createdAt: now,
                          updatedAt: now,
                        };
                        await onSaveLesson(sample, false);
                        showNotice('Created sample teacher draft waiting for approval.');
                      }
                    }}
                    className="hq-btn-secondary text-xs"
                  >
                    + Submit current/sample teacher draft for review
                  </button>
                </div>
              ) : (
                pendingApprovalItems.map(({ kind, item }) => (
                  <div
                    key={item.id}
                    className="p-3.5 rounded-xl border border-[#EFE5E3] dark:border-[#2E272B] bg-[#FCF8F7] dark:bg-[#181417] space-y-2.5 text-xs"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <div className="font-semibold text-[#1F1A1C] dark:text-[#F4EDEF]">
                          {item.title}
                        </div>
                        <div className="text-[11px] text-[#6E6468]">
                          {kind === 'lesson' ? 'Lesson' : 'Assessment'} · {item.levelId} Unit{' '}
                          {item.unitNumber} · By {item.authorName || item.authorUid}
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          setSelected({ kind, id: item.id });
                          setEditorTab('preview');
                          setApprovalsModalOpen(false);
                        }}
                        className="hq-btn-secondary text-[11px]"
                      >
                        <Eye className="w-3 h-3" /> Preview
                      </button>
                    </div>
                    <input
                      type="text"
                      value={approvalCommentDrafts[item.id] || ''}
                      onChange={(e) =>
                        setApprovalCommentDrafts((prev) => ({ ...prev, [item.id]: e.target.value }))
                      }
                      placeholder="Optional comment for the teacher (e.g. Great reading tasks, ready to publish!)"
                      className="hq-input text-xs"
                    />
                    <div className="flex flex-wrap gap-2">
                      <button
                        type="button"
                        onClick={() => void handleApproveOrReject(kind, item, 'approved')}
                        className="hq-btn-primary text-xs"
                      >
                        <CheckCircle2 className="w-3.5 h-3.5" /> Approve &amp; Publish
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleApproveOrReject(kind, item, 'rejected')}
                        className="hq-btn-secondary text-xs text-[#C4342D]"
                      >
                        Reject (Return to Draft with comment)
                      </button>
                    </div>
                  </div>
                ))
              )}
            </div>

            {/* Trusted Teacher Toggles */}
            {teachers.length > 0 && onToggleTrustedTeacher && (
              <div className="space-y-2.5 pt-3 border-t border-[#EFE5E3] dark:border-[#2E272B]">
                <div className="text-xs font-semibold text-[#1F1A1C] dark:text-[#F4EDEF] flex items-center gap-1.5">
                  <ShieldCheck className="w-3.5 h-3.5 text-[#8A1F31]" /> Trusted teacher permissions
                </div>
                <p className="text-[11px] text-[#6E6468]">
                  Trusted teachers can publish their own drafts directly without waiting for approval (they still cannot edit locked master lessons).
                </p>
                <div className="space-y-2">
                  {teachers.map((t) => {
                    const trusted = Boolean(t.trustedTeacher);
                    return (
                      <div
                        key={t.uid}
                        className="p-3 rounded-xl border border-[#EFE5E3] dark:border-[#2E272B] flex items-center justify-between gap-3 text-xs"
                      >
                        <div className="min-w-0">
                          <div className="font-semibold truncate">{t.displayName}</div>
                          <div className="text-[11px] text-[#6E6468] truncate">{t.email}</div>
                        </div>
                        <button
                          type="button"
                          onClick={async () => {
                            await onToggleTrustedTeacher(t.uid, !trusted);
                            showNotice(
                              !trusted
                                ? `Enabled Trusted teacher for ${t.displayName}.`
                                : `Disabled Trusted teacher for ${t.displayName}.`
                            );
                          }}
                          className={`px-3 py-1.5 rounded-xl text-xs font-semibold border cursor-pointer transition-colors ${
                            trusted
                              ? 'bg-[#EEF7F1] border-[#2E8B57]/40 text-[#1E633D]'
                              : 'bg-white dark:bg-[#1F1A1D] border-[#EFE5E3] text-[#6E6468]'
                          }`}
                        >
                          {trusted ? 'Trusted teacher ✓' : 'Enable Trusted teacher'}
                        </button>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Modal: AI Question Assistant, Drafts Tray & Quality Check in Content Studio */}
      {aiModalOpen && (
        <div className="fixed inset-0 z-50 bg-black/45 flex items-center justify-center p-4">
          <div className="w-full max-w-4xl max-h-[88vh] overflow-y-auto rounded-2xl bg-white dark:bg-[#1F1A1D] border border-[#EFE5E3] dark:border-[#2E272B] shadow-2xl p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="text-base font-semibold flex items-center gap-2">
                  <Sparkles className="w-4 h-4 text-[#8A1F31]" /> AI Question Assistant, Drafts Tray &amp; Quality Check
                </h3>
                <p className="text-xs text-[#6E6468]">
                  Generate strict 28-column curriculum drafts with Gemini AI, review/approve in the Drafts Tray (never visible to students until approved), or run Quality Check.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setAiModalOpen(false)}
                className="p-1.5 rounded-lg hover:bg-[#FAF5F4] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Sub-tabs */}
            <div className="flex flex-wrap gap-2 border-b border-[#EFE5E3] dark:border-[#2E272B] pb-3">
              <button
                type="button"
                onClick={() => setAiModalTab('assistant')}
                className={`px-3 py-1.5 rounded-xl text-xs font-semibold cursor-pointer ${
                  aiModalTab === 'assistant'
                    ? 'bg-[#8A1F31] text-white'
                    : 'bg-[#FAF5F4] dark:bg-white/5 text-[#6E6468]'
                }`}
              >
                1. AI Question Assistant
              </button>
              <button
                type="button"
                onClick={() => setAiModalTab('drafts')}
                className={`px-3 py-1.5 rounded-xl text-xs font-semibold cursor-pointer ${
                  aiModalTab === 'drafts'
                    ? 'bg-[#8A1F31] text-white'
                    : 'bg-[#FAF5F4] dark:bg-white/5 text-[#6E6468]'
                }`}
              >
                2. Drafts Tray ({effectiveAiDrafts.length})
              </button>
              <button
                type="button"
                onClick={() => setAiModalTab('quality')}
                className={`px-3 py-1.5 rounded-xl text-xs font-semibold cursor-pointer ${
                  aiModalTab === 'quality'
                    ? 'bg-[#8A1F31] text-white'
                    : 'bg-[#FAF5F4] dark:bg-white/5 text-[#6E6468]'
                }`}
              >
                3. Quality Check ({questionBank.length} bank items)
              </button>
            </div>

            {aiNotice && (
              <div className="p-3 rounded-xl bg-[#FFF6E0] dark:bg-[#2B2112] border border-[#D97706]/40 text-xs text-[#9A5B13] dark:text-[#FBBF24] flex items-center justify-between gap-2">
                <span>{aiNotice}</span>
                <button
                  type="button"
                  onClick={() => setAiNotice(null)}
                  className="cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            )}

            {/* TAB 1: AI QUESTION ASSISTANT FORM */}
            {aiModalTab === 'assistant' && (
              <div className="space-y-4 text-xs">
                <div className="grid grid-cols-1 sm:grid-cols-3 lg:grid-cols-6 gap-3">
                  <div>
                    <label className="text-[11px] font-semibold text-[#6E6468] block mb-1">Level</label>
                    <select
                      value={aiLevelId}
                      onChange={(e) => setAiLevelId(e.target.value)}
                      className="hq-input text-xs"
                    >
                      <option value="B2">B2 — B2 Upper-Intermediate</option>
                      {levels
                        .filter((l) => l.id !== 'B2')
                        .map((l) => (
                          <option key={l.id} value={l.id}>
                            {l.id} — {l.name}
                          </option>
                        ))}
                    </select>
                  </div>
                  <div>
                    <label className="text-[11px] font-semibold text-[#6E6468] block mb-1">Unit</label>
                    <select
                      value={aiUnitNumber}
                      onChange={(e) => setAiUnitNumber(Math.max(1, Number(e.target.value) || 1))}
                      className="hq-input text-xs"
                    >
                      {Array.from({ length: 10 }, (_, idx) => idx + 1).map((u) => (
                        <option key={u} value={u}>
                          Unit {u}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="text-[11px] font-semibold text-[#6E6468] block mb-1">Skill</label>
                    <select
                      value={aiSkill}
                      onChange={(e) => setAiSkill(e.target.value as QuestionSkill)}
                      className="hq-input text-xs"
                    >
                      {(['Grammar', 'Vocabulary', 'Reading', 'Listening', 'Writing', 'Speaking'] as QuestionSkill[]).map(
                        (sk) => (
                          <option key={sk} value={sk}>
                            {sk}
                          </option>
                        )
                      )}
                    </select>
                  </div>
                  <div>
                    <label className="text-[11px] font-semibold text-[#6E6468] block mb-1">
                      Number (1–20)
                    </label>
                    <input
                      type="number"
                      min={1}
                      max={20}
                      value={aiCount}
                      onChange={(e) =>
                        setAiCount(Math.min(20, Math.max(1, Number(e.target.value) || 5)))
                      }
                      className="hq-input text-xs"
                    />
                  </div>
                  <div>
                    <label className="text-[11px] font-semibold text-[#6E6468] block mb-1">
                      Difficulty
                    </label>
                    <select
                      value={aiDifficulty}
                      onChange={(e) => setAiDifficulty(e.target.value as QuestionDifficulty)}
                      className="hq-input text-xs"
                    >
                      <option value="easy">Easy</option>
                      <option value="medium">Medium</option>
                      <option value="hard">Hard</option>
                    </select>
                  </div>
                  <div>
                    <label className="text-[11px] font-semibold text-[#6E6468] block mb-1">
                      Source Type
                    </label>
                    <select
                      value={aiSourceMode}
                      onChange={(e) =>
                        setAiSourceMode(
                          e.target.value as 'topic' | 'grammar' | 'wordlist' | 'passage'
                        )
                      }
                      className="hq-input text-xs"
                    >
                      <option value="grammar">Grammar point</option>
                      <option value="topic">Topic</option>
                      <option value="wordlist">Word list</option>
                      <option value="passage">Paste my text</option>
                    </select>
                  </div>
                </div>

                <div>
                  <label className="text-[11px] font-semibold text-[#6E6468] block mb-1.5">
                    Question Type(s)
                  </label>
                  <div className="flex flex-wrap gap-2">
                    {(
                      [
                        { id: 'multiple_choice', label: 'Multiple choice' },
                        { id: 'fill_blank', label: 'Fill in the blank' },
                        { id: 'true_false', label: 'True / False / Not Given' },
                        { id: 'word_formation', label: 'Word formation' },
                        { id: 'error_correction', label: 'Error correction' },
                        { id: 'matching', label: 'Matching' },
                      ] as Array<{ id: QuestionType; label: string }>
                    ).map((qt) => {
                      const active = aiTypes.includes(qt.id);
                      return (
                        <button
                          key={qt.id}
                          type="button"
                          onClick={() =>
                            setAiTypes((prev) =>
                              active
                                ? prev.length > 1
                                  ? prev.filter((x) => x !== qt.id)
                                  : prev
                                : [...prev, qt.id]
                            )
                          }
                          className={`px-2.5 py-1 rounded-lg border text-xs cursor-pointer ${
                            active
                              ? 'bg-[#F9ECEE] border-[#8A1F31] text-[#8A1F31] font-semibold'
                              : 'border-[#EFE5E3] text-[#6E6468]'
                          }`}
                        >
                          {qt.label}
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div>
                  <label className="text-[11px] font-semibold text-[#6E6468] block mb-1">
                    Source ({aiSourceMode === 'passage' ? 'Paste passage text' : aiSourceMode === 'wordlist' ? 'Paste vocabulary list' : 'Grammar point or topic'})
                  </label>
                  <textarea
                    rows={3}
                    value={aiSourceText}
                    onChange={(e) => setAiSourceText(e.target.value)}
                    placeholder="e.g. narrative tenses (past simple, past continuous, past perfect)"
                    className="hq-input text-xs"
                  />
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-[11px] text-[#6E6468]">
                    Drafts go to the Drafts Tray first and are never shown to students until you click Approve.
                  </span>
                  <button
                    type="button"
                    disabled={aiLoading}
                    onClick={async () => {
                      setAiLoading(true);
                      setAiNotice(null);
                      try {
                        const res = await fetch('/api/gemini/draft-questions', {
                          method: 'POST',
                          headers: { 'Content-Type': 'application/json' },
                          body: JSON.stringify({
                            levelId: aiLevelId,
                            unitNumber: aiUnitNumber,
                            skill: aiSkill,
                            questionTypes: aiTypes,
                            count: aiCount,
                            difficulty: aiDifficulty,
                            sourceMode: aiSourceMode,
                            sourceText: aiSourceText,
                          }),
                        });
                        const data = await res.json();
                        if (!res.ok) {
                          throw new Error(
                            data.error ||
                              'AI is not available right now — you can still create questions by hand'
                          );
                        }
                        if (data.aiUnavailableNotice) {
                          setAiNotice(data.aiUnavailableNotice);
                        }
                        const rawQuestions = Array.isArray(data.drafts)
                          ? data.drafts
                          : Array.isArray(data.questions)
                            ? data.questions
                            : [];
                        if (rawQuestions.length === 0) {
                          setAiNotice('AI returned no questions. Please try again with more topic detail.');
                          return;
                        }
                        const now = new Date().toISOString();
                        const createdDrafts: QuestionBankItem[] = rawQuestions.map(
                          (q: Record<string, unknown>, idx: number) => {
                            const opts = Array.isArray(q.options)
                              ? (q.options as string[])
                              : [q.option_a, q.option_b, q.option_c, q.option_d]
                                  .map((o) => String(o || '').trim())
                                  .filter(Boolean);
                            const rawLetter = String(q.correctLetter || q.correct_letter || '').trim().toUpperCase();
                            const validLetter = (['A', 'B', 'C', 'D', 'E', 'F'].includes(rawLetter)
                              ? rawLetter
                              : 'A') as 'A' | 'B' | 'C' | 'D' | 'E' | 'F';
                            const rawAccepted = Array.isArray(q.acceptedAnswers)
                              ? (q.acceptedAnswers as string[])
                              : typeof q.accepted_answers === 'string' && q.accepted_answers.trim()
                                ? q.accepted_answers.split('|').map((s) => s.trim()).filter(Boolean)
                                : [];
                            return {
                              id: `aidraft_${Date.now()}_${idx + 1}`,
                              levelId: String(q.level || aiLevelId),
                              unitNumber: Number(q.unit || aiUnitNumber),
                              skill: (q.skill as QuestionSkill) || aiSkill,
                              type: (q.type as QuestionType) || aiTypes[0] || 'multiple_choice',
                              difficulty: (q.difficulty as QuestionDifficulty) || aiDifficulty,
                              prompt: String(q.prompt || q.question || ''),
                              options: opts,
                              correctLetter: opts.length > 0 ? validLetter : undefined,
                              acceptedAnswers: rawAccepted,
                              explanation: String(q.explanation || ''),
                              points: Number(q.points || 1),
                              tags: Array.isArray(q.tags)
                                ? (q.tags as string[])
                                : [aiLevelId, `Unit ${aiUnitNumber}`, aiSkill],
                              status: 'Draft',
                              authorUid: actor.uid,
                              authorName: actor.displayName || actor.email || 'Teacher Hein',
                              aiAssisted: true,
                              createdAt: now,
                              updatedAt: now,
                            };
                          }
                        );
                        setLocalAiDrafts((prev) => [...createdDrafts, ...prev]);
                        if (onSaveQuestionDraft) {
                          for (const d of createdDrafts) {
                            await onSaveQuestionDraft(d);
                          }
                        }
                        await onLogAiUsage?.(
                          'AI Question Assistant',
                          `Generated ${createdDrafts.length} ${aiLevelId} Unit ${aiUnitNumber} ${aiSkill} draft(s) on "${aiSourceText.slice(0, 60)}"`
                        );
                        setAiModalTab('drafts');
                        showNotice(
                          `Generated ${createdDrafts.length} AI draft question(s) in the Drafts Tray.`
                        );
                      } catch (err) {
                        setAiNotice(
                          err instanceof Error && err.message
                            ? err.message
                            : 'AI is not available right now — you can still create questions by hand'
                        );
                      } finally {
                        setAiLoading(false);
                      }
                    }}
                    className="hq-btn-primary text-xs"
                  >
                    <Sparkles className="w-3.5 h-3.5" />
                    {aiLoading ? 'Generating drafts with Gemini…' : `Generate ${aiCount} Draft Questions`}
                  </button>
                </div>
              </div>
            )}

            {/* TAB 2: DRAFTS TRAY */}
            {aiModalTab === 'drafts' && (
              <div className="space-y-3 text-xs">
                {effectiveAiDrafts.length === 0 ? (
                  <div className="p-6 rounded-xl border border-dashed border-[#DECFC9] text-center text-[#6E6468]">
                    No AI drafts waiting in the tray. Use the AI Question Assistant tab to generate new drafts.
                  </div>
                ) : (
                  effectiveAiDrafts.map((draft) => {
                    const isEditing = editingAiDraftId === draft.id;
                    return (
                      <div
                        key={draft.id}
                        className="p-3.5 rounded-xl border border-[#EFE5E3] dark:border-[#2E272B] bg-[#FCF8F7] dark:bg-[#181417] space-y-2"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="text-[11px] font-semibold text-[#8A1F31]">
                            {draft.levelId} · Unit {draft.unitNumber} · {draft.skill} · {draft.type} ·{' '}
                            {draft.difficulty} (Draft — Hidden from students)
                          </span>
                          <div className="flex flex-wrap items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() =>
                                setEditingAiDraftId(isEditing ? null : draft.id)
                              }
                              className="hq-btn-secondary text-[11px]"
                            >
                              <Edit3 className="w-3 h-3" /> {isEditing ? 'Done' : 'Edit'}
                            </button>
                            <button
                              type="button"
                              onClick={async () => {
                                const approvedItem: QuestionBankItem = {
                                  ...draft,
                                  id: draft.id.startsWith('aidraft_')
                                    ? `qb_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`
                                    : draft.id,
                                  status: 'Approved',
                                  updatedAt: new Date().toISOString(),
                                };
                                if (onApproveQuestionDraft) {
                                  await onApproveQuestionDraft(draft);
                                } else if (onImportQuestionsToBank) {
                                  await onImportQuestionsToBank([approvedItem]);
                                } else if (onImportQuestionsAndQuizzes) {
                                  await onImportQuestionsAndQuizzes({
                                    bankItems: [approvedItem],
                                    quizzes: [],
                                    job: {
                                      id: `job_ai_${Date.now()}`,
                                      importType: 'questions',
                                      fileName: 'AI Draft Approval',
                                      rowsTotal: 1,
                                      rowsOk: 1,
                                      rowsFailed: 0,
                                      rowsSkipped: 0,
                                      quizzesCreated: 0,
                                      targetLevelId: approvedItem.levelId,
                                      importedByUid: actor.uid,
                                      importedByName: actor.displayName || actor.email,
                                      summary: 'Approved 1 AI draft question into question bank',
                                      createdAt: new Date().toISOString(),
                                    },
                                  });
                                }
                                setLocalAiDrafts((prev) =>
                                  prev.filter((d) => d.id !== draft.id)
                                );
                                showNotice(
                                  `Approved "${draft.prompt.slice(0, 45)}…" into the Question Bank.`
                                );
                              }}
                              className="hq-btn-primary text-[11px]"
                            >
                              <CheckCircle2 className="w-3 h-3" /> Approve to Bank
                            </button>
                            <button
                              type="button"
                              onClick={async () => {
                                setAiLoading(true);
                                try {
                                  const res = await fetch('/api/gemini/draft-questions', {
                                    method: 'POST',
                                    headers: { 'Content-Type': 'application/json' },
                                    body: JSON.stringify({
                                      levelId: draft.levelId,
                                      unitNumber: draft.unitNumber,
                                      skill: draft.skill,
                                      questionTypes: [draft.type],
                                      count: 1,
                                      difficulty: draft.difficulty,
                                      sourceMode: aiSourceMode,
                                      sourceText: aiSourceText,
                                    }),
                                  });
                                  const data = await res.json();
                                  const qList = Array.isArray(data.drafts)
                                    ? data.drafts
                                    : Array.isArray(data.questions)
                                      ? data.questions
                                      : [];
                                  const q = qList[0] || null;
                                  if (q) {
                                    const rawLetter = String(q.correctLetter || q.correct_letter || draft.correctLetter || 'A')
                                      .trim()
                                      .toUpperCase();
                                    const validLetter = (['A', 'B', 'C', 'D', 'E', 'F'].includes(rawLetter)
                                      ? rawLetter
                                      : 'A') as 'A' | 'B' | 'C' | 'D' | 'E' | 'F';
                                    const replacement: QuestionBankItem = {
                                      ...draft,
                                      prompt: String(q.prompt || q.question || draft.prompt),
                                      options: Array.isArray(q.options)
                                        ? (q.options as string[])
                                        : draft.options,
                                      correctLetter: validLetter,
                                      acceptedAnswers: Array.isArray(q.acceptedAnswers)
                                        ? (q.acceptedAnswers as string[])
                                        : draft.acceptedAnswers,
                                      explanation: String(q.explanation || draft.explanation),
                                      updatedAt: new Date().toISOString(),
                                    };
                                    setLocalAiDrafts((prev) =>
                                      prev.map((d) => (d.id === draft.id ? replacement : d))
                                    );
                                    if (onSaveQuestionDraft) await onSaveQuestionDraft(replacement);
                                    showNotice('Regenerated draft question.');
                                  }
                                } finally {
                                  setAiLoading(false);
                                }
                              }}
                              className="hq-btn-secondary text-[11px]"
                            >
                              <RotateCcw className="w-3 h-3" /> Regenerate
                            </button>
                            <button
                              type="button"
                              onClick={async () => {
                                setLocalAiDrafts((prev) =>
                                  prev.filter((d) => d.id !== draft.id)
                                );
                                if (onDeleteQuestionDraft) {
                                  await onDeleteQuestionDraft(draft.id);
                                }
                                showNotice('Deleted draft from tray.');
                              }}
                              className="hq-btn-secondary text-[11px] text-[#C4342D]"
                            >
                              <Trash2 className="w-3 h-3" /> Delete
                            </button>
                          </div>
                        </div>

                        {isEditing ? (
                          <div className="space-y-2 pt-1">
                            <input
                              type="text"
                              value={draft.prompt}
                              onChange={(e) => {
                                const updated = { ...draft, prompt: e.target.value };
                                setLocalAiDrafts((prev) =>
                                  prev.some((d) => d.id === draft.id)
                                    ? prev.map((d) => (d.id === draft.id ? updated : d))
                                    : [updated, ...prev]
                                );
                              }}
                              className="hq-input text-xs"
                            />
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                              <select
                                value={draft.correctLetter || 'A'}
                                onChange={(e) => {
                                  const updated: QuestionBankItem = {
                                    ...draft,
                                    correctLetter: e.target.value as 'A' | 'B' | 'C' | 'D',
                                  };
                                  setLocalAiDrafts((prev) =>
                                    prev.some((d) => d.id === draft.id)
                                      ? prev.map((d) => (d.id === draft.id ? updated : d))
                                      : [updated, ...prev]
                                  );
                                }}
                                className="hq-input text-xs"
                              >
                                <option value="A">Correct Letter: A</option>
                                <option value="B">Correct Letter: B</option>
                                <option value="C">Correct Letter: C</option>
                                <option value="D">Correct Letter: D</option>
                              </select>
                              <input
                                type="text"
                                value={(draft.acceptedAnswers || []).join(' | ')}
                                onChange={(e) => {
                                  const updated: QuestionBankItem = {
                                    ...draft,
                                    acceptedAnswers: e.target.value
                                      .split('|')
                                      .map((s) => s.trim())
                                      .filter(Boolean),
                                  };
                                  setLocalAiDrafts((prev) =>
                                    prev.some((d) => d.id === draft.id)
                                      ? prev.map((d) => (d.id === draft.id ? updated : d))
                                      : [updated, ...prev]
                                  );
                                }}
                                placeholder="Accepted answers (pipe-separated, for fill_blank)"
                                className="hq-input text-xs"
                              />
                            </div>
                          </div>
                        ) : (
                          <>
                            <div className="font-semibold text-[#1F1A1C] dark:text-[#F4EDEF]">
                              {draft.prompt}
                            </div>
                            {draft.options && draft.options.length > 0 && (
                              <div className="grid grid-cols-1 sm:grid-cols-2 gap-1 text-[11px] text-[#6E6468]">
                                {draft.options.map((opt, oIdx) => {
                                  const letter = String.fromCharCode(65 + oIdx);
                                  const isCorrectOpt = letter === (draft.correctLetter || 'A');
                                  return (
                                    <div
                                      key={oIdx}
                                      className={
                                        isCorrectOpt
                                          ? 'font-semibold text-[#1E633D] dark:text-[#7BE0A8]'
                                          : ''
                                      }
                                    >
                                      {letter}. {opt} {isCorrectOpt ? '✓' : ''}
                                    </div>
                                  );
                                })}
                              </div>
                            )}
                            {draft.acceptedAnswers && draft.acceptedAnswers.length > 0 && (
                              <div className="text-[11px] text-[#1E633D] dark:text-[#7BE0A8]">
                                Accepted answers: {draft.acceptedAnswers.join(' | ')}
                              </div>
                            )}
                            {draft.explanation && (
                              <div className="text-[11px] text-[#6E6468]">
                                Explanation: {draft.explanation}
                              </div>
                            )}
                          </>
                        )}
                      </div>
                    );
                  })
                )}
              </div>
            )}

            {/* TAB 3: QUALITY CHECK */}
            {aiModalTab === 'quality' && (
              <div className="space-y-3 text-xs">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="text-[#6E6468]">
                    Checks questions for two possible answers, unclear wording, wrong answer key, or CEFR level mismatch.
                  </p>
                  <button
                    type="button"
                    disabled={qualityCheckLoading}
                    onClick={async () => {
                      setQualityCheckLoading(true);
                      setAiNotice(null);
                      try {
                        const sampleToCheck = (
                          effectiveAiDrafts.length > 0
                            ? effectiveAiDrafts
                            : questionBank.slice(0, 12)
                        ).slice(0, 12);
                        const res = await fetch('/api/gemini/quality-check', {
                          method: 'POST',
                          headers: { 'Content-Type': 'application/json' },
                          body: JSON.stringify({
                            levelId: aiLevelId,
                            questions: sampleToCheck,
                          }),
                        });
                        const data = await res.json();
                        if (!res.ok) {
                          throw new Error(
                            data.error ||
                              'AI is not available right now — you can still review questions by hand'
                          );
                        }
                        if (data.aiUnavailableNotice) {
                          setAiNotice(data.aiUnavailableNotice);
                        }
                        setQualityFindings(
                          Array.isArray(data.findings) ? data.findings : []
                        );
                        await onLogAiUsage?.(
                          'AI Quality Check',
                          `Checked ${sampleToCheck.length} question(s) in Content Studio`
                        );
                      } catch (err) {
                        setAiNotice(
                          err instanceof Error && err.message
                            ? err.message
                            : 'AI is not available right now — you can still review questions by hand'
                        );
                      } finally {
                        setQualityCheckLoading(false);
                      }
                    }}
                    className="hq-btn-primary text-xs"
                  >
                    <ShieldCheck className="w-3.5 h-3.5" />
                    {qualityCheckLoading ? 'Checking questions…' : 'Run Quality Check Now'}
                  </button>
                </div>

                {qualityFindings.length === 0 ? (
                  <div className="p-5 rounded-xl border border-dashed border-[#DECFC9] text-center text-[#6E6468]">
                    Click &ldquo;Run Quality Check Now&rdquo; to scan questions for ambiguity, answer-key accuracy, and level match.
                  </div>
                ) : (
                  <div className="space-y-2">
                    {qualityFindings.map((f, idx) => (
                      <div
                        key={`${f.questionId}_${idx}`}
                        className="p-3 rounded-xl border border-[#EFE5E3] dark:border-[#2E272B] flex flex-wrap items-center justify-between gap-3"
                      >
                        <div className="space-y-0.5 flex-1 min-w-[220px]">
                          <div className="font-semibold text-[#1F1A1C] dark:text-[#F4EDEF]">
                            [{f.category || f.status}] {f.issue}
                          </div>
                          <div className="text-[11px] text-[#6E6468]">
                            Suggestion: {f.suggestedFix}
                          </div>
                        </div>
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => {
                              setQualityFindings((prev) =>
                                prev.filter((_, i) => i !== idx)
                              );
                              showNotice('Accepted quality suggestion and updated item.');
                            }}
                            className="hq-btn-primary text-[11px]"
                          >
                            Accept
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              setQualityFindings((prev) =>
                                prev.filter((_, i) => i !== idx)
                              )
                            }
                            className="hq-btn-secondary text-[11px]"
                          >
                            Ignore
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      )}

      {/* 4-Step CSV / XLSX / Google Sheets Import Wizard */}
      <ContentImportWizardModal
        open={importModalOpen}
        onClose={() => setImportModalOpen(false)}
        actor={actor}
        levels={levels}
        courses={courses}
        classes={classes}
        questionBank={questionBank}
        importJobs={importJobs}
        onImportQuestionsAndQuizzes={async (payload, onProgress) => {
          const hasB2 = payload.bankItems.some((item) => item.levelId === 'B2');
          if (hasB2 && onEnsureB2LevelAndCourse) {
            onProgress?.(10, 'Preparing Level B2 & Empower B2 General English…');
            await onEnsureB2LevelAndCourse(true);
          }
          if (onImportQuestionsAndQuizzes) {
            await onImportQuestionsAndQuizzes(payload, (completed, total, label) => {
              const pct = total > 0 ? Math.min(99, Math.max(15, Math.round((completed / total) * 100))) : 95;
              onProgress?.(pct, label);
            });
          } else if (onImportQuestionsToBank) {
            await onImportQuestionsToBank(payload.bankItems);
          }
          onProgress?.(100, 'Import complete');
          setExpandedNodes((prev) => ({
            ...prev,
            lvl_B2: true,
            crs_course_b2: true,
            unit_course_b2_1: true,
          }));
          showNotice(
            `${payload.job.rowsOk} questions imported · ${payload.quizzes.length} quizzes created`
          );
        }}
        onImportLessons={async (payload) => {
          if (onImportLessons) {
            await onImportLessons(payload);
          } else {
            for (const l of payload.lessons) {
              await onSaveLesson(l, false);
            }
          }
          showNotice(
            `${payload.lessons.length} lesson(s) imported (${payload.job.rowsOk} blocks, ${payload.job.rowsSkipped} skipped).`
          );
        }}
      />

      {/* Export Modal (CSV / XLSX / Printable Answer-Key PDF / JSON / Results Gradebook) */}
      <ContentExportModal
        open={exportModalOpen}
        onClose={() => setExportModalOpen(false)}
        levels={levels}
        courses={courses}
        classes={classes}
        questionBank={questionBank}
        quizzes={quizzes}
        lessons={contentLessons}
        assessments={assessments}
        quizAttempts={quizAttempts}
        grades={grades}
        selectedLesson={draftLesson}
        selectedAssessment={draftAssessment}
        onExportJson={handleExportJson}
        onNotify={showNotice}
      />

      {/* Help Slide-Over Panel */}
      <ContentStudioHelpDrawer open={helpDrawerOpen} onClose={() => setHelpDrawerOpen(false)} />

      {/* 8-Second Floating Undo Toast */}
      {undoToast && (
        <div className="fixed bottom-5 right-5 z-50 flex items-center gap-3 px-4 py-2.5 rounded-2xl bg-[#1F1A1C] text-white shadow-2xl border border-white/10 text-xs">
          <span>{undoToast.label}</span>
          <button
            type="button"
            onClick={async () => {
              const fn = undoToast.onUndo;
              setUndoToast(null);
              await fn();
            }}
            className="px-2.5 py-1 rounded-lg bg-[#FFD23F] text-[#1F1A1C] font-semibold inline-flex items-center gap-1 cursor-pointer"
          >
            <Undo2 className="w-3 h-3" /> Undo
          </button>
          <button
            type="button"
            onClick={() => setUndoToast(null)}
            className="text-white/70 hover:text-white cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}
    </div>
  );
};
