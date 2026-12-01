import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Eye,
  EyeOff,
  ExternalLink,
  Filter,
  FolderSync,
  Link2,
  RefreshCw,
  Search,
  Sparkles,
  X,
} from 'lucide-react';
import {
  ClassCohort,
  ClassLessonDoc,
  ClassSession,
  ContentLessonDoc,
  LessonItem,
  Quiz,
  StudioAssessment,
  UserProfile,
} from '../types/hq';
import {
  checkAllGoogleLinksInInventory,
  InventoryMaterialItem,
  MaterialSourceCollection,
  scanAllMaterialsInventory,
  SyncExistingMaterialsResult,
  syncExistingMaterialsToClassLessons,
} from '../utils/materialInventory';
import {
  checkGoogleFileSharing,
  GoogleShareCheckResult,
  isGoogleDriveOrSlidesUrl,
} from '../utils/myanmar';
import {
  saveClassLesson,
  saveContentLesson,
  saveLessonItem,
  syncLessonItemToClassLessons,
} from '../services/firestoreService';
import { useTranslation } from 'react-i18next';

interface MaterialInventorySyncModalProps {
  open: boolean;
  onClose: () => void;
  classes: ClassCohort[];
  sessions: ClassSession[];
  classLessons: ClassLessonDoc[];
  contentLessons: ContentLessonDoc[];
  lessonItems: LessonItem[];
  quizzes: Quiz[];
  assessments: StudioAssessment[];
  users: UserProfile[];
  actor: { uid: string; email: string; role: string };
  initialClassId?: string;
  onToast?: (msg: string) => void;
}

const SOURCE_LABELS: Record<MaterialSourceCollection, string> = {
  classLessons: 'Class Lessons (new)',
  contentTree: 'Content Studio (master)',
  lessonItems: 'Legacy Lesson Items',
  'sessions.lessonNotes': 'Session Notes',
  'classes.lessonNotes': 'Class Notes',
  quizzes: 'Quizzes / Practice',
  assessments: 'Assessments',
};

