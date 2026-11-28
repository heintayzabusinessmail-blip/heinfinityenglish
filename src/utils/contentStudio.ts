import {
  AssessmentSection,
  ContentLessonDoc,
  ContentStatus,
  LessonBlock,
  LessonBlockType,
  LessonTemplateDoc,
  QuestionSkill,
  QuizKeyDocument,
  StudioAssessment,
  TestBlueprintDoc,
} from '../types/hq';
import { getMyanmarTodayIso, sanitizeId } from './myanmar';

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
    visibilityScope: 'all_level' | 'chosen_classes' | 'chosen_students';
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
  if (item.visibilityScope === 'chosen_classes') {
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

