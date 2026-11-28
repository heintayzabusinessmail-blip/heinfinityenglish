import fs from 'fs';
import path from 'path';
import { parseAttachedB2CsvToBankAndQuizzes } from '../../src/utils/b2BankLoader';
import { gradeSingleQuestion } from '../../src/utils/quizEngine';
import type { QuizAnswerRecord, QuizQuestion } from '../../src/types/hq';

interface ApiRequest {
  method?: string;
  body?: unknown;
}

interface ApiResponse {
  status: (code: number) => ApiResponse;
  json: (body: unknown) => void;
}

let cachedB2KeyMap: Map<string, QuizQuestion> | null = null;

function getServerB2QuestionMap(): Map<string, QuizQuestion> {
  if (cachedB2KeyMap) return cachedB2KeyMap;
  const csvPath = path.resolve(
    process.cwd(),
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

export default function handler(req: ApiRequest, res: ApiResponse) {
  if (req.method !== 'POST') {
    res.status(405).json({ error: 'Method not allowed' });
    return;
  }

  try {
    const body = (typeof req.body === 'string' ? JSON.parse(req.body) : req.body) as {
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
      const optFlag = typeof entry.isOptional === 'boolean' ? entry.isOptional : undefined;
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

    res.status(200).json({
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
}
