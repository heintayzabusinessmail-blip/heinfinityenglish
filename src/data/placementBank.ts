import {
  FaqItem,
  LandingPageConfig,
  MessageTemplate,
  MyanmarHoliday,
  PlacementQuestion,
  PublicSiteConfig,
  TestimonialItem,
} from '../types/hq';

export const DEFAULT_PLACEMENT_QUESTIONS: PlacementQuestion[] = [
  // ================= GRAMMAR (12 questions, A1 -> C1) =================
  {
    id: 'pl_g01',
    skill: 'Grammar',
    cefrLevel: 'A1',
    prompt: 'My sister ___ in Mandalay and works as a designer.',
    options: ['live', 'lives', 'living', 'is live'],
    correctIndex: 1,
  },
  {
    id: 'pl_g02',
    skill: 'Grammar',
    cefrLevel: 'A1',
    prompt: '___ you like coffee or tea in the morning?',
    options: ['Are', 'Is', 'Do', 'Does'],
    correctIndex: 2,
  },
  {
    id: 'pl_g03',
    skill: 'Grammar',
    cefrLevel: 'A2',
    prompt: 'We ___ to Bagan last December and watched the sunrise.',
    options: ['go', 'gone', 'went', 'were go'],
    correctIndex: 2,
  },
  {
    id: 'pl_g04',
    skill: 'Grammar',
    cefrLevel: 'A2',
    prompt: 'She is much ___ at speaking English than she was six months ago.',
    options: ['confident', 'more confident', 'most confident', 'confidenter'],
    correctIndex: 1,
  },
  {
    id: 'pl_g05',
    skill: 'Grammar',
    cefrLevel: 'B1',
    prompt: 'I ___ Teacher Hein since October, and my fluency has improved a lot.',
    options: ['know', 'knew', 'have known', 'am knowing'],
    correctIndex: 2,
  },
  {
    id: 'pl_g06',
    skill: 'Grammar',
    cefrLevel: 'B1',
    prompt: 'If I ___ more free time on weekends, I would join the debate club.',
    options: ['have', 'had', 'will have', 'would have'],
    correctIndex: 1,
  },
  {
    id: 'pl_g07',
    skill: 'Grammar',
    cefrLevel: 'B1',
    prompt: 'While we ___ dinner, the electricity suddenly went out.',
    options: ['cooked', 'were cooking', 'have cooked', 'are cooking'],
    correctIndex: 1,
  },
  {
    id: 'pl_g08',
    skill: 'Grammar',
    cefrLevel: 'B2',
    prompt: 'By the time the Zoom workshop started, everyone ___ the warm-up worksheet.',
    options: ['completed', 'has completed', 'had completed', 'was completing'],
    correctIndex: 2,
  },
  {
    id: 'pl_g09',
    skill: 'Grammar',
    cefrLevel: 'B2',
    prompt: 'He apologized ___ late to the speaking mock interview.',
    options: ['to arrive', 'for arriving', 'of arriving', 'that he arrived'],
    correctIndex: 1,
  },
  {
    id: 'pl_g10',
    skill: 'Grammar',
    cefrLevel: 'B2',
    prompt: 'The new curriculum, ___ was designed for Myanmar learners, focuses on real conversation.',
    options: ['that', 'what', 'which', 'who'],
    correctIndex: 2,
  },
  {
    id: 'pl_g11',
    skill: 'Grammar',
    cefrLevel: 'C1',
    prompt: 'Not only ___ the IELTS essay on time, but she also achieved Band 8.0.',
    options: ['she finished', 'did she finish', 'she did finish', 'finished she'],
    correctIndex: 1,
  },
  {
    id: 'pl_g12',
    skill: 'Grammar',
    cefrLevel: 'C1',
    prompt: 'Had they submitted the scholarship application earlier, they ___ shortlisted by now.',
    options: ['would be', 'will be', 'were', 'had been'],
    correctIndex: 0,
  },

  // ================= VOCABULARY (10 questions, A1 -> C1) =================
  {
    id: 'pl_v01',
    skill: 'Vocabulary',
    cefrLevel: 'A1',
    prompt: 'Choose the opposite of "expensive".',
    options: ['heavy', 'cheap', 'bright', 'quiet'],
    correctIndex: 1,
  },
  {
    id: 'pl_v02',
    skill: 'Vocabulary',
    cefrLevel: 'A1',
    prompt: 'I usually ___ my homework right after dinner.',
    options: ['make', 'do', 'say', 'take'],
    correctIndex: 1,
  },
  {
    id: 'pl_v03',
    skill: 'Vocabulary',
    cefrLevel: 'A2',
    prompt: 'Please ___ me a message on Telegram when you arrive home.',
    options: ['send', 'tell', 'talk', 'speak'],
    correctIndex: 0,
  },
  {
    id: 'pl_v04',
    skill: 'Vocabulary',
    cefrLevel: 'A2',
    prompt: 'The bus was very ___ this morning, so I had to stand.',
    options: ['crowded', 'empty', 'delicious', 'polite'],
    correctIndex: 0,
  },
  {
    id: 'pl_v05',
    skill: 'Vocabulary',
    cefrLevel: 'B1',
    prompt: 'She decided to ___ a new hobby to relax after work.',
    options: ['take up', 'put off', 'look after', 'turn down'],
    correctIndex: 0,
  },
  {
    id: 'pl_v06',
    skill: 'Vocabulary',
    cefrLevel: 'B1',
    prompt: 'Which word best means "able to speak smoothly without long pauses"?',
    options: ['strict', 'fluent', 'nervous', 'temporary'],
    correctIndex: 1,
  },
  {
    id: 'pl_v07',
    skill: 'Vocabulary',
    cefrLevel: 'B2',
    prompt: 'We need to ___ a practical solution before Friday’s deadline.',
    options: ['come up with', 'get rid of', 'run out of', 'catch up on'],
    correctIndex: 0,
  },
  {
    id: 'pl_v08',
    skill: 'Vocabulary',
    cefrLevel: 'B2',
    prompt: 'Her presentation was clear, well-structured, and deeply ___.',
    options: ['persuasive', 'hesitant', 'fragile', 'redundant'],
    correctIndex: 0,
  },
  {
    id: 'pl_v09',
    skill: 'Vocabulary',
    cefrLevel: 'C1',
    prompt: 'Despite repeated setbacks, the team remained ___ and met every milestone.',
    options: ['indifferent', 'resilient', 'ambiguous', 'complacent'],
    correctIndex: 1,
  },
  {
    id: 'pl_v10',
    skill: 'Vocabulary',
    cefrLevel: 'C1',
    prompt: 'The author’s argument is weakened by several ___ assumptions.',
    options: ['unsubstantiated', 'unanimous', 'unprecedented', 'unmistakable'],
    correctIndex: 0,
  },

  // ================= READING (8 questions, A1 -> C1) =================
  {
    id: 'pl_r01',
    skill: 'Reading',
    cefrLevel: 'A1',
    passage:
      'Min Min works at a café near Sule Pagoda from Monday to Friday. On Saturdays, he attends an online English class at 7:00 PM.',
    prompt: 'When does Min Min take his English class?',
    options: ['Every morning', 'On Monday and Friday', 'On Saturday evening', 'On Sunday afternoon'],
    correctIndex: 2,
  },
  {
    id: 'pl_r02',
    skill: 'Reading',
    cefrLevel: 'A2',
    passage:
      'Notice: The Yangon Tech Library is closed this Thursday for maintenance. All borrowed books due on Thursday can be returned on Friday with no late fee.',
    prompt: 'What happens if you return a Thursday book on Friday?',
    options: ['You pay a small fine.', 'You do not pay any late fee.', 'Your membership is paused.', 'You must return it on Wednesday.'],
    correctIndex: 1,
  },
  {
    id: 'pl_r03',
    skill: 'Reading',
    cefrLevel: 'B1',
    passage:
      'Many learners memorize hundreds of English words from flashcards yet freeze during real conversations. Research shows that speaking aloud for just ten minutes a day trains your brain to retrieve phrases naturally instead of translating word by word.',
    prompt: 'According to the passage, why do some learners freeze in conversation?',
    options: [
      'They do not know enough vocabulary.',
      'They rarely practice speaking aloud in context.',
      'Flashcards always give wrong definitions.',
      'English grammar is too irregular.',
    ],
    correctIndex: 1,
  },
  {
    id: 'pl_r04',
    skill: 'Reading',
    cefrLevel: 'B1',
    passage:
      'Before moving to an international company, Kyaw Zin worried that his accent would hold him back. His manager told him that clear pronunciation and organized ideas matter far more than sounding like a native speaker.',
    prompt: 'What did Kyaw Zin’s manager emphasize?',
    options: [
      'Imitating a British accent strictly',
      'Speaking as fast as possible',
      'Clarity and well-structured ideas',
      'Avoiding group meetings',
    ],
    correctIndex: 2,
  },
  {
    id: 'pl_r05',
    skill: 'Reading',
    cefrLevel: 'B2',
    passage:
      'Remote work has expanded career options for graduates across Myanmar, allowing engineers and designers in Taunggyi or Mandalay to collaborate with teams worldwide. However, asynchronous communication demands concise written English so that colleagues across time zones never misinterpret priorities.',
    prompt: 'What challenge of remote work does the author highlight?',
    options: [
      'Lack of engineering talent outside Yangon',
      'The need for clear, concise written communication across time zones',
      'High travel expenses for international meetings',
      'Difficulty finding free video call software',
    ],
    correctIndex: 1,
  },
  {
    id: 'pl_r06',
    skill: 'Reading',
    cefrLevel: 'B2',
    passage:
      'In small-cohort classes capped at twelve learners, every student gets meaningful airtime. Rather than passively listening to a lecture, participants debate real scenarios, receive immediate pronunciation coaching, and track measurable progress week by week.',
    prompt: 'What is the main benefit of capping class size at twelve students?',
    options: [
      'Classes finish in half the usual time.',
      'Students never have to write homework.',
      'Every learner gets active speaking time and direct feedback.',
      'Teachers do not need to prepare slides.',
    ],
    correctIndex: 2,
  },
  {
    id: 'pl_r07',
    skill: 'Reading',
    cefrLevel: 'C1',
    passage:
      'While automated grammar checkers can flag surface-level errors, they seldom detect subtle pragmatic mismatches—such as phrasing a polite request to a senior stakeholder in a tone that sounds overly blunt. Developing register awareness requires guided human feedback.',
    prompt: 'What limitation of automated grammar tools is identified in the text?',
    options: [
      'They cannot check spelling in long documents.',
      'They frequently miss tone and appropriateness for the audience.',
      'They only work on desktop computers.',
      'They delete complex vocabulary automatically.',
    ],
    correctIndex: 1,
  },
  {
    id: 'pl_r08',
    skill: 'Reading',
    cefrLevel: 'C1',
    passage:
      'Sustainable language mastery rarely stems from brief bursts of intensity before an exam. Instead, learners who weave English into low-friction daily rituals—journaling, voice-noting, and reflective peer discussions—outperform crammers on both retention and spontaneous fluency.',
    prompt: 'Which statement best summarizes the author’s thesis?',
    options: [
      'Intensive exam cramming produces the highest long-term fluency.',
      'Peer discussions are unhelpful without formal exams.',
      'Consistent, integrated daily habits outperform short-term cramming.',
      'Journaling should replace all speaking practice.',
    ],
    correctIndex: 2,
  },
];

