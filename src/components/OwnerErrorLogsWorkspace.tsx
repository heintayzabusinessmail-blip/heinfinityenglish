import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { DocumentData, QueryDocumentSnapshot } from 'firebase/firestore';
import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Info,
  RefreshCw,
  Search,
  ShieldAlert,
  Trash2,
  User,
  WifiOff,
  Wrench,
} from 'lucide-react';
import { ErrorLogEntry, UserProfile } from '../types/hq';
import {
  deleteErrorLogEntries,
  deleteErrorLogEntry,
  fetchErrorLogsPage,
} from '../services/firestoreService';
import { getShortTimeZoneLabel, normalizeTimeZone } from '../utils/worldTime';

export type ErrorDiagnosisCategory =
  | 'Permissions'
  | 'Network / Offline'
  | 'Missing Index'
  | 'Account / Sign-In'
  | 'File / Upload'
  | 'Missing Record'
  | 'App Screen Crash'
  | 'Save / Other';

export interface ErrorDiagnosis {
  category: ErrorDiagnosisCategory;
  severity: 'high' | 'medium' | 'low';
  headline: string;
  why: string;
  actionHint: string;
}

function detectTargetCollection(text: string): string | null {
  const match = text.match(
    /\b(quizAttempts|submissions|studentMastery|attendance|paymentProofs|directMessages|notifications|enrollments|classes|sessions|lessons|homework|questionBank|users|uploadedAssets|uploadedAssetChunks|invoices|grades|reportCards|reschedules)\b/i
  );
  return match ? match[1] : null;
}

