import type { Timestamp } from 'firebase/firestore';

export type ExamType = 'unit_progress' | 'mid_term' | 'final';
export type ExamStatus = 'draft' | 'ready' | 'published' | 'archived';
export type ExamAssignmentStatus = 'draft' | 'open' | 'closed' | 'archived';
export type ExamAttemptStatus = 'in_progress' | 'submitted';
export type ExamMarkingStatus = 'to_mark' | 'draft' | 'returned';
export type ExamProctorLevel = 'standard' | 'strict' | 'live_supervised';
export type ExamCameraMode = 'off' | 'optional' | 'required';
export type ExamProctorFlagLevel = 'clear' | 'check' | 'serious_check';
export type ExamFinalDecision =
  | 'pending'
  | 'accepted'
  | 'speaking_check_passed'
  | 'retake_required'
  | 'invalidated';

export type ExamQuestionType =
  | 'multiple_choice'
  | 'true_false_ng'
  | 'matching'
  | 'word_order'
  | 'sorting'
  | 'find_mistake'
  | 'stress_tap'
  | 'fill_blank'
  | 'essay';

export type ExamPartCode = 'R' | 'G' | 'V' | 'W' | 'P' | 'EE' | 'L' | 'Essay';

export interface ExamBlueprintPart {
  partNumber: number;
  code: ExamPartCode;
  title: string;
  itemCount: number;
  points: number;
  instructions?: string;
  addedCount?: number; // Real added question count so Home cards show "12 of 91 questions added" without extra reads
}

export interface ExamDifficultyMix {
  easy: number;
  medium: number;
  hard: number;
}

export interface ExamOptionItem {
  id: string; // Random opaque ID (never reveals answer)
  text: string;
}

export interface ExamMatchingPairClient {
  leftId: string;
  leftText: string;
}

export interface ExamMatchingRightClient {
  rightId: string;
  rightText: string;
}

export interface ExamWordTokenClient {
  tokenId: string;
  text: string;
}

export interface ExamSortingGroupClient {
  groupId: string;
  label: string;
}

export interface ExamFindMistakeSegment {
  segmentId: string;
  text: string;
}

export interface ExamStressUnit {
  unitId: string;
  text: string;
}

export interface ExamReadingPassage {
  id: string;
  title: string;
  partNumber: number;
  body: string;
}

export interface ExamAudioAsset {
  id: string; // Opaque ID (never reveals answer)
  partNumber: number;
  title: string;
  sourceType: 'mp3_url' | 'youtube' | 'youtube_unlisted' | 'tts_sample';
  url?: string;
  youtubeVideoId?: string;
  startSeconds?: number;
  endSeconds?: number;
  sampleSpokenText?: string; // Only for built-in SAMPLE demo audio synthesis
  maxPlays: number; // Default 2
}

export interface ExamEssayTopic {
  index: number;
  title: string;
  prompt: string;
  minWords: number;
  maxWords: number;
}

/**
 * Student-safe exam item stored inside examContent chunks.
 * NEVER contains answer keys, correctOptionId, explanations, difficulty, or audio transcripts.
 */
export interface ExamStudentItem {
  id: string;
  partNumber: number;
  partCode: ExamPartCode;
  orderIndex: number;
  type: ExamQuestionType;
  points: number;
  prompt: string;
  unitTag?: string;
  lessonCode?: string;
  grammarTopic?: string;
  passageId?: string;
  audioId?: string;
  // multiple_choice / true_false_ng
  options?: ExamOptionItem[];
  // matching
  matchingLeft?: ExamMatchingPairClient[];
  matchingRight?: ExamMatchingRightClient[];
  // word_order (shuffled token pool)
  wordTokens?: ExamWordTokenClient[];
  // sorting
  sortingGroups?: ExamSortingGroupClient[];
  sortingItems?: ExamWordTokenClient[];
  // find_mistake (tap wrong segment + choose correction)
  sentenceSegments?: ExamFindMistakeSegment[];
  correctionOptions?: ExamOptionItem[];
  // stress_tap
  stressUnits?: ExamStressUnit[];
  // fill_blank
  placeholder?: string;
  // essay
  minWords?: number;
  maxWords?: number;
}

/**
 * Authoritative answer key entry stored ONLY in staff-only examKeys/{examId}.
 */
