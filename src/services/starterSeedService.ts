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

export type PracticeReleaseMode = 'open_now' | 'follow_schedule' | 'hidden';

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
  countsByLevel: Record<
    string,
    {
      lessons: number;
      lessonQuestions: number;
      unitBankQuestions: number;
    }
  >;
}

export interface StarterSeedProgress {
  phase: 'checking' | 'fetching' | 'parsing' | 'writing' | 'done' | 'error';
  label: string;
  completed: number;
  total: number;
  detail?: string;
}

const SKILL_SLUG_MAP: Record<string, string> = {
  Grammar: 'GRAMMAR',
  Vocabulary: 'VOCAB',
  Pronunciation: 'PRONUNCIATION',
  Communication: 'COMMUNICATION',
  Reading: 'READING',
  Listening: 'LISTENING',
  Writing: 'WRITING',
  Speaking: 'SPEAKING',
  Mixed: 'MIXED',
};

function normalizeSkill(raw?: string): QuestionSkill {
  const s = (raw || '').trim().toLowerCase();
  if (s.startsWith('gram')) return 'Grammar';
  if (s.startsWith('voc')) return 'Vocabulary';
  if (s.startsWith('pron')) return 'Pronunciation';
  if (s.startsWith('comm') || s.includes('everyday')) return 'Communication';
  if (s.startsWith('read')) return 'Reading';
  if (s.startsWith('list')) return 'Listening';
  if (s.startsWith('writ')) return 'Writing';
  if (s.startsWith('speak')) return 'Speaking';
  return 'Mixed';
}

function normalizeDifficulty(raw?: string): QuestionDifficulty {
  const d = (raw || '').trim().toLowerCase();
  if (d === 'easy') return 'easy';
  if (d === 'hard') return 'hard';
  return 'medium';
}

function parseCsvRows<T>(csvText: string): T[] {
  const res = Papa.parse<T>(csvText.trim(), {
    header: true,
    skipEmptyLines: true,
  });
  return res.data || [];
}

