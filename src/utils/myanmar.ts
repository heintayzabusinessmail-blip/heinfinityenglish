import { getActiveLanguage, toMyanmarDigits } from '../i18n';

export const OWNER_EMAIL = 'heintayzabusinessmail@gmail.com';
export const TEACHER_HEIN_AVATAR = '/assets/aistudio/IMG_9076_e1f7626e.jpeg';
export const MYANMAR_TIMEZONE = 'Asia/Yangon';

const MY_MONTHS = [
  'ဇန်နဝါရီ',
  'ဖေဖော်ဝါရီ',
  'မတ်',
  'ဧပြီ',
  'မေ',
  'ဇွန်',
  'ဇူလိုင်',
  'ဩဂုတ်',
  'စက်တင်ဘာ',
  'အောက်တိုဘာ',
  'နိုဝင်ဘာ',
  'ဒီဇင်ဘာ',
];

export const MYANMAR_CITIES = [
  'Yangon',
  'Mandalay',
  'Naypyidaw',
  'Taunggyi',
  'Mawlamyine',
  'Bago',
  'Pathein',
  'Pyin Oo Lwin',
  'Monywa',
  'Magway',
  'Myitkyina',
  'Dawei',
  'Kalaw',
  'Hpa-An',
];

export function formatMmk(amount: number): string {
  const isMy = getActiveLanguage() === 'my';
  if (!Number.isFinite(amount) || amount <= 0) {
    return isMy ? `${toMyanmarDigits('0')} ကျပ်` : '0 MMK';
  }
  const formattedNum = Math.round(amount).toLocaleString('en-US');
  if (isMy) {
    return `${toMyanmarDigits(formattedNum)} ကျပ်`;
  }
  return `${formattedNum} MMK`;
}

export function getMyanmarTodayIso(): string {
  const formatter = new Intl.DateTimeFormat('en-CA', {
    timeZone: MYANMAR_TIMEZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  });
  return formatter.format(new Date());
}

export function formatMyanmarDate(iso?: string | null, timeZone = MYANMAR_TIMEZONE): string {
  if (!iso) return '—';
  const trimmed = iso.trim();
  if (!trimmed) return '—';
  const normalized = /^\d{4}-\d{2}-\d{2}$/.test(trimmed)
    ? `${trimmed}T00:00:00+06:30`
    : trimmed;
  const date = new Date(normalized);
  if (Number.isNaN(date.getTime())) return trimmed;
  if (getActiveLanguage() === 'my') {
    const parts = new Intl.DateTimeFormat('en-US', {
      timeZone,
      day: 'numeric',
      month: 'numeric',
      year: 'numeric',
    }).formatToParts(date);
    const day = parts.find((p) => p.type === 'day')?.value || '';
    const monthIdx = Math.max(0, Math.min(11, Number(parts.find((p) => p.type === 'month')?.value || '1') - 1));
    const year = parts.find((p) => p.type === 'year')?.value || '';
    return toMyanmarDigits(`${year} ခုနှစ် ${MY_MONTHS[monthIdx]} ${day} ရက်`);
  }
  return new Intl.DateTimeFormat('en-GB', {
    timeZone,
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  }).format(date);
}

export function formatMyanmarDateTime(iso?: string | null, timeZone = MYANMAR_TIMEZONE): string {
  if (!iso) return '—';
  const trimmed = iso.trim();
  if (!trimmed) return '—';
  const date = new Date(trimmed);
  if (Number.isNaN(date.getTime())) return trimmed;
  if (getActiveLanguage() === 'my') {
    const parts = new Intl.DateTimeFormat('en-US', {
      timeZone,
      day: 'numeric',
      month: 'numeric',
      year: 'numeric',
      hour: 'numeric',
      minute: '2-digit',
      hour12: true,
    }).formatToParts(date);
    const day = parts.find((p) => p.type === 'day')?.value || '';
    const monthIdx = Math.max(0, Math.min(11, Number(parts.find((p) => p.type === 'month')?.value || '1') - 1));
    const year = parts.find((p) => p.type === 'year')?.value || '';
    const hour = parts.find((p) => p.type === 'hour')?.value || '';
    const minute = parts.find((p) => p.type === 'minute')?.value || '00';
    const dayPeriod = (parts.find((p) => p.type === 'dayPeriod')?.value || '').toUpperCase();
    const myPeriod = dayPeriod === 'PM' ? 'ညနေ' : 'နံနက်';
    return toMyanmarDigits(`${year} ခုနှစ် ${MY_MONTHS[monthIdx]} ${day} ရက် · ${myPeriod} ${hour}:${minute}`);
  }
  return new Intl.DateTimeFormat('en-GB', {
    timeZone,
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
  }).format(date);
}