export interface PlacementEvaluation {
  score: number;
  total: number;
  pct: number;
  recommendedLevel: 'A1' | 'A2' | 'B1' | 'B1+' | 'B2' | 'C1';
  recommendedLevelId: string;
  levelSummary: string;
  breakdown: {
    Grammar: { correct: number; total: number };
    Vocabulary: { correct: number; total: number };
    Reading: { correct: number; total: number };
  };
}

export function evaluatePlacementResult(
  answers: Record<string, number>,
  questions: PlacementQuestion[] = DEFAULT_PLACEMENT_QUESTIONS
): PlacementEvaluation {
  const breakdown = {
    Grammar: { correct: 0, total: 0 },
    Vocabulary: { correct: 0, total: 0 },
    Reading: { correct: 0, total: 0 },
  };
  let score = 0;

  for (const q of questions) {
    breakdown[q.skill].total += 1;
    if (answers[q.id] === q.correctIndex) {
      score += 1;
      breakdown[q.skill].correct += 1;
    }
  }

  const total = questions.length || 1;
  const pct = Math.round((score / total) * 100);

  let recommendedLevel: PlacementEvaluation['recommendedLevel'] = 'A1';
  let recommendedLevelId = 'A1';
  let levelSummary = 'Great starting point! Build everyday confidence, pronunciation, and core sentence patterns.';

  if (pct >= 88) {
    recommendedLevel = 'C1';
    recommendedLevelId = 'C1';
    levelSummary = 'Strong advanced command! Ready for IELTS Band 7.5+ coaching and nuanced C1 discourse.';
  } else if (pct >= 72) {
    recommendedLevel = 'B2';
    recommendedLevelId = 'B2';
    levelSummary = 'Solid Upper-Intermediate foundation! Ideal for Empower B2 debating, idioms, and academic essays.';
  } else if (pct >= 58) {
    recommendedLevel = 'B1+';
    recommendedLevelId = 'B1P';
    levelSummary = 'Strong intermediate base! B1+ Fluency & Speaking Lab will eliminate hesitation and bridge you to B2.';
  } else if (pct >= 42) {
    recommendedLevel = 'B1';
    recommendedLevelId = 'B1';
    levelSummary = 'Independent learner foundation! Empower B1 will sharpen workplace communication and structured writing.';
  } else if (pct >= 24) {
    recommendedLevel = 'A2';
    recommendedLevelId = 'A2';
    levelSummary = 'Elementary foundation ready to grow! Empower A2 focuses on everyday conversations and clear tenses.';
  }

  return {
    score,
    total,
    pct,
    recommendedLevel,
    recommendedLevelId,
    levelSummary,
    breakdown,
  };
}

