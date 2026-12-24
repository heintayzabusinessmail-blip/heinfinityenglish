import React, { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  BookOpen,
  Calendar,
  CheckCircle2,
  Clock,
  Copy,
  Download,
  ExternalLink,
  Eye,
  EyeOff,
  FileText,
  Globe,
  GripVertical,
  Headphones,
  Image as ImageIcon,
  Layers,
  Lock,
  Maximize2,
  MessageSquare,
  Mic,
  Minus,
  PenTool,
  Play,
  Plus,
  Presentation,
  Radio,
  RefreshCw,
  RotateCw,
  Send,
  Sparkles,
  Square,
  Target,
  Trash2,
  Type,
  Upload,
  Users,
  Video,
  Volume2,
  X,
} from 'lucide-react';
import {
  BlockAssignTarget,
  BlockVisibilityWindow,
  ClassSession,
  ContentLessonDoc,
  ContentStatus,
  LessonBlock,
  LessonBlockType,
  PracticeUnitMessage,
  Quiz,
  ReusableRubric,
  Submission,
  UnitProgress,
  UserProfile,
} from '../types/hq';
import { STUDENT_SAVE_ERROR_MSG, logStudentSaveError } from '../utils/firestoreQuotaGuard';
import {
  createBlankLessonBlock,
  evaluateBlockVisibilityForStudent,
  formatFileSize,
  LESSON_BLOCK_CATALOG,
  makeBlockId,
  uploadLessonAssetFile,
} from '../utils/contentStudio';
import {
  checkGoogleFileSharing,
  getEmbedUrl,
  getGoogleDriveAudioDirectUrl,
  GoogleShareCheckResult,
  isGoogleDriveOrSlidesUrl,
} from '../utils/myanmar';
import { getCanonicalEmpowerUnitTitle } from '../utils/levelTemplateEngine';
import {
  isFirestoreAssetUrl,
  useResolvedAssetStates,
} from '../utils/firestoreAssetStorage';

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
    case 'pdf':
      return <FileText className={cls} />;
    case 'practice_website':
    case 'practice_embed':
      return <Globe className={cls} />;
    case 'vocabulary':
    case 'vocab_list':
      return <Layers className={cls} />;
    case 'grammar':
      return <BookOpen className={cls} />;
    case 'pronunciation':
      return <Volume2 className={cls} />;
    case 'quiz':
    case 'quiz_embed':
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

const VISIBILITY_WINDOW_LABELS: Record<BlockVisibilityWindow, string> = {
  always: 'Always visible',
  before_class: 'Before class ( & later)',
  during_class: 'During class ( & after)',
  after_class: 'After class only',
  hidden: 'Hidden from students',
};

interface LessonBlockEditorProps {
  lesson: ContentLessonDoc;
  quizzes: Quiz[];
  rubrics: ReusableRubric[];
  readOnly?: boolean;
  classId?: string;
  classStudents?: UserProfile[];
  session?: ClassSession | null;
  lessonStatus?: ContentStatus;
  onPublishLesson?: () => void;
  onChange: (updated: ContentLessonDoc) => void;
  onSelectQuizToOpen?: (quizId: string) => void;
}

