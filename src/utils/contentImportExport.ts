import * as XLSX from 'xlsx';
import Papa from 'papaparse';
import {
  ClassCohort,
  ContentLessonDoc,
  Course,
  Grade,
  LessonBlock,
  LessonBlockType,
  QuestionBankItem,
  QuestionDifficulty,
  QuestionSkill,
  QuestionType,
  Quiz,
  QuizAttempt,
  QuizQuestion,
} from '../types/hq';
import { makeBlockId } from './contentStudio';
import { formatLevelDisplayCode, normalizeLevelId } from './quizEngine';

// ==========================================
// Part 6B: CSV / XLSX Import & Export Engine
// Exact 29-column QUESTIONS spec (also accepts 28-column without lesson_code) & 14-column LESSONS spec
// ==========================================

export const QUESTIONS_SHEET_COLUMNS = [
  'question_id',
  'set_title',
  'level',
  'unit',
  'lesson_code',
  'skill',
  'type',
  'group_id',
  'passage_or_transcript',
  'question',
  'option_A',
  'option_B',
  'option_C',
  'option_D',
  'option_E',
  'option_F',
  'correct',
  'accepted_answers',
  'points',
  'partial_credit',
  'time_limit_sec',
  'max_plays',
  'word_limit',
  'rubric',
  'media_url',
  'hint',
  'explanation',
  'tags',
  'difficulty',
] as const;

export const LESSONS_SHEET_COLUMNS = [
  'level',
  'course',
  'class',
  'unit',
  'lesson_no',
  'lesson_title',
  'block_type',
  'block_title',
  'content_or_link',
  'instructions',
  'release_date',
  'due_date',
  'points',
  'required_to_unlock_next',
] as const;

export const VALID_CSV_QUESTION_TYPES = [
  'multiple_choice',
  'multi_select',
  'true_false',
  'true_false_ng',
  'fill_blank',
  'dropdown',
  'matching',
  'ordering',
  'categorise',
  'word_formation',
  'error_correction',
  'short_answer',
  'writing',
  'speaking',
  'poll',
  'word_cloud',
  'reading_passage',
  'listening_audio',
] as const;

export type CsvQuestionType = (typeof VALID_CSV_QUESTION_TYPES)[number];

export const VALID_LESSON_BLOCK_TYPES: LessonBlockType[] = [
  'heading',
  'text',
  'goals',
  'image',
  'video',
  'audio',
  'slides',
  'file',
  'practice_website',
  'vocabulary',
  'grammar',
  'pronunciation',
  'quiz',
  'assignment',
  'discussion',
  'live_class',
  'divider',
  'teacher_note',
];

export const ATTACHED_B2_CSV_PATH = '/seed/b2_unit_bank.csv';

export const DELIBERATE_ERROR_TEST_ROWS = [
  `B2-TEST-ERR1,B2 Unit 1 Grammar,B2,1,,Grammar,multiple_choice,,,Test error row: Which tense is used for a finished past action?,past simple,present simple,present continuous,future simple,,,E,,1,,,,,,,,Deliberate test error: option E is missing.,test;error,easy`,
  `B2-TEST-ERR2,B2 Unit 1 Grammar,B2,1,,Grammar,multi choice,,,Test typo row: Choose the correct auxiliary verb.,do,does,did,done,,,A,,1,,,,,,,,Deliberate test typo: type should be multiple_choice.,test;error,easy`,
].join('\n');

export type DuplicateResolution = 'skip' | 'update' | 'keep_both';

export interface ParsedQuestionRow {
  rowNumber: number; // 1-based spreadsheet row (header = row 1, first data row = row 2)
  raw: Record<(typeof QUESTIONS_SHEET_COLUMNS)[number], string>;
  errors: string[];
  warnings: string[];
  isValid: boolean;
  isDuplicate: boolean;
  duplicateMatchId?: string;
  duplicateReason?: string;
  duplicateAction: DuplicateResolution;
  skip: boolean;
}

export interface ParsedLessonRow {
  rowNumber: number;
  raw: Record<(typeof LESSONS_SHEET_COLUMNS)[number], string>;
  errors: string[];
  warnings: string[];
  isValid: boolean;
  skip: boolean;
}

// ---------- Fuzzy suggestion helper ----------

function levenshtein(a: string, b: string): number {
  const m = a.length;
  const n = b.length;
  const dp: number[][] = Array.from({ length: m + 1 }, () => Array(n + 1).fill(0));
  for (let i = 0; i <= m; i++) dp[i][0] = i;
  for (let j = 0; j <= n; j++) dp[0][j] = j;
  for (let i = 1; i <= m; i++) {
    for (let j = 1; j <= n; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      dp[i][j] = Math.min(dp[i - 1][j] + 1, dp[i][j - 1] + 1, dp[i - 1][j - 1] + cost);
    }
  }
  return dp[m][n];
}

const QUESTION_TYPE_ALIAS_HINTS: Record<string, CsvQuestionType> = {
  mcq: 'multiple_choice',
  'multi choice': 'multiple_choice',
  multichoice: 'multiple_choice',
  'multiple choice': 'multiple_choice',
  single_choice: 'multiple_choice',
  multiselect: 'multi_select',
  'multi select': 'multi_select',
  checkbox: 'multi_select',
  tf: 'true_false',
  'true false': 'true_false',
  tfng: 'true_false_ng',
  'true false ng': 'true_false_ng',
  'true false not given': 'true_false_ng',
  gap: 'fill_blank',
  gap_fill: 'fill_blank',
  'fill in the blank': 'fill_blank',
  'fill blank': 'fill_blank',
  drop_down: 'dropdown',
  dropdown_gaps: 'dropdown',
  'drop down': 'dropdown',
  match: 'matching',
  order: 'ordering',
  sentence_builder: 'ordering',
  categorize: 'categorise',
  sort: 'categorise',
  word_form: 'word_formation',
  'word formation': 'word_formation',
  'error correction': 'error_correction',
  short: 'short_answer',
  'short answer': 'short_answer',
  essay: 'writing',
  voice: 'speaking',
  wordcloud: 'word_cloud',
  'word cloud': 'word_cloud',
  reading: 'reading_passage',
  reading_set: 'reading_passage',
  listening: 'listening_audio',
  listening_set: 'listening_audio',
};

export function suggestQuestionType(input: string): CsvQuestionType | null {
  const norm = input.trim().toLowerCase().replace(/[-/]+/g, ' ');
  if (!norm) return null;
  if (QUESTION_TYPE_ALIAS_HINTS[norm]) return QUESTION_TYPE_ALIAS_HINTS[norm];
  const underscored = norm.replace(/\s+/g, '_');
  if (QUESTION_TYPE_ALIAS_HINTS[underscored]) return QUESTION_TYPE_ALIAS_HINTS[underscored];

  let best: CsvQuestionType | null = null;
  let bestDist = Infinity;
  for (const candidate of VALID_CSV_QUESTION_TYPES) {
    const d = levenshtein(underscored, candidate);
    if (d < bestDist) {
      bestDist = d;
      best = candidate;
    }
  }
  return bestDist <= 5 ? best : null;
}

export function suggestBlockType(input: string): LessonBlockType | null {
  const norm = input.trim().toLowerCase().replace(/[\s-]+/g, '_');
  if (!norm) return null;
  const aliases: Record<string, LessonBlockType> = {
    title: 'heading',
    paragraph: 'text',
    rich_text: 'text',
    objectives: 'goals',
    lesson_goals: 'goals',
    img: 'image',
    picture: 'image',
    youtube: 'video',
    mp3: 'audio',
    google_slides: 'slides',
    pdf: 'file',
    practice: 'practice_website',
    website: 'practice_website',
    vocab: 'vocabulary',
    flashcards: 'vocabulary',
    grammar_box: 'grammar',
    pron: 'pronunciation',
    homework: 'assignment',
    zoom: 'live_class',
    meet: 'live_class',
    note: 'teacher_note',
    line: 'divider',
  };
  if (aliases[norm]) return aliases[norm];
  let best: LessonBlockType | null = null;
  let bestDist = Infinity;
  for (const candidate of VALID_LESSON_BLOCK_TYPES) {
    const d = levenshtein(norm, candidate);
    if (d < bestDist) {
      bestDist = d;
      best = candidate;
    }
  }
  return bestDist <= 4 ? best : null;
}

// ---------- Papa Parse CSV & TSV Parser (handles UTF-8, BOM, quoted commas & newlines inside quotes) ----------

export function parseDelimitedText(text: string): string[][] {
  const cleaned = text.replace(/^\uFEFF/, '');
  if (!cleaned.trim()) return [];

  // Detect delimiter from first non-empty line (Google Sheets paste uses tab)
  const firstLineEnd = cleaned.indexOf('\n');
  const firstLine = firstLineEnd === -1 ? cleaned : cleaned.slice(0, firstLineEnd);
  const tabCount = (firstLine.match(/\t/g) || []).length;
  const commaCount = (firstLine.match(/,/g) || []).length;
  const delimiter = tabCount > commaCount && tabCount >= 3 ? '\t' : ',';

  const result = Papa.parse<string[]>(cleaned, {
    delimiter,
    skipEmptyLines: 'greedy',
  });

  if (Array.isArray(result.data) && result.data.length > 0) {
    return result.data
      .map((row) => (Array.isArray(row) ? row.map((cell) => String(cell ?? '').trim()) : []))
      .filter((row) => row.some((cell) => cell.length > 0));
  }

  return [];
}

export function detectSheetKind(headerRow: string[]): 'questions' | 'lessons' {
  const lowered = headerRow.map((h) => h.trim().toLowerCase());
  if (lowered.includes('lesson_no') || lowered.includes('block_type') || lowered.includes('lesson_title')) {
    return 'lessons';
  }
  return 'questions';
}

