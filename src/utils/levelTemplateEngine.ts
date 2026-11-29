import Papa from 'papaparse';
import {
  ClassCohort,
  ClassSession,
  LessonItem,
  LessonPlanMode,
  Quiz,
  SessionKind,
  SpeakingMode,
} from '../types/hq';
import { EmpowerStructureRow, SEED_CSV_PATHS } from '../services/starterSeedService';
import { formatLevelDisplayCode, isSameLevel, normalizeLevelId } from './quizEngine';
import { sanitizeId } from './myanmar';

export { formatLevelDisplayCode, isSameLevel, normalizeLevelId };

export type ClassReleaseMode = 'follow_schedule' | 'open_now' | 'hidden';

export interface SessionLessonAssignment {
  kind: SessionKind;
  lessonCode?: string;
  lessonLevelId?: string;
  lessonTitle?: string;
  practiceSetId?: string;
  studioLessonId?: string;
  topic?: string;
  practiceReleaseMode?: 'follow_schedule' | 'follow_session_date' | 'open_now' | 'hidden';
}

export interface LevelTemplateCounts {
  levelNumber: number;
  levelId: string;
  displayCode: string;
  levelLabel: string;
  cardTitle: string;
  lessonCount: number;
  lessonPracticeSetCount: number;
  unitReviewSetCount: number;
  totalPracticeSetCount: number;
  unitCount: number;
  optionalLessonCount: number;
  coreClassDayCount: number;
  activeClassDayCount: number;
  greenSummaryHeadline: string;
  greenSummaryMeta: string;
}

export interface EmpowerLessonStructureItem {
  levelNo: number;
  levelId: string;
  displayCode: string;
  unitNumber: number;
  unitName: string;
  unitTopicLabel: string;
  shortLessonCode: string;
  lessonCode: string;
  lessonName: string;
  lessonType: string;
  countsAsClassDay: boolean;
  coreDayNo: number | null;
  objective: string;
  grammar: string;
  vocabulary: string;
  pronunciation: string;
  everydayEnglishOrWriting: string;
  framework: string;
  practiceSetId: string;
  order: number;
}

export interface ScheduledLessonPreviewRow {
  scheduledDayNo: number | null;
  structureCoreDayNo: number | null;
  isOptionalCD: boolean;
  scheduledAsClassDay: boolean;
  dateIso: string | null;
  effectivePracticeReleaseDateIso: string | null;
  lessonCode: string;
  shortLessonCode: string;
  unitNumber: number;
  unitName: string;
  unitTopicLabel: string;
  lessonName: string;
  lessonType: string;
  practiceSetId: string;
  alreadyInClass: boolean;
  lessonItem: LessonItem;
}

export const EXTRA_TOPIC_SUGGESTIONS = ['Speaking club', 'Exam prep'] as const;

const B2_REVIEW_SKILL_SLUGS = [
  'GRAMMAR',
  'VOCAB',
  'READING',
  'LISTENING',
  'WRITING',
  'SPEAKING',
  'PRONUNCIATION',
] as const;

const LEVEL_METADATA: Record<
  string,
  {
    levelNumber: number;
    displayCode: string;
    lessonCount: number;
    lessonPracticeSetCount: number;
    unitReviewSetCount: number;
    unitCount: number;
    optionalLessonCount: number;
    coreClassDayCount: number;
  }
> = {
  A1: {
    levelNumber: 1,
    displayCode: 'A1',
    lessonCount: 36,
    lessonPracticeSetCount: 36,
    unitReviewSetCount: 0,
    unitCount: 12,
    optionalLessonCount: 12,
    coreClassDayCount: 24,
  },
  A2: {
    levelNumber: 2,
    displayCode: 'A2',
    lessonCount: 49,
    lessonPracticeSetCount: 49,
    unitReviewSetCount: 0,
    unitCount: 13,
    optionalLessonCount: 24,
    coreClassDayCount: 25,
  },
  B1: {
    levelNumber: 3,
    displayCode: 'B1',
    lessonCount: 48,
    lessonPracticeSetCount: 48,
    unitReviewSetCount: 0,
    unitCount: 12,
    optionalLessonCount: 24,
    coreClassDayCount: 24,
  },
  B1P: {
    levelNumber: 4,
    displayCode: 'B1+',
    lessonCount: 40,
    lessonPracticeSetCount: 40,
    unitReviewSetCount: 0,
    unitCount: 10,
    optionalLessonCount: 20,
    coreClassDayCount: 20,
  },
  B2: {
    levelNumber: 5,
    displayCode: 'B2',
    lessonCount: 40,
    lessonPracticeSetCount: 40,
    unitReviewSetCount: 70,
    unitCount: 10,
    optionalLessonCount: 20,
    coreClassDayCount: 20,
  },
  C1: {
    levelNumber: 6,
    displayCode: 'C1',
    lessonCount: 40,
    lessonPracticeSetCount: 40,
    unitReviewSetCount: 0,
    unitCount: 10,
    optionalLessonCount: 20,
    coreClassDayCount: 20,
  },
};

let cachedStructureItems: EmpowerLessonStructureItem[] | null = null;
let structureLoadPromise: Promise<EmpowerLessonStructureItem[]> | null = null;

function cleanStr(val: unknown): string {
  return String(val ?? '').trim();
}

export function formatUnitTopicChip(unitNumber: number, rawUnitName: string): string {
  const cleaned = cleanStr(rawUnitName);
  if (unitNumber === 0) {
    return 'Unit 0 · Welcome';
  }
  // Convert "Unit 01 · Communicating" or "Unit 1: Communicating" -> "Unit 1 · Communicating"
  const stripped = cleaned
    .replace(/^Unit\s*0?\d+\s*[·:—-]\s*/i, '')
    .trim();
  return stripped ? `Unit ${unitNumber} · ${stripped}` : `Unit ${unitNumber}`;
}

