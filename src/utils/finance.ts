import { getDownloadURL, ref, uploadBytes } from 'firebase/storage';
import { storage } from '../firebase/config';
import { uploadFileToFirestoreChunks } from './firestoreAssetStorage';
import {
  Coupon,
  FinanceSettings,
  Invoice,
  InvoiceStatus,
  PaymentMethodConfig,
} from '../types/hq';
import { formatMmk, getMyanmarTodayIso } from './myanmar';

export const DEFAULT_PAYMENT_METHODS: PaymentMethodConfig[] = [
  {
    id: 'kbzpay',
    name: 'KBZPay',
    type: 'Mobile Wallet',
    accountName: 'Hein Tay Za (Heinfinity English)',
    accountNumber: '09-988-265-078',
    qrImageUrl: '',
    enabled: true,
    instructions: 'Include student full name in the KBZPay note before taking a screenshot.',
  },
  {
    id: 'wavepay',
    name: 'WavePay',
    type: 'Mobile Wallet',
    accountName: 'Hein Tay Za',
    accountNumber: '09-988-265-078',
    qrImageUrl: '',
    enabled: true,
    instructions: 'Send via WavePay transfer and save the 10-digit transaction ID.',
  },
  {
    id: 'ayapay',
    name: 'AYA Pay',
    type: 'Mobile Wallet',
    accountName: 'Hein Tay Za',
    accountNumber: '09-988-265-078',
    qrImageUrl: '',
    enabled: true,
    instructions: 'Upload clear screenshot showing Transaction Ref & MMK amount.',
  },
  {
    id: 'cbpay',
    name: 'CB Pay',
    type: 'Mobile Wallet',
    accountName: 'Hein Tay Za',
    accountNumber: '09-988-265-078',
    qrImageUrl: '',
    enabled: true,
  },
  {
    id: 'uabpay',
    name: 'UAB Pay',
    type: 'Mobile Wallet',
    accountName: 'Hein Tay Za',
    accountNumber: '09-988-265-078',
    qrImageUrl: '',
    enabled: false,
  },
  {
    id: 'kbz_bank',
    name: 'KBZ Bank Transfer',
    type: 'Bank Transfer',
    accountName: 'Hein Tay Za',
    accountNumber: '0343-0103-4029-88201',
    qrImageUrl: '',
    enabled: true,
    instructions: 'Special Account / Mobile Banking transfer.',
  },
  {
    id: 'aya_bank',
    name: 'AYA Bank Transfer',
    type: 'Bank Transfer',
    accountName: 'Hein Tay Za',
    accountNumber: '4001-2209-8826-5078',
    qrImageUrl: '',
    enabled: true,
  },
  {
    id: 'cb_bank',
    name: 'CB Bank Transfer',
    type: 'Bank Transfer',
    accountName: 'Hein Tay Za',
    accountNumber: '0086-6005-0001-9882',
    qrImageUrl: '',
    enabled: false,
  },
  {
    id: 'yoma_bank',
    name: 'Yoma Bank Transfer',
    type: 'Bank Transfer',
    accountName: 'Hein Tay Za',
    accountNumber: '0042-1198-8265-0781',
    qrImageUrl: '',
    enabled: false,
  },
];

export const STAFF_PAYMENT_METHOD_OPTIONS = [
  'KBZPay',
  'WavePay',
  'AYA Pay',
  'CB Pay',
  'UAB Pay',
  'Bank transfer',
  'Cash',
  'Other',
] as const;

export const DEFAULT_FINANCE_SETTINGS: FinanceSettings = {
  paymentMethods: DEFAULT_PAYMENT_METHODS,
  softLockEnabled: true,
  softLockGraceDays: 5,
  invoicePrefix: 'HE-2026',
  receiptPrefix: 'RC-2026',
  telegramAdminHandle: 'https://t.me/+959988265078',
};