function parseQuestionRow(
  r: RawPracticeCsvRow,
  index: number,
  fallbackLevel: string,
  actor: { uid: string; displayName: string },
  isB2Bank: boolean,
  passageByGroup: Map<string, { passageText: string; mediaUrl: string; maxPlays?: number }>
): QuestionBankItem | null {
  const rawType = (r.type || '').trim().toLowerCase();
  const qType: QuestionType = normalizeQuestionType(rawType);
  const promptText = (r.question || '').trim();
  const passageOrTranscript = (r.passage_or_transcript || '').trim();

  if (!promptText && qType !== 'reading_set' && qType !== 'listening_set') {
    return null;
  }

  const levelCodeRaw = (r.level || fallbackLevel || 'B2').trim();
  const levelId = normalizeLevelId(levelCodeRaw);
  const unitNumRaw = Number((r.unit ?? '1').toString().trim());
  const unitNumber = Number.isNaN(unitNumRaw) ? 1 : Math.max(0, unitNumRaw);
  const lessonCode = (r.lesson_code || '').trim() || undefined;
  const skill = normalizeSkill(r.skill);
  const difficulty = normalizeDifficulty(r.difficulty);

  const rawId = (r.question_id || '').trim();
  const id =
    rawId.replace(/[^a-zA-Z0-9_-]/g, '_') ||
    `${lessonCode || `L5-B2-U${String(unitNumber).padStart(2, '0')}`}-${String(index + 1).padStart(2, '0')}`;

  const optionLetters = ['A', 'B', 'C', 'D', 'E', 'F'] as const;
  const options = optionLetters
    .map((letter) => (r[`option_${letter}`] || '').trim())
    .filter((v) => v.length > 0);

  const correctRaw = (r.correct || '').trim();
  const acceptedRaw = (r.accepted_answers || '').trim();
  const defaultPoints =
    qType === 'speaking' || qType === 'writing'
      ? 10
      : qType === 'poll' || rawType === 'word_cloud'
        ? 0
        : 1;
  const parsedPts = Number((r.points || '').trim());
  const points = !Number.isNaN(parsedPts) && parsedPts >= 0 ? parsedPts : defaultPoints;
  const partialCredit = ['yes', 'true', '1'].includes(
    (r.partial_credit || '').trim().toLowerCase()
  );
  const timeLimitSec = r.time_limit_sec ? Math.max(0, Number(r.time_limit_sec) || 0) : undefined;
  const maxPlays = r.max_plays ? Math.max(0, Number(r.max_plays) || 0) : undefined;
  const tags = (r.tags || '')
    .split(/[;,]/)
    .map((t) => t.trim())
    .filter(Boolean);

  const groupId = (r.group_id || '').trim() || undefined;
  const groupParent = groupId ? passageByGroup.get(groupId) : undefined;
  const now = new Date().toISOString();

  const item: QuestionBankItem = {
    id,
    type: qType,
    prompt:
      promptText ||
      (qType === 'reading_set'
        ? 'Read the passage and answer the questions.'
        : 'Listen and answer the questions.'),
    points,
    partialCredit,
    ...(timeLimitSec ? { timeLimitSec } : {}),
    ...(maxPlays ?? groupParent?.maxPlays
      ? {
          maxPlays: maxPlays ?? groupParent?.maxPlays,
          playLimit: maxPlays ?? groupParent?.maxPlays,
        }
      : {}),
    ...(r.word_limit?.trim() ? { wordLimit: r.word_limit.trim() } : {}),
    ...(r.rubric?.trim() ? { rubricName: r.rubric.trim() } : {}),
    ...(r.media_url?.trim() || groupParent?.mediaUrl
      ? { mediaUrl: (r.media_url?.trim() || groupParent?.mediaUrl)! }
      : {}),
    ...(r.hint?.trim() ? { hint: r.hint.trim() } : {}),
    ...(r.explanation?.trim() ? { explanation: r.explanation.trim() } : {}),
    tags,
    difficulty,
    skill,
    levelId,
    unitNumber,
    ...(lessonCode ? { lessonCode } : {}),
    setTitle:
      (r.set_title || '').trim() ||
      (lessonCode
        ? `${lessonCode} · Practice`
        : `${formatLevelDisplayCode(levelId)} Unit ${unitNumber} ${skill}`),
    ...(groupId ? { groupId } : {}),
    ...(qType === 'reading_set' && passageOrTranscript
      ? { passageText: passageOrTranscript }
      : groupParent?.passageText
        ? { passageText: groupParent.passageText }
        : !groupId && passageOrTranscript && qType !== 'listening_set'
          ? { passageText: passageOrTranscript }
          : {}),
    ...(qType === 'listening_set' && passageOrTranscript
      ? { transcript: passageOrTranscript }
      : !groupId && passageOrTranscript && skill === 'Listening'
        ? { transcript: passageOrTranscript }
        : {}),
    ...(qType === 'speaking' ? { isOptional: true } : {}),
    starterBank: true,
    editedByOwner: false,
    authorUid: actor.uid,
    authorName: actor.displayName || 'Teacher Hein',
    status: 'Approved',
    createdAt: now,
    updatedAt: now,
  };

  if (qType === 'mcq') {
    item.options = options;
    const upper = correctRaw.toUpperCase();
    item.correctLetter = (['A', 'B', 'C', 'D', 'E', 'F'].includes(upper) ? upper : 'A') as
      | 'A'
      | 'B'
      | 'C'
      | 'D'
      | 'E'
      | 'F';
  } else if (qType === 'multi_select') {
    item.options = options;
    item.correctLetters = correctRaw
      .split(/[,;|]/)
      .map((s) => s.trim().toUpperCase())
      .filter(Boolean);
  } else if (qType === 'true_false') {
    item.includeNotGiven = rawType === 'true_false_ng';
    const upper = correctRaw.toUpperCase();
    item.correctBoolean = (
      upper === 'FALSE' ? 'FALSE' : upper === 'NOT GIVEN' ? 'NOT GIVEN' : 'TRUE'
    ) as 'TRUE' | 'FALSE' | 'NOT GIVEN';
  } else if (qType === 'fill_blank' || qType === 'word_formation' || qType === 'short_answer') {
    const rawAns = acceptedRaw || correctRaw || '';
    if (rawAns.includes('||')) {
      item.acceptedAnswers = rawAns
        .split('||')
        .map((g) => g.trim())
        .filter(Boolean);
    } else {
      item.acceptedAnswers = rawAns
        .split('|')
        .map((a) => a.trim())
        .filter(Boolean);
    }
    item.ignoreCaseAndSpaces = true;
    item.allowSmallTypos = false;
  } else if (qType === 'dropdown_gaps') {
    const gapAnswers = (acceptedRaw || correctRaw || '')
      .split('||')
      .map((s) => s.trim())
      .filter(Boolean);
    item.options = options;
    item.dropdownGaps = (gapAnswers.length > 0 ? gapAnswers : [options[0] || '']).map((ans) => ({
      options: options.length > 0 ? options : [ans],
      correct: ans,
      correctOption: ans,
    }));
    if (gapAnswers.length > 0) {
      item.acceptedAnswers = gapAnswers;
    }
  } else if (qType === 'matching') {
    const pairs: MatchingPair[] = options
      .map((entry) => {
        const [left, ...rest] = entry.split('=>');
        return { left: (left || '').trim(), right: rest.join('=>').trim() };
      })
      .filter((p) => p.left && p.right);
    item.pairs = pairs;
    item.matchingPairs = pairs;
  } else if (qType === 'categorise') {
    const catItems: CategoriseItem[] = options
      .map((entry) => {
        const [it, ...rest] = entry.split('=>');
        return { item: (it || '').trim(), category: rest.join('=>').trim() };
      })
      .filter((c) => c.item && c.category);
    item.categoriseItems = catItems;
    item.categories = Array.from(new Set(catItems.map((c) => c.category)));
  } else if (qType === 'ordering') {
    item.orderItems = options;
    item.correctOrder = options;
  } else if (qType === 'error_correction') {
    if (correctRaw) item.wrongSegment = correctRaw;
    const rawAns = acceptedRaw || correctRaw || '';
    item.acceptedAnswers = rawAns
      .split('|')
      .map((a) => a.trim())
      .filter(Boolean);
    item.ignoreCaseAndSpaces = true;
  } else if (qType === 'poll') {
    item.options = options;
    item.pollMode = rawType === 'word_cloud' ? 'word_cloud' : 'poll';
  }

  return item;
}

