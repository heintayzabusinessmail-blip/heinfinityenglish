import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  BookOpen,
  CheckCircle2,
  Copy,
  ExternalLink,
  FileText,
  Globe,
  GripVertical,
  Headphones,
  Image as ImageIcon,
  Layers,
  Lock,
  MessageSquare,
  Minus,
  PenTool,
  Play,
  Plus,
  Presentation,
  Radio,
  RotateCw,
  Send,
  Sparkles,
  Target,
  Trash2,
  Type,
  Video,
  Volume2,
} from 'lucide-react';
import {
  ContentLessonDoc,
  LessonBlock,
  LessonBlockType,
  PracticeUnitMessage,
  Quiz,
  ReusableRubric,
  UnitProgress,
} from '../types/hq';
import {
  createBlankLessonBlock,
  LESSON_BLOCK_CATALOG,
  makeBlockId,
} from '../utils/contentStudio';
import { getEmbedUrl } from '../utils/myanmar';

/**
 * Safe rich-text renderer using pure React elements (zero dangerouslySetInnerHTML).
 * Supports **bold**, *italic*, [crimson:text], [gold:text], bullet lists (- ), and markdown pipe tables.
 */
function renderInlineTokens(line: string, keyPrefix: string): React.ReactNode[] {
  const regex = /(\*\*[^*]+\*\*|\[crimson:[^\]]+\]|\[gold:[^\]]+\])/g;
  const parts = line.split(regex);
  return parts.map((part, idx) => {
    const key = `${keyPrefix}_${idx}`;
    if (part.startsWith('**') && part.endsWith('**')) {
      return (
        <strong key={key} className="font-semibold text-[#1F1A1C] dark:text-[#F4EDEF]">
          {part.slice(2, -2)}
        </strong>
      );
    }
    if (part.startsWith('[crimson:') && part.endsWith(']')) {
      return (
        <span key={key} className="font-semibold text-[#8A1F31] dark:text-[#FF8FA3]">
          {part.slice(9, -1)}
        </span>
      );
    }
    if (part.startsWith('[gold:') && part.endsWith(']')) {
      return (
        <span
          key={key}
          className="font-semibold px-1 rounded bg-[#FFF6E0] text-[#8F5B14] dark:bg-[#FFD23F]/20 dark:text-[#FFD23F]"
        >
          {part.slice(6, -1)}
        </span>
      );
    }
    return <React.Fragment key={key}>{part}</React.Fragment>;
  });
}

