import Papa from 'papaparse';
import * as XLSX from 'xlsx';
import type { QuestionBankItem } from '../types/hq';
import type {
  ExamAudioAsset,
  ExamBlueprintPart,
  ExamContentChunkDoc,
  ExamDoc,
  ExamEssayTopic,
  ExamKeyDoc,
  ExamPartCode,
  ExamQuestionKeyEntry,
  ExamQuestionType,
  ExamReadingPassage,
  ExamStatus,
  ExamStudentItem,
  ExamType,
} from '../types/exam';
import { getDefaultDifficultyForLevel } from './examBlueprint';
import { clampInt } from './proctorEngine';
import {
  buildYouTubeUrlWithBounds,
  clampEvidenceNote,
  isYouTubeAudioAsset,
  parseYouTubeUrl,
  resolveYouTubeAssetMeta,
} from './youtubeListening';

// ============================================================================
// 1. CONSTANTS, TEMPLATES & RULE LIMITS
// ============================================================================

export const MAX_ITEMS_PER_CHUNK = 50; // Strictly <= 60 firestore.rules limit
export const MAX_CHUNKS_PER_EXAM = 6;
export const AUDIO_TRANSCRIPT_KEY_PREFIX = '__audio_';

export const EXAM_CSV_COLUMNS = [
  'exam_code',
  'exam_title',
  'exam_type',
  'level',
  'part_no',
  'part_code',
  'item_no',
  'unit',
  'lesson_code',
  'type',
  'group_id',
  'text_id',
  'text_title',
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
  'media_url',
  'min_words',
  'max_words',
  'explanation',
  'skill_point',
  'difficulty',
] as const;

export type ExamCsvColumn = (typeof EXAM_CSV_COLUMNS)[number];
export type ExamCsvRow = Record<ExamCsvColumn, string>;

export type ExamTemplateId =
  | 'quick_practice'
  | 'unit_progress'
  | 'mid_term_final'
  | 'copy_existing'
  | 'blank';

export interface ExamTemplateSpec {
  id: ExamTemplateId;
  name: string;
  nameMy: string;
  subtitle: string;
  subtitleMy: string;
  examType: ExamType;
  isSample: boolean;
  durationMinutes: number;
  passMarkPct: number;
  blueprint: ExamBlueprintPart[];
}

export const EXAM_TEMPLATES: Record<Exclude<ExamTemplateId, 'copy_existing'>, ExamTemplateSpec> = {
  quick_practice: {
    id: 'quick_practice',
    name: 'Quick practice exam',
    nameMy: 'အမြန် လေ့ကျင့်စာမေးပွဲ',
    subtitle: '10 questions · 10 points · 10 minutes (sample for testing camera & buttons)',
    subtitleMy: 'မေးခွန်း ၁၀ ခု · ၁၀ မှတ် · ၁၀ မိနစ် (ကင်မရာနှင့် ခလုတ်များ စမ်းသပ်ရန်)',
    examType: 'unit_progress',
    isSample: true,
    durationMinutes: 10,
    passMarkPct: 60,
    blueprint: [
      { partNumber: 1, code: 'R', title: 'Reading', itemCount: 2, points: 2, instructions: 'Read the short text and answer.' },
      { partNumber: 2, code: 'G', title: 'Grammar', itemCount: 3, points: 3, instructions: 'Choose the right grammar form.' },
      { partNumber: 3, code: 'V', title: 'Vocabulary', itemCount: 3, points: 3, instructions: 'Match or choose the best word.' },
      { partNumber: 4, code: 'EE', title: 'Everyday English', itemCount: 2, points: 2, instructions: 'Choose the most natural reply.' },
    ],
  },
  unit_progress: {
    id: 'unit_progress',
    name: 'Unit Progress Test',
    nameMy: 'ယူနစ် တိုးတက်မှု စာမေးပွဲ',
    subtitle: '50 points · 41 questions · 60 minutes (8 parts)',
    subtitleMy: '၅၀ မှတ် · မေးခွန်း ၄၁ ခု · ၆၀ မိနစ် (အပိုင်း ၈ ပိုင်း)',
    examType: 'unit_progress',
    isSample: false,
    durationMinutes: 60,
    passMarkPct: 60,
    blueprint: [
      { partNumber: 1, code: 'R', title: 'Reading', itemCount: 5, points: 5, instructions: 'Read the text carefully and answer each question.' },
      { partNumber: 2, code: 'G', title: 'Grammar', itemCount: 12, points: 12, instructions: 'Choose or complete the right grammar form.' },
      { partNumber: 3, code: 'V', title: 'Vocabulary', itemCount: 8, points: 8, instructions: 'Choose, match, or sort the words.' },
      { partNumber: 4, code: 'W', title: 'Word order', itemCount: 5, points: 5, instructions: 'Put the words in the right order.' },
      { partNumber: 5, code: 'P', title: 'Pronunciation', itemCount: 2, points: 2, instructions: 'Tap the stressed syllable or word.' },
      { partNumber: 6, code: 'EE', title: 'Everyday English', itemCount: 3, points: 3, instructions: 'Choose the most natural reply.' },
      { partNumber: 7, code: 'L', title: 'Listening', itemCount: 5, points: 5, instructions: 'Listen up to two times and answer.' },
      { partNumber: 8, code: 'Essay', title: 'Essay', itemCount: 1, points: 10, instructions: 'Write a clear essay within the word limits.' },
    ],
  },
  mid_term_final: {
    id: 'mid_term_final',
    name: 'Mid-Term or Final Exam',
    nameMy: 'ကာလလယ် သို့မဟုတ် အပြီးသတ် စာမေးပွဲ',
    subtitle: '100 points · 91 questions · 120 minutes (8 parts)',
    subtitleMy: '၁၀၀ မှတ် · မေးခွန်း ၉၁ ခု · ၁၂၀ မိနစ် (အပိုင်း ၈ ပိုင်း)',
    examType: 'mid_term',
    isSample: false,
    durationMinutes: 120,
    passMarkPct: 60,
    blueprint: [
      { partNumber: 1, code: 'R', title: 'Reading', itemCount: 10, points: 10, instructions: 'Read each text carefully and answer.' },
      { partNumber: 2, code: 'G', title: 'Grammar', itemCount: 25, points: 25, instructions: 'Choose or complete the right grammar form.' },
      { partNumber: 3, code: 'V', title: 'Vocabulary', itemCount: 20, points: 20, instructions: 'Choose, match, or sort the words.' },
      { partNumber: 4, code: 'W', title: 'Word order', itemCount: 10, points: 10, instructions: 'Put the words in the right order.' },
      { partNumber: 5, code: 'P', title: 'Pronunciation', itemCount: 5, points: 5, instructions: 'Tap the stressed syllable or word.' },
      { partNumber: 6, code: 'EE', title: 'Everyday English', itemCount: 10, points: 10, instructions: 'Choose the most natural reply.' },
      { partNumber: 7, code: 'L', title: 'Listening', itemCount: 10, points: 10, instructions: 'Listen up to two times and answer.' },
      { partNumber: 8, code: 'Essay', title: 'Essay', itemCount: 1, points: 10, instructions: 'Write a clear essay within the word limits.' },
    ],
  },
  blank: {
    id: 'blank',
    name: 'Blank exam',
    nameMy: 'စာမေးပွဲ အလွတ်',
    subtitle: 'Start with 1 empty part and build your own structure',
    subtitleMy: 'အပိုင်း ၁ ခုဖြင့် စပြီး ကိုယ်တိုင် ဖန်တီးပါ',
    examType: 'unit_progress',
    isSample: false,
    durationMinutes: 45,
    passMarkPct: 60,
    blueprint: [
      { partNumber: 1, code: 'G', title: 'Part 1', itemCount: 1, points: 1, instructions: 'Answer each question carefully.' },
    ],
  },
};

export interface ExamStudioDraft {
  id: string;
  title: string;
  examType: ExamType;
  levelId: string;
  teacherIds: string[];
  blueprint: ExamBlueprintPart[];
  durationMinutes: number;
  passMarkPct: number;
  status: ExamStatus;
  isSample: boolean;
  lockedAfterAttempt: boolean;
  description: string;
  instructions: string;
  unitTags: string[];
  copiedFromExamId?: string;
  createdBy: string;
  serverUpdatedAtMs: number;
  items: ExamStudentItem[];
  answersByQuestionId: Record<string, ExamQuestionKeyEntry>;
  acceptedOverridesByQuestionId: ExamKeyDoc['acceptedOverridesByQuestionId'];
  passages: ExamReadingPassage[];
  audioAssets: ExamAudioAsset[];
  audioTranscripts: Record<string, string>; // Teacher-only; NEVER saved in examContent
  essayTopics: ExamEssayTopic[];
}

// ============================================================================
// 2. ID GENERATORS & DRAFT BUILDERS
// ============================================================================

export function makeSafeExamId(prefix = 'exam'): string {
  const cleanPrefix = prefix.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 18) || 'exam';
  const rand = Math.random().toString(36).slice(2, 8);
  const stamp = Date.now().toString(36);
  return `${cleanPrefix}_${stamp}_${rand}`.slice(0, 56);
}

export function makeOpaqueToken(prefix: string): string {
  const rand = Math.random().toString(36).slice(2, 8);
  const tail = Math.floor(Math.random() * 90 + 10);
  return `${prefix}_${rand}${tail}`;
}

export function createDraftFromTemplate(params: {
  templateId: Exclude<ExamTemplateId, 'copy_existing'>;
  title: string;
  levelId: string;
  examType?: ExamType;
  unitTags?: string[];
  durationMinutes?: number;
  passMarkPct?: number;
  actorUid: string;
  teacherIds?: string[];
  customExamId?: string;
}): ExamStudioDraft {
  const tpl = EXAM_TEMPLATES[params.templateId];
  const examId = params.customExamId
    ? params.customExamId.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 56)
    : makeSafeExamId(`exam_${(params.levelId || 'b1').toLowerCase()}`);
  const teachers = Array.from(
    new Set([...(params.teacherIds || []), params.actorUid].filter(Boolean))
  ).slice(0, 10);

  return {
    id: examId,
    title: params.title.trim().slice(0, 160) || tpl.name,
    examType: params.examType || tpl.examType,
    levelId: params.levelId || 'B1',
    teacherIds: teachers.length > 0 ? teachers : [params.actorUid],
    blueprint: tpl.blueprint.map((p) => ({ ...p, addedCount: 0 })),
    durationMinutes: clampInt(params.durationMinutes ?? tpl.durationMinutes, 5, 300),
    passMarkPct: clampInt(params.passMarkPct ?? tpl.passMarkPct, 1, 100),
    status: 'draft',
    isSample: tpl.isSample,
    lockedAfterAttempt: false,
    description: tpl.isSample
      ? 'Practice exam for testing camera, timer, and exam buttons.'
      : '',
    instructions:
      'Answer all parts carefully. Your answers save automatically. You can flag any question to check before submitting.',
    unitTags: (params.unitTags || []).map((u) => u.trim()).filter(Boolean).slice(0, 30),
    createdBy: params.actorUid,
    serverUpdatedAtMs: 0,
    items: [],
    answersByQuestionId: {},
    acceptedOverridesByQuestionId: {},
    passages: [],
    audioAssets: [],
    audioTranscripts: {},
    essayTopics: [],
  };
}

export function hydrateStudioDraft(params: {
  exam: ExamDoc;
  chunks: ExamContentChunkDoc[];
  keyDoc: ExamKeyDoc | null;
  serverUpdatedAtMs: number;
}): ExamStudioDraft {
  const sortedChunks = [...params.chunks].sort((a, b) => a.chunkIndex - b.chunkIndex);
  const items = sortedChunks
    .flatMap((c) => c.items || [])
    .sort((a, b) => a.orderIndex - b.orderIndex);
  const first = sortedChunks[0];
  const passages = sortedChunks.flatMap((c) => c.passages || []);
  const audioAssets = sortedChunks.flatMap((c) => c.audioAssets || []);
  const essayTopics =
    (first?.essayTopics && first.essayTopics.length > 0 ? first.essayTopics : params.exam.essayTopics) || [];

  const rawOverrides = { ...(params.keyDoc?.acceptedOverridesByQuestionId || {}) };
  const audioTranscripts: Record<string, string> = {};
  const cleanOverrides: ExamKeyDoc['acceptedOverridesByQuestionId'] = {};

  for (const [k, v] of Object.entries(rawOverrides)) {
    if (k.startsWith(AUDIO_TRANSCRIPT_KEY_PREFIX)) {
      const audioId = k.slice(AUDIO_TRANSCRIPT_KEY_PREFIX.length);
      if (v?.reason) audioTranscripts[audioId] = v.reason;
    } else {
      cleanOverrides[k] = v;
    }
  }

  // Also backfill audio transcripts from question key entries if present
  const answersMap = { ...(params.keyDoc?.answersByQuestionId || {}) };
  for (const item of items) {
    if (item.audioId && !audioTranscripts[item.audioId]) {
      const tr = answersMap[item.id]?.transcript;
      if (tr) audioTranscripts[item.audioId] = tr;
    }
  }

  return {
    id: params.exam.id,
    title: params.exam.title,
    examType: params.exam.examType,
    levelId: params.exam.levelId,
    teacherIds: params.exam.teacherIds || [params.exam.createdBy],
    blueprint: (params.exam.blueprint || []).map((bp) => ({ ...bp })),
    durationMinutes: params.exam.durationMinutes || 60,
    passMarkPct: params.exam.passMarkPct || 60,
    status: params.exam.status,
    isSample: Boolean(params.exam.isSample),
    lockedAfterAttempt: Boolean(params.exam.lockedAfterAttempt),
    description: params.exam.description || '',
    instructions: first?.instructions || params.exam.instructions || '',
    unitTags: [...(params.exam.unitTags || [])],
    copiedFromExamId: params.exam.copiedFromExamId,
    createdBy: params.exam.createdBy,
    serverUpdatedAtMs: params.serverUpdatedAtMs,
    items,
    answersByQuestionId: answersMap,
    acceptedOverridesByQuestionId: cleanOverrides,
    passages,
    audioAssets,
    audioTranscripts,
    essayTopics,
  };
}

