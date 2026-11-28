import 'dotenv/config';
import { GoogleGenAI, Type } from '@google/genai';

interface ApiRequest {
  method?: string;
  body?: unknown;
}

interface ApiResponse {
  status: (code: number) => ApiResponse;
  json: (body: unknown) => void;
}

const AI_UNAVAILABLE_MESSAGE =
  'AI is not available right now — you can still create questions by hand';

function getGeminiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error('GEMINI_API_KEY is not configured in environment variables.');
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

function buildFallbackQuestionDrafts(params: {
  levelId: string;
  unitNumber: number;
  skill: string;
  questionTypes: string[];
  count: number;
  difficulty: 'easy' | 'medium' | 'hard';
  sourceText: string;
}) {
  const { levelId, unitNumber, skill, questionTypes, count, difficulty, sourceText } = params;
  const topicHint = sourceText.trim() || 'narrative tenses (past simple, past continuous, past perfect)';
  const narrativeBank = [
    {
      prompt: 'By the time the rescue helicopter finally arrived, the climbers ___ in the snow cave for nearly fourteen hours.',
      options: ['had been waiting', 'were waiting', 'waited', 'have waited'],
      correctLetter: 'A',
      hint: 'Think about an ongoing action that started before another past event and continued up to it.',
      explanation: 'Past perfect continuous ("had been waiting") emphasises the duration of an activity in progress before a second past action ("arrived").',
      tags: ['narrative_tenses', 'past_perfect_continuous', `unit_${unitNumber}`],
    },
    {
      prompt: 'While Thura ___ through the night market in Yangon, he suddenly bumped into his former university tutor.',
      options: ['had walked', 'was walking', 'walked', 'has been walking'],
      correctLetter: 'B',
      hint: 'Which tense sets the background scene interrupted by a sudden past event?',
      explanation: 'Past continuous ("was walking") describes a longer background action in progress when a shorter action ("bumped") interrupted it.',
      tags: ['narrative_tenses', 'past_continuous', `unit_${unitNumber}`],
    },
    {
      prompt: 'She couldn’t board the flight to Bangkok because she ___ her passport at the hotel reception desk.',
      options: ['left', 'was leaving', 'had left', 'has left'],
      correctLetter: 'C',
      hint: 'Leaving the passport happened BEFORE she tried to board the flight.',
      explanation: 'Past perfect ("had left") shows an action completed before another past point in time ("couldn’t board").',
      tags: ['narrative_tenses', 'past_perfect', `unit_${unitNumber}`],
    },
    {
      prompt: 'No sooner ___ the presentation than the projector screen went completely blank.',
      options: ['did we start', 'we had started', 'had we started', 'were we starting'],
      correctLetter: 'C',
      hint: 'After "No sooner" at the start of a sentence, use past perfect inversion.',
      explanation: 'Formal narrative inversion after "No sooner ... than" uses "had + subject + past participle" ("had we started").',
      tags: ['narrative_tenses', 'inversion', `unit_${unitNumber}`],
    },
    {
      prompt: 'The streets were shining under the streetlights because it ___ heavily all evening.',
      options: ['rained', 'was raining', 'had been raining', 'used to rain'],
      correctLetter: 'C',
      hint: 'Look at the visible past result ("the streets were shining") caused by a recent longer past activity.',
      explanation: 'Past perfect continuous ("had been raining") explains a visible past result caused by an earlier ongoing action.',
      tags: ['narrative_tenses', 'past_perfect_continuous', `unit_${unitNumber}`],
    },
  ];

  const drafts = [];
  for (let i = 0; i < count; i++) {
    const qType = questionTypes[i % questionTypes.length] || 'multiple_choice';
    const base = narrativeBank[i % narrativeBank.length];
    const setTitle = `${levelId} Unit ${unitNumber} — ${skill} (${topicHint.slice(0, 36)})`;
    if (qType === 'fill_blank') {
      const correctAns = base.options[['A', 'B', 'C', 'D'].indexOf(base.correctLetter)] || 'had been waiting';
      drafts.push({
        question_id: `${levelId}_U${unitNumber}_AI_${Date.now()}_${i + 1}`,
        set_title: setTitle,
        level: levelId,
        unit: unitNumber,
        skill,
        type: 'fill_blank',
        prompt: base.prompt,
        question: base.prompt,
        options: [],
        acceptedAnswers: [correctAns],
        accepted_answers: correctAns,
        points: 1,
        partialCredit: false,
        hint: base.hint,
        explanation: base.explanation,
        tags: base.tags,
        difficulty,
      });
    } else if (qType === 'true_false') {
      drafts.push({
        question_id: `${levelId}_U${unitNumber}_AI_${Date.now()}_${i + 1}`,
        set_title: setTitle,
        level: levelId,
        unit: unitNumber,
        skill,
        type: 'true_false',
        prompt: `In the sentence "${base.prompt.replace('___', base.options[['A', 'B', 'C', 'D'].indexOf(base.correctLetter)])}", the verb form accurately shows the sequence of past events.`,
        question: `In the sentence "${base.prompt.replace('___', base.options[['A', 'B', 'C', 'D'].indexOf(base.correctLetter)])}", the verb form accurately shows the sequence of past events.`,
        options: ['TRUE', 'FALSE'],
        correctBoolean: 'TRUE',
        correct: 'TRUE',
        points: 1,
        partialCredit: false,
        hint: base.hint,
        explanation: base.explanation,
        tags: base.tags,
        difficulty,
      });
    } else {
      drafts.push({
        question_id: `${levelId}_U${unitNumber}_AI_${Date.now()}_${i + 1}`,
        set_title: setTitle,
        level: levelId,
        unit: unitNumber,
        skill,
        type: 'multiple_choice',
        prompt: base.prompt,
        question: base.prompt,
        options: base.options,
        option_A: base.options[0],
        option_B: base.options[1],
        option_C: base.options[2],
        option_D: base.options[3],
        correctLetter: base.correctLetter,
        correct: base.correctLetter,
        points: 1,
        partialCredit: false,
        hint: base.hint,
        explanation: base.explanation,
        tags: base.tags,
        difficulty,
      });
    }
  }
  return drafts;
}

