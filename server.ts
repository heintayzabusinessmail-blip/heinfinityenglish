import 'dotenv/config';
import express from 'express';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { GoogleGenAI } from '@google/genai';
import { parseAttachedB2CsvToBankAndQuizzes } from './src/utils/b2BankLoader';
import { gradeSingleQuestion } from './src/utils/quizEngine';
import type { QuizAnswerRecord, QuizQuestion } from './src/types/hq';
import { handleYouTubeQuestionsRequest } from './api/exam/youtube-questions';
import { handleDriveAudioRequest } from './api/exam/drive-audio';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT || 3000);
const isProduction = process.env.NODE_ENV === 'production';

// Lazily loaded in-memory index of the attached B2 Question Bank (keys stay strictly on the server)
let cachedB2KeyMap: Map<string, QuizQuestion> | null = null;

function getServerB2QuestionMap(): Map<string, QuizQuestion> {
  if (cachedB2KeyMap) return cachedB2KeyMap;
  const csvPath = path.resolve(
    __dirname,
    'public',
    'assets',
    'aistudio',
    'Heinfinity_B2_Question_Bank_Units1-10_no_listening_6be1bbf1.csv'
  );
  const map = new Map<string, QuizQuestion>();
  try {
    if (fs.existsSync(csvPath)) {
      const csvText = fs.readFileSync(csvPath, 'utf-8');
      const parsed = parseAttachedB2CsvToBankAndQuizzes(csvText, {
        actor: { uid: 'server', displayName: 'Heinfinity Server' },
      });
      for (const item of parsed.bankItems) {
        map.set(item.id, item);
      }
    }
  } catch (err) {
    console.error('Failed to index B2 server answer keys:', err);
  }
  cachedB2KeyMap = map;
  return map;
}

function getGeminiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error(
      'GEMINI_API_KEY is not configured. Please check your key in Settings > Secrets.'
    );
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
  return rawMessage || 'AI request failed. Please try again.';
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
      const isAuthError =
        msg.includes('GEMINI_API_KEY is not configured') ||
        msg.includes('PERMISSION_DENIED') ||
        msg.includes('API_KEY_INVALID');
      if (isAuthError) {
        throw err;
      }
      console.warn(`[Gemini] Attempt with ${attempt.model} failed:`, msg.slice(0, 220));
    }
  }
  throw lastError instanceof Error ? lastError : new Error('Gemini request failed.');
}

