import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Check, ChevronDown, ChevronUp, Highlighter, Pause, Play, RotateCcw, Volume2 } from 'lucide-react';
import type {
  ExamAudioAsset,
  ExamEssayTopic,
  ExamReadingPassage,
  ExamStudentAnswerValue,
  ExamStudentItem,
} from '../../types/exam';
import { countEssayWords } from '../../utils/examGrading';
import { getShuffledOptionsForQuestion } from '../../utils/proctorEngine';
import { normalizeAudioPlayUrl } from '../../utils/examStudio';
import { isYouTubeAudioAsset, resolveYouTubeAssetMeta } from '../../utils/youtubeListening';
import { YouTubeExamPlayer } from './YouTubeExamPlayer';

interface ExamQuestionRendererProps {
  item: ExamStudentItem;
  questionNumber: number;
  totalQuestions: number;
  answer: ExamStudentAnswerValue | undefined;
  onChangeAnswer: (val: ExamStudentAnswerValue) => void;
  optionOrderSeed: string;
  passage?: ExamReadingPassage;
  audioAsset?: ExamAudioAsset;
  audioPlaysUsed: number;
  onIncrementAudioPlay: (audioId: string) => void;
  attemptId?: string;
  onAskTeacherAboutAudio?: (audioId: string) => void;
  notifiedAudioIds?: Record<string, boolean>;
  essayTopic?: ExamEssayTopic;
  fontSizeScale: 'sm' | 'md' | 'lg';
  darkMode: boolean;
  onPasteBlocked?: () => void;
}

const FONT_CLASS = {
  sm: 'text-sm leading-relaxed',
  md: 'text-base leading-relaxed',
  lg: 'text-lg leading-relaxed',
};