function buildQuizQuestionsWithPassages(items: QuestionBankItem[]): QuizQuestion[] {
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

  return quizQuestions;
}

export function parseStarterBundleFromCsvTexts(
  texts: {
    empowerStructureCsv: string;
    lessonPracticeCsv: string;
    b2UnitBankCsv: string;
  },
  actor: { uid: string; displayName: string } = {
    uid: 'owner-hein',
    displayName: 'Teacher Hein',
  }
): ParsedStarterBundle {
  const now = new Date().toISOString();
  const structureRows = parseCsvRows<EmpowerStructureRow>(texts.empowerStructureCsv);
  const practiceRows = parseCsvRows<RawPracticeCsvRow>(texts.lessonPracticeCsv);
  const b2Rows = parseCsvRows<RawPracticeCsvRow>(texts.b2UnitBankCsv);

  const levelsMap = new Map<string, Level>();
  const coursesMap = new Map<string, Course>();
  const unitsMap = new Map<string, Unit>();
  const contentLessons: ContentLessonDoc[] = [];
  const lessonItems: LessonItem[] = [];
  const countsByLevel: Record<
    string,
    { lessons: number; lessonQuestions: number; unitBankQuestions: number }
  > = {};

  const unitMaxByLevel = new Map<string, number>();

  structureRows.forEach((row, idx) => {
    const levelNo = Number(row.level_no) || 1;
    const levelCode = (row.level_code || 'A1').trim();
    const levelId = `L${levelNo}`;
    const levelName = (row.level_name || `Level ${levelNo} · ${levelCode}`).trim();
    const courseName = (
      row.course_name || `Cambridge Empower 2nd Edition · ${levelCode}`
    ).trim();
    const unitNo = Number(row.unit_no);
    const unitNumber = Number.isNaN(unitNo) ? 1 : unitNo;
    const unitName = (row.unit_name || `Unit ${String(unitNumber).padStart(2, '0')}`).trim();
    const lessonShortCode = (row.lesson_code || '1A').trim();
    const lessonId = (
      row.lesson_id || `${levelId}-${levelCode}-U${String(unitNumber).padStart(2, '0')}-${lessonShortCode}`
    ).trim();
    const lessonName = (row.lesson_name || `${lessonShortCode} · Lesson`).trim();
    const lessonType = (row.lesson_type || 'Core lesson').trim();
    const countsAsClassDay = (row.counts_as_class_day || '').trim().toLowerCase().startsWith('yes');
    const dayNoRaw = (row.day_no || '').trim();
    const dayNo = dayNoRaw && !Number.isNaN(Number(dayNoRaw)) ? Number(dayNoRaw) : undefined;
    const objective = (row.objective || '').trim();
    const grammar = (row.grammar || '').trim();
    const vocabulary = (row.vocabulary || '').trim();
    const pronunciation = (row.pronunciation || '').trim();
    const everydayEnglishOrWriting = (row.everyday_english_or_writing || '').trim();
    const framework = (row.framework || '').trim();

    if (!countsByLevel[levelCode]) {
      countsByLevel[levelCode] = { lessons: 0, lessonQuestions: 0, unitBankQuestions: 0 };
    }
    countsByLevel[levelCode].lessons += 1;

    const prevMaxUnit = unitMaxByLevel.get(levelId) ?? 0;
    if (unitNumber > prevMaxUnit) unitMaxByLevel.set(levelId, unitNumber);

    if (!levelsMap.has(levelId)) {
      levelsMap.set(levelId, {
        id: levelId,
        code: levelName,
        name: levelName,
        description: courseName,
        order: levelNo,
        unitCount: 12,
        published: true,
      });
    }

    const courseId = `course_${levelId.toLowerCase()}`;
    if (!coursesMap.has(courseId)) {
      coursesMap.set(courseId, {
        id: courseId,
        levelId,
        title: courseName,
        courseType: 'Group',
        durationWeeks: 16,
        priceMmk: 150000,
        pricePlanType: 'Per Course',
        description: `${courseName} with interactive lesson practice after every lesson.`,
        published: true,
      });
    }

    const unitId = `${levelId}-${levelCode}-U${String(unitNumber).padStart(2, '0')}`;
    if (!unitsMap.has(unitId)) {
      unitsMap.set(unitId, {
        id: unitId,
        levelId,
        unitNumber,
        number: unitNumber,
        title: unitName,
        summary: objective
          ? `Can-do focus: ${objective}`
          : `${courseName} — ${unitName}`,
        published: true,
      });
    }

    const practiceQuizId = `${lessonId}-PRAC`;

    const blocks: LessonBlock[] = [
      {
        id: `${lessonId}_b_goals`,
        type: 'goals',
        title: 'Lesson Objective & Syllabus Focus',
        body: objective || lessonName,
        goals: [
          ...(objective ? [`Can-do: ${objective}`] : []),
          ...(grammar && grammar !== '—' ? [`Grammar: ${grammar}`] : []),
          ...(vocabulary && vocabulary !== '—' ? [`Vocabulary: ${vocabulary}`] : []),
          ...(pronunciation && pronunciation !== '—' ? [`Pronunciation: ${pronunciation}`] : []),
          ...(everydayEnglishOrWriting && everydayEnglishOrWriting !== '—'
            ? [`Everyday English / Writing: ${everydayEnglishOrWriting}`]
            : []),
        ],
      },
      {
        id: `${lessonId}_b_quiz`,
        type: 'quiz',
        title: `${lessonId} · Lesson Practice (10 questions)`,
        body: `Complete the 10-question practice set for ${lessonName}. Questions 1–9 are auto-graded immediately; Question 10 (Speaking) is optional.`,
        quizId: practiceQuizId,
        points: 19,
      },
    ];

    contentLessons.push({
      id: lessonId,
      nodeType: 'lesson',
      levelId,
      courseId,
      unitNumber,
      unitTitle: unitName,
      lessonNumber: idx + 1,
      lessonCode: lessonId,
      shortLessonCode: lessonShortCode,
      lessonType,
      countsAsClassDay,
      ...(dayNo !== undefined ? { dayNo } : {}),
      objective,
      grammar,
      vocabulary,
      pronunciation,
      everydayEnglishOrWriting,
      framework,
      practiceSetId: practiceQuizId,
      title: `${lessonId} · ${lessonName}`,
      summary: [
        objective ? `Objective: ${objective}` : '',
        grammar && grammar !== '—' ? `Grammar: ${grammar}` : '',
        vocabulary && vocabulary !== '—' ? `Vocabulary: ${vocabulary}` : '',
      ]
        .filter(Boolean)
        .join(' · '),
      canDoStatements: objective ? [objective] : [],
      skill: 'Mixed',
      order: idx + 1,
      status: 'published',
      blocks,
      visibilityScope: 'all_level',
      assignedClassIds: [],
      assignedStudentIds: [],
      points: 19,
      attemptsAllowed: 0,
      completionRequirement: 'view',
      tags: [levelCode, `Unit ${unitNumber}`, lessonShortCode],
      authorUid: actor.uid,
      authorName: actor.displayName || 'Teacher Hein',
      teacherIds: [actor.uid],
      createdAt: now,
      updatedAt: now,
    });

    lessonItems.push({
      id: `li_${lessonId}`,
      levelId,
      unitNumber,
      scope: 'level',
      topic: unitName,
      title: `${lessonId} · ${lessonName}`,
      type: 'Slides',
      url: `https://heinfinityenglish.com/lessons/${lessonId}`,
      instructions: [
        objective ? `Can-do: ${objective}` : '',
        grammar && grammar !== '—' ? `Grammar: ${grammar}` : '',
        vocabulary && vocabulary !== '—' ? `Vocabulary: ${vocabulary}` : '',
        pronunciation && pronunciation !== '—' ? `Pronunciation: ${pronunciation}` : '',
        everydayEnglishOrWriting && everydayEnglishOrWriting !== '—'
          ? `Everyday English / Writing: ${everydayEnglishOrWriting}`
          : '',
      ]
        .filter(Boolean)
        .join(' | '),
      order: idx + 1,
      published: true,
      createdBy: actor.uid,
      lessonCode: lessonId,
      shortLessonCode: lessonShortCode,
      lessonType,
      countsAsClassDay,
      ...(dayNo !== undefined ? { dayNo } : {}),
      objective,
      grammar,
      vocabulary,
      pronunciation,
      everydayEnglishOrWriting,
      framework,
      practiceSetId: practiceQuizId,
    });
  });

  // Update exact unitCount on levels
  unitMaxByLevel.forEach((maxU, lvlId) => {
    const lvl = levelsMap.get(lvlId);
    if (lvl) lvl.unitCount = maxU;
  });

  // 2. Parse lesson_practice_all_levels.csv (2,530 questions -> 253 per-lesson practice sets)
  const lpPassageByGroup = new Map<
    string,
    { passageText: string; mediaUrl: string; maxPlays?: number }
  >();
  for (const r of practiceRows) {
    const t = (r.type || '').trim().toLowerCase();
    const gid = (r.group_id || '').trim();
    if (gid && (t === 'reading_passage' || t === 'listening_audio')) {
      lpPassageByGroup.set(gid, {
        passageText: (r.passage_or_transcript || '').trim(),
        mediaUrl: (r.media_url || '').trim(),
        maxPlays: r.max_plays ? Number(r.max_plays) || undefined : undefined,
      });
    }
  }

  const lessonPracticeQuestions: QuestionBankItem[] = [];
  const questionsByLessonCode = new Map<string, QuestionBankItem[]>();

  practiceRows.forEach((r, idx) => {
    const q = parseQuestionRow(r, idx, r.level || 'A1', actor, false, lpPassageByGroup);
    if (!q) return;
    lessonPracticeQuestions.push(q);
    const lCode = q.lessonCode || 'UNKNOWN';
    const list = questionsByLessonCode.get(lCode) || [];
    list.push(q);
    questionsByLessonCode.set(lCode, list);

    const dispLvl = formatLevelDisplayCode(q.levelId);
    if (!countsByLevel[dispLvl]) {
      countsByLevel[dispLvl] = { lessons: 0, lessonQuestions: 0, unitBankQuestions: 0 };
    }
    countsByLevel[dispLvl].lessonQuestions += 1;
  });

  const lessonDocByCode = new Map<string, ContentLessonDoc>();
  for (const cl of contentLessons) {
    if (cl.lessonCode) lessonDocByCode.set(cl.lessonCode, cl);
  }

  const lessonPracticeQuizzes: Quiz[] = [];
  questionsByLessonCode.forEach((items, lessonCode) => {
    const first = items[0];
    const lessonDoc = lessonDocByCode.get(lessonCode);
    const quizId = `${lessonCode}-PRAC`;
    const quizQuestions = buildQuizQuestionsWithPassages(items);
    const maxScore = Math.max(1, Math.min(1000, computeQuizMaxPoints(quizQuestions)));

    lessonPracticeQuizzes.push({
      id: quizId,
      levelId: lessonDoc?.levelId || first.levelId,
      courseId: lessonDoc?.courseId,
      unitNumber: lessonDoc?.unitNumber ?? first.unitNumber,
      lessonCode,
      practiceCode: quizId,
      practiceKind: 'lesson_practice',
      starterBank: true,
      editedByOwner: false,
      speakingMode: 'optional',
      skill: 'Mixed',
      title: first.setTitle || lessonDoc?.title || `${lessonCode} · Practice`,
      instructions:
        lessonDoc?.objective
          ? `Lesson goal: ${lessonDoc.objective}. Questions 1–9 are auto-graded immediately; Question 10 (Speaking) is optional.`
          : `Complete the practice questions for ${lessonCode}. Speaking is optional.`,
      mode: 'practice',
      shuffleQuestions: false,
      shuffleOptions: false,
      displayMode: 'one_per_page',
      timeLimitMinutes: 0,
      timeLimitMode: 'none',
      attemptsAllowed: 0,
      assignedTarget: 'all_level',
      passingScorePct: 60,
      showAnswersMode: 'after_submit',
      autoReleaseAiScores: false,
      countsTowardGrade: false,
      resultsReleased: true,
      questions: quizQuestions,
      maxScore,
      published: true,
      status: 'Published',
      createdBy: actor.uid,
      createdAt: now,
      updatedAt: now,
    });
  });

  // 3. Parse b2_unit_bank.csv (500 questions -> 70 B2 unit review sets)
  const b2PassageByGroup = new Map<
    string,
    { passageText: string; mediaUrl: string; maxPlays?: number }
  >();
  for (const r of b2Rows) {
    const t = (r.type || '').trim().toLowerCase();
    const gid = (r.group_id || '').trim();
    if (gid && (t === 'reading_passage' || t === 'listening_audio')) {
      b2PassageByGroup.set(gid, {
        passageText: (r.passage_or_transcript || '').trim(),
        mediaUrl: (r.media_url || '').trim(),
        maxPlays: r.max_plays ? Number(r.max_plays) || undefined : undefined,
      });
    }
  }

  const b2BankQuestions: QuestionBankItem[] = [];
  const b2ByUnitSkill = new Map<string, QuestionBankItem[]>();

  b2Rows.forEach((r, idx) => {
    const q = parseQuestionRow(r, idx, 'B2', actor, true, b2PassageByGroup);
    if (!q) return;
    b2BankQuestions.push(q);
    const key = `${q.unitNumber}::${q.skill}`;
    const list = b2ByUnitSkill.get(key) || [];
    list.push(q);
    b2ByUnitSkill.set(key, list);

    if (!countsByLevel.B2) {
      countsByLevel.B2 = { lessons: 0, lessonQuestions: 0, unitBankQuestions: 0 };
    }
    countsByLevel.B2.unitBankQuestions += 1;
  });

  const b2ReviewQuizzes: Quiz[] = [];
  b2ByUnitSkill.forEach((items) => {
    const first = items[0];
    const unitNum = first.unitNumber;
    const skill = first.skill;
    const skillSlug = SKILL_SLUG_MAP[skill] || skill.toUpperCase();
    const quizId = `L5-B2-U${String(unitNum).padStart(2, '0')}-PRAC-${skillSlug}`;
    const unitId = `L5-B2-U${String(unitNum).padStart(2, '0')}`;
    const unitDoc = unitsMap.get(unitId);
    const quizQuestions = buildQuizQuestionsWithPassages(items);
    const maxScore = Math.max(1, Math.min(1000, computeQuizMaxPoints(quizQuestions)));

    b2ReviewQuizzes.push({
      id: quizId,
      levelId: 'L5',
      courseId: 'course_l5',
      unitNumber: unitNum,
      practiceCode: quizId,
      practiceKind: 'unit_review',
      starterBank: true,
      editedByOwner: false,
      speakingMode: 'optional',
      skill,
      title: first.setTitle || `B2 Unit ${unitNum} ${skill}`,
      instructions: `${unitDoc?.title || `B2 Unit ${unitNum}`} — ${skill} review practice bank.`,
      mode: 'practice',
      shuffleQuestions: false,
      shuffleOptions: false,
      displayMode: 'one_per_page',
      timeLimitMinutes: 0,
      timeLimitMode: 'none',
      attemptsAllowed: 0,
      assignedTarget: 'all_level',
      passingScorePct: 60,
      showAnswersMode: 'after_submit',
      autoReleaseAiScores: false,
      countsTowardGrade: false,
      resultsReleased: true,
      questions: quizQuestions,
      maxScore,
      published: true,
      status: 'Published',
      createdBy: actor.uid,
      createdAt: now,
      updatedAt: now,
    });
  });

  return {
    levels: Array.from(levelsMap.values()).sort((a, b) => a.order - b.order),
    courses: Array.from(coursesMap.values()),
    units: Array.from(unitsMap.values()),
    contentLessons,
    lessonItems,
    lessonPracticeQuestions,
    lessonPracticeQuizzes,
    b2BankQuestions,
    b2ReviewQuizzes,
    countsByLevel,
  };
}