export function getMyanmarNowTime(): { date: string; time: string; minutesOfDay: number } {
  const now = new Date();
  const date = new Intl.DateTimeFormat('en-CA', {
    timeZone: MYANMAR_TIMEZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(now);
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: MYANMAR_TIMEZONE,
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).formatToParts(now);
  const hour = Number(parts.find((p) => p.type === 'hour')?.value ?? '0');
  const minute = Number(parts.find((p) => p.type === 'minute')?.value ?? '0');
  return {
    date,
    time: `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`,
    minutesOfDay: hour * 60 + minute,
  };
}

/**
 * Attendance rule (Section H):
 * - From 15 min before to 10 min after start => 'Present'
 * - More than 10 min after start => 'Late'
 * - Early preview / outside window still allows Join and defaults to 'Present' if Live/same day within window
 */
export function evaluateJoinAttendanceStatus(
  sessionDate: string,
  startTimeMmt: string
): 'Present' | 'Late' {
  const nowMmt = getMyanmarNowTime();
  if (sessionDate !== nowMmt.date) {
    return 'Present';
  }
  const [hStr, mStr] = startTimeMmt.split(':');
  const startMinutes = (Number(hStr) || 0) * 60 + (Number(mStr) || 0);
  const diff = nowMmt.minutesOfDay - startMinutes;
  if (diff > 10) {
    return 'Late';
  }
  return 'Present';
}

export function generateJoinCode(levelCode: string, _label?: string): string {
  const raw = levelCode.replace(/[^A-Za-z0-9]/g, '').toUpperCase();
  const cleanLevel =
    raw === 'B1P' || levelCode.toUpperCase().includes('B1+')
      ? 'B1P'
      : raw.slice(0, 2) || 'B2';
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let part1 = '';
  let part2 = '';
  for (let i = 0; i < 3; i++) {
    part1 += chars[Math.floor(Math.random() * chars.length)];
  }
  for (let i = 0; i < 4; i++) {
    part2 += chars[Math.floor(Math.random() * chars.length)];
  }
  return `${cleanLevel}-${part1}-${part2}`;
}

/**
 * Formats user typing in the Class Join Code input:
 * - Uppercases and removes spaces
 * - Preserves manual dashes if user typed them, or auto-formats 9-char alphanumeric as XX-XXX-XXXX (10-char B1P as B1P-XXX-XXXX)
 */
export function formatJoinCodeInput(raw: string): string {
  const upper = (raw || '').toUpperCase().replace(/\s+/g, '');
  if (!upper) return '';
  if (upper.includes('-')) {
    return upper.replace(/[^A-Z0-9-]/g, '').slice(0, 24);
  }
  const alnum = upper.replace(/[^A-Z0-9]/g, '');
  if (alnum.startsWith('B1P')) {
    const p1 = alnum.slice(0, 3);
    const p2 = alnum.slice(3, 6);
    const p3 = alnum.slice(6, 10);
    if (alnum.length <= 3) return p1;
    if (alnum.length <= 6) return `${p1}-${p2}`;
    return `${p1}-${p2}-${p3}`;
  }
  const p1 = alnum.slice(0, 2);
  const p2 = alnum.slice(2, 5);
  const p3 = alnum.slice(5, 9);
  if (alnum.length <= 2) return p1;
  if (alnum.length <= 5) return `${p1}-${p2}`;
  if (alnum.length <= 9) return `${p1}-${p2}-${p3}`;
  return alnum.slice(0, 20);
}

export function isJoinCodeComplete(code: string): boolean {
  const alnum = (code || '').replace(/[^A-Z0-9]/g, '');
  return alnum.length >= 6;
}

export function generateReferralCode(name: string): string {
  const prefix = name.replace(/[^A-Za-z]/g, '').toUpperCase().slice(0, 4) || 'HEIN';
  const num = Math.floor(1000 + Math.random() * 9000);
  return `${prefix}${num}`;
}

export function sanitizeId(raw: string): string {
  return raw.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 120);
}

