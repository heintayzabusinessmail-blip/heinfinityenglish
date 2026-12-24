import { getDownloadURL, ref as storageRef, uploadBytesResumable } from 'firebase/storage';
import { storage } from '../firebase/config';
import {
  AssessmentSection,
  BlockVisibilityWindow,
  ClassSession,
  ContentLessonDoc,
  ContentStatus,
  ContentVisibilityScope,
  LessonBlock,
  LessonBlockType,
  LessonTemplateDoc,
  Level,
  QuestionSkill,
  QuizKeyDocument,
  StudioAssessment,
  TestBlueprintDoc,
} from '../types/hq';
import { getMyanmarTodayIso, sanitizeId } from './myanmar';
import {
  getBlockedFirestoreFileMessage,
  isBlockedFirestoreMediaFile,
  MAX_INLINE_IMAGE_BYTES,
  MAX_VOICE_RECORDING_BYTES,
  uploadFileToFirestoreChunks,
} from './firestoreAssetStorage';

let firebaseStorageUnavailable = false;

export interface LessonBlockCatalogEntry {
  type: LessonBlockType;
  label: string;
  shortDesc: string;
  category: 'Core' | 'Media' | 'ELT' | 'Activities' | 'Staff';
}

export const LESSON_BLOCK_CATALOG: LessonBlockCatalogEntry[] = [
  { type: 'heading', label: 'Heading', shortDesc: 'Section or stage heading (e.g. Lead-in, Clarification)', category: 'Core' },
  { type: 'text', label: 'Text', shortDesc: 'Rich text with bold, brand colours, bullet lists & tables', category: 'Core' },
  { type: 'goals', label: 'Lesson goals', shortDesc: '"By the end you can…" learning objectives', category: 'Core' },
  { type: 'divider', label: 'Divider', shortDesc: 'Clean horizontal break between lesson stages', category: 'Core' },
  { type: 'image', label: 'Image', shortDesc: 'Image with caption and description', category: 'Media' },
  { type: 'video', label: 'Video', shortDesc: 'YouTube or Google Drive embedded video', category: 'Media' },
  { type: 'audio', label: 'Audio', shortDesc: 'Audio link with optional play limit', category: 'Media' },
  { type: 'slides', label: 'Google Slides', shortDesc: 'Embedded Google Slides presentation', category: 'Media' },
  { type: 'file', label: 'File / PDF', shortDesc: 'Downloadable worksheet or PDF link', category: 'Media' },
  { type: 'practice_website', label: 'Practice website', shortDesc: 'Opens in-app with automatic progress tracking', category: 'ELT' },
  { type: 'vocabulary', label: 'Vocabulary list', shortDesc: 'Words, part of speech, meanings, examples & flashcards', category: 'ELT' },
  { type: 'grammar', label: 'Grammar box', shortDesc: 'Form, meaning, examples and common mistakes', category: 'ELT' },
  { type: 'pronunciation', label: 'Pronunciation box', shortDesc: 'Word, stress pattern, IPA and audio link', category: 'ELT' },
  { type: 'quiz', label: 'Quiz', shortDesc: 'Attach any quiz from your Quiz Builder', category: 'Activities' },
  { type: 'assignment', label: 'Assignment', shortDesc: 'Writing, speaking, or file/link task with rubric', category: 'Activities' },
  { type: 'discussion', label: 'Discussion question', shortDesc: 'Students reply; teacher can grade replies', category: 'Activities' },
  { type: 'live_class', label: 'Live class link', shortDesc: 'Zoom / Google Meet link with Myanmar time', category: 'Activities' },
  { type: 'teacher_note', label: 'Teacher note', shortDesc: 'Private teaching tip (visible to teachers only)', category: 'Staff' },
];

export function makeBlockId(prefix = 'blk'): string {
  return sanitizeId(`${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`);
}

export function createBlankLessonBlock(
  type: LessonBlockType,
  order: number,
  overrides?: Partial<LessonBlock>
): LessonBlock {
  const base: LessonBlock = {
    id: makeBlockId('blk'),
    type,
    order,
    title: '',
  };

  switch (type) {
    case 'heading':
      return { ...base, title: 'New stage heading', headingLevel: 'h2', stageLabel: '', ...overrides };
    case 'text':
      return {
        ...base,
        title: 'Lesson notes',
        text: 'Write clear instructions here. Use **bold** for key phrases, `- ` for lists, or `| Col 1 | Col 2 |` for tables.',
        accentColor: 'ink',
        ...overrides,
      };
    case 'goals':
      return {
        ...base,
        title: 'By the end of this lesson, you can…',
        goals: [
          'Understand and use the target language naturally',
          'Apply the grammar or vocabulary in speaking and writing',
        ],
        ...overrides,
      };
    case 'image':
      return { ...base, title: 'Visual prompt', url: '', caption: '', ...overrides };
    case 'video':
      return { ...base, title: 'Lesson video', url: '', caption: 'Watch once for the main idea, then discuss.', ...overrides };
    case 'audio':
      return { ...base, title: 'Listening track', url: '', maxPlays: 2, transcript: '', ...overrides };
    case 'slides':
      return { ...base, title: 'Class slides', url: '', caption: 'Review the slides before or after live class.', ...overrides };
    case 'file':
      return { ...base, title: 'PDF Worksheet', url: '', caption: 'Download and keep for revision.', ...overrides };
    case 'practice_website':
      return {
        ...base,
        title: 'Interactive Practice Website',
        url: '/practice-demo.html?unit=1&title=Interactive+Unit+Practice',
        unitNumber: 1,
        caption: 'Progress and best score save automatically.',
        ...overrides,
      };
    case 'vocabulary':
      return {
        ...base,
        title: 'Key Vocabulary (Flip as flashcards)',
        vocabItems: [
          {
            id: makeBlockId('voc'),
            word: 'resilient',
            partOfSpeech: 'adjective',
            meaning: 'able to recover quickly after difficulties',
            example: 'Myanmar learners are remarkably resilient when practising English every day.',
            audioUrl: '',
          },
        ],
        ...overrides,
      };
    case 'grammar':
      return {
        ...base,
        title: 'Grammar Focus',
        grammarForm: 'Subject + had + past participle',
        grammarMeaning: 'Describes an action completed before another past event.',
        grammarExamples: ['By the time we arrived at class, the warm-up had already started.'],
        grammarMistakes: ['✗ When I arrived, he already left. → ✓ When I arrived, he had already left.'],
        ...overrides,
      };
    case 'pronunciation':
      return {
        ...base,
        title: 'Pronunciation & Word Stress',
        pronunciationItems: [
          {
            id: makeBlockId('pro'),
            word: 'photographer',
            stressPattern: 'pho-TOG-ra-pher (oOoo)',
            ipa: '/fəˈtɒɡ.rə.fər/',
            audioUrl: '',
          },
        ],
        ...overrides,
      };
    case 'quiz':
      return { ...base, title: 'Quick Check Quiz', quizId: '', points: 10, ...overrides };
    case 'assignment':
      return {
        ...base,
        title: 'Homework Task',
        assignmentMode: 'writing',
        text: 'Write 150–180 words responding to the lesson prompt.',
        wordLimit: '150-180',
        points: 20,
        ...overrides,
      };
    case 'discussion':
      return {
        ...base,
        title: 'Class Discussion',
        discussionPrompt: 'Share one real-life example from your own experience in 3–4 sentences.',
        discussionGraded: true,
        points: 5,
        discussionReplies: [],
        ...overrides,
      };
    case 'live_class':
      return {
        ...base,
        title: 'Live Zoom / Google Meet Session',
        meetingUrl: 'https://meet.google.com/heinfinity-live',
        sessionDateTimeMmt: `${getMyanmarTodayIso()}T19:30`,
        durationMinutes: 90,
        ...overrides,
      };
    case 'divider':
      return { ...base, title: 'Section divider', ...overrides };
    case 'teacher_note':
      return {
        ...base,
        title: 'Teacher note (hidden from students)',
        text: 'Timing tip: Keep lead-in to 5 minutes and elicit examples from learners before clarifying form.',
        ...overrides,
      };
    default:
      return {
        ...base,
        ...overrides,
      };
  }
}

