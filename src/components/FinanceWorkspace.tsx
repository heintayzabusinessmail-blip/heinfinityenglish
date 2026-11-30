import React, { useEffect, useMemo, useState } from 'react';
import {
  CheckCircle2,
  XCircle,
  Receipt,
  Plus,
  Download,
  RefreshCw,
  AlertTriangle,
  ExternalLink,
  Copy,
  Send,
  Wallet,
  CreditCard,
  TrendingUp,
  BadgePercent,
  Trash2,
  Printer,
  ShieldAlert,
  CalendarClock,
  RotateCcw,
  HeartHandshake,
  Lock,
  Upload,
  FileText,
  X,
  Image as ImageIcon,
} from 'lucide-react';
import {
  ClassCohort,
  ClassSession,
  Coupon,
  Course,
  DiscountCategory,
  Enrollment,
  ExpenseCategory,
  ExpenseRecord,
  FinanceSettings,
  Invoice,
  InvoiceStatus,
  Level,
  PaymentMethod,
  PaymentProof,
  PayrollRecord,
  PricePlan,
  PricePlanType,
  RefundRecord,
  StoreCredit,
  UserProfile,
} from '../types/hq';
import {
  buildPaymentReminderText,
  buildTelegramShareUrl,
  computeCouponDiscount,
  exportRowsToCsv,
  generateNextInvoiceNumber,
  getEffectiveInvoiceStatus,
  getInvoiceDaysOverdue,
  getInvoiceReminderType,
  STAFF_PAYMENT_METHOD_OPTIONS,
  uploadPaymentProofFiles,
} from '../utils/finance';
import { formatMmk, formatMyanmarDate, getMyanmarTodayIso } from '../utils/myanmar';
import { StatusChip } from './StatusChip';
import { PrintableReceipt } from './PrintableReceipt';
import { PrintablePayslip } from './PrintablePayslip';

export type FinanceSubTab = 'queue' | 'invoices' | 'reports' | 'payroll' | 'settings';

interface FinanceWorkspaceProps {
  requestedSubTab?: FinanceSubTab;
  onSubTabChange?: (tab: FinanceSubTab) => void;
  isOwner: boolean;
  users: UserProfile[];
  levels: Level[];
  courses: Course[];
  classes: ClassCohort[];
  enrollments: Enrollment[];
  sessions: ClassSession[];
  financeSettings: FinanceSettings;
  pricePlans: PricePlan[];
  coupons: Coupon[];
  invoices: Invoice[];
  payments: PaymentProof[];
  refunds: RefundRecord[];
  credits: StoreCredit[];
  expenses: ExpenseRecord[];
  payroll: PayrollRecord[];
  onVerifyPayment: (payment: PaymentProof, invoice: Invoice) => Promise<void>;
  onRejectPayment: (payment: PaymentProof, invoice: Invoice, reason: string) => Promise<void>;
  onCreateInvoice: (params: {
    invoice: Omit<Invoice, 'id' | 'createdAt' | 'updatedAt'>;
    couponToIncrement?: Coupon;
    creditToConsume?: { credit: StoreCredit; amountUsedMmk: number };
    initialPayment?: {
      amountMmk: number;
      method: PaymentMethod;
      paymentDate: string;
      transactionId?: string;
      proofUrls: string[];
      proofUrl?: string;
      notes?: string;
    };
  }) => Promise<void>;
  onUpdateInvoiceStatus: (invoice: Invoice, status: InvoiceStatus, note?: string) => Promise<void>;
  onSyncOverdue: () => Promise<number>;
  onGenerateMonthlyInvoices: (month: string) => Promise<number>;
  onRecordRefund: (params: {
    invoice: Invoice;
    amountMmk: number;
    method: string;
    reason: string;
    issuedAsCredit: boolean;
  }) => Promise<void>;
  onSaveExpense: (expense: Omit<ExpenseRecord, 'id' | 'createdAt'>) => Promise<void>;
  onDeleteExpense: (expense: ExpenseRecord) => Promise<void>;
  onSavePayroll: (record: Omit<PayrollRecord, 'createdAt' | 'updatedAt'>) => Promise<void>;
  onMarkPayrollPaid: (record: PayrollRecord, paymentMethod: string) => Promise<void>;
  onSavePricePlan: (plan: Omit<PricePlan, 'id' | 'updatedAt'> & { id?: string }) => Promise<void>;
  onDeletePricePlan: (planId: string) => Promise<void>;
  onSaveCoupon: (
    coupon: Omit<Coupon, 'id' | 'createdAt' | 'usedCount'> & {
      id?: string;
      createdAt?: string;
      usedCount?: number;
    }
  ) => Promise<void>;
  onDeleteCoupon: (couponId: string) => Promise<void>;
  onSaveFinanceSettings: (settings: FinanceSettings) => Promise<void>;
  onRecordStaffPayment?: (params: {
    invoice: Invoice;
    amountMmk: number;
    method: PaymentMethod;
    paymentDate: string;
    transactionId?: string;
    proofUrls: string[];
    notes?: string;
  }) => Promise<void>;
  onUndoPayment?: (params: {
    payment: PaymentProof;
    invoice: Invoice;
    reason: string;
  }) => Promise<void>;
}

const EXPENSE_CATEGORIES: ExpenseCategory[] = [
  'Software',
  'Ads',
  'Equipment',
  'Teacher pay',
  'Other',
];

const PLAN_TYPES: PricePlanType[] = [
  'Per Course',
  'Monthly',
  'Hour Package',
  '1-on-1 Hourly',
  'Installments',
  'Free / Scholarship',
];

const DISCOUNT_CATEGORIES: DiscountCategory[] = [
  'Early-bird',
  'Referral',
  'Sibling',
  'Scholarship',
  'Promo',
];

