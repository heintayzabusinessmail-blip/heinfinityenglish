import { describe, expect, it } from 'vitest';
import {
  EXAM_LIMITS,
  classifyCameraError,
  detectDevicePlatform,
  detectInAppBrowser,
  detectInAppBrowserName,
  estimateDataUrlBytes,
  getDefaultCameraModeForExam,
  isStudentUnder18,
  stopMediaStream,
} from './proctorEngine';
import { buildProctorSummaryFromAttempt } from './examGrading';
import type { ExamAttemptDoc } from '../types/exam';

function makeBaseAttempt(overrides: Partial<ExamAttemptDoc> = {}): ExamAttemptDoc {
  return {
    id: 'att_test_1',
    examId: 'exam_b1_u1',
    assignmentId: 'assign_1',
    levelId: 'B1',
    studentId: 'stu_1',
    studentName: 'Maung Maung',
    teacherIds: ['teacher_1'],
    attemptNo: 1,
    status: 'submitted',
    startedAt: null,
    allowedMinutes: 45,
    submittedAt: null,
    submittedOfflineLate: false,
    receiptCode: 'HE-123456',
    assignedEssayTopicIndex: 0,
    optionOrderSeed: 'seed1',
    activeDeviceId: 'dev_1',
    answers: {},
    flaggedIds: [],
    listeningPlays: {},
    essayWritingLog: [],
    proctorLevel: 'standard',
    cameraMode: 'required',
    maxPhotosPerAttempt: 6,
    proctorConsentAt: null,
    proctorEvents: [],
    screenExitCount: 0,
    totalAwaySeconds: 0,
    deviceSwitchCount: 0,
    photoCount: 3,
    lockedByProctor: false,
    lockedAt: null,
    studentExplanation: '',
    teacherUnlockedAt: null,
    teacherEndedAt: null,
    teacherExtraMinutesAdded: 0,
    updatedAt: null,
    ...overrides,
  };
}