export function isGoogleDriveOrSlidesUrl(url?: string): boolean {
  if (!url) return false;
  return (
    /docs\.google\.com\/(presentation|document|spreadsheets|forms)\//i.test(url) ||
    /drive\.google\.com\/(file\/d\/|open\?id=|uc\?)/i.test(url)
  );
}

export function extractGoogleDriveFileId(url?: string): string | null {
  if (!url) return null;
  const m1 = url.match(/\/(?:file|presentation|document|spreadsheets)\/d\/([a-zA-Z0-9_-]{15,})/i);
  if (m1) return m1[1];
  const m2 = url.match(/[?&]id=([a-zA-Z0-9_-]{15,})/i);
  if (m2) return m2[1];
  return null;
}

export function getGoogleDriveAudioDirectUrl(url?: string): {
  isDriveAudio: boolean;
  streamUrl: string;
  previewEmbedUrl: string;
} {
  const fileId = extractGoogleDriveFileId(url);
  if (fileId && /(?:drive|docs)\.google\.com|drive\.usercontent\.google\.com/i.test(url || '')) {
    return {
      isDriveAudio: true,
      streamUrl: `/api/exam/drive-audio?id=${encodeURIComponent(fileId)}`,
      previewEmbedUrl: `https://drive.google.com/file/d/${fileId}/preview`,
    };
  }
  return {
    isDriveAudio: false,
    streamUrl: url || '',
    previewEmbedUrl: '',
  };
}

export interface GoogleShareCheckResult {
  isGoogleUrl: boolean;
  isPublic: boolean;
  status: 'public' | 'private' | 'not_found' | 'non_google' | 'empty' | 'unknown';
  embedUrl: string;
}

const googleShareCache = new Map<string, GoogleShareCheckResult & { checkedAt: number }>();

export async function checkGoogleFileSharing(
  rawUrl?: string,
  forceRefresh = false
): Promise<GoogleShareCheckResult> {
  const trimmed = (rawUrl || '').trim();
  if (!trimmed) {
    return { isGoogleUrl: false, isPublic: true, status: 'empty', embedUrl: '' };
  }
  if (!isGoogleDriveOrSlidesUrl(trimmed)) {
    return { isGoogleUrl: false, isPublic: true, status: 'non_google', embedUrl: trimmed };
  }
  if (!forceRefresh) {
    const cached = googleShareCache.get(trimmed);
    if (cached && Date.now() - cached.checkedAt < 90_000) {
      return cached;
    }
  }
  try {
    const resp = await fetch(`/api/check-google-share?url=${encodeURIComponent(trimmed)}`);
    if (!resp.ok) {
      return { isGoogleUrl: true, isPublic: true, status: 'unknown', embedUrl: trimmed };
    }
    const data = await resp.json();
    const resObj = {
      isGoogleUrl: Boolean(data.isGoogleUrl ?? true),
      isPublic: Boolean(data.isPublic ?? true),
      status: (data.status || 'unknown') as
        | 'public'
        | 'private'
        | 'not_found'
        | 'non_google'
        | 'empty'
        | 'unknown',
      embedUrl: String(data.embedUrl || trimmed),
      checkedAt: Date.now(),
    };
    googleShareCache.set(trimmed, resObj);
    return resObj;
  } catch {
    return { isGoogleUrl: true, isPublic: true, status: 'unknown', embedUrl: trimmed };
  }
}