async function startServer() {
  const app = express();
  app.use((_req, res, next) => {
    res.setHeader('Permissions-Policy', 'camera=(self), microphone=(self), geolocation=()');
    next();
  });
  app.use(express.json({ limit: '2mb' }));

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, service: 'heinfinity-hq' });
  });

  app.get('/api/exam/time', (_req, res) => {
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
    const nowMs = Date.now();
    res.json({ ok: true, nowMs, iso: new Date(nowMs).toISOString() });
  });

  /**
   * Part 7: Server-side practice grader for B2 Question Bank items.
   * Answer keys and teacher explanations stay on the server and are returned ONLY
   * after the student submits an answer for grading.
   */
  app.post('/api/practice/grade', (req, res) => {
    try {
      const body = req.body as {
        items?: { questionId?: unknown; answer?: unknown; isOptional?: unknown }[];
      };
      if (!Array.isArray(body?.items) || body.items.length === 0 || body.items.length > 80) {
        res.status(400).json({ error: 'Provide between 1 and 80 submitted answers to grade.' });
        return;
      }

      const keyMap = getServerB2QuestionMap();
      const gradedAnswers: QuizAnswerRecord[] = [];
      let optionalSpeakingFound = false;
      let optionalSpeakingAnswered = false;
      let optionalSpeakingMax = 0;

      for (const entry of body.items) {
        const qId = typeof entry?.questionId === 'string' ? entry.questionId.trim() : '';
        if (!qId || qId.length > 80) continue;
        const bankQ = keyMap.get(qId);
        if (!bankQ) continue;
        const optFlag =
          typeof entry.isOptional === 'boolean' ? entry.isOptional : undefined;
        const graded = gradeSingleQuestion(bankQ, entry.answer ?? '', {
          isOptional: optFlag,
        });
        if (graded.questionType === 'speaking' && graded.isOptional) {
          optionalSpeakingFound = true;
          optionalSpeakingMax += Math.max(1, Number(bankQ.points) || 10);
          if (!graded.skipped) optionalSpeakingAnswered = true;
        }
        gradedAnswers.push(graded);
      }

      if (gradedAnswers.length === 0) {
        res.status(404).json({ error: 'No matching server-bank questions found.' });
        return;
      }

      const hasRequiredTeacherReview = gradedAnswers.some(
        (a) => a.needsTeacherReview && !(a.isOptional && a.questionType === 'speaking')
      );
      const countedAnswers = gradedAnswers.filter(
        (a) => !a.skipped && !(a.isOptional && a.questionType === 'speaking')
      );
      const score = Number(
        countedAnswers.reduce((sum, a) => sum + (a.pointsEarned || 0), 0).toFixed(2)
      );
      const autoMax = countedAnswers
        .filter((a) => !a.needsTeacherReview)
        .reduce((sum, a) => sum + (a.maxPoints || 0), 0);
      const countedMax = countedAnswers.reduce((sum, a) => sum + (a.maxPoints || 0), 0);
      const effectiveMaxScore = autoMax > 0 ? autoMax : countedMax;
      const scorePct =
        effectiveMaxScore > 0 ? Math.min(100, Math.round((score / effectiveMaxScore) * 100)) : 100;
      const stars = scorePct >= 90 ? 3 : scorePct >= 70 ? 2 : scorePct >= 40 ? 1 : 0;
      const xpEarned = Math.max(10, Math.round(score * 10 + stars * 15));
      const optionalSpeakingStatus = !optionalSpeakingFound
        ? 'none'
        : optionalSpeakingAnswered
          ? 'waiting_teacher'
          : 'not_done';

      res.json({
        answers: gradedAnswers,
        score,
        maxScore: Math.max(1, effectiveMaxScore || 1),
        scorePct,
        stars,
        starsEarned: stars,
        xpEarned,
        teacherReviewNeeded: hasRequiredTeacherReview,
        optionalSpeakingStatus,
        ...(optionalSpeakingMax > 0 ? { optionalSpeakingMaxScore: optionalSpeakingMax } : {}),
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Server grading failed.';
      console.error('Practice grade error:', message);
      res.status(500).json({ error: message });
    }
  });

  /**
   * Phase 2 & 5B: Server-side Gemini "Draft feedback & suggested rubric score"
   * for Short Answer, Writing, and Speaking submissions.
   * Teachers MUST review, edit, and explicitly approve this draft before students see it.
   */
  app.post('/api/gemini/draft-feedback', async (req, res) => {
    const body = req.body as {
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
            draftFeedback: {
              type: 'string',
              description: 'Warm, constructive feedback paragraph for the teacher to edit and approve.',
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
          required: ['draftFeedback', 'highlights', 'suggestedScoresList'],
        },
      });

      const suggestedScoresMap: Record<string, number> = {};
      (parsed.suggestedScoresList || []).forEach((item) => {
        suggestedScoresMap[item.key] = item.score;
      });

      res.json({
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
  });

  /**
   * Part 5B (B3): AI Question Assistant — drafts questions for Teacher Hein's Drafts Tray.
   * Golden Rule: AI ONLY creates drafts. Nothing AI-made is ever published or shown to students
   * until Teacher Hein reviews and approves it.
   */
  app.post('/api/gemini/draft-questions', async (req, res) => {
    const body = req.body as {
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
      action?:
        | 'generate'
        | 'regenerate'
        | 'easier'
        | 'harder'
        | 'distractors'
        | 'explanation'
        | 'more_like_this'
        | 'passage_to_8'
        | 'version_b';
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

      const parsed = await runGeminiJsonInteraction<{
        drafts?: Record<string, unknown>[];
      }>({
        input: instructionLines.join('\n'),
        systemInstruction:
          'You are an experienced British/International English (CELTA/TESOL) item writer assisting Teacher Hein at Heinfinity English (Myanmar). Write clear, natural, level-appropriate DRAFT questions with unambiguous answer keys, plausible distractors, short helpful explanations, hints, and concise grammar/vocabulary tags. Never include culturally insensitive content. Return valid JSON only.',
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
        const acceptedAnswers = Array.isArray(d.acceptedAnswers)
          ? d.acceptedAnswers.map(String)
          : [];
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

      res.json({ drafts: normalizedDrafts, questions: normalizedDrafts });
    } catch (error) {
      const rawMessage = error instanceof Error ? error.message : 'Failed to draft questions.';
      console.error('Gemini draft-questions error:', rawMessage);
      res.status(getHttpStatusForError(rawMessage)).json({
        error: formatGeminiErrorMessage(rawMessage),
      });
    }
  });

  /**
   * Part 5B (B3): AI Quality Check — audits teacher or AI-drafted questions for:
   * - two possible correct answers
   * - unclear wording
   * - wrong answer key
   * - CEFR level too high or too low
   * - repeated or weak distractors
   */
  app.post('/api/gemini/quality-check', async (req, res) => {
    const { levelId = 'B2', questions = [] } = req.body as {
      levelId?: string;
      questions?: Record<string, unknown>[];
    };

    if (!Array.isArray(questions) || questions.length === 0) {
      res.status(400).json({ error: 'Provide at least one question to check.' });
      return;
    }

    try {
      const prompt = [
        `Target CEFR level: ${levelId}`,
        'Audit each question below for: (1) two possible correct answers, (2) unclear wording, (3) wrong answer key, (4) CEFR level too high or too low, (5) repeated or implausible distractors.',
        'Return findings with questionIndex (0-based index in the input array), questionId, status ("ok" | "warning" | "error"), category ("ambiguous_answers" | "unclear_wording" | "wrong_key" | "level_mismatch" | "weak_distractor"), issue description, suggestedFix, and optional patchedPrompt / patchedExplanation / patchedCorrectLetter.',
        '',
        JSON.stringify(questions.slice(0, 20)),
      ].join('\n');

      const parsed = await runGeminiJsonInteraction<{
        findings?: Record<string, unknown>[];
      }>({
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

      const rawFindings: Record<string, unknown>[] = Array.isArray(parsed.findings) ? parsed.findings : [];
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
      res.json({ findings: normalized });
    } catch (error) {
      const rawMessage = error instanceof Error ? error.message : 'Quality check failed.';
      console.error('Gemini quality-check error:', rawMessage);
      res.status(getHttpStatusForError(rawMessage)).json({
        error: formatGeminiErrorMessage(rawMessage),
      });
    }
  });

  /**
   * Part 6A (Section 4): AI Writing originality/style check & Speaking transcript/rubric draft helper.
   * Golden Rule: Advisory teacher-only draft suggestion. Teacher Hein always reviews and approves.
   */
  app.post('/api/gemini/writing-speaking-check', async (req, res) => {
    const {
      skill = 'Writing',
      levelId = 'B2',
      taskPrompt = '',
      studentResponse = '',
      modelAnswer = '',
      rubricCriteria = [],
    } = req.body as {
      skill?: 'Writing' | 'Speaking';
      levelId?: string;
      taskPrompt?: string;
      studentResponse?: string;
      modelAnswer?: string;
      rubricCriteria?: { key?: string; label?: string; maxPoints?: number }[];
    };

    const trimmed = String(studentResponse || '').trim();
    if (trimmed.length < 10) {
      res.status(400).json({
        error: 'Please provide at least 10 characters of student writing or speaking transcript to run an AI draft check.',
      });
      return;
    }

    try {
      const criteriaSummary =
        Array.isArray(rubricCriteria) && rubricCriteria.length > 0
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
          'You are a careful CELTA/TESOL assessment assistant for Teacher Hein at Heinfinity English. For Writing, provide a gentle, non-accusatory originality/style note (e.g. whether vocabulary/syntax looks consistent with the target CEFR level or unusually formulaic/copied — explicitly a suggestion only for the teacher to verify). For both Writing and Speaking, suggest a fair draft total score, criterion breakdown, and 3 concise feedback points (strength, area to fix, next step) in clear British/International English. Return valid JSON only.',
        schema: {
          type: 'object',
          properties: {
            originalitySignal: {
              type: 'string',
              description: 'Low concern | Check style consistency | Possible memorised/copied phrases (suggestion only)',
            },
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

      res.json(parsed);
    } catch (error) {
      const rawMessage = error instanceof Error ? error.message : 'AI draft check failed.';
      console.error('Gemini writing-speaking-check error:', rawMessage);
      res.status(getHttpStatusForError(rawMessage)).json({
        error: formatGeminiErrorMessage(rawMessage),
      });
    }
  });

  // Check whether a Google Slides / Google Drive / Google Docs link is shared publicly ("Anyone with the link can view")
  const handleCheckGoogleShare = async (rawUrl: string) => {
    const trimmed = (rawUrl || '').trim();
    if (!trimmed) {
      return {
        isGoogleUrl: false,
        isPublic: true,
        status: 'empty' as const,
        embedUrl: '',
      };
    }

    const isGoogle =
      /docs\.google\.com\/(presentation|document|spreadsheets|forms)\//i.test(trimmed) ||
      /drive\.google\.com\/(file\/d\/|open\?id=|uc\?)/i.test(trimmed);

    if (!isGoogle) {
      return {
        isGoogleUrl: false,
        isPublic: true,
        status: 'non_google' as const,
        embedUrl: trimmed,
      };
    }

    let checkUrl = trimmed;
    let embedUrl = trimmed;

    const presPubMatch = trimmed.match(/docs\.google\.com\/presentation\/d\/e\/([a-zA-Z0-9_-]+)/i);
    const presMatch = trimmed.match(/docs\.google\.com\/presentation\/d\/([a-zA-Z0-9_-]+)/i);
    const docMatch = trimmed.match(/docs\.google\.com\/document\/d\/([a-zA-Z0-9_-]+)/i);
    const driveFileMatch =
      trimmed.match(/drive\.google\.com\/file\/d\/([a-zA-Z0-9_-]+)/i) ||
      trimmed.match(/drive\.google\.com\/(?:open|uc)\?(?:[^#]*&)?id=([a-zA-Z0-9_-]+)/i);

    if (presPubMatch) {
      const pubId = presPubMatch[1];
      embedUrl = `https://docs.google.com/presentation/d/e/${pubId}/embed?start=false&loop=false&delayms=3000`;
      checkUrl = embedUrl;
    } else if (presMatch) {
      const docId = presMatch[1];
      embedUrl = `https://docs.google.com/presentation/d/${docId}/embed?start=false&loop=false&delayms=3000`;
      checkUrl = embedUrl;
    } else if (docMatch) {
      const docId = docMatch[1];
      embedUrl = `https://docs.google.com/document/d/${docId}/preview`;
      checkUrl = embedUrl;
    } else if (driveFileMatch) {
      const fileId = driveFileMatch[1];
      embedUrl = `https://drive.google.com/file/d/${fileId}/preview`;
      checkUrl = embedUrl;
    }

    try {
      let currentUrl = checkUrl;
      for (let hop = 0; hop < 3; hop += 1) {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), 6500);
        const resp = await fetch(currentUrl, {
          method: 'GET',
          redirect: 'manual',
          signal: controller.signal,
          headers: {
            'User-Agent':
              'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
            Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
          },
        });
        clearTimeout(timer);

        if (resp.status === 401 || resp.status === 403) {
          return {
            isGoogleUrl: true,
            isPublic: false,
            status: 'private' as const,
            httpStatus: resp.status,
            embedUrl,
          };
        }

        if (resp.status === 404) {
          return {
            isGoogleUrl: true,
            isPublic: false,
            status: 'not_found' as const,
            httpStatus: resp.status,
            embedUrl,
          };
        }

        if (resp.status >= 300 && resp.status < 400) {
          const loc = resp.headers.get('location') || '';
          if (
            /accounts\.google\.com|ServiceLogin|InteractiveLogin| AccountChooser/i.test(loc)
          ) {
            return {
              isGoogleUrl: true,
              isPublic: false,
              status: 'private' as const,
              httpStatus: resp.status,
              embedUrl,
            };
          }
          if (loc.startsWith('http')) {
            currentUrl = loc;
            continue;
          }
          break;
        }

        if (resp.status === 200) {
          const snippet = (await resp.text()).slice(0, 4000);
          if (
            /accounts\.google\.com\/ServiceLogin|<title>\s*Sign in\s*-\s*Google Accounts/i.test(
              snippet
            )
          ) {
            return {
              isGoogleUrl: true,
              isPublic: false,
              status: 'private' as const,
              httpStatus: 200,
              embedUrl,
            };
          }
          return {
            isGoogleUrl: true,
            isPublic: true,
            status: 'public' as const,
            httpStatus: 200,
            embedUrl,
          };
        }
        break;
      }

      return {
        isGoogleUrl: true,
        isPublic: true,
        status: 'public' as const,
        embedUrl,
      };
    } catch {
      return {
        isGoogleUrl: true,
        isPublic: true,
        status: 'unknown' as const,
        embedUrl,
      };
    }
  };

  app.get('/api/check-google-share', async (req, res) => {
    const url = typeof req.query.url === 'string' ? req.query.url : '';
    const result = await handleCheckGoogleShare(url);
    res.json(result);
  });

  app.post('/api/check-google-share', async (req, res) => {
    const url = typeof req.body?.url === 'string' ? req.body.url : '';
    const result = await handleCheckGoogleShare(url);
    res.json(result);
  });

  app.post('/api/notify', async (req, res) => {
    const to = typeof req.body?.to === 'string' ? req.body.to.trim() : '';
    const subject = typeof req.body?.subject === 'string' ? req.body.subject.trim() : 'Heinfinity English Notification';
    const text = typeof req.body?.text === 'string' ? req.body.text.trim() : '';
    if (!to || !subject) {
      res.status(400).json({ ok: false, error: 'Missing recipient email (to) or subject.' });
      return;
    }
    const resendKey = process.env.RESEND_API_KEY;
    if (!resendKey) {
      res.json({
        ok: true,
        status: 'skipped_no_api_key',
        detail: 'RESEND_API_KEY is not configured; in-app notification delivered.',
      });
      return;
    }
    try {
      const resp = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${resendKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          from: process.env.RESEND_FROM_EMAIL || 'Heinfinity English <notifications@heinfinityenglish.com>',
          to: [to],
          subject,
          text: text || subject,
        }),
      });
      if (!resp.ok) {
        res.json({ ok: false, status: 'provider_error', httpStatus: resp.status });
        return;
      }
      res.json({ ok: true, status: 'sent' });
    } catch (err) {
      res.json({
        ok: false,
        status: 'network_error',
        detail: err instanceof Error ? err.message : 'Failed to send email.',
      });
    }
  });

  app.post('/api/exam/youtube-questions', async (req, res) => {
    const apiRes = {
      status: (code: number) => {
        res.status(code);
        return apiRes;
      },
      json: (payload: unknown) => {
        res.json(payload);
      },
    };
    await handleYouTubeQuestionsRequest(
      {
        method: req.method,
        headers: req.headers as Record<string, string | string[] | undefined>,
        body: req.body,
      },
      apiRes
    );
  });

  app.get('/api/exam/drive-audio', async (req, res) => {
    await handleDriveAudioRequest(req as never, res);
  });
  app.head('/api/exam/drive-audio', async (req, res) => {
    await handleDriveAudioRequest(req as never, res);
  });

  if (!isProduction) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true, hmr: false, ws: false },
      appType: 'spa',
    });
    // In Vite 8 middlewareMode with hmr: false, /@vite/client still defaults hmrPort to 24678
    // and throws an unhandled rejection when the WebSocket fails to open. Keep all real Vite
    // client exports (updateStyle, removeStyle, createHotContext, injectQuery, ErrorOverlay)
    // while disabling the top-level WebSocket auto-connect.
    app.get('/@vite/client', async (_req, res, next) => {
      try {
        const result = await vite.transformRequest('/@vite/client');
        if (!result?.code) {
          next();
          return;
        }
        const patchedCode = result.code.replace(
          /transport\.connect\([^\n;]*\);/g,
          '/* HMR WebSocket disabled */'
        );
        res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
        res.setHeader('Cache-Control', 'no-cache');
        res.status(200).send(patchedCode);
      } catch (err) {
        next(err);
      }
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Heinfinity English server running on http://0.0.0.0:${PORT}`);
  });
}

startServer();