export const MaterialInventorySyncModal: React.FC<MaterialInventorySyncModalProps> = ({
  open,
  onClose,
  classes,
  sessions,
  classLessons,
  contentLessons,
  lessonItems,
  quizzes,
  assessments,
  users,
  actor,
  initialClassId = 'ALL',
  onToast,
}) => {
  const { t } = useTranslation();
  const [classFilter, setClassFilter] = useState<string>(initialClassId);
  const [sourceFilter, setSourceFilter] = useState<string>('ALL');
  const [statusFilter, setStatusFilter] = useState<'all' | 'hidden' | 'needs_sync' | 'drafts'>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [googleShareCache, setGoogleShareCache] = useState<Record<string, GoogleShareCheckResult>>({});
  const [checkingGoogleAll, setCheckingGoogleAll] = useState(false);
  const [checkingSingleUrl, setCheckingSingleUrl] = useState<string | null>(null);
  const [draftDecisions, setDraftDecisions] = useState<Record<string, 'publish' | 'keep_draft'>>({});
  const [syncing, setSyncing] = useState(false);
  const [fixingItemId, setFixingItemId] = useState<string | null>(null);
  const [syncReport, setSyncReport] = useState<SyncExistingMaterialsResult | null>(null);

  useEffect(() => {
    if (open) {
      setClassFilter(initialClassId || 'ALL');
    }
  }, [open, initialClassId]);

  const inventory = useMemo(
    () =>
      scanAllMaterialsInventory({
        classes,
        sessions,
        classLessons,
        contentLessons,
        lessonItems,
        quizzes,
        assessments,
        users,
        googleShareCache,
      }),
    [
      classes,
      sessions,
      classLessons,
      contentLessons,
      lessonItems,
      quizzes,
      assessments,
      users,
      googleShareCache,
    ]
  );

  const filteredItems = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return inventory.items.filter((item) => {
      if (classFilter !== 'ALL' && item.classId !== classFilter && item.suggestedClassId !== classFilter) {
        return false;
      }
      if (sourceFilter !== 'ALL' && item.sourceCollection !== sourceFilter) {
        return false;
      }
      if (statusFilter === 'hidden' && item.canStudentSee) return false;
      if (statusFilter === 'needs_sync' && !item.needsSyncToClassLesson) return false;
      if (statusFilter === 'drafts' && !item.isDraftByStaff) return false;
      if (q) {
        const hay = `${item.title} ${item.type} ${item.className} ${item.lessonCode} ${item.sessionLabel} ${item.hiddenReasons.join(' ')}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [inventory.items, classFilter, sourceFilter, statusFilter, searchQuery]);

  if (!open) return null;

  const isOwner = actor.role === 'owner' || actor.role === 'admin';
  const topReasons = Object.entries(inventory.reasonCounts)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 6);

  const handleCheckAllGoogleLinks = async () => {
    setCheckingGoogleAll(true);
    try {
      const res = await checkAllGoogleLinksInInventory(inventory.items);
      setGoogleShareCache((prev) => ({ ...prev, ...res }));
      const privCount = Object.values(res).filter((r) => r.status === 'private').length;
      onToast?.(
        privCount > 0
          ? `Checked ${Object.keys(res).length} Google links — ${privCount} private file(s) need sharing updated.`
          : `Checked ${Object.keys(res).length} Google links — all accessible to students.`
      );
    } finally {
      setCheckingGoogleAll(false);
    }
  };

  const handleCheckSingleGoogleLink = async (url: string) => {
    setCheckingSingleUrl(url);
    try {
      const res = await checkGoogleFileSharing(url, true);
      setGoogleShareCache((prev) => ({ ...prev, [url]: res }));
    } finally {
      setCheckingSingleUrl(null);
    }
  };

  const handleSyncExistingMaterials = async () => {
    setSyncing(true);
    try {
      const result = await syncExistingMaterialsToClassLessons({
        inventory,
        classes,
        sessions,
        classLessons,
        draftDecisions,
        actor,
      });
      setSyncReport(result);
      onToast?.(
        `Sync complete: ${result.linked.length} linked, ${result.skipped.length} skipped, ${result.publishedDrafts} draft(s) published.`
      );
    } catch (err) {
      onToast?.(err instanceof Error ? err.message : 'Sync failed');
    } finally {
      setSyncing(false);
    }
  };

  const handleQuickFixItem = async (
    item: InventoryMaterialItem,
    action: 'publish' | 'make_visible' | 'link_class'
  ) => {
    setFixingItemId(item.id);
    try {
      if (action === 'publish') {
        if (item.sourceCollection === 'lessonItems' && item.rawLessonItem) {
          const cohort = classes.find((c) => c.id === (item.classId || item.suggestedClassId));
          const updated: LessonItem = {
            ...item.rawLessonItem,
            published: true,
            studentIds: cohort ? cohort.studentIds : item.rawLessonItem.studentIds || [],
          };
          await saveLessonItem(updated);
          await syncLessonItemToClassLessons({
            item: updated,
            cohorts: classes,
            sessions,
            existingClassLessons: classLessons,
            actor,
          });
          onToast?.(`Published & linked "${item.title}" to Student Portal.`);
        } else if (item.sourceCollection === 'contentTree' && item.rawContentLesson) {
          await saveContentLesson(
            {
              ...item.rawContentLesson,
              status: 'published',
            },
            actor,
            false
          );
          onToast?.(`Published master lesson "${item.rawContentLesson.title}".`);
        }
      } else if (action === 'make_visible') {
        if (item.sourceCollection === 'classLessons' && item.rawClassLesson && item.blockId) {
          const cohort = classes.find((c) => c.id === item.rawClassLesson!.classId);
          if (cohort) {
            const updatedBlocks = (item.rawClassLesson.blocks || []).map((b) =>
              b.id === item.blockId
                ? { ...b, visibilityWindow: 'always' as const, assignTo: 'all_students' as const, assignedStudentIds: undefined }
                : b
            );
            await saveClassLesson({
              classLesson: { ...item.rawClassLesson, blocks: updatedBlocks },
              cohort,
              recordVersion: false,
              notifyStudents: true,
              actor,
            });
            onToast?.(`"${item.title}" is now always visible to all students in ${cohort.name}.`);
          }
        } else if (item.sourceCollection === 'lessonItems' && item.rawLessonItem) {
          const cohort = classes.find((c) => c.id === (item.classId || item.suggestedClassId));
          const updated: LessonItem = {
            ...item.rawLessonItem,
            published: true,
            releaseDate: '',
            assignedStudentIds: undefined,
            studentIds: cohort ? cohort.studentIds : item.rawLessonItem.studentIds || [],
          };
          await saveLessonItem(updated);
          await syncLessonItemToClassLessons({
            item: updated,
            cohorts: classes,
            sessions,
            existingClassLessons: classLessons,
            actor,
          });
          onToast?.(`"${item.title}" is now visible immediately.`);
        }
      } else if (action === 'link_class') {
        if (item.sourceCollection === 'lessonItems' && item.rawLessonItem) {
          const updated: LessonItem = {
            ...item.rawLessonItem,
            published: true,
          };
          const count = await syncLessonItemToClassLessons({
            item: updated,
            cohorts: classes,
            sessions,
            existingClassLessons: classLessons,
            actor,
          });
          onToast?.(
            count > 0
              ? `Linked "${item.title}" to ${count} class lesson(s).`
              : `No active class found at level ${item.levelId} to link.`
          );
        }
      }
    } catch (err) {
      onToast?.(err instanceof Error ? err.message : 'Quick fix failed');
    } finally {
      setFixingItemId(null);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-2 sm:p-4 overflow-y-auto">
      <div className="bg-[#FCF8F7] dark:bg-[#151214] border border-[#EFE5E3] dark:border-[#2E272B] rounded-3xl shadow-2xl w-full max-w-6xl max-h-[94vh] flex flex-col overflow-hidden">
        {/* Header */}
        <div className="px-5 py-4 bg-white dark:bg-[#1F1A1D] border-b border-[#EFE5E3] dark:border-[#2E272B] flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-lg font-bold text-[#1F1A1C] dark:text-[#F4EDEF] flex items-center gap-2">
              <FolderSync className="w-5 h-5 text-[#8A1F31]" />
              {t('materials.inventoryTitle') || 'Material Inventory & Student Visibility Sync'}
            </h2>
            <p className="text-xs text-[#6E6468] dark:text-[#A99EA2] mt-0.5">
              {t('materials.inventorySubtitle') ||
                'Scans every class lesson, Content Studio master, legacy lesson item, session note, quiz, and assessment — shows why students can or cannot see each item.'}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => void handleCheckAllGoogleLinks()}
              disabled={checkingGoogleAll}
              className="hq-btn-secondary text-xs py-2 px-3 cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${checkingGoogleAll ? 'animate-spin' : ''}`} />
              <span>{checkingGoogleAll ? 'Checking Google links…' : t('materials.checkGoogleLinks') || 'Check Google links'}</span>
            </button>
            {isOwner && (
              <button
                type="button"
                onClick={() => void handleSyncExistingMaterials()}
                disabled={syncing}
                className="hq-btn-primary text-xs py-2 px-4 cursor-pointer"
              >
                <Sparkles className="w-3.5 h-3.5" />
                <span>
                  {syncing
                    ? t('materials.syncing') || 'Syncing existing materials…'
                    : t('materials.syncExistingBtn') || 'Sync existing materials'}
                </span>
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              className="p-2 rounded-xl text-[#6E6468] hover:bg-[#FAF5F4] cursor-pointer"
              aria-label="Close"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-5 space-y-4">
          {/* Summary KPI Row */}
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5">
            <div className="p-3 rounded-2xl bg-white dark:bg-[#1F1A1D] border border-[#EFE5E3] dark:border-[#2E272B]">
              <div className="text-[11px] text-[#6E6468]">Total found</div>
              <div className="text-xl font-bold text-[#1F1A1C] dark:text-[#F4EDEF] tabular-nums">
                {inventory.totalFound}
              </div>
            </div>
            <div className="p-3 rounded-2xl bg-[#EEF7F1] dark:bg-[#1E633D]/20 border border-[#2E8B57]/30">
              <div className="text-[11px] text-[#1E633D] dark:text-[#7BE0A8]">Visible to students</div>
              <div className="text-xl font-bold text-[#1E633D] dark:text-[#7BE0A8] tabular-nums">
                {inventory.visibleCount}
              </div>
            </div>
            <div className="p-3 rounded-2xl bg-[#FFF6E0] dark:bg-[#2F2414] border border-[#D49B27]/40">
              <div className="text-[11px] text-[#8F5B14] dark:text-[#FFD23F]">Hidden / Blocked</div>
              <div className="text-xl font-bold text-[#8F5B14] dark:text-[#FFD23F] tabular-nums">
                {inventory.hiddenCount}
              </div>
            </div>
            <div className="p-3 rounded-2xl bg-[#FFF2EC] dark:bg-[#2A1D21] border border-[#8A1F31]/30">
              <div className="text-[11px] text-[#8A1F31] dark:text-[#FF8FA3]">Needs Sync</div>
              <div className="text-xl font-bold text-[#8A1F31] dark:text-[#FF8FA3] tabular-nums">
                {inventory.needsSyncCount}
              </div>
            </div>
            <div className="p-3 rounded-2xl bg-white dark:bg-[#1F1A1D] border border-[#EFE5E3] dark:border-[#2E272B]">
              <div className="text-[11px] text-[#6E6468]">Drafts (choose below)</div>
              <div className="text-xl font-bold text-[#1F1A1C] dark:text-[#F4EDEF] tabular-nums">
                {inventory.draftCount}
              </div>
            </div>
            <div className="p-3 rounded-2xl bg-[#FCEBEA] dark:bg-[#3A191B] border border-[#C4342D]/30">
              <div className="text-[11px] text-[#9B1C1C] dark:text-[#FCA5A5]">Private Google links</div>
              <div className="text-xl font-bold text-[#9B1C1C] dark:text-[#FCA5A5] tabular-nums">
                {inventory.googlePrivateCount}
              </div>
            </div>
          </div>

          {/* Reasons Breakdown */}
          {topReasons.length > 0 && (
            <div className="p-3.5 rounded-2xl bg-white dark:bg-[#1F1A1D] border border-[#EFE5E3] dark:border-[#2E272B] space-y-2">
              <div className="text-xs font-bold text-[#1F1A1C] dark:text-[#F4EDEF] flex items-center gap-1.5">
                <AlertTriangle className="w-4 h-4 text-[#D49B27]" />
                Why materials are hidden or unlinked right now:
              </div>
              <div className="flex flex-wrap gap-2">
                {topReasons.map(([reason, count]) => (
                  <span
                    key={reason}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-[#FCF8F7] dark:bg-[#151214] border border-[#EFE5E3] dark:border-[#2E272B] text-xs text-[#4E464A] dark:text-[#D5CBD0]"
                  >
                    <strong className="text-[#8A1F31] tabular-nums">{count}</strong>
                    <span>{reason}</span>
                  </span>
                ))}
              </div>
            </div>
          )}

          {/* Sync Report Banner */}
          {syncReport && (
            <div className="p-4 rounded-2xl bg-[#EEF7F1] dark:bg-[#162C20] border border-[#2E8B57]/40 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="text-sm font-bold text-[#1E633D] dark:text-[#7BE0A8] flex items-center gap-2">
                  <CheckCircle2 className="w-4 h-4" />
                  Sync Existing Materials Report — {syncReport.linked.length} linked · {syncReport.skipped.length} skipped · {syncReport.publishedDrafts} draft(s) published · {syncReport.backfilledStudentDocs} roster doc(s) fixed
                </div>
                <button
                  type="button"
                  onClick={() => setSyncReport(null)}
                  className="text-xs text-[#1E633D] hover:underline cursor-pointer"
                >
                  Dismiss
                </button>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
                <div className="bg-white/90 dark:bg-[#1F1A1D] rounded-xl p-3 border border-[#2E8B57]/20 max-h-48 overflow-y-auto space-y-1.5">
                  <div className="font-bold text-[#1E633D] dark:text-[#7BE0A8]">
                    Linked ({syncReport.linked.length})
                  </div>
                  {syncReport.linked.length === 0 ? (
                    <p className="text-[#6E6468]">No new items needed linking.</p>
                  ) : (
                    syncReport.linked.map((row, idx) => (
                      <div key={idx} className="border-b border-[#F4ECEA] dark:border-[#2E272B] pb-1">
                        <span className="font-semibold text-[#1F1A1C] dark:text-[#F4EDEF]">{row.title}</span>{' '}
                        <span className="text-[#6E6468]">→ {row.className} · {row.sessionLabel}</span>
                        <div className="text-[11px] text-[#1E633D]">{row.reason}</div>
                      </div>
                    ))
                  )}
                </div>
                <div className="bg-white/90 dark:bg-[#1F1A1D] rounded-xl p-3 border border-[#EFE5E3] dark:border-[#2E272B] max-h-48 overflow-y-auto space-y-1.5">
                  <div className="font-bold text-[#6E6468]">
                    Skipped ({syncReport.skipped.length})
                  </div>
                  {syncReport.skipped.length === 0 ? (
                    <p className="text-[#6E6468]">Nothing skipped.</p>
                  ) : (
                    syncReport.skipped.map((row, idx) => (
                      <div key={idx} className="border-b border-[#F4ECEA] dark:border-[#2E272B] pb-1">
                        <span className="font-semibold text-[#1F1A1C] dark:text-[#F4EDEF]">{row.title}</span>{' '}
                        <span className="text-[#6E6468]">({row.className})</span>
                        <div className="text-[11px] text-[#8F5B14]">{row.reason}</div>
                      </div>
                    ))
                  )}
                </div>
              </div>
            </div>
          )}

          {/* Filters */}
          <div className="p-3.5 rounded-2xl bg-white dark:bg-[#1F1A1D] border border-[#EFE5E3] dark:border-[#2E272B] flex flex-wrap items-center gap-2.5">
            <div className="relative flex-1 min-w-[200px]">
              <Search className="w-3.5 h-3.5 text-[#9A8F93] absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search by title, class, session, reason…"
                className="hq-input text-xs pl-8 py-2"
              />
            </div>

            <div className="flex items-center gap-1.5">
              <Filter className="w-3.5 h-3.5 text-[#6E6468]" />
              <select
                value={classFilter}
                onChange={(e) => setClassFilter(e.target.value)}
                className="hq-input text-xs py-2 max-w-[220px]"
              >
                <option value="ALL">All classes ({classes.length})</option>
                {classes.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name} ({c.levelId} · {c.studentIds.length} students)
                  </option>
                ))}
              </select>
            </div>

            <select
              value={sourceFilter}
              onChange={(e) => setSourceFilter(e.target.value)}
              className="hq-input text-xs py-2 max-w-[200px]"
            >
              <option value="ALL">All storage locations</option>
              {(Object.keys(SOURCE_LABELS) as MaterialSourceCollection[]).map((src) => (
                <option key={src} value={src}>
                  {SOURCE_LABELS[src]} ({inventory.bySource[src]})
                </option>
              ))}
            </select>

            <div className="inline-flex rounded-xl border border-[#EFE5E3] dark:border-[#2E272B] p-0.5 bg-[#FCF8F7] dark:bg-[#151214] text-xs">
              {(
                [
                  { id: 'all', label: 'All' },
                  { id: 'hidden', label: 'Hidden' },
                  { id: 'needs_sync', label: 'Needs sync' },
                  { id: 'drafts', label: 'Drafts' },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setStatusFilter(tab.id)}
                  className={`px-2.5 py-1 rounded-lg font-semibold cursor-pointer ${
                    statusFilter === tab.id
                      ? 'bg-[#8A1F31] text-white'
                      : 'text-[#6E6468] hover:text-[#1F1A1C]'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>
          </div>

          {/* Inventory List */}
          <div className="space-y-2">
            {filteredItems.length === 0 ? (
              <div className="p-8 rounded-2xl border border-dashed border-[#DECFC9] dark:border-[#3A3236] text-center text-sm text-[#6E6468]">
                No materials match your current filters.
              </div>
            ) : (
              filteredItems.map((item) => {
                const draftChoice = draftDecisions[item.id] || 'keep_draft';
                const isGoogle = Boolean(item.url && isGoogleDriveOrSlidesUrl(item.url));
                const isPrivateGoogle = item.googleShareStatus === 'private';

                return (
                  <div
                    key={item.id}
                    className={`p-3.5 rounded-2xl border transition-colors ${
                      isPrivateGoogle
                        ? 'bg-[#FCEBEA]/50 dark:bg-[#2F1618] border-[#C4342D]/40'
                        : item.canStudentSee
                          ? 'bg-white dark:bg-[#1F1A1D] border-[#EFE5E3] dark:border-[#2E272B]'
                          : 'bg-[#FFFDF8] dark:bg-[#1D1917] border-[#EED9A7] dark:border-[#4F4024]'
                    }`}
                  >
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div className="space-y-1 min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-sm font-bold text-[#1F1A1C] dark:text-[#F4EDEF]">
                            {item.title}
                          </span>
                          <span className="px-2 py-0.5 rounded-md bg-[#FAF5F4] dark:bg-[#2A2327] text-[11px] font-semibold text-[#6E6468]">
                            {item.type}
                          </span>
                          <span className="px-2 py-0.5 rounded-md bg-[#F3EEF8] dark:bg-[#282032] text-[11px] font-medium text-[#5B3E80] dark:text-[#D5C3F0]">
                            {SOURCE_LABELS[item.sourceCollection]}
                          </span>
                          {item.canStudentSee ? (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-[#EEF7F1] text-[#1E633D] text-[11px] font-semibold">
                              <Eye className="w-3 h-3" />
                              Visible to: {item.visibleStudentCount}/{item.totalClassStudents}{' '}
                              {item.totalClassStudents === 1 ? 'student' : 'students'}
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-[#FFF6E0] text-[#8F5B14] text-[11px] font-semibold">
                              <EyeOff className="w-3 h-3" />
                              Visible to: {item.visibleStudentCount}/{item.totalClassStudents}{' '}
                              {item.totalClassStudents === 1 ? 'student' : 'students'}
                            </span>
                          )}
                        </div>

                        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-[#6E6468] dark:text-[#A99EA2]">
                          <span>
                            <strong>Class:</strong> {item.className} ({item.levelId})
                          </span>
                          <span>
                            <strong>Session:</strong> {item.sessionLabel}
                            {item.lessonCode ? ` · ${item.lessonCode}` : ''}
                          </span>
                          <span>
                            <strong>Visibility:</strong> {item.visibilitySetting}
                          </span>
                          <span>
                            <strong>Status:</strong> {item.status}
                          </span>
                        </div>

                        {item.url && (
                          <div className="flex flex-wrap items-center gap-2 text-[11px]">
                            <a
                              href={item.url}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="text-[#8A1F31] hover:underline inline-flex items-center gap-1 truncate max-w-md"
                            >
                              <Link2 className="w-3 h-3 shrink-0" />
                              <span className="truncate">{item.url}</span>
                              <ExternalLink className="w-3 h-3 shrink-0" />
                            </a>
                            {isGoogle && (
                              <button
                                type="button"
                                disabled={checkingSingleUrl === item.url}
                                onClick={() => void handleCheckSingleGoogleLink(item.url!)}
                                className="px-2 py-0.5 rounded-md border border-[#EFE5E3] bg-white text-[11px] font-medium text-[#4E464A] hover:border-[#8A1F31] inline-flex items-center gap-1 cursor-pointer"
                              >
                                <RefreshCw className={`w-3 h-3 ${checkingSingleUrl === item.url ? 'animate-spin' : ''}`} />
                                Check again
                              </button>
                            )}
                          </div>
                        )}

                        {isPrivateGoogle && (
                          <div className="mt-1.5 rounded-xl bg-[#FCEBEA] border border-[#C4342D]/40 px-3 py-2 text-xs font-medium text-[#9B1C1C] flex items-center gap-2">
                            <AlertTriangle className="w-4 h-4 shrink-0 text-[#C4342D]" />
                            <span>
                              This file is private — set sharing to &apos;Anyone with the link can view&apos; so students can open it
                            </span>
                          </div>
                        )}

                        {item.hiddenReasons.length > 0 && (
                          <ul className="mt-1 space-y-0.5 text-xs text-[#8F5B14] dark:text-[#FFD23F] list-disc pl-4">
                            {item.hiddenReasons.map((r, idx) => (
                              <li key={idx}>{r}</li>
                            ))}
                          </ul>
                        )}
                      </div>

                      {/* Right Actions: Draft choice + One-click fixes */}
                      <div className="flex flex-col items-end gap-1.5 shrink-0">
                        {item.isDraftByStaff && isOwner && (
                          <div className="inline-flex rounded-xl border border-[#8A1F31]/30 bg-white dark:bg-[#151214] p-0.5 text-[11px]">
                            <button
                              type="button"
                              onClick={() =>
                                setDraftDecisions((prev) => ({ ...prev, [item.id]: 'publish' }))
                              }
                              className={`px-2.5 py-1 rounded-lg font-semibold cursor-pointer ${
                                draftChoice === 'publish'
                                  ? 'bg-[#2E8B57] text-white'
                                  : 'text-[#6E6468] hover:text-[#1F1A1C]'
                              }`}
                            >
                              Publish on Sync
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                setDraftDecisions((prev) => ({ ...prev, [item.id]: 'keep_draft' }))
                              }
                              className={`px-2.5 py-1 rounded-lg font-semibold cursor-pointer ${
                                draftChoice === 'keep_draft'
                                  ? 'bg-[#6E6468] text-white'
                                  : 'text-[#6E6468] hover:text-[#1F1A1C]'
                              }`}
                            >
                              Keep draft
                            </button>
                          </div>
                        )}

                        <div className="flex flex-wrap justify-end gap-1.5">
                          {item.isDraftByStaff && (item.sourceCollection === 'lessonItems' || item.sourceCollection === 'contentTree') && (
                            <button
                              type="button"
                              disabled={fixingItemId === item.id}
                              onClick={() => void handleQuickFixItem(item, 'publish')}
                              className="px-2.5 py-1 rounded-lg bg-[#2E8B57] text-white text-[11px] font-semibold cursor-pointer hover:bg-[#246F45] disabled:opacity-50"
                            >
                              Publish now
                            </button>
                          )}
                          {!item.canStudentSee &&
                            (item.sourceCollection === 'classLessons' || item.sourceCollection === 'lessonItems') && (
                              <button
                                type="button"
                                disabled={fixingItemId === item.id}
                                onClick={() => void handleQuickFixItem(item, 'make_visible')}
                                className="px-2.5 py-1 rounded-lg bg-[#8A1F31] text-white text-[11px] font-semibold cursor-pointer hover:bg-[#701827] disabled:opacity-50"
                              >
                                Make visible now
                              </button>
                            )}
                          {item.needsSyncToClassLesson && item.sourceCollection === 'lessonItems' && (
                            <button
                              type="button"
                              disabled={fixingItemId === item.id}
                              onClick={() => void handleQuickFixItem(item, 'link_class')}
                              className="px-2.5 py-1 rounded-lg border border-[#8A1F31]/40 bg-white text-[#8A1F31] text-[11px] font-semibold cursor-pointer hover:bg-[#FFF2EC] disabled:opacity-50"
                            >
                              Link to class
                            </button>
                          )}
                        </div>
                      </div>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