export const LessonBlockEditor: React.FC<LessonBlockEditorProps> = ({
  lesson,
  quizzes,
  rubrics,
  readOnly = false,
  classId,
  classStudents,
  session,
  lessonStatus,
  onPublishLesson,
  onChange,
  onSelectQuizToOpen,
}) => {
  const [inserterAt, setInserterAt] = useState<number | null>(null);
  const [pickerQuery, setPickerQuery] = useState('');
  const [dragIndex, setDragIndex] = useState<number | null>(null);
  const [selectedBlockId, setSelectedBlockId] = useState<string | null>(null);
  const [uploadingBlockId, setUploadingBlockId] = useState<string | null>(null);
  const [uploadProgressMap, setUploadProgressMap] = useState<Record<string, number>>({});
  const [uploadErrorMap, setUploadErrorMap] = useState<Record<string, string>>({});
  const [googleShareMap, setGoogleShareMap] = useState<Record<string, GoogleShareCheckResult>>({});
  const [checkingShareMap, setCheckingShareMap] = useState<Record<string, boolean>>({});
  const [openDiagBlockId, setOpenDiagBlockId] = useState<string | null>(null);

  // Browser audio recorder state (B2: record audio in browser)
  const [recordingBlockId, setRecordingBlockId] = useState<string | null>(null);
  const [recordingSeconds, setRecordingSeconds] = useState<number>(0);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const recordedChunksRef = useRef<Blob[]>([]);
  const recordingTimerRef = useRef<number | null>(null);
  const checkedUrlsRef = useRef<Record<string, string>>({});

  const runGoogleShareCheck = async (blockId: string, rawUrl: string, forceRefresh = false) => {
    const trimmed = (rawUrl || '').trim();
    if (!trimmed || !isGoogleDriveOrSlidesUrl(trimmed)) {
      setGoogleShareMap((prev) => {
        if (!prev[blockId]) return prev;
        const copy = { ...prev };
        delete copy[blockId];
        return copy;
      });
      return;
    }
    setCheckingShareMap((prev) => ({ ...prev, [blockId]: true }));
    try {
      const res = await checkGoogleFileSharing(trimmed, forceRefresh);
      checkedUrlsRef.current[blockId] = trimmed;
      setGoogleShareMap((prev) => ({ ...prev, [blockId]: res }));
    } finally {
      setCheckingShareMap((prev) => ({ ...prev, [blockId]: false }));
    }
  };

  const blocks = lesson.blocks || [];

  // Auto-check Google Slides / Drive links whenever URL changes
  useEffect(() => {
    const timers: number[] = [];
    blocks.forEach((b) => {
      const url = (b.url || '').trim();
      if (url && isGoogleDriveOrSlidesUrl(url) && checkedUrlsRef.current[b.id] !== url) {
        const timerId = window.setTimeout(() => {
          void runGoogleShareCheck(b.id, url, false);
        }, 450);
        timers.push(timerId);
      }
    });
    return () => {
      timers.forEach((t) => window.clearTimeout(t));
    };
  }, [blocks]);

  const [editorRequestedAssets, setEditorRequestedAssets] = useState<Set<string>>(() => new Set());
  const editorAssetStates = useResolvedAssetStates(
    blocks.map((b) => b.url),
    0,
    { lazy: true, requestedUrls: editorRequestedAssets }
  );
  const requestEditorAsset = (url?: string) => {
    if (!url) return;
    setEditorRequestedAssets((prev) => {
      if (prev.has(url)) return prev;
      const next = new Set(prev);
      next.add(url);
      return next;
    });
  };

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

  const handleFileUploadForBlock = async (block: LessonBlock, file: File) => {
    if (readOnly) return;
    setUploadingBlockId(block.id);
    setUploadErrorMap((prev) => ({ ...prev, [block.id]: '' }));
    setUploadProgressMap((prev) => ({ ...prev, [block.id]: 5 }));
    try {
      const uploaded = await uploadLessonAssetFile({
        file,
        lessonId: lesson.lessonCode || lesson.id,
        classId,
        onProgress: (pct) => setUploadProgressMap((prev) => ({ ...prev, [block.id]: pct })),
      });
      updateSingleBlock(block.id, {
        url: uploaded.url,
        fileName: uploaded.fileName,
        fileSizeBytes: uploaded.fileSizeBytes,
        fileMimeType: uploaded.fileMimeType,
        storagePath: uploaded.storagePath,
        title: block.title || uploaded.fileName,
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'File upload failed';
      setUploadErrorMap((prev) => ({ ...prev, [block.id]: msg }));
    } finally {
      setUploadingBlockId(null);
    }
  };

  const startBrowserAudioRecording = async (block: LessonBlock) => {
    if (readOnly) return;
    setUploadErrorMap((prev) => ({ ...prev, [block.id]: '' }));
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const preferredMime =
        typeof MediaRecorder !== 'undefined' && typeof MediaRecorder.isTypeSupported === 'function'
          ? MediaRecorder.isTypeSupported('audio/webm;codecs=opus')
            ? 'audio/webm;codecs=opus'
            : MediaRecorder.isTypeSupported('audio/webm')
              ? 'audio/webm'
              : MediaRecorder.isTypeSupported('audio/mp4')
                ? 'audio/mp4'
                : ''
          : '';
      const recorder = preferredMime
        ? new MediaRecorder(stream, { mimeType: preferredMime, audioBitsPerSecond: 32000 })
        : new MediaRecorder(stream);
      recordedChunksRef.current = [];
      recorder.ondataavailable = (e) => {
        if (e.data && e.data.size > 0) {
          recordedChunksRef.current.push(e.data);
        }
      };
      recorder.onstop = async () => {
        stream.getTracks().forEach((t) => t.stop());
        if (recordingTimerRef.current) {
          window.clearInterval(recordingTimerRef.current);
          recordingTimerRef.current = null;
        }
        const blob = new Blob(recordedChunksRef.current, { type: recorder.mimeType || 'audio/webm' });
        const ext = (recorder.mimeType || '').includes('mp4') ? 'm4a' : 'webm';
        const recordedFile = new File(
          [blob],
          `voice_${lesson.lessonCode || lesson.id}_${Date.now()}.${ext}`,
          { type: blob.type || 'audio/webm' }
        );
        setRecordingBlockId(null);
        await handleFileUploadForBlock(block, recordedFile);
      };
      mediaRecorderRef.current = recorder;
      recorder.start();
      setRecordingBlockId(block.id);
      setRecordingSeconds(0);
      recordingTimerRef.current = window.setInterval(() => {
        setRecordingSeconds((s) => s + 1);
      }, 1000);
    } catch {
      setUploadErrorMap((prev) => ({
        ...prev,
        [block.id]: 'Microphone permission denied or unavailable in this browser.',
      }));
    }
  };

  const stopBrowserAudioRecording = () => {
    if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
      mediaRecorderRef.current.stop();
    }
  };

  useEffect(() => {
    return () => {
      if (recordingTimerRef.current) {
        window.clearInterval(recordingTimerRef.current);
      }
      if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
        mediaRecorderRef.current.stop();
      }
    };
  }, []);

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

  const renderFileAttachmentToolbar = (
    block: LessonBlock,
    acceptMime: string,
    buttonLabel: string,
    linkOnlyHint?: string
  ) => {
    const isUploading = uploadingBlockId === block.id;
    const progress = uploadProgressMap[block.id] || 0;
    const err = uploadErrorMap[block.id];

    return (
      <div className="space-y-1.5 pt-1">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            {!readOnly &&
              (linkOnlyHint ? (
                <span className="text-xs text-[#6E6468] dark:text-[#A99EA2]">{linkOnlyHint}</span>
              ) : (
                <label className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl border border-[#EFE5E3] dark:border-[#2E272B] bg-[#FCF8F7] dark:bg-[#151214] hover:border-[#8A1F31] text-xs font-medium text-[#1F1A1C] dark:text-[#F4EDEF] cursor-pointer transition-colors">
                  <Upload className="w-3.5 h-3.5 text-[#8A1F31]" />
                  <span>{block.fileName ? `Replace file (${buttonLabel})` : buttonLabel}</span>
                  <input
                    type="file"
                    accept={acceptMime}
                    className="hidden"
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      if (f) void handleFileUploadForBlock(block, f);
                      e.target.value = '';
                    }}
                  />
                </label>
              ))}

            {block.fileName && (
              <div className="inline-flex items-center gap-2 px-2.5 py-1 rounded-lg bg-[#EEF7F1] dark:bg-[#1E633D]/20 text-[#1E633D] dark:text-[#7BE0A8] text-xs">
                <FileText className="w-3.5 h-3.5 shrink-0" />
                <span className="truncate max-w-[180px] font-medium">{block.fileName}</span>
                {block.fileSizeBytes ? (
                  <span className="text-[11px] opacity-80">({formatFileSize(block.fileSizeBytes)})</span>
                ) : null}
                {!readOnly && (
                  <button
                    type="button"
                    onClick={() =>
                      updateSingleBlock(block.id, {
                        url: '',
                        fileName: undefined,
                        fileSizeBytes: undefined,
                        fileMimeType: undefined,
                        storagePath: undefined,
                      })
                    }
                    className="text-[#C4342D] hover:underline ml-1 cursor-pointer"
                    title="Remove uploaded file"
                  >
                    Remove
                  </button>
                )}
              </div>
            )}
          </div>

          {block.url && (
            isFirestoreAssetUrl(block.url) ? (
              (() => {
                const st = editorAssetStates[block.url];
                if (st?.status === 'ready' && st.url) {
                  return (
                    <a
                      href={st.url}
                      download={block.fileName || true}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-xs text-[#8A1F31] hover:underline inline-flex items-center gap-1"
                    >
                      Preview / download <ExternalLink className="w-3 h-3" />
                    </a>
                  );
                }
                if (st?.status === 'loading') {
                  return <span className="text-xs text-[#6E6468]">Loading file…</span>;
                }
                return (
                  <button
                    type="button"
                    onClick={() => requestEditorAsset(block.url)}
                    className="text-xs text-[#8A1F31] hover:underline inline-flex items-center gap-1 cursor-pointer"
                  >
                    <Download className="w-3 h-3" />
                    {st?.status === 'error' ? 'Retry preview' : 'Load preview / download'}
                  </button>
                );
              })()
            ) : (
              <a
                href={block.url}
                target="_blank"
                rel="noopener noreferrer"
                className="text-xs text-[#8A1F31] hover:underline inline-flex items-center gap-1"
              >
                Preview / download <ExternalLink className="w-3 h-3" />
              </a>
            )
          )}
        </div>

        {isUploading && (
          <div className="w-full bg-[#F4ECEA] dark:bg-[#2A2327] h-2 rounded-full overflow-hidden">
            <div
              className="bg-[#8A1F31] h-full transition-all duration-200"
              style={{ width: `${Math.max(8, progress)}%` }}
            />
          </div>
        )}

        {err && <p className="text-xs text-[#C4342D]">{err}</p>}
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
              placeholder="Stage tag (e.g. Warm-up, Lead-in, DEC)"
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
                placeholder="Optional heading (e.g. Warm-up, Instructions, Links)"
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
                    placeholder="Can-do statement…"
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
                  <Plus className="w-3.5 h-3.5" /> Add learning goal (can-do statement)
                </button>
              )}
            </div>
          </div>
        );

      case 'image':
      case 'video':
      case 'slides':
      case 'file':
      case 'pdf': {
        const shareStatus = googleShareMap[block.id];
        const isCheckingShare = Boolean(checkingShareMap[block.id]);
        const isGoogleUrl = Boolean(block.url && isGoogleDriveOrSlidesUrl(block.url));
        return (
          <div className="space-y-2">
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
                onChange={(e) => {
                  const nextUrl = e.target.value;
                  if (block.fileName && !isFirestoreAssetUrl(nextUrl)) {
                    updateSingleBlock(block.id, {
                      url: nextUrl,
                      fileName: undefined,
                      fileSizeBytes: undefined,
                      fileMimeType: undefined,
                      storagePath: undefined,
                    });
                  } else {
                    updateSingleBlock(block.id, { url: nextUrl });
                  }
                }}
                placeholder={
                  block.type === 'video'
                    ? 'YouTube or Google Drive video URL'
                    : block.type === 'slides'
                      ? 'Google Slides, Canva, PowerPoint Online URL (or upload PDF/PPTX below)'
                      : block.type === 'image'
                        ? 'Image URL (or upload image below)'
                        : 'PDF, DOCX or worksheet link (or upload file below)'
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

            {isGoogleUrl && (
              <div className="space-y-1.5">
                {shareStatus?.status === 'private' ? (
                  <div className="rounded-xl border border-[#C4342D]/40 bg-[#FCEBEA] dark:bg-[#3A191B] px-3 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs text-[#9B1C1C] dark:text-[#FCA5A5]">
                    <div className="flex items-start gap-2 min-w-0">
                      <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-[#C4342D]" />
                      <span className="font-medium leading-snug">
                        This file is private — set sharing to &apos;Anyone with the link can view&apos; so students can open it
                      </span>
                    </div>
                    <button
                      type="button"
                      disabled={isCheckingShare}
                      onClick={(e) => {
                        e.stopPropagation();
                        void runGoogleShareCheck(block.id, block.url || '', true);
                      }}
                      className="px-2.5 py-1 rounded-lg bg-white dark:bg-[#1F1A1D] border border-[#C4342D]/30 text-[#9B1C1C] dark:text-[#FCA5A5] font-semibold inline-flex items-center gap-1 hover:bg-[#FFF5F5] cursor-pointer disabled:opacity-50"
                    >
                      <RefreshCw className={`w-3 h-3 ${isCheckingShare ? 'animate-spin' : ''}`} />
                      {isCheckingShare ? 'Checking…' : 'Check again'}
                    </button>
                  </div>
                ) : shareStatus?.status === 'not_found' ? (
                  <div className="rounded-xl border border-[#D49B27]/40 bg-[#FFF6E0] dark:bg-[#2F2414] px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-xs text-[#8F5B14] dark:text-[#FFD23F]">
                    <span className="flex items-center gap-1.5 font-medium">
                      <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                      Google file link not found (404). Please verify the URL.
                    </span>
                    <button
                      type="button"
                      disabled={isCheckingShare}
                      onClick={(e) => {
                        e.stopPropagation();
                        void runGoogleShareCheck(block.id, block.url || '', true);
                      }}
                      className="px-2 py-1 rounded-lg bg-white/80 dark:bg-[#1F1A1D] border border-[#D49B27]/40 text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer"
                    >
                      <RefreshCw className={`w-3 h-3 ${isCheckingShare ? 'animate-spin' : ''}`} />
                      Check again
                    </button>
                  </div>
                ) : shareStatus?.status === 'public' ? (
                  <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#1E633D] dark:text-[#7BE0A8] bg-[#EEF7F1] dark:bg-[#1E633D]/15 px-2.5 py-1.5 rounded-lg">
                    <span className="inline-flex items-center gap-1.5 font-medium">
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      Google sharing verified — students can open this link inside the app
                    </span>
                    <button
                      type="button"
                      disabled={isCheckingShare}
                      onClick={(e) => {
                        e.stopPropagation();
                        void runGoogleShareCheck(block.id, block.url || '', true);
                      }}
                      className="underline font-medium inline-flex items-center gap-1 cursor-pointer"
                    >
                      <RefreshCw className={`w-3 h-3 ${isCheckingShare ? 'animate-spin' : ''}`} />
                      Check again
                    </button>
                  </div>
                ) : (
                  <div className="flex items-center justify-between gap-2 text-[11px] text-[#6E6468]">
                    <span>{isCheckingShare ? 'Checking Google sharing permissions…' : 'Google link detected'}</span>
                    <button
                      type="button"
                      disabled={isCheckingShare}
                      onClick={(e) => {
                        e.stopPropagation();
                        void runGoogleShareCheck(block.id, block.url || '', true);
                      }}
                      className="text-[#8A1F31] hover:underline font-medium inline-flex items-center gap-1 cursor-pointer"
                    >
                      <RefreshCw className={`w-3 h-3 ${isCheckingShare ? 'animate-spin' : ''}`} />
                      Check sharing
                    </button>
                  </div>
                )}
              </div>
            )}

            {block.type === 'slides' &&
              renderFileAttachmentToolbar(
                block,
                '',
                '',
                'Paste a Google Drive or Google Slides link above (new slide files are linked, not stored in the database).'
              )}

            {(block.type === 'file' || block.type === 'pdf') &&
              renderFileAttachmentToolbar(
                block,
                '',
                '',
                'Paste a Google Drive link above for PDFs or worksheets (existing uploaded files keep working).'
              )}

            {block.type === 'image' &&
              renderFileAttachmentToolbar(
                block,
                'image/*',
                'Upload Image (PNG, JPG, WEBP · max 1.5 MB)'
              )}
          </div>
        );
      }

      case 'audio': {
        const isRecordingThis = recordingBlockId === block.id;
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
                placeholder="MP3 / M4A link (or upload / record below)"
                className="hq-input text-xs"
              />
              <select
                disabled={disabled}
                value={block.maxPlays ?? 0}
                onChange={(e) => updateSingleBlock(block.id, { maxPlays: Number(e.target.value) })}
                className="hq-input text-xs"
              >
                <option value={0}>Unlimited plays</option>
                <option value={1}>Max 1 play</option>
                <option value={2}>Max 2 plays</option>
                <option value={3}>Max 3 plays</option>
              </select>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {renderFileAttachmentToolbar(
                block,
                'audio/*,.mp3,.m4a,.wav,.ogg,.webm',
                'Upload MP3 / M4A (max 2 MB)'
              )}

              {!disabled && (
                <div className="pt-1">
                  {!isRecordingThis ? (
                    <button
                      type="button"
                      onClick={() => void startBrowserAudioRecording(block)}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl border border-[#8A1F31]/30 bg-[#FFF2EC] hover:bg-[#F9ECEE] text-xs font-semibold text-[#8A1F31] cursor-pointer transition-colors"
                    >
                      <Mic className="w-3.5 h-3.5" />
                      <span>Record in browser</span>
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={stopBrowserAudioRecording}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[#C4342D] text-white text-xs font-semibold animate-pulse cursor-pointer"
                    >
                      <Square className="w-3.5 h-3.5" />
                      <span>Stop &amp; save recording ({recordingSeconds}s)</span>
                    </button>
                  )}
                </div>
              )}
            </div>

            {block.url && isGoogleDriveOrSlidesUrl(block.url) && googleShareMap[block.id]?.status === 'private' && (
              <div className="rounded-xl border border-[#C4342D]/40 bg-[#FCEBEA] dark:bg-[#3A191B] px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-xs text-[#9B1C1C] dark:text-[#FCA5A5]">
                <span className="flex items-center gap-1.5 font-medium">
                  <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                  This file is private — set sharing to &apos;Anyone with the link can view&apos; so students can open it
                </span>
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    void runGoogleShareCheck(block.id, block.url || '', true);
                  }}
                  className="px-2 py-1 rounded-lg bg-white border border-[#C4342D]/30 font-semibold inline-flex items-center gap-1 cursor-pointer"
                >
                  <RefreshCw className={`w-3 h-3 ${checkingShareMap[block.id] ? 'animate-spin' : ''}`} />
                  Check again
                </button>
              </div>
            )}

            {block.url && (
              <audio controls src={getGoogleDriveAudioDirectUrl(block.url).streamUrl} className="w-full h-9 mt-1" />
            )}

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
      }

      case 'practice_website':
      case 'practice_embed':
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
      case 'vocab_list':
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
      case 'quiz_embed': {
        const expectedPracCode = lesson.lessonCode ? `${lesson.lessonCode}-PRAC` : '';
        const matchingPracQuiz = expectedPracCode
          ? quizzes.find(
              (q) =>
                q.id.toUpperCase() === expectedPracCode.toUpperCase() ||
                (q.lessonCode && `${q.lessonCode}-PRAC`.toUpperCase() === expectedPracCode.toUpperCase())
            )
          : undefined;
        return (
          <div className="space-y-2">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 items-center">
              <input
                type="text"
                disabled={disabled}
                value={block.title || ''}
                onChange={(e) => updateSingleBlock(block.id, { title: e.target.value })}
                placeholder="Practice set / Quiz block label"
                className="hq-input text-xs"
              />
              <select
                disabled={disabled}
                value={block.quizId || ''}
                onChange={(e) => updateSingleBlock(block.id, { quizId: e.target.value })}
                className="hq-input text-xs sm:col-span-2"
              >
                <option value="">Pick a practice set or quiz…</option>
                {quizzes.map((q) => (
                  <option key={q.id} value={q.id}>
                    [{q.levelId} U{q.unitNumber}] {q.title} ({q.questions.length} Qs · {q.mode || 'practice'})
                  </option>
                ))}
              </select>
            </div>
            <div className="flex flex-wrap items-center gap-3">
              {!disabled && matchingPracQuiz && block.quizId !== matchingPracQuiz.id && (
                <button
                  type="button"
                  onClick={() =>
                    updateSingleBlock(block.id, {
                      quizId: matchingPracQuiz.id,
                      title: block.title || matchingPracQuiz.title,
                    })
                  }
                  className="text-xs font-semibold text-[#2E8B57] hover:underline inline-flex items-center gap-1 cursor-pointer"
                >
                  <Sparkles className="w-3.5 h-3.5" /> Auto-link {matchingPracQuiz.id}
                </button>
              )}
              {block.quizId && onSelectQuizToOpen && (
                <button
                  type="button"
                  onClick={() => onSelectQuizToOpen(block.quizId!)}
                  className="text-xs font-medium text-[#8A1F31] hover:underline inline-flex items-center gap-1 cursor-pointer"
                >
                  <ExternalLink className="w-3.5 h-3.5" /> Open linked practice set / quiz
                </button>
              )}
            </div>
          </div>
        );
      }

      case 'assignment':
        return (
          <div className="space-y-2.5">
            <div className="grid grid-cols-1 sm:grid-cols-4 gap-2.5">
              <input
                type="text"
                disabled={disabled}
                value={block.title || ''}
                onChange={(e) => updateSingleBlock(block.id, { title: e.target.value })}
                placeholder="Homework / Writing task title"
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
                <option value="writing">Writing task (→ Marking Queue)</option>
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
              placeholder="Clear homework instructions for the student…"
              className="hq-input text-xs"
            />
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
              <input
                type="text"
                disabled={disabled}
                value={block.wordLimit || ''}
                onChange={(e) => updateSingleBlock(block.id, { wordLimit: e.target.value })}
                placeholder="Word limit or duration (e.g. 160-200 words)"
                className="hq-input text-xs"
              />
              <div>
                <input
                  type="date"
                  disabled={disabled}
                  value={(block.dueDateIso || '').slice(0, 10)}
                  onChange={(e) => updateSingleBlock(block.id, { dueDateIso: e.target.value })}
                  className="hq-input text-xs"
                  title="Homework due date"
                />
              </div>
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
              Visible to teachers &amp; owner only — stored in staff-only teacher notes and never sent to students.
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
            const visWindow: BlockVisibilityWindow = block.visibilityWindow || 'always';
            const assignTarget: BlockAssignTarget = block.assignTo || 'all_students';
            const effectiveStatus = lessonStatus || lesson.status || 'published';
            const shareInfo = googleShareMap[block.id];
            const totalClassStudents = (classStudents || []).length;
            const blockDiagReasons: string[] = [];
            let visibleStudentCount = 0;

            if (isTeacherOnly) {
              blockDiagReasons.push('Teacher note — staff only (never shown to students)');
            } else {
              if (effectiveStatus === 'draft' || effectiveStatus === 'waiting_approval' || effectiveStatus === 'archived') {
                blockDiagReasons.push(`Lesson status is "${effectiveStatus}" — publish it so students can see it.`);
              }
              if (visWindow === 'hidden') {
                blockDiagReasons.push('Block visibility is set to "Hidden from students".');
              }
              if (assignTarget === 'chosen_students' && (!block.assignedStudentIds || block.assignedStudentIds.length === 0)) {
                blockDiagReasons.push('Assigned to "Chosen students only", but 0 students are selected.');
              }
              if (shareInfo?.status === 'private') {
                blockDiagReasons.push("Google file is private — set sharing to 'Anyone with the link can view'.");
              }

              if (totalClassStudents > 0) {
                (classStudents || []).forEach((stu) => {
                  const res = evaluateBlockVisibilityForStudent({
                    block,
                    session: session || null,
                    studentUid: stu.uid,
                    studentTimeZone: stu.timeZone || 'Asia/Yangon',
                  });
                  if (res.visibleNow && effectiveStatus === 'published' && shareInfo?.status !== 'private') {
                    visibleStudentCount += 1;
                  } else if (res.assignedToStudent && !res.visibleNow && res.lockedMessage && !blockDiagReasons.includes(res.lockedMessage)) {
                    blockDiagReasons.push(res.lockedMessage);
                  }
                });
              } else {
                const sampleRes = evaluateBlockVisibilityForStudent({
                  block,
                  session: session || null,
                  studentUid: '',
                });
                if (sampleRes.assignedToStudent && !sampleRes.visibleNow && sampleRes.lockedMessage) {
                  blockDiagReasons.push(sampleRes.lockedMessage);
                }
              }
            }

            const visibleLabel = isTeacherOnly
              ? 'Staff only'
              : totalClassStudents > 0
                ? visibleStudentCount === totalClassStudents
                  ? `Visible to: all ${totalClassStudents} ${totalClassStudents === 1 ? 'student' : 'students'}`
                  : `Visible to: ${visibleStudentCount}/${totalClassStudents} ${totalClassStudents === 1 ? 'student' : 'students'}`
                : blockDiagReasons.length === 0
                  ? 'Visible to class'
                  : 'Visible to: 0 students';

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
                      : visWindow === 'hidden'
                        ? 'bg-[#FAF5F4]/70 dark:bg-[#181417] border-dashed border-[#D5C5C0] dark:border-[#3A3236]'
                        : 'bg-white dark:bg-[#1F1A1D] border-[#EFE5E3] dark:border-[#2E272B]'
                  } ${isSelected ? 'ring-2 ring-[#8A1F31]/25 border-[#8A1F31]/50' : ''}`}
                >
                  {/* Block Toolbar */}
                  <div className="flex flex-wrap items-center justify-between gap-2 pb-2.5 mb-2.5 border-b border-[#F4ECEA] dark:border-[#2A2327]">
                    <div className="flex flex-wrap items-center gap-2 min-w-0">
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
                      {/* Eye badge + Check student view toggle */}
                      {!isTeacherOnly && (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            setOpenDiagBlockId(openDiagBlockId === block.id ? null : block.id);
                          }}
                          className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-medium border cursor-pointer transition-colors ${
                            blockDiagReasons.length === 0 && (totalClassStudents === 0 || visibleStudentCount > 0)
                              ? 'bg-[#EEF7F1] text-[#1E633D] border-[#2E8B57]/30 hover:bg-[#E1F2E7]'
                              : 'bg-[#FFF6E0] text-[#8F5B14] border-[#D49B27]/40 hover:bg-[#FDECC4]'
                          }`}
                          title="Check student view — see why students can or cannot see this block"
                        >
                          {blockDiagReasons.length === 0 && (totalClassStudents === 0 || visibleStudentCount > 0) ? (
                            <Eye className="w-3 h-3" />
                          ) : (
                            <EyeOff className="w-3 h-3" />
                          )}
                          <span>{visibleLabel}</span>
                        </button>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                      {/* B2: Per-block visibility window selector */}
                      {!isTeacherOnly && (
                        <div className="inline-flex items-center gap-1">
                          {visWindow === 'hidden' ? (
                            <EyeOff className="w-3.5 h-3.5 text-[#C4342D]" />
                          ) : (
                            <Eye className="w-3.5 h-3.5 text-[#6E6468]" />
                          )}
                          <select
                            disabled={readOnly}
                            value={visWindow}
                            onChange={(e) =>
                              updateSingleBlock(block.id, {
                                visibilityWindow: e.target.value as BlockVisibilityWindow,
                              })
                            }
                            onClick={(e) => e.stopPropagation()}
                            className="text-[11px] rounded-lg border border-[#EFE5E3] dark:border-[#2E272B] bg-[#FCF8F7] dark:bg-[#151214] px-2 py-1 text-[#4E464A] dark:text-[#D5CBD0]"
                            title="When students can see this block relative to session time"
                          >
                            <option value="always">{VISIBILITY_WINDOW_LABELS.always}</option>
                            <option value="before_class">{VISIBILITY_WINDOW_LABELS.before_class}</option>
                            <option value="during_class">{VISIBILITY_WINDOW_LABELS.during_class}</option>
                            <option value="after_class">{VISIBILITY_WINDOW_LABELS.after_class}</option>
                            <option value="hidden">{VISIBILITY_WINDOW_LABELS.hidden}</option>
                          </select>
                        </div>
                      )}

                      {/* B4: Per-student assignment selector (when editing a class lesson) */}
                      {!isTeacherOnly && classStudents && classStudents.length > 0 && (
                        <div className="inline-flex items-center gap-1">
                          <Users className="w-3.5 h-3.5 text-[#8A1F31]" />
                          <select
                            disabled={readOnly}
                            value={assignTarget}
                            onChange={(e) =>
                              updateSingleBlock(block.id, {
                                assignTo: e.target.value as BlockAssignTarget,
                                assignedStudentIds:
                                  e.target.value === 'chosen_students'
                                    ? block.assignedStudentIds || []
                                    : undefined,
                              })
                            }
                            onClick={(e) => e.stopPropagation()}
                            className="text-[11px] rounded-lg border border-[#EFE5E3] dark:border-[#2E272B] bg-[#FCF8F7] dark:bg-[#151214] px-2 py-1 text-[#4E464A] dark:text-[#D5CBD0]"
                            title="Assign to all students in class or chosen students only"
                          >
                            <option value="all_students">All students in this class</option>
                            <option value="chosen_students">Chosen students only</option>
                          </select>
                        </div>
                      )}

                      {!readOnly && (
                        <div className="flex items-center gap-0.5">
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
                  </div>

                  {/* B4: Student checkboxes when assignTo === 'chosen_students' */}
                  {!isTeacherOnly &&
                    classStudents &&
                    classStudents.length > 0 &&
                    assignTarget === 'chosen_students' && (
                      <div className="mb-3 p-2.5 rounded-xl bg-[#FFF2EC]/60 dark:bg-[#241B1E] border border-[#8A1F31]/20 space-y-1.5">
                        <div className="text-[11px] font-semibold text-[#8A1F31] dark:text-[#FF8FA3]">
                          Choose which students in this class can see this block (other students will never see it):
                        </div>
                        <div className="flex flex-wrap gap-2">
                          {classStudents.map((stu) => {
                            const checked = (block.assignedStudentIds || []).includes(stu.uid);
                            return (
                              <label
                                key={stu.uid}
                                className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border text-xs cursor-pointer transition-colors ${
                                  checked
                                    ? 'bg-[#8A1F31] text-white border-[#8A1F31]'
                                    : 'bg-white dark:bg-[#1F1A1D] text-[#1F1A1C] dark:text-[#F4EDEF] border-[#EFE5E3] dark:border-[#2E272B]'
                                }`}
                              >
                                <input
                                  type="checkbox"
                                  disabled={readOnly}
                                  checked={checked}
                                  onChange={(e) => {
                                    const cur = new Set(block.assignedStudentIds || []);
                                    if (e.target.checked) cur.add(stu.uid);
                                    else cur.delete(stu.uid);
                                    updateSingleBlock(block.id, {
                                      assignedStudentIds: Array.from(cur),
                                    });
                                  }}
                                  className="sr-only"
                                />
                                <span>{stu.displayName || stu.email}</span>
                              </label>
                            );
                          })}
                        </div>
                      </div>
                    )}

                  {/* Check student view diagnostic panel */}
                  {openDiagBlockId === block.id && !isTeacherOnly && (
                    <div
                      onClick={(e) => e.stopPropagation()}
                      className="mb-3 p-3 rounded-xl bg-[#FCF8F7] dark:bg-[#151214] border border-[#EFE5E3] dark:border-[#2E272B] space-y-2 text-xs"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-semibold text-[#1F1A1C] dark:text-[#F4EDEF] flex items-center gap-1.5">
                          <Eye className="w-3.5 h-3.5 text-[#8A1F31]" />
                          Check student view — {visibleLabel}
                        </span>
                        <button
                          type="button"
                          onClick={() => setOpenDiagBlockId(null)}
                          className="text-[11px] text-[#6E6468] hover:text-[#1F1A1C] cursor-pointer"
                        >
                          Close
                        </button>
                      </div>
                      {blockDiagReasons.length === 0 ? (
                        <p className="text-[#1E633D] dark:text-[#7BE0A8]">
                          Students in this class can see this material right now.
                        </p>
                      ) : (
                        <ul className="space-y-1 text-[#8F5B14] dark:text-[#FFD23F] list-disc pl-4">
                          {blockDiagReasons.map((reason, rIdx) => (
                            <li key={rIdx}>{reason}</li>
                          ))}
                        </ul>
                      )}
                      {!readOnly && blockDiagReasons.length > 0 && (
                        <div className="flex flex-wrap items-center gap-2 pt-1">
                          {visWindow !== 'always' && (
                            <button
                              type="button"
                              onClick={() => updateSingleBlock(block.id, { visibilityWindow: 'always' })}
                              className="px-2.5 py-1 rounded-lg bg-[#8A1F31] text-white font-semibold text-[11px] cursor-pointer hover:bg-[#701827]"
                            >
                              Make visible now (Always visible)
                            </button>
                          )}
                          {assignTarget === 'chosen_students' && (
                            <button
                              type="button"
                              onClick={() =>
                                updateSingleBlock(block.id, {
                                  assignTo: 'all_students',
                                  assignedStudentIds: undefined,
                                })
                              }
                              className="px-2.5 py-1 rounded-lg border border-[#8A1F31]/40 text-[#8A1F31] bg-white font-semibold text-[11px] cursor-pointer hover:bg-[#FFF2EC]"
                            >
                              Assign to all students
                            </button>
                          )}
                          {effectiveStatus !== 'published' && onPublishLesson && (
                            <button
                              type="button"
                              onClick={onPublishLesson}
                              className="px-2.5 py-1 rounded-lg bg-[#2E8B57] text-white font-semibold text-[11px] cursor-pointer"
                            >
                              Publish lesson now
                            </button>
                          )}
                          {shareInfo?.status === 'private' && block.url && (
                            <button
                              type="button"
                              onClick={() => void runGoogleShareCheck(block.id, block.url || '', true)}
                              className="px-2.5 py-1 rounded-lg border border-[#C4342D]/40 text-[#9B1C1C] bg-white font-semibold text-[11px] cursor-pointer"
                            >
                              Check Google sharing again
                            </button>
                          )}
                        </div>
                      )}
                    </div>
                  )}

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
// Strictly hides all teacher_note blocks and enforces visibilityWindow & per-student assignment!
// ==========================================

interface LessonBlockStudentViewProps {
  lesson: ContentLessonDoc;
  quizzes: Quiz[];
  studentName: string;
  studentUid?: string;
  studentTimeZone?: string;
  schoolTimeZone?: string;
  session?: ClassSession;
  sessionStage?: 'before_class' | 'during_class' | 'after_class';
  sessionStartTimeUtc?: string;
  sessionDateIso?: string;
  sessionStartTimeMmt?: string;
  classNameLabel?: string;
  allowedDomains?: string[];
  deviceFrame?: 'desktop' | 'phone';
  isPreview?: boolean;
  hideHeader?: boolean;
  existingSubmissions?: Submission[];
  onLaunchQuiz?: (quiz: Quiz) => void;
  onPracticeProgress?: (payload: PracticeUnitMessage) => Promise<UnitProgress | null>;
  onAddDiscussionReply?: (blockId: string, body: string) => Promise<void>;
  onSubmitHomework?: (
    block: LessonBlock,
    submission: { content: string; attachmentUrl?: string; draftSubmissionId?: string }
  ) => Promise<void>;
}

export const LessonBlockStudentView: React.FC<LessonBlockStudentViewProps> = ({
  lesson,
  quizzes,
  studentName,
  studentUid,
  studentTimeZone = 'Asia/Yangon',
  session,
  sessionStage = 'during_class',
  sessionStartTimeUtc,
  sessionDateIso,
  sessionStartTimeMmt,
  classNameLabel = 'Heinfinity Class',
  allowedDomains = [],
  deviceFrame = 'desktop',
  isPreview = false,
  hideHeader = false,
  existingSubmissions = [],
  onLaunchQuiz,
  onPracticeProgress,
  onAddDiscussionReply,
  onSubmitHomework,
}) => {
  const [flippedCards, setFlippedCards] = useState<Record<string, boolean>>({});
  const [audioPlays, setAudioPlays] = useState<Record<string, number>>({});
  const [discussionDrafts, setDiscussionDrafts] = useState<Record<string, string>>({});
  const [localReplies, setLocalReplies] = useState<Record<string, { authorName: string; body: string; createdAt: string }[]>>({});
  const [practiceSavedBanner, setPracticeSavedBanner] = useState<string | null>(null);
  const [homeworkTextMap, setHomeworkTextMap] = useState<Record<string, string>>({});
  const [homeworkLinkMap, setHomeworkLinkMap] = useState<Record<string, string>>({});
  const [submittingHomeworkId, setSubmittingHomeworkId] = useState<string | null>(null);
  const submittingHomeworkRef = useRef<string | null>(null);
  const draftHomeworkSubIdMapRef = useRef<Record<string, string>>({});
  const [submittedHomeworkBannerMap, setSubmittedHomeworkBannerMap] = useState<Record<string, string>>({});
  const [homeworkErrorMap, setHomeworkErrorMap] = useState<Record<string, string>>({});
  const [fullscreenEmbed, setFullscreenEmbed] = useState<{
    title: string;
    url: string;
    downloadUrl?: string;
    fileName?: string;
  } | null>(null);
  const [studentGoogleShareMap, setStudentGoogleShareMap] = useState<Record<string, GoogleShareCheckResult>>({});
  const iframeRefs = useRef<Record<string, HTMLIFrameElement | null>>({});
  const [assetRetryNonce, setAssetRetryNonce] = useState(0);
  const [requestedAssetUrls, setRequestedAssetUrls] = useState<Set<string>>(() => new Set());
  const requestStudentAsset = (rawUrl?: string) => {
    const trimmed = (rawUrl || '').trim();
    if (!trimmed) return;
    setRequestedAssetUrls((prev) => {
      if (prev.has(trimmed)) return prev;
      const next = new Set(prev);
      next.add(trimmed);
      return next;
    });
  };
  const studentAssetStates = useResolvedAssetStates(
    (lesson.blocks || []).map((b) => b.url),
    assetRetryNonce,
    { lazy: true, requestedUrls: requestedAssetUrls }
  );

  const getBlockAssetInfo = (rawUrl?: string) => {
    const trimmed = (rawUrl || '').trim();
    if (!trimmed) {
      return { isFsAsset: false, state: null, url: '' };
    }
    if (isFirestoreAssetUrl(trimmed)) {
      const st = studentAssetStates[trimmed] || { status: 'idle' as const, url: '' };
      return {
        isFsAsset: true,
        state: st,
        url: st.status === 'ready' ? st.url : '',
      };
    }
    const normalized =
      /^(?:docs\.google\.com|drive\.google\.com|www\.youtube\.com|youtu\.be|canva\.com|www\.canva\.com)\//i.test(
        trimmed
      )
        ? `https://${trimmed}`
        : trimmed;
    return { isFsAsset: false, state: null, url: normalized };
  };

  // Check Google Slides / Drive sharing status on student view so private files show a friendly message
  useEffect(() => {
    let cancelled = false;
    const googleBlocks = (lesson.blocks || []).filter(
      (b) => b.url && isGoogleDriveOrSlidesUrl(b.url) && b.type !== 'teacher_note'
    );
    if (googleBlocks.length === 0) return;
    googleBlocks.forEach((b) => {
      void checkGoogleFileSharing(b.url || '', false).then((res) => {
        if (!cancelled) {
          setStudentGoogleShareMap((prev) => ({ ...prev, [b.id]: res }));
        }
      });
    });
    return () => {
      cancelled = true;
    };
  }, [lesson.blocks]);

  // Wire existing postMessage bridge for any Practice Website blocks inside the lesson
  useEffect(() => {
    const hasPractice = (lesson.blocks || []).some(
      (b) => b.type === 'practice_website' || b.type === 'practice_embed'
    );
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

  // Evaluate visibility & student assignment for each block
  const effectiveSessionForEval: ClassSession | null =
    session ||
    (sessionDateIso
      ? ({
          id: 'preview_sess',
          classId: '',
          className: classNameLabel,
          levelId: lesson.levelId,
          teacherIds: [],
          studentIds: [],
          date: sessionDateIso,
          startTimeMmt: sessionStartTimeMmt || '19:00',
          endTimeMmt: '20:30',
          startAtUtc: sessionStartTimeUtc,
          durationHours: 1.5,
          topic: lesson.title,
          status: 'Scheduled',
        } as ClassSession)
      : null);

  const evaluatedBlocks = (lesson.blocks || []).map((block) => ({
    block,
    evalResult: evaluateBlockVisibilityForStudent({
      block,
      session: effectiveSessionForEval,
      studentUid: studentUid || '',
      studentTimeZone,
      simulatedStage: sessionStage,
    }),
  }));

  const containerClass =
    deviceFrame === 'phone'
      ? 'max-w-[390px] mx-auto rounded-[28px] border-2 border-[#DECFC9] dark:border-[#3A3236] bg-[#FCF8F7] dark:bg-[#151214] p-4 shadow-lg'
      : 'w-full space-y-5';

  const canonicalUnitDisplay =
    lesson.unitTitle ||
    getCanonicalEmpowerUnitTitle(lesson.levelId, lesson.unitNumber || 1, lesson.lessonCode);
  const realSkillTag =
    lesson.skill && lesson.skill.trim().toLowerCase() !== 'mixed' ? lesson.skill.trim() : '';

  return (
    <div className={containerClass}>
      {!hideHeader && (
        <div className="space-y-1 pb-4 border-b border-[#EFE5E3] dark:border-[#2E272B]">
          <div className="text-xs text-[#6E6468] dark:text-[#A99EA2]">
            {lesson.lessonCode ? `${lesson.lessonCode} · ` : ''}
            {lesson.levelId} · {canonicalUnitDisplay}
            {realSkillTag ? ` · ${realSkillTag}` : ''}
            {lesson.dueAt ? ` · Due ${lesson.dueAt.replace('T', ' ')} MMT` : ''}
          </div>
          <h2 className="text-xl sm:text-2xl font-semibold text-[#1F1A1C] dark:text-[#F4EDEF]">
            {lesson.title}
          </h2>
          {lesson.summary && (
            <p className="text-sm text-[#6E6468] dark:text-[#A99EA2]">{lesson.summary}</p>
          )}
        </div>
      )}

      {practiceSavedBanner && (
        <div className="mt-3 px-3.5 py-2.5 rounded-xl bg-[#EEF7F1] border border-[#2E8B57]/30 text-xs font-medium text-[#1E633D] flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          {practiceSavedBanner}
        </div>
      )}

      <div className="space-y-5 mt-4">
        {evaluatedBlocks.map(({ block, evalResult }) => {
          if (!evalResult.visibleNow) {
            if (evalResult.assignedToStudent && evalResult.lockedMessage) {
              return (
                <div
                  key={block.id}
                  className="rounded-2xl border border-dashed border-[#DECFC9] dark:border-[#3A3236] bg-[#FAF5F4]/80 dark:bg-[#181417] p-4 flex items-center justify-between gap-3"
                >
                  <div className="flex items-center gap-3">
                    <span className="w-8 h-8 rounded-xl bg-[#FFF2EC] dark:bg-[#2A1D21] text-[#8A1F31] flex items-center justify-center shrink-0">
                      <Clock className="w-4 h-4" />
                    </span>
                    <div>
                      <div className="text-sm font-semibold text-[#1F1A1C] dark:text-[#F4EDEF]">
                        {block.title || 'Scheduled lesson activity'}
                      </div>
                      <div className="text-xs text-[#8A1F31] dark:text-[#FF8FA3] font-medium mt-0.5">
                        {evalResult.lockedMessage}
                      </div>
                    </div>
                  </div>
                </div>
              );
            }
            return null;
          }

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

            case 'image': {
              const imgAsset = getBlockAssetInfo(block.url);
              const effectiveImgUrl = imgAsset.url;
              return (
                <figure key={block.id} className="space-y-2">
                  {imgAsset.isFsAsset && imgAsset.state?.status === 'idle' ? (
                    <div className="rounded-2xl border border-[#EFE5E3] dark:border-[#2E272B] bg-[#FAF5F4]/60 dark:bg-[#181417] p-6 flex flex-wrap items-center justify-between gap-3 text-xs text-[#6E6468]">
                      <span>{block.fileName || block.title || 'Uploaded image'} is ready to open.</span>
                      <button
                        type="button"
                        onClick={() => requestStudentAsset(block.url)}
                        className="hq-btn-secondary text-xs cursor-pointer"
                      >
                        <ImageIcon className="w-3.5 h-3.5" /> Open image
                      </button>
                    </div>
                  ) : imgAsset.isFsAsset && imgAsset.state?.status === 'loading' ? (
                    <div className="rounded-2xl border border-[#EFE5E3] dark:border-[#2E272B] bg-[#FAF5F4]/60 dark:bg-[#181417] p-8 text-center text-xs text-[#6E6468]">
                      Loading image…
                    </div>
                  ) : imgAsset.isFsAsset && imgAsset.state?.status === 'error' ? (
                    <div className="rounded-2xl border border-[#C4342D]/30 bg-[#FCEBEA]/70 dark:bg-[#3A191B]/50 p-4 flex flex-wrap items-center justify-between gap-2 text-xs text-[#9B1C1C] dark:text-[#FCA5A5]">
                      <span>{imgAsset.state.error || 'Could not load uploaded image.'}</span>
                      <button
                        type="button"
                        onClick={() => {
                          requestStudentAsset(block.url);
                          setAssetRetryNonce((n) => n + 1);
                        }}
                        className="px-2.5 py-1 rounded-lg bg-white dark:bg-[#1F1A1D] border border-[#C4342D]/30 font-semibold cursor-pointer"
                      >
                        Try again
                      </button>
                    </div>
                  ) : effectiveImgUrl ? (
                    <img
                      src={effectiveImgUrl}
                      alt={block.title || 'Lesson visual'}
                      referrerPolicy="no-referrer"
                      className="w-full max-h-[420px] object-contain rounded-2xl border border-[#EFE5E3] dark:border-[#2E272B] bg-white dark:bg-[#1F1A1D]"
                    />
                  ) : (
                    <div className="rounded-2xl border border-dashed border-[#DECFC9] p-6 text-center text-xs text-[#6E6468]">
                      Image not added yet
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
            }

            case 'video': {
              const { canEmbed, embedUrl } = getEmbedUrl('Video', block.url || '');
              const isPrivateGoogle = studentGoogleShareMap[block.id]?.status === 'private';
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
                  {isPrivateGoogle ? (
                    <div className="p-5 bg-[#FFF6E0]/70 dark:bg-[#2F2414]/40 text-xs text-[#8F5B14] dark:text-[#FFD23F] flex items-start gap-2.5">
                      <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                      <div>
                        <p className="font-semibold">This video is currently private on Google Drive.</p>
                        <p className="mt-0.5 opacity-90">
                          Please let your teacher know so they can set sharing to &ldquo;Anyone with the link can view&rdquo;.
                        </p>
                      </div>
                    </div>
                  ) : canEmbed && embedUrl ? (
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
              const audioAsset = getBlockAssetInfo(block.url);
              const effectiveAudioUrl = audioAsset.url;
              const max = Number(block.maxPlays) || 0;
              const used = audioPlays[block.id] || 0;
              const limitReached = max > 0 && used >= max;
              const isDriveAudio = Boolean(block.url && isGoogleDriveOrSlidesUrl(block.url));
              const isPrivateGoogle = studentGoogleShareMap[block.id]?.status === 'private';
              const directAudioUrl = effectiveAudioUrl
                ? audioAsset.isFsAsset
                  ? effectiveAudioUrl
                  : getGoogleDriveAudioDirectUrl(effectiveAudioUrl)
                : '';
              const driveEmbed = isDriveAudio ? getEmbedUrl('Video', effectiveAudioUrl || block.url || '') : null;

              return (
                <div key={block.id} className="rounded-2xl border border-[#EFE5E3] dark:border-[#2E272B] bg-white dark:bg-[#1F1A1D] p-4 space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-sm font-semibold flex items-center gap-2">
                      <Headphones className="w-4 h-4 text-[#8A1F31]" />
                      {block.title || 'Listening audio'}
                    </span>
                    <div className="flex items-center gap-3">
                      <span className="text-xs text-[#6E6468] tabular-nums">
                        {max > 0 ? `Plays used: ${used}/${max}` : 'Unlimited plays'}
                      </span>
                      {effectiveAudioUrl && (
                        <a
                          href={effectiveAudioUrl}
                          download={audioAsset.isFsAsset ? block.fileName || true : undefined}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="text-xs text-[#8A1F31] hover:underline inline-flex items-center gap-1"
                        >
                          <Download className="w-3 h-3" /> Open
                        </a>
                      )}
                    </div>
                  </div>
                  {audioAsset.isFsAsset && audioAsset.state?.status === 'idle' ? (
                    <div className="text-xs text-[#6E6468] bg-[#FAF5F4]/80 dark:bg-[#181417] px-3 py-2.5 rounded-xl flex flex-wrap items-center justify-between gap-2">
                      <span>Tap to load this audio clip on your device.</span>
                      <button
                        type="button"
                        onClick={() => requestStudentAsset(block.url)}
                        className="hq-btn-secondary text-xs cursor-pointer"
                      >
                        <Play className="w-3.5 h-3.5" /> Load audio
                      </button>
                    </div>
                  ) : audioAsset.isFsAsset && audioAsset.state?.status === 'loading' ? (
                    <div className="text-xs text-[#6E6468] bg-[#FAF5F4]/80 dark:bg-[#181417] px-3 py-2.5 rounded-xl">
                      Loading audio clip…
                    </div>
                  ) : audioAsset.isFsAsset && audioAsset.state?.status === 'error' ? (
                    <div className="text-xs text-[#9B1C1C] bg-[#FCEBEA]/75 px-3 py-2.5 rounded-xl flex flex-wrap items-center justify-between gap-2">
                      <span>{audioAsset.state.error || 'Could not load audio clip.'}</span>
                      <button
                        type="button"
                        onClick={() => {
                          requestStudentAsset(block.url);
                          setAssetRetryNonce((n) => n + 1);
                        }}
                        className="px-2.5 py-1 rounded-lg bg-white border border-[#C4342D]/30 font-semibold cursor-pointer"
                      >
                        Try again
                      </button>
                    </div>
                  ) : isPrivateGoogle ? (
                    <div className="text-xs text-[#8F5B14] bg-[#FFF6E0] px-3 py-2.5 rounded-xl flex items-start gap-2">
                      <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                      <span>
                        This audio file is private on Google Drive. Please ask your teacher to share it as &ldquo;Anyone with the link can view&rdquo;.
                      </span>
                    </div>
                  ) : effectiveAudioUrl ? (
                    limitReached ? (
                      <div className="text-xs text-[#8F5B14] bg-[#FFF6E0] px-3 py-2 rounded-xl">
                        You have reached the maximum number of plays ({max}) for this audio clip.
                      </div>
                    ) : isDriveAudio && driveEmbed?.canEmbed && driveEmbed.embedUrl ? (
                      <div className="space-y-2">
                        <iframe
                          src={driveEmbed.embedUrl}
                          title={block.title || 'Listening audio'}
                          className="w-full h-[88px] rounded-xl border border-[#EFE5E3] dark:border-[#2E272B] bg-[#FCF8F7]"
                          allow="autoplay"
                        />
                      </div>
                    ) : (
                      <audio
                        controls
                        src={typeof directAudioUrl === 'string' ? directAudioUrl : directAudioUrl.streamUrl}
                        onEnded={() =>
                          setAudioPlays((prev) => ({ ...prev, [block.id]: (prev[block.id] || 0) + 1 }))
                        }
                        className="w-full"
                      />
                    )
                  ) : (
                    <p className="text-xs text-[#6E6468]">Audio clip not added yet.</p>
                  )}
                </div>
              );
            }

            case 'slides': {
              const slideAsset = getBlockAssetInfo(block.url);
              const effectiveSlideUrl = slideAsset.url;
              const urlLower = (block.url || '').toLowerCase();
              const isExternalDeck =
                isGoogleDriveOrSlidesUrl(block.url) ||
                /canva\.com\/design\/|onedrive\.live\.com|1drv\.ms\/|sharepoint\.com|office\.com/i.test(
                  urlLower
                );
              const isPdf =
                !isExternalDeck &&
                (block.fileMimeType === 'application/pdf' ||
                  (block.fileName || '').toLowerCase().endsWith('.pdf') ||
                  urlLower.endsWith('.pdf') ||
                  urlLower.startsWith('data:application/pdf'));
              const isPptx =
                !isExternalDeck &&
                ((block.fileName || '').toLowerCase().endsWith('.pptx') ||
                  urlLower.includes('.pptx'));
              const { canEmbed, embedUrl } = getEmbedUrl(
                'Slides',
                slideAsset.isFsAsset ? '' : effectiveSlideUrl || block.url || ''
              );
              const activeEmbedUrl =
                isPdf && effectiveSlideUrl
                  ? effectiveSlideUrl
                  : canEmbed && embedUrl
                    ? embedUrl
                    : '';
              const isPrivateGoogle = studentGoogleShareMap[block.id]?.status === 'private';

              return (
                <div key={block.id} className="rounded-2xl border border-[#EFE5E3] dark:border-[#2E272B] bg-white dark:bg-[#1F1A1D] overflow-hidden">
                  <div className="px-4 py-2.5 border-b border-[#EFE5E3] dark:border-[#2E272B] flex flex-wrap items-center justify-between gap-2">
                    <span className="text-sm font-semibold flex items-center gap-2">
                      <Presentation className="w-4 h-4 text-[#8A1F31]" />
                      {block.title || 'Lesson Slides'}
                      {block.fileSizeBytes && !isExternalDeck ? (
                        <span className="text-xs font-normal text-[#6E6468]">
                          ({formatFileSize(block.fileSizeBytes)})
                        </span>
                      ) : null}
                    </span>
                    <div className="flex items-center gap-2">
                      {activeEmbedUrl && !isPrivateGoogle && (
                        <button
                          type="button"
                          onClick={() =>
                            setFullscreenEmbed({
                              title: block.title || 'Lesson Slides',
                              url: activeEmbedUrl,
                              downloadUrl: effectiveSlideUrl,
                              fileName: block.fileName,
                            })
                          }
                          className="px-2.5 py-1 rounded-lg bg-[#8A1F31] text-white text-xs font-semibold inline-flex items-center gap-1 hover:bg-[#701827] cursor-pointer"
                        >
                          <Maximize2 className="w-3.5 h-3.5" /> Full screen
                        </button>
                      )}
                      {effectiveSlideUrl && (
                        <a
                          href={effectiveSlideUrl}
                          download={slideAsset.isFsAsset ? block.fileName || true : undefined}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="text-xs font-medium text-[#8A1F31] hover:underline inline-flex items-center gap-1"
                        >
                          <Download className="w-3.5 h-3.5" />
                          {isPptx ? 'Download PPTX' : isExternalDeck ? 'Open slides' : 'Open / Download'}
                        </a>
                      )}
                    </div>
                  </div>
                  {slideAsset.isFsAsset && slideAsset.state?.status === 'idle' ? (
                    <div className="p-5 bg-[#FAF5F4]/60 dark:bg-[#181417] text-xs text-[#6E6468] flex flex-wrap items-center justify-between gap-3">
                      <span>
                        {block.fileName || block.title || 'Uploaded slides'} — saved on your device after you open it once.
                      </span>
                      <button
                        type="button"
                        onClick={() => requestStudentAsset(block.url)}
                        className="hq-btn-secondary text-xs cursor-pointer"
                      >
                        <Presentation className="w-3.5 h-3.5" /> Open slides
                      </button>
                    </div>
                  ) : slideAsset.isFsAsset && slideAsset.state?.status === 'loading' ? (
                    <div className="p-8 text-center text-xs text-[#6E6468] bg-[#FAF5F4]/60 dark:bg-[#181417]">
                      Loading slides file…
                    </div>
                  ) : slideAsset.isFsAsset && slideAsset.state?.status === 'error' ? (
                    <div className="p-5 bg-[#FCEBEA]/70 dark:bg-[#3A191B]/50 text-xs text-[#9B1C1C] dark:text-[#FCA5A5] flex flex-wrap items-center justify-between gap-3">
                      <div className="flex items-start gap-2">
                        <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                        <span>{slideAsset.state.error || 'Could not load uploaded slides right now.'}</span>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          requestStudentAsset(block.url);
                          setAssetRetryNonce((n) => n + 1);
                        }}
                        className="px-3 py-1.5 rounded-lg bg-white dark:bg-[#1F1A1D] border border-[#C4342D]/30 font-semibold cursor-pointer"
                      >
                        Try again
                      </button>
                    </div>
                  ) : isPrivateGoogle ? (
                    <div className="p-5 bg-[#FFF6E0]/75 dark:bg-[#2F2414]/40 text-xs text-[#8F5B14] dark:text-[#FFD23F] flex flex-wrap items-center justify-between gap-3">
                      <div className="flex items-start gap-2.5">
                        <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                        <div>
                          <p className="font-semibold">These slides are currently private.</p>
                          <p className="mt-0.5 opacity-90">
                            Please let your teacher know so they can change sharing to &ldquo;Anyone with the link can view&rdquo;.
                          </p>
                        </div>
                      </div>
                      {effectiveSlideUrl && (
                        <a
                          href={effectiveSlideUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="px-3 py-1.5 rounded-lg bg-white border border-[#D49B27]/40 text-[#8F5B14] font-semibold inline-flex items-center gap-1"
                        >
                          Open in Google <ExternalLink className="w-3 h-3" />
                        </a>
                      )}
                    </div>
                  ) : isPdf && effectiveSlideUrl ? (
                    <iframe
                      key={effectiveSlideUrl}
                      src={effectiveSlideUrl}
                      title={block.title || 'PDF Slides'}
                      className="w-full h-[520px] border-0 bg-white"
                      allowFullScreen
                    />
                  ) : canEmbed && embedUrl ? (
                    <iframe
                      key={embedUrl}
                      src={embedUrl}
                      title={block.title || 'Slides'}
                      className="w-full aspect-video min-h-[300px] sm:min-h-[420px] border-0 bg-white"
                      allowFullScreen
                    />
                  ) : (
                    <div className="p-4 text-xs text-[#6E6468] flex flex-wrap items-center justify-between gap-2">
                      <span>{block.caption || (isPptx ? 'PowerPoint presentation ready for download.' : 'Slides link ready.')}</span>
                      {effectiveSlideUrl && (
                        <a
                          href={effectiveSlideUrl}
                          download={slideAsset.isFsAsset ? block.fileName || true : undefined}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="hq-btn-secondary text-xs"
                        >
                          <Download className="w-3.5 h-3.5" /> {isExternalDeck ? 'Open slides' : 'Download slides'}
                        </a>
                      )}
                    </div>
                  )}
                </div>
              );
            }

            case 'file':
            case 'pdf': {
              const fileAsset = getBlockAssetInfo(block.url);
              const effectiveFileUrl = fileAsset.url;
              const urlLower = (block.url || '').toLowerCase();
              const isExternalGoogle = isGoogleDriveOrSlidesUrl(block.url);
              const isPdf =
                !isExternalGoogle &&
                (block.type === 'pdf' ||
                  block.fileMimeType === 'application/pdf' ||
                  (block.fileName || '').toLowerCase().endsWith('.pdf') ||
                  urlLower.endsWith('.pdf') ||
                  urlLower.startsWith('data:application/pdf'));
              const isImage =
                !isExternalGoogle &&
                ((block.fileMimeType || '').startsWith('image/') ||
                  /\.(png|jpg|jpeg|webp)$/i.test(block.fileName || block.url || ''));
              const { canEmbed, embedUrl } = getEmbedUrl(
                'PDF-worksheet',
                fileAsset.isFsAsset ? '' : effectiveFileUrl || block.url || ''
              );
              const viewerUrl =
                !fileAsset.isFsAsset && canEmbed && embedUrl
                  ? embedUrl
                  : isPdf && effectiveFileUrl
                    ? effectiveFileUrl
                    : '';
              const isPrivateGoogle = studentGoogleShareMap[block.id]?.status === 'private';

              return (
                <div key={block.id} className="rounded-2xl border border-[#EFE5E3] dark:border-[#2E272B] bg-white dark:bg-[#1F1A1D] overflow-hidden">
                  <div className="p-4 flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <div className="text-sm font-semibold text-[#1F1A1C] dark:text-[#F4EDEF] flex items-center gap-2">
                        <FileText className="w-4 h-4 text-[#8A1F31]" />
                        <span>{block.title || block.fileName || 'Worksheet & Handout'}</span>
                        {block.fileSizeBytes && !isExternalGoogle ? (
                          <span className="text-xs font-normal text-[#6E6468]">
                            ({formatFileSize(block.fileSizeBytes)})
                          </span>
                        ) : null}
                      </div>
                      {block.caption && <p className="text-xs text-[#6E6468] mt-0.5">{block.caption}</p>}
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      {viewerUrl && !isPrivateGoogle && (
                        <button
                          type="button"
                          onClick={() =>
                            setFullscreenEmbed({
                              title: block.title || block.fileName || 'Worksheet',
                              url: viewerUrl,
                              downloadUrl: effectiveFileUrl,
                              fileName: block.fileName,
                            })
                          }
                          className="px-2.5 py-1.5 rounded-lg border border-[#EFE5E3] dark:border-[#2E272B] bg-[#FCF8F7] dark:bg-[#151214] text-xs font-semibold text-[#1F1A1C] dark:text-[#F4EDEF] hover:border-[#8A1F31] inline-flex items-center gap-1 cursor-pointer"
                        >
                          <Maximize2 className="w-3.5 h-3.5 text-[#8A1F31]" /> Full screen
                        </button>
                      )}
                      {effectiveFileUrl && (
                        <a
                          href={effectiveFileUrl}
                          download={fileAsset.isFsAsset ? block.fileName || true : undefined}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="hq-btn-secondary text-xs shrink-0"
                        >
                          <Download className="w-3.5 h-3.5" /> Download / View
                        </a>
                      )}
                    </div>
                  </div>
                  {fileAsset.isFsAsset && fileAsset.state?.status === 'idle' ? (
                    <div className="p-5 border-t border-[#EFE5E3] dark:border-[#2E272B] bg-[#FAF5F4]/60 dark:bg-[#181417] text-xs text-[#6E6468] flex flex-wrap items-center justify-between gap-3">
                      <span>
                        {block.fileName || block.title || 'Uploaded worksheet'} — tap to open and cache on this device.
                      </span>
                      <button
                        type="button"
                        onClick={() => requestStudentAsset(block.url)}
                        className="hq-btn-secondary text-xs cursor-pointer"
                      >
                        <Download className="w-3.5 h-3.5" /> Open file
                      </button>
                    </div>
                  ) : fileAsset.isFsAsset && fileAsset.state?.status === 'loading' ? (
                    <div className="p-8 border-t border-[#EFE5E3] dark:border-[#2E272B] text-center text-xs text-[#6E6468] bg-[#FAF5F4]/60 dark:bg-[#181417]">
                      Loading uploaded file…
                    </div>
                  ) : fileAsset.isFsAsset && fileAsset.state?.status === 'error' ? (
                    <div className="p-5 border-t border-[#EFE5E3] dark:border-[#2E272B] bg-[#FCEBEA]/70 dark:bg-[#3A191B]/50 text-xs text-[#9B1C1C] dark:text-[#FCA5A5] flex flex-wrap items-center justify-between gap-3">
                      <div className="flex items-start gap-2">
                        <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                        <span>{fileAsset.state.error || 'Could not load this uploaded file right now.'}</span>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          requestStudentAsset(block.url);
                          setAssetRetryNonce((n) => n + 1);
                        }}
                        className="px-3 py-1.5 rounded-lg bg-white dark:bg-[#1F1A1D] border border-[#C4342D]/30 font-semibold cursor-pointer"
                      >
                        Try again
                      </button>
                    </div>
                  ) : isPrivateGoogle ? (
                    <div className="p-4 border-t border-[#EFE5E3] dark:border-[#2E272B] bg-[#FFF6E0]/75 text-xs text-[#8F5B14] flex items-start gap-2">
                      <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                      <span>
                        This worksheet is currently private on Google Drive. Please ask your teacher to share it as &ldquo;Anyone with the link can view&rdquo;.
                      </span>
                    </div>
                  ) : viewerUrl ? (
                    <iframe
                      key={viewerUrl}
                      src={viewerUrl}
                      title={block.title || 'Worksheet PDF'}
                      className="w-full h-[460px] border-t border-[#EFE5E3] dark:border-[#2E272B] bg-white"
                      allowFullScreen
                    />
                  ) : null}
                  {isImage && effectiveFileUrl && !isPrivateGoogle && (
                    <div className="p-3 border-t border-[#EFE5E3] dark:border-[#2E272B]">
                      <img
                        src={effectiveFileUrl}
                        alt={block.title || 'Worksheet'}
                        className="max-h-[400px] mx-auto rounded-xl object-contain"
                      />
                    </div>
                  )}
                </div>
              );
            }

            case 'practice_website':
            case 'practice_embed':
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
                    <div className="flex items-center gap-2">
                      {block.url && (
                        <button
                          type="button"
                          onClick={() =>
                            setFullscreenEmbed({
                              title: block.title || 'Interactive Practice',
                              url: block.url!,
                            })
                          }
                          className="px-2.5 py-1 rounded-lg bg-[#8A1F31] text-white text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
                        >
                          <Maximize2 className="w-3 h-3" /> Full screen
                        </button>
                      )}
                      {block.url && (
                        <a href={block.url} target="_blank" rel="noopener noreferrer" className="text-xs text-[#8A1F31] hover:underline">
                          Open in new tab
                        </a>
                      )}
                    </div>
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
            case 'vocab_list':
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

            case 'quiz':
            case 'quiz_embed': {
              const linkedQuiz =
                quizzes.find((q) => q.id === block.quizId) ||
                (lesson.lessonCode
                  ? quizzes.find(
                      (q) =>
                        q.id.toUpperCase() === `${lesson.lessonCode}-PRAC`.toUpperCase() ||
                        q.lessonCode?.toUpperCase() === lesson.lessonCode?.toUpperCase()
                    )
                  : undefined);
              return (
                <div key={block.id} className="rounded-2xl border border-[#EFE5E3] dark:border-[#2E272B] bg-white dark:bg-[#1F1A1D] p-4 flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <div className="text-sm font-semibold text-[#1F1A1C] dark:text-[#F4EDEF] flex items-center gap-2">
                      <CheckCircle2 className="w-4 h-4 text-[#2E8B57]" />
                      {block.title || linkedQuiz?.title || 'Lesson Practice Set'}
                    </div>
                    <div className="text-xs text-[#6E6468] mt-0.5">
                      {linkedQuiz
                        ? `${linkedQuiz.questions.length} questions · ${linkedQuiz.maxScore} points · ${linkedQuiz.mode === 'test' ? 'Test' : 'Interactive Practice'}`
                        : 'Practice set linked to this lesson.'}
                    </div>
                  </div>
                  {linkedQuiz && onLaunchQuiz && (
                    <button
                      type="button"
                      onClick={() => onLaunchQuiz(linkedQuiz)}
                      className="hq-btn-primary relative z-10 text-xs min-h-[44px] cursor-pointer touch-manipulation select-none"
                    >
                      <Play className="w-3.5 h-3.5" /> Start practice
                    </button>
                  )}
                </div>
              );
            }

            case 'assignment': {
              const existingSub = existingSubmissions.find(
                (s) =>
                  s.title === (block.title || `${lesson.lessonCode || ''} Homework`.trim()) ||
                  (lesson.lessonCode && (s.title || '').includes(lesson.lessonCode))
              );
              const hwBanner = submittedHomeworkBannerMap[block.id];

              return (
                <div key={block.id} className="rounded-2xl border border-[#EFE5E3] dark:border-[#2E272B] bg-white dark:bg-[#1F1A1D] p-4 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="text-sm font-semibold text-[#1F1A1C] dark:text-[#F4EDEF] flex items-center gap-2">
                      <PenTool className="w-4 h-4 text-[#8A1F31]" />
                      {block.title || 'Homework & Writing Task'}
                    </div>
                    <div className="flex items-center gap-2 text-xs text-[#6E6468] tabular-nums">
                      {block.dueDateIso && (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-[#FFF2EC] text-[#8A1F31] font-medium">
                          <Calendar className="w-3 h-3" /> Due {block.dueDateIso}
                        </span>
                      )}
                      <span>
                        {block.assignmentMode === 'speaking'
                          ? 'Speaking'
                          : block.assignmentMode === 'file_link'
                          ? 'File / link'
                          : 'Writing'}
                        {block.points ? ` · ${block.points} pts` : ''}
                      </span>
                    </div>
                  </div>

                  {block.text && <p className="text-sm text-[#4E464A] dark:text-[#D5CBD0]">{block.text}</p>}
                  {block.wordLimit && (
                    <div className="text-xs text-[#6E6468]">Target length: {block.wordLimit}</div>
                  )}

                  {existingSub ? (
                    <div className="p-3 rounded-xl bg-[#EEF7F1] dark:bg-[#1E633D]/20 border border-[#2E8B57]/30 space-y-1">
                      <div className="text-xs font-semibold text-[#1E633D] dark:text-[#7BE0A8] flex items-center justify-between">
                        <span>Status: {existingSub.status}</span>
                        {typeof existingSub.score === 'number' && (
                          <span>
                            Score: {existingSub.score}/{existingSub.maxScore}
                          </span>
                        )}
                      </div>
                      <p className="text-xs text-[#4E464A] dark:text-[#D5CBD0] line-clamp-3">
                        {existingSub.contentText}
                      </p>
                      {existingSub.approvedFeedback && (
                        <p className="text-xs text-[#8A1F31] dark:text-[#FF8FA3] pt-1 border-t border-[#2E8B57]/20">
                          Teacher feedback: {existingSub.approvedFeedback}
                        </p>
                      )}
                    </div>
                  ) : onSubmitHomework && !isPreview ? (
                    <div className="space-y-2 pt-2 border-t border-[#F4ECEA] dark:border-[#2E272B]">
                      <textarea
                        rows={4}
                        value={homeworkTextMap[block.id] || ''}
                        onChange={(e) =>
                          setHomeworkTextMap((prev) => ({ ...prev, [block.id]: e.target.value }))
                        }
                        placeholder="Write your homework response here…"
                        className="hq-input text-xs"
                      />
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <input
                          type="url"
                          value={homeworkLinkMap[block.id] || ''}
                          onChange={(e) =>
                            setHomeworkLinkMap((prev) => ({ ...prev, [block.id]: e.target.value }))
                          }
                          placeholder="Optional Google Drive / audio / file link…"
                          className="hq-input text-xs max-w-xs"
                        />
                        <button
                          type="button"
                          disabled={submittingHomeworkId === block.id || !(homeworkTextMap[block.id] || '').trim()}
                          onClick={async () => {
                            if (submittingHomeworkRef.current === block.id) return;
                            const content = (homeworkTextMap[block.id] || '').trim();
                            if (!content) return;
                            if (!draftHomeworkSubIdMapRef.current[block.id]) {
                              draftHomeworkSubIdMapRef.current[block.id] = `sub_blk_${Date.now()}_${Math.random()
                                .toString(36)
                                .slice(2, 8)}`;
                            }
                            const draftSubId = draftHomeworkSubIdMapRef.current[block.id];
                            submittingHomeworkRef.current = block.id;
                            setSubmittingHomeworkId(block.id);
                            setHomeworkErrorMap((prev) => ({ ...prev, [block.id]: '' }));
                            try {
                              await onSubmitHomework(block, {
                                content,
                                attachmentUrl: (homeworkLinkMap[block.id] || '').trim() || undefined,
                                draftSubmissionId: draftSubId,
                              });
                              delete draftHomeworkSubIdMapRef.current[block.id];
                              setHomeworkTextMap((prev) => ({ ...prev, [block.id]: '' }));
                              setHomeworkLinkMap((prev) => ({ ...prev, [block.id]: '' }));
                              setSubmittedHomeworkBannerMap((prev) => ({
                                ...prev,
                                [block.id]: 'Submitted to Teacher Marking Queue!',
                              }));
                            } catch (err) {
                              logStudentSaveError(`LessonBlockEditor.submitHomework:${block.id}`, err);
                              setHomeworkErrorMap((prev) => ({
                                ...prev,
                                [block.id]: STUDENT_SAVE_ERROR_MSG,
                              }));
                            } finally {
                              submittingHomeworkRef.current = null;
                              setSubmittingHomeworkId(null);
                            }
                          }}
                          className="hq-btn-primary text-xs cursor-pointer disabled:opacity-50"
                        >
                          <Send className="w-3.5 h-3.5" />
                          <span>
                            {submittingHomeworkId === block.id ? 'Submitting...' : 'Submit homework'}
                          </span>
                        </button>
                      </div>
                      {homeworkErrorMap[block.id] && (
                        <div className="text-xs font-medium text-[#C4342D] break-words min-w-0 leading-relaxed">
                          {homeworkErrorMap[block.id]}
                        </div>
                      )}
                      {hwBanner && (
                        <div className="text-xs font-medium text-[#2E8B57] flex items-center gap-1.5">
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          <span>{hwBanner}</span>
                        </div>
                      )}
                    </div>
                  ) : null}
                </div>
              );
            }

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

      {/* Fullscreen Viewer Modal for Slides, PDFs, and Practice Embeds */}
      {fullscreenEmbed && (
        <div className="fixed inset-0 z-[80] bg-black/85 backdrop-blur-xs flex flex-col">
          <div className="px-4 py-3 bg-[#1F1A1D] text-white flex items-center justify-between gap-3 border-b border-white/10">
            <span className="text-sm font-semibold truncate">{fullscreenEmbed.title}</span>
            <div className="flex items-center gap-2 shrink-0">
              {fullscreenEmbed.downloadUrl && (
                <a
                  href={fullscreenEmbed.downloadUrl}
                  download={fullscreenEmbed.fileName || undefined}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="px-3 py-1.5 rounded-lg bg-white/10 hover:bg-white/20 text-xs font-medium inline-flex items-center gap-1.5"
                >
                  <Download className="w-3.5 h-3.5" /> Open / Download
                </a>
              )}
              <button
                type="button"
                onClick={() => setFullscreenEmbed(null)}
                className="px-3 py-1.5 rounded-lg bg-[#8A1F31] hover:bg-[#701827] text-white text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
              >
                <X className="w-4 h-4" /> Close full screen
              </button>
            </div>
          </div>
          <div className="flex-1 p-2 sm:p-4">
            <iframe
              src={fullscreenEmbed.url}
              title={fullscreenEmbed.title}
              className="w-full h-full rounded-xl border-0 bg-white"
              allowFullScreen
            />
          </div>
        </div>
      )}
    </div>
  );
};