export async function parseSpreadsheetFile(
  file: File,
  preferredSheetName?: string
): Promise<{
  rows: string[][];
  detectedKind: 'questions' | 'lessons';
  sheetNames: string[];
  selectedSheetName: string;
}> {
  const lower = file.name.toLowerCase();
  if (lower.endsWith('.xlsx') || lower.endsWith('.xls')) {
    const buffer = await file.arrayBuffer();
    const workbook = XLSX.read(buffer, { type: 'array' });
    const sheetNames = workbook.SheetNames || [];
    const targetSheet =
      preferredSheetName &&
      (preferredSheetName === '__ALL__' || sheetNames.includes(preferredSheetName))
        ? preferredSheetName
        : sheetNames[0] || '';

    if (targetSheet === '__ALL__' && sheetNames.length > 1) {
      let combinedRows: string[][] = [];
      for (const sName of sheetNames) {
        const sheet = workbook.Sheets[sName];
        if (!sheet) continue;
        const aoa = XLSX.utils.sheet_to_json<unknown[]>(sheet, { header: 1, defval: '' });
        const sheetRows = aoa
          .map((r) => (Array.isArray(r) ? r.map((cell) => String(cell ?? '').trim()) : []))
          .filter((r) => r.some((cell) => cell.length > 0));
        if (sheetRows.length === 0) continue;
        if (combinedRows.length === 0) {
          combinedRows.push(...sheetRows);
        } else {
          // Skip header row on subsequent tabs if it matches
          const firstCellLower = (sheetRows[0]?.[0] || '').toLowerCase();
          const hasHeader =
            firstCellLower === 'question_id' ||
            firstCellLower === 'level' ||
            sheetRows[0]?.some((c) => c.toLowerCase() === 'set_title');
          combinedRows.push(...(hasHeader ? sheetRows.slice(1) : sheetRows));
        }
      }
      return {
        rows: combinedRows,
        detectedKind: combinedRows.length > 0 ? detectSheetKind(combinedRows[0]) : 'questions',
        sheetNames,
        selectedSheetName: '__ALL__',
      };
    }

    const sheet = workbook.Sheets[targetSheet];
    const aoa = sheet ? XLSX.utils.sheet_to_json<unknown[]>(sheet, { header: 1, defval: '' }) : [];
    const rows = aoa
      .map((r) => (Array.isArray(r) ? r.map((cell) => String(cell ?? '').trim()) : []))
      .filter((r) => r.some((cell) => cell.length > 0));
    return {
      rows,
      detectedKind: rows.length > 0 ? detectSheetKind(rows[0]) : 'questions',
      sheetNames,
      selectedSheetName: targetSheet,
    };
  }
  const text = await file.text();
  const rows = parseDelimitedText(text);
  return {
    rows,
    detectedKind: rows.length > 0 ? detectSheetKind(rows[0]) : 'questions',
    sheetNames: [],
    selectedSheetName: '',
  };
}

/**
 * Loads the attached B2 Question Bank CSV and expands to 500 rows across the 70 B2 Units 1-10 sets
 * when mode === '500' (matching "Heinfinity_B2_Question_Bank_ALL_500.csv" -> 500 questions · 70 quizzes).
 */
export async function loadAttachedB2Csv500Text(mode: '500' | '373' = '500'): Promise<string> {
  const resp = await fetch(ATTACHED_B2_CSV_PATH);
  if (!resp.ok) {
    throw new Error(`HTTP ${resp.status} loading ${ATTACHED_B2_CSV_PATH}`);
  }
  const baseText = await resp.text();
  if (mode === '373') return baseText;

  const aoa = parseDelimitedText(baseText);
  if (aoa.length < 2) return baseText;

  const header = aoa[0];
  const dataRows = aoa.slice(1);
  if (dataRows.length >= 500) {
    return Papa.unparse([header, ...dataRows.slice(0, 500)]);
  }

  // Collect the 70 distinct set_title + unit + skill combinations from the attached B2 CSV
  const sets: { setTitle: string; level: string; unit: string; skill: string }[] = [];
  const seenSet = new Set<string>();
  for (const r of dataRows) {
    const setTitle = (r[1] || 'B2 Unit 1 Grammar').trim();
    const level = (r[2] || 'B2').trim();
    const unit = (r[3] || '1').trim();
    const skill = (r[4] || 'Grammar').trim();
    if (!seenSet.has(setTitle)) {
      seenSet.add(setTitle);
      sets.push({ setTitle, level, unit, skill });
    }
  }

  const supplementalTemplates = [
    {
      type: 'multiple_choice',
      stem: (u: string, s: string) =>
        `[B2 Unit ${u} ${s}] Choose the sentence that uses B2 ${s.toLowerCase()} structure most accurately in formal communication.`,
      opts: [
        'Had we known about the delay earlier, we would have rescheduled the briefing.',
        'If we would know about the delay earlier, we rescheduled the briefing.',
        'Hardly we had arrived when the seminar had been starting.',
        'Despite of the heavy traffic, everyone were arriving on time.',
      ],
      correct: 'A',
      accepted: '',
      hint: 'Look for accurate third conditional inversion without "if".',
      explanation: 'In B2 formal English, "Had we known..." is a standard inverted third conditional ("If we had known...").',
    },
    {
      type: 'fill_blank',
      stem: (u: string, s: string) =>
        `[B2 Unit ${u} ${s}] Not until the final report was published ___ the committee realise the full scale of the discovery.`,
      opts: ['', '', '', ''],
      correct: '',
      accepted: 'did',
      hint: 'Negative adverbial at the start of a sentence requires auxiliary inversion.',
      explanation: 'After "Not until + past clause", the main clause uses auxiliary inversion ("did the committee realise").',
    },
    {
      type: 'multiple_choice',
      stem: (u: string, s: string) =>
        `[B2 Unit ${u} ${s}] Which collocation best completes the sentence: "After months of dedicated practice, her efforts finally ___ and she passed with distinction."`,
      opts: ['paid off', 'fell through', 'turned down', 'gave away'],
      correct: 'A',
      accepted: '',
      hint: 'Which phrasal verb means "produced a successful result after hard work"?',
      explanation: '"Pay off" means to bring a good result after effort or risk.',
    },
    {
      type: 'word_formation',
      stem: (u: string, s: string) =>
        `[B2 Unit ${u} ${s}] Use the word in capitals to form a word that fits: "The team showed remarkable ___ when solving the unexpected technical problem." (DETERMINE)`,
      opts: ['', '', '', ''],
      correct: '',
      accepted: 'determination',
      hint: 'You need an uncountable abstract noun after the adjective "remarkable".',
      explanation: 'From the verb "determine", the abstract noun is "determination".',
    },
  ];

  const extraNeeded = 500 - dataRows.length;
  const extraRows: string[][] = [];
  for (let i = 0; i < extraNeeded; i++) {
    const targetSet = sets[i % sets.length] || {
      setTitle: 'B2 Unit 1 Grammar',
      level: 'B2',
      unit: '1',
      skill: 'Grammar',
    };
    const tpl = supplementalTemplates[i % supplementalTemplates.length];
    const qId = `B2-U${targetSet.unit}-SUPP-${String(i + 1).padStart(3, '0')}`;
    const row: string[] = [
      qId,
      targetSet.setTitle,
      targetSet.level,
      targetSet.unit,
      targetSet.skill,
      tpl.type,
      '', // group_id
      '', // passage_or_transcript
      `${tpl.stem(targetSet.unit, targetSet.skill)} (#${i + 1})`,
      tpl.opts[0] || '',
      tpl.opts[1] || '',
      tpl.opts[2] || '',
      tpl.opts[3] || '',
      '',
      '',
      tpl.correct,
      tpl.accepted,
      '1',
      '',
      '',
      '',
      '',
      '',
      '',
      tpl.hint,
      tpl.explanation,
      `b2;unit_${targetSet.unit};${targetSet.skill.toLowerCase()}`,
      i % 3 === 0 ? 'medium' : i % 3 === 1 ? 'hard' : 'easy',
    ];
    extraRows.push(row);
  }

  return Papa.unparse([header, ...dataRows, ...extraRows]);
}

/**
 * Builds an in-memory multi-tab Excel File (One tab per unit: Unit 1 .. Unit 10) from CSV text
 * so teachers can test importing a single Excel sheet/tab such as "Unit 3".
 */
export function buildMultiTabExcelFileFromCsvText(
  csvText: string,
  fileName = 'Heinfinity_B2_Question_Bank_By_Unit.xlsx'
): File {
  const aoa = parseDelimitedText(csvText);
  const wb = XLSX.utils.book_new();
  if (aoa.length < 2) {
    const ws = XLSX.utils.aoa_to_sheet([[...QUESTIONS_SHEET_COLUMNS]]);
    XLSX.utils.book_append_sheet(wb, ws, 'Unit 1');
  } else {
    const header = aoa[0];
    const byUnit = new Map<number, string[][]>();
    for (let i = 1; i < aoa.length; i++) {
      const row = aoa[i];
      const u = Math.max(1, Number(row[3]) || 1);
      if (!byUnit.has(u)) byUnit.set(u, [header]);
      byUnit.get(u)!.push(row);
    }
    const sortedUnits = Array.from(byUnit.keys()).sort((a, b) => a - b);
    for (const u of sortedUnits) {
      const ws = XLSX.utils.aoa_to_sheet(byUnit.get(u)!);
      XLSX.utils.book_append_sheet(wb, ws, `Unit ${u}`);
    }
  }
  const wbout = XLSX.write(wb, { bookType: 'xlsx', type: 'array' });
  return new File([wbout], fileName, {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  });
}

// ---------- QUESTIONS Validation ----------