export function diagnoseErrorLog(entry: ErrorLogEntry): ErrorDiagnosis {
  const combined = `${entry.message || ''}\n${entry.stack || ''}\n${entry.componentName || ''}`;
  const lower = combined.toLowerCase();
  const targetCol = detectTargetCollection(combined);

  // 1. Firestore Security Rules / Permission Denied
  if (
    lower.includes('permission-denied') ||
    lower.includes('missing or insufficient permissions')
  ) {
    if (targetCol === 'quizAttempts' || targetCol === 'submissions') {
      return {
        category: 'Permissions',
        severity: 'high',
        headline: 'Blocked while saving student practice or submission',
        why: `Firestore security rules blocked saving to "${targetCol}". This happens when an ID contains an unsupported character, a field does not match the allowed schema, or the live Firestore rules are older than the website.`,
        actionHint:
          'Student answers are automatically kept on their device. Check Technical Details for the exact path and confirm your deployed firestore.rules match the latest version.',
      };
    }
    if (targetCol === 'attendance') {
      return {
        category: 'Permissions',
        severity: 'high',
        headline: 'Blocked while saving class attendance',
        why: 'Firestore security rules blocked an attendance write. This usually means the student is not actively enrolled in that class, or the account role does not have permission to edit that session.',
        actionHint:
          'Verify the student has an Active enrollment in the class and that the teacher is assigned to that class.',
      };
    }
    if (targetCol === 'paymentProofs' || targetCol === 'invoices') {
      return {
        category: 'Permissions',
        severity: 'medium',
        headline: 'Blocked while submitting or reading payment records',
        why: 'Firestore security rules blocked access to payment proof or invoice data. Usually the student ID on the invoice did not match the signed-in account, or a required field was missing.',
        actionHint:
          'Check that the invoice is linked to the same student account and ask the student to retry.',
      };
    }
    if (targetCol === 'directMessages' || targetCol === 'notifications') {
      return {
        category: 'Permissions',
        severity: 'medium',
        headline: 'Blocked while sending a message or alert',
        why: `Firestore security rules rejected writing to "${targetCol}". This can happen when a recipient ID is missing or the sender is not linked to that class.`,
        actionHint:
          'Check that both sender and recipient belong to the class and retry sending the message.',
      };
    }
    return {
      category: 'Permissions',
      severity: 'high',
      headline: targetCol
        ? `Permission denied on "${targetCol}"`
        : 'Database permission denied',
      why: `Firestore security rules blocked this ${
        entry.userRole === 'teacher' ? 'teacher' : entry.userRole === 'student' ? 'student' : 'user'
      } action${targetCol ? ` on "${targetCol}"` : ''}. Common causes: the user is still Pending approval, not assigned/enrolled in the class, or the live rules do not match the app.`,
      actionHint:
        'Check the user account role and class enrollment in Users / Classes. If multiple students hit the same path, review firestore.rules for that collection.',
    };
  }

  // 2. Missing Composite Index
  if (
    lower.includes('failed-precondition') ||
    lower.includes('requires an index') ||
    lower.includes('create_composite')
  ) {
    return {
      category: 'Missing Index',
      severity: 'high',
      headline: 'Missing Firestore index for this query',
      why: 'The page ran a filtered and sorted Firestore query that requires a composite index which has not been created yet in Firebase.',
      actionHint:
        'Open Technical Details to see the exact query/collection, then create that index in Firebase Console.',
    };
  }

  // 3. Network / Offline / Transient Connectivity
  if (
    lower.includes('unavailable') ||
    lower.includes('client is offline') ||
    lower.includes('failed to fetch') ||
    lower.includes('network') ||
    lower.includes('deadline-exceeded') ||
    lower.includes('timeout')
  ) {
    return {
      category: 'Network / Offline',
      severity: 'low',
      headline: 'Connection interrupted or offline',
      why: 'The student or teacher lost internet connection or had a slow mobile network while loading or saving. Student work is safely stored on their device and retries automatically.',
      actionHint:
        'No urgent fix needed unless many users report this at the same time — it resolves once their connection stabilizes.',
    };
  }

  // 4. Auth / Sign-in Expired
  if (
    lower.includes('unauthenticated') ||
    lower.includes('auth/') ||
    lower.includes('token') ||
    lower.includes('not signed in')
  ) {
    return {
      category: 'Account / Sign-In',
      severity: 'medium',
      headline: 'Sign-in session expired or interrupted',
      why: 'The user’s Google login session expired, was signed out in another tab, or their browser blocked authentication storage.',
      actionHint: 'Ask the user to sign out and sign back in with Google.',
    };
  }

  // 5. File / Audio / Size Limits
  if (
    lower.includes('storage/') ||
    lower.includes('maximum size') ||
    lower.includes('exceeds the maximum') ||
    lower.includes('1048576') ||
    lower.includes('too large') ||
    lower.includes('microphone') ||
    lower.includes('mediarecorder')
  ) {
    return {
      category: 'File / Upload',
      severity: 'medium',
      headline: 'File upload or audio recording failed',
      why: 'A photo, document, or speaking recording was too large, unsupported, or microphone permission was denied by the device browser.',
      actionHint:
        'Ask the user to allow microphone access (for speaking) or upload a smaller file/image.',
    };
  }

  // 6. Document Not Found
  if (
    lower.includes('not-found') ||
    lower.includes('no document to update') ||
    lower.includes('does not exist')
  ) {
    return {
      category: 'Missing Record',
      severity: 'medium',
      headline: 'Item was deleted or moved before saving',
      why: `The app tried to update a record${targetCol ? ` in "${targetCol}"` : ''} that no longer exists (for example, a deleted class session, lesson, or homework item).`,
      actionHint:
        'Ask the user to refresh the page so their screen reloads the latest classes and lessons.',
    };
  }

  // 7. React / JavaScript Runtime Crash
  if (
    lower.includes('typeerror') ||
    lower.includes('referenceerror') ||
    lower.includes('cannot read propert') ||
    lower.includes('is not a function') ||
    lower.includes('is not iterable') ||
    entry.componentName.includes('ErrorBoundary') ||
    entry.componentName === 'WindowRuntimeError' ||
    entry.componentName === 'UnhandledPromiseRejection'
  ) {
    return {
      category: 'App Screen Crash',
      severity: 'high',
      headline: 'A screen component crashed on unexpected data',
      why: `The "${entry.componentName}" screen encountered missing or unexpected data while rendering on ${entry.route || '/'}.`,
      actionHint:
        'Check the route and stack trace below. If a class or lesson is missing fields, run "Check all classes" from the Classes tab.',
    };
  }

  // 8. Generic Save / Request Failure
  return {
    category: 'Save / Other',
    severity: 'medium',
    headline: entry.componentName.startsWith('Save:')
      ? 'Could not complete a save action'
      : 'Unexpected app error',
    why: 'An unexpected error interrupted this action. If this happened during student practice or homework, their answers were kept on their device.',
    actionHint:
      'Open Technical Details below to inspect the exact message and route. Dismiss once investigated.',
  };
}

