import Papa from 'papaparse';
import {
  collection,
  doc,
  getDoc,
  getDocs,
  query,
  setDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import { db } from '../firebase/config';
import {
  CategoriseItem,
  ClassCohort,
  ContentLessonDoc,
  Course,
  LessonBlock,
  LessonItem,
  Level,
  MatchingPair,
  QuestionBankItem,
  QuestionDifficulty,
  QuestionSkill,
  QuestionType,
  Quiz,
  QuizQuestion,
  SeedStatusDoc,
  Unit,
} from '../types/hq';
import {
  computeQuizMaxPoints,
  formatLevelDisplayCode,
  normalizeLevelId,
  normalizeQuestionType,
} from '../utils/quizEngine';
import { getMyanmarTodayIso } from '../utils/myanmar';
import { stripUndefinedDeep } from './firestoreService';

export const SEED_CSV_PATHS = {
  empowerStructure: '/seed/empower_structure.csv',
  lessonPractice: '/seed/lesson_practice_all_levels.csv',
  b2UnitBank: '/seed/b2_unit_bank.csv',
} as const;

export const STARTER_SEED_VERSION = 1;

export interface EmpowerStructureRow {
  level_no: string;
  level_code: string;
  level_name: string;
  course_name: string;
  cefr: string;
  unit_no: string;
  unit_name: string;
  lesson_code: string;
  lesson_id: string;
  lesson_name: string;
  lesson_type: string;
  counts_as_class_day: string;
  day_no: string;
  objective: string;
  grammar: string;
  vocabulary: string;
  pronunciation: string;
  everyday_english_or_writing: string;
  framework: string;
}

export interface RawPracticeCsvRow {
  question_id?: string;
  set_title?: string;
  level?: string;
  unit?: string;
  lesson_code?: string;
  skill?: string;
  type?: string;
  group_id?: string;
  passage_or_transcript?: string;
  question?: string;
  option_A?: string;
  option_B?: string;
  option_C?: string;
  option_D?: string;
  option_E?: string;
  option_F?: string;
  correct?: string;
  accepted_answers?: string;
  points?: string;
  partial_credit?: string;
  time_limit_sec?: string;
  max_plays?: string;
  word_limit?: string;
  rubric?: string;
  media_url?: string;
  hint?: string;
  explanation?: string;
  tags?: string;
  difficulty?: string;
}

export interface ParsedStarterBundle {
  levels: Level[];
  courses: Course[];
  units: Unit[];
  contentLessons: ContentLessonDoc[];
  lessonItems: LessonItem[];
  lessonPracticeQuestions: QuestionBankItem[];
  lessonPracticeQuizzes: Quiz[];
  b2BankQuestions: QuestionBankItem[];
  b2ReviewQuizzes: Quiz[];
  countsByLevel: Record<string, { lessons: number; lessonQuestions: number; unitBankQuestions: number }>;
}

export interface StarterSeedProgress {
  phase: 'checking' | 'fetching' | 'parsing' | 'writing' | 'done' | 'error';
  label: string;
  completed: number;
  total: number;
  detail?: string;
}

const LEVEL_DEFAULT_PRICING: Record<string, { durationWeeks: number; priceMmk: number; schedule: string }> = {
  A1: { durationWeeks: 12, priceMmk: 150000, schedule: 'Mon/Wed · 6:00 PM MMT' },
  A2: { durationWeeks: 14, priceMmk: 165000, schedule: 'Tue/Thu · 6:00 PM MMT' },
  B1: { durationWeeks: 14, priceMmk: 180000, schedule: 'Mon/Wed · 7:00 PM MMT' },
  B1P: { durationWeeks: 12, priceMmk: 190000, schedule: 'Tue/Thu · 7:00 PM MMT' },
  B2: { durationWeeks: 12, priceMmk: 210000, schedule: 'Tue/Thu · 7:00 PM MMT' },
  C1: { durationWeeks: 12, priceMmk: 240000, schedule: 'Sat/Sun · 7:00 PM MMT' },
};

const SKILL_SLUG_MAP: Record<string, string> = {
  Grammar: 'GRAMMAR',
  Vocabulary: 'VOCAB',
  Pronunciation: 'PRONUNCIATION',
  Communication: 'COMMUNICATION',
  Reading: 'READING',
  Writing: 'WRITING',
  Speaking: 'SPEAKING',
  Listening: 'LISTENING',
  Mixed: 'MIXED',
};

function cleanStr(val: unknown): string {
  return String(val ?? '').trim();
}

function normalizeSkill(raw?: string): QuestionSkill {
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
  return map[cleanStr(raw).toLowerCase()] || 'Grammar';
}

function normalizeDifficulty(raw?: string): QuestionDifficulty {
  const l = cleanStr(raw).toLowerCase();
  if (l === 'easy') return 'easy';
  if (l === 'hard') return 'hard';
  return 'medium';
}

function parseCsvText<T>(csvText: string): T[] {
  const cleaned = csvText.replace(/^\uFEFF/, '');
  const parsed = Papa.parse<T>(cleaned, {
    header: true,
    skipEmptyLines: 'greedy',
    transformHeader: (h) => h.replace(/^\uFEFF/, '').trim(),
  });
  return (parsed.data || []).filter((row) =>
    Object.values(row as Record<string, unknown>).some((v) => cleanStr(v).length > 0)
  );
}

function convertCsvRowToQuestionBankItem(
  row: RawPracticeCsvRow,
  actor: { uid: string; displayName: string },
  passageByGroup: Map<string, { passageText: string; mediaUrl: string; maxPlays?: number }>,
  now: string
): QuestionBankItem | null {
  const qId = cleanStr(row.question_id).replace(/[^a-zA-Z0-9_-]/g, '_');
  if (!qId) return null;

  const rawType = cleanStr(row.type).toLowerCase();
  const normType = normalizeQuestionType(rawType || 'multiple_choice');
  const levelId = normalizeLevelId(row.level || 'B2');
  const rawUnit = cleanStr(row.unit);
  const unitNumber = rawUnit !== '' && !Number.isNaN(Number(rawUnit)) ? Math.max(0, Number(rawUnit)) : 1;
  const lessonCode = cleanStr(row.lesson_code) || undefined;
  const skill = normalizeSkill(row.skill);
  const options = [
    cleanStr(row.option_A),
    cleanStr(row.option_B),
    cleanStr(row.option_C),
    cleanStr(row.option_D),
    cleanStr(row.option_E),
    cleanStr(row.option_F),
  ].filter(Boolean);

  const correctRaw = cleanStr(row.correct);
  const acceptedRaw = cleanStr(row.accepted_answers);
  const points = Math.max(0, Number(row.points) || (normType === 'poll' ? 0 : 1));
  const partialCredit = ['yes', 'true', '1'].includes(cleanStr(row.partial_credit).toLowerCase());
  const timeLimitSec = cleanStr(row.time_limit_sec) ? Math.max(0, Number(row.time_limit_sec) || 0) : undefined;
  const maxPlays = cleanStr(row.max_plays) ? Math.max(0, Number(row.max_plays) || 0) : undefined;
  const groupId = cleanStr(row.group_id) || undefined;
  const groupParent = groupId ? passageByGroup.get(groupId) : undefined;

  let qType: QuestionType = normType;
  if (rawType === 'true_false_ng') qType = 'true_false_ng';

  const tags = cleanStr(row.tags)
    ? cleanStr(row.tags)
        .split(/[;,]/)
        .map((t) => t.trim())
        .filter(Boolean)
        .slice(0, 20)
    : [];

  const passageOrTranscript = cleanStr(row.passage_or_transcript);

  const item: QuestionBankItem = {
    id: qId,
    type: qType,
    prompt: cleanStr(row.question) || (rawType === 'reading_passage' ? 'Read the text and answer the questions.' : ''),
    points,
    partialCredit,
    ...(timeLimitSec ? { timeLimitSec } : {}),
    ...(maxPlays || groupParent?.maxPlays ? { maxPlays: maxPlays ?? groupParent?.maxPlays, playLimit: maxPlays ?? groupParent?.maxPlays } : {}),
    ...(cleanStr(row.word_limit) ? { wordLimit: cleanStr(row.word_limit) } : {}),
    ...(cleanStr(row.rubric) ? { rubricName: cleanStr(row.rubric).slice(0, 140) } : {}),
    ...(cleanStr(row.media_url) || groupParent?.mediaUrl ? { mediaUrl: cleanStr(row.media_url) || groupParent?.mediaUrl } : {}),
    ...(cleanStr(row.hint) ? { hint: cleanStr(row.hint).slice(0, 600) } : {}),
    ...(cleanStr(row.explanation) ? { explanation: cleanStr(row.explanation).slice(0, 2000) } : {}),
    tags,
    difficulty: normalizeDifficulty(row.difficulty),
    skill,
    levelId,
    unitNumber,
    ...(lessonCode ? { lessonCode } : {}),
    setTitle: cleanStr(row.set_title) || `${formatLevelDisplayCode(levelId)} Unit ${unitNumber} ${skill}`,
    ...(groupId ? { groupId } : {}),
    ...(rawType === 'reading_passage'
      ? { passageText: passageOrTranscript }
      : groupParent?.passageText
        ? { passageText: groupParent.passageText }
        : {}),
    ...(rawType === 'listening_audio' && passageOrTranscript ? { transcript: passageOrTranscript } : {}),
    authorUid: actor.uid,
    authorName: actor.displayName || 'Teacher Hein',
    status: 'Approved',
    starterBank: true,
    createdAt: now,
    updatedAt: now,
  };

  if (normType === 'mcq') {
    item.options = options;
    item.correctLetter = (correctRaw.toUpperCase() || 'A') as QuizQuestion['correctLetter'];
  } else if (normType === 'multi_select') {
    item.options = options;
    item.correctLetters = correctRaw
      .split(/[,;|]/)
      .map((s) => s.trim().toUpperCase())
      .filter(Boolean);
  } else if (normType === 'true_false') {
    item.includeNotGiven = rawType === 'true_false_ng' || correctRaw.toUpperCase() === 'NOT GIVEN';
    const up = correctRaw.toUpperCase();
    item.correctBoolean = up === 'FALSE' ? 'FALSE' : up === 'NOT GIVEN' ? 'NOT GIVEN' : 'TRUE';
  } else if (normType === 'fill_blank' || normType === 'word_formation' || normType === 'short_answer') {
    const rawAns = acceptedRaw || correctRaw;
    if (rawAns.includes('||')) {
      item.acceptedAnswers = [rawAns];
      item.partialCredit = true;
    } else if (rawAns) {
      item.acceptedAnswers = rawAns.split('|').map((a) => a.trim()).filter(Boolean);
    } else {
      item.acceptedAnswers = [];
    }
    item.ignoreCaseAndSpaces = true;
    if (normType === 'word_formation') {
      const m = item.prompt.match(/\(([A-Z\s-]+)\)\s*$/);
      if (m) item.baseWord = m[1].trim();
    }
  } else if (normType === 'error_correction') {
    if (correctRaw) item.wrongSegment = correctRaw;
    item.acceptedAnswers = acceptedRaw ? acceptedRaw.split('|').map((a) => a.trim()).filter(Boolean) : [];
    item.ignoreCaseAndSpaces = true;
  } else if (normType === 'matching') {
    const pairs: MatchingPair[] = options
      .map((entry) => {
        const [left, ...rest] = entry.split('=>');
        return { left: (left || '').trim(), right: rest.join('=>').trim() };
      })
      .filter((p) => p.left && p.right);
    item.pairs = pairs;
    item.matchingPairs = pairs;
    item.partialCredit = true;
  } else if (normType === 'categorise') {
    const cItems: CategoriseItem[] = options
      .map((entry) => {
        const [it, ...rest] = entry.split('=>');
        return { item: (it || '').trim(), category: rest.join('=>').trim() };
      })
      .filter((c) => c.item && c.category);
    item.categoriseItems = cItems;
    item.categories = Array.from(new Set(cItems.map((c) => c.category)));
    item.partialCredit = true;
  } else if (normType === 'ordering') {
    item.orderItems = options;
    item.correctOrder = options;
  } else if (normType === 'speaking') {
    item.speakSeconds = timeLimitSec || 90;
    item.prepSeconds = 30;
  }

  return item;
}

function buildLessonBlocksFromStructure(row: EmpowerStructureRow, practiceSetId: string): LessonBlock[] {
  const blocks: LessonBlock[] = [];
  let order = 1;

  if (cleanStr(row.objective)) {
    blocks.push({
      id: `blk_${row.lesson_id}_goals`,
      type: 'goals',
      title: 'Lesson objective',
      stageLabel: 'Lead-in',
      order: order++,
      goals: [cleanStr(row.objective)],
    });
  }

  if (cleanStr(row.grammar)) {
    blocks.push({
      id: `blk_${row.lesson_id}_gram`,
      type: 'grammar',
      title: 'Grammar focus',
      stageLabel: 'Clarification',
      order: order++,
      grammarForm: cleanStr(row.grammar),
      grammarMeaning: cleanStr(row.objective),
    });
  }

  if (cleanStr(row.vocabulary)) {
    blocks.push({
      id: `blk_${row.lesson_id}_voc`,
      type: 'text',
      title: 'Vocabulary focus',
      stageLabel: 'Language focus',
      order: order++,
      text: cleanStr(row.vocabulary),
    });
  }

  if (cleanStr(row.pronunciation)) {
    blocks.push({
      id: `blk_${row.lesson_id}_pron`,
      type: 'text',
      title: 'Pronunciation focus',
      stageLabel: 'Pronunciation',
      order: order++,
      text: cleanStr(row.pronunciation),
    });
  }

  if (cleanStr(row.everyday_english_or_writing)) {
    blocks.push({
      id: `blk_${row.lesson_id}_comm`,
      type: 'text',
      title: 'Everyday English & Writing',
      stageLabel: 'Skills focus',
      order: order++,
      text: cleanStr(row.everyday_english_or_writing),
    });
  }

  blocks.push({
    id: `blk_${row.lesson_id}_prac`,
    type: 'quiz',
    title: `${row.lesson_id} · Lesson Practice (10 questions)`,
    stageLabel: 'Controlled practice',
    order: order++,
    quizId: practiceSetId,
    points: 10,
  });

  return blocks;
}

/**
 * Pure parser that converts the 3 CSV texts (Empower structure, Lesson practice, B2 unit bank)
 * into structured domain entities ready for either Demo Sandbox hydration or Firestore batch writes.
 */
export function parseStarterBundleFromCsvTexts(
  texts: {
    empowerStructureCsv: string;
    lessonPracticeCsv: string;
    b2UnitBankCsv: string;
  },
  actor: { uid: string; displayName: string } = { uid: 'seed_owner', displayName: 'Teacher Hein' }
): ParsedStarterBundle {
  const now = new Date().toISOString();
  const structureRows = parseCsvText<EmpowerStructureRow>(texts.empowerStructureCsv);
  const lessonPracticeRows = parseCsvText<RawPracticeCsvRow>(texts.lessonPracticeCsv);
  const b2Rows = parseCsvText<RawPracticeCsvRow>(texts.b2UnitBankCsv);

  // 1. Levels, Courses, Units, ContentLessons & LessonItems from empower_structure.csv
  const levelMap = new Map<string, Level>();
  const courseMap = new Map<string, Course>();
  const unitMap = new Map<string, Unit>();
  const unitMaxByLevel = new Map<string, number>();
  const contentLessons: ContentLessonDoc[] = [];
  const lessonItems: LessonItem[] = [];
  const countsByLevel: Record<string, { lessons: number; lessonQuestions: number; unitBankQuestions: number }> = {};

  const ensureLevelCount = (lvlId: string) => {
    if (!countsByLevel[lvlId]) {
      countsByLevel[lvlId] = { lessons: 0, lessonQuestions: 0, unitBankQuestions: 0 };
    }
    return countsByLevel[lvlId];
  };

  structureRows.forEach((row, idx) => {
    const levelId = normalizeLevelId(row.level_code || row.cefr);
    const displayCode = formatLevelDisplayCode(levelId);
    const levelOrder = Math.max(1, Number(row.level_no) || 1);
    const unitNum = Math.max(0, Number(row.unit_no) || 0);
    const courseId = `course_${levelId.toLowerCase()}`;
    const lessonId = cleanStr(row.lesson_id);
    if (!lessonId) return;

    unitMaxByLevel.set(levelId, Math.max(unitMaxByLevel.get(levelId) || 0, unitNum));

    if (!levelMap.has(levelId)) {
      levelMap.set(levelId, {
        id: levelId,
        code: displayCode,
        name: cleanStr(row.level_name) || `Level ${levelOrder} · ${displayCode}`,
        description: `${cleanStr(row.course_name) || `Cambridge Empower 2nd Edition · ${displayCode}`} structured curriculum with automatic lesson practice.`,
        order: levelOrder,
        unitCount: 10,
        published: true,
      });
    }

    if (!courseMap.has(courseId)) {
      const pricing = LEVEL_DEFAULT_PRICING[levelId] || LEVEL_DEFAULT_PRICING.B2;
      courseMap.set(courseId, {
        id: courseId,
        levelId,
        title: cleanStr(row.course_name) || `Cambridge Empower 2nd Edition · ${displayCode}`,
        courseType: 'Group',
        durationWeeks: pricing.durationWeeks,
        priceMmk: pricing.priceMmk,
        pricePlanType: 'Per Course',
        scheduleSummary: pricing.schedule,
        description: `Complete ${cleanStr(row.level_name)} course using Cambridge Empower 2nd Edition with auto-graded practice for every lesson.`,
        published: true,
      });
    }

    const unitDocId = `${levelId}_U${unitNum}`;
    if (!unitMap.has(unitDocId)) {
      const unitTitleRaw = cleanStr(row.unit_name);
      const strippedTopic = unitTitleRaw
        .replace(/^Unit\s*\d+\s*[:·\-–—]\s*/i, '')
        .replace(/^Unit\s*\d+\s*[:·\-–—]\s*/i, '')
        .replace(/^Unit\s*\d+\s*/i, '')
        .trim();
      const formattedUnitTitle =
        unitNum === 0
          ? strippedTopic || 'Welcome'
          : strippedTopic
            ? `Unit ${unitNum} · ${strippedTopic}`
            : `Unit ${unitNum}`;
      unitMap.set(unitDocId, {
        id: unitDocId,
        levelId,
        unitNumber: unitNum,
        title: formattedUnitTitle.slice(0, 160),
        summary: cleanStr(row.objective).slice(0, 500),
        published: true,
      });
    }

    const practiceSetId = `${lessonId}-PRAC`;
    const lessonName = cleanStr(row.lesson_name) || cleanStr(row.lesson_code);
    const fullTitle = `${lessonId} · ${lessonName}`.slice(0, 180);
    const dayNo = Number(row.day_no) || 0;
    const countsAsClassDay = cleanStr(row.counts_as_class_day).toLowerCase() === 'yes';

    const skill: QuestionSkill = cleanStr(row.lesson_type).toLowerCase().includes('writing')
      ? 'Writing'
      : cleanStr(row.lesson_type).toLowerCase().includes('everyday')
        ? 'Communication'
        : 'Mixed';

    contentLessons.push({
      id: lessonId,
      nodeType: 'lesson',
      levelId,
      courseId,
      unitNumber: unitNum,
      lessonCode: lessonId,
      shortLessonCode: cleanStr(row.lesson_code),
      lessonType: cleanStr(row.lesson_type),
      countsAsClassDay,
      ...(dayNo > 0 ? { dayNo } : {}),
      ...(cleanStr(row.objective) ? { objective: cleanStr(row.objective).slice(0, 400) } : {}),
      ...(cleanStr(row.grammar) ? { grammar: cleanStr(row.grammar).slice(0, 400) } : {}),
      ...(cleanStr(row.vocabulary) ? { vocabulary: cleanStr(row.vocabulary).slice(0, 400) } : {}),
      ...(cleanStr(row.pronunciation) ? { pronunciation: cleanStr(row.pronunciation).slice(0, 400) } : {}),
      ...(cleanStr(row.everyday_english_or_writing)
        ? { everydayEnglishOrWriting: cleanStr(row.everyday_english_or_writing).slice(0, 400) }
        : {}),
      ...(cleanStr(row.framework) ? { framework: cleanStr(row.framework).slice(0, 80) } : {}),
      practiceSetId,
      title: fullTitle,
      summary: cleanStr(row.objective).slice(0, 600),
      skill,
      order: idx + 1,
      status: 'published',
      blocks: buildLessonBlocksFromStructure(row, practiceSetId),
      visibilityScope: 'all_level',
      assignedClassIds: [],
      assignedStudentIds: [],
      points: 10,
      attemptsAllowed: 0,
      completionRequirement: 'view',
      tags: [displayCode, `Unit ${unitNum}`, cleanStr(row.lesson_code)].filter(Boolean),
      authorUid: actor.uid,
      authorName: actor.displayName || 'Teacher Hein',
      teacherIds: [actor.uid],
      locked: false,
      createdAt: now,
      updatedAt: now,
    });

    lessonItems.push({
      id: `li_${lessonId}`,
      levelId,
      unitNumber: unitNum,
      scope: 'level',
      topic: cleanStr(row.unit_name).slice(0, 120),
      title: fullTitle,
      type: 'Quiz',
      url: `/app/practice?set=${practiceSetId}`,
      instructions: cleanStr(row.objective).slice(0, 2000),
      order: idx + 1,
      published: true,
      createdBy: actor.uid,
      lessonCode: lessonId,
      shortLessonCode: cleanStr(row.lesson_code),
      lessonType: cleanStr(row.lesson_type),
      countsAsClassDay,
      ...(dayNo > 0 ? { dayNo } : {}),
      ...(cleanStr(row.objective) ? { objective: cleanStr(row.objective).slice(0, 400) } : {}),
      ...(cleanStr(row.grammar) ? { grammar: cleanStr(row.grammar).slice(0, 400) } : {}),
      ...(cleanStr(row.vocabulary) ? { vocabulary: cleanStr(row.vocabulary).slice(0, 400) } : {}),
      ...(cleanStr(row.pronunciation) ? { pronunciation: cleanStr(row.pronunciation).slice(0, 400) } : {}),
      ...(cleanStr(row.everyday_english_or_writing)
        ? { everydayEnglishOrWriting: cleanStr(row.everyday_english_or_writing).slice(0, 400) }
        : {}),
      ...(cleanStr(row.framework) ? { framework: cleanStr(row.framework).slice(0, 80) } : {}),
      practiceSetId,
    });

    ensureLevelCount(levelId).lessons += 1;
  });

  // Update unitCount on each level accurately
  levelMap.forEach((lvl, id) => {
    lvl.unitCount = Math.max(1, unitMaxByLevel.get(id) || lvl.unitCount);
  });

  // 2. Lesson Practice Sets (2,530 questions -> 253 sets)
  const lpPassages = new Map<string, { passageText: string; mediaUrl: string; maxPlays?: number }>();
  for (const r of lessonPracticeRows) {
    const gid = cleanStr(r.group_id);
    const t = cleanStr(r.type).toLowerCase();
    if (gid && (t === 'reading_passage' || t === 'listening_audio')) {
      lpPassages.set(gid, {
        passageText: cleanStr(r.passage_or_transcript),
        mediaUrl: cleanStr(r.media_url),
        maxPlays: cleanStr(r.max_plays) ? Number(r.max_plays) || undefined : undefined,
      });
    }
  }

  const lessonPracticeQuestions: QuestionBankItem[] = [];
  const lessonGroups = new Map<string, QuestionBankItem[]>();
  const lessonGroupOrder: string[] = [];

  for (const row of lessonPracticeRows) {
    const q = convertCsvRowToQuestionBankItem(row, actor, lpPassages, now);
    if (!q) continue;
    lessonPracticeQuestions.push(q);
    ensureLevelCount(q.levelId).lessonQuestions += 1;

    const code = q.lessonCode || `${q.levelId}-U${String(q.unitNumber).padStart(2, '0')}`;
    if (!lessonGroups.has(code)) {
      lessonGroups.set(code, []);
      lessonGroupOrder.push(code);
    }
    lessonGroups.get(code)!.push(q);
  }

  const lessonPracticeQuizzes: Quiz[] = lessonGroupOrder.map((lessonCode) => {
    const items = lessonGroups.get(lessonCode)!;
    const first = items[0];
    const practiceId = `${lessonCode}-PRAC`;
    const maxScore = Math.max(1, computeQuizMaxPoints(items));
    return {
      id: practiceId,
      levelId: first.levelId,
      unitNumber: first.unitNumber,
      lessonCode,
      practiceCode: practiceId,
      practiceKind: 'lesson_practice',
      starterBank: true,
      skill: 'Mixed',
      title: (first.setTitle || `${lessonCode} · Lesson Practice`).slice(0, 180),
      instructions: `Automatic 10-question practice for lesson ${lessonCode} (${formatLevelDisplayCode(first.levelId)} Unit ${first.unitNumber}).`,
      mode: 'practice',
      shuffleQuestions: false,
      shuffleOptions: true,
      displayMode: 'one_per_page',
      timeLimitMode: 'none',
      timeLimitMinutes: 0,
      attemptsAllowed: 0,
      assignedTarget: 'all_level',
      passingScorePct: 60,
      showAnswersMode: 'after_submit',
      autoReleaseAiScores: false,
      countsTowardGrade: false,
      resultsReleased: true,
      status: 'Published',
      questions: items,
      maxScore,
      teacherIds: [actor.uid],
      published: true,
      createdBy: actor.uid,
      authorName: actor.displayName || 'Teacher Hein',
      createdAt: now,
      updatedAt: now,
    };
  });

  // 3. B2 Unit Bank (500 questions -> 70 Unit review practice sets)
  const b2Passages = new Map<string, { passageText: string; mediaUrl: string; maxPlays?: number }>();
  for (const r of b2Rows) {
    const gid = cleanStr(r.group_id);
    const t = cleanStr(r.type).toLowerCase();
    if (gid && (t === 'reading_passage' || t === 'listening_audio')) {
      b2Passages.set(gid, {
        passageText: cleanStr(r.passage_or_transcript),
        mediaUrl: cleanStr(r.media_url),
        maxPlays: cleanStr(r.max_plays) ? Number(r.max_plays) || undefined : undefined,
      });
    }
  }

  const b2BankQuestions: QuestionBankItem[] = [];
  const b2Groups = new Map<string, QuestionBankItem[]>();
  const b2GroupOrder: string[] = [];

  for (const row of b2Rows) {
    const q = convertCsvRowToQuestionBankItem(row, actor, b2Passages, now);
    if (!q) continue;
    b2BankQuestions.push(q);
    ensureLevelCount(q.levelId).unitBankQuestions += 1;

    const unitPad = String(q.unitNumber).padStart(2, '0');
    const skillSlug = SKILL_SLUG_MAP[q.skill] || q.skill.toUpperCase();
    const setId = `L5-B2-U${unitPad}-PRAC-${skillSlug}`;
    if (!b2Groups.has(setId)) {
      b2Groups.set(setId, []);
      b2GroupOrder.push(setId);
    }
    b2Groups.get(setId)!.push(q);
  }

  const b2ReviewQuizzes: Quiz[] = b2GroupOrder.map((setId) => {
    const items = b2Groups.get(setId)!;
    const first = items[0];
    // For reading sets with passage header rows, keep the passage header + sub-questions cleanly
    const maxScore = Math.max(1, computeQuizMaxPoints(items));
    return {
      id: setId,
      levelId: first.levelId,
      unitNumber: first.unitNumber,
      practiceCode: setId,
      practiceKind: 'unit_review',
      starterBank: true,
      skill: first.skill,
      title: (first.setTitle || `B2 Unit ${first.unitNumber} ${first.skill}`).slice(0, 180),
      instructions: `Unit ${first.unitNumber} ${first.skill} review practice for B2 Upper-Intermediate.`,
      mode: 'practice',
      shuffleQuestions: false,
      shuffleOptions: true,
      displayMode: 'one_per_page',
      timeLimitMode: 'none',
      timeLimitMinutes: 0,
      attemptsAllowed: 0,
      assignedTarget: 'all_level',
      passingScorePct: 60,
      showAnswersMode: 'after_submit',
      autoReleaseAiScores: false,
      countsTowardGrade: false,
      resultsReleased: true,
      status: 'Published',
      questions: items,
      maxScore,
      teacherIds: [actor.uid],
      published: true,
      createdBy: actor.uid,
      authorName: actor.displayName || 'Teacher Hein',
      createdAt: now,
      updatedAt: now,
    };
  });

  return {
    levels: Array.from(levelMap.values()).sort((a, b) => a.order - b.order),
    courses: Array.from(courseMap.values()),
    units: Array.from(unitMap.values()).sort((a, b) =>
      a.levelId === b.levelId ? a.unitNumber - b.unitNumber : a.levelId.localeCompare(b.levelId)
    ),
    contentLessons,
    lessonItems,
    lessonPracticeQuestions,
    lessonPracticeQuizzes,
    b2BankQuestions,
    b2ReviewQuizzes,
    countsByLevel,
  };
}

let cachedCsvTextsPromise: Promise<{
  empowerStructureCsv: string;
  lessonPracticeCsv: string;
  b2UnitBankCsv: string;
}> | null = null;
const cachedBundleByActor = new Map<string, ParsedStarterBundle>();

/**
 * Fetches all 3 static CSV files from `/seed/*.csv` at runtime (memoized raw texts)
 * and parses them for the given actor so authorUid/teacherIds always match the caller.
 */
export async function loadStaticStarterBundle(
  actor?: { uid: string; displayName: string }
): Promise<ParsedStarterBundle> {
  const actorKey = `${actor?.uid || 'seed_owner'}::${actor?.displayName || 'Teacher Hein'}`;
  const existing = cachedBundleByActor.get(actorKey);
  if (existing) return existing;

  if (!cachedCsvTextsPromise) {
    cachedCsvTextsPromise = (async () => {
      const [structRes, pracRes, b2Res] = await Promise.all([
        fetch(SEED_CSV_PATHS.empowerStructure),
        fetch(SEED_CSV_PATHS.lessonPractice),
        fetch(SEED_CSV_PATHS.b2UnitBank),
      ]);
      if (!structRes.ok || !pracRes.ok || !b2Res.ok) {
        cachedCsvTextsPromise = null;
        throw new Error(
          `Unable to load starter CSV files from /seed/ (status: ${structRes.status}, ${pracRes.status}, ${b2Res.status}).`
        );
      }
      const [empowerStructureCsv, lessonPracticeCsv, b2UnitBankCsv] = await Promise.all([
        structRes.text(),
        pracRes.text(),
        b2Res.text(),
      ]);
      return { empowerStructureCsv, lessonPracticeCsv, b2UnitBankCsv };
    })();
  }

  const csvTexts = await cachedCsvTextsPromise;
  const parsed = parseStarterBundleFromCsvTexts(csvTexts, actor);
  cachedBundleByActor.set(actorKey, parsed);
  return parsed;
}

export function clearStarterBundleCache(): void {
  cachedCsvTextsPromise = null;
  cachedBundleByActor.clear();
}

// ==========================================
// Schedule-Based Practice Release Date Helper (Section 0e & Section 5)
// ==========================================

const WEEKDAY_MAP: Record<string, number> = {
  sun: 0,
  sunday: 0,
  mon: 1,
  monday: 1,
  tue: 2,
  tues: 2,
  tuesday: 2,
  wed: 3,
  wednesday: 3,
  thu: 4,
  thur: 4,
  thurs: 4,
  thursday: 4,
  fri: 5,
  friday: 5,
  sat: 6,
  saturday: 6,
};

function parseIsoDateUtc(isoDate: string): Date | null {
  const parts = (isoDate || '').slice(0, 10).split('-').map(Number);
  if (parts.length !== 3 || parts.some(Number.isNaN)) return null;
  return new Date(Date.UTC(parts[0], parts[1] - 1, parts[2]));
}

function formatUtcIsoDate(dt: Date): string {
  return dt.toISOString().slice(0, 10);
}

/**
 * Given a class cohort's startDate and scheduleDays, computes the YYYY-MM-DD date (school TZ)
 * for the Nth class day (1-based). If scheduleDays is empty, spaces by 3 days per lesson.
 */
export function computeNthClassDate(
  cohort: Pick<ClassCohort, 'startDate' | 'scheduleDays'> | undefined,
  classDayNo: number
): string | null {
  if (!cohort?.startDate) return null;
  const startDt = parseIsoDateUtc(cohort.startDate);
  if (!startDt) return null;
  const targetDayNo = Math.max(1, Math.floor(classDayNo));

  const targetWeekdays = (cohort.scheduleDays || [])
    .map((d) => WEEKDAY_MAP[d.trim().toLowerCase()])
    .filter((n): n is number => typeof n === 'number');

  if (targetWeekdays.length === 0) {
    const dt = new Date(startDt.getTime() + (targetDayNo - 1) * 3 * 86400000);
    return formatUtcIsoDate(dt);
  }

  const weekdaySet = new Set(targetWeekdays);
  let count = 0;
  const cursor = new Date(startDt.getTime());
  for (let guard = 0; guard < 500; guard++) {
    if (weekdaySet.has(cursor.getUTCDay())) {
      count += 1;
      if (count === targetDayNo) {
        return formatUtcIsoDate(cursor);
      }
    }
    cursor.setUTCDate(cursor.getUTCDate() + 1);
  }
  return formatUtcIsoDate(cursor);
}

export interface PracticeReleaseStatus {
  mode: 'open_now' | 'follow_schedule' | 'hidden';
  isVisible: boolean;
  isOpen: boolean;
  releaseDateIso: string | null; // YYYY-MM-DD in school timezone
  reason: string;
}

/**
 * Determines whether a practice quiz is open for a student in a given cohort based on:
 * 1) Teacher/Owner per-class override (`releaseModeByClass[classId]`)
 * 2) Automatic class schedule date for the lesson's `dayNo` (updates immediately if schedule changes!)
 */
export function evaluatePracticeReleaseForClass(params: {
  quiz: Quiz;
  cohort?: ClassCohort;
  lessonDayNo?: number;
  todaySchoolIso?: string;
}): PracticeReleaseStatus {
  const { quiz, cohort } = params;
  const todayIso = params.todaySchoolIso || getMyanmarTodayIso();
  const mode: 'open_now' | 'follow_schedule' | 'hidden' =
    (cohort?.id && quiz.releaseModeByClass?.[cohort.id]) ||
    cohort?.defaultReleaseMode ||
    'follow_schedule';

  if (mode === 'hidden') {
    return {
      mode,
      isVisible: false,
      isOpen: false,
      releaseDateIso: null,
      reason: 'Hidden by teacher',
    };
  }

  const lessonCode = quiz.lessonCode || (quiz.id.endsWith('-PRAC') ? quiz.id.slice(0, -5) : '');
  const isOptionalCdLesson = lessonCode
    ? /[0-9]+[CD]$/i.test(lessonCode) || /-U[0-9]{2}-[0-9]+[CD]$/i.test(lessonCode)
    : false;

  // 1) Check explicit per-class lessonSchedule map first
  let releaseDateIso: string | null = null;
  if (cohort?.lessonSchedule && lessonCode && cohort.lessonSchedule[lessonCode]) {
    releaseDateIso = cohort.lessonSchedule[lessonCode];
  } else if (cohort && cohort.includeOptionalLessons === false && isOptionalCdLesson) {
    // When optional C/D lessons are excluded from class days, keep their practice available as Extra Practice!
    const unitPrefix = lessonCode.replace(/[0-9]+[CD]$/i, '');
    const matchingUnitLessonDate = cohort.lessonSchedule
      ? Object.entries(cohort.lessonSchedule).find(([k]) => k.startsWith(unitPrefix))?.[1] || null
      : null;
    releaseDateIso = matchingUnitLessonDate;
    if (!releaseDateIso) {
      return {
        mode,
        isVisible: true,
        isOpen: true,
        releaseDateIso: null,
        reason: 'Extra practice (optional lesson)',
      };
    }
  } else {
    // 2) Fallback: determine class day index for this practice set
    const inferredDayNo =
      params.lessonDayNo && params.lessonDayNo > 0
        ? params.lessonDayNo
        : Math.max(1, (quiz.unitNumber || 1) * 3 - 2);
    releaseDateIso = cohort ? computeNthClassDate(cohort, inferredDayNo) : null;
  }

  if (mode === 'open_now') {
    return {
      mode,
      isVisible: true,
      isOpen: true,
      releaseDateIso,
      reason: 'Opened early by teacher',
    };
  }

  // follow_schedule: open if no schedule date or release date <= today
  if (!releaseDateIso) {
    return {
      mode,
      isVisible: true,
      isOpen: true,
      releaseDateIso: null,
      reason:
        cohort?.includeOptionalLessons === false && isOptionalCdLesson
          ? 'Extra practice (optional lesson)'
          : 'Open for your level',
    };
  }

  const isOpen = releaseDateIso <= todayIso;
  return {
    mode,
    isVisible: true,
    isOpen,
    releaseDateIso,
    reason:
      cohort?.includeOptionalLessons === false && isOptionalCdLesson
        ? isOpen
          ? `Extra practice · Open since ${releaseDateIso}`
          : `Extra practice · Opens on ${releaseDateIso}`
        : isOpen
          ? `Released on ${releaseDateIso}`
          : `Opens on ${releaseDateIso}`,
  };
}

// ==========================================
// Firestore Auto-Seed & Safe Re-Sync (max 400 writes per batch)
// ==========================================

const LOCAL_STARTER_SEED_KEY = 'heinfinity_starter_seed_complete_v1';

export async function getFirestoreSeedStatus(): Promise<SeedStatusDoc | null> {
  try {
    const snap = await getDoc(doc(db, 'settings', 'seed'));
    if (snap.exists()) {
      const data = snap.data() as SeedStatusDoc;
      if (isStarterSeedComplete(data)) {
        try {
          localStorage.setItem(LOCAL_STARTER_SEED_KEY, String(STARTER_SEED_VERSION));
        } catch {
          // ignore
        }
      }
      return data;
    }
    return null;
  } catch (err) {
    // CRITICAL: When daily read quota is exceeded or offline, do NOT return null (which would trigger 3,900 writes
    // that then fail in firestore.rules with "Missing or insufficient permissions" because rule get(/users/uid) cannot read!)
    throw err;
  }
}

export function isStarterSeedComplete(status: SeedStatusDoc | null): boolean {
  if (!status) return false;
  return (
    (status.empowerStructure?.version ?? 0) >= STARTER_SEED_VERSION &&
    (status.empowerStructure?.count ?? 0) >= 250 &&
    (status.lessonPractice?.version ?? 0) >= STARTER_SEED_VERSION &&
    (status.lessonPractice?.count ?? 0) >= 2500 &&
    (status.b2UnitBank?.version ?? 0) >= STARTER_SEED_VERSION &&
    (status.b2UnitBank?.count ?? 0) >= 490
  );
}

interface BatchWriteOp {
  col: string;
  id: string;
  data: Record<string, unknown>;
}

async function commitSingleSliceWithFallback(slice: BatchWriteOp[]): Promise<void> {
  if (slice.length === 0) return;
  try {
    const batch = writeBatch(db);
    for (const op of slice) {
      batch.set(doc(db, op.col, op.id), stripUndefinedDeep(op.data));
    }
    await batch.commit();
  } catch (err) {
    if (slice.length <= 1) {
      const op = slice[0];
      console.warn(`Starter seed write skipped/failed on ${op.col}/${op.id}:`, err);
      throw err;
    }
    // Split into smaller sub-batches if a batch hits a Firestore rule evaluation or payload limit
    const mid = Math.ceil(slice.length / 2);
    await commitSingleSliceWithFallback(slice.slice(0, mid));
    await commitSingleSliceWithFallback(slice.slice(mid));
  }
}

async function commitInChunks(
  ops: BatchWriteOp[],
  chunkSize: number,
  onChunkDone: (writtenSoFar: number, total: number) => void
): Promise<void> {
  // Cap each writeBatch at 40 ops so total rule function invocations per Commit RPC stay well below Firestore's 1,000 limit
  const safeChunkSize = Math.min(chunkSize, 40);
  const total = ops.length;
  const slices: BatchWriteOp[][] = [];
  for (let i = 0; i < total; i += safeChunkSize) {
    slices.push(ops.slice(i, i + safeChunkSize));
  }

  let completedOps = 0;
  const concurrency = 4;
  for (let i = 0; i < slices.length; i += concurrency) {
    const group = slices.slice(i, i + concurrency);
    await Promise.all(
      group.map(async (slice) => {
        await commitSingleSliceWithFallback(slice);
        completedOps += slice.length;
        onChunkDone(Math.min(completedOps, total), total);
      })
    );
  }
}

export async function syncStarterBankToFirestore(params: {
  actor: { uid: string; displayName: string };
  onProgress?: (progress: StarterSeedProgress) => void;
  forceResync?: boolean;
  customCsvTexts?: {
    empowerStructureCsv?: string;
    lessonPracticeCsv?: string;
    b2UnitBankCsv?: string;
  };
}): Promise<{
  skippedAlreadySeeded: boolean;
  bundle: ParsedStarterBundle;
  writtenCount: number;
  preservedOwnerEdits: number;
}> {
  const { actor, onProgress, forceResync = false, customCsvTexts } = params;

  onProgress?.({
    phase: 'checking',
    label: 'Checking starter practice bank…',
    completed: 0,
    total: 1,
  });

  if (!forceResync && !customCsvTexts) {
    try {
      if (localStorage.getItem(LOCAL_STARTER_SEED_KEY) === String(STARTER_SEED_VERSION)) {
        const bundle = await loadStaticStarterBundle(actor);
        return {
          skippedAlreadySeeded: true,
          bundle,
          writtenCount: 0,
          preservedOwnerEdits: 0,
        };
      }
    } catch {
      // ignore storage errors
    }

    try {
      const status = await getFirestoreSeedStatus();
      if (isStarterSeedComplete(status)) {
        const bundle = await loadStaticStarterBundle(actor);
        return {
          skippedAlreadySeeded: true,
          bundle,
          writtenCount: 0,
          preservedOwnerEdits: 0,
        };
      }
    } catch {
      // If reading settings/seed fails (e.g. daily read quota reached), use the local static bundle
      // and do NOT attempt 3,900 writes (which would fail in firestore.rules with "Missing or insufficient permissions").
      const bundle = await loadStaticStarterBundle(actor);
      return {
        skippedAlreadySeeded: true,
        bundle,
        writtenCount: 0,
        preservedOwnerEdits: 0,
      };
    }
  }

  onProgress?.({
    phase: 'fetching',
    label: 'Reading Empower 2nd Edition CSV files…',
    completed: 0,
    total: 3,
  });

  let bundle: ParsedStarterBundle;
  if (customCsvTexts) {
    const [structText, pracText, b2Text] = await Promise.all([
      customCsvTexts.empowerStructureCsv
        ? Promise.resolve(customCsvTexts.empowerStructureCsv)
        : fetch(SEED_CSV_PATHS.empowerStructure).then((r) => r.text()),
      customCsvTexts.lessonPracticeCsv
        ? Promise.resolve(customCsvTexts.lessonPracticeCsv)
        : fetch(SEED_CSV_PATHS.lessonPractice).then((r) => r.text()),
      customCsvTexts.b2UnitBankCsv
        ? Promise.resolve(customCsvTexts.b2UnitBankCsv)
        : fetch(SEED_CSV_PATHS.b2UnitBank).then((r) => r.text()),
    ]);
    bundle = parseStarterBundleFromCsvTexts(
      {
        empowerStructureCsv: structText,
        lessonPracticeCsv: pracText,
        b2UnitBankCsv: b2Text,
      },
      actor
    );
  } else {
    bundle = await loadStaticStarterBundle(actor);
  }

  // Check which questionBank items & quizzes were edited by the owner so we NEVER overwrite them
  const editedQuestionIds = new Set<string>();
  const editedQuizIds = new Set<string>();

  try {
    const [editedQSnap, editedQzSnap] = await Promise.all([
      getDocs(query(collection(db, 'questionBank'), where('editedByOwner', '==', true))),
      getDocs(query(collection(db, 'quizzes'), where('editedByOwner', '==', true))),
    ]);
    editedQSnap.forEach((d) => editedQuestionIds.add(d.id));
    editedQzSnap.forEach((d) => editedQuizIds.add(d.id));
  } catch {
    // Collection may be empty on first run
  }

  const allQuestions = [...bundle.lessonPracticeQuestions, ...bundle.b2BankQuestions];
  const allQuizzes = [...bundle.lessonPracticeQuizzes, ...bundle.b2ReviewQuizzes];

  let preservedOwnerEdits = 0;

  // Stage 1: Empower Structure (levels, courses, units, contentTree, lessonItems)
  const structureOps: BatchWriteOp[] = [
    ...bundle.levels.map((l) => ({ col: 'levels', id: l.id, data: l as unknown as Record<string, unknown> })),
    ...bundle.courses.map((c) => ({ col: 'courses', id: c.id, data: c as unknown as Record<string, unknown> })),
    ...bundle.units.map((u) => ({ col: 'units', id: u.id, data: u as unknown as Record<string, unknown> })),
    ...bundle.contentLessons.map((l) => ({ col: 'contentTree', id: l.id, data: l as unknown as Record<string, unknown> })),
    ...bundle.lessonItems.map((li) => ({ col: 'lessonItems', id: li.id, data: li as unknown as Record<string, unknown> })),
  ];

  // Stage 2: Practice Sets (253 lesson practice sets + 70 B2 unit review sets)
  const quizOps: BatchWriteOp[] = [];
  for (const qz of allQuizzes) {
    if (editedQuizIds.has(qz.id)) {
      preservedOwnerEdits += 1;
      continue;
    }
    quizOps.push({ col: 'quizzes', id: qz.id, data: qz as unknown as Record<string, unknown> });
  }

  // Stage 3: Question Bank (2,530 lesson practice + 500 B2 bank = 3,030 questions)
  const questionOps: BatchWriteOp[] = [];
  for (const q of allQuestions) {
    if (editedQuestionIds.has(q.id)) {
      preservedOwnerEdits += 1;
      continue;
    }
    questionOps.push({ col: 'questionBank', id: q.id, data: q as unknown as Record<string, unknown> });
  }

  const totalToWrite = structureOps.length + quizOps.length + questionOps.length;
  let written = 0;

  onProgress?.({
    phase: 'writing',
    label: `Loading Empower structure… 0 / ${bundle.contentLessons.length}`,
    completed: 0,
    total: totalToWrite,
  });

  await commitInChunks(structureOps, 400, (doneChunk) => {
    written = doneChunk;
    onProgress?.({
      phase: 'writing',
      label: `Loading Empower structure & lessons… ${Math.min(doneChunk, bundle.contentLessons.length)} / ${bundle.contentLessons.length}`,
      completed: written,
      total: totalToWrite,
    });
  });

  const afterStruct = structureOps.length;
  await commitInChunks(quizOps, 400, (doneChunk) => {
    written = afterStruct + doneChunk;
    onProgress?.({
      phase: 'writing',
      label: `Creating lesson practice sets… ${doneChunk} / ${quizOps.length}`,
      completed: written,
      total: totalToWrite,
    });
  });

  const afterQuizzes = afterStruct + quizOps.length;
  await commitInChunks(questionOps, 400, (doneChunk) => {
    written = afterQuizzes + doneChunk;
    const lpDisplay = Math.min(doneChunk, bundle.lessonPracticeQuestions.length);
    onProgress?.({
      phase: 'writing',
      label:
        doneChunk <= bundle.lessonPracticeQuestions.length
          ? `Loading lesson practice… ${lpDisplay.toLocaleString()} / ${bundle.lessonPracticeQuestions.length.toLocaleString()}`
          : `Loading B2 unit bank… ${(doneChunk - bundle.lessonPracticeQuestions.length).toLocaleString()} / ${bundle.b2BankQuestions.length.toLocaleString()}`,
      completed: written,
      total: totalToWrite,
    });
  });

  const now = new Date().toISOString();
  const seedDoc: SeedStatusDoc = {
    empowerStructure: {
      version: STARTER_SEED_VERSION,
      count: bundle.contentLessons.length,
      loadedAt: now,
    },
    lessonPractice: {
      version: STARTER_SEED_VERSION,
      count: bundle.lessonPracticeQuestions.length,
      setsCount: bundle.lessonPracticeQuizzes.length,
      loadedAt: now,
    },
    b2UnitBank: {
      version: STARTER_SEED_VERSION,
      count: bundle.b2BankQuestions.length,
      setsCount: bundle.b2ReviewQuizzes.length,
      loadedAt: now,
    },
    updatedAt: now,
  };

  await setDoc(doc(db, 'settings', 'seed'), stripUndefinedDeep(seedDoc));

  onProgress?.({
    phase: 'done',
    label: `Loaded ${bundle.contentLessons.length} lessons · ${allQuizzes.length} practice sets · ${allQuestions.length.toLocaleString()} questions`,
    completed: totalToWrite,
    total: totalToWrite,
  });

  return {
    skippedAlreadySeeded: false,
    bundle,
    writtenCount: totalToWrite,
    preservedOwnerEdits,
  };
}
