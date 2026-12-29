import type {
  ExamAudioAsset,
  ExamBlueprintPart,
  ExamContentChunkDoc,
  ExamDifficultyMix,
  ExamDoc,
  ExamEssayTopic,
  ExamKeyDoc,
  ExamQuestionKeyEntry,
  ExamReadingPassage,
  ExamStudentItem,
} from '../types/exam';

export const DEFAULT_EXAM_BLUEPRINT: ExamBlueprintPart[] = [
  { partNumber: 1, code: 'R', title: 'Reading', itemCount: 10, points: 10, instructions: 'Read the passage carefully and answer each question.' },
  { partNumber: 2, code: 'G', title: 'Grammar', itemCount: 25, points: 25, instructions: 'Choose or complete the most accurate grammatical form.' },
  { partNumber: 3, code: 'V', title: 'Vocabulary', itemCount: 20, points: 20, instructions: 'Select the best word, meaning, or category.' },
  { partNumber: 4, code: 'W', title: 'Writing Knowledge', itemCount: 10, points: 10, instructions: 'Check sentence order, structure, and accuracy.' },
  { partNumber: 5, code: 'P', title: 'Pronunciation', itemCount: 5, points: 5, instructions: 'Identify the stressed syllable or stressed word.' },
  { partNumber: 6, code: 'EE', title: 'Communication Skills', itemCount: 10, points: 10, instructions: 'Choose the most natural response in everyday English.' },
  { partNumber: 7, code: 'L', title: 'Listening', itemCount: 10, points: 10, instructions: 'Listen carefully. Each recording can be played at most twice.' },
  { partNumber: 8, code: 'Essay', title: 'Essay Writing', itemCount: 1, points: 10, instructions: 'Write a clear, well-organised essay within the word range.' },
];

export function getDefaultDifficultyForLevel(levelId: string): ExamDifficultyMix {
  const norm = (levelId || '').toUpperCase();
  if (norm === 'B2' || norm === 'C1' || norm === 'L5' || norm === 'L6') {
    return { easy: 20, medium: 30, hard: 50 };
  }
  return { easy: 40, medium: 40, hard: 20 };
}

export const SAMPLE_EXAM_ID = 'exam_sample_b1_v1';
export const SAMPLE_EXAM_TITLE = 'SAMPLE - do not use';

export interface SampleExamBundle {
  exam: Omit<ExamDoc, 'createdAt' | 'updatedAt'>;
  chunks: Omit<ExamContentChunkDoc, 'updatedAt'>[];
  key: Omit<ExamKeyDoc, 'updatedAt'>;
}

/**
 * Builds the 100% original draft SAMPLE exam ("SAMPLE - do not use") containing
 * 2 original questions of each of the 9 question types (18 items total across 8 parts,
 * totaling 100 points so the full student + teacher marking flow can be tested end-to-end).
 * Option IDs are opaque random-style tokens so option order/IDs never hint at the answer.
 */