export const FinanceWorkspace: React.FC<FinanceWorkspaceProps> = ({
  requestedSubTab,
  onSubTabChange,
  isOwner,
  users,
  levels,
  courses,
  classes,
  enrollments,
  sessions,
  financeSettings,
  pricePlans,
  coupons,
  invoices,
  payments,
  refunds,
  credits,
  expenses,
  payroll,
  onVerifyPayment,
  onRejectPayment,
  onCreateInvoice,
  onUpdateInvoiceStatus,
  onSyncOverdue,
  onGenerateMonthlyInvoices,
  onRecordRefund,
  onSaveExpense,
  onDeleteExpense,
  onSavePayroll,
  onMarkPayrollPaid,
  onSavePricePlan,
  onDeletePricePlan,
  onSaveCoupon,
  onDeleteCoupon,
  onSaveFinanceSettings,
  onRecordStaffPayment,
  onUndoPayment,
}) => {
  const todayIso = getMyanmarTodayIso();
  const [subTab, setSubTab] = useState<FinanceSubTab>(requestedSubTab || 'queue');

  useEffect(() => {
    if (requestedSubTab) {
      setSubTab(requestedSubTab);
    }
  }, [requestedSubTab]);

  const handleSelectSubTab = (tab: FinanceSubTab) => {
    setSubTab(tab);
    onSubTabChange?.(tab);
  };
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  // Modals
  const [receiptInvoice, setReceiptInvoice] = useState<Invoice | null>(null);
  const [payslipRecord, setPayslipRecord] = useState<PayrollRecord | null>(null);
  const [rejectDrafts, setRejectDrafts] = useState<Record<string, string>>({});
  const [refundTarget, setRefundTarget] = useState<Invoice | null>(null);
  const [refundAmount, setRefundAmount] = useState<number>(0);
  const [refundMethod, setRefundMethod] = useState<string>('KBZPay');
  const [refundReason, setRefundReason] = useState<string>('');
  const [refundAsCredit, setRefundAsCredit] = useState<boolean>(true);

  // Create Invoice "Payment status" state (Unpaid / Paid in full / Partly paid)
  const [newInvPayOption, setNewInvPayOption] = useState<'unpaid' | 'paid_full' | 'partly_paid'>('unpaid');
  const [newInvReceivedMmk, setNewInvReceivedMmk] = useState<number>(180000);
  const [newInvPayMethod, setNewInvPayMethod] = useState<PaymentMethod>('KBZPay');
  const [newInvPayDate, setNewInvPayDate] = useState<string>(todayIso);
  const [newInvTxId, setNewInvTxId] = useState<string>('');
  const [newInvPayNote, setNewInvPayNote] = useState<string>('');
  const [newInvFiles, setNewInvFiles] = useState<File[]>([]);
  const [newInvFileError, setNewInvFileError] = useState<string | null>(null);

  // Record Payment on Existing Invoice modal state
  const [recordPayTarget, setRecordPayTarget] = useState<Invoice | null>(null);
  const [recPayAmountMmk, setRecPayAmountMmk] = useState<number>(0);
  const [recPayMethod, setRecPayMethod] = useState<PaymentMethod>('KBZPay');
  const [recPayDate, setRecPayDate] = useState<string>(todayIso);
  const [recPayTxId, setRecPayTxId] = useState<string>('');
  const [recPayNote, setRecPayNote] = useState<string>('');
  const [recPayFiles, setRecPayFiles] = useState<File[]>([]);
  const [recPayFileError, setRecPayFileError] = useState<string | null>(null);

  // Undo Payment modal state (Owner only)
  const [undoPayTarget, setUndoPayTarget] = useState<{ payment: PaymentProof; invoice: Invoice } | null>(null);
  const [undoReason, setUndoReason] = useState<string>('');

  // Full-size screenshot preview lightbox
  const [lightboxUrl, setLightboxUrl] = useState<string | null>(null);

  // Invoice Filter + Create Invoice Form
  const [invFilterStatus, setInvFilterStatus] = useState<string>('ALL');
  const [invFilterLevel, setInvFilterLevel] = useState<string>('ALL');
  const [billingMonthGen, setBillingMonthGen] = useState<string>(todayIso.slice(0, 7));

  const students = useMemo(
    () => users.filter((u) => u.role === 'student'),
    [users]
  );
  const teachers = useMemo(
    () => users.filter((u) => u.role === 'teacher' || u.role === 'owner'),
    [users]
  );
  const includeOwnerInPayroll = Boolean(financeSettings.includeOwnerInPayroll);
  const ownerUids = useMemo(
    () => new Set(users.filter((u) => u.role === 'owner').map((u) => u.uid)),
    [users]
  );
  const payrollEligibleTeachers = useMemo(
    () => teachers.filter((t) => includeOwnerInPayroll || t.role !== 'owner'),
    [teachers, includeOwnerInPayroll]
  );
  const visiblePayroll = useMemo(
    () =>
      includeOwnerInPayroll
        ? payroll
        : payroll.filter((pr) => !ownerUids.has(pr.teacherId)),
    [payroll, includeOwnerInPayroll, ownerUids]
  );

  const [newInvStudentId, setNewInvStudentId] = useState<string>('');
  const [newInvClassId, setNewInvClassId] = useState<string>('');
  const [newInvPlanId, setNewInvPlanId] = useState<string>('');
  const [newInvDesc, setNewInvDesc] = useState<string>('');
  const [newInvAmount, setNewInvAmount] = useState<number>(180000);
  const [newInvCouponCode, setNewInvCouponCode] = useState<string>('');
  const [newInvManualDiscount, setNewInvManualDiscount] = useState<number>(0);
  const [newInvUseCredit, setNewInvUseCredit] = useState<boolean>(true);
  const [newInvDueDate, setNewInvDueDate] = useState<string>(() => {
    const d = new Date(`${todayIso}T00:00:00+06:30`);
    d.setDate(d.getDate() + 7);
    return new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Asia/Yangon',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(d);
  });
  const [newInvNotes, setNewInvNotes] = useState<string>('');

  // Expense form
  const [expDate, setExpDate] = useState<string>(todayIso);
  const [expCategory, setExpCategory] = useState<ExpenseCategory>('Software');
  const [expAmount, setExpAmount] = useState<number>(50000);
  const [expNote, setExpNote] = useState<string>('');
  const [expReceiptUrl, setExpReceiptUrl] = useState<string>('');

  // Payroll form
  const [payrollMonth, setPayrollMonth] = useState<string>(todayIso.slice(0, 7));
  const [payTeacherId, setPayTeacherId] = useState<string>('');
  const [payBonus, setPayBonus] = useState<number>(0);
  const [payDeduction, setPayDeduction] = useState<number>(0);
  const [payNote, setPayNote] = useState<string>('');
  const [payMethod, setPayMethod] = useState<string>('KBZ Bank Transfer');

  // Price plan form (Owner)
  const [ppName, setPpName] = useState('');
  const [ppType, setPpType] = useState<PricePlanType>('Per Course');
  const [ppAmount, setPpAmount] = useState<number>(180000);
  const [ppHours, setPpHours] = useState<number>(0);
  const [ppParts, setPpParts] = useState<number>(1);
  const [ppLevel, setPpLevel] = useState<string>('B2');
  const [ppDesc, setPpDesc] = useState<string>('');

  // Coupon form (Owner)
  const [cpCode, setCpCode] = useState('');
  const [cpLabel, setCpLabel] = useState('');
  const [cpCategory, setCpCategory] = useState<DiscountCategory>('Early-bird');
  const [cpDiscountType, setCpDiscountType] = useState<'percent' | 'fixed_mmk'>('percent');
  const [cpValue, setCpValue] = useState<number>(10);
  const [cpExpiresAt, setCpExpiresAt] = useState<string>('2027-06-30');
  const [cpMaxUses, setCpMaxUses] = useState<number>(50);

  // Finance settings draft (Owner)
  const [settingsDraft, setSettingsDraft] = useState<FinanceSettings>(financeSettings);

  React.useEffect(() => {
    setSettingsDraft(financeSettings);
  }, [financeSettings]);

  const notify = (msg: string) => {
    setStatusMessage(msg);
    setTimeout(() => setStatusMessage(null), 5000);
  };

  // Pending proofs queue (oldest first)
  const pendingPayments = useMemo(
    () =>
      payments
        .filter((p) => p.status === 'Pending')
        .sort((a, b) => a.createdAt.localeCompare(b.createdAt)),
    [payments]
  );

  // Enriched invoices with effective overdue status
  const enrichedInvoices = useMemo(
    () =>
      invoices
        .map((inv) => ({
          ...inv,
          effectiveStatus: getEffectiveInvoiceStatus(inv, todayIso),
          daysOverdue: getInvoiceDaysOverdue(inv, todayIso),
          reminderType: getInvoiceReminderType(inv, todayIso),
        }))
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
    [invoices, todayIso]
  );

  const filteredInvoices = useMemo(
    () =>
      enrichedInvoices.filter((inv) => {
        if (invFilterStatus !== 'ALL' && inv.effectiveStatus !== invFilterStatus) return false;
        if (invFilterLevel !== 'ALL' && inv.levelId !== invFilterLevel) return false;
        return true;
      }),
    [enrichedInvoices, invFilterStatus, invFilterLevel]
  );

  // Finance analytics calculations (MMK)
  const analytics = useMemo(() => {
    const activeInvs = enrichedInvoices.filter(
      (i) => i.effectiveStatus !== 'Cancelled' && i.effectiveStatus !== 'Refunded'
    );
    const expectedMmk = activeInvs.reduce((s, i) => s + i.totalMmk, 0);
    const collectedMmk = activeInvs.reduce((s, i) => s + i.paidAmountMmk, 0);
    const outstandingMmk = activeInvs.reduce(
      (s, i) => s + Math.max(0, i.totalMmk - i.paidAmountMmk),
      0
    );
    const overdueCount = enrichedInvoices.filter((i) => i.effectiveStatus === 'Overdue').length;
    const totalExpensesMmk = expenses.reduce((s, e) => s + e.amountMmk, 0);
    const paidPayrollMmk = payroll
      .filter((p) => p.status === 'Paid')
      .reduce((s, p) => s + p.netPayMmk, 0);
    const simpleProfitMmk = collectedMmk - totalExpensesMmk - paidPayrollMmk;

    // Revenue by Month (from verified payments)
    const verifiedPays = payments.filter((p) => p.status === 'Verified');
    const byMonthMap = new Map<string, number>();
    const byMethodMap = new Map<string, { count: number; amountMmk: number }>();
    for (const p of verifiedPays) {
      const m = (p.paymentDate || p.createdAt).slice(0, 7);
      byMonthMap.set(m, (byMonthMap.get(m) || 0) + p.amountMmk);
      const cur = byMethodMap.get(p.method) || { count: 0, amountMmk: 0 };
      byMethodMap.set(p.method, { count: cur.count + 1, amountMmk: cur.amountMmk + p.amountMmk });
    }

    // Revenue by Level & Course (from invoices paidAmountMmk)
    const byLevelMap = new Map<string, { collected: number; expected: number }>();
    const byCourseMap = new Map<string, { collected: number; expected: number }>();
    for (const inv of activeInvs) {
      const lvl = inv.levelId || 'General';
      const curL = byLevelMap.get(lvl) || { collected: 0, expected: 0 };
      byLevelMap.set(lvl, {
        collected: curL.collected + inv.paidAmountMmk,
        expected: curL.expected + inv.totalMmk,
      });
      const crs = inv.courseTitle || inv.className || 'General Tuition';
      const curC = byCourseMap.get(crs) || { collected: 0, expected: 0 };
      byCourseMap.set(crs, {
        collected: curC.collected + inv.paidAmountMmk,
        expected: curC.expected + inv.totalMmk,
      });
    }

    return {
      expectedMmk,
      collectedMmk,
      outstandingMmk,
      overdueCount,
      totalExpensesMmk,
      paidPayrollMmk,
      simpleProfitMmk,
      byMonth: Array.from(byMonthMap.entries()).sort((a, b) => b[0].localeCompare(a[0])),
      byMethod: Array.from(byMethodMap.entries()).sort((a, b) => b[1].amountMmk - a[1].amountMmk),
      byLevel: Array.from(byLevelMap.entries()).sort((a, b) => b[1].collected - a[1].collected),
      byCourse: Array.from(byCourseMap.entries()).sort((a, b) => b[1].collected - a[1].collected),
    };
  }, [enrichedInvoices, expenses, payroll, payments]);

  // Active store credit for currently selected invoice student
  const selectedStudentCredits = useMemo(
    () =>
      credits.filter(
        (c) => c.studentId === newInvStudentId && c.status === 'Active' && c.remainingMmk > 0
      ),
    [credits, newInvStudentId]
  );

  const selectedCoupon = useMemo(
    () => coupons.find((c) => c.code === newInvCouponCode) || null,
    [coupons, newInvCouponCode]
  );

  const invoicePreviewMath = useMemo(() => {
    const subtotal = Math.max(0, Math.round(newInvAmount || 0));
    const couponRes = selectedCoupon ? computeCouponDiscount(subtotal, selectedCoupon, todayIso) : null;
    const discountMmk = Math.min(
      subtotal,
      Math.max(0, (couponRes?.valid ? couponRes.discountMmk : 0) + Math.round(newInvManualDiscount || 0))
    );
    const afterDiscount = Math.max(0, subtotal - discountMmk);
    const firstCredit = selectedStudentCredits[0];
    const creditAppliedMmk =
      newInvUseCredit && firstCredit ? Math.min(afterDiscount, firstCredit.remainingMmk) : 0;
    const totalMmk = Math.max(0, afterDiscount - creditAppliedMmk);
    return { subtotal, discountMmk, creditAppliedMmk, totalMmk, couponRes, firstCredit };
  }, [
    newInvAmount,
    selectedCoupon,
    todayIso,
    newInvManualDiscount,
    newInvUseCredit,
    selectedStudentCredits,
  ]);

  useEffect(() => {
    if (newInvPayOption === 'paid_full') {
      setNewInvReceivedMmk(invoicePreviewMath.totalMmk);
    } else if (newInvPayOption === 'partly_paid' && newInvReceivedMmk >= invoicePreviewMath.totalMmk) {
      setNewInvReceivedMmk(Math.max(1000, Math.round(invoicePreviewMath.totalMmk / 2)));
    }
  }, [newInvPayOption, invoicePreviewMath.totalMmk]);

  const validateAndAddProofFiles = (
    incoming: FileList | null,
    current: File[],
    setter: React.Dispatch<React.SetStateAction<File[]>>,
    setError: React.Dispatch<React.SetStateAction<string | null>>
  ) => {
    if (!incoming || incoming.length === 0) return;
    setError(null);
    const next = [...current];
    for (const file of Array.from(incoming)) {
      if (file.size > 5 * 1024 * 1024) {
        setError(`"${file.name}" exceeds the 5 MB limit.`);
        continue;
      }
      if (!file.type.startsWith('image/') && file.type !== 'application/pdf') {
        setError(`"${file.name}" must be an image or PDF.`);
        continue;
      }
      next.push(file);
    }
    setter(next);
  };

  const handleSelectPricePlan = (planId: string) => {
    setNewInvPlanId(planId);
    const plan = pricePlans.find((p) => p.id === planId);
    if (plan) {
      const partAmt =
        plan.planType === 'Installments' && (plan.installmentParts || 1) > 1
          ? Math.round(plan.amountMmk / (plan.installmentParts || 2))
          : plan.amountMmk;
      setNewInvAmount(partAmt);
      setNewInvDesc(
        plan.planType === 'Installments'
          ? `${plan.name} (Installment 1 of ${plan.installmentParts || 2})`
          : plan.name
      );
    }
  };

  const handleCreateInvoiceSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const stu = students.find((s) => s.uid === newInvStudentId);
    if (!stu) {
      notify('Please select a student first.');
      return;
    }
    const cohort = classes.find((c) => c.id === newInvClassId);
    const course = cohort ? courses.find((c) => c.id === cohort.courseId) : undefined;
    const plan = pricePlans.find((p) => p.id === newInvPlanId);
    const enr = enrollments.find(
      (en) => en.studentId === stu.uid && (!cohort || en.classId === cohort.id)
    );

    const invNumber = generateNextInvoiceNumber(invoices, financeSettings.invoicePrefix);
    const desc =
      newInvDesc.trim() ||
      (cohort ? `${cohort.name} — Tuition` : 'Heinfinity English Tuition');

    const isRecordingPayment = newInvPayOption === 'paid_full' || newInvPayOption === 'partly_paid';
    const paymentAmt =
      newInvPayOption === 'paid_full'
        ? invoicePreviewMath.totalMmk
        : Math.max(1, Math.min(invoicePreviewMath.totalMmk, Math.round(newInvReceivedMmk || 0)));

    setBusyId('create_inv');
    try {
      let uploadedProofUrls: string[] = [];
      if (isRecordingPayment && newInvFiles.length > 0) {
        uploadedProofUrls = await uploadPaymentProofFiles(
          newInvFiles,
          stu.uid,
          invNumber
        );
      }

      await onCreateInvoice({
        invoice: {
          invoiceNumber: invNumber,
          studentId: stu.uid,
          studentName: stu.displayName,
          studentEmail: stu.email,
          studentPhoneTelegram: stu.phoneTelegram || '',
          guardianUid: stu.guardianUid || '',
          enrollmentId: enr?.id || '',
          classId: cohort?.id || '',
          className: cohort?.name || '',
          courseTitle: course?.title || '',
          levelId: cohort?.levelId || plan?.levelId || '',
          billingMonth: newInvDueDate.slice(0, 7),
          pricePlan: plan?.name || 'Custom MMK Invoice',
          items: [
            {
              description: desc,
              qty: 1,
              unitPriceMmk: invoicePreviewMath.subtotal,
              amountMmk: invoicePreviewMath.subtotal,
            },
          ],
          subtotalMmk: invoicePreviewMath.subtotal,
          discountMmk: invoicePreviewMath.discountMmk,
          discountLabel: selectedCoupon
            ? selectedCoupon.label
            : invoicePreviewMath.discountMmk > 0
              ? 'Manual Discount'
              : '',
          couponCode: selectedCoupon && invoicePreviewMath.couponRes?.valid ? selectedCoupon.code : '',
          creditAppliedMmk: invoicePreviewMath.creditAppliedMmk,
          totalMmk: invoicePreviewMath.totalMmk,
          paidAmountMmk: 0,
          dueDate: newInvDueDate,
          status: invoicePreviewMath.totalMmk === 0 ? 'Paid' : 'Unpaid',
          notes: newInvNotes.trim(),
        },
        couponToIncrement:
          selectedCoupon && invoicePreviewMath.couponRes?.valid ? selectedCoupon : undefined,
        creditToConsume:
          invoicePreviewMath.creditAppliedMmk > 0 && invoicePreviewMath.firstCredit
            ? {
                credit: invoicePreviewMath.firstCredit,
                amountUsedMmk: invoicePreviewMath.creditAppliedMmk,
              }
            : undefined,
        initialPayment:
          isRecordingPayment && paymentAmt > 0
            ? {
                amountMmk: paymentAmt,
                method: newInvPayMethod,
                paymentDate: newInvPayDate || todayIso,
                transactionId: newInvTxId.trim() || undefined,
                proofUrls: uploadedProofUrls,
                proofUrl: uploadedProofUrls[0] || '',
                notes: newInvPayNote.trim() || undefined,
              }
            : undefined,
      });
      setNewInvDesc('');
      setNewInvNotes('');
      setNewInvCouponCode('');
      setNewInvManualDiscount(0);
      setNewInvPayOption('unpaid');
      setNewInvTxId('');
      setNewInvPayNote('');
      setNewInvFiles([]);
      setNewInvFileError(null);
      notify(
        isRecordingPayment
          ? `Invoice ${invNumber} created & payment of ${formatMmk(paymentAmt)} recorded for ${stu.displayName}.`
          : `Invoice ${invNumber} created for ${stu.displayName} (${formatMmk(invoicePreviewMath.totalMmk)}).`
      );
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Failed to create invoice.');
    } finally {
      setBusyId(null);
    }
  };

  // Auto-calculate teaching hours for selected teacher & month from sessions
  const teacherMonthStats = useMemo(() => {
    const map = new Map<string, { sessionsCount: number; totalHours: number }>();
    for (const s of sessions) {
      if (s.status === 'Cancelled') continue;
      if (!s.date.startsWith(payrollMonth)) continue;
      for (const tId of s.teacherIds) {
        const cur = map.get(tId) || { sessionsCount: 0, totalHours: 0 };
        map.set(tId, {
          sessionsCount: cur.sessionsCount + 1,
          totalHours: Number((cur.totalHours + (s.durationHours || 1)).toFixed(2)),
        });
      }
    }
    return map;
  }, [sessions, payrollMonth]);

  const handleGenerateTeacherPayroll = async (e: React.FormEvent) => {
    e.preventDefault();
    const t = teachers.find((u) => u.uid === payTeacherId);
    if (!t) {
      notify('Select a teacher to calculate payroll.');
      return;
    }
    const stats = teacherMonthStats.get(t.uid) || { sessionsCount: 0, totalHours: 0 };
    const isVol = Boolean(t.isVolunteer);
    const rate = isVol ? 0 : Math.max(0, Number(t.hourlyRateMmk) || 25000);
    const basePay = isVol ? 0 : Math.round(stats.totalHours * rate);
    const bonus = Math.max(0, Math.round(payBonus || 0));
    const deduction = Math.max(0, Math.round(payDeduction || 0));
    const net = Math.max(0, basePay + bonus - deduction);

    setBusyId('gen_payroll');
    try {
      await onSavePayroll({
        id: `pay_${payrollMonth}_${t.uid}`,
        teacherId: t.uid,
        teacherName: t.displayName,
        teacherEmail: t.email,
        isVolunteer: isVol,
        month: payrollMonth,
        sessionsCount: stats.sessionsCount,
        totalHours: stats.totalHours,
        hourlyRateMmk: rate,
        basePayMmk: basePay,
        bonusMmk: bonus,
        deductionMmk: deduction,
        netPayMmk: net,
        status: 'Unpaid',
        paymentMethod: payMethod,
        note: payNote.trim(),
      });
      setPayBonus(0);
      setPayDeduction(0);
      setPayNote('');
      notify(
        `Payroll generated for ${t.displayName} (${payrollMonth}): ${stats.totalHours} hrs · ${
          isVol ? 'Volunteer (0 Ks)' : formatMmk(net)
        }`
      );
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="space-y-5">
      {/* Sub-Navigation Pills */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap gap-2">
          {[
            {
              id: 'queue' as FinanceSubTab,
              label: `Verification Queue (${pendingPayments.length})`,
              icon: CheckCircle2,
            },
            {
              id: 'invoices' as FinanceSubTab,
              label: `Invoices & Overdue (${enrichedInvoices.length})`,
              icon: Receipt,
            },
            {
              id: 'reports' as FinanceSubTab,
              label: 'Expenses & P/L Reports',
              icon: TrendingUp,
            },
            ...(isOwner
              ? [
                  { id: 'payroll' as FinanceSubTab, label: 'Teacher Payroll', icon: Wallet },
                  {
                    id: 'settings' as FinanceSubTab,
                    label: 'Plans, Coupons & Payment Setup',
                    icon: BadgePercent,
                  },
                ]
              : []),
          ].map((tab) => {
            const Icon = tab.icon;
            const active = subTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => handleSelectSubTab(tab.id)}
                className={`hq-segmented-tab ${active ? 'hq-segmented-tab-active' : ''}`}
              >
                <Icon className="w-4 h-4" />
                {tab.label}
              </button>
            );
          })}
        </div>
      </div>

      {statusMessage && (
        <div className="p-3.5 rounded-2xl bg-[#E8F5EE] dark:bg-[#2E8B57]/15 border border-[#2E8B57]/30 text-[#1F6A41] dark:text-[#86E2B0] text-sm font-medium flex items-center justify-between gap-2">
          <span>{statusMessage}</span>
          <button
            type="button"
            onClick={() => setStatusMessage(null)}
            className="text-xs underline cursor-pointer"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* ================================================== */}
      {/* SUB-TAB 1: PAYMENT PROOF VERIFICATION QUEUE        */}
      {/* ================================================== */}
      {subTab === 'queue' && (
        <div className="space-y-4">
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            <div className="card-hq p-4">
              <p className="text-[11px] font-semibold uppercase text-[#6E6468]">Waiting Review</p>
              <p className="font-display font-semibold text-2xl text-[#8A1F31] mt-1">
                {pendingPayments.length}
              </p>
              <p className="text-xs text-[#6E6468]">
                {formatMmk(pendingPayments.reduce((s, p) => s + p.amountMmk, 0))} pending
              </p>
            </div>
            <div className="card-hq p-4">
              <p className="text-[11px] font-semibold uppercase text-[#6E6468]">Collected (MMK)</p>
              <p className="font-display font-semibold text-2xl text-[#2E8B57] mt-1">
                {formatMmk(analytics.collectedMmk)}
              </p>
              <p className="text-xs text-[#6E6468]">Verified in real accounts</p>
            </div>
            <div className="card-hq p-4">
              <p className="text-[11px] font-semibold uppercase text-[#6E6468]">Outstanding</p>
              <p className="font-display font-semibold text-2xl text-[#C4342D] mt-1">
                {formatMmk(analytics.outstandingMmk)}
              </p>
              <p className="text-xs text-[#6E6468]">{analytics.overdueCount} overdue invoice(s)</p>
            </div>
            <div className="card-hq p-4">
              <p className="text-[11px] font-semibold uppercase text-[#6E6468]">Soft Lock Mode</p>
              <p className="font-display font-semibold text-xl mt-1">
                {financeSettings.softLockEnabled
                  ? `ON (${financeSettings.softLockGraceDays}d)`
                  : 'OFF'}
              </p>
              <p className="text-xs text-[#6E6468]">Lessons visible; quizzes gated</p>
            </div>
          </div>

          <div className="card-hq p-5">
            <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
              <div>
                <h3 className="font-display font-semibold text-lg">
                  Payment Proofs Waiting for Verification
                </h3>
                <p className="text-xs text-[#6E6468]">
                  Confirm the MMK transfer in your real KBZPay / WavePay / Bank app first, then click Verify to issue an official receipt and auto-activate enrollment.
                </p>
              </div>
            </div>

            {pendingPayments.length === 0 ? (
              <div className="p-8 text-center rounded-2xl bg-[#FFF2EC] border border-dashed border-[#8A1F31]/40">
                <CheckCircle2 className="w-10 h-10 text-[#2E8B57] mx-auto mb-2" />
                <p className="font-display font-semibold text-base">All caught up!</p>
                <p className="text-xs text-[#6E6468] mt-1">
                  No student payment proofs are waiting for verification right now.
                </p>
              </div>
            ) : (
              <div className="space-y-4">
                {pendingPayments.map((pay) => {
                  const inv = invoices.find((i) => i.id === pay.invoiceId);
                  return (
                    <div
                      key={pay.id}
                      className="p-4 rounded-2xl border border-[#EFE5E3] dark:border-[#2E272B] bg-[#FFF2EC]/50 flex flex-col lg:flex-row gap-4 justify-between"
                    >
                      <div className="space-y-1.5 flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-display font-semibold text-base">
                            {pay.studentName}
                          </span>
                          <StatusChip label="Proof submitted" />
                          <span className="text-xs font-mono font-bold bg-white px-2.5 py-0.5 rounded-full border border-black/15">
                            {pay.invoiceNumber}
                          </span>
                          {pay.levelId && (
                            <span className="text-xs font-bold text-[#8A1F31]">{pay.levelId}</span>
                          )}
                        </div>
                        <p className="text-sm font-bold text-[#1F1A1C]">
                          {formatMmk(pay.amountMmk)} via{' '}
                          <span className="text-[#8A1F31]">{pay.method}</span> · Ref:{' '}
                          <span className="font-mono">{pay.transactionId}</span>
                        </p>
                        <p className="text-xs text-[#6E6468]">
                          Class: {pay.className || inv?.className || '—'} · Transfer Date:{' '}
                          {formatMyanmarDate(pay.paymentDate)}
                        </p>
                        {pay.note && (
                          <p className="text-xs bg-white p-2.5 rounded-xl border border-black/10">
                            Student note: {pay.note}
                          </p>
                        )}
                        {pay.proofUrl && (
                          <div className="pt-1">
                            {pay.proofUrl.startsWith('data:image') ? (
                              <img
                                src={pay.proofUrl}
                                alt={`Proof from ${pay.studentName}`}
                                className="max-h-44 rounded-xl border border-[#EFE5E3] dark:border-[#2E272B]"
                              />
                            ) : (
                              <a
                                href={pay.proofUrl}
                                target="_blank"
                                rel="noreferrer"
                                className="inline-flex items-center gap-1.5 text-xs font-bold text-[#8A1F31] underline"
                              >
                                <ExternalLink className="w-3.5 h-3.5" />
                                Open Payment Screenshot Link
                              </a>
                            )}
                          </div>
                        )}
                      </div>

                      <div className="lg:w-80 space-y-2.5 flex flex-col justify-between bg-white p-3.5 rounded-2xl border border-[#EFE5E3] dark:border-[#2E272B]">
                        <button
                          type="button"
                          disabled={!inv || busyId === pay.id}
                          onClick={async () => {
                            if (!inv) return;
                            setBusyId(pay.id);
                            try {
                              await onVerifyPayment(pay, inv);
                              notify(
                                `Verified ${formatMmk(pay.amountMmk)} for ${pay.studentName}. Receipt issued & enrollment activated!`
                              );
                            } finally {
                              setBusyId(null);
                            }
                          }}
                          className="btn-primary w-full min-h-[44px] text-sm flex items-center justify-center gap-2 cursor-pointer disabled:opacity-60"
                        >
                          <CheckCircle2 className="w-4 h-4" />
                          {busyId === pay.id ? 'Verifying...' : 'Verify & Issue Receipt'}
                        </button>

                        <div className="pt-2 border-t border-black/10 space-y-2">
                          <input
                            type="text"
                            placeholder="Rejection reason (if rejecting)..."
                            value={rejectDrafts[pay.id] || ''}
                            onChange={(e) =>
                              setRejectDrafts((prev) => ({ ...prev, [pay.id]: e.target.value }))
                            }
                            className="input-hq w-full text-xs min-h-[40px]"
                          />
                          <button
                            type="button"
                            disabled={!inv || busyId === pay.id}
                            onClick={async () => {
                              if (!inv) return;
                              const reason =
                                (rejectDrafts[pay.id] || '').trim() ||
                                'Transaction ID or amount not found in account statement.';
                              setBusyId(pay.id);
                              try {
                                await onRejectPayment(pay, inv, reason);
                                notify(`Rejected proof for ${pay.studentName}. Invoice reopened.`);
                              } finally {
                                setBusyId(null);
                              }
                            }}
                            className="w-full min-h-[40px] rounded-xl border border-[#C4342D]/40 text-[#C4342D] font-bold text-xs hover:bg-[#C4342D]/10 flex items-center justify-center gap-1.5 cursor-pointer"
                          >
                            <XCircle className="w-4 h-4" />
                            Reject with Reason
                          </button>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* Recent Payment History */}
          <div className="card-hq p-5">
            <h3 className="font-display font-semibold text-base mb-3">
              Recent Verified & Rejected Proofs
            </h3>
            <div className="space-y-2">
              {payments
                .filter((p) => p.status !== 'Pending')
                .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
                .slice(0, 10)
                .map((p) => {
                  const inv = invoices.find((i) => i.id === p.invoiceId);
                  return (
                    <div
                      key={p.id}
                      className="p-3 rounded-xl border border-black/15 bg-white flex flex-wrap items-center justify-between gap-2 text-xs"
                    >
                      <div>
                        <span className="font-bold">{p.studentName}</span> · {p.invoiceNumber} ·{' '}
                        <span className="font-semibold text-[#8A1F31]">{p.method}</span> (
                        <span className="font-mono">{p.transactionId}</span>)
                        {p.rejectionReason && (
                          <p className="text-[#C4342D] mt-0.5">Reason: {p.rejectionReason}</p>
                        )}
                      </div>
                      <div className="flex items-center gap-2">
                        <span className="font-bold">{formatMmk(p.amountMmk)}</span>
                        <StatusChip label={p.status} />
                        {p.status === 'Verified' && inv && (
                          <button
                            type="button"
                            onClick={() => setReceiptInvoice(inv)}
                            className="px-2.5 py-1 rounded-lg border border-[#EFE5E3] dark:border-[#2E272B] font-bold hover:bg-[#FAF5F4] dark:hover:bg-white/5 flex items-center gap-1 cursor-pointer"
                          >
                            <Printer className="w-3.5 h-3.5" /> Receipt
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
            </div>
          </div>
        </div>
      )}

      {/* ================================================== */}
      {/* SUB-TAB 2: INVOICES, OVERDUE, REFUNDS & CREDITS    */}
      {/* ================================================== */}
      {subTab === 'invoices' && (
        <div className="space-y-5">
          {/* Quick Automation Actions Bar */}
          <div className="card-hq p-4 flex flex-wrap items-center justify-between gap-3 bg-[#FFF2EC]">
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={busyId === 'sync_overdue'}
                onClick={async () => {
                  setBusyId('sync_overdue');
                  try {
                    const count = await onSyncOverdue();
                    notify(
                      count > 0
                        ? `Updated ${count} past-due invoice(s) to Overdue status.`
                        : 'All overdue invoice statuses are already up to date.'
                    );
                  } finally {
                    setBusyId(null);
                  }
                }}
                className="btn-secondary min-h-[44px] px-4 py-2 text-xs flex items-center gap-1.5 cursor-pointer"
              >
                <RefreshCw className="w-4 h-4" />
                Sync Overdue Statuses
              </button>

              <div className="flex items-center gap-1.5 bg-white px-2.5 py-1 rounded-xl border border-[#EFE5E3] dark:border-[#2E272B]">
                <input
                  type="month"
                  value={billingMonthGen}
                  onChange={(e) => setBillingMonthGen(e.target.value)}
                  className="text-xs font-bold focus:outline-none min-h-[34px]"
                />
                <button
                  type="button"
                  disabled={busyId === 'gen_monthly'}
                  onClick={async () => {
                    setBusyId('gen_monthly');
                    try {
                      const count = await onGenerateMonthlyInvoices(billingMonthGen);
                      notify(
                        count > 0
                          ? `Generated ${count} monthly invoice(s) for ${billingMonthGen}.`
                          : `No new monthly invoices needed for ${billingMonthGen} (already billed or no active Monthly enrollments).`
                      );
                    } finally {
                      setBusyId(null);
                    }
                  }}
                  className="btn-primary px-3 py-1.5 text-xs min-h-[34px] flex items-center gap-1 cursor-pointer"
                >
                  <CalendarClock className="w-3.5 h-3.5" />
                  Generate Monthly Invoices
                </button>
              </div>
            </div>

            <button
              type="button"
              onClick={() =>
                exportRowsToCsv(
                  `heinfinity-invoices-${todayIso}.csv`,
                  [
                    'Invoice #',
                    'Student',
                    'Level',
                    'Class',
                    'Plan',
                    'Subtotal (MMK)',
                    'Discount (MMK)',
                    'Credit (MMK)',
                    'Total (MMK)',
                    'Paid (MMK)',
                    'Due Date',
                    'Status',
                    'Receipt #',
                  ],
                  enrichedInvoices.map((i) => [
                    i.invoiceNumber,
                    i.studentName,
                    i.levelId || '',
                    i.className || '',
                    i.pricePlan || '',
                    i.subtotalMmk,
                    i.discountMmk,
                    i.creditAppliedMmk || 0,
                    i.totalMmk,
                    i.paidAmountMmk,
                    i.dueDate,
                    i.effectiveStatus,
                    i.receiptNumber || '',
                  ])
                )
              }
              className="min-h-[44px] px-4 py-2 rounded-xl bg-white border border-[#EFE5E3] dark:border-[#2E272B] font-bold text-xs hover:bg-[#FAF5F4] dark:hover:bg-white/5 flex items-center gap-1.5 cursor-pointer"
            >
              <Download className="w-4 h-4" />
              Export Invoices CSV
            </button>
          </div>

          {/* Create New Invoice Card */}
          <form onSubmit={handleCreateInvoiceSubmit} className="card-hq p-5 space-y-4">
            <h3 className="font-display font-semibold text-lg flex items-center gap-2">
              <Plus className="w-5 h-5 text-[#8A1F31]" />
              Create Invoice (MMK)
            </h3>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
              <div>
                <label className="block text-xs font-bold mb-1">Student *</label>
                <select
                  value={newInvStudentId}
                  onChange={(e) => setNewInvStudentId(e.target.value)}
                  className="input-hq w-full min-h-[44px]"
                  required
                >
                  <option value="">Select student...</option>
                  {students.map((s) => (
                    <option key={s.uid} value={s.uid}>
                      {s.displayName} ({s.city || 'Myanmar'})
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-bold mb-1">Class Cohort</label>
                <select
                  value={newInvClassId}
                  onChange={(e) => setNewInvClassId(e.target.value)}
                  className="input-hq w-full min-h-[44px]"
                >
                  <option value="">Optional class...</option>
                  {classes.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name} ({c.levelId})
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-bold mb-1">Price Plan Preset</label>
                <select
                  value={newInvPlanId}
                  onChange={(e) => handleSelectPricePlan(e.target.value)}
                  className="input-hq w-full min-h-[44px]"
                >
                  <option value="">Custom amount...</option>
                  {pricePlans
                    .filter((p) => p.active)
                    .map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name} ({formatMmk(p.amountMmk)})
                      </option>
                    ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-bold mb-1">Line Item Description</label>
                <input
                  type="text"
                  placeholder="e.g. B2 Evening Group — Full 12 Weeks"
                  value={newInvDesc}
                  onChange={(e) => setNewInvDesc(e.target.value)}
                  className="input-hq w-full min-h-[44px]"
                />
              </div>
              <div>
                <label className="block text-xs font-bold mb-1">Subtotal Amount (MMK) *</label>
                <input
                  type="number"
                  min={0}
                  step={500}
                  value={newInvAmount}
                  onChange={(e) => setNewInvAmount(Number(e.target.value))}
                  className="input-hq w-full min-h-[44px]"
                  required
                />
              </div>
              <div>
                <label className="block text-xs font-bold mb-1">Due Date *</label>
                <input
                  type="date"
                  value={newInvDueDate}
                  onChange={(e) => setNewInvDueDate(e.target.value)}
                  className="input-hq w-full min-h-[44px]"
                  required
                />
              </div>
              <div>
                <label className="block text-xs font-bold mb-1">Coupon / Discount Rule</label>
                <select
                  value={newInvCouponCode}
                  onChange={(e) => setNewInvCouponCode(e.target.value)}
                  className="input-hq w-full min-h-[44px]"
                >
                  <option value="">No coupon</option>
                  {coupons
                    .filter((c) => c.active)
                    .map((c) => (
                      <option key={c.code} value={c.code}>
                        {c.code} — {c.label}
                      </option>
                    ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-bold mb-1">Extra Manual Discount (MMK)</label>
                <input
                  type="number"
                  min={0}
                  step={500}
                  value={newInvManualDiscount}
                  onChange={(e) => setNewInvManualDiscount(Number(e.target.value))}
                  className="input-hq w-full min-h-[44px]"
                />
              </div>
              <div>
                <label className="block text-xs font-bold mb-1">Notes (Optional)</label>
                <input
                  type="text"
                  placeholder="e.g. Early-bird rate approved"
                  value={newInvNotes}
                  onChange={(e) => setNewInvNotes(e.target.value)}
                  className="input-hq w-full min-h-[44px]"
                />
              </div>
            </div>

            {selectedStudentCredits.length > 0 && (
              <label className="flex items-center gap-2 p-3 rounded-xl bg-[#2E8B57]/10 border border-[#2E8B57] text-xs font-bold cursor-pointer">
                <input
                  type="checkbox"
                  checked={newInvUseCredit}
                  onChange={(e) => setNewInvUseCredit(e.target.checked)}
                  className="w-4 h-4 accent-[#2E8B57]"
                />
                <span>
                  Apply student&apos;s available Store Credit (
                  {formatMmk(selectedStudentCredits[0].remainingMmk)} available) to this invoice
                </span>
              </label>
            )}

            {/* Payment Status Selector (Unpaid / Paid in full / Partly paid) */}
            <div className="rounded-2xl border border-[#8A1F31]/20 bg-[#FFF2EC]/60 dark:bg-[#181417] p-4 space-y-3">
              <div className="text-xs font-bold uppercase tracking-wider text-[#8A1F31]">
                Payment status
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                {[
                  {
                    id: 'unpaid' as const,
                    title: 'Unpaid: send to student',
                    sub: 'Default — student pays later & uploads proof',
                  },
                  {
                    id: 'paid_full' as const,
                    title: 'Paid in full: I already received the payment',
                    sub: 'Mark Paid now, upload screenshot & issue receipt',
                  },
                  {
                    id: 'partly_paid' as const,
                    title: 'Partly paid: I received part of the payment',
                    sub: 'Record partial amount & keep balance open',
                  },
                ].map((opt) => {
                  const selected = newInvPayOption === opt.id;
                  return (
                    <label
                      key={opt.id}
                      className={`flex items-start gap-2.5 p-3 rounded-xl border cursor-pointer transition-colors ${
                        selected
                          ? 'bg-white dark:bg-[#231B1F] border-[#8A1F31] ring-2 ring-[#8A1F31]/15'
                          : 'bg-white/70 dark:bg-[#1A1518] border-black/15 hover:border-[#8A1F31]/50'
                      }`}
                    >
                      <input
                        type="radio"
                        name="newInvPayOption"
                        checked={selected}
                        onChange={() => setNewInvPayOption(opt.id)}
                        className="mt-0.5 accent-[#8A1F31]"
                      />
                      <div className="min-w-0">
                        <div className="text-xs font-bold text-[#1B1B1F] dark:text-white">
                          {opt.title}
                        </div>
                        <div className="text-[11px] text-[#6E6468] dark:text-neutral-400 mt-0.5">
                          {opt.sub}
                        </div>
                      </div>
                    </label>
                  );
                })}
              </div>

              {(newInvPayOption === 'paid_full' || newInvPayOption === 'partly_paid') && (
                <div className="pt-3 border-t border-[#8A1F31]/15 space-y-3">
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                    <div>
                      <label className="block text-xs font-bold mb-1">
                        Amount received (MMK) *
                      </label>
                      <input
                        type="number"
                        min={1}
                        max={invoicePreviewMath.totalMmk}
                        value={
                          newInvPayOption === 'paid_full'
                            ? invoicePreviewMath.totalMmk
                            : newInvReceivedMmk
                        }
                        readOnly={newInvPayOption === 'paid_full'}
                        onChange={(e) => setNewInvReceivedMmk(Number(e.target.value))}
                        className="input-hq w-full min-h-[42px] font-mono"
                        required
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-bold mb-1">Payment method *</label>
                      <select
                        value={newInvPayMethod}
                        onChange={(e) => setNewInvPayMethod(e.target.value as PaymentMethod)}
                        className="input-hq w-full min-h-[42px]"
                      >
                        {STAFF_PAYMENT_METHOD_OPTIONS.map((m) => (
                          <option key={m} value={m}>
                            {m}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className="block text-xs font-bold mb-1">
                        Payment date (Myanmar time) *
                      </label>
                      <input
                        type="date"
                        value={newInvPayDate}
                        onChange={(e) => setNewInvPayDate(e.target.value)}
                        className="input-hq w-full min-h-[42px]"
                        required
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-bold mb-1">
                        Transaction ID (optional)
                      </label>
                      <input
                        type="text"
                        placeholder={
                          newInvPayMethod === 'Cash'
                            ? 'Not needed for cash'
                            : 'e.g. KBZPay ref / last 6 digits'
                        }
                        value={newInvTxId}
                        onChange={(e) => setNewInvTxId(e.target.value)}
                        className="input-hq w-full min-h-[42px] font-mono"
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs font-bold mb-1">
                        Upload screenshot / receipt (Image or PDF, max 5 MB, multiple files allowed)
                      </label>
                      <label
                        onDragOver={(e) => e.preventDefault()}
                        onDrop={(e) => {
                          e.preventDefault();
                          validateAndAddProofFiles(
                            e.dataTransfer.files,
                            newInvFiles,
                            setNewInvFiles,
                            setNewInvFileError
                          );
                        }}
                        className="flex items-center justify-center gap-2 px-4 py-3 rounded-xl border-2 border-dashed border-[#8A1F31]/35 bg-white hover:bg-[#FFF2EC]/50 cursor-pointer text-xs font-semibold text-[#8A1F31]"
                      >
                        <Upload className="w-4 h-4 shrink-0" />
                        <span>Drag &amp; drop or tap to attach screenshot / PDF</span>
                        <input
                          type="file"
                          accept="image/*,application/pdf"
                          multiple
                          className="hidden"
                          onChange={(e) => {
                            validateAndAddProofFiles(
                              e.target.files,
                              newInvFiles,
                              setNewInvFiles,
                              setNewInvFileError
                            );
                            e.target.value = '';
                          }}
                        />
                      </label>
                      {newInvFileError && (
                        <p className="text-xs text-[#C4342D] font-semibold mt-1">
                          {newInvFileError}
                        </p>
                      )}
                      {newInvFiles.length > 0 && (
                        <div className="flex flex-wrap gap-2 mt-2">
                          {newInvFiles.map((f, idx) => (
                            <div
                              key={`${f.name}-${idx}`}
                              className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-white border border-black/15 text-xs"
                            >
                              {f.type === 'application/pdf' ? (
                                <FileText className="w-3.5 h-3.5 text-[#8A1F31]" />
                              ) : (
                                <ImageIcon className="w-3.5 h-3.5 text-[#2E8B57]" />
                              )}
                              <span className="max-w-[160px] truncate">{f.name}</span>
                              <button
                                type="button"
                                onClick={() =>
                                  setNewInvFiles((prev) => prev.filter((_, i) => i !== idx))
                                }
                                className="text-[#C4342D] hover:opacity-75 cursor-pointer"
                              >
                                <X className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>

                    <div>
                      <label className="block text-xs font-bold mb-1">
                        Payment Note (optional)
                      </label>
                      <input
                        type="text"
                        placeholder='e.g. "Paid by mother via KBZPay"'
                        value={newInvPayNote}
                        onChange={(e) => setNewInvPayNote(e.target.value)}
                        className="input-hq w-full min-h-[42px]"
                      />
                    </div>
                  </div>
                </div>
              )}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-black/10">
              <div className="text-sm">
                <span className="text-[#6E6468]">Net Payable Total: </span>
                <span className="font-display font-semibold text-xl text-[#8A1F31]">
                  {formatMmk(invoicePreviewMath.totalMmk)}
                </span>
                {invoicePreviewMath.discountMmk > 0 && (
                  <span className="ml-2 text-xs font-bold text-[#2E8B57]">
                    (-{formatMmk(invoicePreviewMath.discountMmk)} discount)
                  </span>
                )}
                {invoicePreviewMath.creditAppliedMmk > 0 && (
                  <span className="ml-2 text-xs font-bold text-[#2E8B57]">
                    (-{formatMmk(invoicePreviewMath.creditAppliedMmk)} credit)
                  </span>
                )}
              </div>
              <button
                type="submit"
                disabled={busyId === 'create_inv'}
                className="btn-primary min-h-[44px] px-6 py-2 text-sm flex items-center gap-1.5 cursor-pointer"
              >
                <Receipt className="w-4 h-4" />
                {busyId === 'create_inv'
                  ? 'Saving...'
                  : newInvPayOption === 'unpaid'
                    ? 'Create Invoice'
                    : 'Create invoice & record payment'}
              </button>
            </div>
          </form>

          {/* Invoice List + Filters */}
          <div className="card-hq p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h3 className="font-display font-semibold text-lg">All Invoices</h3>
              <div className="flex flex-wrap gap-2">
                <select
                  value={invFilterStatus}
                  onChange={(e) => setInvFilterStatus(e.target.value)}
                  className="input-hq text-xs min-h-[40px]"
                >
                  <option value="ALL">All Statuses</option>
                  {[
                    'Unpaid',
                    'Proof submitted',
                    'Paid',
                    'Partially paid',
                    'Overdue',
                    'Refunded',
                    'Cancelled',
                  ].map((st) => (
                    <option key={st} value={st}>
                      {st}
                    </option>
                  ))}
                </select>
                <select
                  value={invFilterLevel}
                  onChange={(e) => setInvFilterLevel(e.target.value)}
                  className="input-hq text-xs min-h-[40px]"
                >
                  <option value="ALL">All Levels</option>
                  {levels.map((l) => (
                    <option key={l.id} value={l.id}>
                      {l.code}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="space-y-3">
              {filteredInvoices.map((inv) => {
                const balance = Math.max(0, inv.totalMmk - inv.paidAmountMmk);
                const reminderText = buildPaymentReminderText(inv);
                const tgUrl = buildTelegramShareUrl(reminderText, inv.studentPhoneTelegram);
                return (
                  <div
                    key={inv.id}
                    className={`p-4 rounded-2xl border transition ${
                      inv.effectiveStatus === 'Overdue'
                        ? 'border-[#C4342D] bg-[#C4342D]/5'
                        : 'border-[#1B1B1F] bg-white'
                    }`}
                  >
                    <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
                      <div className="space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-mono font-semibold text-sm text-[#8A1F31]">
                            {inv.invoiceNumber}
                          </span>
                          <span className="font-display font-semibold text-base">
                            {inv.studentName}
                          </span>
                          <StatusChip label={inv.effectiveStatus} />
                          {inv.reminderType === 'overdue' && (
                            <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-[#C4342D] text-white">
                              {inv.daysOverdue}d OVERDUE
                            </span>
                          )}
                          {inv.reminderType === 'due_today' && (
                            <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-[#8A1F31] text-white">
                              DUE TODAY
                            </span>
                          )}
                          {inv.reminderType === 'due_soon' && (
                            <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-[#FFF6E0] dark:bg-[#B7791F]/15 text-[#1F1A1C]">
                              DUE IN ≤3 DAYS
                            </span>
                          )}
                        </div>
                        <p className="text-xs text-[#6E6468]">
                          {inv.className || inv.courseTitle || 'Tuition'} {inv.levelId ? `(${inv.levelId})` : ''} ·{' '}
                          Due: <strong>{formatMyanmarDate(inv.dueDate)}</strong>
                          {inv.receiptNumber && (
                            <>
                              {' '}· Receipt: <strong className="text-[#2E8B57]">{inv.receiptNumber}</strong>
                            </>
                          )}
                        </p>
                      </div>

                      <div className="md:text-right">
                        <p className="font-display font-semibold text-lg">
                          {formatMmk(inv.totalMmk)}
                        </p>
                        <p className="text-xs text-[#6E6468]">
                          Paid: <strong className="text-[#2E8B57]">{formatMmk(inv.paidAmountMmk)}</strong>
                          {balance > 0 && (
                            <>
                              {' '}· Balance: <strong className="text-[#C4342D]">{formatMmk(balance)}</strong>
                            </>
                          )}
                        </p>
                      </div>
                    </div>

                    {/* Payment History on the Invoice */}
                    {(() => {
                      const invPayments = payments
                        .filter((p) => p.invoiceId === inv.id)
                        .sort((a, b) =>
                          (b.paymentDate || b.createdAt || '').localeCompare(
                            a.paymentDate || a.createdAt || ''
                          )
                        );
                      if (invPayments.length === 0) return null;
                      return (
                        <div className="mt-3 pt-2.5 border-t border-black/10 space-y-1.5">
                          <div className="text-[11px] font-bold uppercase tracking-wider text-[#6E6468]">
                            Payment history ({invPayments.length})
                          </div>
                          {invPayments.map((p) => {
                            const allUrls = Array.from(
                              new Set([
                                ...(p.proofUrls || []),
                                ...(p.proofUrl ? [p.proofUrl] : []),
                                ...(p.studentProofUrls || []),
                              ])
                            );
                            const recordedByLabel =
                              p.source === 'staff'
                                ? p.recordedByName || 'Teacher Hein'
                                : 'Student';
                            return (
                              <div
                                key={p.id}
                                className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 rounded-xl bg-[#FFF2EC]/50 border border-black/10 text-xs"
                              >
                                <div className="flex flex-wrap items-center gap-2">
                                  <span className="font-bold tabular-nums">
                                    {formatMyanmarDate(p.paymentDate || p.createdAt)}
                                  </span>
                                  <span>·</span>
                                  <span className="font-semibold text-[#8A1F31]">{p.method}</span>
                                  <span>·</span>
                                  <span className="font-mono font-bold">
                                    {formatMmk(p.amountMmk)}
                                  </span>
                                  {p.transactionId && (
                                    <span className="font-mono text-[11px] text-[#6E6468]">
                                      (Ref: {p.transactionId})
                                    </span>
                                  )}
                                  <span className="px-2 py-0.5 rounded-md bg-white border border-black/10 text-[11px] font-semibold">
                                    Recorded by: {recordedByLabel}
                                  </span>
                                  <StatusChip label={p.status} />
                                  {p.note && (
                                    <span className="italic text-[#6E6468]">“{p.note}”</span>
                                  )}
                                </div>

                                <div className="flex flex-wrap items-center gap-2">
                                  {allUrls.map((url, uIdx) => (
                                    <button
                                      key={`${p.id}-proof-${uIdx}`}
                                      type="button"
                                      onClick={() => setLightboxUrl(url)}
                                      className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-white border border-[#8A1F31]/30 text-[11px] font-bold text-[#8A1F31] hover:bg-[#FFF2EC] cursor-pointer"
                                      title="Click to view full size"
                                    >
                                      <ImageIcon className="w-3.5 h-3.5" />
                                      Screenshot {allUrls.length > 1 ? uIdx + 1 : ''}
                                    </button>
                                  ))}
                                  {isOwner && p.status === 'Verified' && onUndoPayment && (
                                    <button
                                      type="button"
                                      onClick={() => {
                                        setUndoPayTarget({ payment: p, invoice: inv });
                                        setUndoReason('');
                                      }}
                                      className="px-2.5 py-1 rounded-lg border border-[#C4342D]/40 text-[#C4342D] text-[11px] font-bold hover:bg-[#C4342D]/10 cursor-pointer"
                                    >
                                      Undo payment
                                    </button>
                                  )}
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      );
                    })()}

                    {/* Action buttons */}
                    <div className="mt-3 pt-3 border-t border-black/10 flex flex-wrap items-center gap-2">
                      {balance > 0 &&
                        inv.effectiveStatus !== 'Cancelled' &&
                        inv.effectiveStatus !== 'Refunded' &&
                        onRecordStaffPayment && (
                          <button
                            type="button"
                            onClick={() => {
                              setRecordPayTarget(inv);
                              setRecPayAmountMmk(balance);
                              setRecPayMethod('KBZPay');
                              setRecPayDate(todayIso);
                              setRecPayTxId('');
                              setRecPayNote('');
                              setRecPayFiles([]);
                              setRecPayFileError(null);
                            }}
                            className="min-h-[38px] px-3.5 py-1.5 rounded-xl bg-[#8A1F31] text-white text-xs font-bold flex items-center gap-1.5 hover:bg-[#701827] cursor-pointer"
                          >
                            <CheckCircle2 className="w-3.5 h-3.5 text-[#FFD23F]" />
                            Record payment / Mark as paid
                          </button>
                        )}

                      {(inv.paidAmountMmk > 0 || inv.status === 'Paid' || inv.receiptVoided) && (
                        <button
                          type="button"
                          onClick={() => setReceiptInvoice(inv)}
                          className="min-h-[38px] px-3 py-1.5 rounded-xl bg-white dark:bg-[#1F1A1D] border border-[#EFE5E3] dark:border-[#2E272B] text-[#1F1A1C] dark:text-[#F4EDEF] hover:bg-[#FAF5F4] text-xs font-medium flex items-center gap-1 cursor-pointer transition-colors"
                        >
                          <Printer className="w-3.5 h-3.5 text-[#8A1F31] dark:text-[#E0596F]" />
                          {inv.receiptVoided ? 'Voided Receipt PDF' : 'Receipt PDF'}
                        </button>
                      )}

                      {balance > 0 &&
                        inv.effectiveStatus !== 'Cancelled' &&
                        inv.effectiveStatus !== 'Refunded' && (
                          <>
                            <a
                              href={tgUrl}
                              target="_blank"
                              rel="noreferrer"
                              className="min-h-[38px] px-3 py-1.5 rounded-xl bg-[#1B1B1F] text-white text-xs font-bold flex items-center gap-1 hover:bg-[#8A1F31]"
                            >
                              <Send className="w-3.5 h-3.5" />
                              Telegram Reminder
                            </a>
                            <button
                              type="button"
                              onClick={() => {
                                navigator.clipboard?.writeText(reminderText);
                                notify(`Copied Telegram payment reminder for ${inv.studentName}.`);
                              }}
                              className="min-h-[38px] px-3 py-1.5 rounded-xl bg-white border border-black/25 text-xs font-bold hover:bg-[#FFF2EC] flex items-center gap-1 cursor-pointer"
                            >
                              <Copy className="w-3.5 h-3.5" />
                              Copy Text
                            </button>
                          </>
                        )}

                      {inv.paidAmountMmk > 0 && inv.effectiveStatus !== 'Refunded' && (
                        <button
                          type="button"
                          onClick={() => {
                            setRefundTarget(inv);
                            setRefundAmount(inv.paidAmountMmk);
                            setRefundReason('');
                            setRefundAsCredit(true);
                          }}
                          className="min-h-[38px] px-3 py-1.5 rounded-xl bg-white border border-[#8A1F31] text-[#8A1F31] text-xs font-bold hover:bg-[#FFF2EC] flex items-center gap-1 cursor-pointer"
                        >
                          <RotateCcw className="w-3.5 h-3.5" />
                          Refund / Store Credit
                        </button>
                      )}

                      {inv.effectiveStatus !== 'Paid' &&
                        inv.effectiveStatus !== 'Cancelled' &&
                        inv.effectiveStatus !== 'Refunded' && (
                          <button
                            type="button"
                            onClick={async () => {
                              await onUpdateInvoiceStatus(inv, 'Cancelled', 'Cancelled by admin.');
                              notify(`Invoice ${inv.invoiceNumber} cancelled.`);
                            }}
                            className="min-h-[38px] px-3 py-1.5 rounded-xl bg-white border border-black/20 text-[#6E6468] text-xs font-bold hover:text-[#C4342D] cursor-pointer"
                          >
                            Cancel
                          </button>
                        )}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Refunds & Active Store Credits Summary */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <div className="card-hq p-5">
              <h3 className="font-display font-semibold text-base mb-3">
                Student Store Credits ({credits.length})
              </h3>
              {credits.length === 0 ? (
                <p className="text-xs text-[#6E6468]">No store credits recorded yet.</p>
              ) : (
                <div className="space-y-2">
                  {credits.map((c) => (
                    <div
                      key={c.id}
                      className="p-3 rounded-xl bg-[#FFF2EC] border border-black/15 flex items-center justify-between gap-2 text-xs"
                    >
                      <div>
                        <p className="font-bold">{c.studentName}</p>
                        <p className="text-[#6E6468]">{c.reason}</p>
                      </div>
                      <div className="text-right">
                        <p className="font-display font-semibold text-sm text-[#2E8B57]">
                          {formatMmk(c.remainingMmk)} left
                        </p>
                        <StatusChip label={c.status} />
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="card-hq p-5">
              <h3 className="font-display font-semibold text-base mb-3">
                Recorded Refunds ({refunds.length})
              </h3>
              {refunds.length === 0 ? (
                <p className="text-xs text-[#6E6468]">No refunds recorded.</p>
              ) : (
                <div className="space-y-2">
                  {refunds.map((r) => (
                    <div
                      key={r.id}
                      className="p-3 rounded-xl bg-white border border-black/15 flex items-center justify-between gap-2 text-xs"
                    >
                      <div>
                        <p className="font-bold">
                          {r.studentName} · {r.invoiceNumber}
                        </p>
                        <p className="text-[#6E6468]">{r.reason}</p>
                      </div>
                      <div className="text-right">
                        <p className="font-bold text-[#C4342D]">{formatMmk(r.amountMmk)}</p>
                        <p className="text-[11px] text-[#6E6468]">
                          {r.method} · {formatMyanmarDate(r.refundDate)}
                        </p>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* ================================================== */}
      {/* SUB-TAB 3: EXPENSES & FINANCE REPORTS (MMK + CSV)  */}
      {/* ================================================== */}
      {subTab === 'reports' && (
        <div className="space-y-5">
          {/* P/L KPI Cards */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            <div className="card-hq p-4">
              <p className="text-[11px] font-semibold uppercase text-[#6E6468]">
                Collected Revenue
              </p>
              <p className="font-display font-semibold text-2xl text-[#2E8B57] mt-1">
                {formatMmk(analytics.collectedMmk)}
              </p>
              <p className="text-xs text-[#6E6468]">
                Expected: {formatMmk(analytics.expectedMmk)}
              </p>
            </div>
            <div className="card-hq p-4">
              <p className="text-[11px] font-semibold uppercase text-[#6E6468]">
                Outstanding Balance
              </p>
              <p className="font-display font-semibold text-2xl text-[#C4342D] mt-1">
                {formatMmk(analytics.outstandingMmk)}
              </p>
              <p className="text-xs text-[#6E6468]">{analytics.overdueCount} overdue</p>
            </div>
            <div className="card-hq p-4">
              <p className="text-[11px] font-semibold uppercase text-[#6E6468]">
                Expenses + Paid Payroll
              </p>
              <p className="font-display font-semibold text-2xl text-[#8A1F31] mt-1">
                {formatMmk(analytics.totalExpensesMmk + analytics.paidPayrollMmk)}
              </p>
              <p className="text-xs text-[#6E6468]">
                Ops {formatMmk(analytics.totalExpensesMmk)} · Payroll{' '}
                {formatMmk(analytics.paidPayrollMmk)}
              </p>
            </div>
            <div className="card-hq p-4 bg-[#FFF6E0] dark:bg-[#B7791F]/15">
              <p className="text-[11px] font-semibold uppercase text-[#1F1A1C]">
                Simple Net Profit (MMK)
              </p>
              <p
                className={`font-display font-semibold text-2xl mt-1 ${
                  analytics.simpleProfitMmk >= 0 ? 'text-[#2E8B57]' : 'text-[#C4342D]'
                }`}
              >
                {analytics.simpleProfitMmk < 0
                  ? `-${formatMmk(Math.abs(analytics.simpleProfitMmk))}`
                  : formatMmk(analytics.simpleProfitMmk)}
              </p>
              <p className="text-xs text-[#6E6468]">Collected minus expenses & payroll</p>
            </div>
          </div>

          {/* Breakdowns Grid */}
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
            <div className="card-hq p-4">
              <h4 className="font-display font-semibold text-sm mb-3">Revenue by Month (MMK)</h4>
              {analytics.byMonth.length === 0 ? (
                <p className="text-xs text-[#6E6468]">No verified payments yet.</p>
              ) : (
                <div className="space-y-2 text-xs">
                  {analytics.byMonth.map(([month, amt]) => (
                    <div key={month} className="flex items-center justify-between py-1.5 border-b border-black/10">
                      <span className="font-bold">{month}</span>
                      <span className="font-display font-semibold text-[#2E8B57]">{formatMmk(amt)}</span>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="card-hq p-4">
              <h4 className="font-display font-semibold text-sm mb-3">Collected vs Expected by Level</h4>
              <div className="space-y-2 text-xs">
                {analytics.byLevel.map(([lvl, stats]) => (
                  <div key={lvl} className="space-y-1">
                    <div className="flex justify-between font-bold">
                      <span>{lvl}</span>
                      <span>
                        {formatMmk(stats.collected)} / {formatMmk(stats.expected)}
                      </span>
                    </div>
                    <div className="h-2 rounded-full bg-black/10 overflow-hidden">
                      <div
                        className="h-full bg-[#8A1F31]"
                        style={{
                          width: `${stats.expected > 0 ? Math.min(100, Math.round((stats.collected / stats.expected) * 100)) : 0}%`,
                        }}
                      />
                    </div>
                  </div>
                ))}
              </div>
            </div>

            <div className="card-hq p-4">
              <h4 className="font-display font-semibold text-sm mb-3">Top Payment Methods</h4>
              {analytics.byMethod.length === 0 ? (
                <p className="text-xs text-[#6E6468]">No verified payments yet.</p>
              ) : (
                <div className="space-y-2 text-xs">
                  {analytics.byMethod.map(([method, stats]) => (
                    <div key={method} className="flex items-center justify-between py-1.5 border-b border-black/10">
                      <span className="font-bold">
                        {method} <span className="text-[#6E6468]">({stats.count})</span>
                      </span>
                      <span className="font-display font-semibold text-[#8A1F31]">
                        {formatMmk(stats.amountMmk)}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>

          {/* Revenue by Course + CSV Export Pack */}
          <div className="card-hq p-5 flex flex-col lg:flex-row gap-5 justify-between">
            <div className="flex-1">
              <h4 className="font-display font-semibold text-base mb-3">Revenue by Course</h4>
              <div className="space-y-2 text-xs">
                {analytics.byCourse.map(([crs, stats]) => (
                  <div
                    key={crs}
                    className="flex flex-wrap items-center justify-between gap-2 p-2.5 rounded-xl bg-[#FFF2EC] border border-black/10"
                  >
                    <span className="font-bold">{crs}</span>
                    <span>
                      Collected <strong className="text-[#2E8B57]">{formatMmk(stats.collected)}</strong> · Expected{' '}
                      <strong>{formatMmk(stats.expected)}</strong>
                    </span>
                  </div>
                ))}
              </div>
            </div>
            <div className="lg:w-64 space-y-2">
              <h4 className="font-display font-semibold text-base mb-2">CSV Exports</h4>
              <button
                type="button"
                onClick={() =>
                  exportRowsToCsv(
                    `heinfinity-payments-${todayIso}.csv`,
                    ['Date', 'Invoice #', 'Student', 'Method', 'Amount (MMK)', 'Transaction ID', 'Status', 'Receipt #'],
                    payments.map((p) => [
                      p.paymentDate,
                      p.invoiceNumber,
                      p.studentName,
                      p.method,
                      p.amountMmk,
                      p.transactionId,
                      p.status,
                      p.receiptNumber || '',
                    ])
                  )
                }
                className="w-full min-h-[42px] px-3 py-2 rounded-xl bg-white border border-[#EFE5E3] dark:border-[#2E272B] text-xs font-bold hover:bg-[#FAF5F4] dark:hover:bg-white/5 flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <Download className="w-4 h-4" /> Export Payments CSV
              </button>
              <button
                type="button"
                onClick={() =>
                  exportRowsToCsv(
                    `heinfinity-expenses-${todayIso}.csv`,
                    ['Date', 'Category', 'Amount (MMK)', 'Note', 'Receipt URL'],
                    expenses.map((ex) => [ex.date, ex.category, ex.amountMmk, ex.note, ex.receiptUrl || ''])
                  )
                }
                className="w-full min-h-[42px] px-3 py-2 rounded-xl bg-white border border-[#EFE5E3] dark:border-[#2E272B] text-xs font-bold hover:bg-[#FAF5F4] dark:hover:bg-white/5 flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <Download className="w-4 h-4" /> Export Expenses CSV
              </button>
              {isOwner && (
                <button
                  type="button"
                  onClick={() =>
                    exportRowsToCsv(
                      `heinfinity-payroll-${todayIso}.csv`,
                      ['Month', 'Teacher', 'Volunteer', 'Sessions', 'Hours', 'Rate (MMK)', 'Bonus', 'Deduction', 'Net Pay (MMK)', 'Status'],
                      payroll.map((pr) => [
                        pr.month,
                        pr.teacherName,
                        pr.isVolunteer ? 'Yes' : 'No',
                        pr.sessionsCount,
                        pr.totalHours,
                        pr.hourlyRateMmk,
                        pr.bonusMmk,
                        pr.deductionMmk,
                        pr.netPayMmk,
                        pr.status,
                      ])
                    )
                  }
                  className="w-full min-h-[42px] px-3 py-2 rounded-xl bg-white border border-[#EFE5E3] dark:border-[#2E272B] text-xs font-bold hover:bg-[#FAF5F4] dark:hover:bg-white/5 flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <Download className="w-4 h-4" /> Export Payroll CSV
                </button>
              )}
            </div>
          </div>

          {/* Expenses Tracker */}
          <div className="card-hq p-5 space-y-4">
            <h3 className="font-display font-semibold text-lg">School Expenses (MMK)</h3>
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                if (!expNote.trim() || expAmount <= 0) return;
                setBusyId('save_exp');
                try {
                  await onSaveExpense({
                    date: expDate,
                    category: expCategory,
                    amountMmk: expAmount,
                    note: expNote.trim(),
                    receiptUrl: expReceiptUrl.trim(),
                  });
                  setExpNote('');
                  setExpReceiptUrl('');
                  notify(`Expense logged: ${expCategory} · ${formatMmk(expAmount)}`);
                } finally {
                  setBusyId(null);
                }
              }}
              className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2.5 p-3.5 rounded-2xl bg-[#FFF2EC] border border-black/15"
            >
              <input
                type="date"
                value={expDate}
                onChange={(e) => setExpDate(e.target.value)}
                className="input-hq min-h-[44px] text-xs"
                required
              />
              <select
                value={expCategory}
                onChange={(e) => setExpCategory(e.target.value as ExpenseCategory)}
                className="input-hq min-h-[44px] text-xs"
              >
                {EXPENSE_CATEGORIES.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
              <input
                type="number"
                min={1}
                step={500}
                placeholder="Amount (MMK)"
                value={expAmount}
                onChange={(e) => setExpAmount(Number(e.target.value))}
                className="input-hq min-h-[44px] text-xs"
                required
              />
              <input
                type="text"
                placeholder="Note (e.g. Zoom Pro) *"
                value={expNote}
                onChange={(e) => setExpNote(e.target.value)}
                className="input-hq min-h-[44px] text-xs"
                required
              />
              <button
                type="submit"
                disabled={busyId === 'save_exp'}
                className="btn-primary min-h-[44px] text-xs flex items-center justify-center gap-1 cursor-pointer"
              >
                <Plus className="w-4 h-4" /> Add Expense
              </button>
              <input
                type="url"
                placeholder="Receipt link (optional Google Drive URL)"
                value={expReceiptUrl}
                onChange={(e) => setExpReceiptUrl(e.target.value)}
                className="input-hq min-h-[40px] text-xs sm:col-span-2 lg:col-span-5"
              />
            </form>

            <div className="space-y-2">
              {expenses
                .slice()
                .sort((a, b) => b.date.localeCompare(a.date))
                .map((ex) => (
                  <div
                    key={ex.id}
                    className="p-3 rounded-xl border border-black/15 bg-white flex flex-wrap items-center justify-between gap-2 text-xs"
                  >
                    <div>
                      <span className="inline-block px-2 py-0.5 rounded-full bg-[#FFF6E0] dark:bg-[#B7791F]/15 font-bold mr-2">
                        {ex.category}
                      </span>
                      <span className="font-bold">{ex.note}</span>
                      <span className="text-[#6E6468] ml-2">({formatMyanmarDate(ex.date)})</span>
                      {ex.receiptUrl && (
                        <a
                          href={ex.receiptUrl}
                          target="_blank"
                          rel="noreferrer"
                          className="ml-2 text-[#8A1F31] font-bold underline"
                        >
                          Receipt
                        </a>
                      )}
                    </div>
                    <div className="flex items-center gap-2">
                      <span className="font-display font-semibold text-sm text-[#8A1F31]">
                        {formatMmk(ex.amountMmk)}
                      </span>
                      {isOwner && (
                        <button
                          type="button"
                          onClick={async () => {
                            await onDeleteExpense(ex);
                            notify('Expense deleted.');
                          }}
                          className="p-1.5 rounded-lg text-[#C4342D] hover:bg-[#C4342D]/10 cursor-pointer"
                          title="Delete expense"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      )}
                    </div>
                  </div>
                ))}
            </div>
          </div>
        </div>
      )}

      {/* ================================================== */}
      {/* SUB-TAB 4: TEACHER PAYROLL (OWNER ONLY)            */}
      {/* ================================================== */}
      {subTab === 'payroll' && isOwner && (
        <div className="space-y-5">
          {/* Owner Payroll Exclusion Switch (Default OFF) */}
          <div className="card-hq p-4 flex flex-wrap items-center justify-between gap-3 bg-[#FFF2EC]/60 border border-[#8A1F31]/20">
            <div>
              <p className="text-sm font-semibold text-[#1F1A1C]">
                Include owner in payroll
              </p>
              <p className="text-xs text-[#6E6468]">
                Default OFF — excludes the Owner from payroll payouts while still counting all Owner teaching hours in reports below.
              </p>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={includeOwnerInPayroll}
              onClick={async () => {
                const nextVal = !includeOwnerInPayroll;
                await onSaveFinanceSettings({
                  ...financeSettings,
                  includeOwnerInPayroll: nextVal,
                });
                if (!nextVal && ownerUids.has(payTeacherId)) {
                  setPayTeacherId('');
                }
                notify(
                  nextVal
                    ? 'Owner included in payroll generator and payout records.'
                    : 'Owner excluded from payroll (teaching hours still counted in reports).'
                );
              }}
              className={`px-3.5 py-2 rounded-xl text-xs font-bold border transition-colors cursor-pointer ${
                includeOwnerInPayroll
                  ? 'bg-[#8A1F31] text-white border-[#8A1F31]'
                  : 'bg-white text-[#5C5256] border-[#EFE5E3] hover:bg-[#FAF5F4]'
              }`}
            >
              {includeOwnerInPayroll ? 'ON · Owner included' : 'OFF · Owner excluded (Default)'}
            </button>
          </div>

          <form onSubmit={handleGenerateTeacherPayroll} className="card-hq p-5 space-y-4">
            <div>
              <h3 className="font-display font-semibold text-lg">
                Monthly Teacher Payroll Generator (Owner Only)
              </h3>
              <p className="text-xs text-[#6E6468]">
                Automatically pulls teaching sessions &amp; hours from the class schedule for the selected month. Volunteer teachers stay at 0 Ks/hr with all hours logged &amp; recognized.
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
              <div>
                <label className="block text-xs font-bold mb-1">Month</label>
                <input
                  type="month"
                  value={payrollMonth}
                  onChange={(e) => setPayrollMonth(e.target.value)}
                  className="input-hq w-full min-h-[44px]"
                  required
                />
              </div>
              <div>
                <label className="block text-xs font-bold mb-1">Teacher *</label>
                <select
                  value={payTeacherId}
                  onChange={(e) => setPayTeacherId(e.target.value)}
                  className="input-hq w-full min-h-[44px]"
                  required
                >
                  <option value="">Select teacher...</option>
                  {payrollEligibleTeachers.map((t) => {
                    const st = teacherMonthStats.get(t.uid) || { sessionsCount: 0, totalHours: 0 };
                    const label =
                      t.role === 'owner'
                        ? `${t.displayName.replace(/\s*\(Owner\)\s*$/i, '')} (Owner)`
                        : t.displayName;
                    return (
                      <option key={t.uid} value={t.uid}>
                        {label} ({t.isVolunteer ? 'Volunteer 0 Ks/hr' : `${formatMmk(t.hourlyRateMmk || 25000)}/hr`} · {st.totalHours}h)
                      </option>
                    );
                  })}
                </select>
              </div>
              <div>
                <label className="block text-xs font-bold mb-1">Bonus (MMK)</label>
                <input
                  type="number"
                  min={0}
                  step={1000}
                  value={payBonus}
                  onChange={(e) => setPayBonus(Number(e.target.value))}
                  className="input-hq w-full min-h-[44px]"
                />
              </div>
              <div>
                <label className="block text-xs font-bold mb-1">Deduction (MMK)</label>
                <input
                  type="number"
                  min={0}
                  step={1000}
                  value={payDeduction}
                  onChange={(e) => setPayDeduction(Number(e.target.value))}
                  className="input-hq w-full min-h-[44px]"
                />
              </div>
              <div>
                <label className="block text-xs font-bold mb-1">Payout Method</label>
                <input
                  type="text"
                  value={payMethod}
                  onChange={(e) => setPayMethod(e.target.value)}
                  className="input-hq w-full min-h-[44px]"
                />
              </div>
            </div>

            <div className="flex flex-col sm:flex-row gap-3 items-stretch sm:items-center justify-between">
              <input
                type="text"
                placeholder="Note for payslip (optional)..."
                value={payNote}
                onChange={(e) => setPayNote(e.target.value)}
                className="input-hq flex-1 min-h-[44px]"
              />
              <button
                type="submit"
                disabled={busyId === 'gen_payroll'}
                className="btn-primary min-h-[44px] px-6 text-sm flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <Wallet className="w-4 h-4" />
                Save / Calculate Payslip
              </button>
            </div>
          </form>

          {/* Teaching Hours Report — Always Counts Owner Teaching Hours */}
          <div className="card-hq p-5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="font-display font-semibold text-base">
                  Teaching Hours Report ({payrollMonth}) · All Teachers incl. Owner
                </h3>
                <p className="text-xs text-[#6E6468]">
                  Owner teaching hours are always counted in school teaching reports even when excluded from payroll.
                </p>
              </div>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
              {teachers.map((t) => {
                const st = teacherMonthStats.get(t.uid) || { sessionsCount: 0, totalHours: 0 };
                const isOwnerRow = t.role === 'owner';
                return (
                  <div
                    key={t.uid}
                    className="rounded-xl border border-[#EFE5E3] bg-white p-3.5 flex items-center justify-between gap-3"
                  >
                    <div className="min-w-0">
                      <p className="text-sm font-semibold text-[#1F1A1C] truncate">
                        {isOwnerRow
                          ? `${t.displayName.replace(/\s*\(Owner\)\s*$/i, '')} (Owner)`
                          : t.displayName}
                      </p>
                      <p className="text-[11px] text-[#6E6468]">
                        {isOwnerRow && !includeOwnerInPayroll
                          ? 'Excluded from payroll · Hours tracked'
                          : t.isVolunteer
                            ? 'Volunteer · Hours tracked'
                            : 'Included in payroll'}
                      </p>
                    </div>
                    <div className="text-right shrink-0 tabular-nums">
                      <p className="text-base font-bold text-[#8A1F31]">{st.totalHours} hrs</p>
                      <p className="text-[11px] text-[#6E6468]">{st.sessionsCount} sessions</p>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          <div className="card-hq p-5 space-y-3">
            <h3 className="font-display font-semibold text-lg">
              Payroll Records ({visiblePayroll.length})
            </h3>
            {visiblePayroll
              .slice()
              .sort((a, b) => b.month.localeCompare(a.month))
              .map((pr) => (
                <div
                  key={pr.id}
                  className="p-4 rounded-2xl border border-[#EFE5E3] dark:border-[#2E272B] bg-white flex flex-col md:flex-row md:items-center justify-between gap-3"
                >
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono font-semibold text-xs px-2.5 py-0.5 rounded-full bg-[#FFF2EC] border border-[#8A1F31]/30 text-[#8A1F31]">
                        {pr.month}
                      </span>
                      <span className="font-display font-semibold text-base">
                        {pr.teacherName}
                      </span>
                      <StatusChip label={pr.status} />
                      {pr.isVolunteer && (
                        <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-[#FFF6E0] dark:bg-[#B7791F]/15 text-[#1F1A1C]">
                          <HeartHandshake className="w-3.5 h-3.5 text-[#8A1F31]" />
                          Volunteer (0 Ks/hr)
                        </span>
                      )}
                    </div>
                    <p className="text-xs text-[#6E6468]">
                      {pr.sessionsCount} sessions · <strong>{pr.totalHours} hours</strong> · Rate:{' '}
                      {pr.isVolunteer ? '0 Ks/hr' : `${formatMmk(pr.hourlyRateMmk)}/hr`}
                      {pr.bonusMmk > 0 ? ` · Bonus +${formatMmk(pr.bonusMmk)}` : ''}
                      {pr.deductionMmk > 0 ? ` · Deduction -${formatMmk(pr.deductionMmk)}` : ''}
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-display font-semibold text-lg text-[#8A1F31] mr-2">
                      {pr.netPayMmk === 0 ? '0 Ks' : formatMmk(pr.netPayMmk)}
                    </span>
                    <button
                      type="button"
                      onClick={() => setPayslipRecord(pr)}
                      className="btn-secondary min-h-[40px] px-3.5 py-1.5 text-xs flex items-center gap-1 cursor-pointer"
                    >
                      <Printer className="w-3.5 h-3.5" />
                      Payslip PDF
                    </button>
                    {pr.status === 'Unpaid' && (
                      <button
                        type="button"
                        onClick={async () => {
                          await onMarkPayrollPaid(
                            pr,
                            pr.isVolunteer ? 'Volunteer Recognition' : pr.paymentMethod || 'KBZ Bank Transfer'
                          );
                          notify(`Marked ${pr.teacherName} (${pr.month}) as Paid.`);
                        }}
                        className="btn-primary min-h-[40px] px-3.5 py-1.5 text-xs flex items-center gap-1 cursor-pointer"
                      >
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        Mark Paid
                      </button>
                    )}
                  </div>
                </div>
              ))}
          </div>
        </div>
      )}

      {/* ================================================== */}
      {/* SUB-TAB 5: PLANS, COUPONS & PAYMENT SETUP (OWNER)  */}
      {/* ================================================== */}
      {subTab === 'settings' && isOwner && (
        <div className="space-y-5">
          {/* Overdue Soft Lock + Invoice/Receipt Prefix Settings */}
          <div className="card-hq p-5 space-y-4">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 className="font-display font-semibold text-lg flex items-center gap-2">
                  <Lock className="w-5 h-5 text-[#8A1F31]" />
                  Overdue Soft-Lock & Numbering Settings
                </h3>
                <p className="text-xs text-[#6E6468]">
                  When Soft Lock is ON, students with invoices overdue past the grace period see a payment banner; lessons stay visible while quizzes lock until paid.
                </p>
              </div>
              <label className="inline-flex items-center gap-2 font-bold text-sm cursor-pointer">
                <input
                  type="checkbox"
                  checked={settingsDraft.softLockEnabled}
                  onChange={(e) =>
                    setSettingsDraft((s) => ({ ...s, softLockEnabled: e.target.checked }))
                  }
                  className="w-5 h-5 accent-[#8A1F31]"
                />
                <span>{settingsDraft.softLockEnabled ? 'Soft Lock ON' : 'Soft Lock OFF'}</span>
              </label>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className="block text-xs font-bold mb-1">Grace Days After Due Date</label>
                <input
                  type="number"
                  min={0}
                  max={60}
                  value={settingsDraft.softLockGraceDays}
                  onChange={(e) =>
                    setSettingsDraft((s) => ({ ...s, softLockGraceDays: Number(e.target.value) }))
                  }
                  className="input-hq w-full min-h-[44px]"
                />
              </div>
              <div>
                <label className="block text-xs font-bold mb-1">Invoice Number Prefix</label>
                <input
                  type="text"
                  value={settingsDraft.invoicePrefix}
                  onChange={(e) =>
                    setSettingsDraft((s) => ({ ...s, invoicePrefix: e.target.value }))
                  }
                  className="input-hq w-full min-h-[44px]"
                />
              </div>
              <div>
                <label className="block text-xs font-bold mb-1">Receipt Number Prefix</label>
                <input
                  type="text"
                  value={settingsDraft.receiptPrefix}
                  onChange={(e) =>
                    setSettingsDraft((s) => ({ ...s, receiptPrefix: e.target.value }))
                  }
                  className="input-hq w-full min-h-[44px]"
                />
              </div>
            </div>
          </div>

          {/* Myanmar Payment Methods (Toggle ON/OFF + Edit Accounts & QR Links) */}
          <div className="card-hq p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="font-display font-semibold text-lg flex items-center gap-2">
                  <CreditCard className="w-5 h-5 text-[#8A1F31]" />
                  Myanmar Payment Methods (Public Transfer Instructions)
                </h3>
                <p className="text-xs text-[#6E6468]">
                  Switch each wallet or bank transfer on/off and set account name, phone/account number, and optional QR image link. No payment-gateway secrets are stored here.
                </p>
              </div>
              <button
                type="button"
                disabled={busyId === 'save_fin_settings'}
                onClick={async () => {
                  setBusyId('save_fin_settings');
                  try {
                    await onSaveFinanceSettings(settingsDraft);
                    notify('Saved payment methods & soft-lock settings.');
                  } finally {
                    setBusyId(null);
                  }
                }}
                className="btn-primary min-h-[44px] px-5 text-xs cursor-pointer"
              >
                {busyId === 'save_fin_settings' ? 'Saving...' : 'Save Payment Settings'}
              </button>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {settingsDraft.paymentMethods.map((pm, idx) => (
                <div
                  key={pm.id}
                  className={`p-3.5 rounded-2xl border space-y-2 ${
                    pm.enabled
                      ? 'border-[#1B1B1F] bg-[#FFF2EC]/50'
                      : 'border-black/15 bg-black/5 opacity-70'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-display font-semibold text-sm">
                      {pm.name}{' '}
                      <span className="text-[11px] font-normal text-[#6E6468]">({pm.type})</span>
                    </span>
                    <label className="inline-flex items-center gap-1.5 text-xs font-bold cursor-pointer">
                      <input
                        type="checkbox"
                        checked={pm.enabled}
                        onChange={(e) => {
                          const next = [...settingsDraft.paymentMethods];
                          next[idx] = { ...pm, enabled: e.target.checked };
                          setSettingsDraft((s) => ({ ...s, paymentMethods: next }));
                        }}
                        className="w-4 h-4 accent-[#8A1F31]"
                      />
                      {pm.enabled ? 'Enabled' : 'Off'}
                    </label>
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <input
                      type="text"
                      placeholder="Account Name"
                      value={pm.accountName}
                      onChange={(e) => {
                        const next = [...settingsDraft.paymentMethods];
                        next[idx] = { ...pm, accountName: e.target.value };
                        setSettingsDraft((s) => ({ ...s, paymentMethods: next }));
                      }}
                      className="input-hq text-xs min-h-[38px]"
                    />
                    <input
                      type="text"
                      placeholder="Phone / Account #"
                      value={pm.accountNumber}
                      onChange={(e) => {
                        const next = [...settingsDraft.paymentMethods];
                        next[idx] = { ...pm, accountNumber: e.target.value };
                        setSettingsDraft((s) => ({ ...s, paymentMethods: next }));
                      }}
                      className="input-hq text-xs min-h-[38px]"
                    />
                  </div>
                  <input
                    type="url"
                    placeholder="QR image link (optional Google Drive/image URL)"
                    value={pm.qrImageUrl || ''}
                    onChange={(e) => {
                      const next = [...settingsDraft.paymentMethods];
                      next[idx] = { ...pm, qrImageUrl: e.target.value };
                      setSettingsDraft((s) => ({ ...s, paymentMethods: next }));
                    }}
                    className="input-hq w-full text-xs min-h-[38px]"
                  />
                </div>
              ))}
            </div>
          </div>

          {/* Price Plans CRUD */}
          <div className="card-hq p-5 space-y-4">
            <h3 className="font-display font-semibold text-lg">MMK Price Plans ({pricePlans.length})</h3>
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                if (!ppName.trim()) return;
                await onSavePricePlan({
                  name: ppName.trim(),
                  planType: ppType,
                  amountMmk: ppAmount,
                  hoursIncluded: ppHours,
                  installmentParts: ppParts,
                  levelId: ppLevel,
                  description: ppDesc.trim(),
                  active: true,
                });
                setPpName('');
                setPpDesc('');
                notify(`Price plan "${ppName.trim()}" saved.`);
              }}
              className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5 p-3.5 rounded-2xl bg-[#FFF2EC] border border-black/15"
            >
              <input
                type="text"
                placeholder="Plan Name *"
                value={ppName}
                onChange={(e) => setPpName(e.target.value)}
                className="input-hq min-h-[42px] text-xs"
                required
              />
              <select
                value={ppType}
                onChange={(e) => setPpType(e.target.value as PricePlanType)}
                className="input-hq min-h-[42px] text-xs"
              >
                {PLAN_TYPES.map((t) => (
                  <option key={t} value={t}>
                    {t}
                  </option>
                ))}
              </select>
              <input
                type="number"
                min={0}
                step={1000}
                placeholder="Amount (MMK)"
                value={ppAmount}
                onChange={(e) => setPpAmount(Number(e.target.value))}
                className="input-hq min-h-[42px] text-xs"
                required
              />
              <button type="submit" className="btn-primary min-h-[42px] text-xs cursor-pointer">
                + Add Price Plan
              </button>
              <input
                type="number"
                min={0}
                placeholder="Hours (for packages)"
                value={ppHours}
                onChange={(e) => setPpHours(Number(e.target.value))}
                className="input-hq min-h-[40px] text-xs"
              />
              <input
                type="number"
                min={1}
                max={6}
                placeholder="Installment parts"
                value={ppParts}
                onChange={(e) => setPpParts(Number(e.target.value))}
                className="input-hq min-h-[40px] text-xs"
              />
              <input
                type="text"
                placeholder="Level (e.g. B2)"
                value={ppLevel}
                onChange={(e) => setPpLevel(e.target.value)}
                className="input-hq min-h-[40px] text-xs"
              />
              <input
                type="text"
                placeholder="Description"
                value={ppDesc}
                onChange={(e) => setPpDesc(e.target.value)}
                className="input-hq min-h-[40px] text-xs"
              />
            </form>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {pricePlans.map((p) => (
                <div
                  key={p.id}
                  className="p-3.5 rounded-2xl border border-[#EFE5E3] dark:border-[#2E272B] bg-white flex items-start justify-between gap-2"
                >
                  <div>
                    <span className="text-[10px] font-semibold uppercase px-2 py-0.5 rounded-full bg-[#FFF6E0] dark:bg-[#B7791F]/15">
                      {p.planType}
                    </span>
                    <p className="font-display font-semibold text-sm mt-1">{p.name}</p>
                    <p className="text-xs text-[#6E6468]">{p.description}</p>
                    <p className="font-display font-semibold text-base text-[#8A1F31] mt-1">
                      {formatMmk(p.amountMmk)}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={async () => {
                      await onDeletePricePlan(p.id);
                      notify(`Deleted price plan "${p.name}".`);
                    }}
                    className="p-2 text-[#C4342D] hover:bg-[#C4342D]/10 rounded-lg cursor-pointer"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              ))}
            </div>
          </div>

          {/* Discount Rules & Coupons CRUD */}
          <div className="card-hq p-5 space-y-4">
            <h3 className="font-display font-semibold text-lg">
              Discounts & Coupon Codes ({coupons.length})
            </h3>
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                if (!cpCode.trim() || !cpLabel.trim()) return;
                await onSaveCoupon({
                  code: cpCode.trim().toUpperCase(),
                  label: cpLabel.trim(),
                  category: cpCategory,
                  discountType: cpDiscountType,
                  value: cpValue,
                  expiresAt: cpExpiresAt,
                  maxUses: cpMaxUses,
                  active: true,
                });
                setCpCode('');
                setCpLabel('');
                notify(`Coupon "${cpCode.trim().toUpperCase()}" created.`);
              }}
              className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5 p-3.5 rounded-2xl bg-[#FFF2EC] border border-black/15"
            >
              <input
                type="text"
                placeholder="Code (e.g. EARLYBIRD20) *"
                value={cpCode}
                onChange={(e) => setCpCode(e.target.value.toUpperCase())}
                className="input-hq min-h-[42px] text-xs font-mono"
                required
              />
              <input
                type="text"
                placeholder="Label *"
                value={cpLabel}
                onChange={(e) => setCpLabel(e.target.value)}
                className="input-hq min-h-[42px] text-xs"
                required
              />
              <select
                value={cpCategory}
                onChange={(e) => setCpCategory(e.target.value as DiscountCategory)}
                className="input-hq min-h-[42px] text-xs"
              >
                {DISCOUNT_CATEGORIES.map((cat) => (
                  <option key={cat} value={cat}>
                    {cat}
                  </option>
                ))}
              </select>
              <button type="submit" className="btn-primary min-h-[42px] text-xs cursor-pointer">
                + Add Coupon
              </button>
              <select
                value={cpDiscountType}
                onChange={(e) => setCpDiscountType(e.target.value as 'percent' | 'fixed_mmk')}
                className="input-hq min-h-[40px] text-xs"
              >
                <option value="percent">Percent (%)</option>
                <option value="fixed_mmk">Fixed MMK (Ks)</option>
              </select>
              <input
                type="number"
                min={1}
                placeholder="Value (% or MMK)"
                value={cpValue}
                onChange={(e) => setCpValue(Number(e.target.value))}
                className="input-hq min-h-[40px] text-xs"
                required
              />
              <input
                type="date"
                value={cpExpiresAt}
                onChange={(e) => setCpExpiresAt(e.target.value)}
                className="input-hq min-h-[40px] text-xs"
              />
              <input
                type="number"
                min={1}
                placeholder="Max uses"
                value={cpMaxUses}
                onChange={(e) => setCpMaxUses(Number(e.target.value))}
                className="input-hq min-h-[40px] text-xs"
              />
            </form>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {coupons.map((c) => (
                <div
                  key={c.id}
                  className="p-3.5 rounded-2xl border border-[#EFE5E3] dark:border-[#2E272B] bg-white flex items-start justify-between gap-2 text-xs"
                >
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="font-mono font-semibold text-sm text-[#8A1F31]">
                        {c.code}
                      </span>
                      <span className="px-2 py-0.5 rounded-full bg-[#FFF2EC] border border-[#8A1F31]/30 font-bold">
                        {c.category}
                      </span>
                    </div>
                    <p className="font-bold mt-1">{c.label}</p>
                    <p className="text-[#6E6468] mt-0.5">
                      Value:{' '}
                      <strong>
                        {c.discountType === 'percent' ? `${c.value}%` : formatMmk(c.value)}
                      </strong>{' '}
                      · Used: {c.usedCount}/{c.maxUses || '∞'}
                      {c.expiresAt ? ` · Expires: ${formatMyanmarDate(c.expiresAt)}` : ''}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={async () => {
                      await onDeleteCoupon(c.id);
                      notify(`Deleted coupon "${c.code}".`);
                    }}
                    className="p-2 text-[#C4342D] hover:bg-[#C4342D]/10 rounded-lg cursor-pointer"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              ))}
            </div>
          </div>

          <div className="p-4 rounded-2xl bg-[#1B1B1F] text-white text-xs flex items-start gap-3">
            <ShieldAlert className="w-5 h-5 text-[#FFD23F] shrink-0 mt-0.5" />
            <div>
              <p className="font-display font-semibold text-sm text-[#FFD23F]">
                Gateway Security Architecture
              </p>
              <p className="text-white/80 mt-0.5">
                Zero payment-gateway API keys or merchant secrets exist in this frontend. Payment proofs are verified manually against your real Myanmar bank/wallet apps, and the `payments` schema already includes extensible `gatewayProvider` &amp; `gatewayRef` fields for future server-side Cloud Functions integration.
              </p>
            </div>
          </div>
        </div>
      )}

      {/* Refund / Store Credit Modal */}
      {refundTarget && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="w-full max-w-md bg-white rounded-2xl border border-[#EFE5E3] dark:border-[#2E272B] shadow-[0_16px_44px_rgba(31,26,28,0.14)] p-5 space-y-4">
            <h3 className="font-display font-semibold text-lg flex items-center gap-2">
              <AlertTriangle className="w-5 h-5 text-[#8A1F31]" />
              Record Refund — {refundTarget.invoiceNumber}
            </h3>
            <p className="text-xs text-[#6E6468]">
              Student: <strong>{refundTarget.studentName}</strong> · Paid:{' '}
              <strong>{formatMmk(refundTarget.paidAmountMmk)}</strong>
            </p>
            <div className="space-y-3">
              <div>
                <label className="block text-xs font-bold mb-1">Refund Amount (MMK)</label>
                <input
                  type="number"
                  min={1}
                  max={refundTarget.paidAmountMmk}
                  value={refundAmount}
                  onChange={(e) => setRefundAmount(Number(e.target.value))}
                  className="input-hq w-full min-h-[44px]"
                />
              </div>
              <label className="flex items-center gap-2 text-xs font-bold p-3 rounded-xl bg-[#FFF2EC] border border-[#8A1F31]/30 cursor-pointer">
                <input
                  type="checkbox"
                  checked={refundAsCredit}
                  onChange={(e) => setRefundAsCredit(e.target.checked)}
                  className="w-4 h-4 accent-[#8A1F31]"
                />
                <span>Issue as Store Credit (reusable on next invoice)</span>
              </label>
              {!refundAsCredit && (
                <div>
                  <label className="block text-xs font-bold mb-1">Refund Method</label>
                  <select
                    value={refundMethod}
                    onChange={(e) => setRefundMethod(e.target.value)}
                    className="input-hq w-full min-h-[44px]"
                  >
                    <option value="KBZPay">KBZPay</option>
                    <option value="WavePay">WavePay</option>
                    <option value="AYA Pay">AYA Pay</option>
                    <option value="Bank Transfer">Bank Transfer</option>
                  </select>
                </div>
              )}
              <div>
                <label className="block text-xs font-bold mb-1">Reason *</label>
                <input
                  type="text"
                  placeholder="e.g. Student switched cohort / schedule conflict"
                  value={refundReason}
                  onChange={(e) => setRefundReason(e.target.value)}
                  className="input-hq w-full min-h-[44px]"
                  required
                />
              </div>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setRefundTarget(null)}
                className="min-h-[42px] px-4 rounded-xl border border-[#EFE5E3] dark:border-[#2E272B] text-xs font-bold cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={async () => {
                  if (!refundReason.trim() || refundAmount <= 0) return;
                  await onRecordRefund({
                    invoice: refundTarget,
                    amountMmk: refundAmount,
                    method: refundMethod,
                    reason: refundReason.trim(),
                    issuedAsCredit: refundAsCredit,
                  });
                  setRefundTarget(null);
                  notify(
                    `Recorded ${formatMmk(refundAmount)} refund${refundAsCredit ? ' + active store credit' : ''}.`
                  );
                }}
                className="btn-primary min-h-[42px] px-5 text-xs cursor-pointer"
              >
                Confirm Refund
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Record Payment / Mark as Paid Modal */}
      {recordPayTarget && onRecordStaffPayment && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto">
          <div className="w-full max-w-lg bg-white rounded-2xl border border-[#EFE5E3] shadow-2xl p-5 space-y-4">
            <div className="flex items-center justify-between gap-2">
              <h3 className="font-display font-semibold text-lg flex items-center gap-2 text-[#8A1F31]">
                <CheckCircle2 className="w-5 h-5" />
                Record Payment / Mark as Paid — {recordPayTarget.invoiceNumber}
              </h3>
              <button
                type="button"
                onClick={() => setRecordPayTarget(null)}
                className="p-1.5 rounded-lg hover:bg-black/5 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <p className="text-xs text-[#6E6468]">
              Student: <strong>{recordPayTarget.studentName}</strong> · Balance Due:{' '}
              <strong className="text-[#8A1F31]">
                {formatMmk(Math.max(0, recordPayTarget.totalMmk - recordPayTarget.paidAmountMmk))}
              </strong>
            </p>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-bold mb-1">Amount received (MMK) *</label>
                <input
                  type="number"
                  min={1}
                  max={Math.max(1, recordPayTarget.totalMmk - recordPayTarget.paidAmountMmk)}
                  value={recPayAmountMmk}
                  onChange={(e) => setRecPayAmountMmk(Number(e.target.value))}
                  className="input-hq w-full min-h-[42px] font-mono"
                />
              </div>
              <div>
                <label className="block text-xs font-bold mb-1">Payment method *</label>
                <select
                  value={recPayMethod}
                  onChange={(e) => setRecPayMethod(e.target.value as PaymentMethod)}
                  className="input-hq w-full min-h-[42px]"
                >
                  {STAFF_PAYMENT_METHOD_OPTIONS.map((m) => (
                    <option key={m} value={m}>
                      {m}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-bold mb-1">Payment date (MMT) *</label>
                <input
                  type="date"
                  value={recPayDate}
                  onChange={(e) => setRecPayDate(e.target.value)}
                  className="input-hq w-full min-h-[42px]"
                />
              </div>
              <div>
                <label className="block text-xs font-bold mb-1">Transaction ID (optional)</label>
                <input
                  type="text"
                  placeholder={recPayMethod === 'Cash' ? 'Not needed for cash' : 'Optional ref #'}
                  value={recPayTxId}
                  onChange={(e) => setRecPayTxId(e.target.value)}
                  className="input-hq w-full min-h-[42px] font-mono"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-bold mb-1">
                Upload screenshot / receipt (Image or PDF, max 5 MB, multiple files allowed)
              </label>
              <label
                onDragOver={(e) => e.preventDefault()}
                onDrop={(e) => {
                  e.preventDefault();
                  validateAndAddProofFiles(
                    e.dataTransfer.files,
                    recPayFiles,
                    setRecPayFiles,
                    setRecPayFileError
                  );
                }}
                className="flex items-center justify-center gap-2 px-4 py-3 rounded-xl border-2 border-dashed border-[#8A1F31]/35 bg-[#FFF2EC]/50 hover:bg-[#FFF2EC] cursor-pointer text-xs font-semibold text-[#8A1F31]"
              >
                <Upload className="w-4 h-4 shrink-0" />
                <span>Drag &amp; drop or tap to attach screenshot / PDF</span>
                <input
                  type="file"
                  accept="image/*,application/pdf"
                  multiple
                  className="hidden"
                  onChange={(e) => {
                    validateAndAddProofFiles(
                      e.target.files,
                      recPayFiles,
                      setRecPayFiles,
                      setRecPayFileError
                    );
                    e.target.value = '';
                  }}
                />
              </label>
              {recPayFileError && (
                <p className="text-xs text-[#C4342D] font-semibold mt-1">{recPayFileError}</p>
              )}
              {recPayFiles.length > 0 && (
                <div className="flex flex-wrap gap-2 mt-2">
                  {recPayFiles.map((f, idx) => (
                    <div
                      key={`${f.name}-${idx}`}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-[#FFF2EC] border border-black/15 text-xs"
                    >
                      <span className="max-w-[180px] truncate">{f.name}</span>
                      <button
                        type="button"
                        onClick={() =>
                          setRecPayFiles((prev) => prev.filter((_, i) => i !== idx))
                        }
                        className="text-[#C4342D] cursor-pointer"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div>
              <label className="block text-xs font-bold mb-1">Note (optional)</label>
              <input
                type="text"
                placeholder='e.g. "Paid by mother via KBZPay"'
                value={recPayNote}
                onChange={(e) => setRecPayNote(e.target.value)}
                className="input-hq w-full min-h-[42px]"
              />
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setRecordPayTarget(null)}
                className="min-h-[42px] px-4 rounded-xl border border-black/20 text-xs font-bold cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={busyId === 'rec_staff_pay' || recPayAmountMmk <= 0}
                onClick={async () => {
                  setBusyId('rec_staff_pay');
                  try {
                    let uploadedUrls: string[] = [];
                    if (recPayFiles.length > 0) {
                      uploadedUrls = await uploadPaymentProofFiles(
                        recPayFiles,
                        recordPayTarget.studentId,
                        recordPayTarget.id
                      );
                    }
                    await onRecordStaffPayment({
                      invoice: recordPayTarget,
                      amountMmk: recPayAmountMmk,
                      method: recPayMethod,
                      paymentDate: recPayDate || todayIso,
                      transactionId: recPayTxId.trim() || undefined,
                      proofUrls: uploadedUrls,
                      notes: recPayNote.trim() || undefined,
                    });
                    setRecordPayTarget(null);
                  } catch (err) {
                    notify(err instanceof Error ? err.message : 'Failed to record payment.');
                  } finally {
                    setBusyId(null);
                  }
                }}
                className="btn-primary min-h-[42px] px-5 text-xs cursor-pointer"
              >
                {busyId === 'rec_staff_pay' ? 'Recording...' : 'Record payment & issue receipt'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Owner Undo Payment Modal */}
      {undoPayTarget && onUndoPayment && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="w-full max-w-md bg-white rounded-2xl border border-[#EFE5E3] shadow-2xl p-5 space-y-4">
            <h3 className="font-display font-semibold text-lg text-[#C4342D] flex items-center gap-2">
              <AlertTriangle className="w-5 h-5" />
              Undo Payment — {undoPayTarget.invoice.invoiceNumber}
            </h3>
            <p className="text-xs text-[#6E6468]">
              This will reverse <strong>{formatMmk(undoPayTarget.payment.amountMmk)}</strong>, mark receipt{' '}
              <strong>{undoPayTarget.payment.receiptNumber || undoPayTarget.invoice.receiptNumber}</strong> as{' '}
              <strong>VOID</strong> (never deleted), and log your reason in the Audit Log.
            </p>
            <div>
              <label className="block text-xs font-bold mb-1">Reason for undoing payment *</label>
              <input
                type="text"
                placeholder="e.g. Recorded on wrong student invoice"
                value={undoReason}
                onChange={(e) => setUndoReason(e.target.value)}
                className="input-hq w-full min-h-[42px]"
                required
              />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setUndoPayTarget(null)}
                className="min-h-[42px] px-4 rounded-xl border border-black/20 text-xs font-bold cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={!undoReason.trim() || busyId === 'undo_pay'}
                onClick={async () => {
                  if (!undoReason.trim()) return;
                  setBusyId('undo_pay');
                  try {
                    await onUndoPayment({
                      payment: undoPayTarget.payment,
                      invoice: undoPayTarget.invoice,
                      reason: undoReason.trim(),
                    });
                    setUndoPayTarget(null);
                  } finally {
                    setBusyId(null);
                  }
                }}
                className="min-h-[42px] px-5 rounded-xl bg-[#C4342D] text-white text-xs font-bold cursor-pointer disabled:opacity-50"
              >
                {busyId === 'undo_pay' ? 'Voiding...' : 'Undo payment & mark receipt VOID'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Full-size Screenshot / PDF Lightbox */}
      {lightboxUrl && (
        <div
          className="fixed inset-0 z-50 bg-black/75 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={() => setLightboxUrl(null)}
        >
          <div
            className="max-w-3xl w-full bg-white rounded-2xl p-4 space-y-3"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold text-[#8A1F31]">Payment Screenshot / Receipt</span>
              <div className="flex items-center gap-2">
                <a
                  href={lightboxUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="text-xs font-bold text-[#8A1F31] underline flex items-center gap-1"
                >
                  <ExternalLink className="w-3.5 h-3.5" /> Open in new tab
                </a>
                <button
                  type="button"
                  onClick={() => setLightboxUrl(null)}
                  className="p-1 rounded-lg hover:bg-black/10 cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>
            {lightboxUrl.toLowerCase().includes('.pdf') ? (
              <iframe
                src={lightboxUrl}
                title="Payment PDF Proof"
                className="w-full h-[70vh] rounded-xl border"
              />
            ) : (
              <img
                src={lightboxUrl}
                alt="Payment screenshot"
                className="max-h-[75vh] mx-auto rounded-xl object-contain"
              />
            )}
          </div>
        </div>
      )}

      {/* Printable Receipt Modal */}
      {receiptInvoice && (
        <PrintableReceipt
          invoice={receiptInvoice}
          payments={payments}
          onClose={() => setReceiptInvoice(null)}
        />
      )}

      {/* Printable Payslip Modal */}
      {payslipRecord && (
        <PrintablePayslip
          record={payslipRecord}
          onClose={() => setPayslipRecord(null)}
        />
      )}
    </div>
  );
};
