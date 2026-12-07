import React, { useState } from 'react';
import { CheckCircle2, Eye, EyeOff, Printer, X } from 'lucide-react';
import { Quiz, QuizQuestion } from '../types/hq';
import { LETTERS, normalizeQuestionType, QUESTION_TYPE_META } from '../utils/quizEngine';

interface PrintableQuizSheetProps {
  quiz: Quiz;
  onClose: () => void;
}

function renderAnswerSummary(q: QuizQuestion): string {
  const t = normalizeQuestionType(q.type);
  switch (t) {
    case 'mcq':
      if (q.correctLetter && q.options) {
        const idx = LETTERS.indexOf(q.correctLetter.toUpperCase());
        return idx >= 0 ? `${q.correctLetter}. ${q.options[idx] || ''}` : q.correctLetter;
      }
      return q.correctLetter || '—';
    case 'multi_select':
      return (q.correctLetters || [])
        .map((l) => {
          const idx = LETTERS.indexOf(l.toUpperCase());
          return idx >= 0 && q.options ? `${l}. ${q.options[idx]}` : l;
        })
        .join('; ') || '—';
    case 'true_false':
      return q.correctBoolean || '—';
    case 'fill_blank':
    case 'word_formation':
    case 'error_correction':
      return (q.acceptedAnswers || []).join(' / ') || '—';
    case 'dropdown_gaps':
      return (q.dropdownGaps || [])
        .map((g, i) => `[[${i + 1}]] ${g.correctOption}`)
        .join(' · ') || '—';
    case 'matching':
      return (q.matchingPairs || []).map((p) => `${p.left} → ${p.right}`).join(' · ') || '—';
    case 'ordering':
      return (q.correctOrder || []).join(' ') || '—';
    case 'categorise':
      return (q.categoriseItems || []).map((i) => `${i.item} (${i.category})`).join(' · ') || '—';
    case 'short_answer':
      return (q.acceptedAnswers || []).join(' / ') || 'Teacher graded (open response)';
    case 'writing':
    case 'speaking':
      return 'Rubric graded by teacher';
    case 'poll':
      return 'Unscored poll / word cloud';
    default:
      return 'See sub-questions below';
  }
}