export function getEmbedUrl(
  type: string,
  url: string
): {
  canEmbed: boolean;
  embedUrl: string;
  provider?: 'google_slides' | 'google_drive' | 'canva' | 'powerpoint' | 'pdf' | 'youtube' | 'direct';
} {
  const rawTrimmed = (url || '').trim();
  if (!rawTrimmed) return { canEmbed: false, embedUrl: '' };
  const trimmed =
    /^(?:docs\.google\.com|drive\.google\.com|www\.youtube\.com|youtu\.be|canva\.com|www\.canva\.com)\//i.test(
      rawTrimmed
    )
      ? `https://${rawTrimmed}`
      : rawTrimmed;

  const normalizedType = type.toLowerCase();

  // 1. Video (YouTube, Google Drive, or direct video)
  if (normalizedType === 'video') {
    const ytMatch = trimmed.match(
      /(?:youtube\.com\/(?:watch\?v=|embed\/|shorts\/|live\/)|youtu\.be\/)([a-zA-Z0-9_-]{11})/
    );
    if (ytMatch) {
      return {
        canEmbed: true,
        embedUrl: `https://www.youtube.com/embed/${ytMatch[1]}`,
        provider: 'youtube',
      };
    }
    const driveId = extractGoogleDriveFileId(trimmed);
    if (driveId && /drive\.google\.com/i.test(trimmed)) {
      return {
        canEmbed: true,
        embedUrl: `https://drive.google.com/file/d/${driveId}/preview`,
        provider: 'google_drive',
      };
    }
  }

  // 2. Slides / Presentations (Google Slides, Canva, PowerPoint Online, PDF, or Google Drive deck)
  if (normalizedType === 'slides' || normalizedType === 'presentation') {
    // Published Google Slides: /presentation/d/e/<PUB_ID>/...
    const pubSlidesMatch = trimmed.match(
      /docs\.google\.com\/presentation\/d\/e\/([a-zA-Z0-9_-]+)/i
    );
    if (pubSlidesMatch) {
      return {
        canEmbed: true,
        embedUrl: `https://docs.google.com/presentation/d/e/${pubSlidesMatch[1]}/embed?start=false&loop=false&delayms=3000`,
        provider: 'google_slides',
      };
    }
    // Standard Google Slides: /presentation/d/<ID>/...
    const slidesMatch = trimmed.match(
      /docs\.google\.com\/presentation\/d\/([a-zA-Z0-9_-]+)/i
    );
    if (slidesMatch) {
      return {
        canEmbed: true,
        embedUrl: `https://docs.google.com/presentation/d/${slidesMatch[1]}/embed?start=false&loop=false&delayms=3000`,
        provider: 'google_slides',
      };
    }
    if (trimmed.includes('docs.google.com/presentation')) {
      const embed = trimmed.replace(
        /\/(edit|view|pub|present).*$/,
        '/embed?start=false&loop=false&delayms=3000'
      );
      return {
        canEmbed: true,
        embedUrl: embed.includes('/embed')
          ? embed
          : `${trimmed.replace(/\/$/, '')}/embed?start=false&loop=false&delayms=3000`,
        provider: 'google_slides',
      };
    }
    // Canva design links
    if (/canva\.com\/design\//i.test(trimmed)) {
      if (trimmed.includes('?embed') || trimmed.includes('&embed')) {
        return { canEmbed: true, embedUrl: trimmed, provider: 'canva' };
      }
      const baseCanva = trimmed.replace(/\/(edit|view).*$/i, '/view');
      const finalCanva = baseCanva.endsWith('/view') ? `${baseCanva}?embed` : `${trimmed}${trimmed.includes('?') ? '&' : '?'}embed`;
      return { canEmbed: true, embedUrl: finalCanva, provider: 'canva' };
    }
    // PowerPoint Online / OneDrive / SharePoint / direct .pptx
    if (
      /onedrive\.live\.com\/embed|1drv\.ms\/p\/|sharepoint\.com.*action=embedview|office\.com/i.test(
        trimmed
      )
    ) {
      return { canEmbed: true, embedUrl: trimmed, provider: 'powerpoint' };
    }
    if (/\.(pptx|ppt)(\?.*)?$/i.test(trimmed)) {
      return {
        canEmbed: true,
        embedUrl: `https://view.officeapps.live.com/op/embed.aspx?src=${encodeURIComponent(trimmed)}`,
        provider: 'powerpoint',
      };
    }
    // Google Drive file (PDF or Slides uploaded to Drive)
    const driveId = extractGoogleDriveFileId(trimmed);
    if (driveId && /drive\.google\.com/i.test(trimmed)) {
      return {
        canEmbed: true,
        embedUrl: `https://drive.google.com/file/d/${driveId}/preview`,
        provider: 'google_drive',
      };
    }
    // Direct PDF link or data URL inside a slides block
    if (
      /\.pdf(\?.*)?$/i.test(trimmed) ||
      trimmed.startsWith('data:application/pdf') ||
      (trimmed.includes('firebasestorage.googleapis.com') && /\.pdf/i.test(trimmed))
    ) {
      return { canEmbed: true, embedUrl: trimmed, provider: 'pdf' };
    }
  }

  // 3. PDF / Worksheet / File
  if (
    normalizedType === 'pdf' ||
    normalizedType === 'pdf-worksheet' ||
    normalizedType === 'file'
  ) {
    // Also support Google Slides URLs pasted into a File / PDF block
    const pubSlidesMatch = trimmed.match(
      /docs\.google\.com\/presentation\/d\/e\/([a-zA-Z0-9_-]+)/i
    );
    if (pubSlidesMatch) {
      return {
        canEmbed: true,
        embedUrl: `https://docs.google.com/presentation/d/e/${pubSlidesMatch[1]}/embed?start=false&loop=false&delayms=3000`,
        provider: 'google_slides',
      };
    }
    const slidesMatch = trimmed.match(
      /docs\.google\.com\/presentation\/d\/([a-zA-Z0-9_-]+)/i
    );
    if (slidesMatch) {
      return {
        canEmbed: true,
        embedUrl: `https://docs.google.com/presentation/d/${slidesMatch[1]}/embed?start=false&loop=false&delayms=3000`,
        provider: 'google_slides',
      };
    }
    const driveId = extractGoogleDriveFileId(trimmed);
    if (driveId && /drive\.google\.com/i.test(trimmed)) {
      return {
        canEmbed: true,
        embedUrl: `https://drive.google.com/file/d/${driveId}/preview`,
        provider: 'google_drive',
      };
    }
    const docMatch = trimmed.match(/docs\.google\.com\/document\/d\/([a-zA-Z0-9_-]+)/i);
    if (docMatch) {
      return {
        canEmbed: true,
        embedUrl: `https://docs.google.com/document/d/${docMatch[1]}/preview`,
        provider: 'google_drive',
      };
    }
    if (
      /\.pdf(\?.*)?$/i.test(trimmed) ||
      trimmed.startsWith('data:application/pdf') ||
      (trimmed.includes('firebasestorage.googleapis.com') && /\.pdf/i.test(trimmed))
    ) {
      return { canEmbed: true, embedUrl: trimmed, provider: 'pdf' };
    }
  }

  // 4. Practice website
  if (normalizedType === 'practice website' || normalizedType === 'practice_website' || normalizedType === 'practice_embed') {
    return { canEmbed: true, embedUrl: trimmed, provider: 'direct' };
  }

  return { canEmbed: false, embedUrl: trimmed };
}