export interface ExamQuestionKeyEntry {
  questionId: string;
  partNumber: number;
  partCode: ExamPartCode;
  type: ExamQuestionType;
  points: number;
  unitTag?: string;
  lessonCode?: string;
  grammarTopic?: string;
  difficulty?: 'easy' | 'medium' | 'hard';
  explanation?: string;
  fromQuestionBank?: boolean;
  bankQuestionId?: string;
  transcript?: string; // Teacher-only audio transcript (NEVER stored in examContent)
  answerTimeSeconds?: number; // Teacher-only timestamp inside listening clip (NEVER in examContent)
  evidenceNote?: string; // Short teacher-only evidence note <= 12 words (NEVER full transcript, NEVER in examContent)
  // For multiple_choice / true_false_ng: opaque option ID
  correctOptionId?: string;
  // For matching: map of leftId -> rightId
  correctMatchMap?: Record<string, string>;
  // For word_order: ordered token text array + optional alternative correct sentences (flat strings; Firestore forbids nested arrays)
  correctWordOrder?: string[];
  altWordOrders?: string[];
  // For sorting: map of itemId -> groupId
  correctSortMap?: Record<string, string>;
  // For find_mistake: BOTH must match for 1 point
  correctMistakeSegmentId?: string;
  correctCorrectionOptionId?: string;
  // For stress_tap: unitId
  correctStressUnitId?: string;
  // For fill_blank: accepted short answers
  acceptedAnswers?: string[];
  // Display text of correct answer for review when showAnswersAfterReturn === true
  correctDisplay?: string;
}

export interface ExamDoc {
  id: string; // <= 60 chars
  title: string;
  examType: ExamType;
  levelId: string;
  teacherIds: string[];
  blueprint: ExamBlueprintPart[];
  totalPoints: number;
  durationMinutes: number;
  passMarkPct: number;
  difficultyMix: ExamDifficultyMix;
  itemCount: number;
  partCount: number;
  status: ExamStatus;
  isSample: boolean;
  lockedAfterAttempt: boolean;
  description?: string;
  instructions?: string;
  essayTopics?: ExamEssayTopic[];
  unitTags?: string[];
  copiedFromExamId?: string;
  createdBy: string;
  createdAt: Timestamp | null;
  updatedAt: Timestamp | null;
}

export interface ExamContentChunkDoc {
  id: string;
  examId: string;
  teacherIds: string[];
  chunkIndex: number;
  chunkCount: number;
  items: ExamStudentItem[];
  passages: ExamReadingPassage[];
  audioAssets: ExamAudioAsset[];
  essayTopics: ExamEssayTopic[];
  partMeta: ExamBlueprintPart[];
  instructions: string;
  updatedAt: Timestamp | null;
}

export interface ExamKeyDoc {
  id: string;
  examId: string;
  teacherIds: string[];
  answersByQuestionId: Record<string, ExamQuestionKeyEntry>;
  acceptedOverridesByQuestionId: Record<
    string,
    {
      acceptAll?: boolean;
      extraAcceptedStrings?: string[];
      reason?: string;
      updatedBy?: string;
    }
  >;
  updatedAt: Timestamp | null;
}

export interface ExamAssignmentDoc {
  id: string;
  examId: string;
  levelId: string;
  title: string;
  examType: ExamType;
  teacherIds: string[];
  studentIds: string[];
  opensAt: Timestamp;
  closesAt: Timestamp;
  durationMinutes: number;
  attemptsAllowed: number;
  extraMinutesByStudent: Record<string, number>;
  extraAttemptsByStudent: Record<string, number>;
  cameraExceptionsByStudent: Record<string, boolean>; // ONLY true values (no private reasons)
  contentChunkIds: string[];
  proctorLevel: ExamProctorLevel;
  cameraMode: ExamCameraMode;
  maxPhotosPerAttempt: number;
  passMarkPct: number;
  totalPoints: number;
  partCount: number;
  itemCount: number;
  showAnswersAfterReturn: boolean;
  status: ExamAssignmentStatus;
  classId?: string;
  className?: string;
  createdBy: string;
  createdAt: Timestamp | null;
  updatedAt: Timestamp | null;
}

export type ExamStudentAnswerValue =
  | string // multiple_choice, true_false_ng, stress_tap, fill_blank, essay
  | string[] // word_order (ordered tokenIds)
  | Record<string, string> // matching (leftId->rightId) or sorting (itemId->groupId)
  | { segmentId: string; correctionId: string }; // find_mistake

export interface ExamProctorEvent {
  id: string; // unique ID for arrayUnion deduplication
  type:
    | 'screen_exit'
    | 'screen_return'
    | 'fullscreen_exit'
    | 'copy_blocked'
    | 'paste_blocked'
    | 'context_blocked'
    | 'lock_triggered'
    | 'lock_auto_unlocked'
    | 'device_switch'
    | 'camera_off'
    | 'camera_dark'
    | 'face_away'
    | 'multi_face'
    | 'fast_answer_burst'
    | 'offline_detected'
    | 'online_restored';
  atMs: number;
  detail?: string;
  awaySeconds?: number;
}

export interface ExamEssayWritingSnapshot {
  id: string; // unique ID for arrayUnion deduplication
  minuteIndex: number;
  atMs: number;
  wordCount: number;
  pasteAttempts: number;
}