export function generateNextInvoiceNumber(existing: Invoice[], prefix = 'HE-2026'): string {
  let maxNum = 0;
  for (const inv of existing) {
    const match = inv.invoiceNumber.match(/(\d+)$/);
    if (match) {
      const n = parseInt(match[1], 10);
      if (n > maxNum) maxNum = n;
    }
  }
  return `${prefix}-${String(maxNum + 1).padStart(4, '0')}`;
}

export function generateNextReceiptNumber(existing: Invoice[], prefix = 'RC-2026'): string {
  let maxNum = 0;
  for (const inv of existing) {
    if (!inv.receiptNumber) continue;
    const match = inv.receiptNumber.match(/(\d+)$/);
    if (match) {
      const n = parseInt(match[1], 10);
      if (n > maxNum) maxNum = n;
    }
  }
  const normalizedPrefix = prefix === 'HE-REC-2026' ? 'RC-2026' : (prefix || 'RC-2026');
  return `${normalizedPrefix}-${String(maxNum + 1).padStart(4, '0')}`;
}

export function daysBetweenIso(fromIso: string, toIso: string): number {
  const a = new Date(`${fromIso.slice(0, 10)}T00:00:00+06:30`).getTime();
  const b = new Date(`${toIso.slice(0, 10)}T00:00:00+06:30`).getTime();
  if (Number.isNaN(a) || Number.isNaN(b)) return 0;
  return Math.round((b - a) / (1000 * 60 * 60 * 24));
}

export function getEffectiveInvoiceStatus(inv: Invoice, todayIso = getMyanmarTodayIso()): InvoiceStatus {
  if (
    inv.status === 'Paid' ||
    inv.status === 'Refunded' ||
    inv.status === 'Cancelled' ||
    inv.status === 'Proof submitted'
  ) {
    return inv.status;
  }
  if (inv.dueDate && daysBetweenIso(inv.dueDate, todayIso) > 0 && inv.paidAmountMmk < inv.totalMmk) {
    return 'Overdue';
  }
  return inv.status;
}

export function getInvoiceDaysOverdue(inv: Invoice, todayIso = getMyanmarTodayIso()): number {
  const effective = getEffectiveInvoiceStatus(inv, todayIso);
  if (effective !== 'Overdue') return 0;
  return Math.max(0, daysBetweenIso(inv.dueDate, todayIso));
}

/**
 * Returns reminder state per Section J:
 * - 'due_soon' when 1 to 3 days before dueDate
 * - 'due_today' when dueDate === today
 * - 'overdue' when past dueDate
 */
export function getInvoiceReminderType(
  inv: Invoice,
  todayIso = getMyanmarTodayIso()
): 'due_soon' | 'due_today' | 'overdue' | null {
  if (inv.status === 'Paid' || inv.status === 'Refunded' || inv.status === 'Cancelled' || inv.status === 'Proof submitted') {
    return null;
  }
  const diff = daysBetweenIso(todayIso, inv.dueDate); // positive = days remaining
  if (diff < 0) return 'overdue';
  if (diff === 0) return 'due_today';
  if (diff <= 3) return 'due_soon';
  return null;
}

export function evaluateStudentSoftLock(
  studentInvoices: Invoice[],
  settings: FinanceSettings,
  todayIso = getMyanmarTodayIso()
): { locked: boolean; overdueInvoices: Invoice[]; maxDaysOverdue: number } {
  const overdueInvoices = studentInvoices.filter(
    (inv) => getEffectiveInvoiceStatus(inv, todayIso) === 'Overdue'
  );
  const maxDaysOverdue = overdueInvoices.reduce(
    (max, inv) => Math.max(max, getInvoiceDaysOverdue(inv, todayIso)),
    0
  );
  const grace = Math.max(0, Number(settings.softLockGraceDays) || 0);
  const locked = Boolean(settings.softLockEnabled && overdueInvoices.length > 0 && maxDaysOverdue >= grace);
  return { locked, overdueInvoices, maxDaysOverdue };
}

