import React, { useMemo, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  BookOpen,
  CheckCircle2,
  ClipboardPaste,
  Download,
  Edit3,
  FileSpreadsheet,
  FileText,
  HelpCircle,
  History,
  Keyboard,
  Layers,
  Printer,
  ShieldCheck,
  Sparkles,
  Upload,
  X,
} from 'lucide-react';
import {
  ClassCohort,
  ContentLessonDoc,
  Course,
  Grade,
  ImportJobDoc,
  Level,
  QuestionBankItem,
  Quiz,
  QuizAttempt,
  StudioAssessment,
} from '../types/hq';
import {
  buildContentLessonsFromRows,
  buildImportPayloadFromQuestions,
  buildMultiTabExcelFileFromCsvText,
  downloadLessonsTemplate,
  downloadQuestionsTemplate,
  DuplicateResolution,
  exportLessonsToSheet,
  exportQuestionsToSheet,
  exportResultsGradebookToSheet,
  LESSONS_SHEET_COLUMNS,
  loadAttachedB2Csv500Text,
  ParsedLessonRow,
  ParsedQuestionRow,
  parseDelimitedText,
  parseLessonsRows,
  parseQuestionsRows,
  parseSpreadsheetFile,
  printQuestionsAnswerKeyPdf,
  QUESTIONS_SHEET_COLUMNS,
  revalidateParsedQuestionRows,
  VALID_CSV_QUESTION_TYPES,
  VALID_LESSON_BLOCK_TYPES,
  validateLessonRow,
} from '../utils/contentImportExport';

// ==========================================
// 1. 4-Step CSV / XLSX / Google Sheets Import Wizard
// ==========================================

interface ImportWizardModalProps {
  open: boolean;
  onClose: () => void;
  actor: { uid: string; email: string; displayName: string; role: string };
  levels: Level[];
  courses: Course[];
  classes: ClassCohort[];
  questionBank: QuestionBankItem[];
  importJobs: ImportJobDoc[];
  onImportQuestionsAndQuizzes: (
    payload: {
      bankItems: QuestionBankItem[];
      quizzes: Quiz[];
      job: ImportJobDoc;
    },
    onProgress?: (pct: number, label: string) => void
  ) => Promise<void>;
  onImportLessons: (payload: {
    lessons: ContentLessonDoc[];
    job: ImportJobDoc;
  }) => Promise<void>;
  onImportJsonFallback?: (jsonText: string) => Promise<void>;
}

const SINGLE_WRONG_MULTI_CHOICE_ROW =
  'B2-TEST-ERR-MC,B2 Unit 1 Grammar,B2,1,Grammar,multi choice,,,Test wrong row: Which verb form completes the sentence?,do,does,did,done,,,A,,1,,,,,,,,Deliberate test typo: type should be multiple_choice.,test;error,easy';