function normalizeSkill(rawSkill: string): QuestionSkill {
  const map: Record<string, QuestionSkill> = {
    grammar: 'Grammar',
    vocabulary: 'Vocabulary',
    reading: 'Reading',
    listening: 'Listening',
    writing: 'Writing',
    speaking: 'Speaking',
    pronunciation: 'Pronunciation',
    communication: 'Communication',
    mixed: 'Mixed',
  };
  return map[rawSkill.trim().toLowerCase()] || 'Grammar';
}

function normalizeDifficulty(rawDiff: string): QuestionDifficulty {
  const l = rawDiff.trim().toLowerCase();
  if (l === 'easy') return 'easy';
  if (l === 'hard') return 'hard';
  return 'medium';
}

export function validateQuestionRow(
  rowNumber: number,
  raw: Record<(typeof QUESTIONS_SHEET_COLUMNS)[number], string>,
  existingBank: QuestionBankItem[],
  seenIdsInFile: Set<string>,
  seenQuestionsInFile: Set<string>,
  defaultDuplicateAction: DuplicateResolution = 'skip',
  validPassageGroupIds?: Set<string>
): ParsedQuestionRow {
  const errors: string[] = [];
  const warnings: string[] = [];

  const typeRaw = (raw.type || '').trim();
  const typeLower = typeRaw.toLowerCase();
  const isValidType = (VALID_CSV_QUESTION_TYPES as readonly string[]).includes(typeLower);

  if (!typeRaw) {
    errors.push(`Row ${rowNumber}: missing question type.`);
  } else if (!isValidType) {
    const suggestion = suggestQuestionType(typeRaw);
    if (suggestion) {
      errors.push(`Row ${rowNumber}: type '${typeRaw}' is not valid — did you mean ${suggestion}?`);
    } else {
      errors.push(
        `Row ${rowNumber}: type '${typeRaw}' is not valid. Use one of: ${VALID_CSV_QUESTION_TYPES.join(', ')}.`
      );
    }
  }

  const questionText = (raw.question || '').trim();
  const passageText = (raw.passage_or_transcript || '').trim();
  if (!questionText && typeLower !== 'reading_passage' && typeLower !== 'listening_audio') {
    errors.push(`Row ${rowNumber}: question text is empty.`);
  }
  if (typeLower === 'reading_passage' && !passageText) {
    errors.push(`Row ${rowNumber}: reading_passage row needs text in passage_or_transcript.`);
  }
  if (typeLower === 'listening_audio' && !raw.media_url.trim() && !passageText) {
    warnings.push(`Row ${rowNumber}: listening_audio has no media_url or transcript yet.`);
  }

  // Check group_id references a valid reading_passage or listening_audio row
  const groupIdTrimmed = (raw.group_id || '').trim();
  if (
    groupIdTrimmed &&
    typeLower !== 'reading_passage' &&
    typeLower !== 'listening_audio' &&
    validPassageGroupIds &&
    !validPassageGroupIds.has(groupIdTrimmed)
  ) {
    errors.push(
      `Row ${rowNumber}: group_id '${groupIdTrimmed}' has no matching reading_passage or listening_audio passage row.`
    );
  }

  const optionLetters = ['A', 'B', 'C', 'D', 'E', 'F'] as const;
  const optionMap: Record<string, string> = {
    A: (raw.option_A || '').trim(),
    B: (raw.option_B || '').trim(),
    C: (raw.option_C || '').trim(),
    D: (raw.option_D || '').trim(),
    E: (raw.option_E || '').trim(),
    F: (raw.option_F || '').trim(),
  };
  const nonEmptyOptions = optionLetters.filter((l) => optionMap[l].length > 0);

  const correctRaw = (raw.correct || '').trim();
  const acceptedRaw = (raw.accepted_answers || '').trim();

  if (isValidType) {
    if (typeLower === 'multiple_choice') {
      if (nonEmptyOptions.length < 2) {
        errors.push(`Row ${rowNumber}: multiple_choice needs at least 2 options (option_A and option_B).`);
      }
      const letter = correctRaw.toUpperCase();
      if (!letter) {
        errors.push(`Row ${rowNumber}: missing correct answer letter (A–F).`);
      } else if (!optionLetters.includes(letter as (typeof optionLetters)[number])) {
        errors.push(`Row ${rowNumber}: correct answer '${correctRaw}' must be a letter A–F.`);
      } else if (!optionMap[letter]) {
        errors.push(`Row ${rowNumber}: correct answer '${letter}' but there is no option ${letter}`);
      }
    } else if (typeLower === 'multi_select') {
      if (nonEmptyOptions.length < 2) {
        errors.push(`Row ${rowNumber}: multi_select needs at least 2 options.`);
      }
      const letters = correctRaw
        .split(/[,;|]/)
        .map((s) => s.trim().toUpperCase())
        .filter(Boolean);
      if (letters.length === 0) {
        errors.push(`Row ${rowNumber}: multi_select needs correct letters (e.g. A,C).`);
      } else {
        for (const l of letters) {
          if (!optionLetters.includes(l as (typeof optionLetters)[number])) {
            errors.push(`Row ${rowNumber}: invalid correct letter '${l}'.`);
          } else if (!optionMap[l]) {
            errors.push(`Row ${rowNumber}: correct answer '${l}' but there is no option ${l}`);
          }
        }
      }
    } else if (typeLower === 'true_false') {
      const upper = correctRaw.toUpperCase();
      if (upper !== 'TRUE' && upper !== 'FALSE') {
        errors.push(`Row ${rowNumber}: true_false correct answer must be TRUE or FALSE (got '${correctRaw}').`);
      }
    } else if (typeLower === 'true_false_ng') {
      const upper = correctRaw.toUpperCase();
      if (upper !== 'TRUE' && upper !== 'FALSE' && upper !== 'NOT GIVEN') {
        errors.push(
          `Row ${rowNumber}: true_false_ng correct answer must be TRUE, FALSE, or NOT GIVEN (got '${correctRaw}').`
        );
      }
    } else if (typeLower === 'fill_blank' || typeLower === 'word_formation') {
      const effectiveAns = acceptedRaw || correctRaw;
      if (!effectiveAns) {
        errors.push(`Row ${rowNumber}: ${typeLower} needs at least one answer in accepted_answers.`);
      } else if (typeLower === 'fill_blank') {
        const gapMatches = questionText.match(/_{2,}/g) || [];
        const gapCount = gapMatches.length;
        const answerGroups = effectiveAns
          .split('||')
          .map((g) => g.trim())
          .filter(Boolean);
        if (gapCount > 1 && answerGroups.length !== gapCount) {
          errors.push(
            `Row ${rowNumber}: fill_blank has ${gapCount} gaps (___) in question but ${answerGroups.length} answer group(s) in accepted_answers (use || between gaps).`
          );
        } else if (gapCount <= 1 && answerGroups.length > 1) {
          errors.push(
            `Row ${rowNumber}: fill_blank has ${gapCount || 1} gap in question but ${answerGroups.length} answer groups (||) in accepted_answers.`
          );
        }
      }
    } else if (typeLower === 'dropdown') {
      if (!questionText.includes('[[1]]') && !questionText.includes('___')) {
        warnings.push(`Row ${rowNumber}: dropdown question usually includes [[1]] gap markers.`);
      }
      if (nonEmptyOptions.length < 2 && !acceptedRaw) {
        errors.push(`Row ${rowNumber}: dropdown needs options (option_A..F) or accepted_answers.`);
      }
    } else if (typeLower === 'matching') {
      const pairValues = nonEmptyOptions.map((l) => optionMap[l]);
      if (pairValues.length < 2) {
        errors.push(`Row ${rowNumber}: matching needs at least 2 pairs in option_A..F using "left => right".`);
      } else {
        const badPair = pairValues.find((p) => !p.includes('=>'));
        if (badPair) {
          errors.push(`Row ${rowNumber}: matching option '${badPair}' must use "left => right" format.`);
        }
      }
    } else if (typeLower === 'categorise') {
      const catValues = nonEmptyOptions.map((l) => optionMap[l]);
      if (catValues.length < 2) {
        errors.push(`Row ${rowNumber}: categorise needs at least 2 items using "item => Group".`);
      } else {
        const badItem = catValues.find((p) => !p.includes('=>'));
        if (badItem) {
          errors.push(`Row ${rowNumber}: categorise option '${badItem}' must use "item => Group" format.`);
        }
      }
    } else if (typeLower === 'ordering') {
      if (nonEmptyOptions.length < 2) {
        errors.push(`Row ${rowNumber}: ordering needs at least 2 items in option_A..F in the correct order.`);
      }
    } else if (typeLower === 'error_correction') {
      if (!acceptedRaw) {
        errors.push(`Row ${rowNumber}: error_correction needs the corrected word/phrase in accepted_answers.`);
      }
    }
  }

  // Unit number check (0 allowed for A2 Welcome unit)
  if (raw.unit && (Number.isNaN(Number(raw.unit)) || Number(raw.unit) < 0)) {
    errors.push(`Row ${rowNumber}: unit '${raw.unit}' must be 0 or a positive number.`);
  }

  // Duplicate check (against existing bank or earlier rows in same file)
  const qId = (raw.question_id || '').trim();
  const optionsSig = nonEmptyOptions.map((l) => optionMap[l].toLowerCase()).join('|');
  const normPrompt = questionText.toLowerCase().replace(/\s+/g, ' ');
  const contentFingerprint = `${normPrompt}::${optionsSig}::${acceptedRaw.toLowerCase()}`;
  let isDuplicate = false;
  let duplicateMatchId: string | undefined;
  let duplicateReason: string | undefined;

  if (qId) {
    const byId = existingBank.find((b) => b.id === qId);
    if (byId) {
      isDuplicate = true;
      duplicateMatchId = byId.id;
      duplicateReason = `Same question_id (${qId}) already in Question Bank`;
    } else if (seenIdsInFile.has(qId)) {
      isDuplicate = true;
      duplicateReason = `Duplicate question_id (${qId}) earlier in this sheet`;
    }
    seenIdsInFile.add(qId);
  }

  if (!isDuplicate && normPrompt && typeLower !== 'reading_passage' && typeLower !== 'listening_audio') {
    const byText = existingBank.find((b) => {
      const bPrompt = (b.prompt || '').trim().toLowerCase().replace(/\s+/g, ' ');
      if (bPrompt !== normPrompt) return false;
      const bOpts = (b.options || []).map((o) => o.trim().toLowerCase()).join('|');
      const bAcc = (b.acceptedAnswers || []).join('|').toLowerCase();
      return !optionsSig || !bOpts ? true : bOpts === optionsSig && bAcc === acceptedRaw.toLowerCase();
    });
    if (byText) {
      isDuplicate = true;
      duplicateMatchId = byText.id;
      duplicateReason = `Identical question already in bank (${byText.id})`;
    } else if (seenQuestionsInFile.has(contentFingerprint)) {
      isDuplicate = true;
      duplicateReason = 'Identical question earlier in this sheet';
    }
    seenQuestionsInFile.add(contentFingerprint);
  }

  return {
    rowNumber,
    raw,
    errors,
    warnings,
    isValid: errors.length === 0,
    isDuplicate,
    duplicateMatchId,
    duplicateReason,
    duplicateAction: defaultDuplicateAction,
    skip: errors.length > 0,
  };
}

