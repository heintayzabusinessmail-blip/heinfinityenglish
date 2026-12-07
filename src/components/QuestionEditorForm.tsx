import React, { useState } from 'react';
import {
  Check,
  Plus,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import {
  DropdownGapSpec,
  MatchingPair,
  QuestionDifficulty,
  QuestionSkill,
  QuestionType,
  QuizQuestion,
} from '../types/hq';
import {
  LETTERS,
  normalizeQuestionType,
  QUESTION_TYPE_META,
} from '../utils/quizEngine';

const ALL_TYPES: QuestionType[] = [
  'mcq',
  'multi_select',
  'true_false',
  'fill_blank',
  'dropdown_gaps',
  'matching',
  'ordering',
  'categorise',
  'word_formation',
  'error_correction',
  'short_answer',
  'writing',
  'speaking',
  'poll',
  'reading_set',
  'listening_set',
];

const SKILLS: QuestionSkill[] = [
  'Grammar',
  'Vocabulary',
  'Reading',
  'Listening',
  'Writing',
  'Speaking',
  'Pronunciation',
  'Mixed',
];

const DIFFICULTIES: QuestionDifficulty[] = ['Easy', 'Medium', 'Hard'];

export function createBlankQuestion(type: QuestionType = 'mcq', levelId = 'B2', unitNumber = 1): QuizQuestion {
  const id = `q_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
  const base: QuizQuestion = {
    id,
    type,
    prompt: '',
    points: type === 'poll' ? 0 : type === 'writing' || type === 'speaking' ? 10 : 1,
    levelId,
    unitNumber,
    skill: type === 'reading_set' ? 'Reading' : type === 'listening_set' ? 'Listening' : type === 'writing' ? 'Writing' : type === 'speaking' ? 'Speaking' : 'Grammar',
    difficulty: 'Medium',
    tags: [],
    hint: '',
    explanation: '',
    authorName: 'Teacher Hein',
    status: 'Approved',
  };

  switch (type) {
    case 'mcq':
      return { ...base, options: ['', '', '', ''], correctLetter: 'A' };
    case 'multi_select':
      return { ...base, options: ['', '', '', ''], correctLetters: ['A'], partialCredit: true, points: 2 };
    case 'true_false':
      return { ...base, correctBoolean: 'True', includeNotGiven: false };
    case 'fill_blank':
      return { ...base, acceptedAnswers: [''], ignoreCaseAndSpaces: true, allowSmallTypos: false, partialCredit: true };
    case 'dropdown_gaps':
      return {
        ...base,
        prompt: 'Choose the right words: By the time we [[1]], the rain [[2]].',
        dropdownGaps: [
          { options: ['arrived', 'arrive', 'arriving'], correctOption: 'arrived' },
          { options: ['had stopped', 'stops', 'stop'], correctOption: 'had stopped' },
        ],
        partialCredit: true,
        points: 2,
      };
    case 'matching':
      return {
        ...base,
        prompt: 'Match each phrase with its meaning.',
        matchingPairs: [
          { left: '', right: '' },
          { left: '', right: '' },
          { left: '', right: '' },
        ],
        partialCredit: true,
        points: 3,
      };
    case 'ordering':
      return {
        ...base,
        prompt: 'Put the words in the correct order to make a natural sentence.',
        correctOrder: ['She', 'had', 'already', 'finished', 'her', 'talk.'],
        points: 2,
      };
    case 'categorise':
      return {
        ...base,
        prompt: 'Sort each phrase into the right category.',
        categories: ['Formal', 'Informal'],
        categoriseItems: [
          { item: 'Furthermore', category: 'Formal' },
          { item: 'Plus', category: 'Informal' },
        ],
        partialCredit: true,
        points: 2,
      };
    case 'word_formation':
      return {
        ...base,
        prompt: 'Her ___ helped the whole team stay calm. (DETERMINE)',
        baseWord: 'DETERMINE',
        acceptedAnswers: ['determination'],
        ignoreCaseAndSpaces: true,
        allowSmallTypos: false,
      };
    case 'error_correction':
      return {
        ...base,
        prompt: 'Fix the underlined mistake: "He is knowing the answer since Monday." (Type the corrected verb phrase)',
        acceptedAnswers: ['has known'],
        ignoreCaseAndSpaces: true,
        allowSmallTypos: false,
      };
    case 'short_answer':
      return { ...base, acceptedAnswers: [], maxWords: 40, points: 2 };
    case 'writing':
      return { ...base, minWords: 80, maxWords: 180, points: 10, rubricId: 'writing' };
    case 'speaking':
      return { ...base, points: 10, rubricId: 'speaking', isOptional: true };
    case 'poll':
      return { ...base, options: ['Option 1', 'Option 2', 'Option 3'], pollMode: 'poll', points: 0 };
    case 'reading_set':
      return {
        ...base,
        prompt: 'Read the passage and answer the questions below.',
        passageTitle: 'Reading Passage',
        passageText: '',
        subQuestions: [createBlankQuestion('mcq', levelId, unitNumber)],
        points: 0,
      };
    case 'listening_set':
      return {
        ...base,
        prompt: 'Listen to the audio and answer the questions below.',
        audioUrl: '',
        playLimit: 2,
        transcript: '',
        subQuestions: [createBlankQuestion('mcq', levelId, unitNumber)],
        points: 0,
      };
    default:
      return base;
  }
}

interface QuestionEditorFormProps {
  question: QuizQuestion;
  onChange: (next: QuizQuestion) => void;
  onSave?: () => void;
  onCancel?: () => void;
  onAiHelper?: (action: 'distractors' | 'explanation' | 'more_like_this', q: QuizQuestion) => Promise<void>;
  aiBusy?: boolean;
  compact?: boolean;
  saveLabel?: string;
}

export const QuestionEditorForm: React.FC<QuestionEditorFormProps> = ({
  question,
  onChange,
  onSave,
  onCancel,
  onAiHelper,
  aiBusy = false,
  compact = false,
  saveLabel = 'Save question',
}) => {
  const normType = normalizeQuestionType(question.type);
  const [tagDraft, setTagDraft] = useState((question.tags || []).join(', '));
  const [orderDraft, setOrderDraft] = useState((question.correctOrder || []).join(' | '));
  const [categoriesDraft, setCategoriesDraft] = useState((question.categories || ['Category A', 'Category B']).join(', '));

  const patch = (fields: Partial<QuizQuestion>) => {
    onChange({ ...question, ...fields });
  };

  const handleTypeChange = (nextType: QuestionType) => {
    const fresh = createBlankQuestion(nextType, question.levelId || 'B2', question.unitNumber || 1);
    onChange({
      ...fresh,
      id: question.id,
      prompt: question.prompt || fresh.prompt,
      hint: question.hint || '',
      explanation: question.explanation || '',
      tags: question.tags || [],
      skill: question.skill || fresh.skill,
      difficulty: question.difficulty || 'Medium',
      bankQuestionId: question.bankQuestionId,
      aiAssisted: question.aiAssisted,
    });
  };

  const options = question.options || ['', '', '', ''];
  const updateOption = (idx: number, val: string) => {
    const next = [...options];
    next[idx] = val;
    patch({ options: next });
  };

  const addOption = () => {
    if (options.length >= 6) return;
    patch({ options: [...options, ''] });
  };

  const removeOption = (idx: number) => {
    if (options.length <= 2) return;
    const next = options.filter((_, i) => i !== idx);
    patch({ options: next });
  };

  const matchingPairs: MatchingPair[] = question.matchingPairs || [
    { left: '', right: '' },
    { left: '', right: '' },
  ];

  const dropdownGaps: DropdownGapSpec[] = question.dropdownGaps || [
    { options: ['', ''], correctOption: '' },
  ];

  return (
    <div className="space-y-4">
      {/* Row 1: Type, Skill, Difficulty, Points, Required/Optional */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
        <div>
          <label className="block text-xs font-medium text-[#6E6468] dark:text-[#A89CA0] mb-1">
            Question type
          </label>
          <select
            value={normType}
            onChange={(e) => handleTypeChange(e.target.value as QuestionType)}
            className="hq-input text-xs"
          >
            {ALL_TYPES.map((t) => (
              <option key={t} value={t}>
                {QUESTION_TYPE_META[normalizeQuestionType(t)].label}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label className="block text-xs font-medium text-[#6E6468] dark:text-[#A89CA0] mb-1">
            Skill
          </label>
          <select
            value={question.skill || 'Grammar'}
            onChange={(e) => patch({ skill: e.target.value as QuestionSkill })}
            className="hq-input text-xs"
          >
            {SKILLS.map((s) => (
              <option key={s} value={s}>
                {s}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label className="block text-xs font-medium text-[#6E6468] dark:text-[#A89CA0] mb-1">
            Difficulty
          </label>
          <select
            value={question.difficulty || 'Medium'}
            onChange={(e) => patch({ difficulty: e.target.value as QuestionDifficulty })}
            className="hq-input text-xs"
          >
            {DIFFICULTIES.map((d) => (
              <option key={d} value={d}>
                {d}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label className="block text-xs font-medium text-[#6E6468] dark:text-[#A89CA0] mb-1">
            Points {normType === 'poll' ? '(unscored)' : ''}
          </label>
          <input
            type="number"
            min={0}
            max={100}
            disabled={normType === 'poll' || normType === 'reading_set' || normType === 'listening_set'}
            value={question.points ?? 1}
            onChange={(e) => patch({ points: Math.max(0, Number(e.target.value) || 0) })}
            className="hq-input text-xs"
          />
        </div>

        <div>
          <label className="block text-xs font-medium text-[#6E6468] dark:text-[#A89CA0] mb-1">
            Requirement
          </label>
          {(() => {
            const isOpt =
              question.isOptional !== undefined ? question.isOptional : normType === 'speaking';
            return (
              <div className="grid grid-cols-2 rounded-xl border border-[#EFE5E3] dark:border-[#2E272B] bg-[#FCF8F7] dark:bg-[#181417] p-0.5 h-[38px]">
                <button
                  type="button"
                  onClick={() => patch({ isOptional: false })}
                  className={`rounded-lg text-[11px] font-medium cursor-pointer transition-colors ${
                    !isOpt
                      ? 'bg-[#8A1F31] text-white'
                      : 'text-[#6E6468] hover:text-[#1F1A1C] dark:text-[#A89CA0]'
                  }`}
                >
                  Required
                </button>
                <button
                  type="button"
                  onClick={() => patch({ isOptional: true })}
                  className={`rounded-lg text-[11px] font-medium cursor-pointer transition-colors ${
                    isOpt
                      ? 'bg-[#8A1F31] text-white'
                      : 'text-[#6E6468] hover:text-[#1F1A1C] dark:text-[#A89CA0]'
                  }`}
                >
                  Optional
                </button>
              </div>
            );
          })()}
        </div>
      </div>

      {/* Question prompt */}
      <div>
        <label className="block text-xs font-medium text-[#6E6468] dark:text-[#A89CA0] mb-1">
          Question prompt
        </label>
        <textarea
          rows={compact ? 2 : 3}
          value={question.prompt}
          onChange={(e) => patch({ prompt: e.target.value })}
          placeholder={
            normType === 'dropdown_gaps'
              ? 'Use [[1]], [[2]] where dropdown gaps appear...'
              : normType === 'fill_blank'
                ? 'Use ___ where students type the answer...'
                : 'Write the question clearly in simple English...'
          }
          className="hq-input text-sm"
        />
      </div>

      {/* Type-Specific Configuration */}
      {(normType === 'mcq' || normType === 'multi_select') && (
        <div className="space-y-2.5 rounded-xl border border-[#EFE5E3] dark:border-[#2E272B] bg-[#FCF8F7] dark:bg-white/5 p-3.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs font-semibold text-[#1F1A1C] dark:text-[#F4EDEF]">
              Options (2–6) · {normType === 'mcq' ? 'Pick 1 correct answer' : 'Tick all correct answers'}
            </span>
            <div className="flex items-center gap-2">
              {onAiHelper && (
                <button
                  type="button"
                  disabled={aiBusy}
                  onClick={() => onAiHelper('distractors', question)}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-[#EFE5E3] dark:border-[#2E272B] bg-white dark:bg-[#1F1A1D] text-[11px] font-medium text-[#8A1F31] dark:text-[#E0596F] hover:border-[#8A1F31] disabled:opacity-50 cursor-pointer"
                >
                  <Sparkles className="w-3 h-3" />
                  Add 3 distractors
                </button>
              )}
              {options.length < 6 && (
                <button
                  type="button"
                  onClick={addOption}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-[#EFE5E3] dark:border-[#2E272B] bg-white dark:bg-[#1F1A1D] text-[11px] font-medium cursor-pointer"
                >
                  <Plus className="w-3 h-3" />
                  Add option
                </button>
              )}
            </div>
          </div>

          <div className="space-y-2">
            {options.map((opt, idx) => {
              const letter = LETTERS[idx];
              const isSelected =
                normType === 'mcq'
                  ? (question.correctLetter || 'A').toUpperCase() === letter
                  : (question.correctLetters || []).includes(letter);
              return (
                <div key={idx} className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      if (normType === 'mcq') {
                        patch({ correctLetter: letter as QuizQuestion['correctLetter'] });
                      } else {
                        const prev = question.correctLetters || [];
                        const next = prev.includes(letter)
                          ? prev.filter((l) => l !== letter)
                          : [...prev, letter].sort();
                        patch({ correctLetters: next.length > 0 ? next : [letter] });
                      }
                    }}
                    title="Mark as correct"
                    className={`w-8 h-8 rounded-lg border text-xs font-semibold flex items-center justify-center shrink-0 cursor-pointer transition-colors ${
                      isSelected
                        ? 'bg-[#2E8B57] text-white border-[#2E8B57]'
                        : 'bg-white dark:bg-[#1F1A1D] border-[#EFE5E3] dark:border-[#2E272B] text-[#6E6468]'
                    }`}
                  >
                    {isSelected ? <Check className="w-4 h-4" /> : letter}
                  </button>
                  <input
                    type="text"
                    value={opt}
                    onChange={(e) => updateOption(idx, e.target.value)}
                    placeholder={`Option ${letter}`}
                    className="hq-input text-xs flex-1"
                  />
                  {options.length > 2 && (
                    <button
                      type="button"
                      onClick={() => removeOption(idx)}
                      className="p-2 text-[#6E6468] hover:text-[#C4342D] cursor-pointer"
                      aria-label="Remove option"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              );
            })}
          </div>

          {normType === 'multi_select' && (
            <label className="inline-flex items-center gap-2 text-xs text-[#6E6468] dark:text-[#A89CA0] pt-1 cursor-pointer">
              <input
                type="checkbox"
                checked={question.partialCredit !== false}
                onChange={(e) => patch({ partialCredit: e.target.checked })}
              />
              Give partial credit for partially correct selections
            </label>
          )}
        </div>
      )}

      {normType === 'true_false' && (
        <div className="rounded-xl border border-[#EFE5E3] dark:border-[#2E272B] bg-[#FCF8F7] dark:bg-white/5 p-3.5 space-y-3">
          <div className="flex flex-wrap items-center gap-2">
            {(['True', 'False', ...(question.includeNotGiven ? ['Not given'] : [])] as const).map((choice) => (
              <button
                key={choice}
                type="button"
                onClick={() => patch({ correctBoolean: choice as QuizQuestion['correctBoolean'] })}
                className={`px-3.5 py-2 rounded-xl border text-xs font-semibold cursor-pointer ${
                  question.correctBoolean === choice
                    ? 'bg-[#8A1F31] text-white border-[#8A1F31]'
                    : 'bg-white dark:bg-[#1F1A1D] border-[#EFE5E3] dark:border-[#2E272B]'
                }`}
              >
                {choice}
              </button>
            ))}
          </div>
          <label className="inline-flex items-center gap-2 text-xs text-[#6E6468] dark:text-[#A89CA0] cursor-pointer">
            <input
              type="checkbox"
              checked={Boolean(question.includeNotGiven)}
              onChange={(e) => patch({ includeNotGiven: e.target.checked })}
            />
            Include "Not given" option (IELTS Reading style)
          </label>
        </div>
      )}

      {(normType === 'fill_blank' || normType === 'word_formation' || normType === 'error_correction') && (
        <div className="rounded-xl border border-[#EFE5E3] dark:border-[#2E272B] bg-[#FCF8F7] dark:bg-white/5 p-3.5 space-y-3">
          {normType === 'word_formation' && (
            <div>
              <label className="block text-xs font-medium text-[#6E6468] mb-1">
                Base word given to student
              </label>
              <input
                type="text"
                value={question.baseWord || ''}
                onChange={(e) => patch({ baseWord: e.target.value })}
                placeholder="e.g. DETERMINE"
                className="hq-input text-xs font-mono uppercase"
              />
            </div>
          )}
          <div>
            <label className="block text-xs font-medium text-[#6E6468] mb-1">
              Accepted answer(s) — use <code className="font-mono">|</code> for alternatives and{' '}
              <code className="font-mono">||</code> for multiple gaps
            </label>
            <input
              type="text"
              value={(question.acceptedAnswers || []).join(' | ')}
              onChange={(e) =>
                patch({
                  acceptedAnswers: e.target.value
                    .split('|')
                    .map((s) => s.trim())
                    .filter((s, i, arr) => s.length > 0 || arr.length === 1),
                })
              }
              placeholder="e.g. had known | 'd known   (or multi-gap: went || had seen)"
              className="hq-input text-xs font-mono"
            />
          </div>
          <div className="flex flex-wrap gap-4 text-xs text-[#6E6468] dark:text-[#A89CA0]">
            <label className="inline-flex items-center gap-1.5 cursor-pointer">
              <input
                type="checkbox"
                checked={question.ignoreCaseAndSpaces !== false}
                onChange={(e) => patch({ ignoreCaseAndSpaces: e.target.checked })}
              />
              Ignore capitals &amp; extra spaces
            </label>
            <label className="inline-flex items-center gap-1.5 cursor-pointer">
              <input
                type="checkbox"
                checked={Boolean(question.allowSmallTypos)}
                onChange={(e) => patch({ allowSmallTypos: e.target.checked })}
              />
              Allow small typos (1 letter)
            </label>
            <label className="inline-flex items-center gap-1.5 cursor-pointer">
              <input
                type="checkbox"
                checked={question.partialCredit !== false}
                onChange={(e) => patch({ partialCredit: e.target.checked })}
              />
              Partial credit per gap
            </label>
          </div>
        </div>
      )}

      {normType === 'dropdown_gaps' && (
        <div className="rounded-xl border border-[#EFE5E3] dark:border-[#2E272B] bg-[#FCF8F7] dark:bg-white/5 p-3.5 space-y-2.5">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold">Dropdown gaps ([[1]], [[2]], …)</span>
            <button
              type="button"
              onClick={() =>
                patch({ dropdownGaps: [...dropdownGaps, { options: ['', ''], correctOption: '' }] })
              }
              className="text-xs font-medium text-[#8A1F31] hover:underline cursor-pointer"
            >
              + Add gap
            </button>
          </div>
          {dropdownGaps.map((gap, gi) => (
            <div key={gi} className="grid grid-cols-1 sm:grid-cols-12 gap-2 items-center">
              <span className="sm:col-span-1 text-xs font-mono font-semibold text-[#8A1F31]">
                [[{gi + 1}]]
              </span>
              <input
                type="text"
                value={(gap.options || []).join(', ')}
                onChange={(e) => {
                  const opts = e.target.value.split(',').map((s) => s.trim()).filter(Boolean);
                  const next = [...dropdownGaps];
                  next[gi] = { options: opts, correctOption: gap.correctOption || opts[0] || '' };
                  patch({ dropdownGaps: next });
                }}
                placeholder="Choices separated by comma (e.g. arrived, arrive, arriving)"
                className="hq-input text-xs sm:col-span-6"
              />
              <input
                type="text"
                value={gap.correctOption}
                onChange={(e) => {
                  const next = [...dropdownGaps];
                  next[gi] = { ...gap, correctOption: e.target.value };
                  patch({ dropdownGaps: next });
                }}
                placeholder="Correct choice"
                className="hq-input text-xs sm:col-span-4"
              />
              <button
                type="button"
                onClick={() => patch({ dropdownGaps: dropdownGaps.filter((_, i) => i !== gi) })}
                className="sm:col-span-1 text-[#6E6468] hover:text-[#C4342D] cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            </div>
          ))}
        </div>
      )}

      {normType === 'matching' && (
        <div className="rounded-xl border border-[#EFE5E3] dark:border-[#2E272B] bg-[#FCF8F7] dark:bg-white/5 p-3.5 space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold">Matching pairs (partial credit enabled)</span>
            <button
              type="button"
              onClick={() => patch({ matchingPairs: [...matchingPairs, { left: '', right: '' }] })}
              className="text-xs font-medium text-[#8A1F31] hover:underline cursor-pointer"
            >
              + Add pair
            </button>
          </div>
          {matchingPairs.map((pair, pi) => (
            <div key={pi} className="grid grid-cols-11 gap-2 items-center">
              <input
                type="text"
                value={pair.left}
                onChange={(e) => {
                  const next = [...matchingPairs];
                  next[pi] = { ...pair, left: e.target.value };
                  patch({ matchingPairs: next });
                }}
                placeholder={`Left item ${pi + 1}`}
                className="hq-input text-xs col-span-5"
              />
              <input
                type="text"
                value={pair.right}
                onChange={(e) => {
                  const next = [...matchingPairs];
                  next[pi] = { ...pair, right: e.target.value };
                  patch({ matchingPairs: next });
                }}
                placeholder={`Matching right item ${pi + 1}`}
                className="hq-input text-xs col-span-5"
              />
              <button
                type="button"
                onClick={() => patch({ matchingPairs: matchingPairs.filter((_, i) => i !== pi) })}
                className="col-span-1 text-[#6E6468] hover:text-[#C4342D] cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            </div>
          ))}
        </div>
      )}

      {normType === 'ordering' && (
        <div className="rounded-xl border border-[#EFE5E3] dark:border-[#2E272B] bg-[#FCF8F7] dark:bg-white/5 p-3.5 space-y-2">
          <label className="block text-xs font-semibold">
            Correct order — separate each word or sentence chunk with <code className="font-mono">|</code>
          </label>
          <input
            type="text"
            value={orderDraft}
            onChange={(e) => {
              setOrderDraft(e.target.value);
              patch({
                correctOrder: e.target.value
                  .split('|')
                  .map((s) => s.trim())
                  .filter(Boolean),
              });
            }}
            placeholder="She | had | already | left | before | we arrived."
            className="hq-input text-xs font-mono"
          />
        </div>
      )}

      {normType === 'categorise' && (
        <div className="rounded-xl border border-[#EFE5E3] dark:border-[#2E272B] bg-[#FCF8F7] dark:bg-white/5 p-3.5 space-y-3">
          <div>
            <label className="block text-xs font-semibold mb-1">
              Categories (comma-separated)
            </label>
            <input
              type="text"
              value={categoriesDraft}
              onChange={(e) => {
                setCategoriesDraft(e.target.value);
                const cats = e.target.value.split(',').map((s) => s.trim()).filter(Boolean);
                patch({ categories: cats });
              }}
              className="hq-input text-xs"
            />
          </div>
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold">Items to sort</span>
              <button
                type="button"
                onClick={() =>
                  patch({
                    categoriseItems: [
                      ...(question.categoriseItems || []),
                      { item: '', category: (question.categories || ['Category A'])[0] || '' },
                    ],
                  })
                }
                className="text-xs font-medium text-[#8A1F31] hover:underline cursor-pointer"
              >
                + Add item
              </button>
            </div>
            {(question.categoriseItems || []).map((ci, idx) => (
              <div key={idx} className="grid grid-cols-11 gap-2 items-center">
                <input
                  type="text"
                  value={ci.item}
                  onChange={(e) => {
                    const next = [...(question.categoriseItems || [])];
                    next[idx] = { ...ci, item: e.target.value };
                    patch({ categoriseItems: next });
                  }}
                  placeholder="Word or phrase"
                  className="hq-input text-xs col-span-6"
                />
                <select
                  value={ci.category}
                  onChange={(e) => {
                    const next = [...(question.categoriseItems || [])];
                    next[idx] = { ...ci, category: e.target.value };
                    patch({ categoriseItems: next });
                  }}
                  className="hq-input text-xs col-span-4"
                >
                  {(question.categories || ['Category A', 'Category B']).map((cat) => (
                    <option key={cat} value={cat}>
                      {cat}
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  onClick={() =>
                    patch({
                      categoriseItems: (question.categoriseItems || []).filter((_, i) => i !== idx),
                    })
                  }
                  className="col-span-1 text-[#6E6468] hover:text-[#C4342D] cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            ))}
          </div>
        </div>
      )}

      {normType === 'writing' && (
        <div className="grid grid-cols-2 gap-3 rounded-xl border border-[#EFE5E3] dark:border-[#2E272B] bg-[#FCF8F7] dark:bg-white/5 p-3.5">
          <div>
            <label className="block text-xs font-medium text-[#6E6468] mb-1">Minimum words</label>
            <input
              type="number"
              min={0}
              value={question.minWords ?? 80}
              onChange={(e) => patch({ minWords: Number(e.target.value) || 0 })}
              className="hq-input text-xs"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-[#6E6468] mb-1">Maximum words</label>
            <input
              type="number"
              min={10}
              value={question.maxWords ?? 200}
              onChange={(e) => patch({ maxWords: Number(e.target.value) || 200 })}
              className="hq-input text-xs"
            />
          </div>
        </div>
      )}

      {normType === 'short_answer' && (
        <div className="rounded-xl border border-[#EFE5E3] dark:border-[#2E272B] bg-[#FCF8F7] dark:bg-white/5 p-3.5 space-y-2">
          <label className="block text-xs font-medium text-[#6E6468]">
            Model answer / teacher marking guide (optional — AI can draft feedback for teacher review)
          </label>
          <input
            type="text"
            value={(question.acceptedAnswers || []).join(' | ')}
            onChange={(e) =>
              patch({
                acceptedAnswers: e.target.value
                  .split('|')
                  .map((s) => s.trim())
                  .filter(Boolean),
              })
            }
            placeholder="e.g. Because renewable energy cuts long-term electricity costs."
            className="hq-input text-xs"
          />
        </div>
      )}

      {normType === 'poll' && (
        <div className="rounded-xl border border-[#EFE5E3] dark:border-[#2E272B] bg-[#FCF8F7] dark:bg-white/5 p-3.5 space-y-2.5">
          <div className="flex items-center gap-3">
            <label className="text-xs font-semibold">Mode:</label>
            <button
              type="button"
              onClick={() => patch({ pollMode: 'poll' })}
              className={`px-3 py-1 rounded-lg text-xs border cursor-pointer ${
                (question.pollMode || 'poll') === 'poll'
                  ? 'bg-[#8A1F31] text-white border-[#8A1F31]'
                  : 'bg-white border-[#EFE5E3]'
              }`}
            >
              Quick Poll
            </button>
            <button
              type="button"
              onClick={() => patch({ pollMode: 'wordcloud' })}
              className={`px-3 py-1 rounded-lg text-xs border cursor-pointer ${
                question.pollMode === 'wordcloud'
                  ? 'bg-[#8A1F31] text-white border-[#8A1F31]'
                  : 'bg-white border-[#EFE5E3]'
              }`}
            >
              Word Cloud
            </button>
          </div>
          {(question.pollMode || 'poll') === 'poll' && (
            <div className="space-y-1.5">
              {options.map((opt, idx) => (
                <input
                  key={idx}
                  type="text"
                  value={opt}
                  onChange={(e) => updateOption(idx, e.target.value)}
                  placeholder={`Poll choice ${idx + 1}`}
                  className="hq-input text-xs"
                />
              ))}
              {options.length < 6 && (
                <button
                  type="button"
                  onClick={addOption}
                  className="text-xs font-medium text-[#8A1F31] hover:underline cursor-pointer"
                >
                  + Add poll choice
                </button>
              )}
            </div>
          )}
        </div>
      )}

      {(normType === 'reading_set' || normType === 'listening_set') && (
        <div className="rounded-xl border border-[#EFE5E3] dark:border-[#2E272B] bg-[#FCF8F7] dark:bg-white/5 p-3.5 space-y-3">
          {normType === 'reading_set' ? (
            <>
              <input
                type="text"
                value={question.passageTitle || ''}
                onChange={(e) => patch({ passageTitle: e.target.value })}
                placeholder="Reading passage title"
                className="hq-input text-xs font-semibold"
              />
              <textarea
                rows={5}
                value={question.passageText || ''}
                onChange={(e) => patch({ passageText: e.target.value })}
                placeholder="Paste the reading passage text here..."
                className="hq-input text-xs leading-relaxed"
              />
            </>
          ) : (
            <>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                <input
                  type="url"
                  value={question.audioUrl || ''}
                  onChange={(e) => patch({ audioUrl: e.target.value })}
                  placeholder="Audio URL (MP3 / Drive / Vocaroo link)"
                  className="hq-input text-xs sm:col-span-2"
                />
                <input
                  type="number"
                  min={1}
                  max={10}
                  value={question.playLimit ?? 2}
                  onChange={(e) => patch({ playLimit: Number(e.target.value) || 2 })}
                  placeholder="Play limit (e.g. 2)"
                  className="hq-input text-xs"
                />
              </div>
              <textarea
                rows={3}
                value={question.transcript || ''}
                onChange={(e) => patch({ transcript: e.target.value })}
                placeholder="Teacher-only audio transcript (hidden from students during test)"
                className="hq-input text-xs"
              />
            </>
          )}

          {/* Sub-questions editor */}
          <div className="space-y-2.5 pt-2 border-t border-[#EFE5E3] dark:border-[#2E272B]">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold">
                Sub-questions ({(question.subQuestions || []).length})
              </span>
              <button
                type="button"
                onClick={() =>
                  patch({
                    subQuestions: [
                      ...(question.subQuestions || []),
                      createBlankQuestion('mcq', question.levelId || 'B2', question.unitNumber || 1),
                    ],
                  })
                }
                className="text-xs font-medium text-[#8A1F31] hover:underline cursor-pointer"
              >
                + Add sub-question
              </button>
            </div>
            {(question.subQuestions || []).map((sub, si) => (
              <div
                key={sub.id}
                className="rounded-xl border border-[#EFE5E3] dark:border-[#2E272B] bg-white dark:bg-[#1F1A1D] p-3 space-y-2"
              >
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-[#8A1F31]">Sub-question {si + 1}</span>
                  <button
                    type="button"
                    onClick={() =>
                      patch({
                        subQuestions: (question.subQuestions || []).filter((_, i) => i !== si),
                      })
                    }
                    className="text-xs text-[#C4342D] hover:underline cursor-pointer"
                  >
                    Remove
                  </button>
                </div>
                <QuestionEditorForm
                  question={sub}
                  compact
                  onChange={(updatedSub) => {
                    const next = [...(question.subQuestions || [])];
                    next[si] = updatedSub;
                    patch({ subQuestions: next });
                  }}
                />
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Optional Media, Hint, Explanation, Tags */}
      {!compact && (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label className="block text-xs font-medium text-[#6E6468] mb-1">
              Hint (optional)
            </label>
            <input
              type="text"
              value={question.hint || ''}
              onChange={(e) => patch({ hint: e.target.value })}
              placeholder="Gentle hint shown in Practice mode"
              className="hq-input text-xs"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-[#6E6468] mb-1">
              Tags (comma-separated)
            </label>
            <input
              type="text"
              value={tagDraft}
              onChange={(e) => {
                setTagDraft(e.target.value);
                patch({
                  tags: e.target.value
                    .split(',')
                    .map((t) => t.trim())
                    .filter(Boolean),
                });
              }}
              placeholder="e.g. narrative-tenses, phrasal-verbs, b2-unit1"
              className="hq-input text-xs"
            />
          </div>
          <div className="sm:col-span-2">
            <div className="flex items-center justify-between mb-1">
              <label className="block text-xs font-medium text-[#6E6468]">
                Explanation (shown after answer reveal)
              </label>
              {onAiHelper && (
                <button
                  type="button"
                  disabled={aiBusy}
                  onClick={() => onAiHelper('explanation', question)}
                  className="inline-flex items-center gap-1 text-[11px] font-medium text-[#8A1F31] hover:underline disabled:opacity-50 cursor-pointer"
                >
                  <Sparkles className="w-3 h-3" />
                  Write explanation
                </button>
              )}
            </div>
            <textarea
              rows={2}
              value={question.explanation || ''}
              onChange={(e) => patch({ explanation: e.target.value })}
              placeholder="Explain why the answer is right in plain English..."
              className="hq-input text-xs"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-[#6E6468] mb-1">
              Image URL (optional)
            </label>
            <input
              type="url"
              value={question.imageUrl || ''}
              onChange={(e) => patch({ imageUrl: e.target.value })}
              placeholder="https://..."
              className="hq-input text-xs"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-[#6E6468] mb-1">
              Audio or Video URL (optional)
            </label>
            <input
              type="url"
              value={question.audioUrl || question.videoUrl || ''}
              onChange={(e) => {
                const v = e.target.value;
                if (v.includes('youtube') || v.includes('youtu.be') || v.includes('vimeo')) {
                  patch({ videoUrl: v, audioUrl: '' });
                } else {
                  patch({ audioUrl: v, videoUrl: '' });
                }
              }}
              placeholder="https://... (MP3, Drive, YouTube)"
              className="hq-input text-xs"
            />
          </div>
        </div>
      )}

      {(onSave || onCancel || onAiHelper) && !compact && (
        <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-[#EFE5E3] dark:border-[#2E272B]">
          <div>
            {onAiHelper && (
              <button
                type="button"
                disabled={aiBusy || !question.prompt.trim()}
                onClick={() => onAiHelper('more_like_this', question)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-[#EFE5E3] dark:border-[#2E272B] bg-white dark:bg-[#1F1A1D] text-xs font-medium text-[#8A1F31] hover:border-[#8A1F31] disabled:opacity-50 cursor-pointer"
              >
                <Sparkles className="w-3.5 h-3.5" />
                Make 5 more like this
              </button>
            )}
          </div>
          <div className="flex items-center gap-2">
            {onCancel && (
              <button type="button" onClick={onCancel} className="hq-btn-secondary text-xs">
                Cancel
              </button>
            )}
            {onSave && (
              <button
                type="button"
                onClick={onSave}
                disabled={!question.prompt.trim()}
                className="hq-btn-primary text-xs disabled:opacity-50"
              >
                {saveLabel}
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