export async function sha256Hex(input: string): Promise<string> {
  const data = new TextEncoder().encode(input);
  const hashBuffer = await crypto.subtle.digest('SHA-256', data);
  const hashArray = Array.from(new Uint8Array(hashBuffer));
  return hashArray.map((b) => b.toString(16).padStart(2, '0')).join('');
}

/**
 * Honest attendance rate calculation:
 * - Only considers past/today attendance records (sessionDate <= todayIso).
 * - Divides (Present + Late) by max(pastRecords.length, enrolledPastSessionsCount || 0).
 * - Returns null when there are 0 past records/sessions so the UI displays "—" instead of a fake 100% or 0%.
 */
export function computeHonestAttendanceRate(
  records: { status: string; sessionDate?: string }[],
  enrolledPastSessionsCount = 0
): number | null {
  const todayIso = getMyanmarTodayIso();
  const pastRecords = records.filter((r) => !r.sessionDate || r.sessionDate <= todayIso);
  const denominator = Math.max(pastRecords.length, enrolledPastSessionsCount);
  if (denominator <= 0) return null;
  const attended = pastRecords.filter((r) => r.status === 'Present' || r.status === 'Late').length;
  return Math.round((attended / denominator) * 100);
}

export function computeAttendanceRate(
  records: { status: string; sessionDate?: string }[],
  enrolledPastSessionsCount = 0
): number {
  const honest = computeHonestAttendanceRate(records, enrolledPastSessionsCount);
  return honest ?? 0;
}

/**
 * Section H: 2 absences in a row creates an "at risk" alert.
 */