export function computeCouponDiscount(
  subtotalMmk: number,
  coupon?: Coupon | null,
  todayIso = getMyanmarTodayIso()
): { valid: boolean; discountMmk: number; reason?: string } {
  if (!coupon) return { valid: false, discountMmk: 0, reason: 'No coupon selected' };
  if (!coupon.active) return { valid: false, discountMmk: 0, reason: 'Coupon is disabled' };
  if (coupon.expiresAt && daysBetweenIso(coupon.expiresAt, todayIso) > 0) {
    return { valid: false, discountMmk: 0, reason: `Expired on ${coupon.expiresAt}` };
  }
  if (coupon.maxUses > 0 && coupon.usedCount >= coupon.maxUses) {
    return { valid: false, discountMmk: 0, reason: 'Usage limit reached' };
  }
  const raw =
    coupon.discountType === 'percent'
      ? Math.round((subtotalMmk * Math.min(100, Math.max(0, coupon.value))) / 100)
      : Math.round(Math.max(0, coupon.value));
  return { valid: true, discountMmk: Math.min(subtotalMmk, raw) };
}

export function buildPaymentReminderText(inv: Invoice): string {
  const balance = Math.max(0, inv.totalMmk - inv.paidAmountMmk);
  return (
    `Mingalaba ${inv.studentName}! Friendly reminder from Heinfinity English: ` +
    `Invoice ${inv.invoiceNumber} for ${inv.className || inv.courseTitle || 'your class'} ` +
    `(${formatMmk(balance)} remaining) is due on ${inv.dueDate}. ` +
    `Please upload your payment screenshot inside Heinfinity English once transferred. Thank you! — Teacher Hein`
  );
}

export function buildTelegramShareUrl(text: string, phoneOrHandle?: string): string {
  const encoded = encodeURIComponent(text);
  if (phoneOrHandle) {
    const clean = phoneOrHandle.trim();
    if (clean.startsWith('@')) {
      return `https://t.me/${clean.slice(1)}?text=${encoded}`;
    }
    const digits = clean.replace(/[^0-9]/g, '');
    if (digits.length >= 7) {
      const intl = digits.startsWith('09') ? `95${digits.slice(1)}` : digits;
      return `https://t.me/+${intl}?text=${encoded}`;
    }
  }
  return `https://t.me/share/url?url=${encodeURIComponent('https://heinfinityenglish.com')}&text=${encoded}`;
}

export function exportRowsToCsv(filename: string, headers: string[], rows: (string | number | undefined)[][]): void {
  const escapeCell = (val: string | number | undefined) => {
    const str = val === undefined || val === null ? '' : String(val);
    if (/[",\n]/.test(str)) {
      return `"${str.replace(/"/g, '""')}"`;
    }
    return str;
  };
  const csv = [
    headers.map(escapeCell).join(','),
    ...rows.map((r) => r.map(escapeCell).join(',')),
  ].join('\n');

  const blob = new Blob(['\uFEFF' + csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

/**
 * Compresses an uploaded screenshot image file in-browser so it safely fits inside
 * Firestore's 1MB document limit (max ~150KB JPEG thumbnail) without requiring Firebase Storage.
 */
export function compressImageFileToDataUrl(file: File, maxWidth = 900, quality = 0.72): Promise<string> {
  return new Promise((resolve, reject) => {
    if (!file.type.startsWith('image/')) {
      reject(new Error('Please select an image file (PNG or JPG) or paste a Google Drive link.'));
      return;
    }
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Failed to read image file.'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('Invalid image file.'));
      img.onload = () => {
        const scale = Math.min(1, maxWidth / Math.max(1, img.width));
        const width = Math.round(img.width * scale);
        const height = Math.round(img.height * scale);
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          reject(new Error('Canvas not supported.'));
          return;
        }
        ctx.drawImage(img, 0, 0, width, height);
        const dataUrl = canvas.toDataURL('image/jpeg', quality);
        if (dataUrl.length > 190000) {
          resolve(canvas.toDataURL('image/jpeg', 0.48));
        } else {
          resolve(dataUrl);
        }
      };
      img.src = String(reader.result);
    };
    reader.readAsDataURL(file);
  });
}

function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Failed to read file.'));
    reader.onload = () => resolve(String(reader.result));
    reader.readAsDataURL(file);
  });
}

