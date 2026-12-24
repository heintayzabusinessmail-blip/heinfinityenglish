/**
 * Single source of truth for the seasonal Christmas & New Year theme.
 *
 * HOW TO TURN OFF WITH ONE CHANGE:
 * Set `enabled: false` below and redeploy/save. No database reads or writes are used.
 *
 * AUTOMATIC DATES (Myanmar Time, UTC+06:30):
 * - Active until 1 January 2027, 23:59:59 Myanmar time.
 * - Until 26 December -> Christmas greeting.
 * - From 27 December -> New Year greeting.
 * - After 1 January 2027, 23:59:59 MMT -> returns to normal automatically.
 */

export type SeasonalPhase = 'christmas' | 'new_year';

export const SEASONAL_THEME_CONFIG = {
  /** Flip to `false` to disable the entire seasonal theme immediately. */
  enabled: true,
  /** Inclusive start timestamp in Myanmar Time (UTC+06:30). */
  startDate: '2026-12-01T00:00:00+06:30',
  /** Inclusive end timestamp in Myanmar Time (UTC+06:30). */
  endDate: '2027-01-01T23:59:59+06:30',
  /** Timestamp when greeting switches from Christmas to New Year (27 Dec, 00:00 MMT). */
  newYearSwitchDate: '2026-12-27T00:00:00+06:30',
} as const;

export const SEASONAL_GREETINGS: Record<SeasonalPhase, { en: string; my: string }> = {
  christmas: {
    en: 'Merry Christmas from Heinfinity English. Rest well, enjoy your time, and say it out loud.',
    my: 'Heinfinity English က Merry Christmas ပါ။ ကောင်းကောင်းနားပြီး ပျော်ပျော်ရွှင်ရွှင် ဖြတ်သန်းပါနော်။',
  },
  new_year: {
    en: 'Happy New Year from Heinfinity English. Thank you for learning with us. See you in class.',
    my: 'Heinfinity English က Happy New Year ပါ။ အတူတူ လေ့လာခဲ့ကြတာ ကျေးဇူးတင်ပါတယ်။ အတန်းထဲမှာ ပြန်တွေ့ကြမယ်နော်။',
  },
};

export interface SeasonalThemeState {
  isActive: boolean;
  phase: SeasonalPhase;
}

/**
 * Evaluates whether the seasonal theme is currently active using Myanmar Time (UTC+06:30).
 * Purely local — performs zero network or Firestore operations.
 */
export function getSeasonalThemeState(now: Date = new Date()): SeasonalThemeState {
  if (!SEASONAL_THEME_CONFIG.enabled) {
    return { isActive: false, phase: 'christmas' };
  }

  const nowMs = now.getTime();
  const startMs = Date.parse(SEASONAL_THEME_CONFIG.startDate);
  const endMs = Date.parse(SEASONAL_THEME_CONFIG.endDate);
  const switchMs = Date.parse(SEASONAL_THEME_CONFIG.newYearSwitchDate);

  if (Number.isNaN(nowMs) || Number.isNaN(startMs) || Number.isNaN(endMs)) {
    return { isActive: false, phase: 'christmas' };
  }

  const isActive = nowMs >= startMs && nowMs <= endMs;
  const phase: SeasonalPhase = !Number.isNaN(switchMs) && nowMs >= switchMs ? 'new_year' : 'christmas';

  return { isActive, phase };
}

export function getSeasonalGreetingText(
  lang: string | undefined,
  phase: SeasonalPhase
): string {
  const isMy = Boolean(lang && lang.toLowerCase().startsWith('my'));
  return isMy ? SEASONAL_GREETINGS[phase].my : SEASONAL_GREETINGS[phase].en;
}
