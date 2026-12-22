import 'dotenv/config';
import { GoogleGenAI } from '@google/genai';

interface ApiRequest {
  method?: string;
  body?: unknown;
}

interface ApiResponse {
  status: (code: number) => ApiResponse;
  json: (body: unknown) => void;
}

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

function getHttpStatusForError(message: string): number {
  if (message.includes('GEMINI_API_KEY is not configured')) return 503;
  if (message.includes('PERMISSION_DENIED') || message.includes('API_KEY_INVALID')) return 403;
  if (message.includes('RESOURCE_EXHAUSTED') || message.includes('429')) return 429;
  if (message.includes('UNAVAILABLE') || message.includes('503')) return 503;
  if (message.includes('NOT_FOUND')) return 404;
  return 500;
}

function formatGeminiErrorMessage(rawMessage: string): string {
  if (rawMessage.includes('GEMINI_API_KEY is not configured')) {
    return 'Gemini API key is not configured on the server. Add GEMINI_API_KEY in Settings > Secrets (or Vercel Environment Variables).';
  }
  if (rawMessage.includes('PERMISSION_DENIED') || rawMessage.includes('API_KEY_INVALID')) {
    return 'Gemini API key was rejected (invalid or missing permission). Please verify GEMINI_API_KEY in Settings > Secrets.';
  }
  if (rawMessage.includes('RESOURCE_EXHAUSTED') || rawMessage.includes('429')) {
    return 'Gemini API quota limit reached right now. Please try again shortly or check your API key quota in Settings > Secrets.';
  }
  if (rawMessage.includes('UNAVAILABLE') || rawMessage.includes('503')) {
    return 'Gemini AI is temporarily busy. Please try again in a few seconds.';
  }
  return rawMessage || 'Failed to draft questions.';
}

async function runGeminiJsonInteraction<T>(params: {
  input: string;
  systemInstruction: string;
  schema: Record<string, unknown>;
}): Promise<T> {
  const ai = getGeminiClient();
  const attempts: Array<{ model: string; thinkingLevel: 'low' | 'minimal'; delayMs: number }> = [
    { model: 'gemini-helium', thinkingLevel: 'low', delayMs: 0 },
    { model: 'gemini-helium', thinkingLevel: 'low', delayMs: 600 },
    { model: 'gemini-3.5-flash-lite', thinkingLevel: 'minimal', delayMs: 0 },
  ];

  let lastError: unknown = null;
  for (const attempt of attempts) {
    if (attempt.delayMs > 0) {
      await new Promise((resolve) => setTimeout(resolve, attempt.delayMs));
    }
    try {
      const interaction = await ai.interactions.create({
        model: attempt.model,
        input: params.input,
        system_instruction: params.systemInstruction,
        generation_config: { thinking_level: attempt.thinkingLevel },
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: params.schema,
        },
        store: false,
      });
      const rawText = (interaction.output_text ?? '').trim();
      if (!rawText) {
        throw new Error(`Model ${attempt.model} returned an empty response.`);
      }
      return JSON.parse(rawText) as T;
    } catch (err) {
      lastError = err;
      const msg = err instanceof Error ? err.message : String(err);
      if (
        msg.includes('GEMINI_API_KEY is not configured') ||
        msg.includes('PERMISSION_DENIED') ||
        msg.includes('API_KEY_INVALID')
      ) {
        throw err;
      }
    }
  }
  throw lastError instanceof Error ? lastError : new Error('Gemini request failed.');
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
      'Return strict JSON where each item aligns with the Heinfinity import column structure:',
      '- type: one of the allowed question types',
      '- prompt: the question stem',
      '- options: 4 clear options for multiple_choice',
      '- correctLetter: "A" | "B" | "C" | "D" for multiple_choice',
      '- acceptedAnswers: array of valid answers for fill_blank/word_formation/error_correction',
      '- points: number (usually 1)',
      '- hint: short helpful hint',
      '- explanation: clear grammatical or lexical explanation',
      '- tags: array of topic tags',
      '- difficulty: "easy" | "medium" | "hard"',
    ].filter(Boolean);

    const parsed = await runGeminiJsonInteraction<{ drafts?: Record<string, unknown>[] }>({
      input: instructionLines.join('\n'),
      systemInstruction:
        'You are an experienced British/International English (CELTA/TESOL) item writer assisting Teacher Hein at Heinfinity English (Myanmar). Write clear, natural, level-appropriate DRAFT questions with unambiguous answer keys, plausible distractors, short helpful explanations, hints, and concise grammar/vocabulary tags. Return valid JSON only.',
      schema: {
        type: 'object',
        properties: {
          drafts: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                type: { type: 'string' },
                prompt: { type: 'string' },
                options: { type: 'array', items: { type: 'string' } },
                correctLetter: { type: 'string' },
                correctLetters: { type: 'array', items: { type: 'string' } },
                correctBoolean: { type: 'string' },
                acceptedAnswers: { type: 'array', items: { type: 'string' } },
                baseWord: { type: 'string' },
                wrongSegment: { type: 'string' },
                orderItems: { type: 'array', items: { type: 'string' } },
                pairs: {
                  type: 'array',
                  items: {
                    type: 'object',
                    properties: {
                      left: { type: 'string' },
                      right: { type: 'string' },
                    },
                    required: ['left', 'right'],
                  },
                },
                categories: { type: 'array', items: { type: 'string' } },
                categoriseItems: {
                  type: 'array',
                  items: {
                    type: 'object',
                    properties: {
                      item: { type: 'string' },
                      category: { type: 'string' },
                    },
                    required: ['item', 'category'],
                  },
                },
                dropdownGaps: {
                  type: 'array',
                  items: {
                    type: 'object',
                    properties: {
                      options: { type: 'array', items: { type: 'string' } },
                      correct: { type: 'string' },
                    },
                    required: ['options', 'correct'],
                  },
                },
                passageText: { type: 'string' },
                wordLimit: { type: 'string' },
                points: { type: 'number' },
                partialCredit: { type: 'boolean' },
                hint: { type: 'string' },
                explanation: { type: 'string' },
                tags: { type: 'array', items: { type: 'string' } },
                difficulty: { type: 'string' },
              },
              required: ['type', 'prompt', 'points', 'explanation'],
            },
          },
        },
        required: ['drafts'],
      },
    });

    if (!Array.isArray(parsed.drafts) || parsed.drafts.length === 0) {
      res.status(422).json({
        error: 'AI returned an empty or invalid drafts array. Please try generating again.',
      });
      return;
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
    const rawMessage = error instanceof Error ? error.message : 'Failed to draft questions.';
    console.error('Gemini draft-questions error:', rawMessage);
    res.status(getHttpStatusForError(rawMessage)).json({
      error: formatGeminiErrorMessage(rawMessage),
    });
  }
}