describe('proctorEngine camera & safety helpers', () => {
  it('enforces strict photo size and width limits within Firestore rules', () => {
    expect(EXAM_LIMITS.MAX_PHOTO_WIDTH_PX).toBe(240);
    expect(EXAM_LIMITS.MAX_PHOTO_BYTES).toBeLessThanOrEqual(15 * 1024);
    expect(EXAM_LIMITS.MAX_PHOTO_DATAURL_CHARS).toBeLessThanOrEqual(24000);
    expect(EXAM_LIMITS.CAMERA_OFF_WAIT_MS).toBe(120_000);
  });

  it('estimates base64 data URL byte sizes accurately', () => {
    const base64OfHello = 'data:image/jpeg;base64,SGVsbG8='; // 5 bytes ("Hello")
    expect(estimateDataUrlBytes(base64OfHello)).toBe(5);
    expect(estimateDataUrlBytes('invalid')).toBe(0);
  });

  it('defaults camera to Required for Unit Progress, Mid-Term, and Final exams, and Optional for quick practice', () => {
    expect(
      getDefaultCameraModeForExam({ examType: 'unit_progress', title: 'B1 Unit 1 Progress Test' })
    ).toBe('required');
    expect(
      getDefaultCameraModeForExam({ examType: 'mid_term', title: 'B1 Mid-Term Exam' })
    ).toBe('required');
    expect(
      getDefaultCameraModeForExam({ examType: 'final', title: 'B1 Final Exam' })
    ).toBe('required');
    expect(
      getDefaultCameraModeForExam({ examType: 'unit_progress', title: 'Quick practice exam' })
    ).toBe('optional');
    expect(
      getDefaultCameraModeForExam({ examType: 'unit_progress', title: 'Sample Exam', isSample: true })
    ).toBe('optional');
  });

  it('detects under-18 student profiles correctly', () => {
    expect(isStudentUnder18({ ageGroup: 'Under 18' })).toBe(true);
    expect(isStudentUnder18({ ageGroup: 'Teen (13-17)' })).toBe(true);
    expect(isStudentUnder18({ isUnder18: true })).toBe(true);
    expect(isStudentUnder18({ age: 15 })).toBe(true);
    expect(isStudentUnder18({ ageGroup: 'Adult (18+)' })).toBe(false);
    expect(isStudentUnder18({ age: 21 })).toBe(false);
    expect(isStudentUnder18(null)).toBe(false);
  });

  it('detects Telegram, Facebook, and Messenger in-app browsers', () => {
    const tgUA = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) Telegram/10.0';
    const fbUA = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) FBAN/FBIOS;FBAV/440.0';
    const msgUA = 'Mozilla/5.0 (Linux; Android 14) Messenger/430.0';
    const safariUA =
      'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1';

    expect(detectInAppBrowserName(tgUA)).toBe('Telegram');
    expect(detectInAppBrowser(tgUA)).toBe(true);
    expect(detectInAppBrowserName(fbUA)).toBe('Facebook');
    expect(detectInAppBrowserName(msgUA)).toBe('Messenger');
    expect(detectInAppBrowserName(safariUA)).toBeNull();
    expect(detectInAppBrowser(safariUA)).toBe(false);
  });

  it('detects device platform for tailored camera permission instructions', () => {
    expect(
      detectDevicePlatform(
        'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) Safari/604.1'
      )
    ).toBe('ios_safari');
    expect(
      detectDevicePlatform(
        'Mozilla/5.0 (Linux; Android 14; Pixel 8) Chrome/120.0.0.0 Mobile Safari/537.36'
      )
    ).toBe('android_chrome');
    expect(
      detectDevicePlatform('Mozilla/5.0 (Macintosh; Intel Mac OS X 14_0) Chrome/120.0')
    ).toBe('mac');
    expect(
      detectDevicePlatform('Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/120.0')
    ).toBe('windows');
  });

  it('classifies getUserMedia errors into friendly non-technical categories', () => {
    const safariUA =
      'Mozilla/5.0 (Macintosh; Intel Mac OS X 14_0) AppleWebKit/537.36 Chrome/120.0';
    expect(classifyCameraError({ name: 'NotAllowedError' }, safariUA)).toBe('permission_denied');
    expect(classifyCameraError({ name: 'NotReadableError' }, safariUA)).toBe('in_use');
    expect(classifyCameraError({ name: 'NotFoundError' }, safariUA)).toBe('no_camera');
    expect(
      classifyCameraError(
        { name: 'NotAllowedError' },
        'Mozilla/5.0 (iPhone) Telegram/10.0'
      )
    ).toBe('in_app');
  });

  it('stops every camera track cleanly when closing or submitting an exam', () => {
    let stopped = 0;
    const fakeStream = {
      getTracks: () => [
        { stop: () => { stopped += 1; } },
        { stop: () => { stopped += 1; } },
      ],
    } as unknown as MediaStream;

    stopMediaStream(fakeStream, null);
    expect(stopped).toBe(2);
  });

  it('marks camera_off as "Camera off - check" with Check flag and never uses the word "cheated"', () => {
    const attempt = makeBaseAttempt({
      proctorEvents: [
        {
          id: 'pe_cam_off_1',
          type: 'camera_off',
          atMs: Date.now(),
          detail: 'Camera off - check (continued after 2 min wait)',
        },
      ],
    });
    const summary = buildProctorSummaryFromAttempt(attempt, []);
    expect(summary.flagLevel).toBe('check');
    expect(summary.reasons.some((r) => r.includes('Camera off - check'))).toBe(true);
    expect(summary.reasons.join(' ').toLowerCase()).not.toContain('cheated');
  });

  it('keeps clean attempts as Clear with neutral wording', () => {
    const summary = buildProctorSummaryFromAttempt(makeBaseAttempt(), []);
    expect(summary.flagLevel).toBe('clear');
    expect(summary.reasons.join(' ').toLowerCase()).not.toContain('cheated');
  });
});
