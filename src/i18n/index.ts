import i18n from 'i18next';
import { initReactI18next, useTranslation as useI18nextTranslation } from 'react-i18next';
import enTranslations from '../locales/en.json';
import myTranslations from '../locales/my.json';

export type AppLanguage = 'en' | 'my';

export function useTranslation() {
  const res = useI18nextTranslation();
  const lang: AppLanguage = res.i18n.language === 'my' ? 'my' : 'en';
  return { ...res, lang };
}

export const LANGUAGE_STORAGE_KEY = 'heinfinity_language';
const MYANMAR_FONT_LINK_ID = 'heinfinity-myanmar-font';
const MYANMAR_FONT_HREF =
  'https://fonts.googleapis.com/css2?family=Noto+Sans+Myanmar:wght@400;500;600;700&display=swap';

const MYANMAR_DIGITS = ['၀', '၁', '၂', '၃', '၄', '၅', '၆', '၇', '၈', '၉'];

let activeMyanmarDigits = false;

export function readSavedVisitorLanguage(): AppLanguage | null {
  if (typeof window === 'undefined') return null;
  try {
    const val = window.localStorage.getItem(LANGUAGE_STORAGE_KEY);
    if (val === 'en' || val === 'my') return val;
    return null;
  } catch {
    return null;
  }
}

export function saveVisitorLanguage(lang: AppLanguage): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(LANGUAGE_STORAGE_KEY, lang);
  } catch {
    // Ignore storage errors in restricted iframes / private mode
  }
}

export function detectDefaultLanguage(profileCountry?: string | null): AppLanguage {
  if (profileCountry && profileCountry.trim().toUpperCase() === 'MM') {
    return 'my';
  }
  if (typeof navigator !== 'undefined') {
    const langs = [
      ...(Array.isArray(navigator.languages) ? navigator.languages : []),
      navigator.language || '',
    ];
    for (const code of langs) {
      if (typeof code === 'string' && code.trim().toLowerCase().startsWith('my')) {
        return 'my';
      }
    }
  }
  return 'en';
}

export function loadMyanmarFontIfNeeded(lang: AppLanguage): void {
  if (typeof document === 'undefined') return;
  document.documentElement.lang = lang === 'my' ? 'my' : 'en';
  document.documentElement.classList.toggle('lang-my', lang === 'my');

  if (lang === 'my' && !document.getElementById(MYANMAR_FONT_LINK_ID)) {
    const link = document.createElement('link');
    link.id = MYANMAR_FONT_LINK_ID;
    link.rel = 'stylesheet';
    link.href = MYANMAR_FONT_HREF;
    document.head.appendChild(link);
  }
}

export function getActiveLanguage(): AppLanguage {
  return i18n.language === 'my' ? 'my' : 'en';
}

export function getMyanmarDigitsEnabled(): boolean {
  return activeMyanmarDigits;
}

export function setMyanmarDigitsEnabled(enabled: boolean): void {
  activeMyanmarDigits = Boolean(enabled);
}

export function toMyanmarDigits(input: string | number): string {
  const str = String(input);
  if (!activeMyanmarDigits || getActiveLanguage() !== 'my') return str;
  return str.replace(/[0-9]/g, (d) => MYANMAR_DIGITS[Number(d)] ?? d);
}

export function flattenTranslationObject(
  obj: Record<string, unknown>,
  prefix = ''
): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [key, value] of Object.entries(obj)) {
    const fullKey = prefix ? `${prefix}.${key}` : key;
    if (value && typeof value === 'object' && !Array.isArray(value)) {
      Object.assign(out, flattenTranslationObject(value as Record<string, unknown>, fullKey));
    } else if (typeof value === 'string') {
      out[fullKey] = value;
    }
  }
  return out;
}

export function unflattenTranslationObject(flat: Record<string, string>): Record<string, unknown> {
  const root: Record<string, unknown> = {};
  for (const [dotKey, value] of Object.entries(flat)) {
    const parts = dotKey.split('.');
    let cursor = root;
    for (let i = 0; i < parts.length - 1; i++) {
      const part = parts[i];
      if (!cursor[part] || typeof cursor[part] !== 'object') {
        cursor[part] = {};
      }
      cursor = cursor[part] as Record<string, unknown>;
    }
    cursor[parts[parts.length - 1]] = value;
  }
  return root;
}

export const BASE_EN_FLAT: Record<string, string> = flattenTranslationObject(
  enTranslations as Record<string, unknown>
);

export const BASE_MY_FLAT: Record<string, string> = flattenTranslationObject(
  myTranslations as Record<string, unknown>
);

export function isKeyLikeString(val: unknown): boolean {
  if (typeof val !== 'string') return false;
  const trimmed = val.trim();
  return /^[a-zA-Z0-9_]+(\.[a-zA-Z0-9_]+)+$/.test(trimmed);
}

export function applyMyanmarOverrides(overrides?: Record<string, string> | null): void {
  const mergedFlat: Record<string, string> = { ...BASE_MY_FLAT };
  if (overrides && typeof overrides === 'object') {
    for (const [k, v] of Object.entries(overrides)) {
      if (typeof v === 'string' && v.trim().length > 0 && !isKeyLikeString(v)) {
        mergedFlat[k] = v;
      }
    }
  }
  // Ensure any missing or empty Myanmar entry falls back to English text
  for (const [k, enVal] of Object.entries(BASE_EN_FLAT)) {
    if (!mergedFlat[k] || !mergedFlat[k].trim() || isKeyLikeString(mergedFlat[k])) {
      mergedFlat[k] = enVal;
    }
  }
  const nested = unflattenTranslationObject(mergedFlat);
  i18n.addResourceBundle('my', 'translation', nested, true, true);
  if (i18n.isInitialized && i18n.language === 'my') {
    i18n.changeLanguage('my').catch(() => undefined);
  }
}

const initialLanguage: AppLanguage = readSavedVisitorLanguage() || detectDefaultLanguage();

if (!i18n.isInitialized) {
  i18n.use(initReactI18next).init({
    resources: {
      en: { translation: enTranslations },
      my: { translation: myTranslations },
    },
    lng: initialLanguage,
    fallbackLng: 'en',
    interpolation: {
      escapeValue: false,
    },
    returnEmptyString: false,
    returnNull: false,
    parseMissingKeyHandler: (key: string) => {
      if (BASE_EN_FLAT[key] && !isKeyLikeString(BASE_EN_FLAT[key])) {
        return BASE_EN_FLAT[key];
      }
      const lastSegment = key.split('.').pop() || key;
      return lastSegment
        .replace(/([A-Z])/g, ' $1')
        .replace(/^./, (c) => c.toUpperCase())
        .trim();
    },
  });
}

loadMyanmarFontIfNeeded(initialLanguage);

export default i18n;