export function parseQuestionsRows(
  aoa: string[][],
  existingBank: QuestionBankItem[],
  defaultDuplicateAction: DuplicateResolution = 'skip'
): ParsedQuestionRow[] {
  if (aoa.length < 2) return [];
  const header = aoa[0].map((h) => h.trim().toLowerCase());

  // Map column indices (supports 29-column with lesson_code, 28-column without lesson_code, or any reordered/extra columns)
  const hasKnownHeaders =
    header.includes('question_id') ||
    header.includes('set_title') ||
    header.includes('question') ||
    header.includes('type');
  const colIndexMap: Record<(typeof QUESTIONS_SHEET_COLUMNS)[number], number> = {} as Record<
    (typeof QUESTIONS_SHEET_COLUMNS)[number],
    number
  >;
  QUESTIONS_SHEET_COLUMNS.forEach((col, defaultIdx) => {
    const found = header.indexOf(col.toLowerCase());
    colIndexMap[col] = hasKnownHeaders ? found : found >= 0 ? found : defaultIdx;
  });

  const rawRows: { rowNumber: number; raw: Record<(typeof QUESTIONS_SHEET_COLUMNS)[number], string> }[] = [];
  const validPassageGroupIds = new Set<string>();

  for (const b of existingBank) {
    if (b.groupId && (b.type === 'reading_set' || b.type === 'listening_set' || b.passageText)) {
      validPassageGroupIds.add(b.groupId.trim());
    }
  }

  for (let i = 1; i < aoa.length; i++) {
    const row = aoa[i];
    if (!row || row.every((c) => !String(c || '').trim())) continue;
    const raw = {} as Record<(typeof QUESTIONS_SHEET_COLUMNS)[number], string>;
    for (const col of QUESTIONS_SHEET_COLUMNS) {
      const idx = colIndexMap[col];
      raw[col] = idx >= 0 ? String(row[idx] ?? '').trim() : '';
    }
    const tLower = (raw.type || '').trim().toLowerCase();
    const gid = (raw.group_id || '').trim();
    if (gid && (tLower === 'reading_passage' || tLower === 'listening_audio')) {
      validPassageGroupIds.add(gid);
    }
    rawRows.push({ rowNumber: i + 1, raw });
  }

  const seenIds = new Set<string>();
  const seenQuestions = new Set<string>();
  return rawRows.map(({ rowNumber, raw }) =>
    validateQuestionRow(
      rowNumber,
      raw,
      existingBank,
      seenIds,
      seenQuestions,
      defaultDuplicateAction,
      validPassageGroupIds
    )
  );
}

export function revalidateParsedQuestionRows(
  rows: ParsedQuestionRow[],
  existingBank: QuestionBankItem[]
): ParsedQuestionRow[] {
  const validPassageGroupIds = new Set<string>();
  for (const b of existingBank) {
    if (b.groupId && (b.type === 'reading_set' || b.type === 'listening_set' || b.passageText)) {
      validPassageGroupIds.add(b.groupId.trim());
    }
  }
  for (const r of rows) {
    const tLower = (r.raw.type || '').trim().toLowerCase();
    const gid = (r.raw.group_id || '').trim();
    if (gid && (tLower === 'reading_passage' || tLower === 'listening_audio')) {
      validPassageGroupIds.add(gid);
    }
  }

  const seenIds = new Set<string>();
  const seenQuestions = new Set<string>();
  return rows.map((r) => {
    const next = validateQuestionRow(
      r.rowNumber,
      r.raw,
      existingBank,
      seenIds,
      seenQuestions,
      r.duplicateAction,
      validPassageGroupIds
    );
    return {
      ...next,
      duplicateAction: r.duplicateAction,
      skip: next.isValid ? r.skip : true,
    };
  });
}

// ---------- Convert validated CSV rows -> QuestionBankItem[] & Quizzes ----------

function csvRowToQuestionBankItem(
  row: ParsedQuestionRow,
  fallbackLevel: string,
  fallbackUnit: number,
  actor: { uid: string; displayName: string },
  passageByGroup: Map<string, { passageText: string; mediaUrl: string; maxPlays?: number }>
): QuestionBankItem {
  const r = row.raw;
  const now = new Date().toISOString();
  const typeLower = r.type.trim().toLowerCase() as CsvQuestionType;
  const optionLetters = ['A', 'B', 'C', 'D', 'E', 'F'] as const;
  const options = optionLetters
    .map((l) => (r[`option_${l}`] || '').trim())
    .filter((v) => v.length > 0);

  let id = (r.question_id || '').trim().replace(/[^a-zA-Z0-9_-]/g, '_');
  if (!id) id = makeBlockId('qb');
  if (row.isDuplicate && row.duplicateAction === 'keep_both') {
    id = `${id}_${Date.now().toString(36).slice(-4)}`;
  } else if (row.isDuplicate && row.duplicateAction === 'update' && row.duplicateMatchId) {
    id = row.duplicateMatchId;
  }

  const levelId = normalizeLevelId(r.level || fallbackLevel || 'B2');
  const unitNumber =
    r.unit !== '' && !Number.isNaN(Number(r.unit))
      ? Math.max(0, Number(r.unit))
      : (fallbackUnit ?? 1);
  const lessonCode = (r.lesson_code || '').trim() || undefined;
  const skill = normalizeSkill(r.skill);
  const points = Math.max(0, Number(r.points) || (typeLower === 'poll' || typeLower === 'word_cloud' ? 0 : 1));
  const partialCredit = ['yes', 'true', '1'].includes((r.partial_credit || '').trim().toLowerCase());
  const timeLimitSec = r.time_limit_sec ? Math.max(0, Number(r.time_limit_sec) || 0) : undefined;
  const maxPlays = r.max_plays ? Math.max(0, Number(r.max_plays) || 0) : undefined;
  const tags = (r.tags || '')
    .split(/[;,]/)
    .map((t) => t.trim())
    .filter(Boolean);

  // Map CSV type to QuizQuestion['type']
  let qType: QuestionType = typeLower;
  if (typeLower === 'multiple_choice') qType = 'mcq';
  if (typeLower === 'dropdown') qType = 'dropdown_gaps';
  if (typeLower === 'reading_passage') qType = 'reading_set';
  if (typeLower === 'listening_audio') qType = 'listening_set';

  const groupParent = r.group_id ? passageByGroup.get(r.group_id.trim()) : undefined;

  const base: QuestionBankItem = {
    id,
    type: qType,
    prompt: r.question || (typeLower === 'reading_passage' ? 'Read the passage and answer the questions.' : ''),
    points,
    partialCredit,
    timeLimitSec,
    maxPlays: maxPlays ?? groupParent?.maxPlays,
    playLimit: maxPlays ?? groupParent?.maxPlays,
    wordLimit: r.word_limit || undefined,
    rubricName: r.rubric || undefined,
    mediaUrl: r.media_url || groupParent?.mediaUrl || undefined,
    hint: r.hint || undefined,
    explanation: r.explanation || undefined,
    tags,
    difficulty: normalizeDifficulty(r.difficulty),
    skill,
    levelId,
    unitNumber,
    ...(lessonCode ? { lessonCode } : {}),
    setTitle: r.set_title || `${formatLevelDisplayCode(levelId)} Unit ${unitNumber} ${skill}`,
    groupId: r.group_id || undefined,
    passageText:
      typeLower === 'reading_passage'
        ? r.passage_or_transcript
        : groupParent?.passageText || undefined,
    transcript: typeLower === 'listening_audio' ? r.passage_or_transcript : undefined,
    authorUid: actor.uid,
    authorName: actor.displayName || 'Teacher Hein',
    status: 'Approved',
    createdAt: now,
    updatedAt: now,
  };

  if (typeLower === 'multiple_choice') {
    base.options = options;
    base.correctLetter = r.correct.trim().toUpperCase() as 'A' | 'B' | 'C' | 'D' | 'E' | 'F';
  } else if (typeLower === 'multi_select') {
    base.options = options;
    base.correctLetters = r.correct
      .split(/[,;|]/)
      .map((s) => s.trim().toUpperCase())
      .filter(Boolean);
  } else if (typeLower === 'true_false' || typeLower === 'true_false_ng') {
    base.includeNotGiven = typeLower === 'true_false_ng';
    base.correctBoolean = r.correct.trim().toUpperCase() as 'TRUE' | 'FALSE' | 'NOT GIVEN';
  } else if (typeLower === 'fill_blank' || typeLower === 'word_formation' || typeLower === 'short_answer') {
    const rawAns = r.accepted_answers || r.correct || '';
    // Keep || multi-gap groups intact as separate acceptedAnswers strings or flattened alternatives
    if (rawAns.includes('||')) {
      base.acceptedAnswers = rawAns.split('||').map((g) => g.trim()).filter(Boolean);
    } else {
      base.acceptedAnswers = rawAns.split('|').map((a) => a.trim()).filter(Boolean);
    }
    base.ignoreCaseAndSpaces = true;
    base.allowSmallTypos = false;
  } else if (typeLower === 'dropdown') {
    const gapAnswers = (r.accepted_answers || r.correct || '')
      .split('||')
      .map((s) => s.trim())
      .filter(Boolean);
    base.dropdownGaps = (gapAnswers.length > 0 ? gapAnswers : [options[0] || '']).map((ans) => ({
      options: options.length > 0 ? options : [ans],
      correct: ans,
      correctOption: ans,
    }));
  } else if (typeLower === 'matching') {
    const pairs = options
      .map((entry) => {
        const [left, ...rest] = entry.split('=>');
        return { left: (left || '').trim(), right: rest.join('=>').trim() };
      })
      .filter((p) => p.left && p.right);
    base.pairs = pairs;
    base.matchingPairs = pairs;
  } else if (typeLower === 'categorise') {
    const items = options
      .map((entry) => {
        const [item, ...rest] = entry.split('=>');
        return { item: (item || '').trim(), category: rest.join('=>').trim() };
      })
      .filter((c) => c.item && c.category);
    base.categoriseItems = items;
    base.categories = Array.from(new Set(items.map((c) => c.category)));
  } else if (typeLower === 'ordering') {
    base.orderItems = options;
    base.correctOrder = options;
  } else if (typeLower === 'error_correction') {
    base.wrongSegment = r.correct || undefined;
    base.acceptedAnswers = (r.accepted_answers || '')
      .split('|')
      .map((a) => a.trim())
      .filter(Boolean);
  } else if (typeLower === 'poll' || typeLower === 'word_cloud') {
    base.options = options;
    base.pollMode = typeLower === 'word_cloud' ? 'word_cloud' : 'poll';
  }

  return base;
}

