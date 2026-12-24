import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  BookOpen,
  CheckCircle2,
  Clock,
  FileCheck2,
  Headphones,
  Highlighter,
  Layers,
  Library,
  Lock,
  Mic,
  PenTool,
  Play,
  Plus,
  ShieldAlert,
  Sparkles,
  Square,
  Trash2,
  Volume2,
  Wand2,
  X,
} from 'lucide-react';
import {
  AssessmentSection,
  QuestionBankItem,
  QuestionSkill,
  QuizAnswerRecord,
  QuizQuestion,
  ReusableRubric,
  StudioAssessment,
  TestBlueprintDoc,
} from '../types/hq';
import { auth } from '../firebase/config';
import { uploadFileToFirestoreChunks } from '../utils/firestoreAssetStorage';
import { STUDENT_SAVE_ERROR_MSG, logStudentSaveError } from '../utils/firestoreQuotaGuard';
import {
  computeAssessmentTotals,
  countPassageWords,
  createBlankAssessmentSection,
  formatParagraphsWithLabels,
  makeBlockId,
} from '../utils/contentStudio';
import {
  gradeSingleQuestion,
  normalizeQuestionType,
  QUESTION_TYPE_META,
} from '../utils/quizEngine';
import { createBlankQuestion, QuestionEditorForm } from './QuestionEditorForm';

interface SkillAssessmentEditorProps {
  assessment: StudioAssessment;
  questionBank: QuestionBankItem[];
  rubrics: ReusableRubric[];
  blueprints: TestBlueprintDoc[];
  readOnly?: boolean;
  onChange: (updated: StudioAssessment) => void;
  onSaveBlueprint?: (bp: TestBlueprintDoc) => Promise<void>;
  onCreateFromBlueprint?: (bp: TestBlueprintDoc) => void;
}

const ALL_SKILLS: QuestionSkill[] = [
  'Reading',
  'Listening',
  'Writing',
  'Speaking',
  'Grammar',
  'Vocabulary',
  'Pronunciation',
];

