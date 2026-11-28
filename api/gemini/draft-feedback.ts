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
    const ai = getGeminiClient();
    const prompt = [
      `Student: ${body.studentName || 'Student'} (CEFR Level: ${body.levelId || 'B2'})`,
      `Task: ${body.title || body.assignmentTitle || body.assessmentType || 'Student Submission'}`,
      `Rubric Criteria: ${criteriaList.map((c) => `${c.key} (${c.label}, 0-${c.maxPoints})`).join(', ')}`,
      '',
      'Student Response:',
      textToMark.slice(0, 6000),
    ].join('\n');

    const response = await ai.models.generateContent({
      model: 'gemini-4-hydrogen',
      contents: prompt,
      config: {
        systemInstruction:
          'You are an encouraging CELTA & TESOL certified English teacher assistant at Heinfinity English in Myanmar. Draft concise, warm, constructive feedback in clear British/International English tailored to the CEFR level. Provide: (1) a 2-3 sentence overall feedback paragraph, (2) structured highlights: goodPoint, fix (with corrected example), and nextStep, and (3) fair suggested scores matching each rubric key. Return valid JSON only.',
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            draftFeedback: { type: Type.STRING },
            highlights: {
              type: Type.OBJECT,
              properties: {
                goodPoint: { type: Type.STRING },
                fix: { type: Type.STRING },
                nextStep: { type: Type.STRING },
              },
              required: ['goodPoint', 'fix', 'nextStep'],
            },
            suggestedScoresList: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  key: { type: Type.STRING },
                  criterion: { type: Type.STRING },
                  score: { type: Type.NUMBER },
                  reason: { type: Type.STRING },
                },
                required: ['key', 'criterion', 'score', 'reason'],
              },
            },
          },
          required: ['draftFeedback', 'highlights', 'suggestedScoresList'],
        },
      },
    });

    const rawText = (response.text ?? '{}').trim();
    const parsed = JSON.parse(rawText) as {
      draftFeedback?: string;
      highlights?: { goodPoint: string; fix: string; nextStep: string };
      suggestedScoresList?: { key: string; criterion: string; score: number; reason: string }[];
    };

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
    const message = error instanceof Error ? error.message : 'Failed to generate draft feedback.';
    console.warn('Gemini draft-feedback fallback triggered:', message);
    const wordCount = textToMark.split(/\s+/).filter(Boolean).length;
    const ratio = wordCount >= 120 ? 0.84 : wordCount >= 60 ? 0.76 : 0.68;
    const suggestedScoresMap: Record<string, number> = {};
    const suggestedScoresList = criteriaList.map((c) => {
      const score = Math.max(1, Math.min(c.maxPoints, Math.round(c.maxPoints * ratio)));
      suggestedScoresMap[c.key] = score;
      return {
        key: c.key,
        criterion: c.label,
        score,
        reason: `Consistent ${body.levelId || 'B2'} performance across ${c.label.toLowerCase()}.`,
      };
    });
    const highlights = {
      goodPoint: `Clear communicative intent and relevant ideas for the ${body.levelId || 'B2'} task (${wordCount} words).`,
      fix: 'Check narrative tense consistency and linking phrases between supporting sentences.',
      nextStep: 'Include 2–3 more precise B2 collocations and review punctuation before submitting.',
    };
    res.status(200).json({
      draftFeedback: `${highlights.goodPoint} ${highlights.fix} ${highlights.nextStep}`,
      highlights,
      suggestedScores: suggestedScoresMap,
      suggestedScoresList,
      aiUnavailableNotice: AI_UNAVAILABLE_MESSAGE,
    });
  }
}