let cachedStarterBundlePromise: Promise<ParsedStarterBundle> | null = null;

export function clearStarterBundleCache(): void {
  cachedStarterBundlePromise = null;
}

export async function loadStaticStarterBundle(
  actor: { uid: string; displayName: string } = {
    uid: 'owner-hein',
    displayName: 'Teacher Hein',
  }
): Promise<ParsedStarterBundle> {
  if (!cachedStarterBundlePromise) {
    cachedStarterBundlePromise = (async () => {
      const [structRes, pracRes, b2Res] = await Promise.all([
        fetch(SEED_CSV_PATHS.empowerStructure),
        fetch(SEED_CSV_PATHS.lessonPractice),
        fetch(SEED_CSV_PATHS.b2UnitBank),
      ]);
      if (!structRes.ok || !pracRes.ok || !b2Res.ok) {
        throw new Error('Failed to load starter CSV files from /seed/');
      }
      const [empowerStructureCsv, lessonPracticeCsv, b2UnitBankCsv] = await Promise.all([
        structRes.text(),
        pracRes.text(),
        b2Res.text(),
      ]);
      return parseStarterBundleFromCsvTexts(
        {
          empowerStructureCsv,
          lessonPracticeCsv,
          b2UnitBankCsv,
        },
        actor
      );
    })().catch((err) => {
      cachedStarterBundlePromise = null;
      throw err;
    });
  }
  return cachedStarterBundlePromise;
}