/**
 * Validates and uploads an image or PDF payment receipt (max 5 MB) to Firebase Storage
 * at payments/{studentId}/{paymentId}/{filename}, returning the download URL.
 * If the Storage bucket is unreachable in a preview/sandbox environment, gracefully falls
 * back to a compressed image thumbnail or bounded PDF data URL so the user's upload succeeds.
 */
export async function uploadPaymentProofFile(
  fileOrObj:
    | File
    | {
        file: File;
        invoiceId?: string;
        studentId?: string;
        paymentId?: string;
      },
  studentIdArg?: string,
  paymentIdArg?: string
): Promise<string> {
  const file = fileOrObj instanceof File ? fileOrObj : fileOrObj.file;
  const studentId =
    fileOrObj instanceof File ? studentIdArg || 'student' : fileOrObj.studentId || 'student';
  const paymentId =
    fileOrObj instanceof File
      ? paymentIdArg || 'payment'
      : fileOrObj.paymentId || fileOrObj.invoiceId || 'payment';
  const MAX_BYTES = 5 * 1024 * 1024; // 5 MB
  if (file.size > MAX_BYTES) {
    throw new Error(`File "${file.name}" is larger than 5 MB. Please choose a file under 5 MB.`);
  }
  const isImage = file.type.startsWith('image/');
  const isPdf = file.type === 'application/pdf' || file.name.toLowerCase().endsWith('.pdf');
  if (!isImage && !isPdf) {
    throw new Error(`File "${file.name}" must be an image (JPG, PNG, WEBP) or PDF.`);
  }

  const safeName = file.name.replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 80) || 'receipt';
  const storagePath = `payments/${studentId}/${paymentId}/${Date.now()}_${safeName}`;

  try {
    const storageRef = ref(storage, storagePath);
    const uploadTaskPromise = uploadBytes(storageRef, file, {
      contentType: file.type || (isPdf ? 'application/pdf' : 'image/jpeg'),
    });
    const timeoutPromise = new Promise<never>((_, reject) =>
      setTimeout(() => reject(new Error('Storage upload timeout')), 4500)
    );
    const snapshot = await Promise.race([uploadTaskPromise, timeoutPromise]);
    const downloadUrl = await getDownloadURL(snapshot.ref);
    return downloadUrl;
  } catch {
    // Graceful fallback if Firebase Storage bucket rules/CORS are not active in sandbox preview
    if (isImage) {
      return compressImageFileToDataUrl(file, 820, 0.65);
    }
    const pdfDataUrl = await readFileAsDataUrl(file);
    if (pdfDataUrl.length <= 160000) {
      return pdfDataUrl;
    }
    const uploaded = await uploadFileToFirestoreChunks({
      file,
      classId: paymentId,
      scope: 'payment_proof',
    });
    return uploaded.url;
  }
}

export async function uploadPaymentProofFiles(
  filesOrParams:
    | File[]
    | {
        files: File[];
        studentId: string;
        paymentId?: string;
        invoiceId?: string;
      },
  studentIdArg?: string,
  paymentIdArg?: string
): Promise<string[]> {
  const files = Array.isArray(filesOrParams) ? filesOrParams : filesOrParams.files;
  const studentId = Array.isArray(filesOrParams)
    ? studentIdArg || 'student'
    : filesOrParams.studentId || 'student';
  const paymentId = Array.isArray(filesOrParams)
    ? paymentIdArg || 'payment'
    : filesOrParams.paymentId || filesOrParams.invoiceId || 'payment';

  const urls: string[] = [];
  for (const file of (files || []).slice(0, 6)) {
    const url = await uploadPaymentProofFile(file, studentId, paymentId);
    urls.push(url);
  }
  return urls;
}


