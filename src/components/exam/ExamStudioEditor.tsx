import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { DocumentData, QueryDocumentSnapshot } from 'firebase/firestore';
import {
  AlertTriangle,
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  BookOpen,
  Check,
  CheckCircle2,
  Copy,
  Database,
  Eye,
  FileSpreadsheet,
  GripVertical,
  Headphones,
  Lock,
  Pencil,
  Plus,
  Save,
  ShieldCheck,
  Shuffle,
  Trash2,
  Undo2,
  Volume2,
  X,
  Youtube,
} from 'lucide-react';
import { auth } from '../../firebase/config';
import {
  formatMmSs,
  isYouTubeAudioAsset,
  resolveYouTubeAssetMeta,
} from '../../utils/youtubeListening';
import { YouTubeListeningModal } from './YouTubeListeningModal';
import type { Level, QuestionBankItem } from '../../types/hq';
import type {
  ExamAudioAsset,
  ExamBlueprintPart,
  ExamContentChunkDoc,
  ExamPartCode,
  ExamQuestionKeyEntry,
  ExamQuestionType,
  ExamReadingPassage,
  ExamStudentAnswerValue,
  ExamStudentItem,
} from '../../types/exam';
import {
  type ExamCheckReport,
  type ExamStudioDraft,
  checkExamDraft,
  clearLocalStudioDraft,
  convertBankItemToExamQuestion,
  isPermissionDeniedError,
  loadLocalStudioDraft,
  makeOpaqueToken,
  mixCorrectAnswerLetters,
  normalizeAudioPlayUrl,
  saveLocalStudioDraft,
} from '../../utils/examStudio';
import {
  duplicateExamInFirestore,
  loadExamForStudioEditor,
  loadQuestionBankByLevelUnit,
  saveExamDraftToFirestore,
} from '../../services/examService';
import { ExamQuestionRenderer } from './ExamQuestionRenderer';
import { ExamQuestionForm } from './ExamQuestionForm';

interface ExamStudioEditorProps {
  initialDraft: ExamStudioDraft;
  initialPackedChunks: Array<Omit<ExamContentChunkDoc, 'updatedAt'>>;
  initialFocusQuestionId?: string | null;
  levels: Level[];
  actorUid: string;
  isOwnerOrAdmin: boolean;
  onOpenImport: (draft: ExamStudioDraft) => void;
  onOpenPreview: (draft: ExamStudioDraft) => void;
  onOpenCopiedDraft: (draft: ExamStudioDraft, chunks: Array<Omit<ExamContentChunkDoc, 'updatedAt'>>) => void;
  onExit: (savedDraft: ExamStudioDraft) => void;
}

const PART_CODES: ExamPartCode[] = ['R', 'G', 'V', 'W', 'P', 'EE', 'L', 'Essay'];

