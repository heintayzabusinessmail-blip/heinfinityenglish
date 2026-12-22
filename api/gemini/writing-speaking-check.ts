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
  return rawMessage || 'AI draft check failed.';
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
    skill?: 'Writing' | 'Speaking';
    levelId?: string;
    taskPrompt?: string;
    studentResponse?: string;
    modelAnswer?: string;
    rubricCriteria?: { key?: string; label?: string; maxPoints?: number }[];
  };

  const skill = body.skill || 'Writing';
  const levelId = body.levelId || 'B2';
  const taskPrompt = body.taskPrompt || '';
  const studentResponse = body.studentResponse || '';
  const modelAnswer = body.modelAnswer || '';
  const rubricCriteria = Array.isArray(body.rubricCriteria) ? body.rubricCriteria : [];

  const trimmed = String(studentResponse || '').trim();
  if (trimmed.length < 10) {
    res.status(400).json({
      error: 'Please provide at least 10 characters of student writing or speaking transcript to run an AI draft check.',
    });
    return;
  }

  try {
    const criteriaSummary =
      rubricCriteria.length > 0
        ? rubricCriteria.map((c) => `${c.label || c.key} (/${c.maxPoints ?? 5})`).join(', ')
        : skill === 'Speaking'
          ? 'Fluency (/5), Pronunciation (/5), Grammar (/5), Vocabulary (/5)'
          : 'Content (/5), Organisation (/5), Language (/5), Accuracy (/5)';

    const prompt = [
      `Skill: ${skill} · CEFR Level: ${levelId}`,
      `Task Prompt: ${String(taskPrompt).slice(0, 1500)}`,
      `Rubric: ${criteriaSummary}`,
      modelAnswer ? `Teacher Model Answer (for reference only): ${String(modelAnswer).slice(0, 1500)}` : '',
      '',
      `Student ${skill === 'Speaking' ? 'Transcript / Notes' : 'Writing'}:`,
      trimmed.slice(0, 6000),
    ]
      .filter(Boolean)
      .join('\n');

    const parsed = await runGeminiJsonInteraction<Record<string, unknown>>({
      input: prompt,
      systemInstruction:
        'You are a careful CELTA/TESOL assessment assistant for Teacher Hein at Heinfinity English. For Writing, provide a gentle, non-accusatory originality/style note. For both Writing and Speaking, suggest a fair draft total score, criterion breakdown, and 3 concise feedback points (strength, area to fix, next step) in clear British/International English. Return valid JSON only.',
      schema: {
        type: 'object',
        properties: {
          originalitySignal: { type: 'string' },
          originalityNote: { type: 'string' },
          suggestedScore: { type: 'number' },
          maxScore: { type: 'number' },
          draftFeedback: { type: 'string' },
          strength: { type: 'string' },
          fix: { type: 'string' },
          nextStep: { type: 'string' },
        },
        required: [
          'originalitySignal',
          'originalityNote',
          'suggestedScore',
          'maxScore',
          'draftFeedback',
          'strength',
          'fix',
          'nextStep',
        ],
      },
    });

    res.status(200).json(parsed);
  } catch (error) {
    const rawMessage = error instanceof Error ? error.message : 'AI draft check failed.';
    console.error('Gemini writing-speaking-check error:', rawMessage);
    res.status(getHttpStatusForError(rawMessage)).json({
      error: formatGeminiErrorMessage(rawMessage),
    });
  }
}