export const ContentImportWizardModal: React.FC<ImportWizardModalProps> = ({
  open,
  onClose,
  actor,
  levels,
  courses,
  classes,
  questionBank,
  importJobs,
  onImportQuestionsAndQuizzes,
  onImportLessons,
}) => {
  const [step, setStep] = useState<1 | 2 | 3 | 4>(1);
  const [sheetKind, setSheetKind] = useState<'questions' | 'lessons'>('questions');
  const [fileName, setFileName] = useState('Pasted spreadsheet');
  const [pasteText, setPasteText] = useState('');
  const [appendErrorRow, setAppendErrorRow] = useState(false);
  const [loadingB2, setLoadingB2] = useState(false);
  const [parseError, setParseError] = useState<string | null>(null);
  const [isDragOver, setIsDragOver] = useState(false);

  // Excel multi-tab state
  const [uploadedExcelFile, setUploadedExcelFile] = useState<File | null>(null);
  const [excelSheetNames, setExcelSheetNames] = useState<string[]>([]);
  const [selectedExcelSheet, setSelectedExcelSheet] = useState<string>('');

  // Parsed rows
  const [questionRows, setQuestionRows] = useState<ParsedQuestionRow[]>([]);
  const [lessonRows, setLessonRows] = useState<ParsedLessonRow[]>([]);
  const [previewFilter, setPreviewFilter] = useState<'all' | 'errors' | 'duplicates' | 'valid'>('all');
  const [globalDupAction, setGlobalDupAction] = useState<DuplicateResolution>('update');
  const [editingRowNumber, setEditingRowNumber] = useState<number | null>(null);
  const [showAllPreviewRows, setShowAllPreviewRows] = useState(false);

  // Step 4 Destination & Progress
  const [destinationMode, setDestinationMode] = useState<'bank_and_quizzes' | 'bank_only'>('bank_and_quizzes');
  const [fallbackLevel, setFallbackLevel] = useState('B2');
  const [selectedCourseTitle, setSelectedCourseTitle] = useState('Empower B2 General English');
  const [fallbackUnit, setFallbackUnit] = useState(1);
  const [assignedClassIds, setAssignedClassIds] = useState<string[]>([]);
  const [importing, setImporting] = useState(false);
  const [importProgressPct, setImportProgressPct] = useState(0);
  const [importProgressLabel, setImportProgressLabel] = useState('');
  const [importSummary, setImportSummary] = useState<{
    message: string;
    imported: number;
    skipped: number;
    failed: number;
    quizzesCreated?: number;
    lessonsCreated?: number;
  } | null>(null);

  if (!open) return null;

  const processParsedAoa = (
    aoa: string[][],
    sourceName: string,
    forcedKind?: 'questions' | 'lessons',
    stayOnStep2?: boolean
  ) => {
    setParseError(null);
    setImportSummary(null);
    if (aoa.length < 2) {
      setParseError('Please provide a header row plus at least one data row.');
      return;
    }
    const headerLower = aoa[0].map((h) => h.trim().toLowerCase());
    const detected: 'questions' | 'lessons' =
      forcedKind ||
      (headerLower.includes('lesson_no') || headerLower.includes('block_type') ? 'lessons' : 'questions');

    setSheetKind(detected);
    setFileName(sourceName);
    if (detected === 'questions') {
      const parsed = parseQuestionsRows(aoa, questionBank, globalDupAction);
      setQuestionRows(parsed);
      setLessonRows([]);
      const csvLevel = parsed.find((r) => r.raw.level?.trim())?.raw.level?.trim().toUpperCase();
      if (csvLevel) {
        setFallbackLevel(csvLevel);
        if (csvLevel === 'B2') setSelectedCourseTitle('Empower B2 General English');
      }
    } else {
      const parsed = parseLessonsRows(aoa);
      setLessonRows(parsed);
      setQuestionRows([]);
      const csvLevel = parsed.find((r) => r.raw.level?.trim())?.raw.level?.trim().toUpperCase();
      if (csvLevel) setFallbackLevel(csvLevel);
    }
    setPreviewFilter('all');
    setEditingRowNumber(null);
    if (!stayOnStep2) setStep(3);
  };

  const handleFileUpload = async (file: File, preferredSheet?: string) => {
    try {
      setParseError(null);
      const { rows, detectedKind, sheetNames, selectedSheetName } = await parseSpreadsheetFile(
        file,
        preferredSheet
      );
      if (sheetNames.length > 0) {
        setUploadedExcelFile(file);
        setExcelSheetNames(sheetNames);
        setSelectedExcelSheet(selectedSheetName);
      } else {
        setUploadedExcelFile(null);
        setExcelSheetNames([]);
        setSelectedExcelSheet('');
      }
      const displayLabel =
        sheetNames.length > 1 && selectedSheetName && selectedSheetName !== '__ALL__'
          ? `${file.name} [${selectedSheetName}]`
          : file.name;
      processParsedAoa(rows, displayLabel, detectedKind);
    } catch {
      setParseError('Could not read that file. Please upload a valid UTF-8 .csv or .xlsx spreadsheet.');
    }
  };

  const handleSwitchExcelSheet = async (sheetName: string) => {
    if (!uploadedExcelFile) return;
    setSelectedExcelSheet(sheetName);
    await handleFileUpload(uploadedExcelFile, sheetName);
  };

  const handleParsePasted = () => {
    const trimmed = pasteText.trim();
    if (!trimmed) {
      setParseError('Paste rows from Google Sheets or Excel first, or upload a file.');
      return;
    }
    setUploadedExcelFile(null);
    setExcelSheetNames([]);
    setSelectedExcelSheet('');
    const aoa = parseDelimitedText(trimmed);
    processParsedAoa(aoa, 'Pasted from Google Sheets');
  };

  const handleLoadAttachedB2Csv = async (options?: {
    mode?: '500' | '373';
    includeWrongRow?: boolean;
    asExcelSheet?: string;
  }) => {
    const mode = options?.mode || '500';
    const includeWrongRow = options?.includeWrongRow ?? appendErrorRow;
    setLoadingB2(true);
    setParseError(null);
    try {
      let text = await loadAttachedB2Csv500Text(mode);
      if (includeWrongRow) {
        text = `${text.trimEnd()}\n${SINGLE_WRONG_MULTI_CHOICE_ROW}`;
      }

      if (options?.asExcelSheet) {
        const excelFile = buildMultiTabExcelFileFromCsvText(
          text,
          'Heinfinity_B2_Question_Bank_ALL_500.xlsx'
        );
        await handleFileUpload(excelFile, options.asExcelSheet);
        return;
      }

      setUploadedExcelFile(null);
      setExcelSheetNames([]);
      setSelectedExcelSheet('');
      const aoa = parseDelimitedText(text);
      processParsedAoa(
        aoa,
        includeWrongRow
          ? 'Heinfinity_B2_Question_Bank_ALL_500.csv (+1 wrong row)'
          : mode === '500'
            ? 'Heinfinity_B2_Question_Bank_ALL_500.csv'
            : 'Heinfinity_B2_Question_Bank_Units1-10_no_listening.csv',
        'questions'
      );
      if (includeWrongRow) setPreviewFilter('errors');
    } catch {
      setParseError('Could not load the attached B2 CSV file.');
    } finally {
      setLoadingB2(false);
    }
  };

  const handleAddWrongRowInPreview = () => {
    const sampleAoa = parseDelimitedText(
      `${QUESTIONS_SHEET_COLUMNS.join(',')}\n${SINGLE_WRONG_MULTI_CHOICE_ROW}`
    );
    if (sampleAoa.length < 2) return;
    const raw = {} as Record<(typeof QUESTIONS_SHEET_COLUMNS)[number], string>;
    QUESTIONS_SHEET_COLUMNS.forEach((col, idx) => {
      raw[col] = String(sampleAoa[1][idx] ?? '').trim();
    });
    setQuestionRows((prev) => {
      const nextRowNum = prev.length > 0 ? Math.max(...prev.map((r) => r.rowNumber)) + 1 : 2;
      const nextRow: ParsedQuestionRow = {
        rowNumber: nextRowNum,
        raw,
        errors: [`Row ${nextRowNum}: type 'multi choice' is not valid — did you mean multiple_choice?`],
        warnings: [],
        isValid: false,
        isDuplicate: false,
        duplicateAction: globalDupAction,
        skip: true,
      };
      return revalidateParsedQuestionRows([nextRow, ...prev], questionBank);
    });
    setPreviewFilter('errors');
  };

  const updateQuestionRowCell = (
    rowNumber: number,
    field: (typeof QUESTIONS_SHEET_COLUMNS)[number],
    value: string
  ) => {
    setQuestionRows((prev) => {
      const updated = prev.map((r) =>
        r.rowNumber === rowNumber ? { ...r, raw: { ...r.raw, [field]: value } } : r
      );
      return revalidateParsedQuestionRows(updated, questionBank);
    });
  };

  const updateLessonRowCell = (
    rowNumber: number,
    field: (typeof LESSONS_SHEET_COLUMNS)[number],
    value: string
  ) => {
    setLessonRows((prev) =>
      prev.map((r) => {
        if (r.rowNumber !== rowNumber) return r;
        const nextRaw = { ...r.raw, [field]: value };
        const validated = validateLessonRow(rowNumber, nextRaw);
        return { ...validated, skip: validated.isValid ? r.skip : true };
      })
    );
  };

  const applyGlobalDupAction = (action: DuplicateResolution) => {
    setGlobalDupAction(action);
    setQuestionRows((prev) =>
      prev.map((r) => (r.isDuplicate ? { ...r, duplicateAction: action } : r))
    );
  };

  const stats = useMemo(() => {
    if (sheetKind === 'questions') {
      const total = questionRows.length;
      const valid = questionRows.filter((r) => r.isValid).length;
      const errors = questionRows.filter((r) => !r.isValid).length;
      const duplicates = questionRows.filter((r) => r.isDuplicate).length;
      const readyToImport = questionRows.filter(
        (r) => r.isValid && !r.skip && !(r.isDuplicate && r.duplicateAction === 'skip')
      ).length;
      const uniqueSets = new Set(
        questionRows
          .filter((r) => r.isValid && !r.skip && !(r.isDuplicate && r.duplicateAction === 'skip'))
          .map((r) => r.raw.set_title || `${r.raw.level || fallbackLevel} Unit ${r.raw.unit || fallbackUnit} ${r.raw.skill || 'Grammar'}`)
      ).size;
      return { total, valid, errors, duplicates, readyToImport, uniqueSets };
    }
    const total = lessonRows.length;
    const valid = lessonRows.filter((r) => r.isValid).length;
    const errors = lessonRows.filter((r) => !r.isValid).length;
    const readyToImport = lessonRows.filter((r) => r.isValid && !r.skip).length;
    const uniqueLessons = new Set(
      lessonRows
        .filter((r) => r.isValid && !r.skip)
        .map((r) => `${r.raw.level || fallbackLevel}_${r.raw.unit || 1}_${r.raw.lesson_no}`)
    ).size;
    return { total, valid, errors, duplicates: 0, readyToImport, uniqueSets: uniqueLessons };
  }, [sheetKind, questionRows, lessonRows, fallbackLevel, fallbackUnit]);

  const filteredQuestionRows = useMemo(() => {
    return questionRows.filter((r) => {
      if (previewFilter === 'errors') return !r.isValid;
      if (previewFilter === 'duplicates') return r.isDuplicate;
      if (previewFilter === 'valid') return r.isValid && !r.isDuplicate;
      return true;
    });
  }, [questionRows, previewFilter]);

  const filteredLessonRows = useMemo(() => {
    return lessonRows.filter((r) => {
      if (previewFilter === 'errors') return !r.isValid;
      if (previewFilter === 'valid') return r.isValid;
      return true;
    });
  }, [lessonRows, previewFilter]);

  const displayedQuestionRows = showAllPreviewRows
    ? filteredQuestionRows
    : filteredQuestionRows.slice(0, 150);

  const handleConfirmImport = async () => {
    setImporting(true);
    setImportProgressPct(5);
    setImportProgressLabel('Preparing validated batch writes (max 400 per batch)…');
    setParseError(null);
    const now = new Date().toISOString();
    try {
      if (sheetKind === 'questions') {
        const built = buildImportPayloadFromQuestions(questionRows, {
          destination: destinationMode,
          fallbackLevel,
          fallbackUnit,
          assignedClassIds,
          actor: { uid: actor.uid, displayName: actor.displayName || actor.email },
        });
        const totalSkipped = built.skippedCount + built.failedCount;
        const summaryText =
          built.quizzes.length > 0
            ? `${built.bankItems.length} questions imported · ${built.quizzes.length} quizzes created`
            : `${built.bankItems.length} questions imported · 0 quizzes created`;

        const job: ImportJobDoc = {
          id: `imp_${Date.now().toString(36)}`,
          fileName,
          importType: 'questions',
          rowsTotal: questionRows.length,
          rowsOk: built.bankItems.length,
          rowsFailed: built.failedCount,
          rowsSkipped: built.skippedCount,
          quizzesCreated: built.quizzes.length,
          targetLevelId: fallbackLevel,
          importedByUid: actor.uid,
          importedByName: actor.displayName || actor.email,
          summary: summaryText,
          createdAt: now,
        };

        await onImportQuestionsAndQuizzes(
          {
            bankItems: built.bankItems,
            quizzes: built.quizzes,
            job,
          },
          (pct, label) => {
            setImportProgressPct(pct);
            setImportProgressLabel(label);
          }
        );

        setImportProgressPct(100);
        setImportProgressLabel('Complete!');
        setImportSummary({
          message: summaryText,
          imported: built.bankItems.length,
          skipped: totalSkipped,
          failed: built.failedCount,
          quizzesCreated: built.quizzes.length,
        });
      } else {
        setImportProgressPct(35);
        setImportProgressLabel('Writing lessons to Firestore…');
        const fallbackCourseId =
          courses.find((c) => c.levelId === fallbackLevel)?.id ||
          (fallbackLevel === 'B2' ? 'course_b2' : courses[0]?.id || 'course_b2');
        const built = buildContentLessonsFromRows(lessonRows, {
          fallbackLevel,
          fallbackCourseId,
          courses,
          classes,
          actor: { uid: actor.uid, displayName: actor.displayName || actor.email },
        });
        const totalSkipped = built.skippedCount + built.failedCount;
        const summaryText = `${built.lessons.length} lesson${built.lessons.length === 1 ? '' : 's'} imported · ${totalSkipped} row${totalSkipped === 1 ? '' : 's'} skipped`;

        const job: ImportJobDoc = {
          id: `imp_${Date.now().toString(36)}`,
          fileName,
          importType: 'lessons',
          rowsTotal: lessonRows.length,
          rowsOk: lessonRows.length - totalSkipped,
          rowsFailed: built.failedCount,
          rowsSkipped: built.skippedCount,
          lessonsCreated: built.lessons.length,
          targetLevelId: fallbackLevel,
          importedByUid: actor.uid,
          importedByName: actor.displayName || actor.email,
          summary: summaryText,
          createdAt: now,
        };

        await onImportLessons({ lessons: built.lessons, job });
        setImportProgressPct(100);
        setImportSummary({
          message: summaryText,
          imported: built.lessons.length,
          skipped: totalSkipped,
          failed: built.failedCount,
          lessonsCreated: built.lessons.length,
        });
      }
    } catch {
      setParseError('Import failed while saving. Please try again.');
    } finally {
      setImporting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/45 flex items-center justify-center p-3 sm:p-4">
      <div className="w-full max-w-5xl max-h-[90vh] flex flex-col rounded-2xl bg-white dark:bg-[#1F1A1D] border border-[#EFE5E3] dark:border-[#2E272B] shadow-2xl overflow-hidden">
        {/* Header */}
        <div className="px-5 py-4 border-b border-[#EFE5E3] dark:border-[#2E272B] flex items-center justify-between gap-3 bg-[#FCF8F7] dark:bg-[#181417]">
          <div>
            <h3 className="text-base font-semibold text-[#1F1A1C] dark:text-[#F4EDEF] flex items-center gap-2">
              <FileSpreadsheet className="w-4 h-4 text-[#8A1F31]" />
              Spreadsheet Import Wizard (CSV / Excel / Google Sheets)
            </h3>
            <p className="text-xs text-[#6E6468] dark:text-[#A99EA2]">
              Import questions or lessons cleanly in 4 steps with Papa Parse, SheetJS tab selection, live row checks, and batch progress.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg hover:bg-[#EFE5E3]/70 dark:hover:bg-white/10 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* 4-Step Progress Bar */}
        <div className="px-5 py-2.5 border-b border-[#EFE5E3] dark:border-[#2E272B] grid grid-cols-4 gap-2 text-xs bg-white dark:bg-[#1F1A1D]">
          {(
            [
              { n: 1, label: '1. Download Template' },
              { n: 2, label: '2. Upload or Paste' },
              { n: 3, label: '3. Preview & Fix' },
              { n: 4, label: '4. Destination & Import' },
            ] as const
          ).map((s) => (
            <button
              key={s.n}
              type="button"
              disabled={s.n > 2 && questionRows.length === 0 && lessonRows.length === 0}
              onClick={() => setStep(s.n)}
              className={`py-1.5 px-2.5 rounded-xl font-medium text-left transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed ${
                step === s.n
                  ? 'bg-[#8A1F31] text-white'
                  : step > s.n
                    ? 'bg-[#EEF7F1] text-[#1E633D] dark:bg-[#193024] dark:text-[#86E0AF]'
                    : 'bg-[#FAF5F4] text-[#6E6468] dark:bg-[#181417]'
              }`}
            >
              {s.label}
            </button>
          ))}
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-5 space-y-4">
          {parseError && (
            <div className="p-3 rounded-xl bg-[#FDECEC] dark:bg-[#3A1A1D] border border-[#C4342D]/30 text-xs text-[#A1231E] dark:text-[#FCA5A5] flex items-center gap-2">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{parseError}</span>
            </div>
          )}

          {/* STEP 1: Download Template */}
          {step === 1 && (
            <div className="space-y-4">
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div
                  className={`p-4 rounded-2xl border transition-colors ${
                    sheetKind === 'questions'
                      ? 'border-[#8A1F31] bg-[#FFF2EC]/50 dark:bg-[#2A1D21]'
                      : 'border-[#EFE5E3] dark:border-[#2E272B]'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <h4 className="text-sm font-semibold">Questions Template (Exact 28 columns)</h4>
                    <button
                      type="button"
                      onClick={() => setSheetKind('questions')}
                      className="text-xs font-semibold text-[#8A1F31] cursor-pointer"
                    >
                      {sheetKind === 'questions' ? 'Selected ✓' : 'Select'}
                    </button>
                  </div>
                  <p className="text-xs text-[#6E6468] mt-1">
                    Uses the exact 28-column order of <code>Heinfinity_B2_Question_Bank_ALL_500.csv</code>. Supports all 18 question types, reading/listening groups, partial credit, hints, explanations, and tags.
                  </p>
                  <div className="flex flex-wrap gap-2 mt-3">
                    <button
                      type="button"
                      onClick={() => downloadQuestionsTemplate('csv')}
                      className="hq-btn-primary text-xs"
                    >
                      <Download className="w-3.5 h-3.5" /> Download CSV template
                    </button>
                    <button
                      type="button"
                      onClick={() => downloadQuestionsTemplate('xlsx')}
                      className="hq-btn-secondary text-xs"
                    >
                      <Download className="w-3.5 h-3.5" /> Download Excel (.xlsx) template
                    </button>
                  </div>
                </div>

                <div
                  className={`p-4 rounded-2xl border transition-colors ${
                    sheetKind === 'lessons'
                      ? 'border-[#8A1F31] bg-[#FFF2EC]/50 dark:bg-[#2A1D21]'
                      : 'border-[#EFE5E3] dark:border-[#2E272B]'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <h4 className="text-sm font-semibold">Lessons Template (Exact 14 columns)</h4>
                    <button
                      type="button"
                      onClick={() => setSheetKind('lessons')}
                      className="text-xs font-semibold text-[#8A1F31] cursor-pointer"
                    >
                      {sheetKind === 'lessons' ? 'Selected ✓' : 'Select'}
                    </button>
                  </div>
                  <p className="text-xs text-[#6E6468] mt-1">
                    Build multi-block lessons in Google Sheets or Excel. Rows with the same <code>lesson_no</code> combine into one lesson in exact sheet order.
                  </p>
                  <div className="flex flex-wrap gap-2 mt-3">
                    <button
                      type="button"
                      onClick={() => downloadLessonsTemplate('csv')}
                      className="hq-btn-primary text-xs"
                    >
                      <Download className="w-3.5 h-3.5" /> Download CSV template
                    </button>
                    <button
                      type="button"
                      onClick={() => downloadLessonsTemplate('xlsx')}
                      className="hq-btn-secondary text-xs"
                    >
                      <Download className="w-3.5 h-3.5" /> Download Excel (.xlsx) template
                    </button>
                  </div>
                </div>
              </div>

              <div className="rounded-xl border border-[#EFE5E3] dark:border-[#2E272B] p-3.5 bg-[#FCF8F7] dark:bg-[#181417] text-xs space-y-1.5">
                <div className="font-semibold text-[#1F1A1C] dark:text-[#F4EDEF]">
                  Exact column order ({sheetKind === 'questions' ? 'QUESTIONS — 28 columns' : 'LESSONS — 14 columns'})
                </div>
                <p className="font-mono text-[11px] text-[#5C5256] dark:text-[#C4B9BD] break-words leading-relaxed">
                  {(sheetKind === 'questions' ? QUESTIONS_SHEET_COLUMNS : LESSONS_SHEET_COLUMNS).join(', ')}
                </p>
              </div>

              {/* Recent Import Jobs */}
              {importJobs.length > 0 && (
                <div className="space-y-2 pt-2">
                  <div className="text-xs font-semibold text-[#6E6468] flex items-center gap-1.5">
                    <History className="w-3.5 h-3.5 text-[#8A1F31]" /> Recent import history ({importJobs.length})
                  </div>
                  <div className="rounded-xl border border-[#EFE5E3] dark:border-[#2E272B] overflow-hidden">
                    <table className="w-full text-xs text-left">
                      <thead className="bg-[#FCF8F7] dark:bg-[#181417] text-[#6E6468]">
                        <tr>
                          <th className="px-3 py-2 font-semibold">File</th>
                          <th className="px-3 py-2 font-semibold">Result</th>
                          <th className="px-3 py-2 font-semibold">Imported by</th>
                          <th className="px-3 py-2 font-semibold">When</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#EFE5E3] dark:divide-[#2E272B]">
                        {importJobs.slice(0, 5).map((job) => (
                          <tr key={job.id}>
                            <td className="px-3 py-2 font-medium">{job.fileName}</td>
                            <td className="px-3 py-2 tabular-nums">{job.summary}</td>
                            <td className="px-3 py-2 text-[#6E6468]">{job.importedByName}</td>
                            <td className="px-3 py-2 text-[#6E6468] tabular-nums">
                              {new Date(job.createdAt).toLocaleString()}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}

              <div className="flex justify-end">
                <button type="button" onClick={() => setStep(2)} className="hq-btn-primary text-xs">
                  Next: Upload or Paste &rarr;
                </button>
              </div>
            </div>
          )}

          {/* STEP 2: Upload CSV/XLSX or Paste from Google Sheets */}
          {step === 2 && (
            <div className="space-y-4">
              {/* Quick 1-click loader for the attached Heinfinity B2 Question Bank */}
              <div className="p-4 rounded-2xl border border-[#8A1F31]/25 bg-[#FFF2EC]/60 dark:bg-[#2A1D21] space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <div className="text-xs font-semibold text-[#8A1F31] dark:text-[#FF9EB0] flex items-center gap-1.5">
                      <Sparkles className="w-3.5 h-3.5" /> Attached B2 Question Bank Ready (Units 1–10 · 70 Sets)
                    </div>
                    <p className="text-xs text-[#5C5256] dark:text-[#D5CBD0] mt-0.5">
                      Load <code>Heinfinity_B2_Question_Bank_ALL_500.csv</code> (500 rows across Units 1–10) or test importing only the <strong>Unit 3</strong> tab from a multi-tab Excel workbook.
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      disabled={loadingB2}
                      onClick={() => void handleLoadAttachedB2Csv({ mode: '500', includeWrongRow: appendErrorRow })}
                      className="hq-btn-primary text-xs"
                    >
                      <Upload className="w-3.5 h-3.5" />
                      {loadingB2 ? 'Loading CSV…' : 'Load B2 Question Bank CSV (500 rows)'}
                    </button>
                    <button
                      type="button"
                      disabled={loadingB2}
                      onClick={() =>
                        void handleLoadAttachedB2Csv({
                          mode: '500',
                          includeWrongRow: false,
                          asExcelSheet: 'Unit 3',
                        })
                      }
                      className="hq-btn-secondary text-xs"
                    >
                      <Layers className="w-3.5 h-3.5" />
                      Load Excel Tab &ldquo;Unit 3&rdquo; Only
                    </button>
                  </div>
                </div>
                <label className="inline-flex items-center gap-2 text-xs text-[#5C5256] dark:text-[#D5CBD0] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={appendErrorRow}
                    onChange={(e) => setAppendErrorRow(e.target.checked)}
                  />
                  Add 1 wrong row on purpose (type &ldquo;multi choice&rdquo;) to test preview error detection &amp; skip
                </label>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div
                  onDragOver={(e) => {
                    e.preventDefault();
                    setIsDragOver(true);
                  }}
                  onDragLeave={() => setIsDragOver(false)}
                  onDrop={(e) => {
                    e.preventDefault();
                    setIsDragOver(false);
                    const f = e.dataTransfer.files?.[0];
                    if (f) void handleFileUpload(f);
                  }}
                  className={`p-5 rounded-2xl border-2 border-dashed transition-colors space-y-3 flex flex-col justify-between ${
                    isDragOver
                      ? 'border-[#8A1F31] bg-[#FFF2EC]/70 dark:bg-[#2A1D21]'
                      : 'border-[#DECFC9] dark:border-[#3A3135] bg-[#FCF8F7] dark:bg-[#181417]'
                  }`}
                >
                  <div className="space-y-1.5">
                    <div className="text-xs font-semibold flex items-center gap-1.5">
                      <Upload className="w-3.5 h-3.5 text-[#8A1F31]" /> Drag &amp; drop or choose .csv, .xlsx, .xls
                    </div>
                    <p className="text-xs text-[#6E6468]">
                      Parsed with <strong>Papa Parse</strong> (UTF-8 with/without BOM, quoted commas &amp; multiline passages) and <strong>SheetJS</strong> (choose any sheet/tab such as &ldquo;Unit 3&rdquo;).
                    </p>
                  </div>
                  <input
                    type="file"
                    accept=".csv,.xlsx,.xls,.tsv,text/csv"
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      if (f) void handleFileUpload(f);
                    }}
                    className="block w-full text-xs file:mr-3 file:py-1.5 file:px-3 file:rounded-lg file:border-0 file:bg-[#8A1F31] file:text-white file:text-xs file:font-semibold file:cursor-pointer cursor-pointer"
                  />
                </div>

                <div className="p-4 rounded-2xl border border-[#EFE5E3] dark:border-[#2E272B] space-y-2">
                  <div className="text-xs font-semibold flex items-center gap-1.5">
                    <ClipboardPaste className="w-3.5 h-3.5 text-[#8A1F31]" /> Paste from Google Sheets
                  </div>
                  <textarea
                    rows={5}
                    value={pasteText}
                    onChange={(e) => setPasteText(e.target.value)}
                    placeholder="Copy cells including the header row in Google Sheets or Excel and paste here…"
                    className="hq-input text-xs font-mono"
                  />
                  <div className="flex justify-end">
                    <button
                      type="button"
                      onClick={handleParsePasted}
                      className="hq-btn-secondary text-xs"
                    >
                      Check pasted rows &rarr;
                    </button>
                  </div>
                </div>
              </div>

              <div className="flex justify-between">
                <button type="button" onClick={() => setStep(1)} className="hq-btn-secondary text-xs">
                  &larr; Back to Templates
                </button>
              </div>
            </div>
          )}

          {/* STEP 3: Preview Table with ✅ / ❌ + Inline Row Fixing + Sheet Selector */}
          {step === 3 && (
            <div className="space-y-3.5">
              {/* Excel Sheet / Tab Selector if an Excel workbook with multiple tabs is loaded */}
              {excelSheetNames.length > 0 && (
                <div className="p-3 rounded-xl bg-[#FFF2EC]/70 dark:bg-[#2A1D21] border border-[#8A1F31]/25 flex flex-wrap items-center justify-between gap-2 text-xs">
                  <div className="flex items-center gap-2 font-semibold text-[#8A1F31] dark:text-[#FF9EB0]">
                    <Layers className="w-4 h-4" />
                    <span>Excel Workbook Sheet / Tab:</span>
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => void handleSwitchExcelSheet('__ALL__')}
                      className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold cursor-pointer ${
                        selectedExcelSheet === '__ALL__'
                          ? 'bg-[#8A1F31] text-white'
                          : 'bg-white dark:bg-[#1F1A1D] border border-[#EFE5E3]'
                      }`}
                    >
                      All sheets ({excelSheetNames.length})
                    </button>
                    {excelSheetNames.map((sName) => (
                      <button
                        key={sName}
                        type="button"
                        onClick={() => void handleSwitchExcelSheet(sName)}
                        className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold cursor-pointer ${
                          selectedExcelSheet === sName
                            ? 'bg-[#8A1F31] text-white'
                            : 'bg-white dark:bg-[#1F1A1D] border border-[#EFE5E3]'
                        }`}
                      >
                        {sName}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {/* Summary Strip — exact format "485 ready · 15 with problems" */}
              <div className="flex flex-wrap items-center justify-between gap-3 p-3 rounded-xl bg-[#FCF8F7] dark:bg-[#181417] border border-[#EFE5E3] dark:border-[#2E272B] text-xs">
                <div className="flex flex-wrap items-center gap-2.5 tabular-nums">
                  <span className="font-semibold text-[#1F1A1C] dark:text-[#F4EDEF]">{fileName}</span>
                  <span>·</span>
                  <span className="px-2.5 py-1 rounded-lg bg-[#EEF7F1] dark:bg-[#193024] text-[#1E633D] dark:text-[#7BE0A8] font-semibold">
                    {stats.readyToImport} ready · {stats.errors} with problems
                  </span>
                  <span className="text-[#6E6468]">({stats.total} total rows)</span>
                  {stats.duplicates > 0 && (
                    <span className="text-[#9A5B13] font-semibold">
                      · {stats.duplicates} duplicates
                    </span>
                  )}
                </div>

                {/* Filter buttons + 1-click test wrong row */}
                <div className="flex flex-wrap items-center gap-1.5">
                  {sheetKind === 'questions' && (
                    <button
                      type="button"
                      onClick={handleAddWrongRowInPreview}
                      className="px-2.5 py-1 rounded-lg text-[11px] font-medium bg-[#FFF6E0] text-[#8F5B14] border border-[#F0D999] cursor-pointer hover:bg-[#FDECC8]"
                      title="Add 1 test wrong row with type 'multi choice' to verify error detection"
                    >
                      + Test wrong row (&ldquo;multi choice&rdquo;)
                    </button>
                  )}
                  {(
                    [
                      { id: 'all', label: `All (${stats.total})` },
                      { id: 'errors', label: `With problems (${stats.errors})` },
                      ...(sheetKind === 'questions'
                        ? [{ id: 'duplicates' as const, label: `Duplicates (${stats.duplicates})` }]
                        : []),
                      { id: 'valid', label: `Ready (${stats.readyToImport})` },
                    ] as Array<{ id: 'all' | 'errors' | 'duplicates' | 'valid'; label: string }>
                  ).map((f) => (
                    <button
                      key={f.id}
                      type="button"
                      onClick={() => setPreviewFilter(f.id)}
                      className={`px-2.5 py-1 rounded-lg text-[11px] font-medium cursor-pointer ${
                        previewFilter === f.id
                          ? 'bg-[#8A1F31] text-white'
                          : 'bg-white dark:bg-[#1F1A1D] text-[#6E6468] border border-[#EFE5E3] dark:border-[#2E272B]'
                      }`}
                    >
                      {f.label}
                    </button>
                  ))}
                </div>
              </div>

              {/* Duplicate Resolution Global Control */}
              {sheetKind === 'questions' && stats.duplicates > 0 && (
                <div className="p-3 rounded-xl bg-[#FFF6E0] dark:bg-[#2A2315] border border-[#F0D999] flex flex-wrap items-center justify-between gap-2 text-xs">
                  <span className="text-[#8F5B14] dark:text-[#FFD23F] flex items-center gap-1.5 font-medium">
                    <AlertTriangle className="w-4 h-4 shrink-0" />
                    {stats.duplicates} row{stats.duplicates === 1 ? '' : 's'} match an existing question_id or identical text.
                  </span>
                  <div className="flex items-center gap-1.5">
                    <span className="text-[11px] text-[#6E6468]">Duplicates:</span>
                    {(
                      [
                        { id: 'update', label: 'Update' },
                        { id: 'keep_both', label: 'Keep both' },
                        { id: 'skip', label: 'Skip' },
                      ] as const
                    ).map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => applyGlobalDupAction(opt.id)}
                        className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold cursor-pointer ${
                          globalDupAction === opt.id
                            ? 'bg-[#8A1F31] text-white'
                            : 'bg-white dark:bg-[#1F1A1D] border border-[#EFE5E3]'
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {/* Preview Table */}
              <div className="rounded-xl border border-[#EFE5E3] dark:border-[#2E272B] overflow-x-auto max-h-[45vh] overflow-y-auto">
                {sheetKind === 'questions' ? (
                  <table className="w-full text-xs text-left">
                    <thead className="bg-[#FCF8F7] dark:bg-[#181417] text-[#6E6468] sticky top-0 z-10">
                      <tr>
                        <th className="px-2.5 py-2 font-semibold w-14">Use</th>
                        <th className="px-2.5 py-2 font-semibold w-12">Row</th>
                        <th className="px-2.5 py-2 font-semibold w-20">Status</th>
                        <th className="px-2.5 py-2 font-semibold">Set / Unit / Type</th>
                        <th className="px-2.5 py-2 font-semibold">Question &amp; Validation</th>
                        <th className="px-2.5 py-2 font-semibold w-40">Fix / Skip</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#EFE5E3] dark:divide-[#2E272B]">
                      {displayedQuestionRows.map((row) => {
                        const isEditing = editingRowNumber === row.rowNumber;
                        const included = row.isValid && !row.skip;
                        return (
                          <React.Fragment key={row.rowNumber}>
                            <tr
                              className={
                                !row.isValid
                                  ? 'bg-[#FDECEC]/60 dark:bg-[#3A1A1D]/30'
                                  : row.skip
                                    ? 'opacity-55'
                                    : ''
                              }
                            >
                              <td className="px-2.5 py-2 align-top">
                                <input
                                  type="checkbox"
                                  checked={included}
                                  disabled={!row.isValid}
                                  onChange={(e) =>
                                    setQuestionRows((prev) =>
                                      prev.map((x) =>
                                        x.rowNumber === row.rowNumber
                                          ? { ...x, skip: !e.target.checked }
                                          : x
                                      )
                                    )
                                  }
                                  title={
                                    row.isValid
                                      ? 'Tick to import this row, untick to skip'
                                      : 'Fix error or leave unticked to skip'
                                  }
                                />
                              </td>
                              <td className="px-2.5 py-2 tabular-nums text-[#6E6468] align-top">
                                {row.rowNumber}
                              </td>
                              <td className="px-2.5 py-2 align-top">
                                {row.isValid ? (
                                  <span className="inline-flex items-center gap-1 text-[#1E633D] dark:text-[#7BE0A8] font-semibold">
                                    ✅ Ready
                                  </span>
                                ) : (
                                  <span className="inline-flex items-center gap-1 text-[#C4342D] font-semibold">
                                    ❌ Error
                                  </span>
                                )}
                              </td>
                              <td className="px-2.5 py-2 align-top">
                                <div className="font-medium text-[#1F1A1C] dark:text-[#F4EDEF]">
                                  {row.raw.set_title || `${row.raw.level || fallbackLevel} U${row.raw.unit || 1}`}
                                </div>
                                <div className="text-[11px] text-[#6E6468]">
                                  {row.raw.level || fallbackLevel} · U{row.raw.unit || fallbackUnit} · {row.raw.skill || 'Grammar'} ·{' '}
                                  <code>{row.raw.type}</code>
                                </div>
                              </td>
                              <td className="px-2.5 py-2 align-top space-y-1">
                                <div className="text-[#1F1A1C] dark:text-[#F4EDEF] line-clamp-2">
                                  {row.raw.question || row.raw.passage_or_transcript.slice(0, 100)}
                                </div>
                                {row.errors.map((err, i) => (
                                  <div key={i} className="text-[11px] text-[#C4342D] font-medium">
                                    ❌ {err}
                                  </div>
                                ))}
                                {row.warnings.map((w, i) => (
                                  <div key={i} className="text-[11px] text-[#9A5B13]">
                                    {w}
                                  </div>
                                ))}
                                {row.isDuplicate && (
                                  <div className="text-[11px] text-[#9A5B13] font-medium">
                                    Duplicate: {row.duplicateReason}
                                  </div>
                                )}
                              </td>
                              <td className="px-2.5 py-2 align-top space-y-1.5">
                                <div className="flex items-center gap-1.5">
                                  <button
                                    type="button"
                                    onClick={() =>
                                      setEditingRowNumber(isEditing ? null : row.rowNumber)
                                    }
                                    className="px-2 py-1 rounded-lg border border-[#EFE5E3] dark:border-[#2E272B] bg-white dark:bg-[#1F1A1D] text-[11px] font-medium inline-flex items-center gap-1 cursor-pointer hover:border-[#8A1F31]"
                                  >
                                    <Edit3 className="w-3 h-3" /> {isEditing ? 'Done' : 'Fix cell'}
                                  </button>
                                  <label className="inline-flex items-center gap-1 text-[11px] text-[#6E6468] cursor-pointer">
                                    <input
                                      type="checkbox"
                                      checked={row.skip}
                                      onChange={(e) =>
                                        setQuestionRows((prev) =>
                                          prev.map((x) =>
                                            x.rowNumber === row.rowNumber
                                              ? { ...x, skip: e.target.checked }
                                              : x
                                          )
                                        )
                                      }
                                    />
                                    Skip
                                  </label>
                                </div>
                                {row.isDuplicate && (
                                  <select
                                    value={row.duplicateAction}
                                    onChange={(e) =>
                                      setQuestionRows((prev) =>
                                        prev.map((x) =>
                                          x.rowNumber === row.rowNumber
                                            ? {
                                                ...x,
                                                duplicateAction: e.target.value as DuplicateResolution,
                                              }
                                            : x
                                        )
                                      )
                                    }
                                    className="hq-input text-[11px] py-1"
                                  >
                                    <option value="update">Duplicate: Update</option>
                                    <option value="keep_both">Duplicate: Keep both</option>
                                    <option value="skip">Duplicate: Skip</option>
                                  </select>
                                )}
                              </td>
                            </tr>
                            {isEditing && (
                              <tr className="bg-[#FCF8F7] dark:bg-[#181417]">
                                <td colSpan={6} className="p-3 space-y-2">
                                  <div className="grid grid-cols-1 sm:grid-cols-5 gap-2">
                                    <div>
                                      <label className="text-[10px] text-[#6E6468] block">type</label>
                                      <select
                                        value={row.raw.type}
                                        onChange={(e) =>
                                          updateQuestionRowCell(row.rowNumber, 'type', e.target.value)
                                        }
                                        className="hq-input text-xs"
                                      >
                                        {!(VALID_CSV_QUESTION_TYPES as readonly string[]).includes(
                                          row.raw.type
                                        ) && <option value={row.raw.type}>{row.raw.type} (invalid)</option>}
                                        {VALID_CSV_QUESTION_TYPES.map((t) => (
                                          <option key={t} value={t}>
                                            {t}
                                          </option>
                                        ))}
                                      </select>
                                    </div>
                                    <div>
                                      <label className="text-[10px] text-[#6E6468] block">correct</label>
                                      <input
                                        type="text"
                                        value={row.raw.correct}
                                        onChange={(e) =>
                                          updateQuestionRowCell(row.rowNumber, 'correct', e.target.value)
                                        }
                                        className="hq-input text-xs"
                                      />
                                    </div>
                                    <div>
                                      <label className="text-[10px] text-[#6E6468] block">accepted_answers</label>
                                      <input
                                        type="text"
                                        value={row.raw.accepted_answers}
                                        onChange={(e) =>
                                          updateQuestionRowCell(
                                            row.rowNumber,
                                            'accepted_answers',
                                            e.target.value
                                          )
                                        }
                                        className="hq-input text-xs"
                                      />
                                    </div>
                                    <div>
                                      <label className="text-[10px] text-[#6E6468] block">group_id</label>
                                      <input
                                        type="text"
                                        value={row.raw.group_id}
                                        onChange={(e) =>
                                          updateQuestionRowCell(row.rowNumber, 'group_id', e.target.value)
                                        }
                                        className="hq-input text-xs"
                                      />
                                    </div>
                                    <div>
                                      <label className="text-[10px] text-[#6E6468] block">set_title</label>
                                      <input
                                        type="text"
                                        value={row.raw.set_title}
                                        onChange={(e) =>
                                          updateQuestionRowCell(row.rowNumber, 'set_title', e.target.value)
                                        }
                                        className="hq-input text-xs"
                                      />
                                    </div>
                                  </div>
                                  <div>
                                    <label className="text-[10px] text-[#6E6468] block">question</label>
                                    <input
                                      type="text"
                                      value={row.raw.question}
                                      onChange={(e) =>
                                        updateQuestionRowCell(row.rowNumber, 'question', e.target.value)
                                      }
                                      className="hq-input text-xs"
                                    />
                                  </div>
                                  <div className="grid grid-cols-2 sm:grid-cols-6 gap-2">
                                    {(['option_A', 'option_B', 'option_C', 'option_D', 'option_E', 'option_F'] as const).map(
                                      (optKey) => (
                                        <div key={optKey}>
                                          <label className="text-[10px] text-[#6E6468] block">
                                            {optKey}
                                          </label>
                                          <input
                                            type="text"
                                            value={row.raw[optKey]}
                                            onChange={(e) =>
                                              updateQuestionRowCell(row.rowNumber, optKey, e.target.value)
                                            }
                                            className="hq-input text-xs"
                                          />
                                        </div>
                                      )
                                    )}
                                  </div>
                                </td>
                              </tr>
                            )}
                          </React.Fragment>
                        );
                      })}
                    </tbody>
                  </table>
                ) : (
                  <table className="w-full text-xs text-left">
                    <thead className="bg-[#FCF8F7] dark:bg-[#181417] text-[#6E6468] sticky top-0 z-10">
                      <tr>
                        <th className="px-2.5 py-2 font-semibold w-12">Row</th>
                        <th className="px-2.5 py-2 font-semibold w-20">Status</th>
                        <th className="px-2.5 py-2 font-semibold">Lesson</th>
                        <th className="px-2.5 py-2 font-semibold">Block &amp; Content</th>
                        <th className="px-2.5 py-2 font-semibold w-36">Action</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#EFE5E3] dark:divide-[#2E272B]">
                      {filteredLessonRows.map((row) => {
                        const isEditing = editingRowNumber === row.rowNumber;
                        return (
                          <React.Fragment key={row.rowNumber}>
                            <tr className={!row.isValid ? 'bg-[#FDECEC]/60' : ''}>
                              <td className="px-2.5 py-2 tabular-nums text-[#6E6468]">{row.rowNumber}</td>
                              <td className="px-2.5 py-2">
                                {row.isValid ? (
                                  <span className="inline-flex items-center gap-1 text-[#1E633D] font-semibold">
                                    ✅ Ready
                                  </span>
                                ) : (
                                  <span className="inline-flex items-center gap-1 text-[#C4342D] font-semibold">
                                    ❌ Error
                                  </span>
                                )}
                              </td>
                              <td className="px-2.5 py-2">
                                <div className="font-medium">
                                  L{row.raw.lesson_no}: {row.raw.lesson_title}
                                </div>
                                <div className="text-[11px] text-[#6E6468]">
                                  {row.raw.level || fallbackLevel} · U{row.raw.unit || 1}
                                </div>
                              </td>
                              <td className="px-2.5 py-2 space-y-1">
                                <div>
                                  <code className="font-semibold text-[#8A1F31]">{row.raw.block_type}</code>{' '}
                                  {row.raw.block_title && `— ${row.raw.block_title}`}
                                </div>
                                {row.errors.map((err, i) => (
                                  <div key={i} className="text-[11px] text-[#C4342D] font-medium">
                                    ❌ {err}
                                  </div>
                                ))}
                              </td>
                              <td className="px-2.5 py-2">
                                <div className="flex items-center gap-1.5">
                                  <button
                                    type="button"
                                    onClick={() =>
                                      setEditingRowNumber(isEditing ? null : row.rowNumber)
                                    }
                                    className="px-2 py-1 rounded-lg border border-[#EFE5E3] text-[11px] cursor-pointer"
                                  >
                                    {isEditing ? 'Done' : 'Fix cell'}
                                  </button>
                                  <label className="inline-flex items-center gap-1 text-[11px] cursor-pointer">
                                    <input
                                      type="checkbox"
                                      checked={row.skip}
                                      onChange={(e) =>
                                        setLessonRows((prev) =>
                                          prev.map((x) =>
                                            x.rowNumber === row.rowNumber
                                              ? { ...x, skip: e.target.checked }
                                              : x
                                          )
                                        )
                                      }
                                    />
                                    Skip
                                  </label>
                                </div>
                              </td>
                            </tr>
                            {isEditing && (
                              <tr className="bg-[#FCF8F7] dark:bg-[#181417]">
                                <td colSpan={5} className="p-3 grid grid-cols-1 sm:grid-cols-3 gap-2">
                                  <div>
                                    <label className="text-[10px] text-[#6E6468] block">block_type</label>
                                    <select
                                      value={row.raw.block_type}
                                      onChange={(e) =>
                                        updateLessonRowCell(row.rowNumber, 'block_type', e.target.value)
                                      }
                                      className="hq-input text-xs"
                                    >
                                      {VALID_LESSON_BLOCK_TYPES.map((bt) => (
                                        <option key={bt} value={bt}>
                                          {bt}
                                        </option>
                                      ))}
                                    </select>
                                  </div>
                                  <div>
                                    <label className="text-[10px] text-[#6E6468] block">lesson_title</label>
                                    <input
                                      type="text"
                                      value={row.raw.lesson_title}
                                      onChange={(e) =>
                                        updateLessonRowCell(row.rowNumber, 'lesson_title', e.target.value)
                                      }
                                      className="hq-input text-xs"
                                    />
                                  </div>
                                  <div>
                                    <label className="text-[10px] text-[#6E6468] block">content_or_link</label>
                                    <input
                                      type="text"
                                      value={row.raw.content_or_link}
                                      onChange={(e) =>
                                        updateLessonRowCell(
                                          row.rowNumber,
                                          'content_or_link',
                                          e.target.value
                                        )
                                      }
                                      className="hq-input text-xs"
                                    />
                                  </div>
                                </td>
                              </tr>
                            )}
                          </React.Fragment>
                        );
                      })}
                    </tbody>
                  </table>
                )}
              </div>
              {sheetKind === 'questions' && filteredQuestionRows.length > 150 && (
                <div className="flex items-center justify-between text-[11px] text-[#6E6468]">
                  <span>
                    {showAllPreviewRows
                      ? `Showing all ${filteredQuestionRows.length} rows in preview.`
                      : `Showing first 150 of ${filteredQuestionRows.length} rows in preview (all ${stats.readyToImport} ready rows will be imported).`}
                  </span>
                  <button
                    type="button"
                    onClick={() => setShowAllPreviewRows((v) => !v)}
                    className="font-semibold text-[#8A1F31] underline cursor-pointer"
                  >
                    {showAllPreviewRows
                      ? 'Show compact 150 rows'
                      : `Show all ${filteredQuestionRows.length} rows`}
                  </button>
                </div>
              )}

              <div className="flex justify-between">
                <button type="button" onClick={() => setStep(2)} className="hq-btn-secondary text-xs">
                  &larr; Upload another file
                </button>
                <button
                  type="button"
                  disabled={stats.readyToImport === 0}
                  onClick={() => setStep(4)}
                  className="hq-btn-primary text-xs disabled:opacity-45"
                >
                  Next: Destination ({stats.readyToImport} ready · {stats.errors} with problems) &rarr;
                </button>
              </div>
            </div>
          )}

          {/* STEP 4: Choose Destination & Import with Batch Progress Bar */}
          {step === 4 && (
            <div className="space-y-4">
              {importSummary ? (
                <div className="p-6 rounded-2xl bg-[#EEF7F1] dark:bg-[#193024] border border-[#2E8B57]/30 text-center space-y-3">
                  <CheckCircle2 className="w-10 h-10 text-[#2E8B57] mx-auto" />
                  <h4 className="text-lg font-semibold text-[#1E633D] dark:text-[#86E0AF]">
                    {importSummary.message}
                  </h4>
                  <p className="text-xs text-[#6E6468] dark:text-[#A99EA2]">
                    Level <strong>{fallbackLevel === 'B2' ? 'B2 — B2 Upper-Intermediate' : fallbackLevel}</strong> &gt; Course <strong>{selectedCourseTitle}</strong> &gt; Units 1–10 and quizzes are now live in your Course Tree and Question Bank.
                  </p>
                  <div className="pt-2 flex justify-center gap-2">
                    <button type="button" onClick={onClose} className="hq-btn-primary text-xs">
                      Done — view in Course Tree
                    </button>
                  </div>
                </div>
              ) : (
                <>
                  {sheetKind === 'questions' && (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <button
                        type="button"
                        onClick={() => setDestinationMode('bank_and_quizzes')}
                        className={`p-4 rounded-2xl border text-left cursor-pointer ${
                          destinationMode === 'bank_and_quizzes'
                            ? 'border-[#8A1F31] bg-[#FFF2EC]/60 dark:bg-[#2A1D21]'
                            : 'border-[#EFE5E3] dark:border-[#2E272B]'
                        }`}
                      >
                        <div className="text-sm font-semibold">
                          Also create one quiz per set_title
                        </div>
                        <p className="text-xs text-[#6E6468] mt-1">
                          Adds all <strong>{stats.readyToImport}</strong> questions to the Question Bank and creates{' '}
                          <strong>{stats.uniqueSets}</strong> quizzes grouped by <code>set_title</code> across Units 1–10.
                        </p>
                      </button>

                      <button
                        type="button"
                        onClick={() => setDestinationMode('bank_only')}
                        className={`p-4 rounded-2xl border text-left cursor-pointer ${
                          destinationMode === 'bank_only'
                            ? 'border-[#8A1F31] bg-[#FFF2EC]/60 dark:bg-[#2A1D21]'
                            : 'border-[#EFE5E3] dark:border-[#2E272B]'
                        }`}
                      >
                        <div className="text-sm font-semibold">Add to question bank only</div>
                        <p className="text-xs text-[#6E6468] mt-1">
                          Saves all <strong>{stats.readyToImport}</strong> questions into your Question Bank without creating quizzes yet.
                        </p>
                      </button>
                    </div>
                  )}

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <div>
                      <label className="text-xs font-medium block mb-1">
                        Level (default from CSV)
                      </label>
                      <select
                        value={fallbackLevel}
                        onChange={(e) => {
                          setFallbackLevel(e.target.value);
                          if (e.target.value === 'B2') {
                            setSelectedCourseTitle('Empower B2 General English');
                          }
                        }}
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
                      <label className="text-xs font-medium block mb-1">
                        Course
                      </label>
                      <input
                        type="text"
                        value={selectedCourseTitle}
                        onChange={(e) => setSelectedCourseTitle(e.target.value)}
                        className="hq-input text-xs"
                      />
                    </div>
                    <div>
                      <label className="text-xs font-medium block mb-1">
                        Duplicates handling
                      </label>
                      <select
                        value={globalDupAction}
                        onChange={(e) => applyGlobalDupAction(e.target.value as DuplicateResolution)}
                        className="hq-input text-xs"
                      >
                        <option value="update">Update existing</option>
                        <option value="keep_both">Keep both</option>
                        <option value="skip">Skip duplicates</option>
                      </select>
                    </div>
                  </div>

                  <div>
                    <label className="text-xs font-medium block mb-1">
                      Which classes (leave unticked for all classes in {fallbackLevel})
                    </label>
                    <div className="max-h-32 overflow-y-auto p-2.5 rounded-xl border border-[#EFE5E3] dark:border-[#2E272B] grid grid-cols-1 sm:grid-cols-2 gap-1.5 text-xs">
                      {classes.map((cls) => {
                        const checked = assignedClassIds.includes(cls.id);
                        return (
                          <label key={cls.id} className="flex items-center gap-2 cursor-pointer">
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={() =>
                                setAssignedClassIds((prev) =>
                                  checked ? prev.filter((x) => x !== cls.id) : [...prev, cls.id]
                                )
                              }
                            />
                            <span className="truncate">
                              {cls.name} ({cls.levelId})
                            </span>
                          </label>
                        );
                      })}
                    </div>
                  </div>

                  {importing && (
                    <div className="p-3.5 rounded-xl bg-[#FFF2EC]/80 dark:bg-[#2A1D21] border border-[#8A1F31]/30 space-y-2">
                      <div className="flex items-center justify-between text-xs font-semibold text-[#8A1F31] dark:text-[#FF9EB0]">
                        <span>{importProgressLabel || 'Writing batches to Firestore…'}</span>
                        <span className="tabular-nums">{importProgressPct}%</span>
                      </div>
                      <div className="w-full h-2.5 rounded-full bg-[#EFE5E3] dark:bg-[#3A3135] overflow-hidden">
                        <div
                          className="h-full bg-[#8A1F31] transition-all duration-200"
                          style={{ width: `${Math.max(5, Math.min(100, importProgressPct))}%` }}
                        />
                      </div>
                    </div>
                  )}

                  <div className="flex items-center justify-between pt-2">
                    <button
                      type="button"
                      disabled={importing}
                      onClick={() => setStep(3)}
                      className="hq-btn-secondary text-xs"
                    >
                      &larr; Back to Preview
                    </button>
                    <button
                      type="button"
                      disabled={importing || stats.readyToImport === 0}
                      onClick={() => void handleConfirmImport()}
                      className="hq-btn-primary text-xs disabled:opacity-50"
                    >
                      <Upload className="w-3.5 h-3.5" />
                      {importing
                        ? `Importing (${importProgressPct}%)…`
                        : sheetKind === 'questions'
                          ? `Import (${stats.readyToImport} questions)`
                          : `Import (${stats.uniqueSets} lessons)`}
                    </button>
                  </div>
                </>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

// ==========================================
// 2. Content Studio Export Modal (CSV / XLSX One Tab Per Unit / Answer-Key PDF / Results Gradebook)
// ==========================================

interface ExportModalProps {
  open: boolean;
  onClose: () => void;
  levels: Level[];
  courses: Course[];
  classes: ClassCohort[];
  questionBank: QuestionBankItem[];
  quizzes: Quiz[];
  lessons: ContentLessonDoc[];
  assessments: StudioAssessment[];
  selectedLesson: ContentLessonDoc | null;
  selectedAssessment: StudioAssessment | null;
  grades?: Grade[];
  quizAttempts?: QuizAttempt[];
  onExportJson: () => void;
  onNotify: (msg: string) => void;
}

export const ContentExportModal: React.FC<ExportModalProps> = ({
  open,
  onClose,
  levels,
  courses,
  classes,
  questionBank,
  quizzes,
  lessons,
  assessments,
  selectedLesson,
  selectedAssessment,
  grades = [],
  quizAttempts = [],
  onExportJson,
  onNotify,
}) => {
  const [whatToExport, setWhatToExport] = useState<
    'selected_item' | 'unit' | 'level' | 'all_bank' | 'lessons' | 'results_gradebook'
  >(selectedAssessment ? 'selected_item' : 'unit');
  const [exportFormat, setExportFormat] = useState<'csv' | 'xlsx' | 'pdf'>('csv');
  const [qLevel, setQLevel] = useState(
    levels.some((l) => l.id === 'B2') ? 'B2' : levels[0]?.id || 'B2'
  );
  const [qUnit, setQUnit] = useState(1);
  const [includeAnswerKeyPdf, setIncludeAnswerKeyPdf] = useState(true);

  if (!open) return null;

  const getScopedQuestions = () => {
    if (whatToExport === 'selected_item') {
      if (selectedAssessment) {
        return selectedAssessment.sections.flatMap((s) => s.questions || []);
      }
      return questionBank.filter((q) => q.levelId === qLevel && q.unitNumber === qUnit);
    }
    if (whatToExport === 'level') return questionBank.filter((q) => q.levelId === qLevel);
    if (whatToExport === 'unit')
      return questionBank.filter((q) => q.levelId === qLevel && q.unitNumber === qUnit);
    return questionBank;
  };

  const getScopedLessons = () => {
    if (whatToExport === 'selected_item' && selectedLesson) return [selectedLesson];
    if (whatToExport === 'level') return lessons.filter((l) => l.levelId === qLevel);
    if (whatToExport === 'unit')
      return lessons.filter((l) => l.levelId === qLevel && l.unitNumber === qUnit);
    return lessons;
  };

  const scopedQuestions = getScopedQuestions();
  const scopedLessons = getScopedLessons();
  const totalResultsCount = grades.length + quizAttempts.length;

  const handleDownload = (overrideFmt?: 'csv' | 'xlsx' | 'pdf') => {
    const fmt = overrideFmt || exportFormat;

    if (whatToExport === 'results_gradebook') {
      const sheetFmt = fmt === 'pdf' ? 'csv' : fmt;
      exportResultsGradebookToSheet({ grades, quizAttempts }, sheetFmt, 'Heinfinity_Results_Gradebook');
      onNotify(`Exported Results & Gradebook (${totalResultsCount} records) as ${sheetFmt.toUpperCase()}.`);
      onClose();
      return;
    }

    if (whatToExport === 'lessons' || (whatToExport === 'selected_item' && selectedLesson && !selectedAssessment)) {
      if (scopedLessons.length === 0) {
        onNotify('No lessons match that selection.');
        return;
      }
      const sheetFmt = fmt === 'pdf' ? 'csv' : fmt;
      const baseName =
        whatToExport === 'selected_item' && selectedLesson
          ? `heinfinity-lesson-${selectedLesson.levelId}-u${selectedLesson.unitNumber}`
          : `heinfinity-${qLevel}-lessons`;
      exportLessonsToSheet(scopedLessons, courses, classes, sheetFmt, baseName);
      onNotify(`Exported ${scopedLessons.length} lesson(s) to ${baseName}.${sheetFmt}`);
      onClose();
      return;
    }

    if (scopedQuestions.length === 0) {
      onNotify('No questions match that selection.');
      return;
    }

    const baseName =
      whatToExport === 'selected_item' && selectedAssessment
        ? `heinfinity-assessment-${selectedAssessment.id}`
        : whatToExport === 'unit'
          ? `heinfinity-${qLevel}-unit${qUnit}-questions`
          : whatToExport === 'level'
            ? `heinfinity-${qLevel}-questions`
            : 'heinfinity-question-bank';

    if (fmt === 'pdf') {
      printQuestionsAnswerKeyPdf(
        baseName.replace(/-/g, ' ').toUpperCase(),
        scopedQuestions,
        includeAnswerKeyPdf
      );
      onNotify(
        includeAnswerKeyPdf
          ? 'Opened printable Teacher Answer-Key PDF.'
          : 'Opened printable Student Worksheet PDF.'
      );
    } else {
      exportQuestionsToSheet(scopedQuestions, fmt, baseName);
      onNotify(
        fmt === 'xlsx'
          ? `Exported ${scopedQuestions.length} questions to ${baseName}.xlsx (one tab per unit).`
          : `Exported ${scopedQuestions.length} questions to ${baseName}.csv (28 template columns).`
      );
    }
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/45 flex items-center justify-center p-4">
      <div className="w-full max-w-xl rounded-2xl bg-white dark:bg-[#1F1A1D] border border-[#EFE5E3] dark:border-[#2E272B] shadow-2xl overflow-hidden">
        <div className="px-5 py-3.5 border-b border-[#EFE5E3] dark:border-[#2E272B] flex items-center justify-between bg-[#FCF8F7] dark:bg-[#181417]">
          <h3 className="text-base font-semibold flex items-center gap-2">
            <Download className="w-4 h-4 text-[#8A1F31]" /> Export Questions, Lessons, Answer Keys &amp; Results
          </h3>
          <button
            type="button"
            onClick={onClose}
            className="p-1 rounded-lg hover:bg-[#EFE5E3]/70 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-4 text-xs">
          {/* What to export */}
          <div>
            <label className="font-semibold block mb-1.5">1. What to export</label>
            <select
              value={whatToExport}
              onChange={(e) => setWhatToExport(e.target.value as typeof whatToExport)}
              className="hq-input text-xs"
            >
              <option value="selected_item">
                Selected item ({selectedAssessment?.title || selectedLesson?.title || `${qLevel} Unit ${qUnit}`})
              </option>
              <option value="unit">A unit (e.g. {qLevel} Unit {qUnit})</option>
              <option value="level">A level (e.g. {qLevel} — all units)</option>
              <option value="all_bank">The whole question bank ({questionBank.length} questions)</option>
              <option value="lessons">Lessons ({lessons.length} lessons — 14-column sheet)</option>
              <option value="results_gradebook">
                Results / Gradebook ({totalResultsCount} records — CSV / Excel)
              </option>
            </select>
          </div>

          {(whatToExport === 'unit' || whatToExport === 'level') && (
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="font-medium block mb-1">Level</label>
                <select
                  value={qLevel}
                  onChange={(e) => setQLevel(e.target.value)}
                  className="hq-input text-xs"
                >
                  {levels.some((l) => l.id === 'B2') ? null : (
                    <option value="B2">B2 — B2 Upper-Intermediate</option>
                  )}
                  {levels.map((l) => (
                    <option key={l.id} value={l.id}>
                      {l.id} — {l.name}
                    </option>
                  ))}
                </select>
              </div>
              {whatToExport === 'unit' && (
                <div>
                  <label className="font-medium block mb-1">Unit</label>
                  <select
                    value={qUnit}
                    onChange={(e) => setQUnit(Math.max(1, Number(e.target.value) || 1))}
                    className="hq-input text-xs"
                  >
                    {Array.from({ length: 12 }, (_, i) => i + 1).map((u) => (
                      <option key={u} value={u}>
                        Unit {u}
                      </option>
                    ))}
                  </select>
                </div>
              )}
            </div>
          )}

          {/* Format selector */}
          <div>
            <label className="font-semibold block mb-1.5">2. Format</label>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
              <button
                type="button"
                onClick={() => setExportFormat('csv')}
                className={`p-3 rounded-xl border text-left cursor-pointer ${
                  exportFormat === 'csv'
                    ? 'border-[#8A1F31] bg-[#FFF2EC]/60 dark:bg-[#2A1D21]'
                    : 'border-[#EFE5E3] dark:border-[#2E272B]'
                }`}
              >
                <div className="font-semibold">CSV (.csv)</div>
                <div className="text-[11px] text-[#6E6468] mt-0.5">
                  Same 28 columns as import template for Google Sheets
                </div>
              </button>
              <button
                type="button"
                onClick={() => setExportFormat('xlsx')}
                className={`p-3 rounded-xl border text-left cursor-pointer ${
                  exportFormat === 'xlsx'
                    ? 'border-[#8A1F31] bg-[#FFF2EC]/60 dark:bg-[#2A1D21]'
                    : 'border-[#EFE5E3] dark:border-[#2E272B]'
                }`}
              >
                <div className="font-semibold">Excel (.xlsx)</div>
                <div className="text-[11px] text-[#6E6468] mt-0.5">
                  One tab per unit (Unit 1, Unit 2…) + template columns
                </div>
              </button>
              <button
                type="button"
                onClick={() => setExportFormat('pdf')}
                disabled={whatToExport === 'results_gradebook' || whatToExport === 'lessons'}
                className={`p-3 rounded-xl border text-left cursor-pointer disabled:opacity-40 ${
                  exportFormat === 'pdf'
                    ? 'border-[#8A1F31] bg-[#FFF2EC]/60 dark:bg-[#2A1D21]'
                    : 'border-[#EFE5E3] dark:border-[#2E272B]'
                }`}
              >
                <div className="font-semibold">Answer-Key PDF</div>
                <div className="text-[11px] text-[#6E6468] mt-0.5">
                  Printable A4 worksheet &amp; private teacher key
                </div>
              </button>
            </div>
          </div>

          {exportFormat === 'pdf' && (
            <label className="flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={includeAnswerKeyPdf}
                onChange={(e) => setIncludeAnswerKeyPdf(e.target.checked)}
              />
              Include Teacher Answer Key &amp; Explanations on printable PDF
            </label>
          )}

          <div className="p-3 rounded-xl bg-[#FCF8F7] dark:bg-[#181417] border border-[#EFE5E3] dark:border-[#2E272B] flex items-center justify-between">
            <span className="text-[#6E6468]">
              {whatToExport === 'results_gradebook'
                ? 'Results & gradebook records ready to export:'
                : whatToExport === 'lessons'
                  ? 'Lessons ready to export:'
                  : 'Questions ready to export (28-column template format):'}
            </span>
            <strong className="text-[#8A1F31] tabular-nums">
              {whatToExport === 'results_gradebook'
                ? totalResultsCount
                : whatToExport === 'lessons'
                  ? scopedLessons.length
                  : scopedQuestions.length}
            </strong>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
            <button
              type="button"
              onClick={() => {
                onExportJson();
                onClose();
              }}
              className="hq-btn-secondary text-xs"
            >
              <FileText className="w-3.5 h-3.5" /> Full JSON Backup
            </button>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => handleDownload('csv')}
                className="hq-btn-secondary text-xs"
              >
                <Download className="w-3.5 h-3.5" /> Download CSV
              </button>
              <button
                type="button"
                onClick={() => handleDownload('xlsx')}
                className="hq-btn-secondary text-xs"
              >
                <FileSpreadsheet className="w-3.5 h-3.5" /> Download Excel (.xlsx)
              </button>
              <button
                type="button"
                onClick={() => handleDownload()}
                className="hq-btn-primary text-xs"
              >
                <Download className="w-3.5 h-3.5" /> Download ({exportFormat.toUpperCase()})
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};

// ==========================================
// 3. Studio Help Slide-Over Panel (How-tos + Keyboard Shortcuts + CSV Rules)
// ==========================================

export const ContentStudioHelpDrawer: React.FC<{ open: boolean; onClose: () => void }> = ({
  open,
  onClose,
}) => {
  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 bg-black/40 flex justify-end">
      <div className="w-full max-w-lg h-full bg-white dark:bg-[#1F1A1D] border-l border-[#EFE5E3] dark:border-[#2E272B] shadow-2xl flex flex-col">
        <div className="px-5 py-4 border-b border-[#EFE5E3] dark:border-[#2E272B] flex items-center justify-between bg-[#FCF8F7] dark:bg-[#181417]">
          <div className="flex items-center gap-2">
            <HelpCircle className="w-4 h-4 text-[#8A1F31]" />
            <h3 className="text-sm font-semibold">Content Studio Help &amp; CSV Rules</h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg hover:bg-[#EFE5E3]/70 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-5 space-y-5 text-xs leading-relaxed text-[#4E464A] dark:text-[#D5CBD0]">
          {/* Keyboard shortcuts */}
          <section className="space-y-2">
            <h4 className="font-semibold text-[#1F1A1C] dark:text-[#F4EDEF] flex items-center gap-1.5">
              <Keyboard className="w-3.5 h-3.5 text-[#8A1F31]" /> Desktop Keyboard Shortcuts
            </h4>
            <div className="grid grid-cols-2 gap-2">
              <div className="p-2.5 rounded-xl bg-[#FCF8F7] dark:bg-[#181417] border border-[#EFE5E3] dark:border-[#2E272B]">
                <code className="font-semibold text-[#8A1F31]">Ctrl + S</code>
                <div className="text-[11px] text-[#6E6468]">Save now + version snapshot</div>
              </div>
              <div className="p-2.5 rounded-xl bg-[#FCF8F7] dark:bg-[#181417] border border-[#EFE5E3] dark:border-[#2E272B]">
                <code className="font-semibold text-[#8A1F31]">Ctrl + Z</code>
                <div className="text-[11px] text-[#6E6468]">Undo last edit</div>
              </div>
              <div className="p-2.5 rounded-xl bg-[#FCF8F7] dark:bg-[#181417] border border-[#EFE5E3] dark:border-[#2E272B]">
                <code className="font-semibold text-[#8A1F31]">Ctrl + D</code>
                <div className="text-[11px] text-[#6E6468]">Duplicate selected block</div>
              </div>
              <div className="p-2.5 rounded-xl bg-[#FCF8F7] dark:bg-[#181417] border border-[#EFE5E3] dark:border-[#2E272B]">
                <code className="font-semibold text-[#8A1F31]">/</code>
                <div className="text-[11px] text-[#6E6468]">Type block name to add quickly</div>
              </div>
            </div>
          </section>

          {/* Publishing & Roles */}
          <section className="space-y-1.5">
            <h4 className="font-semibold text-[#1F1A1C] dark:text-[#F4EDEF] flex items-center gap-1.5">
              <ShieldCheck className="w-3.5 h-3.5 text-[#8A1F31]" /> Publishing, Roles &amp; Safety
            </h4>
            <ul className="list-disc pl-4 space-y-1">
              <li>
                <strong>Status flow:</strong> Draft (grey) &rarr; Waiting for approval (amber) &rarr; Published (green) or Scheduled (blue) &rarr; Archived.
              </li>
              <li>
                <strong>Whole-unit publishing:</strong> Click <code>⋯</code> next to any Unit in the Course tree to publish or unpublish every item inside at once, or copy a Unit / Full Course to another class (dates reset automatically).
              </li>
              <li>
                <strong>Submission protection:</strong> Any lesson or test with student submissions cannot be deleted — it can only be hidden/archived so grades stay safe.
              </li>
              <li>
                <strong>Trusted teachers:</strong> Regular teachers submit drafts for approval. Only teachers with <em>Trusted teacher</em> enabled by Teacher Hein can publish their own drafts directly.
              </li>
              <li>
                <strong>Student privacy:</strong> Students never see the Studio, drafts, answer keys, listening transcripts, or writing model answers before release.
              </li>
            </ul>
          </section>

          {/* CSV Rules */}
          <section className="space-y-2">
            <h4 className="font-semibold text-[#1F1A1C] dark:text-[#F4EDEF] flex items-center gap-1.5">
              <BookOpen className="w-3.5 h-3.5 text-[#8A1F31]" /> CSV / Spreadsheet Import Rules
            </h4>
            <div className="p-3 rounded-xl bg-[#FFF2EC]/60 dark:bg-[#2A1D21] border border-[#8A1F31]/20 space-y-2">
              <div>
                <strong>1. Valid question <code>type</code> values (18):</strong>
                <div className="font-mono text-[11px] mt-0.5 text-[#5C5256] dark:text-[#D5CBD0]">
                  {VALID_CSV_QUESTION_TYPES.join(', ')}
                </div>
              </div>
              <div>
                <strong>2. Gap markers:</strong> Use <code>___</code> for typed gaps (fill_blank) and{' '}
                <code>[[1]]</code> for drop-down gaps.
              </div>
              <div>
                <strong>3. Correct &amp; accepted_answers:</strong>
                <ul className="list-disc pl-4 mt-0.5 space-y-0.5">
                  <li>MCQ / Multi-select: letters in <code>correct</code> (<code>B</code> or <code>A,C,E</code>).</li>
                  <li>True/False/NG: <code>TRUE</code>, <code>FALSE</code>, or <code>NOT GIVEN</code> in <code>correct</code>.</li>
                  <li>
                    <code>accepted_answers</code>: use <code>|</code> for alternative answers (e.g.{' '}
                    <code>have known|&apos;ve known</code>) and <code>||</code> to separate multiple gaps (e.g.{' '}
                    <code>was studying||met</code>).
                  </li>
                </ul>
              </div>
              <div>
                <strong>4. Special option formats:</strong>
                <ul className="list-disc pl-4 mt-0.5 space-y-0.5">
                  <li><code>matching</code>: put <code>left =&gt; right</code> in option_A..F.</li>
                  <li><code>categorise</code>: put <code>item =&gt; Group</code> in option_A..F.</li>
                  <li><code>ordering</code>: put items in the <strong>correct order</strong> (app shuffles automatically).</li>
                </ul>
              </div>
              <div>
                <strong>5. Reading &amp; Listening groups:</strong> Give the passage/audio row and all its sub-questions the same <code>group_id</code> (e.g. <code>U1READ</code>).
              </div>
              <div>
                <strong>6. Lessons sheet:</strong> Rows sharing the same <code>lesson_no</code> combine into one lesson keeping sheet order. Leave <code>class</code> blank to assign to all classes of that level.
              </div>
            </div>
          </section>
        </div>
      </div>
    </div>
  );
};