function formatErrorTime(iso: string, timeZone: string): string {
  if (!iso) return 'Unknown time';
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return iso;
  const tz = normalizeTimeZone(timeZone);
  try {
    const formatted = new Intl.DateTimeFormat('en-GB', {
      timeZone: tz,
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      hour12: true,
    }).format(dt);
    return `${formatted} (${getShortTimeZoneLabel(tz)})`;
  } catch {
    return dt.toLocaleString();
  }
}

function normalizeRoleBucket(role?: string, route?: string): 'student' | 'teacher' | 'owner' {
  const r = (role || '').toLowerCase();
  if (r === 'student' || r === 'guardian') return 'student';
  if (r === 'teacher') return 'teacher';
  if (r === 'owner' || r === 'admin') return 'owner';
  const p = (route || '').toLowerCase();
  if (p.startsWith('/app')) return 'student';
  if (p.startsWith('/teach')) return 'teacher';
  return 'owner';
}

function formatPortalLabel(route?: string): string {
  const p = (route || '/').trim();
  if (p.startsWith('/app')) return `Student App (${p})`;
  if (p.startsWith('/teach')) return `Teacher App (${p})`;
  if (p.startsWith('/admin')) return `Owner Portal (${p})`;
  return p || '/';
}

interface OwnerErrorLogsWorkspaceProps {
  users: UserProfile[];
  userTimeZone: string;
  isDemoSandbox?: boolean;
}