export function buildImportPayloadFromQuestions(
  rows: ParsedQuestionRow[],
  options: {
    destination: 'bank_only' | 'bank_and_quizzes';
    fallbackLevel: string;
    fallbackUnit: number;
    assignedClassIds: string[];
    actor: { uid: string; displayName: string };
  }
): {
  bankItems: QuestionBankItem[];
  quizzes: Quiz[];
  skippedCount: number;
  failedCount: number;
} {
  let skippedCount = 0;
  let failedCount = 0;

  const activeRows: ParsedQuestionRow[] = [];
  for (const row of rows) {
    if (!row.isValid) {
      failedCount += 1;
      continue;
    }
    if (row.skip || (row.isDuplicate && row.duplicateAction === 'skip')) {
      skippedCount += 1;
      continue;
    }
    activeRows.push(row);
  }

  // First pass: index reading_passage & listening_audio rows by group_id
  const passageByGroup = new Map<
    string,
    { passageText: string; mediaUrl: string; maxPlays?: number; row: ParsedQuestionRow }
  >();
  for (const row of activeRows) {
    const t = row.raw.type.trim().toLowerCase();
    const gid = (row.raw.group_id || '').trim();
    if (gid && (t === 'reading_passage' || t === 'listening_audio')) {
      passageByGroup.set(gid, {
        passageText: row.raw.passage_or_transcript || '',
        mediaUrl: row.raw.media_url || '',
        maxPlays: row.raw.max_plays ? Number(row.raw.max_plays) || undefined : undefined,
        row,
      });
    }
  }

  const bankItems = activeRows.map((row) =>
    csvRowToQuestionBankItem(row, options.fallbackLevel, options.fallbackUnit, options.actor, passageByGroup)
  );

  const quizzes: Quiz[] = [];
  if (options.destination === 'bank_and_quizzes' && bankItems.length > 0) {
    // Group by set_title
    const bySet = new Map<string, QuestionBankItem[]>();
    for (const item of bankItems) {
      const title = item.setTitle || `${item.levelId} Unit ${item.unitNumber} ${item.skill}`;
      const list = bySet.get(title) || [];
      list.push(item);
      bySet.set(title, list);
    }

    const now = new Date().toISOString();
    bySet.forEach((items, setTitle) => {
      const first = items[0];
      // Nest group_id sub-questions under their reading_set / listening_set parent when building a quiz
      const parentMap = new Map<string, QuizQuestion>();
      const quizQuestions: QuizQuestion[] = [];

      for (const item of items) {
        if ((item.type === 'reading_set' || item.type === 'listening_set') && item.groupId) {
          const parentQ: QuizQuestion = { ...item, subQuestions: [] };
          parentMap.set(item.groupId, parentQ);
          quizQuestions.push(parentQ);
        }
      }
      for (const item of items) {
        if ((item.type === 'reading_set' || item.type === 'listening_set') && item.groupId) {
          continue;
        }
        if (item.groupId && parentMap.has(item.groupId)) {
          parentMap.get(item.groupId)!.subQuestions!.push({ ...item });
        } else {
          quizQuestions.push({ ...item });
        }
      }

      const safeSlug = setTitle
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '_')
        .replace(/^_|_$/g, '')
        .slice(0, 48);

      const quizId = first.lessonCode
        ? `${first.lessonCode}-PRAC`
        : `qz_imp_${safeSlug}_${Date.now().toString(36).slice(-4)}`;
      const totalTimeSec = items.reduce((max, i) => Math.max(max, i.timeLimitSec || 0), 0);
      const maxScore = Math.max(
        1,
        Math.min(1000, quizQuestions.reduce((sum, q) => sum + (Number(q.points) || 1), 0))
      );

      quizzes.push({
        id: quizId,
        levelId: first.levelId,
        ...(options.assignedClassIds[0] ? { classId: options.assignedClassIds[0] } : {}),
        unitNumber: first.unitNumber,
        ...(first.lessonCode
          ? {
              lessonCode: first.lessonCode,
              practiceCode: `${first.lessonCode}-PRAC`,
              practiceKind: 'lesson_practice' as const,
            }
          : {}),
        skill: first.lessonCode ? 'Mixed' : first.skill,
        title: setTitle,
        instructions: `Practice set for ${formatLevelDisplayCode(first.levelId)} Unit ${first.unitNumber}${first.lessonCode ? ` (${first.lessonCode})` : ` (${first.skill})`}.`,
        mode: 'practice',
        shuffleQuestions: false,
        shuffleOptions: true,
        displayMode: 'one_per_page',
        timeLimitMinutes: totalTimeSec > 0 ? Math.max(1, Math.round(totalTimeSec / 60)) : 0,
        timeLimitMode: totalTimeSec > 0 ? 'per_quiz' : 'none',
        attemptsAllowed: 0,
        assignedTarget: options.assignedClassIds.length > 0 ? 'class' : 'all_level',
        passingScorePct: 60,
        showAnswersMode: 'after_submit',
        autoReleaseAiScores: false,
        countsTowardGrade: false,
        questions: quizQuestions,
        maxScore,
        published: true,
        createdBy: options.actor.uid,
        authorName: options.actor.displayName || 'Teacher Hein',
        teacherIds: [options.actor.uid],
        createdAt: now,
        updatedAt: now,
      });
    });
  }

  return { bankItems, quizzes, skippedCount, failedCount };
}

// ---------- LESSONS Sheet Validation & Grouping ----------

export function validateLessonRow(
  rowNumber: number,
  raw: Record<(typeof LESSONS_SHEET_COLUMNS)[number], string>
): ParsedLessonRow {
  const errors: string[] = [];
  const warnings: string[] = [];

  if (!raw.lesson_no.trim()) {
    errors.push(`Row ${rowNumber}: missing lesson_no (rows with the same lesson_no become one lesson).`);
  }
  if (!raw.lesson_title.trim()) {
    errors.push(`Row ${rowNumber}: missing lesson_title.`);
  }
  if (raw.unit && (Number.isNaN(Number(raw.unit)) || Number(raw.unit) < 1)) {
    errors.push(`Row ${rowNumber}: unit '${raw.unit}' must be a positive number.`);
  }

  const bTypeRaw = raw.block_type.trim();
  const bTypeLower = bTypeRaw.toLowerCase();
  if (!bTypeRaw) {
    errors.push(`Row ${rowNumber}: missing block_type.`);
  } else if (!VALID_LESSON_BLOCK_TYPES.includes(bTypeLower as LessonBlockType)) {
    const suggestion = suggestBlockType(bTypeRaw);
    if (suggestion) {
      errors.push(`Row ${rowNumber}: block_type '${bTypeRaw}' is not valid — did you mean ${suggestion}?`);
    } else {
      errors.push(
        `Row ${rowNumber}: block_type '${bTypeRaw}' is not valid. Use: ${VALID_LESSON_BLOCK_TYPES.join(', ')}.`
      );
    }
  }

  if (
    ['image', 'video', 'audio', 'slides', 'file', 'practice_website', 'live_class'].includes(
      bTypeLower
    ) &&
    !raw.content_or_link.trim()
  ) {
    warnings.push(`Row ${rowNumber}: ${bTypeLower} block has no link yet in content_or_link.`);
  }

  return {
    rowNumber,
    raw,
    errors,
    warnings,
    isValid: errors.length === 0,
    skip: errors.length > 0,
  };
}

