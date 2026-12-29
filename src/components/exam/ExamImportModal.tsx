import React, { useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  AlertTriangle,
  CheckCircle2,
  Download,
  FileSpreadsheet,
  Upload,
  X,
} from 'lucide-react';
import type { Level } from '../../types/hq';
import type { ExamBlueprintPart } from '../../types/exam';
import {
  type ExamImportResult,
  type ExamStudioDraft,
  buildEmptyExamCsvTemplate,
  buildExampleExamCsv,
  createDraftFromTemplate,
  parseExamRows,
  parseSpreadsheetFileToRows,
  triggerCsvDownload,
} from '../../utils/examStudio';

interface ExamImportModalProps {
  levels: Level[];
  actorUid: string;
  targetDraft?: ExamStudioDraft | null;
  onImportAsNewExam: (draft: ExamStudioDraft) => Promise<void>;
  onAddToCurrentExam?: (mergedDraft: ExamStudioDraft) => void;
  onClose: () => void;
}

const PART_NAMES: Record<string, string> = {
  R: 'Reading',
  G: 'Grammar',
  V: 'Vocabulary',
  W: 'Word order',
  P: 'Pronunciation',
  EE: 'Everyday English',
  L: 'Listening',
  Essay: 'Essay',
};

export const ExamImportModal: React.FC<ExamImportModalProps> = ({
  levels,
  actorUid,
  targetDraft,
  onImportAsNewExam,
  onAddToCurrentExam,
  onClose,
}) => {
  const { i18n } = useTranslation();
  const isMy = i18n.language === 'my';

  const [fileName, setFileName] = useState('');
  const [parsing, setParsing] = useState(false);
  const [importing, setImporting] = useState(false);
  const [parseError, setParseError] = useState<string | null>(null);
  const [result, setResult] = useState<ExamImportResult | null>(null);
  const [mode, setMode] = useState<'new' | 'append'>(targetDraft ? 'append' : 'new');

  // Editable overrides when creating a new exam from file
  const [newTitle, setNewTitle] = useState('');
  const [newLevel, setNewLevel] = useState(levels[0]?.code || 'B1');
  const [newDuration, setNewDuration] = useState(60);

  const handleFileSelect = async (file: File | null) => {
    if (!file) return;
    setFileName(file.name);
    setParsing(true);
    setParseError(null);
    setResult(null);
    try {
      const { headers, rows } = await parseSpreadsheetFileToRows(file);
      const parsed = parseExamRows(headers, rows);
      setResult(parsed);
      setNewTitle(parsed.detectedTitle || file.name.replace(/\.(csv|xlsx|xls)$/i, ''));
      setNewLevel(parsed.detectedLevel || levels[0]?.code || 'B1');
      setNewDuration(parsed.items.length > 50 ? 120 : parsed.items.length > 20 ? 60 : 20);
    } catch (err) {
      setParseError(err instanceof Error ? err.message : 'Could not read this file.');
    } finally {
      setParsing(false);
    }
  };

  const handleConfirmImport = async () => {
    if (!result || result.redErrors.length > 0) return;

    if (mode === 'append' && targetDraft && onAddToCurrentExam) {
      const mergedBlueprint = [...targetDraft.blueprint];
      for (const ps of result.partSummaries) {
        if (!mergedBlueprint.some((bp) => bp.partNumber === ps.partNumber)) {
          mergedBlueprint.push({
            partNumber: ps.partNumber,
            code: ps.code,
            title: PART_NAMES[ps.code] || `Part ${ps.partNumber}`,
            itemCount: ps.itemCount,
            points: ps.points,
          });
        }
      }
      const existingPassIds = new Set(targetDraft.passages.map((p) => p.id));
      const existingAudioIds = new Set(targetDraft.audioAssets.map((a) => a.id));
      const baseIndex = targetDraft.items.length;
      const mergedDraft: ExamStudioDraft = {
        ...targetDraft,
        blueprint: mergedBlueprint.sort((a, b) => a.partNumber - b.partNumber),
        items: [
          ...targetDraft.items,
          ...result.items.map((it, idx) => ({ ...it, orderIndex: baseIndex + idx + 1 })),
        ],
        answersByQuestionId: {
          ...targetDraft.answersByQuestionId,
          ...result.answersByQuestionId,
        },
        passages: [
          ...targetDraft.passages,
          ...result.passages.filter((p) => !existingPassIds.has(p.id)),
        ],
        audioAssets: [
          ...targetDraft.audioAssets,
          ...result.audioAssets.filter((a) => !existingAudioIds.has(a.id)),
        ],
        audioTranscripts: {
          ...targetDraft.audioTranscripts,
          ...result.audioTranscripts,
        },
        essayTopics:
          result.essayTopics.length > 0 ? result.essayTopics : targetDraft.essayTopics,
        unitTags: Array.from(new Set([...targetDraft.unitTags, ...result.unitTags])).slice(0, 30),
      };
      onAddToCurrentExam(mergedDraft);
      onClose();
      return;
    }

    setImporting(true);
    setParseError(null);
    try {
      const draft = createDraftFromTemplate({
        templateId: 'blank',
        title: newTitle.trim() || result.detectedTitle || 'Imported exam',
        levelId: newLevel || result.detectedLevel || 'B1',
        examType: result.detectedType,
        unitTags: result.unitTags,
        durationMinutes: newDuration,
        passMarkPct: 60,
        actorUid,
      });
      const blueprint: ExamBlueprintPart[] = result.partSummaries.map((ps) => ({
        partNumber: ps.partNumber,
        code: ps.code,
        title: PART_NAMES[ps.code] || `Part ${ps.partNumber}`,
        itemCount: Math.max(1, ps.itemCount),
        points: Math.max(1, Math.round(ps.points)),
        addedCount: ps.itemCount,
      }));
      draft.blueprint = blueprint.length > 0 ? blueprint : draft.blueprint;
      draft.items = result.items;
      draft.answersByQuestionId = result.answersByQuestionId;
      draft.passages = result.passages;
      draft.audioAssets = result.audioAssets;
      draft.audioTranscripts = result.audioTranscripts;
      draft.essayTopics = result.essayTopics;

      await onImportAsNewExam(draft);
      onClose();
    } catch (err) {
      setParseError(err instanceof Error ? err.message : 'Could not save imported exam.');
    } finally {
      setImporting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4 overflow-y-auto">
      <div className="bg-white dark:bg-slate-900 border border-stone-200 dark:border-slate-700 rounded-lg max-w-2xl w-full p-5 sm:p-6 space-y-5 my-8 max-h-[92vh] overflow-y-auto">
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2 className="text-lg font-semibold text-stone-900 dark:text-slate-100">
              {isMy ? 'ဖိုင်မှ မေးခွန်းများ သွင်းမည် (CSV / Excel)' : 'Import exam from file'}
            </h2>
            <p className="text-xs text-stone-500 dark:text-slate-400 mt-0.5">
              {isMy
                ? 'CSV သို့မဟုတ် Excel (.xlsx) ဖိုင်ကို ရွေးပါ။ မြန်မာစာ UTF-8 အပြည့်အဝ ဖတ်နိုင်သည်။'
                : 'Upload a CSV or Excel (.xlsx) file. UTF-8 and Burmese text are fully supported.'}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 text-stone-500 hover:text-stone-900 dark:hover:text-slate-100"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Download template & example buttons */}
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() =>
              triggerCsvDownload('heinfinity_exam_template.csv', buildEmptyExamCsvTemplate())
            }
            className="inline-flex items-center gap-1.5 px-3 py-2 border border-stone-300 dark:border-slate-600 rounded-md text-xs font-medium text-stone-700 dark:text-slate-200 hover:bg-stone-50 dark:hover:bg-slate-800 min-h-[40px]"
          >
            <Download className="w-3.5 h-3.5" />
            {isMy ? 'ဖောင်အလွတ် ဒေါင်းလုဒ်' : 'Download empty template'}
          </button>
          <button
            type="button"
            onClick={() =>
              triggerCsvDownload('heinfinity_exam_example_9_types.csv', buildExampleExamCsv())
            }
            className="inline-flex items-center gap-1.5 px-3 py-2 border border-stone-300 dark:border-slate-600 rounded-md text-xs font-medium text-stone-700 dark:text-slate-200 hover:bg-stone-50 dark:hover:bg-slate-800 min-h-[40px]"
          >
            <FileSpreadsheet className="w-3.5 h-3.5" />
            {isMy ? 'ဥပမာဖိုင် ဒေါင်းလုဒ် (၉ မျိုးစလုံး)' : 'Download example file (all 9 types)'}
          </button>
        </div>

        {/* File Picker */}
        <label className="block border-2 border-dashed border-stone-300 dark:border-slate-600 rounded-lg p-6 text-center cursor-pointer hover:border-rose-700 transition-colors">
          <Upload className="w-6 h-6 mx-auto text-stone-400 mb-2" />
          <p className="text-sm font-medium text-stone-800 dark:text-slate-200">
            {fileName
              ? fileName
              : isMy
                ? 'CSV သို့မဟုတ် Excel ဖိုင် ရွေးရန် နှိပ်ပါ'
                : 'Click to choose a .csv or .xlsx file'}
          </p>
          <p className="text-xs text-stone-500 mt-1">
            {parsing ? 'Reading file...' : '30-column Heinfinity Exam format'}
          </p>
          <input
            type="file"
            accept=".csv,.xlsx,.xls,text/csv"
            className="hidden"
            onChange={(e) => void handleFileSelect(e.target.files?.[0] || null)}
          />
        </label>

        {parseError && (
          <div className="p-3.5 border border-rose-300 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/40 rounded-md text-xs text-rose-900 dark:text-rose-200">
            {parseError}
          </div>
        )}

        {/* Preview & Validation Result */}
        {result && (
          <div className="space-y-4">
            {/* Red Errors — blocks import */}
            {result.redErrors.length > 0 ? (
              <div className="p-4 border border-rose-300 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/40 rounded-lg space-y-2">
                <div className="flex items-center gap-2 text-sm font-semibold text-rose-900 dark:text-rose-200">
                  <AlertTriangle className="w-4 h-4 shrink-0" />
                  <span>
                    {result.redErrors.length} error{result.redErrors.length === 1 ? '' : 's'} found —
                    fix these rows in your file and upload again. Nothing was imported.
                  </span>
                </div>
                <ul className="space-y-1 text-xs text-rose-800 dark:text-rose-200 max-h-48 overflow-y-auto">
                  {result.redErrors.map((err, i) => (
                    <li key={i}>
                      <strong>Row {err.rowNumber}:</strong> {err.message}
                    </li>
                  ))}
                </ul>
              </div>
            ) : (
              <div className="p-4 border border-emerald-300 dark:border-emerald-800 bg-emerald-50/70 dark:bg-emerald-950/30 rounded-lg space-y-2">
                <div className="flex items-center gap-2 text-sm font-semibold text-emerald-900 dark:text-emerald-200">
                  <CheckCircle2 className="w-4 h-4 shrink-0" />
                  <span>
                    File looks good: {result.items.length} questions ready to import
                  </span>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 text-xs text-stone-700 dark:text-slate-300">
                  {result.partSummaries.map((ps) => (
                    <div key={ps.partNumber} className="tabular-nums">
                      Part {ps.partNumber} ({PART_NAMES[ps.code] || ps.code}): {ps.itemCount} q ·{' '}
                      {ps.points} pts
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Yellow warnings (allowed) */}
            {result.yellowWarnings.length > 0 && (
              <div className="p-3.5 border border-amber-300 dark:border-amber-800 bg-amber-50/70 dark:bg-amber-950/30 rounded-lg space-y-1 text-xs text-amber-950 dark:text-amber-200">
                <p className="font-semibold">
                  {result.yellowWarnings.length} note{result.yellowWarnings.length === 1 ? '' : 's'}{' '}
                  (you can still import):
                </p>
                <ul className="space-y-0.5 max-h-32 overflow-y-auto">
                  {result.yellowWarnings.map((w, i) => (
                    <li key={i}>
                      Row {w.rowNumber}: {w.message}
                    </li>
                  ))}
                </ul>
              </div>
            )}

            {/* Destination choice (only when 0 Red errors) */}
            {result.redErrors.length === 0 && (
              <div className="space-y-3 pt-2 border-t border-stone-200 dark:border-slate-700">
                {targetDraft && onAddToCurrentExam && (
                  <div className="flex flex-wrap gap-3 text-xs">
                    <label className="flex items-center gap-1.5 cursor-pointer font-medium">
                      <input
                        type="radio"
                        checked={mode === 'append'}
                        onChange={() => setMode('append')}
                        className="accent-rose-800"
                      />
                      Add to "{targetDraft.title}"
                    </label>
                    <label className="flex items-center gap-1.5 cursor-pointer font-medium">
                      <input
                        type="radio"
                        checked={mode === 'new'}
                        onChange={() => setMode('new')}
                        className="accent-rose-800"
                      />
                      Create a new exam
                    </label>
                  </div>
                )}

                {mode === 'new' && (
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 text-xs">
                    <div className="sm:col-span-2">
                      <label className="block font-medium text-stone-700 dark:text-slate-300 mb-1">
                        Exam title
                      </label>
                      <input
                        type="text"
                        value={newTitle}
                        onChange={(e) => setNewTitle(e.target.value)}
                        className="w-full px-3 py-2 border border-stone-300 dark:border-slate-600 rounded bg-white dark:bg-slate-800 text-sm"
                      />
                    </div>
                    <div>
                      <label className="block font-medium text-stone-700 dark:text-slate-300 mb-1">
                        Level
                      </label>
                      <input
                        type="text"
                        value={newLevel}
                        onChange={(e) => setNewLevel(e.target.value)}
                        className="w-full px-3 py-2 border border-stone-300 dark:border-slate-600 rounded bg-white dark:bg-slate-800 text-sm"
                      />
                    </div>
                    <div>
                      <label className="block font-medium text-stone-700 dark:text-slate-300 mb-1">
                        Minutes
                      </label>
                      <input
                        type="number"
                        min={5}
                        max={300}
                        value={newDuration}
                        onChange={(e) => setNewDuration(Number(e.target.value) || 60)}
                        className="w-full px-3 py-2 border border-stone-300 dark:border-slate-600 rounded bg-white dark:bg-slate-800 text-sm tabular-nums"
                      />
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>
        )}

        <div className="flex justify-end gap-2 pt-2 border-t border-stone-200 dark:border-slate-700">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 border border-stone-300 dark:border-slate-600 rounded-md text-sm font-medium min-h-[42px]"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={!result || result.redErrors.length > 0 || result.items.length === 0 || importing}
            onClick={() => void handleConfirmImport()}
            className="px-5 py-2 bg-rose-800 hover:bg-rose-900 disabled:opacity-50 text-white rounded-md text-sm font-medium min-h-[42px]"
          >
            {importing
              ? 'Importing...'
              : mode === 'append' && targetDraft
                ? 'Add questions to exam'
                : 'Create exam from file'}
          </button>
        </div>
      </div>
    </div>
  );
};