export function evaluatePracticeReleaseForClass(params: {
  quiz: Quiz;
  cohort?: ClassCohort;
  session?: { practiceReleaseMode?: string; practiceLockUntil?: string | null } | null;
  lessonDayNo?: number;
  todayIso?: string;
}): {
  mode: PracticeReleaseMode;
  isVisible: boolean;
  isOpen: boolean;
  isTeacherLocked: boolean;
  releaseDateIso: string | null;
  reason: string;
} {
  const { quiz, cohort, session, todayIso = getMyanmarTodayIso() } = params;
  const classOverride = cohort?.id ? quiz.releaseModeByClass?.[cohort.id] : undefined;

  // Only hide if the teacher/owner explicitly hid this set (or hid it for this class)
  if (
    quiz.published === false ||
    (classOverride === 'hidden' && quiz.editedByOwner === true) ||
    session?.practiceReleaseMode === 'hidden'
  ) {
    return {
      mode: 'hidden',
      isVisible: false,
      isOpen: false,
      isTeacherLocked: false,
      releaseDateIso: null,
      reason: 'Hidden by teacher',
    };
  }

  // Optional teacher/owner control ("Lock this practice until: <date>", default OFF).
  // Nothing is locked unless a teacher explicitly turned on a lock date in the future.
  const explicitTeacherLockDate = (
    (cohort?.id ? quiz.practiceLockByClass?.[cohort.id] : undefined) ||
    quiz.practiceLockUntil ||
    session?.practiceLockUntil ||
    cohort?.practiceLockUntil ||
    ''
  ).trim();

  if (explicitTeacherLockDate) {
    const lockYmd = explicitTeacherLockDate.slice(0, 10);
    const hasTimePart = explicitTeacherLockDate.length > 10;
    const isFuture = hasTimePart
      ? (() => {
          const parsedMs = Date.parse(explicitTeacherLockDate);
          return !Number.isNaN(parsedMs) ? parsedMs > Date.now() : lockYmd > todayIso;
        })()
      : lockYmd > todayIso;

    if (isFuture) {
      return {
        mode: 'follow_schedule',
        isVisible: true,
        isOpen: false,
        isTeacherLocked: true,
        releaseDateIso: explicitTeacherLockDate,
        reason: `Locked until ${explicitTeacherLockDate}`,
      };
    }
  }

  // Default = OPEN NOW for all lesson practice sets and unit review sets in the student's level
  return {
    mode: 'open_now',
    isVisible: true,
    isOpen: true,
    isTeacherLocked: false,
    releaseDateIso: null,
    reason: 'Open now',
  };
}

