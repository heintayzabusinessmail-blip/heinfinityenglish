import React, { useEffect, useState } from 'react';
import { CheckCircle2, Plus, Save, SlidersHorizontal, Trash2 } from 'lucide-react';
import { Level, RubricConfig } from '../types/hq';
import { getDefaultRubricForLevel } from '../utils/assessment';

interface RubricSettingsPanelProps {
  levels: Level[];
  rubrics: RubricConfig[];
  onSaveRubric: (config: RubricConfig) => Promise<void>;
}

export const RubricSettingsPanel: React.FC<RubricSettingsPanelProps> = ({
  levels,
  rubrics,
  onSaveRubric,
}) => {
  const [selectedLevelId, setSelectedLevelId] = useState(levels[0]?.id || 'B2');
  const [draft, setDraft] = useState<RubricConfig>(() => {
    const existing = rubrics.find((r) => r.levelId === (levels[0]?.id || 'B2'));
    return existing ? structuredClone(existing) : getDefaultRubricForLevel(levels[0]?.id || 'B2');
  });
  const [newCanDo, setNewCanDo] = useState('');
  const [saving, setSaving] = useState(false);
  const [savedMsg, setSavedMsg] = useState<string | null>(null);

  useEffect(() => {
    const existing = rubrics.find((r) => r.levelId === selectedLevelId);
    setDraft(existing ? structuredClone(existing) : getDefaultRubricForLevel(selectedLevelId));
    setSavedMsg(null);
  }, [selectedLevelId, rubrics]);

  const weightSum =
    Number(draft.weights.continuous || 0) +
    Number(draft.weights.progressTests || 0) +
    Number(draft.weights.midterm || 0) +
    Number(draft.weights.final || 0);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (weightSum !== 100) return;
    setSaving(true);
    setSavedMsg(null);
    try {
      await onSaveRubric(draft);
      setSavedMsg(`Saved ${draft.levelId} rubric, weighting, and CEFR Can-Do checklist.`);
    } finally {
      setSaving(false);
    }
  };

  return (
    <form onSubmit={handleSave} className="hq-card p-5 sm:p-6 space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <p className="text-xs font-semibold uppercase tracking-[0.14em] text-[#8A1F31] dark:text-[#FF8FA3]">
            Owner Assessment Configuration
          </p>
          <h3 className="text-lg sm:text-xl font-bold flex items-center gap-2 mt-0.5">
            <SlidersHorizontal className="w-5 h-5 text-[#8A1F31]" />
            Rubrics, Course Weighting &amp; CEFR Can-Do Checklist
          </h3>
        </div>
        <div className="flex items-center gap-2">
          <label className="text-xs font-bold">Level:</label>
          <select
            value={selectedLevelId}
            onChange={(e) => setSelectedLevelId(e.target.value)}
            className="hq-input py-2 w-44"
          >
            {levels.map((l) => (
              <option key={l.id} value={l.id}>
                {l.code} — {l.name}
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* Course Weighting + Pass/Certificate Rules */}
      <div className="rounded-2xl border border-[#EFE5E3] dark:border-[#2E272B] bg-[#FFF2EC]/60 dark:bg-white/5 p-4 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h4 className="font-bold text-sm">Course Weighting &amp; Certificate Rules</h4>
          <span
            className={`text-xs font-semibold px-3 py-1 rounded-full border ${
              weightSum === 100
                ? 'bg-[#2E8B57]/15 text-[#1E633D] border-[#2E8B57] dark:text-[#7BE0A8]'
                : 'bg-[#C4342D]/15 text-[#C4342D] border-[#C4342D]'
            }`}
          >
            Total Weight: {weightSum}% {weightSum === 100 ? '✓' : '(must equal 100%)'}
          </span>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
          <div>
            <label className="block text-[11px] font-bold mb-1">Continuous %</label>
            <input
              type="number"
              min={0}
              max={100}
              value={draft.weights.continuous}
              onChange={(e) =>
                setDraft((d) => ({
                  ...d,
                  weights: { ...d.weights, continuous: Number(e.target.value) || 0 },
                }))
              }
              className="hq-input"
            />
          </div>
          <div>
            <label className="block text-[11px] font-bold mb-1">Progress Tests %</label>
            <input
              type="number"
              min={0}
              max={100}
              value={draft.weights.progressTests}
              onChange={(e) =>
                setDraft((d) => ({
                  ...d,
                  weights: { ...d.weights, progressTests: Number(e.target.value) || 0 },
                }))
              }
              className="hq-input"
            />
          </div>
          <div>
            <label className="block text-[11px] font-bold mb-1">Midterm %</label>
            <input
              type="number"
              min={0}
              max={100}
              value={draft.weights.midterm}
              onChange={(e) =>
                setDraft((d) => ({
                  ...d,
                  weights: { ...d.weights, midterm: Number(e.target.value) || 0 },
                }))
              }
              className="hq-input"
            />
          </div>
          <div>
            <label className="block text-[11px] font-bold mb-1">Final Exam %</label>
            <input
              type="number"
              min={0}
              max={100}
              value={draft.weights.final}
              onChange={(e) =>
                setDraft((d) => ({
                  ...d,
                  weights: { ...d.weights, final: Number(e.target.value) || 0 },
                }))
              }
              className="hq-input"
            />
          </div>
          <div>
            <label className="block text-[11px] font-bold mb-1">Pass Mark %</label>
            <input
              type="number"
              min={0}
              max={100}
              value={draft.passMarkPct}
              onChange={(e) =>
                setDraft((d) => ({ ...d, passMarkPct: Number(e.target.value) || 60 }))
              }
              className="hq-input"
            />
          </div>
          <div>
            <label className="block text-[11px] font-bold mb-1">Cert Attendance %</label>
            <input
              type="number"
              min={0}
              max={100}
              value={draft.minAttendancePct}
              onChange={(e) =>
                setDraft((d) => ({ ...d, minAttendancePct: Number(e.target.value) || 75 }))
              }
              className="hq-input"
            />
          </div>
        </div>
      </div>

      {/* Speaking & Writing Criteria */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        {/* Speaking */}
        <div className="space-y-3">
          <h4 className="font-bold text-sm text-[#8A1F31] dark:text-[#E0596F]">
            Speaking Rubric Criteria (
            {draft.speakingCriteria.reduce((s, c) => s + c.maxPoints, 0)} pts)
          </h4>
          {draft.speakingCriteria.map((c, idx) => (
            <div key={c.key} className="grid grid-cols-12 gap-2 items-center">
              <input
                type="text"
                value={c.label}
                onChange={(e) =>
                  setDraft((d) => {
                    const next = [...d.speakingCriteria];
                    next[idx] = { ...next[idx], label: e.target.value };
                    return { ...d, speakingCriteria: next };
                  })
                }
                className="hq-input col-span-5 text-xs"
                placeholder="Criterion"
              />
              <input
                type="number"
                min={1}
                max={25}
                value={c.maxPoints}
                onChange={(e) =>
                  setDraft((d) => {
                    const next = [...d.speakingCriteria];
                    next[idx] = { ...next[idx], maxPoints: Number(e.target.value) || 5 };
                    return { ...d, speakingCriteria: next };
                  })
                }
                className="hq-input col-span-3 text-xs"
              />
              <input
                type="text"
                value={c.description || ''}
                onChange={(e) =>
                  setDraft((d) => {
                    const next = [...d.speakingCriteria];
                    next[idx] = { ...next[idx], description: e.target.value };
                    return { ...d, speakingCriteria: next };
                  })
                }
                className="hq-input col-span-4 text-xs"
                placeholder="Notes"
              />
            </div>
          ))}
        </div>

        {/* Writing */}
        <div className="space-y-3">
          <h4 className="font-bold text-sm text-[#8A1F31] dark:text-[#E0596F]">
            Writing Rubric Criteria (
            {draft.writingCriteria.reduce((s, c) => s + c.maxPoints, 0)} pts)
          </h4>
          {draft.writingCriteria.map((c, idx) => (
            <div key={c.key} className="grid grid-cols-12 gap-2 items-center">
              <input
                type="text"
                value={c.label}
                onChange={(e) =>
                  setDraft((d) => {
                    const next = [...d.writingCriteria];
                    next[idx] = { ...next[idx], label: e.target.value };
                    return { ...d, writingCriteria: next };
                  })
                }
                className="hq-input col-span-5 text-xs"
                placeholder="Criterion"
              />
              <input
                type="number"
                min={1}
                max={25}
                value={c.maxPoints}
                onChange={(e) =>
                  setDraft((d) => {
                    const next = [...d.writingCriteria];
                    next[idx] = { ...next[idx], maxPoints: Number(e.target.value) || 5 };
                    return { ...d, writingCriteria: next };
                  })
                }
                className="hq-input col-span-3 text-xs"
              />
              <input
                type="text"
                value={c.description || ''}
                onChange={(e) =>
                  setDraft((d) => {
                    const next = [...d.writingCriteria];
                    next[idx] = { ...next[idx], description: e.target.value };
                    return { ...d, writingCriteria: next };
                  })
                }
                className="hq-input col-span-4 text-xs"
                placeholder="Notes"
              />
            </div>
          ))}
        </div>
      </div>

      {/* CEFR Can-Do Statements */}
      <div className="space-y-3">
        <h4 className="font-bold text-sm">
          CEFR {draft.levelId} Can-Do Checklist Statements ({draft.canDoStatements.length})
        </h4>
        <div className="space-y-2">
          {draft.canDoStatements.map((stmt, idx) => (
            <div key={idx} className="flex items-center gap-2">
              <input
                type="text"
                value={stmt}
                onChange={(e) =>
                  setDraft((d) => {
                    const next = [...d.canDoStatements];
                    next[idx] = e.target.value;
                    return { ...d, canDoStatements: next };
                  })
                }
                className="hq-input text-xs flex-1"
              />
              <button
                type="button"
                onClick={() =>
                  setDraft((d) => ({
                    ...d,
                    canDoStatements: d.canDoStatements.filter((_, i) => i !== idx),
                  }))
                }
                className="w-10 h-10 rounded-xl border border-[#C4342D]/40 text-[#C4342D] hover:bg-[#C4342D]/10 flex items-center justify-center shrink-0"
                aria-label="Remove statement"
              >
                <Trash2 className="w-4 h-4" />
              </button>
            </div>
          ))}
        </div>
        <div className="flex gap-2">
          <input
            type="text"
            value={newCanDo}
            onChange={(e) => setNewCanDo(e.target.value)}
            placeholder={`Add new ${draft.levelId} Can-Do statement...`}
            className="hq-input text-xs flex-1"
          />
          <button
            type="button"
            onClick={() => {
              if (!newCanDo.trim()) return;
              setDraft((d) => ({
                ...d,
                canDoStatements: [...d.canDoStatements, newCanDo.trim()].slice(0, 20),
              }));
              setNewCanDo('');
            }}
            className="hq-btn-secondary text-xs shrink-0"
          >
            <Plus className="w-4 h-4" />
            Add
          </button>
        </div>
      </div>

      {savedMsg && (
        <div className="rounded-xl border border-[#2E8B57] bg-[#2E8B57]/12 px-4 py-2.5 text-xs font-bold text-[#1E633D] dark:text-[#7BE0A8] flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          {savedMsg}
        </div>
      )}

      <div className="flex justify-end">
        <button
          type="submit"
          disabled={saving || weightSum !== 100}
          className="hq-btn-primary disabled:opacity-50"
        >
          <Save className="w-4 h-4" />
          {saving ? 'Saving...' : `Save ${draft.levelId} Rubric & Weighting`}
        </button>
      </div>
    </form>
  );
};