export function hasTwoConsecutiveAbsences(
  records: { sessionDate: string; status: string }[]
): boolean {
  const todayIso = getMyanmarTodayIso();
  const sorted = [...safeList(records)]
    .filter((r) => !r.sessionDate || r.sessionDate <= todayIso)
    .sort((a, b) => a.sessionDate.localeCompare(b.sessionDate));
  let streak = 0;
  for (const r of sorted) {
    if (r.status === 'Absent') {
      streak += 1;
      if (streak >= 2) return true;
    } else if (r.status === 'Present' || r.status === 'Late') {
      streak = 0;
    }
  }
  return false;
}

/**
 * Shared defensive array helper: guarantees an array for any potentially undefined/null
 * Firestore array field before calling .join, .map, .filter, .length, or .includes.
 */
export function safeList<T>(val: T[] | null | undefined): T[] {
  return Array.isArray(val) ? val : [];
}

export function safeJoin<T>(val: T[] | null | undefined, separator = ', ', fallback = ''): string {
  const list = safeList(val).filter((x) => x !== undefined && x !== null && String(x).trim() !== '');
  return list.length > 0 ? list.join(separator) : fallback;
}

/**
 * Normalizes a UserProfile document loaded from Firestore so all array fields
 * (activeLevelIds, levelHistory, completedLessonIds, credentials, languages, availableTrialTimes)
 * are guaranteed to be arrays in memory.
 */
export function normalizeUserProfile<
  T extends {
    activeLevelIds?: string[];
    levelHistory?: string[];
    completedLessonIds?: string[];
    credentials?: string[];
    languages?: string[];
    availableTrialTimes?: string[];
  },
>(u: T): T {
  if (!u || typeof u !== 'object') return u;
  return {
    ...u,
    activeLevelIds: safeList(u.activeLevelIds),
    levelHistory: safeList(u.levelHistory),
    completedLessonIds: safeList(u.completedLessonIds),
    credentials: Array.isArray(u.credentials) ? u.credentials : u.credentials,
    languages: Array.isArray(u.languages) ? u.languages : u.languages,
    availableTrialTimes: Array.isArray(u.availableTrialTimes)
      ? u.availableTrialTimes
      : u.availableTrialTimes,
  };
}

/**
 * Normalizes a ClassCohort document loaded from Firestore so all array fields
 * (scheduleDays, teacherIds, teacherNames, studentIds, guardianIds, topics,
 * selectedLessonCodes, linkedPracticeSetIds, skippedDates) are guaranteed to be arrays in memory.
 */
export function normalizeClassCohort<
  T extends {
    scheduleDays?: string[];
    teacherIds?: string[];
    teacherNames?: string[];
    studentIds?: string[];
    guardianIds?: string[];
    topics?: string[];
    selectedLessonCodes?: string[];
    linkedPracticeSetIds?: string[];
    skippedDates?: string[];
  },
>(c: T): T {
  if (!c || typeof c !== 'object') return c;
  return {
    ...c,
    scheduleDays: safeList(c.scheduleDays),
    teacherIds: safeList(c.teacherIds),
    teacherNames: safeList(c.teacherNames),
    studentIds: safeList(c.studentIds),
    guardianIds: safeList(c.guardianIds),
    topics: safeList(c.topics),
    selectedLessonCodes: safeList(c.selectedLessonCodes),
    linkedPracticeSetIds: safeList(c.linkedPracticeSetIds),
    skippedDates: safeList(c.skippedDates),
  };
}

/**
 * Normalizes an Enrollment document loaded from Firestore so teacherIds is guaranteed to be an array.
 */
export function normalizeEnrollment<
  T extends {
    teacherIds?: string[];
  },
>(e: T): T {
  if (!e || typeof e !== 'object') return e;
  return {
    ...e,
    teacherIds: safeList(e.teacherIds),
  };
}

/**
 * Normalizes a ClassSession document loaded from Firestore so teacherIds, studentIds, and guardianIds
 * are guaranteed to be arrays.
 */
export function normalizeSession<
  T extends {
    teacherIds?: string[];
    studentIds?: string[];
    guardianIds?: string[];
  },
>(s: T): T {
  if (!s || typeof s !== 'object') return s;
  return {
    ...s,
    teacherIds: safeList(s.teacherIds),
    studentIds: safeList(s.studentIds),
    guardianIds: safeList(s.guardianIds),
  };
}

