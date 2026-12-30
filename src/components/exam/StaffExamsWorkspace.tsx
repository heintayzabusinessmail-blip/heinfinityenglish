import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  Archive,
  BookOpen,
  Camera,
  Check,
  ChevronLeft,
  ChevronRight,
  Clock,
  Copy,
  Download,
  Eye,
  FileSpreadsheet,
  HelpCircle,
  Lock,
  MoreHorizontal,
  Pencil,
  Plus,
  RefreshCw,
  RotateCcw,
  Search,
  StopCircle,
  Trash2,
  Unlock,
  X,
} from 'lucide-react';
import type { ClassCohort, Enrollment, Level, UserProfile } from '../../types/hq';
import type {
  ExamAssignmentDoc,
  ExamAttemptDoc,
  ExamContentChunkDoc,
  ExamDoc,
  ExamProctorReportDoc,
  ExamResultDoc,
  ExamType,
} from '../../types/exam';
import {
  checkHasOldExamProctorPhotos,
  createExamDraftInFirestore,
  deleteOldExamProctorPhotos,
  duplicateExamInFirestore,
  loadExamForStudioEditor,
  loadStaffAttemptsResultsReports,
  loadStaffExamsHomeData,
  setExamStatusInFirestore,
  teacherAddMinutesToAttempt,
  teacherEndAttempt,
  teacherUnlockAttempt,
  timestampToMs,
} from '../../services/examService';
import {
  EXAM_TEMPLATES,
  type ExamStudioDraft,
  type ExamTemplateId,
  createDraftFromTemplate,
  exportExamDraftToCsv,
  isPermissionDeniedError,
  triggerCsvDownload,
} from '../../utils/examStudio';
import { ExamMarkingWorkspace } from './ExamMarkingWorkspace';
import { ExamStudioEditor } from './ExamStudioEditor';
import { ExamImportModal } from './ExamImportModal';
import { ExamPreviewModal } from './ExamPreviewModal';
import { ExamAssignManagerModal } from './ExamAssignManagerModal';
import { ExamTeacherGuideView } from './ExamTeacherGuideView';

interface StaffExamsWorkspaceProps {
  actorUid: string;
  actorName: string;
  actorEmail?: string;
  actorRole?: string;
  isOwner?: boolean;
  isOwnerOrAdmin: boolean;
  classes: ClassCohort[];
  enrollments: Enrollment[];
  students: UserProfile[];
  levels: Level[];
  onOpenStudentRecord?: (studentUid: string) => void;
}

type ComputedExamStatus = 'draft' | 'ready' | 'assigned' | 'finished' | 'archived';

const GUIDE_HIDDEN_KEY = 'heinfinity_exam_guide_bar_hidden_v1';
const EXAMS_PER_PAGE = 12;

function getAddedQuestionCount(exam: ExamDoc): { added: number; planned: number } {
  const hasAddedField = (exam.blueprint || []).some((bp) => typeof bp.addedCount === 'number');
  const planned = Math.max(
    1,
    (exam.blueprint || []).reduce((sum, bp) => sum + (bp.itemCount || 0), 0) || exam.itemCount || 1
  );
  if (hasAddedField) {
    const added = (exam.blueprint || []).reduce((sum, bp) => sum + (bp.addedCount || 0), 0);
    return { added, planned };
  }
  return { added: exam.itemCount || 0, planned };
}

function formatExamTypeLabel(t: ExamType, isMy: boolean): string {
  if (t === 'mid_term') return isMy ? 'ကာလလယ် စာမေးပွဲ' : 'Mid-Term';
  if (t === 'final') return isMy ? 'အပြီးသတ် စာမေးပွဲ' : 'Final Exam';
  return isMy ? 'ယူနစ် စာမေးပွဲ' : 'Unit Progress';
}