// ============================================================================
// 3. SANITIZATION & FIRESTORE PACKING (100% firestore.rules COMPLIANT)
// ============================================================================

const FORBIDDEN_CONTENT_KEYS = [
  'correctOptionId',
  'correctMatchMap',
  'correctWordOrder',
  'altWordOrders',
  'correctSortMap',
  'correctMistakeSegmentId',
  'correctCorrectionOptionId',
  'correctStressUnitId',
  'acceptedAnswers',
  'explanation',
  'difficulty',
  'transcript',
  'answerTimeSeconds',
  'evidenceNote',
  'correctDisplay',
  'fromQuestionBank',
  'bankQuestionId',
] as const;

export function sanitizeItemForStudentContent(item: ExamStudentItem, orderIndex: number): ExamStudentItem {
  const clean: ExamStudentItem = {
    id: item.id,
    partNumber: clampInt(item.partNumber, 1, 12),
    partCode: item.partCode,
    orderIndex,
    type: item.type,
    points: Math.max(0, Number(item.points) || 0),
    prompt: (item.prompt || '').slice(0, 2000),
  };
  if (item.unitTag) clean.unitTag = item.unitTag.slice(0, 60);
  if (item.lessonCode) clean.lessonCode = item.lessonCode.slice(0, 60);
  if (item.grammarTopic) clean.grammarTopic = item.grammarTopic.slice(0, 120);
  if (item.passageId) clean.passageId = item.passageId.slice(0, 80);
  if (item.audioId) clean.audioId = item.audioId.slice(0, 80);
  if (item.options) {
    clean.options = item.options.map((o) => ({ id: o.id, text: (o.text || '').slice(0, 500) }));
  }
  if (item.matchingLeft) {
    clean.matchingLeft = item.matchingLeft.map((m) => ({
      leftId: m.leftId,
      leftText: (m.leftText || '').slice(0, 300),
    }));
  }
  if (item.matchingRight) {
    clean.matchingRight = item.matchingRight.map((m) => ({
      rightId: m.rightId,
      rightText: (m.rightText || '').slice(0, 300),
    }));
  }
  if (item.wordTokens) {
    clean.wordTokens = item.wordTokens.map((t) => ({
      tokenId: t.tokenId,
      text: (t.text || '').slice(0, 120),
    }));
  }
  if (item.sortingGroups) {
    clean.sortingGroups = item.sortingGroups.map((g) => ({
      groupId: g.groupId,
      label: (g.label || '').slice(0, 120),
    }));
  }
  if (item.sortingItems) {
    clean.sortingItems = item.sortingItems.map((t) => ({
      tokenId: t.tokenId,
      text: (t.text || '').slice(0, 200),
    }));
  }
  if (item.sentenceSegments) {
    clean.sentenceSegments = item.sentenceSegments.map((s) => ({
      segmentId: s.segmentId,
      text: (s.text || '').slice(0, 200),
    }));
  }
  if (item.correctionOptions) {
    clean.correctionOptions = item.correctionOptions.map((o) => ({
      id: o.id,
      text: (o.text || '').slice(0, 300),
    }));
  }
  if (item.stressUnits) {
    clean.stressUnits = item.stressUnits.map((u) => ({
      unitId: u.unitId,
      text: (u.text || '').slice(0, 80),
    }));
  }
  if (item.placeholder) clean.placeholder = item.placeholder.slice(0, 120);
  if (typeof item.minWords === 'number') clean.minWords = clampInt(item.minWords, 1, 5000);
  if (typeof item.maxWords === 'number') clean.maxWords = clampInt(item.maxWords, 1, 5000);
  return clean;
}

export function sanitizeAudioForStudentContent(asset: ExamAudioAsset): ExamAudioAsset {
  const clean: ExamAudioAsset = {
    id: asset.id,
    partNumber: clampInt(asset.partNumber, 1, 12),
    title: (asset.title || 'Audio recording').slice(0, 140),
    sourceType: asset.sourceType,
    maxPlays: clampInt(asset.maxPlays ?? 2, 1, 5),
  };
  if (asset.url) clean.url = asset.url.trim().slice(0, 1000);
  if (asset.sourceType === 'youtube' || asset.sourceType === 'youtube_unlisted' || asset.youtubeVideoId) {
    const meta = resolveYouTubeAssetMeta(asset);
    if (meta) {
      clean.sourceType = 'youtube';
      clean.youtubeVideoId = meta.videoId;
      clean.startSeconds = meta.startSeconds;
      if (meta.endSeconds !== undefined) {
        clean.endSeconds = meta.endSeconds;
      }
      clean.url = meta.canonicalUrl;
    }
  }
  if (asset.sourceType === 'tts_sample' && asset.sampleSpokenText) {
    clean.sampleSpokenText = asset.sampleSpokenText.slice(0, 2000);
  }
  return clean;
}

export function assertExamContentHasNoSecrets(
  chunks: Array<Omit<ExamContentChunkDoc, 'updatedAt'>>
): void {
  for (const chunk of chunks) {
    for (const item of chunk.items) {
      const rec = item as unknown as Record<string, unknown>;
      for (const forbidden of FORBIDDEN_CONTENT_KEYS) {
        if (forbidden in rec && rec[forbidden] !== undefined) {
          throw new Error(`Security violation: examContent item ${item.id} contains forbidden key "${forbidden}".`);
        }
      }
    }
    for (const asset of chunk.audioAssets) {
      const rec = asset as unknown as Record<string, unknown>;
      if ('transcript' in rec && rec.transcript !== undefined) {
        throw new Error(`Security violation: examContent audio ${asset.id} contains transcript.`);
      }
    }
  }
}

export interface PackedExamForFirestore {
  exam: Omit<ExamDoc, 'createdAt' | 'updatedAt'>;
  chunks: Array<Omit<ExamContentChunkDoc, 'updatedAt'>>;
  key: Omit<ExamKeyDoc, 'updatedAt'>;
  actualItemCount: number;
  actualPoints: number;
  plannedItemCount: number;
  plannedPoints: number;
}

export function packExamDraftForFirestore(
  draft: ExamStudioDraft,
  minChunkCount = 1
): PackedExamForFirestore {
  // Normalize blueprint part numbers 1..N (1..12)
  const safeBlueprintBase: ExamBlueprintPart[] =
    draft.blueprint.length > 0
      ? draft.blueprint.slice(0, 12).map((bp, idx) => ({
          partNumber: idx + 1,
          code: bp.code,
          title: (bp.title || `Part ${idx + 1}`).trim().slice(0, 100),
          itemCount: clampInt(bp.itemCount, 1, 200),
          points: clampInt(bp.points, 1, 500),
          ...(bp.instructions ? { instructions: bp.instructions.slice(0, 500) } : {}),
        }))
      : [{ partNumber: 1, code: 'G', title: 'Part 1', itemCount: 1, points: 1 }];

  // Order items by partNumber then orderIndex, cap at 200
  const orderedItems = [...draft.items]
    .sort((a, b) => a.partNumber - b.partNumber || a.orderIndex - b.orderIndex)
    .slice(0, 200)
    .map((item, idx) => sanitizeItemForStudentContent(item, idx + 1));

  // Count real added questions per part
  const addedByPart = new Map<number, number>();
  let actualPoints = 0;
  for (const item of orderedItems) {
    addedByPart.set(item.partNumber, (addedByPart.get(item.partNumber) || 0) + 1);
    actualPoints += Number(item.points) || 0;
  }

  const blueprintWithProgress: ExamBlueprintPart[] = safeBlueprintBase.map((bp) => ({
    ...bp,
    addedCount: addedByPart.get(bp.partNumber) || 0,
  }));

  const plannedItemCount = clampInt(
    blueprintWithProgress.reduce((sum, p) => sum + p.itemCount, 0),
    1,
    200
  );
  const plannedPoints = clampInt(
    blueprintWithProgress.reduce((sum, p) => sum + p.points, 0),
    1,
    500
  );

  // Rule compliance: empty exams use planned numbers so itemCount >= 1 and totalPoints >= 1!
  const ruleItemCount = clampInt(
    orderedItems.length > 0 ? Math.max(orderedItems.length, plannedItemCount) : plannedItemCount,
    1,
    200
  );
  const ruleTotalPoints = clampInt(
    actualPoints > 0 ? Math.round(actualPoints) : plannedPoints,
    1,
    500
  );

  // Split into chunks of <= 50 items (rule limit: 60 per chunk, max 6 chunks)
  const neededChunks = Math.max(
    1,
    Math.min(MAX_CHUNKS_PER_EXAM, Math.ceil(orderedItems.length / MAX_ITEMS_PER_CHUNK))
  );
  const totalChunks = Math.min(MAX_CHUNKS_PER_EXAM, Math.max(neededChunks, minChunkCount));

  const cleanPassages = draft.passages.slice(0, 15).map((p) => ({
    id: p.id,
    title: (p.title || 'Reading passage').slice(0, 160),
    partNumber: clampInt(p.partNumber, 1, 12),
    body: (p.body || '').slice(0, 12000),
  }));
  const cleanAudio = draft.audioAssets.slice(0, 15).map(sanitizeAudioForStudentContent);
  const cleanEssayTopics = draft.essayTopics.slice(0, 6).map((t, idx) => ({
    index: idx,
    title: (t.title || `Topic ${idx + 1}`).slice(0, 140),
    prompt: (t.prompt || '').slice(0, 1500),
    minWords: clampInt(t.minWords || 120, 1, 5000),
    maxWords: clampInt(t.maxWords || 220, 1, 5000),
  }));

  const chunks: Array<Omit<ExamContentChunkDoc, 'updatedAt'>> = [];
  for (let c = 0; c < totalChunks; c += 1) {
    const slice = orderedItems.slice(c * MAX_ITEMS_PER_CHUNK, (c + 1) * MAX_ITEMS_PER_CHUNK);
    chunks.push({
      id: `${draft.id}_chunk_${c}`,
      examId: draft.id,
      teacherIds: draft.teacherIds.slice(0, 10),
      chunkIndex: c,
      chunkCount: totalChunks,
      items: slice,
      passages: c === 0 ? cleanPassages : [],
      audioAssets: c === 0 ? cleanAudio : [],
      essayTopics: c === 0 ? cleanEssayTopics : [],
      partMeta: c === 0 ? blueprintWithProgress : [],
      instructions: c === 0 ? (draft.instructions || '').slice(0, 3000) : '',
    });
  }

  // Runtime safety check: guarantee ZERO secrets leak into examContent
  assertExamContentHasNoSecrets(chunks);

  // Build staff-only examKeys (ONLY for items still present in the exam)
  const validItemIds = new Set(orderedItems.map((i) => i.id));
  const answersByQuestionId: Record<string, ExamQuestionKeyEntry> = {};
  for (const item of orderedItems) {
    const existing = draft.answersByQuestionId[item.id];
    const entry: ExamQuestionKeyEntry = {
      ...(existing || {}),
      questionId: item.id,
      partNumber: item.partNumber,
      partCode: item.partCode,
      type: item.type,
      points: item.points,
    };
    if (item.unitTag) entry.unitTag = item.unitTag;
    if (item.lessonCode) entry.lessonCode = item.lessonCode;
    if (item.grammarTopic) entry.grammarTopic = item.grammarTopic;
    if (item.audioId && draft.audioTranscripts[item.audioId]) {
      entry.transcript = draft.audioTranscripts[item.audioId].slice(0, 8000);
    }
    if (entry.evidenceNote) {
      entry.evidenceNote = clampEvidenceNote(entry.evidenceNote, 12);
    }
    if (entry.answerTimeSeconds !== undefined) {
      entry.answerTimeSeconds = Math.max(0, Math.floor(Number(entry.answerTimeSeconds) || 0));
    }
    // Firestore forbids nested arrays: guarantee altWordOrders is always a flat string[]
    if (Array.isArray(entry.altWordOrders)) {
      const flatAlts = (entry.altWordOrders as Array<string | string[]>)
        .map((a) => (Array.isArray(a) ? a.join(' ').trim() : String(a || '').trim()))
        .filter(Boolean);
      if (flatAlts.length > 0) {
        entry.altWordOrders = flatAlts;
      } else {
        delete entry.altWordOrders;
      }
    }
    answersByQuestionId[item.id] = entry;
  }

  // Pack audio transcripts safely in staff-only acceptedOverridesByQuestionId under __audio_<id>
  const mergedOverrides: ExamKeyDoc['acceptedOverridesByQuestionId'] = {};
  for (const [k, v] of Object.entries(draft.acceptedOverridesByQuestionId || {})) {
    if (!k.startsWith(AUDIO_TRANSCRIPT_KEY_PREFIX) && validItemIds.has(k)) {
      mergedOverrides[k] = v;
    }
  }
  for (const asset of cleanAudio) {
    const tr = (draft.audioTranscripts[asset.id] || '').trim();
    if (tr && Object.keys(mergedOverrides).length < 200) {
      mergedOverrides[`${AUDIO_TRANSCRIPT_KEY_PREFIX}${asset.id}`] = {
        reason: tr.slice(0, 8000),
      };
    }
  }

  const examDoc: Omit<ExamDoc, 'createdAt' | 'updatedAt'> = {
    id: draft.id,
    title: (draft.title || 'Untitled exam').trim().slice(0, 160),
    examType: draft.examType,
    levelId: draft.levelId || 'B1',
    teacherIds: draft.teacherIds.slice(0, 10),
    blueprint: blueprintWithProgress,
    totalPoints: ruleTotalPoints,
    durationMinutes: clampInt(draft.durationMinutes, 5, 300),
    passMarkPct: clampInt(draft.passMarkPct, 1, 100),
    difficultyMix: getDefaultDifficultyForLevel(draft.levelId || 'B1'),
    itemCount: ruleItemCount,
    partCount: blueprintWithProgress.length,
    status: draft.status,
    isSample: Boolean(draft.isSample),
    lockedAfterAttempt: Boolean(draft.lockedAfterAttempt),
    ...(draft.description ? { description: draft.description.slice(0, 1000) } : {}),
    ...(draft.instructions ? { instructions: draft.instructions.slice(0, 2000) } : {}),
    ...(cleanEssayTopics.length > 0 ? { essayTopics: cleanEssayTopics } : {}),
    ...(draft.unitTags.length > 0 ? { unitTags: draft.unitTags.slice(0, 30) } : {}),
    ...(draft.copiedFromExamId ? { copiedFromExamId: draft.copiedFromExamId.slice(0, 60) } : {}),
    createdBy: draft.createdBy,
  };

  return {
    exam: examDoc,
    chunks,
    key: {
      id: draft.id,
      examId: draft.id,
      teacherIds: draft.teacherIds.slice(0, 10),
      answersByQuestionId,
      acceptedOverridesByQuestionId: mergedOverrides,
    },
    actualItemCount: orderedItems.length,
    actualPoints: Math.round(actualPoints * 10) / 10,
    plannedItemCount,
    plannedPoints,
  };
}