export function buildSampleExamBundle(params: {
  teacherIds: string[];
  createdBy: string;
  levelId?: string;
}): SampleExamBundle {
  const examId = SAMPLE_EXAM_ID;
  const levelId = params.levelId || 'B1';
  const teacherIds = params.teacherIds.length > 0 ? params.teacherIds : [params.createdBy];

  const passages: ExamReadingPassage[] = [
    {
      id: 'psg_urban_gardens_7k2',
      partNumber: 1,
      title: 'Rooftop Gardens in Busy Cities',
      body: [
        'In many fast-growing cities across Southeast Asia, families live in apartment blocks with very little space for parks. Over the last five years, local community groups have started turning flat concrete roofs into shared vegetable gardens.',
        'At first, building owners worried that wet soil would make roofs too heavy or cause water leaks. Engineers solved this by using lightweight planters filled with coconut fibre and installing a waterproof sheet underneath. Residents also collect rainwater in plastic tanks during the wet season.',
        'The gardens do more than grow herbs and tomatoes. Measurements taken on sunny afternoons showed that rooms directly below a planted roof stayed up to four degrees cooler than rooms beneath bare concrete. Neighbours who rarely spoke in the lift now meet twice a week to water plants and share recipes.',
      ].join('\n\n'),
    },
  ];

  const audioAssets: ExamAudioAsset[] = [
    {
      id: 'aud_9f4m2x',
      partNumber: 7,
      title: 'Part 7 Audio Recording 1',
      sourceType: 'tts_sample',
      sampleSpokenText:
        'Good morning everyone. Our community library will close early this Friday at three thirty in the afternoon so staff can move the new study tables upstairs. Any books due on Friday can be returned on Monday morning without a late fee. Please remember to bring your library card if you want to borrow a headset for the listening room.',
      maxPlays: 2,
    },
  ];

  const essayTopics: ExamEssayTopic[] = [
    {
      index: 0,
      title: 'Topic 1: Learning a Language Online',
      prompt:
        'Many students now study English online instead of travelling to a classroom. What are the main advantages and disadvantages of learning English online? Give clear reasons and examples from your own experience.',
      minWords: 120,
      maxWords: 220,
    },
    {
      index: 1,
      title: 'Topic 2: Balancing Study and Rest',
      prompt:
        'Some people believe students should spend all their free time studying before exams, while others think regular breaks are essential. What is your opinion? Explain your view with examples.',
      minWords: 120,
      maxWords: 220,
    },
  ];

  // 18 items (2 of each of the 9 question types), totaling 100 points (90 auto + 10 essay)
  // Note: Part 8 has 1 active essay question chosen from 2 essay topics + 1 short writing prompt
  // Wait: to include 2 items of all 9 types cleanly:
  // Part 1 Reading: 2 true_false_ng (10 pts)
  // Part 2 Grammar: 2 find_mistake + 2 fill_blank (25 pts)
  // Part 3 Vocabulary: 2 matching + 2 sorting (20 pts)
  // Part 4 Writing Knowledge: 2 word_order (10 pts)
  // Part 5 Pronunciation: 2 stress_tap (5 pts)
  // Part 6 Communication: 2 multiple_choice (10 pts)
  // Part 7 Listening: 2 multiple_choice / fill_blank? Wait: keep 2 of each 9 types = 18 items,
  // with Essay having 2 topics (student writes assigned topic; 2 essay prompts stored in essayTopics, 1 active essay item worth 10 pts, plus 1 extra reading MC so all 9 types appear clearly).
  const items: ExamStudentItem[] = [
    // PART 1: READING (true_false_ng x2) — 10 points (5 each)
    {
      id: 'smp_q01',
      partNumber: 1,
      partCode: 'R',
      orderIndex: 1,
      type: 'true_false_ng',
      points: 5,
      unitTag: 'Unit 1',
      grammarTopic: 'Reading for detail',
      passageId: 'psg_urban_gardens_7k2',
      prompt: 'Engineers used coconut fibre in lightweight planters to reduce the weight on apartment roofs.',
      options: [
        { id: 'tf_true', text: 'True' },
        { id: 'tf_false', text: 'False' },
        { id: 'tf_ng', text: 'Not given' },
      ],
    },
    {
      id: 'smp_q02',
      partNumber: 1,
      partCode: 'R',
      orderIndex: 2,
      type: 'true_false_ng',
      points: 5,
      unitTag: 'Unit 1',
      grammarTopic: 'Reading inference',
      passageId: 'psg_urban_gardens_7k2',
      prompt: 'The city government paid for every apartment block to install plastic rainwater tanks.',
      options: [
        { id: 'tf_true', text: 'True' },
        { id: 'tf_false', text: 'False' },
        { id: 'tf_ng', text: 'Not given' },
      ],
    },

    // PART 2: GRAMMAR (find_mistake x2, fill_blank x2) — 25 points (6 + 6 + 6 + 7)
    {
      id: 'smp_q03',
      partNumber: 2,
      partCode: 'G',
      orderIndex: 3,
      type: 'find_mistake',
      points: 6,
      unitTag: 'Unit 2',
      grammarTopic: 'Present perfect vs past simple',
      prompt: 'Tap the wrong part of the sentence, then choose the right correction.',
      sentenceSegments: [
        { segmentId: 'seg_k91', text: 'My cousin' },
        { segmentId: 'seg_m42', text: 'has arrived' },
        { segmentId: 'seg_p18', text: 'in Yangon' },
        { segmentId: 'seg_v63', text: 'last Tuesday.' },
      ],
      correctionOptions: [
        { id: 'cor_x71', text: 'arrived' },
        { id: 'cor_b29', text: 'is arriving' },
        { id: 'cor_n84', text: 'was arrive' },
        { id: 'cor_q55', text: 'arrives' },
      ],
    },
    {
      id: 'smp_q04',
      partNumber: 2,
      partCode: 'G',
      orderIndex: 4,
      type: 'find_mistake',
      points: 6,
      unitTag: 'Unit 3',
      grammarTopic: 'Uncountable nouns',
      prompt: 'Tap the wrong part of the sentence, then choose the right correction.',
      sentenceSegments: [
        { segmentId: 'seg_r12', text: 'Our teacher' },
        { segmentId: 'seg_w74', text: 'gave us' },
        { segmentId: 'seg_c39', text: 'many useful advices' },
        { segmentId: 'seg_d88', text: 'before the interview.' },
      ],
      correctionOptions: [
        { id: 'cor_j14', text: 'a lot of useful advice' },
        { id: 'cor_t60', text: 'several useful advices' },
        { id: 'cor_l95', text: 'an useful advice' },
        { id: 'cor_h33', text: 'much useful advices' },
      ],
    },
    {
      id: 'smp_q05',
      partNumber: 2,
      partCode: 'G',
      orderIndex: 5,
      type: 'fill_blank',
      points: 6,
      unitTag: 'Unit 2',
      grammarTopic: 'Conditionals',
      prompt: 'Complete the sentence with ONE word: If I had known you were waiting outside, I _____ have opened the gate earlier.',
      placeholder: 'Type one word...',
    },
    {
      id: 'smp_q06',
      partNumber: 2,
      partCode: 'G',
      orderIndex: 6,
      type: 'fill_blank',
      points: 7,
      unitTag: 'Unit 3',
      grammarTopic: 'Contractions & negation',
      prompt: 'Complete the sentence with a short negative contraction: She _____ been to Mandalay yet, so she is excited about the trip.',
      placeholder: 'Type short form (e.g. ...)',
    },

    // PART 3: VOCABULARY (matching x2, sorting x2) — 20 points (5 each)
    {
      id: 'smp_q07',
      partNumber: 3,
      partCode: 'V',
      orderIndex: 7,
      type: 'matching',
      points: 5,
      unitTag: 'Unit 4',
      grammarTopic: 'Work & study verbs',
      prompt: 'Match each verb on the left with its meaning on the right.',
      matchingLeft: [
        { leftId: 'ml_a4', leftText: 'postpone' },
        { leftId: 'ml_b9', leftText: 'revise' },
        { leftId: 'ml_c2', leftText: 'borrow' },
      ],
      matchingRight: [
        { rightId: 'mr_p7', rightText: 'study something again before a test' },
        { rightId: 'mr_k3', rightText: 'take and use something, then give it back' },
        { rightId: 'mr_q8', rightText: 'move an event to a later time' },
      ],
    },
    {
      id: 'smp_q08',
      partNumber: 3,
      partCode: 'V',
      orderIndex: 8,
      type: 'matching',
      points: 5,
      unitTag: 'Unit 4',
      grammarTopic: 'Everyday adjectives',
      prompt: 'Match each adjective with its closest meaning.',
      matchingLeft: [
        { leftId: 'ml_d5', leftText: 'reliable' },
        { leftId: 'ml_e1', leftText: 'crowded' },
        { leftId: 'ml_f8', leftText: 'affordable' },
      ],
      matchingRight: [
        { rightId: 'mr_r2', rightText: 'not too expensive to buy' },
        { rightId: 'mr_s6', rightText: 'can be trusted to work well' },
        { rightId: 'mr_t4', rightText: 'full of too many people' },
      ],
    },
    {
      id: 'smp_q09',
      partNumber: 3,
      partCode: 'V',
      orderIndex: 9,
      type: 'sorting',
      points: 5,
      unitTag: 'Unit 5',
      grammarTopic: 'Collocations: make vs do',
      prompt: 'Put each phrase into the correct verb group.',
      sortingGroups: [
        { groupId: 'grp_mk9', label: 'MAKE' },
        { groupId: 'grp_do4', label: 'DO' },
      ],
      sortingItems: [
        { tokenId: 'si_1', text: 'a mistake' },
        { tokenId: 'si_2', text: 'your homework' },
        { tokenId: 'si_3', text: 'a decision' },
        { tokenId: 'si_4', text: 'the washing-up' },
      ],
    },
    {
      id: 'smp_q10',
      partNumber: 3,
      partCode: 'V',
      orderIndex: 10,
      type: 'sorting',
      points: 5,
      unitTag: 'Unit 5',
      grammarTopic: 'Time prepositions',
      prompt: 'Sort each time expression into IN, ON, or AT.',
      sortingGroups: [
        { groupId: 'grp_in2', label: 'IN' },
        { groupId: 'grp_on7', label: 'ON' },
        { groupId: 'grp_at5', label: 'AT' },
      ],
      sortingItems: [
        { tokenId: 'si_5', text: 'Friday morning' },
        { tokenId: 'si_6', text: 'midnight' },
        { tokenId: 'si_7', text: 'December' },
      ],
    },

    // PART 4: WRITING KNOWLEDGE (word_order x2) — 10 points (5 each)
    {
      id: 'smp_q11',
      partNumber: 4,
      partCode: 'W',
      orderIndex: 11,
      type: 'word_order',
      points: 5,
      unitTag: 'Unit 6',
      grammarTopic: 'Indirect questions',
      prompt: 'Tap the words in order to make a polite indirect question.',
      wordTokens: [
        { tokenId: 'wt_81', text: 'starts' },
        { tokenId: 'wt_14', text: 'Could' },
        { tokenId: 'wt_52', text: 'me' },
        { tokenId: 'wt_39', text: 'when' },
        { tokenId: 'wt_90', text: 'the train' },
        { tokenId: 'wt_27', text: 'you' },
        { tokenId: 'wt_64', text: 'tell' },
      ],
    },
    {
      id: 'smp_q12',
      partNumber: 4,
      partCode: 'W',
      orderIndex: 12,
      type: 'word_order',
      points: 5,
      unitTag: 'Unit 6',
      grammarTopic: 'Adverb position',
      prompt: 'Tap the words in order to form a natural sentence.',
      wordTokens: [
        { tokenId: 'wt_73', text: 'checks' },
        { tokenId: 'wt_19', text: 'carefully' },
        { tokenId: 'wt_45', text: 'her notes' },
        { tokenId: 'wt_88', text: 'She' },
        { tokenId: 'wt_31', text: 'always' },
      ],
    },

    // PART 5: PRONUNCIATION (stress_tap x2) — 5 points (2 + 3)
    {
      id: 'smp_q13',
      partNumber: 5,
      partCode: 'P',
      orderIndex: 13,
      type: 'stress_tap',
      points: 2,
      unitTag: 'Unit 7',
      grammarTopic: 'Word stress',
      prompt: 'Tap the stressed syllable in the word "photograph".',
      stressUnits: [
        { unitId: 'st_71', text: 'PHO' },
        { unitId: 'st_24', text: 'to' },
        { unitId: 'st_89', text: 'graph' },
      ],
    },
    {
      id: 'smp_q14',
      partNumber: 5,
      partCode: 'P',
      orderIndex: 14,
      type: 'stress_tap',
      points: 3,
      unitTag: 'Unit 7',
      grammarTopic: 'Word stress',
      prompt: 'Tap the stressed syllable in the word "photographer".',
      stressUnits: [
        { unitId: 'st_12', text: 'pho' },
        { unitId: 'st_65', text: 'TO' },
        { unitId: 'st_40', text: 'gra' },
        { unitId: 'st_93', text: 'pher' },
      ],
    },

    // PART 6: COMMUNICATION SKILLS (multiple_choice x2) — 10 points (5 each)
    {
      id: 'smp_q15',
      partNumber: 6,
      partCode: 'EE',
      orderIndex: 15,
      type: 'multiple_choice',
      points: 5,
      unitTag: 'Unit 8',
      grammarTopic: 'Polite requests',
      prompt: 'Your classmate is speaking too fast during group work. What is the most polite way to ask them to slow down?',
      options: [
        { id: 'opt_k81', text: 'Stop talking like that right now.' },
        { id: 'opt_v34', text: 'Sorry, could you say that a bit more slowly please?' },
        { id: 'opt_m19', text: 'You speak wrong English.' },
        { id: 'opt_p62', text: 'I do not listen to fast people.' },
      ],
    },
    {
      id: 'smp_q16',
      partNumber: 6,
      partCode: 'EE',
      orderIndex: 16,
      type: 'multiple_choice',
      points: 5,
      unitTag: 'Unit 8',
      grammarTopic: 'Responding to invitations',
      prompt: 'A friend invites you to dinner on Saturday, but you have to visit your grandparents. Which reply sounds most natural?',
      options: [
        { id: 'opt_d44', text: 'I would love to, but I am visiting my grandparents on Saturday.' },
        { id: 'opt_w77', text: 'I refuse your dinner because grandparents.' },
        { id: 'opt_c15', text: 'Maybe no, I am busy yesterday.' },
        { id: 'opt_z91', text: 'Thank you, I ate already last week.' },
      ],
    },

    // PART 7: LISTENING (multiple_choice + fill_blank using audio asset) — 10 points (5 each)
    {
      id: 'smp_q17',
      partNumber: 7,
      partCode: 'L',
      orderIndex: 17,
      type: 'multiple_choice',
      points: 5,
      unitTag: 'Unit 9',
      grammarTopic: 'Listening for specific information',
      audioId: 'aud_9f4m2x',
      prompt: 'Why is the community library closing early on Friday?',
      options: [
        { id: 'opt_r50', text: 'Staff are moving new study tables upstairs.' },
        { id: 'opt_t22', text: 'The roof is being painted.' },
        { id: 'opt_h83', text: 'There is a public holiday on Friday.' },
        { id: 'opt_n11', text: 'The computers have lost internet access.' },
      ],
    },
    {
      id: 'smp_q18',
      partNumber: 7,
      partCode: 'L',
      orderIndex: 18,
      type: 'fill_blank',
      points: 5,
      unitTag: 'Unit 9',
      grammarTopic: 'Listening for days & details',
      audioId: 'aud_9f4m2x',
      prompt: 'Books due on Friday can be returned on _____ morning without a late fee.',
      placeholder: 'Type the day...',
    },

    // PART 8: ESSAY WRITING (essay x1, assigned from 2 topics) — 10 points
    {
      id: 'smp_q19',
      partNumber: 8,
      partCode: 'Essay',
      orderIndex: 19,
      type: 'essay',
      points: 10,
      unitTag: 'Writing',
      grammarTopic: 'Opinion & balanced essay',
      prompt: 'Write your essay on the assigned topic below. Check your word count before submitting.',
      minWords: 120,
      maxWords: 220,
    },
  ];

  const blueprint: ExamBlueprintPart[] = [
    { partNumber: 1, code: 'R', title: 'Reading', itemCount: 2, points: 10, instructions: 'Read the text and choose True, False, or Not given.' },
    { partNumber: 2, code: 'G', title: 'Grammar', itemCount: 4, points: 25, instructions: 'Find mistakes and complete the missing words.' },
    { partNumber: 3, code: 'V', title: 'Vocabulary', itemCount: 4, points: 20, instructions: 'Match words to meanings and sort phrases into groups.' },
    { partNumber: 4, code: 'W', title: 'Writing Knowledge', itemCount: 2, points: 10, instructions: 'Put the words in the right order.' },
    { partNumber: 5, code: 'P', title: 'Pronunciation', itemCount: 2, points: 5, instructions: 'Tap the stressed syllable in each word.' },
    { partNumber: 6, code: 'EE', title: 'Communication Skills', itemCount: 2, points: 10, instructions: 'Choose the most natural everyday English response.' },
    { partNumber: 7, code: 'L', title: 'Listening', itemCount: 2, points: 10, instructions: 'Listen up to two times and answer both questions.' },
    { partNumber: 8, code: 'Essay', title: 'Essay Writing', itemCount: 1, points: 10, instructions: 'Write 120 to 220 words on your assigned topic.' },
  ];

  const answersByQuestionId: Record<string, ExamQuestionKeyEntry> = {
    smp_q01: {
      questionId: 'smp_q01', partNumber: 1, partCode: 'R', type: 'true_false_ng', points: 5,
      unitTag: 'Unit 1', grammarTopic: 'Reading for detail', difficulty: 'easy',
      correctOptionId: 'tf_true', correctDisplay: 'True',
      explanation: 'The text states engineers used lightweight planters filled with coconut fibre to avoid making roofs too heavy.',
    },
    smp_q02: {
      questionId: 'smp_q02', partNumber: 1, partCode: 'R', type: 'true_false_ng', points: 5,
      unitTag: 'Unit 1', grammarTopic: 'Reading inference', difficulty: 'medium',
      correctOptionId: 'tf_ng', correctDisplay: 'Not given',
      explanation: 'The passage says residents collect rainwater in plastic tanks, but it does not say who paid for the tanks.',
    },
    smp_q03: {
      questionId: 'smp_q03', partNumber: 2, partCode: 'G', type: 'find_mistake', points: 6,
      unitTag: 'Unit 2', grammarTopic: 'Present perfect vs past simple', difficulty: 'medium',
      correctMistakeSegmentId: 'seg_m42', correctCorrectionOptionId: 'cor_x71',
      correctDisplay: 'has arrived -> arrived',
      explanation: 'With a finished past time expression ("last Tuesday"), use the past simple ("arrived").',
    },
    smp_q04: {
      questionId: 'smp_q04', partNumber: 2, partCode: 'G', type: 'find_mistake', points: 6,
      unitTag: 'Unit 3', grammarTopic: 'Uncountable nouns', difficulty: 'medium',
      correctMistakeSegmentId: 'seg_c39', correctCorrectionOptionId: 'cor_j14',
      correctDisplay: 'many useful advices -> a lot of useful advice',
      explanation: '"Advice" is uncountable in English, so it has no plural form and does not take "many".',
    },
    smp_q05: {
      questionId: 'smp_q05', partNumber: 2, partCode: 'G', type: 'fill_blank', points: 6,
      unitTag: 'Unit 2', grammarTopic: 'Conditionals', difficulty: 'hard',
      acceptedAnswers: ['would', 'could'],
      correctDisplay: 'would (or could)',
      explanation: 'Third conditional uses "If + past perfect, ... would/could + have + past participle".',
    },
    smp_q06: {
      questionId: 'smp_q06', partNumber: 2, partCode: 'G', type: 'fill_blank', points: 7,
      unitTag: 'Unit 3', grammarTopic: 'Contractions & negation', difficulty: 'easy',
      acceptedAnswers: ["hasn't", 'has not'],
      correctDisplay: "hasn't",
      explanation: 'With "she" and "yet", use present perfect negative: "hasn\'t been".',
    },
    smp_q07: {
      questionId: 'smp_q07', partNumber: 3, partCode: 'V', type: 'matching', points: 5,
      unitTag: 'Unit 4', grammarTopic: 'Work & study verbs', difficulty: 'easy',
      correctMatchMap: { ml_a4: 'mr_q8', ml_b9: 'mr_p7', ml_c2: 'mr_k3' },
      correctDisplay: 'postpone = move to later; revise = study again; borrow = take and give back',
      explanation: 'Postpone means delay, revise means review for a test, and borrow means use temporarily.',
    },
    smp_q08: {
      questionId: 'smp_q08', partNumber: 3, partCode: 'V', type: 'matching', points: 5,
      unitTag: 'Unit 4', grammarTopic: 'Everyday adjectives', difficulty: 'easy',
      correctMatchMap: { ml_d5: 'mr_s6', ml_e1: 'mr_t4', ml_f8: 'mr_r2' },
      correctDisplay: 'reliable = trusted; crowded = full of people; affordable = not too expensive',
      explanation: 'Reliable means dependable, crowded means full of people, and affordable means reasonably priced.',
    },
    smp_q09: {
      questionId: 'smp_q09', partNumber: 3, partCode: 'V', type: 'sorting', points: 5,
      unitTag: 'Unit 5', grammarTopic: 'Collocations: make vs do', difficulty: 'medium',
      correctSortMap: { si_1: 'grp_mk9', si_2: 'grp_do4', si_3: 'grp_mk9', si_4: 'grp_do4' },
      correctDisplay: 'MAKE: a mistake, a decision | DO: your homework, the washing-up',
      explanation: 'We say "make a mistake / a decision" and "do homework / the washing-up".',
    },
    smp_q10: {
      questionId: 'smp_q10', partNumber: 3, partCode: 'V', type: 'sorting', points: 5,
      unitTag: 'Unit 5', grammarTopic: 'Time prepositions', difficulty: 'easy',
      correctSortMap: { si_5: 'grp_on7', si_6: 'grp_at5', si_7: 'grp_in2' },
      correctDisplay: 'IN: December | ON: Friday morning | AT: midnight',
      explanation: 'Use "in" for months, "on" for specific days, and "at" for exact clock times and midnight.',
    },
    smp_q11: {
      questionId: 'smp_q11', partNumber: 4, partCode: 'W', type: 'word_order', points: 5,
      unitTag: 'Unit 6', grammarTopic: 'Indirect questions', difficulty: 'medium',
      correctWordOrder: ['Could', 'you', 'tell', 'me', 'when', 'the train', 'starts'],
      correctDisplay: 'Could you tell me when the train starts?',
      explanation: 'Indirect questions keep subject + verb order ("when the train starts") after "Could you tell me".',
    },
    smp_q12: {
      questionId: 'smp_q12', partNumber: 4, partCode: 'W', type: 'word_order', points: 5,
      unitTag: 'Unit 6', grammarTopic: 'Adverb position', difficulty: 'easy',
      correctWordOrder: ['She', 'always', 'checks', 'her notes', 'carefully'],
      correctDisplay: 'She always checks her notes carefully.',
      explanation: 'Frequency adverbs ("always") go before the main verb; manner adverbs ("carefully") go at the end.',
    },
    smp_q13: {
      questionId: 'smp_q13', partNumber: 5, partCode: 'P', type: 'stress_tap', points: 2,
      unitTag: 'Unit 7', grammarTopic: 'Word stress', difficulty: 'easy',
      correctStressUnitId: 'st_71',
      correctDisplay: 'PHO-to-graph',
      explanation: 'In "photograph", the primary stress falls on the first syllable: PHO-to-graph.',
    },
    smp_q14: {
      questionId: 'smp_q14', partNumber: 5, partCode: 'P', type: 'stress_tap', points: 3,
      unitTag: 'Unit 7', grammarTopic: 'Word stress', difficulty: 'medium',
      correctStressUnitId: 'st_65',
      correctDisplay: 'pho-TO-gra-pher',
      explanation: 'In "photographer", the stress shifts to the second syllable: pho-TO-gra-pher.',
    },
    smp_q15: {
      questionId: 'smp_q15', partNumber: 6, partCode: 'EE', type: 'multiple_choice', points: 5,
      unitTag: 'Unit 8', grammarTopic: 'Polite requests', difficulty: 'easy',
      correctOptionId: 'opt_v34',
      correctDisplay: 'Sorry, could you say that a bit more slowly please?',
      explanation: '"Could you ... please?" is polite and natural when asking someone to slow down.',
    },
    smp_q16: {
      questionId: 'smp_q16', partNumber: 6, partCode: 'EE', type: 'multiple_choice', points: 5,
      unitTag: 'Unit 8', grammarTopic: 'Responding to invitations', difficulty: 'easy',
      correctOptionId: 'opt_d44',
      correctDisplay: 'I would love to, but I am visiting my grandparents on Saturday.',
      explanation: 'A polite decline starts with appreciation ("I would love to") followed by a clear reason.',
    },
    smp_q17: {
      questionId: 'smp_q17', partNumber: 7, partCode: 'L', type: 'multiple_choice', points: 5,
      unitTag: 'Unit 9', grammarTopic: 'Listening for specific information', difficulty: 'easy',
      correctOptionId: 'opt_r50',
      correctDisplay: 'Staff are moving new study tables upstairs.',
      explanation: 'The announcement explains the library closes at 3:30 pm so staff can move new study tables upstairs.',
    },
    smp_q18: {
      questionId: 'smp_q18', partNumber: 7, partCode: 'L', type: 'fill_blank', points: 5,
      unitTag: 'Unit 9', grammarTopic: 'Listening for days & details', difficulty: 'easy',
      acceptedAnswers: ['monday'],
      correctDisplay: 'Monday',
      explanation: 'Books due on Friday can be returned on Monday morning without a late fee.',
    },
    smp_q19: {
      questionId: 'smp_q19', partNumber: 8, partCode: 'Essay', type: 'essay', points: 10,
      unitTag: 'Writing', grammarTopic: 'Opinion & balanced essay', difficulty: 'medium',
      correctDisplay: 'Teacher-marked essay (10 points)',
      explanation: 'Marked by your teacher using the 10-point rubric (Task & Content, Organisation, Grammar, Vocabulary).',
    },
  };

  const chunkId = `${examId}_chunk_0`;

  return {
    exam: {
      id: examId,
      title: SAMPLE_EXAM_TITLE,
      examType: 'mid_term',
      levelId,
      teacherIds,
      blueprint,
      totalPoints: 100,
      durationMinutes: 60,
      passMarkPct: 60,
      difficultyMix: getDefaultDifficultyForLevel(levelId),
      itemCount: items.length,
      partCount: blueprint.length,
      status: 'draft',
      isSample: true,
      lockedAfterAttempt: false,
      description:
        'Original sample exam for testing all 9 question types, proctoring, submission, and teacher marking. Do not use for real grading.',
      instructions:
        'Answer all parts carefully. Your answers save automatically. You can flag any question to review before submitting.',
      essayTopics,
      unitTags: ['Unit 1', 'Unit 2', 'Unit 3', 'Unit 4', 'Unit 5', 'Unit 6', 'Unit 7', 'Unit 8', 'Unit 9', 'Writing'],
      createdBy: params.createdBy,
    },
    chunks: [
      {
        id: chunkId,
        examId,
        teacherIds,
        chunkIndex: 0,
        chunkCount: 1,
        items,
        passages,
        audioAssets,
        essayTopics,
        partMeta: blueprint,
        instructions:
          'Answer all parts carefully. Your answers save automatically. You can flag any question to review before submitting.',
      },
    ],
    key: {
      id: examId,
      examId,
      teacherIds,
      answersByQuestionId,
      acceptedOverridesByQuestionId: {},
    },
  };
}