function parseEmpowerStructureCsv(csvText: string): EmpowerLessonStructureItem[] {
  const cleaned = csvText.replace(/^\uFEFF/, '');
  const parsed = Papa.parse<EmpowerStructureRow>(cleaned, {
    header: true,
    skipEmptyLines: 'greedy',
    transformHeader: (h) => h.replace(/^\uFEFF/, '').trim(),
  });
  const rows = (parsed.data || []).filter((r) => cleanStr(r.lesson_id).length > 0);
  return rows.map((row, idx) => {
    const levelId = normalizeLevelId(row.level_code || row.cefr);
    const displayCode = formatLevelDisplayCode(levelId);
    const levelNo = Math.max(1, Number(row.level_no) || LEVEL_METADATA[levelId]?.levelNumber || 1);
    const unitNumber = Math.max(0, Number(row.unit_no) || 0);
    const unitName = cleanStr(row.unit_name) || (unitNumber === 0 ? 'Welcome' : `Unit ${unitNumber}`);
    const lessonCode = cleanStr(row.lesson_id);
    const shortLessonCode = cleanStr(row.lesson_code);
    const lessonName = cleanStr(row.lesson_name) || shortLessonCode;
    const countsAsClassDay = cleanStr(row.counts_as_class_day).toLowerCase() === 'yes';
    const rawDayNo = Number(row.day_no);
    const coreDayNo = !Number.isNaN(rawDayNo) && rawDayNo > 0 ? rawDayNo : null;

    return {
      levelNo,
      levelId,
      displayCode,
      unitNumber,
      unitName,
      unitTopicLabel: formatUnitTopicChip(unitNumber, unitName),
      shortLessonCode,
      lessonCode,
      lessonName,
      lessonType: cleanStr(row.lesson_type),
      countsAsClassDay,
      coreDayNo,
      objective: cleanStr(row.objective),
      grammar: cleanStr(row.grammar),
      vocabulary: cleanStr(row.vocabulary),
      pronunciation: cleanStr(row.pronunciation),
      everydayEnglishOrWriting: cleanStr(row.everyday_english_or_writing),
      framework: cleanStr(row.framework),
      practiceSetId: `${lessonCode}-PRAC`,
      order: idx + 1,
    };
  });
}

export async function ensureEmpowerStructureLoaded(): Promise<EmpowerLessonStructureItem[]> {
  if (cachedStructureItems && cachedStructureItems.length > 0) {
    return cachedStructureItems;
  }
  if (!structureLoadPromise) {
    structureLoadPromise = fetch(SEED_CSV_PATHS.empowerStructure)
      .then((res) => {
        if (!res.ok) throw new Error(`Failed to fetch ${SEED_CSV_PATHS.empowerStructure}`);
        return res.text();
      })
      .then((text) => {
        cachedStructureItems = parseEmpowerStructureCsv(text);
        return cachedStructureItems;
      })
      .catch((err) => {
        structureLoadPromise = null;
        throw err;
      });
  }
  return structureLoadPromise;
}

if (typeof window !== 'undefined') {
  void ensureEmpowerStructureLoaded().catch(() => undefined);
}

export function getStructureItemsForLevel(
  rawLevelId: string,
  allLessons: LessonItem[] = []
): EmpowerLessonStructureItem[] {
  const normLevel = normalizeLevelId(rawLevelId);
  const displayCode = formatLevelDisplayCode(normLevel);
  const levelNo = LEVEL_METADATA[normLevel]?.levelNumber || 1;

  if (cachedStructureItems && cachedStructureItems.length > 0) {
    const matched = cachedStructureItems.filter((item) => isSameLevel(item.levelId, normLevel));
    if (matched.length > 0) return matched;
  }

  // Fallback to level-scoped LessonItems already loaded in memory
  const fromLessonItems = allLessons
    .filter((li) => li.scope === 'level' && isSameLevel(li.levelId, normLevel) && li.lessonCode)
    .sort((a, b) => a.unitNumber - b.unitNumber || (a.order || 0) - (b.order || 0));

  return fromLessonItems.map((li, idx) => {
    const lessonCode = li.lessonCode || li.id.replace(/^li_/, '');
    const shortCode = li.shortLessonCode || lessonCode.split('-').pop() || '';
    const unitName = li.topic || (li.unitNumber === 0 ? 'Welcome' : `Unit ${li.unitNumber}`);
    const strippedName = li.title.startsWith(`${lessonCode} · `)
      ? li.title.slice(`${lessonCode} · `.length)
      : li.title;
    const isOptional =
      li.countsAsClassDay === false ||
      /[0-9]+[CD]$/i.test(shortCode) ||
      (li.lessonType || '').toLowerCase().includes('optional');

    return {
      levelNo,
      levelId: normLevel,
      displayCode,
      unitNumber: li.unitNumber,
      unitName,
      unitTopicLabel: formatUnitTopicChip(li.unitNumber, unitName),
      shortLessonCode: shortCode,
      lessonCode,
      lessonName: strippedName,
      lessonType: li.lessonType || (isOptional ? 'Optional lesson' : 'Core lesson'),
      countsAsClassDay: !isOptional,
      coreDayNo: li.dayNo || null,
      objective: li.objective || li.instructions || '',
      grammar: li.grammar || '',
      vocabulary: li.vocabulary || '',
      pronunciation: li.pronunciation || '',
      everydayEnglishOrWriting: li.everydayEnglishOrWriting || '',
      framework: li.framework || '',
      practiceSetId: li.practiceSetId || `${lessonCode}-PRAC`,
      order: li.order || idx + 1,
    };
  });
}