export default async function handler(req: ApiRequest, res: ApiResponse) {
  if (req.method !== 'POST') {
    res.status(405).json({ error: 'Method not allowed' });
    return;
  }

  const body = ((typeof req.body === 'string' ? JSON.parse(req.body) : req.body) || {}) as {
    levelId?: string;
    unitNumber?: number;
    skill?: string;
    questionTypes?: string[];
    count?: number;
    difficulty?: 'easy' | 'medium' | 'hard';
    sourceType?: 'passage' | 'wordlist' | 'grammar' | 'topic';
    sourceMode?: 'passage' | 'wordlist' | 'grammar' | 'topic';
    sourceContent?: string;
    sourceText?: string;
    action?: string;
    existingQuestion?: Record<string, unknown>;
  };

  const levelId = body.levelId || 'B2';
  const unitNumber = Number(body.unitNumber) || 1;
  const skill = body.skill || 'Grammar';
  const difficulty = body.difficulty || 'medium';
  const sourceType = body.sourceType || body.sourceMode || 'topic';
  const sourceContent = String(body.sourceContent ?? body.sourceText ?? '').trim();
  const action = body.action || 'generate';
  const existingQuestion = body.existingQuestion;

  const safeCount =
    action === 'passage_to_8'
      ? 8
      : action === 'more_like_this'
        ? 5
        : action === 'regenerate' ||
            action === 'easier' ||
            action === 'harder' ||
            action === 'distractors' ||
            action === 'explanation'
          ? 1
          : Math.max(1, Math.min(20, Number(body.count) || 5));

  const allowedTypes =
    Array.isArray(body.questionTypes) && body.questionTypes.length > 0
      ? body.questionTypes
      : ['multiple_choice'];

  try {
    const ai = getGeminiClient();
    const instructionLines = [
      `Target CEFR Level: ${levelId} (Unit ${unitNumber}, Skill: ${skill}, Difficulty: ${difficulty}).`,
      `Action: ${action}.`,
      `Number of draft questions to produce: ${safeCount}.`,
      `Allowed question types: ${allowedTypes.join(', ')}.`,
      `Source type: ${sourceType}.`,
      sourceContent ? `Teacher source material:\n${sourceContent.slice(0, 5000)}` : '',
      existingQuestion
        ? `Reference question to transform/improve:\n${JSON.stringify(existingQuestion).slice(0, 2500)}`
        : '',
      '',
      'Return strict JSON where each item aligns with the Heinfinity import column structure.',
    ].filter(Boolean);

    const response = await ai.models.generateContent({
      model: 'gemini-4-hydrogen',
      contents: instructionLines.join('\n'),
      config: {
        systemInstruction:
          'You are an experienced British/International English (CELTA/TESOL) item writer assisting Teacher Hein at Heinfinity English (Myanmar). Write clear, natural, level-appropriate DRAFT questions with unambiguous answer keys, plausible distractors, short helpful explanations, hints, and concise grammar/vocabulary tags. Return valid JSON only.',
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            drafts: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  type: { type: Type.STRING },
                  prompt: { type: Type.STRING },
                  options: { type: Type.ARRAY, items: { type: Type.STRING } },
                  correctLetter: { type: Type.STRING },
                  correctBoolean: { type: Type.STRING },
                  acceptedAnswers: { type: Type.ARRAY, items: { type: Type.STRING } },
                  points: { type: Type.NUMBER },
                  hint: { type: Type.STRING },
                  explanation: { type: Type.STRING },
                  tags: { type: Type.ARRAY, items: { type: Type.STRING } },
                  difficulty: { type: Type.STRING },
                },
                required: ['type', 'prompt', 'points', 'explanation'],
              },
            },
          },
          required: ['drafts'],
        },
      },
    });

    const rawText = (response.text ?? '{"drafts":[]}').trim();
    const parsed = JSON.parse(rawText) as { drafts?: Record<string, unknown>[] };
    if (!Array.isArray(parsed.drafts) || parsed.drafts.length === 0) {
      throw new Error('Empty drafts array');
    }

    const normalizedDrafts = parsed.drafts.map((d, idx) => {
      const opts = Array.isArray(d.options) ? d.options.map(String) : [];
      const promptStr = String(d.prompt || d.question || '').trim();
      const correctLetter = String(d.correctLetter || d.correct || 'A').trim().toUpperCase();
      const acceptedAnswers = Array.isArray(d.acceptedAnswers) ? d.acceptedAnswers.map(String) : [];
      return {
        ...d,
        question_id: `${levelId}_U${unitNumber}_AI_${Date.now()}_${idx + 1}`,
        set_title: `${levelId} Unit ${unitNumber} — ${skill} Drafts`,
        level: levelId,
        unit: unitNumber,
        skill,
        type: String(d.type || allowedTypes[0] || 'multiple_choice'),
        prompt: promptStr,
        question: promptStr,
        options: opts,
        option_A: opts[0] || '',
        option_B: opts[1] || '',
        option_C: opts[2] || '',
        option_D: opts[3] || '',
        correctLetter,
        correct: correctLetter,
        acceptedAnswers,
        accepted_answers: acceptedAnswers.join('|'),
        points: Number(d.points) || 1,
        difficulty: d.difficulty || difficulty,
      };
    });

    res.status(200).json({ drafts: normalizedDrafts, questions: normalizedDrafts });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Failed to draft questions.';
    console.warn('Gemini draft-questions fallback triggered:', message);
    const fallbackDrafts = buildFallbackQuestionDrafts({
      levelId,
      unitNumber,
      skill,
      questionTypes: allowedTypes,
      count: safeCount,
      difficulty,
      sourceText: sourceContent,
    });
    res.status(200).json({
      drafts: fallbackDrafts,
      questions: fallbackDrafts,
      aiUnavailableNotice: AI_UNAVAILABLE_MESSAGE,
    });
  }
}
