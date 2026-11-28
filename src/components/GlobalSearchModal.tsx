import React, { useEffect, useMemo, useState } from 'react';
import {
  BookOpen,
  ClipboardCheck,
  FileText,
  GraduationCap,
  Search,
  UserPlus,
  Users,
  X,
} from 'lucide-react';

export interface GlobalSearchItem {
  id: string;
  category: 'Student' | 'Class' | 'Lesson' | 'Quiz' | 'Invoice' | 'Lead';
  title: string;
  subtitle?: string;
  badge?: string;
  onSelect: () => void;
}

export function GlobalSearchModal({
  open,
  onClose,
  items,
}: {
  open: boolean;
  onClose: () => void;
  items: GlobalSearchItem[];
}) {
  const [query, setQuery] = useState('');
  const [catFilter, setCatFilter] = useState<'ALL' | GlobalSearchItem['category']>('ALL');

  useEffect(() => {
    if (open) {
      setQuery('');
      setCatFilter('ALL');
    }
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  const availableCategories = useMemo(() => {
    const set = new Set<GlobalSearchItem['category']>();
    for (const i of items) set.add(i.category);
    return Array.from(set);
  }, [items]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return items
      .filter((item) => {
        if (catFilter !== 'ALL' && item.category !== catFilter) return false;
        if (!q) return true;
        return (
          item.title.toLowerCase().includes(q) ||
          (item.subtitle || '').toLowerCase().includes(q) ||
          (item.badge || '').toLowerCase().includes(q) ||
          item.category.toLowerCase().includes(q)
        );
      })
      .slice(0, 30);
  }, [items, query, catFilter]);

  if (!open) return null;

  const iconFor = (cat: GlobalSearchItem['category']) => {
    switch (cat) {
      case 'Student':
        return <Users className="h-4 w-4 text-[#8A1F31]" />;
      case 'Class':
        return <GraduationCap className="h-4 w-4 text-[#8A1F31]" />;
      case 'Lesson':
        return <BookOpen className="h-4 w-4 text-emerald-700" />;
      case 'Quiz':
        return <ClipboardCheck className="h-4 w-4 text-amber-700" />;
      case 'Invoice':
        return <FileText className="h-4 w-4 text-indigo-700" />;
      case 'Lead':
        return <UserPlus className="h-4 w-4 text-rose-700" />;
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center bg-black/50 p-4 pt-14 md:pt-20 backdrop-blur-[1px]"
      onClick={onClose}
    >
      <div
        className="w-full max-w-2xl overflow-hidden rounded-2xl bg-white shadow-2xl border border-black/10"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center gap-3 border-b border-black/10 px-4 py-3.5">
          <Search className="h-5 w-5 text-[#8A1F31] shrink-0" />
          <input
            autoFocus
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search students, classes, lessons, quizzes, invoices..."
            className="flex-1 bg-transparent text-sm font-medium text-[#1F1A1C] placeholder:text-[#1F1A1C]/45 focus:outline-none"
          />
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-[#1F1A1C]/60 hover:bg-black/5 cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {availableCategories.length > 1 && (
          <div className="flex flex-wrap items-center gap-1.5 border-b border-black/5 bg-[#FFF2EC]/60 px-4 py-2">
            <button
              type="button"
              onClick={() => setCatFilter('ALL')}
              className={`rounded-lg px-2.5 py-1 text-[11px] font-bold transition cursor-pointer ${
                catFilter === 'ALL'
                  ? 'bg-[#8A1F31] text-white'
                  : 'bg-white text-[#1F1A1C]/70 hover:bg-black/5'
              }`}
            >
              All ({items.length})
            </button>
            {availableCategories.map((cat) => (
              <button
                key={cat}
                type="button"
                onClick={() => setCatFilter(cat)}
                className={`rounded-lg px-2.5 py-1 text-[11px] font-bold transition cursor-pointer ${
                  catFilter === cat
                    ? 'bg-[#8A1F31] text-white'
                    : 'bg-white text-[#1F1A1C]/70 hover:bg-black/5'
                }`}
              >
                {cat}s
              </button>
            ))}
          </div>
        )}

        <div className="max-h-[58vh] overflow-y-auto divide-y divide-black/5">
          {filtered.length === 0 ? (
            <div className="px-6 py-10 text-center">
              <p className="text-sm font-bold text-[#1F1A1C]">No matches found</p>
              <p className="mt-1 text-xs text-[#1F1A1C]/60">
                Try a different name, class code, quiz title, or invoice number.
              </p>
            </div>
          ) : (
            filtered.map((item) => (
              <button
                key={`${item.category}-${item.id}`}
                type="button"
                onClick={() => {
                  onClose();
                  item.onSelect();
                }}
                className="flex w-full items-center justify-between gap-3 px-4 py-3 text-left hover:bg-[#FFF2EC] transition cursor-pointer"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#FFF2EC]">
                    {iconFor(item.category)}
                  </div>
                  <div className="min-w-0">
                    <p className="truncate text-sm font-bold text-[#1F1A1C]">{item.title}</p>
                    {item.subtitle && (
                      <p className="truncate text-xs text-[#1F1A1C]/60">{item.subtitle}</p>
                    )}
                  </div>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  {item.badge && (
                    <span className="rounded-md bg-black/5 px-2 py-0.5 text-[11px] font-bold text-[#1F1A1C]/75">
                      {item.badge}
                    </span>
                  )}
                  <span className="text-[11px] font-bold text-[#8A1F31]">{item.category}</span>
                </div>
              </button>
            ))
          )}
        </div>
      </div>
    </div>
  );
}