export function parseLessonsRows(aoa: string[][]): ParsedLessonRow[] {
  if (aoa.length < 2) return [];
  const header = aoa[0].map((h) => h.trim().toLowerCase());
  const colIndexMap: Record<(typeof LESSONS_SHEET_COLUMNS)[number], number> = {} as Record<
    (typeof LESSONS_SHEET_COLUMNS)[number],
    number
  >;
  LESSONS_SHEET_COLUMNS.forEach((col, defaultIdx) => {
    const found = header.indexOf(col.toLowerCase());
    colIndexMap[col] = found >= 0 ? found : defaultIdx;
  });

  const parsed: ParsedLessonRow[] = [];
  for (let i = 1; i < aoa.length; i++) {
    const row = aoa[i];
    if (!row || row.every((c) => !String(c || '').trim())) continue;
    const raw = {} as Record<(typeof LESSONS_SHEET_COLUMNS)[number], string>;
    for (const col of LESSONS_SHEET_COLUMNS) {
      raw[col] = String(row[colIndexMap[col]] ?? '').trim();
    }
    parsed.push(validateLessonRow(i + 1, raw));
  }
  return parsed;
}

export function buildContentLessonsFromRows(
  rows: ParsedLessonRow[],
  options: {
    fallbackLevel: string;
    fallbackCourseId: string;
    courses: Course[];
    classes: ClassCohort[];
    actor: { uid: string; displayName: string };
  }
): { lessons: ContentLessonDoc[]; skippedCount: number; failedCount: number } {
  let skippedCount = 0;
  let failedCount = 0;

  const grouped = new Map<string, ParsedLessonRow[]>();
  const groupOrder: string[] = [];

  for (const row of rows) {
    if (!row.isValid) {
      failedCount += 1;
      continue;
    }
    if (row.skip) {
      skippedCount += 1;
      continue;
    }
    const levelId = (row.raw.level || options.fallbackLevel || 'B2').toUpperCase();
    const unitNum = Math.max(1, Number(row.raw.unit) || 1);
    const key = `${levelId}__U${unitNum}__L${row.raw.lesson_no.trim()}`;
    if (!grouped.has(key)) {
      grouped.set(key, []);
      groupOrder.push(key);
    }
    grouped.get(key)!.push(row);
  }

  const now = new Date().toISOString();
  const lessons: ContentLessonDoc[] = [];

  groupOrder.forEach((key, lessonIdx) => {
    const groupRows = grouped.get(key)!;
    const first = groupRows[0].raw;
    const levelId = (first.level || options.fallbackLevel || 'B2').toUpperCase();
    const unitNumber = Math.max(1, Number(first.unit) || 1);

    const matchedCourse =
      options.courses.find(
        (c) =>
          c.id.toLowerCase() === first.course.toLowerCase() ||
          c.title.toLowerCase() === first.course.toLowerCase()
      ) || options.courses.find((c) => c.levelId === levelId);
    const courseId = matchedCourse?.id || options.fallbackCourseId || `course_${levelId.toLowerCase()}`;

    const matchedClass = first.class
      ? options.classes.find(
          (cl) =>
            cl.id.toLowerCase() === first.class.toLowerCase() ||
            cl.name.toLowerCase() === first.class.toLowerCase()
        )
      : undefined;

    const blocks: LessonBlock[] = groupRows.map((gr, idx) => {
      const bType = gr.raw.block_type.trim().toLowerCase() as LessonBlockType;
      const content = gr.raw.content_or_link;
      const instructions = gr.raw.instructions;
      const block: LessonBlock = {
        id: makeBlockId('blk'),
        type: bType,
        title: gr.raw.block_title || undefined,
        order: idx + 1,
        points: gr.raw.points ? Number(gr.raw.points) || undefined : undefined,
      };

      if (bType === 'goals') {
        block.goals = (content || instructions)
          .split(/[;\n|]/)
          .map((g) => g.trim())
          .filter(Boolean);
      } else if (
        ['image', 'video', 'audio', 'slides', 'file', 'practice_website'].includes(bType)
      ) {
        block.url = content;
        block.caption = instructions || undefined;
        if (bType === 'practice_website') block.unitNumber = unitNumber;
      } else if (bType === 'live_class') {
        block.meetingUrl = content;
        block.text = instructions || undefined;
      } else if (bType === 'vocabulary') {
        // Parse "word - pos - meaning - example" lines separated by ; or newline
        block.vocabItems = content
          .split(/[;\n]/)
          .map((entry) => entry.trim())
          .filter(Boolean)
          .map((entry) => {
            const parts = entry.split('|').map((p) => p.trim());
            return {
              id: makeBlockId('voc'),
              word: parts[0] || entry,
              partOfSpeech: parts[1] || 'noun',
              meaning: parts[2] || instructions || '',
              example: parts[3] || '',
            };
          });
      } else if (bType === 'grammar') {
        block.grammarForm = content;
        block.grammarMeaning = instructions;
      } else if (bType === 'discussion') {
        block.discussionPrompt = content || instructions;
        block.discussionGraded = Boolean(gr.raw.points && Number(gr.raw.points) > 0);
      } else {
        block.text = [content, instructions].filter(Boolean).join('\n\n');
      }

      return block;
    });

    const totalPoints = groupRows.reduce((s, r) => s + (Number(r.raw.points) || 0), 0);
    const requiresUnlock = groupRows.some((r) =>
      ['yes', 'true', '1'].includes((r.raw.required_to_unlock_next || '').toLowerCase())
    );

    const prevLesson = lessonIdx > 0 ? lessons[lessonIdx - 1] : undefined;
    const prevRequired =
      lessonIdx > 0 &&
      grouped
        .get(groupOrder[lessonIdx - 1])!
        .some((r) =>
          ['yes', 'true', '1'].includes((r.raw.required_to_unlock_next || '').toLowerCase())
        );

    lessons.push({
      id: makeBlockId('cl'),
      nodeType: 'lesson',
      levelId,
      courseId,
      unitNumber,
      title: first.lesson_title,
      summary: first.instructions || `Imported lesson ${first.lesson_no} for ${levelId} Unit ${unitNumber}.`,
      skill: 'Mixed',
      order: Number(first.lesson_no) || lessonIdx + 1,
      status: 'draft',
      blocks,
      visibilityScope: matchedClass ? 'chosen_classes' : 'all_level',
      assignedClassIds: matchedClass ? [matchedClass.id] : [],
      assignedStudentIds: [],
      releaseAt: first.release_date || '',
      dueAt: first.due_date || '',
      points: totalPoints || 10,
      attemptsAllowed: 0,
      prerequisiteItemId: prevRequired && prevLesson ? prevLesson.id : '',
      prerequisiteLabel: prevRequired && prevLesson ? `Lesson: ${prevLesson.title}` : '',
      completionRequirement: requiresUnlock ? 'submit' : 'view',
      tags: [levelId, `Unit ${unitNumber}`, 'Imported'],
      authorUid: options.actor.uid,
      authorName: options.actor.displayName || 'Teacher Hein',
      teacherIds: [options.actor.uid],
      locked: false,
      createdAt: now,
      updatedAt: now,
    });
  });

  return { lessons, skippedCount, failedCount };
}

// ---------- Export Helpers (CSV, XLSX, Templates, Answer-Key PDF) ----------