export const ExamStudioEditor: React.FC<ExamStudioEditorProps> = ({
  initialDraft,
  initialPackedChunks,
  initialFocusQuestionId,
  levels,
  actorUid,
  isOwnerOrAdmin,
  onOpenImport,
  onOpenPreview,
  onOpenCopiedDraft,
  onExit,
}) => {
  const { i18n } = useTranslation();
  const isMy = i18n.language === 'my';

  const [draft, setDraft] = useState<ExamStudioDraft>(initialDraft);
  const [prevChunks, setPrevChunks] = useState(initialPackedChunks);
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saveMessage, setSaveMessage] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Local device recovery banner
  const [localRecovery, setLocalRecovery] = useState<{
    savedAtMs: number;
    draft: ExamStudioDraft;
  } | null>(null);

  // Conflict dialog if another teacher saved newer updatedAt
  const [conflictInfo, setConflictInfo] = useState<{
    serverUpdatedAtMs: number;
    localUpdatedAtMs: number;
  } | null>(null);

  // Navigation state (3-pane on md+, single screen with Back/Next on phone)
  const [selectedPartNo, setSelectedPartNo] = useState<number>(
    initialDraft.blueprint[0]?.partNumber || 1
  );
  const [phoneStep, setPhoneStep] = useState<'parts' | 'questions' | 'detail'>('parts');
  const [selectedQuestionId, setSelectedQuestionId] = useState<string | null>(null);
  const [editingMode, setEditingMode] = useState<'none' | 'add' | 'edit'>('none');
  const [rememberedDefaults, setRememberedDefaults] = useState<{
    type?: ExamQuestionType;
    unit?: string;
    points?: number;
  }>({});

  // Live preview state (Right pane)
  const [liveFormPreview, setLiveFormPreview] = useState<{
    item: ExamStudentItem;
    keyEntry: ExamQuestionKeyEntry;
  } | null>(null);
  const [previewAnswer, setPreviewAnswer] = useState<ExamStudentAnswerValue | undefined>(undefined);
  const [previewAudioPlays, setPreviewAudioPlays] = useState<Record<string, number>>({});

  // Undo delete banner
  const [undoDeleteState, setUndoDeleteState] = useState<{
    items: ExamStudentItem[];
    keys: Record<string, ExamQuestionKeyEntry>;
    label: string;
  } | null>(null);

  // Bulk select
  const [bulkSelectedIds, setBulkSelectedIds] = useState<string[]>([]);
  const [bulkUnit, setBulkUnit] = useState('');
  const [bulkPoints, setBulkPoints] = useState('');
  const [bulkDifficulty, setBulkDifficulty] = useState<'' | 'easy' | 'medium' | 'hard'>('');

  // Part editor & drag-and-drop
  const [dragPartIndex, setDragPartIndex] = useState<number | null>(null);
  const [editingPartNo, setEditingPartNo] = useState<number | null>(null);
  const [addingPart, setAddingPart] = useState(false);
  const [newPartTitle, setNewPartTitle] = useState('');
  const [newPartCode, setNewPartCode] = useState<ExamPartCode>('G');
  const [newPartCount, setNewPartCount] = useState(5);

  // Reading Passage & Listening Audio drawers
  const [showPassageEditor, setShowPassageEditor] = useState(false);
  const [passageTitle, setPassageTitle] = useState('');
  const [passageBody, setPassageBody] = useState('');
  const [editingPassageId, setEditingPassageId] = useState<string | null>(null);

  const [showAudioEditor, setShowAudioEditor] = useState(false);
  const [audioTitle, setAudioTitle] = useState('');
  const [audioUrl, setAudioUrl] = useState('');
  const [audioMaxPlays, setAudioMaxPlays] = useState(2);
  const [audioTranscript, setAudioTranscript] = useState('');
  const [editingAudioId, setEditingAudioId] = useState<string | null>(null);
  const [audioTestStatus, setAudioTestStatus] = useState<
    Record<string, 'idle' | 'testing' | 'ok' | 'failed'>
  >({});
  const [audioTestError, setAudioTestError] = useState<Record<string, string>>({});
  const [showYouTubeModal, setShowYouTubeModal] = useState(false);

  // Check My Exam modal
  const [checkReport, setCheckReport] = useState<ExamCheckReport | null>(null);

  // Question Bank Picker modal
  const [showBankModal, setShowBankModal] = useState(false);
  const [bankUnitNum, setBankUnitNum] = useState(1);
  const [bankSearch, setBankSearch] = useState('');
  const [bankItems, setBankItems] = useState<QuestionBankItem[]>([]);
  const [bankLastDoc, setBankLastDoc] = useState<QueryDocumentSnapshot<DocumentData> | null>(null);
  const [bankHasMore, setBankHasMore] = useState(false);
  const [bankLoading, setBankLoading] = useState(false);
  const [bankPickedIds, setBankPickedIds] = useState<string[]>([]);
  const [bankLoadedOnce, setBankLoadedOnce] = useState(false);

  const [copyingLocked, setCopyingLocked] = useState(false);
  const draftRef = useRef(draft);
  draftRef.current = draft;

  const isLocked = Boolean(draft.lockedAfterAttempt);

  // Check local device draft on open
  useEffect(() => {
    const local = loadLocalStudioDraft(initialDraft.id);
    if (local && local.savedAtMs > (initialDraft.serverUpdatedAtMs || 0) + 1500) {
      setLocalRecovery(local);
    }
  }, [initialDraft.id, initialDraft.serverUpdatedAtMs]);

  // If opened from Preview "Edit this question", jump straight to that question
  useEffect(() => {
    if (!initialFocusQuestionId) return;
    const target = initialDraft.items.find((i) => i.id === initialFocusQuestionId);
    if (target) {
      setSelectedPartNo(target.partNumber);
      setSelectedQuestionId(target.id);
      if (!initialDraft.lockedAfterAttempt) {
        setEditingMode('edit');
        setPhoneStep('detail');
      }
    }
  }, [initialFocusQuestionId, initialDraft]);

  // Save to localStorage whenever draft changes (never Firestore per keystroke!)
  const updateDraft = useCallback((updater: (prev: ExamStudioDraft) => ExamStudioDraft) => {
    setDraft((prev) => {
      const next = updater(prev);
      saveLocalStudioDraft(next);
      return next;
    });
    setDirty(true);
    setSaveMessage(null);
  }, []);

  const handleLivePreview = useCallback(
    (item: ExamStudentItem, keyEntry: ExamQuestionKeyEntry) => {
      setLiveFormPreview({ item, keyEntry });
    },
    []
  );

  const handleChangeEssayTopics = useCallback(
    (topics: ExamStudioDraft['essayTopics']) => {
      updateDraft((prev) => ({ ...prev, essayTopics: topics }));
    },
    [updateDraft]
  );

  const handleCancelQuestionForm = useCallback(() => {
    setEditingMode('none');
    setLiveFormPreview(null);
    setPhoneStep('questions');
  }, []);

  const failedAudioIds = useMemo(() => {
    const set = new Set<string>();
    Object.entries(audioTestStatus).forEach(([id, st]) => {
      if (st === 'failed') set.add(id);
    });
    return set;
  }, [audioTestStatus]);

  const activePart = useMemo(
    () => draft.blueprint.find((p) => p.partNumber === selectedPartNo) || draft.blueprint[0],
    [draft.blueprint, selectedPartNo]
  );

  const itemsInSelectedPart = useMemo(
    () =>
      draft.items
        .filter((i) => i.partNumber === activePart?.partNumber)
        .sort((a, b) => a.orderIndex - b.orderIndex),
    [draft.items, activePart?.partNumber]
  );

  const plannedTotalQuestions = useMemo(
    () => draft.blueprint.reduce((sum, p) => sum + (p.itemCount || 0), 0),
    [draft.blueprint]
  );
  const actualTotalPoints = useMemo(
    () => Math.round(draft.items.reduce((sum, i) => sum + (Number(i.points) || 0), 0) * 10) / 10,
    [draft.items]
  );

  const persistToFirestore = useCallback(
    async (overrideDraft?: ExamStudioDraft, forceOverwrite = false): Promise<boolean> => {
      const toSave = overrideDraft || draftRef.current;
      if (toSave.lockedAfterAttempt) return true;
      setSaving(true);
      setErrorMsg(null);
      try {
        const res = await saveExamDraftToFirestore({
          draft: toSave,
          prevChunks,
          isOwnerOrAdmin,
          forceOverwrite,
        });
        if (res.conflict) {
          setConflictInfo({
            serverUpdatedAtMs: res.serverUpdatedAtMs,
            localUpdatedAtMs: res.localUpdatedAtMs,
          });
          return false;
        }
        setPrevChunks(res.packed.chunks);
        setDraft((prev) => ({
          ...prev,
          status: toSave.status,
          serverUpdatedAtMs: res.serverUpdatedAtMs,
        }));
        clearLocalStudioDraft(toSave.id);
        setDirty(false);
        setSaveMessage(isMy ? 'သိမ်းပြီးပါပြီ' : 'Saved');
        return true;
      } catch (err) {
        if (isPermissionDeniedError(err)) {
          const detail = err instanceof Error ? err.message : '';
          setErrorMsg(
            isOwnerOrAdmin
              ? detail
                ? `Firebase blocked saving this exam: ${detail} Your work is kept safe on this device.`
                : 'Firebase blocked saving this exam (permission-denied). Your work is kept safe on this device.'
              : 'You do not have permission to save this exam. Your work is kept safe on this device.'
          );
        } else {
          setErrorMsg(
            err instanceof Error ? err.message : 'Could not save to Firebase. Kept on this device.'
          );
        }
        return false;
      } finally {
        setSaving(false);
      }
    },
    [prevChunks, isOwnerOrAdmin, isMy]
  );

  // Save on part change (if dirty) — low writes, never on keystroke
  const handleSelectPart = (partNo: number) => {
    if (dirty && !isLocked && partNo !== selectedPartNo) {
      void persistToFirestore();
    }
    setSelectedPartNo(partNo);
    setEditingMode('none');
    setLiveFormPreview(null);
    setBulkSelectedIds([]);
    setSelectedQuestionId(null);
    setPhoneStep('questions');
  };

  // Reorder parts (drag-and-drop OR Up/Down buttons)
  const movePart = (fromIdx: number, toIdx: number) => {
    if (isLocked || toIdx < 0 || toIdx >= draft.blueprint.length || fromIdx === toIdx) return;
    updateDraft((prev) => {
      const nextBp = [...prev.blueprint];
      const [moved] = nextBp.splice(fromIdx, 1);
      nextBp.splice(toIdx, 0, moved);
      // Map old partNumber -> new partNumber (1..N)
      const oldToNew = new Map<number, number>();
      const renumbered = nextBp.map((bp, i) => {
        oldToNew.set(bp.partNumber, i + 1);
        return { ...bp, partNumber: i + 1 };
      });
      const nextItems = prev.items.map((it) => ({
        ...it,
        partNumber: oldToNew.get(it.partNumber) || it.partNumber,
      }));
      const nextPassages = prev.passages.map((p) => ({
        ...p,
        partNumber: oldToNew.get(p.partNumber) || p.partNumber,
      }));
      const nextAudio = prev.audioAssets.map((a) => ({
        ...a,
        partNumber: oldToNew.get(a.partNumber) || a.partNumber,
      }));
      const nextKeys: Record<string, ExamQuestionKeyEntry> = {};
      Object.entries(prev.answersByQuestionId).forEach(([k, v]) => {
        nextKeys[k] = {
          ...v,
          partNumber: oldToNew.get(v.partNumber) || v.partNumber,
        };
      });
      return {
        ...prev,
        blueprint: renumbered,
        items: nextItems,
        passages: nextPassages,
        audioAssets: nextAudio,
        answersByQuestionId: nextKeys,
      };
    });
    setSelectedPartNo(toIdx + 1);
  };

  // Question CRUD
  const handleSaveQuestion = (
    item: ExamStudentItem,
    keyEntry: ExamQuestionKeyEntry,
    addAnother: boolean
  ) => {
    if (isLocked) return;
    updateDraft((prev) => {
      const exists = prev.items.some((i) => i.id === item.id);
      const nextItems = exists
        ? prev.items.map((i) => (i.id === item.id ? item : i))
        : [...prev.items, { ...item, orderIndex: prev.items.length + 1 }];
      return {
        ...prev,
        items: nextItems,
        answersByQuestionId: {
          ...prev.answersByQuestionId,
          [item.id]: keyEntry,
        },
      };
    });
    setRememberedDefaults({
      type: item.type,
      unit: item.unitTag,
      points: item.points,
    });
    setSelectedQuestionId(item.id);
    setLiveFormPreview(null);
    if (addAnother) {
      setEditingMode('add');
    } else {
      setEditingMode('none');
      setPhoneStep('questions');
    }
  };

  const handleDuplicateQuestion = (item: ExamStudentItem) => {
    if (isLocked) return;
    const newId = makeOpaqueToken(`q_p${item.partNumber}`);
    const origKey = draft.answersByQuestionId[item.id];
    const clonedItem: ExamStudentItem = {
      ...JSON.parse(JSON.stringify(item)),
      id: newId,
      orderIndex: draft.items.length + 1,
    };
    const clonedKey: ExamQuestionKeyEntry = origKey
      ? { ...JSON.parse(JSON.stringify(origKey)), questionId: newId }
      : {
          questionId: newId,
          partNumber: item.partNumber,
          partCode: item.partCode,
          type: item.type,
          points: item.points,
        };
    updateDraft((prev) => ({
      ...prev,
      items: [...prev.items, clonedItem],
      answersByQuestionId: { ...prev.answersByQuestionId, [newId]: clonedKey },
    }));
    setSelectedQuestionId(newId);
  };

  const handleDeleteQuestions = (idsToDelete: string[]) => {
    if (isLocked || idsToDelete.length === 0) return;
    const idSet = new Set(idsToDelete);
    const removedItems = draft.items.filter((i) => idSet.has(i.id));
    const removedKeys: Record<string, ExamQuestionKeyEntry> = {};
    idsToDelete.forEach((id) => {
      if (draft.answersByQuestionId[id]) removedKeys[id] = draft.answersByQuestionId[id];
    });
    setUndoDeleteState({
      items: removedItems,
      keys: removedKeys,
      label:
        removedItems.length === 1
          ? isMy
            ? 'မေးခွန်း ၁ ပုဒ် ဖျက်လိုက်ပါပြီ'
            : '1 question deleted'
          : isMy
            ? `မေးခွန်း ${removedItems.length} ပုဒ် ဖျက်လိုက်ပါပြီ`
            : `${removedItems.length} questions deleted`,
    });
    updateDraft((prev) => {
      const nextKeys = { ...prev.answersByQuestionId };
      idsToDelete.forEach((id) => delete nextKeys[id]);
      return {
        ...prev,
        items: prev.items.filter((i) => !idSet.has(i.id)),
        answersByQuestionId: nextKeys,
      };
    });
    setBulkSelectedIds((prev) => prev.filter((id) => !idSet.has(id)));
    if (selectedQuestionId && idSet.has(selectedQuestionId)) {
      setSelectedQuestionId(null);
      setEditingMode('none');
    }
  };

  const handleUndoDelete = () => {
    if (!undoDeleteState) return;
    updateDraft((prev) => ({
      ...prev,
      items: [...prev.items, ...undoDeleteState.items],
      answersByQuestionId: { ...prev.answersByQuestionId, ...undoDeleteState.keys },
    }));
    setUndoDeleteState(null);
  };

  const handleMoveQuestionInPart = (questionId: string, dir: -1 | 1) => {
    if (isLocked) return;
    const idx = itemsInSelectedPart.findIndex((i) => i.id === questionId);
    const swapIdx = idx + dir;
    if (idx < 0 || swapIdx < 0 || swapIdx >= itemsInSelectedPart.length) return;
    const a = itemsInSelectedPart[idx];
    const b = itemsInSelectedPart[swapIdx];
    updateDraft((prev) => ({
      ...prev,
      items: prev.items.map((it) => {
        if (it.id === a.id) return { ...it, orderIndex: b.orderIndex };
        if (it.id === b.id) return { ...it, orderIndex: a.orderIndex };
        return it;
      }),
    }));
  };

  const handleMoveQuestionToPart = (questionId: string, targetPartNo: number) => {
    if (isLocked) return;
    const targetBp = draft.blueprint.find((p) => p.partNumber === targetPartNo);
    if (!targetBp) return;
    updateDraft((prev) => {
      const nextKeys = { ...prev.answersByQuestionId };
      if (nextKeys[questionId]) {
        nextKeys[questionId] = {
          ...nextKeys[questionId],
          partNumber: targetBp.partNumber,
          partCode: targetBp.code,
        };
      }
      return {
        ...prev,
        items: prev.items.map((it) =>
          it.id === questionId
            ? { ...it, partNumber: targetBp.partNumber, partCode: targetBp.code }
            : it
        ),
        answersByQuestionId: nextKeys,
      };
    });
  };

  // Bulk apply unit / points / difficulty
  const handleApplyBulkEdit = () => {
    if (isLocked || bulkSelectedIds.length === 0) return;
    const idSet = new Set(bulkSelectedIds);
    const ptsNum = bulkPoints ? Math.max(1, Number(bulkPoints)) : null;
    updateDraft((prev) => {
      const nextKeys = { ...prev.answersByQuestionId };
      const nextItems = prev.items.map((it) => {
        if (!idSet.has(it.id)) return it;
        const updated = {
          ...it,
          ...(bulkUnit.trim() ? { unitTag: bulkUnit.trim() } : {}),
          ...(ptsNum ? { points: ptsNum } : {}),
        };
        if (nextKeys[it.id]) {
          nextKeys[it.id] = {
            ...nextKeys[it.id],
            ...(bulkUnit.trim() ? { unitTag: bulkUnit.trim() } : {}),
            ...(ptsNum ? { points: ptsNum } : {}),
            ...(bulkDifficulty ? { difficulty: bulkDifficulty } : {}),
          };
        }
        return updated;
      });
      return { ...prev, items: nextItems, answersByQuestionId: nextKeys };
    });
    setBulkUnit('');
    setBulkPoints('');
    setBulkDifficulty('');
    setBulkSelectedIds([]);
  };

  // Test audio link (MP3 via HTML5 Audio, YouTube via server oEmbed check)
  const checkYouTubeVideoStillWorks = async (asset: ExamAudioAsset): Promise<boolean> => {
    const meta = resolveYouTubeAssetMeta(asset);
    if (!meta) return false;
    try {
      const token = await auth.currentUser?.getIdToken();
      const resp = await fetch('/api/exam/youtube-questions', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({ action: 'check_video', videoUrl: meta.canonicalUrl }),
      });
      const data = (await resp.json()) as { ok?: boolean };
      return Boolean(resp.ok && data.ok);
    } catch {
      return false;
    }
  };

  const handleTestAudio = (asset: ExamAudioAsset) => {
    if (asset.sourceType === 'tts_sample') {
      setAudioTestStatus((prev) => ({ ...prev, [asset.id]: 'ok' }));
      return;
    }
    if (isYouTubeAudioAsset(asset)) {
      setAudioTestStatus((prev) => ({ ...prev, [asset.id]: 'testing' }));
      void checkYouTubeVideoStillWorks(asset).then((ok) => {
        setAudioTestStatus((prev) => ({ ...prev, [asset.id]: ok ? 'ok' : 'failed' }));
      });
      return;
    }
    const playUrl = normalizeAudioPlayUrl(asset.url || '');
    if (!playUrl) {
      setAudioTestStatus((prev) => ({ ...prev, [asset.id]: 'failed' }));
      setAudioTestError((prev) => ({ ...prev, [asset.id]: 'No audio link provided.' }));
      return;
    }
    setAudioTestStatus((prev) => ({ ...prev, [asset.id]: 'testing' }));
    setAudioTestError((prev) => {
      const next = { ...prev };
      delete next[asset.id];
      return next;
    });
    const audio = new Audio(playUrl);
    let settled = false;
    const finish = (ok: boolean, errDetail?: string) => {
      if (settled) return;
      settled = true;
      audio.pause();
      setAudioTestStatus((prev) => ({ ...prev, [asset.id]: ok ? 'ok' : 'failed' }));
      if (!ok && errDetail) {
        setAudioTestError((prev) => ({ ...prev, [asset.id]: errDetail }));
      }
    };
    const inspectFailure = async () => {
      if (playUrl.startsWith('/api/exam/drive-audio')) {
        try {
          const resp = await fetch(playUrl, { headers: { Range: 'bytes=0-1023' } });
          if (!resp.ok) {
            const data = (await resp.json().catch(() => ({}))) as { error?: string };
            finish(
              false,
              data.error ||
                'Could not play Google Drive file. Check that sharing is "Anyone with the link" (Viewer).'
            );
            return;
          }
        } catch {
          // Fall through to generic message
        }
      }
      finish(
        false,
        playUrl.startsWith('/api/exam/drive-audio')
          ? 'Could not play Google Drive file. Make sure sharing is set to "Anyone with the link" (Viewer) and the file is MP3/M4A/WAV.'
          : 'Could not play this audio link. Check that the URL points directly to an MP3/M4A/WAV file.'
      );
    };
    const timer = window.setTimeout(() => void inspectFailure(), 14000);
    audio.oncanplaythrough = () => {
      window.clearTimeout(timer);
      finish(true);
    };
    audio.onloadedmetadata = () => {
      window.clearTimeout(timer);
      finish(true);
    };
    audio.onerror = () => {
      window.clearTimeout(timer);
      void inspectFailure();
    };
    audio.load();
  };

  // Run Check My Exam
  const handleRunCheck = () => {
    const report = checkExamDraft(draft, failedAudioIds);
    setCheckReport(report);
  };

  // Finish -> checks YouTube videos still work + Red issues first, marks exam `ready`
  const handleFinishExam = async () => {
    const nextFailed = new Set(failedAudioIds);
    const ytAssets = draft.audioAssets.filter((a) => isYouTubeAudioAsset(a));
    if (ytAssets.length > 0) {
      for (const yt of ytAssets) {
        setAudioTestStatus((prev) => ({ ...prev, [yt.id]: 'testing' }));
        const ok = await checkYouTubeVideoStillWorks(yt);
        setAudioTestStatus((prev) => ({ ...prev, [yt.id]: ok ? 'ok' : 'failed' }));
        if (ok) nextFailed.delete(yt.id);
        else nextFailed.add(yt.id);
      }
    }
    const report = checkExamDraft(draft, nextFailed);
    if (!report.canFinish) {
      setCheckReport(report);
      return;
    }
    const readyDraft: ExamStudioDraft = { ...draft, status: 'ready' };
    setDraft(readyDraft);
    const ok = await persistToFirestore(readyDraft);
    if (ok) {
      setSaveMessage(
        isMy ? 'စာမေးပွဲ အဆင်သင့်ဖြစ်ပါပြီ (Ready)' : 'Exam marked Ready to assign!'
      );
    }
  };

  // Copy locked exam so teacher can edit a new draft copy
  const handleMakeCopyOfLocked = async () => {
    setCopyingLocked(true);
    try {
      const copied = await duplicateExamInFirestore({
        sourceExamId: draft.id,
        actorUid,
        teacherIds: [actorUid],
        isOwnerOrAdmin,
      });
      onOpenCopiedDraft(copied.draft, copied.packed.chunks);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Could not make a copy.');
    } finally {
      setCopyingLocked(false);
    }
  };

  // Question Bank unit loader (20 at a time)
  const levelMatchIds = useMemo(() => {
    const found = levels.find(
      (l) =>
        l.id.toLowerCase() === draft.levelId.toLowerCase() ||
        l.code.toLowerCase() === draft.levelId.toLowerCase()
    );
    return found ? Array.from(new Set([found.id, found.code])) : [draft.levelId];
  }, [levels, draft.levelId]);

  const handleLoadBankUnit = async (loadMore = false) => {
    setBankLoading(true);
    try {
      const res = await loadQuestionBankByLevelUnit({
        levelIds: levelMatchIds,
        unitNumber: bankUnitNum,
        pageSize: 20,
        lastDoc: loadMore ? bankLastDoc : null,
      });
      setBankItems((prev) => (loadMore ? [...prev, ...res.items] : res.items));
      setBankLastDoc(res.lastDoc);
      setBankHasMore(res.hasMore);
      setBankLoadedOnce(true);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Could not load Question Bank.');
    } finally {
      setBankLoading(false);
    }
  };

  const existingBankIds = useMemo(() => {
    const set = new Set<string>();
    Object.values(draft.answersByQuestionId).forEach((k) => {
      if (k.bankQuestionId) set.add(k.bankQuestionId);
    });
    return set;
  }, [draft.answersByQuestionId]);

  const existingPromptNormalized = useMemo(() => {
    const set = new Set<string>();
    draft.items.forEach((i) => set.add(i.prompt.trim().toLowerCase()));
    return set;
  }, [draft.items]);

  const handleAddSelectedFromBank = () => {
    if (!activePart || bankPickedIds.length === 0) return;
    const picked = bankItems.filter((b) => bankPickedIds.includes(b.id));
    const addedItems: ExamStudentItem[] = [];
    const addedKeys: Record<string, ExamQuestionKeyEntry> = {};
    let idxOffset = draft.items.length + 1;
    for (const bk of picked) {
      if (
        existingBankIds.has(bk.id) ||
        existingPromptNormalized.has((bk.prompt || '').trim().toLowerCase())
      ) {
        continue;
      }
      const conv = convertBankItemToExamQuestion({
        bankItem: bk,
        partNumber: activePart.partNumber,
        partCode: activePart.code,
        orderIndex: idxOffset,
      });
      if (conv) {
        addedItems.push(conv.item);
        addedKeys[conv.item.id] = conv.keyEntry;
        idxOffset += 1;
      }
    }
    if (addedItems.length > 0) {
      updateDraft((prev) => ({
        ...prev,
        items: [...prev.items, ...addedItems],
        answersByQuestionId: { ...prev.answersByQuestionId, ...addedKeys },
      }));
    }
    setBankPickedIds([]);
    setShowBankModal(false);
  };

  // Active item shown in the Right Live Student Preview pane
  const previewItem: ExamStudentItem | null = useMemo(() => {
    if (editingMode !== 'none' && liveFormPreview) return liveFormPreview.item;
    if (selectedQuestionId) {
      return draft.items.find((i) => i.id === selectedQuestionId) || itemsInSelectedPart[0] || null;
    }
    return itemsInSelectedPart[0] || null;
  }, [editingMode, liveFormPreview, selectedQuestionId, draft.items, itemsInSelectedPart]);

  const previewPassage = useMemo(
    () =>
      previewItem?.passageId
        ? draft.passages.find((p) => p.id === previewItem.passageId)
        : undefined,
    [previewItem?.passageId, draft.passages]
  );

  const previewAudio = useMemo(
    () =>
      previewItem?.audioId
        ? draft.audioAssets.find((a) => a.id === previewItem.audioId)
        : undefined,
    [previewItem?.audioId, draft.audioAssets]
  );

  const previewEssayTopic = useMemo(
    () => (previewItem?.type === 'essay' ? draft.essayTopics[0] : undefined),
    [previewItem?.type, draft.essayTopics]
  );

  const handleExitClick = async () => {
    if (dirty && !isLocked) {
      await persistToFirestore();
    }
    onExit(draftRef.current);
  };

  return (
    <div className="space-y-4">
      {/* TOP BAR */}
      <div className="bg-white dark:bg-slate-900 border border-stone-200 dark:border-slate-700 rounded-lg p-3.5 sm:p-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5 min-w-0 flex-1">
          <button
            type="button"
            onClick={() => void handleExitClick()}
            className="inline-flex items-center gap-1.5 px-3 py-2 border border-stone-300 dark:border-slate-600 rounded-md text-xs font-medium text-stone-700 dark:text-slate-200 hover:bg-stone-50 dark:hover:bg-slate-800 min-h-[40px] shrink-0"
          >
            <ArrowLeft className="w-4 h-4" />
            {isMy ? 'နောက်သို့' : 'Back'}
          </button>
          <div className="min-w-0 flex-1">
            <input
              type="text"
              disabled={isLocked}
              value={draft.title}
              onChange={(e) => updateDraft((prev) => ({ ...prev, title: e.target.value }))}
              className="w-full text-base sm:text-lg font-semibold text-stone-900 dark:text-slate-100 bg-transparent border-b border-transparent hover:border-stone-300 focus:border-rose-800 focus:outline-none truncate"
              aria-label="Exam title"
            />
            <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-xs text-stone-500 dark:text-slate-400 tabular-nums mt-0.5">
              <span>
                {draft.items.length} of {plannedTotalQuestions} {isMy ? 'မေးခွန်း' : 'questions'}
              </span>
              <span>·</span>
              <span>
                {actualTotalPoints} {isMy ? 'မှတ်' : 'points'}
              </span>
              <span>·</span>
              <span>
                {draft.durationMinutes} {isMy ? 'မိနစ်' : 'min'}
              </span>
              <span>·</span>
              <span
                className={
                  dirty
                    ? 'text-amber-700 dark:text-amber-300 font-medium'
                    : 'text-emerald-700 dark:text-emerald-300 font-medium'
                }
              >
                {saving
                  ? isMy
                    ? 'သိမ်းနေသည်...'
                    : 'Saving...'
                  : dirty
                    ? isMy
                      ? 'မသိမ်းရသေးပါ'
                      : 'Not saved'
                    : saveMessage || (isMy ? 'သိမ်းပြီး' : 'Saved')}
              </span>
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {!isLocked && (
            <button
              type="button"
              disabled={saving}
              onClick={() => void persistToFirestore()}
              className="inline-flex items-center gap-1.5 px-3 py-2 border border-stone-300 dark:border-slate-600 rounded-md text-xs font-medium text-stone-800 dark:text-slate-200 hover:bg-stone-50 dark:hover:bg-slate-800 min-h-[40px]"
            >
              <Save className="w-3.5 h-3.5" />
              {isMy ? 'သိမ်းမည်' : 'Save'}
            </button>
          )}
          <button
            type="button"
            onClick={handleRunCheck}
            className="inline-flex items-center gap-1.5 px-3 py-2 border border-stone-300 dark:border-slate-600 rounded-md text-xs font-medium text-stone-800 dark:text-slate-200 hover:bg-stone-50 dark:hover:bg-slate-800 min-h-[40px]"
          >
            <ShieldCheck className="w-3.5 h-3.5" />
            {isMy ? 'စစ်ဆေးမည်' : 'Check'}
          </button>
          <button
            type="button"
            onClick={() => onOpenPreview(draft)}
            className="inline-flex items-center gap-1.5 px-3 py-2 border border-stone-300 dark:border-slate-600 rounded-md text-xs font-medium text-stone-800 dark:text-slate-200 hover:bg-stone-50 dark:hover:bg-slate-800 min-h-[40px]"
          >
            <Eye className="w-3.5 h-3.5" />
            {isMy ? 'ကျောင်းသားလို ကြည့်မည်' : 'Preview'}
          </button>
          {!isLocked && (
            <button
              type="button"
              disabled={saving}
              onClick={() => void handleFinishExam()}
              className="inline-flex items-center gap-1.5 px-4 py-2 bg-rose-800 hover:bg-rose-900 text-white rounded-md text-xs font-medium min-h-[40px]"
            >
              <CheckCircle2 className="w-3.5 h-3.5" />
              {isMy ? 'အပြီးသတ်မည်' : 'Finish'}
            </button>
          )}
        </div>
      </div>

      {/* LOCKED BANNER (if any student has started) */}
      {isLocked && (
        <div className="p-4 border border-amber-300 dark:border-amber-700 bg-amber-50 dark:bg-amber-950/40 rounded-lg flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2 text-sm text-amber-950 dark:text-amber-100">
            <Lock className="w-4 h-4 shrink-0" />
            <span>
              {isMy
                ? 'ကျောင်းသားတစ်ဦး စဖြေပြီးပါပြီ။ ပြင်ဆင်လိုပါက မိတ္တူကူး၍ ပြင်ပါ။'
                : 'A student has started. Make a copy to change it.'}
            </span>
          </div>
          <button
            type="button"
            disabled={copyingLocked}
            onClick={() => void handleMakeCopyOfLocked()}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-rose-800 hover:bg-rose-900 text-white rounded-md text-xs font-medium min-h-[40px]"
          >
            <Copy className="w-3.5 h-3.5" />
            {copyingLocked
              ? isMy
                ? 'ကူးနေသည်...'
                : 'Copying...'
              : isMy
                ? 'မိတ္တူကူးမည်'
                : 'Make a copy'}
          </button>
        </div>
      )}

      {/* LOCAL DRAFT RECOVERY BANNER */}
      {localRecovery && !isLocked && (
        <div className="p-3.5 border border-sky-300 dark:border-sky-700 bg-sky-50 dark:bg-sky-950/40 rounded-lg flex flex-wrap items-center justify-between gap-3 text-sm">
          <span className="text-sky-950 dark:text-sky-100">
            {isMy
              ? `သိမ်းမပြီးသေးသော မူကြမ်း (${new Date(localRecovery.savedAtMs).toLocaleTimeString()}) ရှိနေပါသည်။ ဆက်လုပ်မလား။`
              : `Continue your last draft? (Unsaved changes from ${new Date(
                  localRecovery.savedAtMs
                ).toLocaleTimeString()})`}
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => {
                setDraft(localRecovery.draft);
                setDirty(true);
                setLocalRecovery(null);
              }}
              className="px-3 py-1.5 bg-sky-800 text-white rounded text-xs font-medium min-h-[36px]"
            >
              {isMy ? 'မူကြမ်း ပြန်ဖွင့်မည်' : 'Continue draft'}
            </button>
            <button
              type="button"
              onClick={() => {
                clearLocalStudioDraft(draft.id);
                setLocalRecovery(null);
              }}
              className="px-3 py-1.5 border border-sky-400 text-sky-900 dark:text-sky-200 rounded text-xs font-medium min-h-[36px]"
            >
              {isMy ? 'ဖယ်ရှားမည်' : 'Discard'}
            </button>
          </div>
        </div>
      )}

      {/* ERROR / UNDO BANNERS */}
      {errorMsg && (
        <div className="p-3.5 border border-rose-300 dark:border-rose-700 bg-rose-50 dark:bg-rose-950/40 rounded-lg text-sm text-rose-900 dark:text-rose-200 flex items-center justify-between gap-2">
          <span>{errorMsg}</span>
          <button type="button" onClick={() => setErrorMsg(null)} className="text-xs underline">
            Dismiss
          </button>
        </div>
      )}
      {undoDeleteState && (
        <div className="p-3 border border-stone-300 dark:border-slate-600 bg-stone-50 dark:bg-slate-800 rounded-lg text-sm flex items-center justify-between gap-3">
          <span className="text-stone-800 dark:text-slate-100">{undoDeleteState.label}</span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleUndoDelete}
              className="inline-flex items-center gap-1 px-3 py-1.5 bg-rose-800 text-white rounded text-xs font-medium"
            >
              <Undo2 className="w-3.5 h-3.5" />
              {isMy ? 'ပြန်ယူမည်' : 'Undo'}
            </button>
            <button
              type="button"
              onClick={() => setUndoDeleteState(null)}
              className="text-xs text-stone-500 underline"
            >
              {isMy ? 'ပိတ်' : 'Close'}
            </button>
          </div>
        </div>
      )}

      {/* PHONE STEP BAR (< md ONLY) */}
      <div className="flex md:hidden items-center justify-between gap-2 bg-stone-100 dark:bg-slate-800 p-1.5 rounded-lg">
        {(
          [
            { id: 'parts', label: isMy ? '၁. အပိုင်းများ' : '1. Parts' },
            { id: 'questions', label: isMy ? '၂. မေးခွန်းများ' : '2. Questions' },
            { id: 'detail', label: isMy ? '၃. ပြင်/ကြည့်' : '3. Edit / Preview' },
          ] as const
        ).map((s) => (
          <button
            key={s.id}
            type="button"
            onClick={() => setPhoneStep(s.id)}
            className={`flex-1 py-2 px-2 rounded-md text-xs font-medium min-h-[40px] ${
              phoneStep === s.id
                ? 'bg-white dark:bg-slate-900 text-rose-900 dark:text-rose-200 shadow-sm'
                : 'text-stone-600 dark:text-slate-300'
            }`}
          >
            {s.label}
          </button>
        ))}
      </div>

      {/* 3-PANE DESKTOP / IPAD LAYOUT (Single active screen on phone) */}
      <div className="grid grid-cols-1 md:grid-cols-12 gap-4 items-start">
        {/* LEFT PANE: PARTS */}
        <aside
          className={`md:col-span-3 space-y-3 ${
            phoneStep === 'parts' ? 'block' : 'hidden md:block'
          }`}
        >
          <div className="bg-white dark:bg-slate-900 border border-stone-200 dark:border-slate-700 rounded-lg p-3.5 space-y-2.5">
            <div className="flex items-center justify-between">
              <h2 className="text-xs font-semibold uppercase tracking-wider text-stone-500 dark:text-slate-400">
                {isMy ? 'စာမေးပွဲ အပိုင်းများ' : 'Parts'}
              </h2>
              {!isLocked && draft.blueprint.length < 12 && (
                <button
                  type="button"
                  onClick={() => setAddingPart((v) => !v)}
                  className="inline-flex items-center gap-1 text-xs font-medium text-rose-800 dark:text-rose-300 hover:underline"
                >
                  <Plus className="w-3.5 h-3.5" />
                  {isMy ? 'ထပ်ထည့်' : 'Add'}
                </button>
              )}
            </div>

            {addingPart && !isLocked && (
              <div className="p-2.5 border border-stone-200 dark:border-slate-700 rounded-md space-y-2 bg-stone-50 dark:bg-slate-800/60">
                <input
                  type="text"
                  value={newPartTitle}
                  onChange={(e) => setNewPartTitle(e.target.value)}
                  placeholder="Part title (e.g. Grammar)"
                  className="w-full px-2.5 py-1.5 border border-stone-300 dark:border-slate-600 rounded text-xs bg-white dark:bg-slate-800"
                />
                <div className="grid grid-cols-2 gap-1.5">
                  <select
                    value={newPartCode}
                    onChange={(e) => setNewPartCode(e.target.value as ExamPartCode)}
                    className="px-2 py-1.5 border border-stone-300 dark:border-slate-600 rounded text-xs bg-white dark:bg-slate-800"
                  >
                    {PART_CODES.map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  </select>
                  <input
                    type="number"
                    min={1}
                    max={50}
                    value={newPartCount}
                    onChange={(e) => setNewPartCount(Math.max(1, Number(e.target.value) || 1))}
                    className="px-2 py-1.5 border border-stone-300 dark:border-slate-600 rounded text-xs bg-white dark:bg-slate-800 tabular-nums"
                  />
                </div>
                <div className="flex justify-end gap-1.5">
                  <button
                    type="button"
                    onClick={() => setAddingPart(false)}
                    className="px-2 py-1 text-xs text-stone-600"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      const nextNo = draft.blueprint.length + 1;
                      updateDraft((prev) => ({
                        ...prev,
                        blueprint: [
                          ...prev.blueprint,
                          {
                            partNumber: nextNo,
                            code: newPartCode,
                            title: newPartTitle.trim() || `Part ${nextNo}`,
                            itemCount: newPartCount,
                            points: newPartCode === 'Essay' ? 10 : newPartCount,
                            addedCount: 0,
                          },
                        ],
                      }));
                      setSelectedPartNo(nextNo);
                      setNewPartTitle('');
                      setAddingPart(false);
                    }}
                    className="px-2.5 py-1 bg-rose-800 text-white rounded text-xs font-medium"
                  >
                    Add part
                  </button>
                </div>
              </div>
            )}

            <div className="space-y-1.5">
              {draft.blueprint.map((bp, idx) => {
                const countInPart = draft.items.filter((i) => i.partNumber === bp.partNumber).length;
                const active = bp.partNumber === activePart?.partNumber;
                const isEditingThisPart = editingPartNo === bp.partNumber;
                return (
                  <div
                    key={bp.partNumber}
                    draggable={!isLocked}
                    onDragStart={() => setDragPartIndex(idx)}
                    onDragOver={(e) => e.preventDefault()}
                    onDrop={() => {
                      if (dragPartIndex !== null) movePart(dragPartIndex, idx);
                      setDragPartIndex(null);
                    }}
                    className={`rounded-md border p-2.5 transition-colors ${
                      active
                        ? 'border-rose-800 bg-rose-50/70 dark:bg-rose-950/40 dark:border-rose-400'
                        : 'border-stone-200 dark:border-slate-700 hover:bg-stone-50 dark:hover:bg-slate-800/50'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-1.5">
                      <button
                        type="button"
                        onClick={() => handleSelectPart(bp.partNumber)}
                        className="flex items-center gap-2 text-left min-w-0 flex-1"
                      >
                        {!isLocked && (
                          <GripVertical className="w-3.5 h-3.5 text-stone-400 shrink-0" />
                        )}
                        <div className="min-w-0">
                          <div className="text-sm font-medium text-stone-900 dark:text-slate-100 truncate">
                            {bp.title}
                          </div>
                          <div className="text-xs text-stone-500 dark:text-slate-400 tabular-nums">
                            {bp.code} · {countInPart}/{bp.itemCount}
                          </div>
                        </div>
                      </button>
                      {!isLocked && (
                        <div className="flex items-center gap-0.5 shrink-0">
                          <button
                            type="button"
                            disabled={idx === 0}
                            onClick={() => movePart(idx, idx - 1)}
                            className="p-1 text-stone-400 hover:text-stone-800 disabled:opacity-30"
                            title="Move up"
                          >
                            <ArrowUp className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            disabled={idx === draft.blueprint.length - 1}
                            onClick={() => movePart(idx, idx + 1)}
                            className="p-1 text-stone-400 hover:text-stone-800 disabled:opacity-30"
                            title="Move down"
                          >
                            <ArrowDown className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              setEditingPartNo(isEditingThisPart ? null : bp.partNumber)
                            }
                            className="p-1 text-stone-400 hover:text-stone-800"
                            title="Edit part"
                          >
                            <Pencil className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      )}
                    </div>

                    {isEditingThisPart && !isLocked && (
                      <div className="mt-2 pt-2 border-t border-stone-200 dark:border-slate-700 space-y-1.5">
                        <input
                          type="text"
                          value={bp.title}
                          onChange={(e) =>
                            updateDraft((prev) => ({
                              ...prev,
                              blueprint: prev.blueprint.map((p) =>
                                p.partNumber === bp.partNumber
                                  ? { ...p, title: e.target.value }
                                  : p
                              ),
                            }))
                          }
                          className="w-full px-2 py-1 border border-stone-300 dark:border-slate-600 rounded text-xs bg-white dark:bg-slate-800"
                        />
                        <div className="flex items-center gap-1.5 text-xs">
                          <span className="text-stone-500">Target:</span>
                          <input
                            type="number"
                            min={1}
                            max={100}
                            value={bp.itemCount}
                            onChange={(e) =>
                              updateDraft((prev) => ({
                                ...prev,
                                blueprint: prev.blueprint.map((p) =>
                                  p.partNumber === bp.partNumber
                                    ? { ...p, itemCount: Math.max(1, Number(e.target.value) || 1) }
                                    : p
                                ),
                              }))
                            }
                            className="w-16 px-2 py-1 border border-stone-300 dark:border-slate-600 rounded text-xs bg-white dark:bg-slate-800 tabular-nums"
                          />
                          {draft.blueprint.length > 1 && countInPart === 0 && (
                            <button
                              type="button"
                              onClick={() => {
                                updateDraft((prev) => {
                                  const next = prev.blueprint
                                    .filter((p) => p.partNumber !== bp.partNumber)
                                    .map((p, i) => ({ ...p, partNumber: i + 1 }));
                                  return { ...prev, blueprint: next };
                                });
                                setEditingPartNo(null);
                                setSelectedPartNo(1);
                              }}
                              className="ml-auto text-rose-700 hover:underline"
                            >
                              Delete
                            </button>
                          )}
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>

            {/* Fast add shortcuts */}
            {!isLocked && (
              <div className="pt-2 border-t border-stone-200 dark:border-slate-700 space-y-1.5">
                <button
                  type="button"
                  onClick={() => onOpenImport(draft)}
                  className="w-full inline-flex items-center justify-center gap-2 px-3 py-2 border border-stone-300 dark:border-slate-600 rounded-md text-xs font-medium text-stone-700 dark:text-slate-200 hover:bg-stone-50 dark:hover:bg-slate-800 min-h-[40px]"
                >
                  <FileSpreadsheet className="w-3.5 h-3.5" />
                  {isMy ? 'ဖိုင်မှ ထည့်မည် (CSV/Excel)' : 'Import from file'}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setShowBankModal(true);
                    setBankPickedIds([]);
                    if (!bankLoadedOnce) void handleLoadBankUnit(false);
                  }}
                  className="w-full inline-flex items-center justify-center gap-2 px-3 py-2 border border-stone-300 dark:border-slate-600 rounded-md text-xs font-medium text-stone-700 dark:text-slate-200 hover:bg-stone-50 dark:hover:bg-slate-800 min-h-[40px]"
                >
                  <Database className="w-3.5 h-3.5" />
                  {isMy ? 'မေးခွန်းဘဏ်မှ ယူမည်' : 'Add from Question Bank'}
                </button>
              </div>
            )}

            {/* Phone Next button */}
            <button
              type="button"
              onClick={() => setPhoneStep('questions')}
              className="md:hidden w-full inline-flex items-center justify-center gap-1.5 py-2.5 bg-rose-800 text-white rounded-md text-sm font-medium min-h-[44px]"
            >
              {isMy ? 'မေးခွန်းများကြည့်ရန်' : 'Next: Questions'}
              <ArrowRight className="w-4 h-4" />
            </button>
          </div>
        </aside>

        {/* MIDDLE PANE: QUESTIONS & MEDIA IN SELECTED PART */}
        <section
          className={`md:col-span-5 space-y-3 ${
            phoneStep === 'questions' || (phoneStep === 'detail' && editingMode !== 'none')
              ? 'block'
              : 'hidden md:block'
          }`}
        >
          {activePart && (
            <div className="bg-white dark:bg-slate-900 border border-stone-200 dark:border-slate-700 rounded-lg p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="text-base font-semibold text-stone-900 dark:text-slate-100">
                    Part {activePart.partNumber}: {activePart.title}
                  </h2>
                  <p className="text-xs text-stone-500 dark:text-slate-400 tabular-nums">
                    {itemsInSelectedPart.length} of {activePart.itemCount}{' '}
                    {isMy ? 'မေးခွန်း ထည့်ပြီး' : 'questions added'}
                  </p>
                </div>
                {!isLocked && editingMode === 'none' && (
                  <button
                    type="button"
                    onClick={() => {
                      setEditingMode('add');
                      setSelectedQuestionId(null);
                      setPhoneStep('detail');
                    }}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-rose-800 hover:bg-rose-900 text-white rounded-md text-xs font-medium min-h-[40px]"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    {isMy ? 'မေးခွန်း ထည့်မည်' : 'Add question'}
                  </button>
                )}
              </div>

              {/* READING PASSAGES MANAGER (for Reading part) */}
              {activePart.code === 'R' && (
                <div className="p-3 rounded-md bg-stone-50 dark:bg-slate-800/50 border border-stone-200 dark:border-slate-700 space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-stone-700 dark:text-slate-200">
                      <BookOpen className="w-3.5 h-3.5" />
                      {isMy ? `စာဖတ်စာပိုဒ်များ (${draft.passages.length})` : `Reading texts (${draft.passages.length})`}
                    </span>
                    {!isLocked && (
                      <button
                        type="button"
                        onClick={() => {
                          setEditingPassageId(null);
                          setPassageTitle('');
                          setPassageBody('');
                          setShowPassageEditor((v) => !v);
                        }}
                        className="text-xs font-medium text-rose-800 dark:text-rose-300 hover:underline"
                      >
                        + {isMy ? 'စာပိုဒ် ထည့်မည်' : 'Add text'}
                      </button>
                    )}
                  </div>
                  {draft.passages.map((p) => (
                    <div
                      key={p.id}
                      className="flex items-center justify-between gap-2 text-xs bg-white dark:bg-slate-900 border border-stone-200 dark:border-slate-700 rounded px-2.5 py-1.5"
                    >
                      <span className="font-medium truncate">{p.title}</span>
                      {!isLocked && (
                        <div className="flex items-center gap-2 shrink-0">
                          <button
                            type="button"
                            onClick={() => {
                              setEditingPassageId(p.id);
                              setPassageTitle(p.title);
                              setPassageBody(p.body);
                              setShowPassageEditor(true);
                            }}
                            className="text-stone-600 hover:underline"
                          >
                            Edit
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              updateDraft((prev) => ({
                                ...prev,
                                passages: prev.passages.filter((x) => x.id !== p.id),
                              }))
                            }
                            className="text-rose-700 hover:underline"
                          >
                            Delete
                          </button>
                        </div>
                      )}
                    </div>
                  ))}
                  {showPassageEditor && !isLocked && (
                    <div className="space-y-2 pt-2 border-t border-stone-200 dark:border-slate-700">
                      <input
                        type="text"
                        value={passageTitle}
                        onChange={(e) => setPassageTitle(e.target.value)}
                        placeholder="Reading text title"
                        className="w-full px-2.5 py-1.5 border border-stone-300 dark:border-slate-600 rounded text-xs bg-white dark:bg-slate-800"
                      />
                      <textarea
                        rows={5}
                        value={passageBody}
                        onChange={(e) => setPassageBody(e.target.value)}
                        placeholder="Write the reading passage once here, then link questions to it..."
                        className="w-full px-2.5 py-1.5 border border-stone-300 dark:border-slate-600 rounded text-xs bg-white dark:bg-slate-800"
                      />
                      <div className="flex justify-end gap-2">
                        <button
                          type="button"
                          onClick={() => setShowPassageEditor(false)}
                          className="text-xs text-stone-600"
                        >
                          Cancel
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            if (!passageBody.trim()) return;
                            const id = editingPassageId || makeOpaqueToken('pas');
                            const nextObj: ExamReadingPassage = {
                              id,
                              title: passageTitle.trim() || 'Reading passage',
                              partNumber: activePart.partNumber,
                              body: passageBody.trim(),
                            };
                            updateDraft((prev) => ({
                              ...prev,
                              passages: editingPassageId
                                ? prev.passages.map((x) => (x.id === id ? nextObj : x))
                                : [...prev.passages, nextObj],
                            }));
                            setShowPassageEditor(false);
                          }}
                          className="px-3 py-1 bg-rose-800 text-white rounded text-xs font-medium"
                        >
                          Save text
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              )}

              {/* LISTENING AUDIO MANAGER (for Listening part) */}
              {activePart.code === 'L' && (
                <div className="p-3 rounded-md bg-stone-50 dark:bg-slate-800/50 border border-stone-200 dark:border-slate-700 space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-stone-700 dark:text-slate-200">
                      <Headphones className="w-3.5 h-3.5" />
                      {isMy ? `နားထောင်ရန် အသံဖိုင်များ (${draft.audioAssets.length})` : `Listening audio (${draft.audioAssets.length})`}
                    </span>
                    {!isLocked && (
                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          onClick={() => setShowYouTubeModal(true)}
                          className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-rose-900 text-white text-xs font-medium hover:bg-rose-800"
                        >
                          <Youtube className="w-3.5 h-3.5" />
                          Make questions from YouTube
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setEditingAudioId(null);
                            setAudioTitle('');
                            setAudioUrl('');
                            setAudioMaxPlays(2);
                            setAudioTranscript('');
                            setShowAudioEditor((v) => !v);
                          }}
                          className="text-xs font-medium text-rose-800 dark:text-rose-300 hover:underline"
                        >
                          + {isMy ? 'အသံဖိုင် ထည့်မည်' : 'Add MP3 audio'}
                        </button>
                      </div>
                    )}
                  </div>
                  {draft.audioAssets.map((a) => {
                    const st = audioTestStatus[a.id] || 'idle';
                    const isYt = isYouTubeAudioAsset(a);
                    const ytMeta = isYt ? resolveYouTubeAssetMeta(a) : null;
                    return (
                      <div
                        key={a.id}
                        className="flex flex-wrap items-center justify-between gap-2 text-xs bg-white dark:bg-slate-900 border border-stone-200 dark:border-slate-700 rounded px-2.5 py-2"
                      >
                        <div className="min-w-0">
                          <div className="font-medium truncate flex items-center gap-1.5">
                            {isYt && <Youtube className="w-3.5 h-3.5 text-rose-700 shrink-0" />}
                            <span>{a.title}</span>
                          </div>
                          <div className="text-[11px] text-stone-500">
                            Max plays: {a.maxPlays} ·{' '}
                            {isYt && ytMeta
                              ? `YouTube clip ${formatMmSs(ytMeta.startSeconds)}–${ytMeta.endSeconds !== undefined ? formatMmSs(ytMeta.endSeconds) : 'end'} · No transcript required`
                              : draft.audioTranscripts[a.id]
                                ? 'Transcript saved (teacher-only)'
                                : 'No transcript'}
                          </div>
                          {st === 'failed' && audioTestError[a.id] && (
                            <div className="text-[11px] text-rose-700 dark:text-rose-300 mt-0.5">
                              {audioTestError[a.id]}
                            </div>
                          )}
                        </div>
                        <div className="flex items-center gap-2 shrink-0">
                          <button
                            type="button"
                            onClick={() => handleTestAudio(a)}
                            className={`inline-flex items-center gap-1 px-2 py-1 rounded border text-[11px] font-medium ${
                              st === 'ok'
                                ? 'border-emerald-600 text-emerald-700 dark:text-emerald-300'
                                : st === 'failed'
                                  ? 'border-rose-600 text-rose-700 dark:text-rose-300'
                                  : 'border-stone-300 dark:border-slate-600 text-stone-700 dark:text-slate-200'
                            }`}
                          >
                            <Volume2 className="w-3 h-3" />
                            {st === 'testing'
                              ? 'Testing...'
                              : st === 'ok'
                                ? 'Audio OK'
                                : st === 'failed'
                                  ? 'Link failed'
                                  : 'Test audio'}
                          </button>
                          {!isLocked && (
                            <>
                              <button
                                type="button"
                                onClick={() => {
                                  setEditingAudioId(a.id);
                                  setAudioTitle(a.title);
                                  setAudioUrl(a.url || '');
                                  setAudioMaxPlays(a.maxPlays || 2);
                                  setAudioTranscript(draft.audioTranscripts[a.id] || '');
                                  setShowAudioEditor(true);
                                }}
                                className="text-stone-600 hover:underline"
                              >
                                Edit
                              </button>
                              <button
                                type="button"
                                onClick={() =>
                                  updateDraft((prev) => {
                                    const nextTr = { ...prev.audioTranscripts };
                                    delete nextTr[a.id];
                                    return {
                                      ...prev,
                                      audioAssets: prev.audioAssets.filter((x) => x.id !== a.id),
                                      audioTranscripts: nextTr,
                                    };
                                  })
                                }
                                className="text-rose-700 hover:underline"
                              >
                                Delete
                              </button>
                            </>
                          )}
                        </div>
                      </div>
                    );
                  })}
                  {showAudioEditor && !isLocked && (
                    <div className="space-y-2 pt-2 border-t border-stone-200 dark:border-slate-700">
                      <input
                        type="text"
                        value={audioTitle}
                        onChange={(e) => setAudioTitle(e.target.value)}
                        placeholder="Recording title (e.g. Track 1 · At the station)"
                        className="w-full px-2.5 py-1.5 border border-stone-300 dark:border-slate-600 rounded text-xs bg-white dark:bg-slate-800"
                      />
                      <input
                        type="url"
                        value={audioUrl}
                        onChange={(e) => setAudioUrl(e.target.value)}
                        placeholder="https://... (MP3 / audio link or Google Drive link)"
                        className="w-full px-2.5 py-1.5 border border-stone-300 dark:border-slate-600 rounded text-xs bg-white dark:bg-slate-800"
                      />
                      <div className="flex items-center gap-2 text-xs">
                        <label className="text-stone-600 dark:text-slate-300">Max plays:</label>
                        <input
                          type="number"
                          min={1}
                          max={5}
                          value={audioMaxPlays}
                          onChange={(e) =>
                            setAudioMaxPlays(Math.min(5, Math.max(1, Number(e.target.value) || 2)))
                          }
                          className="w-16 px-2 py-1 border border-stone-300 dark:border-slate-600 rounded text-xs bg-white dark:bg-slate-800 tabular-nums"
                        />
                      </div>
                      <textarea
                        rows={3}
                        value={audioTranscript}
                        onChange={(e) => setAudioTranscript(e.target.value)}
                        placeholder="Transcript (teacher-only — stored only in answer key, never sent to students)"
                        className="w-full px-2.5 py-1.5 border border-stone-300 dark:border-slate-600 rounded text-xs bg-white dark:bg-slate-800"
                      />
                      <div className="flex justify-end gap-2">
                        <button
                          type="button"
                          onClick={() => setShowAudioEditor(false)}
                          className="text-xs text-stone-600"
                        >
                          Cancel
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            if (!audioUrl.trim()) return;
                            const id = editingAudioId || makeOpaqueToken('aud');
                            const nextObj: ExamAudioAsset = {
                              id,
                              title: audioTitle.trim() || 'Listening track',
                              partNumber: activePart.partNumber,
                              sourceType: 'mp3_url',
                              url: audioUrl.trim(),
                              maxPlays: audioMaxPlays,
                            };
                            updateDraft((prev) => ({
                              ...prev,
                              audioAssets: editingAudioId
                                ? prev.audioAssets.map((x) => (x.id === id ? nextObj : x))
                                : [...prev.audioAssets, nextObj],
                              audioTranscripts: {
                                ...prev.audioTranscripts,
                                [id]: audioTranscript.trim(),
                              },
                            }));
                            setShowAudioEditor(false);
                          }}
                          className="px-3 py-1 bg-rose-800 text-white rounded text-xs font-medium"
                        >
                          Save audio
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              )}

              {/* INLINE QUESTION FORM (when Adding or Editing) */}
              {editingMode !== 'none' && !isLocked ? (
                <ExamQuestionForm
                  key={editingMode === 'edit' ? selectedQuestionId : `add_${draft.items.length}`}
                  part={activePart}
                  initialItem={
                    editingMode === 'edit'
                      ? draft.items.find((i) => i.id === selectedQuestionId) || null
                      : null
                  }
                  initialKey={
                    editingMode === 'edit' && selectedQuestionId
                      ? draft.answersByQuestionId[selectedQuestionId] || null
                      : null
                  }
                  defaultType={rememberedDefaults.type}
                  defaultUnit={rememberedDefaults.unit}
                  defaultPoints={rememberedDefaults.points}
                  passages={draft.passages}
                  audioAssets={draft.audioAssets}
                  essayTopics={draft.essayTopics}
                  onChangeEssayTopics={handleChangeEssayTopics}
                  onLivePreview={handleLivePreview}
                  onSave={handleSaveQuestion}
                  onCancel={handleCancelQuestionForm}
                />
              ) : (
                <>
                  {/* BULK ACTIONS BAR */}
                  {bulkSelectedIds.length > 0 && !isLocked && (
                    <div className="p-2.5 rounded-md bg-stone-100 dark:bg-slate-800 border border-stone-200 dark:border-slate-700 space-y-2 text-xs">
                      <div className="flex items-center justify-between">
                        <span className="font-semibold">
                          {bulkSelectedIds.length} selected
                        </span>
                        <button
                          type="button"
                          onClick={() => handleDeleteQuestions(bulkSelectedIds)}
                          className="text-rose-700 font-medium hover:underline"
                        >
                          Delete selected
                        </button>
                      </div>
                      <div className="grid grid-cols-3 gap-1.5">
                        <input
                          type="text"
                          value={bulkUnit}
                          onChange={(e) => setBulkUnit(e.target.value)}
                          placeholder="Unit"
                          className="px-2 py-1 border border-stone-300 dark:border-slate-600 rounded bg-white dark:bg-slate-900"
                        />
                        <input
                          type="number"
                          min={1}
                          max={20}
                          value={bulkPoints}
                          onChange={(e) => setBulkPoints(e.target.value)}
                          placeholder="Points"
                          className="px-2 py-1 border border-stone-300 dark:border-slate-600 rounded bg-white dark:bg-slate-900"
                        />
                        <select
                          value={bulkDifficulty}
                          onChange={(e) =>
                            setBulkDifficulty(
                              e.target.value as '' | 'easy' | 'medium' | 'hard'
                            )
                          }
                          className="px-2 py-1 border border-stone-300 dark:border-slate-600 rounded bg-white dark:bg-slate-900"
                        >
                          <option value="">Difficulty</option>
                          <option value="easy">Easy</option>
                          <option value="medium">Medium</option>
                          <option value="hard">Hard</option>
                        </select>
                      </div>
                      <button
                        type="button"
                        onClick={handleApplyBulkEdit}
                        className="px-3 py-1.5 bg-rose-800 text-white rounded font-medium"
                      >
                        Apply to selected
                      </button>
                    </div>
                  )}

                  {/* QUESTION LIST IN THIS PART */}
                  {itemsInSelectedPart.length === 0 ? (
                    <div className="p-6 text-center border border-dashed border-stone-300 dark:border-slate-700 rounded-md space-y-2">
                      <p className="text-sm font-medium text-stone-800 dark:text-slate-200">
                        {isMy ? 'ဒီအပိုင်းတွင် မေးခွန်း မရှိသေးပါ' : 'No questions in this part yet'}
                      </p>
                      <p className="text-xs text-stone-500 dark:text-slate-400">
                        {isMy
                          ? 'မေးခွန်းအသစ် ထည့်ပါ၊ ဖိုင်မှ သွင်းပါ သို့မဟုတ် မေးခွန်းဘဏ်မှ ယူပါ။'
                          : 'Add a question above, import from a file, or copy from Question Bank.'}
                      </p>
                    </div>
                  ) : (
                    <div className="divide-y divide-stone-200 dark:divide-slate-700 border border-stone-200 dark:border-slate-700 rounded-md">
                      {itemsInSelectedPart.map((item, idx) => {
                        const isSel = selectedQuestionId === item.id;
                        const isBulk = bulkSelectedIds.includes(item.id);
                        const keyEntry = draft.answersByQuestionId[item.id];
                        return (
                          <div
                            key={item.id}
                            className={`p-3 space-y-2 transition-colors ${
                              isSel ? 'bg-rose-50/50 dark:bg-rose-950/30' : ''
                            }`}
                          >
                            <div className="flex items-start gap-2.5">
                              {!isLocked && (
                                <input
                                  type="checkbox"
                                  checked={isBulk}
                                  onChange={(e) =>
                                    setBulkSelectedIds((prev) =>
                                      e.target.checked
                                        ? [...prev, item.id]
                                        : prev.filter((id) => id !== item.id)
                                    )
                                  }
                                  className="mt-1 accent-rose-800"
                                />
                              )}
                              <button
                                type="button"
                                onClick={() => {
                                  setSelectedQuestionId(item.id);
                                  setPreviewAnswer(undefined);
                                }}
                                className="text-left flex-1 min-w-0"
                              >
                                <div className="text-xs text-stone-500 dark:text-slate-400 tabular-nums">
                                  Q{idx + 1} · {item.type.replace(/_/g, ' ')} · {item.points} pt
                                  {item.unitTag ? ` · ${item.unitTag}` : ''}
                                  {keyEntry?.difficulty ? ` · ${keyEntry.difficulty}` : ''}
                                </div>
                                <div className="text-sm font-medium text-stone-900 dark:text-slate-100 line-clamp-2 mt-0.5">
                                  {item.prompt}
                                </div>
                                {keyEntry?.correctDisplay && (
                                  <div className="text-xs text-emerald-700 dark:text-emerald-300 truncate mt-0.5">
                                    Answer: {keyEntry.correctDisplay}
                                  </div>
                                )}
                              </button>
                            </div>

                            {!isLocked && (
                              <div className="flex flex-wrap items-center gap-1.5 pl-6 text-xs">
                                <button
                                  type="button"
                                  onClick={() => {
                                    setSelectedQuestionId(item.id);
                                    setEditingMode('edit');
                                    setPhoneStep('detail');
                                  }}
                                  className="px-2 py-1 border border-stone-300 dark:border-slate-600 rounded hover:bg-stone-50 dark:hover:bg-slate-800"
                                >
                                  Edit
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handleDuplicateQuestion(item)}
                                  className="px-2 py-1 border border-stone-300 dark:border-slate-600 rounded hover:bg-stone-50 dark:hover:bg-slate-800"
                                >
                                  Copy
                                </button>
                                <button
                                  type="button"
                                  disabled={idx === 0}
                                  onClick={() => handleMoveQuestionInPart(item.id, -1)}
                                  className="p-1 border border-stone-300 dark:border-slate-600 rounded disabled:opacity-30"
                                  title="Move up"
                                >
                                  <ArrowUp className="w-3.5 h-3.5" />
                                </button>
                                <button
                                  type="button"
                                  disabled={idx === itemsInSelectedPart.length - 1}
                                  onClick={() => handleMoveQuestionInPart(item.id, 1)}
                                  className="p-1 border border-stone-300 dark:border-slate-600 rounded disabled:opacity-30"
                                  title="Move down"
                                >
                                  <ArrowDown className="w-3.5 h-3.5" />
                                </button>
                                {draft.blueprint.length > 1 && (
                                  <select
                                    value={item.partNumber}
                                    onChange={(e) =>
                                      handleMoveQuestionToPart(item.id, Number(e.target.value))
                                    }
                                    className="px-1.5 py-1 border border-stone-300 dark:border-slate-600 rounded bg-white dark:bg-slate-800 text-[11px]"
                                    aria-label="Move to part"
                                  >
                                    {draft.blueprint.map((bp) => (
                                      <option key={bp.partNumber} value={bp.partNumber}>
                                        Move → P{bp.partNumber} {bp.code}
                                      </option>
                                    ))}
                                  </select>
                                )}
                                <button
                                  type="button"
                                  onClick={() => handleDeleteQuestions([item.id])}
                                  className="ml-auto px-2 py-1 text-rose-700 hover:underline"
                                >
                                  Delete
                                </button>
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  )}
                </>
              )}

              {/* Phone Back / Next footer */}
              <div className="flex md:hidden items-center justify-between gap-2 pt-2 border-t border-stone-200 dark:border-slate-700">
                <button
                  type="button"
                  onClick={() => setPhoneStep('parts')}
                  className="inline-flex items-center gap-1 px-3.5 py-2 border border-stone-300 rounded-md text-xs font-medium min-h-[42px]"
                >
                  <ArrowLeft className="w-3.5 h-3.5" /> Parts
                </button>
                <button
                  type="button"
                  onClick={() => setPhoneStep('detail')}
                  className="inline-flex items-center gap-1 px-3.5 py-2 bg-rose-800 text-white rounded-md text-xs font-medium min-h-[42px]"
                >
                  Student preview <ArrowRight className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          )}
        </section>

        {/* RIGHT PANE: LIVE STUDENT PREVIEW */}
        <aside
          className={`md:col-span-4 space-y-3 ${
            phoneStep === 'detail' && editingMode === 'none' ? 'block' : 'hidden md:block'
          }`}
        >
          <div className="bg-stone-50 dark:bg-slate-900/70 border border-stone-200 dark:border-slate-700 rounded-lg p-3.5 space-y-3">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold uppercase tracking-wider text-stone-500 dark:text-slate-400">
                {isMy ? 'ကျောင်းသားမြင်မည့်ပုံစံ (တိုက်ရိုက်)' : 'Live student view'}
              </span>
              <span className="text-[11px] text-stone-500">PREVIEW</span>
            </div>
            {previewItem ? (
              <ExamQuestionRenderer
                item={previewItem}
                questionNumber={Math.max(1, draft.items.findIndex((i) => i.id === previewItem.id) + 1)}
                totalQuestions={Math.max(1, draft.items.length)}
                answer={previewAnswer}
                onChangeAnswer={setPreviewAnswer}
                optionOrderSeed="editor_preview"
                passage={previewPassage}
                audioAsset={previewAudio}
                audioPlaysUsed={previewAudio ? previewAudioPlays[previewAudio.id] || 0 : 0}
                onIncrementAudioPlay={(aid) =>
                  setPreviewAudioPlays((prev) => ({ ...prev, [aid]: (prev[aid] || 0) + 1 }))
                }
                essayTopic={previewEssayTopic}
                fontSizeScale="sm"
                darkMode={false}
              />
            ) : (
              <div className="p-8 text-center text-xs text-stone-500 dark:text-slate-400 bg-white dark:bg-slate-900 border border-stone-200 dark:border-slate-700 rounded-md">
                {isMy
                  ? 'မေးခွန်းတစ်ပုဒ် ရွေးပါ သို့မဟုတ် အသစ်ထည့်ပါ — ကျောင်းသားမြင်မည့်ပုံစံ ဤနေရာတွင် ချက်ချင်းပေါ်ပါမည်။'
                  : 'Select or add a question to see exactly how students will see it.'}
              </div>
            )}
            <button
              type="button"
              onClick={() => setPhoneStep('questions')}
              className="md:hidden w-full inline-flex items-center justify-center gap-1 py-2 border border-stone-300 rounded-md text-xs font-medium min-h-[42px]"
            >
              <ArrowLeft className="w-3.5 h-3.5" /> Back to questions
            </button>
          </div>
        </aside>
      </div>

      {/* SAVE CONFLICT MODAL */}
      {conflictInfo && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
          <div className="bg-white dark:bg-slate-900 border border-stone-200 dark:border-slate-700 rounded-lg max-w-md w-full p-5 space-y-4">
            <h3 className="text-base font-semibold text-stone-900 dark:text-slate-100">
              {isMy ? 'အခြားဆရာတစ်ဦး ပြင်ဆင်ထားပါသည်' : 'Another teacher updated this exam'}
            </h3>
            <p className="text-sm text-stone-600 dark:text-slate-300">
              Your version was loaded at{' '}
              <strong>{new Date(conflictInfo.localUpdatedAtMs).toLocaleTimeString()}</strong>, and a
              newer version was saved at{' '}
              <strong>{new Date(conflictInfo.serverUpdatedAtMs).toLocaleTimeString()}</strong>.
            </p>
            <div className="flex flex-wrap justify-end gap-2">
              <button
                type="button"
                onClick={async () => {
                  const reloaded = await loadExamForStudioEditor({
                    examId: draft.id,
                    actorUid,
                    isOwnerOrAdmin,
                  });
                  setDraft(reloaded.draft);
                  setPrevChunks(reloaded.packedChunks);
                  setDirty(false);
                  setConflictInfo(null);
                }}
                className="px-3.5 py-2 border border-stone-300 dark:border-slate-600 rounded-md text-xs font-medium"
              >
                Reload latest
              </button>
              <button
                type="button"
                onClick={async () => {
                  setConflictInfo(null);
                  await persistToFirestore(draft, true);
                }}
                className="px-3.5 py-2 bg-rose-800 text-white rounded-md text-xs font-medium"
              >
                Save my copy anyway
              </button>
            </div>
          </div>
        </div>
      )}

      {/* CHECK MY EXAM MODAL */}
      {checkReport && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-white dark:bg-slate-900 border border-stone-200 dark:border-slate-700 rounded-lg max-w-2xl w-full p-5 space-y-4 my-8 max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between gap-2">
              <div>
                <h3 className="text-lg font-semibold text-stone-900 dark:text-slate-100">
                  {isMy ? 'စာမေးပွဲ စစ်ဆေးချက်' : 'Check my exam'}
                </h3>
                <p className="text-xs text-stone-500 tabular-nums">
                  {checkReport.stats.actualQuestions} of {checkReport.stats.plannedQuestions}{' '}
                  questions · {checkReport.stats.actualPoints} points · Bank reuse:{' '}
                  {checkReport.stats.bankQuestionPct}%
                </p>
              </div>
              <button
                type="button"
                onClick={() => setCheckReport(null)}
                className="p-1.5 text-stone-500 hover:text-stone-900"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Red issues */}
            <div className="space-y-2">
              <h4 className="text-xs font-semibold uppercase tracking-wider text-rose-800 dark:text-rose-300">
                Red — must fix before Finish ({checkReport.red.length})
              </h4>
              {checkReport.red.length === 0 ? (
                <p className="text-xs text-emerald-700 dark:text-emerald-300 flex items-center gap-1.5">
                  <Check className="w-4 h-4" /> No red errors found.
                </p>
              ) : (
                <div className="space-y-1.5">
                  {checkReport.red.map((iss) => (
                    <button
                      key={iss.id}
                      type="button"
                      onClick={() => {
                        if (iss.partNumber) setSelectedPartNo(iss.partNumber);
                        if (iss.questionId) {
                          setSelectedQuestionId(iss.questionId);
                          if (!isLocked) setEditingMode('edit');
                        }
                        setCheckReport(null);
                      }}
                      className="w-full text-left p-2.5 rounded border border-rose-200 dark:border-rose-800 bg-rose-50/70 dark:bg-rose-950/40 text-xs text-rose-900 dark:text-rose-200 hover:bg-rose-100"
                    >
                      {iss.message}
                    </button>
                  ))}
                </div>
              )}
            </div>

            {/* Yellow warnings */}
            <div className="space-y-2">
              <div className="flex items-center justify-between gap-2">
                <h4 className="text-xs font-semibold uppercase tracking-wider text-amber-800 dark:text-amber-300">
                  Yellow — helpful tips ({checkReport.yellow.length})
                </h4>
                {!isLocked && (
                  <button
                    type="button"
                    onClick={() => {
                      const mixed = mixCorrectAnswerLetters(draft);
                      updateDraft(() => mixed);
                      setCheckReport(checkExamDraft(mixed, failedAudioIds));
                    }}
                    className="inline-flex items-center gap-1 px-2.5 py-1 border border-stone-300 dark:border-slate-600 rounded text-xs font-medium hover:bg-stone-50 dark:hover:bg-slate-800"
                  >
                    <Shuffle className="w-3.5 h-3.5" />
                    Mix correct answers
                  </button>
                )}
              </div>
              {checkReport.yellow.length === 0 ? (
                <p className="text-xs text-stone-500">Everything looks well balanced.</p>
              ) : (
                <div className="space-y-1.5">
                  {checkReport.yellow.map((iss) => (
                    <button
                      key={iss.id}
                      type="button"
                      onClick={() => {
                        if (iss.partNumber) setSelectedPartNo(iss.partNumber);
                        if (iss.questionId) {
                          setSelectedQuestionId(iss.questionId);
                          if (!isLocked) setEditingMode('edit');
                        }
                        setCheckReport(null);
                      }}
                      className="w-full text-left p-2.5 rounded border border-amber-200 dark:border-amber-800 bg-amber-50/70 dark:bg-amber-950/40 text-xs text-amber-950 dark:text-amber-200 hover:bg-amber-100"
                    >
                      {iss.message}
                    </button>
                  ))}
                </div>
              )}
            </div>

            <div className="flex justify-end gap-2 pt-2 border-t border-stone-200 dark:border-slate-700">
              <button
                type="button"
                onClick={() => setCheckReport(null)}
                className="px-4 py-2 border border-stone-300 dark:border-slate-600 rounded-md text-xs font-medium"
              >
                Close
              </button>
              {checkReport.canFinish && !isLocked && (
                <button
                  type="button"
                  onClick={() => {
                    setCheckReport(null);
                    void handleFinishExam();
                  }}
                  className="px-4 py-2 bg-rose-800 hover:bg-rose-900 text-white rounded-md text-xs font-medium"
                >
                  Mark Ready
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {/* ADD FROM QUESTION BANK MODAL (1 level + 1 unit, 20 at a time) */}
      {showBankModal && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-white dark:bg-slate-900 border border-stone-200 dark:border-slate-700 rounded-lg max-w-2xl w-full p-5 space-y-4 my-8 max-h-[90vh] overflow-y-auto">
            <div className="flex items-start justify-between gap-2">
              <div>
                <h3 className="text-base font-semibold text-stone-900 dark:text-slate-100">
                  {isMy ? 'မေးခွန်းဘဏ်မှ မေးခွန်းယူရန်' : 'Add from Question Bank'}
                </h3>
                <p className="text-xs text-stone-500">
                  Level {draft.levelId} → copying into Part {activePart?.partNumber}:{' '}
                  {activePart?.title}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowBankModal(false)}
                className="p-1.5 text-stone-500"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-3 rounded-md bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 text-xs text-amber-950 dark:text-amber-100 flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 shrink-0" />
              <span>
                {isMy
                  ? 'ကျောင်းသားများသည် ဤမေးခွန်းနှင့် အဖြေကို လေ့ကျင့်ခန်းတွင် မြင်ဖူးနိုင်ပါသည်။'
                  : 'Students may have seen this question and its answer in practice.'}
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <select
                value={bankUnitNum}
                onChange={(e) => {
                  const nextU = Number(e.target.value) || 1;
                  setBankUnitNum(nextU);
                  setBankItems([]);
                  setBankLastDoc(null);
                  setBankHasMore(false);
                }}
                className="px-3 py-2 border border-stone-300 dark:border-slate-600 rounded-md text-sm bg-white dark:bg-slate-800 min-h-[40px]"
              >
                {Array.from({ length: 12 }, (_, i) => i + 1).map((u) => (
                  <option key={u} value={u}>
                    Unit {u}
                  </option>
                ))}
              </select>
              <button
                type="button"
                disabled={bankLoading}
                onClick={() => void handleLoadBankUnit(false)}
                className="px-3.5 py-2 bg-rose-800 text-white rounded-md text-xs font-medium min-h-[40px]"
              >
                {bankLoading ? 'Loading...' : 'Load unit'}
              </button>
              <input
                type="text"
                value={bankSearch}
                onChange={(e) => setBankSearch(e.target.value)}
                placeholder="Search loaded questions..."
                className="flex-1 min-w-[160px] px-3 py-2 border border-stone-300 dark:border-slate-600 rounded-md text-sm bg-white dark:bg-slate-800 min-h-[40px]"
              />
            </div>

            <div className="border border-stone-200 dark:border-slate-700 rounded-md max-h-72 overflow-y-auto divide-y divide-stone-100 dark:divide-slate-800">
              {bankItems.length === 0 ? (
                <p className="p-5 text-center text-xs text-stone-500">
                  {bankLoading
                    ? 'Loading 20 questions...'
                    : 'Choose a unit and click Load unit.'}
                </p>
              ) : (
                bankItems
                  .filter(
                    (b) =>
                      !bankSearch.trim() ||
                      (b.prompt || '').toLowerCase().includes(bankSearch.trim().toLowerCase())
                  )
                  .map((b) => {
                    const isDup =
                      existingBankIds.has(b.id) ||
                      existingPromptNormalized.has((b.prompt || '').trim().toLowerCase());
                    const checked = bankPickedIds.includes(b.id);
                    return (
                      <label
                        key={b.id}
                        className={`flex items-start gap-2.5 p-3 text-xs ${
                          isDup ? 'opacity-50 cursor-not-allowed' : 'cursor-pointer hover:bg-stone-50 dark:hover:bg-slate-800/50'
                        }`}
                      >
                        <input
                          type="checkbox"
                          disabled={isDup}
                          checked={checked}
                          onChange={(e) =>
                            setBankPickedIds((prev) =>
                              e.target.checked
                                ? [...prev, b.id]
                                : prev.filter((id) => id !== b.id)
                            )
                          }
                          className="mt-0.5 accent-rose-800"
                        />
                        <div className="min-w-0 flex-1">
                          <div className="text-[11px] text-stone-500">
                            {b.type} · Unit {b.unitNumber}
                            {isDup ? ' · Already in this exam' : ''}
                          </div>
                          <div className="text-sm text-stone-900 dark:text-slate-100 mt-0.5">
                            {b.prompt}
                          </div>
                        </div>
                      </label>
                    );
                  })
              )}
            </div>

            {bankHasMore && (
              <div className="text-center">
                <button
                  type="button"
                  disabled={bankLoading}
                  onClick={() => void handleLoadBankUnit(true)}
                  className="text-xs font-medium text-rose-800 dark:text-rose-300 hover:underline"
                >
                  Load 20 more
                </button>
              </div>
            )}

            <div className="flex items-center justify-between pt-2 border-t border-stone-200 dark:border-slate-700">
              <span className="text-xs text-stone-500">
                Changes made here never change the original Question Bank item.
              </span>
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => setShowBankModal(false)}
                  className="px-3.5 py-2 border border-stone-300 dark:border-slate-600 rounded-md text-xs font-medium"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={bankPickedIds.length === 0}
                  onClick={handleAddSelectedFromBank}
                  className="px-4 py-2 bg-rose-800 disabled:opacity-50 text-white rounded-md text-xs font-medium"
                >
                  Copy {bankPickedIds.length} question{bankPickedIds.length === 1 ? '' : 's'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* YouTube Listening Question Maker Modal */}
      {showYouTubeModal && activePart && activePart.code === 'L' && (
        <YouTubeListeningModal
          isOpen={showYouTubeModal}
          examId={draft.id}
          examLevelId={draft.levelId}
          partNumber={activePart.partNumber}
          defaultUnitTag={draft.unitTags?.[0] || ''}
          onClose={() => setShowYouTubeModal(false)}
          onAddToExam={({ audioAsset, items, answersByQuestionId }) => {
            updateDraft((prev) => {
              const startIdx = prev.items.length;
              const reindexed = items.map((it, idx) => ({
                ...it,
                orderIndex: startIdx + idx,
              }));
              const nextPartBlueprint = prev.blueprint.map((p) => {
                if (p.partNumber !== activePart.partNumber) return p;
                const partTotal = prev.items.filter((x) => x.partNumber === p.partNumber).length + reindexed.length;
                return {
                  ...p,
                  itemCount: Math.max(p.itemCount, partTotal),
                  addedCount: partTotal,
                  points: Math.max(
                    p.points,
                    prev.items
                      .filter((x) => x.partNumber === p.partNumber)
                      .reduce((s, x) => s + Number(x.points || 0), 0) +
                      reindexed.reduce((s, x) => s + Number(x.points || 0), 0)
                  ),
                };
              });
              return {
                ...prev,
                blueprint: nextPartBlueprint,
                audioAssets: [...prev.audioAssets, audioAsset],
                items: [...prev.items, ...reindexed],
                answersByQuestionId: {
                  ...prev.answersByQuestionId,
                  ...answersByQuestionId,
                },
              };
            });
            setSaveMessage(
              `Added ${items.length} YouTube listening question${items.length === 1 ? '' : 's'} — remember to save your exam.`
            );
          }}
        />
      )}
    </div>
  );
};