export const OwnerErrorLogsWorkspace: React.FC<OwnerErrorLogsWorkspaceProps> = ({
  users,
  userTimeZone,
  isDemoSandbox = false,
}) => {
  const [logs, setLogs] = useState<ErrorLogEntry[]>([]);
  const [lastDoc, setLastDoc] = useState<QueryDocumentSnapshot<DocumentData> | null>(null);
  const [hasMore, setHasMore] = useState(false);
  const [loading, setLoading] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [clearingAll, setClearingAll] = useState(false);
  const [confirmClear, setConfirmClear] = useState(false);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);

  const [roleFilter, setRoleFilter] = useState<'all' | 'student' | 'teacher' | 'owner'>('all');
  const [categoryFilter, setCategoryFilter] = useState<string>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [expandedIds, setExpandedIds] = useState<Record<string, boolean>>({});

  const userById = useMemo(() => {
    const map = new Map<string, UserProfile>();
    users.forEach((u) => {
      if (u.uid) map.set(u.uid, u);
    });
    return map;
  }, [users]);

  const loadFirstPage = useCallback(async () => {
    if (isDemoSandbox) {
      setLogs([]);
      setLastDoc(null);
      setHasMore(false);
      return;
    }
    setLoading(true);
    setStatusMessage(null);
    setConfirmClear(false);
    try {
      const page = await fetchErrorLogsPage({ pageSize: 25, cursor: null });
      setLogs(page.items);
      setLastDoc(page.lastDoc);
      setHasMore(page.hasMore);
    } finally {
      setLoading(false);
    }
  }, [isDemoSandbox]);

  useEffect(() => {
    loadFirstPage();
  }, [loadFirstPage]);

  const handleLoadMore = async () => {
    if (!lastDoc || loadingMore || isDemoSandbox) return;
    setLoadingMore(true);
    try {
      const page = await fetchErrorLogsPage({ pageSize: 25, cursor: lastDoc });
      setLogs((prev) => {
        const seen = new Set(prev.map((item) => item.id));
        const merged = [...prev];
        page.items.forEach((item) => {
          if (!seen.has(item.id)) {
            seen.add(item.id);
            merged.push(item);
          }
        });
        return merged;
      });
      setLastDoc(page.lastDoc);
      setHasMore(page.hasMore);
    } finally {
      setLoadingMore(false);
    }
  };

  const handleDeleteOne = async (logId: string) => {
    setDeletingId(logId);
    setStatusMessage(null);
    try {
      await deleteErrorLogEntry(logId);
      setLogs((prev) => prev.filter((item) => item.id !== logId));
      setStatusMessage('Error entry dismissed.');
    } catch {
      setStatusMessage('Could not delete this error log right now. Please try again.');
    } finally {
      setDeletingId(null);
    }
  };

  const handleClearLoaded = async () => {
    if (logs.length === 0) return;
    setClearingAll(true);
    setStatusMessage(null);
    try {
      const ids = logs.slice(0, 50).map((item) => item.id);
      await deleteErrorLogEntries(ids);
      setLogs((prev) => prev.filter((item) => !ids.includes(item.id)));
      setConfirmClear(false);
      setStatusMessage(`Cleared ${ids.length} resolved error log${ids.length === 1 ? '' : 's'}.`);
    } catch {
      setStatusMessage('Could not clear logs right now. Please try again.');
    } finally {
      setClearingAll(false);
    }
  };

  const enrichedLogs = useMemo(() => {
    return logs.map((entry) => {
      const matchedUser = entry.userId ? userById.get(entry.userId) : undefined;
      const roleBucket = normalizeRoleBucket(matchedUser?.role || entry.userRole, entry.route);
      const diagnosis = diagnoseErrorLog(entry);
      const displayName =
        matchedUser?.name ||
        (roleBucket === 'student'
          ? 'Student user'
          : roleBucket === 'teacher'
            ? 'Teacher user'
            : 'Owner / Admin');
      return {
        entry,
        matchedUser,
        displayName,
        roleBucket,
        diagnosis,
      };
    });
  }, [logs, userById]);

  const stats = useMemo(() => {
    let studentCount = 0;
    let teacherCount = 0;
    const categoryCounts = new Map<string, number>();

    enrichedLogs.forEach((row) => {
      if (row.roleBucket === 'student') studentCount += 1;
      else if (row.roleBucket === 'teacher') teacherCount += 1;
      categoryCounts.set(
        row.diagnosis.category,
        (categoryCounts.get(row.diagnosis.category) || 0) + 1
      );
    });

    let topCause = 'None';
    let topCount = 0;
    categoryCounts.forEach((count, cat) => {
      if (count > topCount) {
        topCount = count;
        topCause = cat;
      }
    });

    return {
      total: enrichedLogs.length,
      studentCount,
      teacherCount,
      topCause,
    };
  }, [enrichedLogs]);

  const filteredLogs = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return enrichedLogs.filter((row) => {
      if (roleFilter !== 'all' && row.roleBucket !== roleFilter) return false;
      if (categoryFilter !== 'all' && row.diagnosis.category !== categoryFilter) return false;
      if (!q) return true;
      const haystack = [
        row.displayName,
        row.entry.userRole,
        row.entry.componentName,
        row.entry.route,
        row.entry.message,
        row.diagnosis.headline,
        row.diagnosis.why,
        row.diagnosis.category,
      ]
        .join(' ')
        .toLowerCase();
      return haystack.includes(q);
    });
  }, [enrichedLogs, roleFilter, categoryFilter, searchQuery]);

  const toggleExpanded = (id: string) => {
    setExpandedIds((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="hq-card p-5 sm:p-6">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
          <div className="min-w-0">
            <h2 className="text-xl font-semibold text-[#1F1A1C] dark:text-[#F4EDEF] flex items-center gap-2.5">
              <AlertTriangle className="w-5 h-5 text-[#8A1F31] shrink-0" />
              <span>App Errors & Why They Happened</span>
            </h2>
            <p className="text-sm text-[#6E6468] dark:text-[#A89CA0] mt-1">
              Errors captured from Student and Teacher apps, with plain-English causes and next steps. Loaded only when you open this tab (25 at a time).
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={loadFirstPage}
              disabled={loading}
              className="hq-btn-secondary inline-flex items-center gap-1.5 text-xs cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
              {loading ? 'Refreshing…' : 'Refresh'}
            </button>
            {logs.length > 0 && !confirmClear && (
              <button
                type="button"
                onClick={() => setConfirmClear(true)}
                className="hq-btn-ghost border border-[#EFE5E3] dark:border-[#2E272B] inline-flex items-center gap-1.5 text-xs text-[#C4342D] cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5" />
                Clear loaded
              </button>
            )}
            {confirmClear && (
              <div className="inline-flex items-center gap-1.5 rounded-lg border border-[#C4342D]/30 bg-[#FFF5F4] dark:bg-[#2A191B] px-2.5 py-1.5">
                <span className="text-xs font-medium text-[#C4342D]">
                  Delete {Math.min(logs.length, 50)} logs?
                </span>
                <button
                  type="button"
                  onClick={handleClearLoaded}
                  disabled={clearingAll}
                  className="text-xs font-semibold px-2 py-0.5 rounded bg-[#C4342D] text-white cursor-pointer"
                >
                  {clearingAll ? 'Clearing…' : 'Yes'}
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmClear(false)}
                  className="text-xs font-medium px-1.5 py-0.5 text-[#6E6468] dark:text-[#A89CA0] cursor-pointer"
                >
                  Cancel
                </button>
              </div>
            )}
          </div>
        </div>

        {statusMessage && (
          <div className="mt-4 rounded-lg border border-[#EFE5E3] dark:border-[#2E272B] bg-[#FFF8F6] dark:bg-[#241E21] px-3.5 py-2 text-xs text-[#1F1A1C] dark:text-[#F4EDEF]">
            {statusMessage}
          </div>
        )}

        {/* Summary KPI Strip */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 mt-5">
          <div className="rounded-xl border border-[#EFE5E3] dark:border-[#2E272B] bg-[#FFFDFB] dark:bg-[#1B171A] p-3.5">
            <div className="text-xs text-[#6E6468] dark:text-[#A89CA0]">Loaded Errors</div>
            <div className="text-2xl font-semibold text-[#1F1A1C] dark:text-[#F4EDEF] mt-1 tabular-nums">
              {stats.total}
            </div>
          </div>
          <div className="rounded-xl border border-[#EFE5E3] dark:border-[#2E272B] bg-[#FFFDFB] dark:bg-[#1B171A] p-3.5">
            <div className="text-xs text-[#6E6468] dark:text-[#A89CA0]">Student App</div>
            <div className="text-2xl font-semibold text-[#8A1F31] dark:text-[#E0596F] mt-1 tabular-nums">
              {stats.studentCount}
            </div>
          </div>
          <div className="rounded-xl border border-[#EFE5E3] dark:border-[#2E272B] bg-[#FFFDFB] dark:bg-[#1B171A] p-3.5">
            <div className="text-xs text-[#6E6468] dark:text-[#A89CA0]">Teacher App</div>
            <div className="text-2xl font-semibold text-[#1F1A1C] dark:text-[#F4EDEF] mt-1 tabular-nums">
              {stats.teacherCount}
            </div>
          </div>
          <div className="rounded-xl border border-[#EFE5E3] dark:border-[#2E272B] bg-[#FFFDFB] dark:bg-[#1B171A] p-3.5 min-w-0">
            <div className="text-xs text-[#6E6468] dark:text-[#A89CA0]">Most Common Cause</div>
            <div className="text-base font-semibold text-[#1F1A1C] dark:text-[#F4EDEF] mt-1.5 truncate">
              {stats.topCause}
            </div>
          </div>
        </div>
      </div>

      {/* Filters */}
      <div className="hq-card p-4 flex flex-col md:flex-row md:items-center gap-3">
        <div className="flex flex-wrap items-center gap-1.5">
          {(
            [
              { id: 'all', label: `All (${stats.total})` },
              { id: 'student', label: `Students (${stats.studentCount})` },
              { id: 'teacher', label: `Teachers (${stats.teacherCount})` },
              {
                id: 'owner',
                label: `Owner / Admin (${Math.max(0, stats.total - stats.studentCount - stats.teacherCount)})`,
              },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setRoleFilter(tab.id)}
              className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors cursor-pointer ${
                roleFilter === tab.id
                  ? 'bg-[#8A1F31] text-white'
                  : 'bg-[#F8F3F1] dark:bg-[#262023] text-[#4C4347] dark:text-[#CFC4C8] hover:bg-[#EFE5E3] dark:hover:bg-[#322A2E]'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <div className="flex flex-1 flex-col sm:flex-row gap-2 md:justify-end">
          <select
            value={categoryFilter}
            onChange={(e) => setCategoryFilter(e.target.value)}
            aria-label="Filter by error cause"
            className="hq-input text-xs sm:w-44"
          >
            <option value="all">All causes</option>
            <option value="Permissions">Permissions</option>
            <option value="Network / Offline">Network / Offline</option>
            <option value="Missing Index">Missing Index</option>
            <option value="Account / Sign-In">Account / Sign-In</option>
            <option value="File / Upload">File / Upload</option>
            <option value="Missing Record">Missing Record</option>
            <option value="App Screen Crash">App Screen Crash</option>
            <option value="Save / Other">Save / Other</option>
          </select>

          <div className="relative flex-1 sm:max-w-xs">
            <Search className="w-3.5 h-3.5 text-[#6E6468] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search student, teacher, page, or error…"
              className="hq-input pl-8 text-xs w-full"
            />
          </div>
        </div>
      </div>

      {/* List */}
      {loading && logs.length === 0 ? (
        <div className="hq-card p-10 text-center text-sm text-[#6E6468] dark:text-[#A89CA0]">
          Loading recent app errors…
        </div>
      ) : filteredLogs.length === 0 ? (
        <div className="hq-card p-10 text-center space-y-2">
          <div className="w-11 h-11 rounded-full bg-[#2E8B57]/12 text-[#2E8B57] flex items-center justify-center mx-auto">
            <CheckCircle2 className="w-5 h-5" />
          </div>
          <h3 className="text-base font-semibold text-[#1F1A1C] dark:text-[#F4EDEF]">
            {logs.length === 0 ? 'No app errors recorded' : 'No errors match these filters'}
          </h3>
          <p className="text-xs text-[#6E6468] dark:text-[#A89CA0] max-w-md mx-auto">
            {logs.length === 0
              ? 'Whenever a student or teacher hits a permission error, save failure, or screen crash, it will appear here with an explanation of why it happened.'
              : 'Try switching the role tab or clearing your search box.'}
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          {filteredLogs.map(({ entry, displayName, roleBucket, diagnosis }) => {
            const isExpanded = Boolean(expandedIds[entry.id]);
            const roleLabel =
              roleBucket === 'student'
                ? 'Student'
                : roleBucket === 'teacher'
                  ? 'Teacher'
                  : 'Owner / Admin';
            const roleAccent =
              roleBucket === 'student'
                ? 'bg-[#8A1F31]/10 text-[#8A1F31] dark:bg-[#E0596F]/15 dark:text-[#F08A9B]'
                : roleBucket === 'teacher'
                  ? 'bg-[#1D4ED8]/10 text-[#1D4ED8] dark:bg-[#60A5FA]/15 dark:text-[#93C5FD]'
                  : 'bg-[#6E6468]/12 text-[#4C4347] dark:bg-[#3A3236] dark:text-[#D5C9CD]';

            const severityAccent =
              diagnosis.severity === 'high'
                ? 'border-l-[#C4342D]'
                : diagnosis.severity === 'medium'
                  ? 'border-l-[#D97706]'
                  : 'border-l-[#2563EB]';

            return (
              <div
                key={entry.id}
                className={`hq-card p-4 sm:p-5 border-l-4 ${severityAccent} space-y-3.5 min-w-0`}
              >
                {/* Top metadata row */}
                <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-2.5">
                  <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span
                        className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-semibold ${roleAccent}`}
                      >
                        <User className="w-3 h-3" />
                        {roleLabel}
                      </span>
                      <span className="text-sm font-semibold text-[#1F1A1C] dark:text-[#F4EDEF] break-words">
                        {displayName}
                      </span>
                      <span className="text-xs text-[#6E6468] dark:text-[#A89CA0]">·</span>
                      <span className="text-xs font-medium text-[#6E6468] dark:text-[#A89CA0]">
                        {diagnosis.category}
                      </span>
                    </div>
                    <h3 className="text-sm font-semibold text-[#1F1A1C] dark:text-[#F4EDEF] break-words">
                      {diagnosis.headline}
                    </h3>
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-[#6E6468] dark:text-[#A89CA0]">
                      <span>{formatErrorTime(entry.createdAt, userTimeZone)}</span>
                      <span>•</span>
                      <span className="break-all">{formatPortalLabel(entry.route)}</span>
                      {entry.componentName && (
                        <>
                          <span>•</span>
                          <span className="font-mono break-all">{entry.componentName}</span>
                        </>
                      )}
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={() => handleDeleteOne(entry.id)}
                    disabled={deletingId === entry.id}
                    className="hq-btn-ghost border border-[#EFE5E3] dark:border-[#2E272B] text-xs inline-flex items-center gap-1.5 self-start shrink-0 cursor-pointer"
                    title="Dismiss this error log"
                  >
                    <Trash2 className="w-3.5 h-3.5 text-[#6E6468]" />
                    {deletingId === entry.id ? 'Removing…' : 'Dismiss'}
                  </button>
                </div>

                {/* Plain-English Why & What to do */}
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  <div className="rounded-xl border border-[#EFE5E3] dark:border-[#2E272B] bg-[#FFF8F6] dark:bg-[#231C1F] p-3.5 space-y-1 min-w-0">
                    <div className="text-[11px] font-semibold uppercase tracking-wide text-[#8A1F31] dark:text-[#E0596F] flex items-center gap-1.5">
                      {diagnosis.category === 'Network / Offline' ? (
                        <WifiOff className="w-3.5 h-3.5" />
                      ) : diagnosis.category === 'Permissions' ? (
                        <ShieldAlert className="w-3.5 h-3.5" />
                      ) : (
                        <Info className="w-3.5 h-3.5" />
                      )}
                      Why this happened
                    </div>
                    <p className="text-xs leading-relaxed text-[#2C2427] dark:text-[#E9DFE2] break-words">
                      {diagnosis.why}
                    </p>
                  </div>

                  <div className="rounded-xl border border-[#EFE5E3] dark:border-[#2E272B] bg-[#FFFDFB] dark:bg-[#1B171A] p-3.5 space-y-1 min-w-0">
                    <div className="text-[11px] font-semibold uppercase tracking-wide text-[#4C4347] dark:text-[#C5B9BD] flex items-center gap-1.5">
                      <Wrench className="w-3.5 h-3.5 text-[#8A1F31] dark:text-[#E0596F]" />
                      What to do
                    </div>
                    <p className="text-xs leading-relaxed text-[#2C2427] dark:text-[#E9DFE2] break-words">
                      {diagnosis.actionHint}
                    </p>
                  </div>
                </div>

                {/* Collapsible Technical Details */}
                <div>
                  <button
                    type="button"
                    onClick={() => toggleExpanded(entry.id)}
                    className="inline-flex items-center gap-1.5 text-xs font-medium text-[#6E6468] hover:text-[#1F1A1C] dark:text-[#A89CA0] dark:hover:text-[#F4EDEF] cursor-pointer"
                  >
                    {isExpanded ? (
                      <ChevronUp className="w-3.5 h-3.5" />
                    ) : (
                      <ChevronDown className="w-3.5 h-3.5" />
                    )}
                    {isExpanded ? 'Hide technical details' : 'Show technical details'}
                  </button>

                  {isExpanded && (
                    <div className="mt-2.5 rounded-xl border border-[#EFE5E3] dark:border-[#2E272B] bg-[#FAF6F5] dark:bg-[#161215] p-3.5 space-y-2 text-xs min-w-0">
                      <div className="break-words">
                        <span className="font-semibold text-[#6E6468] dark:text-[#A89CA0]">
                          Message:{' '}
                        </span>
                        <span className="font-mono text-[#1F1A1C] dark:text-[#F4EDEF] break-all">
                          {entry.message}
                        </span>
                      </div>
                      <div className="flex flex-wrap gap-x-4 gap-y-1 text-[11px] text-[#6E6468] dark:text-[#A89CA0]">
                        <span>
                          <strong>User ID:</strong>{' '}
                          <span className="font-mono">{entry.userId || '—'}</span>
                        </span>
                        <span>
                          <strong>Role:</strong> {entry.userRole || 'unknown'}
                        </span>
                        <span>
                          <strong>Route:</strong>{' '}
                          <span className="font-mono break-all">{entry.route || '/'}</span>
                        </span>
                      </div>
                      {entry.stack && (
                        <pre className="mt-1 max-h-48 overflow-auto rounded-lg bg-white dark:bg-[#1E191C] border border-[#EFE5E3] dark:border-[#2E272B] p-2.5 text-[11px] font-mono text-[#4C4347] dark:text-[#CFC4C8] whitespace-pre-wrap break-all">
                          {entry.stack}
                        </pre>
                      )}
                    </div>
                  )}
                </div>
              </div>
            );
          })}

          {hasMore && (
            <div className="pt-2 flex justify-center">
              <button
                type="button"
                onClick={handleLoadMore}
                disabled={loadingMore}
                className="hq-btn-secondary text-xs cursor-pointer"
              >
                {loadingMore ? 'Loading more…' : 'Load more (25)'}
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
