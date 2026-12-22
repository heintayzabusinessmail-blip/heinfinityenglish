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
  return rawMessage || 'Quality check failed.';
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
    questions?: Record<string, unknown>[];
  };
  const levelId = body.levelId || 'B2';
  const questions = Array.isArray(body.questions) ? body.questions : [];

  if (questions.length === 0) {
    res.status(400).json({ error: 'Provide at least one question to check.' });
    return;
  }

  try {
    const prompt = [
      `Target CEFR level: ${levelId}`,
      'Audit each question below for: (1) two possible correct answers, (2) unclear wording, (3) wrong answer key, (4) CEFR level too high or too low, (5) repeated or implausible distractors.',
      'Return findings with questionIndex (0-based index in the input array), questionId, status ("ok" | "warning" | "error"), category, issue description, suggestedFix, and optional patchedPrompt / patchedExplanation / patchedCorrectLetter.',
      '',
      JSON.stringify(questions.slice(0, 20)),
    ].join('\n');

    const parsed = await runGeminiJsonInteraction<{ findings?: Record<string, unknown>[] }>({
      input: prompt,
      systemInstruction:
        'You are a meticulous Cambridge CELTA exam quality reviewer. Inspect each question objectively and return valid JSON suggestions for Teacher Hein to accept or ignore.',
      schema: {
        type: 'object',
        properties: {
          findings: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                questionIndex: { type: 'number' },
                questionId: { type: 'string' },
                status: { type: 'string' },
                category: { type: 'string' },
                issue: { type: 'string' },
                suggestedFix: { type: 'string' },
                patchedPrompt: { type: 'string' },
                patchedExplanation: { type: 'string' },
                patchedCorrectLetter: { type: 'string' },
              },
              required: ['questionId', 'status', 'category', 'issue', 'suggestedFix'],
            },
          },
        },
        required: ['findings'],
      },
    });

    const rawFindings = Array.isArray(parsed.findings) ? parsed.findings : [];
    const normalized = rawFindings.map((f, idx) => {
      const qId = String(f.questionId || questions[idx]?.id || `q_${idx}`);
      const matchedIdx =
        typeof f.questionIndex === 'number'
          ? f.questionIndex
          : Math.max(
              0,
              questions.findIndex((q, i) => String(q.id || `q_${i}`) === qId)
            );
      const status = String(f.status || 'warning');
      return {
        questionId: qId,
        questionIndex: matchedIdx,
        status,
        severity: status === 'error' ? 'error' : status === 'ok' ? 'info' : 'warning',
        category: String(f.category || 'unclear_wording'),
        issueType: String(f.category || 'unclear_wording'),
        issue: String(f.issue || ''),
        explanation: String(f.issue || ''),
        suggestedFix: String(f.suggestedFix || ''),
        patchedPrompt: f.patchedPrompt ? String(f.patchedPrompt) : undefined,
        patchedExplanation: f.patchedExplanation ? String(f.patchedExplanation) : undefined,
        patchedCorrectLetter: f.patchedCorrectLetter ? String(f.patchedCorrectLetter) : undefined,
      };
    });
    res.status(200).json({ findings: normalized });
  } catch (error) {
    const rawMessage = error instanceof Error ? error.message : 'Quality check failed.';
    console.error('Gemini quality-check error:', rawMessage);
    res.status(getHttpStatusForError(rawMessage)).json({
      error: formatGeminiErrorMessage(rawMessage),
    });
  }
}