export const StaffExamsWorkspace: React.FC<StaffExamsWorkspaceProps> = ({
  actorUid,
  actorName,
  actorEmail,
  actorRole,
  isOwner = false,
  isOwnerOrAdmin,
  classes,
  enrollments,
  students,
  levels,
  onOpenStudentRecord,
}) => {
  const { i18n } = useTranslation();
  const isMy = i18n.language === 'my';

  const [activeTab, setActiveTab] = useState<'exams' | 'marking' | 'monitor'>('exams');
  const [showGuideView, setShowGuideView] = useState(false);
  const [guideBarHidden, setGuideBarHidden] = useState<boolean>(() => {
    try {
      return window.localStorage.getItem(GUIDE_HIDDEN_KEY) === '1';
    } catch {
      return false;
    }
  });

  // Home data (LOW READS: exams + assignments + settings/general ONLY)
  const [loadingHome, setLoadingHome] = useState(true);
  const [exams, setExams] = useState<ExamDoc[]>([]);
  const [assignments, setAssignments] = useState<ExamAssignmentDoc[]>([]);
  const [examPortalMode, setExamPortalMode] = useState<'off' | 'test_only' | 'on'>('off');

  // Marking / Live Monitor / Progress data (lazy-loaded when needed)
  const [markingLoaded, setMarkingLoaded] = useState(false);
  const [loadingMarking, setLoadingMarking] = useState(false);
  const [attempts, setAttempts] = useState<ExamAttemptDoc[]>([]);
  const [results, setResults] = useState<ExamResultDoc[]>([]);
  const [reports, setReports] = useState<ExamProctorReportDoc[]>([]);

  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busyActionId, setBusyActionId] = useState<string | null>(null);

  // Filters & Pagination (12 per page)
  const [filterLevel, setFilterLevel] = useState('');
  const [filterType, setFilterType] = useState<'' | ExamType>('');
  const [filterStatus, setFilterStatus] = useState<'active' | ComputedExamStatus>('active');
  const [searchQuery, setSearchQuery] = useState('');
  const [page, setPage] = useState(1);
  const [openMoreId, setOpenMoreId] = useState<string | null>(null);

  // "+ New exam" Template Picker Modal
  const [showNewModal, setShowNewModal] = useState(false);
  const [selectedTemplate, setSelectedTemplate] = useState<ExamTemplateId | null>(null);
  const [newTitle, setNewTitle] = useState('');
  const [newLevel, setNewLevel] = useState(levels[0]?.code || 'B1');
  const [newUnitsText, setNewUnitsText] = useState('');
  const [newMinutes, setNewMinutes] = useState(60);
  const [newPassMark, setNewPassMark] = useState(60);
  const [newMidOrFinal, setNewMidOrFinal] = useState<'mid_term' | 'final'>('mid_term');
  const [copySourceId, setCopySourceId] = useState('');
  const [creatingExam, setCreatingExam] = useState(false);

  // Active Studio Editor
  const [activeEditor, setActiveEditor] = useState<{
    draft: ExamStudioDraft;
    packedChunks: Array<Omit<ExamContentChunkDoc, 'updatedAt'>>;
    focusQuestionId?: string | null;
  } | null>(null);

  // Modals: Import, Preview, Assign / Progress
  const [importTargetDraft, setImportTargetDraft] = useState<ExamStudioDraft | null>(null);
  const [showImportModal, setShowImportModal] = useState(false);
  const [previewDraft, setPreviewDraft] = useState<ExamStudioDraft | null>(null);
  const [assignModalState, setAssignModalState] = useState<{
    mode: 'assign' | 'manage';
    exam: ExamDoc;
    assignment?: ExamAssignmentDoc | null;
  } | null>(null);

  // Monitor actions & Owner-only 30-day photo cleanup
  const [monitorBusyId, setMonitorBusyId] = useState<string | null>(null);
  const [cleaningPhotos, setCleaningPhotos] = useState(false);
  const [hasOldPhotos, setHasOldPhotos] = useState(false);

  const formatFriendlyError = useCallback(
    (err: unknown, fallback: string): string => {
      const code = typeof err === 'object' && err !== null && 'code' in err ? String((err as { code?: unknown }).code) : '';
      const rawMessage = err instanceof Error ? err.message : String(err || '');
      console.warn('[Exams Firestore]', { code, message: rawMessage });
      if (isPermissionDeniedError(err)) {
        if (isOwnerOrAdmin) {
          return rawMessage
            ? `Firebase blocked this exam request: ${rawMessage}`
            : 'Firebase blocked this exam request (permission-denied).';
        }
        return 'You do not have permission for this exam action yet.';
      }
      return rawMessage || fallback;
    },
    [isOwnerOrAdmin]
  );

  const loadHome = useCallback(async () => {
    setLoadingHome(true);
    setError(null);
    try {
      const data = await loadStaffExamsHomeData({ actorUid, isOwnerOrAdmin });
      setExams(data.exams);
      setAssignments(data.assignments);
      setExamPortalMode(data.examPortalMode);
    } catch (err) {
      setError(formatFriendlyError(err, 'Could not load exams right now.'));
    } finally {
      setLoadingHome(false);
    }
  }, [actorUid, isOwnerOrAdmin, formatFriendlyError]);

  const loadMarkingAndMonitor = useCallback(async () => {
    setLoadingMarking(true);
    try {
      const data = await loadStaffAttemptsResultsReports({ actorUid, isOwnerOrAdmin });
      setAttempts(data.attempts);
      setResults(data.results);
      setReports(data.reports);
      setMarkingLoaded(true);
    } catch (err) {
      setError(formatFriendlyError(err, 'Could not load student exam submissions.'));
    } finally {
      setLoadingMarking(false);
    }
  }, [actorUid, isOwnerOrAdmin, formatFriendlyError]);

  useEffect(() => {
    void loadHome();
  }, [loadHome]);

  // Owner-only 1-read check for photos older than 30 days
  useEffect(() => {
    if (!isOwner) return;
    let active = true;
    checkHasOldExamProctorPhotos(30)
      .then((found) => {
        if (active) setHasOldPhotos(found);
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [isOwner]);

  // Lazy-load attempts/results/reports ONLY when teacher opens Marking or Live Monitor
  useEffect(() => {
    if ((activeTab === 'marking' || activeTab === 'monitor') && !markingLoaded && !loadingMarking) {
      void loadMarkingAndMonitor();
    }
  }, [activeTab, markingLoaded, loadingMarking, loadMarkingAndMonitor]);

  // Live Monitor: auto-refresh every 60 seconds ONLY when visible (zero live listeners)
  useEffect(() => {
    if (activeTab !== 'monitor') return;
    const timer = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        void loadMarkingAndMonitor();
      }
    }, 60 * 1000);
    return () => window.clearInterval(timer);
  }, [activeTab, loadMarkingAndMonitor]);

  const getExamLatestAssignment = useCallback(
    (examId: string): ExamAssignmentDoc | null => {
      const list = assignments
        .filter((a) => a.examId === examId)
        .sort((a, b) => timestampToMs(b.updatedAt) - timestampToMs(a.updatedAt));
      return list[0] || null;
    },
    [assignments]
  );

  const getComputedStatus = useCallback(
    (exam: ExamDoc): ComputedExamStatus => {
      if (exam.status === 'archived') return 'archived';
      const examAssigns = assignments.filter((a) => a.examId === exam.id);
      if (examAssigns.length > 0) {
        const now = Date.now();
        const hasOpen = examAssigns.some(
          (a) => a.status === 'open' && timestampToMs(a.closesAt) > now
        );
        return hasOpen ? 'assigned' : 'finished';
      }
      if (exam.status === 'ready' || exam.status === 'published') return 'ready';
      return 'draft';
    },
    [assignments]
  );

  const filteredExams = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return [...exams]
      .filter((ex) => {
        const st = getComputedStatus(ex);
        // Archived exams stay hidden unless Archived filter is explicitly selected
        if (filterStatus === 'active') {
          if (st === 'archived') return false;
        } else if (st !== filterStatus) {
          return false;
        }
        if (filterLevel && (ex.levelId || '').toLowerCase() !== filterLevel.toLowerCase()) {
          return false;
        }
        if (filterType && ex.examType !== filterType) {
          return false;
        }
        if (q && !(ex.title || '').toLowerCase().includes(q)) {
          return false;
        }
        return true;
      })
      .sort((a, b) => timestampToMs(b.updatedAt) - timestampToMs(a.updatedAt));
  }, [exams, filterLevel, filterType, filterStatus, searchQuery, getComputedStatus]);

  const totalPages = Math.max(1, Math.ceil(filteredExams.length / EXAMS_PER_PAGE));
  const safePage = Math.min(page, totalPages);
  const pagedExams = filteredExams.slice(
    (safePage - 1) * EXAMS_PER_PAGE,
    safePage * EXAMS_PER_PAGE
  );

  useEffect(() => {
    setPage(1);
  }, [filterLevel, filterType, filterStatus, searchQuery]);

  const toMarkCount = useMemo(() => {
    const returnedIds = new Set(
      results.filter((r) => r.markingStatus === 'returned').map((r) => r.attemptId)
    );
    return attempts.filter((a) => a.status === 'submitted' && !returnedIds.has(a.id)).length;
  }, [attempts, results]);

  const inProgressAttempts = useMemo(
    () => attempts.filter((a) => a.status === 'in_progress'),
    [attempts]
  );

  const toggleGuideBar = () => {
    const next = !guideBarHidden;
    setGuideBarHidden(next);
    try {
      window.localStorage.setItem(GUIDE_HIDDEN_KEY, next ? '1' : '0');
    } catch {
      // ignore
    }
  };

  // Open an exam in Studio Editor
  const handleOpenEditor = async (examId: string, focusQuestionId?: string | null) => {
    setBusyActionId(examId);
    setError(null);
    try {
      const loaded = await loadExamForStudioEditor({ examId, actorUid, isOwnerOrAdmin });
      setActiveEditor({
        draft: loaded.draft,
        packedChunks: loaded.packedChunks,
        focusQuestionId: focusQuestionId || null,
      });
    } catch (err) {
      setError(formatFriendlyError(err, 'Could not open this exam.'));
    } finally {
      setBusyActionId(null);
    }
  };

  // Preview an exam directly from card More menu
  const handlePreviewExamFromCard = async (examId: string) => {
    setBusyActionId(examId);
    setError(null);
    try {
      const loaded = await loadExamForStudioEditor({ examId, actorUid, isOwnerOrAdmin });
      setPreviewDraft(loaded.draft);
    } catch (err) {
      setError(formatFriendlyError(err, 'Could not open preview.'));
    } finally {
      setBusyActionId(null);
    }
  };

  // Export CSV directly from card More menu
  const handleExportExamCsv = async (exam: ExamDoc) => {
    setBusyActionId(exam.id);
    setError(null);
    try {
      const loaded = await loadExamForStudioEditor({
        examId: exam.id,
        actorUid,
        isOwnerOrAdmin,
      });
      const csv = exportExamDraftToCsv(loaded.draft);
      const safeFile = (exam.title || exam.id).replace(/[^a-zA-Z0-9_-]+/g, '_').slice(0, 48);
      triggerCsvDownload(`${safeFile}.csv`, csv);
      setNotice(`Exported "${exam.title}" to CSV.`);
    } catch (err) {
      setError(formatFriendlyError(err, 'Could not export CSV.'));
    } finally {
      setBusyActionId(null);
    }
  };

  // Copy exam from card More menu
  const handleCopyExamFromCard = async (exam: ExamDoc) => {
    setBusyActionId(exam.id);
    setError(null);
    try {
      const copied = await duplicateExamInFirestore({
        sourceExamId: exam.id,
        actorUid,
        teacherIds: [actorUid],
        isOwnerOrAdmin,
      });
      await loadHome();
      setActiveEditor({
        draft: copied.draft,
        packedChunks: copied.packed.chunks,
      });
    } catch (err) {
      setError(formatFriendlyError(err, 'Could not copy exam.'));
    } finally {
      setBusyActionId(null);
    }
  };

  // Archive / Restore exam (never deletes attempts or results)
  const handleToggleArchive = async (exam: ExamDoc, archive: boolean) => {
    setBusyActionId(exam.id);
    setError(null);
    try {
      await setExamStatusInFirestore(exam.id, archive ? 'archived' : 'draft');
      setNotice(
        archive
          ? `"${exam.title}" moved to Archived. All student attempts and results remain safe.`
          : `"${exam.title}" restored to Draft.`
      );
      await loadHome();
    } catch (err) {
      setError(formatFriendlyError(err, 'Could not update exam status.'));
    } finally {
      setBusyActionId(null);
    }
  };

  // Open Assign or See Progress modal
  const handleOpenAssignModal = async (exam: ExamDoc, mode: 'assign' | 'manage') => {
    if (!markingLoaded) {
      await loadMarkingAndMonitor();
    }
    const latestAsg = getExamLatestAssignment(exam.id);
    setAssignModalState({ mode, exam, assignment: latestAsg });
  };

  // "+ New exam" Template Selection -> Create
  const openNewExamWizard = () => {
    setSelectedTemplate(null);
    setNewTitle('');
    setNewLevel(levels[0]?.code || 'B1');
    setNewUnitsText('');
    setNewMinutes(60);
    setNewPassMark(60);
    setNewMidOrFinal('mid_term');
    setCopySourceId(exams.find((e) => e.status !== 'archived')?.id || '');
    setShowNewModal(true);
  };

  const handleChooseTemplate = (tplId: ExamTemplateId) => {
    setSelectedTemplate(tplId);
    if (tplId !== 'copy_existing') {
      const spec = EXAM_TEMPLATES[tplId];
      setNewMinutes(spec.durationMinutes);
      setNewPassMark(spec.passMarkPct);
      if (!newTitle) {
        setNewTitle(tplId === 'quick_practice' ? 'Quick Practice Exam' : '');
      }
    }
  };

  const handleCreateFromWizard = async () => {
    if (!selectedTemplate) return;
    setCreatingExam(true);
    setError(null);
    try {
      if (selectedTemplate === 'copy_existing') {
        if (!copySourceId) {
          throw new Error('Please choose an exam to copy.');
        }
        const copied = await duplicateExamInFirestore({
          sourceExamId: copySourceId,
          actorUid,
          teacherIds: [actorUid],
          newTitle: newTitle.trim() || undefined,
          isOwnerOrAdmin,
        });
        setShowNewModal(false);
        await loadHome();
        setActiveEditor({ draft: copied.draft, packedChunks: copied.packed.chunks });
        return;
      }

      const unitTags = newUnitsText
        .split(/[,;]/)
        .map((u) => u.trim())
        .filter(Boolean);
      const draft = createDraftFromTemplate({
        templateId: selectedTemplate,
        title: newTitle.trim() || EXAM_TEMPLATES[selectedTemplate].name,
        levelId: newLevel || 'B1',
        examType:
          selectedTemplate === 'mid_term_final'
            ? newMidOrFinal
            : EXAM_TEMPLATES[selectedTemplate].examType,
        unitTags,
        durationMinutes: newMinutes,
        passMarkPct: newPassMark,
        actorUid,
      });

      const created = await createExamDraftInFirestore(draft);
      if (created.partialError) {
        // Step 1 succeeded (exam doc created in draft), Step 2 failed
        setError(
          `The exam shell was saved as a draft, but saving its question slot failed: ${created.partialError}`
        );
      }
      draft.serverUpdatedAtMs = created.serverUpdatedAtMs;
      setShowNewModal(false);
      await loadHome();
      setActiveEditor({ draft, packedChunks: created.packed.chunks });
    } catch (err) {
      // Step 1 failed -> nothing was saved! Never say "stayed in draft".
      setError(formatFriendlyError(err, 'Could not create exam. Nothing was saved.'));
    } finally {
      setCreatingExam(false);
    }
  };

  // Import new exam from CSV/Excel
  const handleImportAsNewExam = async (draft: ExamStudioDraft) => {
    const created = await createExamDraftInFirestore(draft);
    if (created.partialError) {
      throw new Error(created.partialError);
    }
    draft.serverUpdatedAtMs = created.serverUpdatedAtMs;
    await loadHome();
    setActiveEditor({ draft, packedChunks: created.packed.chunks });
    setNotice(`Imported "${draft.title}" (${draft.items.length} questions).`);
  };

  const handleCleanupOldPhotos = async () => {
    setCleaningPhotos(true);
    try {
      const count = await deleteOldExamProctorPhotos(30);
      const stillHas = await checkHasOldExamProctorPhotos(30);
      setHasOldPhotos(stillHas);
      setNotice(
        count > 0
          ? `Deleted ${count} exam photo(s) older than 30 days.`
          : 'No exam photos older than 30 days found.'
      );
    } catch (err) {
      setError(formatFriendlyError(err, 'Could not delete old photos.'));
    } finally {
      setCleaningPhotos(false);
    }
  };

  const availableLevels = useMemo(() => {
    const set = new Set<string>(levels.map((l) => l.code));
    exams.forEach((e) => {
      if (e.levelId) set.add(e.levelId);
    });
    return Array.from(set).filter(Boolean);
  }, [levels, exams]);

  // --------------------------------------------------------------------------
  // RENDER SUB-VIEWS: TEACHER HELP GUIDE OR STUDIO EDITOR
  // --------------------------------------------------------------------------
  if (showGuideView) {
    return (
      <ExamTeacherGuideView
        onBack={() => setShowGuideView(false)}
        onStartNewExam={() => {
          setShowGuideView(false);
          openNewExamWizard();
        }}
      />
    );
  }

  if (activeEditor) {
    return (
      <>
        <ExamStudioEditor
          key={activeEditor.draft.id}
          initialDraft={activeEditor.draft}
          initialPackedChunks={activeEditor.packedChunks}
          initialFocusQuestionId={activeEditor.focusQuestionId}
          levels={levels}
          actorUid={actorUid}
          isOwnerOrAdmin={isOwnerOrAdmin}
          onOpenImport={(draft) => {
            setImportTargetDraft(draft);
            setShowImportModal(true);
          }}
          onOpenPreview={(draft) => setPreviewDraft(draft)}
          onOpenCopiedDraft={(draft, chunks) =>
            setActiveEditor({ draft, packedChunks: chunks })
          }
          onExit={() => {
            setActiveEditor(null);
            void loadHome();
          }}
        />
        {showImportModal && (
          <ExamImportModal
            levels={levels}
            actorUid={actorUid}
            targetDraft={importTargetDraft}
            onImportAsNewExam={handleImportAsNewExam}
            onAddToCurrentExam={(merged) =>
              setActiveEditor((prev) =>
                prev ? { ...prev, draft: merged } : null
              )
            }
            onClose={() => setShowImportModal(false)}
          />
        )}
        {previewDraft && (
          <ExamPreviewModal
            draft={previewDraft}
            onEditQuestion={(qId) => {
              setPreviewDraft(null);
              setActiveEditor((prev) => (prev ? { ...prev, focusQuestionId: qId } : null));
            }}
            onClose={() => setPreviewDraft(null)}
          />
        )}
      </>
    );
  }

  // --------------------------------------------------------------------------
  // RENDER EXAMS HOME PAGE (No duplicate title!)
  // --------------------------------------------------------------------------

  return (
    <div className="max-w-6xl mx-auto space-y-5">
      {/* Top Tabs + Primary Actions Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-stone-200 dark:border-slate-700 pb-3">
        <div className="flex flex-wrap items-center gap-1">
          {(
            [
              { id: 'exams', label: isMy ? 'ကျွန်ုပ်၏ စာမေးပွဲများ' : 'My exams' },
              {
                id: 'marking',
                label: markingLoaded
                  ? `${isMy ? 'အမှတ်ပေးခြင်း' : 'Marking'} (${toMarkCount})`
                  : isMy
                    ? 'အမှတ်ပေးခြင်း'
                    : 'Marking',
              },
              {
                id: 'monitor',
                label: markingLoaded
                  ? `${isMy ? 'တိုက်ရိုက်ကြည့်ရှု' : 'Live monitor'} (${inProgressAttempts.length})`
                  : isMy
                    ? 'တိုက်ရိုက်ကြည့်ရှု'
                    : 'Live monitor',
              },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id)}
              className={`px-3.5 py-2 text-sm font-medium rounded-md transition-colors min-h-[40px] ${
                activeTab === tab.id
                  ? 'bg-rose-50 dark:bg-rose-950/50 text-rose-900 dark:text-rose-200'
                  : 'text-stone-600 dark:text-slate-300 hover:text-stone-900 dark:hover:text-white'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={openNewExamWizard}
            className="inline-flex items-center gap-1.5 px-4 py-2 bg-rose-800 hover:bg-rose-900 text-white rounded-md text-sm font-medium min-h-[42px]"
          >
            <Plus className="w-4 h-4" />
            {isMy ? 'စာမေးပွဲအသစ်' : 'New exam'}
          </button>
          <button
            type="button"
            onClick={() => {
              setImportTargetDraft(null);
              setShowImportModal(true);
            }}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 border border-stone-300 dark:border-slate-600 bg-white dark:bg-slate-900 hover:bg-stone-50 dark:hover:bg-slate-800 rounded-md text-sm font-medium text-stone-800 dark:text-slate-200 min-h-[42px]"
          >
            <FileSpreadsheet className="w-4 h-4" />
            {isMy ? 'ဖိုင်မှ သွင်းမည်' : 'Import from file'}
          </button>
          <button
            type="button"
            disabled={loadingHome || loadingMarking}
            onClick={() => {
              void loadHome();
              if (activeTab !== 'exams' || markingLoaded) void loadMarkingAndMonitor();
            }}
            className="inline-flex items-center gap-1.5 px-3 py-2 border border-stone-300 dark:border-slate-600 bg-white dark:bg-slate-900 hover:bg-stone-50 dark:hover:bg-slate-800 rounded-md text-sm font-medium text-stone-700 dark:text-slate-200 min-h-[42px]"
          >
            <RefreshCw className={`w-4 h-4 ${loadingHome || loadingMarking ? 'animate-spin' : ''}`} />
            {isMy ? 'ပြန်ဖတ်' : 'Refresh'}
          </button>
          <button
            type="button"
            onClick={() => setShowGuideView(true)}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-stone-600 dark:text-slate-300 hover:text-rose-800 dark:hover:text-rose-300 min-h-[40px]"
          >
            <HelpCircle className="w-4 h-4" />
            {isMy ? 'စာမေးပွဲ ဖန်တီးနည်း' : 'How to make an exam'}
          </button>
        </div>
      </div>

      {/* Hideable 6-step guide bar */}
      {activeTab === 'exams' && !guideBarHidden ? (
        <div className="bg-stone-50 dark:bg-slate-900/70 border border-stone-200 dark:border-slate-700 rounded-lg px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-stone-700 dark:text-slate-300">
            <span className="font-semibold text-stone-900 dark:text-slate-100">
              {isMy ? 'အဆင့်များ -' : 'Steps:'}
            </span>
            <span>1 Create</span>
            <span className="text-stone-400">&gt;</span>
            <span>2 Add questions</span>
            <span className="text-stone-400">&gt;</span>
            <span>3 Check</span>
            <span className="text-stone-400">&gt;</span>
            <span>4 Preview</span>
            <span className="text-stone-400">&gt;</span>
            <span>5 Assign</span>
            <span className="text-stone-400">&gt;</span>
            <span>6 Mark and return</span>
          </div>
          <button
            type="button"
            onClick={toggleGuideBar}
            className="text-stone-500 hover:text-stone-800 dark:hover:text-slate-200 underline"
          >
            {isMy ? 'ဖျောက်ထားမည်' : 'Hide'}
          </button>
        </div>
      ) : activeTab === 'exams' ? (
        <div className="flex justify-end">
          <button
            type="button"
            onClick={toggleGuideBar}
            className="text-xs text-stone-500 hover:text-stone-800 dark:hover:text-slate-200 inline-flex items-center gap-1"
          >
            <BookOpen className="w-3.5 h-3.5" />
            {isMy ? 'အဆင့် ၆ ဆင့် လမ်းညွှန်ပြမည်' : 'Show 6-step guide'}
          </button>
        </div>
      ) : null}

      {/* Error & Notice Banners */}
      {error && (
        <div className="p-4 border border-rose-300 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/40 rounded-md text-sm text-rose-900 dark:text-rose-200 flex items-center justify-between gap-2">
          <span>{error}</span>
          <button type="button" onClick={() => setError(null)} className="text-xs underline">
            Dismiss
          </button>
        </div>
      )}
      {notice && (
        <div className="p-3.5 border border-stone-300 dark:border-slate-600 bg-stone-50 dark:bg-slate-800 rounded-md text-sm text-stone-800 dark:text-slate-100 flex items-center justify-between gap-2">
          <span className="flex items-center gap-2">
            <Check className="w-4 h-4 text-emerald-700 shrink-0" />
            {notice}
          </span>
          <button type="button" onClick={() => setNotice(null)} className="text-xs underline">
            Dismiss
          </button>
        </div>
      )}

      {/* Owner-only reminder when photos older than 30 days exist */}
      {isOwner && hasOldPhotos && (
        <div className="p-3.5 border border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/40 rounded-md text-xs text-amber-950 dark:text-amber-100 flex flex-wrap items-center justify-between gap-3">
          <span className="flex items-center gap-2 font-medium">
            <Camera className="w-4 h-4 shrink-0 text-amber-700 dark:text-amber-300" />
            Some exam camera photos are older than 30 days.
          </span>
          <button
            type="button"
            disabled={cleaningPhotos}
            onClick={() => void handleCleanupOldPhotos()}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-amber-800 hover:bg-amber-900 disabled:opacity-50 text-white rounded text-xs font-semibold"
          >
            <Trash2 className="w-3.5 h-3.5" />
            {cleaningPhotos ? 'Deleting...' : 'Delete photos older than 30 days'}
          </button>
        </div>
      )}

      {/* TAB 1: MY EXAMS */}
      {activeTab === 'exams' && (
        <div className="space-y-4">
          {/* Filters row */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2.5">
            <div className="relative lg:col-span-2">
              <Search className="w-4 h-4 text-stone-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder={isMy ? 'စာမေးပွဲ အမည်ဖြင့် ရှာရန်...' : 'Search by exam name...'}
                className="w-full pl-9 pr-3 py-2 border border-stone-300 dark:border-slate-600 rounded-md text-sm bg-white dark:bg-slate-900 min-h-[42px]"
              />
            </div>
            <select
              value={filterLevel}
              onChange={(e) => setFilterLevel(e.target.value)}
              className="px-3 py-2 border border-stone-300 dark:border-slate-600 rounded-md text-sm bg-white dark:bg-slate-900 min-h-[42px]"
            >
              <option value="">{isMy ? 'အဆင့်အားလုံး' : 'All levels'}</option>
              {availableLevels.map((lvl) => (
                <option key={lvl} value={lvl}>
                  Level {lvl}
                </option>
              ))}
            </select>
            <select
              value={filterType}
              onChange={(e) => setFilterType(e.target.value as '' | ExamType)}
              className="px-3 py-2 border border-stone-300 dark:border-slate-600 rounded-md text-sm bg-white dark:bg-slate-900 min-h-[42px]"
            >
              <option value="">{isMy ? 'အမျိုးအစားအားလုံး' : 'All types'}</option>
              <option value="unit_progress">{isMy ? 'ယူနစ် စာမေးပွဲ' : 'Unit Progress'}</option>
              <option value="mid_term">{isMy ? 'ကာလလယ် စာမေးပွဲ' : 'Mid-Term'}</option>
              <option value="final">{isMy ? 'အပြီးသတ် စာမေးပွဲ' : 'Final Exam'}</option>
            </select>
            <select
              value={filterStatus}
              onChange={(e) =>
                setFilterStatus(e.target.value as 'active' | ComputedExamStatus)
              }
              className="px-3 py-2 border border-stone-300 dark:border-slate-600 rounded-md text-sm bg-white dark:bg-slate-900 min-h-[42px]"
            >
              <option value="active">{isMy ? 'လက်ရှိ စာမေးပွဲများ' : 'All active'}</option>
              <option value="draft">Draft</option>
              <option value="ready">Ready</option>
              <option value="assigned">Assigned</option>
              <option value="finished">Finished</option>
              <option value="archived">Archived</option>
            </select>
          </div>

          {/* Exam Cards List */}
          {loadingHome ? (
            <div className="bg-white dark:bg-slate-900 border border-stone-200 dark:border-slate-700 rounded-lg p-8 text-center text-sm text-stone-500">
              {isMy ? 'စာမေးပွဲများ ဖတ်နေသည်...' : 'Loading exams...'}
            </div>
          ) : pagedExams.length === 0 ? (
            <div className="bg-white dark:bg-slate-900 border border-stone-200 dark:border-slate-700 rounded-lg p-10 text-center space-y-3">
              <p className="text-base font-semibold text-stone-900 dark:text-slate-100">
                {exams.length === 0
                  ? isMy
                    ? 'စာမေးပွဲ မရှိသေးပါ'
                    : 'No exams yet'
                  : isMy
                    ? 'ရှာဖွေမှုနှင့် ကိုက်ညီသော စာမေးပွဲ မတွေ့ပါ'
                    : 'No exams match these filters'}
              </p>
              <p className="text-xs text-stone-500 dark:text-slate-400 max-w-md mx-auto">
                {exams.length === 0
                  ? isMy
                    ? '"+ စာမေးပွဲအသစ်" ကို နှိပ်ပြီး အသင့်ပြင်ထားသော ပုံစံတစ်ခုဖြင့် စတင်ဖန်တီးနိုင်ပါသည်။'
                    : 'Click "+ New exam" to start from a ready-made template, or "Import from file" to upload a spreadsheet.'
                  : 'Try clearing a filter or searching with another word.'}
              </p>
              {exams.length === 0 && (
                <div className="pt-1">
                  <button
                    type="button"
                    onClick={openNewExamWizard}
                    className="inline-flex items-center gap-1.5 px-4 py-2 bg-rose-800 hover:bg-rose-900 text-white rounded-md text-sm font-medium min-h-[42px]"
                  >
                    <Plus className="w-4 h-4" />
                    {isMy ? 'ပထမဆုံး စာမေးပွဲ ဖန်တီးမည်' : 'Create your first exam'}
                  </button>
                </div>
              )}
            </div>
          ) : (
            <div className="space-y-2.5">
              {pagedExams.map((exam) => {
                const status = getComputedStatus(exam);
                const { added, planned } = getAddedQuestionCount(exam);
                const lastChanged = timestampToMs(exam.updatedAt);
                const isBusy = busyActionId === exam.id;
                const moreOpen = openMoreId === exam.id;

                const statusLabel =
                  status === 'draft'
                    ? 'Draft'
                    : status === 'ready'
                      ? 'Ready'
                      : status === 'assigned'
                        ? 'Assigned'
                        : status === 'finished'
                          ? 'Finished'
                          : 'Archived';

                const statusTone =
                  status === 'ready'
                    ? 'text-emerald-700 dark:text-emerald-300'
                    : status === 'assigned'
                      ? 'text-sky-700 dark:text-sky-300'
                      : status === 'finished'
                        ? 'text-indigo-700 dark:text-indigo-300'
                        : status === 'archived'
                          ? 'text-stone-400'
                          : 'text-amber-700 dark:text-amber-300';

                // ONE main button per card showing the exact next step
                const primaryCta =
                  status === 'draft'
                    ? {
                        label: isMy ? 'ဆက်လုပ်မည်' : 'Continue',
                        onClick: () => void handleOpenEditor(exam.id),
                      }
                    : status === 'ready'
                      ? {
                          label: isMy ? 'ချပေးမည်' : 'Assign',
                          onClick: () => void handleOpenAssignModal(exam, 'assign'),
                        }
                      : status === 'assigned'
                        ? {
                            label: isMy ? 'တိုးတက်မှုကြည့်ရန်' : 'See progress',
                            onClick: () => void handleOpenAssignModal(exam, 'manage'),
                          }
                        : status === 'finished'
                          ? {
                              label: isMy ? 'အမှတ်ပေးမည်' : 'Mark',
                              onClick: () => setActiveTab('marking'),
                            }
                          : {
                              label: isMy ? 'ပြန်ထုတ်မည်' : 'Restore',
                              onClick: () => void handleToggleArchive(exam, false),
                            };

                const latestAssignment = getExamLatestAssignment(exam.id);
                const cameraLabel = latestAssignment
                  ? latestAssignment.cameraMode === 'required'
                    ? 'Required'
                    : latestAssignment.cameraMode === 'optional'
                      ? 'Optional'
                      : 'Off'
                  : null;

                return (
                  <div
                    key={exam.id}
                    className="bg-white dark:bg-slate-900 border border-stone-200 dark:border-slate-700 rounded-lg p-4 sm:p-5 flex flex-wrap items-center justify-between gap-4"
                  >
                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-stone-500 dark:text-slate-400 tabular-nums">
                        <span className={`font-semibold ${statusTone}`}>{statusLabel}</span>
                        <span>·</span>
                        <span>Level {exam.levelId}</span>
                        <span>·</span>
                        <span>{formatExamTypeLabel(exam.examType, isMy)}</span>
                        {cameraLabel && (
                          <>
                            <span>·</span>
                            <span
                              className={`inline-flex items-center gap-1 font-semibold ${
                                latestAssignment?.cameraMode === 'required'
                                  ? 'text-rose-800 dark:text-rose-300'
                                  : latestAssignment?.cameraMode === 'optional'
                                    ? 'text-amber-800 dark:text-amber-300'
                                    : 'text-stone-600 dark:text-slate-400'
                              }`}
                            >
                              <Camera className="w-3 h-3" />
                              Camera: {cameraLabel}
                            </span>
                          </>
                        )}
                        {exam.isSample && (
                          <>
                            <span>·</span>
                            <span>Sample</span>
                          </>
                        )}
                      </div>
                      <h3 className="text-base font-semibold text-stone-900 dark:text-slate-100 truncate">
                        {exam.title}
                      </h3>
                      <p className="text-xs text-stone-500 dark:text-slate-400 tabular-nums">
                        {added} of {planned} questions added · {exam.totalPoints} pts ·{' '}
                        {exam.durationMinutes} min
                        {lastChanged > 0
                          ? ` · Updated ${new Date(lastChanged).toLocaleDateString()}`
                          : ''}
                      </p>
                    </div>

                    <div className="flex items-center gap-2 shrink-0 relative">
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={primaryCta.onClick}
                        className="px-4 py-2 bg-rose-800 hover:bg-rose-900 disabled:opacity-50 text-white rounded-md text-sm font-medium min-h-[42px]"
                      >
                        {isBusy ? 'Loading...' : primaryCta.label}
                      </button>

                      <div className="relative">
                        <button
                          type="button"
                          onClick={() => setOpenMoreId(moreOpen ? null : exam.id)}
                          aria-label="More actions"
                          className="p-2.5 border border-stone-300 dark:border-slate-600 rounded-md text-stone-600 dark:text-slate-300 hover:bg-stone-50 dark:hover:bg-slate-800 min-h-[42px] min-w-[42px] flex items-center justify-center"
                        >
                          <MoreHorizontal className="w-4 h-4" />
                        </button>
                        {moreOpen && (
                          <div
                            onMouseLeave={() => setOpenMoreId(null)}
                            className="absolute right-0 mt-1.5 w-48 bg-white dark:bg-slate-900 border border-stone-200 dark:border-slate-700 rounded-lg shadow-lg py-1 z-30 text-xs"
                          >
                            <button
                              type="button"
                              onClick={() => {
                                setOpenMoreId(null);
                                void handleOpenEditor(exam.id);
                              }}
                              className="w-full text-left px-3.5 py-2.5 hover:bg-stone-50 dark:hover:bg-slate-800 flex items-center gap-2 text-stone-800 dark:text-slate-200"
                            >
                              <Pencil className="w-3.5 h-3.5" /> Edit
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setOpenMoreId(null);
                                void handlePreviewExamFromCard(exam.id);
                              }}
                              className="w-full text-left px-3.5 py-2.5 hover:bg-stone-50 dark:hover:bg-slate-800 flex items-center gap-2 text-stone-800 dark:text-slate-200"
                            >
                              <Eye className="w-3.5 h-3.5" /> Preview as student
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setOpenMoreId(null);
                                void handleOpenAssignModal(exam, 'assign');
                              }}
                              className="w-full text-left px-3.5 py-2.5 hover:bg-stone-50 dark:hover:bg-slate-800 flex items-center gap-2 text-stone-800 dark:text-slate-200"
                            >
                              <Plus className="w-3.5 h-3.5" /> Assign to class
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setOpenMoreId(null);
                                void handleCopyExamFromCard(exam);
                              }}
                              className="w-full text-left px-3.5 py-2.5 hover:bg-stone-50 dark:hover:bg-slate-800 flex items-center gap-2 text-stone-800 dark:text-slate-200"
                            >
                              <Copy className="w-3.5 h-3.5" /> Copy
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setOpenMoreId(null);
                                void handleExportExamCsv(exam);
                              }}
                              className="w-full text-left px-3.5 py-2.5 hover:bg-stone-50 dark:hover:bg-slate-800 flex items-center gap-2 text-stone-800 dark:text-slate-200"
                            >
                              <Download className="w-3.5 h-3.5" /> Export CSV
                            </button>
                            <div className="my-1 border-t border-stone-200 dark:border-slate-700" />
                            {status === 'archived' ? (
                              <button
                                type="button"
                                onClick={() => {
                                  setOpenMoreId(null);
                                  void handleToggleArchive(exam, false);
                                }}
                                className="w-full text-left px-3.5 py-2.5 hover:bg-stone-50 dark:hover:bg-slate-800 flex items-center gap-2 text-emerald-700 dark:text-emerald-300"
                              >
                                <RotateCcw className="w-3.5 h-3.5" /> Restore
                              </button>
                            ) : (
                              <button
                                type="button"
                                onClick={() => {
                                  setOpenMoreId(null);
                                  void handleToggleArchive(exam, true);
                                }}
                                className="w-full text-left px-3.5 py-2.5 hover:bg-stone-50 dark:hover:bg-slate-800 flex items-center gap-2 text-rose-700 dark:text-rose-300"
                              >
                                <Archive className="w-3.5 h-3.5" /> Archive
                              </button>
                            )}
                          </div>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {/* Pagination (12 per page) */}
          {totalPages > 1 && (
            <div className="flex items-center justify-between text-xs text-stone-600 dark:text-slate-400 pt-1">
              <span className="tabular-nums">
                Page {safePage} of {totalPages} ({filteredExams.length} exams)
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={safePage <= 1}
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                  className="inline-flex items-center gap-1 px-3 py-1.5 border border-stone-300 dark:border-slate-600 rounded disabled:opacity-40"
                >
                  <ChevronLeft className="w-3.5 h-3.5" /> Prev
                </button>
                <button
                  type="button"
                  disabled={safePage >= totalPages}
                  onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                  className="inline-flex items-center gap-1 px-3 py-1.5 border border-stone-300 dark:border-slate-600 rounded disabled:opacity-40"
                >
                  Next <ChevronRight className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          )}

          {/* Owner-only 30-day photo cleanup */}
          {isOwner && (
            <section className="bg-white dark:bg-slate-900 border border-stone-200 dark:border-slate-700 rounded-lg p-4 flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="text-sm font-semibold text-stone-900 dark:text-slate-100">
                  Camera photo retention (Owner only)
                </h3>
                <p className="text-xs text-stone-500 dark:text-slate-400 mt-0.5">
                  {hasOldPhotos
                    ? 'Reminder: there are exam camera photos older than 30 days ready to delete.'
                    : 'Exam check-in photos are kept for up to 30 days and then deleted.'}
                </p>
              </div>
              <button
                type="button"
                disabled={cleaningPhotos}
                onClick={() => void handleCleanupOldPhotos()}
                className="inline-flex items-center gap-2 px-3.5 py-2 border border-stone-300 dark:border-slate-600 hover:bg-stone-50 dark:hover:bg-slate-800 rounded-md text-xs font-medium text-stone-800 dark:text-slate-200"
              >
                <Trash2 className="w-3.5 h-3.5" />
                {cleaningPhotos ? 'Deleting...' : 'Delete photos older than 30 days'}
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
          isOwner={isOwner}
          isOwnerOrAdmin={isOwnerOrAdmin}
          hasOldPhotos={hasOldPhotos}
          cleaningPhotos={cleaningPhotos}
          onCleanupOldPhotos={isOwner ? () => void handleCleanupOldPhotos() : undefined}
          onDataUpdated={() => void loadMarkingAndMonitor()}
        />
      )}

      {/* TAB 3: LIVE MONITOR */}
      {activeTab === 'monitor' && (
        <div className="bg-white dark:bg-slate-900 border border-stone-200 dark:border-slate-700 rounded-lg overflow-hidden">
          <div className="p-4 border-b border-stone-200 dark:border-slate-700 flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-semibold text-stone-900 dark:text-slate-100">
                Active Exam Sessions
              </h2>
              <p className="text-xs text-stone-500 dark:text-slate-400">
                Auto-refreshes every 60 seconds while this page is open. Click Refresh anytime.
              </p>
            </div>
            <span className="text-xs text-stone-500 tabular-nums">
              {inProgressAttempts.length} active
            </span>
          </div>

          {loadingMarking && !markingLoaded ? (
            <div className="p-8 text-center text-sm text-stone-500">Loading active sessions...</div>
          ) : inProgressAttempts.length === 0 ? (
            <div className="p-8 text-center text-sm text-stone-500">
              No students are taking an exam right now.
            </div>
          ) : (
            <div className="divide-y divide-stone-200 dark:divide-slate-700">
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
                      <div className="flex items-center gap-2 font-semibold text-stone-900 dark:text-slate-100">
                        <span>{att.studentName}</span>
                        {att.lockedByProctor && (
                          <span className="inline-flex items-center gap-1 text-xs font-medium text-rose-800 dark:text-rose-300">
                            <Lock className="w-3.5 h-3.5" /> Locked
                          </span>
                        )}
                      </div>
                      <p className="text-xs text-stone-500 dark:text-slate-400 tabular-nums">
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
                            await loadMarkingAndMonitor();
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
                          await loadMarkingAndMonitor();
                        }}
                        className="inline-flex items-center gap-1 px-3 py-1.5 border border-stone-300 dark:border-slate-600 hover:bg-stone-50 dark:hover:bg-slate-800 rounded text-xs font-medium"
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
                          await loadMarkingAndMonitor();
                        }}
                        className="inline-flex items-center gap-1 px-3 py-1.5 border border-rose-300 text-rose-800 dark:text-rose-300 hover:bg-rose-50 dark:hover:bg-rose-950/40 rounded text-xs font-medium"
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

      {/* "+ NEW EXAM" TEMPLATE PICKER MODAL */}
      {showNewModal && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-white dark:bg-slate-900 border border-stone-200 dark:border-slate-700 rounded-lg max-w-2xl w-full p-5 sm:p-6 space-y-5 my-8 max-h-[92vh] overflow-y-auto">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h2 className="text-lg font-semibold text-stone-900 dark:text-slate-100">
                  {selectedTemplate
                    ? isMy
                      ? 'စာမေးပွဲ အချက်အလက် ဖြည့်ပါ'
                      : 'Exam details'
                    : isMy
                      ? 'စာမေးပွဲ ပုံစံ ရွေးချယ်ပါ'
                      : 'Choose an exam template'}
                </h2>
                <p className="text-xs text-stone-500 dark:text-slate-400 mt-0.5">
                  {selectedTemplate
                    ? isMy
                      ? 'အခြေခံအချက် ၅ ခုသာ ဖြည့်ပြီး မေးခွန်းများ စတင်ထည့်နိုင်ပါသည်။'
                      : 'Fill in these few details, then start adding questions.'
                    : isMy
                      ? 'အဆင်သင့်ပုံစံ တစ်ခု ရွေးပါ။ နောက်မှ အပိုင်းများ ပြင်ဆင်နိုင်ပါသည်။'
                      : 'Pick a ready-made layout or start blank. You can change parts anytime.'}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowNewModal(false)}
                className="p-1.5 text-stone-500 hover:text-stone-900"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {!selectedTemplate ? (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {(
                  [
                    'quick_practice',
                    'unit_progress',
                    'mid_term_final',
                    'copy_existing',
                    'blank',
                  ] as ExamTemplateId[]
                ).map((tplId) => {
                  if (tplId === 'copy_existing') {
                    const activeCount = exams.filter((e) => e.status !== 'archived').length;
                    return (
                      <button
                        key={tplId}
                        type="button"
                        disabled={activeCount === 0}
                        onClick={() => handleChooseTemplate('copy_existing')}
                        className="text-left p-4 border border-stone-200 dark:border-slate-700 hover:border-rose-700 disabled:opacity-40 rounded-lg space-y-1 transition-colors"
                      >
                        <div className="text-sm font-semibold text-stone-900 dark:text-slate-100">
                          {isMy ? 'ရှိပြီးသား စာမေးပွဲတစ်ခု ကူးယူမည်' : 'Copy one of my exams'}
                        </div>
                        <p className="text-xs text-stone-500 dark:text-slate-400">
                          {activeCount > 0
                            ? `Make a fresh editable copy from ${activeCount} existing exam(s)`
                            : 'Create your first exam before copying'}
                        </p>
                      </button>
                    );
                  }
                  const spec = EXAM_TEMPLATES[tplId];
                  return (
                    <button
                      key={tplId}
                      type="button"
                      onClick={() => handleChooseTemplate(tplId)}
                      className="text-left p-4 border border-stone-200 dark:border-slate-700 hover:border-rose-700 rounded-lg space-y-1 transition-colors"
                    >
                      <div className="text-sm font-semibold text-stone-900 dark:text-slate-100">
                        {isMy ? spec.nameMy : spec.name}
                      </div>
                      <p className="text-xs text-stone-500 dark:text-slate-400">
                        {isMy ? spec.subtitleMy : spec.subtitle}
                      </p>
                    </button>
                  );
                })}
              </div>
            ) : (
              <div className="space-y-4 text-xs">
                {selectedTemplate === 'copy_existing' && (
                  <div>
                    <label className="block font-medium text-stone-700 dark:text-slate-300 mb-1">
                      Exam to copy
                    </label>
                    <select
                      value={copySourceId}
                      onChange={(e) => setCopySourceId(e.target.value)}
                      className="w-full px-3 py-2 border border-stone-300 dark:border-slate-600 rounded-md text-sm bg-white dark:bg-slate-800"
                    >
                      {exams
                        .filter((e) => e.status !== 'archived')
                        .map((e) => (
                          <option key={e.id} value={e.id}>
                            {e.title} (Level {e.levelId})
                          </option>
                        ))}
                    </select>
                  </div>
                )}

                <div>
                  <label className="block font-medium text-stone-700 dark:text-slate-300 mb-1">
                    {isMy ? 'စာမေးပွဲ ခေါင်းစဉ်' : 'Title'}
                  </label>
                  <input
                    type="text"
                    value={newTitle}
                    onChange={(e) => setNewTitle(e.target.value)}
                    placeholder="e.g. B1 Units 1–3 Progress Test"
                    className="w-full px-3 py-2 border border-stone-300 dark:border-slate-600 rounded-md text-sm bg-white dark:bg-slate-800 min-h-[42px]"
                  />
                </div>

                {selectedTemplate !== 'copy_existing' && (
                  <>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div>
                        <label className="block font-medium text-stone-700 dark:text-slate-300 mb-1">
                          {isMy ? 'အဆင့် (Level)' : 'Level'}
                        </label>
                        <select
                          value={newLevel}
                          onChange={(e) => setNewLevel(e.target.value)}
                          className="w-full px-3 py-2 border border-stone-300 dark:border-slate-600 rounded-md text-sm bg-white dark:bg-slate-800 min-h-[42px]"
                        >
                          {(levels.length > 0
                            ? levels.map((l) => l.code)
                            : ['A1', 'A2', 'B1', 'B1+', 'B2', 'C1']
                          ).map((code) => (
                            <option key={code} value={code}>
                              {code}
                            </option>
                          ))}
                        </select>
                      </div>
                      <div>
                        <label className="block font-medium text-stone-700 dark:text-slate-300 mb-1">
                          {isMy ? 'ပါဝင်သည့် ယူနစ်များ' : 'Units covered'}
                        </label>
                        <input
                          type="text"
                          value={newUnitsText}
                          onChange={(e) => setNewUnitsText(e.target.value)}
                          placeholder="Unit 1, Unit 2, Unit 3"
                          className="w-full px-3 py-2 border border-stone-300 dark:border-slate-600 rounded-md text-sm bg-white dark:bg-slate-800 min-h-[42px]"
                        />
                      </div>
                    </div>

                    {selectedTemplate === 'mid_term_final' && (
                      <div className="flex gap-3">
                        <label className="flex items-center gap-1.5 cursor-pointer font-medium">
                          <input
                            type="radio"
                            checked={newMidOrFinal === 'mid_term'}
                            onChange={() => setNewMidOrFinal('mid_term')}
                            className="accent-rose-800"
                          />
                          Mid-Term Exam
                        </label>
                        <label className="flex items-center gap-1.5 cursor-pointer font-medium">
                          <input
                            type="radio"
                            checked={newMidOrFinal === 'final'}
                            onChange={() => setNewMidOrFinal('final')}
                            className="accent-rose-800"
                          />
                          Final Exam
                        </label>
                      </div>
                    )}

                    <div className="grid grid-cols-2 gap-3">
                      <div>
                        <label className="block font-medium text-stone-700 dark:text-slate-300 mb-1">
                          {isMy ? 'အချိန် (မိနစ်)' : 'Minutes'}
                        </label>
                        <input
                          type="number"
                          min={5}
                          max={300}
                          value={newMinutes}
                          onChange={(e) => setNewMinutes(Number(e.target.value) || 60)}
                          className="w-full px-3 py-2 border border-stone-300 dark:border-slate-600 rounded-md text-sm bg-white dark:bg-slate-800 tabular-nums"
                        />
                      </div>
                      <div>
                        <label className="block font-medium text-stone-700 dark:text-slate-300 mb-1">
                          {isMy ? 'အောင်မှတ် (%)' : 'Pass mark (%)'}
                        </label>
                        <input
                          type="number"
                          min={1}
                          max={100}
                          value={newPassMark}
                          onChange={(e) => setNewPassMark(Number(e.target.value) || 60)}
                          className="w-full px-3 py-2 border border-stone-300 dark:border-slate-600 rounded-md text-sm bg-white dark:bg-slate-800 tabular-nums"
                        />
                      </div>
                    </div>
                  </>
                )}

                <div className="flex items-center justify-between pt-3 border-t border-stone-200 dark:border-slate-700">
                  <button
                    type="button"
                    onClick={() => setSelectedTemplate(null)}
                    className="text-xs text-stone-600 hover:underline"
                  >
                    ← Choose another template
                  </button>
                  <button
                    type="button"
                    disabled={creatingExam}
                    onClick={() => void handleCreateFromWizard()}
                    className="px-5 py-2 bg-rose-800 hover:bg-rose-900 disabled:opacity-50 text-white rounded-md text-sm font-medium min-h-[42px]"
                  >
                    {creatingExam ? 'Creating...' : 'Create exam'}
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* IMPORT MODAL (from Home) */}
      {showImportModal && (
        <ExamImportModal
          levels={levels}
          actorUid={actorUid}
          targetDraft={null}
          onImportAsNewExam={handleImportAsNewExam}
          onClose={() => setShowImportModal(false)}
        />
      )}

      {/* PREVIEW MODAL (from Card More menu) */}
      {previewDraft && (
        <ExamPreviewModal
          draft={previewDraft}
          onEditQuestion={(qId) => {
            const targetId = previewDraft.id;
            setPreviewDraft(null);
            void handleOpenEditor(targetId, qId);
          }}
          onClose={() => setPreviewDraft(null)}
        />
      )}

      {/* ASSIGN / SEE PROGRESS MODAL */}
      {assignModalState && (
        <ExamAssignManagerModal
          mode={assignModalState.mode}
          exam={assignModalState.exam}
          assignment={assignModalState.assignment}
          allAssignments={assignments}
          attempts={attempts}
          results={results}
          classes={classes}
          enrollments={enrollments}
          students={students}
          levels={levels}
          actorUid={actorUid}
          actorEmail={actorEmail}
          actorRole={actorRole}
          isOwnerOrAdmin={isOwnerOrAdmin}
          examPortalMode={examPortalMode}
          onOpenStudentRecord={onOpenStudentRecord}
          onSaved={async (msg) => {
            setNotice(msg);
            await loadHome();
            await loadMarkingAndMonitor();
          }}
          onClose={() => setAssignModalState(null)}
        />
      )}
    </div>
  );
};
