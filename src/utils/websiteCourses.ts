import {
  WebsiteCourse,
  WebsiteCourseCurrency,
  WebsiteCourseFormat,
  WebsiteCourseLevelLabel,
} from '../types/hq';
import {
  DEFAULT_SCHOOL_TIMEZONE,
  formatRecurringScheduleInTimeZone,
  normalizeTimeZone,
} from './worldTime';

export const WEBSITE_COURSES_CACHE_KEY = 'heinfinity_website_courses_cache_v1';

export const WEBSITE_COURSE_LEVEL_LABELS: WebsiteCourseLevelLabel[] = [
  'A1',
  'A2',
  'B1',
  'B1+',
  'B2',
  'C1',
];

export const WEBSITE_COURSE_FORMATS: WebsiteCourseFormat[] = [
  'Group',
  '1-on-1',
  'Free community',
];

export const WEBSITE_COURSE_CURRENCIES: WebsiteCourseCurrency[] = [
  'MMK',
  'THB',
  'USD',
  'SGD',
  'IDR',
];

export const WEBSITE_COURSE_WEEKDAYS: string[] = [
  'Mon',
  'Tue',
  'Wed',
  'Thu',
  'Fri',
  'Sat',
  'Sun',
];

const SEED_TIMESTAMP = '2026-01-01T00:00:00.000Z';