const LOCAL_STARTER_SEED_KEY = 'heinfinity_starter_seed_complete_v1';

export async function getFirestoreSeedStatus(): Promise<SeedStatusDoc | null> {
  const snap = await getDoc(doc(db, 'settings', 'seed'));
  if (!snap.exists()) return null;
  return snap.data() as SeedStatusDoc;
}

export function isStarterSeedComplete(status: SeedStatusDoc | null): boolean {
  if (!status) return false;
  return (
    status.empowerStructure?.version === STARTER_SEED_VERSION &&
    (status.empowerStructure?.count ?? 0) >= 253 &&
    status.lessonPractice?.version === STARTER_SEED_VERSION &&
    (status.lessonPractice?.count ?? 0) >= 2530 &&
    status.b2UnitBank?.version === STARTER_SEED_VERSION &&
    (status.b2UnitBank?.count ?? 0) >= 500
  );
}

export interface StarterSeedFailedDoc {
  path: string;
  col: string;
  id: string;
  reason: string;
}

interface BatchWriteOp {
  col: string;
  id: string;
  data: Record<string, unknown>;
}

function describeSeedWriteError(op: BatchWriteOp, err: unknown): string {
  const code = String((err as { code?: string })?.code || '');
  const rawMsg = err instanceof Error ? err.message : String(err ?? 'Unknown error');
  if (
    code === 'resource-exhausted' ||
    /quota limit exceeded|quota exceeded|resource-exhausted/i.test(rawMsg)
  ) {
    return 'Firestore free-tier daily quota limit reached (retry after daily quota reset)';
  }
  const data = stripUndefinedDeep(op.data);
  const idValid =
    typeof op.id === 'string' &&
    op.id.length >= 1 &&
    op.id.length <= 128 &&
    /^[a-zA-Z0-9_\-+]+$/.test(op.id);
  if (!idValid) {
    return `Invalid document ID "${op.id}" (must match ^[a-zA-Z0-9_\\-+]{1,128}$)`;
  }
  if (op.col === 'quizzes') {
    const qs = Array.isArray(data.questions) ? data.questions : [];
    if (qs.length < 1 || qs.length > 80) {
      return `Quiz questions count (${qs.length}) outside allowed range 1..80`;
    }
    if (typeof data.title !== 'string' || data.title.length < 1 || data.title.length > 180) {
      return `Quiz title length (${String(data.title || '').length}) outside 1..180`;
    }
  }
  if (op.col === 'questionBank') {
    if (data.status !== 'Approved') {
      return `Question status "${String(data.status)}" must be "Approved" for /questionBank`;
    }
    if (typeof data.prompt !== 'string' || data.prompt.length > 4000) {
      return `Question prompt length (${String(data.prompt || '').length}) exceeds 4000 chars`;
    }
  }
  return `${code ? `[${code}] ` : ''}${rawMsg}`;
}