export const ExamQuestionRenderer: React.FC<ExamQuestionRendererProps> = ({
  item,
  questionNumber,
  totalQuestions,
  answer,
  onChangeAnswer,
  optionOrderSeed,
  passage,
  audioAsset,
  audioPlaysUsed,
  onIncrementAudioPlay,
  attemptId,
  onAskTeacherAboutAudio,
  notifiedAudioIds,
  essayTopic,
  fontSizeScale,
  darkMode,
  onPasteBlocked,
}) => {
  const [mobilePassageOpen, setMobilePassageOpen] = useState(true);
  const [highlightedSentences, setHighlightedSentences] = useState<Record<string, boolean>>({});
  const [selectedMatchLeft, setSelectedMatchLeft] = useState<string | null>(null);
  const [selectedSortItem, setSelectedSortItem] = useState<string | null>(null);

  // Audio player state
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const [isPlayingAudio, setIsPlayingAudio] = useState(false);
  const [audioCurrentSec, setAudioCurrentSec] = useState(0);
  const [audioDurationSec, setAudioDurationSec] = useState(0);

  useEffect(() => {
    setSelectedMatchLeft(null);
    setSelectedSortItem(null);
  }, [item.id]);

  // Stop speech synthesis on unmount or question change
  useEffect(() => {
    return () => {
      if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
        window.speechSynthesis.cancel();
      }
      if (audioRef.current) {
        audioRef.current.pause();
      }
    };
  }, [item.id]);

  const shuffledOptions = useMemo(
    () => getShuffledOptionsForQuestion(item.type, item.options, optionOrderSeed, item.id),
    [item.type, item.options, optionOrderSeed, item.id]
  );

  const shuffledCorrections = useMemo(
    () =>
      getShuffledOptionsForQuestion(
        'multiple_choice',
        item.correctionOptions,
        `${optionOrderSeed}:cor`,
        item.id
      ),
    [item.correctionOptions, optionOrderSeed, item.id]
  );

  const maxPlays = audioAsset?.maxPlays || 2;
  const playsLeft = Math.max(0, maxPlays - audioPlaysUsed);

  const handlePlayAudio = () => {
    if (!audioAsset) return;
    if (isPlayingAudio) {
      if (audioAsset.sourceType === 'tts_sample' && 'speechSynthesis' in window) {
        window.speechSynthesis.cancel();
      } else if (audioRef.current) {
        audioRef.current.pause();
      }
      setIsPlayingAudio(false);
      return;
    }
    if (playsLeft <= 0) return;

    onIncrementAudioPlay(audioAsset.id);

    if (audioAsset.sourceType === 'tts_sample') {
      if (typeof window !== 'undefined' && 'speechSynthesis' in window && audioAsset.sampleSpokenText) {
        window.speechSynthesis.cancel();
        const utter = new SpeechSynthesisUtterance(audioAsset.sampleSpokenText);
        utter.lang = 'en-GB';
        utter.rate = 0.94;
        utter.onend = () => setIsPlayingAudio(false);
        utter.onerror = () => setIsPlayingAudio(false);
        setIsPlayingAudio(true);
        window.speechSynthesis.speak(utter);
      }
      return;
    }

    if (audioRef.current) {
      audioRef.current.currentTime = 0;
      audioRef.current
        .play()
        .then(() => setIsPlayingAudio(true))
        .catch(() => setIsPlayingAudio(false));
    }
  };

  const surfaceCls = darkMode
    ? 'bg-slate-900 border-slate-700 text-slate-100'
    : 'bg-white border-stone-200 text-stone-900';
  const subtleTextCls = darkMode ? 'text-slate-400' : 'text-stone-500';
  const optionBaseCls = darkMode
    ? 'border-slate-700 bg-slate-800/70 hover:border-slate-500 text-slate-100'
    : 'border-stone-200 bg-white hover:border-stone-400 text-stone-900';
  const optionSelectedCls = darkMode
    ? 'border-rose-400 bg-rose-950/50 text-white'
    : 'border-rose-800 bg-rose-50/70 text-stone-900';

  const renderPassagePanel = () => {
    if (!passage) return null;
    const paragraphs = passage.body.split('\n\n').filter(Boolean);
    return (
      <div className={`border rounded-lg ${surfaceCls} flex flex-col h-full`}>
        <div
          className={`flex items-center justify-between px-4 py-3 border-b ${
            darkMode ? 'border-slate-700' : 'border-stone-200'
          }`}
        >
          <div className="min-w-0">
            <p className={`text-xs font-medium ${subtleTextCls}`}>Reading Passage</p>
            <h3 className="text-sm font-semibold truncate">{passage.title}</h3>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <span className={`hidden sm:inline-flex items-center gap-1 text-xs ${subtleTextCls}`}>
              <Highlighter className="w-3.5 h-3.5" />
              Tap sentence to highlight
            </span>
            <button
              type="button"
              onClick={() => setMobilePassageOpen((prev) => !prev)}
              className={`lg:hidden inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium border rounded-md min-h-[36px] ${
                darkMode ? 'border-slate-600 text-slate-200' : 'border-stone-300 text-stone-700'
              }`}
            >
              {mobilePassageOpen ? (
                <>
                  Hide text <ChevronUp className="w-3.5 h-3.5" />
                </>
              ) : (
                <>
                  Show text <ChevronDown className="w-3.5 h-3.5" />
                </>
              )}
            </button>
          </div>
        </div>
        {mobilePassageOpen && (
          <div
            className={`p-5 space-y-4 overflow-y-auto max-h-[38vh] lg:max-h-[calc(100vh-230px)] ${FONT_CLASS[fontSizeScale]}`}
          >
            {paragraphs.map((para, pIdx) => {
              const sentences = para.match(/[^.!?]+[.!?]+|[^.!?]+$/g) || [para];
              return (
                <p key={pIdx} className="leading-relaxed">
                  {sentences.map((sent, sIdx) => {
                    const key = `${passage.id}_${pIdx}_${sIdx}`;
                    const isHi = Boolean(highlightedSentences[key]);
                    return (
                      <span
                        key={key}
                        onClick={() =>
                          setHighlightedSentences((prev) => ({ ...prev, [key]: !prev[key] }))
                        }
                        className={`cursor-pointer rounded-sm transition-colors ${
                          isHi
                            ? darkMode
                              ? 'bg-amber-500/30 text-amber-100'
                              : 'bg-amber-200/80 text-stone-900'
                            : darkMode
                              ? 'hover:bg-slate-800'
                              : 'hover:bg-stone-100'
                        }`}
                      >
                        {sent}
                      </span>
                    );
                  })}
                </p>
              );
            })}
          </div>
        )}
      </div>
    );
  };

  const renderAudioPlayer = () => {
    if (!audioAsset) return null;

    if (isYouTubeAudioAsset(audioAsset)) {
      const ytMeta = resolveYouTubeAssetMeta(audioAsset);
      if (ytMeta) {
        return (
          <div
            className={`mb-5 p-4 border rounded-lg space-y-2 ${
              darkMode ? 'bg-slate-800/70 border-slate-700' : 'bg-stone-50 border-stone-200'
            }`}
          >
            <div className="flex items-center gap-1.5 text-sm font-medium">
              <Volume2 className="w-4 h-4" />
              <span>{audioAsset.title}</span>
            </div>
            <YouTubeExamPlayer
              videoId={ytMeta.videoId}
              title={audioAsset.title}
              startSeconds={ytMeta.startSeconds}
              endSeconds={ytMeta.endSeconds}
              mode="student"
              attemptId={attemptId}
              audioId={audioAsset.id}
              maxPlays={maxPlays}
              playsUsed={audioPlaysUsed}
              onPlayStarted={() => onIncrementAudioPlay(audioAsset.id)}
              onAskTeacher={
                onAskTeacherAboutAudio ? () => onAskTeacherAboutAudio(audioAsset.id) : undefined
              }
              teacherNotified={Boolean(notifiedAudioIds?.[audioAsset.id])}
            />
          </div>
        );
      }
    }

    const formatTime = (sec: number) => {
      const m = Math.floor(sec / 60);
      const s = Math.floor(sec % 60);
      return `${m}:${String(s).padStart(2, '0')}`;
    };

    return (
      <div
        className={`mb-5 p-4 border rounded-lg ${
          darkMode ? 'bg-slate-800/70 border-slate-700' : 'bg-stone-50 border-stone-200'
        }`}
      >
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={handlePlayAudio}
              disabled={!isPlayingAudio && playsLeft <= 0}
              className={`inline-flex items-center gap-2 px-4 py-2.5 rounded-md text-sm font-medium min-h-[48px] transition-colors ${
                !isPlayingAudio && playsLeft <= 0
                  ? darkMode
                    ? 'bg-slate-700 text-slate-400 cursor-not-allowed'
                    : 'bg-stone-200 text-stone-500 cursor-not-allowed'
                  : 'bg-rose-800 text-white hover:bg-rose-900'
              }`}
            >
              {isPlayingAudio ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4" />}
              {isPlayingAudio ? 'Stop' : 'Play recording'}
            </button>
            <div>
              <div className="flex items-center gap-1.5 text-sm font-medium">
                <Volume2 className="w-4 h-4" />
                <span>{audioAsset.title}</span>
              </div>
              <p className={`text-xs mt-0.5 tabular-nums ${subtleTextCls}`}>
                Plays left: {playsLeft} of {maxPlays}
                {audioDurationSec > 0
                  ? ` · ${formatTime(audioCurrentSec)} / ${formatTime(audioDurationSec)}`
                  : ''}
              </p>
            </div>
          </div>
        </div>
        {audioAsset.sourceType === 'mp3_url' && audioAsset.url && (
          <audio
            ref={audioRef}
            src={normalizeAudioPlayUrl(audioAsset.url)}
            controlsList="nodownload noplaybackrate"
            onContextMenu={(e) => e.preventDefault()}
            onTimeUpdate={(e) => setAudioCurrentSec(e.currentTarget.currentTime)}
            onLoadedMetadata={(e) => setAudioDurationSec(e.currentTarget.duration)}
            onEnded={() => setIsPlayingAudio(false)}
          />
        )}
      </div>
    );
  };

  const renderQuestionBody = () => {
    // 1 & 2. Multiple Choice & True / False / Not given
    if (item.type === 'multiple_choice' || item.type === 'true_false_ng') {
      const selected = typeof answer === 'string' ? answer : '';
      return (
        <div className="space-y-2.5 mt-4">
          {shuffledOptions.map((opt, idx) => {
            const isSel = selected === opt.id;
            return (
              <button
                key={opt.id}
                type="button"
                onClick={() => onChangeAnswer(opt.id)}
                className={`w-full text-left px-4 py-3.5 border rounded-lg min-h-[52px] flex items-center gap-3 transition-colors ${
                  isSel ? optionSelectedCls : optionBaseCls
                }`}
              >
                <span
                  className={`w-7 h-7 rounded-md border text-xs font-semibold flex items-center justify-center shrink-0 tabular-nums ${
                    isSel
                      ? 'bg-rose-800 border-rose-800 text-white'
                      : darkMode
                        ? 'border-slate-600 text-slate-300'
                        : 'border-stone-300 text-stone-600'
                  }`}
                >
                  {idx + 1}
                </span>
                <span className="flex-1">{opt.text}</span>
                {isSel && <Check className="w-4 h-4 shrink-0 text-rose-700 dark:text-rose-300" />}
              </button>
            );
          })}
        </div>
      );
    }

    // 3. Matching (tap word on left, tap meaning on right)
    if (item.type === 'matching') {
      const currentMap: Record<string, string> =
        answer && typeof answer === 'object' && !Array.isArray(answer)
          ? { ...(answer as Record<string, string>) }
          : {};
      const leftList = item.matchingLeft || [];
      const rightList = item.matchingRight || [];

      const handleTapRight = (rightId: string) => {
        if (!selectedMatchLeft) return;
        const next = { ...currentMap };
        // Remove previous owner of this rightId so each meaning maps cleanly
        Object.keys(next).forEach((k) => {
          if (next[k] === rightId) delete next[k];
        });
        next[selectedMatchLeft] = rightId;
        onChangeAnswer(next);
        setSelectedMatchLeft(null);
      };

      const rightOwnerLabel = (rightId: string) => {
        const leftId = Object.keys(currentMap).find((k) => currentMap[k] === rightId);
        if (!leftId) return null;
        return leftList.find((l) => l.leftId === leftId)?.leftText || null;
      };

      return (
        <div className="mt-4 space-y-4">
          <p className={`text-xs ${subtleTextCls}`}>
            Tap a word on the left, then tap its matching meaning on the right. Tap a matched word again to change it.
          </p>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="space-y-2">
              {leftList.map((l) => {
                const matchedRightId = currentMap[l.leftId];
                const isActive = selectedMatchLeft === l.leftId;
                return (
                  <button
                    key={l.leftId}
                    type="button"
                    onClick={() => setSelectedMatchLeft(isActive ? null : l.leftId)}
                    className={`w-full text-left px-4 py-3 border rounded-lg min-h-[48px] flex items-center justify-between gap-2 transition-colors ${
                      isActive
                        ? 'border-rose-800 bg-rose-50 dark:bg-rose-950/60 dark:border-rose-400'
                        : matchedRightId
                          ? darkMode
                            ? 'border-emerald-700 bg-emerald-950/30 text-slate-100'
                            : 'border-emerald-300 bg-emerald-50/50 text-stone-900'
                          : optionBaseCls
                    }`}
                  >
                    <span className="font-medium">{l.leftText}</span>
                    {matchedRightId && (
                      <span className="text-xs font-medium text-emerald-700 dark:text-emerald-300 shrink-0">
                        Matched
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
            <div className="space-y-2">
              {rightList.map((r) => {
                const owner = rightOwnerLabel(r.rightId);
                return (
                  <button
                    key={r.rightId}
                    type="button"
                    onClick={() => handleTapRight(r.rightId)}
                    className={`w-full text-left px-4 py-3 border rounded-lg min-h-[48px] transition-colors ${
                      selectedMatchLeft
                        ? 'border-stone-400 dark:border-slate-500 hover:border-rose-700'
                        : ''
                    } ${owner ? (darkMode ? 'border-emerald-700 bg-emerald-950/30' : 'border-emerald-300 bg-emerald-50/50') : optionBaseCls}`}
                  >
                    <div className="text-sm">{r.rightText}</div>
                    {owner && (
                      <div className="text-xs font-medium text-emerald-700 dark:text-emerald-300 mt-1">
                        Matched with: {owner}
                      </div>
                    )}
                  </button>
                );
              })}
            </div>
          </div>
          {Object.keys(currentMap).length > 0 && (
            <button
              type="button"
              onClick={() => {
                onChangeAnswer({});
                setSelectedMatchLeft(null);
              }}
              className={`inline-flex items-center gap-1.5 text-xs font-medium ${subtleTextCls} hover:underline`}
            >
              <RotateCcw className="w-3.5 h-3.5" /> Clear matches
            </button>
          )}
        </div>
      );
    }

    // 4. Word Order (tap words to build sentence; tap again to remove)
    if (item.type === 'word_order') {
      const selectedIds = Array.isArray(answer) ? answer : [];
      const tokenMap = new Map((item.wordTokens || []).map((t) => [t.tokenId, t.text]));
      const available = (item.wordTokens || []).filter((t) => !selectedIds.includes(t.tokenId));

      return (
        <div className="mt-4 space-y-4">
          <div
            className={`min-h-[68px] p-3.5 border rounded-lg flex flex-wrap gap-2 items-center ${
              darkMode ? 'border-slate-700 bg-slate-800/50' : 'border-stone-300 bg-stone-50'
            }`}
          >
            {selectedIds.length === 0 ? (
              <span className={`text-sm ${subtleTextCls}`}>
                Tap words below in order to build your sentence.
              </span>
            ) : (
              selectedIds.map((tid, idx) => (
                <button
                  key={`${tid}_${idx}`}
                  type="button"
                  onClick={() => onChangeAnswer(selectedIds.filter((_, i) => i !== idx))}
                  className="px-3.5 py-2 border border-rose-800 bg-rose-800 text-white rounded-md text-sm font-medium min-h-[44px]"
                >
                  {tokenMap.get(tid) || tid}
                </button>
              ))
            )}
          </div>
          <div className="flex flex-wrap gap-2">
            {available.map((tok) => (
              <button
                key={tok.tokenId}
                type="button"
                onClick={() => onChangeAnswer([...selectedIds, tok.tokenId])}
                className={`px-3.5 py-2 border rounded-md text-sm font-medium min-h-[44px] transition-colors ${optionBaseCls}`}
              >
                {tok.text}
              </button>
            ))}
          </div>
          {selectedIds.length > 0 && (
            <button
              type="button"
              onClick={() => onChangeAnswer([])}
              className={`inline-flex items-center gap-1.5 text-xs font-medium ${subtleTextCls} hover:underline`}
            >
              <RotateCcw className="w-3.5 h-3.5" /> Reset order
            </button>
          )}
        </div>
      );
    }

    // 5. Sorting (tap an item, then tap a named group)
    if (item.type === 'sorting') {
      const currentMap: Record<string, string> =
        answer && typeof answer === 'object' && !Array.isArray(answer)
          ? { ...(answer as Record<string, string>) }
          : {};
      const groups = item.sortingGroups || [];
      const items = item.sortingItems || [];
      const unsorted = items.filter((it) => !currentMap[it.tokenId]);

      const assignToGroup = (groupId: string) => {
        if (!selectedSortItem) return;
        onChangeAnswer({ ...currentMap, [selectedSortItem]: groupId });
        setSelectedSortItem(null);
      };

      const removeFromGroup = (tokenId: string) => {
        const next = { ...currentMap };
        delete next[tokenId];
        onChangeAnswer(next);
      };

      return (
        <div className="mt-4 space-y-4">
          <p className={`text-xs ${subtleTextCls}`}>
            Tap an item below, then tap the group where it belongs.
          </p>
          <div className="flex flex-wrap gap-2">
            {unsorted.length === 0 ? (
              <span className={`text-xs font-medium text-emerald-700 dark:text-emerald-300`}>
                All items sorted. Tap any placed item to move it back.
              </span>
            ) : (
              unsorted.map((it) => {
                const isSel = selectedSortItem === it.tokenId;
                return (
                  <button
                    key={it.tokenId}
                    type="button"
                    onClick={() => setSelectedSortItem(isSel ? null : it.tokenId)}
                    className={`px-3.5 py-2 border rounded-md text-sm font-medium min-h-[44px] ${
                      isSel
                        ? 'border-rose-800 bg-rose-800 text-white'
                        : optionBaseCls
                    }`}
                  >
                    {it.text}
                  </button>
                );
              })
            )}
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-3">
            {groups.map((grp) => {
              const placed = items.filter((it) => currentMap[it.tokenId] === grp.groupId);
              return (
                <div
                  key={grp.groupId}
                  onClick={() => assignToGroup(grp.groupId)}
                  className={`p-3.5 border rounded-lg min-h-[110px] transition-colors ${
                    selectedSortItem
                      ? 'cursor-pointer border-rose-700 bg-rose-50/40 dark:bg-rose-950/30'
                      : darkMode
                        ? 'border-slate-700 bg-slate-800/40'
                        : 'border-stone-200 bg-stone-50'
                  }`}
                >
                  <div className="text-xs font-semibold tracking-wide mb-2.5">{grp.label}</div>
                  <div className="flex flex-wrap gap-2">
                    {placed.map((it) => (
                      <button
                        key={it.tokenId}
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          removeFromGroup(it.tokenId);
                        }}
                        className={`px-3 py-1.5 border rounded-md text-xs font-medium min-h-[36px] ${
                          darkMode
                            ? 'border-slate-600 bg-slate-900 text-slate-100'
                            : 'border-stone-300 bg-white text-stone-900'
                        }`}
                      >
                        {it.text} ×
                      </button>
                    ))}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      );
    }

    // 6. Find Mistake (tap wrong segment, then choose correction)
    if (item.type === 'find_mistake') {
      const current =
        answer && typeof answer === 'object' && !Array.isArray(answer)
          ? (answer as { segmentId?: string; correctionId?: string })
          : { segmentId: '', correctionId: '' };

      return (
        <div className="mt-4 space-y-5">
          <div>
            <p className={`text-xs font-medium mb-2 ${subtleTextCls}`}>
              Step 1: Tap the part with the mistake
            </p>
            <div className="flex flex-wrap gap-2">
              {(item.sentenceSegments || []).map((seg) => {
                const isSel = current.segmentId === seg.segmentId;
                return (
                  <button
                    key={seg.segmentId}
                    type="button"
                    onClick={() =>
                      onChangeAnswer({
                        segmentId: seg.segmentId,
                        correctionId: current.correctionId || '',
                      })
                    }
                    className={`px-3.5 py-2.5 border rounded-md text-sm font-medium min-h-[48px] transition-colors ${
                      isSel
                        ? 'border-rose-800 bg-rose-800 text-white'
                        : optionBaseCls
                    }`}
                  >
                    {seg.text}
                  </button>
                );
              })}
            </div>
          </div>

          <div>
            <p className={`text-xs font-medium mb-2 ${subtleTextCls}`}>
              Step 2: Choose the right correction
            </p>
            <div className="space-y-2">
              {shuffledCorrections.map((opt) => {
                const isSel = current.correctionId === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() =>
                      onChangeAnswer({
                        segmentId: current.segmentId || '',
                        correctionId: opt.id,
                      })
                    }
                    className={`w-full text-left px-4 py-3 border rounded-lg min-h-[48px] flex items-center justify-between transition-colors ${
                      isSel ? optionSelectedCls : optionBaseCls
                    }`}
                  >
                    <span>{opt.text}</span>
                    {isSel && <Check className="w-4 h-4 text-rose-700 dark:text-rose-300" />}
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      );
    }

    // 7. Stress Tap
    if (item.type === 'stress_tap') {
      const selected = typeof answer === 'string' ? answer : '';
      return (
        <div className="mt-5">
          <div className="flex flex-wrap gap-3">
            {(item.stressUnits || []).map((u) => {
              const isSel = selected === u.unitId;
              return (
                <button
                  key={u.unitId}
                  type="button"
                  onClick={() => onChangeAnswer(u.unitId)}
                  className={`px-6 py-4 border rounded-lg text-lg font-semibold min-h-[56px] min-w-[84px] transition-colors ${
                    isSel
                      ? 'border-rose-800 bg-rose-800 text-white'
                      : optionBaseCls
                  }`}
                >
                  {u.text}
                </button>
              );
            })}
          </div>
        </div>
      );
    }

    // 8. Fill Blank
    if (item.type === 'fill_blank') {
      const value = typeof answer === 'string' ? answer : '';
      return (
        <div className="mt-4 max-w-md">
          <input
            type="text"
            value={value}
            onChange={(e) => onChangeAnswer(e.target.value)}
            onPaste={(e) => {
              e.preventDefault();
              onPasteBlocked?.();
            }}
            placeholder={item.placeholder || 'Type your answer...'}
            spellCheck={false}
            autoCorrect="off"
            autoCapitalize="off"
            autoComplete="off"
            data-gramm="false"
            data-gramm_editor="false"
            className={`w-full px-4 py-3 border rounded-lg min-h-[48px] focus:outline-none focus:ring-2 focus:ring-rose-800 ${
              darkMode
                ? 'bg-slate-800 border-slate-600 text-slate-100 placeholder:text-slate-500'
                : 'bg-white border-stone-300 text-stone-900 placeholder:text-stone-400'
            }`}
          />
          <p className={`text-xs mt-2 ${subtleTextCls}`}>
            Capital letters and extra spaces will not cost you marks.
          </p>
        </div>
      );
    }

    // 9. Essay Writing
    if (item.type === 'essay') {
      const value = typeof answer === 'string' ? answer : '';
      const words = countEssayWords(value);
      const minW = essayTopic?.minWords ?? item.minWords ?? 120;
      const maxW = essayTopic?.maxWords ?? item.maxWords ?? 220;
      const rangeOk = words >= minW && words <= maxW;

      return (
        <div className="mt-4 space-y-4">
          {essayTopic && (
            <div
              className={`p-4 border rounded-lg ${
                darkMode ? 'bg-slate-800/70 border-slate-700' : 'bg-stone-50 border-stone-200'
              }`}
            >
              <p className={`text-xs font-medium ${subtleTextCls}`}>Your assigned topic</p>
              <h4 className="font-semibold mt-1">{essayTopic.title}</h4>
              <p className="mt-2 leading-relaxed">{essayTopic.prompt}</p>
            </div>
          )}
          <textarea
            value={value}
            onChange={(e) => onChangeAnswer(e.target.value)}
            onPaste={(e) => {
              e.preventDefault();
              onPasteBlocked?.();
            }}
            rows={12}
            placeholder="Write your essay here..."
            spellCheck={false}
            autoCorrect="off"
            autoCapitalize="off"
            autoComplete="off"
            data-gramm="false"
            data-gramm_editor="false"
            className={`w-full p-4 border rounded-lg focus:outline-none focus:ring-2 focus:ring-rose-800 leading-relaxed ${
              darkMode
                ? 'bg-slate-800 border-slate-600 text-slate-100 placeholder:text-slate-500'
                : 'bg-white border-stone-300 text-stone-900 placeholder:text-stone-400'
            }`}
          />
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs tabular-nums">
            <span
              className={`font-medium ${
                words === 0
                  ? subtleTextCls
                  : rangeOk
                    ? 'text-emerald-700 dark:text-emerald-300'
                    : 'text-amber-700 dark:text-amber-300'
              }`}
            >
              Word count: {words} (target {minW}–{maxW} words)
            </span>
            <span className={subtleTextCls}>Paste is disabled during the exam.</span>
          </div>
        </div>
      );
    }

    return null;
  };

  const questionCard = (
    <div
      translate="no"
      className={`notranslate border rounded-lg p-5 sm:p-6 ${surfaceCls} ${FONT_CLASS[fontSizeScale]}`}
    >
      <div className={`flex flex-wrap items-center justify-between gap-2 text-xs mb-3 ${subtleTextCls}`}>
        <span className="tabular-nums">
          Question {questionNumber} of {totalQuestions} · Part {item.partNumber} ({item.partCode})
        </span>
        <span className="tabular-nums">
          {item.points} {item.points === 1 ? 'point' : 'points'}
        </span>
      </div>

      {renderAudioPlayer()}

      <p className="font-medium leading-relaxed">{item.prompt}</p>

      {renderQuestionBody()}
    </div>
  );

  if (passage) {
    return (
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5 items-start">
        <div>{renderPassagePanel()}</div>
        <div>{questionCard}</div>
      </div>
    );
  }

  return <div className="max-w-3xl mx-auto">{questionCard}</div>;
};