export const PrintableQuizSheet: React.FC<PrintableQuizSheetProps> = ({ quiz, onClose }) => {
  const [includeAnswerKey, setIncludeAnswerKey] = useState(false);

  const handlePrint = () => {
    window.print();
  };

  const renderQuestionBlock = (q: QuizQuestion, label: string) => {
    const t = normalizeQuestionType(q.type);
    const meta = QUESTION_TYPE_META[t];
    return (
      <div
        key={q.id}
        className="rounded-xl border border-[#EFE5E3] p-4 space-y-2.5 bg-white break-inside-avoid"
      >
        <div className="flex items-start justify-between gap-3">
          <p className="font-medium text-sm text-[#1F1A1C] leading-relaxed">
            <span className="font-bold text-[#8A1F31] mr-2">{label}</span>
            {q.prompt}
            {q.baseWord && (
              <span className="ml-2 inline-block px-2 py-0.5 rounded bg-[#FAF5F4] border border-[#EFE5E3] font-mono text-xs font-semibold">
                ({q.baseWord})
              </span>
            )}
          </p>
          <span className="text-[11px] font-medium text-[#6E6468] shrink-0">
            {meta.shortLabel} · {q.points || 0} pt{(q.points || 0) === 1 ? '' : 's'}
          </span>
        </div>

        {q.passageText && (
          <div className="rounded-lg bg-[#FCF8F7] border border-[#EFE5E3] p-3 text-xs leading-relaxed whitespace-pre-wrap text-[#1F1A1C]">
            {q.passageTitle && <p className="font-semibold mb-1">{q.passageTitle}</p>}
            {q.passageText}
          </div>
        )}

        {q.audioUrl && (
          <p className="text-xs text-[#6E6468]">
            Audio link: <span className="underline">{q.audioUrl}</span>
            {q.playLimit ? ` (Play limit: ${q.playLimit}x)` : ''}
          </p>
        )}

        {includeAnswerKey && q.transcript && (
          <div className="rounded-lg bg-[#FFF6E0]/60 border border-[#EFE5E3] p-2.5 text-xs text-[#1F1A1C]">
            <strong>Transcript (Teacher copy):</strong> {q.transcript}
          </div>
        )}

        {(t === 'mcq' || t === 'multi_select' || t === 'poll') && q.options && q.options.length > 0 && (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 pt-1">
            {q.options.map((opt, oi) => (
              <div key={oi} className="text-xs text-[#1F1A1C] flex items-center gap-2">
                <span className="w-5 h-5 rounded-full border border-[#CFC3C7] inline-flex items-center justify-center text-[10px] font-semibold">
                  {LETTERS[oi]}
                </span>
                <span>{opt}</span>
              </div>
            ))}
          </div>
        )}

        {t === 'true_false' && (
          <div className="flex items-center gap-4 text-xs text-[#1F1A1C] pt-1">
            <span>☐ True</span>
            <span>☐ False</span>
            {q.includeNotGiven && <span>☐ Not given</span>}
          </div>
        )}

        {t === 'dropdown_gaps' && q.dropdownGaps && q.dropdownGaps.length > 0 && (
          <div className="space-y-1 text-xs text-[#6E6468] pt-1">
            {q.dropdownGaps.map((g, gi) => (
              <p key={gi}>
                Gap [[{gi + 1}]]: {(g.options || []).join(' / ')}
              </p>
            ))}
          </div>
        )}

        {t === 'matching' && q.matchingPairs && q.matchingPairs.length > 0 && (
          <div className="grid grid-cols-2 gap-3 text-xs pt-1">
            <div className="space-y-1">
              {q.matchingPairs.map((p, pi) => (
                <p key={pi}>
                  {pi + 1}. {p.left} — ______
                </p>
              ))}
            </div>
            <div className="space-y-1">
              {q.matchingPairs.map((p, pi) => (
                <p key={pi}>
                  {LETTERS[pi]}. {p.right}
                </p>
              ))}
            </div>
          </div>
        )}

        {t === 'ordering' && q.correctOrder && (
          <p className="text-xs text-[#6E6468]">
            Words / items: {[...(q.correctOrder || [])].sort().join(' · ')}
            <br />
            Answer: ______________________________________________________
          </p>
        )}

        {t === 'categorise' && q.categories && q.categoriseItems && (
          <div className="text-xs space-y-1 pt-1">
            <p className="font-medium">Categories: {(q.categories || []).join(' | ')}</p>
            <p className="text-[#6E6468]">
              Items to sort: {(q.categoriseItems || []).map((i) => i.item).join(', ')}
            </p>
          </div>
        )}

        {(t === 'fill_blank' || t === 'word_formation' || t === 'error_correction') && (
          <p className="text-xs text-[#6E6468] pt-1">Answer: ___________________________________</p>
        )}

        {(t === 'short_answer' || t === 'writing') && (
          <div className="space-y-2 pt-2">
            <div className="border-b border-[#CFC3C7] h-5" />
            <div className="border-b border-[#CFC3C7] h-5" />
            {t === 'writing' && (
              <>
                <div className="border-b border-[#CFC3C7] h-5" />
                <div className="border-b border-[#CFC3C7] h-5" />
                {(q.minWords || q.maxWords) && (
                  <p className="text-[11px] text-[#6E6468]">
                    Word guide: {q.minWords || 0}–{q.maxWords || 250} words
                  </p>
                )}
              </>
            )}
          </div>
        )}

        {t === 'speaking' && (
          <p className="text-xs text-[#6E6468] pt-1">
            Speaking prompt — submit voice note link or record in Heinfinity English portal.
          </p>
        )}

        {(t === 'reading_set' || t === 'listening_set') && q.subQuestions && q.subQuestions.length > 0 && (
          <div className="pl-3 border-l-2 border-[#EFE5E3] space-y-2.5 pt-2">
            {q.subQuestions.map((sub, si) => renderQuestionBlock(sub, `${label}${LETTERS[si].toLowerCase()})`))}
          </div>
        )}

        {includeAnswerKey && t !== 'reading_set' && t !== 'listening_set' && (
          <div className="rounded-lg bg-[#E8F5EE] border border-[#2E8B57]/30 px-3 py-2 text-xs text-[#1F6A41] space-y-1">
            <div className="font-semibold flex items-center gap-1.5">
              <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
              Answer key: {renderAnswerSummary(q)}
            </div>
            {q.explanation && <p className="text-[#1F1A1C]/80">Explanation: {q.explanation}</p>}
          </div>
        )}
      </div>
    );
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-center justify-center p-3 sm:p-6 overflow-y-auto print:static print:bg-white print:p-0">
      <div className="w-full max-w-4xl bg-white border border-[#EFE5E3] rounded-2xl shadow-2xl overflow-hidden my-auto max-h-[94vh] flex flex-col print:max-h-none print:shadow-none print:border-0">
        {/* Toolbar (hidden on print) */}
        <div className="px-5 py-3.5 bg-[#FCF8F7] border-b border-[#EFE5E3] flex flex-wrap items-center justify-between gap-3 print:hidden">
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setIncludeAnswerKey((v) => !v)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-[#EFE5E3] bg-white text-xs font-semibold text-[#1F1A1C] hover:border-[#8A1F31] cursor-pointer"
            >
              {includeAnswerKey ? <Eye className="w-3.5 h-3.5 text-[#8A1F31]" /> : <EyeOff className="w-3.5 h-3.5 text-[#6E6468]" />}
              {includeAnswerKey ? 'Teacher copy (with answer key)' : 'Student copy (no answer key)'}
            </button>
          </div>
          <div className="flex items-center gap-2">
            <button type="button" onClick={handlePrint} className="hq-btn-primary text-xs">
              <Printer className="w-4 h-4" />
              Print / Save PDF
            </button>
            <button
              type="button"
              onClick={onClose}
              className="w-9 h-9 rounded-xl border border-[#EFE5E3] bg-white flex items-center justify-center text-[#6E6468] hover:text-[#1F1A1C] cursor-pointer"
              aria-label="Close print preview"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Printable Document */}
        <div className="p-6 sm:p-8 overflow-y-auto space-y-5 text-[#1F1A1C] print:overflow-visible print:p-2">
          <div className="border-b border-[#EFE5E3] pb-4 flex flex-wrap items-start justify-between gap-4">
            <div>
              <p className="text-xs font-semibold uppercase tracking-wider text-[#8A1F31]">
                Heinfinity English · {quiz.levelId} · Unit {quiz.unitNumber}
                {quiz.versionLabel ? ` · ${quiz.versionLabel}` : ''}
              </p>
              <h2 className="font-heading text-xl sm:text-2xl font-bold mt-1">{quiz.title}</h2>
              {quiz.instructions && (
                <p className="text-xs text-[#6E6468] mt-1.5 max-w-2xl">{quiz.instructions}</p>
              )}
            </div>
            <div className="text-right text-xs text-[#6E6468] space-y-1">
              <p>
                <strong>Total:</strong> {quiz.maxScore} pts
              </p>
              {quiz.timeLimitMinutes ? (
                <p>
                  <strong>Time guide:</strong> {quiz.timeLimitMinutes} mins
                </p>
              ) : null}
              <p>
                <strong>Author:</strong> Teacher Hein
              </p>
            </div>
          </div>

          {!includeAnswerKey && (
            <div className="grid grid-cols-3 gap-4 text-xs text-[#6E6468] pb-2">
              <div className="border-b border-[#CFC3C7] pb-1">Student Name:</div>
              <div className="border-b border-[#CFC3C7] pb-1">Class:</div>
              <div className="border-b border-[#CFC3C7] pb-1">Date / Score:</div>
            </div>
          )}

          <div className="space-y-3">
            {quiz.questions.map((q, idx) => renderQuestionBlock(q, `${idx + 1}.`))}
          </div>
        </div>
      </div>
    </div>
  );
};