export const DEFAULT_TESTIMONIALS: TestimonialItem[] = [
  {
    id: 'test_01',
    studentName: 'Aung Ko Min',
    city: 'Yangon',
    levelLabel: 'Upper-Intermediate (B2) Graduate',
    quote:
      'Before joining Heinfinity English, I could understand English videos, but I was shy to speak at work. Teacher Hein helped us speak out loud in every class—now I lead weekly meetings with confidence!',
    resultBadge: 'Promoted to Team Lead',
  },
  {
    id: 'test_02',
    studentName: 'Nandar Win',
    city: 'Bago',
    levelLabel: '1-on-1 IELTS Class',
    quote:
      'The clear teacher feedback on my Writing and Speaking helped me improve fast. I moved from Band 6.0 to Band 7.5 in 10 weeks and passed my UK scholarship interview.',
    resultBadge: 'IELTS Band 7.5',
  },
  {
    id: 'test_03',
    studentName: 'Daw Khin Mar',
    city: 'Taunggyi',
    levelLabel: 'Parent of Teen Student (A2)',
    quote:
      'As a parent, I love checking my son’s attendance and report cards anytime on Heinfinity English. Tr. Su Myat and Teacher Hein are so kind—he really looks forward to class.',
    resultBadge: '96% Attendance',
  },
  {
    id: 'test_04',
    studentName: 'May Thu Zar',
    city: 'Mandalay',
    levelLabel: 'B2 Evening Class',
    quote:
      'The online practice saves my scores automatically, and our small class feels warm and friendly. Worth every Kyat.',
    resultBadge: 'B2 Distinction',
  },
];