export function getLevelTemplateSummary(
  rawLevelId: string,
  includeOptionalLessons = true
): LevelTemplateCounts {
  const normLevel = normalizeLevelId(rawLevelId);
  const meta = LEVEL_METADATA[normLevel] || LEVEL_METADATA.B2;
  const displayCode = meta.displayCode;
  const levelLabel = `${displayCode} (Level ${meta.levelNumber})`;
  const totalPracticeSetCount = meta.lessonPracticeSetCount + meta.unitReviewSetCount;
  const activeClassDayCount = includeOptionalLessons
    ? meta.lessonCount
    : meta.coreClassDayCount;

  let greenSummaryHeadline = `${levelLabel}: ${meta.lessonCount} lessons, ${meta.lessonPracticeSetCount} practice sets`;
  if (normLevel === 'A2') {
    greenSummaryHeadline = `A2 (Level 2): 49 lessons (incl. Unit 0 Welcome), 49 practice sets`;
  } else if (normLevel === 'B2') {
    greenSummaryHeadline = `B2 (Level 5): 40 lessons, 40 practice sets + 70 B2 unit review sets (110 practice sets total)`;
  }

  const greenSummaryMeta = `Units: ${meta.unitCount} · Optional lessons (C/D): ${meta.optionalLessonCount} · Class days: ${activeClassDayCount}${
    includeOptionalLessons
      ? ` (${meta.coreClassDayCount} core + ${meta.optionalLessonCount} optional C/D)`
      : ` (core A/B only; ${meta.optionalLessonCount} C/D as extra practice)`
  }`;

  return {
    levelNumber: meta.levelNumber,
    levelId: normLevel,
    displayCode,
    levelLabel,
    cardTitle: `Copy ${displayCode} level template`,
    lessonCount: meta.lessonCount,
    lessonPracticeSetCount: meta.lessonPracticeSetCount,
    unitReviewSetCount: meta.unitReviewSetCount,
    totalPracticeSetCount,
    unitCount: meta.unitCount,
    optionalLessonCount: meta.optionalLessonCount,
    coreClassDayCount: meta.coreClassDayCount,
    activeClassDayCount,
    greenSummaryHeadline,
    greenSummaryMeta,
  };
}

export function getRealUnitTopicsForLevel(
  rawLevelId: string,
  allLessons: LessonItem[] = []
): string[] {
  const items = getStructureItemsForLevel(rawLevelId, allLessons);
  if (items.length > 0) {
    const seen = new Set<string>();
    const out: string[] = [];
    for (const item of items) {
      if (!seen.has(item.unitTopicLabel)) {
        seen.add(item.unitTopicLabel);
        out.push(item.unitTopicLabel);
      }
    }
    return out;
  }
  const normLevel = normalizeLevelId(rawLevelId);
  const meta = LEVEL_METADATA[normLevel] || LEVEL_METADATA.B2;
  const fallback: string[] = [];
  if (normLevel === 'A2') fallback.push('Unit 0 · Welcome');
  const maxUnit = normLevel === 'A2' ? 12 : meta.unitCount;
  for (let u = 1; u <= maxUnit; u++) {
    fallback.push(`Unit ${u}`);
  }
  return fallback;
}

export function getMasterPracticeSetIdsForLevel(
  rawLevelId: string,
  allLessons: LessonItem[] = [],
  allQuizzes: Quiz[] = []
): string[] {
  const normLevel = normalizeLevelId(rawLevelId);
  const structureItems = getStructureItemsForLevel(normLevel, allLessons);
  const setIds = new Set<string>();

  for (const item of structureItems) {
    setIds.add(item.practiceSetId);
  }

  // For B2, also link all 70 B2 unit review sets (7 skills x 10 units)
  if (normLevel === 'B2') {
    for (let u = 1; u <= 10; u++) {
      const unitCode = String(u).padStart(2, '0');
      for (const skillSlug of B2_REVIEW_SKILL_SLUGS) {
        setIds.add(`L5-B2-U${unitCode}-PRAC-${skillSlug}`);
      }
    }
  }

  // Also include any existing master level quizzes in Firestore (no classId)
  for (const qz of allQuizzes) {
    if (!qz.classId && isSameLevel(qz.levelId, normLevel)) {
      setIds.add(qz.id);
    }
  }

  return Array.from(setIds);
}

export function getAllEmpowerStructureItems(
  allLessons: LessonItem[] = []
): EmpowerLessonStructureItem[] {
  if (cachedStructureItems && cachedStructureItems.length > 0) {
    return cachedStructureItems;
  }
  const levels = ['A1', 'A2', 'B1', 'B1P', 'B2', 'C1'];
  const all: EmpowerLessonStructureItem[] = [];
  for (const lvl of levels) {
    all.push(...getStructureItemsForLevel(lvl, allLessons));
  }
  return all;
}

/**
 * Generates all valid class dates strictly between `startDate` and `endDate` (inclusive),
 * matching `scheduleDays` (e.g. ['Mon', 'Tue']) and skipping `skipHolidayDates` and `customSkippedDates`.
 */
