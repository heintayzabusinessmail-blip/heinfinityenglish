import { describe, expect, it } from 'vitest';
import {
  buildYouTubeUrlWithBounds,
  clampEvidenceNote,
  excuseAudioKey,
  parseYouTubeUrl,
  resolveYouTubeAssetMeta,
} from './youtubeListening';
import {
  assertExamContentHasNoSecrets,
  checkExamDraft,
  exportExamDraftToCsv,
  normalizeAudioPlayUrl,
  packExamDraftForFirestore,
  parseExamCsvString,
  type ExamStudioDraft,
} from './examStudio';
import { gradeExamAttempt } from './examGrading';
import type { ExamAttemptDoc, ExamKeyDoc } from '../types/exam';

describe('YouTube listening helpers', () => {
  it('parses youtube.com, youtu.be, Shorts, and rejects non-YouTube URLs', () => {
    expect(parseYouTubeUrl('https://www.youtube.com/watch?v=dQw4w9WgXcQ&start=60&end=180')).toEqual({
      videoId: 'dQw4w9WgXcQ',
      canonicalUrl: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
      startSeconds: 60,
      endSeconds: 180,
    });
    expect(parseYouTubeUrl('https://youtu.be/dQw4w9WgXcQ?t=1m30s')).toEqual({
      videoId: 'dQw4w9WgXcQ',
      canonicalUrl: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
      startSeconds: 90,
    });
    expect(parseYouTubeUrl('https://www.youtube.com/shorts/dQw4w9WgXcQ')).toEqual({
      videoId: 'dQw4w9WgXcQ',
      canonicalUrl: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
    });
    expect(parseYouTubeUrl('https://evil.example.com/watch?v=dQw4w9WgXcQ')).toBeNull();
    expect(parseYouTubeUrl('https://www.youtube.com/watch?v=short')).toBeNull();
  });

  it('routes Google Drive audio links through same-origin proxy and leaves direct MP3 URLs intact', () => {
    expect(
      normalizeAudioPlayUrl('https://drive.google.com/file/d/1AbCdEfGhIjKlMnOpQrStUvWxYz/view?usp=sharing')
    ).toBe('/api/exam/drive-audio?id=1AbCdEfGhIjKlMnOpQrStUvWxYz');
    expect(
      normalizeAudioPlayUrl('https://drive.google.com/open?id=1AbCdEfGhIjKlMnOpQrStUvWxYz')
    ).toBe('/api/exam/drive-audio?id=1AbCdEfGhIjKlMnOpQrStUvWxYz');
    expect(
      normalizeAudioPlayUrl('https://docs.google.com/uc?export=download&id=1AbCdEfGhIjKlMnOpQrStUvWxYz')
    ).toBe('/api/exam/drive-audio?id=1AbCdEfGhIjKlMnOpQrStUvWxYz');
    expect(normalizeAudioPlayUrl('https://cdn.example.com/listening/track1.mp3')).toBe(
      'https://cdn.example.com/listening/track1.mp3'
    );
  });

  it('clamps evidence notes to 12 words max', () => {
    const note = 'one two three four five six seven eight nine ten eleven twelve thirteen fourteen';
    const clamped = clampEvidenceNote(note, 12);
    expect(clamped.replace('…', '').trim().split(/\s+/).length).toBe(12);
  });

  it('keeps examContent free of answers/evidence and skips transcript requirement for YouTube', () => {
    const draft: ExamStudioDraft = {
      id: 'ex_yt_test',
      title: 'B1 Listening Check',
      examType: 'unit_progress',
      levelId: 'B1',
      teacherIds: ['t1'],
      blueprint: [
        { partNumber: 1, code: 'L', title: 'Listening', itemCount: 1, points: 1 },
      ],
      durationMinutes: 20,
      passMarkPct: 60,
      status: 'draft',
      isSample: false,
      lockedAfterAttempt: false,
      description: '',
      instructions: '',
      unitTags: ['Unit 1'],
      serverUpdatedAtMs: 0,
      items: [
        {
          id: 'q1',
          partNumber: 1,
          partCode: 'L',
          orderIndex: 0,
          type: 'multiple_choice',
          points: 1,
          prompt: 'Where does the speaker go on Friday?',
          audioId: 'aud1',
          options: [
            { id: 'o1', text: 'The train station' },
            { id: 'o2', text: 'The city library' },
            { id: 'o3', text: 'The beach' },
            { id: 'o4', text: 'The cinema' },
          ],
        },
      ],
      answersByQuestionId: {
        q1: {
          questionId: 'q1',
          partNumber: 1,
          partCode: 'L',
          type: 'multiple_choice',
          points: 1,
          correctOptionId: 'o2',
          explanation: 'She mentions going to return books.',
          difficulty: 'medium',
          answerTimeSeconds: 72,
          evidenceNote: 'speaker says going to library Friday morning',
        },
      },
      acceptedOverridesByQuestionId: {},
      passages: [],
      audioAssets: [
        {
          id: 'aud1',
          partNumber: 1,
          title: 'Weekend plans',
          sourceType: 'youtube',
          youtubeVideoId: 'dQw4w9WgXcQ',
          startSeconds: 60,
          endSeconds: 180,
          url: buildYouTubeUrlWithBounds('dQw4w9WgXcQ', 60, 180),
          maxPlays: 2,
        },
      ],
      audioTranscripts: {},
      essayTopics: [],
      createdBy: 't1',
    };

    const packed = packExamDraftForFirestore(draft);
    expect(() => assertExamContentHasNoSecrets(packed.chunks)).not.toThrow();
    const contentAudio = packed.chunks[0].audioAssets[0];
    expect(contentAudio.sourceType).toBe('youtube');
    expect(contentAudio.youtubeVideoId).toBe('dQw4w9WgXcQ');
    expect(contentAudio.startSeconds).toBe(60);
    expect(contentAudio.endSeconds).toBe(180);
    expect(packed.chunks[0].items[0]).not.toHaveProperty('answerTimeSeconds');
    expect(packed.chunks[0].items[0]).not.toHaveProperty('evidenceNote');
    expect(packed.chunks[0].items[0]).not.toHaveProperty('explanation');
    expect(packed.key.answersByQuestionId.q1.answerTimeSeconds).toBe(72);
    expect(packed.key.answersByQuestionId.q1.evidenceNote).toBe('speaker says going to library Friday morning');

    const report = checkExamDraft(draft);
    expect(report.red).toHaveLength(0);

    // CSV round-trip preserves YouTube start and end in media_url
    const csv = exportExamDraftToCsv(draft);
    expect(csv).toContain('start=60');
    expect(csv).toContain('end=180');
    const parsed = parseExamCsvString(csv);
    expect(parsed.audioAssets).toHaveLength(1);
    const meta = resolveYouTubeAssetMeta(parsed.audioAssets[0]);
    expect(meta?.videoId).toBe('dQw4w9WgXcQ');
    expect(meta?.startSeconds).toBe(60);
    expect(meta?.endSeconds).toBe(180);
  });

  it('excuses a failed listening clip per student and grades from remaining points', () => {
    const keyDoc: ExamKeyDoc = {
      id: 'ex1',
      examId: 'ex1',
      teacherIds: ['t1'],
      answersByQuestionId: {
        q_yt: {
          questionId: 'q_yt',
          partNumber: 1,
          partCode: 'L',
          type: 'multiple_choice',
          points: 2,
          correctOptionId: 'a',
        },
        q_gr: {
          questionId: 'q_gr',
          partNumber: 2,
          partCode: 'G',
          type: 'multiple_choice',
          points: 2,
          correctOptionId: 'b',
        },
      },
      acceptedOverridesByQuestionId: {},
      updatedAt: null,
    };
    const attempt: ExamAttemptDoc = {
      id: 'att1',
      examId: 'ex1',
      assignmentId: 'as1',
      levelId: 'B1',
      studentId: 's1',
      studentName: 'Test Student',
      teacherIds: ['t1'],
      attemptNo: 1,
      status: 'submitted',
      startedAt: null,
      allowedMinutes: 30,
      submittedAt: null,
      submittedOfflineLate: false,
      receiptCode: 'RC1',
      assignedEssayTopicIndex: 0,
      optionOrderSeed: 'seed',
      activeDeviceId: 'dev1',
      answers: { q_yt: 'x', q_gr: 'b' },
      flaggedIds: [],
      listeningPlays: {},
      essayWritingLog: [],
      proctorLevel: 'standard',
      cameraMode: 'off',
      maxPhotosPerAttempt: 0,
      proctorConsentAt: null,
      proctorEvents: [],
      screenExitCount: 0,
      totalAwaySeconds: 0,
      deviceSwitchCount: 0,
      photoCount: 0,
      lockedByProctor: false,
      lockedAt: null,
      studentExplanation: '',
      teacherUnlockedAt: null,
      teacherEndedAt: null,
      teacherExtraMinutesAdded: 0,
      updatedAt: null,
    };

    const result = gradeExamAttempt({
      items: [
        {
          id: 'q_yt',
          partNumber: 1,
          partCode: 'L',
          orderIndex: 0,
          type: 'multiple_choice',
          points: 2,
          prompt: 'Listening Q',
          audioId: 'aud_yt',
          options: [
            { id: 'a', text: 'A' },
            { id: 'x', text: 'X' },
          ],
        },
        {
          id: 'q_gr',
          partNumber: 2,
          partCode: 'G',
          orderIndex: 1,
          type: 'multiple_choice',
          points: 2,
          prompt: 'Grammar Q',
          options: [
            { id: 'b', text: 'B' },
            { id: 'y', text: 'Y' },
          ],
        },
      ],
      blueprint: [
        { partNumber: 1, code: 'L', title: 'Listening', itemCount: 1, points: 2 },
        { partNumber: 2, code: 'G', title: 'Grammar', itemCount: 1, points: 2 },
      ],
      keyDoc,
      attempt,
      essayRubric: { taskAndContent: null, organisation: null, grammarAndAccuracy: null, vocabularyAndTone: null },
      fillBlankOverrides: {
        [excuseAudioKey('aud_yt')]: { accepted: true, note: 'Video blocked' },
      },
      passMarkPct: 60,
      showAnswersAfterReturn: false,
    });

    expect(result.maxScore).toBe(2);
    expect(result.totalScore).toBe(2);
    expect(result.scorePct).toBe(100);
    expect(result.passed).toBe(true);
  });
});
