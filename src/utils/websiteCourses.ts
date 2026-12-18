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

export const WEBSITE_COURSES_CACHE_KEY = 'heinfinity_website_courses_cache_v2';

export const LEGACY_SEEDED_WEBSITE_COURSE_IDS = new Set([
  'course_a1_charity',
  'course_a2_teens',
  'course_b1_general',
  'course_b1p_bridge',
  'course_b2_empower',
  'course_c1_ielts_1on1',
]);

export function isLegacySeededWebsiteCourse(
  course?: Pick<WebsiteCourse, 'id'> | null
): boolean {
  if (!course?.id) return false;
  return LEGACY_SEEDED_WEBSITE_COURSE_IDS.has(course.id);
}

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

export const DEFAULT_WEBSITE_COURSES: WebsiteCourse[] = [];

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
    if (typeof window === 'undefined') return [];
    const raw = localStorage.getItem(WEBSITE_COURSES_CACHE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed)) {
      return (parsed as WebsiteCourse[]).filter((c) => !isLegacySeededWebsiteCourse(c));
    }
  } catch {
    // ignore storage errors
  }
  return [];
}

export function setCachedWebsiteCourses(courses: WebsiteCourse[]): void {
  try {
    if (typeof window === 'undefined') return;
    const clean = courses.filter((c) => !isLegacySeededWebsiteCourse(c));
    localStorage.setItem(WEBSITE_COURSES_CACHE_KEY, JSON.stringify(clean));
  } catch {
    // ignore storage errors
  }
}
