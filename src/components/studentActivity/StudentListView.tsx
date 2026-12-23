import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowDown,
  ArrowUp,
  Bell,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Circle,
  Clock,
  Download,
  HelpCircle,
  LayoutList,
  MessageSquare,
  MoreHorizontal,
  PlusCircle,
  Search,
  StickyNote,
  Table2,
  UserCheck,
  X,
} from 'lucide-react';
import { ClassCohort, TeacherAlertSettings } from '../../types/hq';
import {
  ALL_CANONICAL_LEVELS,
  AVERAGE_SCORE_DEFINITION,
  ComputedStudentRow,
  getInitials,
  getLevelDisplayInfo,
  getTimeZoneDisplayName,
} from '../../utils/studentActivityAnalytics';

export type ListStatusFilter =
  | 'ALL'
  | 'ONLINE'
  | 'ACTIVE_WEEK'
  | 'INACTIVE_7D'
  | 'LOW_AVG_60'
  | 'MISSED_2'
  | 'PENDING_MARKING';

export type ListSortKey =
  | 'attention'
  | 'name'
  | 'level'
  | 'status'
  | 'lastActivity'
  | 'progress'
  | 'averageScore'
  | 'weekMinutes';

export type ListViewMode = 'table' | 'by_class';
export type ListDensity = 'comfortable' | 'compact';

export interface TeacherAlertItem {
  id: string;
  studentId: string;
  studentName: string;
  type: keyof TeacherAlertSettings;
  text: string;
  severity: 'red' | 'amber';
}

interface StudentListViewProps {
  isOwnerOrAdmin: boolean;
  teacherTimeZone: string;
  rows: ComputedStudentRow[];
  visibleClasses: ClassCohort[];
  loading?: boolean;
  errorMessage?: string | null;
  onRetry?: () => void;

  // Filter & view state (managed by parent so URL + localStorage stay in sync)
  searchQuery: string;
  onSearchChange: (q: string) => void;
  classFilter: string;
  onClassFilterChange: (classId: string) => void;
  levelFilter: string;
  onLevelFilterChange: (levelId: string) => void;
  statusFilter: ListStatusFilter;
  onStatusFilterChange: (filter: ListStatusFilter) => void;
  sortKey: ListSortKey;
  sortDir: 'asc' | 'desc';
  onToggleSort: (key: ListSortKey) => void;
  viewMode: ListViewMode;
  onViewModeChange: (mode: ListViewMode) => void;
  density: ListDensity;
  onDensityChange: (density: ListDensity) => void;
  onResetFilters: () => void;

  // Teacher alerts
  teacherAlerts: TeacherAlertItem[];
  alertSettings: TeacherAlertSettings;
  onToggleAlertSetting: (key: keyof TeacherAlertSettings) => void;

  // Row & global actions
  onSelectStudent: (studentId: string, initialTab?: string) => void;
  onOpenMessageModal: (row: ComputedStudentRow) => void;
  onOpenAssignModal: (row: ComputedStudentRow) => void;
  onOpenNoteModal: (row: ComputedStudentRow) => void;
  onExportCsv: (visibleRows: ComputedStudentRow[]) => void;
}

const PAGE_SIZE = 25;

// Inline 6-week tiny sparkline (no external chart library needed)
const MiniSparkline: React.FC<{ values: number[] }> = ({ values }) => {
  const safeVals = values.length === 6 ? values : [0, 0, 0, 0, 0, 0];
  const maxVal = Math.max(10, ...safeVals);
  const w = 52;
  const h = 18;
  const barW = 6;
  const gap = 3;

  return (
    <svg
      width={w}
      height={h}
      viewBox={`0 0 ${w} ${h}`}
      aria-hidden="true"
      className="shrink-0"
    >
      {safeVals.map((val, idx) => {
        const barH = val > 0 ? Math.max(3, Math.round((val / maxVal) * (h - 2))) : 2;
        const x = idx * (barW + gap);
        const y = h - barH;
        const isLast = idx === safeVals.length - 1;
        return (
          <rect
            key={idx}
            x={x}
            y={y}
            width={barW}
            height={barH}
            rx={1.5}
            fill={val === 0 ? '#E8DCDD' : isLast ? '#8A1F31' : '#C9A3AA'}
          />
        );
      })}
    </svg>
  );
};