export const SafeRichText: React.FC<{ text: string; className?: string }> = ({
  text,
  className = '',
}) => {
  const lines = (text || '').split('\n');
  const elements: React.ReactNode[] = [];
  let i = 0;

  while (i < lines.length) {
    const line = lines[i].trim();
    if (!line) {
      i += 1;
      continue;
    }

    // Pipe table detection
    if (line.startsWith('|') && line.endsWith('|')) {
      const tableLines: string[] = [];
      while (i < lines.length && lines[i].trim().startsWith('|') && lines[i].trim().endsWith('|')) {
        tableLines.push(lines[i].trim());
        i += 1;
      }
      const rows = tableLines
        .filter((r) => !/^\|[\s\-:|]+\|$/.test(r))
        .map((r) =>
          r
            .slice(1, -1)
            .split('|')
            .map((cell) => cell.trim())
        );
      if (rows.length > 0) {
        elements.push(
          <div key={`tbl_${i}`} className="overflow-x-auto my-2 rounded-xl border border-[#EFE5E3] dark:border-[#2E272B]">
            <table className="w-full text-xs text-left border-collapse">
              <thead className="bg-[#FAF5F4] dark:bg-[#181417]">
                <tr>
                  {rows[0].map((head, hIdx) => (
                    <th key={hIdx} className="px-3 py-2 font-semibold text-[#1F1A1C] dark:text-[#F4EDEF] border-b border-[#EFE5E3] dark:border-[#2E272B]">
                      {renderInlineTokens(head, `th_${i}_${hIdx}`)}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-[#EFE5E3] dark:divide-[#2E272B]">
                {rows.slice(1).map((row, rIdx) => (
                  <tr key={rIdx}>
                    {row.map((cell, cIdx) => (
                      <td key={cIdx} className="px-3 py-2 text-[#4E464A] dark:text-[#D5CBD0]">
                        {renderInlineTokens(cell, `td_${i}_${rIdx}_${cIdx}`)}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        );
      }
      continue;
    }

    // Bullet list detection
    if (line.startsWith('- ') || line.startsWith('• ')) {
      const items: string[] = [];
      while (
        i < lines.length &&
        (lines[i].trim().startsWith('- ') || lines[i].trim().startsWith('• '))
      ) {
        items.push(lines[i].trim().slice(2));
        i += 1;
      }
      elements.push(
        <ul key={`ul_${i}`} className="list-disc pl-5 space-y-1 text-sm text-[#4E464A] dark:text-[#D5CBD0]">
          {items.map((item, idx) => (
            <li key={idx}>{renderInlineTokens(item, `li_${i}_${idx}`)}</li>
          ))}
        </ul>
      );
      continue;
    }

    elements.push(
      <p key={`p_${i}`} className="text-sm leading-relaxed text-[#4E464A] dark:text-[#D5CBD0]">
        {renderInlineTokens(line, `p_${i}`)}
      </p>
    );
    i += 1;
  }

  return <div className={`space-y-2 ${className}`}>{elements}</div>;
};

function getBlockIcon(type: LessonBlockType) {
  const cls = 'w-4 h-4 shrink-0';
  switch (type) {
    case 'heading':
      return <Type className={cls} />;
    case 'text':
      return <FileText className={cls} />;
    case 'goals':
      return <Target className={cls} />;
    case 'image':
      return <ImageIcon className={cls} />;
    case 'video':
      return <Video className={cls} />;
    case 'audio':
      return <Headphones className={cls} />;
    case 'slides':
      return <Presentation className={cls} />;
    case 'file':
      return <FileText className={cls} />;
    case 'practice_website':
      return <Globe className={cls} />;
    case 'vocabulary':
      return <Layers className={cls} />;
    case 'grammar':
      return <BookOpen className={cls} />;
    case 'pronunciation':
      return <Volume2 className={cls} />;
    case 'quiz':
      return <CheckCircle2 className={cls} />;
    case 'assignment':
      return <PenTool className={cls} />;
    case 'discussion':
      return <MessageSquare className={cls} />;
    case 'live_class':
      return <Video className={cls} />;
    case 'divider':
      return <Minus className={cls} />;
    case 'teacher_note':
      return <Lock className={cls} />;
  }
}

interface LessonBlockEditorProps {
  lesson: ContentLessonDoc;
  quizzes: Quiz[];
  rubrics: ReusableRubric[];
  readOnly?: boolean;
  onChange: (updated: ContentLessonDoc) => void;
  onSelectQuizToOpen?: (quizId: string) => void;
}

export const LessonBlockEditor: React.FC<LessonBlockEditorProps> = ({
  lesson,
  quizzes,
  rubrics,
  readOnly = false,
  onChange,
  onSelectQuizToOpen,
}) => {
  const [inserterAt, setInserterAt] = useState<number | null>(null);
  const [pickerQuery, setPickerQuery] = useState('');
  const [dragIndex, setDragIndex] = useState<number | null>(null);
  const [selectedBlockId, setSelectedBlockId] = useState<string | null>(null);

  const blocks = lesson.blocks || [];

  const updateBlocks = (next: LessonBlock[]) => {
    onChange({
      ...lesson,
      blocks: next.map((b, idx) => ({ ...b, order: idx + 1 })),
    });
  };

  const insertBlockAt = (index: number, type: LessonBlockType) => {
    if (readOnly) return;
    const created = createBlankLessonBlock(type, index + 1);
    const next = [...blocks];
    next.splice(index, 0, created);
    updateBlocks(next);
    setSelectedBlockId(created.id);
    setInserterAt(null);
    setPickerQuery('');
  };

  const updateSingleBlock = (id: string, patch: Partial<LessonBlock>) => {
    if (readOnly) return;
    updateBlocks(blocks.map((b) => (b.id === id ? { ...b, ...patch } : b)));
  };

  const duplicateBlock = (index: number) => {
    if (readOnly) return;
    const orig = blocks[index];
    if (!orig) return;
    const clone: LessonBlock = {
      ...JSON.parse(JSON.stringify(orig)),
      id: makeBlockId('blk'),
    };
    const next = [...blocks];
    next.splice(index + 1, 0, clone);
    updateBlocks(next);
    setSelectedBlockId(clone.id);
  };

  const deleteBlock = (index: number) => {
    if (readOnly) return;
    const next = blocks.filter((_, idx) => idx !== index);
    updateBlocks(next);
  };

  const moveBlock = (from: number, to: number) => {
    if (readOnly || to < 0 || to >= blocks.length || from === to) return;
    const next = [...blocks];
    const [moved] = next.splice(from, 1);
    next.splice(to, 0, moved);
    updateBlocks(next);
  };

  // Keyboard shortcuts: Ctrl+D duplicates selected block, "/" opens quick block picker when not typing in an input
  useEffect(() => {
    if (readOnly) return;
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const isInput =
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable);

      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'd' && selectedBlockId) {
        e.preventDefault();
        const idx = blocks.findIndex((b) => b.id === selectedBlockId);
        if (idx >= 0) duplicateBlock(idx);
      } else if (e.key === '/' && !isInput) {
        e.preventDefault();
        setInserterAt(blocks.length);
        setPickerQuery('');
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [readOnly, selectedBlockId, blocks]);

  const filteredCatalog = LESSON_BLOCK_CATALOG.filter((entry) => {
    if (!pickerQuery.trim()) return true;
    const q = pickerQuery.toLowerCase();
    return entry.label.toLowerCase().includes(q) || entry.shortDesc.toLowerCase().includes(q) || entry.category.toLowerCase().includes(q);
  });

  const renderInserter = (index: number) => {
    if (readOnly) return null;
    const isOpen = inserterAt === index;
    return (
      <div className="relative py-1 flex flex-col items-center">
        <div className="w-full flex items-center gap-2 group">
          <div className="flex-1 h-px bg-[#EFE5E3] dark:bg-[#2E272B] group-hover:bg-[#8A1F31]/40 transition-colors" />
          <button
            type="button"
            onClick={() => {
              setInserterAt(isOpen ? null : index);
              setPickerQuery('');
            }}
            className="h-7 px-2.5 rounded-lg border border-[#EFE5E3] dark:border-[#2E272B] bg-white dark:bg-[#1F1A1D] text-xs font-medium text-[#6E6468] dark:text-[#C4B9BD] hover:border-[#8A1F31] hover:text-[#8A1F31] inline-flex items-center gap-1 transition-colors cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Add block</span>
          </button>
          <div className="flex-1 h-px bg-[#EFE5E3] dark:bg-[#2E272B] group-hover:bg-[#8A1F31]/40 transition-colors" />
        </div>

        {isOpen && (
          <div className="mt-2 w-full rounded-2xl border border-[#EFE5E3] dark:border-[#2E272B] bg-white dark:bg-[#1F1A1D] shadow-[0_12px_32px_rgba(31,26,28,0.12)] p-3 space-y-3 z-20">
            <div className="flex items-center justify-between gap-2">
              <input
                type="text"
                autoFocus
                value={pickerQuery}
                onChange={(e) => setPickerQuery(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && filteredCatalog.length > 0) {
                    e.preventDefault();
                    insertBlockAt(index, filteredCatalog[0].type);
                  } else if (e.key === 'Escape') {
                    e.preventDefault();
                    setInserterAt(null);
                  }
                }}
                placeholder="Type a block name (e.g. vocabulary, grammar, video, quiz) + Enter…"
                className="hq-input text-xs py-2"
              />
              <button
                type="button"
                onClick={() => setInserterAt(null)}
                className="text-xs text-[#6E6468] hover:text-[#1F1A1C] px-2 py-1 cursor-pointer"
              >
                Close
              </button>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2 max-h-64 overflow-y-auto pr-1">
              {filteredCatalog.map((entry) => (
                <button
                  key={entry.type}
                  type="button"
                  onClick={() => insertBlockAt(index, entry.type)}
                  className="text-left p-2.5 rounded-xl border border-[#EFE5E3] dark:border-[#2E272B] hover:border-[#8A1F31] hover:bg-[#FFF2EC]/55 dark:hover:bg-[#8A1F31]/10 transition-colors flex items-start gap-2.5 cursor-pointer"
                >
                  <span className="w-7 h-7 rounded-lg bg-[#F9ECEE] dark:bg-[#E0596F]/15 text-[#8A1F31] dark:text-[#FF8FA3] flex items-center justify-center shrink-0 mt-0.5">
                    {getBlockIcon(entry.type)}
                  </span>
                  <span className="min-w-0">
                    <span className="block text-xs font-semibold text-[#1F1A1C] dark:text-[#F4EDEF]">
                      {entry.label}
                    </span>
                    <span className="block text-[11px] text-[#6E6468] dark:text-[#A99EA2] leading-snug mt-0.5">
                      {entry.shortDesc}
                    </span>
                  </span>
                </button>
              ))}
            </div>
          </div>
        )}
      </div>
    );
  };

  const renderBlockFields = (block: LessonBlock) => {
    const disabled = readOnly;

    switch (block.type) {
      case 'heading':
        return (
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
            <input
              type="text"
              disabled={disabled}
              value={block.title || ''}
              onChange={(e) => updateSingleBlock(block.id, { title: e.target.value })}
              placeholder="Stage or section heading"
              className="hq-input sm:col-span-2 font-semibold"
            />
            <input
              type="text"
              disabled={disabled}
              value={block.stageLabel || ''}
              onChange={(e) => updateSingleBlock(block.id, { stageLabel: e.target.value })}
              placeholder="Stage tag (e.g. Lead-in, DEC)"
              className="hq-input text-xs"
            />
          </div>
        );

      case 'text':
        return (
          <div className="space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <input
                type="text"
                disabled={disabled}
                value={block.title || ''}
                onChange={(e) => updateSingleBlock(block.id, { title: e.target.value })}
                placeholder="Optional heading"
                className="hq-input text-xs max-w-xs"
              />
              {!disabled && (
                <div className="flex flex-wrap items-center gap-1">
                  <button
                    type="button"
                    onClick={() => updateSingleBlock(block.id, { text: `${block.text || ''}\n**Bold key point**` })}
                    className="px-2 py-1 text-[11px] font-semibold rounded-md border border-[#EFE5E3] dark:border-[#2E272B] hover:bg-[#FAF5F4] cursor-pointer"
                  >
                    + Bold
                  </button>
                  <button
                    type="button"
                    onClick={() => updateSingleBlock(block.id, { text: `${block.text || ''} [crimson:Brand crimson]` })}
                    className="px-2 py-1 text-[11px] font-semibold rounded-md border border-[#EFE5E3] dark:border-[#2E272B] text-[#8A1F31] hover:bg-[#F9ECEE] cursor-pointer"
                  >
                    + Crimson
                  </button>
                  <button
                    type="button"
                    onClick={() => updateSingleBlock(block.id, { text: `${block.text || ''} [gold:Highlight]` })}
                    className="px-2 py-1 text-[11px] font-semibold rounded-md border border-[#EFE5E3] dark:border-[#2E272B] text-[#8F5B14] hover:bg-[#FFF6E0] cursor-pointer"
                  >
                    + Gold
                  </button>
                  <button
                    type="button"
                    onClick={() => updateSingleBlock(block.id, { text: `${block.text || ''}\n- Bullet item 1\n- Bullet item 2` })}
                    className="px-2 py-1 text-[11px] rounded-md border border-[#EFE5E3] dark:border-[#2E272B] hover:bg-[#FAF5F4] cursor-pointer"
                  >
                    + List
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      updateSingleBlock(block.id, {
                        text: `${block.text || ''}\n| Phrase | Use |\n| --- | --- |\n| By the time... | Earlier past action |`,
                      })
                    }
                    className="px-2 py-1 text-[11px] rounded-md border border-[#EFE5E3] dark:border-[#2E272B] hover:bg-[#FAF5F4] cursor-pointer"
                  >
                    + Table
                  </button>
                </div>
              )}
            </div>
            <textarea
              rows={4}
              disabled={disabled}
              value={block.text || ''}
              onChange={(e) => updateSingleBlock(block.id, { text: e.target.value })}
              placeholder="Write instructions, examples, bullet lists (- item), or tables (| Col 1 | Col 2 |)…"
              className="hq-input text-sm leading-relaxed"
            />
          </div>
        );

      case 'goals':
        return (
          <div className="space-y-2">
            <input
              type="text"
              disabled={disabled}
              value={block.title || 'By the end of this lesson, you can…'}
              onChange={(e) => updateSingleBlock(block.id, { title: e.target.value })}
              className="hq-input text-sm font-medium"
            />
            <div className="space-y-1.5">
              {(block.goals || []).map((g, gIdx) => (
                <div key={gIdx} className="flex items-center gap-2">
                  <CheckCircle2 className="w-4 h-4 text-[#2E8B57] shrink-0" />
                  <input
                    type="text"
                    disabled={disabled}
                    value={g}
                    onChange={(e) => {
                      const next = [...(block.goals || [])];
                      next[gIdx] = e.target.value;
                      updateSingleBlock(block.id, { goals: next });
                    }}
                    className="hq-input text-xs py-1.5"
                    placeholder="Goal statement…"
                  />
                  {!disabled && (
                    <button
                      type="button"
                      onClick={() =>
                        updateSingleBlock(block.id, {
                          goals: (block.goals || []).filter((_, i) => i !== gIdx),
                        })
                      }
                      className="p-1.5 text-[#9A8F93] hover:text-[#C4342D] cursor-pointer"
                      aria-label="Remove goal"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              ))}
              {!disabled && (
                <button
                  type="button"
                  onClick={() => updateSingleBlock(block.id, { goals: [...(block.goals || []), ''] })}
                  className="text-xs font-medium text-[#8A1F31] hover:underline inline-flex items-center gap-1 cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" /> Add learning goal
                </button>
              )}
            </div>
          </div>
        );

      case 'image':
      case 'video':
      case 'slides':
      case 'file':
        return (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <input
              type="text"
              disabled={disabled}
              value={block.title || ''}
              onChange={(e) => updateSingleBlock(block.id, { title: e.target.value })}
              placeholder="Title"
              className="hq-input text-xs"
            />
            <input
              type="url"
              disabled={disabled}
              value={block.url || ''}
              onChange={(e) => updateSingleBlock(block.id, { url: e.target.value })}
              placeholder={
                block.type === 'video'
                  ? 'YouTube or Google Drive video URL'
                  : block.type === 'slides'
                    ? 'Google Slides URL'
                    : block.type === 'image'
                      ? 'Image URL'
                      : 'PDF or file download link'
              }
              className="hq-input text-xs"
            />
            <input
              type="text"
              disabled={disabled}
              value={block.caption || ''}
              onChange={(e) => updateSingleBlock(block.id, { caption: e.target.value })}
              placeholder="Short instruction or caption for students"
              className="hq-input text-xs sm:col-span-2"
            />
          </div>
        );

      case 'audio':
        return (
          <div className="space-y-2.5">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
              <input
                type="text"
                disabled={disabled}
                value={block.title || ''}
                onChange={(e) => updateSingleBlock(block.id, { title: e.target.value })}
                placeholder="Audio title"
                className="hq-input text-xs"
              />
              <input
                type="url"
                disabled={disabled}
                value={block.url || ''}
                onChange={(e) => updateSingleBlock(block.id, { url: e.target.value })}
                placeholder="MP3 / audio link"
                className="hq-input text-xs"
              />
              <select
                disabled={disabled}
                value={block.maxPlays ?? 2}
                onChange={(e) => updateSingleBlock(block.id, { maxPlays: Number(e.target.value) })}
                className="hq-input text-xs"
              >
                <option value={0}>Unlimited plays</option>
                <option value={1}>Max 1 play</option>
                <option value={2}>Max 2 plays</option>
                <option value={3}>Max 3 plays</option>
              </select>
            </div>
            <textarea
              rows={2}
              disabled={disabled}
              value={block.transcript || ''}
              onChange={(e) => updateSingleBlock(block.id, { transcript: e.target.value })}
              placeholder="Optional audio transcript (teacher reference)"
              className="hq-input text-xs"
            />
          </div>
        );

      case 'practice_website':
        return (
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
            <input
              type="text"
              disabled={disabled}
              value={block.title || ''}
              onChange={(e) => updateSingleBlock(block.id, { title: e.target.value })}
              placeholder="Practice website title"
              className="hq-input text-xs"
            />
            <input
              type="text"
              disabled={disabled}
              value={block.url || ''}
              onChange={(e) => updateSingleBlock(block.id, { url: e.target.value })}
              placeholder="/practice-demo.html?unit=1 or https://..."
              className="hq-input text-xs sm:col-span-2"
            />
            <div className="sm:col-span-3 text-[11px] text-[#2E8B57] flex items-center gap-1.5">
              <Radio className="w-3.5 h-3.5 shrink-0" />
              Opens inside Heinfinity English and automatically records completion &amp; best score via the postMessage bridge.
            </div>
          </div>
        );

      case 'vocabulary':
        return (
          <div className="space-y-2.5">
            <input
              type="text"
              disabled={disabled}
              value={block.title || ''}
              onChange={(e) => updateSingleBlock(block.id, { title: e.target.value })}
              placeholder="Vocabulary set title"
              className="hq-input text-xs font-medium"
            />
            <div className="space-y-2">
              {(block.vocabItems || []).map((v, vIdx) => (
                <div
                  key={v.id || vIdx}
                  className="p-2.5 rounded-xl bg-[#FCF8F7] dark:bg-[#151214] border border-[#EFE5E3] dark:border-[#2E272B] grid grid-cols-1 sm:grid-cols-12 gap-2"
                >
                  <input
                    type="text"
                    disabled={disabled}
                    value={v.word}
                    onChange={(e) => {
                      const next = [...(block.vocabItems || [])];
                      next[vIdx] = { ...v, word: e.target.value };
                      updateSingleBlock(block.id, { vocabItems: next });
                    }}
                    placeholder="Word"
                    className="hq-input text-xs sm:col-span-3 font-semibold"
                  />
                  <input
                    type="text"
                    disabled={disabled}
                    value={v.partOfSpeech}
                    onChange={(e) => {
                      const next = [...(block.vocabItems || [])];
                      next[vIdx] = { ...v, partOfSpeech: e.target.value };
                      updateSingleBlock(block.id, { vocabItems: next });
                    }}
                    placeholder="n. / v. / adj."
                    className="hq-input text-xs sm:col-span-2"
                  />
                  <input
                    type="text"
                    disabled={disabled}
                    value={v.meaning}
                    onChange={(e) => {
                      const next = [...(block.vocabItems || [])];
                      next[vIdx] = { ...v, meaning: e.target.value };
                      updateSingleBlock(block.id, { vocabItems: next });
                    }}
                    placeholder="Clear meaning"
                    className="hq-input text-xs sm:col-span-6"
                  />
                  {!disabled && (
                    <button
                      type="button"
                      onClick={() =>
                        updateSingleBlock(block.id, {
                          vocabItems: (block.vocabItems || []).filter((_, i) => i !== vIdx),
                        })
                      }
                      className="sm:col-span-1 flex items-center justify-center text-[#9A8F93] hover:text-[#C4342D] cursor-pointer"
                      aria-label="Delete word"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  )}
                  <input
                    type="text"
                    disabled={disabled}
                    value={v.example}
                    onChange={(e) => {
                      const next = [...(block.vocabItems || [])];
                      next[vIdx] = { ...v, example: e.target.value };
                      updateSingleBlock(block.id, { vocabItems: next });
                    }}
                    placeholder="Example sentence in context"
                    className="hq-input text-xs sm:col-span-8"
                  />
                  <input
                    type="url"
                    disabled={disabled}
                    value={v.audioUrl || ''}
                    onChange={(e) => {
                      const next = [...(block.vocabItems || [])];
                      next[vIdx] = { ...v, audioUrl: e.target.value };
                      updateSingleBlock(block.id, { vocabItems: next });
                    }}
                    placeholder="Optional audio link"
                    className="hq-input text-xs sm:col-span-4"
                  />
                </div>
              ))}
              {!disabled && (
                <button
                  type="button"
                  onClick={() =>
                    updateSingleBlock(block.id, {
                      vocabItems: [
                        ...(block.vocabItems || []),
                        { id: makeBlockId('voc'), word: '', partOfSpeech: 'noun', meaning: '', example: '', audioUrl: '' },
                      ],
                    })
                  }
                  className="text-xs font-medium text-[#8A1F31] hover:underline inline-flex items-center gap-1 cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" /> Add vocabulary word (students can flip as flashcards)
                </button>
              )}
            </div>
          </div>
        );

      case 'grammar':
        return (
          <div className="space-y-2.5">
            <input
              type="text"
              disabled={disabled}
              value={block.title || ''}
              onChange={(e) => updateSingleBlock(block.id, { title: e.target.value })}
              placeholder="Grammar point title (e.g. Past Perfect)"
              className="hq-input text-xs font-semibold"
            />
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <div>
                <label className="block text-[11px] font-medium text-[#6E6468] mb-1">Form</label>
                <input
                  type="text"
                  disabled={disabled}
                  value={block.grammarForm || ''}
                  onChange={(e) => updateSingleBlock(block.id, { grammarForm: e.target.value })}
                  placeholder="Subject + had + past participle"
                  className="hq-input text-xs font-mono"
                />
              </div>
              <div>
                <label className="block text-[11px] font-medium text-[#6E6468] mb-1">Meaning / Use</label>
                <input
                  type="text"
                  disabled={disabled}
                  value={block.grammarMeaning || ''}
                  onChange={(e) => updateSingleBlock(block.id, { grammarMeaning: e.target.value })}
                  placeholder="When do we use this structure?"
                  className="hq-input text-xs"
                />
              </div>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <div>
                <label className="block text-[11px] font-medium text-[#6E6468] mb-1">Examples (one per line)</label>
                <textarea
                  rows={3}
                  disabled={disabled}
                  value={(block.grammarExamples || []).join('\n')}
                  onChange={(e) =>
                    updateSingleBlock(block.id, {
                      grammarExamples: e.target.value.split('\n'),
                    })
                  }
                  className="hq-input text-xs"
                />
              </div>
              <div>
                <label className="block text-[11px] font-medium text-[#6E6468] mb-1">Common mistakes (one per line)</label>
                <textarea
                  rows={3}
                  disabled={disabled}
                  value={(block.grammarMistakes || []).join('\n')}
                  onChange={(e) =>
                    updateSingleBlock(block.id, {
                      grammarMistakes: e.target.value.split('\n'),
                    })
                  }
                  className="hq-input text-xs"
                />
              </div>
            </div>
          </div>
        );

      case 'pronunciation':
        return (
          <div className="space-y-2">
            <input
              type="text"
              disabled={disabled}
              value={block.title || ''}
              onChange={(e) => updateSingleBlock(block.id, { title: e.target.value })}
              placeholder="Pronunciation focus title"
              className="hq-input text-xs font-semibold"
            />
            {(block.pronunciationItems || []).map((p, pIdx) => (
              <div key={p.id || pIdx} className="grid grid-cols-1 sm:grid-cols-12 gap-2 items-center">
                <input
                  type="text"
                  disabled={disabled}
                  value={p.word}
                  onChange={(e) => {
                    const next = [...(block.pronunciationItems || [])];
                    next[pIdx] = { ...p, word: e.target.value };
                    updateSingleBlock(block.id, { pronunciationItems: next });
                  }}
                  placeholder="Word or phrase"
                  className="hq-input text-xs sm:col-span-3 font-semibold"
                />
                <input
                  type="text"
                  disabled={disabled}
                  value={p.stressPattern}
                  onChange={(e) => {
                    const next = [...(block.pronunciationItems || [])];
                    next[pIdx] = { ...p, stressPattern: e.target.value };
                    updateSingleBlock(block.id, { pronunciationItems: next });
                  }}
                  placeholder="Stress pattern (e.g. pho-TOG-ra-pher)"
                  className="hq-input text-xs sm:col-span-3"
                />
                <input
                  type="text"
                  disabled={disabled}
                  value={p.ipa || ''}
                  onChange={(e) => {
                    const next = [...(block.pronunciationItems || [])];
                    next[pIdx] = { ...p, ipa: e.target.value };
                    updateSingleBlock(block.id, { pronunciationItems: next });
                  }}
                  placeholder="IPA (optional)"
                  className="hq-input text-xs sm:col-span-2 font-mono"
                />
                <input
                  type="url"
                  disabled={disabled}
                  value={p.audioUrl || ''}
                  onChange={(e) => {
                    const next = [...(block.pronunciationItems || [])];
                    next[pIdx] = { ...p, audioUrl: e.target.value };
                    updateSingleBlock(block.id, { pronunciationItems: next });
                  }}
                  placeholder="Audio URL"
                  className="hq-input text-xs sm:col-span-3"
                />
                {!disabled && (
                  <button
                    type="button"
                    onClick={() =>
                      updateSingleBlock(block.id, {
                        pronunciationItems: (block.pronunciationItems || []).filter((_, i) => i !== pIdx),
                      })
                    }
                    className="sm:col-span-1 text-[#9A8F93] hover:text-[#C4342D] flex justify-center cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            ))}
            {!disabled && (
              <button
                type="button"
                onClick={() =>
                  updateSingleBlock(block.id, {
                    pronunciationItems: [
                      ...(block.pronunciationItems || []),
                      { id: makeBlockId('pro'), word: '', stressPattern: '', ipa: '', audioUrl: '' },
                    ],
                  })
                }
                className="text-xs font-medium text-[#8A1F31] hover:underline inline-flex items-center gap-1 cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" /> Add word &amp; stress pattern
              </button>
            )}
          </div>
        );

      case 'quiz':
        return (
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 items-center">
            <input
              type="text"
              disabled={disabled}
              value={block.title || ''}
              onChange={(e) => updateSingleBlock(block.id, { title: e.target.value })}
              placeholder="Quiz block label"
              className="hq-input text-xs"
            />
            <select
              disabled={disabled}
              value={block.quizId || ''}
              onChange={(e) => updateSingleBlock(block.id, { quizId: e.target.value })}
              className="hq-input text-xs sm:col-span-2"
            >
              <option value="">Pick a quiz from Quiz Builder…</option>
              {quizzes.map((q) => (
                <option key={q.id} value={q.id}>
                  [{q.levelId} U{q.unitNumber}] {q.title} ({q.questions.length} Qs · {q.mode || 'practice'})
                </option>
              ))}
            </select>
            {block.quizId && onSelectQuizToOpen && (
              <button
                type="button"
                onClick={() => onSelectQuizToOpen(block.quizId!)}
                className="text-xs font-medium text-[#8A1F31] hover:underline inline-flex items-center gap-1 cursor-pointer"
              >
                <ExternalLink className="w-3.5 h-3.5" /> Open linked quiz
              </button>
            )}
          </div>
        );

      case 'assignment':
        return (
          <div className="space-y-2.5">
            <div className="grid grid-cols-1 sm:grid-cols-4 gap-2.5">
              <input
                type="text"
                disabled={disabled}
                value={block.title || ''}
                onChange={(e) => updateSingleBlock(block.id, { title: e.target.value })}
                placeholder="Assignment title"
                className="hq-input text-xs sm:col-span-2 font-semibold"
              />
              <select
                disabled={disabled}
                value={block.assignmentMode || 'writing'}
                onChange={(e) =>
                  updateSingleBlock(block.id, {
                    assignmentMode: e.target.value as 'writing' | 'speaking' | 'file_link',
                  })
                }
                className="hq-input text-xs"
              >
                <option value="writing">Writing submission</option>
                <option value="speaking">Speaking voice-note</option>
                <option value="file_link">File / link submission</option>
              </select>
              <input
                type="number"
                disabled={disabled}
                min={0}
                max={200}
                value={block.points ?? 20}
                onChange={(e) => updateSingleBlock(block.id, { points: Number(e.target.value) })}
                placeholder="Points"
                className="hq-input text-xs tabular-nums"
              />
            </div>
            <textarea
              rows={2}
              disabled={disabled}
              value={block.text || ''}
              onChange={(e) => updateSingleBlock(block.id, { text: e.target.value })}
              placeholder="Clear instructions for the student…"
              className="hq-input text-xs"
            />
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <input
                type="text"
                disabled={disabled}
                value={block.wordLimit || ''}
                onChange={(e) => updateSingleBlock(block.id, { wordLimit: e.target.value })}
                placeholder="Word limit or duration (e.g. 160-200 words)"
                className="hq-input text-xs"
              />
              <select
                disabled={disabled}
                value={block.rubricId || ''}
                onChange={(e) => updateSingleBlock(block.id, { rubricId: e.target.value })}
                className="hq-input text-xs"
              >
                <option value="">Attach rubric from Rubric Library…</option>
                {rubrics.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.title} ({r.skill} · /{r.maxScore})
                  </option>
                ))}
              </select>
            </div>
          </div>
        );

      case 'discussion':
        return (
          <div className="space-y-2">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
              <input
                type="text"
                disabled={disabled}
                value={block.title || ''}
                onChange={(e) => updateSingleBlock(block.id, { title: e.target.value })}
                placeholder="Discussion title"
                className="hq-input text-xs sm:col-span-2"
              />
              <label className="inline-flex items-center gap-2 text-xs text-[#5C5256] dark:text-[#C4B9BD] px-2">
                <input
                  type="checkbox"
                  disabled={disabled}
                  checked={Boolean(block.discussionGraded)}
                  onChange={(e) => updateSingleBlock(block.id, { discussionGraded: e.target.checked })}
                />
                Teacher can grade ({block.points ?? 5} pts)
              </label>
            </div>
            <textarea
              rows={2}
              disabled={disabled}
              value={block.discussionPrompt || ''}
              onChange={(e) => updateSingleBlock(block.id, { discussionPrompt: e.target.value })}
              placeholder="Prompt question for learners to reply to…"
              className="hq-input text-xs"
            />
          </div>
        );

      case 'live_class':
        return (
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
            <input
              type="text"
              disabled={disabled}
              value={block.title || ''}
              onChange={(e) => updateSingleBlock(block.id, { title: e.target.value })}
              placeholder="Live class session title"
              className="hq-input text-xs"
            />
            <input
              type="url"
              disabled={disabled}
              value={block.meetingUrl || ''}
              onChange={(e) => updateSingleBlock(block.id, { meetingUrl: e.target.value })}
              placeholder="Zoom / Google Meet URL"
              className="hq-input text-xs"
            />
            <input
              type="datetime-local"
              disabled={disabled}
              value={block.sessionDateTimeMmt || ''}
              onChange={(e) => updateSingleBlock(block.id, { sessionDateTimeMmt: e.target.value })}
              className="hq-input text-xs"
            />
          </div>
        );

      case 'divider':
        return <div className="h-px bg-[#DECFC9] dark:bg-[#3A3236] my-2" />;

      case 'teacher_note':
        return (
          <div className="space-y-1.5">
            <div className="text-[11px] font-medium text-[#8F5B14] dark:text-[#FFD23F] flex items-center gap-1.5">
              <Lock className="w-3.5 h-3.5" />
              Visible to teachers &amp; owner only — hidden from student view and previews.
            </div>
            <textarea
              rows={2}
              disabled={disabled}
              value={block.text || ''}
              onChange={(e) => updateSingleBlock(block.id, { text: e.target.value })}
              placeholder="Lesson timing notes, CCQs, answer hints, or DEC reminders…"
              className="hq-input text-xs bg-[#FFFDF7] dark:bg-[#241E18]"
            />
          </div>
        );
    }
  };

  return (
    <div className="space-y-1">
      {blocks.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-[#DECFC9] dark:border-[#3A3236] p-8 text-center space-y-3 bg-[#FCF8F7] dark:bg-[#181417]">
          <p className="text-sm font-medium text-[#1F1A1C] dark:text-[#F4EDEF]">
            No blocks in this lesson yet
          </p>
          <p className="text-xs text-[#6E6468] dark:text-[#A99EA2]">
            Add your first block below, press <kbd className="px-1.5 py-0.5 rounded border border-[#EFE5E3] bg-white font-mono text-[11px]">/</kbd> to pick by name, or start from a CELTA template.
          </p>
          {renderInserter(0)}
        </div>
      ) : (
        <>
          {renderInserter(0)}
          {blocks.map((block, index) => {
            const meta = LESSON_BLOCK_CATALOG.find((c) => c.type === block.type);
            const isSelected = selectedBlockId === block.id;
            const isTeacherOnly = block.type === 'teacher_note';
            return (
              <React.Fragment key={block.id}>
                <div
                  draggable={!readOnly}
                  onDragStart={() => setDragIndex(index)}
                  onDragOver={(e) => {
                    if (!readOnly) e.preventDefault();
                  }}
                  onDrop={() => {
                    if (dragIndex !== null && dragIndex !== index) {
                      moveBlock(dragIndex, index);
                    }
                    setDragIndex(null);
                  }}
                  onClick={() => setSelectedBlockId(block.id)}
                  className={`rounded-2xl border p-3.5 transition-colors ${
                    isTeacherOnly
                      ? 'bg-[#FFFDF5] dark:bg-[#241E18] border-[#EED9A7] dark:border-[#4F4024]'
                      : 'bg-white dark:bg-[#1F1A1D] border-[#EFE5E3] dark:border-[#2E272B]'
                  } ${isSelected ? 'ring-2 ring-[#8A1F31]/25 border-[#8A1F31]/50' : ''}`}
                >
                  {/* Block Toolbar */}
                  <div className="flex items-center justify-between gap-2 pb-2.5 mb-2.5 border-b border-[#F4ECEA] dark:border-[#2A2327]">
                    <div className="flex items-center gap-2 min-w-0">
                      {!readOnly && (
                        <span
                          className="text-[#9A8F93] cursor-grab active:cursor-grabbing"
                          title="Drag to reorder"
                        >
                          <GripVertical className="w-4 h-4" />
                        </span>
                      )}
                      <span className="text-[#8A1F31] dark:text-[#FF8FA3]">
                        {getBlockIcon(block.type)}
                      </span>
                      <span className="text-xs font-semibold text-[#1F1A1C] dark:text-[#F4EDEF] truncate">
                        {meta?.label || block.type}
                      </span>
                      {block.stageLabel && (
                        <span className="text-[11px] text-[#6E6468] dark:text-[#A99EA2]">
                          · {block.stageLabel}
                        </span>
                      )}
                    </div>
                    {!readOnly && (
                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            moveBlock(index, index - 1);
                          }}
                          disabled={index === 0}
                          title="Move up"
                          className="p-1 rounded-md text-[#6E6468] hover:bg-[#FAF5F4] disabled:opacity-35 cursor-pointer"
                        >
                          <ArrowUp className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            moveBlock(index, index + 1);
                          }}
                          disabled={index === blocks.length - 1}
                          title="Move down"
                          className="p-1 rounded-md text-[#6E6468] hover:bg-[#FAF5F4] disabled:opacity-35 cursor-pointer"
                        >
                          <ArrowDown className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            duplicateBlock(index);
                          }}
                          title="Duplicate block (Ctrl+D)"
                          className="p-1 rounded-md text-[#6E6468] hover:bg-[#FAF5F4] cursor-pointer"
                        >
                          <Copy className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            deleteBlock(index);
                          }}
                          title="Delete block"
                          className="p-1 rounded-md text-[#6E6468] hover:text-[#C4342D] hover:bg-[#FCEBEA] cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    )}
                  </div>

                  {renderBlockFields(block)}
                </div>
                {renderInserter(index + 1)}
              </React.Fragment>
            );
          })}
        </>
      )}
    </div>
  );
};

// ==========================================
// Student-Facing Lesson Renderer (Preview as Student & Student Class Portal)
// Strictly hides all teacher_note blocks!
// ==========================================

interface LessonBlockStudentViewProps {
  lesson: ContentLessonDoc;
  quizzes: Quiz[];
  studentName: string;
  classNameLabel?: string;
  allowedDomains?: string[];
  deviceFrame?: 'desktop' | 'phone';
  isPreview?: boolean;
  onLaunchQuiz?: (quiz: Quiz) => void;
  onPracticeProgress?: (payload: PracticeUnitMessage) => Promise<UnitProgress | null>;
  onAddDiscussionReply?: (blockId: string, body: string) => Promise<void>;
}

export const LessonBlockStudentView: React.FC<LessonBlockStudentViewProps> = ({
  lesson,
  quizzes,
  studentName,
  classNameLabel = 'Heinfinity Class',
  allowedDomains = [],
  deviceFrame = 'desktop',
  isPreview = false,
  onLaunchQuiz,
  onPracticeProgress,
  onAddDiscussionReply,
}) => {
  const [flippedCards, setFlippedCards] = useState<Record<string, boolean>>({});
  const [audioPlays, setAudioPlays] = useState<Record<string, number>>({});
  const [discussionDrafts, setDiscussionDrafts] = useState<Record<string, string>>({});
  const [localReplies, setLocalReplies] = useState<Record<string, { authorName: string; body: string; createdAt: string }[]>>({});
  const [practiceSavedBanner, setPracticeSavedBanner] = useState<string | null>(null);
  const iframeRefs = useRef<Record<string, HTMLIFrameElement | null>>({});

  // Wire existing postMessage bridge for any Practice Website blocks inside the lesson
  useEffect(() => {
    const hasPractice = (lesson.blocks || []).some((b) => b.type === 'practice_website');
    if (!hasPractice) return;

    const normalizedAllowed = new Set([
      window.location.origin,
      ...allowedDomains.map((d) => {
        try {
          return new URL(d).origin;
        } catch {
          return d.trim();
        }
      }),
    ]);

    const onMessage = async (event: MessageEvent) => {
      const data = event.data as PracticeUnitMessage | null;
      if (!data || typeof data !== 'object' || data.source !== 'heinfinity-unit') return;
      if (!normalizedAllowed.has(event.origin)) return;

      if (data.type === 'ready') {
        Object.values(iframeRefs.current).forEach((frame) => {
          frame?.contentWindow?.postMessage(
            {
              source: 'heinfinity-classroom',
              type: 'student',
              name: studentName,
              className: classNameLabel,
            },
            event.origin
          );
        });
        return;
      }

      if (typeof data.unit === 'number' && !isPreview && onPracticeProgress) {
        const saved = await onPracticeProgress(data);
        if (saved) {
          setPracticeSavedBanner(
            `Progress saved: ${saved.completionPct}% done · Score ${saved.scorePct}% (Best ${saved.bestScorePct}%)`
          );
        }
      }
    };

    window.addEventListener('message', onMessage);
    return () => window.removeEventListener('message', onMessage);
  }, [lesson.blocks, allowedDomains, studentName, classNameLabel, isPreview, onPracticeProgress]);

  // SECURITY: Never render teacher_note blocks to students or in student preview
  const studentBlocks = (lesson.blocks || []).filter((b) => b.type !== 'teacher_note');

  const containerClass =
    deviceFrame === 'phone'
      ? 'max-w-[390px] mx-auto rounded-[28px] border-2 border-[#DECFC9] dark:border-[#3A3236] bg-[#FCF8F7] dark:bg-[#151214] p-4 shadow-lg'
      : 'w-full space-y-5';

  return (
    <div className={containerClass}>
      <div className="space-y-1 pb-4 border-b border-[#EFE5E3] dark:border-[#2E272B]">
        <div className="text-xs text-[#6E6468] dark:text-[#A99EA2]">
          {lesson.levelId} · Unit {lesson.unitNumber} · {lesson.skill}
          {lesson.dueAt ? ` · Due ${lesson.dueAt.replace('T', ' ')} MMT` : ''}
        </div>
        <h2 className="text-xl sm:text-2xl font-semibold text-[#1F1A1C] dark:text-[#F4EDEF]">
          {lesson.title}
        </h2>
        {lesson.summary && (
          <p className="text-sm text-[#6E6468] dark:text-[#A99EA2]">{lesson.summary}</p>
        )}
      </div>

      {practiceSavedBanner && (
        <div className="mt-3 px-3.5 py-2.5 rounded-xl bg-[#EEF7F1] border border-[#2E8B57]/30 text-xs font-medium text-[#1E633D] flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          {practiceSavedBanner}
        </div>
      )}

      <div className="space-y-5 mt-4">
        {studentBlocks.map((block) => {
          switch (block.type) {
            case 'heading':
              return (
                <div key={block.id} className="pt-2">
                  {block.stageLabel && (
                    <div className="text-[11px] font-medium text-[#8A1F31] dark:text-[#FF8FA3] mb-0.5">
                      {block.stageLabel}
                    </div>
                  )}
                  <h3 className="text-lg font-semibold text-[#1F1A1C] dark:text-[#F4EDEF]">
                    {block.title}
                  </h3>
                </div>
              );

            case 'text':
              return (
                <div key={block.id} className="space-y-1.5">
                  {block.title && (
                    <h4 className="text-sm font-semibold text-[#1F1A1C] dark:text-[#F4EDEF]">
                      {block.title}
                    </h4>
                  )}
                  <SafeRichText text={block.text || ''} />
                </div>
              );

            case 'goals':
              return (
                <div
                  key={block.id}
                  className="rounded-2xl bg-[#FFF2EC]/80 dark:bg-[#241B1E] border border-[#EFE5E3] dark:border-[#352A2E] p-4 space-y-2"
                >
                  <div className="text-sm font-semibold text-[#8A1F31] dark:text-[#FF8FA3] flex items-center gap-2">
                    <Target className="w-4 h-4" />
                    {block.title || 'By the end of this lesson, you can…'}
                  </div>
                  <ul className="space-y-1.5">
                    {(block.goals || []).filter(Boolean).map((g, idx) => (
                      <li key={idx} className="text-sm text-[#1F1A1C] dark:text-[#F4EDEF] flex items-start gap-2">
                        <CheckCircle2 className="w-4 h-4 text-[#2E8B57] shrink-0 mt-0.5" />
                        <span>{g}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              );

            case 'image':
              return (
                <figure key={block.id} className="space-y-2">
                  {block.url ? (
                    <img
                      src={block.url}
                      alt={block.title || 'Lesson visual'}
                      referrerPolicy="no-referrer"
                      className="w-full max-h-[380px] object-cover rounded-2xl border border-[#EFE5E3] dark:border-[#2E272B]"
                    />
                  ) : (
                    <div className="rounded-2xl border border-dashed border-[#DECFC9] p-6 text-center text-xs text-[#6E6468]">
                      Image link not added yet
                    </div>
                  )}
                  {(block.title || block.caption) && (
                    <figcaption className="text-xs text-[#6E6468] dark:text-[#A99EA2]">
                      {block.title ? `${block.title} — ` : ''}
                      {block.caption}
                    </figcaption>
                  )}
                </figure>
              );

            case 'video': {
              const { canEmbed, embedUrl } = getEmbedUrl('Video', block.url || '');
              return (
                <div key={block.id} className="rounded-2xl border border-[#EFE5E3] dark:border-[#2E272B] bg-white dark:bg-[#1F1A1D] overflow-hidden">
                  <div className="px-4 py-2.5 border-b border-[#EFE5E3] dark:border-[#2E272B] flex items-center justify-between gap-2">
                    <span className="text-sm font-semibold flex items-center gap-2">
                      <Video className="w-4 h-4 text-[#8A1F31]" />
                      {block.title || 'Lesson video'}
                    </span>
                    {block.url && (
                      <a
                        href={block.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="text-xs text-[#8A1F31] hover:underline inline-flex items-center gap-1"
                      >
                        Open link <ExternalLink className="w-3 h-3" />
                      </a>
                    )}
                  </div>
                  {canEmbed && embedUrl ? (
                    <iframe
                      src={embedUrl}
                      title={block.title || 'Lesson video'}
                      className="w-full aspect-video border-0 bg-black"
                      allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
                      allowFullScreen
                    />
                  ) : (
                    <div className="p-5 text-xs text-[#6E6468]">
                      {block.url ? 'Click "Open link" to watch this video.' : 'Add a YouTube or Google Drive video link in the editor.'}
                    </div>
                  )}
                  {block.caption && (
                    <p className="px-4 py-2.5 text-xs text-[#6E6468] dark:text-[#A99EA2]">{block.caption}</p>
                  )}
                </div>
              );
            }

            case 'audio': {
              const max = Number(block.maxPlays) || 0;
              const used = audioPlays[block.id] || 0;
              const limitReached = max > 0 && used >= max;
              return (
                <div key={block.id} className="rounded-2xl border border-[#EFE5E3] dark:border-[#2E272B] bg-white dark:bg-[#1F1A1D] p-4 space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-sm font-semibold flex items-center gap-2">
                      <Headphones className="w-4 h-4 text-[#8A1F31]" />
                      {block.title || 'Listening audio'}
                    </span>
                    <span className="text-xs text-[#6E6468] tabular-nums">
                      {max > 0 ? `Plays used: ${used}/${max}` : 'Unlimited plays'}
                    </span>
                  </div>
                  {block.url ? (
                    limitReached ? (
                      <div className="text-xs text-[#8F5B14] bg-[#FFF6E0] px-3 py-2 rounded-xl">
                        You have reached the maximum number of plays ({max}) for this audio clip.
                      </div>
                    ) : (
                      <audio
                        controls
                        src={block.url}
                        onEnded={() =>
                          setAudioPlays((prev) => ({ ...prev, [block.id]: (prev[block.id] || 0) + 1 }))
                        }
                        className="w-full"
                      />
                    )
                  ) : (
                    <p className="text-xs text-[#6E6468]">Add an audio URL to enable playback.</p>
                  )}
                </div>
              );
            }

            case 'slides': {
              const { canEmbed, embedUrl } = getEmbedUrl('Slides', block.url || '');
              return (
                <div key={block.id} className="rounded-2xl border border-[#EFE5E3] dark:border-[#2E272B] bg-white dark:bg-[#1F1A1D] overflow-hidden">
                  <div className="px-4 py-2.5 border-b border-[#EFE5E3] dark:border-[#2E272B] flex items-center justify-between">
                    <span className="text-sm font-semibold flex items-center gap-2">
                      <Presentation className="w-4 h-4 text-[#8A1F31]" />
                      {block.title || 'Google Slides'}
                    </span>
                    {block.url && (
                      <a href={block.url} target="_blank" rel="noopener noreferrer" className="text-xs text-[#8A1F31] hover:underline">
                        Open slides
                      </a>
                    )}
                  </div>
                  {canEmbed && embedUrl ? (
                    <iframe src={embedUrl} title={block.title || 'Slides'} className="w-full aspect-video border-0" allowFullScreen />
                  ) : (
                    <div className="p-4 text-xs text-[#6E6468]">{block.caption || 'Google Slides link ready.'}</div>
                  )}
                </div>
              );
            }

            case 'file':
              return (
                <div key={block.id} className="rounded-2xl border border-[#EFE5E3] dark:border-[#2E272B] bg-white dark:bg-[#1F1A1D] p-4 flex items-center justify-between gap-3">
                  <div>
                    <div className="text-sm font-semibold text-[#1F1A1C] dark:text-[#F4EDEF]">
                      {block.title || 'Worksheet PDF'}
                    </div>
                    {block.caption && <p className="text-xs text-[#6E6468] mt-0.5">{block.caption}</p>}
                  </div>
                  {block.url && (
                    <a
                      href={block.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="hq-btn-secondary text-xs shrink-0"
                    >
                      <ExternalLink className="w-3.5 h-3.5" /> Open file
                    </a>
                  )}
                </div>
              );

            case 'practice_website':
              return (
                <div key={block.id} className="rounded-2xl border border-[#EFE5E3] dark:border-[#2E272B] bg-white dark:bg-[#1F1A1D] overflow-hidden">
                  <div className="px-4 py-3 border-b border-[#EFE5E3] dark:border-[#2E272B] flex flex-wrap items-center justify-between gap-2 bg-[#FFF2EC]/55 dark:bg-[#1A1618]">
                    <div>
                      <div className="text-sm font-semibold flex items-center gap-2">
                        <Globe className="w-4 h-4 text-[#8A1F31]" />
                        {block.title || 'Interactive Practice Website'}
                      </div>
                      <div className="text-[11px] text-[#2E8B57] mt-0.5">
                        Auto-records your progress and best score directly to Heinfinity English
                      </div>
                    </div>
                    {block.url && (
                      <a href={block.url} target="_blank" rel="noopener noreferrer" className="text-xs text-[#8A1F31] hover:underline">
                        Open in new tab
                      </a>
                    )}
                  </div>
                  {block.url ? (
                    <iframe
                      ref={(el) => {
                        iframeRefs.current[block.id] = el;
                      }}
                      src={block.url}
                      title={block.title || 'Practice website'}
                      className="w-full h-[460px] border-0 bg-white"
                    />
                  ) : (
                    <div className="p-6 text-xs text-[#6E6468]">Add a practice website URL to load it here.</div>
                  )}
                </div>
              );

            case 'vocabulary':
              return (
                <div key={block.id} className="space-y-2.5">
                  <div className="flex items-center justify-between">
                    <h4 className="text-sm font-semibold text-[#1F1A1C] dark:text-[#F4EDEF] flex items-center gap-2">
                      <Layers className="w-4 h-4 text-[#8A1F31]" />
                      {block.title || 'Vocabulary Flashcards'}
                    </h4>
                    <span className="text-xs text-[#6E6468]">Tap any card to flip</span>
                  </div>
                  <div className={`grid gap-3 ${deviceFrame === 'phone' ? 'grid-cols-1' : 'grid-cols-1 sm:grid-cols-2'}`}>
                    {(block.vocabItems || []).map((v) => {
                      const flipped = Boolean(flippedCards[v.id]);
                      return (
                        <button
                          key={v.id}
                          type="button"
                          onClick={() =>
                            setFlippedCards((prev) => ({ ...prev, [v.id]: !prev[v.id] }))
                          }
                          className={`text-left rounded-2xl border p-4 transition-colors cursor-pointer min-h-[120px] flex flex-col justify-between ${
                            flipped
                              ? 'bg-[#FFF2EC]/80 dark:bg-[#2A1D21] border-[#8A1F31]/40'
                              : 'bg-white dark:bg-[#1F1A1D] border-[#EFE5E3] dark:border-[#2E272B] hover:border-[#8A1F31]/40'
                          }`}
                        >
                          {!flipped ? (
                            <>
                              <div>
                                <div className="text-base font-semibold text-[#1F1A1C] dark:text-[#F4EDEF]">
                                  {v.word || 'Word'}
                                </div>
                                <div className="text-xs italic text-[#8A1F31] dark:text-[#FF8FA3]">
                                  {v.partOfSpeech}
                                </div>
                              </div>
                              <div className="text-[11px] text-[#9A8F93] inline-flex items-center gap-1 mt-3">
                                <RotateCw className="w-3 h-3" /> Tap to see meaning &amp; example
                              </div>
                            </>
                          ) : (
                            <div className="space-y-1.5">
                              <div className="text-xs font-semibold text-[#8A1F31] dark:text-[#FF8FA3]">
                                {v.word} ({v.partOfSpeech})
                              </div>
                              <div className="text-sm text-[#1F1A1C] dark:text-[#F4EDEF]">{v.meaning}</div>
                              {v.example && (
                                <p className="text-xs italic text-[#6E6468] dark:text-[#B4A9AD]">
                                  “{v.example}”
                                </p>
                              )}
                            </div>
                          )}
                        </button>
                      );
                    })}
                  </div>
                </div>
              );

            case 'grammar':
              return (
                <div key={block.id} className="rounded-2xl border border-[#EFE5E3] dark:border-[#2E272B] bg-white dark:bg-[#1F1A1D] p-4 space-y-3">
                  <div className="text-sm font-semibold text-[#8A1F31] dark:text-[#FF8FA3] flex items-center gap-2">
                    <BookOpen className="w-4 h-4" />
                    {block.title || 'Grammar Box'}
                  </div>
                  {block.grammarForm && (
                    <div className="px-3 py-2 rounded-xl bg-[#FCF8F7] dark:bg-[#151214] font-mono text-xs text-[#1F1A1C] dark:text-[#F4EDEF]">
                      <span className="font-sans font-semibold text-[#6E6468] mr-2">Form:</span>
                      {block.grammarForm}
                    </div>
                  )}
                  {block.grammarMeaning && (
                    <p className="text-sm text-[#4E464A] dark:text-[#D5CBD0]">
                      <span className="font-semibold text-[#1F1A1C] dark:text-[#F4EDEF]">Meaning: </span>
                      {block.grammarMeaning}
                    </p>
                  )}
                  {(block.grammarExamples || []).filter(Boolean).length > 0 && (
                    <div className="space-y-1">
                      <div className="text-xs font-semibold text-[#1E633D] dark:text-[#7BE0A8]">Examples</div>
                      {(block.grammarExamples || []).filter(Boolean).map((ex, idx) => (
                        <p key={idx} className="text-sm text-[#1F1A1C] dark:text-[#F4EDEF]">
                          • {ex}
                        </p>
                      ))}
                    </div>
                  )}
                  {(block.grammarMistakes || []).filter(Boolean).length > 0 && (
                    <div className="space-y-1 pt-1 border-t border-[#F4ECEA] dark:border-[#2E272B]">
                      <div className="text-xs font-semibold text-[#C4342D]">Watch out — common mistakes</div>
                      {(block.grammarMistakes || []).filter(Boolean).map((m, idx) => (
                        <p key={idx} className="text-xs text-[#5C5256] dark:text-[#C4B9BD]">
                          {m}
                        </p>
                      ))}
                    </div>
                  )}
                </div>
              );

            case 'pronunciation':
              return (
                <div key={block.id} className="rounded-2xl border border-[#EFE5E3] dark:border-[#2E272B] bg-white dark:bg-[#1F1A1D] p-4 space-y-2.5">
                  <div className="text-sm font-semibold text-[#1F1A1C] dark:text-[#F4EDEF] flex items-center gap-2">
                    <Volume2 className="w-4 h-4 text-[#8A1F31]" />
                    {block.title || 'Pronunciation & Stress'}
                  </div>
                  <div className="divide-y divide-[#F4ECEA] dark:divide-[#2A2327]">
                    {(block.pronunciationItems || []).map((p) => (
                      <div key={p.id} className="py-2 flex flex-wrap items-center justify-between gap-2">
                        <div>
                          <span className="text-sm font-semibold text-[#1F1A1C] dark:text-[#F4EDEF]">{p.word}</span>
                          <span className="text-xs text-[#8A1F31] dark:text-[#FF8FA3] ml-2 font-medium">
                            {p.stressPattern}
                          </span>
                          {p.ipa && <span className="text-xs font-mono text-[#6E6468] ml-2">{p.ipa}</span>}
                        </div>
                        {p.audioUrl && (
                          <audio controls src={p.audioUrl} className="h-8 max-w-[200px]" />
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              );

            case 'quiz': {
              const linkedQuiz = quizzes.find((q) => q.id === block.quizId);
              return (
                <div key={block.id} className="rounded-2xl border border-[#EFE5E3] dark:border-[#2E272B] bg-white dark:bg-[#1F1A1D] p-4 flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <div className="text-sm font-semibold text-[#1F1A1C] dark:text-[#F4EDEF]">
                      {block.title || linkedQuiz?.title || 'Lesson Quiz'}
                    </div>
                    <div className="text-xs text-[#6E6468] mt-0.5">
                      {linkedQuiz
                        ? `${linkedQuiz.questions.length} questions · ${linkedQuiz.maxScore} points · ${linkedQuiz.mode === 'test' ? 'Test' : 'Practice'}`
                        : 'Select a quiz in the editor to connect it here.'}
                    </div>
                  </div>
                  {linkedQuiz && onLaunchQuiz && (
                    <button
                      type="button"
                      onClick={() => onLaunchQuiz(linkedQuiz)}
                      className="hq-btn-primary text-xs"
                    >
                      <Play className="w-3.5 h-3.5" /> Start quiz
                    </button>
                  )}
                </div>
              );
            }

            case 'assignment':
              return (
                <div key={block.id} className="rounded-2xl border border-[#EFE5E3] dark:border-[#2E272B] bg-white dark:bg-[#1F1A1D] p-4 space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <div className="text-sm font-semibold text-[#1F1A1C] dark:text-[#F4EDEF] flex items-center gap-2">
                      <PenTool className="w-4 h-4 text-[#8A1F31]" />
                      {block.title || 'Assignment'}
                    </div>
                    <span className="text-xs text-[#6E6468] tabular-nums">
                      {block.assignmentMode === 'speaking' ? 'Speaking' : block.assignmentMode === 'file_link' ? 'File / link' : 'Writing'}
                      {block.points ? ` · ${block.points} pts` : ''}
                    </span>
                  </div>
                  {block.text && <p className="text-sm text-[#4E464A] dark:text-[#D5CBD0]">{block.text}</p>}
                  {block.wordLimit && (
                    <div className="text-xs text-[#6E6468]">Target length: {block.wordLimit}</div>
                  )}
                </div>
              );

            case 'discussion': {
              const replies = [...(block.discussionReplies || []), ...(localReplies[block.id] || [])];
              return (
                <div key={block.id} className="rounded-2xl border border-[#EFE5E3] dark:border-[#2E272B] bg-white dark:bg-[#1F1A1D] p-4 space-y-3">
                  <div className="text-sm font-semibold text-[#1F1A1C] dark:text-[#F4EDEF] flex items-center gap-2">
                    <MessageSquare className="w-4 h-4 text-[#8A1F31]" />
                    {block.title || 'Discussion'}
                  </div>
                  <p className="text-sm text-[#4E464A] dark:text-[#D5CBD0]">{block.discussionPrompt}</p>
                  {replies.length > 0 && (
                    <div className="space-y-2 pt-2 border-t border-[#F4ECEA] dark:border-[#2E272B]">
                      {replies.map((r, idx) => (
                        <div key={idx} className="text-xs p-2.5 rounded-xl bg-[#FCF8F7] dark:bg-[#151214]">
                          <div className="font-semibold text-[#1F1A1C] dark:text-[#F4EDEF]">{r.authorName}</div>
                          <p className="text-[#4E464A] dark:text-[#D5CBD0] mt-0.5">{r.body}</p>
                        </div>
                      ))}
                    </div>
                  )}
                  <div className="flex gap-2">
                    <input
                      type="text"
                      value={discussionDrafts[block.id] || ''}
                      onChange={(e) =>
                        setDiscussionDrafts((prev) => ({ ...prev, [block.id]: e.target.value }))
                      }
                      placeholder="Write your reply…"
                      className="hq-input text-xs flex-1"
                    />
                    <button
                      type="button"
                      onClick={async () => {
                        const text = (discussionDrafts[block.id] || '').trim();
                        if (!text) return;
                        setDiscussionDrafts((prev) => ({ ...prev, [block.id]: '' }));
                        setLocalReplies((prev) => ({
                          ...prev,
                          [block.id]: [
                            ...(prev[block.id] || []),
                            { authorName: studentName, body: text, createdAt: new Date().toISOString() },
                          ],
                        }));
                        if (!isPreview && onAddDiscussionReply) {
                          await onAddDiscussionReply(block.id, text);
                        }
                      }}
                      className="hq-btn-primary text-xs px-3"
                    >
                      <Send className="w-3.5 h-3.5" /> Reply
                    </button>
                  </div>
                </div>
              );
            }

            case 'live_class':
              return (
                <div key={block.id} className="rounded-2xl border border-[#EFE5E3] dark:border-[#2E272B] bg-[#FFF2EC]/70 dark:bg-[#241B1E] p-4 flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <div className="text-sm font-semibold text-[#1F1A1C] dark:text-[#F4EDEF] flex items-center gap-2">
                      <Sparkles className="w-4 h-4 text-[#8A1F31]" />
                      {block.title || 'Live Class'}
                    </div>
                    <div className="text-xs text-[#6E6468] mt-0.5">
                      {block.sessionDateTimeMmt ? `${block.sessionDateTimeMmt.replace('T', ' ')} (Myanmar Time)` : 'Scheduled live class'}
                    </div>
                  </div>
                  {block.meetingUrl && (
                    <a
                      href={block.meetingUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="hq-btn-primary text-xs"
                    >
                      <Video className="w-3.5 h-3.5" /> Join live class
                    </a>
                  )}
                </div>
              );

            case 'divider':
              return <hr key={block.id} className="border-[#EFE5E3] dark:border-[#2E272B]" />;

            default:
              return null;
          }
        })}
      </div>
    </div>
  );
};