export const DEFAULT_WEBSITE_COURSES: WebsiteCourse[] = [
  {
    id: 'course_a1_charity',
    title: 'A1 Community Foundation (Free Charity Program)',
    titleMy: 'A1 အခြေခံ လူထုအကျိုးပြု အခမဲ့အတန်း',
    description: 'Open-access community English class led by Heinfinity volunteer teachers.',
    descriptionMy: 'Heinfinity စေတနာ့ဝန်ထမ်း ဆရာများ ဦးဆောင်သင်ကြားပေးသော အခြေခံ အင်္ဂလိပ်စာ အခမဲ့အတန်း။',
    levelLabel: 'A1',
    format: 'Free community',
    durationWeeks: 8,
    badgeText: '',
    badgeTextMy: '',
    scheduleDays: ['Sat', 'Sun'],
    startTimeMmt: '10:00',
    schoolTimeZone: DEFAULT_SCHOOL_TIMEZONE,
    flexibleSchedule: false,
    priceAmount: 0,
    currency: 'MMK',
    isFree: true,
    priceNote: '',
    priceNoteMy: '',
    buttonText: 'Join this course',
    buttonTextMy: 'ဤသင်တန်းတက်ရန်',
    ctaTargetType: 'enroll_form',
    ctaJoinCode: '',
    ctaExternalUrl: '',
    linkedClassId: '',
    visible: true,
    status: 'published',
    displayOrder: 1,
    createdAt: SEED_TIMESTAMP,
    updatedAt: SEED_TIMESTAMP,
  },
  {
    id: 'course_a2_teens',
    title: 'Empower A2 Teens Speaking & Grammar, 12 weeks',
    titleMy: 'Empower A2 ဆယ်ကျော်သက် အပြောနှင့် သဒ္ဒါသင်တန်း (၁၂ ပတ်)',
    description: 'Interactive small-group cohort for teenagers across Myanmar.',
    descriptionMy: 'ဆယ်ကျော်သက် ကျောင်းသားများအတွက် အပြန်အလှန် ပြောဆိုလေ့ကျင့်ရသော အဖွဲ့ငယ်အတန်း။',
    levelLabel: 'A2',
    format: 'Group',
    durationWeeks: 12,
    badgeText: '',
    badgeTextMy: '',
    scheduleDays: ['Tue', 'Thu'],
    startTimeMmt: '17:00',
    schoolTimeZone: DEFAULT_SCHOOL_TIMEZONE,
    flexibleSchedule: false,
    priceAmount: 120000,
    currency: 'MMK',
    isFree: false,
    priceNote: '',
    priceNoteMy: '',
    buttonText: 'Join this course',
    buttonTextMy: 'ဤသင်တန်းတက်ရန်',
    ctaTargetType: 'enroll_form',
    ctaJoinCode: '',
    ctaExternalUrl: '',
    linkedClassId: '',
    visible: true,
    status: 'published',
    displayOrder: 2,
    createdAt: SEED_TIMESTAMP,
    updatedAt: SEED_TIMESTAMP,
  },
  {
    id: 'course_b1_general',
    title: 'Empower B1 General English, 12 weeks',
    titleMy: 'Empower B1 အထွေထွေ အင်္ဂလိပ်စာသင်တန်း (၁၂ ပတ်)',
    description: 'Build clear fluency for university and modern work environments.',
    descriptionMy: 'တက္ကသိုလ်နှင့် လုပ်ငန်းခွင်သုံး အင်္ဂလိပ်စာကို ယုံကြည်မှုရှိရှိ ပြောဆိုနိုင်ရန် လေ့ကျင့်ပေးသော အတန်း။',
    levelLabel: 'B1',
    format: 'Group',
    durationWeeks: 12,
    badgeText: '',
    badgeTextMy: '',
    scheduleDays: ['Mon', 'Wed'],
    startTimeMmt: '18:00',
    schoolTimeZone: DEFAULT_SCHOOL_TIMEZONE,
    flexibleSchedule: false,
    priceAmount: 140000,
    currency: 'MMK',
    isFree: false,
    priceNote: '',
    priceNoteMy: '',
    buttonText: 'Join this course',
    buttonTextMy: 'ဤသင်တန်းတက်ရန်',
    ctaTargetType: 'enroll_form',
    ctaJoinCode: '',
    ctaExternalUrl: '',
    linkedClassId: '',
    visible: true,
    status: 'published',
    displayOrder: 3,
    createdAt: SEED_TIMESTAMP,
    updatedAt: SEED_TIMESTAMP,
  },
  {
    id: 'course_b1p_bridge',
    title: 'B1+ Fluency & Speaking Lab, 10 weeks',
    titleMy: 'B1+ အင်္ဂလိပ်စကားပြော သွက်လက်မှု လက်တွေ့အတန်း (၁၀ ပတ်)',
    description: 'Speaking-first bridge cohort focused on eliminating hesitation.',
    descriptionMy: 'စကားပြောရာတွင် တွန့်ဆုတ်မှုမရှိဘဲ သဘာဝကျကျ ပြောဆိုနိုင်ရန် အဓိကထား လေ့ကျင့်ပေးသော အတန်း။',
    levelLabel: 'B1+',
    format: 'Group',
    durationWeeks: 10,
    badgeText: '',
    badgeTextMy: '',
    scheduleDays: ['Sat', 'Sun'],
    startTimeMmt: '19:00',
    schoolTimeZone: DEFAULT_SCHOOL_TIMEZONE,
    flexibleSchedule: false,
    priceAmount: 150000,
    currency: 'MMK',
    isFree: false,
    priceNote: '',
    priceNoteMy: '',
    buttonText: 'Join this course',
    buttonTextMy: 'ဤသင်တန်းတက်ရန်',
    ctaTargetType: 'enroll_form',
    ctaJoinCode: '',
    ctaExternalUrl: '',
    linkedClassId: '',
    visible: true,
    status: 'published',
    displayOrder: 4,
    createdAt: SEED_TIMESTAMP,
    updatedAt: SEED_TIMESTAMP,
  },
  {
    id: 'course_b2_empower',
    title: 'Empower B2 General English, 12 weeks',
    titleMy: 'Empower B2 အထွေထွေ အင်္ဂလိပ်စာသင်တန်း (၁၂ ပတ်)',
    description: 'Flagship B2 cohort taught by Teacher Hein (CELTA & TESOL certified).',
    descriptionMy: 'CELTA နှင့် TESOL လက်မှတ်ရ Teacher Hein ကိုယ်တိုင် သင်ကြားပေးသော အဓိက B2 အတန်း။',
    levelLabel: 'B2',
    format: 'Group',
    durationWeeks: 12,
    badgeText: 'Flagship',
    badgeTextMy: 'အဓိကသင်တန်း',
    scheduleDays: ['Mon', 'Wed', 'Fri'],
    startTimeMmt: '19:30',
    schoolTimeZone: DEFAULT_SCHOOL_TIMEZONE,
    flexibleSchedule: false,
    priceAmount: 180000,
    currency: 'MMK',
    isFree: false,
    priceNote: '',
    priceNoteMy: '',
    buttonText: 'Join this course',
    buttonTextMy: 'ဤသင်တန်းတက်ရန်',
    ctaTargetType: 'enroll_form',
    ctaJoinCode: '',
    ctaExternalUrl: '',
    linkedClassId: '',
    visible: true,
    status: 'published',
    displayOrder: 5,
    createdAt: SEED_TIMESTAMP,
    updatedAt: SEED_TIMESTAMP,
  },
  {
    id: 'course_c1_ielts_1on1',
    title: 'Empower C1 Advanced 1-on-1 Coaching (20-Hour Package)',
    titleMy: 'Empower C1 အဆင့်မြင့် 1-on-1 သီးသန့်သင်တန်း (နာရီ ၂၀ ပက်ကေ့ချ်)',
    description: 'Personalized C1 Advanced Writing & Speaking coaching with hour-package tracking.',
    descriptionMy: 'C1 အဆင့် အရေးနှင့် အပြောစွမ်းရည်ကို တစ်ဦးချင်း သီးသန့် လေ့ကျင့်သင်ကြားပေးသော အတန်း။',
    levelLabel: 'C1',
    format: '1-on-1',
    durationWeeks: 10,
    badgeText: '',
    badgeTextMy: '',
    scheduleDays: ['Mon', 'Wed'],
    startTimeMmt: '20:00',
    schoolTimeZone: DEFAULT_SCHOOL_TIMEZONE,
    flexibleSchedule: true,
    priceAmount: 450000,
    currency: 'MMK',
    isFree: false,
    priceNote: '20 hours',
    priceNoteMy: 'နာရီ ၂၀',
    buttonText: 'Join this course',
    buttonTextMy: 'ဤသင်တန်းတက်ရန်',
    ctaTargetType: 'enroll_form',
    ctaJoinCode: '',
    ctaExternalUrl: '',
    linkedClassId: '',
    visible: true,
    status: 'published',
    displayOrder: 6,
    createdAt: SEED_TIMESTAMP,
    updatedAt: SEED_TIMESTAMP,
  },
];

