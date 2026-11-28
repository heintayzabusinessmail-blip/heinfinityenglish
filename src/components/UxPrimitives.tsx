import React, { useEffect, useRef, useState } from 'react';
import {
  Check,
  HelpCircle,
  MoreHorizontal,
  Pencil,
  RotateCcw,
  X,
  BookOpen,
  AlertTriangle,
} from 'lucide-react';
import { Link } from 'react-router-dom';

// ==========================================
// 1. Secondary Actions "⋯" Menu
// ==========================================
export interface ActionMenuItem {
  label: string;
  icon?: React.ReactNode;
  onClick: () => void;
  danger?: boolean;
  disabled?: boolean;
}

export function ActionMenu({
  items,
  label = 'More actions',
  align = 'right',
}: {
  items: ActionMenuItem[];
  label?: string;
  align?: 'left' | 'right';
}) {
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    window.addEventListener('mousedown', onDown);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('mousedown', onDown);
      window.removeEventListener('keydown', onKey);
    };
  }, [open]);

  return (
    <div ref={containerRef} className="relative inline-block">
      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          setOpen((v) => !v);
        }}
        aria-label={label}
        title={label}
        className="inline-flex h-10 w-10 items-center justify-center rounded-xl border border-black/10 bg-white text-[#1F1A1C] hover:border-[#8A1F31]/40 hover:bg-[#FFF2EC] transition cursor-pointer"
      >
        <MoreHorizontal className="h-4 w-4" />
      </button>

      {open && (
        <div
          className={`absolute z-40 mt-1.5 w-52 rounded-xl border border-black/10 bg-white p-1.5 shadow-xl ${
            align === 'right' ? 'right-0' : 'left-0'
          }`}
          onClick={(e) => e.stopPropagation()}
        >
          {items.map((item, idx) => (
            <button
              key={idx}
              type="button"
              disabled={item.disabled}
              onClick={() => {
                setOpen(false);
                item.onClick();
              }}
              className={`flex w-full items-center gap-2.5 rounded-lg px-3 py-2.5 text-left text-xs font-semibold transition cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed ${
                item.danger
                  ? 'text-red-700 hover:bg-red-50'
                  : 'text-[#1F1A1C] hover:bg-[#FFF2EC]'
              }`}
            >
              {item.icon && <span className="shrink-0 opacity-80">{item.icon}</span>}
              <span>{item.label}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

// ==========================================
// 2. Small "?" Tooltip Next to Settings
// ==========================================
export function TooltipHint({ text }: { text: string }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLSpanElement | null>(null);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    window.addEventListener('mousedown', onDown);
    return () => window.removeEventListener('mousedown', onDown);
  }, [open]);

  return (
    <span ref={ref} className="relative inline-flex items-center ml-1.5 align-middle">
      <button
        type="button"
        onClick={(e) => {
          e.preventDefault();
          e.stopPropagation();
          setOpen((v) => !v);
        }}
        onMouseEnter={() => setOpen(true)}
        onMouseLeave={() => setOpen(false)}
        aria-label="Help tip"
        className="inline-flex h-5 w-5 items-center justify-center rounded-full bg-[#FAF5F4] dark:bg-white/10 text-[#6E6468] hover:bg-[#F9ECEE] hover:text-[#8A1F31] transition cursor-pointer"
      >
        <HelpCircle className="h-3.5 w-3.5" />
      </button>
      {open && (
        <span className="absolute bottom-full left-1/2 z-50 mb-2 w-60 -translate-x-1/2 rounded-xl bg-[#1B1B1F] px-3 py-2 text-[11px] font-medium leading-relaxed text-white shadow-xl">
          {text}
        </span>
      )}
    </span>
  );
}

// ==========================================
// 3. Friendly Empty State with 1 Main Button
// ==========================================
export function EmptyState({
  icon,
  title,
  description,
  actionLabel,
  onAction,
}: {
  icon?: React.ReactNode;
  title: string;
  description: string;
  actionLabel?: string;
  onAction?: () => void;
}) {
  return (
    <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-[#8A1F31]/25 bg-white/80 px-6 py-12 text-center">
      {icon && (
        <div className="mb-3 flex h-12 w-12 items-center justify-center rounded-2xl bg-[#FFF2EC] text-[#8A1F31]">
          {icon}
        </div>
      )}
      <h3 className="font-display text-lg font-semibold text-[#1F1A1C]">{title}</h3>
      <p className="mt-1.5 max-w-md text-sm text-[#1F1A1C]/70">{description}</p>
      {actionLabel && onAction && (
        <button
          type="button"
          onClick={onAction}
          className="mt-5 inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-[#8A1F31] px-5 py-2.5 text-sm font-bold text-white shadow-sm hover:bg-[#701827] transition cursor-pointer"
        >
          {actionLabel}
        </button>
      )}
    </div>
  );
}

// ==========================================
// 4. 8-Second Undo Toast Bar
// ==========================================
export interface UndoToastState {
  id: string;
  message: string;
  onUndo?: () => void | Promise<void>;
  durationMs?: number;
}

export function UndoToastBar({
  toast,
  onDismiss,
}: {
  toast: UndoToastState | null;
  onDismiss: () => void;
}) {
  const duration = toast?.durationMs ?? 8000;
  const [remainingMs, setRemainingMs] = useState(duration);

  useEffect(() => {
    if (!toast) return;
    setRemainingMs(duration);
    const started = Date.now();
    const timer = window.setInterval(() => {
      const left = Math.max(0, duration - (Date.now() - started));
      setRemainingMs(left);
      if (left <= 0) {
        window.clearInterval(timer);
        onDismiss();
      }
    }, 100);
    return () => window.clearInterval(timer);
  }, [toast, duration, onDismiss]);

  if (!toast) return null;

  const pct = Math.max(0, Math.min(100, (remainingMs / duration) * 100));
  const secondsLeft = Math.ceil(remainingMs / 1000);

  return (
    <div className="fixed bottom-20 md:bottom-6 left-1/2 z-50 w-[92vw] max-w-md -translate-x-1/2 overflow-hidden rounded-2xl bg-[#1B1B1F] text-white shadow-2xl border border-white/10">
      <div className="flex items-center justify-between gap-3 px-4 py-3.5">
        <p className="text-sm font-semibold leading-snug">{toast.message}</p>
        <div className="flex items-center gap-2 shrink-0">
          {toast.onUndo && (
            <button
              type="button"
              onClick={() => {
                const fn = toast.onUndo;
                onDismiss();
                if (fn) void fn();
              }}
              className="inline-flex min-h-[36px] items-center gap-1.5 rounded-xl bg-white px-3 py-1.5 text-xs font-semibold text-[#8A1F31] hover:bg-[#FCF8F7] transition cursor-pointer"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              Undo ({secondsLeft}s)
            </button>
          )}
          <button
            type="button"
            onClick={onDismiss}
            aria-label="Close notification"
            className="rounded-lg p-1.5 text-white/70 hover:bg-white/10 hover:text-white cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      </div>
      <div className="h-1 w-full bg-white/15">
        <div
          className="h-full bg-[#FFD23F] transition-all duration-100"
          style={{ width: `${pct}%` }}
        />
      </div>
    </div>
  );
}

// ==========================================
// 5. Contextual Page Help Drawer
// ==========================================
export interface PageHelpSection {
  heading: string;
  body: string;
}

export function PageHelpDrawer({
  open,
  onClose,
  pageTitle,
  summary,
  steps,
}: {
  open: boolean;
  onClose: () => void;
  pageTitle: string;
  summary: string;
  steps: PageHelpSection[];
}) {
  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-black/45 backdrop-blur-[1px]">
      <div className="flex h-full w-full max-w-md flex-col bg-[#FFF2EC] shadow-2xl">
        <div className="flex items-center justify-between border-b border-black/10 bg-white px-5 py-4">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-[#8A1F31] text-white">
              <BookOpen className="h-4 w-4" />
            </div>
            <div>
              <h2 className="font-display text-base font-semibold text-[#1F1A1C]">
                Help · {pageTitle}
              </h2>
              <p className="text-[11px] text-[#1F1A1C]/65">Plain-English quick guide</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close help"
            className="flex h-10 w-10 items-center justify-center rounded-xl hover:bg-black/5 text-[#1F1A1C] cursor-pointer"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-5 space-y-4">
          <div className="rounded-2xl bg-white p-4 border border-black/5">
            <p className="text-sm leading-relaxed text-[#1F1A1C]/80">{summary}</p>
          </div>

          <div className="space-y-3">
            {steps.map((s, idx) => (
              <div
                key={idx}
                className="rounded-2xl bg-white p-4 border border-black/5 flex items-start gap-3"
              >
                <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-[#F9ECEE] font-heading text-xs font-semibold text-[#8A1F31]">
                  {idx + 1}
                </span>
                <div>
                  <h4 className="text-sm font-bold text-[#1F1A1C]">{s.heading}</h4>
                  <p className="mt-1 text-xs leading-relaxed text-[#1F1A1C]/70">{s.body}</p>
                </div>
              </div>
            ))}
          </div>
        </div>

        <div className="border-t border-black/10 bg-white px-5 py-4 flex items-center justify-between">
          <Link
            to="/guide"
            onClick={onClose}
            className="text-xs font-bold text-[#8A1F31] hover:underline"
          >
            Open full How-to Guide →
          </Link>
          <button
            type="button"
            onClick={onClose}
            className="min-h-[40px] rounded-xl bg-[#1B1B1F] px-4 py-2 text-xs font-bold text-white hover:bg-black cursor-pointer"
          >
            Got it
          </button>
        </div>
      </div>
    </div>
  );
}

// ==========================================
// 6. Click-to-Edit Inline Table Cell (Enter to save)
// ==========================================
export function InlineEditableCell({
  value,
  type = 'text',
  options,
  displayFormatter,
  onSave,
  className = '',
}: {
  value: string | number;
  type?: 'text' | 'number' | 'date' | 'select';
  options?: string[];
  displayFormatter?: (val: string | number) => string;
  onSave: (nextValue: string | number) => void | Promise<void>;
  className?: string;
}) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(String(value ?? ''));

  useEffect(() => {
    setDraft(String(value ?? ''));
  }, [value]);

  const commit = async () => {
    setEditing(false);
    const parsed = type === 'number' ? Number(draft) || 0 : draft;
    if (String(parsed) !== String(value ?? '')) {
      await onSave(parsed);
    }
  };

  if (editing) {
    return (
      <div className="flex items-center gap-1" onClick={(e) => e.stopPropagation()}>
        {type === 'select' && options ? (
          <select
            autoFocus
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onBlur={() => void commit()}
            onKeyDown={(e) => {
              if (e.key === 'Enter') void commit();
              if (e.key === 'Escape') {
                setDraft(String(value ?? ''));
                setEditing(false);
              }
            }}
            className="w-full min-w-[110px] rounded-lg border border-[#8A1F31] ring-2 ring-[#8A1F31]/15 bg-white px-2 py-1 text-xs font-medium text-[#1F1A1C] focus:outline-none"
          >
            {options.map((opt) => (
              <option key={opt} value={opt}>
                {opt}
              </option>
            ))}
          </select>
        ) : (
          <input
            autoFocus
            type={type}
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onBlur={() => void commit()}
            onKeyDown={(e) => {
              if (e.key === 'Enter') void commit();
              if (e.key === 'Escape') {
                setDraft(String(value ?? ''));
                setEditing(false);
              }
            }}
            className="w-full min-w-[90px] rounded-lg border border-[#8A1F31] ring-2 ring-[#8A1F31]/15 bg-white px-2 py-1 text-xs font-medium text-[#1F1A1C] focus:outline-none"
          />
        )}
        <button
          type="button"
          onMouseDown={(e) => {
            e.preventDefault();
            void commit();
          }}
          className="rounded-md bg-[#8A1F31] p-1 text-white"
          title="Save (Enter)"
        >
          <Check className="h-3.5 w-3.5" />
        </button>
      </div>
    );
  }

  const shown = displayFormatter ? displayFormatter(value) : String(value ?? '—');

  return (
    <button
      type="button"
      onClick={(e) => {
        e.stopPropagation();
        setEditing(true);
      }}
      title="Click to edit, then press Enter to save"
      className={`group inline-flex max-w-full items-center gap-1.5 rounded-lg px-1.5 py-1 text-left hover:bg-[#FFF2EC] transition cursor-pointer ${className}`}
    >
      <span className="truncate">{shown || '—'}</span>
      <Pencil className="h-3 w-3 shrink-0 text-[#8A1F31] opacity-0 group-hover:opacity-70 transition" />
    </button>
  );
}

// ==========================================
// 7. Reason Prompt Modal (for Money & Grade edits)
// ==========================================
export function ReasonConfirmModal({
  open,
  title,
  description,
  confirmLabel = 'Save change',
  onCancel,
  onConfirm,
}: {
  open: boolean;
  title: string;
  description: string;
  confirmLabel?: string;
  onCancel: () => void;
  onConfirm: (reason: string) => void;
}) {
  const [reason, setReason] = useState('');

  useEffect(() => {
    if (open) setReason('');
  }, [open]);

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
      <div className="w-full max-w-md rounded-2xl bg-white p-6 shadow-2xl">
        <div className="flex items-start gap-3">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-amber-100 text-amber-800">
            <AlertTriangle className="h-5 w-5" />
          </div>
          <div>
            <h3 className="font-display text-base font-semibold text-[#1F1A1C]">{title}</h3>
            <p className="mt-1 text-xs leading-relaxed text-[#1F1A1C]/70">{description}</p>
          </div>
        </div>

        <label className="mt-4 block text-xs font-bold text-[#1F1A1C]">
          Short reason for the audit log <span className="text-[#8A1F31]">*</span>
        </label>
        <input
          type="text"
          autoFocus
          value={reason}
          onChange={(e) => setReason(e.target.value)}
          placeholder="e.g. Applied sibling discount / Corrected speaking score"
          onKeyDown={(e) => {
            if (e.key === 'Enter' && reason.trim().length >= 3) {
              onConfirm(reason.trim());
            }
          }}
          className="mt-1.5 w-full rounded-xl border border-black/15 px-3.5 py-2.5 text-sm text-[#1F1A1C] focus:border-[#8A1F31] focus:outline-none"
        />

        <div className="mt-5 flex items-center justify-end gap-2">
          <button
            type="button"
            onClick={onCancel}
            className="min-h-[42px] rounded-xl border border-black/15 px-4 py-2 text-xs font-bold text-[#1F1A1C] hover:bg-black/5 cursor-pointer"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={reason.trim().length < 3}
            onClick={() => onConfirm(reason.trim())}
            className="min-h-[42px] rounded-xl bg-[#8A1F31] px-4 py-2 text-xs font-bold text-white hover:bg-[#701827] disabled:opacity-40 cursor-pointer"
          >
            {confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}
