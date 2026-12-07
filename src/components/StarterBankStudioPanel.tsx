import React, { useMemo, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  CheckCircle2,
  Copy,
  Download,
  Edit3,
  Eye,
  EyeOff,
  Layers,
  Plus,
  RefreshCw,
  Save,
  Search,
  Sparkles,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import {
  ClassCohort,
  Level,
  QuestionDifficulty,
  QuestionSkill,
  QuestionType,
  Quiz,
  QuizQuestion,
  SpeakingMode,
} from '../types/hq';
import { useAuth } from '../context/AuthContext';
import {
  formatLevelDisplayCode,
  isQuestionOptional,
  isSameLevel,
  isSpeakingQuestion,
  LETTERS,
  normalizeQuestionType,
} from '../utils/quizEngine';
import { exportQuestionsToCsv } from '../utils/contentImportExport';
import {
  ParsedStarterBundle,
  parseStarterBundleFromCsvTexts,
} from '../services/starterSeedService';
import { CANONICAL_LEVEL_FILTER_OPTIONS } from '../utils/sessionLessonResolver';
import { StatusChip } from './StatusChip';

interface StarterBankStudioPanelProps {
  role: 'owner' | 'admin' | 'teacher';
  levels: Level[];
  classes?: ClassCohort[];
  quizzes: Quiz[];
  onSaveQuiz: (quiz: Quiz) => Promise<void>;
  onDeleteQuiz?: (quiz: Quiz) => Promise<void>;
  onNotify?: (msg: string) => void;
}

const QUESTION_TYPES_FILTER: Array<{ value: string; label: string }> = [
  { value: 'all', label: 'All types' },
  { value: 'mcq', label: 'Multiple choice' },
  { value: 'fill_blank', label: 'Fill in the blank' },
  { value: 'error_correction', label: 'Error correction' },
  { value: 'matching', label: 'Matching' },
  { value: 'ordering', label: 'Ordering' },
  { value: 'true_false', label: 'True / False / NG' },
  { value: 'categorise', label: 'Categorise' },
  { value: 'word_formation', label: 'Word formation' },
  { value: 'short_answer', label: 'Short answer' },
  { value: 'writing', label: 'Writing' },
  { value: 'speaking', label: 'Speaking' },
];

const SKILLS_FILTER: Array<string> = [
  'all',
  'Grammar',
  'Vocabulary',
  'Pronunciation',
  'Communication',
  'Reading',
  'Writing',
  'Speaking',
  'Mixed',
];

function triggerCsvDownload(filename: string, csvText: string) {
  const blob = new Blob([csvText], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

export const StarterBankStudioPanel: React.FC<StarterBankStudioPanelProps> = ({
  role,
  levels,
  classes = [],
  quizzes,
  onSaveQuiz,
  onDeleteQuiz,
  onNotify,
}) => {
  const { resyncStarterBank, starterSeedProgress } = useAuth();
  const isOwnerOrAdmin = role === 'owner' || role === 'admin';

  // Filters: Level, Unit, Lesson, Skill, Type, Difficulty + Search
  const [search, setSearch] = useState('');
  const [levelFilter, setLevelFilter] = useState<string>('all');
  const [unitFilter, setUnitFilter] = useState<string>('all');
  const [lessonFilter, setLessonFilter] = useState<string>('all');
  const [skillFilter, setSkillFilter] = useState<string>('all');
  const [typeFilter, setTypeFilter] = useState<string>('all');
  const [difficultyFilter, setDifficultyFilter] = useState<string>('all');
  const [kindFilter, setKindFilter] = useState<'all' | 'lesson_practice' | 'unit_review'>('all');

  // Selected set for editing
  const [selectedQuizId, setSelectedQuizId] = useState<string | null>(null);
  const [draftQuiz, setDraftQuiz] = useState<Quiz | null>(null);
  const [savingQuiz, setSavingQuiz] = useState(false);
  const [resyncing, setResyncing] = useState(false);

  // Manual 3-CSV Starter Bank Fallback Modal (Section 8)
  const [showImportStarterModal, setShowImportStarterModal] = useState(false);
  const [csvFiles, setCsvFiles] = useState<{
    empowerStructureCsv?: string;
    empowerStructureName?: string;
    lessonPracticeCsv?: string;
    lessonPracticeName?: string;
    b2UnitBankCsv?: string;
    b2UnitBankName?: string;
  }>({});
  const [importPreviewBundle, setImportPreviewBundle] = useState<ParsedStarterBundle | null>(null);
  const [importingStarter, setImportingStarter] = useState(false);

  const orderedLevels = useMemo(
    () => [...levels].sort((a, b) => a.order - b.order),
    [levels]
  );

  // Available unit numbers & lesson codes based on level filter
  const availableUnits = useMemo(() => {
    const set = new Set<number>();
    quizzes.forEach((q) => {
      if (levelFilter !== 'all' && !isSameLevel(q.levelId, levelFilter)) return;
      set.add(Math.max(0, Number(q.unitNumber) || 0));
    });
    return Array.from(set).sort((a, b) => a - b);
  }, [quizzes, levelFilter]);

  const availableLessons = useMemo(() => {
    const set = new Set<string>();
    quizzes.forEach((q) => {
      if (levelFilter !== 'all' && !isSameLevel(q.levelId, levelFilter)) return;
      if (unitFilter !== 'all' && String(q.unitNumber) !== unitFilter) return;
      if (q.lessonCode) set.add(q.lessonCode);
    });
    return Array.from(set).sort();
  }, [quizzes, levelFilter, unitFilter]);

  const filteredQuizzes = useMemo(() => {
    const qLower = search.trim().toLowerCase();
    return quizzes
      .filter((qz) => {
        if (levelFilter !== 'all' && !isSameLevel(qz.levelId, levelFilter)) return false;
        if (unitFilter !== 'all' && String(qz.unitNumber) !== unitFilter) return false;
        if (lessonFilter !== 'all' && (qz.lessonCode || '') !== lessonFilter) return false;
        if (kindFilter === 'lesson_practice' && qz.practiceKind !== 'lesson_practice' && !qz.lessonCode) {
          return false;
        }
        if (kindFilter === 'unit_review' && (qz.practiceKind === 'lesson_practice' || Boolean(qz.lessonCode))) {
          return false;
        }

        const qs = qz.questions || [];
        if (skillFilter !== 'all') {
          const matchesSetSkill = (qz.skill || '') === skillFilter;
          const matchesQuestionSkill = qs.some((q) => (q.skill || '') === skillFilter);
          if (!matchesSetSkill && !matchesQuestionSkill) return false;
        }
        if (typeFilter !== 'all') {
          const matchesType = qs.some((q) => normalizeQuestionType(q.type) === typeFilter);
          if (!matchesType) return false;
        }
        if (difficultyFilter !== 'all') {
          const matchesDiff = qs.some((q) => (q.difficulty || 'medium') === difficultyFilter);
          if (!matchesDiff) return false;
        }
        if (qLower) {
          const inMeta =
            qz.title.toLowerCase().includes(qLower) ||
            (qz.lessonCode || '').toLowerCase().includes(qLower) ||
            qz.id.toLowerCase().includes(qLower);
          const inQuestions = qs.some((q) => q.prompt.toLowerCase().includes(qLower));
          if (!inMeta && !inQuestions) return false;
        }
        return true;
      })
      .sort((a, b) => {
        if (a.levelId !== b.levelId) return a.levelId.localeCompare(b.levelId);
        if (a.unitNumber !== b.unitNumber) return a.unitNumber - b.unitNumber;
        return (a.lessonCode || a.title).localeCompare(b.lessonCode || b.title);
      });
  }, [
    quizzes,
    search,
    levelFilter,
    unitFilter,
    lessonFilter,
    skillFilter,
    typeFilter,
    difficultyFilter,
    kindFilter,
  ]);

  const starterCounts = useMemo(() => {
    const lessonSets = quizzes.filter((q) => q.practiceKind === 'lesson_practice' || Boolean(q.lessonCode));
    const reviewSets = quizzes.filter((q) => q.practiceKind === 'unit_review' && !q.lessonCode);
    const starterPool = [...lessonSets, ...reviewSets];
    const editedCount = starterPool.filter((q) => q.editedByOwner).length;
    const totalQuestions = starterPool.reduce((sum, q) => sum + (q.questions?.length || 0), 0);
    return {
      lessonSets: lessonSets.length,
      reviewSets: reviewSets.length,
      editedCount,
      totalQuestions,
    };
  }, [quizzes]);

  const openEditorForQuiz = (qz: Quiz) => {
    setSelectedQuizId(qz.id);
    setDraftQuiz(JSON.parse(JSON.stringify(qz)) as Quiz);
  };

  const handleSaveDraft = async () => {
    if (!draftQuiz) return;
    setSavingQuiz(true);
    try {
      const updated: Quiz = {
        ...draftQuiz,
        editedByOwner: true,
        maxScore: Math.max(
          1,
          (draftQuiz.questions || []).reduce((sum, q) => sum + Math.max(0, Number(q.points) || 1), 0)
        ),
        updatedAt: new Date().toISOString(),
      };
      await onSaveQuiz(updated);
      setDraftQuiz(updated);
      onNotify?.(`Saved "${updated.title}" (marked Edited — protected from starter re-sync).`);
    } finally {
      setSavingQuiz(false);
    }
  };

  const handleTogglePublished = async (qz: Quiz) => {
    const updated: Quiz = {
      ...qz,
      published: !qz.published,
      status: !qz.published ? 'Published' : 'Draft',
      editedByOwner: true,
      updatedAt: new Date().toISOString(),
    };
    await onSaveQuiz(updated);
    if (draftQuiz?.id === qz.id) setDraftQuiz(updated);
    onNotify?.(
      updated.published ? `Published "${qz.title}".` : `Hidden "${qz.title}" from students.`
    );
  };

  const handleDuplicateQuiz = async (qz: Quiz) => {
    const now = new Date().toISOString();
    const copy: Quiz = {
      ...(JSON.parse(JSON.stringify(qz)) as Quiz),
      id: `${qz.id}_copy_${Date.now()}`,
      title: `${qz.title} (Copy)`,
      starterBank: false,
      editedByOwner: true,
      published: false,
      status: 'Draft',
      createdAt: now,
      updatedAt: now,
    };
    await onSaveQuiz(copy);
    openEditorForQuiz(copy);
    onNotify?.(`Duplicated "${qz.title}".`);
  };

  const handleMoveQuestion = (index: number, delta: -1 | 1) => {
    if (!draftQuiz) return;
    const nextIdx = index + delta;
    if (nextIdx < 0 || nextIdx >= draftQuiz.questions.length) return;
    const copy = [...draftQuiz.questions];
    const [moved] = copy.splice(index, 1);
    copy.splice(nextIdx, 0, moved);
    setDraftQuiz({ ...draftQuiz, questions: copy });
  };

  const handleAddQuestion = () => {
    if (!draftQuiz) return;
    const newQ: QuizQuestion = {
      id: `${draftQuiz.id}_Q${Date.now().toString().slice(-4)}`,
      type: 'mcq',
      prompt: 'New practice question…',
      options: ['Option A', 'Option B', 'Option C', 'Option D'],
      correctLetter: 'A',
      points: 1,
      skill: draftQuiz.skill || 'Grammar',
      difficulty: 'medium',
      hint: '',
      explanation: '',
    };
    setDraftQuiz({ ...draftQuiz, questions: [...draftQuiz.questions, newQ] });
  };

  const handleUpdateQuestion = (idx: number, patch: Partial<QuizQuestion>) => {
    if (!draftQuiz) return;
    const next = draftQuiz.questions.map((q, i) => (i === idx ? { ...q, ...patch } : q));
    setDraftQuiz({ ...draftQuiz, questions: next });
  };

  const handleDeleteQuestion = (idx: number) => {
    if (!draftQuiz) return;
    setDraftQuiz({
      ...draftQuiz,
      questions: draftQuiz.questions.filter((_, i) => i !== idx),
    });
  };

  const handleExportQuizCsv = (qz: Quiz) => {
    const bankItems = (qz.questions || []).map((q) => ({
      ...q,
      levelId: qz.levelId,
      unitNumber: qz.unitNumber,
      lessonCode: qz.lessonCode,
      setTitle: qz.title,
      skill: q.skill || qz.skill || 'Grammar',
      difficulty: q.difficulty || 'medium',
      tags: q.tags || [],
      authorUid: qz.createdBy,
      authorName: qz.authorName || 'Teacher Hein',
      status: 'Approved' as const,
      createdAt: qz.createdAt,
      updatedAt: qz.updatedAt,
    }));
    const csv = exportQuestionsToCsv(bankItems);
    triggerCsvDownload(`${qz.id}.csv`, csv);
    onNotify?.(`Exported ${bankItems.length} questions from "${qz.title}".`);
  };

  const handleExportFilteredLevelCsv = () => {
    const targetQuizzes = filteredQuizzes;
    const items = targetQuizzes.flatMap((qz) =>
      (qz.questions || []).map((q) => ({
        ...q,
        levelId: qz.levelId,
        unitNumber: qz.unitNumber,
        lessonCode: qz.lessonCode,
        setTitle: qz.title,
        skill: q.skill || qz.skill || 'Grammar',
        difficulty: q.difficulty || 'medium',
        tags: q.tags || [],
        authorUid: qz.createdBy,
        authorName: qz.authorName || 'Teacher Hein',
        status: 'Approved' as const,
        createdAt: qz.createdAt,
        updatedAt: qz.updatedAt,
      }))
    );
    if (items.length === 0) {
      onNotify?.('No questions match the current filters to export.');
      return;
    }
    const csv = exportQuestionsToCsv(items);
    const label = levelFilter === 'all' ? 'ALL_LEVELS' : formatLevelDisplayCode(levelFilter);
    triggerCsvDownload(`heinfinity_practice_${label}.csv`, csv);
    onNotify?.(`Exported ${items.length.toLocaleString()} questions (${targetQuizzes.length} sets) to CSV.`);
  };

  const handleResync = async () => {
    setResyncing(true);
    try {
      const res = await resyncStarterBank({ forceResync: true });
      if (res.failedDocs && res.failedDocs.length > 0) {
        const sample = res.failedDocs
          .slice(0, 4)
          .map((f) => `${f.path} (${f.reason})`)
          .join(', ');
        onNotify?.(
          `Starter bank synced ${res.writtenCount.toLocaleString()} records (${res.preservedOwnerEdits} owner edits preserved). ${res.failedDocs.length} skipped/failed: ${sample}${res.failedDocs.length > 4 ? '…' : ''}`
        );
      } else {
        onNotify?.(
          `Starter bank synced (${res.writtenCount.toLocaleString()} records written · ${res.preservedOwnerEdits} owner edits preserved).`
        );
      }
    } catch (err) {
      onNotify?.(err instanceof Error ? err.message : 'Unable to re-sync starter bank.');
    } finally {
      setResyncing(false);
    }
  };

  const handleSelectStarterCsvFile = async (
    key: 'empowerStructure' | 'lessonPractice' | 'b2UnitBank',
    file: File | null
  ) => {
    if (!file) return;
    const text = await file.text();
    const next = {
      ...csvFiles,
      [`${key}Csv`]: text,
      [`${key}Name`]: file.name,
    };
    setCsvFiles(next);
    try {
      const preview = parseStarterBundleFromCsvTexts({
        empowerStructureCsv: next.empowerStructureCsv || '',
        lessonPracticeCsv: next.lessonPracticeCsv || '',
        b2UnitBankCsv: next.b2UnitBankCsv || '',
      });
      setImportPreviewBundle(preview);
    } catch {
      setImportPreviewBundle(null);
    }
  };

  const handleConfirmStarterUpload = async () => {
    if (!csvFiles.empowerStructureCsv && !csvFiles.lessonPracticeCsv && !csvFiles.b2UnitBankCsv) {
      onNotify?.('Choose at least one starter CSV file to import.');
      return;
    }
    setImportingStarter(true);
    try {
      const res = await resyncStarterBank({
        forceResync: true,
        customCsvTexts: {
          empowerStructureCsv: csvFiles.empowerStructureCsv,
          lessonPracticeCsv: csvFiles.lessonPracticeCsv,
          b2UnitBankCsv: csvFiles.b2UnitBankCsv,
        },
      });
      setShowImportStarterModal(false);
      setCsvFiles({});
      setImportPreviewBundle(null);
      if (res.failedDocs && res.failedDocs.length > 0) {
        const sample = res.failedDocs
          .slice(0, 4)
          .map((f) => `${f.path} (${f.reason})`)
          .join(', ');
        onNotify?.(
          `Imported starter CSV files: ${res.writtenCount.toLocaleString()} written · ${res.preservedOwnerEdits} owner edits preserved · ${res.failedDocs.length} failed (${sample})`
        );
      } else {
        onNotify?.(
          `Imported starter CSV files (${res.writtenCount.toLocaleString()} records written · ${res.preservedOwnerEdits} owner edits preserved).`
        );
      }
    } catch (err) {
      onNotify?.(err instanceof Error ? err.message : 'Starter CSV import failed.');
    } finally {
      setImportingStarter(false);
    }
  };

  return (
    <div className="space-y-4">
      {/* Header & Starter Bank Action Bar */}
      <div className="rounded-2xl border border-[#EFE5E3] dark:border-[#2E272B] bg-white dark:bg-[#1F1A1D] p-5 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <p className="text-xs font-semibold uppercase tracking-wider text-[#8A1F31] dark:text-[#E0596F]">
              Cambridge Empower 2nd Edition · Practice Sets
            </p>
            <h3 className="font-heading text-lg font-semibold text-[#1F1A1C] dark:text-[#F4EDEF]">
              Starter Bank &amp; Lesson Practice Manager
            </h3>
            <p className="text-xs text-[#6E6468] dark:text-[#A89CA0] mt-0.5 tabular-nums">
              {starterCounts.lessonSets} lesson practice sets · {starterCounts.reviewSets} B2 unit review sets ·{' '}
              {starterCounts.totalQuestions.toLocaleString()} total questions · {starterCounts.editedCount} owner-edited
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {isOwnerOrAdmin && (
              <>
                <button
                  type="button"
                  disabled={resyncing}
                  onClick={() => void handleResync()}
                  className="hq-btn-secondary text-xs"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${resyncing ? 'animate-spin' : ''}`} />
                  {resyncing ? 'Re-syncing…' : 'Re-sync starter bank'}
                </button>
                <button
                  type="button"
                  onClick={() => setShowImportStarterModal(true)}
                  className="hq-btn-secondary text-xs"
                >
                  <Upload className="w-3.5 h-3.5" />
                  Import starter bank
                </button>
              </>
            )}
            <button
              type="button"
              onClick={handleExportFilteredLevelCsv}
              className="hq-btn-primary text-xs"
            >
              <Download className="w-3.5 h-3.5" />
              Export {levelFilter === 'all' ? 'filtered' : formatLevelDisplayCode(levelFilter)} CSV
            </button>
          </div>
        </div>

        {starterSeedProgress && starterSeedProgress.phase === 'writing' && (
          <div className="rounded-xl bg-[#FFF2EC] dark:bg-[#2C1A1F] border border-[#EFE5E3] px-3.5 py-2.5 text-xs text-[#8A1F31] dark:text-[#F6C4CE]">
            {starterSeedProgress.label}
          </div>
        )}

        {/* Filter Bar: Level, Unit, Lesson, Skill, Type, Difficulty, Kind, Search */}
        <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-8 gap-2">
          <div className="col-span-2 relative">
            <Search className="w-3.5 h-3.5 text-[#6E6468] absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search lesson code, title, prompt…"
              className="hq-input text-xs py-2 pl-8"
            />
          </div>

          <select
            value={levelFilter}
            onChange={(e) => {
              setLevelFilter(e.target.value);
              setUnitFilter('all');
              setLessonFilter('all');
            }}
            aria-label="Filter by level"
            className="hq-input text-xs py-2"
          >
            {CANONICAL_LEVEL_FILTER_OPTIONS.map((opt) => (
              <option key={opt.value} value={opt.value === 'ALL' ? 'all' : opt.value}>
                {opt.fullLabel}
              </option>
            ))}
          </select>

          <select
            value={unitFilter}
            onChange={(e) => {
              setUnitFilter(e.target.value);
              setLessonFilter('all');
            }}
            aria-label="Filter by unit"
            className="hq-input text-xs py-2"
          >
            <option value="all">All units</option>
            {availableUnits.map((u) => (
              <option key={u} value={String(u)}>
                {u === 0 ? 'Unit 0 (Welcome)' : `Unit ${u}`}
              </option>
            ))}
          </select>

          <select
            value={lessonFilter}
            onChange={(e) => setLessonFilter(e.target.value)}
            aria-label="Filter by lesson"
            className="hq-input text-xs py-2"
          >
            <option value="all">All lessons</option>
            {availableLessons.map((lc) => (
              <option key={lc} value={lc}>
                {lc}
              </option>
            ))}
          </select>

          <select
            value={skillFilter}
            onChange={(e) => setSkillFilter(e.target.value)}
            aria-label="Filter by skill"
            className="hq-input text-xs py-2"
          >
            {SKILLS_FILTER.map((sk) => (
              <option key={sk} value={sk}>
                {sk === 'all' ? 'All skills' : sk}
              </option>
            ))}
          </select>

          <select
            value={typeFilter}
            onChange={(e) => setTypeFilter(e.target.value)}
            aria-label="Filter by question type"
            className="hq-input text-xs py-2"
          >
            {QUESTION_TYPES_FILTER.map((t) => (
              <option key={t.value} value={t.value}>
                {t.label}
              </option>
            ))}
          </select>

          <select
            value={difficultyFilter}
            onChange={(e) => setDifficultyFilter(e.target.value)}
            aria-label="Filter by difficulty"
            className="hq-input text-xs py-2"
          >
            <option value="all">All difficulty</option>
            <option value="easy">Easy</option>
            <option value="medium">Medium</option>
            <option value="hard">Hard</option>
          </select>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
          <div className="flex items-center gap-1.5">
            {(
              [
                { id: 'all', label: `All sets (${filteredQuizzes.length})` },
                { id: 'lesson_practice', label: 'Lesson practice' },
                { id: 'unit_review', label: 'B2 Unit review bank' },
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setKindFilter(opt.id)}
                className={`px-3 py-1.5 rounded-lg text-xs font-medium cursor-pointer ${
                  kindFilter === opt.id
                    ? 'bg-[#8A1F31] text-white'
                    : 'bg-[#FAF5F4] dark:bg-white/5 text-[#6E6468] hover:bg-[#FFF2EC]'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
          <span className="text-[#6E6468] tabular-nums">
            Showing {Math.min(filteredQuizzes.length, 120)} of {filteredQuizzes.length} matching sets
          </span>
        </div>
      </div>

      {/* Split Workspace: Practice Set List (left) + Live Question Editor (right) */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
        <div className="lg:col-span-5 rounded-2xl border border-[#EFE5E3] dark:border-[#2E272B] bg-white dark:bg-[#1F1A1D] overflow-hidden max-h-[70vh] overflow-y-auto divide-y divide-[#EFE5E3]/70 dark:divide-[#2E272B]">
          {filteredQuizzes.length === 0 ? (
            <div className="p-6 text-xs text-[#6E6468]">
              No practice sets match these filters. Try clearing filters or click &ldquo;Re-sync starter bank&rdquo;.
            </div>
          ) : (
            filteredQuizzes.slice(0, 120).map((qz) => {
              const isSelected = selectedQuizId === qz.id;
              return (
                <div
                  key={qz.id}
                  onClick={() => openEditorForQuiz(qz)}
                  className={`p-3.5 cursor-pointer transition space-y-1.5 ${
                    isSelected
                      ? 'bg-[#FFF2EC]/80 dark:bg-[#2C1A1F]/70'
                      : 'hover:bg-[#FCF8F7] dark:hover:bg-white/5'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono text-[11px] font-semibold text-[#8A1F31] dark:text-[#E0596F] truncate">
                      {qz.lessonCode || qz.practiceCode || qz.id}
                    </span>
                    <div className="flex items-center gap-1 shrink-0">
                      {qz.speakingMode === 'required' && (
                        <StatusChip label="Speaking: Required" tone="crimson" className="text-[10px]" />
                      )}
                      {qz.speakingMode === 'hidden' && (
                        <StatusChip label="Speaking: Hidden" tone="neutral" className="text-[10px]" />
                      )}
                      {qz.starterBank && (
                        <StatusChip label="Starter bank" tone="neutral" className="text-[10px]" />
                      )}
                      {qz.editedByOwner && (
                        <StatusChip label="Edited" tone="warning" className="text-[10px]" />
                      )}
                      {!qz.published && (
                        <StatusChip label="Hidden" tone="danger" className="text-[10px]" />
                      )}
                    </div>
                  </div>
                  <p className="text-xs sm:text-sm font-semibold text-[#1F1A1C] dark:text-[#F4EDEF] leading-snug">
                    {qz.title}
                  </p>
                  <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#6E6468]">
                    <span>
                      {formatLevelDisplayCode(qz.levelId)} · U{qz.unitNumber} · {qz.questions.length} Qs
                    </span>
                    <div
                      className="flex items-center gap-1.5"
                      onClick={(e) => e.stopPropagation()}
                    >
                      <button
                        type="button"
                        onClick={() => void handleTogglePublished(qz)}
                        title={qz.published ? 'Hide from students' : 'Publish to students'}
                        className="p-1 rounded hover:bg-white dark:hover:bg-white/10 text-[#6E6468] hover:text-[#8A1F31] cursor-pointer"
                      >
                        {qz.published ? <Eye className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5" />}
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleDuplicateQuiz(qz)}
                        title="Duplicate set"
                        className="p-1 rounded hover:bg-white dark:hover:bg-white/10 text-[#6E6468] hover:text-[#8A1F31] cursor-pointer"
                      >
                        <Copy className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => handleExportQuizCsv(qz)}
                        title="Export set CSV"
                        className="p-1 rounded hover:bg-white dark:hover:bg-white/10 text-[#6E6468] hover:text-[#8A1F31] cursor-pointer"
                      >
                        <Download className="w-3.5 h-3.5" />
                      </button>
                      {isOwnerOrAdmin && onDeleteQuiz && (
                        <button
                          type="button"
                          onClick={() => void onDeleteQuiz(qz)}
                          title="Delete set"
                          className="p-1 rounded hover:bg-white dark:hover:bg-white/10 text-[#6E6468] hover:text-[#C4342D] cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              );
            })
          )}
        </div>

        {/* Right: Practice Set Question Editor */}
        <div className="lg:col-span-7 rounded-2xl border border-[#EFE5E3] dark:border-[#2E272B] bg-white dark:bg-[#1F1A1D] p-5 max-h-[70vh] overflow-y-auto space-y-4">
          {!draftQuiz ? (
            <div className="py-12 text-center space-y-2">
              <Layers className="w-8 h-8 text-[#8A1F31]/40 mx-auto" />
              <p className="text-sm font-medium text-[#1F1A1C] dark:text-[#F4EDEF]">
                Select any lesson practice set to view or edit its questions
              </p>
              <p className="text-xs text-[#6E6468]">
                Any edit you save is automatically tagged &ldquo;Edited&rdquo; so future starter re-syncs keep your changes safe.
              </p>
            </div>
          ) : (
            <>
              <div className="space-y-3 pb-3 border-b border-[#EFE5E3] dark:border-[#2E272B]">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="space-y-1 flex-1 min-w-[200px]">
                    <div className="flex items-center gap-2 text-xs">
                      <span className="font-mono font-semibold text-[#8A1F31]">
                        {draftQuiz.lessonCode || draftQuiz.practiceCode || draftQuiz.id}
                      </span>
                      {draftQuiz.starterBank && <StatusChip label="Starter bank" tone="neutral" />}
                      {draftQuiz.editedByOwner && <StatusChip label="Edited" tone="warning" />}
                    </div>
                    <input
                      type="text"
                      value={draftQuiz.title}
                      onChange={(e) => setDraftQuiz({ ...draftQuiz, title: e.target.value })}
                      className="hq-input text-sm font-semibold"
                    />
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={handleAddQuestion}
                      className="hq-btn-secondary text-xs"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      Add question
                    </button>
                    <button
                      type="button"
                      disabled={savingQuiz}
                      onClick={() => void handleSaveDraft()}
                      className="hq-btn-primary text-xs"
                    >
                      <Save className="w-3.5 h-3.5" />
                      {savingQuiz ? 'Saving…' : 'Save edits'}
                    </button>
                  </div>
                </div>

                {/* Speaking Setting (Set default + per-class override) */}
                <div className="rounded-xl border border-[#EFE5E3] dark:border-[#2E272B] bg-[#FCF8F7] dark:bg-[#181417] p-3 space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                    <div className="flex items-center gap-2">
                      <span className="font-semibold text-[#1F1A1C] dark:text-[#F4EDEF]">
                        Speaking:
                      </span>
                      <select
                        value={draftQuiz.speakingMode || 'optional'}
                        onChange={(e) =>
                          setDraftQuiz({
                            ...draftQuiz,
                            speakingMode: e.target.value as SpeakingMode,
                          })
                        }
                        aria-label="Set speaking mode"
                        className="hq-input text-xs py-1 px-2.5 w-auto"
                      >
                        <option value="optional">Optional (default)</option>
                        <option value="required">Required</option>
                        <option value="hidden">Hidden</option>
                      </select>
                    </div>
                    <span className="text-[11px] text-[#6E6468] dark:text-[#A89CA0]">
                      Optional speaking never lowers auto-graded % or blocks &ldquo;Done&rdquo;.
                    </span>
                  </div>

                  {(() => {
                    const levelClasses = classes.filter((c) => isSameLevel(c.levelId, draftQuiz.levelId));
                    if (levelClasses.length === 0) return null;
                    return (
                      <div className="pt-2 border-t border-[#EFE5E3]/70 dark:border-[#2E272B] space-y-1.5">
                        <p className="text-[11px] font-medium text-[#6E6468] dark:text-[#A89CA0]">
                          Per-class Speaking override:
                        </p>
                        <div className="flex flex-wrap gap-2">
                          {levelClasses.map((cls) => {
                            const overrideVal = draftQuiz.speakingModeByClass?.[cls.id] || '';
                            return (
                              <div
                                key={cls.id}
                                className="inline-flex items-center gap-1.5 rounded-lg border border-[#EFE5E3] dark:border-[#2E272B] bg-white dark:bg-[#1F1A1D] px-2 py-1 text-[11px]"
                              >
                                <span className="font-medium text-[#1F1A1C] dark:text-[#F4EDEF] max-w-[160px] truncate">
                                  {cls.name}
                                </span>
                                <select
                                  value={overrideVal}
                                  onChange={(e) => {
                                    const nextMap = { ...(draftQuiz.speakingModeByClass || {}) };
                                    if (!e.target.value) {
                                      delete nextMap[cls.id];
                                    } else {
                                      nextMap[cls.id] = e.target.value as SpeakingMode;
                                    }
                                    setDraftQuiz({
                                      ...draftQuiz,
                                      speakingModeByClass:
                                        Object.keys(nextMap).length > 0 ? nextMap : undefined,
                                    });
                                  }}
                                  aria-label={`Speaking mode for ${cls.name}`}
                                  className="bg-transparent text-[11px] font-medium text-[#8A1F31] dark:text-[#E0596F] focus:outline-none cursor-pointer"
                                >
                                  <option value="">Use set default</option>
                                  <option value="optional">Optional</option>
                                  <option value="required">Required</option>
                                  <option value="hidden">Hidden</option>
                                </select>
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    );
                  })()}
                </div>

                {/* Practice Release Control (Default = Open Now, Optional "Lock this practice until: <date>" OFF by default) */}
                <div className="rounded-xl border border-[#EFE5E3] dark:border-[#2E272B] bg-[#FCF8F7] dark:bg-[#181417] p-3 space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-semibold text-[#1F1A1C] dark:text-[#F4EDEF]">
                        Practice release:
                      </span>
                      <span className="px-2 py-0.5 rounded bg-emerald-100 dark:bg-emerald-950/60 text-emerald-800 dark:text-emerald-300 font-bold text-[11px]">
                        Open now (default)
                      </span>
                      <label className="inline-flex items-center gap-1.5 font-semibold text-[#1F1A1C] dark:text-[#F4EDEF] cursor-pointer ml-2">
                        <input
                          type="checkbox"
                          checked={Boolean(draftQuiz.practiceLockUntil)}
                          onChange={(e) => {
                            const locked = e.target.checked;
                            const tomorrowIso = new Date(Date.now() + 86400000)
                              .toISOString()
                              .slice(0, 10);
                            setDraftQuiz({
                              ...draftQuiz,
                              defaultReleaseMode: 'open_now',
                              practiceLockUntil: locked ? tomorrowIso : undefined,
                            });
                          }}
                          className="accent-[#8A1F31]"
                        />
                        <span>Lock this practice until:</span>
                      </label>
                      {draftQuiz.practiceLockUntil && (
                        <input
                          type="date"
                          value={draftQuiz.practiceLockUntil.slice(0, 10)}
                          onChange={(e) =>
                            setDraftQuiz({
                              ...draftQuiz,
                              defaultReleaseMode: 'open_now',
                              practiceLockUntil: e.target.value || undefined,
                            })
                          }
                          className="hq-input text-xs py-1 px-2 w-auto font-mono"
                        />
                      )}
                    </div>
                    <span className="text-[11px] text-[#6E6468] dark:text-[#A89CA0]">
                      Students in this level can practice anytime unless locked until a future date.
                    </span>
                  </div>

                  {(() => {
                    const levelClasses = classes.filter((c) =>
                      isSameLevel(c.levelId, draftQuiz.levelId)
                    );
                    if (levelClasses.length === 0) return null;
                    return (
                      <div className="pt-2 border-t border-[#EFE5E3]/70 dark:border-[#2E272B] space-y-1.5">
                        <p className="text-[11px] font-medium text-[#6E6468] dark:text-[#A89CA0]">
                          Optional per-class &ldquo;Lock this practice until&rdquo; date (default OFF):
                        </p>
                        <div className="flex flex-wrap gap-2">
                          {levelClasses.map((cls) => {
                            const classLockDate =
                              draftQuiz.practiceLockByClass?.[cls.id] || '';
                            const isClassLocked = Boolean(classLockDate);
                            return (
                              <div
                                key={cls.id}
                                className="inline-flex items-center gap-1.5 rounded-lg border border-[#EFE5E3] dark:border-[#2E272B] bg-white dark:bg-[#1F1A1D] px-2 py-1 text-[11px]"
                              >
                                <label className="inline-flex items-center gap-1.5 cursor-pointer">
                                  <input
                                    type="checkbox"
                                    checked={isClassLocked}
                                    onChange={(e) => {
                                      const nextMap = {
                                        ...(draftQuiz.practiceLockByClass || {}),
                                      };
                                      if (!e.target.checked) {
                                        delete nextMap[cls.id];
                                      } else {
                                        const defaultDate =
                                          cls.lessonSchedule?.[draftQuiz.lessonCode || ''] ||
                                          cls.startDate ||
                                          new Date(Date.now() + 86400000)
                                            .toISOString()
                                            .slice(0, 10);
                                        nextMap[cls.id] = defaultDate;
                                      }
                                      setDraftQuiz({
                                        ...draftQuiz,
                                        defaultReleaseMode: 'open_now',
                                        practiceLockByClass:
                                          Object.keys(nextMap).length > 0
                                            ? nextMap
                                            : undefined,
                                      });
                                    }}
                                    className="accent-[#8A1F31]"
                                  />
                                  <span className="font-medium text-[#1F1A1C] dark:text-[#F4EDEF] max-w-[150px] truncate">
                                    {cls.name}
                                  </span>
                                </label>
                                {isClassLocked && (
                                  <input
                                    type="date"
                                    value={classLockDate.slice(0, 10)}
                                    onChange={(e) => {
                                      const nextMap = {
                                        ...(draftQuiz.practiceLockByClass || {}),
                                      };
                                      if (!e.target.value) {
                                        delete nextMap[cls.id];
                                      } else {
                                        nextMap[cls.id] = e.target.value;
                                      }
                                      setDraftQuiz({
                                        ...draftQuiz,
                                        practiceLockByClass:
                                          Object.keys(nextMap).length > 0
                                            ? nextMap
                                            : undefined,
                                      });
                                    }}
                                    className="rounded border border-[#EFE5E3] dark:border-[#2E272B] px-1.5 py-0.5 text-[11px] font-mono"
                                  />
                                )}
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    );
                  })()}
                </div>
              </div>

              <div className="space-y-3">
                {draftQuiz.questions.map((q, idx) => {
                  const norm = normalizeQuestionType(q.type);
                  const isSpk = isSpeakingQuestion(q);
                  const isOpt = isQuestionOptional(q, draftQuiz);
                  const isHiddenBySet = isSpk && (draftQuiz.speakingMode || 'optional') === 'hidden';
                  return (
                    <div
                      key={`${q.id}_${idx}`}
                      className="rounded-xl border border-[#EFE5E3] dark:border-[#2E272B] bg-[#FCF8F7] dark:bg-[#181417] p-3.5 space-y-2.5"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-semibold text-[#8A1F31] tabular-nums">
                            Q{idx + 1}
                          </span>
                          <span className="font-mono text-[11px] text-[#6E6468]">{q.id}</span>
                          <select
                            value={q.skill || 'Grammar'}
                            onChange={(e) =>
                              handleUpdateQuestion(idx, { skill: e.target.value as QuestionSkill })
                            }
                            className="hq-input text-[11px] py-0.5 px-2 w-auto"
                          >
                            {SKILLS_FILTER.filter((s) => s !== 'all').map((sk) => (
                              <option key={sk} value={sk}>
                                {sk}
                              </option>
                            ))}
                          </select>
                          <select
                            value={q.difficulty || 'medium'}
                            onChange={(e) =>
                              handleUpdateQuestion(idx, {
                                difficulty: e.target.value as QuestionDifficulty,
                              })
                            }
                            className="hq-input text-[11px] py-0.5 px-2 w-auto"
                          >
                            <option value="easy">Easy</option>
                            <option value="medium">Medium</option>
                            <option value="hard">Hard</option>
                          </select>
                          {isHiddenBySet ? (
                            <span className="px-2 py-0.5 rounded-md border border-[#EFE5E3] dark:border-[#2E272B] bg-white dark:bg-[#1F1A1D] text-[11px] text-[#6E6468]">
                              Hidden by set
                            </span>
                          ) : (
                            <button
                              type="button"
                              onClick={() => handleUpdateQuestion(idx, { isOptional: !isOpt })}
                              title="Toggle whether students can skip this question"
                              className={`px-2 py-0.5 rounded-md border text-[11px] font-medium cursor-pointer transition-colors ${
                                isOpt
                                  ? 'border-[#8A1F31]/30 bg-[#FFF2EC] text-[#8A1F31] dark:bg-[#2C1A1F] dark:text-[#FF9EB0]'
                                  : 'border-[#EFE5E3] dark:border-[#2E272B] bg-white dark:bg-[#1F1A1D] text-[#6E6468]'
                              }`}
                            >
                              {isOpt ? 'Optional' : 'Required'}
                            </button>
                          )}
                        </div>

                        <div className="flex items-center gap-1">
                          <button
                            type="button"
                            disabled={idx === 0}
                            onClick={() => handleMoveQuestion(idx, -1)}
                            title="Move up"
                            className="p-1 rounded border border-[#EFE5E3] dark:border-[#2E272B] disabled:opacity-30 cursor-pointer"
                          >
                            <ArrowUp className="w-3 h-3" />
                          </button>
                          <button
                            type="button"
                            disabled={idx === draftQuiz.questions.length - 1}
                            onClick={() => handleMoveQuestion(idx, 1)}
                            title="Move down"
                            className="p-1 rounded border border-[#EFE5E3] dark:border-[#2E272B] disabled:opacity-30 cursor-pointer"
                          >
                            <ArrowDown className="w-3 h-3" />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDeleteQuestion(idx)}
                            title="Delete question"
                            className="p-1 rounded border border-[#EFE5E3] dark:border-[#2E272B] text-[#C4342D] cursor-pointer"
                          >
                            <Trash2 className="w-3 h-3" />
                          </button>
                        </div>
                      </div>

                      <textarea
                        rows={2}
                        value={q.prompt}
                        onChange={(e) => handleUpdateQuestion(idx, { prompt: e.target.value })}
                        className="hq-input text-xs"
                        placeholder="Question prompt…"
                      />

                      {norm === 'mcq' && q.options && (
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                          {q.options.map((opt, oi) => (
                            <div key={oi} className="flex items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() =>
                                  handleUpdateQuestion(idx, {
                                    correctLetter: LETTERS[oi] as QuizQuestion['correctLetter'],
                                  })
                                }
                                title="Mark as correct option"
                                className={`w-6 h-6 rounded-full text-[11px] font-semibold shrink-0 cursor-pointer ${
                                  q.correctLetter === LETTERS[oi]
                                    ? 'bg-[#2E8B57] text-white'
                                    : 'bg-white border border-[#EFE5E3] text-[#6E6468]'
                                }`}
                              >
                                {LETTERS[oi]}
                              </button>
                              <input
                                type="text"
                                value={opt}
                                onChange={(e) => {
                                  const nextOpts = [...(q.options || [])];
                                  nextOpts[oi] = e.target.value;
                                  handleUpdateQuestion(idx, { options: nextOpts });
                                }}
                                className="hq-input text-xs py-1"
                              />
                            </div>
                          ))}
                        </div>
                      )}

                      {(norm === 'fill_blank' || norm === 'error_correction' || norm === 'word_formation') && (
                        <input
                          type="text"
                          value={(q.acceptedAnswers || []).join(' | ')}
                          onChange={(e) =>
                            handleUpdateQuestion(idx, {
                              acceptedAnswers: e.target.value
                                .split('|')
                                .map((s) => s.trim())
                                .filter(Boolean),
                            })
                          }
                          placeholder="Accepted answers separated by |"
                          className="hq-input text-xs"
                        />
                      )}

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                        <input
                          type="text"
                          value={q.hint || ''}
                          onChange={(e) => handleUpdateQuestion(idx, { hint: e.target.value })}
                          placeholder="Hint (optional)…"
                          className="hq-input text-xs py-1.5"
                        />
                        <input
                          type="text"
                          value={q.explanation || ''}
                          onChange={(e) => handleUpdateQuestion(idx, { explanation: e.target.value })}
                          placeholder="Explanation shown after answer…"
                          className="hq-input text-xs py-1.5"
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            </>
          )}
        </div>
      </div>

      {/* Section 8 Fallback: Import Starter Bank (3 CSV upload + per-level row counts preview) */}
      {showImportStarterModal && (
        <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto">
          <div className="w-full max-w-2xl rounded-2xl border border-[#EFE5E3] dark:border-[#2E272B] bg-white dark:bg-[#1F1A1D] shadow-xl overflow-hidden my-auto">
            <div className="px-5 py-4 border-b border-[#EFE5E3] dark:border-[#2E272B] flex items-center justify-between">
              <div>
                <h4 className="font-heading font-semibold text-base text-[#1F1A1C] dark:text-[#F4EDEF]">
                  Import Starter Bank (3 CSV Files)
                </h4>
                <p className="text-xs text-[#6E6468]">
                  Select updated Empower structure, all-levels lesson practice, or B2 unit bank CSV files. Owner-edited questions are preserved automatically.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowImportStarterModal(false)}
                className="w-8 h-8 rounded-lg border border-[#EFE5E3] flex items-center justify-center text-[#6E6468] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 space-y-4">
              <div className="grid grid-cols-1 gap-3 text-xs">
                <label className="rounded-xl border border-dashed border-[#EFE5E3] dark:border-[#2E272B] p-3.5 flex items-center justify-between gap-3 cursor-pointer hover:border-[#8A1F31]">
                  <div>
                    <p className="font-semibold">1. Empower Course Structure CSV</p>
                    <p className="text-[#6E6468]">
                      {csvFiles.empowerStructureName || 'Uses built-in /seed/empower_structure.csv if left empty'}
                    </p>
                  </div>
                  <input
                    type="file"
                    accept=".csv"
                    onChange={(e) =>
                      void handleSelectStarterCsvFile('empowerStructure', e.target.files?.[0] || null)
                    }
                    className="text-xs max-w-[200px]"
                  />
                </label>

                <label className="rounded-xl border border-dashed border-[#EFE5E3] dark:border-[#2E272B] p-3.5 flex items-center justify-between gap-3 cursor-pointer hover:border-[#8A1F31]">
                  <div>
                    <p className="font-semibold">2. All-Levels Lesson Practice CSV</p>
                    <p className="text-[#6E6468]">
                      {csvFiles.lessonPracticeName || 'Uses built-in /seed/lesson_practice_all_levels.csv if left empty'}
                    </p>
                  </div>
                  <input
                    type="file"
                    accept=".csv"
                    onChange={(e) =>
                      void handleSelectStarterCsvFile('lessonPractice', e.target.files?.[0] || null)
                    }
                    className="text-xs max-w-[200px]"
                  />
                </label>

                <label className="rounded-xl border border-dashed border-[#EFE5E3] dark:border-[#2E272B] p-3.5 flex items-center justify-between gap-3 cursor-pointer hover:border-[#8A1F31]">
                  <div>
                    <p className="font-semibold">3. B2 Unit Question Bank CSV</p>
                    <p className="text-[#6E6468]">
                      {csvFiles.b2UnitBankName || 'Uses built-in /seed/b2_unit_bank.csv if left empty'}
                    </p>
                  </div>
                  <input
                    type="file"
                    accept=".csv"
                    onChange={(e) =>
                      void handleSelectStarterCsvFile('b2UnitBank', e.target.files?.[0] || null)
                    }
                    className="text-xs max-w-[200px]"
                  />
                </label>
              </div>

              {importPreviewBundle && (
                <div className="rounded-xl bg-[#FCF8F7] dark:bg-white/5 border border-[#EFE5E3] dark:border-[#2E272B] p-3.5 space-y-2 text-xs">
                  <p className="font-semibold text-[#8A1F31] flex items-center gap-1.5">
                    <CheckCircle2 className="w-4 h-4 text-[#2E8B57]" />
                    Preview row counts per level
                  </p>
                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                    {Object.entries(importPreviewBundle.countsByLevel).map(([lvlId, counts]) => (
                      <div
                        key={lvlId}
                        className="rounded-lg bg-white dark:bg-[#1F1A1D] border border-[#EFE5E3] dark:border-[#2E272B] p-2 tabular-nums"
                      >
                        <p className="font-semibold">{formatLevelDisplayCode(lvlId)}</p>
                        <p className="text-[11px] text-[#6E6468]">
                          {counts.lessons} lessons · {counts.lessonQuestions} prac Qs
                          {counts.unitBankQuestions > 0 ? ` · ${counts.unitBankQuestions} bank Qs` : ''}
                        </p>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowImportStarterModal(false)}
                  className="hq-btn-secondary text-xs"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={importingStarter}
                  onClick={() => void handleConfirmStarterUpload()}
                  className="hq-btn-primary text-xs"
                >
                  <Sparkles className="w-3.5 h-3.5" />
                  {importingStarter ? 'Importing in batches…' : 'Confirm & import starter bank'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