export function formatWebsiteCoursePrice(
  course: Pick<
    WebsiteCourse,
    'priceAmount' | 'currency' | 'isFree' | 'priceNote' | 'priceNoteMy'
  >,
  language: 'en' | 'my' = 'en'
): { priceLabel: string; noteLabel: string } {
  const noteLabel =
    language === 'my' && course.priceNoteMy?.trim()
      ? course.priceNoteMy.trim()
      : (course.priceNote || '').trim();

  if (course.isFree || Number(course.priceAmount || 0) <= 0) {
    return {
      priceLabel: '0 MMK',
      noteLabel,
    };
  }

  const amount = Math.max(0, Math.round(Number(course.priceAmount || 0)));
  const formattedNumber = amount.toLocaleString('en-US');
  const currency = course.currency || 'MMK';
  return {
    priceLabel: `${formattedNumber} ${currency}`,
    noteLabel,
  };
}

export function formatWebsiteCourseFormatLabel(
  format: WebsiteCourseFormat,
  language: 'en' | 'my' = 'en'
): string {
  if (language === 'my') {
    if (format === 'Group') return 'အဖွဲ့လိုက်';
    if (format === '1-on-1') return 'တစ်ဦးချင်း (1-on-1)';
    if (format === 'Free community') return 'အခမဲ့ လူထုအတန်း';
  }
  return format;
}