export interface ExamAttemptDoc {
  id: string; // exact: `${examId}_${studentId}_${attemptNo}`
  examId: string;
  assignmentId: string;
  levelId: string;
  studentId: string;
  studentName: string;
  teacherIds: string[];
  attemptNo: number;
  status: ExamAttemptStatus;
  startedAt: Timestamp | null;
  allowedMinutes: number;
  submittedAt: Timestamp | null;
  submittedOfflineLate: boolean;
  receiptCode: string;
  assignedEssayTopicIndex: number;
  optionOrderSeed: string;
  activeDeviceId: string;
  answers: Record<string, ExamStudentAnswerValue>;
  flaggedIds: string[];
  listeningPlays: Record<string, number>;
  essayWritingLog: ExamEssayWritingSnapshot[];
  proctorLevel: ExamProctorLevel;
  cameraMode: ExamCameraMode;
  maxPhotosPerAttempt: number;
  proctorConsentAt: Timestamp | null;
  proctorEvents: ExamProctorEvent[];
  screenExitCount: number;
  totalAwaySeconds: number;
  deviceSwitchCount: number;
  photoCount: number;
  lockedByProctor: boolean;
  lockedAt: Timestamp | null;
  studentExplanation: string;
  teacherUnlockedAt: Timestamp | null;
  teacherEndedAt: Timestamp | null;
  teacherExtraMinutesAdded: number;
  updatedAt: Timestamp | null;
}

export interface ExamEssayRubricScores {
  taskAndContent: number | null; // 0..3
  organisation: number | null; // 0..2
  grammarAndAccuracy: number | null; // 0..3
  vocabularyAndTone: number | null; // 0..2
}

export interface ExamPartScoreSummary {
  partNumber: number;
  partCode: ExamPartCode;
  title: string;
  earned: number;
  max: number;
  pct: number;
}

export interface ExamUnitScoreSummary {
  unitTag: string;
  earned: number;
  max: number;
  pct: number;
}

export interface ExamWeakPointSummary {
  label: string;
  unitTag?: string;
  missedCount: number;
  totalCount: number;
}

export interface ExamQuestionOutcome {
  questionId: string;
  partNumber: number;
  partCode: ExamPartCode;
  type: ExamQuestionType;
  earned: number;
  max: number;
  correct: boolean;
  studentDisplay: string;
  // Omitted / stripped whenever showAnswersAfterReturn === false!
  correctDisplay?: string;
  explanation?: string;
}

export interface ExamResultDoc {
  id: string; // exact: attemptId
  attemptId: string;
  examId: string;
  assignmentId: string;
  levelId: string;
  studentId: string;
  studentName: string;
  teacherIds: string[];
  examTitle: string;
  examType: ExamType;
  attemptNo: number;
  autoScore: number;
  autoMaxScore: number;
  essayScore: number;
  essayMaxScore: number;
  essayRubric: ExamEssayRubricScores;
  essayFeedback: string;
  totalScore: number;
  maxScore: number;
  scorePct: number;
  passed: boolean;
  passMarkPct: number;
  partScores: ExamPartScoreSummary[];
  unitScores: ExamUnitScoreSummary[];
  weakPoints: ExamWeakPointSummary[];
  questionOutcomes: ExamQuestionOutcome[];
  fillBlankOverrides: Record<string, { accepted: boolean; note?: string }>;
  finalDecision: ExamFinalDecision;
  finalDecisionReason: string;
  markingStatus: ExamMarkingStatus;
  returnedToStudent: boolean;
  returnedAt: Timestamp | null;
  markedBy: string;
  markedByName: string;
  showAnswersAfterReturn: boolean;
  submittedOfflineLate: boolean;
  createdAt: Timestamp | null;
  updatedAt: Timestamp | null;
}

export interface ExamSimilarityMatch {
  otherAttemptId: string;
  otherStudentName: string;
  similarityPct: number;
  sharedPhrases: string[];
}

export interface ExamProctorReportDoc {
  id: string; // exact: attemptId
  attemptId: string;
  examId: string;
  assignmentId: string;
  studentId: string;
  teacherIds: string[];
  flagLevel: ExamProctorFlagLevel;
  reasons: string[];
  speakingCheckQuestions: string[];
  speakingCheckNotes: string;
  privateTeacherNotes: string;
  similarityMatches: ExamSimilarityMatch[];
  decision: ExamFinalDecision;
  decisionReason: string;
  decidedBy: string;
  decidedAt: Timestamp | null;
  createdAt: Timestamp | null;
  updatedAt: Timestamp | null;
}

export interface ExamProctorPhotoDoc {
  id: string; // exact: `${attemptId}_${photoIndex}`
  attemptId: string;
  examId: string;
  studentId: string;
  teacherIds: string[];
  photoIndex: number; // 0..11
  reason:
    | 'start'
    | 'periodic'
    | 'screen_exit'
    | 'face_away'
    | 'multi_face'
    | 'dark_camera'
    | 'manual_check';
  imageDataUrl: string; // <= 24000 chars (~15KB JPEG)
  capturedAt: Timestamp | null;
}