export const SkillAssessmentEditor: React.FC<SkillAssessmentEditorProps> = ({
  assessment,
  questionBank,
  rubrics,
  blueprints,
  readOnly = false,
  onChange,
  onSaveBlueprint,
  onCreateFromBlueprint,
}) => {
  const [activeSectionId, setActiveSectionId] = useState<string>(
    assessment.sections[0]?.id || ''
  );
  const [bankPickerOpen, setBankPickerOpen] = useState(false);
  const [bankQuery, setBankQuery] = useState('');
  const [aiBusy, setAiBusy] = useState(false);
  const [aiMessage, setAiMessage] = useState<string | null>(null);
  const [aiOriginalityResult, setAiOriginalityResult] = useState<{
    originalitySignal: string;
    originalityNote: string;
    suggestedScore: number;
    maxScore: number;
    draftFeedback: string;
    strength: string;
    fix: string;
    nextStep: string;
  } | null>(null);
  const [sampleCheckText, setSampleCheckText] = useState('');
  const [blueprintModalOpen, setBlueprintModalOpen] = useState(false);
  const [editingBlueprint, setEditingBlueprint] = useState<TestBlueprintDoc | null>(null);

  useEffect(() => {
    if (!assessment.sections.some((s) => s.id === activeSectionId)) {
      setActiveSectionId(assessment.sections[0]?.id || '');
    }
  }, [assessment.id, assessment.sections, activeSectionId]);

  const activeSection =
    assessment.sections.find((s) => s.id === activeSectionId) || assessment.sections[0];

  const updateSections = (nextSections: AssessmentSection[]) => {
    if (readOnly) return;
    const normalized = nextSections.map((s, idx) => ({ ...s, order: idx + 1 }));
    const { totalPoints, totalTimerMinutes } = computeAssessmentTotals(normalized);
    onChange({
      ...assessment,
      sections: normalized,
      totalPoints,
      totalTimerMinutes,
    });
  };

  const updateActiveSection = (patch: Partial<AssessmentSection>) => {
    if (!activeSection || readOnly) return;
    updateSections(
      assessment.sections.map((s) => (s.id === activeSection.id ? { ...s, ...patch } : s))
    );
  };

  const addSection = (skill: QuestionSkill) => {
    if (readOnly) return;
    const created = createBlankAssessmentSection(skill, assessment.sections.length + 1, {
      cefrLabel: assessment.levelId,
    });
    updateSections([...assessment.sections, created]);
    setActiveSectionId(created.id);
  };

  const removeSection = (id: string) => {
    if (readOnly || assessment.sections.length <= 1) return;
    const next = assessment.sections.filter((s) => s.id !== id);
    updateSections(next);
    setActiveSectionId(next[0]?.id || '');
  };

  const moveSection = (index: number, delta: number) => {
    if (readOnly) return;
    const target = index + delta;
    if (target < 0 || target >= assessment.sections.length) return;
    const next = [...assessment.sections];
    const [moved] = next.splice(index, 1);
    next.splice(target, 0, moved);
    updateSections(next);
  };

  const addQuestionToActive = (type: QuizQuestion['type']) => {
    if (!activeSection || readOnly) return;
    const q = createBlankQuestion(type);
    q.skill = activeSection.skill;
    q.levelId = assessment.levelId;
    q.unitNumber = assessment.unitNumber;
    updateActiveSection({ questions: [...(activeSection.questions || []), q] });
  };

  const addFromBankToActive = (bankItem: QuestionBankItem) => {
    if (!activeSection || readOnly) return;
    const clone: QuizQuestion = {
      ...JSON.parse(JSON.stringify(bankItem)),
      id: makeBlockId('q'),
      bankQuestionId: bankItem.id,
    };
    updateActiveSection({ questions: [...(activeSection.questions || []), clone] });
  };

  const handleAiDraftForSection = async () => {
    if (!activeSection || readOnly) return;
    setAiBusy(true);
    setAiMessage(null);
    try {
      const sourceText =
        activeSection.skill === 'Reading'
          ? activeSection.passageText || ''
          : activeSection.skill === 'Listening'
            ? activeSection.transcript || activeSection.instructions
            : activeSection.instructions;
      const typesForSkill =
        activeSection.skill === 'Reading'
          ? ['mcq', 'true_false', 'matching', 'fill_blank']
          : activeSection.skill === 'Listening'
            ? ['mcq', 'fill_blank', 'true_false']
            : ['mcq', 'fill_blank', 'word_formation', 'error_correction'];

      const res = await fetch('/api/gemini/draft-questions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          levelId: assessment.levelId,
          unitNumber: assessment.unitNumber,
          skill: activeSection.skill,
          questionTypes: typesForSkill,
          count: 4,
          difficulty: 'medium',
          sourceType: activeSection.skill === 'Reading' ? 'passage' : 'topic',
          sourceContent: sourceText,
          action: 'generate',
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'AI is not available right now — you can still create questions by hand.');
      const drafted: QuizQuestion[] = (data.drafts || []).map((d: QuizQuestion) => ({
        ...d,
        id: makeBlockId('q'),
        type: normalizeQuestionType(d.type),
        skill: activeSection.skill,
        levelId: assessment.levelId,
        unitNumber: assessment.unitNumber,
        authorName: 'Teacher Hein',
        status: 'Draft',
        aiAssisted: true,
      }));
      updateActiveSection({
        questions: [...(activeSection.questions || []), ...drafted],
      });
      setAiMessage(
        data.aiUnavailableNotice ||
          `Drafted ${drafted.length} questions for review. Edit and approve before publishing to students.`
      );
    } catch (err) {
      setAiMessage(
        err instanceof Error && err.message
          ? err.message
          : 'AI is not available right now — you can still create questions by hand.'
      );
    } finally {
      setAiBusy(false);
    }
  };

  const handleRunWritingSpeakingCheck = async () => {
    if (!activeSection) return;
    setAiBusy(true);
    setAiMessage(null);
    setAiOriginalityResult(null);
    try {
      const rubric = rubrics.find((r) => r.id === activeSection.rubricId);
      const res = await fetch('/api/gemini/writing-speaking-check', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          skill: activeSection.skill === 'Speaking' ? 'Speaking' : 'Writing',
          levelId: assessment.levelId,
          taskPrompt:
            activeSection.skill === 'Speaking'
              ? activeSection.speakingPromptCard
              : activeSection.writingPrompt,
          studentResponse: sampleCheckText,
          modelAnswer: activeSection.modelAnswer || '',
          rubricCriteria: rubric?.criteria || [],
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'AI is not available right now.');
      setAiOriginalityResult(data);
      if (data.aiUnavailableNotice) {
        setAiMessage(data.aiUnavailableNotice);
      }
    } catch (err) {
      setAiMessage(
        err instanceof Error && err.message
          ? err.message
          : 'AI is not available right now — you can still mark and review by hand.'
      );
    } finally {
      setAiBusy(false);
    }
  };

  const filteredBank = useMemo(() => {
    const q = bankQuery.trim().toLowerCase();
    return questionBank.filter((item) => {
      if (q) {
        return (
          item.prompt.toLowerCase().includes(q) ||
          item.skill.toLowerCase().includes(q) ||
          (item.tags || []).some((t) => t.toLowerCase().includes(q))
        );
      }
      return true;
    });
  }, [questionBank, bankQuery]);

  const wordCount = activeSection?.passageText
    ? countPassageWords(activeSection.passageText)
    : 0;

  return (
    <div className="space-y-4">
      {/* Assessment Mode, Exam Mode & Blueprints Bar */}
      <div className="rounded-2xl border border-[#EFE5E3] dark:border-[#2E272B] bg-[#FCF8F7] dark:bg-[#181417] p-3.5 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-3 text-xs">
          <div className="font-semibold text-[#1F1A1C] dark:text-[#F4EDEF] tabular-nums">
            Total: {assessment.totalPoints} pts ·{' '}
            {assessment.totalTimerMinutes > 0
              ? `${assessment.totalTimerMinutes} min`
              : 'Untimed'}{' '}
            · {assessment.sections.length} section{assessment.sections.length !== 1 ? 's' : ''}
          </div>
          <label className="inline-flex items-center gap-1.5 text-[#5C5256] dark:text-[#C4B9BD] cursor-pointer">
            <input
              type="checkbox"
              disabled={readOnly}
              checked={assessment.examMode}
              onChange={(e) =>
                onChange({
                  ...assessment,
                  examMode: e.target.checked,
                  mode: e.target.checked ? 'test' : assessment.mode,
                  attemptsAllowed: e.target.checked ? 1 : assessment.attemptsAllowed,
                })
              }
            />
            <span className="font-medium">Exam mode</span>
          </label>
          {assessment.examMode && (
            <span className="text-[11px] text-[#8A1F31] dark:text-[#FF8FA3]">
              1 attempt · full-screen · no returning to finished timed sections · auto-submit
            </span>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setBlueprintModalOpen(true)}
            className="hq-btn-ghost text-xs px-3 py-1.5"
          >
            <Layers className="w-3.5 h-3.5" /> Test blueprints
          </button>
          {!readOnly && (
            <select
              defaultValue=""
              onChange={(e) => {
                if (e.target.value) {
                  addSection(e.target.value as QuestionSkill);
                  e.target.value = '';
                }
              }}
              className="hq-input text-xs py-1.5 w-auto"
            >
              <option value="">+ Add section…</option>
              {ALL_SKILLS.map((sk) => (
                <option key={sk} value={sk}>
                  + {sk} section
                </option>
              ))}
            </select>
          )}
        </div>
      </div>

      {/* Section Strip (for Multi-Section Full Tests) */}
      <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
        {assessment.sections.map((sec, idx) => {
          const active = sec.id === activeSection?.id;
          return (
            <button
              key={sec.id}
              type="button"
              onClick={() => setActiveSectionId(sec.id)}
              className={`px-3 py-2 rounded-xl border text-xs font-medium whitespace-nowrap shrink-0 transition-colors cursor-pointer flex items-center gap-2 ${
                active
                  ? 'bg-[#8A1F31] text-white border-[#8A1F31]'
                  : 'bg-white dark:bg-[#1F1A1D] text-[#4E464A] dark:text-[#D5CBD0] border-[#EFE5E3] dark:border-[#2E272B] hover:border-[#8A1F31]/50'
              }`}
            >
              <span>{sec.title}</span>
              <span className={`tabular-nums text-[11px] ${active ? 'text-white/85' : 'text-[#9A8F93]'}`}>
                {sec.points} pts{sec.timerMinutes > 0 ? ` · ${sec.timerMinutes}m` : ''}
              </span>
            </button>
          );
        })}
      </div>

      {/* Active Section Editor */}
      {activeSection && (
        <div className="rounded-2xl border border-[#EFE5E3] dark:border-[#2E272B] bg-white dark:bg-[#1F1A1D] p-4 space-y-4">
          {/* Section Header Controls */}
          <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5 items-end pb-3 border-b border-[#F4ECEA] dark:border-[#2A2327]">
            <div className="sm:col-span-5">
              <label className="block text-[11px] font-medium text-[#6E6468] mb-1">Section title</label>
              <input
                type="text"
                disabled={readOnly}
                value={activeSection.title}
                onChange={(e) => updateActiveSection({ title: e.target.value })}
                className="hq-input text-xs font-semibold"
              />
            </div>
            <div className="sm:col-span-2">
              <label className="block text-[11px] font-medium text-[#6E6468] mb-1">Skill</label>
              <select
                disabled={readOnly}
                value={activeSection.skill}
                onChange={(e) => updateActiveSection({ skill: e.target.value as QuestionSkill })}
                className="hq-input text-xs"
              >
                {ALL_SKILLS.map((sk) => (
                  <option key={sk} value={sk}>{sk}</option>
                ))}
              </select>
            </div>
            <div className="sm:col-span-2">
              <label className="block text-[11px] font-medium text-[#6E6468] mb-1">Timer (min)</label>
              <input
                type="number"
                disabled={readOnly}
                min={0}
                max={180}
                value={activeSection.timerMinutes}
                onChange={(e) => updateActiveSection({ timerMinutes: Math.max(0, Number(e.target.value)) })}
                className="hq-input text-xs tabular-nums"
              />
            </div>
            <div className="sm:col-span-2">
              <label className="block text-[11px] font-medium text-[#6E6468] mb-1">Target pts</label>
              <input
                type="number"
                disabled={readOnly}
                min={1}
                max={200}
                value={activeSection.points}
                onChange={(e) => updateActiveSection({ points: Math.max(1, Number(e.target.value)) })}
                className="hq-input text-xs tabular-nums"
              />
            </div>
            {!readOnly && assessment.sections.length > 1 && (
              <div className="sm:col-span-1 flex items-center justify-end gap-1">
                <button
                  type="button"
                  onClick={() => moveSection(assessment.sections.indexOf(activeSection), -1)}
                  className="p-1.5 rounded-lg border border-[#EFE5E3] text-[#6E6468] hover:bg-[#FAF5F4] cursor-pointer"
                  title="Move section earlier"
                >
                  <ArrowUp className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => removeSection(activeSection.id)}
                  className="p-1.5 rounded-lg border border-[#EFE5E3] text-[#6E6468] hover:text-[#C4342D] cursor-pointer"
                  title="Remove section"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            )}
            <div className="sm:col-span-12">
              <input
                type="text"
                disabled={readOnly}
                value={activeSection.instructions}
                onChange={(e) => updateActiveSection({ instructions: e.target.value })}
                placeholder="Section instructions shown to students…"
                className="hq-input text-xs"
              />
            </div>
          </div>

          {/* READING-SPECIFIC PANEL */}
          {activeSection.skill === 'Reading' && (
            <div className="space-y-3 rounded-xl bg-[#FCF8F7] dark:bg-[#151214] p-3.5 border border-[#EFE5E3] dark:border-[#2E272B]">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="text-xs font-semibold text-[#8A1F31] dark:text-[#FF8FA3] flex items-center gap-1.5">
                  <BookOpen className="w-4 h-4" /> Reading Passage Editor
                </div>
                <div className="flex flex-wrap items-center gap-3 text-xs text-[#6E6468] tabular-nums">
                  <span>{wordCount} words</span>
                  <span>·</span>
                  <select
                    disabled={readOnly}
                    value={activeSection.cefrLabel || assessment.levelId}
                    onChange={(e) => updateActiveSection({ cefrLabel: e.target.value })}
                    className="hq-input text-xs py-1 w-auto"
                  >
                    {['A1', 'A2', 'B1', 'B2', 'C1'].map((lvl) => (
                      <option key={lvl} value={lvl}>CEFR {lvl}</option>
                    ))}
                  </select>
                  <label className="inline-flex items-center gap-1 cursor-pointer">
                    <input
                      type="checkbox"
                      disabled={readOnly}
                      checked={activeSection.autoParagraphNumbers !== false}
                      onChange={(e) => updateActiveSection({ autoParagraphNumbers: e.target.checked })}
                    />
                    Auto labels
                  </label>
                  <select
                    disabled={readOnly}
                    value={activeSection.paragraphLabelStyle || 'numbers'}
                    onChange={(e) =>
                      updateActiveSection({
                        paragraphLabelStyle: e.target.value as 'numbers' | 'letters',
                      })
                    }
                    className="hq-input text-xs py-1 w-auto"
                  >
                    <option value="numbers">1, 2, 3</option>
                    <option value="letters">A, B, C</option>
                  </select>
                </div>
              </div>
              <input
                type="text"
                disabled={readOnly}
                value={activeSection.passageTitle || ''}
                onChange={(e) => updateActiveSection({ passageTitle: e.target.value })}
                placeholder="Reading passage title"
                className="hq-input text-sm font-semibold"
              />
              <textarea
                rows={7}
                disabled={readOnly}
                value={activeSection.passageText || ''}
                onChange={(e) => updateActiveSection({ passageText: e.target.value })}
                placeholder="Paste your reading text here. Leave a blank line between paragraphs for automatic numbering (1, 2, 3 or A, B, C)."
                className="hq-input text-sm leading-relaxed"
              />
              <div className="text-[11px] text-[#6E6468]">
                On wide screens, students see this passage side-by-side next to the questions (stacked on phones) and can highlight text as they read.
              </div>
            </div>
          )}

          {/* LISTENING-SPECIFIC PANEL */}
          {activeSection.skill === 'Listening' && (
            <div className="space-y-3 rounded-xl bg-[#FCF8F7] dark:bg-[#151214] p-3.5 border border-[#EFE5E3] dark:border-[#2E272B]">
              <div className="text-xs font-semibold text-[#8A1F31] dark:text-[#FF8FA3] flex items-center gap-1.5">
                <Headphones className="w-4 h-4" /> Listening Audio &amp; Private Transcript
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                <input
                  type="url"
                  disabled={readOnly}
                  value={activeSection.audioUrl || ''}
                  onChange={(e) => updateActiveSection({ audioUrl: e.target.value })}
                  placeholder="Audio link (MP3 / Drive audio URL)"
                  className="hq-input text-xs sm:col-span-2"
                />
                <select
                  disabled={readOnly}
                  value={activeSection.maxPlays ?? 2}
                  onChange={(e) => updateActiveSection({ maxPlays: Number(e.target.value) })}
                  className="hq-input text-xs"
                >
                  <option value={1}>Max 1 play</option>
                  <option value={2}>Max 2 plays</option>
                  <option value={0}>Unlimited plays</option>
                </select>
              </div>
              {/* Optional Section Start Times */}
              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-medium text-[#6E6468]">
                    Optional section start times (e.g. Part 1 · 00:00, Part 2 · 02:15)
                  </span>
                  {!readOnly && (
                    <button
                      type="button"
                      onClick={() =>
                        updateActiveSection({
                          sectionStartTimes: [
                            ...(activeSection.sectionStartTimes || []),
                            { id: makeBlockId('mk'), label: `Part ${(activeSection.sectionStartTimes || []).length + 1}`, startTime: '00:00' },
                          ],
                        })
                      }
                      className="text-[11px] font-medium text-[#8A1F31] hover:underline cursor-pointer"
                    >
                      + Add timestamp
                    </button>
                  )}
                </div>
                <div className="flex flex-wrap gap-2">
                  {(activeSection.sectionStartTimes || []).map((m, idx) => (
                    <div key={m.id || idx} className="inline-flex items-center gap-1.5 bg-white dark:bg-[#1F1A1D] border border-[#EFE5E3] dark:border-[#2E272B] rounded-lg px-2 py-1">
                      <input
                        type="text"
                        disabled={readOnly}
                        value={m.label}
                        onChange={(e) => {
                          const next = [...(activeSection.sectionStartTimes || [])];
                          next[idx] = { ...m, label: e.target.value };
                          updateActiveSection({ sectionStartTimes: next });
                        }}
                        className="w-20 text-xs bg-transparent focus:outline-none"
                      />
                      <input
                        type="text"
                        disabled={readOnly}
                        value={m.startTime}
                        onChange={(e) => {
                          const next = [...(activeSection.sectionStartTimes || [])];
                          next[idx] = { ...m, startTime: e.target.value };
                          updateActiveSection({ sectionStartTimes: next });
                        }}
                        placeholder="00:00"
                        className="w-14 text-xs font-mono bg-transparent focus:outline-none text-[#8A1F31]"
                      />
                      {!readOnly && (
                        <button
                          type="button"
                          onClick={() =>
                            updateActiveSection({
                              sectionStartTimes: (activeSection.sectionStartTimes || []).filter((_, i) => i !== idx),
                            })
                          }
                          className="text-[#9A8F93] hover:text-[#C4342D] cursor-pointer"
                        >
                          <X className="w-3 h-3" />
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              </div>
              <div>
                <label className="block text-[11px] font-medium text-[#8F5B14] dark:text-[#FFD23F] mb-1 flex items-center gap-1">
                  <Lock className="w-3 h-3" /> Transcript (hidden from students until results are released)
                </label>
                <textarea
                  rows={4}
                  disabled={readOnly}
                  value={activeSection.transcript || ''}
                  onChange={(e) => updateActiveSection({ transcript: e.target.value })}
                  placeholder="Paste audio transcript here…"
                  className="hq-input text-xs"
                />
              </div>
            </div>
          )}

          {/* WRITING-SPECIFIC PANEL */}
          {activeSection.skill === 'Writing' && (
            <div className="space-y-3 rounded-xl bg-[#FCF8F7] dark:bg-[#151214] p-3.5 border border-[#EFE5E3] dark:border-[#2E272B]">
              <div className="text-xs font-semibold text-[#8A1F31] dark:text-[#FF8FA3] flex items-center gap-1.5">
                <PenTool className="w-4 h-4" /> Writing Task, Rubric &amp; Private Model Answer
              </div>
              <textarea
                rows={4}
                disabled={readOnly}
                value={activeSection.writingPrompt || ''}
                onChange={(e) => updateActiveSection({ writingPrompt: e.target.value })}
                placeholder="Write the full writing task prompt…"
                className="hq-input text-sm"
              />
              <div className="grid grid-cols-1 sm:grid-cols-4 gap-2.5">
                <input
                  type="url"
                  disabled={readOnly}
                  value={activeSection.promptImageUrl || ''}
                  onChange={(e) => updateActiveSection({ promptImageUrl: e.target.value })}
                  placeholder="Optional image / chart URL"
                  className="hq-input text-xs sm:col-span-2"
                />
                <input
                  type="number"
                  disabled={readOnly}
                  min={20}
                  value={activeSection.minWords ?? 150}
                  onChange={(e) => updateActiveSection({ minWords: Number(e.target.value) })}
                  placeholder="Min words"
                  className="hq-input text-xs tabular-nums"
                />
                <input
                  type="number"
                  disabled={readOnly}
                  min={40}
                  value={activeSection.maxWords ?? 220}
                  onChange={(e) => updateActiveSection({ maxWords: Number(e.target.value) })}
                  placeholder="Max words"
                  className="hq-input text-xs tabular-nums"
                />
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 items-center">
                <select
                  disabled={readOnly}
                  value={activeSection.rubricId || ''}
                  onChange={(e) => updateActiveSection({ rubricId: e.target.value })}
                  className="hq-input text-xs"
                >
                  <option value="">Select Writing Rubric…</option>
                  {rubrics.map((r) => (
                    <option key={r.id} value={r.id}>
                      {r.title} ({r.skill} · /{r.maxScore})
                    </option>
                  ))}
                </select>
                <label className="inline-flex items-center gap-2 text-xs text-[#5C5256] dark:text-[#C4B9BD]">
                  <input
                    type="checkbox"
                    disabled={readOnly}
                    checked={activeSection.enableAiOriginalityHint !== false}
                    onChange={(e) => updateActiveSection({ enableAiOriginalityHint: e.target.checked })}
                  />
                  Enable AI originality-style &amp; rubric draft suggestion (Teacher Hein approves)
                </label>
              </div>
              <div>
                <label className="block text-[11px] font-medium text-[#8F5B14] dark:text-[#FFD23F] mb-1 flex items-center gap-1">
                  <Lock className="w-3 h-3" /> Optional model answer (teacher-only until released)
                </label>
                <textarea
                  rows={3}
                  disabled={readOnly}
                  value={activeSection.modelAnswer || ''}
                  onChange={(e) => updateActiveSection({ modelAnswer: e.target.value })}
                  placeholder="Paste Teacher Hein's band-model answer (kept hidden from students until results are released)…"
                  className="hq-input text-xs"
                />
              </div>
              {/* Optional Teacher AI Originality & Rubric Draft Tester */}
              <div className="pt-2 border-t border-[#EFE5E3] dark:border-[#2E272B] space-y-2">
                <div className="text-[11px] font-medium text-[#6E6468]">
                  Test AI originality-style &amp; rubric suggestion (teacher-only preview)
                </div>
                <div className="flex flex-col sm:flex-row gap-2">
                  <textarea
                    rows={2}
                    value={sampleCheckText}
                    onChange={(e) => setSampleCheckText(e.target.value)}
                    placeholder="Paste a sample student essay to test AI originality signal & rubric draft…"
                    className="hq-input text-xs flex-1"
                  />
                  <button
                    type="button"
                    disabled={aiBusy || sampleCheckText.trim().length < 10}
                    onClick={handleRunWritingSpeakingCheck}
                    className="hq-btn-secondary text-xs shrink-0 self-start"
                  >
                    <Wand2 className="w-3.5 h-3.5" /> {aiBusy ? 'Checking…' : 'AI draft check'}
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* SPEAKING-SPECIFIC PANEL */}
          {activeSection.skill === 'Speaking' && (
            <div className="space-y-3 rounded-xl bg-[#FCF8F7] dark:bg-[#151214] p-3.5 border border-[#EFE5E3] dark:border-[#2E272B]">
              <div className="text-xs font-semibold text-[#8A1F31] dark:text-[#FF8FA3] flex items-center gap-1.5">
                <Mic className="w-4 h-4" /> Speaking Prompt Card &amp; Timers
              </div>
              <textarea
                rows={4}
                disabled={readOnly}
                value={activeSection.speakingPromptCard || ''}
                onChange={(e) => updateActiveSection({ speakingPromptCard: e.target.value })}
                placeholder="Write the cue card prompt and bullet points…"
                className="hq-input text-sm"
              />
              <div className="grid grid-cols-1 sm:grid-cols-4 gap-2.5 items-center">
                <div>
                  <label className="block text-[11px] text-[#6E6468] mb-1">Prep timer (sec)</label>
                  <input
                    type="number"
                    disabled={readOnly}
                    min={0}
                    max={300}
                    value={activeSection.prepSeconds ?? 60}
                    onChange={(e) => updateActiveSection({ prepSeconds: Number(e.target.value) })}
                    className="hq-input text-xs tabular-nums"
                  />
                </div>
                <div>
                  <label className="block text-[11px] text-[#6E6468] mb-1">Speaking timer (sec)</label>
                  <input
                    type="number"
                    disabled={readOnly}
                    min={15}
                    max={600}
                    value={activeSection.speakSeconds ?? 120}
                    onChange={(e) => updateActiveSection({ speakSeconds: Number(e.target.value) })}
                    className="hq-input text-xs tabular-nums"
                  />
                </div>
                <div>
                  <label className="block text-[11px] text-[#6E6468] mb-1">Speaking Rubric</label>
                  <select
                    disabled={readOnly}
                    value={activeSection.rubricId || ''}
                    onChange={(e) => updateActiveSection({ rubricId: e.target.value })}
                    className="hq-input text-xs"
                  >
                    <option value="">Select Rubric…</option>
                    {rubrics.map((r) => (
                      <option key={r.id} value={r.id}>
                        {r.title} (/{r.maxScore})
                      </option>
                    ))}
                  </select>
                </div>
                <label className="inline-flex items-center gap-1.5 text-xs text-[#5C5256] dark:text-[#C4B9BD] pt-4">
                  <input
                    type="checkbox"
                    disabled={readOnly}
                    checked={activeSection.allowBrowserRecording !== false}
                    onChange={(e) => updateActiveSection({ allowBrowserRecording: e.target.checked })}
                  />
                  Browser recorder + voice-note link
                </label>
              </div>
              <div className="pt-2 border-t border-[#EFE5E3] dark:border-[#2E272B] space-y-2">
                <div className="text-[11px] text-[#6E6468]">
                  AI can draft a rubric score from a speaking transcript as a draft only — Teacher Hein always reviews and approves.
                </div>
                <div className="flex flex-col sm:flex-row gap-2">
                  <textarea
                    rows={2}
                    value={sampleCheckText}
                    onChange={(e) => setSampleCheckText(e.target.value)}
                    placeholder="Paste speaking transcript notes to test AI draft rubric suggestion…"
                    className="hq-input text-xs flex-1"
                  />
                  <button
                    type="button"
                    disabled={aiBusy || sampleCheckText.trim().length < 10}
                    onClick={handleRunWritingSpeakingCheck}
                    className="hq-btn-secondary text-xs shrink-0 self-start"
                  >
                    <Wand2 className="w-3.5 h-3.5" /> {aiBusy ? 'Drafting…' : 'AI draft rubric'}
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* AI Originality / Draft Feedback Result Box */}
          {aiOriginalityResult && (
            <div className="rounded-xl border border-[#8A1F31]/30 bg-[#FFF2EC]/60 dark:bg-[#241B1E] p-3.5 space-y-2 text-xs">
              <div className="flex items-center justify-between">
                <span className="font-semibold text-[#8A1F31] dark:text-[#FF8FA3]">
                  AI Teacher-Only Draft Suggestion (Teacher Hein approves)
                </span>
                <span className="font-semibold tabular-nums">
                  Suggested: {aiOriginalityResult.suggestedScore}/{aiOriginalityResult.maxScore}
                </span>
              </div>
              <div className="text-[#5C5256] dark:text-[#D5CBD0]">
                <strong>Originality / Style note:</strong> {aiOriginalityResult.originalitySignal} — {aiOriginalityResult.originalityNote}
              </div>
              <p className="text-[#1F1A1C] dark:text-[#F4EDEF]">{aiOriginalityResult.draftFeedback}</p>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 pt-1">
                <div className="p-2 rounded-lg bg-white dark:bg-[#1F1A1D]">
                  <span className="font-semibold text-[#1E633D] block">Good point</span>
                  {aiOriginalityResult.strength}
                </div>
                <div className="p-2 rounded-lg bg-white dark:bg-[#1F1A1D]">
                  <span className="font-semibold text-[#8A1F31] block">Fix</span>
                  {aiOriginalityResult.fix}
                </div>
                <div className="p-2 rounded-lg bg-white dark:bg-[#1F1A1D]">
                  <span className="font-semibold text-[#1D4ED8] block">Next step</span>
                  {aiOriginalityResult.nextStep}
                </div>
              </div>
            </div>
          )}

          {/* QUESTIONS LIST (Reuses Part 5 QuestionEditorForm + Part 5 Question Bank + Part 5 AI Question Assistant) */}
          {activeSection.skill !== 'Writing' && activeSection.skill !== 'Speaking' && (
            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="text-xs font-semibold text-[#1F1A1C] dark:text-[#F4EDEF]">
                  Section Questions ({activeSection.questions.length})
                </div>
                {!readOnly && (
                  <div className="flex flex-wrap items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => setBankPickerOpen((v) => !v)}
                      className="hq-btn-ghost text-xs px-2.5 py-1.5"
                    >
                      <Library className="w-3.5 h-3.5" /> Pick from Question Bank ({questionBank.length})
                    </button>
                    <button
                      type="button"
                      disabled={aiBusy}
                      onClick={handleAiDraftForSection}
                      className="hq-btn-secondary text-xs px-2.5 py-1.5"
                    >
                      <Sparkles className="w-3.5 h-3.5" /> {aiBusy ? 'Drafting…' : 'AI draft 4 items'}
                    </button>
                    <select
                      defaultValue=""
                      onChange={(e) => {
                        if (e.target.value) {
                          addQuestionToActive(e.target.value as QuizQuestion['type']);
                          e.target.value = '';
                        }
                      }}
                      className="hq-input text-xs py-1.5 w-auto"
                    >
                      <option value="">+ Add question type…</option>
                      {activeSection.skill === 'Reading' && (
                        <>
                          <option value="mcq">Multiple choice</option>
                          <option value="true_false">True / False / Not Given</option>
                          <option value="matching">Matching headings / information</option>
                          <option value="fill_blank">Sentence completion / gap-fill summary</option>
                          <option value="short_answer">Short answer</option>
                        </>
                      )}
                      {activeSection.skill === 'Listening' && (
                        <>
                          <option value="mcq">Multiple choice</option>
                          <option value="fill_blank">Gap-fill notes / form completion</option>
                          <option value="matching">Matching</option>
                          <option value="short_answer">Short answer</option>
                          <option value="true_false">True / False</option>
                        </>
                      )}
                      {activeSection.skill !== 'Reading' && activeSection.skill !== 'Listening' && (
                        <>
                          <option value="mcq">Multiple choice (incl. stress-pattern w/ audio)</option>
                          <option value="multi_select">Multi-select</option>
                          <option value="fill_blank">Fill in the blank / Gap-fill</option>
                          <option value="dropdown_gaps">Drop-down gaps</option>
                          <option value="word_formation">Word formation</option>
                          <option value="error_correction">Error correction</option>
                          <option value="matching">Matching pairs</option>
                          <option value="ordering">Ordering / Sentence builder</option>
                          <option value="categorise">Categorise / Sort</option>
                          <option value="true_false">True / False</option>
                        </>
                      )}
                    </select>
                  </div>
                )}
              </div>

              {aiMessage && (
                <div className="px-3 py-2 rounded-xl bg-[#FFF2EC] border border-[#8A1F31]/25 text-xs text-[#8A1F31]">
                  {aiMessage}
                </div>
              )}

              {/* Reuse Part 5 Question Bank Picker */}
              {bankPickerOpen && (
                <div className="rounded-xl border border-[#EFE5E3] dark:border-[#2E272B] bg-[#FCF8F7] dark:bg-[#151214] p-3 space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <input
                      type="text"
                      value={bankQuery}
                      onChange={(e) => setBankQuery(e.target.value)}
                      placeholder="Search your Question Bank by wording, skill, or tag…"
                      className="hq-input text-xs flex-1"
                    />
                    <button
                      type="button"
                      onClick={() => setBankPickerOpen(false)}
                      className="text-xs text-[#6E6468] hover:text-[#1F1A1C] px-2 cursor-pointer"
                    >
                      Close
                    </button>
                  </div>
                  <div className="max-h-52 overflow-y-auto divide-y divide-[#EFE5E3] dark:divide-[#2E272B]">
                    {filteredBank.slice(0, 20).map((item) => (
                      <div key={item.id} className="py-2 flex items-center justify-between gap-2 text-xs">
                        <div className="min-w-0">
                          <div className="font-medium text-[#1F1A1C] dark:text-[#F4EDEF] truncate">
                            {item.prompt}
                          </div>
                          <div className="text-[11px] text-[#6E6468]">
                            {item.levelId} · U{item.unitNumber} · {item.skill} ·{' '}
                            {QUESTION_TYPE_META[normalizeQuestionType(item.type)]?.label || item.type} · {item.points} pts
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => addFromBankToActive(item)}
                          className="hq-btn-secondary text-[11px] px-2.5 py-1 shrink-0"
                        >
                          + Add
                        </button>
                      </div>
                    ))}
                    {filteredBank.length === 0 && (
                      <div className="py-4 text-center text-xs text-[#6E6468]">
                        No matching items in your Question Bank.
                      </div>
                    )}
                  </div>
                </div>
              )}

              {activeSection.questions.length === 0 ? (
                <div className="rounded-xl border border-dashed border-[#DECFC9] dark:border-[#3A3236] p-6 text-center text-xs text-[#6E6468]">
                  No questions in this section yet. Pick approved questions from your Question Bank, add a question type, or draft with AI.
                </div>
              ) : (
                <div className="space-y-3">
                  {activeSection.questions.map((q, qIdx) => (
                    <div
                      key={q.id}
                      className="rounded-xl border border-[#EFE5E3] dark:border-[#2E272B] bg-white dark:bg-[#1B1618] overflow-hidden"
                    >
                      <div className="px-3 py-2 bg-[#FFF2EC]/60 dark:bg-[#231D20] border-b border-[#EFE5E3] dark:border-[#2E272B] flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2 text-xs font-semibold text-[#1F1A1C] dark:text-[#F4EDEF]">
                          <span className="px-1.5 py-0.5 rounded bg-[#D71921]/10 text-[#D71921]">
                            Q{qIdx + 1}
                          </span>
                          <span>{QUESTION_TYPE_META[normalizeQuestionType(q.type)].label}</span>
                          <span className="text-[#6E6468] font-normal">({q.points ?? 1} pts)</span>
                        </div>
                        {!readOnly && (
                          <div className="flex items-center gap-1">
                            <button
                              type="button"
                              disabled={qIdx === 0}
                              onClick={() => {
                                if (qIdx === 0) return;
                                const nextQs = [...activeSection.questions];
                                [nextQs[qIdx - 1], nextQs[qIdx]] = [nextQs[qIdx], nextQs[qIdx - 1]];
                                updateActiveSection({ questions: nextQs });
                              }}
                              className="p-1 rounded hover:bg-black/5 dark:hover:bg-white/10 disabled:opacity-30"
                              title="Move up"
                            >
                              <ArrowUp className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              disabled={qIdx === activeSection.questions.length - 1}
                              onClick={() => {
                                if (qIdx === activeSection.questions.length - 1) return;
                                const nextQs = [...activeSection.questions];
                                [nextQs[qIdx + 1], nextQs[qIdx]] = [nextQs[qIdx], nextQs[qIdx + 1]];
                                updateActiveSection({ questions: nextQs });
                              }}
                              className="p-1 rounded hover:bg-black/5 dark:hover:bg-white/10 disabled:opacity-30"
                              title="Move down"
                            >
                              <ArrowDown className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                const clone: QuizQuestion = {
                                  ...JSON.parse(JSON.stringify(q)),
                                  id: makeBlockId('q'),
                                };
                                const nextQs = [...activeSection.questions];
                                nextQs.splice(qIdx + 1, 0, clone);
                                updateActiveSection({ questions: nextQs });
                              }}
                              className="px-2 py-0.5 rounded text-[11px] font-medium hover:bg-black/5 dark:hover:bg-white/10 text-[#5C5356] dark:text-[#C9BFC3]"
                              title="Duplicate question"
                            >
                              Duplicate
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                updateActiveSection({
                                  questions: activeSection.questions.filter((item) => item.id !== q.id),
                                });
                              }}
                              className="p-1 rounded hover:bg-red-500/10 text-red-600"
                              title="Remove question"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        )}
                      </div>
                      <div className="p-3">
                        <QuestionEditorForm
                          question={q}
                          compact
                          onChange={(updatedQ) => {
                            if (readOnly) return;
                            const nextQs = activeSection.questions.map((item) =>
                              item.id === q.id ? updatedQ : item
                            );
                            updateActiveSection({ questions: nextQs });
                          }}
                        />
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* Ready-Made & Editable Test Blueprints Modal */}
      {blueprintModalOpen && (
        <div className="fixed inset-0 z-50 bg-black/55 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="hq-card w-full max-w-3xl max-h-[88vh] flex flex-col overflow-hidden">
            <div className="px-5 py-4 border-b border-[#EFE5E3] dark:border-[#2E272B] flex items-center justify-between bg-[#FFF2EC]/70 dark:bg-[#181417]">
              <div>
                <h3 className="text-base font-semibold text-[#1F1A1C] dark:text-[#F4EDEF]">
                  Test Blueprints (Editable)
                </h3>
                <p className="text-xs text-[#6E6468]">
                  Build a full sectioned test in one click, or customise any blueprint’s sections, timers, and points.
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  setBlueprintModalOpen(false);
                  setEditingBlueprint(null);
                }}
                className="w-9 h-9 rounded-xl border border-[#EFE5E3] bg-white dark:bg-[#1F1A1D] flex items-center justify-center cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-5 space-y-4">
              {editingBlueprint ? (
                <div className="space-y-3">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    <input
                      type="text"
                      value={editingBlueprint.name}
                      onChange={(e) => setEditingBlueprint({ ...editingBlueprint, name: e.target.value })}
                      className="hq-input text-sm font-semibold"
                    />
                    <label className="inline-flex items-center gap-2 text-xs">
                      <input
                        type="checkbox"
                        checked={editingBlueprint.examModeDefault}
                        onChange={(e) =>
                          setEditingBlueprint({ ...editingBlueprint, examModeDefault: e.target.checked })
                        }
                      />
                      Default to Exam Mode
                    </label>
                  </div>
                  <input
                    type="text"
                    value={editingBlueprint.description}
                    onChange={(e) => setEditingBlueprint({ ...editingBlueprint, description: e.target.value })}
                    className="hq-input text-xs"
                  />
                  <div className="space-y-2">
                    {editingBlueprint.sections.map((sec, idx) => (
                      <div key={sec.id || idx} className="grid grid-cols-12 gap-2 items-center">
                        <input
                          type="text"
                          value={sec.title}
                          onChange={(e) => {
                            const next = [...editingBlueprint.sections];
                            next[idx] = { ...sec, title: e.target.value };
                            setEditingBlueprint({ ...editingBlueprint, sections: next });
                          }}
                          className="hq-input text-xs col-span-5"
                        />
                        <select
                          value={sec.skill}
                          onChange={(e) => {
                            const next = [...editingBlueprint.sections];
                            next[idx] = { ...sec, skill: e.target.value as QuestionSkill };
                            setEditingBlueprint({ ...editingBlueprint, sections: next });
                          }}
                          className="hq-input text-xs col-span-3"
                        >
                          {ALL_SKILLS.map((sk) => (
                            <option key={sk} value={sk}>{sk}</option>
                          ))}
                        </select>
                        <input
                          type="number"
                          value={sec.points}
                          onChange={(e) => {
                            const next = [...editingBlueprint.sections];
                            next[idx] = { ...sec, points: Number(e.target.value) };
                            setEditingBlueprint({ ...editingBlueprint, sections: next });
                          }}
                          className="hq-input text-xs col-span-2 tabular-nums"
                          title="Points"
                        />
                        <input
                          type="number"
                          value={sec.timerMinutes}
                          onChange={(e) => {
                            const next = [...editingBlueprint.sections];
                            next[idx] = { ...sec, timerMinutes: Number(e.target.value) };
                            setEditingBlueprint({ ...editingBlueprint, sections: next });
                          }}
                          className="hq-input text-xs col-span-1 tabular-nums"
                          title="Minutes"
                        />
                        <button
                          type="button"
                          onClick={() =>
                            setEditingBlueprint({
                              ...editingBlueprint,
                              sections: editingBlueprint.sections.filter((_, i) => i !== idx),
                            })
                          }
                          className="col-span-1 text-[#9A8F93] hover:text-[#C4342D] flex justify-center cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    ))}
                    <button
                      type="button"
                      onClick={() =>
                        setEditingBlueprint({
                          ...editingBlueprint,
                          sections: [
                            ...editingBlueprint.sections,
                            {
                              id: makeBlockId('bps'),
                              title: `Section ${editingBlueprint.sections.length + 1}: Grammar`,
                              skill: 'Grammar',
                              points: 10,
                              timerMinutes: 10,
                              instructions: 'Complete all items carefully.',
                            },
                          ],
                        })
                      }
                      className="text-xs font-medium text-[#8A1F31] hover:underline cursor-pointer"
                    >
                      + Add blueprint section
                    </button>
                  </div>
                  <div className="flex items-center justify-end gap-2 pt-2 border-t border-[#EFE5E3]">
                    <button
                      type="button"
                      onClick={() => setEditingBlueprint(null)}
                      className="hq-btn-ghost text-xs"
                    >
                      Cancel
                    </button>
                    <button
                      type="button"
                      onClick={async () => {
                        const totalPoints = editingBlueprint.sections.reduce(
                          (s, sec) => s + (Number(sec.points) || 0),
                          0
                        );
                        if (onSaveBlueprint) {
                          await onSaveBlueprint({ ...editingBlueprint, totalPoints });
                        }
                        setEditingBlueprint(null);
                      }}
                      className="hq-btn-primary text-xs"
                    >
                      Save blueprint
                    </button>
                  </div>
                </div>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {blueprints.map((bp) => (
                    <div
                      key={bp.id}
                      className="rounded-2xl border border-[#EFE5E3] dark:border-[#2E272B] bg-white dark:bg-[#1F1A1D] p-4 flex flex-col justify-between gap-3"
                    >
                      <div className="space-y-1.5">
                        <div className="flex items-center justify-between gap-2">
                          <h4 className="text-sm font-semibold text-[#1F1A1C] dark:text-[#F4EDEF]">
                            {bp.name}
                          </h4>
                          <span className="text-xs font-semibold text-[#8A1F31] tabular-nums">
                            {bp.totalPoints} pts
                          </span>
                        </div>
                        <p className="text-xs text-[#6E6468] dark:text-[#A99EA2]">{bp.description}</p>
                        <div className="text-[11px] text-[#5C5256] dark:text-[#C4B9BD] pt-1">
                          {bp.sections.map((s) => `${s.skill} ${s.points}`).join(' · ')}
                        </div>
                      </div>
                      <div className="flex items-center justify-between gap-2 pt-2 border-t border-[#F4ECEA] dark:border-[#2E272B]">
                        {!readOnly && (
                          <button
                            type="button"
                            onClick={() => setEditingBlueprint(JSON.parse(JSON.stringify(bp)))}
                            className="text-xs font-medium text-[#6E6468] hover:text-[#1F1A1C] cursor-pointer"
                          >
                            Edit blueprint
                          </button>
                        )}
                        {onCreateFromBlueprint && !readOnly && (
                          <button
                            type="button"
                            onClick={() => {
                              onCreateFromBlueprint(bp);
                              setBlueprintModalOpen(false);
                            }}
                            className="hq-btn-primary text-xs px-3 py-1.5"
                          >
                            Use blueprint
                          </button>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

// ==========================================
// Student Assessment & Exam Mode Runner (Used for Preview as Student & Student Class Portal)
// ==========================================

interface AssessmentStudentRunnerProps {
  assessment: StudioAssessment;
  studentName: string;
  deviceFrame?: 'desktop' | 'phone';
  isPreview?: boolean;
  fullScreenModal?: boolean;
  onClose?: () => void;
  onSubmitAttempt?: (payload: {
    attemptId: string;
    answers: QuizAnswerRecord[];
    score: number;
    maxScore: number;
    scorePct: number;
    timeTakenSeconds: number;
    writingResponses: Array<{ sectionTitle: string; prompt: string; text: string; wordCount: number; maxPoints: number }>;
    speakingResponses: Array<{ sectionTitle: string; prompt: string; linkUrl: string; notes: string; maxPoints: number }>;
  }) => Promise<void>;
}

export const AssessmentStudentRunner: React.FC<AssessmentStudentRunnerProps> = ({
  assessment,
  studentName,
  deviceFrame = 'desktop',
  isPreview = false,
  fullScreenModal = false,
  onClose,
  onSubmitAttempt,
}) => {
  const storageKey = `heinfinity_asm_${assessment.id}_${isPreview ? 'preview' : 'live'}`;
  const [sectionIdx, setSectionIdx] = useState(0);
  const [lockedSections, setLockedSections] = useState<number[]>([]);
  const [answers, setAnswers] = useState<Record<string, unknown>>({});
  const [writingTexts, setWritingTexts] = useState<Record<string, string>>({});
  const [speakingLinks, setSpeakingLinks] = useState<Record<string, string>>({});
  const [speakingNotes, setSpeakingNotes] = useState<Record<string, string>>({});
  const [audioPlays, setAudioPlays] = useState<Record<string, number>>({});
  const [highlightedPhrases, setHighlightedPhrases] = useState<Record<string, string[]>>({});
  const [savedIndicator, setSavedIndicator] = useState<string>('');
  const [submittedSummary, setSubmittedSummary] = useState<{
    score: number;
    maxScore: number;
    pct: number;
    stars: number;
    xp: number;
    hasTeacherItems: boolean;
  } | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const submittingRef = useRef<boolean>(false);
  const attemptIdRef = useRef<string>(
    `qa_asm_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`
  );

  // Timers
  const startTimeRef = useRef<number>(Date.now());
  const currentSection = assessment.sections[sectionIdx];
  const [sectionSecondsLeft, setSectionSecondsLeft] = useState<number>(
    (currentSection?.timerMinutes || 0) * 60
  );

  // Speaking Prep / Record Timer & MediaRecorder
  const [speakingPhase, setSpeakingPhase] = useState<'idle' | 'prep' | 'speaking' | 'done'>('idle');
  const [speakingClock, setSpeakingClock] = useState<number>(0);
  const [recordedAudioUrl, setRecordedAudioUrl] = useState<Record<string, string>>({});
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const audioRef = useRef<HTMLAudioElement | null>(null);

  // Restore autosaved answers + attemptId so refresh preserves unsent work with the exact same ID
  useEffect(() => {
    try {
      const raw = localStorage.getItem(storageKey);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (typeof parsed.attemptId === 'string' && parsed.attemptId.trim()) {
          attemptIdRef.current = parsed.attemptId.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 128);
        }
        if (parsed.answers) setAnswers(parsed.answers);
        if (parsed.writingTexts) setWritingTexts(parsed.writingTexts);
        if (parsed.speakingLinks) setSpeakingLinks(parsed.speakingLinks);
        if (parsed.speakingNotes) setSpeakingNotes(parsed.speakingNotes);
      }
    } catch {
      // ignore storage errors
    }
  }, [storageKey]);

  // Autosave every change
  useEffect(() => {
    if (submittedSummary) return;
    const t = setTimeout(() => {
      try {
        localStorage.setItem(
          storageKey,
          JSON.stringify({
            attemptId: attemptIdRef.current,
            answers,
            writingTexts,
            speakingLinks,
            speakingNotes,
          })
        );
        setSavedIndicator('Saved ✓');
      } catch {
        // ignore
      }
    }, 600);
    return () => clearTimeout(t);
  }, [answers, writingTexts, speakingLinks, speakingNotes, storageKey, submittedSummary]);

  // Reset section timer when changing section
  useEffect(() => {
    const mins = assessment.sections[sectionIdx]?.timerMinutes || 0;
    setSectionSecondsLeft(mins * 60);
    setSpeakingPhase('idle');
  }, [sectionIdx, assessment.sections]);

  // Tick section countdown
  useEffect(() => {
    if (submittedSummary || !currentSection || !currentSection.timerMinutes || sectionSecondsLeft <= 0) {
      return;
    }
    const id = setInterval(() => {
      setSectionSecondsLeft((prev) => {
        if (prev <= 1) {
          clearInterval(id);
          if (assessment.examMode) {
            if (sectionIdx < assessment.sections.length - 1) {
              setLockedSections((ls) => (ls.includes(sectionIdx) ? ls : [...ls, sectionIdx]));
              setSectionIdx((i) => i + 1);
            } else {
              void handleFinalSubmit();
            }
          }
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
    return () => clearInterval(id);
  }, [sectionIdx, currentSection, sectionSecondsLeft, submittedSummary, assessment.examMode]);

  // Speaking prep countdown & unlimited speaking count-up (never auto-cuts off student)
  useEffect(() => {
    if (speakingPhase !== 'prep' && speakingPhase !== 'speaking') return;
    const id = setInterval(() => {
      setSpeakingClock((prev) => {
        if (speakingPhase === 'prep') {
          if (prev <= 1) {
            setSpeakingPhase('speaking');
            if (currentSection && currentSection.allowBrowserRecording !== false) {
              void startBrowserRecording(currentSection.id);
            }
            return 0;
          }
          return prev - 1;
        }
        return prev + 1;
      });
    }, 1000);
    return () => clearInterval(id);
  }, [speakingPhase, currentSection]);

  const startBrowserRecording = async (secId: string) => {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const preferredMime = MediaRecorder.isTypeSupported('audio/webm;codecs=opus')
        ? 'audio/webm;codecs=opus'
        : MediaRecorder.isTypeSupported('audio/webm')
          ? 'audio/webm'
          : MediaRecorder.isTypeSupported('audio/mp4')
            ? 'audio/mp4'
            : '';
      const mr = preferredMime
        ? new MediaRecorder(stream, { mimeType: preferredMime, audioBitsPerSecond: 32000 })
        : new MediaRecorder(stream);
      chunksRef.current = [];
      mr.ondataavailable = (ev) => {
        if (ev.data.size > 0) chunksRef.current.push(ev.data);
      };
      mr.onstop = async () => {
        const mime = mr.mimeType || 'audio/webm';
        const blob = new Blob(chunksRef.current, { type: mime });
        const url = URL.createObjectURL(blob);
        setRecordedAudioUrl((prev) => ({ ...prev, [secId]: url }));
        stream.getTracks().forEach((tr) => tr.stop());
        const uid = auth.currentUser?.uid;
        if (uid && blob.size > 0) {
          try {
            const ext = mime.includes('mp4') ? 'm4a' : 'webm';
            const file = new File([blob], `speaking_assessment_${Date.now()}.${ext}`, {
              type: mime,
            });
            const uploaded = await uploadFileToFirestoreChunks({
              file,
              scope: 'speaking_assessment',
            });
            setSpeakingLinks((prev) => ({ ...prev, [secId]: uploaded.url }));
          } catch {
            // Keep local playback URL if upload fails
          }
        }
      };
      mediaRecorderRef.current = mr;
      mr.start(1000);
    } catch {
      // Browser microphone unavailable or denied — student can still paste voice-note link cleanly
    }
  };

  const stopBrowserRecording = () => {
    if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
      mediaRecorderRef.current.stop();
    }
  };

  const handleHighlightSelection = (secId: string) => {
    const sel = window.getSelection()?.toString().trim();
    if (!sel || sel.length < 2) return;
    setHighlightedPhrases((prev) => {
      const existing = prev[secId] || [];
      if (existing.includes(sel)) return prev;
      return { ...prev, [secId]: [...existing, sel] };
    });
  };

  const jumpAudioTo = (timeStr: string) => {
    if (!audioRef.current) return;
    const parts = timeStr.split(':').map((n) => Number(n) || 0);
    const secs = parts.length === 2 ? parts[0] * 60 + parts[1] : parts[0] || 0;
    audioRef.current.currentTime = secs;
    void audioRef.current.play().catch(() => undefined);
  };

  const handleFinalSubmit = async () => {
    if (submittedSummary || submittingRef.current || submitting) return;
    submittingRef.current = true;
    setSubmitting(true);
    setSubmitError(null);
    const currentAttemptId = attemptIdRef.current;

    try {
      const answerRecords: QuizAnswerRecord[] = [];
      let totalScore = 0;
      let totalMax = 0;
      const writingResponses: Array<{
        sectionTitle: string;
        prompt: string;
        text: string;
        wordCount: number;
        maxPoints: number;
      }> = [];
      const speakingResponses: Array<{
        sectionTitle: string;
        prompt: string;
        linkUrl: string;
        notes: string;
        maxPoints: number;
      }> = [];

      for (const sec of assessment.sections) {
        if (sec.skill === 'Writing') {
          const text = (writingTexts[sec.id] || '').trim();
          totalMax += sec.points || 20;
          writingResponses.push({
            sectionTitle: sec.title,
            prompt: sec.writingPrompt || '',
            text,
            wordCount: countPassageWords(text),
            maxPoints: sec.points || 20,
          });
        } else if (sec.skill === 'Speaking') {
          totalMax += sec.points || 20;
          speakingResponses.push({
            sectionTitle: sec.title,
            prompt: sec.speakingPromptCard || '',
            linkUrl: speakingLinks[sec.id] || recordedAudioUrl[sec.id] || '',
            notes: speakingNotes[sec.id] || '',
            maxPoints: sec.points || 20,
          });
        }
        for (const q of sec.questions || []) {
          const res = gradeSingleQuestion(q, answers[q.id]);
          answerRecords.push(res);
          totalScore += res.pointsEarned;
          totalMax += res.maxPoints ?? q.points ?? 1;
        }
      }

      const pct = totalMax > 0 ? Math.round((totalScore / totalMax) * 100) : 0;
      const stars = pct >= 90 ? 3 : pct >= 70 ? 2 : pct >= 40 ? 1 : 0;
      const xp = Math.max(10, Math.round(totalScore * 10 + stars * 15));
      const elapsed = Math.max(1, Math.round((Date.now() - startTimeRef.current) / 1000));

      if (!isPreview && onSubmitAttempt) {
        await onSubmitAttempt({
          attemptId: currentAttemptId,
          answers: answerRecords,
          score: Math.round(totalScore * 10) / 10,
          maxScore: totalMax,
          scorePct: pct,
          timeTakenSeconds: elapsed,
          writingResponses,
          speakingResponses,
        });
      }

      try {
        localStorage.removeItem(storageKey);
      } catch {
        // ignore
      }

      setSubmittedSummary({
        score: Math.round(totalScore * 10) / 10,
        maxScore: totalMax,
        pct,
        stars,
        xp,
        hasTeacherItems: writingResponses.length > 0 || speakingResponses.length > 0,
      });
    } catch (err) {
      // Preserve student answers, writing, speaking, and attemptIdRef on device so retry sends the same record
      try {
        localStorage.setItem(
          storageKey,
          JSON.stringify({
            attemptId: currentAttemptId,
            answers,
            writingTexts,
            speakingLinks,
            speakingNotes,
          })
        );
      } catch {
        // ignore storage errors
      }
      logStudentSaveError(`AssessmentStudentRunner.submit:${assessment.id}`, err);
      setSubmitError(STUDENT_SAVE_ERROR_MSG);
    } finally {
      submittingRef.current = false;
      setSubmitting(false);
    }
  };

  const formatSec = (s: number) => {
    const m = Math.floor(s / 60);
    const rem = s % 60;
    return `${String(m).padStart(2, '0')}:${String(rem).padStart(2, '0')}`;
  };

  const renderQuestionInput = (q: QuizQuestion, idx: number) => {
    const cType = normalizeQuestionType(q.type);
    const val = answers[q.id];

    return (
      <div
        key={q.id}
        className="rounded-2xl border border-[#EFE5E3] dark:border-[#2E272B] bg-white dark:bg-[#1F1A1D] p-4 space-y-2.5"
      >
        <div className="flex items-start justify-between gap-2">
          <div className="text-sm font-medium text-[#1F1A1C] dark:text-[#F4EDEF]">
            <span className="font-semibold text-[#8A1F31] mr-1.5">Q{idx + 1}.</span>
            {q.prompt}
          </div>
          <span className="text-xs text-[#6E6468] shrink-0 tabular-nums">{q.points} pt{q.points !== 1 ? 's' : ''}</span>
        </div>

        {q.audioUrl && (
          <audio controls src={q.audioUrl} className="w-full h-9" />
        )}

        {(cType === 'mcq' || cType === 'poll') && (
          <div className="space-y-1.5">
            {(q.options || []).map((opt, oIdx) => {
              const letter = String.fromCharCode(65 + oIdx);
              const selected = val === letter;
              return (
                <button
                  key={oIdx}
                  type="button"
                  onClick={() => setAnswers((p) => ({ ...p, [q.id]: letter }))}
                  className={`w-full text-left px-3 py-2.5 rounded-xl border text-sm transition-colors cursor-pointer ${
                    selected
                      ? 'border-[#8A1F31] bg-[#F9ECEE] dark:bg-[#8A1F31]/20 font-medium text-[#8A1F31] dark:text-[#FF9EB0]'
                      : 'border-[#EFE5E3] dark:border-[#2E272B] hover:bg-[#FAF5F4] dark:hover:bg-white/5'
                  }`}
                >
                  <span className="font-semibold mr-2">{letter}.</span>
                  {opt}
                </button>
              );
            })}
          </div>
        )}

        {cType === 'multi_select' && (
          <div className="space-y-1.5">
            {(q.options || []).map((opt, oIdx) => {
              const letter = String.fromCharCode(65 + oIdx);
              const arr = Array.isArray(val) ? (val as string[]) : [];
              const checked = arr.includes(letter);
              return (
                <label
                  key={oIdx}
                  className={`flex items-center gap-2.5 px-3 py-2 rounded-xl border text-sm cursor-pointer ${
                    checked
                      ? 'border-[#8A1F31] bg-[#F9ECEE]/70'
                      : 'border-[#EFE5E3] dark:border-[#2E272B]'
                  }`}
                >
                  <input
                    type="checkbox"
                    checked={checked}
                    onChange={() => {
                      const next = checked ? arr.filter((x) => x !== letter) : [...arr, letter];
                      setAnswers((p) => ({ ...p, [q.id]: next }));
                    }}
                  />
                  <span>
                    <strong>{letter}.</strong> {opt}
                  </span>
                </label>
              );
            })}
          </div>
        )}

        {cType === 'true_false' && (
          <div className="flex flex-wrap gap-2">
            {(q.includeNotGiven || q.type === 'true_false_ng'
              ? ['TRUE', 'FALSE', 'NOT GIVEN']
              : ['TRUE', 'FALSE']
            ).map((choice) => (
              <button
                key={choice}
                type="button"
                onClick={() => setAnswers((p) => ({ ...p, [q.id]: choice }))}
                className={`px-4 py-2 rounded-xl border text-xs font-semibold cursor-pointer ${
                  val === choice
                    ? 'border-[#8A1F31] bg-[#8A1F31] text-white'
                    : 'border-[#EFE5E3] dark:border-[#2E272B] bg-white dark:bg-[#1F1A1D]'
                }`}
              >
                {choice}
              </button>
            ))}
          </div>
        )}

        {(cType === 'fill_blank' ||
          cType === 'word_formation' ||
          cType === 'error_correction' ||
          cType === 'short_answer') && (
          <div className="space-y-1">
            {q.baseWord && (
              <div className="text-xs text-[#8A1F31] font-semibold">Base word: {q.baseWord}</div>
            )}
            <input
              type="text"
              value={typeof val === 'string' ? val : ''}
              onChange={(e) => setAnswers((p) => ({ ...p, [q.id]: e.target.value }))}
              placeholder="Type your answer…"
              className="hq-input text-sm"
            />
          </div>
        )}

        {cType === 'matching' && (
          <div className="space-y-2">
            {(q.pairs || q.matchingPairs || []).map((pair, pIdx) => {
              const mapVal = (val && typeof val === 'object' && !Array.isArray(val) ? val : {}) as Record<string, string>;
              const rightOpts = (q.pairs || q.matchingPairs || []).map((p) => p.right);
              return (
                <div key={pIdx} className="grid grid-cols-1 sm:grid-cols-2 gap-2 items-center">
                  <div className="text-xs font-medium px-3 py-2 rounded-lg bg-[#FCF8F7] dark:bg-[#151214]">
                    {pair.left}
                  </div>
                  <select
                    value={mapVal[pair.left] || ''}
                    onChange={(e) =>
                      setAnswers((p) => ({
                        ...p,
                        [q.id]: { ...mapVal, [pair.left]: e.target.value },
                      }))
                    }
                    className="hq-input text-xs"
                  >
                    <option value="">Choose match…</option>
                    {rightOpts.map((ro, rIdx) => (
                      <option key={rIdx} value={ro}>{ro}</option>
                    ))}
                  </select>
                </div>
              );
            })}
          </div>
        )}

        {cType === 'dropdown_gaps' && (
          <div className="flex flex-wrap gap-2">
            {(q.dropdownGaps || []).map((gap, gIdx) => {
              const arr = Array.isArray(val) ? [...(val as string[])] : [];
              return (
                <select
                  key={gIdx}
                  value={arr[gIdx] || ''}
                  onChange={(e) => {
                    arr[gIdx] = e.target.value;
                    setAnswers((p) => ({ ...p, [q.id]: arr }));
                  }}
                  className="hq-input text-xs w-auto"
                >
                  <option value="">Gap {gIdx + 1}…</option>
                  {gap.options.map((o, oIdx) => (
                    <option key={oIdx} value={o}>{o}</option>
                  ))}
                </select>
              );
            })}
          </div>
        )}
      </div>
    );
  };

  const innerContent = (
    <div
      className={
        deviceFrame === 'phone' && !fullScreenModal
          ? 'max-w-[390px] mx-auto rounded-[28px] border-2 border-[#DECFC9] dark:border-[#3A3236] bg-[#FCF8F7] dark:bg-[#151214] p-4 shadow-lg space-y-4'
          : 'w-full space-y-4'
      }
    >
      {/* Top Bar */}
      <div className="rounded-2xl border border-[#EFE5E3] dark:border-[#2E272B] bg-white dark:bg-[#1F1A1D] p-4 flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="text-xs text-[#6E6468] dark:text-[#A99EA2]">
            {assessment.levelId} · Unit {assessment.unitNumber} · {assessment.examMode ? 'Exam Mode' : assessment.mode === 'test' ? 'Test' : 'Practice'}
            {savedIndicator ? ` · ${savedIndicator}` : ''}
          </div>
          <h2 className="text-lg font-semibold text-[#1F1A1C] dark:text-[#F4EDEF]">
            {assessment.title}
          </h2>
        </div>

        <div className="flex items-center gap-3">
          {currentSection && currentSection.timerMinutes > 0 && !submittedSummary && (
            <div className="px-3 py-1.5 rounded-xl bg-[#FFF2EC] dark:bg-[#2A1D21] border border-[#8A1F31]/30 text-xs font-semibold text-[#8A1F31] dark:text-[#FF8FA3] inline-flex items-center gap-1.5 tabular-nums">
              <Clock className="w-3.5 h-3.5" />
              {formatSec(sectionSecondsLeft)}
            </div>
          )}
          {onClose && (
            <button
              type="button"
              onClick={onClose}
              className="hq-btn-ghost text-xs px-3 py-1.5"
            >
              Exit
            </button>
          )}
        </div>
      </div>

      {/* Section Stepper */}
      {assessment.sections.length > 1 && !submittedSummary && (
        <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
          {assessment.sections.map((sec, idx) => {
            const isLocked = assessment.examMode && lockedSections.includes(idx);
            const active = idx === sectionIdx;
            return (
              <button
                key={sec.id}
                type="button"
                disabled={isLocked}
                onClick={() => {
                  if (assessment.examMode && idx > sectionIdx && currentSection?.timerMinutes > 0) {
                    setLockedSections((ls) => (ls.includes(sectionIdx) ? ls : [...ls, sectionIdx]));
                  }
                  setSectionIdx(idx);
                }}
                className={`px-3 py-1.5 rounded-xl border text-xs font-medium whitespace-nowrap shrink-0 cursor-pointer ${
                  active
                    ? 'bg-[#8A1F31] text-white border-[#8A1F31]'
                    : isLocked
                      ? 'bg-[#F4ECEA] text-[#9A8F93] border-[#EFE5E3] cursor-not-allowed'
                      : 'bg-white dark:bg-[#1F1A1D] border-[#EFE5E3] dark:border-[#2E272B]'
                }`}
              >
                {isLocked ? '✓ ' : ''}
                {sec.title}
              </button>
            );
          })}
        </div>
      )}

      {/* Submitted Result Screen */}
      {submittedSummary ? (
        <div className="rounded-2xl border border-[#EFE5E3] dark:border-[#2E272B] bg-white dark:bg-[#1F1A1D] p-6 text-center space-y-3">
          <CheckCircle2 className="w-10 h-10 text-[#2E8B57] mx-auto" />
          <h3 className="text-xl font-semibold text-[#1F1A1C] dark:text-[#F4EDEF]">
            Well done, {studentName}!
          </h3>
          <p className="text-sm text-[#6E6468] dark:text-[#A99EA2]">
            {assessment.resultsReleased
              ? `Objective score: ${submittedSummary.score}/${submittedSummary.maxScore} (${submittedSummary.pct}%) · ${'★'.repeat(submittedSummary.stars)} · +${submittedSummary.xp} XP`
              : 'Your answers have been safely submitted. Results will appear once Teacher Hein releases them.'}
          </p>
          {submittedSummary.hasTeacherItems && (
            <div className="inline-flex items-center gap-2 px-3 py-2 rounded-xl bg-[#FFF6E0] text-[#8F5B14] text-xs font-medium">
              Writing / Speaking answers are waiting for Teacher Hein in the Marking Queue.
            </div>
          )}
          {onClose && (
            <div>
              <button type="button" onClick={onClose} className="hq-btn-primary text-xs">
                Back to class
              </button>
            </div>
          )}
        </div>
      ) : (
        currentSection && (
          <div className="space-y-4">
            <div className="text-xs text-[#6E6468] dark:text-[#A99EA2]">
              <strong className="text-[#1F1A1C] dark:text-[#F4EDEF]">{currentSection.title}</strong>
              {currentSection.instructions ? ` — ${currentSection.instructions}` : ''}
            </div>

            {/* READING SPLIT SCREEN (Desktop side-by-side, Phone stacked) + Highlighter */}
            {currentSection.skill === 'Reading' && (
              <div
                className={
                  deviceFrame === 'phone'
                    ? 'space-y-4'
                    : 'grid grid-cols-1 lg:grid-cols-2 gap-4 items-start'
                }
              >
                <div className="rounded-2xl border border-[#EFE5E3] dark:border-[#2E272B] bg-white dark:bg-[#1F1A1D] p-4 space-y-3 lg:sticky lg:top-4 max-h-[70vh] overflow-y-auto">
                  <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-[#F4ECEA] dark:border-[#2E272B]">
                    <div>
                      <h3 className="text-base font-semibold text-[#1F1A1C] dark:text-[#F4EDEF]">
                        {currentSection.passageTitle || 'Reading Passage'}
                      </h3>
                      <div className="text-[11px] text-[#6E6468] tabular-nums">
                        CEFR {currentSection.cefrLabel || assessment.levelId} · {countPassageWords(currentSection.passageText || '')} words
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => handleHighlightSelection(currentSection.id)}
                      className="px-2.5 py-1.5 rounded-lg bg-[#FFF6E0] text-[#8F5B14] text-xs font-medium inline-flex items-center gap-1 cursor-pointer"
                      title="Select any text in the passage, then click Highlight"
                    >
                      <Highlighter className="w-3.5 h-3.5" /> Highlight selection
                    </button>
                  </div>
                  <div className="space-y-3 text-sm leading-relaxed text-[#2C2528] dark:text-[#E5DCE0]">
                    {formatParagraphsWithLabels(
                      currentSection.passageText || '',
                      currentSection.autoParagraphNumbers !== false,
                      currentSection.paragraphLabelStyle || 'numbers'
                    ).map((p, idx) => (
                      <p key={idx} className="flex gap-2.5">
                        {p.label && (
                          <span className="font-semibold text-[#8A1F31] dark:text-[#FF8FA3] shrink-0 tabular-nums">
                            [{p.label}]
                          </span>
                        )}
                        <span>{p.text}</span>
                      </p>
                    ))}
                  </div>
                  {(highlightedPhrases[currentSection.id] || []).length > 0 && (
                    <div className="pt-2 border-t border-[#F4ECEA] space-y-1">
                      <div className="text-[11px] font-medium text-[#8F5B14]">Your highlights:</div>
                      <div className="flex flex-wrap gap-1.5">
                        {(highlightedPhrases[currentSection.id] || []).map((h, i) => (
                          <span key={i} className="px-2 py-0.5 rounded bg-[#FFF6E0] text-[#8F5B14] text-xs">
                            “{h}”
                          </span>
                        ))}
                      </div>
                    </div>
                  )}
                </div>

                <div className="space-y-3">
                  {(currentSection.questions || []).map((q, idx) => renderQuestionInput(q, idx))}
                </div>
              </div>
            )}

            {/* LISTENING PLAYER (Max Plays + Section Timestamps + Hidden Transcript) */}
            {currentSection.skill === 'Listening' && (
              <div className="space-y-4">
                <div className="rounded-2xl border border-[#EFE5E3] dark:border-[#2E272B] bg-white dark:bg-[#1F1A1D] p-4 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-sm font-semibold flex items-center gap-2">
                      <Volume2 className="w-4 h-4 text-[#8A1F31]" /> Listening Audio
                    </span>
                    <span className="text-xs text-[#6E6468] tabular-nums">
                      {(currentSection.maxPlays || 0) > 0
                        ? `Plays used: ${audioPlays[currentSection.id] || 0}/${currentSection.maxPlays}`
                        : 'Unlimited plays'}
                    </span>
                  </div>
                  {currentSection.audioUrl ? (
                    (currentSection.maxPlays || 0) > 0 &&
                    (audioPlays[currentSection.id] || 0) >= (currentSection.maxPlays || 0) ? (
                      <div className="text-xs text-[#8F5B14] bg-[#FFF6E0] px-3 py-2 rounded-xl">
                        Play limit reached for this listening section.
                      </div>
                    ) : (
                      <audio
                        ref={audioRef}
                        controls
                        src={currentSection.audioUrl}
                        onEnded={() =>
                          setAudioPlays((prev) => ({
                            ...prev,
                            [currentSection.id]: (prev[currentSection.id] || 0) + 1,
                          }))
                        }
                        className="w-full"
                      />
                    )
                  ) : (
                    <div className="text-xs text-[#6E6468]">Audio link will appear here once added by Teacher Hein.</div>
                  )}
                  {(currentSection.sectionStartTimes || []).length > 0 && (
                    <div className="flex flex-wrap gap-1.5">
                      {(currentSection.sectionStartTimes || []).map((m) => (
                        <button
                          key={m.id}
                          type="button"
                          onClick={() => jumpAudioTo(m.startTime)}
                          className="px-2.5 py-1 rounded-lg border border-[#EFE5E3] dark:border-[#2E272B] text-xs hover:bg-[#FAF5F4] cursor-pointer"
                        >
                          {m.label} ({m.startTime})
                        </button>
                      ))}
                    </div>
                  )}
                  <div className="text-[11px] text-[#6E6468]">
                    Transcript stays hidden until Teacher Hein releases results.
                  </div>
                </div>
                <div className="space-y-3">
                  {(currentSection.questions || []).map((q, idx) => renderQuestionInput(q, idx))}
                </div>
              </div>
            )}

            {/* WRITING TASK WITH LIVE WORD COUNTER */}
            {currentSection.skill === 'Writing' && (
              <div className="rounded-2xl border border-[#EFE5E3] dark:border-[#2E272B] bg-white dark:bg-[#1F1A1D] p-5 space-y-3">
                <p className="text-sm leading-relaxed text-[#1F1A1C] dark:text-[#F4EDEF] whitespace-pre-line">
                  {currentSection.writingPrompt}
                </p>
                {currentSection.promptImageUrl && (
                  <img
                    src={currentSection.promptImageUrl}
                    alt="Writing task visual"
                    referrerPolicy="no-referrer"
                    className="max-h-64 rounded-xl border border-[#EFE5E3]"
                  />
                )}
                <textarea
                  rows={9}
                  value={writingTexts[currentSection.id] || ''}
                  onChange={(e) =>
                    setWritingTexts((p) => ({ ...p, [currentSection.id]: e.target.value }))
                  }
                  placeholder="Write your response clearly here…"
                  className="hq-input text-sm leading-relaxed"
                />
                <div className="flex items-center justify-between text-xs text-[#6E6468] tabular-nums">
                  <span>
                    Word count:{' '}
                    <strong className="text-[#1F1A1C] dark:text-[#F4EDEF]">
                      {countPassageWords(writingTexts[currentSection.id] || '')}
                    </strong>
                    {currentSection.minWords || currentSection.maxWords
                      ? ` (target ${currentSection.minWords || 0}–${currentSection.maxWords || 250} words)`
                      : ''}
                  </span>
                  <span>Teacher Hein reviews and approves your score &amp; feedback.</span>
                </div>
              </div>
            )}

            {/* SPEAKING PROMPT CARD WITH PREP TIMER + SPEAKING TIMER + BROWSER RECORDER */}
            {currentSection.skill === 'Speaking' && (
              <div className="rounded-2xl border border-[#EFE5E3] dark:border-[#2E272B] bg-white dark:bg-[#1F1A1D] p-5 space-y-4">
                <div className="rounded-xl bg-[#FFF2EC]/80 dark:bg-[#241B1E] p-4 space-y-2">
                  <div className="text-xs font-semibold text-[#8A1F31] dark:text-[#FF8FA3]">
                    Speaking Prompt Card
                  </div>
                  <p className="text-sm text-[#1F1A1C] dark:text-[#F4EDEF] whitespace-pre-line leading-relaxed">
                    {currentSection.speakingPromptCard}
                  </p>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-3 p-3.5 rounded-xl border border-[#EFE5E3] dark:border-[#2E272B] bg-[#FCF8F7] dark:bg-[#151214]">
                  <div className="text-xs space-y-0.5 tabular-nums">
                    <div className="font-semibold text-[#1F1A1C] dark:text-[#F4EDEF]">
                      {speakingPhase === 'idle' &&
                        `Prep: ${currentSection.prepSeconds ?? 60}s · Speak: Unlimited`}
                      {speakingPhase === 'prep' && `Preparation time: ${formatSec(speakingClock)}`}
                      {speakingPhase === 'speaking' &&
                        `Recording: ${formatSec(speakingClock)} · No time limit`}
                      {speakingPhase === 'done' && 'Recording saved ✓'}
                    </div>
                    <div className="text-[#6E6468]">
                      Start prep timer first, or record directly with unlimited time.
                    </div>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {speakingPhase === 'idle' && (
                      <button
                        type="button"
                        onClick={() => {
                          setSpeakingPhase('prep');
                          setSpeakingClock(currentSection.prepSeconds ?? 60);
                        }}
                        className="hq-btn-secondary text-xs"
                      >
                        <Clock className="w-3.5 h-3.5" /> Start prep timer
                      </button>
                    )}
                    {speakingPhase !== 'speaking' ? (
                      <button
                        type="button"
                        onClick={() => {
                          setSpeakingPhase('speaking');
                          setSpeakingClock(0);
                          if (currentSection.allowBrowserRecording !== false) {
                            void startBrowserRecording(currentSection.id);
                          }
                        }}
                        className="hq-btn-primary text-xs"
                      >
                        <Mic className="w-3.5 h-3.5" /> Start speaking
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => {
                          stopBrowserRecording();
                          setSpeakingPhase('done');
                        }}
                        className="hq-btn-primary text-xs"
                      >
                        <Square className="w-3.5 h-3.5" /> Stop recording
                      </button>
                    )}
                  </div>
                </div>

                {recordedAudioUrl[currentSection.id] && (
                  <div className="space-y-1">
                    <div className="text-xs font-medium text-[#2E8B57]">Recorded clip ready to review:</div>
                    <audio controls src={recordedAudioUrl[currentSection.id]} className="w-full" />
                  </div>
                )}

                <div className="space-y-2">
                  <label className="block text-xs font-medium text-[#5C5256]">
                    Or paste your voice-note link (Google Drive / Vocaroo / Telegram link)
                  </label>
                  <input
                    type="url"
                    value={speakingLinks[currentSection.id] || ''}
                    onChange={(e) =>
                      setSpeakingLinks((p) => ({ ...p, [currentSection.id]: e.target.value }))
                    }
                    placeholder="https://..."
                    className="hq-input text-xs"
                  />
                  <textarea
                    rows={2}
                    value={speakingNotes[currentSection.id] || ''}
                    onChange={(e) =>
                      setSpeakingNotes((p) => ({ ...p, [currentSection.id]: e.target.value }))
                    }
                    placeholder="Optional preparation notes (not graded unless requested)…"
                    className="hq-input text-xs"
                  />
                </div>
              </div>
            )}

            {/* GRAMMAR / VOCABULARY / PRONUNCIATION / MIXED */}
            {currentSection.skill !== 'Reading' &&
              currentSection.skill !== 'Listening' &&
              currentSection.skill !== 'Writing' &&
              currentSection.skill !== 'Speaking' && (
                <div className="space-y-3">
                  {(currentSection.questions || []).map((q, idx) => renderQuestionInput(q, idx))}
                </div>
              )}

            {/* Footer Navigation */}
            <div className="flex items-center justify-between gap-3 pt-2 border-t border-[#EFE5E3] dark:border-[#2E272B]">
              <div>
                {sectionIdx > 0 && !assessment.examMode && (
                  <button
                    type="button"
                    onClick={() => setSectionIdx((i) => Math.max(0, i - 1))}
                    className="hq-btn-ghost text-xs"
                  >
                    Previous section
                  </button>
                )}
              </div>
              <div className="flex items-center gap-2">
                {sectionIdx < assessment.sections.length - 1 ? (
                  <button
                    type="button"
                    onClick={() => {
                      if (assessment.examMode && currentSection.timerMinutes > 0) {
                        setLockedSections((ls) => (ls.includes(sectionIdx) ? ls : [...ls, sectionIdx]));
                      }
                      setSectionIdx((i) => i + 1);
                    }}
                    className="hq-btn-primary text-xs"
                  >
                    {assessment.examMode ? 'Finish section & continue' : 'Next section'}
                  </button>
                ) : (
                  <button
                    type="button"
                    disabled={submitting}
                    onClick={handleFinalSubmit}
                    className="hq-btn-primary text-xs disabled:opacity-50"
                  >
                    <FileCheck2 className="w-3.5 h-3.5" /> {submitting ? 'Submitting...' : 'Submit assessment'}
                  </button>
                )}
              </div>
            </div>
            {submitError && (
              <div className="rounded-xl border border-[#C4342D]/35 bg-[#FCEBEA] dark:bg-[#C4342D]/15 px-3.5 py-2.5 text-xs text-[#9E241E] dark:text-[#FCA5A5] break-words min-w-0 leading-relaxed">
                {submitError}
              </div>
            )}
          </div>
        )
      )}
    </div>
  );

  if (fullScreenModal) {
    return (
      <div
        className="fixed inset-0 z-50 bg-[#FCF8F7] dark:bg-[#151214] overflow-y-auto p-4 sm:p-8"
        role="dialog"
        aria-modal="true"
        aria-label={assessment.title}
      >
        <div className="max-w-6xl mx-auto">{innerContent}</div>
      </div>
    );
  }

  return innerContent;
};