export const DEFAULT_FAQS: FaqItem[] = [
  {
    id: 'faq_01',
    question: 'How do I know which English level to join?',
    answer:
      'Take our free 10-minute online level test (30 short questions). You will see your suggested level right away, from Beginner (A1) to Advanced (C1). You can also book a free 20-minute speaking trial with Teacher Hein or one of our teachers.',
  },
  {
    id: 'faq_02',
    question: 'How can I pay for classes in Myanmar?',
    answer:
      'All course fees are listed clearly in Myanmar Kyats (MMK). You can pay with KBZPay, WavePay, AYA Pay, CB Pay, or bank transfer (KBZ, AYA, CB). Just upload your payment screenshot in your student account to get your official PDF receipt.',
  },
  {
    id: 'faq_03',
    question: 'What timezone are live classes in?',
    answer:
      'All class times use Myanmar Time (Asia/Yangon, MMT). We offer weekday evening and weekend classes for students in Yangon, Mandalay, Taunggyi, and Myanmar learners living abroad.',
  },
  {
    id: 'faq_04',
    question: 'What if I miss a live class?',
    answer:
      'You can ask for a make-up class right inside your student account. All lesson slides, notes, and online practice stay open 24/7 so you can catch up easily.',
  },
  {
    id: 'faq_05',
    question: 'Will I get a certificate when I finish my course?',
    answer:
      'Yes! When you complete your course with good attendance and pass your assessments, you receive an official Heinfinity English certificate with a unique ID that employers or schools can check online.',
  },
  {
    id: 'faq_06',
    question: 'Can parents check their child’s progress?',
    answer:
      'Yes! Teacher Hein can link a parent account so you can view your child’s attendance, scores, report cards, and fee receipts anytime.',
  },
];