function renderStatusCell(row: ComputedStudentRow) {
  const { kind, label } = row.status;
  if (kind === 'online') {
    return (
      <span className="inline-flex items-center gap-1.5 text-[14px] text-[#1E6B43] font-semibold whitespace-nowrap">
        <Circle className="w-2.5 h-2.5 fill-[#2E8B57] text-[#2E8B57] shrink-0" aria-hidden="true" />
        <span>{label}</span>
      </span>
    );
  }
  if (kind === 'active_today' || kind === 'active_week') {
    return (
      <span className="inline-flex items-center gap-1.5 text-[14px] text-[#1F1A1C] dark:text-[#F4EDEF] whitespace-nowrap">
        <CheckCircle2 className="w-3.5 h-3.5 text-[#2E8B57] shrink-0" aria-hidden="true" />
        <span>{label}</span>
      </span>
    );
  }
  if (kind === 'inactive') {
    const isRed = (row.status.inactiveDays ?? 0) >= 7;
    return (
      <span
        className={`inline-flex items-center gap-1.5 text-[14px] whitespace-nowrap ${
          isRed ? 'text-[#B42318] font-semibold' : 'text-[#9A6314]'
        }`}
      >
        <Clock className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
        <span>{label}</span>
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1.5 text-[14px] text-[#6E6468] whitespace-nowrap">
      <Circle className="w-2.5 h-2.5 text-[#9A8F93] shrink-0" aria-hidden="true" />
      <span>No activity</span>
    </span>
  );
}

function renderScoreCell(score: number | null) {
  if (score === null) {
    return <span className="text-[14px] text-[#6E6468]">No data</span>;
  }
  const colorClass =
    score >= 75
      ? 'text-[#1E6B43]'
      : score >= 60
        ? 'text-[#9A6314]'
        : 'text-[#B42318]';
  return (
    <span className={`text-[14px] font-semibold tabular-nums ${colorClass}`}>
      {score}%
    </span>
  );
}

export const StudentListView: React.FC<StudentListViewProps> = ({
  isOwnerOrAdmin,
  teacherTimeZone,
  rows,
  visibleClasses,
  loading = false,
  errorMessage = null,
  onRetry,
  searchQuery,
  onSearchChange,
  classFilter,
  onClassFilterChange,
  levelFilter,
  onLevelFilterChange,
  statusFilter,
  onStatusFilterChange,
  sortKey,
  sortDir,
  onToggleSort,
  viewMode,
  onViewModeChange,
  density,
  onDensityChange,
  onResetFilters,
  teacherAlerts,
  alertSettings,
  onToggleAlertSetting,
  onSelectStudent,
  onOpenMessageModal,
  onOpenAssignModal,
  onOpenNoteModal,
  onExportCsv,
}) => {
  const [page, setPage] = useState(1);
  const [alertPopoverOpen, setAlertPopoverOpen] = useState(false);
  const [openMenuStudentId, setOpenMenuStudentId] = useState<string | null>(null);
  const [showAvgTooltip, setShowAvgTooltip] = useState(false);

  const alertRef = useRef<HTMLDivElement | null>(null);

  // Close popovers on Escape or outside click
  useEffect(() => {
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setAlertPopoverOpen(false);
        setOpenMenuStudentId(null);
        setShowAvgTooltip(false);
      }
    };
    const handleClick = (e: MouseEvent) => {
      if (alertRef.current && !alertRef.current.contains(e.target as Node)) {
        setAlertPopoverOpen(false);
      }
      const target = e.target as HTMLElement | null;
      if (target && !target.closest('[data-row-menu]')) {
        setOpenMenuStudentId(null);
      }
    };
    window.addEventListener('keydown', handleKey);
    document.addEventListener('mousedown', handleClick);
    return () => {
      window.removeEventListener('keydown', handleKey);
      document.removeEventListener('mousedown', handleClick);
    };
  }, []);

  // Reset pagination when filters change
  useEffect(() => {
    setPage(1);
  }, [searchQuery, classFilter, levelFilter, statusFilter, sortKey, sortDir, viewMode]);

  // Summary strip stats (computed across all visible students before status filter)
  const summaryStats = useMemo(() => {
    const total = rows.length;
    const onlineNow = rows.filter((r) => r.status.isOnlineNow).length;
    const activeThisWeek = rows.filter((r) => r.status.activeThisWeek).length;
    const inactive7d = rows.filter((r) => r.status.isInactive7d).length;
    // Rule 9: Marking backlog equals the exact sum of items waiting across all students
    const waitingForMarking = rows.reduce((sum, r) => sum + r.pendingMarkingCount, 0);
    const scored = rows
      .map((r) => r.averageScorePct)
      .filter((v): v is number => v !== null);
    const avgScore =
      scored.length > 0
        ? Math.round(scored.reduce((a, b) => a + b, 0) / scored.length)
        : null;
    return { total, onlineNow, activeThisWeek, inactive7d, waitingForMarking, avgScore };
  }, [rows]);

  // Available levels in dropdown (canonical)
  const availableLevels = useMemo(() => {
    const present = new Set(rows.map((r) => r.levelInfo.canonicalId));
    visibleClasses.forEach((c) => present.add(getLevelDisplayInfo(c.levelId).canonicalId));
    const list = ALL_CANONICAL_LEVELS.filter((l) => present.has(l.canonicalId));
    return list.length > 0 ? list : ALL_CANONICAL_LEVELS;
  }, [rows, visibleClasses]);

  // Filter & sort
  const filteredRows = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const matched = rows.filter((row) => {
      if (classFilter !== 'ALL' && !row.stuClasses.some((c) => c.id === classFilter)) {
        return false;
      }
      if (levelFilter !== 'ALL' && row.levelInfo.canonicalId !== levelFilter) {
        return false;
      }
      if (statusFilter === 'ONLINE' && !row.status.isOnlineNow) return false;
      if (statusFilter === 'ACTIVE_WEEK' && !row.status.activeThisWeek) return false;
      if (statusFilter === 'INACTIVE_7D' && !row.status.isInactive7d) return false;
      if (statusFilter === 'LOW_AVG_60' && !row.isLowAvg60) return false;
      if (statusFilter === 'MISSED_2' && !row.hasMissed2Flag) return false;
      if (statusFilter === 'PENDING_MARKING' && row.pendingMarkingCount === 0) return false;
      if (q) {
        const hay = `${row.student.displayName} ${row.student.nickname || ''} ${
          row.student.email || ''
        } ${row.primaryClass?.name || ''} ${row.levelInfo.displayName}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    const statusOrder: Record<ComputedStudentRow['status']['kind'], number> = {
      online: 4,
      active_today: 3,
      active_week: 2,
      inactive: 1,
      no_activity: 0,
    };

    const sorted = [...matched].sort((a, b) => {
      let cmp = 0;
      switch (sortKey) {
        case 'attention': {
          // Default sort: students that need attention first, then by last activity
          const aScore = a.needsAttention.length > 0 ? 1 : 0;
          const bScore = b.needsAttention.length > 0 ? 1 : 0;
          if (aScore !== bScore) {
            cmp = aScore - bScore;
          } else if (a.pendingMarkingCount !== b.pendingMarkingCount) {
            cmp = a.pendingMarkingCount - b.pendingMarkingCount;
          } else {
            cmp = a.status.lastActivityMs - b.status.lastActivityMs;
          }
          break;
        }
        case 'name':
          cmp = (a.student.displayName || '').localeCompare(b.student.displayName || '');
          break;
        case 'level':
          cmp = a.levelInfo.order - b.levelInfo.order;
          break;
        case 'status':
          cmp =
            statusOrder[a.status.kind] - statusOrder[b.status.kind] ||
            a.status.lastActivityMs - b.status.lastActivityMs;
          break;
        case 'lastActivity':
          cmp = a.status.lastActivityMs - b.status.lastActivityMs;
          break;
        case 'progress': {
          const aRatio = a.lessonProgress.totalCount > 0 ? a.lessonProgress.completedCount / a.lessonProgress.totalCount : 0;
          const bRatio = b.lessonProgress.totalCount > 0 ? b.lessonProgress.completedCount / b.lessonProgress.totalCount : 0;
          cmp = aRatio - bRatio;
          break;
        }
        case 'averageScore':
          cmp = (a.averageScorePct ?? -1) - (b.averageScorePct ?? -1);
          break;
        case 'weekMinutes':
          cmp = a.weekMinutes - b.weekMinutes;
          break;
      }
      return sortDir === 'asc' ? cmp : -cmp;
    });

    return sorted;
  }, [rows, searchQuery, classFilter, levelFilter, statusFilter, sortKey, sortDir]);

  const totalPages = Math.max(1, Math.ceil(filteredRows.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const pagedRows = useMemo(
    () => filteredRows.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE),
    [filteredRows, safePage]
  );

  // Grouped by class for the optional "By class" view
  const groupedByClass = useMemo(() => {
    if (viewMode !== 'by_class') return [];
    const groups = new Map<
      string,
      { classId: string; className: string; levelName: string; internalCode: string; items: ComputedStudentRow[] }
    >();

    for (const row of filteredRows) {
      const cls = row.primaryClass;
      const key = cls?.id || '__unassigned__';
      const existing = groups.get(key);
      if (existing) {
        existing.items.push(row);
      } else {
        const lvl = cls ? getLevelDisplayInfo(cls.levelId) : row.levelInfo;
        groups.set(key, {
          classId: key,
          className: cls?.name || 'Unassigned class',
          levelName: lvl.displayName,
          internalCode: lvl.internalCode,
          items: [row],
        });
      }
    }

    return Array.from(groups.values()).map((g) => {
      const scores = g.items
        .map((r) => r.averageScorePct)
        .filter((v): v is number => v !== null);
      const avgPct =
        scores.length > 0
          ? Math.round(scores.reduce((s, v) => s + v, 0) / scores.length)
          : null;
      return { ...g, avgPct };
    });
  }, [viewMode, filteredRows]);

  const cellPadY = density === 'compact' ? 'py-2' : 'py-3';
  const hasActiveFilter =
    Boolean(searchQuery.trim()) ||
    classFilter !== 'ALL' ||
    levelFilter !== 'ALL' ||
    statusFilter !== 'ALL';

  const renderSortIcon = (key: ListSortKey) => {
    if (sortKey !== key) return null;
    return sortDir === 'asc' ? (
      <ArrowUp className="w-3.5 h-3.5 text-[#8A1F31]" aria-hidden="true" />
    ) : (
      <ArrowDown className="w-3.5 h-3.5 text-[#8A1F31]" aria-hidden="true" />
    );
  };

  const renderTableRows = (items: ComputedStudentRow[]) =>
    items.map((row) => {
      const progressPct =
        row.lessonProgress.totalCount > 0
          ? Math.min(
              100,
              Math.round((row.lessonProgress.completedCount / row.lessonProgress.totalCount) * 100)
            )
          : 0;
      const menuOpen = openMenuStudentId === row.student.uid;

      return (
        <tr
          key={row.student.uid}
          tabIndex={0}
          role="button"
          onClick={() => onSelectStudent(row.student.uid)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              onSelectStudent(row.student.uid);
            }
          }}
          className="group border-b border-[#E8DCDD] dark:border-[#2E272B] hover:bg-[#FCF8F7] dark:hover:bg-[#262024] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#8A1F31] transition-colors duration-150 cursor-pointer"
        >
          {/* 1. Student */}
          <td className={`${cellPadY} pl-4 pr-3`}>
            <div className="flex items-center gap-3 min-w-[180px]">
              <div className="w-8 h-8 rounded-[8px] bg-[#F5EAEB] dark:bg-[#2E2125] text-[#8A1F31] dark:text-[#F4B4BF] text-[12px] font-semibold flex items-center justify-center shrink-0 border border-[#E8DCDD] dark:border-[#3D2C31]">
                {getInitials(row.student.displayName)}
              </div>
              <div className="min-w-0">
                <div className="text-[14px] font-semibold text-[#1F1A1C] dark:text-[#F4EDEF] truncate group-hover:text-[#8A1F31] transition-colors duration-150">
                  {row.student.displayName}
                </div>
                <div className="text-[12px] text-[#6E6468] dark:text-[#A89CA0] truncate">
                  {row.primaryClass?.name || 'No class assigned'}
                </div>
              </div>
            </div>
          </td>

          {/* 2. Level */}
          <td className={`${cellPadY} px-3 whitespace-nowrap`}>
            <span
              title={`Internal level code: ${row.levelInfo.internalCode}`}
              className="text-[14px] text-[#1F1A1C] dark:text-[#F4EDEF]"
            >
              {row.levelInfo.displayName}
            </span>
          </td>

          {/* 3. Status */}
          <td className={`${cellPadY} px-3 whitespace-nowrap`}>
            {renderStatusCell(row)}
          </td>

          {/* 4. Last activity */}
          <td className={`${cellPadY} px-3 whitespace-nowrap`}>
            <span
              title={
                row.status.lastActivityMs > 0
                  ? `${row.status.lastActivityExactTeacher} (your time)\n${row.status.lastActivityExactStudent} (student local time)`
                  : 'No activity recorded'
              }
              className="text-[14px] text-[#1F1A1C] dark:text-[#E7DDE0] tabular-nums"
            >
              {row.status.lastActivityRelative}
            </span>
          </td>

          {/* 5. Progress */}
          <td className={`${cellPadY} px-3 whitespace-nowrap`}>
            <div className="w-32 space-y-1">
              <div className="text-[14px] text-[#1F1A1C] dark:text-[#F4EDEF] tabular-nums">
                {row.lessonProgress.completedCount} / {row.lessonProgress.totalCount}{' '}
                <span className="text-[12px] text-[#6E6468]">lessons</span>
              </div>
              <div className="w-full h-1.5 rounded-full bg-[#EFE5E3] dark:bg-[#2E272B] overflow-hidden">
                <div
                  className="h-full bg-[#8A1F31] transition-all duration-150"
                  style={{ width: `${progressPct}%` }}
                />
              </div>
            </div>
          </td>

          {/* 6. Average score */}
          <td className={`${cellPadY} px-3 whitespace-nowrap text-right`}>
            {renderScoreCell(row.averageScorePct)}
          </td>

          {/* 7. This week */}
          <td className={`${cellPadY} px-3 whitespace-nowrap`}>
            <div className="flex items-center gap-2.5">
              <span className="text-[14px] text-[#1F1A1C] dark:text-[#F4EDEF] tabular-nums w-14">
                {row.weekMinutes} min
              </span>
              <MiniSparkline values={row.sixWeekMinutes} />
            </div>
          </td>

          {/* 8. Needs attention */}
          <td className={`${cellPadY} px-3`}>
            {row.needsAttention.length > 0 ? (
              <div className="flex flex-wrap gap-1.5 max-w-[240px]">
                {row.needsAttention.map((item) => (
                  <span
                    key={item.id}
                    className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-[6px] text-[12px] font-semibold border whitespace-nowrap ${
                      item.tone === 'red'
                        ? 'bg-[#FEF3F2] text-[#B42318] border-[#FECDCA] dark:bg-[#3A1B1C] dark:text-[#FCA5A5] dark:border-[#5E282A]'
                        : 'bg-[#FFFAEB] text-[#9A6314] border-[#FEDF89] dark:bg-[#352915] dark:text-[#FDE68A] dark:border-[#5C451C]'
                    }`}
                  >
                    <AlertCircle className="w-3 h-3 shrink-0" aria-hidden="true" />
                    <span>{item.label}</span>
                  </span>
                ))}
              </div>
            ) : (
              <span className="text-[12px] text-[#9A8F93]" aria-label="Nothing needs attention" />
            )}
          </td>

          {/* 9. Row action menu */}
          <td
            className={`${cellPadY} pl-2 pr-4 text-right`}
            data-row-menu
            onClick={(e) => e.stopPropagation()}
          >
            <div className="relative inline-block text-left">
              <button
                type="button"
                aria-label={`Actions for ${row.student.displayName}`}
                aria-haspopup="menu"
                aria-expanded={menuOpen}
                onClick={() => setOpenMenuStudentId(menuOpen ? null : row.student.uid)}
                className="p-1.5 rounded-[8px] text-[#6E6468] hover:text-[#1F1A1C] hover:bg-[#F5EAEB] dark:hover:bg-[#2E272B] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#8A1F31] transition-colors duration-150 cursor-pointer"
              >
                <MoreHorizontal className="w-4 h-4" />
              </button>

              {menuOpen && (
                <div
                  role="menu"
                  className="absolute right-0 mt-1 w-44 rounded-[8px] bg-white dark:bg-[#1F1A1D] border border-[#E8DCDD] dark:border-[#2E272B] shadow-[0_4px_12px_rgba(31,26,28,0.08)] py-1 z-30"
                >
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setOpenMenuStudentId(null);
                      onSelectStudent(row.student.uid);
                    }}
                    className="w-full px-3 py-2 text-left text-[14px] text-[#1F1A1C] dark:text-[#F4EDEF] hover:bg-[#FCF8F7] dark:hover:bg-[#2A2327] flex items-center gap-2 cursor-pointer"
                  >
                    <UserCheck className="w-4 h-4 text-[#6E6468]" />
                    <span>Open report</span>
                  </button>
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setOpenMenuStudentId(null);
                      onOpenMessageModal(row);
                    }}
                    className="w-full px-3 py-2 text-left text-[14px] text-[#1F1A1C] dark:text-[#F4EDEF] hover:bg-[#FCF8F7] dark:hover:bg-[#2A2327] flex items-center gap-2 cursor-pointer"
                  >
                    <MessageSquare className="w-4 h-4 text-[#6E6468]" />
                    <span>Send message</span>
                  </button>
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setOpenMenuStudentId(null);
                      onOpenAssignModal(row);
                    }}
                    className="w-full px-3 py-2 text-left text-[14px] text-[#1F1A1C] dark:text-[#F4EDEF] hover:bg-[#FCF8F7] dark:hover:bg-[#2A2327] flex items-center gap-2 cursor-pointer"
                  >
                    <PlusCircle className="w-4 h-4 text-[#6E6468]" />
                    <span>Assign practice</span>
                  </button>
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setOpenMenuStudentId(null);
                      onOpenNoteModal(row);
                    }}
                    className="w-full px-3 py-2 text-left text-[14px] text-[#1F1A1C] dark:text-[#F4EDEF] hover:bg-[#FCF8F7] dark:hover:bg-[#2A2327] flex items-center gap-2 cursor-pointer"
                  >
                    <StickyNote className="w-4 h-4 text-[#6E6468]" />
                    <span>Add note</span>
                  </button>
                </div>
              )}
            </div>
          </td>
        </tr>
      );
    });

  return (
    <div
      id={isOwnerOrAdmin ? 'admin-student-activity-monitor' : 'teacher-my-students-monitor'}
      className="space-y-6"
    >
      {/* Top Page Header */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-[24px] font-semibold text-[#1F1A1C] dark:text-[#F4EDEF] leading-tight">
            Students
          </h1>
          <p className="text-[12px] text-[#6E6468] dark:text-[#A89CA0] mt-1">
            Times shown in {getTimeZoneDisplayName(teacherTimeZone)}
          </p>
        </div>

        <div className="flex items-center gap-2">
          {/* Teacher Alerts Popover */}
          <div className="relative" ref={alertRef}>
            <button
              type="button"
              onClick={() => setAlertPopoverOpen((p) => !p)}
              aria-expanded={alertPopoverOpen}
              className="inline-flex items-center gap-2 px-3 py-2 rounded-[8px] bg-white dark:bg-[#1F1A1D] border border-[#E8DCDD] dark:border-[#2E272B] text-[14px] font-semibold text-[#1F1A1C] dark:text-[#F4EDEF] hover:bg-[#FCF8F7] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#8A1F31] transition-colors duration-150 cursor-pointer whitespace-nowrap"
            >
              <Bell className="w-4 h-4 text-[#6E6468]" aria-hidden="true" />
              <span>Teacher alerts</span>
              {teacherAlerts.length > 0 && (
                <span className="px-1.5 py-0.5 rounded-[6px] bg-[#8A1F31] text-white text-[12px] font-semibold tabular-nums leading-none">
                  {teacherAlerts.length}
                </span>
              )}
            </button>

            {alertPopoverOpen && (
              <div className="absolute right-0 mt-2 w-80 rounded-[8px] bg-white dark:bg-[#1F1A1D] border border-[#E8DCDD] dark:border-[#2E272B] shadow-[0_4px_12px_rgba(31,26,28,0.08)] p-4 z-40 space-y-4">
                <div className="flex items-center justify-between">
                  <span className="text-[14px] font-semibold text-[#1F1A1C] dark:text-[#F4EDEF]">
                    Alert preferences
                  </span>
                  <button
                    type="button"
                    aria-label="Close alerts"
                    onClick={() => setAlertPopoverOpen(false)}
                    className="p-1 rounded-[6px] text-[#6E6468] hover:text-[#1F1A1C] cursor-pointer"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>

                <div className="space-y-2">
                  {(
                    [
                      { key: 'newMarking', label: 'New writing or speaking to mark' },
                      { key: 'inactive7d', label: 'Student inactive 7+ days' },
                      { key: 'lowScore60', label: 'Average score below 60%' },
                      { key: 'missed2Classes', label: 'Missed 2 or more classes' },
                    ] as Array<{ key: keyof TeacherAlertSettings; label: string }>
                  ).map((item) => (
                    <label
                      key={item.key}
                      className="flex items-center justify-between gap-2 text-[14px] text-[#1F1A1C] dark:text-[#E7DDE0] cursor-pointer"
                    >
                      <span>{item.label}</span>
                      <input
                        type="checkbox"
                        checked={Boolean(alertSettings[item.key])}
                        onChange={() => onToggleAlertSetting(item.key)}
                        className="h-4 w-4 rounded accent-[#8A1F31]"
                      />
                    </label>
                  ))}
                </div>

                <div className="pt-3 border-t border-[#E8DCDD] dark:border-[#2E272B] max-h-56 overflow-y-auto space-y-1.5">
                  {teacherAlerts.length === 0 ? (
                    <p className="text-[12px] text-[#6E6468]">No active alerts right now.</p>
                  ) : (
                    teacherAlerts.slice(0, 15).map((al) => (
                      <button
                        key={al.id}
                        type="button"
                        onClick={() => {
                          setAlertPopoverOpen(false);
                          onSelectStudent(
                            al.studentId,
                            al.type === 'newMarking' ? 'writing_speaking' : 'overview'
                          );
                        }}
                        className="w-full text-left px-2.5 py-2 rounded-[6px] hover:bg-[#FCF8F7] dark:hover:bg-[#2A2327] text-[12px] text-[#1F1A1C] dark:text-[#E7DDE0] transition-colors duration-150 cursor-pointer"
                      >
                        {al.text}
                      </button>
                    ))
                  )}
                </div>
              </div>
            )}
          </div>

          <button
            type="button"
            onClick={() => onExportCsv(filteredRows)}
            className="inline-flex items-center gap-2 px-3 py-2 rounded-[8px] bg-[#8A1F31] hover:bg-[#74192A] text-white text-[14px] font-semibold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#8A1F31] focus-visible:ring-offset-1 transition-colors duration-150 cursor-pointer whitespace-nowrap"
          >
            <Download className="w-4 h-4" aria-hidden="true" />
            <span>Export CSV</span>
          </button>
        </div>
      </div>

      {/* Error State */}
      {errorMessage && (
        <div
          role="alert"
          className="rounded-[8px] border border-[#FECDCA] bg-[#FEF3F2] p-4 flex items-center justify-between gap-4"
        >
          <div className="flex items-center gap-2 text-[14px] text-[#B42318]">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{errorMessage}</span>
          </div>
          {onRetry && (
            <button
              type="button"
              onClick={onRetry}
              className="px-3 py-1.5 rounded-[8px] bg-white border border-[#E8DCDD] text-[14px] font-semibold text-[#1F1A1C] hover:bg-[#FCF8F7] cursor-pointer"
            >
              Try again
            </button>
          )}
        </div>
      )}

      {/* A. Summary Strip (Single row, 5 compact clickable stat tiles) */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
        {/* 1. Online now */}
        <button
          type="button"
          onClick={() => onStatusFilterChange(statusFilter === 'ONLINE' ? 'ALL' : 'ONLINE')}
          className={`text-left rounded-[8px] bg-white dark:bg-[#1F1A1D] border p-4 transition-colors duration-150 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#8A1F31] ${
            statusFilter === 'ONLINE'
              ? 'border-[#8A1F31] bg-[#FCF8F7]'
              : 'border-[#E8DCDD] dark:border-[#2E272B] hover:border-[#C9A3AA]'
          }`}
        >
          <div className="text-[12px] text-[#6E6468] dark:text-[#A89CA0]">Online now</div>
          <div className="mt-1 flex items-baseline gap-2">
            <span className="text-[24px] font-semibold tabular-nums text-[#1E6B43] leading-none">
              {summaryStats.onlineNow}
            </span>
            <span className="text-[12px] text-[#6E6468]">active in last 5 min</span>
          </div>
        </button>

        {/* 2. Active this week */}
        <button
          type="button"
          onClick={() =>
            onStatusFilterChange(statusFilter === 'ACTIVE_WEEK' ? 'ALL' : 'ACTIVE_WEEK')
          }
          className={`text-left rounded-[8px] bg-white dark:bg-[#1F1A1D] border p-4 transition-colors duration-150 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#8A1F31] ${
            statusFilter === 'ACTIVE_WEEK'
              ? 'border-[#8A1F31] bg-[#FCF8F7]'
              : 'border-[#E8DCDD] dark:border-[#2E272B] hover:border-[#C9A3AA]'
          }`}
        >
          <div className="text-[12px] text-[#6E6468] dark:text-[#A89CA0]">Active this week</div>
          <div className="mt-1 flex items-baseline gap-1.5">
            <span className="text-[24px] font-semibold tabular-nums text-[#1F1A1C] dark:text-[#F4EDEF] leading-none">
              {summaryStats.activeThisWeek}
            </span>
            <span className="text-[12px] text-[#6E6468] tabular-nums">
              of {summaryStats.total}
            </span>
          </div>
        </button>

        {/* 3. Inactive 7+ days */}
        <button
          type="button"
          onClick={() =>
            onStatusFilterChange(statusFilter === 'INACTIVE_7D' ? 'ALL' : 'INACTIVE_7D')
          }
          className={`text-left rounded-[8px] bg-white dark:bg-[#1F1A1D] border p-4 transition-colors duration-150 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#8A1F31] ${
            statusFilter === 'INACTIVE_7D'
              ? 'border-[#8A1F31] bg-[#FCF8F7]'
              : 'border-[#E8DCDD] dark:border-[#2E272B] hover:border-[#C9A3AA]'
          }`}
        >
          <div className="text-[12px] text-[#6E6468] dark:text-[#A89CA0]">Inactive 7+ days</div>
          <div className="mt-1">
            <span
              className={`text-[24px] font-semibold tabular-nums leading-none ${
                summaryStats.inactive7d > 0
                  ? 'text-[#B42318]'
                  : 'text-[#1F1A1C] dark:text-[#F4EDEF]'
              }`}
            >
              {summaryStats.inactive7d}
            </span>
          </div>
        </button>

        {/* 4. Waiting for marking */}
        <button
          type="button"
          onClick={() =>
            onStatusFilterChange(
              statusFilter === 'PENDING_MARKING' ? 'ALL' : 'PENDING_MARKING'
            )
          }
          className={`text-left rounded-[8px] bg-white dark:bg-[#1F1A1D] border p-4 transition-colors duration-150 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#8A1F31] ${
            statusFilter === 'PENDING_MARKING'
              ? 'border-[#8A1F31] bg-[#FCF8F7]'
              : 'border-[#E8DCDD] dark:border-[#2E272B] hover:border-[#C9A3AA]'
          }`}
        >
          <div className="text-[12px] text-[#6E6468] dark:text-[#A89CA0]">Waiting for marking</div>
          <div className="mt-1">
            <span
              className={`text-[24px] font-semibold tabular-nums leading-none ${
                summaryStats.waitingForMarking > 0
                  ? 'text-[#9A6314]'
                  : 'text-[#1F1A1C] dark:text-[#F4EDEF]'
              }`}
            >
              {summaryStats.waitingForMarking}
            </span>
          </div>
        </button>

        {/* 5. Average score */}
        <div className="relative">
          <button
            type="button"
            onClick={() =>
              onStatusFilterChange(statusFilter === 'LOW_AVG_60' ? 'ALL' : 'LOW_AVG_60')
            }
            className={`w-full h-full text-left rounded-[8px] bg-white dark:bg-[#1F1A1D] border p-4 transition-colors duration-150 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#8A1F31] ${
              statusFilter === 'LOW_AVG_60'
                ? 'border-[#8A1F31] bg-[#FCF8F7]'
                : 'border-[#E8DCDD] dark:border-[#2E272B] hover:border-[#C9A3AA]'
            }`}
          >
            <div className="flex items-center justify-between gap-1">
              <span className="text-[12px] text-[#6E6468] dark:text-[#A89CA0]">Average score</span>
              <span
                role="button"
                tabIndex={0}
                aria-label="How is average score calculated?"
                title={AVERAGE_SCORE_DEFINITION}
                onClick={(e) => {
                  e.stopPropagation();
                  setShowAvgTooltip((v) => !v);
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    e.stopPropagation();
                    setShowAvgTooltip((v) => !v);
                  }
                }}
                className="text-[#9A8F93] hover:text-[#1F1A1C] p-0.5 rounded"
              >
                <HelpCircle className="w-3.5 h-3.5" />
              </span>
            </div>
            <div className="mt-1">
              <span className="text-[24px] font-semibold tabular-nums text-[#1F1A1C] dark:text-[#F4EDEF] leading-none">
                {summaryStats.avgScore !== null ? `${summaryStats.avgScore}%` : 'No data'}
              </span>
            </div>
          </button>

          {showAvgTooltip && (
            <div
              role="tooltip"
              className="absolute right-0 top-full mt-1.5 w-72 rounded-[8px] bg-white dark:bg-[#1F1A1D] border border-[#E8DCDD] dark:border-[#2E272B] shadow-[0_4px_12px_rgba(31,26,28,0.08)] p-3 z-30 text-[12px] text-[#1F1A1C] dark:text-[#E7DDE0]"
            >
              <div className="font-semibold mb-1">How is this calculated?</div>
              <p className="text-[#6E6468] dark:text-[#A89CA0] leading-relaxed">
                {AVERAGE_SCORE_DEFINITION}
              </p>
            </div>
          )}
        </div>
      </div>

      {/* B. Filter Toolbar (single structured row) */}
      <div className="rounded-[8px] bg-white dark:bg-[#1F1A1D] border border-[#E8DCDD] dark:border-[#2E272B] p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2 flex-1 min-w-[260px]">
            <div className="relative flex-1 min-w-[200px] max-w-xs">
              <Search
                className="w-4 h-4 text-[#9A8F93] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
                aria-hidden="true"
              />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => onSearchChange(e.target.value)}
                placeholder="Search by student name"
                aria-label="Search students by name"
                className="w-full pl-9 pr-3 py-1.5 rounded-[8px] border border-[#E8DCDD] dark:border-[#2E272B] bg-white dark:bg-[#151214] text-[14px] text-[#1F1A1C] dark:text-[#F4EDEF] placeholder:text-[#9A8F93] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#8A1F31]"
              />
            </div>

            <select
              value={classFilter}
              onChange={(e) => onClassFilterChange(e.target.value)}
              aria-label="Filter by class"
              className="px-3 py-1.5 rounded-[8px] border border-[#E8DCDD] dark:border-[#2E272B] bg-white dark:bg-[#151214] text-[14px] text-[#1F1A1C] dark:text-[#F4EDEF] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#8A1F31]"
            >
              <option value="ALL">All classes</option>
              {visibleClasses.map((cls) => (
                <option key={cls.id} value={cls.id}>
                  {cls.name} ({getLevelDisplayInfo(cls.levelId).displayName})
                </option>
              ))}
            </select>

            <select
              value={levelFilter}
              onChange={(e) => onLevelFilterChange(e.target.value)}
              aria-label="Filter by level"
              className="px-3 py-1.5 rounded-[8px] border border-[#E8DCDD] dark:border-[#2E272B] bg-white dark:bg-[#151214] text-[14px] text-[#1F1A1C] dark:text-[#F4EDEF] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#8A1F31]"
            >
              <option value="ALL">All levels</option>
              {availableLevels.map((lvl) => (
                <option key={lvl.canonicalId} value={lvl.canonicalId}>
                  {lvl.displayName}
                </option>
              ))}
            </select>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <span className="text-[12px] text-[#6E6468] dark:text-[#A89CA0] tabular-nums mr-1">
              {filteredRows.length} {filteredRows.length === 1 ? 'student' : 'students'}
            </span>

            {/* Table vs By class toggle */}
            <div
              role="group"
              aria-label="List view mode"
              className="inline-flex rounded-[8px] border border-[#E8DCDD] dark:border-[#2E272B] p-0.5 bg-[#FCF8F7] dark:bg-[#151214]"
            >
              <button
                type="button"
                onClick={() => onViewModeChange('table')}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-[6px] text-[12px] font-semibold transition-colors duration-150 cursor-pointer ${
                  viewMode === 'table'
                    ? 'bg-white dark:bg-[#262024] text-[#8A1F31] shadow-[0_1px_2px_rgba(31,26,28,0.06)]'
                    : 'text-[#6E6468] hover:text-[#1F1A1C]'
                }`}
              >
                <Table2 className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Table</span>
              </button>
              <button
                type="button"
                onClick={() => onViewModeChange('by_class')}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-[6px] text-[12px] font-semibold transition-colors duration-150 cursor-pointer ${
                  viewMode === 'by_class'
                    ? 'bg-white dark:bg-[#262024] text-[#8A1F31] shadow-[0_1px_2px_rgba(31,26,28,0.06)]'
                    : 'text-[#6E6468] hover:text-[#1F1A1C]'
                }`}
              >
                <LayoutList className="w-3.5 h-3.5" aria-hidden="true" />
                <span>By class</span>
              </button>
            </div>

            {/* Density toggle */}
            <div
              role="group"
              aria-label="Row density"
              className="hidden md:inline-flex rounded-[8px] border border-[#E8DCDD] dark:border-[#2E272B] p-0.5 bg-[#FCF8F7] dark:bg-[#151214]"
            >
              <button
                type="button"
                onClick={() => onDensityChange('comfortable')}
                className={`px-2 py-1 rounded-[6px] text-[12px] font-semibold transition-colors duration-150 cursor-pointer ${
                  density === 'comfortable'
                    ? 'bg-white dark:bg-[#262024] text-[#1F1A1C] dark:text-[#F4EDEF]'
                    : 'text-[#6E6468]'
                }`}
              >
                Comfortable
              </button>
              <button
                type="button"
                onClick={() => onDensityChange('compact')}
                className={`px-2 py-1 rounded-[6px] text-[12px] font-semibold transition-colors duration-150 cursor-pointer ${
                  density === 'compact'
                    ? 'bg-white dark:bg-[#262024] text-[#1F1A1C] dark:text-[#F4EDEF]'
                    : 'text-[#6E6468]'
                }`}
              >
                Compact
              </button>
            </div>
          </div>
        </div>

        {/* Status Filter Chips */}
        <div className="flex flex-wrap items-center gap-1.5 pt-2 border-t border-[#F2E9EA] dark:border-[#2A2327]">
          {(
            [
              { id: 'ALL', label: 'All' },
              { id: 'ONLINE', label: 'Online now' },
              { id: 'INACTIVE_7D', label: 'Inactive 7+ days' },
              { id: 'LOW_AVG_60', label: 'Average below 60%' },
              { id: 'MISSED_2', label: '2+ missed classes' },
              { id: 'PENDING_MARKING', label: 'Waiting for marking' },
            ] as Array<{ id: ListStatusFilter; label: string }>
          ).map((chip) => {
            const active = statusFilter === chip.id;
            return (
              <button
                key={chip.id}
                type="button"
                onClick={() => onStatusFilterChange(chip.id)}
                className={`px-3 py-1 rounded-[8px] text-[12px] font-semibold border transition-colors duration-150 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#8A1F31] ${
                  active
                    ? 'bg-[#8A1F31] text-white border-[#8A1F31]'
                    : 'bg-white dark:bg-[#151214] text-[#1F1A1C] dark:text-[#E7DDE0] border-[#E8DCDD] dark:border-[#2E272B] hover:bg-[#FCF8F7]'
                }`}
              >
                {chip.label}
              </button>
            );
          })}

          {hasActiveFilter && (
            <button
              type="button"
              onClick={onResetFilters}
              className="ml-auto text-[12px] font-semibold text-[#8A1F31] hover:underline cursor-pointer"
            >
              Clear filters
            </button>
          )}
        </div>
      </div>

      {/* C. Student Table (Desktop) + Card List (Mobile) */}
      {loading ? (
        <div className="rounded-[8px] bg-white dark:bg-[#1F1A1D] border border-[#E8DCDD] dark:border-[#2E272B] p-4 space-y-3">
          {Array.from({ length: 6 }).map((_, idx) => (
            <div
              key={idx}
              className="h-11 rounded-[6px] bg-[#F5EEEF] dark:bg-[#2A2327] animate-pulse"
            />
          ))}
        </div>
      ) : filteredRows.length === 0 ? (
        <div className="rounded-[8px] bg-white dark:bg-[#1F1A1D] border border-[#E8DCDD] dark:border-[#2E272B] p-8 text-center space-y-3">
          <p className="text-[14px] text-[#6E6468] dark:text-[#A89CA0]">
            {hasActiveFilter
              ? 'No students match your current filters.'
              : 'No students are enrolled yet.'}
          </p>
          {hasActiveFilter && (
            <button
              type="button"
              onClick={onResetFilters}
              className="px-3.5 py-2 rounded-[8px] bg-[#8A1F31] text-white text-[14px] font-semibold hover:bg-[#74192A] cursor-pointer"
            >
              Reset filters
            </button>
          )}
        </div>
      ) : viewMode === 'by_class' ? (
        <div className="space-y-6">
          {groupedByClass.map((group) => (
            <div
              key={group.classId}
              className="rounded-[8px] bg-white dark:bg-[#1F1A1D] border border-[#E8DCDD] dark:border-[#2E272B] overflow-hidden"
            >
              <div className="px-4 py-3 bg-[#FCF8F7] dark:bg-[#191518] border-b border-[#E8DCDD] dark:border-[#2E272B] flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <h2 className="text-[16px] font-semibold text-[#1F1A1C] dark:text-[#F4EDEF]">
                    {group.className}
                  </h2>
                  <span
                    title={`Internal level code: ${group.internalCode}`}
                    className="text-[12px] text-[#6E6468]"
                  >
                    · {group.levelName}
                  </span>
                </div>
                <div className="flex items-center gap-4 text-[12px] text-[#6E6468] tabular-nums">
                  <span>
                    {group.items.length} {group.items.length === 1 ? 'student' : 'students'}
                  </span>
                  <span>
                    Class average:{' '}
                    <strong className="font-semibold text-[#1F1A1C] dark:text-[#F4EDEF]">
                      {group.avgPct !== null ? `${group.avgPct}%` : 'No data'}
                    </strong>
                  </span>
                </div>
              </div>

              <div className="hidden md:block overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-[#E8DCDD] dark:border-[#2E272B] text-[12px] font-semibold text-[#6E6468] bg-white dark:bg-[#1F1A1D]">
                      <th className="py-2.5 pl-4 pr-3 font-semibold">Student</th>
                      <th className="py-2.5 px-3 font-semibold">Level</th>
                      <th className="py-2.5 px-3 font-semibold">Status</th>
                      <th className="py-2.5 px-3 font-semibold">Last activity</th>
                      <th className="py-2.5 px-3 font-semibold">Progress</th>
                      <th className="py-2.5 px-3 font-semibold text-right">Average score</th>
                      <th className="py-2.5 px-3 font-semibold">This week</th>
                      <th className="py-2.5 px-3 font-semibold">Needs attention</th>
                      <th className="py-2.5 pl-2 pr-4 font-semibold text-right">
                        <span className="sr-only">Actions</span>
                      </th>
                    </tr>
                  </thead>
                  <tbody>{renderTableRows(group.items)}</tbody>
                </table>
              </div>

              {/* Mobile cards */}
              <div className="md:hidden divide-y divide-[#E8DCDD] dark:divide-[#2E272B]">
                {group.items.map((row) => (
                  <div
                    key={row.student.uid}
                    onClick={() => onSelectStudent(row.student.uid)}
                    className="p-4 space-y-2 hover:bg-[#FCF8F7] cursor-pointer"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="font-semibold text-[14px] text-[#1F1A1C] dark:text-[#F4EDEF]">
                        {row.student.displayName}
                      </div>
                      {renderScoreCell(row.averageScorePct)}
                    </div>
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[12px] text-[#6E6468]">
                      <span>{row.status.label}</span>
                      <span>·</span>
                      <span>{row.status.lastActivityRelative}</span>
                      <span>·</span>
                      <span className="tabular-nums">
                        {row.lessonProgress.completedCount}/{row.lessonProgress.totalCount} lessons
                      </span>
                      <span>·</span>
                      <span className="tabular-nums">{row.weekMinutes} min this week</span>
                    </div>
                    {row.needsAttention.length > 0 && (
                      <div className="flex flex-wrap gap-1.5 pt-1">
                        {row.needsAttention.map((item) => (
                          <span
                            key={item.id}
                            className={`px-2 py-0.5 rounded-[6px] text-[12px] font-semibold border ${
                              item.tone === 'red'
                                ? 'bg-[#FEF3F2] text-[#B42318] border-[#FECDCA]'
                                : 'bg-[#FFFAEB] text-[#9A6314] border-[#FEDF89]'
                            }`}
                          >
                            {item.label}
                          </span>
                        ))}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            </div>
          ))}
        </div>
      ) : (
        <div className="rounded-[8px] bg-white dark:bg-[#1F1A1D] border border-[#E8DCDD] dark:border-[#2E272B] overflow-hidden shadow-[0_1px_2px_rgba(31,26,28,0.04)]">
          {/* Desktop Table */}
          <div className="hidden md:block overflow-x-auto max-h-[70vh] overflow-y-auto">
            <table className="w-full text-left border-collapse">
              <thead className="sticky top-0 z-10 bg-[#FCF8F7] dark:bg-[#191518] border-b border-[#E8DCDD] dark:border-[#2E272B]">
                <tr className="text-[12px] font-semibold text-[#6E6468] dark:text-[#A89CA0]">
                  <th className="py-3 pl-4 pr-3 font-semibold whitespace-nowrap">
                    <button
                      type="button"
                      onClick={() => onToggleSort('name')}
                      className="inline-flex items-center gap-1 hover:text-[#1F1A1C] cursor-pointer"
                    >
                      <span>Student</span>
                      {renderSortIcon('name')}
                    </button>
                  </th>
                  <th className="py-3 px-3 font-semibold whitespace-nowrap">
                    <button
                      type="button"
                      onClick={() => onToggleSort('level')}
                      className="inline-flex items-center gap-1 hover:text-[#1F1A1C] cursor-pointer"
                    >
                      <span>Level</span>
                      {renderSortIcon('level')}
                    </button>
                  </th>
                  <th className="py-3 px-3 font-semibold whitespace-nowrap">
                    <button
                      type="button"
                      onClick={() => onToggleSort('status')}
                      className="inline-flex items-center gap-1 hover:text-[#1F1A1C] cursor-pointer"
                    >
                      <span>Status</span>
                      {renderSortIcon('status')}
                    </button>
                  </th>
                  <th className="py-3 px-3 font-semibold whitespace-nowrap">
                    <button
                      type="button"
                      onClick={() => onToggleSort('lastActivity')}
                      className="inline-flex items-center gap-1 hover:text-[#1F1A1C] cursor-pointer"
                    >
                      <span>Last activity</span>
                      {renderSortIcon('lastActivity')}
                    </button>
                  </th>
                  <th className="py-3 px-3 font-semibold whitespace-nowrap">
                    <button
                      type="button"
                      onClick={() => onToggleSort('progress')}
                      className="inline-flex items-center gap-1 hover:text-[#1F1A1C] cursor-pointer"
                    >
                      <span>Progress</span>
                      {renderSortIcon('progress')}
                    </button>
                  </th>
                  <th className="py-3 px-3 font-semibold whitespace-nowrap text-right">
                    <button
                      type="button"
                      onClick={() => onToggleSort('averageScore')}
                      className="inline-flex items-center gap-1 hover:text-[#1F1A1C] cursor-pointer"
                    >
                      <span>Average score</span>
                      {renderSortIcon('averageScore')}
                    </button>
                  </th>
                  <th className="py-3 px-3 font-semibold whitespace-nowrap">
                    <button
                      type="button"
                      onClick={() => onToggleSort('weekMinutes')}
                      className="inline-flex items-center gap-1 hover:text-[#1F1A1C] cursor-pointer"
                    >
                      <span>This week</span>
                      {renderSortIcon('weekMinutes')}
                    </button>
                  </th>
                  <th className="py-3 px-3 font-semibold whitespace-nowrap">
                    <button
                      type="button"
                      onClick={() => onToggleSort('attention')}
                      className="inline-flex items-center gap-1 hover:text-[#1F1A1C] cursor-pointer"
                    >
                      <span>Needs attention</span>
                      {renderSortIcon('attention')}
                    </button>
                  </th>
                  <th className="py-3 pl-2 pr-4 font-semibold text-right">
                    <span className="sr-only">Actions</span>
                  </th>
                </tr>
              </thead>
              <tbody>{renderTableRows(pagedRows)}</tbody>
            </table>
          </div>

          {/* Mobile Card List */}
          <div className="md:hidden divide-y divide-[#E8DCDD] dark:divide-[#2E272B]">
            {pagedRows.map((row) => (
              <div
                key={row.student.uid}
                role="button"
                tabIndex={0}
                onClick={() => onSelectStudent(row.student.uid)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    onSelectStudent(row.student.uid);
                  }
                }}
                className="p-4 space-y-2 hover:bg-[#FCF8F7] dark:hover:bg-[#262024] cursor-pointer"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <div className="w-8 h-8 rounded-[8px] bg-[#F5EAEB] text-[#8A1F31] text-[12px] font-semibold flex items-center justify-center shrink-0">
                      {getInitials(row.student.displayName)}
                    </div>
                    <div className="min-w-0">
                      <div className="text-[14px] font-semibold text-[#1F1A1C] dark:text-[#F4EDEF] truncate">
                        {row.student.displayName}
                      </div>
                      <div className="text-[12px] text-[#6E6468] truncate">
                        {row.levelInfo.displayName} · {row.primaryClass?.name || 'No class'}
                      </div>
                    </div>
                  </div>
                  <div className="shrink-0">{renderScoreCell(row.averageScorePct)}</div>
                </div>

                <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[12px] text-[#6E6468]">
                  <span>{row.status.label}</span>
                  <span>·</span>
                  <span>{row.status.lastActivityRelative}</span>
                  <span>·</span>
                  <span className="tabular-nums">
                    {row.lessonProgress.completedCount} / {row.lessonProgress.totalCount} lessons
                  </span>
                  <span>·</span>
                  <span className="tabular-nums">{row.weekMinutes} min this week</span>
                </div>

                {row.needsAttention.length > 0 && (
                  <div className="flex flex-wrap gap-1.5 pt-1">
                    {row.needsAttention.map((item) => (
                      <span
                        key={item.id}
                        className={`px-2 py-0.5 rounded-[6px] text-[12px] font-semibold border ${
                          item.tone === 'red'
                            ? 'bg-[#FEF3F2] text-[#B42318] border-[#FECDCA]'
                            : 'bg-[#FFFAEB] text-[#9A6314] border-[#FEDF89]'
                        }`}
                      >
                        {item.label}
                      </span>
                    ))}
                  </div>
                )}
              </div>
            ))}
          </div>

          {/* Pagination Footer (25 rows per page) */}
          {filteredRows.length > PAGE_SIZE && (
            <div className="px-4 py-3 border-t border-[#E8DCDD] dark:border-[#2E272B] bg-[#FCF8F7] dark:bg-[#191518] flex items-center justify-between text-[12px] text-[#6E6468]">
              <span className="tabular-nums">
                Showing {(safePage - 1) * PAGE_SIZE + 1}–
                {Math.min(safePage * PAGE_SIZE, filteredRows.length)} of {filteredRows.length}
              </span>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  disabled={safePage <= 1}
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-[6px] border border-[#E8DCDD] dark:border-[#2E272B] bg-white dark:bg-[#1F1A1D] text-[#1F1A1C] dark:text-[#F4EDEF] disabled:opacity-40 cursor-pointer"
                >
                  <ChevronLeft className="w-3.5 h-3.5" />
                  <span>Previous</span>
                </button>
                <span className="px-2 tabular-nums">
                  Page {safePage} of {totalPages}
                </span>
                <button
                  type="button"
                  disabled={safePage >= totalPages}
                  onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-[6px] border border-[#E8DCDD] dark:border-[#2E272B] bg-white dark:bg-[#1F1A1D] text-[#1F1A1C] dark:text-[#F4EDEF] disabled:opacity-40 cursor-pointer"
                >
                  <span>Next</span>
                  <ChevronRight className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