export function generateValidClassDatesInRange(params: {
  startDate: string;
  endDate: string;
  scheduleDays: string[];
  skipHolidayDates: string[];
  customSkippedDates?: string[];
  maxDates?: number;
}): string[] {
  const {
    startDate,
    endDate,
    scheduleDays,
    skipHolidayDates,
    customSkippedDates = [],
    maxDates = 365,
  } = params;

  if (!startDate || !endDate || endDate < startDate) return [];
  const activeDays = scheduleDays.length > 0 ? scheduleDays : ['Mon', 'Wed'];
  const start = new Date(`${startDate}T00:00:00Z`);
  const end = new Date(`${endDate}T00:00:00Z`);
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) return [];

  const dayMap: Record<number, string> = {
    0: 'Sun',
    1: 'Mon',
    2: 'Tue',
    3: 'Wed',
    4: 'Thu',
    5: 'Fri',
    6: 'Sat',
  };

  const skipSet = new Set<string>([...skipHolidayDates, ...customSkippedDates]);
  const dates: string[] = [];
  const cursor = new Date(start);
  let safety = 0;

  while (cursor <= end && dates.length < maxDates && safety < 1100) {
    safety++;
    const iso = cursor.toISOString().slice(0, 10);
    const dayName = dayMap[cursor.getUTCDay()];
    if (activeDays.includes(dayName) && !skipSet.has(iso)) {
      dates.push(iso);
    }
    cursor.setUTCDate(cursor.getUTCDate() + 1);
  }

  return dates;
}

/**
 * Generates at least `neededCount` valid class dates starting on or after `startDate`,
 * matching `scheduleDays` (e.g. ['Tue', 'Thu']) and skipping both `skipHolidayDates` and `customSkippedDates`.
 */
export function generateValidClassDates(params: {
  startDate: string;
  scheduleDays: string[];
  skipHolidayDates: string[];
  customSkippedDates?: string[];
  neededCount: number;
}): string[] {
  const {
    startDate,
    scheduleDays,
    skipHolidayDates,
    customSkippedDates = [],
    neededCount,
  } = params;

  if (!startDate || neededCount <= 0) return [];
  const activeDays = scheduleDays.length > 0 ? scheduleDays : ['Mon', 'Wed'];
  const start = new Date(`${startDate}T00:00:00Z`);
  if (Number.isNaN(start.getTime())) return [];

  const dayMap: Record<number, string> = {
    0: 'Sun',
    1: 'Mon',
    2: 'Tue',
    3: 'Wed',
    4: 'Thu',
    5: 'Fri',
    6: 'Sat',
  };

  const skipSet = new Set<string>([...skipHolidayDates, ...customSkippedDates]);
  const dates: string[] = [];
  const cursor = new Date(start);
  let safety = 0;

  while (dates.length < neededCount && safety < 730) {
    safety++;
    const iso = cursor.toISOString().slice(0, 10);
    const dayName = dayMap[cursor.getUTCDay()];
    if (activeDays.includes(dayName) && !skipSet.has(iso)) {
      dates.push(iso);
    }
    cursor.setUTCDate(cursor.getUTCDate() + 1);
  }

  return dates;
}

/**
 * Given a row's current date `oldDateIso` and a target `newDateIso` (where `newDateIso > oldDateIso`),
 * returns all scheduled class dates between `oldDateIso` (inclusive) and `newDateIso` (exclusive)
 * so that adding them to `customSkippedDates` shifts this lesson to `newDateIso` and pushes all later lessons forward automatically.
 */
export function computeSkippedDatesToShiftLesson(params: {
  oldDateIso: string;
  newDateIso: string;
  scheduleDays: string[];
  skipHolidayDates: string[];
}): string[] {
  const { oldDateIso, newDateIso, scheduleDays, skipHolidayDates } = params;
  if (!oldDateIso || !newDateIso || newDateIso <= oldDateIso) return [];

  const activeDays = scheduleDays.length > 0 ? scheduleDays : ['Mon', 'Wed'];
  const start = new Date(`${oldDateIso}T00:00:00Z`);
  const target = new Date(`${newDateIso}T00:00:00Z`);
  if (Number.isNaN(start.getTime()) || Number.isNaN(target.getTime())) return [];

  const dayMap: Record<number, string> = {
    0: 'Sun',
    1: 'Mon',
    2: 'Tue',
    3: 'Wed',
    4: 'Thu',
    5: 'Fri',
    6: 'Sat',
  };
  const holidaySet = new Set(skipHolidayDates);
  const toSkip: string[] = [];
  const cursor = new Date(start);
  let safety = 0;

  while (cursor < target && safety < 365) {
    safety++;
    const iso = cursor.toISOString().slice(0, 10);
    const dayName = dayMap[cursor.getUTCDay()];
    if (activeDays.includes(dayName) && !holidaySet.has(iso)) {
      toSkip.push(iso);
    }
    cursor.setUTCDate(cursor.getUTCDate() + 1);
  }
  return toSkip;
}

export function computeEndTime(startTime: string, durationMinutes: number): string {
  const [hStr, mStr] = (startTime || '19:30').split(':');
  const startTotal = (Number(hStr) || 19) * 60 + (Number(mStr) || 0);
  const endTotal = (startTotal + (Number(durationMinutes) || 60)) % (24 * 60);
  const eh = String(Math.floor(endTotal / 60)).padStart(2, '0');
  const em = String(endTotal % 60).padStart(2, '0');
  return `${eh}:${em}`;
}