export const DEFAULT_MYANMAR_HOLIDAYS: MyanmarHoliday[] = [
  { id: 'hol_2026_01', date: '2026-01-04', name: 'Independence Day' },
  { id: 'hol_2026_02', date: '2026-02-12', name: 'Union Day' },
  { id: 'hol_2026_03', date: '2026-03-02', name: 'Peasants’ Day' },
  { id: 'hol_2026_04', date: '2026-04-13', name: 'Thingyan Water Festival (Start)' },
  { id: 'hol_2026_05', date: '2026-04-14', name: 'Thingyan Water Festival' },
  { id: 'hol_2026_06', date: '2026-04-15', name: 'Thingyan Water Festival' },
  { id: 'hol_2026_07', date: '2026-04-16', name: 'Thingyan Water Festival (End)' },
  { id: 'hol_2026_08', date: '2026-04-17', name: 'Myanmar New Year Day' },
  { id: 'hol_2026_09', date: '2026-05-01', name: 'Labour Day' },
  { id: 'hol_2026_10', date: '2026-07-19', name: 'Martyrs’ Day' },
  { id: 'hol_2026_11', date: '2026-10-25', name: 'Full Moon Day of Thadingyut' },
  { id: 'hol_2026_12', date: '2026-11-24', name: 'Full Moon Day of Tazaungmone' },
  { id: 'hol_2026_13', date: '2026-12-04', name: 'National Day' },
  { id: 'hol_2026_14', date: '2026-12-25', name: 'Christmas Day' },
  { id: 'hol_2027_01', date: '2027-01-01', name: 'New Year’s Day' },
  { id: 'hol_2027_02', date: '2027-01-04', name: 'Independence Day' },
];

export const DEFAULT_PRIVACY_POLICY = `Heinfinity English — Privacy Policy (Effective 2026)

1. Information We Collect
We collect only the information needed to deliver your English courses: full name, email address, phone/Telegram handle, Myanmar city, age group, learning goals, attendance logs, quiz/homework grades, and manual payment transfer proofs (MMK).

2. How We Protect Your Data
Heinfinity English enforces strict role-based security rules. Other students can never view your profile, phone number, grades, messages, or invoices. Teachers see only students enrolled in their assigned classes.

3. Payments & Receipts
Heinfinity English never stores credit card numbers, PINs, or mobile wallet passwords. Manual transfer screenshots (KBZPay, WavePay, AYA Pay, CB Pay, Bank) are used solely to verify your tuition and issue your official receipt.

4. Your Rights & Data Deletion
You can request deletion of your personal data at any time from your Student Portal under "Account & Privacy" or by contacting Teacher Hein at heintayzabusinessmail@gmail.com.`;

export const DEFAULT_TERMS_OF_SERVICE = `Heinfinity English — Terms of Service (Effective 2026)

1. Enrollment & Class Seats
Group cohorts have fixed capacities to protect speaking airtime. Your seat is confirmed once enrollment is approved and tuition (or first installment) is verified.

2. Attendance & Rescheduling
Live classes run on Myanmar Standard Time (Asia/Yangon). Please submit reschedule or make-up requests at least 12 hours before class. For 1-on-1 hour packages, hours are deducted when a session is confirmed as attended.

3. Tuition, Soft Lock & Refunds
Invoices are issued in MMK. If an invoice remains overdue past the grace period, interactive quizzes pause until payment proof is submitted, while your past lessons and grades remain accessible. Refunds or store credits are handled transparently by Teacher Hein.

4. Community Standards
Heinfinity English is a respectful, speaking-first community ("Say it out loud."). Recording or redistributing private class videos or materials without written permission is prohibited.`;

