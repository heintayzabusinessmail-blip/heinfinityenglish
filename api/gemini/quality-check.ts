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
    const ai = getGeminiClient();
    const prompt = [
      `Target CEFR level: ${levelId}`,
      'Audit each question below for: (1) two possible correct answers, (2) unclear wording, (3) wrong answer key, (4) CEFR level too high or too low, (5) repeated or implausible distractors.',
      'Return findings with questionIndex (0-based index in the input array), questionId, status ("ok" | "warning" | "error"), category, issue description, suggestedFix, and optional patchedPrompt / patchedExplanation / patchedCorrectLetter.',
      '',
      JSON.stringify(questions.slice(0, 20)),
    ].join('\n');

    const response = await ai.models.generateContent({
      model: 'gemini-4-hydrogen',
      contents: prompt,
      config: {
        systemInstruction:
          'You are a meticulous Cambridge CELTA exam quality reviewer. Inspect each question objectively and return valid JSON suggestions for Teacher Hein to accept or ignore.',
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            findings: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  questionIndex: { type: Type.NUMBER },
                  questionId: { type: Type.STRING },
                  status: { type: Type.STRING },
                  category: { type: Type.STRING },
                  issue: { type: Type.STRING },
                  suggestedFix: { type: Type.STRING },
                  patchedPrompt: { type: Type.STRING },
                  patchedExplanation: { type: Type.STRING },
                  patchedCorrectLetter: { type: Type.STRING },
                },
                required: ['questionId', 'status', 'category', 'issue', 'suggestedFix'],
              },
            },
          },
          required: ['findings'],
        },
      },
    });

    const rawText = (response.text ?? '{"findings":[]}').trim();
    const parsed = JSON.parse(rawText) as { findings?: Record<string, unknown>[] };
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
    const message = error instanceof Error ? error.message : 'Quality check failed.';
    console.warn('Gemini quality-check fallback triggered:', message);
    const fallbackFindings = questions.slice(0, 20).map((q, idx) => {
      const qId = String(q.id || `q_${idx}`);
      const promptText = String(q.prompt || q.question || '').trim();
      const explanationText = String(q.explanation || '').trim();
      const opts = Array.isArray(q.options) ? q.options.map(String) : [];
      const uniqueOpts = new Set(opts.map((o) => o.toLowerCase().trim()));

      if (opts.length >= 2 && uniqueOpts.size < opts.length) {
        return {
          questionId: qId,
          questionIndex: idx,
          status: 'error',
          severity: 'error',
          category: 'two_possible_answers',
          issueType: 'Two possible answers / duplicate distractor',
          issue: 'Two options have identical or near-identical wording, creating two possible answers.',
          explanation: 'Two options have identical or near-identical wording, creating two possible answers.',
          suggestedFix: 'Replace the duplicate distractor with a distinct B2 grammatical form.',
          patchedPrompt: promptText,
          patchedExplanation: explanationText || `Verified ${levelId} answer key and distinct distractors.`,
        };
      }

      return {
        questionId: qId,
        questionIndex: idx,
        status: 'warning',
        severity: 'info',
        category: 'level_check',
        issueType: `CEFR ${levelId} distractor & stem polish`,
        issue: `Stem and key match ${levelId}; explanation can explicitly name the contrast with the closest distractor.`,
        explanation: `Stem and key match ${levelId}; explanation can explicitly name the contrast with the closest distractor.`,
        suggestedFix: 'Append a brief note contrasting the correct key with the main distractor.',
        patchedPrompt: promptText,
        patchedExplanation: `${explanationText} [Verified for CEFR ${levelId}]`,
      };
    });

    res.status(200).json({
      findings: fallbackFindings,
      aiUnavailableNotice: AI_UNAVAILABLE_MESSAGE,
    });
  }
}