function stageBlocks(
  stages: Array<{ stage: string; heading: string; blockType: LessonBlockType; hint?: string }>
): LessonBlock[] {
  const result: LessonBlock[] = [
    createBlankLessonBlock('goals', 1, {
      title: 'By the end of this lesson, you can…',
      goals: ['Achieve the main communicative goal of this lesson', 'Use target language accurately in context'],
    }),
  ];
  let order = 2;
  for (const s of stages) {
    result.push(
      createBlankLessonBlock('heading', order++, {
        title: s.heading,
        stageLabel: s.stage,
        headingLevel: 'h2',
      })
    );
    result.push(
      createBlankLessonBlock(s.blockType, order++, {
        stageLabel: s.stage,
        ...(s.hint ? { text: s.hint } : {}),
      })
    );
  }
  return result;
}

export const BUILT_IN_LESSON_TEMPLATES: LessonTemplateDoc[] = [
  {
    id: 'tpl_celta_ppp_grammar',
    name: 'CELTA PPP grammar lesson',
    description: 'Classic Presentation–Practice–Production stages from Lead-in through DEC and Homework.',
    category: 'CELTA',
    skill: 'Grammar',
    isBuiltIn: true,
    authorUid: 'system',
    authorName: 'Teacher Hein',
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    blocks: stageBlocks([
      { stage: 'Lead-in', heading: '1. Lead-in', blockType: 'discussion', hint: 'Open with a 5-minute warm-up question to engage learners.' },
      { stage: 'Pre-teach', heading: '2. Pre-teach vocabulary', blockType: 'vocabulary' },
      { stage: 'Clarification', heading: '3. Clarification (Meaning, Form, Pronunciation)', blockType: 'grammar' },
      { stage: 'Controlled practice', heading: '4. Controlled practice', blockType: 'quiz' },
      { stage: 'Freer practice', heading: '5. Freer practice', blockType: 'discussion' },
      { stage: 'DEC', heading: '6. Delayed Error Correction (DEC)', blockType: 'teacher_note', hint: 'Note 3 good examples and 3 sentences to upgrade together on the board.' },
      { stage: 'Homework', heading: '7. Homework', blockType: 'assignment' },
    ]),
  },
  {
    id: 'tpl_test_teach_test',
    name: 'Test-Teach-Test',
    description: 'Diagnostic first task, targeted clarification, then a second task to confirm mastery.',
    category: 'CELTA',
    skill: 'Grammar',
    isBuiltIn: true,
    authorUid: 'system',
    authorName: 'Teacher Hein',
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    blocks: stageBlocks([
      { stage: 'Lead-in', heading: '1. Lead-in', blockType: 'text', hint: 'Introduce the topic and set the context.' },
      { stage: 'Controlled practice', heading: '2. Test 1 (Diagnostic check)', blockType: 'quiz' },
      { stage: 'Clarification', heading: '3. Teach (Clarify gaps found in Test 1)', blockType: 'grammar' },
      { stage: 'Controlled practice', heading: '4. Test 2 (Controlled practice)', blockType: 'practice_website' },
      { stage: 'Freer practice', heading: '5. Freer practice', blockType: 'discussion' },
      { stage: 'DEC', heading: '6. DEC & Feedback', blockType: 'teacher_note' },
      { stage: 'Homework', heading: '7. Homework', blockType: 'assignment' },
    ]),
  },
  {
    id: 'tpl_receptive_reading',
    name: 'Receptive skills (reading)',
    description: 'CELTA reading cycle: Lead-in, Pre-teach, Gist reading, Detail reading, Freer speaking, DEC, Homework.',
    category: 'Skills',
    skill: 'Reading',
    isBuiltIn: true,
    authorUid: 'system',
    authorName: 'Teacher Hein',
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    blocks: stageBlocks([
      { stage: 'Lead-in', heading: '1. Lead-in', blockType: 'discussion' },
      { stage: 'Pre-teach', heading: '2. Pre-teach blocking vocabulary', blockType: 'vocabulary' },
      { stage: 'Gist', heading: '3. Reading for gist', blockType: 'text', hint: 'Paste the reading passage and set a 2-minute skim question.' },
      { stage: 'Detail', heading: '4. Reading for detail', blockType: 'quiz' },
      { stage: 'Freer practice', heading: '5. Post-reading discussion', blockType: 'discussion' },
      { stage: 'DEC', heading: '6. DEC (Teacher notes)', blockType: 'teacher_note' },
      { stage: 'Homework', heading: '7. Homework', blockType: 'assignment' },
    ]),
  },
  {
    id: 'tpl_receptive_listening',
    name: 'Receptive skills (listening)',
    description: 'CELTA listening cycle with audio track, gist & detail comprehension, pronunciation & follow-up.',
    category: 'Skills',
    skill: 'Listening',
    isBuiltIn: true,
    authorUid: 'system',
    authorName: 'Teacher Hein',
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    blocks: stageBlocks([
      { stage: 'Lead-in', heading: '1. Lead-in & prediction', blockType: 'discussion' },
      { stage: 'Pre-teach', heading: '2. Pre-teach key vocabulary', blockType: 'vocabulary' },
      { stage: 'Gist', heading: '3. Listening for gist', blockType: 'audio' },
      { stage: 'Detail', heading: '4. Listening for detail', blockType: 'quiz' },
      { stage: 'Clarification', heading: '5. Connected speech & pronunciation', blockType: 'pronunciation' },
      { stage: 'Freer practice', heading: '6. Freer speaking follow-up', blockType: 'discussion' },
      { stage: 'DEC', heading: '7. DEC', blockType: 'teacher_note' },
      { stage: 'Homework', heading: '8. Homework', blockType: 'assignment' },
    ]),
  },
  {
    id: 'tpl_tbl_speaking',
    name: 'TBL speaking',
    description: 'Task-Based Learning speaking lesson with pre-task language, speaking task, planning & DEC.',
    category: 'Skills',
    skill: 'Speaking',
    isBuiltIn: true,
    authorUid: 'system',
    authorName: 'Teacher Hein',
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    blocks: stageBlocks([
      { stage: 'Lead-in', heading: '1. Lead-in & task context', blockType: 'text', hint: 'Introduce the real-world speaking scenario.' },
      { stage: 'Pre-teach', heading: '2. Useful phrases & pronunciation', blockType: 'pronunciation' },
      { stage: 'Freer practice', heading: '3. Main speaking task', blockType: 'live_class' },
      { stage: 'Clarification', heading: '4. Language focus & upgrades', blockType: 'grammar' },
      { stage: 'DEC', heading: '5. DEC & pronunciation notes', blockType: 'teacher_note' },
      { stage: 'Homework', heading: '6. Speaking voice-note homework', blockType: 'assignment' },
    ]),
  },
  {
    id: 'tpl_tbl_writing',
    name: 'TBL writing',
    description: 'Model text analysis, planning, useful linkers, drafting task and rubric-based homework.',
    category: 'Skills',
    skill: 'Writing',
    isBuiltIn: true,
    authorUid: 'system',
    authorName: 'Teacher Hein',
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    blocks: stageBlocks([
      { stage: 'Lead-in', heading: '1. Lead-in & audience', blockType: 'text', hint: 'Clarify who the reader is and the tone required.' },
      { stage: 'Gist', heading: '2. Analyse a model text', blockType: 'text', hint: 'Paste a short sample text and highlight structure.' },
      { stage: 'Clarification', heading: '3. Useful expressions & linkers', blockType: 'vocabulary' },
      { stage: 'Controlled practice', heading: '4. Planning & sentence practice', blockType: 'quiz' },
      { stage: 'Homework', heading: '5. Writing task (with rubric)', blockType: 'assignment' },
      { stage: 'DEC', heading: '6. Teacher marking checklist', blockType: 'teacher_note' },
    ]),
  },
  {
    id: 'tpl_vocabulary',
    name: 'Vocabulary lesson',
    description: 'Contextualised vocabulary teaching with flashcards, pronunciation stress, practice & speaking.',
    category: 'Language',
    skill: 'Vocabulary',
    isBuiltIn: true,
    authorUid: 'system',
    authorName: 'Teacher Hein',
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    blocks: stageBlocks([
      { stage: 'Lead-in', heading: '1. Lead-in', blockType: 'image' },
      { stage: 'Pre-teach', heading: '2. Target vocabulary & flashcards', blockType: 'vocabulary' },
      { stage: 'Clarification', heading: '3. Pronunciation & word stress', blockType: 'pronunciation' },
      { stage: 'Controlled practice', heading: '4. Controlled practice', blockType: 'practice_website' },
      { stage: 'Freer practice', heading: '5. Use new words in conversation', blockType: 'discussion' },
      { stage: 'DEC', heading: '6. DEC', blockType: 'teacher_note' },
      { stage: 'Homework', heading: '7. Homework', blockType: 'assignment' },
    ]),
  },
  {
    id: 'tpl_revision',
    name: 'Revision lesson',
    description: 'End-of-unit consolidation reviewing grammar, vocabulary, interactive practice and self-check.',
    category: 'Language',
    skill: 'Mixed',
    isBuiltIn: true,
    authorUid: 'system',
    authorName: 'Teacher Hein',
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    blocks: stageBlocks([
      { stage: 'Lead-in', heading: '1. Quick recall warm-up', blockType: 'discussion' },
      { stage: 'Clarification', heading: '2. Grammar & vocabulary recap', blockType: 'grammar' },
      { stage: 'Controlled practice', heading: '3. Interactive practice website', blockType: 'practice_website' },
      { stage: 'Detail', heading: '4. Unit review quiz', blockType: 'quiz' },
      { stage: 'DEC', heading: '5. Common unit mistakes (DEC)', blockType: 'teacher_note' },
      { stage: 'Homework', heading: '6. Pre-test revision homework', blockType: 'assignment' },
    ]),
  },
];