export const DEFAULT_LANDING_CONFIG: LandingPageConfig = {
  announcementEnabled: false,
  announcementText: 'New B2 Upper-Intermediate & IELTS cohorts open now — reserve your seat or take the free 10-minute level test.',
  heroKicker: 'CELTA & TESOL Certified · Live Small-Group & 1-on-1 Online Classes',
  heroHeadline: 'Say it out loud.',
  heroHighlight: 'Speak English clearly in real life.',
  heroSubheadline:
    'Join small live online English classes from Beginner (A1) to Advanced (C1) with Teacher Hein. Structured Cambridge Empower & IELTS lessons, daily 4-skill practice, and clear personal feedback—built for Myanmar learners at home and abroad.',
  heroPrimaryCtaLabel: 'Take free 10-min level test',
  heroSecondaryCtaLabel: 'Book a free 20-min trial',
  heroPhotoUrl: '',
  heroCaptionTitle: 'Teacher Hein · Founder',
  heroCaptionBody:
    'CELTA & TESOL certified instructor helping learners across Yangon, Mandalay, Bangkok, Tokyo, Singapore, and beyond speak without hesitation.',
  trustMetrics: [
    { value: '1,200+', label: 'Learners taught across 14 countries' },
    { value: 'Max 6', label: 'Students per live speaking group' },
    { value: 'A1 – C1', label: 'Cambridge Empower & IELTS tracks' },
    { value: '94%', label: 'Average cohort attendance & completion' },
  ],
  aboutTitle: 'Taught by Teacher Hein, built for speaking confidence',
  aboutBio:
    'Many learners study English grammar for years yet freeze the moment a meeting, interview, or conversation begins. At Heinfinity English, every lesson is built around guided speaking airtime, practical vocabulary, and direct pronunciation coaching—backed by an organized online hub so you always know what to practice next.',
  aboutCredentials: [
    'Cambridge CELTA & TESOL Certified English Teacher',
    'Structured Cambridge Empower (A1–C1) & IELTS Academic/General syllabus',
    'Small live online rooms where every student speaks in every session',
    'Verifiable completion certificates & A4 progress report cards',
  ],
  pricingHeading: 'Simple, clear tuition with no hidden fees',
  pricingSubheading:
    'All course fees are listed upfront in Myanmar Kyats (MMK). Pay via KBZPay, WavePay, AYA Pay, CB Pay, or bank transfer—with optional overseas methods for students studying abroad.',
  pricingTiers: [
    {
      id: 'tier_group',
      name: 'Small Group Cohort',
      priceLabel: '120,000 – 180,000 Ks',
      cadence: 'per 8–16 week course',
      summary: 'Best for steady progress from A1 to C1 in a friendly room of 4–6 learners.',
      features: [
        '2–3 live online speaking classes per week',
        'Full access to lesson slides, notes & 4-skill practice hub',
        'Unit progress tests & written teacher feedback',
        'Official A4 report card & verifiable completion certificate',
      ],
      highlighted: true,
      ctaLabel: 'Explore group courses',
      ctaPath: '/enroll',
    },
    {
      id: 'tier_one_on_one',
      name: '1-on-1 Coaching',
      priceLabel: 'From 240,000 Ks',
      cadence: 'flexible 10-hour package',
      summary: 'Custom schedule & curriculum for IELTS Band 7+, job interviews, or busy schedules.',
      features: [
        'Private 60-minute sessions scheduled in your local time zone',
        'Tailored speaking mock tests & essay marking with rubric',
        'Flexible rescheduling with 12-hour notice',
        'Direct Telegram & portal feedback between lessons',
      ],
      highlighted: false,
      ctaLabel: 'Book a free trial first',
      ctaPath: '/trial',
    },
    {
      id: 'tier_charity',
      name: 'Free Community Track',
      priceLabel: '0 Ks (Free)',
      cadence: 'selected scholarship cohorts',
      summary: 'Open-access speaking & foundational workshops supported by volunteer teachers.',
      features: [
        'Weekly community speaking & vocabulary sessions',
        'Self-paced practice quizzes & study checklists',
        'Guided pathway into scholarship-assisted cohorts',
        'Certificate of participation upon completion',
      ],
      highlighted: false,
      ctaLabel: 'Apply for community track',
      ctaPath: '/enroll',
    },
  ],
  telegramUrl: 'https://t.me/+959988265078',
  telegramLabel: 'Telegram: 09988265078',
  tiktokUrl: 'https://www.tiktok.com/@heinfinityenglish',
  youtubeUrl: 'https://www.youtube.com/@heintayza4538',
  showMetrics: true,
  showPracticeShowcase: true,
  showPricing: true,
  showQuickInquiry: true,
  showTestimonials: true,
  showFaqs: true,
};