async function commitSingleSliceWithFallback(
  slice: BatchWriteOp[],
  failedDocs: StarterSeedFailedDoc[],
  quotaAbortedRef: { aborted: boolean; reason: string }
): Promise<number> {
  if (slice.length === 0) return 0;
  if (quotaAbortedRef.aborted) {
    for (const op of slice) {
      failedDocs.push({
        path: `${op.col}/${op.id}`,
        col: op.col,
        id: op.id,
        reason: quotaAbortedRef.reason,
      });
    }
    return 0;
  }
  try {
    const batch = writeBatch(db);
    for (const op of slice) {
      batch.set(doc(db, op.col, op.id), stripUndefinedDeep(op.data));
    }
    await batch.commit();
    return slice.length;
  } catch (err) {
    const rawMsg = err instanceof Error ? err.message : String(err ?? '');
    const code = String((err as { code?: string })?.code || '');
    if (
      code === 'resource-exhausted' ||
      /quota limit exceeded|quota exceeded|resource-exhausted/i.test(rawMsg)
    ) {
      quotaAbortedRef.aborted = true;
      quotaAbortedRef.reason =
        'Firestore free-tier daily quota limit reached (retry after daily quota reset)';
      for (const op of slice) {
        failedDocs.push({
          path: `${op.col}/${op.id}`,
          col: op.col,
          id: op.id,
          reason: quotaAbortedRef.reason,
        });
      }
      return 0;
    }

    if (slice.length <= 1) {
      const op = slice[0];
      const reason = describeSeedWriteError(op, err);
      console.warn(`Starter seed write failed on ${op.col}/${op.id}: ${reason}`);
      failedDocs.push({
        path: `${op.col}/${op.id}`,
        col: op.col,
        id: op.id,
        reason,
      });
      return 0;
    }
    // Split into smaller sub-batches to isolate the exact failing document(s) and continue with the rest
    const mid = Math.ceil(slice.length / 2);
    const leftOk = await commitSingleSliceWithFallback(
      slice.slice(0, mid),
      failedDocs,
      quotaAbortedRef
    );
    const rightOk = await commitSingleSliceWithFallback(
      slice.slice(mid),
      failedDocs,
      quotaAbortedRef
    );
    return leftOk + rightOk;
  }
}