export function buildAutoScheduleForLevel(params: {
  levelId: string;
  classId?: string;
  className?: string;
  scheduleDays: string[];
  startTimeMmt: string;
  durationMinutes: number;
  startDate: string;
  endDate?: string;
  lessonPlanMode?: LessonPlanMode;
  selectedLessonCodes?: string[];
  sessionAssignments?: Record<string, SessionLessonAssignment>;
  meetingUrl?: string;
  skipHolidayDates: string[];
  customSkippedDates?: string[];
  includeOptionalLessons: boolean;
  customLessonOrder?: string[];
  allLessons?: LessonItem[];
  allQuizzes?: Quiz[];
  existingClassLessons?: LessonItem[];
}): {
  rows: ScheduledLessonPreviewRow[];
  sessions: ClassSession[];
  lessonItems: LessonItem[];
  lessonScheduleMap: Record<string, string>;
  linkedPracticeSetIds: string[];
  computedEndDate: string;
  validDates: string[];
  fitCount: number;
  totalCandidateLessons: number;
  candidateLessons: EmpowerLessonStructureItem[];
} {
  const {
    levelId,
    classId = '',
    className = 'New Class',
    scheduleDays,
    startTimeMmt,
    durationMinutes,
    startDate,
    endDate,
    lessonPlanMode = 'empower_order',
    selectedLessonCodes,
    sessionAssignments = {},
    meetingUrl = '',
    skipHolidayDates,
    customSkippedDates = [],
    includeOptionalLessons,
    customLessonOrder = [],
    allLessons = [],
    allQuizzes = [],
    existingClassLessons = [],
  } = params;

  const rawItems = getStructureItemsForLevel(levelId, allLessons);
  const allStructureItems = getAllEmpowerStructureItems(allLessons);
  const structureByCode = new Map<string, EmpowerLessonStructureItem>();
  for (const item of allStructureItems) {
    structureByCode.set(item.lessonCode, item);
  }

  // Apply custom lesson order if teacher dragged lessons to reorder
  const orderedItems = [...rawItems];
  if (customLessonOrder.length > 0) {
    const orderIndex = new Map<string, number>();
    customLessonOrder.forEach((code, idx) => orderIndex.set(code, idx));
    orderedItems.sort((a, b) => {
      const ia = orderIndex.has(a.lessonCode) ? orderIndex.get(a.lessonCode)! : 9999 + a.order;
      const ib = orderIndex.has(b.lessonCode) ? orderIndex.get(b.lessonCode)! : 9999 + b.order;
      return ia - ib;
    });
  }

  const candidateLessons = orderedItems.filter(
    (item) => item.countsAsClassDay || includeOptionalLessons
  );

  // Determine valid class dates strictly from startDate..endDate when endDate is given
  const validDates =
    endDate && endDate >= startDate
      ? generateValidClassDatesInRange({
          startDate,
          endDate,
          scheduleDays,
          skipHolidayDates,
          customSkippedDates,
        })
      : generateValidClassDates({
          startDate,
          scheduleDays,
          skipHolidayDates,
          customSkippedDates,
          neededCount: candidateLessons.length,
        });

  const existingCodes = new Set(
    existingClassLessons
      .map((li) => li.lessonCode || '')
      .filter(Boolean)
  );

  const selectedSet =
    selectedLessonCodes && selectedLessonCodes.length > 0
      ? new Set(selectedLessonCodes)
      : null;

  const activeEmpowerLessons = selectedSet
    ? candidateLessons.filter((item) => selectedSet.has(item.lessonCode))
    : candidateLessons;

  let dateCursor = 0;
  const lessonScheduleMap: Record<string, string> = {};
  const unitFirstDateMap = new Map<number, string>();
  const endTimeMmt = computeEndTime(startTimeMmt, durationMinutes);

  if (lessonPlanMode === 'flexible' || lessonPlanMode === 'no_lesson_link') {
    const sessions: ClassSession[] = [];
    const lessonItems: LessonItem[] = [];
    const linkedPracticeSets = new Set<string>();
    const rows: ScheduledLessonPreviewRow[] = [];

    validDates.forEach((dateIso, sIdx) => {
      const assign =
        sessionAssignments[dateIso] ||
        sessionAssignments[String(sIdx)] ||
        undefined;

      const matchedStructure =
        assign?.lessonCode ? structureByCode.get(assign.lessonCode) : undefined;

      const effectiveKind: SessionKind =
        assign?.kind ||
        (lessonPlanMode === 'no_lesson_link' ? 'custom_topic' : 'lesson');

      let topic =
        lessonPlanMode === 'no_lesson_link'
          ? assign?.topic?.trim() || `Session ${sIdx + 1}`
          : 'Lesson to be set';
      let lessonCode: string | undefined;
      let lessonLevelId: string | undefined;
      let lessonTitle: string | undefined;
      let practiceSetId: string | undefined;
      let studioLessonId: string | undefined;

      if (effectiveKind === 'review') {
        topic = assign?.topic?.trim() || 'Review / Free conversation';
      } else if (effectiveKind === 'custom_topic') {
        topic = assign?.topic?.trim() || `Session ${sIdx + 1}`;
      } else if (effectiveKind === 'studio_lesson' && assign?.studioLessonId) {
        studioLessonId = assign.studioLessonId;
        lessonTitle = assign.lessonTitle || assign.topic || 'Content Studio Lesson';
        topic = lessonTitle;
      } else if (matchedStructure) {
        lessonCode = matchedStructure.lessonCode;
        lessonLevelId = matchedStructure.levelId;
        lessonTitle = `${matchedStructure.lessonCode} · ${matchedStructure.lessonName}`;
        practiceSetId = matchedStructure.practiceSetId;
        topic = lessonTitle.slice(0, 190);
        lessonScheduleMap[lessonCode] = dateIso;
        linkedPracticeSets.add(practiceSetId);

        const deterministicId = classId
          ? sanitizeId(`li_${classId}_${matchedStructure.lessonCode}`)
          : sanitizeId(`li_${matchedStructure.lessonCode}`);

        const li: LessonItem = {
          id: deterministicId,
          levelId, // Keep class levelId so level lock works even for cross-level assigned lessons
          unitNumber: matchedStructure.unitNumber,
          ...(classId ? { classId } : {}),
          scope: 'class',
          topic: matchedStructure.unitTopicLabel.slice(0, 120),
          title: lessonTitle.slice(0, 180),
          type: 'Quiz',
          url: `/app/practice?set=${matchedStructure.practiceSetId}`,
          instructions: (
            matchedStructure.objective ||
            `Complete lesson practice ${matchedStructure.practiceSetId}.`
          ).slice(0, 2000),
          releaseDate:
            assign?.practiceReleaseMode === 'open_now'
              ? startDate
              : dateIso,
          order: sIdx + 1,
          published: assign?.practiceReleaseMode !== 'hidden',
          lessonCode: matchedStructure.lessonCode,
          shortLessonCode: matchedStructure.shortLessonCode,
          lessonType: matchedStructure.lessonType,
          countsAsClassDay: true,
          dayNo: sIdx + 1,
          ...(matchedStructure.objective
            ? { objective: matchedStructure.objective.slice(0, 400) }
            : {}),
          ...(matchedStructure.grammar
            ? { grammar: matchedStructure.grammar.slice(0, 400) }
            : {}),
          ...(matchedStructure.vocabulary
            ? { vocabulary: matchedStructure.vocabulary.slice(0, 400) }
            : {}),
          ...(matchedStructure.pronunciation
            ? { pronunciation: matchedStructure.pronunciation.slice(0, 400) }
            : {}),
          ...(matchedStructure.everydayEnglishOrWriting
            ? {
                everydayEnglishOrWriting:
                  matchedStructure.everydayEnglishOrWriting.slice(0, 400),
              }
            : {}),
          ...(matchedStructure.framework
            ? { framework: matchedStructure.framework.slice(0, 80) }
            : {}),
          practiceSetId: matchedStructure.practiceSetId,
        };
        lessonItems.push(li);
        rows.push({
          scheduledDayNo: sIdx + 1,
          structureCoreDayNo: matchedStructure.coreDayNo,
          isOptionalCD: !matchedStructure.countsAsClassDay,
          scheduledAsClassDay: true,
          dateIso,
          effectivePracticeReleaseDateIso: li.releaseDate || dateIso,
          lessonCode: matchedStructure.lessonCode,
          shortLessonCode: matchedStructure.shortLessonCode,
          unitNumber: matchedStructure.unitNumber,
          unitName: matchedStructure.unitName,
          unitTopicLabel: matchedStructure.unitTopicLabel,
          lessonName: matchedStructure.lessonName,
          lessonType: matchedStructure.lessonType,
          practiceSetId: matchedStructure.practiceSetId,
          alreadyInClass: existingCodes.has(matchedStructure.lessonCode),
          lessonItem: li,
        });
      } else if (assign?.lessonCode || assign?.practiceSetId) {
        lessonCode = assign.lessonCode;
        lessonLevelId = assign.lessonLevelId || levelId;
        lessonTitle =
          assign.lessonTitle ||
          assign.topic ||
          (lessonCode ? `${lessonCode} · Lesson` : `Session ${sIdx + 1}`);
        practiceSetId =
          assign.practiceSetId || (lessonCode ? `${lessonCode}-PRAC` : undefined);
        topic = (assign.topic || lessonTitle).slice(0, 190);
        if (lessonCode) {
          lessonScheduleMap[lessonCode] = dateIso;
        }
        if (practiceSetId) {
          linkedPracticeSets.add(practiceSetId);
        }
        const unitMatch = (lessonCode || '').match(/-U(\d+)-/i);
        const inferredUnit = unitMatch ? Math.max(0, Number(unitMatch[1]) || 1) : 1;
        const deterministicId = classId
          ? sanitizeId(`li_${classId}_${lessonCode || sIdx + 1}`)
          : sanitizeId(`li_${lessonCode || sIdx + 1}`);
        const li: LessonItem = {
          id: deterministicId,
          levelId,
          unitNumber: inferredUnit,
          ...(classId ? { classId } : {}),
          scope: 'class',
          topic: `Unit ${inferredUnit}`,
          title: lessonTitle.slice(0, 180),
          type: 'Quiz',
          url: `/app/practice?set=${practiceSetId || ''}`,
          instructions: `Complete lesson practice ${practiceSetId || lessonTitle}.`.slice(
            0,
            2000
          ),
          releaseDate:
            assign?.practiceReleaseMode === 'open_now' ? startDate : dateIso,
          order: sIdx + 1,
          published: assign?.practiceReleaseMode !== 'hidden',
          ...(lessonCode ? { lessonCode } : {}),
          countsAsClassDay: true,
          dayNo: sIdx + 1,
          ...(practiceSetId ? { practiceSetId } : {}),
        };
        lessonItems.push(li);
      } else if (assign?.topic) {
        topic = assign.topic.trim().slice(0, 190);
      }

      const sessId = classId
        ? sanitizeId(`${classId}_sess_${dateIso}_${sIdx + 1}`)
        : sanitizeId(`wiz_sess_${dateIso}_${sIdx + 1}`);

      sessions.push({
        id: sessId,
        classId,
        className: className || 'New Class',
        levelId,
        teacherIds: [],
        studentIds: [],
        guardianIds: [],
        date: dateIso,
        startTimeMmt,
        endTimeMmt,
        durationHours: Number((durationMinutes / 60).toFixed(2)),
        topic,
        ...(lessonCode ? { lessonCode } : {}),
        ...(lessonLevelId ? { lessonLevelId } : {}),
        ...(lessonTitle ? { lessonTitle } : {}),
        ...(practiceSetId ? { practiceSetId } : {}),
        ...(studioLessonId ? { studioLessonId } : {}),
        sessionKind: effectiveKind,
        practiceReleaseMode: assign?.practiceReleaseMode || 'follow_session_date',
        meetingUrl,
        attendanceConfirmed: false,
        status: 'Scheduled',
      });
    });

    const computedEndDate =
      endDate || (validDates.length > 0 ? validDates[validDates.length - 1] : startDate);

    return {
      rows,
      sessions,
      lessonItems,
      lessonScheduleMap,
      linkedPracticeSetIds: Array.from(linkedPracticeSets),
      computedEndDate,
      validDates,
      fitCount: validDates.length,
      totalCandidateLessons: candidateLessons.length,
      candidateLessons,
    };
  }

  // 'empower_order' mode: fill validDates in Empower order up to validDates.length
  const activeLessonCodeSet = new Set(
    activeEmpowerLessons.slice(0, validDates.length).map((i) => i.lessonCode)
  );

  const preliminaryRows = orderedItems.map((item, idx) => {
    const isOptionalCD = !item.countsAsClassDay;
    const isChosenForClassDay = activeLessonCodeSet.has(item.lessonCode);
    let scheduledDayNo: number | null = null;
    let dateIso: string | null = null;

    if (isChosenForClassDay && dateCursor < validDates.length) {
      scheduledDayNo = dateCursor + 1;
      dateIso = validDates[dateCursor];
      dateCursor++;
      lessonScheduleMap[item.lessonCode] = dateIso;
      if (!unitFirstDateMap.has(item.unitNumber)) {
        unitFirstDateMap.set(item.unitNumber, dateIso);
      }
    }

    return {
      item,
      idx,
      isOptionalCD,
      scheduledAsClassDay: Boolean(dateIso),
      scheduledDayNo,
      dateIso,
    };
  });

  const rows: ScheduledLessonPreviewRow[] = preliminaryRows.map(
    ({ item, idx, isOptionalCD, scheduledAsClassDay, scheduledDayNo, dateIso }) => {
      const effectivePracticeReleaseDateIso =
        dateIso || unitFirstDateMap.get(item.unitNumber) || startDate || null;

      const deterministicId = classId
        ? sanitizeId(`li_${classId}_${item.lessonCode}`)
        : sanitizeId(`li_${item.lessonCode}`);

      const fullTitle = `${item.lessonCode} · ${item.lessonName}`.slice(0, 180);
      const lessonItem: LessonItem = {
        id: deterministicId,
        levelId,
        unitNumber: item.unitNumber,
        ...(classId ? { classId } : {}),
        scope: 'class',
        topic: item.unitTopicLabel.slice(0, 120),
        title: fullTitle,
        type: 'Quiz',
        url: `/app/practice?set=${item.practiceSetId}`,
        instructions: (item.objective || `Complete lesson practice ${item.practiceSetId}.`).slice(0, 2000),
        ...(effectivePracticeReleaseDateIso ? { releaseDate: effectivePracticeReleaseDateIso } : {}),
        order: idx + 1,
        published: scheduledAsClassDay,
        lessonCode: item.lessonCode,
        shortLessonCode: item.shortLessonCode,
        lessonType: item.lessonType,
        countsAsClassDay: scheduledAsClassDay,
        ...(scheduledDayNo ? { dayNo: scheduledDayNo } : {}),
        ...(item.objective ? { objective: item.objective.slice(0, 400) } : {}),
        ...(item.grammar ? { grammar: item.grammar.slice(0, 400) } : {}),
        ...(item.vocabulary ? { vocabulary: item.vocabulary.slice(0, 400) } : {}),
        ...(item.pronunciation ? { pronunciation: item.pronunciation.slice(0, 400) } : {}),
        ...(item.everydayEnglishOrWriting
          ? { everydayEnglishOrWriting: item.everydayEnglishOrWriting.slice(0, 400) }
          : {}),
        ...(item.framework ? { framework: item.framework.slice(0, 80) } : {}),
        practiceSetId: item.practiceSetId,
      };

      return {
        scheduledDayNo,
        structureCoreDayNo: item.coreDayNo,
        isOptionalCD,
        scheduledAsClassDay,
        dateIso,
        effectivePracticeReleaseDateIso,
        lessonCode: item.lessonCode,
        shortLessonCode: item.shortLessonCode,
        unitNumber: item.unitNumber,
        unitName: item.unitName,
        unitTopicLabel: item.unitTopicLabel,
        lessonName: item.lessonName,
        lessonType: item.lessonType,
        practiceSetId: item.practiceSetId,
        alreadyInClass: existingCodes.has(item.lessonCode),
        lessonItem,
      };
    }
  );

  const scheduledRows = rows.filter((r) => r.scheduledAsClassDay && r.dateIso);
  const rowByDate = new Map<string, ScheduledLessonPreviewRow>();
  for (const r of scheduledRows) {
    if (r.dateIso) rowByDate.set(r.dateIso, r);
  }

  const sessions: ClassSession[] = validDates.map((dateIso, sIdx) => {
    const r = rowByDate.get(dateIso);
    if (r) {
      return {
        id: classId
          ? sanitizeId(`${classId}_sess_${r.lessonCode}`)
          : sanitizeId(`wiz_sess_${dateIso}_${sIdx + 1}`),
        classId,
        className: className || 'New Class',
        levelId,
        teacherIds: [],
        studentIds: [],
        guardianIds: [],
        date: dateIso,
        startTimeMmt,
        endTimeMmt,
        durationHours: Number((durationMinutes / 60).toFixed(2)),
        topic: `${r.lessonCode} · ${r.lessonName}`.slice(0, 190),
        lessonCode: r.lessonCode,
        lessonLevelId: levelId,
        lessonTitle: `${r.lessonCode} · ${r.lessonName}`.slice(0, 190),
        practiceSetId: r.practiceSetId,
        sessionKind: 'lesson',
        practiceReleaseMode: 'follow_session_date',
        meetingUrl,
        attendanceConfirmed: false,
        status: 'Scheduled',
      };
    }
    return {
      id: classId
        ? sanitizeId(`${classId}_sess_${dateIso}_${sIdx + 1}`)
        : sanitizeId(`wiz_sess_${dateIso}_${sIdx + 1}`),
      classId,
      className: className || 'New Class',
      levelId,
      teacherIds: [],
      studentIds: [],
      guardianIds: [],
      date: dateIso,
      startTimeMmt,
      endTimeMmt,
      durationHours: Number((durationMinutes / 60).toFixed(2)),
      topic: 'Review / Free conversation',
      sessionKind: 'review',
      practiceReleaseMode: 'follow_session_date',
      meetingUrl,
      attendanceConfirmed: false,
      status: 'Scheduled',
    };
  });

  // Only include lessonItems and practiceSetIds for lessons assigned to this class (or all level sets if full level fits)
  const plannedRows = scheduledRows.length > 0 ? scheduledRows : rows;
  const linkedPracticeSetIds =
    scheduledRows.length > 0 && scheduledRows.length < candidateLessons.length
      ? Array.from(new Set(scheduledRows.map((r) => r.practiceSetId).filter(Boolean)))
      : getMasterPracticeSetIdsForLevel(levelId, allLessons, allQuizzes);

  const computedEndDate =
    endDate || (validDates.length > 0 ? validDates[validDates.length - 1] : startDate);

  return {
    rows,
    sessions,
    lessonItems: plannedRows.map((r) => r.lessonItem),
    lessonScheduleMap,
    linkedPracticeSetIds,
    computedEndDate,
    validDates,
    fitCount: validDates.length,
    totalCandidateLessons: candidateLessons.length,
    candidateLessons,
  };
}