export const BUILT_IN_TEST_BLUEPRINTS: TestBlueprintDoc[] = [
  {
    id: 'bp_unit_progress_100',
    name: 'Unit progress test (100)',
    description: 'Balanced 5-section unit progress test covering Listening, Reading, Grammar, Vocabulary, and Speaking (20 pts each).',
    isBuiltIn: true,
    examModeDefault: true,
    totalPoints: 100,
    authorUid: 'system',
    updatedAt: '2026-01-01T00:00:00.000Z',
    sections: [
      { id: 'sec_l', title: 'Section 1: Listening', skill: 'Listening', points: 20, timerMinutes: 15, instructions: 'Listen carefully. You may play each track up to 2 times.' },
      { id: 'sec_r', title: 'Section 2: Reading', skill: 'Reading', points: 20, timerMinutes: 20, instructions: 'Read the passage carefully and answer all questions. You may highlight key phrases.' },
      { id: 'sec_g', title: 'Section 3: Grammar', skill: 'Grammar', points: 20, timerMinutes: 15, instructions: 'Complete each grammar item accurately.' },
      { id: 'sec_v', title: 'Section 4: Vocabulary', skill: 'Vocabulary', points: 20, timerMinutes: 12, instructions: 'Choose or type the best word for each context.' },
      { id: 'sec_s', title: 'Section 5: Speaking', skill: 'Speaking', points: 20, timerMinutes: 8, instructions: 'Use the 60-second preparation timer, then record or paste your 2-minute spoken response.' },
    ],
  },
  {
    id: 'bp_midterm_100',
    name: 'Midterm (100)',
    description: 'Mid-course cumulative exam across Listening, Reading, Grammar, Vocabulary, and Writing.',
    isBuiltIn: true,
    examModeDefault: true,
    totalPoints: 100,
    authorUid: 'system',
    updatedAt: '2026-01-01T00:00:00.000Z',
    sections: [
      { id: 'sec_l', title: 'Section 1: Listening', skill: 'Listening', points: 20, timerMinutes: 15, instructions: 'Listen to the recording and complete the notes and questions.' },
      { id: 'sec_r', title: 'Section 2: Reading', skill: 'Reading', points: 25, timerMinutes: 25, instructions: 'Read the full text and complete the comprehension tasks.' },
      { id: 'sec_g', title: 'Section 3: Grammar', skill: 'Grammar', points: 20, timerMinutes: 15, instructions: 'Demonstrate control of Units 1–5 grammar.' },
      { id: 'sec_v', title: 'Section 4: Vocabulary', skill: 'Vocabulary', points: 15, timerMinutes: 10, instructions: 'Complete the collocations and word formation tasks.' },
      { id: 'sec_w', title: 'Section 5: Writing', skill: 'Writing', points: 20, timerMinutes: 25, instructions: 'Write a clear, structured response within the word limit.' },
    ],
  },
  {
    id: 'bp_final_100',
    name: 'Final (100)',
    description: 'End-of-level certification exam testing all 4 skills plus Grammar and Vocabulary.',
    isBuiltIn: true,
    examModeDefault: true,
    totalPoints: 100,
    authorUid: 'system',
    updatedAt: '2026-01-01T00:00:00.000Z',
    sections: [
      { id: 'sec_l', title: 'Section 1: Listening', skill: 'Listening', points: 20, timerMinutes: 15, instructions: 'Listen carefully (max 2 plays) and answer all items.' },
      { id: 'sec_r', title: 'Section 2: Reading', skill: 'Reading', points: 20, timerMinutes: 20, instructions: 'Read the passage and complete all comprehension items.' },
      { id: 'sec_g', title: 'Section 3: Grammar', skill: 'Grammar', points: 20, timerMinutes: 15, instructions: 'Complete all grammar accuracy items.' },
      { id: 'sec_v', title: 'Section 4: Vocabulary', skill: 'Vocabulary', points: 15, timerMinutes: 10, instructions: 'Complete vocabulary, matching and word formation items.' },
      { id: 'sec_w', title: 'Section 5: Writing', skill: 'Writing', points: 15, timerMinutes: 25, instructions: 'Plan and write your final task clearly.' },
      { id: 'sec_s', title: 'Section 6: Speaking', skill: 'Speaking', points: 10, timerMinutes: 8, instructions: 'Prepare and deliver your spoken response.' },
    ],
  },
  {
    id: 'bp_placement',
    name: 'Placement test',
    description: 'Diagnostic entry check across Grammar, Vocabulary, and Reading to recommend the right CEFR level.',
    isBuiltIn: true,
    examModeDefault: false,
    totalPoints: 50,
    authorUid: 'system',
    updatedAt: '2026-01-01T00:00:00.000Z',
    sections: [
      { id: 'sec_g', title: 'Section 1: Grammar range', skill: 'Grammar', points: 20, timerMinutes: 12, instructions: 'Answer honestly — skip any item you do not know.' },
      { id: 'sec_v', title: 'Section 2: Vocabulary range', skill: 'Vocabulary', points: 15, timerMinutes: 8, instructions: 'Select the most natural option in context.' },
      { id: 'sec_r', title: 'Section 3: Short Reading', skill: 'Reading', points: 15, timerMinutes: 10, instructions: 'Read the short passage and answer the questions.' },
    ],
  },
  {
    id: 'bp_weekly_quiz_10',
    name: 'Weekly quiz (10)',
    description: 'Fast 10-point weekly check on this week’s Grammar and Vocabulary.',
    isBuiltIn: true,
    examModeDefault: false,
    totalPoints: 10,
    authorUid: 'system',
    updatedAt: '2026-01-01T00:00:00.000Z',
    sections: [
      { id: 'sec_g', title: 'Section 1: Grammar check', skill: 'Grammar', points: 5, timerMinutes: 5, instructions: 'Choose or type the correct form.' },
      { id: 'sec_v', title: 'Section 2: Vocabulary check', skill: 'Vocabulary', points: 5, timerMinutes: 5, instructions: 'Match or complete each vocabulary item.' },
    ],
  },
];