async function commitInChunks(
  ops: BatchWriteOp[],
  chunkSize: number,
  failedDocs: StarterSeedFailedDoc[],
  quotaAbortedRef: { aborted: boolean; reason: string },
  onChunkDone: (writtenSoFar: number, total: number) => void
): Promise<number> {
  // Cap each writeBatch at 40 ops (<= 400) so total rule function invocations per Commit RPC stay well below Firestore's 1,000 limit
  const safeChunkSize = Math.min(chunkSize, 40);
  const total = ops.length;
  const slices: BatchWriteOp[][] = [];
  for (let i = 0; i < total; i += safeChunkSize) {
    slices.push(ops.slice(i, i + safeChunkSize));
  }

  let processedOps = 0;
  let succeededOps = 0;
  const concurrency = 4;
  for (let i = 0; i < slices.length; i += concurrency) {
    const group = slices.slice(i, i + concurrency);
    await Promise.all(
      group.map(async (slice) => {
        const ok = await commitSingleSliceWithFallback(slice, failedDocs, quotaAbortedRef);
        succeededOps += ok;
        processedOps += slice.length;
        onChunkDone(Math.min(processedOps, total), total);
      })
    );
  }
  return succeededOps;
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
  failedDocs: StarterSeedFailedDoc[];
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
          failedDocs: [],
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
          failedDocs: [],
        };
      }
    } catch {
      const bundle = await loadStaticStarterBundle(actor);
      return {
        skippedAlreadySeeded: true,
        bundle,
        writtenCount: 0,
        preservedOwnerEdits: 0,
        failedDocs: [],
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
    // Collection may be empty or offline on first run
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
  const failedDocs: StarterSeedFailedDoc[] = [];
  const quotaAbortedRef = { aborted: false, reason: '' };
  let progressProcessed = 0;

  onProgress?.({
    phase: 'writing',
    label: `Loading Empower structure… 0 / ${bundle.contentLessons.length}`,
    completed: 0,
    total: totalToWrite,
  });

  const structWritten = await commitInChunks(
    structureOps,
    400,
    failedDocs,
    quotaAbortedRef,
    (doneChunk) => {
      progressProcessed = doneChunk;
      onProgress?.({
        phase: 'writing',
        label: `Loading Empower structure & lessons… ${Math.min(doneChunk, bundle.contentLessons.length)} / ${bundle.contentLessons.length}`,
        completed: progressProcessed,
        total: totalToWrite,
      });
    }
  );

  const afterStruct = structureOps.length;
  const quizzesWritten = await commitInChunks(
    quizOps,
    400,
    failedDocs,
    quotaAbortedRef,
    (doneChunk) => {
      progressProcessed = afterStruct + doneChunk;
      onProgress?.({
        phase: 'writing',
        label: `Creating lesson practice sets… ${doneChunk} / ${quizOps.length}`,
        completed: progressProcessed,
        total: totalToWrite,
      });
    }
  );

  const afterQuizzes = afterStruct + quizOps.length;
  const questionsWritten = await commitInChunks(
    questionOps,
    400,
    failedDocs,
    quotaAbortedRef,
    (doneChunk) => {
      progressProcessed = afterQuizzes + doneChunk;
      const lpDisplay = Math.min(doneChunk, bundle.lessonPracticeQuestions.length);
      onProgress?.({
        phase: 'writing',
        label:
          doneChunk <= bundle.lessonPracticeQuestions.length
            ? `Loading lesson practice… ${lpDisplay.toLocaleString()} / ${bundle.lessonPracticeQuestions.length.toLocaleString()}`
            : `Loading B2 unit bank… ${(doneChunk - bundle.lessonPracticeQuestions.length).toLocaleString()} / ${bundle.b2BankQuestions.length.toLocaleString()}`,
        completed: progressProcessed,
        total: totalToWrite,
      });
    }
  );

  const actualWrittenCount = structWritten + quizzesWritten + questionsWritten;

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

  if (!quotaAbortedRef.aborted) {
    try {
      await setDoc(doc(db, 'settings', 'seed'), stripUndefinedDeep(seedDoc));
      try {
        localStorage.setItem(LOCAL_STARTER_SEED_KEY, String(STARTER_SEED_VERSION));
      } catch {
        // ignore
      }
    } catch (seedErr) {
      failedDocs.push({
        path: 'settings/seed',
        col: 'settings',
        id: 'seed',
        reason: describeSeedWriteError(
          { col: 'settings', id: 'seed', data: seedDoc as unknown as Record<string, unknown> },
          seedErr
        ),
      });
    }
  }

  const sampleFailedSummary =
    failedDocs.length > 0
      ? `${failedDocs.length} doc(s) failed (${failedDocs
          .slice(0, 3)
          .map((f) => `${f.path}: ${f.reason}`)
          .join('; ')})`
      : undefined;

  onProgress?.({
    phase: 'done',
    label: `Loaded ${bundle.contentLessons.length} lessons · ${allQuizzes.length} practice sets · ${allQuestions.length.toLocaleString()} questions`,
    completed: totalToWrite,
    total: totalToWrite,
    ...(sampleFailedSummary ? { detail: sampleFailedSummary } : {}),
  });

  return {
    skippedAlreadySeeded: false,
    bundle,
    writtenCount: actualWrittenCount,
    preservedOwnerEdits,
    failedDocs,
  };
}