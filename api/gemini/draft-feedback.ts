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
  return rawMessage || 'Failed to generate draft feedback.';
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
    studentName?: string;
    levelId?: string;
    assignmentTitle?: string;
    title?: string;
    assessmentType?: string;
    writingText?: string;
    contentText?: string;
    rubricCriteria?: { key?: string; name?: string; label?: string; maxScore?: number; maxPoints?: number }[];
    criteria?: { key?: string; name?: string; label?: string; maxScore?: number; maxPoints?: number }[];
  };

  const textToMark = (body.writingText || body.contentText || '').trim();
  if (textToMark.length < 6) {
    res.status(400).json({
      error: 'Please provide student response text (at least 6 characters) to draft feedback.',
    });
    return;
  }

  const rawCriteria = body.criteria || body.rubricCriteria || [];
  const criteriaList =
    Array.isArray(rawCriteria) && rawCriteria.length > 0
      ? rawCriteria.map((c) => ({
          key: c.key || (c.label || c.name || 'criterion').toLowerCase(),
          label: c.label || c.name || 'Criterion',
          maxPoints: c.maxPoints ?? c.maxScore ?? 5,
        }))
      : [
          { key: 'content', label: 'Content', maxPoints: 5 },
          { key: 'organisation', label: 'Organisation', maxPoints: 5 },
          { key: 'language', label: 'Language', maxPoints: 5 },
          { key: 'accuracy', label: 'Accuracy', maxPoints: 5 },
        ];

  try {
    const prompt = [
      `Student: ${body.studentName || 'Student'} (CEFR Level: ${body.levelId || 'B2'})`,
      `Task: ${body.title || body.assignmentTitle || body.assessmentType || 'Student Submission'}`,
      `Rubric Criteria: ${criteriaList.map((c) => `${c.key} (${c.label}, 0-${c.maxPoints})`).join(', ')}`,
      '',
      'Student Response:',
      textToMark.slice(0, 6000),
    ].join('\n');

    const parsed = await runGeminiJsonInteraction<{
      draftFeedback?: string;
      highlights?: { goodPoint: string; fix: string; nextStep: string };
      suggestedScoresList?: { key: string; criterion: string; score: number; reason: string }[];
    }>({
      input: prompt,
      systemInstruction:
        'You are an encouraging CELTA & TESOL certified English teacher assistant at Heinfinity English in Myanmar. Draft concise, warm, constructive feedback in clear British/International English tailored to the CEFR level. Provide: (1) a 2-3 sentence overall feedback paragraph, (2) structured highlights: goodPoint, fix (with corrected example), and nextStep, and (3) fair suggested scores matching each rubric key. Return valid JSON only.',
      schema: {
        type: 'object',
        properties: {
          draftFeedback: { type: 'string' },
          highlights: {
            type: 'object',
            properties: {
              goodPoint: { type: 'string' },
              fix: { type: 'string' },
              nextStep: { type: 'string' },
            },
            required: ['goodPoint', 'fix', 'nextStep'],
          },
          suggestedScoresList: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                key: { type: 'string' },
                criterion: { type: 'string' },
                score: { type: 'number' },
                reason: { type: 'string' },
              },
              required: ['key', 'criterion', 'score', 'reason'],
            },
          },
        },
        required: ['draftFeedback', 'highlights', 'suggestedScoresList'],
      },
    });

    const suggestedScoresMap: Record<string, number> = {};
    (parsed.suggestedScoresList || []).forEach((item) => {
      suggestedScoresMap[item.key] = item.score;
    });

    res.status(200).json({
      draftFeedback: parsed.draftFeedback || '',
      highlights: parsed.highlights,
      suggestedScores: suggestedScoresMap,
      suggestedScoresList: parsed.suggestedScoresList || [],
    });
  } catch (error) {
    const rawMessage = error instanceof Error ? error.message : 'Failed to generate draft feedback.';
    console.error('Gemini draft-feedback error:', rawMessage);
    res.status(getHttpStatusForError(rawMessage)).json({
      error: formatGeminiErrorMessage(rawMessage),
    });
  }
}