export function createBlankAssessmentSection(
  skill: QuestionSkill,
  order: number,
  overrides?: Partial<AssessmentSection>
): AssessmentSection {
  const base: AssessmentSection = {
    id: makeBlockId('sec'),
    title: `Section ${order}: ${skill}`,
    skill,
    instructions: 'Complete every item in this section carefully.',
    timerMinutes: skill === 'Reading' ? 20 : skill === 'Writing' ? 25 : 15,
    points: 20,
    order,
    questions: [],
  };
  if (skill === 'Reading') {
    return {
      ...base,
      passageTitle: 'Reading Passage',
      passageText:
        'Paste or write your reading passage here. Separate paragraphs with a blank line so paragraph numbers or A/B/C labels appear automatically.\n\nSecond paragraph goes here.',
      autoParagraphNumbers: true,
      paragraphLabelStyle: 'numbers',
      cefrLabel: 'B2',
      ...overrides,
    };
  }
  if (skill === 'Listening') {
    return {
      ...base,
      audioUrl: '',
      maxPlays: 2,
      sectionStartTimes: [{ id: makeBlockId('mk'), label: 'Part 1', startTime: '00:00' }],
      transcript: '',
      ...overrides,
    };
  }
  if (skill === 'Writing') {
    return {
      ...base,
      writingPrompt: 'Write a well-structured essay or email addressing all points in the prompt.',
      promptImageUrl: '',
      minWords: 160,
      maxWords: 220,
      modelAnswer: '',
      enableAiOriginalityHint: true,
      ...overrides,
    };
  }
  if (skill === 'Speaking') {
    return {
      ...base,
      speakingPromptCard: 'Describe an experience that helped you become more confident. You should say:\n- what happened\n- who was with you\n- how you felt\n- and explain what you learned from it.',
      prepSeconds: 60,
      speakSeconds: 120,
      allowBrowserRecording: true,
      ...overrides,
    };
  }
  return { ...base, ...overrides };
}

export function computeAssessmentTotals(sections: AssessmentSection[]): {
  totalPoints: number;
  totalTimerMinutes: number;
} {
  let totalPoints = 0;
  let totalTimerMinutes = 0;
  for (const sec of sections) {
    const qPoints = (sec.questions || []).reduce((sum, q) => {
      const subSum = (q.subQuestions || []).reduce((s2, sq) => s2 + (Number(sq.points) || 0), 0);
      return sum + (subSum > 0 ? subSum : Number(q.points) || 0);
    }, 0);
    const secPoints = qPoints > 0 ? qPoints : Number(sec.points) || 0;
    totalPoints += secPoints;
    totalTimerMinutes += Number(sec.timerMinutes) || 0;
  }
  return { totalPoints, totalTimerMinutes };
}

export function createAssessmentFromBlueprint(
  blueprint: TestBlueprintDoc,
  defaults: {
    levelId: string;
    courseId: string;
    unitNumber: number;
    authorUid: string;
    authorName: string;
    teacherIds: string[];
  }
): StudioAssessment {
  const now = new Date().toISOString();
  const sections: AssessmentSection[] = blueprint.sections.map((s, idx) =>
    createBlankAssessmentSection(s.skill, idx + 1, {
      title: s.title,
      points: s.points,
      timerMinutes: s.timerMinutes,
      instructions: s.instructions,
      cefrLabel: defaults.levelId,
    })
  );
  const { totalPoints, totalTimerMinutes } = computeAssessmentTotals(sections);
  return {
    id: makeBlockId('asm'),
    title: `${defaults.levelId} Unit ${defaults.unitNumber} — ${blueprint.name}`,
    levelId: defaults.levelId,
    courseId: defaults.courseId,
    unitNumber: defaults.unitNumber,
    skill: 'Mixed',
    kind: 'sectioned_test',
    mode: blueprint.examModeDefault ? 'test' : 'practice',
    examMode: blueprint.examModeDefault,
    status: 'draft',
    instructions: blueprint.description,
    sections,
    totalPoints,
    totalTimerMinutes,
    blueprintId: blueprint.id,
    blueprintName: blueprint.name,
    visibilityScope: 'all_level',
    assignedClassIds: [],
    assignedStudentIds: [],
    attemptsAllowed: blueprint.examModeDefault ? 1 : 0,
    passingScorePct: 60,
    showAnswersMode: blueprint.examModeDefault ? 'after_close' : 'after_submit',
    resultsReleased: !blueprint.examModeDefault,
    countsTowardGrade: blueprint.examModeDefault,
    completionRequirement: 'submit',
    tags: [defaults.levelId, `Unit ${defaults.unitNumber}`, blueprint.name],
    authorUid: defaults.authorUid,
    authorName: defaults.authorName,
    teacherIds: defaults.teacherIds,
    order: 1,
    createdAt: now,
    updatedAt: now,
  };
}

export function createBlankSkillAssessment(
  skill: QuestionSkill,
  defaults: {
    levelId: string;
    courseId: string;
    unitNumber: number;
    authorUid: string;
    authorName: string;
    teacherIds: string[];
  }
): StudioAssessment {
  const now = new Date().toISOString();
  const sec = createBlankAssessmentSection(skill, 1, {
    title: `${skill} Task`,
    cefrLabel: defaults.levelId,
  });
  const { totalPoints, totalTimerMinutes } = computeAssessmentTotals([sec]);
  return {
    id: makeBlockId('asm'),
    title: `${defaults.levelId} Unit ${defaults.unitNumber} ${skill} Assessment`,
    levelId: defaults.levelId,
    courseId: defaults.courseId,
    unitNumber: defaults.unitNumber,
    skill,
    kind: 'skill_assessment',
    mode: 'practice',
    examMode: false,
    status: 'draft',
    instructions: `Complete this ${skill.toLowerCase()} assessment carefully.`,
    sections: [sec],
    totalPoints,
    totalTimerMinutes,
    visibilityScope: 'all_level',
    assignedClassIds: [],
    assignedStudentIds: [],
    attemptsAllowed: 0,
    passingScorePct: 60,
    showAnswersMode: 'after_submit',
    resultsReleased: true,
    countsTowardGrade: false,
    completionRequirement: 'submit',
    tags: [defaults.levelId, `Unit ${defaults.unitNumber}`, skill],
    authorUid: defaults.authorUid,
    authorName: defaults.authorName,
    teacherIds: defaults.teacherIds,
    order: 1,
    createdAt: now,
    updatedAt: now,
  };
}

/**
 * Extracts private answer keys, listening transcripts, and writing model answers
 * into a QuizKeyDocument stored in strictly staff-only /quizKeys/{assessmentId}.
 */
export function extractAssessmentKeyDocument(assessment: StudioAssessment): QuizKeyDocument {
  const keysByQuestionId: QuizKeyDocument['keysByQuestionId'] = {};
  for (const sec of assessment.sections) {
    if (sec.transcript || sec.modelAnswer) {
      keysByQuestionId[`section_${sec.id}`] = {
        transcript: sec.transcript || undefined,
        explanation: sec.modelAnswer || undefined,
      };
    }
    for (const q of sec.questions || []) {
      keysByQuestionId[q.id] = {
        correctLetter: q.correctLetter,
        correctLetters: q.correctLetters,
        correctBoolean: q.correctBoolean,
        acceptedAnswers: q.acceptedAnswers,
        dropdownGaps: q.dropdownGaps,
        pairs: q.pairs || q.matchingPairs,
        orderItems: q.orderItems || q.correctOrder,
        categoriseItems: q.categoriseItems,
        wrongSegment: q.wrongSegment,
        explanation: q.explanation,
        transcript: q.transcript,
      };
    }
  }
  return {
    quizId: assessment.id,
    levelId: assessment.levelId,
    teacherIds: assessment.teacherIds || [],
    keysByQuestionId,
    updatedAt: new Date().toISOString(),
  };
}

export function formatParagraphsWithLabels(
  passageText: string,
  enabled = true,
  style: 'numbers' | 'letters' = 'numbers'
): Array<{ label: string; text: string }> {
  const rawParagraphs = (passageText || '')
    .split(/\n\s*\n/)
    .map((p) => p.trim())
    .filter(Boolean);
  return rawParagraphs.map((text, idx) => {
    const label = !enabled
      ? ''
      : style === 'letters'
        ? String.fromCharCode(65 + (idx % 26))
        : String(idx + 1);
    return { label, text };
  });
}

export function countPassageWords(text: string): number {
  const trimmed = (text || '').trim();
  if (!trimmed) return 0;
  return trimmed.split(/\s+/).length;
}