export const DEFAULT_PUBLIC_SITE_CONFIG: PublicSiteConfig = {
  testimonials: DEFAULT_TESTIMONIALS,
  faqs: DEFAULT_FAQS,
  holidays: DEFAULT_MYANMAR_HOLIDAYS,
  placementQuestions: DEFAULT_PLACEMENT_QUESTIONS,
  privacyPolicy: DEFAULT_PRIVACY_POLICY,
  termsOfService: DEFAULT_TERMS_OF_SERVICE,
  landingConfig: DEFAULT_LANDING_CONFIG,
  updatedAt: '2026-11-25T00:00:00.000Z',
};

export const DEFAULT_MESSAGE_TEMPLATES: MessageTemplate[] = [
  {
    id: 'tpl_welcome',
    category: 'Welcome',
    title: 'Welcome to Heinfinity English!',
    body: 'Mingalaba {name}! 🎉 Welcome to Heinfinity English ("Say it out loud."). You are enrolled in {class}. Please sign in to Heinfinity English before our next live session on {date} at {time} MMT to check your slides and meeting link. See you soon! — Teacher Hein',
    updatedAt: '2026-11-25T00:00:00.000Z',
  },
  {
    id: 'tpl_payment_reminder',
    category: 'Payment reminder',
    title: 'Friendly Tuition Reminder (MMK)',
    body: 'Hi {name} 👋 Friendly reminder from Heinfinity English: your tuition invoice for {class} ({amount}) is due on {dueDate}. You can pay via KBZPay, WavePay, AYA Pay, CB Pay, or bank transfer and upload your screenshot directly inside Heinfinity English -> Invoices & Pay. Thank you!',
    updatedAt: '2026-11-25T00:00:00.000Z',
  },
  {
    id: 'tpl_missed_class',
    category: 'Missed class',
    title: 'Missed Class Check-in',
    body: 'Hi {name}, we missed your voice in {class} today! 💛 Everything okay? Your lesson slides and interactive practice website are already up in Heinfinity English. Reply here or request a make-up slot if you need help catching up!',
    updatedAt: '2026-11-25T00:00:00.000Z',
  },
  {
    id: 'tpl_congratulations',
    category: 'Congratulations',
    title: 'Course Completion & Certificate Ready!',
    body: 'Huge congratulations {name}! 🏆 You have officially completed {class} at Heinfinity English! Your A4 Term Report Card and verifiable Completion Certificate are now ready to download inside Heinfinity English. Keep saying it out loud! — Teacher Hein',
    updatedAt: '2026-11-25T00:00:00.000Z',
  },
  {
    id: 'tpl_renewal',
    category: 'Renewal',
    title: 'Next CEFR Level Early-Bird Renewal',
    body: 'Hi {name}! 🌟 Since you are finishing {class} strong, early-bird seats for the next CEFR level are now open! Re-enrol before {dueDate} and enjoy our returning-student discount (fee: {amount}). Let me know if you want to reserve your seat!',
    updatedAt: '2026-11-25T00:00:00.000Z',
  },
];

export function renderMessageTemplate(
  body: string,
  vars: {
    name?: string;
    className?: string;
    amount?: string;
    dueDate?: string;
    date?: string;
    time?: string;
  }
): string {
  return body
    .replace(/\{name\}/g, vars.name || 'Student')
    .replace(/\{class\}/g, vars.className || 'your Heinfinity class')
    .replace(/\{amount\}/g, vars.amount || '150,000 Ks')
    .replace(/\{dueDate\}/g, vars.dueDate || 'this week')
    .replace(/\{date\}/g, vars.date || 'your next class')
    .replace(/\{time\}/g, vars.time || '19:30');
}

export function buildTelegramShareUrl(text: string, handleOrPhone?: string): string {
  const cleanHandle = (handleOrPhone || '').trim().replace(/^@/, '');
  if (cleanHandle && /^[a-zA-Z0-9_]{3,32}$/.test(cleanHandle)) {
    return `https://t.me/${encodeURIComponent(cleanHandle)}?text=${encodeURIComponent(text)}`;
  }
  return `https://t.me/share/url?url=${encodeURIComponent('https://heinfinity.hq')}&text=${encodeURIComponent(text)}`;
}
