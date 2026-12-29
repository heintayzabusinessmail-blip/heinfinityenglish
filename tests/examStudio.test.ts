import { describe, expect, it } from 'vitest';
import type { ExamAttemptDoc, ExamStudentAnswerValue } from '../src/types/exam';
import type { QuestionBankItem } from '../src/types/hq';
import {
  AUDIO_TRANSCRIPT_KEY_PREFIX,
  EXAM_CSV_COLUMNS,
  MAX_ITEMS_PER_CHUNK,
  assertExamContentHasNoSecrets,
  buildEmptyExamCsvTemplate,
  buildExampleExamCsv,
  checkExamDraft,
  convertBankItemToExamQuestion,
  createDraftFromTemplate,
  exportExamDraftToCsv,
  getChangedChunkIndices,
  hydrateStudioDraft,
  mixCorrectAnswerLetters,
  normalizeAudioPlayUrl,
  packExamDraftForFirestore,
  parseExamCsvString,
} from '../src/utils/examStudio';
import { gradeExamAttempt } from '../src/utils/examGrading';

describe('Exam Studio engine (Milestone 2 Part 1)', () => {
  it('1. creates empty exams from all templates that pass firestore.rules limits', () => {
    const templateIds = ['quick_practice', 'unit_progress', 'mid_term_final', 'blank'] as const;
    for (const tid of templateIds) {
      const draft = createDraftFromTemplate({
        templateId: tid,
        title: `Test ${tid}`,
        levelId: 'B1',
        unitTags: ['Unit 1', 'Unit 2'],
        actorUid: 'teacher_1',
      });
      const packed = packExamDraftForFirestore(draft, 1);

      expect(packed.exam.itemCount).toBeGreaterThanOrEqual(1);
      expect(packed.exam.itemCount).toBeLessThanOrEqual(200);
      expect(packed.exam.totalPoints).toBeGreaterThanOrEqual(1);
      expect(packed.exam.totalPoints).toBeLessThanOrEqual(500);
      expect(packed.exam.partCount).toBeGreaterThanOrEqual(1);
      expect(packed.exam.partCount).toBeLessThanOrEqual(12);
      expect(packed.exam.durationMinutes).toBeGreaterThanOrEqual(5);
      expect(packed.exam.passMarkPct).toBe(60);
      expect(packed.actualItemCount).toBe(0);
      expect(packed.chunks).toHaveLength(1);
      expect(packed.chunks[0].items).toHaveLength(0);
      expect(() => assertExamContentHasNoSecrets(packed.chunks)).not.toThrow();
    }
  });

  it('2. parses example CSV covering all 9 question types, checks cleanly, and round-trips export -> re-import', () => {
    const emptyTpl = buildEmptyExamCsvTemplate();
    expect(emptyTpl.replace(/^\uFEFF/, '').trim().split(',')).toEqual([...EXAM_CSV_COLUMNS]);

    const exampleCsv = buildExampleExamCsv();
    const parsed = parseExamCsvString(exampleCsv);
    expect(parsed.redErrors).toHaveLength(0);
    expect(parsed.items.length).toBeGreaterThanOrEqual(9);

    const seenTypes = new Set(parsed.items.map((i) => i.type));
    expect(seenTypes.has('multiple_choice')).toBe(true);
    expect(seenTypes.has('true_false_ng')).toBe(true);
    expect(seenTypes.has('matching')).toBe(true);
    expect(seenTypes.has('word_order')).toBe(true);
    expect(seenTypes.has('sorting')).toBe(true);
    expect(seenTypes.has('find_mistake')).toBe(true);
    expect(seenTypes.has('stress_tap')).toBe(true);
    expect(seenTypes.has('fill_blank')).toBe(true);
    expect(seenTypes.has('essay')).toBe(true);

    // Build draft, pack, verify zero secrets in examContent & transcript ONLY in examKeys
    const draft = createDraftFromTemplate({
      templateId: 'blank',
      title: parsed.detectedTitle,
      levelId: parsed.detectedLevel,
      actorUid: 'teacher_1',
    });
    draft.blueprint = parsed.partSummaries.map((ps) => ({
      partNumber: ps.partNumber,
      code: ps.code,
      title: `Part ${ps.partNumber}`,
      itemCount: ps.itemCount,
      points: Math.round(ps.points),
    }));
    draft.items = parsed.items;
    draft.answersByQuestionId = parsed.answersByQuestionId;
    draft.passages = parsed.passages;
    draft.audioAssets = parsed.audioAssets;
    draft.audioTranscripts = parsed.audioTranscripts;
    draft.essayTopics = parsed.essayTopics;

    const packed = packExamDraftForFirestore(draft, 1);
    const contentJson = JSON.stringify(packed.chunks);
    expect(contentJson).not.toContain('correctOptionId');
    expect(contentJson).not.toContain('explanation');
    expect(contentJson).not.toContain('transcript');
    expect(contentJson).not.toContain('difficulty');

    // Audio transcript is saved inside staff-only examKeys
    const audioKeys = Object.keys(packed.key.acceptedOverridesByQuestionId).filter((k) =>
      k.startsWith(AUDIO_TRANSCRIPT_KEY_PREFIX)
    );
    expect(audioKeys.length).toBeGreaterThanOrEqual(1);

    // Export CSV -> Re-import cleanly with 0 Red errors
    const exported = exportExamDraftToCsv(draft);
    const reimported = parseExamCsvString(exported);
    expect(reimported.redErrors).toHaveLength(0);
    expect(reimported.items.length).toBe(draft.items.length);
  });

  it('3. blocks import completely when a CSV contains 5 intentional errors and lists every row', () => {
    const makeRow = (overrides: Partial<Record<(typeof EXAM_CSV_COLUMNS)[number], string>>) =>
      EXAM_CSV_COLUMNS.map((col) => overrides[col] ?? '').join(',');

    const header = EXAM_CSV_COLUMNS.join(',');
    const badRows = [
      // Row 2: missing question text
      makeRow({
        exam_code: 'EX1',
        exam_title: 'Bad Test',
        exam_type: 'unit_progress',
        level: 'B1',
        part_no: '1',
        part_code: 'G',
        item_no: '1',
        type: 'multiple_choice',
        question: '',
        option_A: 'Yes',
        option_B: 'No',
        correct: 'A',
        points: '1',
      }),
      // Row 3: invalid type
      makeRow({
        exam_code: 'EX1',
        exam_title: 'Bad Test',
        exam_type: 'unit_progress',
        level: 'B1',
        part_no: '1',
        part_code: 'G',
        item_no: '2',
        type: 'bogus_type',
        question: 'What is this?',
        option_A: 'Yes',
        option_B: 'No',
        correct: 'A',
        points: '1',
      }),
      // Row 4: fill_blank without ____
      makeRow({
        exam_code: 'EX1',
        exam_title: 'Bad Test',
        exam_type: 'unit_progress',
        level: 'B1',
        part_no: '1',
        part_code: 'G',
        item_no: '3',
        type: 'fill_blank',
        question: 'No blank here at all.',
        correct: 'went',
        accepted_answers: 'went',
        points: '1',
      }),
      // Row 5: multiple_choice with missing correct answer
      makeRow({
        exam_code: 'EX1',
        exam_title: 'Bad Test',
        exam_type: 'unit_progress',
        level: 'B1',
        part_no: '1',
        part_code: 'G',
        item_no: '4',
        type: 'multiple_choice',
        question: 'Pick one option.',
        option_A: 'Yes',
        option_B: 'No',
        correct: '',
        points: '1',
      }),
      // Row 6: listening missing media_url
      makeRow({
        exam_code: 'EX1',
        exam_title: 'Bad Test',
        exam_type: 'unit_progress',
        level: 'B1',
        part_no: '7',
        part_code: 'L',
        item_no: '5',
        type: 'multiple_choice',
        passage_or_transcript: 'Transcript text',
        question: 'What did she buy?',
        option_A: 'Tea',
        option_B: 'Coffee',
        correct: 'A',
        points: '1',
        media_url: '',
      }),
    ];
    const parsed = parseExamCsvString([header, ...badRows].join('\n'));
    expect(parsed.redErrors.length).toBeGreaterThanOrEqual(5);
    const errorRows = new Set(parsed.redErrors.map((e) => e.rowNumber));
    expect(errorRows.has(2)).toBe(true);
    expect(errorRows.has(3)).toBe(true);
    expect(errorRows.has(4)).toBe(true);
    expect(errorRows.has(5)).toBe(true);
    expect(errorRows.has(6)).toBe(true);
  });

  it('4. splits a 91-question Mid-Term exam into 2 chunks (<= 50 items each) and detects diff-only chunk edits', () => {
    const draft = createDraftFromTemplate({
      templateId: 'mid_term_final',
      title: 'B1 Full Mid-Term 91Q',
      levelId: 'B1',
      actorUid: 'teacher_1',
    });

    // Populate 91 questions across the 8 blueprint parts
    let seq = 1;
    for (const bp of draft.blueprint) {
      for (let i = 0; i < bp.itemCount; i += 1) {
        const qId = `q_${seq}`;
        if (bp.code === 'Essay') {
          draft.items.push({
            id: qId,
            partNumber: bp.partNumber,
            partCode: 'Essay',
            orderIndex: seq,
            type: 'essay',
            prompt: 'Write an essay about a useful habit.',
            points: 10,
            minWords: 120,
            maxWords: 220,
          });
          draft.answersByQuestionId[qId] = {
            questionId: qId,
            partNumber: bp.partNumber,
            partCode: 'Essay',
            type: 'essay',
            points: 10,
            difficulty: 'medium',
          };
        } else {
          draft.items.push({
            id: qId,
            partNumber: bp.partNumber,
            partCode: bp.code,
            orderIndex: seq,
            type: 'multiple_choice',
            prompt: `Sample question ${seq} for ${bp.title}?`,
            points: 1,
            options: [
              { id: `${qId}_a`, text: 'Alpha' },
              { id: `${qId}_b`, text: 'Beta' },
              { id: `${qId}_c`, text: 'Gamma' },
              { id: `${qId}_d`, text: 'Delta' },
            ],
          });
          draft.answersByQuestionId[qId] = {
            questionId: qId,
            partNumber: bp.partNumber,
            partCode: bp.code,
            type: 'multiple_choice',
            points: 1,
            correctOptionId: `${qId}_a`,
            difficulty: seq % 3 === 0 ? 'hard' : seq % 3 === 1 ? 'easy' : 'medium',
          };
        }
        seq += 1;
      }
    }

    const packed1 = packExamDraftForFirestore(draft, 1);
    expect(packed1.actualItemCount).toBe(91);
    expect(packed1.actualPoints).toBe(100);
    expect(packed1.chunks).toHaveLength(2);
    expect(packed1.chunks[0].items.length).toBeLessThanOrEqual(MAX_ITEMS_PER_CHUNK);
    expect(packed1.chunks[1].items.length).toBeLessThanOrEqual(MAX_ITEMS_PER_CHUNK);
    expect(packed1.chunks[0].items.length + packed1.chunks[1].items.length).toBe(91);

    // Edit ONLY question #80 (in chunk 1) -> diff should report ONLY chunk 1 changed!
    const edited = structuredClone(draft);
    edited.items[79].prompt = 'Edited question 80 prompt?';
    const packed2 = packExamDraftForFirestore(edited, 1);
    const changed = getChangedChunkIndices(packed1.chunks, packed2.chunks);
    expect(changed).toEqual([1]);

    // Hydrate round-trip preserves all 91 items & keys
    const hydrated = hydrateStudioDraft({
      exam: { ...packed2.exam, createdAt: null, updatedAt: null },
      chunks: packed2.chunks.map((c) => ({ ...c, updatedAt: null })),
      keyDoc: { ...packed2.key, updatedAt: null },
      serverUpdatedAtMs: 12345,
    });
    expect(hydrated.items).toHaveLength(91);
    expect(Object.keys(hydrated.answersByQuestionId)).toHaveLength(91);
  });

  it('5. Check My Exam catches broken audio / missing answers and Mix Correct Answers balances letters', () => {
    const draft = createDraftFromTemplate({
      templateId: 'quick_practice',
      title: 'Check Test',
      levelId: 'B1',
      actorUid: 'teacher_1',
    });

    // Add 8 MC questions all with answer A (index 0)
    for (let i = 0; i < 8; i += 1) {
      const qId = `mc_${i}`;
      draft.items.push({
        id: qId,
        partNumber: 2,
        partCode: 'G',
        orderIndex: i + 1,
        type: 'multiple_choice',
        prompt: `Question ${i + 1}`,
        points: 1,
        options: [
          { id: `${qId}_0`, text: 'Right' },
          { id: `${qId}_1`, text: 'Wrong 1' },
          { id: `${qId}_2`, text: 'Wrong 2' },
          { id: `${qId}_3`, text: 'Wrong 3' },
        ],
      });
      draft.answersByQuestionId[qId] = {
        questionId: qId,
        partNumber: 2,
        partCode: 'G',
        type: 'multiple_choice',
        points: 1,
        correctOptionId: `${qId}_0`,
        difficulty: 'medium',
      };
    }

    // Add a broken audio link
    draft.audioAssets.push({
      id: 'aud_broken',
      title: 'Broken Track',
      partNumber: 4,
      sourceType: 'mp3_url',
      url: 'https://example.com/missing.mp3',
      maxPlays: 2,
    });

    const reportBefore = checkExamDraft(draft, new Set(['aud_broken']));
    expect(reportBefore.canFinish).toBe(false);
    expect(reportBefore.red.some((r) => r.message.toLowerCase().includes('audio'))).toBe(true);
    expect(reportBefore.yellow.some((y) => y.id.startsWith('letter_bias_'))).toBe(true);

    // Mix correct answers redistributes A/B/C/D while preserving exact correct option text
    const mixed = mixCorrectAnswerLetters(draft);
    const reportAfter = checkExamDraft(mixed, new Set());
    expect(Object.keys(reportAfter.stats.letterDistribution).length).toBeGreaterThan(1);
    for (const item of mixed.items) {
      const corrId = mixed.answersByQuestionId[item.id].correctOptionId;
      const corrText = item.options?.find((o) => o.id === corrId)?.text;
      expect(corrText).toBe('Right');
    }
  });

  it('6. auto-grades all 8 auto-marked types including word_order alternatives & copies Question Bank without mutation', () => {
    const parsed = parseExamCsvString(buildExampleExamCsv());
    const draft = createDraftFromTemplate({
      templateId: 'blank',
      title: 'Auto Grade All Types',
      levelId: 'B1',
      actorUid: 'teacher_1',
    });
    draft.blueprint = parsed.partSummaries.map((ps) => ({
      partNumber: ps.partNumber,
      code: ps.code,
      title: `Part ${ps.partNumber}`,
      itemCount: ps.itemCount,
      points: Math.round(ps.points),
    }));
    draft.items = parsed.items;
    draft.answersByQuestionId = parsed.answersByQuestionId;
    const packed = packExamDraftForFirestore(draft, 1);

    // Construct perfect student answers from keyDoc
    const answers: Record<string, ExamStudentAnswerValue> = {};
    for (const item of packed.chunks[0].items) {
      const k = packed.key.answersByQuestionId[item.id];
      if (item.type === 'multiple_choice' || item.type === 'true_false_ng') {
        answers[item.id] = k.correctOptionId || '';
      } else if (item.type === 'matching') {
        answers[item.id] = k.correctMatchMap || {};
      } else if (item.type === 'word_order') {
        // Student answers with tokenIds whose text matches correctWordOrder
        const usedIds = new Set<string>();
        answers[item.id] = (k.correctWordOrder || []).map((word) => {
          const tok = (item.wordTokens || []).find(
            (t) => t.text === word && !usedIds.has(t.tokenId)
          );
          if (tok) {
            usedIds.add(tok.tokenId);
            return tok.tokenId;
          }
          return word;
        });
      } else if (item.type === 'sorting') {
        answers[item.id] = k.correctSortMap || {};
      } else if (item.type === 'find_mistake') {
        answers[item.id] = {
          segmentId: k.correctMistakeSegmentId || '',
          correctionId: k.correctCorrectionOptionId || '',
        };
      } else if (item.type === 'stress_tap') {
        answers[item.id] = k.correctStressUnitId || '';
      } else if (item.type === 'fill_blank') {
        answers[item.id] = k.acceptedAnswers?.[0] || '';
      } else if (item.type === 'essay') {
        answers[item.id] = 'This is a clear sample essay response written by the student.';
      }
    }

    const graded = gradeExamAttempt({
      items: packed.chunks[0].items,
      blueprint: packed.exam.blueprint,
      keyDoc: { ...packed.key, updatedAt: null },
      attempt: {
        id: 'att_1',
        answers,
      } as ExamAttemptDoc,
      essayRubric: {
        taskAndContent: 3,
        organisation: 2,
        grammarAndAccuracy: 3,
        vocabularyAndTone: 2,
      },
      fillBlankOverrides: {},
      passMarkPct: 60,
      showAnswersAfterReturn: true,
    });

    expect(graded.autoScore).toBe(graded.autoMaxScore);
    expect(graded.passed).toBe(true);

    // Question Bank copy isolation
    const bankItem: QuestionBankItem = {
      id: 'qb_101',
      type: 'multiple_choice',
      prompt: 'Original bank prompt?',
      options: ['A opt', 'B opt', 'C opt'],
      correctLetter: 'B',
      points: 1,
      levelId: 'B1',
      unitNumber: 1,
      skill: 'Grammar',
      status: 'Approved',
      authorName: 'Teacher Hein',
      createdAt: '2026-01-01',
      updatedAt: '2026-01-01',
    };
    const copied = convertBankItemToExamQuestion({
      bankItem,
      partNumber: 2,
      partCode: 'G',
      orderIndex: 1,
    });
    expect(copied).not.toBeNull();
    copied!.item.prompt = 'Edited in exam copy';
    expect(bankItem.prompt).toBe('Original bank prompt?');
    expect(copied!.keyEntry.fromQuestionBank).toBe(true);
    expect(copied!.keyEntry.bankQuestionId).toBe('qb_101');

    // Google Drive audio link normalizer
    expect(
      normalizeAudioPlayUrl('https://drive.google.com/file/d/abc123XYZ/view?usp=sharing')
    ).toBe('https://drive.google.com/uc?export=download&id=abc123XYZ');
  });
});