export function getStatusDisplay(status: ContentStatus): {
  label: string;
  dotClass: string;
  textClass: string;
} {
  switch (status) {
    case 'published':
      return {
        label: 'Published',
        dotClass: 'bg-[#2E8B57]',
        textClass: 'text-[#1E633D] dark:text-[#7BE0A8]',
      };
    case 'waiting_approval':
      return {
        label: 'Waiting for approval',
        dotClass: 'bg-[#D97706]',
        textClass: 'text-[#9A5B13] dark:text-[#FBBF24]',
      };
    case 'scheduled':
      return {
        label: 'Scheduled',
        dotClass: 'bg-[#2563EB]',
        textClass: 'text-[#1D4ED8] dark:text-[#93C5FD]',
      };
    case 'archived':
      return {
        label: 'Archived',
        dotClass: 'bg-[#9A8F93]',
        textClass: 'text-[#6E6468] dark:text-[#A99EA2]',
      };
    case 'draft':
    default:
      return {
        label: 'Draft',
        dotClass: 'bg-[#9CA3AF]',
        textClass: 'text-[#5C5256] dark:text-[#C4B9BD]',
      };
  }
}

export function computeLessonChecklist(lesson: ContentLessonDoc): {
  hasGoals: boolean;
  hasPractice: boolean;
  hasHomework: boolean;
  hasReleaseDate: boolean;
} {
  const blocks = lesson.blocks || [];
  const hasGoals = blocks.some((b) => b.type === 'goals' && (b.goals || []).some((g) => g.trim().length > 0));
  const hasPractice = blocks.some(
    (b) =>
      b.type === 'quiz' ||
      b.type === 'practice_website' ||
      b.type === 'discussion' ||
      b.type === 'vocabulary'
  );
  const hasHomework = blocks.some(
    (b) => b.type === 'assignment' || (b.stageLabel || '').toLowerCase().includes('homework')
  );
  const hasReleaseDate = Boolean(lesson.releaseAt && lesson.releaseAt.trim().length >= 8);
  return { hasGoals, hasPractice, hasHomework, hasReleaseDate };
}

export function parseMyanmarDateTimeMs(value?: string): number | null {
  if (!value || !value.trim()) return null;
  const trimmed = value.trim();
  const normalized =
    trimmed.includes('+') || trimmed.endsWith('Z')
      ? trimmed
      : trimmed.includes('T')
        ? `${trimmed.length === 16 ? `${trimmed}:00` : trimmed}+06:30`
        : `${trimmed}T00:00:00+06:30`;
  const ms = Date.parse(normalized);
  return Number.isNaN(ms) ? null : ms;
}

export function isContentVisibleToStudent(
  item: {
    status: ContentStatus;
    levelId: string;
    visibilityScope: ContentVisibilityScope;
    assignedClassIds?: string[];
    assignedStudentIds?: string[];
    releaseAt?: string;
  },
  studentUid: string,
  studentClassIds: string[],
  studentLevelIds: string[]
): boolean {
  if (item.status !== 'published' && item.status !== 'scheduled') return false;
  const releaseMs = parseMyanmarDateTimeMs(item.releaseAt);
  if (item.status === 'scheduled') {
    if (releaseMs === null || Date.now() < releaseMs) return false;
  } else if (releaseMs !== null && Date.now() < releaseMs) {
    return false;
  }
  if (item.visibilityScope === 'chosen_students') {
    return (item.assignedStudentIds || []).includes(studentUid);
  }
  if (item.visibilityScope === 'chosen_classes' || item.visibilityScope === 'selected_classes') {
    return (item.assignedClassIds || []).some((cid) => studentClassIds.includes(cid));
  }
  return studentLevelIds.includes(item.levelId);
}

export function isItemClosedForStudent(closeAt?: string): boolean {
  const closeMs = parseMyanmarDateTimeMs(closeAt);
  return closeMs !== null && Date.now() > closeMs;
}

export function checkPrerequisiteMet(
  item: {
    prerequisiteItemId?: string;
    prerequisiteLabel?: string;
    prerequisiteMinPct?: number;
    prerequisiteOverrides?: Record<string, boolean>;
  },
  studentUid: string,
  studentAttempts: Array<{ quizId: string; scorePct: number }>,
  studentSubmissions: Array<{ quizId?: string; lessonId?: string; score?: number; maxScore?: number }>,
  viewedItemIds: string[] = []
): { unlocked: boolean; overridden?: boolean; reason?: string } {
  if (!item.prerequisiteItemId) return { unlocked: true };
  if (item.prerequisiteOverrides && item.prerequisiteOverrides[studentUid] === true) {
    return { unlocked: true, overridden: true };
  }

  const reqId = item.prerequisiteItemId;
  const minPct = Number(item.prerequisiteMinPct || 0);
  const label = item.prerequisiteLabel || 'the previous activity';

  const matchingAttempts = studentAttempts.filter((a) => a.quizId === reqId);
  const matchingSubs = studentSubmissions.filter((s) => s.quizId === reqId || s.lessonId === reqId);
  const hasViewed = viewedItemIds.includes(reqId);

  if (minPct > 0) {
    const bestAttemptPct = matchingAttempts.reduce((m, a) => Math.max(m, a.scorePct || 0), -1);
    const bestSubPct = matchingSubs.reduce((m, s) => {
      if (s.score !== undefined && s.maxScore && s.maxScore > 0) {
        return Math.max(m, Math.round((s.score / s.maxScore) * 100));
      }
      return m;
    }, -1);
    const best = Math.max(bestAttemptPct, bestSubPct);
    if (best >= minPct) return { unlocked: true };
    return {
      unlocked: false,
      reason: `Score at least ${minPct}% on ${label} to unlock.`,
    };
  }

  if (matchingAttempts.length > 0 || matchingSubs.length > 0 || hasViewed) {
    return { unlocked: true };
  }

  return {
    unlocked: false,
    reason: `Complete ${label} first to unlock.`,
  };
}

/**
 * Strips private listening transcripts and writing model answers from an assessment
 * before results are released so students never see them prematurely.
 */
export function sanitizeAssessmentForStudent(assessment: StudioAssessment): StudioAssessment {
  if (assessment.resultsReleased) return assessment;
  return {
    ...assessment,
    sections: assessment.sections.map((sec) => ({
      ...sec,
      transcript: undefined,
      modelAnswer: undefined,
      questions: (sec.questions || []).map((q) => ({
        ...q,
        transcript: undefined,
      })),
    })),
  };
}

// ==========================================
// PART B & B7 — Canonical CEFR Levels, Lesson Code Parser & Unit Title Cleaner
// ==========================================

export const CANONICAL_CEFR_LEVELS: Level[] = [
  {
    id: 'A1',
    code: 'Level 1 · A1 Starter',
    name: 'Level 1 · A1 Starter',
    description: 'Cambridge Empower 2nd Edition · A1 Starter structured curriculum with automatic lesson practice.',
    order: 1,
    unitCount: 12,
    published: true,
  },
  {
    id: 'A2',
    code: 'Level 2 · A2 Elementary',
    name: 'Level 2 · A2 Elementary',
    description: 'Cambridge Empower 2nd Edition · A2 Elementary structured curriculum with automatic lesson practice.',
    order: 2,
    unitCount: 12,
    published: true,
  },
  {
    id: 'B1',
    code: 'Level 3 · B1 Pre-Intermediate',
    name: 'Level 3 · B1 Pre-Intermediate',
    description: 'Cambridge Empower 2nd Edition · B1 Pre-Intermediate structured curriculum with automatic lesson practice.',
    order: 3,
    unitCount: 12,
    published: true,
  },
  {
    id: 'B1P',
    code: 'Level 4 · B1+ Intermediate',
    name: 'Level 4 · B1+ Intermediate',
    description: 'Cambridge Empower 2nd Edition · B1+ Intermediate structured curriculum with automatic lesson practice.',
    order: 4,
    unitCount: 10,
    published: true,
  },
  {
    id: 'B2',
    code: 'Level 5 · B2 Upper-Intermediate',
    name: 'Level 5 · B2 Upper-Intermediate',
    description: 'Cambridge Empower 2nd Edition · B2 Upper-Intermediate structured curriculum with automatic lesson practice.',
    order: 5,
    unitCount: 10,
    published: true,
  },
  {
    id: 'C1',
    code: 'Level 6 · C1 Advanced',
    name: 'Level 6 · C1 Advanced',
    description: 'Cambridge Empower 2nd Edition · C1 Advanced structured curriculum with automatic lesson practice.',
    order: 6,
    unitCount: 10,
    published: true,
  },
];