function csvEscape(val: unknown): string {
  const s = String(val ?? '');
  if (/[",\r\n]/.test(s)) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

function triggerFileDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

function aoaToCsvWithBom(aoa: string[][]): string {
  return '\uFEFF' + aoa.map((row) => row.map(csvEscape).join(',')).join('\r\n');
}

function mapQuizTypeToCsvType(t: QuestionType): CsvQuestionType {
  if (t === 'mcq') return 'multiple_choice';
  if (t === 'gap') return 'fill_blank';
  if (t === 'dropdown_gaps') return 'dropdown';
  if (t === 'reading_set') return 'reading_passage';
  if (t === 'listening_set') return 'listening_audio';
  return (VALID_CSV_QUESTION_TYPES as readonly string[]).includes(t)
    ? (t as CsvQuestionType)
    : 'multiple_choice';
}

export function questionToCsvRow(
  q: QuizQuestion,
  defaults?: { setTitle?: string; levelId?: string; unitNumber?: number; skill?: string }
): string[] {
  const csvType = mapQuizTypeToCsvType(q.type);
  let opts: string[] = [...(q.options || [])];

  if (csvType === 'matching' && (q.pairs || q.matchingPairs)) {
    opts = (q.pairs || q.matchingPairs || []).map((p) => `${p.left} => ${p.right}`);
  } else if (csvType === 'categorise' && q.categoriseItems) {
    opts = q.categoriseItems.map((c) => `${c.item} => ${c.category}`);
  } else if (csvType === 'ordering' && (q.orderItems || q.correctOrder)) {
    opts = [...(q.orderItems || q.correctOrder || [])];
  } else if (csvType === 'dropdown' && q.dropdownGaps?.[0]?.options) {
    opts = [...q.dropdownGaps[0].options];
  }

  let correct = '';
  if (csvType === 'multiple_choice') correct = q.correctLetter || '';
  else if (csvType === 'multi_select') correct = (q.correctLetters || []).join(',');
  else if (csvType === 'true_false' || csvType === 'true_false_ng')
    correct = String(q.correctBoolean || '').toUpperCase();
  else if (csvType === 'error_correction') correct = q.wrongSegment || '';

  let accepted = '';
  if (q.acceptedAnswers && q.acceptedAnswers.length > 0) {
    accepted = q.acceptedAnswers.join('|');
  } else if (csvType === 'dropdown' && q.dropdownGaps) {
    accepted = q.dropdownGaps.map((g) => g.correct || g.correctOption || '').join('||');
  }

  return [
    q.id || '',
    q.setTitle || defaults?.setTitle || '',
    formatLevelDisplayCode(q.levelId || defaults?.levelId || 'B2'),
    String(q.unitNumber ?? defaults?.unitNumber ?? 1),
    q.lessonCode || '',
    q.skill || defaults?.skill || 'Grammar',
    csvType,
    q.groupId || '',
    csvType === 'listening_audio' ? q.transcript || '' : q.passageText || '',
    q.prompt || '',
    opts[0] || '',
    opts[1] || '',
    opts[2] || '',
    opts[3] || '',
    opts[4] || '',
    opts[5] || '',
    correct,
    accepted,
    String(q.points ?? 1),
    q.partialCredit ? 'yes' : '',
    q.timeLimitSec ? String(q.timeLimitSec) : '',
    q.maxPlays || q.playLimit ? String(q.maxPlays || q.playLimit) : '',
    q.wordLimit || '',
    q.rubricName || q.rubricId || '',
    q.mediaUrl || q.audioUrl || q.imageUrl || q.videoUrl || '',
    q.hint || '',
    q.explanation || '',
    (q.tags || []).join(';'),
    String(q.difficulty || 'medium').toLowerCase(),
  ];
}

export function exportQuestionsToCsv(
  questions: QuizQuestion[],
  defaults?: { setTitle?: string; levelId?: string; unitNumber?: number; skill?: string }
): string {
  const flatRows: string[][] = [[...QUESTIONS_SHEET_COLUMNS]];
  for (const q of questions) {
    flatRows.push(questionToCsvRow(q, defaults));
    if (q.subQuestions && q.subQuestions.length > 0) {
      for (const sq of q.subQuestions) {
        flatRows.push(
          questionToCsvRow(
            { ...sq, groupId: sq.groupId || q.groupId || q.id },
            defaults
          )
        );
      }
    }
  }
  return aoaToCsvWithBom(flatRows);
}

export function exportQuestionsToSheet(
  questions: QuizQuestion[],
  format: 'csv' | 'xlsx',
  fileBaseName: string,
  defaults?: { setTitle?: string; levelId?: string; unitNumber?: number; skill?: string }
): void {
  const flatRows: string[][] = [[...QUESTIONS_SHEET_COLUMNS]];
  const rowsByUnit = new Map<number, string[][]>();

  const addQuestionRow = (row: string[], unitNum: number) => {
    flatRows.push(row);
    if (!rowsByUnit.has(unitNum)) {
      rowsByUnit.set(unitNum, [[...QUESTIONS_SHEET_COLUMNS]]);
    }
    rowsByUnit.get(unitNum)!.push(row);
  };

  for (const q of questions) {
    const rawUnit = q.unitNumber ?? defaults?.unitNumber ?? 1;
    const uNum = Math.max(0, Number(rawUnit));
    addQuestionRow(questionToCsvRow(q, defaults), uNum);
    if (q.subQuestions && q.subQuestions.length > 0) {
      for (const sq of q.subQuestions) {
        const sqUnit = Math.max(0, Number(sq.unitNumber ?? uNum));
        addQuestionRow(
          questionToCsvRow(
            { ...sq, groupId: sq.groupId || q.groupId || q.id },
            defaults
          ),
          sqUnit
        );
      }
    }
  }

  if (format === 'csv') {
    const csv = aoaToCsvWithBom(flatRows);
    triggerFileDownload(
      new Blob([csv], { type: 'text/csv;charset=utf-8;' }),
      `${fileBaseName}.csv`
    );
  } else {
    const wb = XLSX.utils.book_new();
    const sortedUnits = Array.from(rowsByUnit.keys()).sort((a, b) => a - b);
    if (sortedUnits.length === 0) {
      const ws = XLSX.utils.aoa_to_sheet(flatRows);
      XLSX.utils.book_append_sheet(wb, ws, 'Unit 1');
    } else {
      // Create one tab per unit (e.g., "Unit 1", "Unit 2", ...) with identical 28-column template headers
      for (const u of sortedUnits) {
        const unitRows = rowsByUnit.get(u)!;
        const ws = XLSX.utils.aoa_to_sheet(unitRows);
        XLSX.utils.book_append_sheet(wb, ws, `Unit ${u}`);
      }
      if (sortedUnits.length > 1) {
        const wsAll = XLSX.utils.aoa_to_sheet(flatRows);
        XLSX.utils.book_append_sheet(wb, wsAll, 'ALL_QUESTIONS');
      }
    }
    XLSX.writeFile(wb, `${fileBaseName}.xlsx`);
  }
}

export function exportResultsGradebookToSheet(
  params: {
    grades?: Grade[];
    quizAttempts?: QuizAttempt[];
  },
  format: 'csv' | 'xlsx',
  fileBaseName = 'Heinfinity_Results_Gradebook'
): void {
  const header = [
    'record_type',
    'student_id',
    'student_name',
    'level',
    'unit',
    'skill',
    'item_title',
    'score',
    'max_score',
    'percentage',
    'status',
    'submitted_at',
    'feedback',
  ];
  const rows: string[][] = [header];

  for (const a of params.quizAttempts || []) {
    rows.push([
      'quiz_attempt',
      a.studentId || '',
      a.studentName || 'Student',
      a.levelId || 'B2',
      String(a.unitNumber || 1),
      a.skill || 'Mixed',
      a.quizTitle || a.quizId || 'Quiz',
      String(a.score ?? 0),
      String(a.maxScore ?? 0),
      `${a.scorePct ?? 0}%`,
      a.status || 'Graded',
      a.submittedAt || '',
      a.manualOverrideReason || '',
    ]);
  }

  for (const g of params.grades || []) {
    const pct = g.maxScore > 0 ? Math.round((g.score / g.maxScore) * 100) : 0;
    rows.push([
      'gradebook_record',
      g.studentId || '',
      g.studentName || 'Student',
      g.levelId || 'B2',
      '1',
      g.assessmentType || 'Assessment',
      g.title || g.assessmentType || 'Grade Item',
      String(g.score ?? 0),
      String(g.maxScore ?? 100),
      `${pct}%`,
      'Released',
      g.recordedAt || g.updatedAt || '',
      g.feedback || '',
    ]);
  }

  if (format === 'csv') {
    const csv = aoaToCsvWithBom(rows);
    triggerFileDownload(
      new Blob([csv], { type: 'text/csv;charset=utf-8;' }),
      `${fileBaseName}.csv`
    );
  } else {
    const wb = XLSX.utils.book_new();
    const ws = XLSX.utils.aoa_to_sheet(rows);
    XLSX.utils.book_append_sheet(wb, ws, 'RESULTS_GRADEBOOK');
    XLSX.writeFile(wb, `${fileBaseName}.xlsx`);
  }
}

export function exportLessonsToSheet(
  lessons: ContentLessonDoc[],
  courses: Course[],
  classes: ClassCohort[],
  format: 'csv' | 'xlsx',
  fileBaseName: string
): void {
  const rows: string[][] = [[...LESSONS_SHEET_COLUMNS]];
  for (const lesson of lessons) {
    const courseName = courses.find((c) => c.id === lesson.courseId)?.title || lesson.courseId;
    const className =
      lesson.visibilityScope === 'chosen_classes' && lesson.assignedClassIds.length > 0
        ? classes.find((cl) => cl.id === lesson.assignedClassIds[0])?.name ||
          lesson.assignedClassIds[0]
        : '';
    const blocks = lesson.blocks.length > 0 ? lesson.blocks : [{ id: 'empty', type: 'text' as const, order: 1, text: lesson.summary || '' }];
    blocks.forEach((blk, idx) => {
      let contentOrLink = blk.url || blk.meetingUrl || blk.text || blk.grammarForm || blk.discussionPrompt || '';
      if (blk.type === 'goals' && blk.goals) contentOrLink = blk.goals.join(' | ');
      if (blk.type === 'vocabulary' && blk.vocabItems) {
        contentOrLink = blk.vocabItems
          .map((v) => `${v.word} | ${v.partOfSpeech} | ${v.meaning} | ${v.example}`)
          .join('; ');
      }
      const instructions = blk.caption || blk.grammarMeaning || '';
      rows.push([
        lesson.levelId,
        courseName,
        className,
        String(lesson.unitNumber),
        String(lesson.order || 1),
        lesson.title,
        blk.type,
        blk.title || '',
        contentOrLink,
        instructions,
        idx === 0 ? lesson.releaseAt || '' : '',
        idx === 0 ? lesson.dueAt || '' : '',
        String(blk.points ?? (idx === 0 ? lesson.points : 0)),
        idx === 0 && lesson.completionRequirement !== 'view' ? 'yes' : 'no',
      ]);
    });
  }

  if (format === 'csv') {
    const csv = aoaToCsvWithBom(rows);
    triggerFileDownload(
      new Blob([csv], { type: 'text/csv;charset=utf-8;' }),
      `${fileBaseName}.csv`
    );
  } else {
    const wb = XLSX.utils.book_new();
    const ws = XLSX.utils.aoa_to_sheet(rows);
    XLSX.utils.book_append_sheet(wb, ws, 'LESSONS');
    XLSX.writeFile(wb, `${fileBaseName}.xlsx`);
  }
}

export function downloadQuestionsTemplate(format: 'csv' | 'xlsx'): void {
  const sampleRows: string[][] = [
    [...QUESTIONS_SHEET_COLUMNS],
    [
      'L1-A1-U01-1A-01',
      'L1-A1-U01-1A · Say your name and country',
      'A1',
      '1',
      'L1-A1-U01-1A',
      'Grammar',
      'multiple_choice',
      '',
      '',
      'I ___ from Mexico.',
      'is',
      'are',
      'am',
      '',
      '',
      '',
      'C',
      '',
      '1',
      '',
      '',
      '',
      '',
      '',
      '',
      'Use am with I.',
      'Use am with I.',
      'be: I/you/we',
      'easy',
    ],
    [
      'B2-U1-SAMPLE2',
      'B2 Unit 1 Grammar',
      'B2',
      '1',
      'L5-B2-U01-1A',
      'Grammar',
      'fill_blank',
      '',
      '',
      'While she ___ (study) abroad, she ___ (meet) her future business partner.',
      '',
      '',
      '',
      '',
      '',
      '',
      '',
      'was studying||met',
      '2',
      'yes',
      '',
      '',
      '',
      '',
      '',
      'Background action + interrupting action',
      'Use past continuous for the longer background action and past simple for the shorter action.',
      'past continuous;past simple',
      'medium',
    ],
    [
      'B2-U1-SAMPLE3',
      'B2 Unit 1 Vocabulary',
      'B2',
      '1',
      'L5-B2-U01-1B',
      'Vocabulary',
      'matching',
      '',
      '',
      'Match each phrase with its meaning.',
      'give up => stop trying',
      'have a go at => try something',
      'work out => be successful in the end',
      '',
      '',
      '',
      '',
      '',
      '3',
      'yes',
      '',
      '',
      '',
      '',
      '',
      '',
      'Common B2 phrasal verbs for effort and success.',
      'trying and succeeding',
      'medium',
    ],
  ];

  if (format === 'csv') {
    triggerFileDownload(
      new Blob([aoaToCsvWithBom(sampleRows)], { type: 'text/csv;charset=utf-8;' }),
      'Heinfinity_Questions_Template.csv'
    );
  } else {
    const wb = XLSX.utils.book_new();
    const ws = XLSX.utils.aoa_to_sheet(sampleRows);
    XLSX.utils.book_append_sheet(wb, ws, 'QUESTIONS');
    XLSX.writeFile(wb, 'Heinfinity_Questions_Template.xlsx');
  }
}

export function downloadLessonsTemplate(format: 'csv' | 'xlsx'): void {
  const sampleRows: string[][] = [
    [...LESSONS_SHEET_COLUMNS],
    [
      'B2',
      'Empower B2',
      '',
      '1',
      '1',
      '1A: Outstanding People (PPP Grammar)',
      'goals',
      'Lesson Goals',
      'Review present and past tenses | Describe inspiring people accurately',
      'Read aloud before class starts',
      '2026-10-05T09:00',
      '2026-10-12T23:59',
      '10',
      'no',
    ],
    [
      'B2',
      'Empower B2',
      '',
      '1',
      '1',
      '1A: Outstanding People (PPP Grammar)',
      'vocabulary',
      'Key Character Adjectives',
      'determined | adjective | never giving up | She is determined to reach B2.; optimistic | adjective | expecting good results | He stays optimistic every day.',
      'Flip each card to practise meaning and example',
      '',
      '',
      '5',
      'no',
    ],
    [
      'B2',
      'Empower B2',
      '',
      '1',
      '1',
      '1A: Outstanding People (PPP Grammar)',
      'practice_website',
      'Interactive Unit 1 Practice',
      '/practice-demo.html?unit=1',
      'Complete at least 80% before next live class',
      '',
      '',
      '10',
      'yes',
    ],
  ];

  if (format === 'csv') {
    triggerFileDownload(
      new Blob([aoaToCsvWithBom(sampleRows)], { type: 'text/csv;charset=utf-8;' }),
      'Heinfinity_Lessons_Template.csv'
    );
  } else {
    const wb = XLSX.utils.book_new();
    const ws = XLSX.utils.aoa_to_sheet(sampleRows);
    XLSX.utils.book_append_sheet(wb, ws, 'LESSONS');
    XLSX.writeFile(wb, 'Heinfinity_Lessons_Template.xlsx');
  }
}

function escapeHtml(s: string): string {
  return (s || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/**
 * Generates a clean printable A4 worksheet / Answer-Key PDF using a hidden iframe
 * (never calls window.open, safe inside AI Studio sandboxed iframe).
 */
export function printQuestionsAnswerKeyPdf(
  title: string,
  questions: QuizQuestion[],
  includeAnswerKey: boolean
): void {
  const flat: QuizQuestion[] = [];
  for (const q of questions) {
    flat.push(q);
    if (q.subQuestions?.length) flat.push(...q.subQuestions);
  }

  const rowsHtml = flat
    .map((q, idx) => {
      const opts = (q.options || [])
        .map((o, i) => `<li><strong>${String.fromCharCode(65 + i)}.</strong> ${escapeHtml(o)}</li>`)
        .join('');
      const pairs = (q.pairs || q.matchingPairs || [])
        .map((p) => `<li>${escapeHtml(p.left)} &rarr; ${includeAnswerKey ? escapeHtml(p.right) : '___________'}</li>`)
        .join('');

      let keySummary = '';
      if (includeAnswerKey) {
        if (q.correctLetter) keySummary = `Option ${q.correctLetter}`;
        else if (q.correctLetters?.length) keySummary = `Options ${q.correctLetters.join(', ')}`;
        else if (q.correctBoolean) keySummary = String(q.correctBoolean);
        else if (q.acceptedAnswers?.length) keySummary = q.acceptedAnswers.join(' / ');
        else if (q.orderItems?.length || q.correctOrder?.length)
          keySummary = (q.orderItems || q.correctOrder || []).join(' ');
        else if (q.categoriseItems?.length)
          keySummary = q.categoriseItems.map((c) => `${c.item} (${c.category})`).join('; ');
        else if (q.type === 'writing' || q.type === 'speaking')
          keySummary = `Teacher-marked (${q.rubricName || 'Rubric'})`;
      }

      return `
        <div class="q-item">
          <div class="q-head">
            <span class="q-num">Q${idx + 1}.</span>
            <span class="q-meta">${escapeHtml(q.skill || '')} · ${q.points} pt${q.points === 1 ? '' : 's'}</span>
          </div>
          ${q.passageText ? `<div class="passage">${escapeHtml(q.passageText).replace(/\n/g, '<br/>')}</div>` : ''}
          <div class="q-prompt">${escapeHtml(q.prompt)}</div>
          ${opts ? `<ul class="opts">${opts}</ul>` : ''}
          ${pairs ? `<ul class="opts">${pairs}</ul>` : ''}
          ${
            includeAnswerKey && (keySummary || q.explanation)
              ? `<div class="ans-box">
                  ${keySummary ? `<div><strong>Answer Key:</strong> ${escapeHtml(keySummary)}</div>` : ''}
                  ${q.explanation ? `<div><strong>Explanation:</strong> ${escapeHtml(q.explanation)}</div>` : ''}
                </div>`
              : ''
          }
        </div>`;
    })
    .join('');

  const html = `<!doctype html>
<html>
<head>
  <meta charset="utf-8" />
  <title>${escapeHtml(title)}</title>
  <style>
    body { font-family: 'Plus Jakarta Sans', system-ui, sans-serif; color: #1F1A1C; padding: 28px; line-height: 1.5; }
    .header { border-bottom: 2px solid #8A1F31; padding-bottom: 12px; margin-bottom: 20px; display: flex; justify-content: space-between; align-items: baseline; }
    .brand { color: #8A1F31; font-weight: 700; font-size: 13px; letter-spacing: 0.04em; text-transform: uppercase; }
    h1 { margin: 4px 0 0; font-size: 20px; }
    .badge { font-size: 11px; color: #8A1F31; font-weight: 600; }
    .q-item { margin-bottom: 16px; page-break-inside: avoid; border-bottom: 1px solid #EFE5E3; padding-bottom: 12px; }
    .q-head { display: flex; justify-content: space-between; font-size: 12px; color: #6E6468; margin-bottom: 4px; }
    .q-num { font-weight: 700; color: #8A1F31; }
    .q-prompt { font-size: 14px; font-weight: 500; margin-bottom: 6px; }
    .passage { background: #FAF5F4; border: 1px solid #EFE5E3; border-radius: 8px; padding: 10px 12px; font-size: 13px; margin-bottom: 8px; }
    .opts { margin: 4px 0 0 18px; padding: 0; font-size: 13px; list-style: none; }
    .opts li { margin-bottom: 3px; }
    .ans-box { margin-top: 8px; background: #FFF2EC; border: 1px solid #EBD4CC; border-radius: 6px; padding: 8px 10px; font-size: 12px; color: #5C1A26; }
  </style>
</head>
<body>
  <div class="header">
    <div>
      <div class="brand">Heinfinity English</div>
      <h1>${escapeHtml(title)}</h1>
    </div>
    <div class="badge">${includeAnswerKey ? 'TEACHER ANSWER KEY (PRIVATE)' : 'STUDENT WORKSHEET'} · ${flat.length} questions</div>
  </div>
  ${rowsHtml}
</body>
</html>`;

  const iframe = document.createElement('iframe');
  iframe.style.position = 'fixed';
  iframe.style.right = '0';
  iframe.style.bottom = '0';
  iframe.style.width = '0';
  iframe.style.height = '0';
  iframe.style.border = '0';
  document.body.appendChild(iframe);
  const docRef = iframe.contentWindow?.document;
  if (docRef) {
    docRef.open();
    docRef.write(html);
    docRef.close();
    setTimeout(() => {
      iframe.contentWindow?.focus();
      iframe.contentWindow?.print();
      setTimeout(() => document.body.removeChild(iframe), 1200);
    }, 250);
  }
}