export function getChangedChunkIndices(
  prevChunks: Array<Omit<ExamContentChunkDoc, 'updatedAt'>>,
  nextChunks: Array<Omit<ExamContentChunkDoc, 'updatedAt'>>
): number[] {
  const prevById = new Map(prevChunks.map((c) => [c.id, JSON.stringify(c)]));
  const changed: number[] = [];
  nextChunks.forEach((chunk, idx) => {
    const prevJson = prevById.get(chunk.id);
    if (prevJson !== JSON.stringify(chunk)) {
      changed.push(idx);
    }
  });
  return changed;
}

// ============================================================================
// 4. LOCAL DEVICE DRAFT STORAGE
// ============================================================================

const STUDIO_DRAFT_PREFIX = 'heinfinity_exam_studio_draft_v1_';

export interface StoredLocalStudioDraft {
  savedAtMs: number;
  draft: ExamStudioDraft;
}

export function saveLocalStudioDraft(draft: ExamStudioDraft): void {
  try {
    const payload: StoredLocalStudioDraft = { savedAtMs: Date.now(), draft };
    window.localStorage.setItem(`${STUDIO_DRAFT_PREFIX}${draft.id}`, JSON.stringify(payload));
  } catch {
    // Ignore storage quota issues
  }
}

export function loadLocalStudioDraft(examId: string): StoredLocalStudioDraft | null {
  try {
    const raw = window.localStorage.getItem(`${STUDIO_DRAFT_PREFIX}${examId}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as StoredLocalStudioDraft;
    if (!parsed?.draft?.id) return null;
    return parsed;
  } catch {
    return null;
  }
}

export function clearLocalStudioDraft(examId: string): void {
  try {
    window.localStorage.removeItem(`${STUDIO_DRAFT_PREFIX}${examId}`);
  } catch {
    // Ignore
  }
}

// ============================================================================
// 5. EXAM CHECKER (RED ERRORS & YELLOW WARNINGS) + MIX CORRECT ANSWERS
// ============================================================================

export interface ExamCheckIssue {
  id: string;
  severity: 'red' | 'yellow';
  message: string;
  questionId?: string;
  partNumber?: number;
}

export interface ExamCheckReport {
  red: ExamCheckIssue[];
  yellow: ExamCheckIssue[];
  canFinish: boolean;
  stats: {
    actualQuestions: number;
    plannedQuestions: number;
    actualPoints: number;
    plannedPoints: number;
    bankQuestionPct: number;
    letterDistribution: Record<string, number>;
    difficultyActual: { easy: number; medium: number; hard: number };
    difficultyTarget: { easy: number; medium: number; hard: number };
  };
}

export function checkExamDraft(
  draft: ExamStudioDraft,
  failedAudioIds: Set<string> = new Set()
): ExamCheckReport {
  const red: ExamCheckIssue[] = [];
  const yellow: ExamCheckIssue[] = [];

  const plannedQuestions = draft.blueprint.reduce((s, p) => s + (p.itemCount || 0), 0);
  const plannedPoints = draft.blueprint.reduce((s, p) => s + (p.points || 0), 0);
  const actualQuestions = draft.items.length;
  const actualPoints = Math.round(draft.items.reduce((s, i) => s + (Number(i.points) || 0), 0) * 10) / 10;

  const passageMap = new Map(draft.passages.map((p) => [p.id, p]));
  const audioMap = new Map(draft.audioAssets.map((a) => [a.id, a]));
  const partMap = new Map(draft.blueprint.map((p) => [p.partNumber, p]));

  if (actualQuestions < plannedQuestions) {
    red.push({
      id: 'plan_count',
      severity: 'red',
      message: `Only ${actualQuestions} of ${plannedQuestions} planned questions have been added.`,
    });
  }
  if (actualPoints !== plannedPoints) {
    red.push({
      id: 'plan_points',
      severity: 'red',
      message: `Total points (${actualPoints}) do not match the planned points (${plannedPoints}).`,
    });
  }

  for (const asset of draft.audioAssets) {
    if (failedAudioIds.has(asset.id)) {
      red.push({
        id: `broken_audio_asset_${asset.id}`,
        severity: 'red',
        message: `Listening audio "${asset.title}" failed to play. Fix and test the audio link before finishing.`,
        partNumber: asset.partNumber,
      });
    }
  }

  // Track duplicates, MCQ letter balance, longest option, difficulty, explanations, bank %, units
  const seenPrompts = new Map<string, string>();
  const mcqLetterCounts: Record<string, number> = { A: 0, B: 0, C: 0, D: 0 };
  let mcqCount = 0;
  let longestCorrectCount = 0;
  let missingExplanationCount = 0;
  let bankCount = 0;
  const diffCounts = { easy: 0, medium: 0, hard: 0 };
  const unitCounts = new Map<string, number>();

  draft.items.forEach((item, idx) => {
    const qLabel = `Q${idx + 1}`;
    const key = draft.answersByQuestionId[item.id];
    const part = partMap.get(item.partNumber);
    const promptTrim = (item.prompt || '').trim();

    if (!promptTrim) {
      red.push({
        id: `empty_prompt_${item.id}`,
        severity: 'red',
        message: `${qLabel}: question text is empty.`,
        questionId: item.id,
        partNumber: item.partNumber,
      });
    } else {
      const normKey = `${item.type}::${promptTrim.toLowerCase().replace(/\s+/g, ' ')}`;
      if (seenPrompts.has(normKey)) {
        red.push({
          id: `dup_prompt_${item.id}`,
          severity: 'red',
          message: `${qLabel}: duplicate question appears twice in this exam.`,
          questionId: item.id,
          partNumber: item.partNumber,
        });
      } else {
        seenPrompts.set(normKey, item.id);
      }
    }

    // Reading passage required for Part code 'R'
    if (part?.code === 'R' || item.partCode === 'R') {
      const psg = item.passageId ? passageMap.get(item.passageId) : undefined;
      if (!psg || !psg.body.trim()) {
        red.push({
          id: `missing_passage_${item.id}`,
          severity: 'red',
          message: `${qLabel}: reading question has no reading text attached.`,
          questionId: item.id,
          partNumber: item.partNumber,
        });
      }
    }

    // Listening audio required for Part code 'L'
    if (part?.code === 'L' || item.partCode === 'L') {
      const aud = item.audioId ? audioMap.get(item.audioId) : undefined;
      const ytMeta = aud && isYouTubeAudioAsset(aud) ? resolveYouTubeAssetMeta(aud) : null;
      const hasSource =
        aud &&
        (aud.sourceType === 'tts_sample'
          ? Boolean(aud.sampleSpokenText?.trim())
          : isYouTubeAudioAsset(aud)
            ? Boolean(ytMeta?.videoId)
            : Boolean(aud.url?.trim()));
      if (!aud || !hasSource) {
        red.push({
          id: `missing_audio_${item.id}`,
          severity: 'red',
          message: `${qLabel}: listening question has no audio or YouTube video attached.`,
          questionId: item.id,
          partNumber: item.partNumber,
        });
      } else if (ytMeta && ytMeta.endSeconds !== undefined && ytMeta.endSeconds <= ytMeta.startSeconds) {
        red.push({
          id: `bad_yt_bounds_${item.id}`,
          severity: 'red',
          message: `${qLabel}: YouTube clip "${aud.title}" has an invalid start/end time.`,
          questionId: item.id,
          partNumber: item.partNumber,
        });
      } else if (failedAudioIds.has(aud.id)) {
        red.push({
          id: `broken_audio_${item.id}`,
          severity: 'red',
          message: `${qLabel}: audio link "${aud.title}" failed to play. Fix and test the link.`,
          questionId: item.id,
          partNumber: item.partNumber,
        });
      }
    }

    // Type-specific Red checks
    if (item.type === 'multiple_choice' || item.type === 'true_false_ng') {
      const opts = item.options || [];
      if (opts.length < 2) {
        red.push({
          id: `few_opts_${item.id}`,
          severity: 'red',
          message: `${qLabel}: needs at least 2 options.`,
          questionId: item.id,
          partNumber: item.partNumber,
        });
      }
      const seenOptTexts = new Set<string>();
      for (const opt of opts) {
        const clean = (opt.text || '').trim();
        if (!clean) {
          red.push({
            id: `empty_opt_${item.id}`,
            severity: 'red',
            message: `${qLabel}: has an empty option.`,
            questionId: item.id,
            partNumber: item.partNumber,
          });
          break;
        }
        const normOpt = clean.toLowerCase();
        if (seenOptTexts.has(normOpt)) {
          red.push({
            id: `dup_opt_${item.id}`,
            severity: 'red',
            message: `${qLabel}: two options are the same ("${clean}").`,
            questionId: item.id,
            partNumber: item.partNumber,
          });
          break;
        }
        seenOptTexts.add(normOpt);
      }
      const correctIdx = opts.findIndex((o) => o.id === key?.correctOptionId);
      if (correctIdx < 0) {
        red.push({
          id: `no_ans_${item.id}`,
          severity: 'red',
          message: `${qLabel}: no correct answer selected.`,
          questionId: item.id,
          partNumber: item.partNumber,
        });
      } else if (item.type === 'multiple_choice') {
        mcqCount += 1;
        const letter = ['A', 'B', 'C', 'D', 'E', 'F'][correctIdx];
        if (letter && letter in mcqLetterCounts) {
          mcqLetterCounts[letter] += 1;
        }
        const correctLen = (opts[correctIdx].text || '').trim().length;
        const maxLen = Math.max(...opts.map((o) => (o.text || '').trim().length));
        const longestMatches = opts.filter((o) => (o.text || '').trim().length === maxLen).length;
        if (correctLen === maxLen && longestMatches === 1) {
          longestCorrectCount += 1;
        }
      }
    } else if (item.type === 'matching') {
      const left = item.matchingLeft || [];
      const right = item.matchingRight || [];
      const map = key?.correctMatchMap || {};
      if (left.length < 2 || right.length < 2) {
        red.push({
          id: `match_few_${item.id}`,
          severity: 'red',
          message: `${qLabel}: matching needs at least 2 pairs.`,
          questionId: item.id,
          partNumber: item.partNumber,
        });
      } else if (
        left.some((l) => !l.leftText.trim() || !map[l.leftId]) ||
        right.some((r) => !r.rightText.trim())
      ) {
        red.push({
          id: `match_ans_${item.id}`,
          severity: 'red',
          message: `${qLabel}: every matching pair needs both sides and a correct match.`,
          questionId: item.id,
          partNumber: item.partNumber,
        });
      }
    } else if (item.type === 'word_order') {
      const tokens = item.wordTokens || [];
      const correctOrder = key?.correctWordOrder || [];
      if (tokens.length < 2 || correctOrder.length < 2) {
        red.push({
          id: `wo_ans_${item.id}`,
          severity: 'red',
          message: `${qLabel}: word order needs at least 2 word cards and a correct sentence.`,
          questionId: item.id,
          partNumber: item.partNumber,
        });
      }
    } else if (item.type === 'sorting') {
      const groups = item.sortingGroups || [];
      const sItems = item.sortingItems || [];
      const map = key?.correctSortMap || {};
      if (groups.length < 2 || sItems.length < 1) {
        red.push({
          id: `sort_few_${item.id}`,
          severity: 'red',
          message: `${qLabel}: sorting needs 2–4 groups and at least 1 item.`,
          questionId: item.id,
          partNumber: item.partNumber,
        });
      } else if (
        groups.some((g) => !g.label.trim()) ||
        sItems.some((si) => !si.text.trim() || !map[si.tokenId])
      ) {
        red.push({
          id: `sort_ans_${item.id}`,
          severity: 'red',
          message: `${qLabel}: every sorting item must have text and a chosen group.`,
          questionId: item.id,
          partNumber: item.partNumber,
        });
      }
    } else if (item.type === 'find_mistake') {
      const segs = item.sentenceSegments || [];
      const cors = item.correctionOptions || [];
      if (segs.length < 2 || cors.length < 2) {
        red.push({
          id: `fm_few_${item.id}`,
          severity: 'red',
          message: `${qLabel}: find the mistake needs at least 2 sentence parts and 2 correction choices.`,
          questionId: item.id,
          partNumber: item.partNumber,
        });
      }
      if (!key?.correctMistakeSegmentId || !key?.correctCorrectionOptionId) {
        red.push({
          id: `fm_ans_${item.id}`,
          severity: 'red',
          message: `${qLabel}: tap the wrong word AND choose the right correction.`,
          questionId: item.id,
          partNumber: item.partNumber,
        });
      }
      const corTexts = new Set<string>();
      for (const c of cors) {
        const clean = c.text.trim();
        if (!clean) {
          red.push({
            id: `fm_empty_${item.id}`,
            severity: 'red',
            message: `${qLabel}: has an empty correction choice.`,
            questionId: item.id,
            partNumber: item.partNumber,
          });
          break;
        }
        if (corTexts.has(clean.toLowerCase())) {
          red.push({
            id: `fm_dup_${item.id}`,
            severity: 'red',
            message: `${qLabel}: two correction choices are the same.`,
            questionId: item.id,
            partNumber: item.partNumber,
          });
          break;
        }
        corTexts.add(clean.toLowerCase());
      }
    } else if (item.type === 'stress_tap') {
      const units = item.stressUnits || [];
      if (units.length < 2 || !key?.correctStressUnitId) {
        red.push({
          id: `stress_ans_${item.id}`,
          severity: 'red',
          message: `${qLabel}: split the word/sentence into at least 2 parts and tap the stressed part.`,
          questionId: item.id,
          partNumber: item.partNumber,
        });
      }
    } else if (item.type === 'fill_blank') {
      const accepted = (key?.acceptedAnswers || []).map((a) => a.trim()).filter(Boolean);
      if (accepted.length === 0) {
        red.push({
          id: `fb_ans_${item.id}`,
          severity: 'red',
          message: `${qLabel}: add at least one accepted answer.`,
          questionId: item.id,
          partNumber: item.partNumber,
        });
      }
    } else if (item.type === 'essay') {
      const minW = item.minWords || 0;
      const maxW = item.maxWords || 0;
      if (minW <= 0 || maxW <= 0 || maxW < minW) {
        red.push({
          id: `essay_words_${item.id}`,
          severity: 'red',
          message: `${qLabel}: essay must have valid minimum and maximum word limits.`,
          questionId: item.id,
          partNumber: item.partNumber,
        });
      }
    }

    // Yellow metrics accumulation
    if (!key?.explanation?.trim()) {
      missingExplanationCount += 1;
    }
    if (key?.fromQuestionBank) {
      bankCount += 1;
    }
    const diff = key?.difficulty || 'medium';
    diffCounts[diff] += 1;
    if (item.unitTag) {
      const normU = item.unitTag.trim();
      unitCounts.set(normU, (unitCounts.get(normU) || 0) + 1);
    }
  });

  // Yellow check 1: One letter (A, B, C or D) is correct > 40% of MCQs
  const letterDistPct: Record<string, number> = { A: 0, B: 0, C: 0, D: 0 };
  if (mcqCount >= 4) {
    (['A', 'B', 'C', 'D'] as const).forEach((letter) => {
      const pct = Math.round((mcqLetterCounts[letter] / mcqCount) * 100);
      letterDistPct[letter] = pct;
      if (pct > 40) {
        yellow.push({
          id: `letter_bias_${letter}`,
          severity: 'yellow',
          message: `Option ${letter} is the correct answer in ${pct}% of multiple-choice questions (over 40%). Use "Mix correct answers" to balance.`,
        });
      }
    });
  }

  // Yellow check 2: Correct option is longest in > 50% of MCQs
  if (mcqCount >= 4 && longestCorrectCount / mcqCount > 0.5) {
    yellow.push({
      id: 'longest_bias',
      severity: 'yellow',
      message: `The correct answer is the longest option in ${longestCorrectCount} of ${mcqCount} multiple-choice questions (over half).`,
    });
  }

  // Yellow check 3: Difficulty mix far from plan
  const targetDiff = getDefaultDifficultyForLevel(draft.levelId);
  const diffTotal = Math.max(1, actualQuestions);
  const actualDiff = {
    easy: Math.round((diffCounts.easy / diffTotal) * 100),
    medium: Math.round((diffCounts.medium / diffTotal) * 100),
    hard: Math.round((diffCounts.hard / diffTotal) * 100),
  };
  if (
    actualQuestions >= 5 &&
    (Math.abs(actualDiff.easy - targetDiff.easy) > 15 ||
      Math.abs(actualDiff.medium - targetDiff.medium) > 15 ||
      Math.abs(actualDiff.hard - targetDiff.hard) > 15)
  ) {
    yellow.push({
      id: 'difficulty_mix',
      severity: 'yellow',
      message: `Difficulty balance is ${actualDiff.easy}% easy / ${actualDiff.medium}% medium / ${actualDiff.hard}% hard (target for ${draft.levelId}: ${targetDiff.easy}% / ${targetDiff.medium}% / ${targetDiff.hard}%).`,
    });
  }

  // Yellow check 4: Missing explanations
  if (missingExplanationCount > 0) {
    yellow.push({
      id: 'missing_explanations',
      severity: 'yellow',
      message: `${missingExplanationCount} question(s) have no explanation yet.`,
    });
  }

  // Yellow check 5: > 20% from Question Bank
  const bankQuestionPct = actualQuestions > 0 ? Math.round((bankCount / actualQuestions) * 100) : 0;
  if (actualQuestions >= 1 && bankQuestionPct > 20) {
    yellow.push({
      id: 'bank_ratio',
      severity: 'yellow',
      message: `${bankQuestionPct}% of questions come from the Question Bank (over 20%). Students may have seen them in practice.`,
    });
  }

  // Yellow check 6: Any chosen unit has < 10% of the questions
  if (actualQuestions >= 5 && draft.unitTags.length > 0) {
    for (const unit of draft.unitTags) {
      const count = unitCounts.get(unit.trim()) || 0;
      const pct = Math.round((count / actualQuestions) * 100);
      if (pct < 10) {
        yellow.push({
          id: `unit_low_${unit}`,
          severity: 'yellow',
          message: `${unit} has only ${count} question(s) (${pct}%, below 10%).`,
        });
      }
    }
  }

  return {
    red,
    yellow,
    canFinish: red.length === 0 && actualQuestions > 0,
    stats: {
      actualQuestions,
      plannedQuestions,
      actualPoints,
      plannedPoints,
      bankQuestionPct,
      letterDistribution: letterDistPct,
      difficultyActual: actualDiff,
      difficultyTarget: targetDiff,
    },
  };
}

/**
 * Balances MCQ option order so the correct answer rotates cleanly across A/B/C/D (<= 40% each).
 * Because option IDs are opaque and unchanged, examKeys.correctOptionId remains 100% intact.
 */
export function mixCorrectAnswerLetters(draft: ExamStudioDraft): ExamStudioDraft {
  let mcqIndex = 0;
  const nextItems = draft.items.map((item) => {
    if (item.type !== 'multiple_choice' || !item.options || item.options.length < 2) {
      return item;
    }
    const key = draft.answersByQuestionId[item.id];
    if (!key?.correctOptionId) return item;
    const currentIdx = item.options.findIndex((o) => o.id === key.correctOptionId);
    if (currentIdx < 0) return item;

    const targetSlot = mcqIndex % Math.min(4, item.options.length);
    mcqIndex += 1;

    const opts = [...item.options];
    const [correctOpt] = opts.splice(currentIdx, 1);
    opts.splice(targetSlot, 0, correctOpt);
    return { ...item, options: opts };
  });

  return { ...draft, items: nextItems };
}

// ============================================================================
// 6. CSV / EXCEL IMPORT & EXPORT (EXACT 30 COLUMNS, UTF-8 & BURMESE SAFE)
// ============================================================================

export interface ExamImportIssue {
  rowNumber: number;
  severity: 'red' | 'yellow';
  message: string;
}

export interface ExamImportResult {
  redErrors: ExamImportIssue[];
  yellowWarnings: ExamImportIssue[];
  detectedTitle: string;
  detectedCode: string;
  detectedType: ExamType;
  detectedLevel: string;
  partSummaries: Array<{ partNumber: number; code: ExamPartCode; itemCount: number; points: number }>;
  items: ExamStudentItem[];
  answersByQuestionId: Record<string, ExamQuestionKeyEntry>;
  passages: ExamReadingPassage[];
  audioAssets: ExamAudioAsset[];
  audioTranscripts: Record<string, string>;
  essayTopics: ExamEssayTopic[];
  unitTags: string[];
}

const VALID_PART_CODES: ExamPartCode[] = ['R', 'G', 'V', 'W', 'P', 'EE', 'L', 'Essay'];
const VALID_Q_TYPES: ExamQuestionType[] = [
  'multiple_choice',
  'true_false_ng',
  'matching',
  'word_order',
  'sorting',
  'find_mistake',
  'stress_tap',
  'fill_blank',
  'essay',
];
const LETTERS = ['A', 'B', 'C', 'D', 'E', 'F'] as const;

function cleanCell(v: unknown): string {
  if (v === null || v === undefined) return '';
  return String(v).trim();
}

function normalizePartCode(raw: string): ExamPartCode {
  const up = raw.trim().toUpperCase();
  if (up === 'ESSAY') return 'Essay';
  if (VALID_PART_CODES.includes(up as ExamPartCode)) return up as ExamPartCode;
  return 'G';
}

function normalizeExamType(raw: string): ExamType {
  const low = raw.trim().toLowerCase();
  if (low === 'mid_term' || low === 'midterm' || low === 'mid-term') return 'mid_term';
  if (low === 'final') return 'final';
  return 'unit_progress';
}

function normalizeDifficulty(raw: string): 'easy' | 'medium' | 'hard' {
  const low = raw.trim().toLowerCase();
  if (low === 'easy' || low === 'hard' || low === 'medium') return low;
  return 'medium';
}

function shuffleDeterministic<T>(arr: T[], seedStr: string): T[] {
  const copy = [...arr];
  let seed = 0;
  for (let i = 0; i < seedStr.length; i += 1) {
    seed = (seed * 31 + seedStr.charCodeAt(i)) >>> 0;
  }
  for (let i = copy.length - 1; i > 0; i -= 1) {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    const j = seed % (i + 1);
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

export function parseSpreadsheetFileToRows(file: File): Promise<{
  headers: string[];
  rows: Record<string, string>[];
}> {
  const isExcel = /\.(xlsx|xls)$/i.test(file.name);
  if (isExcel) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = (e) => {
        try {
          const data = new Uint8Array(e.target?.result as ArrayBuffer);
          const wb = XLSX.read(data, { type: 'array' });
          const sheet = wb.Sheets[wb.SheetNames[0]];
          const matrix = XLSX.utils.sheet_to_json<unknown[]>(sheet, { header: 1, defval: '' });
          if (matrix.length === 0) {
            resolve({ headers: [], rows: [] });
            return;
          }
          const headers = (matrix[0] || []).map((h) => cleanCell(h).replace(/^\uFEFF/, ''));
          const rows: Record<string, string>[] = [];
          for (let r = 1; r < matrix.length; r += 1) {
            const arr = matrix[r] || [];
            const obj: Record<string, string> = {};
            let hasAny = false;
            headers.forEach((h, i) => {
              const val = cleanCell(arr[i]);
              obj[h] = val;
              if (val) hasAny = true;
            });
            if (hasAny) rows.push(obj);
          }
          resolve({ headers, rows });
        } catch (err) {
          reject(err);
        }
      };
      reader.onerror = () => reject(new Error('Could not read Excel file.'));
      reader.readAsArrayBuffer(file);
    });
  }

  return new Promise((resolve, reject) => {
    Papa.parse<Record<string, string>>(file, {
      header: true,
      skipEmptyLines: 'greedy',
      encoding: 'UTF-8',
      transformHeader: (h) => h.replace(/^\uFEFF/, '').trim(),
      complete: (res) => {
        const headers = res.meta.fields || [];
        const rows = (res.data || []).map((row) => {
          const out: Record<string, string> = {};
          for (const [k, v] of Object.entries(row)) {
            out[k.trim()] = cleanCell(v);
          }
          return out;
        });
        resolve({ headers, rows });
      },
      error: (err) => reject(err),
    });
  });
}

export function parseExamCsvString(csvText: string): ExamImportResult {
  const parsed = Papa.parse<Record<string, string>>(csvText.replace(/^\uFEFF/, ''), {
    header: true,
    skipEmptyLines: 'greedy',
    transformHeader: (h) => h.replace(/^\uFEFF/, '').trim(),
  });
  const headers = parsed.meta.fields || [];
  const rows = (parsed.data || []).map((row) => {
    const out: Record<string, string> = {};
    for (const [k, v] of Object.entries(row)) {
      out[k.trim()] = cleanCell(v);
    }
    return out;
  });
  return parseExamRows(headers, rows);
}

export function parseExamRows(
  headers: string[],
  rawRows: Record<string, string>[]
): ExamImportResult {
  const redErrors: ExamImportIssue[] = [];
  const yellowWarnings: ExamImportIssue[] = [];

  const headerSet = new Set(headers.map((h) => h.trim()));
  const missingCols = EXAM_CSV_COLUMNS.filter((c) => !headerSet.has(c));
  if (missingCols.length > 0) {
    redErrors.push({
      rowNumber: 1,
      severity: 'red',
      message: `Row 1: missing required column(s): ${missingCols.join(', ')}.`,
    });
  }

  if (rawRows.length === 0) {
    redErrors.push({
      rowNumber: 2,
      severity: 'red',
      message: 'Row 2: the file has no question rows.',
    });
  }

  let detectedTitle = '';
  let detectedCode = '';
  let detectedType: ExamType = 'unit_progress';
  let detectedLevel = 'B1';

  const passagesMap = new Map<string, ExamReadingPassage>();
  const audioMap = new Map<string, ExamAudioAsset>();
  const audioTranscripts: Record<string, string> = {};
  const essayTopics: ExamEssayTopic[] = [];
  const unitSet = new Set<string>();

  const items: ExamStudentItem[] = [];
  const answersByQuestionId: Record<string, ExamQuestionKeyEntry> = {};

  // Group rows for matching and sorting by group_id
  type IndexedRow = { rowNumber: number; row: Record<string, string> };
  const indexedRows: IndexedRow[] = rawRows.map((row, idx) => ({ rowNumber: idx + 2, row }));

  // First pass: capture metadata, reading passages, and listening audio assets
  for (const { rowNumber, row } of indexedRows) {
    if (!detectedTitle && row.exam_title) detectedTitle = row.exam_title;
    if (!detectedCode && row.exam_code) detectedCode = row.exam_code;
    if (row.exam_type) detectedType = normalizeExamType(row.exam_type);
    if (row.level) detectedLevel = row.level.trim().toUpperCase();
    if (row.unit) unitSet.add(row.unit.trim());

    const partNo = clampInt(Number(row.part_no) || 1, 1, 12);
    const partCode = normalizePartCode(row.part_code || 'G');

    if (row.text_id) {
      const tid = row.text_id.trim();
      if (partCode === 'R' || (!row.media_url && partCode !== 'L')) {
        if (!passagesMap.has(tid) && row.passage_or_transcript) {
          passagesMap.set(tid, {
            id: tid,
            partNumber: partNo,
            title: row.text_title || `Reading ${passagesMap.size + 1}`,
            body: row.passage_or_transcript,
          });
        }
      } else if (partCode === 'L' || row.media_url) {
        const ytParsed = row.media_url ? parseYouTubeUrl(row.media_url) : null;
        if (!audioMap.has(tid)) {
          audioMap.set(tid, {
            id: tid,
            partNumber: partNo,
            title: row.text_title || `Audio ${audioMap.size + 1}`,
            sourceType: ytParsed ? 'youtube' : 'mp3_url',
            url: ytParsed
              ? buildYouTubeUrlWithBounds(
                  ytParsed.videoId,
                  ytParsed.startSeconds,
                  ytParsed.endSeconds
                )
              : row.media_url || '',
            ...(ytParsed
              ? {
                  youtubeVideoId: ytParsed.videoId,
                  startSeconds: ytParsed.startSeconds ?? 0,
                  ...(ytParsed.endSeconds !== undefined
                    ? { endSeconds: ytParsed.endSeconds }
                    : {}),
                }
              : {}),
            maxPlays: 2,
          });
        } else if (row.media_url && !audioMap.get(tid)?.url) {
          const target = audioMap.get(tid)!;
          if (ytParsed) {
            target.sourceType = 'youtube';
            target.youtubeVideoId = ytParsed.videoId;
            target.startSeconds = ytParsed.startSeconds ?? 0;
            if (ytParsed.endSeconds !== undefined) target.endSeconds = ytParsed.endSeconds;
            target.url = buildYouTubeUrlWithBounds(
              ytParsed.videoId,
              ytParsed.startSeconds,
              ytParsed.endSeconds
            );
          } else {
            target.url = row.media_url;
          }
        }
        if (row.passage_or_transcript && !ytParsed) {
          audioTranscripts[tid] = row.passage_or_transcript;
        }
      }
    } else if (partCode === 'L' && row.media_url) {
      const autoAudId = `aud_p${partNo}_${rowNumber}`;
      const ytParsed = parseYouTubeUrl(row.media_url);
      audioMap.set(autoAudId, {
        id: autoAudId,
        partNumber: partNo,
        title: row.text_title || `Part ${partNo} Audio`,
        sourceType: ytParsed ? 'youtube' : 'mp3_url',
        url: ytParsed
          ? buildYouTubeUrlWithBounds(
              ytParsed.videoId,
              ytParsed.startSeconds,
              ytParsed.endSeconds
            )
          : row.media_url,
        ...(ytParsed
          ? {
              youtubeVideoId: ytParsed.videoId,
              startSeconds: ytParsed.startSeconds ?? 0,
              ...(ytParsed.endSeconds !== undefined ? { endSeconds: ytParsed.endSeconds } : {}),
            }
          : {}),
        maxPlays: 2,
      });
      if (row.passage_or_transcript && !ytParsed) {
        audioTranscripts[autoAudId] = row.passage_or_transcript;
      }
    }
  }

  // Second pass: build questions (combining matching / sorting rows that share group_id)
  const consumedRows = new Set<number>();
  let orderCounter = 0;

  for (let i = 0; i < indexedRows.length; i += 1) {
    const { rowNumber, row } = indexedRows[i];
    if (consumedRows.has(rowNumber)) continue;

    const rawType = (row.type || '').trim().toLowerCase() as ExamQuestionType;
    if (!VALID_Q_TYPES.includes(rawType)) {
      redErrors.push({
        rowNumber,
        severity: 'red',
        message: `Row ${rowNumber}: unknown question type "${row.type || '(empty)'}".`,
      });
      continue;
    }

    const partNumber = clampInt(Number(row.part_no) || 1, 1, 12);
    const partCode = normalizePartCode(row.part_code || 'G');
    const unitTag = row.unit || '';
    const lessonCode = row.lesson_code || '';
    const skillPoint = row.skill_point || '';
    const difficulty = normalizeDifficulty(row.difficulty || 'medium');
    const explanation = row.explanation || '';
    const qId = `imp_p${partNumber}_q${orderCounter + 1}_${rowNumber}`;

    if (!explanation) {
      yellowWarnings.push({
        rowNumber,
        severity: 'yellow',
        message: `Row ${rowNumber}: no explanation provided.`,
      });
    }

    const passageId =
      row.text_id && passagesMap.has(row.text_id) ? row.text_id : undefined;
    const audioId =
      row.text_id && audioMap.has(row.text_id)
        ? row.text_id
        : partCode === 'L' && row.media_url && audioMap.has(`aud_p${partNumber}_${rowNumber}`)
          ? `aud_p${partNumber}_${rowNumber}`
          : undefined;

    if (partCode === 'R' && !passageId) {
      redErrors.push({
        rowNumber,
        severity: 'red',
        message: `Row ${rowNumber}: reading question is missing a reading passage (text_id + passage_or_transcript).`,
      });
    }
    if (partCode === 'L' && (!audioId || !audioMap.get(audioId)?.url)) {
      redErrors.push({
        rowNumber,
        severity: 'red',
        message: `Row ${rowNumber}: listening question is missing an audio link (media_url).`,
      });
    }

    // --- MATCHING (grouped by group_id) ---
    if (rawType === 'matching') {
      const grpId = row.group_id || `match_row_${rowNumber}`;
      const groupRows = row.group_id
        ? indexedRows.filter(
            (x) =>
              !consumedRows.has(x.rowNumber) &&
              (x.row.type || '').trim().toLowerCase() === 'matching' &&
              x.row.group_id === grpId
          )
        : [{ rowNumber, row }];
      groupRows.forEach((gr) => consumedRows.add(gr.rowNumber));

      const rightTexts = LETTERS.map((L) => row[`option_${L}`]).filter(Boolean);
      if (rightTexts.length < 2) {
        redErrors.push({
          rowNumber,
          severity: 'red',
          message: `Row ${rowNumber}: matching needs at least 2 options (option_A, option_B...).`,
        });
        continue;
      }

      const rightObjs = rightTexts.map((txt, idx) => ({
        rightId: `mr_${rowNumber}_${idx}`,
        rightText: txt,
      }));
      const leftObjs: Array<{ leftId: string; leftText: string }> = [];
      const correctMatchMap: Record<string, string> = {};
      let groupPoints = 0;

      for (const gr of groupRows) {
        const leftText = gr.row.question;
        const letter = (gr.row.correct || '').trim().toUpperCase();
        const letterIdx = LETTERS.indexOf(letter as (typeof LETTERS)[number]);
        if (!leftText) {
          redErrors.push({
            rowNumber: gr.rowNumber,
            severity: 'red',
            message: `Row ${gr.rowNumber}: matching left item (question) is empty.`,
          });
          continue;
        }
        if (letterIdx < 0 || letterIdx >= rightObjs.length) {
          redErrors.push({
            rowNumber: gr.rowNumber,
            severity: 'red',
            message: `Row ${gr.rowNumber}: no valid correct letter (${letter || 'empty'}).`,
          });
          continue;
        }
        const leftId = `ml_${gr.rowNumber}_${leftObjs.length}`;
        leftObjs.push({ leftId, leftText });
        correctMatchMap[leftId] = rightObjs[letterIdx].rightId;
        groupPoints += Math.max(0, Number(gr.row.points) || 0);
      }

      if (groupPoints <= 0) {
        redErrors.push({
          rowNumber,
          severity: 'red',
          message: `Row ${rowNumber}: matching group points must be greater than 0.`,
        });
      }

      orderCounter += 1;
      const shuffledRight = shuffleDeterministic(rightObjs, qId);
      items.push({
        id: qId,
        partNumber,
        partCode,
        orderIndex: orderCounter,
        type: 'matching',
        points: groupPoints || 1,
        prompt: row.text_title || 'Match each item on the left with its partner on the right.',
        ...(unitTag ? { unitTag } : {}),
        ...(lessonCode ? { lessonCode } : {}),
        ...(skillPoint ? { grammarTopic: skillPoint } : {}),
        ...(passageId ? { passageId } : {}),
        ...(audioId ? { audioId } : {}),
        matchingLeft: leftObjs,
        matchingRight: shuffledRight,
      });
      answersByQuestionId[qId] = {
        questionId: qId,
        partNumber,
        partCode,
        type: 'matching',
        points: groupPoints || 1,
        ...(unitTag ? { unitTag } : {}),
        ...(lessonCode ? { lessonCode } : {}),
        ...(skillPoint ? { grammarTopic: skillPoint } : {}),
        difficulty,
        explanation,
        correctMatchMap,
        correctDisplay: leftObjs
          .map((l) => {
            const r = rightObjs.find((ro) => ro.rightId === correctMatchMap[l.leftId]);
            return `${l.leftText} = ${r?.rightText || ''}`;
          })
          .join('; '),
      };
      continue;
    }

    // --- SORTING (grouped by group_id if provided, or single row) ---
    if (rawType === 'sorting') {
      const grpId = row.group_id || '';
      const groupRows = grpId
        ? indexedRows.filter(
            (x) =>
              !consumedRows.has(x.rowNumber) &&
              (x.row.type || '').trim().toLowerCase() === 'sorting' &&
              x.row.group_id === grpId
          )
        : [{ rowNumber, row }];
      groupRows.forEach((gr) => consumedRows.add(gr.rowNumber));

      const groupNames = (['A', 'B', 'C', 'D'] as const)
        .map((L) => row[`option_${L}`])
        .filter(Boolean);
      if (groupNames.length < 2) {
        redErrors.push({
          rowNumber,
          severity: 'red',
          message: `Row ${rowNumber}: sorting needs 2 to 4 group names in option_A to option_D.`,
        });
        continue;
      }

      const sortingGroups = groupNames.map((label, idx) => ({
        groupId: `sg_${rowNumber}_${idx}`,
        label,
      }));
      const sortingItems: Array<{ tokenId: string; text: string }> = [];
      const correctSortMap: Record<string, string> = {};
      let groupPoints = 0;

      for (const gr of groupRows) {
        const text = gr.row.question;
        const letter = (gr.row.correct || '').trim().toUpperCase();
        const letterIdx = (['A', 'B', 'C', 'D'] as const).indexOf(
          letter as 'A' | 'B' | 'C' | 'D'
        );
        if (!text) {
          redErrors.push({
            rowNumber: gr.rowNumber,
            severity: 'red',
            message: `Row ${gr.rowNumber}: sorting item (question) is empty.`,
          });
          continue;
        }
        if (letterIdx < 0 || letterIdx >= sortingGroups.length) {
          redErrors.push({
            rowNumber: gr.rowNumber,
            severity: 'red',
            message: `Row ${gr.rowNumber}: no valid correct group letter (${letter || 'empty'}).`,
          });
          continue;
        }
        const tokenId = `si_${gr.rowNumber}_${sortingItems.length}`;
        sortingItems.push({ tokenId, text });
        correctSortMap[tokenId] = sortingGroups[letterIdx].groupId;
        groupPoints += Math.max(0, Number(gr.row.points) || 0);
      }

      if (groupPoints <= 0) {
        redErrors.push({
          rowNumber,
          severity: 'red',
          message: `Row ${rowNumber}: sorting points must be greater than 0.`,
        });
      }

      orderCounter += 1;
      items.push({
        id: qId,
        partNumber,
        partCode,
        orderIndex: orderCounter,
        type: 'sorting',
        points: groupPoints || 1,
        prompt: row.text_title || 'Sort each item into the correct group.',
        ...(unitTag ? { unitTag } : {}),
        ...(lessonCode ? { lessonCode } : {}),
        ...(skillPoint ? { grammarTopic: skillPoint } : {}),
        ...(passageId ? { passageId } : {}),
        ...(audioId ? { audioId } : {}),
        sortingGroups,
        sortingItems,
      });
      answersByQuestionId[qId] = {
        questionId: qId,
        partNumber,
        partCode,
        type: 'sorting',
        points: groupPoints || 1,
        ...(unitTag ? { unitTag } : {}),
        ...(lessonCode ? { lessonCode } : {}),
        ...(skillPoint ? { grammarTopic: skillPoint } : {}),
        difficulty,
        explanation,
        correctSortMap,
        correctDisplay: sortingItems
          .map((si) => {
            const g = sortingGroups.find((gr) => gr.groupId === correctSortMap[si.tokenId]);
            return `${si.text} -> ${g?.label || ''}`;
          })
          .join('; '),
      };
      continue;
    }

    // --- ALL SINGLE-ROW TYPES ---
    consumedRows.add(rowNumber);
    const pts = Number(row.points);
    if (!Number.isFinite(pts) || pts <= 0) {
      redErrors.push({
        rowNumber,
        severity: 'red',
        message: `Row ${rowNumber}: points must be a positive number.`,
      });
    }
    const safePts = Number.isFinite(pts) && pts > 0 ? pts : 1;

    if (!row.question) {
      redErrors.push({
        rowNumber,
        severity: 'red',
        message: `Row ${rowNumber}: question is empty.`,
      });
      continue;
    }

    if (rawType === 'multiple_choice') {
      const optTexts = LETTERS.map((L) => row[`option_${L}`]).filter(Boolean);
      if (optTexts.length < 2) {
        redErrors.push({
          rowNumber,
          severity: 'red',
          message: `Row ${rowNumber}: multiple choice needs at least 2 options.`,
        });
        continue;
      }
      const dupCheck = new Set(optTexts.map((o) => o.toLowerCase()));
      if (dupCheck.size !== optTexts.length) {
        redErrors.push({
          rowNumber,
          severity: 'red',
          message: `Row ${rowNumber}: two options are the same.`,
        });
      }
      const letter = (row.correct || '').trim().toUpperCase();
      const idx = LETTERS.indexOf(letter as (typeof LETTERS)[number]);
      if (idx < 0 || idx >= optTexts.length) {
        redErrors.push({
          rowNumber,
          severity: 'red',
          message: `Row ${rowNumber}: no correct answer.`,
        });
        continue;
      }
      const options = optTexts.map((text, i) => ({
        id: `opt_${rowNumber}_${i}`,
        text,
      }));
      orderCounter += 1;
      items.push({
        id: qId,
        partNumber,
        partCode,
        orderIndex: orderCounter,
        type: 'multiple_choice',
        points: safePts,
        prompt: row.question,
        ...(unitTag ? { unitTag } : {}),
        ...(lessonCode ? { lessonCode } : {}),
        ...(skillPoint ? { grammarTopic: skillPoint } : {}),
        ...(passageId ? { passageId } : {}),
        ...(audioId ? { audioId } : {}),
        options,
      });
      answersByQuestionId[qId] = {
        questionId: qId,
        partNumber,
        partCode,
        type: 'multiple_choice',
        points: safePts,
        ...(unitTag ? { unitTag } : {}),
        ...(lessonCode ? { lessonCode } : {}),
        ...(skillPoint ? { grammarTopic: skillPoint } : {}),
        difficulty,
        explanation,
        correctOptionId: options[idx].id,
        correctDisplay: options[idx].text,
      };
    } else if (rawType === 'true_false_ng') {
      const norm = (row.correct || '').trim().toUpperCase().replace(/\s+/g, ' ');
      let correctId = '';
      let correctDisplay = '';
      if (norm === 'TRUE' || norm === 'T') {
        correctId = 'tf_true';
        correctDisplay = 'True';
      } else if (norm === 'FALSE' || norm === 'F') {
        correctId = 'tf_false';
        correctDisplay = 'False';
      } else if (norm === 'NG' || norm === 'NOT GIVEN') {
        correctId = 'tf_ng';
        correctDisplay = 'Not given';
      } else {
        redErrors.push({
          rowNumber,
          severity: 'red',
          message: `Row ${rowNumber}: correct must be TRUE, FALSE, or NG.`,
        });
        continue;
      }
      orderCounter += 1;
      items.push({
        id: qId,
        partNumber,
        partCode,
        orderIndex: orderCounter,
        type: 'true_false_ng',
        points: safePts,
        prompt: row.question,
        ...(unitTag ? { unitTag } : {}),
        ...(lessonCode ? { lessonCode } : {}),
        ...(skillPoint ? { grammarTopic: skillPoint } : {}),
        ...(passageId ? { passageId } : {}),
        ...(audioId ? { audioId } : {}),
        options: [
          { id: 'tf_true', text: 'True' },
          { id: 'tf_false', text: 'False' },
          { id: 'tf_ng', text: 'Not given' },
        ],
      });
      answersByQuestionId[qId] = {
        questionId: qId,
        partNumber,
        partCode,
        type: 'true_false_ng',
        points: safePts,
        ...(unitTag ? { unitTag } : {}),
        ...(lessonCode ? { lessonCode } : {}),
        ...(skillPoint ? { grammarTopic: skillPoint } : {}),
        difficulty,
        explanation,
        correctOptionId: correctId,
        correctDisplay,
      };
    } else if (rawType === 'word_order') {
      const words = (row.option_A || '')
        .split('|')
        .map((w) => w.trim())
        .filter(Boolean);
      if (words.length < 2) {
        redErrors.push({
          rowNumber,
          severity: 'red',
          message: `Row ${rowNumber}: word_order needs option_A with words split by " | ".`,
        });
        continue;
      }
      const altOrders = (row.accepted_answers || '')
        .split('||')
        .map((s) => s.trim())
        .filter(Boolean)
        .map((s) =>
          s.includes('|')
            ? s
                .split('|')
                .map((w) => w.trim())
                .filter(Boolean)
                .join(' ')
            : s.replace(/\s+/g, ' ').trim()
        )
        .filter(Boolean);
      const tokens = words.map((text, idx) => ({ tokenId: `wt_${rowNumber}_${idx}`, text }));
      const shuffledTokens = shuffleDeterministic(tokens, qId);
      orderCounter += 1;
      items.push({
        id: qId,
        partNumber,
        partCode,
        orderIndex: orderCounter,
        type: 'word_order',
        points: safePts,
        prompt: row.question,
        ...(unitTag ? { unitTag } : {}),
        ...(lessonCode ? { lessonCode } : {}),
        ...(skillPoint ? { grammarTopic: skillPoint } : {}),
        ...(passageId ? { passageId } : {}),
        ...(audioId ? { audioId } : {}),
        wordTokens: shuffledTokens,
      });
      answersByQuestionId[qId] = {
        questionId: qId,
        partNumber,
        partCode,
        type: 'word_order',
        points: safePts,
        ...(unitTag ? { unitTag } : {}),
        ...(lessonCode ? { lessonCode } : {}),
        ...(skillPoint ? { grammarTopic: skillPoint } : {}),
        difficulty,
        explanation,
        correctWordOrder: words,
        ...(altOrders.length > 0 ? { altWordOrders: altOrders } : {}),
        correctDisplay: words.join(' '),
      };
    } else if (rawType === 'find_mistake') {
      const segTexts = (row.option_F || '')
        .split('|')
        .map((s) => s.trim())
        .filter(Boolean);
      const wrongPos = Number(row.accepted_answers);
      const corTexts = (['A', 'B', 'C', 'D'] as const)
        .map((L) => row[`option_${L}`])
        .filter(Boolean);
      const letter = (row.correct || '').trim().toUpperCase();
      const corIdx = (['A', 'B', 'C', 'D'] as const).indexOf(letter as 'A' | 'B' | 'C' | 'D');

      if (segTexts.length < 2) {
        redErrors.push({
          rowNumber,
          severity: 'red',
          message: `Row ${rowNumber}: find_mistake needs option_F with sentence parts split by " | ".`,
        });
        continue;
      }
      if (!Number.isInteger(wrongPos) || wrongPos < 1 || wrongPos > segTexts.length) {
        redErrors.push({
          rowNumber,
          severity: 'red',
          message: `Row ${rowNumber}: accepted_answers must be the position of the wrong part (1 to ${segTexts.length}).`,
        });
        continue;
      }
      if (corTexts.length < 2 || corIdx < 0 || corIdx >= corTexts.length) {
        redErrors.push({
          rowNumber,
          severity: 'red',
          message: `Row ${rowNumber}: find_mistake needs correction choices (option_A..D) and a valid correct letter.`,
        });
        continue;
      }

      const sentenceSegments = segTexts.map((text, i) => ({
        segmentId: `seg_${rowNumber}_${i}`,
        text,
      }));
      const correctionOptions = corTexts.map((text, i) => ({
        id: `cor_${rowNumber}_${i}`,
        text,
      }));
      orderCounter += 1;
      items.push({
        id: qId,
        partNumber,
        partCode,
        orderIndex: orderCounter,
        type: 'find_mistake',
        points: safePts,
        prompt: row.question,
        ...(unitTag ? { unitTag } : {}),
        ...(lessonCode ? { lessonCode } : {}),
        ...(skillPoint ? { grammarTopic: skillPoint } : {}),
        ...(passageId ? { passageId } : {}),
        ...(audioId ? { audioId } : {}),
        sentenceSegments,
        correctionOptions,
      });
      answersByQuestionId[qId] = {
        questionId: qId,
        partNumber,
        partCode,
        type: 'find_mistake',
        points: safePts,
        ...(unitTag ? { unitTag } : {}),
        ...(lessonCode ? { lessonCode } : {}),
        ...(skillPoint ? { grammarTopic: skillPoint } : {}),
        difficulty,
        explanation,
        correctMistakeSegmentId: sentenceSegments[wrongPos - 1].segmentId,
        correctCorrectionOptionId: correctionOptions[corIdx].id,
        correctDisplay: `${sentenceSegments[wrongPos - 1].text} -> ${correctionOptions[corIdx].text}`,
      };
    } else if (rawType === 'stress_tap') {
      const parts = (row.option_A || '')
        .split('|')
        .map((s) => s.trim())
        .filter(Boolean);
      const pos = Number(row.correct);
      if (parts.length < 2) {
        redErrors.push({
          rowNumber,
          severity: 'red',
          message: `Row ${rowNumber}: stress_tap needs option_A split by " | ".`,
        });
        continue;
      }
      if (!Number.isInteger(pos) || pos < 1 || pos > parts.length) {
        redErrors.push({
          rowNumber,
          severity: 'red',
          message: `Row ${rowNumber}: correct must be a position number from 1 to ${parts.length}.`,
        });
        continue;
      }
      const stressUnits = parts.map((text, i) => ({
        unitId: `st_${rowNumber}_${i}`,
        text,
      }));
      orderCounter += 1;
      items.push({
        id: qId,
        partNumber,
        partCode,
        orderIndex: orderCounter,
        type: 'stress_tap',
        points: safePts,
        prompt: row.question,
        ...(unitTag ? { unitTag } : {}),
        ...(lessonCode ? { lessonCode } : {}),
        ...(skillPoint ? { grammarTopic: skillPoint } : {}),
        ...(passageId ? { passageId } : {}),
        ...(audioId ? { audioId } : {}),
        stressUnits,
      });
      answersByQuestionId[qId] = {
        questionId: qId,
        partNumber,
        partCode,
        type: 'stress_tap',
        points: safePts,
        ...(unitTag ? { unitTag } : {}),
        ...(lessonCode ? { lessonCode } : {}),
        ...(skillPoint ? { grammarTopic: skillPoint } : {}),
        difficulty,
        explanation,
        correctStressUnitId: stressUnits[pos - 1].unitId,
        correctDisplay: stressUnits
          .map((u, idx) => (idx === pos - 1 ? u.text.toUpperCase() : u.text.toLowerCase()))
          .join('-'),
      };
    } else if (rawType === 'fill_blank') {
      if (!row.question.includes('____')) {
        redErrors.push({
          rowNumber,
          severity: 'red',
          message: `Row ${rowNumber}: fill_blank question must include ____ for the blank.`,
        });
        continue;
      }
      const accepted = (row.accepted_answers || '')
        .split('||')
        .map((a) => a.trim())
        .filter(Boolean);
      if (accepted.length === 0) {
        redErrors.push({
          rowNumber,
          severity: 'red',
          message: `Row ${rowNumber}: no accepted answer in accepted_answers.`,
        });
        continue;
      }
      orderCounter += 1;
      items.push({
        id: qId,
        partNumber,
        partCode,
        orderIndex: orderCounter,
        type: 'fill_blank',
        points: safePts,
        prompt: row.question,
        placeholder: 'Type your answer...',
        ...(unitTag ? { unitTag } : {}),
        ...(lessonCode ? { lessonCode } : {}),
        ...(skillPoint ? { grammarTopic: skillPoint } : {}),
        ...(passageId ? { passageId } : {}),
        ...(audioId ? { audioId } : {}),
      });
      answersByQuestionId[qId] = {
        questionId: qId,
        partNumber,
        partCode,
        type: 'fill_blank',
        points: safePts,
        ...(unitTag ? { unitTag } : {}),
        ...(lessonCode ? { lessonCode } : {}),
        ...(skillPoint ? { grammarTopic: skillPoint } : {}),
        difficulty,
        explanation,
        acceptedAnswers: accepted,
        correctDisplay: accepted.join(' / '),
      };
    } else if (rawType === 'essay') {
      const minW = Number(row.min_words);
      const maxW = Number(row.max_words);
      if (!Number.isFinite(minW) || !Number.isFinite(maxW) || minW <= 0 || maxW < minW) {
        redErrors.push({
          rowNumber,
          severity: 'red',
          message: `Row ${rowNumber}: essay requires valid min_words and max_words.`,
        });
        continue;
      }
      // Optional 2-4 essay topics in option_A..D
      (['A', 'B', 'C', 'D'] as const).forEach((L, idx) => {
        const tPrompt = row[`option_${L}`];
        if (tPrompt) {
          essayTopics.push({
            index: essayTopics.length,
            title: `Topic ${idx + 1}`,
            prompt: tPrompt,
            minWords: Math.round(minW),
            maxWords: Math.round(maxW),
          });
        }
      });
      orderCounter += 1;
      items.push({
        id: qId,
        partNumber,
        partCode,
        orderIndex: orderCounter,
        type: 'essay',
        points: safePts,
        prompt: row.question,
        minWords: Math.round(minW),
        maxWords: Math.round(maxW),
        ...(unitTag ? { unitTag } : {}),
        ...(lessonCode ? { lessonCode } : {}),
        ...(skillPoint ? { grammarTopic: skillPoint } : {}),
      });
      answersByQuestionId[qId] = {
        questionId: qId,
        partNumber,
        partCode,
        type: 'essay',
        points: safePts,
        ...(unitTag ? { unitTag } : {}),
        ...(lessonCode ? { lessonCode } : {}),
        ...(skillPoint ? { grammarTopic: skillPoint } : {}),
        difficulty,
        explanation,
        correctDisplay: `Teacher-marked essay (${safePts} pts, ${Math.round(minW)}-${Math.round(maxW)} words)`,
      };
    }
  }

  // Enforce 200-question max from firestore.rules
  if (items.length > 200) {
    redErrors.push({
      rowNumber: 1,
      severity: 'red',
      message: `Exam has ${items.length} questions, which exceeds the maximum of 200 questions per exam.`,
    });
  }

  // Build part summaries
  const partAcc = new Map<number, { partNumber: number; code: ExamPartCode; itemCount: number; points: number }>();
  for (const item of items) {
    const cur = partAcc.get(item.partNumber) || {
      partNumber: item.partNumber,
      code: item.partCode,
      itemCount: 0,
      points: 0,
    };
    cur.itemCount += 1;
    cur.points += item.points;
    partAcc.set(item.partNumber, cur);
  }
  const partSummaries = Array.from(partAcc.values()).sort((a, b) => a.partNumber - b.partNumber);

  return {
    redErrors,
    yellowWarnings,
    detectedTitle: detectedTitle || 'Imported exam',
    detectedCode,
    detectedType,
    detectedLevel: detectedLevel || 'B1',
    partSummaries,
    items,
    answersByQuestionId,
    passages: Array.from(passagesMap.values()),
    audioAssets: Array.from(audioMap.values()),
    audioTranscripts,
    essayTopics,
    unitTags: Array.from(unitSet),
  };
}

function emptyCsvRow(): ExamCsvRow {
  const obj = {} as ExamCsvRow;
  for (const col of EXAM_CSV_COLUMNS) obj[col] = '';
  return obj;
}

export function exportExamDraftToCsv(draft: ExamStudioDraft): string {
  const passageMap = new Map(draft.passages.map((p) => [p.id, p]));
  const audioMap = new Map(draft.audioAssets.map((a) => [a.id, a]));
  const emittedTextIds = new Set<string>();
  const rows: ExamCsvRow[] = [];

  const sortedItems = [...draft.items].sort(
    (a, b) => a.partNumber - b.partNumber || a.orderIndex - b.orderIndex
  );

  sortedItems.forEach((item, idx) => {
    const key = draft.answersByQuestionId[item.id];
    const baseRow = (): ExamCsvRow => {
      const r = emptyCsvRow();
      r.exam_code = draft.id;
      r.exam_title = draft.title;
      r.exam_type = draft.examType;
      r.level = draft.levelId;
      r.part_no = String(item.partNumber);
      r.part_code = item.partCode;
      r.item_no = String(idx + 1);
      r.unit = item.unitTag || key?.unitTag || '';
      r.lesson_code = item.lessonCode || key?.lessonCode || '';
      r.type = item.type;
      r.points = String(item.points);
      r.explanation = key?.explanation || '';
      r.skill_point = item.grammarTopic || key?.grammarTopic || '';
      r.difficulty = key?.difficulty || 'medium';

      if (item.passageId && passageMap.has(item.passageId)) {
        const psg = passageMap.get(item.passageId)!;
        r.text_id = psg.id;
        r.text_title = psg.title;
        if (!emittedTextIds.has(psg.id)) {
          r.passage_or_transcript = psg.body;
          emittedTextIds.add(psg.id);
        }
      } else if (item.audioId && audioMap.has(item.audioId)) {
        const aud = audioMap.get(item.audioId)!;
        r.text_id = aud.id;
        r.text_title = aud.title;
        if (isYouTubeAudioAsset(aud)) {
          const meta = resolveYouTubeAssetMeta(aud);
          r.media_url = meta ? meta.canonicalUrl : aud.url || '';
          // Never export a full transcript for YouTube clips
          if (!emittedTextIds.has(aud.id)) {
            r.passage_or_transcript = '';
            emittedTextIds.add(aud.id);
          }
        } else {
          r.media_url = aud.url || '';
          if (!emittedTextIds.has(aud.id)) {
            r.passage_or_transcript = draft.audioTranscripts[aud.id] || key?.transcript || '';
            emittedTextIds.add(aud.id);
          }
        }
      }
      return r;
    };

    if (item.type === 'multiple_choice') {
      const r = baseRow();
      r.question = item.prompt;
      const opts = item.options || [];
      opts.slice(0, 6).forEach((o, i) => {
        r[`option_${LETTERS[i]}` as ExamCsvColumn] = o.text;
      });
      const cIdx = opts.findIndex((o) => o.id === key?.correctOptionId);
      r.correct = cIdx >= 0 ? LETTERS[cIdx] : '';
      rows.push(r);
    } else if (item.type === 'true_false_ng') {
      const r = baseRow();
      r.question = item.prompt;
      r.correct =
        key?.correctOptionId === 'tf_true'
          ? 'TRUE'
          : key?.correctOptionId === 'tf_false'
            ? 'FALSE'
            : key?.correctOptionId === 'tf_ng'
              ? 'NG'
              : '';
      rows.push(r);
    } else if (item.type === 'matching') {
      const left = item.matchingLeft || [];
      const right = item.matchingRight || [];
      const map = key?.correctMatchMap || {};
      const grpId = `match_${idx + 1}`;
      const evenly = left.length > 0 && item.points % left.length === 0;
      left.forEach((l, lIdx) => {
        const r = baseRow();
        r.group_id = grpId;
        r.text_title = r.text_title || item.prompt;
        r.question = l.leftText;
        right.slice(0, 6).forEach((ro, ri) => {
          r[`option_${LETTERS[ri]}` as ExamCsvColumn] = ro.rightText;
        });
        const rIdx = right.findIndex((ro) => ro.rightId === map[l.leftId]);
        r.correct = rIdx >= 0 ? LETTERS[rIdx] : '';
        r.points = evenly
          ? String(item.points / left.length)
          : lIdx === 0
            ? String(item.points)
            : '0';
        rows.push(r);
      });
    } else if (item.type === 'word_order') {
      const r = baseRow();
      r.question = item.prompt;
      const correctWords = key?.correctWordOrder || (item.wordTokens || []).map((t) => t.text);
      r.option_A = correctWords.join(' | ');
      if (key?.altWordOrders && key.altWordOrders.length > 0) {
        r.accepted_answers = (key.altWordOrders as Array<string | string[]>)
          .map((a) => (Array.isArray(a) ? a.join(' ') : String(a)))
          .join('||');
      }
      rows.push(r);
    } else if (item.type === 'sorting') {
      const groups = item.sortingGroups || [];
      const sItems = item.sortingItems || [];
      const map = key?.correctSortMap || {};
      const grpId = `sort_${idx + 1}`;
      const evenly = sItems.length > 0 && item.points % sItems.length === 0;
      sItems.forEach((si, sIdx) => {
        const r = baseRow();
        r.group_id = grpId;
        r.text_title = r.text_title || item.prompt;
        r.question = si.text;
        groups.slice(0, 4).forEach((g, gi) => {
          r[`option_${LETTERS[gi]}` as ExamCsvColumn] = g.label;
        });
        const gIdx = groups.findIndex((g) => g.groupId === map[si.tokenId]);
        r.correct = gIdx >= 0 ? LETTERS[gIdx] : '';
        r.points = evenly
          ? String(item.points / sItems.length)
          : sIdx === 0
            ? String(item.points)
            : '0';
        rows.push(r);
      });
    } else if (item.type === 'find_mistake') {
      const r = baseRow();
      r.question = item.prompt;
      const segs = item.sentenceSegments || [];
      const cors = item.correctionOptions || [];
      r.option_F = segs.map((s) => s.text).join(' | ');
      const segIdx = segs.findIndex((s) => s.segmentId === key?.correctMistakeSegmentId);
      r.accepted_answers = segIdx >= 0 ? String(segIdx + 1) : '';
      cors.slice(0, 4).forEach((c, ci) => {
        r[`option_${LETTERS[ci]}` as ExamCsvColumn] = c.text;
      });
      const corIdx = cors.findIndex((c) => c.id === key?.correctCorrectionOptionId);
      r.correct = corIdx >= 0 ? LETTERS[corIdx] : '';
      rows.push(r);
    } else if (item.type === 'stress_tap') {
      const r = baseRow();
      r.question = item.prompt;
      const units = item.stressUnits || [];
      r.option_A = units.map((u) => u.text).join(' | ');
      const uIdx = units.findIndex((u) => u.unitId === key?.correctStressUnitId);
      r.correct = uIdx >= 0 ? String(uIdx + 1) : '';
      rows.push(r);
    } else if (item.type === 'fill_blank') {
      const r = baseRow();
      r.question = item.prompt;
      r.accepted_answers = (key?.acceptedAnswers || []).join('||');
      rows.push(r);
    } else if (item.type === 'essay') {
      const r = baseRow();
      r.question = item.prompt;
      r.min_words = String(item.minWords || 120);
      r.max_words = String(item.maxWords || 220);
      draft.essayTopics.slice(0, 4).forEach((topic, ti) => {
        r[`option_${LETTERS[ti]}` as ExamCsvColumn] = topic.prompt;
      });
      rows.push(r);
    }
  });

  // Add UTF-8 BOM so Excel opens Myanmar/Burmese text cleanly
  const csvBody = Papa.unparse({
    fields: [...EXAM_CSV_COLUMNS],
    data: rows.map((r) => EXAM_CSV_COLUMNS.map((c) => r[c] ?? '')),
  });
  return `\uFEFF${csvBody}`;
}

export function buildEmptyExamCsvTemplate(): string {
  const csvBody = Papa.unparse({
    fields: [...EXAM_CSV_COLUMNS],
    data: [],
  });
  return `\uFEFF${csvBody}`;
}

/**
 * 100% original example CSV containing one valid example of every single one of the 9 question types.
 */
export function buildExampleExamCsv(): string {
  const makeRow = (partial: Partial<ExamCsvRow>): ExamCsvRow => ({
    ...emptyCsvRow(),
    exam_code: 'exam_b1_example',
    exam_title: 'B1 Example Exam (All 9 Types)',
    exam_type: 'unit_progress',
    level: 'B1',
    ...partial,
  });

  const rows: ExamCsvRow[] = [
    // 1. true_false_ng (Reading)
    makeRow({
      part_no: '1',
      part_code: 'R',
      item_no: '1',
      unit: 'Unit 1',
      lesson_code: '1A',
      type: 'true_false_ng',
      text_id: 'txt_night_market',
      text_title: 'The Riverside Night Market',
      passage_or_transcript:
        'Every Saturday evening, local cooks and craft makers set up wooden stalls along the river walk. Visitors can taste warm noodle soup, buy handmade bags, and listen to acoustic guitar players until ten o clock. Because cars are not allowed on the path after five, families feel safe walking there with young children.',
      question: 'Cars are allowed to drive along the river walk until ten o clock.',
      correct: 'FALSE',
      points: '1',
      explanation: 'The text states cars are not allowed on the path after five.',
      skill_point: 'Reading for detail',
      difficulty: 'easy',
    }),
    // 2. multiple_choice (Grammar)
    makeRow({
      part_no: '2',
      part_code: 'G',
      item_no: '2',
      unit: 'Unit 2',
      lesson_code: '2A',
      type: 'multiple_choice',
      question: 'By the time we reached the bus stop, the last bus ____.',
      option_A: 'leaves',
      option_B: 'had already left',
      option_C: 'is leaving',
      option_D: 'was leave',
      correct: 'B',
      points: '1',
      explanation: 'Use past perfect (had + past participle) for an earlier past action.',
      skill_point: 'Past perfect',
      difficulty: 'medium',
    }),
    // 3. find_mistake (Grammar)
    makeRow({
      part_no: '2',
      part_code: 'G',
      item_no: '3',
      unit: 'Unit 2',
      lesson_code: '2B',
      type: 'find_mistake',
      question: 'Tap the wrong part and choose the right correction.',
      option_F: 'My brother | has bought | a new bicycle | last weekend.',
      accepted_answers: '2',
      option_A: 'bought',
      option_B: 'is buying',
      option_C: 'buys',
      option_D: 'was buy',
      correct: 'A',
      points: '1',
      explanation: 'Use past simple ("bought") with a finished time expression ("last weekend").',
      skill_point: 'Past simple vs present perfect',
      difficulty: 'medium',
    }),
    // 4. fill_blank (Grammar)
    makeRow({
      part_no: '2',
      part_code: 'G',
      item_no: '4',
      unit: 'Unit 3',
      lesson_code: '3A',
      type: 'fill_blank',
      question: 'If it rains tomorrow, we ____ stay inside and play board games.',
      accepted_answers: "will||'ll",
      points: '1',
      explanation: 'First conditional uses "if + present simple, will + base verb".',
      skill_point: 'First conditional',
      difficulty: 'easy',
    }),
    // 5. matching (Vocabulary - 3 rows with same group_id)
    makeRow({
      part_no: '3',
      part_code: 'V',
      item_no: '5',
      unit: 'Unit 3',
      lesson_code: '3B',
      type: 'matching',
      group_id: 'm_verbs_1',
      text_title: 'Match each verb with its meaning.',
      question: 'postpone',
      option_A: 'move an event to a later date',
      option_B: 'check work again for mistakes',
      option_C: 'share ideas with a team',
      correct: 'A',
      points: '1',
      explanation: 'Postpone means to move something to a later time.',
      skill_point: 'Work verbs',
      difficulty: 'easy',
    }),
    makeRow({
      part_no: '3',
      part_code: 'V',
      item_no: '5',
      unit: 'Unit 3',
      lesson_code: '3B',
      type: 'matching',
      group_id: 'm_verbs_1',
      text_title: 'Match each verb with its meaning.',
      question: 'review',
      option_A: 'move an event to a later date',
      option_B: 'check work again for mistakes',
      option_C: 'share ideas with a team',
      correct: 'B',
      points: '1',
      explanation: 'Review means to look over work carefully again.',
      skill_point: 'Work verbs',
      difficulty: 'easy',
    }),
    makeRow({
      part_no: '3',
      part_code: 'V',
      item_no: '5',
      unit: 'Unit 3',
      lesson_code: '3B',
      type: 'matching',
      group_id: 'm_verbs_1',
      text_title: 'Match each verb with its meaning.',
      question: 'discuss',
      option_A: 'move an event to a later date',
      option_B: 'check work again for mistakes',
      option_C: 'share ideas with a team',
      correct: 'C',
      points: '1',
      explanation: 'Discuss means to talk through ideas together.',
      skill_point: 'Work verbs',
      difficulty: 'easy',
    }),
    // 6. sorting (Vocabulary - 2 rows with same group_id)
    makeRow({
      part_no: '3',
      part_code: 'V',
      item_no: '6',
      unit: 'Unit 4',
      lesson_code: '4A',
      type: 'sorting',
      group_id: 'sort_prep_1',
      text_title: 'Put each phrase in the right group.',
      question: 'a decision',
      option_A: 'MAKE',
      option_B: 'DO',
      correct: 'A',
      points: '1',
      explanation: 'We say "make a decision".',
      skill_point: 'Collocations',
      difficulty: 'easy',
    }),
    makeRow({
      part_no: '3',
      part_code: 'V',
      item_no: '6',
      unit: 'Unit 4',
      lesson_code: '4A',
      type: 'sorting',
      group_id: 'sort_prep_1',
      text_title: 'Put each phrase in the right group.',
      question: 'the dishes',
      option_A: 'MAKE',
      option_B: 'DO',
      correct: 'B',
      points: '1',
      explanation: 'We say "do the dishes".',
      skill_point: 'Collocations',
      difficulty: 'easy',
    }),
    // 7. word_order (Word order)
    makeRow({
      part_no: '4',
      part_code: 'W',
      item_no: '7',
      unit: 'Unit 4',
      lesson_code: '4B',
      type: 'word_order',
      question: 'Put the words in the correct order.',
      option_A: 'She | always | arrives | early | on Mondays',
      accepted_answers: 'On Mondays she always arrives early',
      points: '1',
      explanation: 'Frequency adverbs come before the main verb.',
      skill_point: 'Adverb position',
      difficulty: 'medium',
    }),
    // 8. stress_tap (Pronunciation)
    makeRow({
      part_no: '5',
      part_code: 'P',
      item_no: '8',
      unit: 'Unit 5',
      lesson_code: '5A',
      type: 'stress_tap',
      question: 'Tap the stressed syllable in "important".',
      option_A: 'im | POR | tant',
      correct: '2',
      points: '1',
      explanation: 'The main stress in "important" is on the second syllable.',
      skill_point: 'Word stress',
      difficulty: 'easy',
    }),
    // 9. Listening multiple_choice
    makeRow({
      part_no: '7',
      part_code: 'L',
      item_no: '9',
      unit: 'Unit 6',
      lesson_code: '6A',
      type: 'multiple_choice',
      text_id: 'aud_station_1',
      text_title: 'Train Station Announcement',
      media_url: 'https://example.com/audio/station-announcement.mp3',
      passage_or_transcript:
        'Attention passengers. The nine fifteen express train to Mandalay will now depart from Platform four instead of Platform two.',
      question: 'Which platform does the express train leave from now?',
      option_A: 'Platform 2',
      option_B: 'Platform 3',
      option_C: 'Platform 4',
      option_D: 'Platform 5',
      correct: 'C',
      points: '1',
      explanation: 'The speaker announces the train will depart from Platform four.',
      skill_point: 'Listening for numbers',
      difficulty: 'easy',
    }),
    // 10. essay (Essay)
    makeRow({
      part_no: '8',
      part_code: 'Essay',
      item_no: '10',
      unit: 'Unit 6',
      lesson_code: '6D',
      type: 'essay',
      question: 'Write about a helpful habit that improved your daily routine. Give clear examples.',
      option_A: 'Write about a helpful habit that improved your daily routine. Give clear examples.',
      option_B: 'Do you prefer studying in the morning or at night? Explain your reasons.',
      points: '10',
      min_words: '120',
      max_words: '200',
      explanation: 'Marked out of 10: Task 3, Organisation 2, Grammar 3, Vocabulary 2.',
      skill_point: 'Paragraph & essay writing',
      difficulty: 'hard',
    }),
  ];

  const csvBody = Papa.unparse({
    fields: [...EXAM_CSV_COLUMNS],
    data: rows.map((r) => EXAM_CSV_COLUMNS.map((c) => r[c] ?? '')),
  });
  return `\uFEFF${csvBody}`;
}

export function triggerCsvDownload(filename: string, csvContent: string): void {
  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

// ============================================================================
// 7. QUESTION BANK -> EXAM QUESTION COPY CONVERTER
// ============================================================================

export function convertBankItemToExamQuestion(params: {
  bankItem: QuestionBankItem;
  partNumber: number;
  partCode: ExamPartCode;
  orderIndex: number;
}): { item: ExamStudentItem; keyEntry: ExamQuestionKeyEntry } | null {
  const { bankItem, partNumber, partCode, orderIndex } = params;
  const qId = makeOpaqueToken(`bk_${partNumber}`);
  const unitTag = bankItem.unitNumber ? `Unit ${bankItem.unitNumber}` : undefined;
  const lessonCode = bankItem.lessonCode || undefined;
  const difficulty = normalizeDifficulty(String(bankItem.difficulty || 'medium'));
  const points = Math.max(1, Math.round(Number(bankItem.points) || 1));
  const rawType = bankItem.type;

  const baseKey: Partial<ExamQuestionKeyEntry> = {
    questionId: qId,
    partNumber,
    partCode,
    points,
    ...(unitTag ? { unitTag } : {}),
    ...(lessonCode ? { lessonCode } : {}),
    ...(bankItem.skill ? { grammarTopic: bankItem.skill } : {}),
    difficulty,
    explanation: bankItem.explanation || '',
    fromQuestionBank: true,
    bankQuestionId: bankItem.id,
  };

  if (rawType === 'mcq' || rawType === 'multiple_choice') {
    const opts = (bankItem.options || []).filter(Boolean).map((text) => ({
      id: makeOpaqueToken('opt'),
      text,
    }));
    if (opts.length < 2) return null;
    const cIdx = Math.max(
      0,
      LETTERS.indexOf((bankItem.correctLetter || 'A').toUpperCase() as (typeof LETTERS)[number])
    );
    const chosen = opts[Math.min(cIdx, opts.length - 1)];
    return {
      item: {
        id: qId,
        partNumber,
        partCode,
        orderIndex,
        type: 'multiple_choice',
        points,
        prompt: bankItem.prompt,
        ...(unitTag ? { unitTag } : {}),
        ...(lessonCode ? { lessonCode } : {}),
        ...(bankItem.skill ? { grammarTopic: bankItem.skill } : {}),
        options: opts,
      },
      keyEntry: {
        ...baseKey,
        type: 'multiple_choice',
        correctOptionId: chosen.id,
        correctDisplay: chosen.text,
      } as ExamQuestionKeyEntry,
    };
  }

  if (rawType === 'true_false' || rawType === 'true_false_ng') {
    const norm = String(bankItem.correctBoolean || 'TRUE').toUpperCase();
    const correctOptionId = norm.startsWith('F')
      ? 'tf_false'
      : norm.includes('NOT') || norm === 'NG'
        ? 'tf_ng'
        : 'tf_true';
    return {
      item: {
        id: qId,
        partNumber,
        partCode,
        orderIndex,
        type: 'true_false_ng',
        points,
        prompt: bankItem.prompt,
        ...(unitTag ? { unitTag } : {}),
        ...(lessonCode ? { lessonCode } : {}),
        options: [
          { id: 'tf_true', text: 'True' },
          { id: 'tf_false', text: 'False' },
          { id: 'tf_ng', text: 'Not given' },
        ],
      },
      keyEntry: {
        ...baseKey,
        type: 'true_false_ng',
        correctOptionId,
        correctDisplay:
          correctOptionId === 'tf_true'
            ? 'True'
            : correctOptionId === 'tf_false'
              ? 'False'
              : 'Not given',
      } as ExamQuestionKeyEntry,
    };
  }

  if (rawType === 'fill_blank' || rawType === 'gap' || rawType === 'word_formation' || rawType === 'short_answer') {
    const accepted = (bankItem.acceptedAnswers || []).map((a) => a.trim()).filter(Boolean);
    if (accepted.length === 0) return null;
    return {
      item: {
        id: qId,
        partNumber,
        partCode,
        orderIndex,
        type: 'fill_blank',
        points,
        prompt: bankItem.prompt,
        placeholder: 'Type your answer...',
        ...(unitTag ? { unitTag } : {}),
        ...(lessonCode ? { lessonCode } : {}),
      },
      keyEntry: {
        ...baseKey,
        type: 'fill_blank',
        acceptedAnswers: accepted,
        correctDisplay: accepted.join(' / '),
      } as ExamQuestionKeyEntry,
    };
  }

  if (rawType === 'ordering') {
    const words = (bankItem.correctOrder || bankItem.orderItems || []).filter(Boolean);
    if (words.length < 2) return null;
    const tokens = words.map((text) => ({ tokenId: makeOpaqueToken('wt'), text }));
    return {
      item: {
        id: qId,
        partNumber,
        partCode,
        orderIndex,
        type: 'word_order',
        points,
        prompt: bankItem.prompt || 'Put the words in the right order.',
        ...(unitTag ? { unitTag } : {}),
        ...(lessonCode ? { lessonCode } : {}),
        wordTokens: shuffleDeterministic(tokens, qId),
      },
      keyEntry: {
        ...baseKey,
        type: 'word_order',
        correctWordOrder: words,
        correctDisplay: words.join(' '),
      } as ExamQuestionKeyEntry,
    };
  }

  if (rawType === 'matching') {
    const pairs = (bankItem.matchingPairs || bankItem.pairs || []).filter((p) => p.left && p.right);
    if (pairs.length < 2) return null;
    const left = pairs.map((p) => ({ leftId: makeOpaqueToken('ml'), leftText: p.left }));
    const right = pairs.map((p) => ({ rightId: makeOpaqueToken('mr'), rightText: p.right }));
    const correctMatchMap: Record<string, string> = {};
    left.forEach((l, i) => {
      correctMatchMap[l.leftId] = right[i].rightId;
    });
    return {
      item: {
        id: qId,
        partNumber,
        partCode,
        orderIndex,
        type: 'matching',
        points,
        prompt: bankItem.prompt || 'Match each item with its partner.',
        ...(unitTag ? { unitTag } : {}),
        ...(lessonCode ? { lessonCode } : {}),
        matchingLeft: left,
        matchingRight: shuffleDeterministic(right, qId),
      },
      keyEntry: {
        ...baseKey,
        type: 'matching',
        correctMatchMap,
        correctDisplay: pairs.map((p) => `${p.left} = ${p.right}`).join('; '),
      } as ExamQuestionKeyEntry,
    };
  }

  if (rawType === 'categorise') {
    const cats = (bankItem.categories || []).filter(Boolean).slice(0, 4);
    const cItems = (bankItem.categoriseItems || []).filter((ci) => ci.item && ci.category);
    if (cats.length < 2 || cItems.length === 0) return null;
    const sortingGroups = cats.map((label) => ({ groupId: makeOpaqueToken('sg'), label }));
    const sortingItems = cItems.map((ci) => ({ tokenId: makeOpaqueToken('si'), text: ci.item }));
    const correctSortMap: Record<string, string> = {};
    cItems.forEach((ci, idx) => {
      const grp = sortingGroups.find((g) => g.label.toLowerCase() === ci.category.toLowerCase());
      if (grp) correctSortMap[sortingItems[idx].tokenId] = grp.groupId;
    });
    return {
      item: {
        id: qId,
        partNumber,
        partCode,
        orderIndex,
        type: 'sorting',
        points,
        prompt: bankItem.prompt || 'Sort each item into the correct group.',
        ...(unitTag ? { unitTag } : {}),
        ...(lessonCode ? { lessonCode } : {}),
        sortingGroups,
        sortingItems,
      },
      keyEntry: {
        ...baseKey,
        type: 'sorting',
        correctSortMap,
        correctDisplay: cItems.map((ci) => `${ci.item} -> ${ci.category}`).join('; '),
      } as ExamQuestionKeyEntry,
    };
  }

  if (rawType === 'writing') {
    return {
      item: {
        id: qId,
        partNumber,
        partCode,
        orderIndex,
        type: 'essay',
        points: Math.max(1, points),
        prompt: bankItem.prompt,
        minWords: bankItem.minWords || 120,
        maxWords: bankItem.maxWords || 220,
        ...(unitTag ? { unitTag } : {}),
        ...(lessonCode ? { lessonCode } : {}),
      },
      keyEntry: {
        ...baseKey,
        type: 'essay',
        correctDisplay: 'Teacher-marked essay',
      } as ExamQuestionKeyEntry,
    };
  }

  return null;
}

export function extractGoogleDriveAudioId(rawUrl: string): string | null {
  const trimmed = (rawUrl || '').trim();
  if (!trimmed) return null;
  const isGoogleDrive =
    /(?:^|\/\/)(?:drive\.google\.com|docs\.google\.com|drive\.usercontent\.google\.com)\//i.test(
      trimmed
    );
  if (!isGoogleDrive) return null;

  const fileMatch = trimmed.match(/\/file\/d\/([a-zA-Z0-9_-]{10,120})/i);
  if (fileMatch?.[1]) return fileMatch[1];

  const queryMatch = trimmed.match(/[?&]id=([a-zA-Z0-9_-]{10,120})/i);
  if (queryMatch?.[1]) return queryMatch[1];

  return null;
}

export function normalizeAudioPlayUrl(rawUrl: string): string {
  const trimmed = (rawUrl || '').trim();
  if (!trimmed) return '';
  // Route Google Drive share links through our same-origin audio proxy so Chrome/Safari/iOS play them reliably
  const driveId = extractGoogleDriveAudioId(trimmed);
  if (driveId) {
    return `/api/exam/drive-audio?id=${encodeURIComponent(driveId)}`;
  }
  return trimmed;
}

export function isPermissionDeniedError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err || '');
  const code = typeof err === 'object' && err !== null && 'code' in err ? String((err as { code?: unknown }).code) : '';
  return (
    code.includes('permission-denied') ||
    /missing or insufficient permissions|permission[_ -]?denied/i.test(msg)
  );
}