export function buildMissingTemplateDiffForClass(params: {
  cohort: ClassCohort;
  includeOptionalLessons: boolean;
  defaultReleaseMode: ClassReleaseMode;
  defaultSpeakingMode: SpeakingMode;
  customSkippedDates?: string[];
  customLessonOrder?: string[];
  skipHolidayDates: string[];
  allLessons: LessonItem[];
  allQuizzes: Quiz[];
}): {
  allRows: ScheduledLessonPreviewRow[];
  missingLessonItems: LessonItem[];
  existingLessonCount: number;
  missingPracticeSetIds: string[];
  mergedPracticeSetIds: string[];
  mergedTopics: string[];
  mergedLessonSchedule: Record<string, string>;
} {
  const {
    cohort,
    includeOptionalLessons,
    customSkippedDates = cohort.skippedDates || [],
    customLessonOrder = [],
    skipHolidayDates,
    allLessons,
    allQuizzes,
  } = params;

  const existingClassLessons = allLessons.filter((li) => li.classId === cohort.id);
  const existingLessonCodes = new Set(
    existingClassLessons.map((li) => li.lessonCode || '').filter(Boolean)
  );
  const existingLessonTitles = new Set(
    existingClassLessons.map((li) => li.title.trim().toLowerCase())
  );

  const built = buildAutoScheduleForLevel({
    levelId: cohort.levelId,
    classId: cohort.id,
    className: cohort.name,
    scheduleDays: cohort.scheduleDays || ['Mon', 'Wed'],
    startTimeMmt: cohort.scheduleTimeMmt || '19:30',
    durationMinutes: cohort.durationMinutes || 90,
    startDate: cohort.startDate || '2026-12-01',
    meetingUrl: cohort.meetingUrl || '',
    skipHolidayDates,
    customSkippedDates,
    includeOptionalLessons,
    customLessonOrder,
    allLessons,
    allQuizzes,
    existingClassLessons,
  });

  const missingLessonItems = built.lessonItems
    .filter(
      (li) =>
        !(li.lessonCode && existingLessonCodes.has(li.lessonCode)) &&
        !existingLessonTitles.has(li.title.trim().toLowerCase())
    )
    .map((li) => ({
      ...li,
      classId: cohort.id,
      levelId: cohort.levelId,
      scope: 'class' as const,
      teacherIds: cohort.teacherIds || [],
      studentIds: cohort.studentIds || [],
    }));

  const currentLinked = new Set(cohort.linkedPracticeSetIds || []);
  for (const li of existingClassLessons) {
    if (li.practiceSetId) currentLinked.add(li.practiceSetId);
  }
  const missingPracticeSetIds = built.linkedPracticeSetIds.filter((id) => !currentLinked.has(id));
  const mergedPracticeSetIds = Array.from(
    new Set([...Array.from(currentLinked), ...built.linkedPracticeSetIds])
  );

  const realUnitTopics = getRealUnitTopicsForLevel(cohort.levelId, allLessons);
  const mergedTopics = Array.from(
    new Set([...(cohort.topics || []), ...realUnitTopics])
  );

  // Preserve any existing per-lesson schedule entries on the class while adding missing ones
  const mergedLessonSchedule: Record<string, string> = {
    ...built.lessonScheduleMap,
    ...(cohort.lessonSchedule || {}),
  };

  return {
    allRows: built.rows,
    missingLessonItems,
    existingLessonCount: existingClassLessons.length,
    missingPracticeSetIds,
    mergedPracticeSetIds,
    mergedTopics,
    mergedLessonSchedule,
  };
}
