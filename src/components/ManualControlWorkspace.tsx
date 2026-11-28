import React, { useMemo, useState } from 'react';
import {
  Archive,
  Copy,
  Database,
  Download,
  FileSpreadsheet,
  History,
  MessageSquareText,
  Pencil,
  Plus,
  RotateCcw,
  Search,
  SlidersHorizontal,
  Sparkles,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import {
  Announcement,
  AttendanceRecord,
  Certificate,
  ClassCohort,
  ClassSession,
  CommentBankItem,
  CommentBankSkill,
  Course,
  CustomFieldDefinition,
  CustomFieldTarget,
  CustomFieldType,
  Enrollment,
  ExpenseRecord,
  GeneralSettings,
  Grade,
  Invoice,
  Lead,
  LessonItem,
  Level,
  MessageTemplate,
  PaymentProof,
  PayrollRecord,
  PublicSiteConfig,
  Quiz,
  ReportCard,
  ReusableRubric,
  RubricCriterion,
  TrashItem,
  UserProfile,
  VersionedEntityType,
  VersionSnapshot,
} from '../types/hq';
import {
  ActionMenu,
  EmptyState,
  InlineEditableCell,
  ReasonConfirmModal,
  TooltipHint,
} from './UxPrimitives';

export type ManualRecordCategory =
  | 'students'
  | 'guardians'
  | 'leads'
  | 'levels'
  | 'courses'
  | 'classes'
  | 'sessions'
  | 'enrollments'
  | 'lessons'
  | 'quizzes'
  | 'grades'
  | 'attendance'
  | 'invoices'
  | 'payments'
  | 'expenses'
  | 'payroll'
  | 'announcements'
  | 'templates'
  | 'certificates'
  | 'reportCards'
  | 'publicTexts';

interface NormalizedRow {
  id: string;
  collectionName: string;
  versionType?: VersionedEntityType;
  requiresReason?: boolean;
  col1Key: string;
  col1Label: string;
  col1Value: string;
  col2Key: string;
  col2Label: string;
  col2Value: string | number;
  col2Type?: 'text' | 'number' | 'date';
  col3Key: string;
  col3Label: string;
  col3Value: string;
  col3Options?: string[];
  raw: Record<string, unknown>;
}

const CATEGORY_META: Array<{ id: ManualRecordCategory; label: string; group: string }> = [
  { id: 'students', label: 'Students', group: 'People' },
  { id: 'guardians', label: 'Guardians', group: 'People' },
  { id: 'leads', label: 'Leads', group: 'People' },
  { id: 'levels', label: 'Levels', group: 'Academics' },
  { id: 'courses', label: 'Courses', group: 'Academics' },
  { id: 'classes', label: 'Classes', group: 'Academics' },
  { id: 'sessions', label: 'Sessions', group: 'Academics' },
  { id: 'enrollments', label: 'Enrollments', group: 'Academics' },
  { id: 'lessons', label: 'Lessons', group: 'Academics' },
  { id: 'quizzes', label: 'Quizzes', group: 'Academics' },
  { id: 'grades', label: 'Grades', group: 'Academics' },
  { id: 'attendance', label: 'Attendance', group: 'Academics' },
  { id: 'invoices', label: 'Invoices', group: 'Finance' },
  { id: 'payments', label: 'Payments', group: 'Finance' },
  { id: 'expenses', label: 'Expenses', group: 'Finance' },
  { id: 'payroll', label: 'Payroll', group: 'Finance' },
  { id: 'announcements', label: 'Announcements', group: 'Comms & Docs' },
  { id: 'templates', label: 'Templates', group: 'Comms & Docs' },
  { id: 'certificates', label: 'Certificates', group: 'Comms & Docs' },
  { id: 'reportCards', label: 'Report Cards', group: 'Comms & Docs' },
  { id: 'publicTexts', label: 'Public Page Texts', group: 'Comms & Docs' },
];

const COMMENT_SKILLS: CommentBankSkill[] = [
  'Grammar',
  'Vocabulary',
  'Reading',
  'Listening',
  'Writing',
  'Speaking',
  'Pronunciation',
  'General',
];

export interface ManualControlWorkspaceProps {
  isOwner: boolean;
  actor: { uid: string; email: string; role: string };
  users: UserProfile[];
  leads: Lead[];
  levels: Level[];
  courses: Course[];
  classes: ClassCohort[];
  sessions: ClassSession[];
  enrollments: Enrollment[];
  lessonItems: LessonItem[];
  quizzes: Quiz[];
  grades: Grade[];
  attendance: AttendanceRecord[];
  invoices: Invoice[];
  payments: PaymentProof[];
  expenses: ExpenseRecord[];
  payroll: PayrollRecord[];
  announcements: Announcement[];
  templates: MessageTemplate[];
  certificates: Certificate[];
  reportCards: ReportCard[];
  publicSiteConfig: PublicSiteConfig;
  generalSettings: GeneralSettings;
  trash: TrashItem[];
  versionHistory: VersionSnapshot[];
  commentBank: CommentBankItem[];
  rubricLibrary: ReusableRubric[];
  onManualUpdateRecord: (params: {
    collectionName: string;
    docId: string;
    previousRecord: Record<string, unknown>;
    nextRecord: Record<string, unknown>;
    label: string;
    versionEntityType?: VersionedEntityType;
    reason?: string;
  }) => Promise<void>;
  onMoveToTrash: (params: {
    collectionName: string;
    docId: string;
    label: string;
    payload: Record<string, unknown>;
    reason?: string;
  }) => Promise<void>;
  onRestoreFromTrash: (item: TrashItem) => Promise<void>;
  onEmptyTrash: (items: TrashItem[]) => Promise<void>;
  onRestoreVersion: (snap: VersionSnapshot) => Promise<void>;
  onSaveComment: (item: Omit<CommentBankItem, 'id' | 'updatedAt'> & { id?: string }) => Promise<void>;
  onDeleteComment: (id: string) => Promise<void>;
  onSaveRubric: (rubric: Omit<ReusableRubric, 'id' | 'updatedAt'> & { id?: string }) => Promise<void>;
  onDeleteRubric: (id: string) => Promise<void>;
  onSaveCustomFields: (defs: CustomFieldDefinition[]) => Promise<void>;
  onSavePublicTexts: (nextConfig: PublicSiteConfig) => Promise<void>;
  onBulkImportCsv: (target: 'students' | 'leads', rows: Array<Record<string, string>>) => Promise<void>;
  onExportFullJson: () => void;
  onRestoreFullJson: (backupObj: Record<string, unknown>) => Promise<number>;
}

function downloadCsvFile(filename: string, rows: Record<string, unknown>[]) {
  if (rows.length === 0) return;
  const keys = Array.from(
    new Set(rows.flatMap((r) => Object.keys(r).filter((k) => typeof r[k] !== 'object')))
  );
  const esc = (v: unknown) => `"${String(v ?? '').replace(/"/g, '""')}"`;
  const csv = [
    keys.join(','),
    ...rows.map((r) => keys.map((k) => esc(r[k])).join(',')),
  ].join('\n');
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

export function ManualControlWorkspace(props: ManualControlWorkspaceProps) {
  const [subTab, setSubTab] = useState<'records' | 'history' | 'trash' | 'feedback' | 'custom'>('records');
  const [category, setCategory] = useState<ManualRecordCategory>('students');
  const [search, setSearch] = useState('');
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('asc');
  const [selectedIds, setSelectedIds] = useState<string[]>([]);

  // Full Edit Modal
  const [editingRow, setEditingRow] = useState<NormalizedRow | null>(null);
  const [editDraft, setEditDraft] = useState<Record<string, unknown>>({});

  // Reason modal for money & grade edits
  const [pendingReasonAction, setPendingReasonAction] = useState<{
    title: string;
    description: string;
    onConfirm: (reason: string) => Promise<void>;
  } | null>(null);

  // Bulk Action modals
  const [bulkMode, setBulkMode] = useState<'none' | 'moveClass' | 'dueDate' | 'discount' | 'status'>('none');
  const [bulkValue, setBulkValue] = useState('');

  // CSV Import Modal
  const [csvImportOpen, setCsvImportOpen] = useState(false);
  const [csvTarget, setCsvTarget] = useState<'students' | 'leads'>('students');
  const [csvText, setCsvText] = useState('');

  // Comment Bank form
  const [cbId, setCbId] = useState<string | undefined>(undefined);
  const [cbSkill, setCbSkill] = useState<CommentBankSkill>('Grammar');
  const [cbLevel, setCbLevel] = useState('ALL');
  const [cbShortcut, setCbShortcut] = useState('');
  const [cbText, setCbText] = useState('');

  // Rubric Library form
  const [rbId, setRbId] = useState<string | undefined>(undefined);
  const [rbTitle, setRbTitle] = useState('');
  const [rbSkill, setRbSkill] = useState<'Writing' | 'Speaking' | 'General'>('Writing');
  const [rbLevel, setRbLevel] = useState('B2');
  const [rbDesc, setRbDesc] = useState('');
  const [rbCriteria, setRbCriteria] = useState<RubricCriterion[]>([
    { key: 'c1', label: 'Task & Ideas', maxPoints: 5, description: 'Clear response to prompt' },
    { key: 'c2', label: 'Language & Accuracy', maxPoints: 5, description: 'Natural grammar & vocabulary' },
  ]);

  // Custom Field form
  const [cfTarget, setCfTarget] = useState<CustomFieldTarget>('student');
  const [cfLabel, setCfLabel] = useState('');
  const [cfType, setCfType] = useState<CustomFieldType>('text');
  const [cfOptions, setCfOptions] = useState('');

  // Backup restore status
  const [restoreMsg, setRestoreMsg] = useState('');

  // Public texts editor state
  const [pubDraft, setPubDraft] = useState<PublicSiteConfig>(props.publicSiteConfig);

  const normalizedRows: NormalizedRow[] = useMemo(() => {
    switch (category) {
      case 'students':
        return props.users
          .filter((u) => u.role === 'student')
          .map((u) => ({
            id: u.uid,
            collectionName: 'users',
            versionType: 'student',
            col1Key: 'displayName',
            col1Label: 'Student Name',
            col1Value: u.displayName,
            col2Key: 'phoneTelegram',
            col2Label: 'Phone / Telegram',
            col2Value: u.phoneTelegram || '',
            col3Key: 'status',
            col3Label: 'Status',
            col3Value: u.status,
            col3Options: ['Active', 'Pending', 'Suspended'],
            raw: u as unknown as Record<string, unknown>,
          }));
      case 'guardians':
        return props.users
          .filter((u) => u.role === 'guardian')
          .map((u) => ({
            id: u.uid,
            collectionName: 'users',
            col1Key: 'displayName',
            col1Label: 'Guardian Name',
            col1Value: u.displayName,
            col2Key: 'phoneTelegram',
            col2Label: 'Phone / Telegram',
            col2Value: u.phoneTelegram || '',
            col3Key: 'status',
            col3Label: 'Status',
            col3Value: u.status,
            col3Options: ['Active', 'Pending', 'Suspended'],
            raw: u as unknown as Record<string, unknown>,
          }));
      case 'leads':
        return props.leads.map((l) => ({
          id: l.id,
          collectionName: 'leads',
          col1Key: 'fullName',
          col1Label: 'Lead Name',
          col1Value: l.fullName,
          col2Key: 'phoneTelegram',
          col2Label: 'Phone / Telegram',
          col2Value: l.phoneTelegram,
          col3Key: 'stage',
          col3Label: 'Stage',
          col3Value: l.stage,
          col3Options: [
            'New inquiry',
            'Placement test done',
            'Trial booked',
            'Trial attended',
            'Offer sent',
            'Enrolled',
            'Lost',
            'Waitlist',
          ],
          raw: l as unknown as Record<string, unknown>,
        }));
      case 'levels':
        return props.levels.map((l) => ({
          id: l.id,
          collectionName: 'levels',
          col1Key: 'name',
          col1Label: 'Level Name',
          col1Value: l.name,
          col2Key: 'description',
          col2Label: 'Description',
          col2Value: l.description || '',
          col3Key: 'id',
          col3Label: 'Code',
          col3Value: l.id,
          raw: l as unknown as Record<string, unknown>,
        }));
      case 'courses':
        return props.courses.map((c) => ({
          id: c.id,
          collectionName: 'courses',
          versionType: 'course',
          col1Key: 'title',
          col1Label: 'Course Title',
          col1Value: c.title,
          col2Key: 'priceMmk',
          col2Label: 'Fee (MMK)',
          col2Value: c.priceMmk,
          col2Type: 'number',
          col3Key: 'levelId',
          col3Label: 'Level',
          col3Value: c.levelId,
          raw: c as unknown as Record<string, unknown>,
        }));
      case 'classes':
        return props.classes.map((c) => ({
          id: c.id,
          collectionName: 'classes',
          versionType: 'class',
          col1Key: 'name',
          col1Label: 'Class Name',
          col1Value: c.name,
          col2Key: 'capacity',
          col2Label: 'Capacity',
          col2Value: c.capacity,
          col2Type: 'number',
          col3Key: 'status',
          col3Label: 'Status',
          col3Value: c.status,
          col3Options: ['Active', 'Completed', 'Paused'],
          raw: c as unknown as Record<string, unknown>,
        }));
      case 'sessions':
        return props.sessions.map((s) => ({
          id: s.id,
          collectionName: 'sessions',
          col1Key: 'topic',
          col1Label: 'Session Topic',
          col1Value: s.topic,
          col2Key: 'date',
          col2Label: 'Date',
          col2Value: s.date,
          col2Type: 'date',
          col3Key: 'status',
          col3Label: 'Status',
          col3Value: s.status,
          col3Options: ['Scheduled', 'Live', 'Completed', 'Cancelled'],
          raw: s as unknown as Record<string, unknown>,
        }));
      case 'enrollments':
        return props.enrollments.map((e) => ({
          id: e.id,
          collectionName: 'enrollments',
          col1Key: 'studentName',
          col1Label: 'Student',
          col1Value: e.studentName,
          col2Key: 'className',
          col2Label: 'Class',
          col2Value: e.className,
          col3Key: 'status',
          col3Label: 'Status',
          col3Value: e.status,
          col3Options: [
            'Inquiry',
            'Trial',
            'Pending payment',
            'Active',
            'Paused',
            'Completed',
            'Dropped',
            'Waitlist',
          ],
          raw: e as unknown as Record<string, unknown>,
        }));
      case 'lessons':
        return props.lessonItems.map((l) => ({
          id: l.id,
          collectionName: 'lessonItems',
          versionType: 'lesson',
          col1Key: 'title',
          col1Label: 'Lesson Title',
          col1Value: l.title,
          col2Key: 'dueDate',
          col2Label: 'Due Date',
          col2Value: l.dueDate || '',
          col2Type: 'date',
          col3Key: 'type',
          col3Label: 'Type',
          col3Value: l.type,
          raw: l as unknown as Record<string, unknown>,
        }));
      case 'quizzes':
        return props.quizzes.map((q) => ({
          id: q.id,
          collectionName: 'quizzes',
          versionType: 'quiz',
          col1Key: 'title',
          col1Label: 'Quiz Title',
          col1Value: q.title,
          col2Key: 'timeLimitMinutes',
          col2Label: 'Minutes',
          col2Value: q.timeLimitMinutes || 15,
          col2Type: 'number',
          col3Key: 'levelId',
          col3Label: 'Level',
          col3Value: q.levelId,
          raw: q as unknown as Record<string, unknown>,
        }));
      case 'grades':
        return props.grades.map((g) => ({
          id: g.id,
          collectionName: 'grades',
          versionType: 'grade',
          requiresReason: true,
          col1Key: 'title',
          col1Label: `${g.studentName} · Assessment`,
          col1Value: g.title,
          col2Key: 'score',
          col2Label: 'Score',
          col2Value: g.score,
          col2Type: 'number',
          col3Key: 'assessmentType',
          col3Label: 'Type',
          col3Value: g.assessmentType,
          raw: g as unknown as Record<string, unknown>,
        }));
      case 'attendance':
        return props.attendance.map((a) => ({
          id: a.id,
          collectionName: 'attendance',
          col1Key: 'studentName',
          col1Label: 'Student',
          col1Value: a.studentName,
          col2Key: 'sessionDate',
          col2Label: 'Date',
          col2Value: a.sessionDate,
          col2Type: 'date',
          col3Key: 'status',
          col3Label: 'Status',
          col3Value: a.status,
          col3Options: ['Present', 'Late', 'Absent', 'Excused'],
          raw: a as unknown as Record<string, unknown>,
        }));
      case 'invoices':
        return props.invoices.map((inv) => ({
          id: inv.id,
          collectionName: 'invoices',
          versionType: 'invoice',
          requiresReason: true,
          col1Key: 'invoiceNumber',
          col1Label: `${inv.studentName} · Invoice`,
          col1Value: inv.invoiceNumber,
          col2Key: 'totalMmk',
          col2Label: 'Total (MMK)',
          col2Value: inv.totalMmk,
          col2Type: 'number',
          col3Key: 'status',
          col3Label: 'Status',
          col3Value: inv.status,
          col3Options: [
            'Draft',
            'Sent',
            'Unpaid',
            'Proof submitted',
            'Partially paid',
            'Paid',
            'Overdue',
            'Refunded',
            'Void',
          ],
          raw: inv as unknown as Record<string, unknown>,
        }));
      case 'payments':
        return props.payments.map((p) => ({
          id: p.id,
          collectionName: 'payments',
          requiresReason: true,
          col1Key: 'studentName',
          col1Label: 'Student',
          col1Value: p.studentName,
          col2Key: 'amountMmk',
          col2Label: 'Amount (MMK)',
          col2Value: p.amountMmk,
          col2Type: 'number',
          col3Key: 'status',
          col3Label: 'Status',
          col3Value: p.status,
          col3Options: ['Pending', 'Verified', 'Rejected'],
          raw: p as unknown as Record<string, unknown>,
        }));
      case 'expenses':
        return props.expenses.map((e) => ({
          id: e.id,
          collectionName: 'expenses',
          requiresReason: true,
          col1Key: 'note',
          col1Label: 'Expense Note',
          col1Value: e.note,
          col2Key: 'amountMmk',
          col2Label: 'Amount (MMK)',
          col2Value: e.amountMmk,
          col2Type: 'number',
          col3Key: 'category',
          col3Label: 'Category',
          col3Value: e.category,
          raw: e as unknown as Record<string, unknown>,
        }));
      case 'payroll':
        return props.payroll.map((pr) => ({
          id: pr.id,
          collectionName: 'payroll',
          requiresReason: true,
          col1Key: 'teacherName',
          col1Label: 'Teacher',
          col1Value: pr.teacherName,
          col2Key: 'netPayMmk',
          col2Label: 'Net Pay (MMK)',
          col2Value: pr.netPayMmk,
          col2Type: 'number',
          col3Key: 'status',
          col3Label: 'Status',
          col3Value: pr.status,
          col3Options: ['Unpaid', 'Paid'],
          raw: pr as unknown as Record<string, unknown>,
        }));
      case 'announcements':
        return props.announcements.map((a) => ({
          id: a.id,
          collectionName: 'announcements',
          col1Key: 'title',
          col1Label: 'Title',
          col1Value: a.title,
          col2Key: 'authorName',
          col2Label: 'Author',
          col2Value: a.authorName,
          col3Key: 'targetScope',
          col3Label: 'Audience',
          col3Value: a.targetScope,
          raw: a as unknown as Record<string, unknown>,
        }));
      case 'templates':
        return props.templates.map((t) => ({
          id: t.id,
          collectionName: 'templates',
          col1Key: 'title',
          col1Label: 'Template Title',
          col1Value: t.title,
          col2Key: 'body',
          col2Label: 'Body Preview',
          col2Value: t.body,
          col3Key: 'category',
          col3Label: 'Category',
          col3Value: t.category,
          raw: t as unknown as Record<string, unknown>,
        }));
      case 'certificates':
        return props.certificates.map((c) => ({
          id: c.id,
          collectionName: 'certificates',
          col1Key: 'studentName',
          col1Label: 'Student',
          col1Value: c.studentName,
          col2Key: 'gradeLabel',
          col2Label: 'Grade Label',
          col2Value: c.gradeLabel,
          col3Key: 'id',
          col3Label: 'Cert ID',
          col3Value: c.id,
          raw: c as unknown as Record<string, unknown>,
        }));
      case 'reportCards':
        return props.reportCards.map((rc) => ({
          id: rc.id,
          collectionName: 'reportCards',
          col1Key: 'studentName',
          col1Label: 'Student',
          col1Value: rc.studentName,
          col2Key: 'termLabel',
          col2Label: 'Term',
          col2Value: rc.termLabel,
          col3Key: 'nextLevelRecommendation',
          col3Label: 'Recommendation',
          col3Value: rc.nextLevelRecommendation || '',
          raw: rc as unknown as Record<string, unknown>,
        }));
      default:
        return [];
    }
  }, [category, props]);

  const filteredRows = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = normalizedRows.filter((r) => {
      if (!q) return true;
      return (
        r.col1Value.toLowerCase().includes(q) ||
        String(r.col2Value).toLowerCase().includes(q) ||
        r.col3Value.toLowerCase().includes(q) ||
        r.id.toLowerCase().includes(q)
      );
    });
    return [...list].sort((a, b) =>
      sortDir === 'asc'
        ? a.col1Value.localeCompare(b.col1Value)
        : b.col1Value.localeCompare(a.col1Value)
    );
  }, [normalizedRows, search, sortDir]);

  const executeRowUpdate = async (
    row: NormalizedRow,
    patch: Record<string, unknown>,
    explicitReason?: string
  ) => {
    const nextRecord = { ...row.raw, ...patch };
    // Recalculate grade scorePct if score changed
    if (row.collectionName === 'grades' && 'score' in patch) {
      const maxS = Number(nextRecord.maxScore) || 100;
      nextRecord.scorePct = Math.round(((Number(patch.score) || 0) / maxS) * 100);
    }

    const doSave = async (reason?: string) => {
      await props.onManualUpdateRecord({
        collectionName: row.collectionName,
        docId: row.id,
        previousRecord: row.raw,
        nextRecord,
        label: row.col1Value,
        versionEntityType: row.versionType,
        reason,
      });
    };

    if (row.requiresReason && !explicitReason) {
      setPendingReasonAction({
        title: `Reason required for editing ${row.col1Value}`,
        description:
          'All money and grade changes are logged in the Audit Log and saved to Version History so nothing is ever lost.',
        onConfirm: async (reason) => {
          setPendingReasonAction(null);
          await doSave(reason);
        },
      });
    } else {
      await doSave(explicitReason);
    }
  };

  const handleBulkApply = async () => {
    const chosen = normalizedRows.filter((r) => selectedIds.includes(r.id));
    if (chosen.length === 0) return;

    const run = async (reason?: string) => {
      for (const row of chosen) {
        if (bulkMode === 'status' && bulkValue) {
          await props.onManualUpdateRecord({
            collectionName: row.collectionName,
            docId: row.id,
            previousRecord: row.raw,
            nextRecord: { ...row.raw, [row.col3Key]: bulkValue },
            label: row.col1Value,
            versionEntityType: row.versionType,
            reason: reason || `Bulk status -> ${bulkValue}`,
          });
        } else if (bulkMode === 'dueDate' && bulkValue) {
          await props.onManualUpdateRecord({
            collectionName: row.collectionName,
            docId: row.id,
            previousRecord: row.raw,
            nextRecord: { ...row.raw, dueDate: bulkValue },
            label: row.col1Value,
            versionEntityType: row.versionType,
            reason: reason || `Bulk due date -> ${bulkValue}`,
          });
        } else if (bulkMode === 'moveClass' && bulkValue) {
          const targetClass = props.classes.find((c) => c.id === bulkValue);
          if (targetClass) {
            await props.onManualUpdateRecord({
              collectionName: row.collectionName,
              docId: row.id,
              previousRecord: row.raw,
              nextRecord: {
                ...row.raw,
                classId: targetClass.id,
                className: targetClass.name,
                levelId: targetClass.levelId,
              },
              label: row.col1Value,
              versionEntityType: row.versionType,
              reason: reason || `Moved to ${targetClass.name}`,
            });
          }
        } else if (bulkMode === 'discount' && Number(bulkValue) > 0) {
          const disc = Math.round(Number(bulkValue));
          const sub = Number(row.raw.subtotalMmk || row.raw.totalMmk || 0);
          const nextTotal = Math.max(0, sub - disc);
          await props.onManualUpdateRecord({
            collectionName: row.collectionName,
            docId: row.id,
            previousRecord: row.raw,
            nextRecord: {
              ...row.raw,
              discountMmk: disc,
              totalMmk: nextTotal,
              discountLabel: `Bulk discount (${disc.toLocaleString()} Ks)`,
            },
            label: row.col1Value,
            versionEntityType: row.versionType,
            reason: reason || `Bulk discount ${disc.toLocaleString()} Ks`,
          });
        }
      }
      setBulkMode('none');
      setBulkValue('');
      setSelectedIds([]);
    };

    if (chosen.some((r) => r.requiresReason)) {
      setPendingReasonAction({
        title: `Bulk edit ${chosen.length} financial/grade item(s)`,
        description: 'Enter a short reason to save in the Audit Log for all selected items.',
        onConfirm: async (reason) => {
          setPendingReasonAction(null);
          await run(reason);
        },
      });
    } else {
      await run();
    }
  };

  const handleBulkTrash = async () => {
    const chosen = normalizedRows.filter((r) => selectedIds.includes(r.id));
    for (const row of chosen) {
      await props.onMoveToTrash({
        collectionName: row.collectionName,
        docId: row.id,
        label: row.col1Value,
        payload: row.raw,
        reason: 'Bulk moved to Trash',
      });
    }
    setSelectedIds([]);
  };

  const handleCsvImportSubmit = async () => {
    const lines = csvText
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean);
    if (lines.length === 0) return;
    const parsed: Array<Record<string, string>> = [];
    for (const line of lines) {
      const cols = line.split(/[,\t]/).map((c) => c.trim());
      if (cols.length >= 2 && cols[1].includes('@')) {
        parsed.push({
          name: cols[0],
          email: cols[1].toLowerCase(),
          phone: cols[2] || '',
          city: cols[3] || 'Yangon',
        });
      }
    }
    if (parsed.length > 0) {
      await props.onBulkImportCsv(csvTarget, parsed);
      setCsvText('');
      setCsvImportOpen(false);
    }
  };

  const customFieldDefs = props.generalSettings.customFieldDefinitions || [];

  return (
    <div className="space-y-5">
      {/* Sub-navigation tabs */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-white p-3 border border-black/10">
        <div className="flex flex-wrap gap-1.5">
          {[
            { id: 'records', label: 'All Records & Bulk Edit', icon: <SlidersHorizontal className="h-4 w-4" /> },
            { id: 'history', label: `Version History (${props.versionHistory.length})`, icon: <History className="h-4 w-4" /> },
            { id: 'trash', label: `Trash · 30d (${props.trash.length})`, icon: <Trash2 className="h-4 w-4" /> },
            { id: 'feedback', label: 'Comment Bank & Rubrics', icon: <MessageSquareText className="h-4 w-4" /> },
            { id: 'custom', label: 'Custom Fields & Backup', icon: <Database className="h-4 w-4" /> },
          ].map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setSubTab(t.id as typeof subTab)}
              className={`inline-flex min-h-[40px] items-center gap-2 rounded-xl px-3.5 py-2 text-xs font-bold transition cursor-pointer ${
                subTab === t.id
                  ? 'bg-[#8A1F31] text-white'
                  : 'text-[#1F1A1C]/75 hover:bg-[#FFF2EC]'
              }`}
            >
              {t.icon}
              {t.label}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setCsvImportOpen(true)}
            className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-black/15 bg-white px-3 py-2 text-xs font-bold text-[#1F1A1C] hover:bg-[#FFF2EC] cursor-pointer"
          >
            <Upload className="h-3.5 w-3.5 text-[#8A1F31]" />
            Import CSV
          </button>
          <button
            type="button"
            onClick={() =>
              downloadCsvFile(
                `heinfinity-${category}.csv`,
                filteredRows.map((r) => r.raw)
              )
            }
            disabled={filteredRows.length === 0}
            className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-black/15 bg-white px-3 py-2 text-xs font-bold text-[#1F1A1C] hover:bg-[#FFF2EC] disabled:opacity-40 cursor-pointer"
          >
            <FileSpreadsheet className="h-3.5 w-3.5 text-emerald-700" />
            Export CSV
          </button>
        </div>
      </div>

      {/* ========================================= */}
      {/* TAB 1: ALL RECORDS + INLINE + BULK EDIT */}
      {/* ========================================= */}
      {subTab === 'records' && (
        <div className="space-y-4">
          {/* Category Picker Pills */}
          <div className="rounded-2xl bg-white p-4 border border-black/10 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-xs font-semibold uppercase tracking-wider text-[#1F1A1C]/60">
                Choose any record type to edit by hand
                <TooltipHint text="Click any cell in the table to edit inline (press Enter to save), or click 'Full edit' to change every field." />
              </p>
              <div className="flex items-center gap-2">
                <div className="relative">
                  <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#1F1A1C]/45" />
                  <input
                    type="text"
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    placeholder="Filter table..."
                    className="rounded-xl border border-black/15 pl-8 pr-3 py-1.5 text-xs focus:border-[#8A1F31] focus:outline-none"
                  />
                </div>
                <button
                  type="button"
                  onClick={() => setSortDir((d) => (d === 'asc' ? 'desc' : 'asc'))}
                  className="rounded-xl border border-black/15 px-3 py-1.5 text-xs font-bold text-[#1F1A1C] hover:bg-[#FFF2EC] cursor-pointer"
                >
                  Sort {sortDir === 'asc' ? 'A→Z' : 'Z→A'}
                </button>
              </div>
            </div>

            <div className="flex flex-wrap gap-1.5">
              {CATEGORY_META.map((cat) => (
                <button
                  key={cat.id}
                  type="button"
                  onClick={() => {
                    setCategory(cat.id);
                    setSelectedIds([]);
                    setSearch('');
                    if (cat.id === 'publicTexts') setPubDraft(props.publicSiteConfig);
                  }}
                  className={`rounded-lg px-2.5 py-1.5 text-xs font-bold transition cursor-pointer ${
                    category === cat.id
                      ? 'bg-[#1B1B1F] text-[#FFD23F]'
                      : 'bg-[#FFF2EC] text-[#1F1A1C]/75 hover:bg-[#8A1F31]/10 hover:text-[#8A1F31]'
                  }`}
                >
                  {cat.label}
                </button>
              ))}
            </div>
          </div>

          {/* Public Page Texts Direct Editor */}
          {category === 'publicTexts' ? (
            <div className="rounded-2xl bg-white p-5 border border-black/10 space-y-4">
              <div className="flex items-center justify-between">
                <div>
                  <h3 className="font-display text-base font-semibold text-[#1F1A1C]">
                    Public Page Texts (FAQs, Testimonials, Legal & Policies)
                  </h3>
                  <p className="text-xs text-[#1F1A1C]/65">
                    Edit every word shown on your public website without code.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => void props.onSavePublicTexts(pubDraft)}
                  className="min-h-[42px] rounded-xl bg-[#8A1F31] px-5 py-2 text-xs font-bold text-white hover:bg-[#701827] cursor-pointer"
                >
                  Save Public Texts
                </button>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="space-y-2.5">
                  <p className="text-xs font-semibold text-[#8A1F31]">Testimonials ({pubDraft.testimonials.length})</p>
                  {pubDraft.testimonials.map((t, idx) => (
                    <div key={t.id} className="rounded-xl border border-black/10 p-3 space-y-2">
                      <input
                        type="text"
                        value={t.studentName}
                        onChange={(e) => {
                          const next = [...pubDraft.testimonials];
                          next[idx] = { ...t, studentName: e.target.value };
                          setPubDraft({ ...pubDraft, testimonials: next });
                        }}
                        className="w-full rounded-lg border border-black/15 px-2.5 py-1.5 text-xs font-bold"
                      />
                      <textarea
                        rows={2}
                        value={t.quote}
                        onChange={(e) => {
                          const next = [...pubDraft.testimonials];
                          next[idx] = { ...t, quote: e.target.value };
                          setPubDraft({ ...pubDraft, testimonials: next });
                        }}
                        className="w-full rounded-lg border border-black/15 px-2.5 py-1.5 text-xs"
                      />
                    </div>
                  ))}
                </div>

                <div className="space-y-2.5">
                  <p className="text-xs font-semibold text-[#8A1F31]">FAQs ({pubDraft.faqs.length})</p>
                  {pubDraft.faqs.map((f, idx) => (
                    <div key={f.id} className="rounded-xl border border-black/10 p-3 space-y-2">
                      <input
                        type="text"
                        value={f.question}
                        onChange={(e) => {
                          const next = [...pubDraft.faqs];
                          next[idx] = { ...f, question: e.target.value };
                          setPubDraft({ ...pubDraft, faqs: next });
                        }}
                        className="w-full rounded-lg border border-black/15 px-2.5 py-1.5 text-xs font-bold"
                      />
                      <textarea
                        rows={2}
                        value={f.answer}
                        onChange={(e) => {
                          const next = [...pubDraft.faqs];
                          next[idx] = { ...f, answer: e.target.value };
                          setPubDraft({ ...pubDraft, faqs: next });
                        }}
                        className="w-full rounded-lg border border-black/15 px-2.5 py-1.5 text-xs"
                      />
                    </div>
                  ))}
                </div>
              </div>
            </div>
          ) : (
            <>
              {/* Bulk Action Toolbar */}
              {selectedIds.length > 0 && (
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl bg-[#1B1B1F] px-4 py-3 text-white">
                  <span className="text-xs font-bold">
                    {selectedIds.length} item(s) selected
                  </span>
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        setBulkMode('status');
                        setBulkValue(filteredRows[0]?.col3Options?.[0] || 'Paused');
                      }}
                      className="rounded-lg bg-white/15 px-3 py-1.5 text-xs font-bold hover:bg-white/25 cursor-pointer"
                    >
                      Change status
                    </button>
                    {category === 'enrollments' && (
                      <button
                        type="button"
                        onClick={() => {
                          setBulkMode('moveClass');
                          setBulkValue(props.classes[0]?.id || '');
                        }}
                        className="rounded-lg bg-white/15 px-3 py-1.5 text-xs font-bold hover:bg-white/25 cursor-pointer"
                      >
                        Move to class
                      </button>
                    )}
                    {(category === 'lessons' || category === 'invoices') && (
                      <button
                        type="button"
                        onClick={() => {
                          setBulkMode('dueDate');
                          setBulkValue('2026-12-15');
                        }}
                        className="rounded-lg bg-white/15 px-3 py-1.5 text-xs font-bold hover:bg-white/25 cursor-pointer"
                      >
                        Change due date
                      </button>
                    )}
                    {category === 'invoices' && (
                      <button
                        type="button"
                        onClick={() => {
                          setBulkMode('discount');
                          setBulkValue('15000');
                        }}
                        className="rounded-xl bg-[#F9ECEE] dark:bg-[#2C1A1F] border border-[#8A1F31]/20 px-3 py-1.5 text-xs font-medium text-[#8A1F31] dark:text-[#E0596F] hover:bg-[#F3DDE1] cursor-pointer transition-colors"
                      >
                        Apply discount (MMK)
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() =>
                        downloadCsvFile(
                          `heinfinity-${category}-selected.csv`,
                          filteredRows.filter((r) => selectedIds.includes(r.id)).map((r) => r.raw)
                        )
                      }
                      className="rounded-lg bg-white/15 px-3 py-1.5 text-xs font-bold hover:bg-white/25 cursor-pointer"
                    >
                      Export selected
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleBulkTrash()}
                      className="rounded-lg bg-red-600 px-3 py-1.5 text-xs font-bold text-white hover:bg-red-700 cursor-pointer"
                    >
                      Move to Trash
                    </button>
                  </div>
                </div>
              )}

              {/* Inline Bulk Value Bar */}
              {bulkMode !== 'none' && (
                <div className="flex flex-wrap items-center gap-2 rounded-2xl border border-[#8A1F31]/30 bg-[#FFF2EC] px-4 py-3">
                  <span className="text-xs font-semibold text-[#8A1F31]">
                    {bulkMode === 'status' && 'Set new status:'}
                    {bulkMode === 'moveClass' && 'Move selected students to class:'}
                    {bulkMode === 'dueDate' && 'Set new due date:'}
                    {bulkMode === 'discount' && 'Discount amount in MMK:'}
                  </span>
                  {bulkMode === 'moveClass' ? (
                    <select
                      value={bulkValue}
                      onChange={(e) => setBulkValue(e.target.value)}
                      className="rounded-xl border border-black/15 bg-white px-3 py-1.5 text-xs"
                    >
                      {props.classes.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.name}
                        </option>
                      ))}
                    </select>
                  ) : bulkMode === 'status' && filteredRows[0]?.col3Options ? (
                    <select
                      value={bulkValue}
                      onChange={(e) => setBulkValue(e.target.value)}
                      className="rounded-xl border border-black/15 bg-white px-3 py-1.5 text-xs"
                    >
                      {filteredRows[0].col3Options.map((o) => (
                        <option key={o} value={o}>
                          {o}
                        </option>
                      ))}
                    </select>
                  ) : (
                    <input
                      type={bulkMode === 'dueDate' ? 'date' : bulkMode === 'discount' ? 'number' : 'text'}
                      value={bulkValue}
                      onChange={(e) => setBulkValue(e.target.value)}
                      className="rounded-xl border border-black/15 bg-white px-3 py-1.5 text-xs"
                    />
                  )}
                  <button
                    type="button"
                    onClick={() => void handleBulkApply()}
                    className="rounded-xl bg-[#8A1F31] px-4 py-1.5 text-xs font-bold text-white cursor-pointer"
                  >
                    Apply to {selectedIds.length} item(s)
                  </button>
                  <button
                    type="button"
                    onClick={() => setBulkMode('none')}
                    className="rounded-xl px-3 py-1.5 text-xs font-bold text-[#1F1A1C]/70 cursor-pointer"
                  >
                    Cancel
                  </button>
                </div>
              )}

              {/* Inline Editable Data Table */}
              {filteredRows.length === 0 ? (
                <EmptyState
                  title={`No ${CATEGORY_META.find((c) => c.id === category)?.label || 'records'} found`}
                  description="Try clearing your search filter or add a new record from the main portal tabs."
                />
              ) : (
                <div className="overflow-x-auto rounded-2xl border border-black/10 bg-white">
                  <table className="w-full text-left text-xs">
                    <thead className="border-b border-black/10 bg-[#FFF2EC]/70 text-[11px] font-semibold uppercase tracking-wider text-[#1F1A1C]/65">
                      <tr>
                        <th className="w-10 px-3 py-3">
                          <input
                            type="checkbox"
                            checked={
                              filteredRows.length > 0 &&
                              selectedIds.length === filteredRows.length
                            }
                            onChange={(e) =>
                              setSelectedIds(
                                e.target.checked ? filteredRows.map((r) => r.id) : []
                              )
                            }
                            className="accent-[#8A1F31]"
                          />
                        </th>
                        <th className="px-3 py-3">{filteredRows[0].col1Label} (click to edit)</th>
                        <th className="px-3 py-3">{filteredRows[0].col2Label} (click to edit)</th>
                        <th className="px-3 py-3">{filteredRows[0].col3Label}</th>
                        <th className="px-3 py-3 text-right">Actions</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-black/5">
                      {filteredRows.map((row) => (
                        <tr key={row.id} className="hover:bg-[#FFF2EC]/30">
                          <td className="px-3 py-2.5">
                            <input
                              type="checkbox"
                              checked={selectedIds.includes(row.id)}
                              onChange={(e) =>
                                setSelectedIds((prev) =>
                                  e.target.checked
                                    ? [...prev, row.id]
                                    : prev.filter((id) => id !== row.id)
                                )
                              }
                              className="accent-[#8A1F31]"
                            />
                          </td>
                          <td className="px-3 py-2.5 font-bold text-[#1F1A1C]">
                            <InlineEditableCell
                              value={row.col1Value}
                              onSave={(val) =>
                                void executeRowUpdate(row, { [row.col1Key]: String(val) })
                              }
                            />
                          </td>
                          <td className="px-3 py-2.5 text-[#1F1A1C]/80">
                            <InlineEditableCell
                              value={row.col2Value}
                              type={row.col2Type || 'text'}
                              displayFormatter={
                                row.col2Type === 'number' && row.col2Label.includes('MMK')
                                  ? (v) => `${Number(v || 0).toLocaleString()} Ks`
                                  : undefined
                              }
                              onSave={(val) =>
                                void executeRowUpdate(row, { [row.col2Key]: val })
                              }
                            />
                          </td>
                          <td className="px-3 py-2.5">
                            {row.col3Options ? (
                              <InlineEditableCell
                                value={row.col3Value}
                                type="select"
                                options={row.col3Options}
                                onSave={(val) =>
                                  void executeRowUpdate(row, { [row.col3Key]: String(val) })
                                }
                              />
                            ) : (
                              <span className="rounded-md bg-black/5 px-2 py-0.5 text-[11px] font-bold">
                                {row.col3Value}
                              </span>
                            )}
                          </td>
                          <td className="px-3 py-2.5 text-right">
                            <div className="inline-flex items-center gap-1">
                              <button
                                type="button"
                                onClick={() => {
                                  setEditingRow(row);
                                  setEditDraft({ ...row.raw });
                                }}
                                className="inline-flex h-9 items-center gap-1 rounded-xl border border-black/10 bg-white px-2.5 text-xs font-bold text-[#1F1A1C] hover:border-[#8A1F31]/40 hover:bg-[#FFF2EC] cursor-pointer"
                              >
                                <Pencil className="h-3.5 w-3.5 text-[#8A1F31]" />
                                Edit
                              </button>
                              <ActionMenu
                                items={[
                                  {
                                    label: 'Duplicate record',
                                    icon: <Copy className="h-3.5 w-3.5" />,
                                    onClick: () => {
                                      const dupId = `${row.id}_copy_${Date.now().toString().slice(-4)}`;
                                      void props.onManualUpdateRecord({
                                        collectionName: row.collectionName,
                                        docId: dupId,
                                        previousRecord: row.raw,
                                        nextRecord: {
                                          ...row.raw,
                                          id: dupId,
                                          [row.col1Key]: `${row.col1Value} (Copy)`,
                                        },
                                        label: `${row.col1Value} (Copy)`,
                                      });
                                    },
                                  },
                                  ...(row.col3Options?.includes('Paused')
                                    ? [
                                        {
                                          label: 'Archive / Pause',
                                          icon: <Archive className="h-3.5 w-3.5" />,
                                          onClick: () =>
                                            void executeRowUpdate(row, { [row.col3Key]: 'Paused' }),
                                        },
                                      ]
                                    : []),
                                  {
                                    label: 'Move to Trash (30 days)',
                                    icon: <Trash2 className="h-3.5 w-3.5" />,
                                    danger: true,
                                    onClick: () =>
                                      void props.onMoveToTrash({
                                        collectionName: row.collectionName,
                                        docId: row.id,
                                        label: row.col1Value,
                                        payload: row.raw,
                                      }),
                                  },
                                ]}
                              />
                            </div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </>
          )}
        </div>
      )}

      {/* ========================================= */}
      {/* TAB 2: VERSION HISTORY */}
      {/* ========================================= */}
      {subTab === 'history' && (
        <div className="space-y-3">
          {props.versionHistory.length === 0 ? (
            <EmptyState
              icon={<History className="h-6 w-6" />}
              title="No saved versions yet"
              description="Whenever you edit a quiz, lesson, grade, invoice, class, or setting, a snapshot is saved here automatically so you can restore it anytime."
            />
          ) : (
            <div className="space-y-2.5">
              {[...props.versionHistory]
                .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
                .map((snap) => (
                  <div
                    key={snap.id}
                    className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-black/10 bg-white p-4"
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="rounded-md bg-[#FFF2EC] px-2 py-0.5 text-[11px] font-semibold uppercase text-[#8A1F31]">
                          {snap.entityType}
                        </span>
                        <p className="font-bold text-sm text-[#1F1A1C] truncate">
                          {snap.entityLabel}
                        </p>
                      </div>
                      <p className="mt-1 text-xs text-[#1F1A1C]/65">
                        Changed by <strong>{snap.changedByEmail}</strong> ·{' '}
                        {new Date(snap.createdAt).toLocaleString()}
                      </p>
                      {snap.reason && (
                        <p className="mt-1 text-xs font-medium text-[#8A1F31]">
                          Reason: {snap.reason}
                        </p>
                      )}
                    </div>
                    <button
                      type="button"
                      onClick={() => void props.onRestoreVersion(snap)}
                      className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl bg-[#1B1B1F] px-4 py-2 text-xs font-bold text-white hover:bg-[#8A1F31] transition cursor-pointer"
                    >
                      <RotateCcw className="h-3.5 w-3.5" />
                      Restore this version
                    </button>
                  </div>
                ))}
            </div>
          )}
        </div>
      )}

      {/* ========================================= */}
      {/* TAB 3: TRASH (30 DAYS, OWNER-ONLY EMPTY) */}
      {/* ========================================= */}
      {subTab === 'trash' && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-white p-4 border border-black/10">
            <div>
              <h3 className="font-display text-base font-semibold text-[#1F1A1C]">
                Trash Bin (30-Day Safety Hold)
              </h3>
              <p className="text-xs text-[#1F1A1C]/65">
                Deleted items wait here for 30 days so you can restore them anytime. Only the Owner (Teacher Hein) can permanently empty Trash.
              </p>
            </div>
            {props.isOwner && props.trash.length > 0 && (
              <button
                type="button"
                onClick={() => void props.onEmptyTrash(props.trash)}
                className="inline-flex min-h-[42px] items-center gap-1.5 rounded-xl bg-red-700 px-4 py-2 text-xs font-bold text-white hover:bg-red-800 cursor-pointer"
              >
                <Trash2 className="h-4 w-4" />
                Empty Trash permanently ({props.trash.length})
              </button>
            )}
          </div>

          {props.trash.length === 0 ? (
            <EmptyState
              icon={<Trash2 className="h-6 w-6" />}
              title="Trash is empty"
              description="Any student, class, lesson, quiz, invoice, or notice you delete will appear here for 30 days."
            />
          ) : (
            <div className="space-y-2.5">
              {props.trash.map((item) => {
                const daysLeft = Math.max(
                  1,
                  Math.ceil(
                    (new Date(item.expiresAt).getTime() - Date.now()) / (1000 * 60 * 60 * 24)
                  )
                );
                return (
                  <div
                    key={item.id}
                    className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-black/10 bg-white p-4"
                  >
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="rounded-md bg-black/5 px-2 py-0.5 text-[11px] font-bold uppercase text-[#1F1A1C]/75">
                          {item.collectionName}
                        </span>
                        <p className="text-sm font-bold text-[#1F1A1C]">{item.label}</p>
                        <span className="rounded-md bg-amber-50 px-2 py-0.5 text-[11px] font-bold text-amber-800">
                          {daysLeft}d left
                        </span>
                      </div>
                      <p className="mt-1 text-xs text-[#1F1A1C]/60">
                        Deleted by {item.deletedByEmail} ·{' '}
                        {new Date(item.deletedAt).toLocaleDateString()}
                        {item.reason ? ` · ${item.reason}` : ''}
                      </p>
                    </div>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => void props.onRestoreFromTrash(item)}
                        className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl bg-emerald-700 px-4 py-2 text-xs font-bold text-white hover:bg-emerald-800 cursor-pointer"
                      >
                        <RotateCcw className="h-3.5 w-3.5" />
                        Restore
                      </button>
                      {props.isOwner && (
                        <button
                          type="button"
                          onClick={() => void props.onEmptyTrash([item])}
                          className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-red-200 px-3 py-2 text-xs font-bold text-red-700 hover:bg-red-50 cursor-pointer"
                        >
                          Delete forever
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* ========================================= */}
      {/* TAB 4: COMMENT BANK & RUBRIC LIBRARY */}
      {/* ========================================= */}
      {subTab === 'feedback' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
          {/* Comment Bank */}
          <div className="rounded-2xl bg-white p-5 border border-black/10 space-y-4">
            <div>
              <h3 className="font-display text-base font-semibold text-[#1F1A1C]">
                Feedback Comment Bank
                <TooltipHint text="Save comments you write often. While marking homework, click any comment or type '#' followed by its shortcut (e.g. #tense)." />
              </h3>
              <p className="text-xs text-[#1F1A1C]/65">
                Insert saved comments with 1 click or by typing <code>#shortcut</code> while marking.
              </p>
            </div>

            <div className="rounded-xl bg-[#FFF2EC]/60 p-3.5 space-y-2.5">
              <div className="grid grid-cols-3 gap-2">
                <select
                  value={cbSkill}
                  onChange={(e) => setCbSkill(e.target.value as CommentBankSkill)}
                  className="rounded-xl border border-black/15 bg-white px-2.5 py-2 text-xs"
                >
                  {COMMENT_SKILLS.map((sk) => (
                    <option key={sk} value={sk}>
                      {sk}
                    </option>
                  ))}
                </select>
                <select
                  value={cbLevel}
                  onChange={(e) => setCbLevel(e.target.value)}
                  className="rounded-xl border border-black/15 bg-white px-2.5 py-2 text-xs"
                >
                  <option value="ALL">All levels</option>
                  {props.levels.map((l) => (
                    <option key={l.id} value={l.id}>
                      {l.id}
                    </option>
                  ))}
                </select>
                <input
                  type="text"
                  value={cbShortcut}
                  onChange={(e) => setCbShortcut(e.target.value)}
                  placeholder="#shortcut (e.g. tense)"
                  className="rounded-xl border border-black/15 bg-white px-2.5 py-2 text-xs font-mono"
                />
              </div>
              <textarea
                rows={2}
                value={cbText}
                onChange={(e) => setCbText(e.target.value)}
                placeholder="Write reusable feedback comment..."
                className="w-full rounded-xl border border-black/15 bg-white p-2.5 text-xs"
              />
              <div className="flex justify-end gap-2">
                {cbId && (
                  <button
                    type="button"
                    onClick={() => {
                      setCbId(undefined);
                      setCbShortcut('');
                      setCbText('');
                    }}
                    className="rounded-xl px-3 py-1.5 text-xs font-bold text-[#1F1A1C]/70 cursor-pointer"
                  >
                    Cancel edit
                  </button>
                )}
                <button
                  type="button"
                  disabled={!cbText.trim()}
                  onClick={async () => {
                    await props.onSaveComment({
                      id: cbId,
                      skill: cbSkill,
                      levelId: cbLevel,
                      shortcut: cbShortcut || cbSkill.toLowerCase(),
                      text: cbText.trim(),
                      authorUid: props.actor.uid,
                    });
                    setCbId(undefined);
                    setCbShortcut('');
                    setCbText('');
                  }}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-[#8A1F31] px-4 py-2 text-xs font-bold text-white disabled:opacity-40 cursor-pointer"
                >
                  <Plus className="h-3.5 w-3.5" />
                  {cbId ? 'Update comment' : 'Add to bank'}
                </button>
              </div>
            </div>

            <div className="space-y-2 max-h-80 overflow-y-auto">
              {props.commentBank.map((cb) => (
                <div
                  key={cb.id}
                  className="flex items-start justify-between gap-2 rounded-xl border border-black/10 p-3"
                >
                  <div>
                    <div className="flex items-center gap-1.5">
                      <span className="rounded bg-[#FFD23F] px-1.5 py-0.5 font-mono text-[11px] font-semibold text-[#1F1A1C]">
                        #{cb.shortcut}
                      </span>
                      <span className="text-[11px] font-bold text-[#8A1F31]">
                        {cb.skill} · {cb.levelId}
                      </span>
                    </div>
                    <p className="mt-1 text-xs text-[#1F1A1C]/80">{cb.text}</p>
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      onClick={() => {
                        setCbId(cb.id);
                        setCbSkill(cb.skill);
                        setCbLevel(cb.levelId);
                        setCbShortcut(cb.shortcut);
                        setCbText(cb.text);
                      }}
                      className="rounded-lg p-1.5 hover:bg-[#FFF2EC] text-[#1F1A1C]/70 cursor-pointer"
                    >
                      <Pencil className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => void props.onDeleteComment(cb.id)}
                      className="rounded-lg p-1.5 hover:bg-red-50 text-red-600 cursor-pointer"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* Rubric Library */}
          <div className="rounded-2xl bg-white p-5 border border-black/10 space-y-4">
            <div>
              <h3 className="font-display text-base font-semibold text-[#1F1A1C]">
                Reusable Rubric Library ({props.rubricLibrary.length})
              </h3>
              <p className="text-xs text-[#1F1A1C]/65">
                Create, duplicate, and edit scoring rubrics you can attach to assignments & speaking/writing questions.
              </p>
            </div>

            <div className="rounded-xl bg-[#FFF2EC]/60 p-3.5 space-y-2.5">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                <input
                  type="text"
                  value={rbTitle}
                  onChange={(e) => setRbTitle(e.target.value)}
                  placeholder="Rubric title"
                  className="sm:col-span-2 rounded-xl border border-black/15 bg-white px-3 py-2 text-xs font-bold"
                />
                <select
                  value={rbSkill}
                  onChange={(e) => setRbSkill(e.target.value as 'Writing' | 'Speaking' | 'General')}
                  className="rounded-xl border border-black/15 bg-white px-2.5 py-2 text-xs"
                >
                  <option value="Writing">Writing</option>
                  <option value="Speaking">Speaking</option>
                  <option value="General">General</option>
                </select>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <select
                  value={rbLevel}
                  onChange={(e) => setRbLevel(e.target.value)}
                  className="rounded-xl border border-black/15 bg-white px-2.5 py-2 text-xs"
                >
                  <option value="ALL">All levels</option>
                  {props.levels.map((l) => (
                    <option key={l.id} value={l.id}>
                      {l.id}
                    </option>
                  ))}
                </select>
                <input
                  type="text"
                  value={rbDesc}
                  onChange={(e) => setRbDesc(e.target.value)}
                  placeholder="Short description"
                  className="rounded-xl border border-black/15 bg-white px-2.5 py-2 text-xs"
                />
              </div>

              <div className="space-y-1.5">
                {rbCriteria.map((c, idx) => (
                  <div key={c.key} className="flex items-center gap-2">
                    <input
                      type="text"
                      value={c.label}
                      onChange={(e) => {
                        const next = [...rbCriteria];
                        next[idx] = { ...c, label: e.target.value };
                        setRbCriteria(next);
                      }}
                      placeholder="Criterion name"
                      className="flex-1 rounded-lg border border-black/15 bg-white px-2.5 py-1.5 text-xs"
                    />
                    <input
                      type="number"
                      min={1}
                      max={25}
                      value={c.maxPoints}
                      onChange={(e) => {
                        const next = [...rbCriteria];
                        next[idx] = { ...c, maxPoints: Number(e.target.value) || 5 };
                        setRbCriteria(next);
                      }}
                      className="w-16 rounded-lg border border-black/15 bg-white px-2 py-1.5 text-xs text-center font-bold"
                    />
                    <button
                      type="button"
                      onClick={() => setRbCriteria((prev) => prev.filter((_, i) => i !== idx))}
                      className="text-red-600 p-1 cursor-pointer"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  </div>
                ))}
                <button
                  type="button"
                  onClick={() =>
                    setRbCriteria((prev) => [
                      ...prev,
                      { key: `c_${Date.now()}`, label: 'New criterion', maxPoints: 5, description: '' },
                    ])
                  }
                  className="text-[11px] font-bold text-[#8A1F31] hover:underline cursor-pointer"
                >
                  + Add criterion
                </button>
              </div>

              <div className="flex justify-end gap-2">
                {rbId && (
                  <button
                    type="button"
                    onClick={() => {
                      setRbId(undefined);
                      setRbTitle('');
                      setRbDesc('');
                    }}
                    className="rounded-xl px-3 py-1.5 text-xs font-bold text-[#1F1A1C]/70 cursor-pointer"
                  >
                    Cancel edit
                  </button>
                )}
                <button
                  type="button"
                  disabled={!rbTitle.trim() || rbCriteria.length === 0}
                  onClick={async () => {
                    await props.onSaveRubric({
                      id: rbId,
                      title: rbTitle.trim(),
                      skill: rbSkill,
                      levelId: rbLevel,
                      description: rbDesc.trim(),
                      criteria: rbCriteria,
                      maxScore: rbCriteria.reduce((s, c) => s + (Number(c.maxPoints) || 5), 0),
                      published: true,
                      createdBy: props.actor.uid,
                    });
                    setRbId(undefined);
                    setRbTitle('');
                    setRbDesc('');
                  }}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-[#8A1F31] px-4 py-2 text-xs font-bold text-white disabled:opacity-40 cursor-pointer"
                >
                  <Sparkles className="h-3.5 w-3.5" />
                  {rbId ? 'Update rubric' : 'Save rubric'}
                </button>
              </div>
            </div>

            <div className="space-y-2 max-h-80 overflow-y-auto">
              {props.rubricLibrary.map((rr) => (
                <div
                  key={rr.id}
                  className="rounded-xl border border-black/10 p-3 flex items-start justify-between gap-2"
                >
                  <div>
                    <p className="text-xs font-semibold text-[#1F1A1C]">
                      {rr.title}{' '}
                      <span className="font-normal text-[#8A1F31]">
                        ({rr.skill} · {rr.levelId} · {rr.maxScore} pts)
                      </span>
                    </p>
                    <p className="mt-1 text-[11px] text-[#1F1A1C]/65">
                      {rr.criteria.map((c) => `${c.label} (${c.maxPoints})`).join(' · ')}
                    </p>
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      title="Edit rubric"
                      onClick={() => {
                        setRbId(rr.id);
                        setRbTitle(rr.title);
                        setRbSkill(rr.skill);
                        setRbLevel(rr.levelId);
                        setRbDesc(rr.description || '');
                        setRbCriteria(rr.criteria);
                      }}
                      className="rounded-lg p-1.5 hover:bg-[#FFF2EC] text-[#1F1A1C]/70 cursor-pointer"
                    >
                      <Pencil className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      title="Duplicate rubric"
                      onClick={() =>
                        void props.onSaveRubric({
                          title: `${rr.title} (Copy)`,
                          skill: rr.skill,
                          levelId: rr.levelId,
                          description: rr.description,
                          criteria: rr.criteria,
                          maxScore: rr.maxScore,
                          published: true,
                          createdBy: props.actor.uid,
                        })
                      }
                      className="rounded-lg p-1.5 hover:bg-[#FFF2EC] text-[#1F1A1C]/70 cursor-pointer"
                    >
                      <Copy className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      title="Delete rubric"
                      onClick={() => void props.onDeleteRubric(rr.id)}
                      className="rounded-lg p-1.5 hover:bg-red-50 text-red-600 cursor-pointer"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* ========================================= */}
      {/* TAB 5: CUSTOM FIELDS & JSON BACKUP RESTORE */}
      {/* ========================================= */}
      {subTab === 'custom' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
          {/* Custom Fields Builder */}
          <div className="rounded-2xl bg-white p-5 border border-black/10 space-y-4">
            <div>
              <h3 className="font-display text-base font-semibold text-[#1F1A1C]">
                Custom Fields (Students, Classes & Leads)
              </h3>
              <p className="text-xs text-[#1F1A1C]/65">
                Add your own extra fields without code (text, number, date, dropdown, or checkbox).
              </p>
            </div>

            <div className="rounded-xl bg-[#FFF2EC]/60 p-3.5 space-y-2.5">
              <div className="grid grid-cols-2 gap-2">
                <select
                  value={cfTarget}
                  onChange={(e) => setCfTarget(e.target.value as CustomFieldTarget)}
                  className="rounded-xl border border-black/15 bg-white px-3 py-2 text-xs font-bold"
                >
                  <option value="student">For Students</option>
                  <option value="class">For Classes</option>
                  <option value="lead">For Leads</option>
                </select>
                <select
                  value={cfType}
                  onChange={(e) => setCfType(e.target.value as CustomFieldType)}
                  className="rounded-xl border border-black/15 bg-white px-3 py-2 text-xs font-bold"
                >
                  <option value="text">Text</option>
                  <option value="number">Number</option>
                  <option value="date">Date</option>
                  <option value="dropdown">Dropdown</option>
                  <option value="checkbox">Checkbox</option>
                </select>
              </div>
              <input
                type="text"
                value={cfLabel}
                onChange={(e) => setCfLabel(e.target.value)}
                placeholder="Field name (e.g. Parent Phone, Zoom Passcode, IELTS Target)"
                className="w-full rounded-xl border border-black/15 bg-white px-3 py-2 text-xs"
              />
              {cfType === 'dropdown' && (
                <input
                  type="text"
                  value={cfOptions}
                  onChange={(e) => setCfOptions(e.target.value)}
                  placeholder="Dropdown options separated by commas (e.g. Morning, Evening, Weekend)"
                  className="w-full rounded-xl border border-black/15 bg-white px-3 py-2 text-xs"
                />
              )}
              <button
                type="button"
                disabled={!cfLabel.trim()}
                onClick={async () => {
                  const nextDef: CustomFieldDefinition = {
                    id: `cf_${Date.now().toString(36)}`,
                    target: cfTarget,
                    label: cfLabel.trim(),
                    type: cfType,
                    ...(cfType === 'dropdown'
                      ? {
                          options: cfOptions
                            .split(',')
                            .map((s) => s.trim())
                            .filter(Boolean),
                        }
                      : {}),
                  };
                  await props.onSaveCustomFields([...customFieldDefs, nextDef]);
                  setCfLabel('');
                  setCfOptions('');
                }}
                className="inline-flex items-center gap-1.5 rounded-xl bg-[#8A1F31] px-4 py-2 text-xs font-bold text-white disabled:opacity-40 cursor-pointer"
              >
                <Plus className="h-3.5 w-3.5" />
                Add custom field
              </button>
            </div>

            <div className="space-y-2">
              {customFieldDefs.map((def) => (
                <div
                  key={def.id}
                  className="flex items-center justify-between rounded-xl border border-black/10 px-3.5 py-2.5 text-xs"
                >
                  <div>
                    <span className="rounded bg-[#FFF2EC] px-2 py-0.5 font-bold uppercase text-[#8A1F31] mr-2">
                      {def.target}
                    </span>
                    <strong>{def.label}</strong>
                    <span className="ml-2 text-[#1F1A1C]/55">({def.type})</span>
                  </div>
                  <button
                    type="button"
                    onClick={() =>
                      void props.onSaveCustomFields(
                        customFieldDefs.filter((d) => d.id !== def.id)
                      )
                    }
                    className="rounded-lg p-1.5 text-red-600 hover:bg-red-50 cursor-pointer"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              ))}
            </div>
          </div>

          {/* Owner-Only Full JSON Backup & Restore */}
          <div className="rounded-2xl bg-white p-5 border border-black/10 space-y-4">
            <div>
              <h3 className="font-display text-base font-semibold text-[#1F1A1C]">
                Full School JSON Backup & Restore (Owner Only)
              </h3>
              <p className="text-xs text-[#1F1A1C]/65">
                Download a complete copy of Heinfinity English anytime, or restore from a saved JSON backup file.
              </p>
            </div>

            <button
              type="button"
              onClick={props.onExportFullJson}
              className="inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl bg-[#1B1B1F] px-4 py-2.5 text-xs font-bold text-white hover:bg-black cursor-pointer"
            >
              <Download className="h-4 w-4 text-[#FFD23F]" />
              Download Full JSON Backup
            </button>

            {props.isOwner ? (
              <div className="rounded-2xl border border-dashed border-[#8A1F31]/30 bg-[#FFF2EC]/50 p-4 space-y-2.5">
                <p className="text-xs font-bold text-[#1F1A1C]">
                  Restore from a JSON Backup File
                </p>
                <p className="text-[11px] text-[#1F1A1C]/65">
                  Safely writes records back by ID without deleting existing collections. Logged to the Audit Log.
                </p>
                <input
                  type="file"
                  accept="application/json,.json"
                  onChange={async (e) => {
                    const file = e.target.files?.[0];
                    if (!file) return;
                    try {
                      const text = await file.text();
                      const parsed = JSON.parse(text) as Record<string, unknown>;
                      const count = await props.onRestoreFullJson(parsed);
                      setRestoreMsg(`Restored ${count} record(s) from ${file.name} ✓`);
                    } catch {
                      setRestoreMsg('Could not read JSON file. Please pick a valid Heinfinity backup.');
                    }
                    e.target.value = '';
                  }}
                  className="block w-full text-xs file:mr-3 file:rounded-xl file:border-0 file:bg-[#8A1F31] file:px-3.5 file:py-2 file:text-xs file:font-bold file:text-white hover:file:bg-[#701827]"
                />
                {restoreMsg && (
                  <p className="text-xs font-bold text-emerald-700">{restoreMsg}</p>
                )}
              </div>
            ) : (
              <p className="rounded-xl bg-amber-50 p-3 text-xs font-semibold text-amber-800">
                Only the school Owner (Teacher Hein) can restore a full JSON backup.
              </p>
            )}
          </div>
        </div>
      )}

      {/* Full Record Edit Modal */}
      {editingRow && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-4">
          <div className="flex max-h-[88vh] w-full max-w-2xl flex-col overflow-hidden rounded-3xl bg-white shadow-2xl">
            <div className="flex items-center justify-between border-b border-black/10 px-5 py-4">
              <div>
                <h3 className="font-display text-base font-semibold text-[#1F1A1C]">
                  Full Edit · {editingRow.col1Value}
                </h3>
                <p className="text-xs text-[#1F1A1C]/60">
                  Collection: {editingRow.collectionName} · ID: {editingRow.id}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setEditingRow(null)}
                className="rounded-xl p-2 hover:bg-black/5 cursor-pointer"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <div className="flex-1 overflow-y-auto p-5 grid grid-cols-1 sm:grid-cols-2 gap-3">
              {Object.entries(editDraft)
                .filter(
                  ([key, val]) =>
                    !['id', 'uid', 'createdAt', 'updatedAt'].includes(key) &&
                    (typeof val === 'string' || typeof val === 'number' || typeof val === 'boolean')
                )
                .map(([key, val]) => (
                  <div key={key} className={String(val).length > 70 ? 'sm:col-span-2' : ''}>
                    <label className="text-[11px] font-bold uppercase tracking-wide text-[#1F1A1C]/65">
                      {key}
                    </label>
                    {typeof val === 'boolean' ? (
                      <div className="mt-1 flex items-center gap-2">
                        <input
                          type="checkbox"
                          checked={Boolean(editDraft[key])}
                          onChange={(e) =>
                            setEditDraft((prev) => ({ ...prev, [key]: e.target.checked }))
                          }
                          className="h-4 w-4 accent-[#8A1F31]"
                        />
                        <span className="text-xs font-medium">{val ? 'Yes' : 'No'}</span>
                      </div>
                    ) : String(val).length > 70 ? (
                      <textarea
                        rows={3}
                        value={String(editDraft[key] ?? '')}
                        onChange={(e) =>
                          setEditDraft((prev) => ({ ...prev, [key]: e.target.value }))
                        }
                        className="mt-1 w-full rounded-xl border border-black/15 p-2.5 text-xs"
                      />
                    ) : (
                      <input
                        type={typeof val === 'number' ? 'number' : 'text'}
                        value={String(editDraft[key] ?? '')}
                        onChange={(e) =>
                          setEditDraft((prev) => ({
                            ...prev,
                            [key]: typeof val === 'number' ? Number(e.target.value) : e.target.value,
                          }))
                        }
                        className="mt-1 w-full rounded-xl border border-black/15 px-3 py-2 text-xs"
                      />
                    )}
                  </div>
                ))}
            </div>
            <div className="flex justify-end gap-2 border-t border-black/10 px-5 py-4">
              <button
                type="button"
                onClick={() => setEditingRow(null)}
                className="min-h-[40px] rounded-xl border border-black/15 px-4 py-2 text-xs font-bold cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => {
                  const target = editingRow;
                  const draft = editDraft;
                  setEditingRow(null);
                  void executeRowUpdate(target, draft);
                }}
                className="min-h-[40px] rounded-xl bg-[#8A1F31] px-5 py-2 text-xs font-bold text-white hover:bg-[#701827] cursor-pointer"
              >
                Save changes
              </button>
            </div>
          </div>
        </div>
      )}

      {/* CSV Import Modal */}
      {csvImportOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-4">
          <div className="w-full max-w-lg rounded-3xl bg-white p-6 shadow-2xl space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="font-display text-base font-semibold text-[#1F1A1C]">
                Import CSV / Google Sheet Paste
              </h3>
              <button
                type="button"
                onClick={() => setCsvImportOpen(false)}
                className="rounded-xl p-1.5 hover:bg-black/5 cursor-pointer"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="flex gap-2">
              {(['students', 'leads'] as const).map((t) => (
                <button
                  key={t}
                  type="button"
                  onClick={() => setCsvTarget(t)}
                  className={`flex-1 rounded-xl border py-2 text-xs font-bold capitalize cursor-pointer ${
                    csvTarget === t
                      ? 'border-[#8A1F31] bg-[#8A1F31] text-white'
                      : 'border-black/15 bg-white text-[#1F1A1C]'
                  }`}
                >
                  Import {t}
                </button>
              ))}
            </div>

            <div>
              <label className="text-xs font-bold text-[#1F1A1C]">
                Paste lines: Name, Email, Phone, City
              </label>
              <textarea
                rows={5}
                value={csvText}
                onChange={(e) => setCsvText(e.target.value)}
                placeholder={'Su Su, susu@gmail.com, 09-791-889900, Yangon\nKo Phyo, kophyo@gmail.com, 09-421-112233, Mandalay'}
                className="mt-1.5 w-full rounded-xl border border-black/15 p-3 font-mono text-xs"
              />
            </div>

            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setCsvImportOpen(false)}
                className="rounded-xl border border-black/15 px-4 py-2 text-xs font-bold cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={!csvText.trim()}
                onClick={() => void handleCsvImportSubmit()}
                className="rounded-xl bg-[#8A1F31] px-5 py-2 text-xs font-bold text-white disabled:opacity-40 cursor-pointer"
              >
                Import rows
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Money & Grade Edit Reason Modal */}
      <ReasonConfirmModal
        open={Boolean(pendingReasonAction)}
        title={pendingReasonAction?.title || ''}
        description={pendingReasonAction?.description || ''}
        onCancel={() => setPendingReasonAction(null)}
        onConfirm={(reason) => {
          const fn = pendingReasonAction?.onConfirm;
          if (fn) void fn(reason);
        }}
      />
    </div>
  );
}