export function normalizeCanonicalLevelId(rawId?: string): string {
  const u = (rawId || '').trim().toUpperCase();
  if (u === 'L1' || u === 'A1' || u.includes('A1')) return 'A1';
  if (u === 'L2' || u === 'A2' || u.includes('A2')) return 'A2';
  if (u === 'L4' || u === 'B1P' || u === 'B1+' || u.includes('B1+')) return 'B1P';
  if (u === 'L3' || u === 'B1' || u.includes('B1')) return 'B1';
  if (u === 'L5' || u === 'B2' || u.includes('B2')) return 'B2';
  if (u === 'L6' || u === 'C1' || u.includes('C1')) return 'C1';
  return rawId || 'A1';
}

export function ensureAllCanonicalLevels(existingLevels?: Level[]): Level[] {
  const byId = new Map<string, Level>();
  for (const c of CANONICAL_CEFR_LEVELS) {
    byId.set(c.id, { ...c });
  }
  for (const l of existingLevels || []) {
    const normId = normalizeCanonicalLevelId(l.id || l.code || l.name);
    const base = byId.get(normId);
    if (base) {
      byId.set(normId, {
        ...base,
        description: l.description || base.description,
        unitCount: l.unitCount || base.unitCount,
        published: l.published !== undefined ? l.published : base.published,
        id: base.id,
        code: base.code,
        name: base.name,
        order: base.order,
      });
    }
  }
  return Array.from(byId.values()).sort((a, b) => (a.order || 99) - (b.order || 99));
}

const LEVEL_NO_TO_CEFR: Record<string, string> = {
  '1': 'A1',
  '2': 'A2',
  '3': 'B1',
  '4': 'B1P',
  '5': 'B2',
  '6': 'C1',
};

export interface ParsedCanonicalLessonMeta {
  levelId: string;
  courseId: string;
  unitNumber: number;
  lessonCode: string;
  shortCode: string;
}

/**
 * Parses canonical lesson codes like "L1-A1-U01-1A", "L3-B1-U04-4B", "L4-B1P-U02-2A", "L5-B2-U01-PRAC-GRAM".
 * Enforces B7 rule: L1 = A1, L2 = A2, L3 = B1, L4 = B1P (B1+), L5 = B2, L6 = C1.
 */
export function parseCanonicalLessonCode(
  codeOrId?: string,
  title?: string
): ParsedCanonicalLessonMeta | null {
  const candidates = [codeOrId || '', title || ''].map((s) => s.trim()).filter(Boolean);
  for (const text of candidates) {
    // Match L1-A1-U01-1A or L4-B1P-U01-1A or L5-B2-U01-PRAC
    const m = text.match(/\bL([1-6])-(A1|A2|B1P|B1\+|B1|B2|C1)-U(\d{1,2})(?:-([0-9A-Za-z\-]+))?/i);
    if (m) {
      const levelNo = m[1];
      const rawCefr = m[2].toUpperCase();
      const canonicalLevelId =
        LEVEL_NO_TO_CEFR[levelNo] || (rawCefr === 'B1+' ? 'B1P' : rawCefr);
      const unitNumber = parseInt(m[3], 10);
      const suffix = (m[4] || '').replace(/-PRAC.*$/i, '');
      const unitPad = String(unitNumber).padStart(2, '0');
      const lessonCode = suffix
        ? `L${levelNo}-${canonicalLevelId}-U${unitPad}-${suffix}`
        : `L${levelNo}-${canonicalLevelId}-U${unitPad}`;
      return {
        levelId: canonicalLevelId,
        courseId: `course_${canonicalLevelId.toLowerCase()}`,
        unitNumber,
        lessonCode,
        shortCode: suffix || `U${unitNumber}`,
      };
    }
  }
  return null;
}

/**
 * Cleans unit titles so they NEVER show "Unit 1: Unit 01 · Communicating".
 * Always returns "Unit 1 · Communicating" (or "Unit 1" if no topic name).
 * Supports cleanUnitTitle(rawString), cleanUnitTitle(unitNumber, rawTitle), or cleanUnitTitle(unitNumber, rawTitle, fallback).
 */
export function cleanUnitTitle(
  unitNumberOrRaw?: number | string,
  rawTitle?: string,
  fallbackTitle?: string
): string {
  let unitNumber = 1;
  let raw = '';
  if (typeof unitNumberOrRaw === 'number') {
    unitNumber = unitNumberOrRaw;
    raw = (rawTitle || fallbackTitle || '').trim();
  } else {
    raw = String(unitNumberOrRaw || rawTitle || fallbackTitle || '').trim();
    const match = raw.match(/Unit\s*(\d+)/i);
    if (match) {
      unitNumber = parseInt(match[1], 10);
    } else if (!raw) {
      return 'Unit 1';
    }
  }
  const stripped = raw
    .replace(/^Unit\s*\d+\s*[:·\-–—]\s*/i, '')
    .replace(/^Unit\s*\d+\s*[:·\-–—]\s*/i, '')
    .replace(/^Unit\s*\d+\s*/i, '')
    .trim();
  if (unitNumber === 0) {
    return stripped ? `Unit 0 · ${stripped}` : 'Unit 0 · Welcome';
  }
  return stripped ? `Unit ${unitNumber} · ${stripped}` : `Unit ${unitNumber}`;
}

/**
 * Repairs any in-memory lesson/quiz/question record whose levelId, courseId, or unitNumber
 * disagrees with its canonical L1..L6 lesson code (e.g. L1-A1-U01-1A having levelId 'A2').
 */
export function normalizeLessonRecord<
  T extends {
    id?: string;
    lessonCode?: string;
    practiceCode?: string;
    title?: string;
    setTitle?: string;
    levelId?: string;
    courseId?: string;
    unitNumber?: number;
  }
>(
  record: T
): {
  item: T;
  record: T;
  changed: boolean;
  fixed: boolean;
  fixSummary?: string;
  changes: string[];
} {
  const parsed = parseCanonicalLessonCode(
    record.lessonCode || record.practiceCode || record.id,
    record.title || record.setTitle
  );
  if (!parsed) {
    return {
      item: record,
      record,
      changed: false,
      fixed: false,
      changes: [],
    };
  }
  let changed = false;
  const fixes: string[] = [];
  const next: T = { ...record };

  if (next.levelId !== parsed.levelId) {
    fixes.push(`levelId ${next.levelId || 'none'} → ${parsed.levelId}`);
    next.levelId = parsed.levelId;
    changed = true;
  }
  if ('courseId' in next && next.courseId && next.courseId !== parsed.courseId) {
    fixes.push(`courseId ${next.courseId} → ${parsed.courseId}`);
    next.courseId = parsed.courseId;
    changed = true;
  }
  if (typeof next.unitNumber === 'number' && next.unitNumber !== parsed.unitNumber) {
    fixes.push(`unitNumber ${next.unitNumber} → ${parsed.unitNumber}`);
    next.unitNumber = parsed.unitNumber;
    changed = true;
  }
  return {
    item: next,
    record: next,
    changed,
    fixed: changed,
    fixSummary: changed ? `${record.lessonCode || record.id}: ${fixes.join(', ')}` : undefined,
    changes: fixes,
  };
}

// ==========================================
// PART B2 — Firebase Storage Lesson Asset Upload (Max 20 MB)
// ==========================================

export const MAX_LESSON_ASSET_BYTES = 20 * 1024 * 1024; // 20 MB

