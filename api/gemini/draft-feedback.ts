import 'dotenv/config';
import { GoogleGenAI } from '@google/genai';

export interface DraftFeedbackApiRequest {
  method?: string;
  body?: unknown;
}

export interface DraftFeedbackApiResponse {
  status: (code: number) => DraftFeedbackApiResponse;
  json: (body: unknown) => void;
}

interface RubricCriterionInput {
  key?: string;
  name?: string;
  label?: string;
  maxScore?: number;
  maxPoints?: number;
  step?: number;
}

interface DraftFeedbackPayload {
  studentName?: string;
  levelId?: string;
  assignmentTitle?: string;
  title?: string;
  assessmentType?: string;
  taskInstructions?: string;
  writingText?: string;
  contentText?: string;
  attachmentInfo?: string;
  mediaDataUrl?: string;
  scoreSummary?: string;
  currentScores?: Record<string, number | null | undefined>;
  teacherNotes?: string;
  existingFeedback?: string;
  mode?: 'draft' | 'polish' | 'shorter' | 'bilingual';
  language?: 'en' | 'en_my' | 'my';
  tone?: 'warm' | 'concise' | 'detailed';
  rubricCriteria?: RubricCriterionInput[];
  criteria?: RubricCriterionInput[];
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

type InteractionContentBlock =
  | { type: 'text'; text: string }
  | { type: 'image'; mime_type: string; data: string }
  | { type: 'audio'; mime_type: string; data: string };

function parseSupportedMediaDataUrl(
  rawUrl?: string
): { type: 'image' | 'audio'; mime_type: string; data: string } | null {
  if (typeof rawUrl !== 'string') return null;
  const trimmed = rawUrl.trim();
  // Cap at ~2.8MB base64 (~2MB binary) so requests stay fast and within payload limits
  if (!trimmed.startsWith('data:') || trimmed.length > 2_800_000) return null;
  const match = /^data:((?:image|audio)\/[a-zA-Z0-9.+-]+)(?:;[^,]*)?;base64,([A-Za-z0-9+/=\s]+)$/.exec(
    trimmed
  );
  if (!match) return null;
  const mimeType = match[1].toLowerCase();
  const base64Data = match[2].replace(/\s+/g, '');
  if (!base64Data) return null;
  if (mimeType.startsWith('image/')) {
    return { type: 'image', mime_type: mimeType, data: base64Data };
  }
  if (mimeType.startsWith('audio/')) {
    return { type: 'audio', mime_type: mimeType, data: base64Data };
  }
  return null;
}

async function runGeminiJsonInteraction<T>(params: {
  input: string | InteractionContentBlock[];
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
        input: params.input as never,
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

function clampCriterionScore(rawScore: number, maxPoints: number, step?: number): number {
  const safe = Number.isFinite(rawScore) ? Math.max(0, Math.min(maxPoints, rawScore)) : 0;
  if (step === 0.5) {
    return Math.round(safe * 2) / 2;
  }
  return Math.round(safe);
}

export async function handleDraftFeedbackRequest(
  req: DraftFeedbackApiRequest,
  res: DraftFeedbackApiResponse
) {
  if (req.method !== 'POST') {
    res.status(405).json({ error: 'Method not allowed' });
    return;
  }

  let body: DraftFeedbackPayload = {};
  try {
    body = ((typeof req.body === 'string' ? JSON.parse(req.body) : req.body) ||
      {}) as DraftFeedbackPayload;
  } catch {
    res.status(400).json({ error: 'Invalid JSON request body.' });
    return;
  }

  const textToMark = (body.writingText || body.contentText || '').trim();
  const taskInstructions = (body.taskInstructions || '').trim();
  const assignmentTitle = (body.title || body.assignmentTitle || '').trim();
  const attachmentInfo = (body.attachmentInfo || '').trim();
  const scoreSummary = (body.scoreSummary || '').trim();
  const teacherNotes = (body.teacherNotes || '').trim();
  const existingFeedback = (body.existingFeedback || '').trim();
  const mediaBlock = parseSupportedMediaDataUrl(body.mediaDataUrl);

  const hasAnyContext = Boolean(
    textToMark ||
      mediaBlock ||
      taskInstructions ||
      assignmentTitle ||
      attachmentInfo ||
      scoreSummary ||
      teacherNotes ||
      existingFeedback
  );

  if (!hasAnyContext) {
    res.status(400).json({
      error:
        'Please include the assignment title, student submission, scores, or a short teacher note so AI can draft feedback.',
    });
    return;
  }

  const rawCriteria = body.criteria || body.rubricCriteria || [];
  const hasExplicitCriteria = Array.isArray(rawCriteria) && rawCriteria.length > 0;
  const criteriaList = hasExplicitCriteria
    ? rawCriteria.slice(0, 12).map((c) => ({
        key: String(c.key || (c.label || c.name || 'criterion').toLowerCase()).slice(0, 64),
        label: String(c.label || c.name || 'Criterion').slice(0, 80),
        maxPoints: Number.isFinite(Number(c.maxPoints ?? c.maxScore))
          ? Math.max(1, Math.min(100, Number(c.maxPoints ?? c.maxScore)))
          : 5,
        step: c.step === 0.5 ? 0.5 : 1,
      }))
    : [];

  const mode = body.mode || 'draft';
  const language = body.language || (mode === 'bilingual' ? 'en_my' : 'en');
  const tone = body.tone || (mode === 'shorter' ? 'concise' : 'warm');

  const languageGuide =
    language === 'my'
      ? 'Write the feedback in natural, polite, encouraging spoken Myanmar (Burmese) that an English teacher in Myanmar uses with students. Keep any English corrected examples in English.'
      : language === 'en_my'
        ? 'Write the feedback in clear, warm British/International English first (2-3 sentences), followed by a short, natural Myanmar (Burmese) summary (1-2 sentences) on a new line.'
        : 'Write the feedback in clear, warm British/International English tailored to the student CEFR level.';

  const toneGuide =
    tone === 'concise'
      ? 'Keep the overall feedback concise (1-2 short, punchy sentences).'
      : tone === 'detailed'
        ? 'Provide thorough, encouraging feedback (4-5 sentences) with clear examples and actionable advice.'
        : 'Provide warm, constructive feedback (2-3 clear sentences).';

  const modeGuide =
    mode === 'polish' && existingFeedback
      ? 'Refine and polish the teacher’s existing feedback below while preserving their intent, making it warmer, clearer, and ready to send.'
      : mode === 'shorter' && existingFeedback
        ? 'Shorten the teacher’s existing feedback below into 1-2 crisp, encouraging sentences while keeping the key point.'
        : mode === 'bilingual' && existingFeedback
          ? 'Keep the teacher’s existing English feedback clear and natural, and add a short, natural Myanmar (Burmese) summary underneath.'
          : 'Draft fresh, practical, editable teacher feedback based on all context provided.';

  const currentScoreLines =
    body.currentScores && typeof body.currentScores === 'object'
      ? Object.entries(body.currentScores)
          .filter(([, v]) => typeof v === 'number' && Number.isFinite(v))
          .map(([k, v]) => `${k}: ${v}`)
          .join(', ')
      : '';

  const promptParts: string[] = [
    `Student: ${body.studentName || 'Student'} (CEFR Level: ${body.levelId || 'General'})`,
    `Assignment / Task: ${assignmentTitle || body.assessmentType || 'Student Assignment'}`,
    body.assessmentType ? `Type: ${body.assessmentType}` : '',
    taskInstructions ? `Task Instructions: ${taskInstructions.slice(0, 1500)}` : '',
    scoreSummary ? `Score Summary: ${scoreSummary.slice(0, 500)}` : '',
    currentScoreLines ? `Teacher Selected Rubric Scores: ${currentScoreLines}` : '',
    criteriaList.length > 0
      ? `Rubric Criteria: ${criteriaList
          .map((c) => `${c.key} (${c.label}, 0-${c.maxPoints}${c.step === 0.5 ? ', 0.5 steps' : ''})`)
          .join(', ')}`
      : '',
    attachmentInfo ? `Attachment / Submission Format: ${attachmentInfo.slice(0, 500)}` : '',
    textToMark
      ? `\nStudent Written Response:\n${textToMark.slice(0, 6000)}`
      : mediaBlock
        ? `\nStudent submitted an attached ${mediaBlock.type} file (included in this request). Review it carefully.`
        : '\n(No written text body was pasted; base the editable feedback draft on the task, attachment info, scores, and teacher notes without inventing unseen errors.)',
    existingFeedback ? `\nTeacher’s Current Draft Feedback:\n${existingFeedback.slice(0, 3000)}` : '',
    teacherNotes ? `\nTeacher’s Extra Guidance / Notes:\n${teacherNotes.slice(0, 1000)}` : '',
  ].filter(Boolean);

  const promptText = promptParts.join('\n');

  const inputPayload: string | InteractionContentBlock[] = mediaBlock
    ? [mediaBlock, { type: 'text', text: promptText }]
    : promptText;

  const systemInstruction = [
    'You are an encouraging CELTA & TESOL certified English teacher assistant at Heinfinity English in Myanmar.',
    'Help the teacher draft editable, realistic, constructive feedback for ANY type of assignment (homework, writing, speaking, audio, worksheet photo, quiz, exam essay, or gradebook report).',
    languageGuide,
    toneGuide,
    modeGuide,
    'Never invent fake quotes or claim to have read text that was not provided. If the student submitted a link/file you cannot view directly, draft helpful, editable template feedback based on the task, scores, and teacher notes so the teacher can quickly customize it.',
    'Also provide: (1) highlights with goodPoint, fix, and nextStep, (2) corrections: short before -> after sentence fixes if student text/audio had errors (or empty string if not applicable), and (3) suggestedScoresList matching each provided rubric criterion key (empty array if no rubric criteria were provided).',
    'Return valid JSON only.',
  ].join(' ');

  try {
    const parsed = await runGeminiJsonInteraction<{
      draftFeedback?: string;
      corrections?: string;
      highlights?: { goodPoint: string; fix: string; nextStep: string };
      suggestedScoresList?: { key: string; criterion: string; score: number; reason: string }[];
    }>({
      input: inputPayload,
      systemInstruction,
      schema: {
        type: 'object',
        properties: {
          draftFeedback: {
            type: 'string',
            description: 'Ready-to-edit overall feedback for the student.',
          },
          corrections: {
            type: 'string',
            description:
              'Optional concrete sentence corrections (e.g. "I go yesterday" -> "I went yesterday"). Empty string if none.',
          },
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
        required: ['draftFeedback', 'corrections', 'highlights', 'suggestedScoresList'],
      },
    });

    const criteriaByKey = new Map(criteriaList.map((c) => [c.key, c]));
    const suggestedScoresMap: Record<string, number> = {};
    const sanitizedList = (parsed.suggestedScoresList || [])
      .map((item) => {
        const meta = criteriaByKey.get(item.key);
        if (!meta) return null;
        const clamped = clampCriterionScore(Number(item.score), meta.maxPoints, meta.step);
        suggestedScoresMap[meta.key] = clamped;
        return {
          key: meta.key,
          criterion: meta.label,
          score: clamped,
          reason: String(item.reason || '').slice(0, 240),
        };
      })
      .filter((x): x is NonNullable<typeof x> => x !== null);

    res.status(200).json({
      draftFeedback: String(parsed.draftFeedback || '').trim().slice(0, 3500),
      corrections: String(parsed.corrections || '').trim().slice(0, 2000),
      highlights: parsed.highlights
        ? {
            goodPoint: String(parsed.highlights.goodPoint || '').trim().slice(0, 400),
            fix: String(parsed.highlights.fix || '').trim().slice(0, 400),
            nextStep: String(parsed.highlights.nextStep || '').trim().slice(0, 400),
          }
        : undefined,
      suggestedScores: suggestedScoresMap,
      suggestedScoresList: sanitizedList,
    });
  } catch (error) {
    const rawMessage = error instanceof Error ? error.message : 'Failed to generate draft feedback.';
    console.error('Gemini draft-feedback error:', rawMessage);
    res.status(getHttpStatusForError(rawMessage)).json({
      error: formatGeminiErrorMessage(rawMessage),
    });
  }
}

export default async function handler(
  req: DraftFeedbackApiRequest,
  res: DraftFeedbackApiResponse
) {
  return handleDraftFeedbackRequest(req, res);
}