export function formatWebsiteCourseScheduleDisplay(
  course: Pick<
    WebsiteCourse,
    'scheduleDays' | 'startTimeMmt' | 'schoolTimeZone' | 'flexibleSchedule'
  >,
  visitorTimeZone: string,
  fallbackSchoolTimeZone = DEFAULT_SCHOOL_TIMEZONE
): {
  primaryLine: string;
  secondaryLine: string | null;
} {
  const schoolTz = normalizeTimeZone(course.schoolTimeZone || fallbackSchoolTimeZone);
  const targetTz = normalizeTimeZone(visitorTimeZone || schoolTz);
  const sameAsSchoolTz = targetTz === schoolTz;

  if (course.flexibleSchedule) {
    return {
      primaryLine: `Flexible · ${course.schoolTimeZone || 'Asia/Yangon'}`,
      secondaryLine: null,
    };
  }

  const days =
    Array.isArray(course.scheduleDays) && course.scheduleDays.length > 0
      ? course.scheduleDays
      : ['Mon', 'Wed'];
  const startTime = (course.startTimeMmt || '19:30').trim();

  const converted = formatRecurringScheduleInTimeZone({
    scheduleDays: days,
    scheduleTimeMmt: startTime,
    sourceTimeZone: schoolTz,
    targetTimeZone: targetTz,
    schoolTimeZone: schoolTz,
  });

  return {
    primaryLine: converted.localSummary,
    secondaryLine: !sameAsSchoolTz
      ? `${converted.schoolSummary}${converted.dayShifted ? ' · Day differs locally' : ''}`
      : null,
  };
}

export function buildWebsiteCourseCtaHref(course: WebsiteCourse): {
  href: string;
  isExternal: boolean;
} {
  if (course.ctaTargetType === 'external_link' && course.ctaExternalUrl?.trim()) {
    const raw = course.ctaExternalUrl.trim();
    const isExt = /^https?:\/\//i.test(raw);
    return { href: raw, isExternal: isExt };
  }
  if (course.ctaTargetType === 'join_code' && course.ctaJoinCode?.trim()) {
    return {
      href: `/?join=${encodeURIComponent(course.ctaJoinCode.trim().toUpperCase())}#signin`,
      isExternal: false,
    };
  }
  const params = new URLSearchParams();
  params.set('course', course.id);
  if (course.levelLabel) {
    params.set('level', course.levelLabel === 'B1+' ? 'B1P' : course.levelLabel);
  }
  if (course.linkedClassId?.trim()) {
    params.set('classId', course.linkedClassId.trim());
  }
  return {
    href: `/enroll?${params.toString()}`,
    isExternal: false,
  };
}

export function normalizeLevelLabelToFilterId(levelLabel: WebsiteCourseLevelLabel | string): string {
  if (levelLabel === 'B1+') return 'B1P';
  return levelLabel;
}

export function getCachedWebsiteCourses(): WebsiteCourse[] {
  try {
    if (typeof window === 'undefined') return DEFAULT_WEBSITE_COURSES;
    const raw = localStorage.getItem(WEBSITE_COURSES_CACHE_KEY);
    if (!raw) return DEFAULT_WEBSITE_COURSES;
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed) && parsed.length > 0) {
      return parsed as WebsiteCourse[];
    }
  } catch {
    // ignore storage errors
  }
  return DEFAULT_WEBSITE_COURSES;
}

export function setCachedWebsiteCourses(courses: WebsiteCourse[]): void {
  try {
    if (typeof window === 'undefined') return;
    localStorage.setItem(WEBSITE_COURSES_CACHE_KEY, JSON.stringify(courses));
  } catch {
    // ignore storage errors
  }
}