export function formatFileSize(bytes?: number): string {
  if (!bytes || bytes <= 0) return '';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export async function uploadLessonAssetFile(params: {
  file: File;
  lessonId: string;
  classId?: string;
  onProgress?: (percent: number) => void;
}): Promise<{
  url: string;
  fileName: string;
  fileSizeBytes: number;
  fileMimeType: string;
  storagePath: string;
}> {
  const { file, lessonId, classId, onProgress } = params;
  // Never store new PDFs, slides, or videos in Firestore — ask for a Google Drive or YouTube link
  const blockedKind = isBlockedFirestoreMediaFile(file);
  if (blockedKind) {
    throw new Error(getBlockedFirestoreFileMessage(blockedKind));
  }

  const mime = (file.type || '').toLowerCase();
  const isAudio = mime.startsWith('audio/') || /\.(mp3|m4a|wav|ogg|aac|webm)$/i.test(file.name.toLowerCase());
  const isImage = mime.startsWith('image/') || /\.(png|jpe?g|webp|gif)$/i.test(file.name.toLowerCase());

  if (!isAudio && !isImage) {
    throw new Error(getBlockedFirestoreFileMessage('other'));
  }
  if (isAudio && file.size > MAX_VOICE_RECORDING_BYTES) {
    throw new Error(`Audio file "${file.name}" exceeds the 2 MB limit. Please use a shorter clip or paste a Google Drive link.`);
  }
  if (isImage && file.size > MAX_INLINE_IMAGE_BYTES) {
    throw new Error(`Image "${file.name}" exceeds the 1.5 MB limit. Please use a smaller image or paste a Google Drive link.`);
  }

  const safeLessonId = sanitizeId(lessonId || 'lesson');
  const safeClassId = classId ? sanitizeId(classId) : '';
  const cleanFileName = file.name.replace(/[^a-zA-Z0-9._-]/g, '_');
  const storagePath = safeClassId
    ? `classes/${safeClassId}/lessons/${safeLessonId}/${Date.now()}_${cleanFileName}`
    : `lessons/${safeLessonId}/${Date.now()}_${cleanFileName}`;

  onProgress?.(5);
  if (!firebaseStorageUnavailable) {
    try {
      const fileRef = storageRef(storage, storagePath);
      const task = uploadBytesResumable(fileRef, file, {
        contentType: file.type || 'application/octet-stream',
      });

      const url = await new Promise<string>((resolve, reject) => {
        const timeoutId = setTimeout(() => {
          try {
            task.cancel();
          } catch {
            // ignore cancel errors
          }
          reject(new Error('storage/timeout'));
        }, 3500);

        task.on(
          'state_changed',
          (snap) => {
            if (snap.totalBytes > 0) {
              const pct = Math.round((snap.bytesTransferred / snap.totalBytes) * 100);
              onProgress?.(Math.max(5, Math.min(99, pct)));
            }
          },
          (err) => {
            clearTimeout(timeoutId);
            reject(err);
          },
          async () => {
            clearTimeout(timeoutId);
            try {
              const downloadUrl = await getDownloadURL(task.snapshot.ref);
              resolve(downloadUrl);
            } catch (e) {
              reject(e);
            }
          }
        );
      });

      onProgress?.(100);
      return {
        url,
        fileName: file.name,
        fileSizeBytes: file.size,
        fileMimeType: file.type || 'application/octet-stream',
        storagePath,
      };
    } catch {
      firebaseStorageUnavailable = true;
    }
  }

  return uploadFileToFirestoreChunks({
    file,
    lessonId: safeLessonId,
    classId: safeClassId,
    scope: 'lesson',
    onProgress,
  });
}

// ==========================================
// PART B2, B4, B5, B6 — Block Visibility & Per-Student Assignment Evaluator
// ==========================================

export type SessionTimeStage = 'before_class' | 'during_class' | 'after_class';

export function getSessionStartEndUtcMs(session?: ClassSession | null): {
  startMs: number | null;
  endMs: number | null;
} {
  if (!session?.date) return { startMs: null, endMs: null };
  const startTime = (session.startTimeMmt || session.startTime || '19:00').slice(0, 5);
  const endTime = (session.endTimeMmt || '20:30').slice(0, 5);
  const startMs = Date.parse(`${session.date}T${startTime}:00+06:30`);
  let endMs = Date.parse(`${session.date}T${endTime}:00+06:30`);
  if (!Number.isNaN(startMs) && (Number.isNaN(endMs) || endMs <= startMs)) {
    endMs = startMs + (Number(session.durationHours) || 1.5) * 3600 * 1000;
  }
  return {
    startMs: Number.isNaN(startMs) ? null : startMs,
    endMs: Number.isNaN(endMs) ? null : endMs,
  };
}

export function getCurrentSessionStage(
  session?: ClassSession | null,
  nowMs?: number | string,
  _extra?: string
): SessionTimeStage {
  if (!session) return 'after_class';
  if (session.status === 'Completed') return 'after_class';
  if (session.status === 'Live') return 'during_class';
  const effectiveNowMs = typeof nowMs === 'number' ? nowMs : Date.now();
  const { startMs, endMs } = getSessionStartEndUtcMs(session);
  if (startMs === null || endMs === null) return 'before_class';
  // Consider "during_class" starting 15 minutes before startMs through endMs
  if (effectiveNowMs < startMs - 15 * 60 * 1000) return 'before_class';
  if (effectiveNowMs <= endMs) return 'during_class';
  return 'after_class';
}

export function formatSessionOpenTimeForStudent(
  sessionOrObj:
    | ClassSession
    | string
    | null
    | undefined
    | {
        session?: ClassSession | null;
        sessionDateIso?: string;
        sessionStartTimeMmt?: string;
        sessionStartTimeUtc?: string;
        studentTimeZone?: string;
        schoolTimeZone?: string;
        stageLabel?: string;
        window?: BlockVisibilityWindow;
      },
  stageLabelOrTz?: string,
  studentTimeZoneArg?: string,
  extraStageArg?: string,
  extraWindowArg?: string
): string {
  let session: ClassSession | null | undefined = null;
  let rawStage = stageLabelOrTz || extraStageArg || extraWindowArg || 'before class';
  let studentTimeZone = studentTimeZoneArg;

  if (typeof sessionOrObj === 'string') {
    session = stageLabelOrTz
      ? ({
          id: 'preview',
          classId: '',
          className: '',
          levelId: '',
          teacherIds: [],
          studentIds: [],
          date: stageLabelOrTz,
          startTimeMmt: studentTimeZoneArg || '19:00',
          endTimeMmt: '20:30',
          durationHours: 1.5,
          topic: '',
          status: 'Scheduled',
        } as ClassSession)
      : null;
    studentTimeZone = extraStageArg || 'Asia/Yangon';
    rawStage = extraWindowArg || 'before class';
  } else if (
    sessionOrObj &&
    typeof sessionOrObj === 'object' &&
    !('classId' in sessionOrObj) &&
    ('sessionDateIso' in sessionOrObj || 'session' in sessionOrObj || 'window' in sessionOrObj)
  ) {
    session = sessionOrObj.session || (sessionOrObj.sessionDateIso
      ? ({
          id: 'preview',
          classId: '',
          className: '',
          levelId: '',
          teacherIds: [],
          studentIds: [],
          date: sessionOrObj.sessionDateIso,
          startTimeMmt: sessionOrObj.sessionStartTimeMmt || '19:00',
          endTimeMmt: '20:30',
          durationHours: 1.5,
          topic: '',
          status: 'Scheduled',
        } as ClassSession)
      : null);
    rawStage = sessionOrObj.stageLabel || sessionOrObj.window || rawStage;
    studentTimeZone = sessionOrObj.studentTimeZone || studentTimeZone;
  } else {
    session = sessionOrObj as ClassSession | null | undefined;
    // Handle case where 2nd arg is actually a timezone like "Asia/Yangon"
    if (stageLabelOrTz && stageLabelOrTz.includes('/')) {
      studentTimeZone = stageLabelOrTz;
      rawStage = extraStageArg || 'before class';
    }
  }

  const normalizedStage: 'before class' | 'during class' | 'after class' =
    rawStage === 'after_class' || rawStage === 'after class'
      ? 'after class'
      : rawStage === 'during_class' || rawStage === 'during class'
        ? 'during class'
        : 'before class';

  if (!session?.date) {
    return `Opens ${normalizedStage}`;
  }
  const { startMs, endMs } = getSessionStartEndUtcMs(session);
  const targetMs = normalizedStage === 'after class' ? endMs || startMs : startMs;
  if (!targetMs) {
    return `Opens ${normalizedStage} on ${session.date}`;
  }
  try {
    const tz = studentTimeZone || Intl.DateTimeFormat().resolvedOptions().timeZone || 'Asia/Yangon';
    const dt = new Date(targetMs);
    const datePart = new Intl.DateTimeFormat('en-GB', {
      weekday: 'short',
      day: 'numeric',
      month: 'short',
      timeZone: tz,
    }).format(dt);
    const timePart = new Intl.DateTimeFormat('en-US', {
      hour: 'numeric',
      minute: '2-digit',
      hour12: true,
      timeZone: tz,
    })
      .format(dt)
      .toLowerCase();
    return `Opens ${normalizedStage} on ${datePart}, ${timePart} (your time)`;
  } catch {
    return `Opens ${normalizedStage} on ${session.date} (${session.startTimeMmt} MMT)`;
  }
}

export interface BlockStudentVisibilityResult {
  /** Should the student know this block exists or see it at all? False for teacher_note, hidden, or other-student extras */
  assignedToStudent: boolean;
  /** Is the block open right now for the student to view/interact with? */
  visibleNow: boolean;
  visible: boolean;
  /** If assignedToStudent && !visibleNow, explains when it opens (e.g. "Opens after class on Mon 7 Dec, 8:30 pm (your time)") */
  lockedMessage?: string;
  lockedReason?: string;
  effectiveWindow: BlockVisibilityWindow;
  requiredWindow?: 'before_class' | 'during_class' | 'after_class';
}

export function evaluateBlockVisibilityForStudent(
  paramsOrBlock:
    | LessonBlock
    | {
        block: LessonBlock;
        session?: ClassSession | null;
        studentUid?: string;
        studentTimeZone?: string;
        simulatedStage?: SessionTimeStage;
        sessionStage?: SessionTimeStage;
        nowMs?: number;
      },
  studentUidArg?: string,
  sessionStageArg?: SessionTimeStage
): BlockStudentVisibilityResult {
  const normalizedParams =
    'block' in paramsOrBlock
      ? paramsOrBlock
      : {
          block: paramsOrBlock,
          studentUid: studentUidArg,
          sessionStage: sessionStageArg,
        };
  const {
    block,
    session,
    studentUid = '',
    studentTimeZone,
    simulatedStage,
    sessionStage,
    nowMs = Date.now(),
  } = normalizedParams;

  // Teacher notes are NEVER shown to students
  if (block.type === 'teacher_note') {
    return {
      assignedToStudent: false,
      visibleNow: false,
      visible: false,
      effectiveWindow: 'hidden',
    };
  }

  const windowMode: BlockVisibilityWindow = block.visibilityWindow || 'always';

  // Hidden blocks are NEVER shown to students
  if (windowMode === 'hidden') {
    return {
      assignedToStudent: false,
      visibleNow: false,
      visible: false,
      effectiveWindow: 'hidden',
    };
  }

  // Per-student assignment filter (B4)
  if (block.assignTo === 'chosen_students') {
    const allowedIds = block.assignedStudentIds || [];
    if (studentUid && !allowedIds.includes(studentUid)) {
      return {
        assignedToStudent: false,
        visibleNow: false,
        visible: false,
        effectiveWindow: windowMode,
      };
    }
  }

  const currentStage: SessionTimeStage =
    simulatedStage || sessionStage || getCurrentSessionStage(session, nowMs);

  if (windowMode === 'always' || windowMode === 'before_class') {
    return {
      assignedToStudent: true,
      visibleNow: true,
      visible: true,
      effectiveWindow: windowMode,
      requiredWindow: windowMode === 'before_class' ? 'before_class' : undefined,
    };
  }

  if (windowMode === 'during_class') {
    if (currentStage === 'during_class' || currentStage === 'after_class') {
      return {
        assignedToStudent: true,
        visibleNow: true,
        visible: true,
        effectiveWindow: windowMode,
        requiredWindow: 'during_class',
      };
    }
    const msg = formatSessionOpenTimeForStudent(session, 'during class', studentTimeZone);
    return {
      assignedToStudent: true,
      visibleNow: false,
      visible: false,
      lockedMessage: msg,
      lockedReason: msg,
      effectiveWindow: windowMode,
      requiredWindow: 'during_class',
    };
  }

  if (windowMode === 'after_class') {
    if (currentStage === 'after_class') {
      return {
        assignedToStudent: true,
        visibleNow: true,
        visible: true,
        effectiveWindow: windowMode,
        requiredWindow: 'after_class',
      };
    }
    const msg = formatSessionOpenTimeForStudent(session, 'after class', studentTimeZone);
    return {
      assignedToStudent: true,
      visibleNow: false,
      visible: false,
      lockedMessage: msg,
      lockedReason: msg,
      effectiveWindow: windowMode,
      requiredWindow: 'after_class',
    };
  }

  return {
    assignedToStudent: true,
    visibleNow: true,
    visible: true,
    effectiveWindow: windowMode,
    requiredWindow: windowMode,
  };
}

/**
 * Computes a diff between Master lesson blocks and a customised Class lesson's blocks
 * so the teacher/owner can preview changes before clicking "Update from master".
 */
export function computeClassLessonDiff(
  masterBlocks: LessonBlock[],
  classBlocks: LessonBlock[]
): {
  added: LessonBlock[];
  updated: Array<{ master: LessonBlock; current: LessonBlock }>;
  keptClassOnly: LessonBlock[];
  mergedBlocks: LessonBlock[];
  addedInMaster: string[];
  modifiedInMaster: string[];
  removedInMaster: string[];
} {
  const cleanMaster = (masterBlocks || []).filter((b) => b.type !== 'teacher_note');
  const cleanClass = (classBlocks || []).filter((b) => b.type !== 'teacher_note');

  const classById = new Map<string, LessonBlock>();
  for (const cb of cleanClass) {
    classById.set(cb.id, cb);
  }
  const masterIds = new Set(cleanMaster.map((b) => b.id));

  const added: LessonBlock[] = [];
  const updated: Array<{ master: LessonBlock; current: LessonBlock }> = [];
  const mergedBlocks: LessonBlock[] = [];

  for (const mb of cleanMaster) {
    const existing = classById.get(mb.id);
    if (!existing) {
      added.push(mb);
      mergedBlocks.push({ ...mb });
    } else {
      const masterSignature = JSON.stringify({
        title: mb.title,
        text: mb.text,
        url: mb.url,
        goals: mb.goals,
        vocabItems: mb.vocabItems,
        grammarForm: mb.grammarForm,
        grammarMeaning: mb.grammarMeaning,
        quizId: mb.quizId,
      });
      const currentSignature = JSON.stringify({
        title: existing.title,
        text: existing.text,
        url: existing.url,
        goals: existing.goals,
        vocabItems: existing.vocabItems,
        grammarForm: existing.grammarForm,
        grammarMeaning: existing.grammarMeaning,
        quizId: existing.quizId,
      });
      if (masterSignature !== currentSignature) {
        updated.push({ master: mb, current: existing });
      }
      // Preserve class-level visibilityWindow and assignTo/assignedStudentIds while pulling master content
      mergedBlocks.push({
        ...mb,
        visibilityWindow: existing.visibilityWindow || mb.visibilityWindow,
        assignTo: existing.assignTo || mb.assignTo,
        assignedStudentIds: existing.assignedStudentIds || mb.assignedStudentIds,
      });
    }
  }

  // Keep any extra blocks the teacher added specifically for this class (including per-student extras)
  const keptClassOnly: LessonBlock[] = [];
  for (const cb of cleanClass) {
    if (!masterIds.has(cb.id)) {
      keptClassOnly.push(cb);
      mergedBlocks.push({ ...cb });
    }
  }

  const normalizedMerged = mergedBlocks.map((b, idx) => ({ ...b, order: idx + 1 }));
  return {
    added,
    updated,
    keptClassOnly,
    mergedBlocks: normalizedMerged,
    addedInMaster: added.map((b) => b.title || b.type),
    modifiedInMaster: updated.map((u) => u.master.title || u.master.type),
    removedInMaster: keptClassOnly.map((b) => b.title || b.type),
  };
}


