import React, { useEffect, useRef, useState } from 'react';
import { X, ExternalLink, CheckCircle2, Radio, AlertCircle } from 'lucide-react';
import { LessonItem, PracticeUnitMessage, UnitProgress } from '../types/hq';
import { getEmbedUrl } from '../utils/myanmar';
import { StatusChip } from './StatusChip';

interface LessonViewerModalProps {
  lesson: LessonItem;
  studentName: string;
  classNameLabel: string;
  allowedDomains: string[];
  onClose: () => void;
  onPracticeProgress?: (payload: PracticeUnitMessage) => Promise<UnitProgress | null>;
  readOnly?: boolean;
}

export const LessonViewerModal: React.FC<LessonViewerModalProps> = ({
  lesson,
  studentName,
  classNameLabel,
  allowedDomains,
  onClose,
  onPracticeProgress,
  readOnly = false,
}) => {
  const iframeRef = useRef<HTMLIFrameElement | null>(null);
  const [handshakeConnected, setHandshakeConnected] = useState(false);
  const [lastSaved, setLastSaved] = useState<{
    completionPct: number;
    scorePct: number;
    bestScorePct: number;
    savedAt: string;
  } | null>(null);
  const [originWarning, setOriginWarning] = useState<string | null>(null);

  const { canEmbed, embedUrl } = getEmbedUrl(lesson.type, lesson.url);

  // Section G: Practice Website postMessage Handshake & Automatic Progress Recording
  useEffect(() => {
    if (lesson.type !== 'Practice website') return;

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

    const handleMessage = async (event: MessageEvent) => {
      const data = event.data as PracticeUnitMessage | null;
      if (!data || typeof data !== 'object' || data.source !== 'heinfinity-unit') {
        return;
      }

      // Security check: ONLY accept messages from practice-website domains listed in Settings
      if (!normalizedAllowed.has(event.origin)) {
        setOriginWarning(
          `Blocked practice message from unlisted origin "${event.origin}". Ask Owner to allowlist this domain in Settings.`
        );
        return;
      }

      setOriginWarning(null);

      // Step 1: Reply to { source: "heinfinity-unit", type: "ready" }
      if (data.type === 'ready') {
        setHandshakeConnected(true);
        iframeRef.current?.contentWindow?.postMessage(
          {
            source: 'heinfinity-classroom',
            type: 'student',
            name: studentName,
            className: classNameLabel,
          },
          event.origin
        );
        return;
      }

      // Step 2: Save every progress payload for the signed-in student
      if (typeof data.unit === 'number' && !readOnly && onPracticeProgress) {
        setHandshakeConnected(true);
        const saved = await onPracticeProgress(data);
        if (saved) {
          setLastSaved({
            completionPct: saved.completionPct,
            scorePct: saved.scorePct,
            bestScorePct: saved.bestScorePct,
            savedAt: new Date().toLocaleTimeString(),
          });
        }
      }
    };

    window.addEventListener('message', handleMessage);
    return () => window.removeEventListener('message', handleMessage);
  }, [lesson.type, studentName, classNameLabel, allowedDomains, onPracticeProgress, readOnly]);

  return (
    <div
      className="fixed inset-0 z-50 bg-black/65 backdrop-blur-xs flex items-center justify-center p-3 sm:p-6"
      role="dialog"
      aria-modal="true"
      aria-label={lesson.title}
    >
      <div className="hq-card w-full max-w-4xl max-h-[92vh] flex flex-col overflow-hidden">
        {/* Modal Header */}
        <div className="px-5 py-4 border-t border-[#EFE5E3] dark:border-[#2E272B] dark:border-[#363642] flex items-center justify-between gap-3 bg-[#FFF2EC] dark:bg-[#181417]">
          <div className="min-w-0">
            <div className="flex items-center gap-2 flex-wrap mb-1">
              <StatusChip label={lesson.type} tone="crimson" />
              <span className="text-xs font-semibold text-[#6E6468] dark:text-neutral-400">
                Level {lesson.levelId} · Unit {lesson.unitNumber}
              </span>
              {lesson.type === 'Practice website' && handshakeConnected && (
                <span className="inline-flex items-center gap-1 text-xs font-bold text-[#2E8B57]">
                  <Radio className="w-3.5 h-3.5" />
                  Auto-sync active
                </span>
              )}
            </div>
            <h2 className="text-base sm:text-lg font-semibold truncate">{lesson.title}</h2>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <a
              href={lesson.url}
              target="_blank"
              rel="noopener noreferrer"
              className="hq-btn-ghost text-xs px-3 min-h-[40px]"
            >
              <ExternalLink className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Open tab</span>
            </a>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close viewer"
              className="w-10 h-10 rounded-xl border border-[#EFE5E3] dark:border-[#2E272B] bg-white dark:bg-[#1F1A1D] flex items-center justify-center cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Instructions + Live Practice Sync Status */}
        <div className="px-5 py-3 bg-white dark:bg-[#1F1A1D] border-b border-[#EFE5E3] dark:border-[#2E272B] flex flex-wrap items-center justify-between gap-3 text-sm">
          <p className="text-[#6E6468] dark:text-neutral-300 text-xs sm:text-sm">
            {lesson.instructions || 'Review this material carefully and practice speaking out loud.'}
          </p>

          {lastSaved && (
            <div className="inline-flex items-center gap-2 px-3 py-1.5 rounded-full bg-[#2E8B57]/15 border border-[#2E8B57] text-[#1E633D] dark:text-[#7BE0A8] text-xs font-bold tabular-nums">
              <CheckCircle2 className="w-4 h-4 shrink-0" />
              Saved: {lastSaved.completionPct}% done · Score {lastSaved.scorePct}% (Best {lastSaved.bestScorePct}%) · {lastSaved.savedAt}
            </div>
          )}

          {originWarning && (
            <div className="w-full flex items-center gap-2 text-xs font-semibold text-[#C4342D] bg-[#C4342D]/10 px-3 py-2 rounded-xl border border-[#C4342D]">
              <AlertCircle className="w-4 h-4 shrink-0" />
              {originWarning}
            </div>
          )}
        </div>

        {/* Content Body */}
        <div className="flex-1 overflow-auto bg-[#FFF2EC]/40 dark:bg-[#181417]">
          {canEmbed ? (
            <iframe
              ref={iframeRef}
              src={embedUrl}
              title={lesson.title}
              className="w-full h-[65vh] border-0 bg-white"
              allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
              allowFullScreen
            />
          ) : (
            <div className="p-8 text-center space-y-4">
              <p className="text-sm text-[#6E6468] dark:text-neutral-300 max-w-md mx-auto">
                This {lesson.type} resource opens directly in a new browser tab for the best reading and download experience.
              </p>
              <a
                href={lesson.url}
                target="_blank"
                rel="noopener noreferrer"
                className="hq-btn-primary"
              >
                <ExternalLink className="w-4 h-4" />
                Open {lesson.type}
              </a>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
