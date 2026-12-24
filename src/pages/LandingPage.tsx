import React, { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { collection, doc, getDoc, getDocs, limit, query, where } from 'firebase/firestore';
import {
  ArrowRight,
  ArrowUpRight,
  Award,
  Calendar,
  Check,
  CheckCircle2,
  ChevronDown,
  ClipboardCheck,
  Clock,
  GraduationCap,
  KeyRound,
  Loader2,
  Menu,
  MessageCircle,
  Moon,
  Send,
  Sun,
  X,
} from 'lucide-react';
import { db, isFirestoreQuotaError } from '../firebase/config';
import { isQuotaPaused, markQuotaExceeded } from '../utils/firestoreQuotaGuard';
import {
  getDashboardPathForRole,
  POST_LOGIN_REDIRECT_KEY,
  useAuth,
} from '../context/AuthContext';
import { isKeyLikeString } from '../i18n';
import { LanguageSwitch } from '../components/LanguageSwitch';
import { buildDemoDataset } from '../data/demoData';
import {
  DEFAULT_FAQS,
  DEFAULT_LANDING_CONFIG,
  DEFAULT_PRIVACY_POLICY,
  DEFAULT_TERMS_OF_SERVICE,
  DEFAULT_TESTIMONIALS,
} from '../data/placementBank';
import {
  FaqItem,
  GeneralSettings,
  LandingPageConfig,
  Level,
  PublicSiteConfig,
  TestimonialItem,
  WebsiteCourse,
} from '../types/hq';
import {
  checkJoinCodeDetails,
  JoinCodeCheckResult,
  redeemJoinCode,
  submitPublicLead,
} from '../services/firestoreService';
import {
  formatJoinCodeInput,
  isJoinCodeComplete,
  TEACHER_HEIN_AVATAR,
} from '../utils/myanmar';
import {
  buildWebsiteCourseCtaHref,
  formatWebsiteCourseFormatLabel,
  formatWebsiteCoursePrice,
  formatWebsiteCourseScheduleDisplay,
  getCachedWebsiteCourses,
  isLegacySeededWebsiteCourse,
  normalizeLevelLabelToFilterId,
  setCachedWebsiteCourses,
} from '../utils/websiteCourses';
import {
  DEFAULT_SCHOOL_TIMEZONE,
  detectBrowserTimeZone,
  getCityLabelForTimeZone,
  normalizeTimeZone,
  suggestCountryFromTimeZone,
} from '../utils/worldTime';
import {
  CountryTimeZoneSelector,
  CountryTimeZoneValue,
  PublicVisitorTimeZoneBar,
} from '../components/WorldTimeComponents';
import liveClassroomImg from '../assets/images/heinfinity_live_classroom_1795795245998.jpg';
import practiceDeskImg from '../assets/images/heinfinity_practice_desk_1795795245315.jpg';
import { getSeasonalThemeState } from '../config/seasonalTheme';
import {
  ButtonSnowCap,
  CourseCardOrnament,
  HeroSnowfall,
  HomepageBulbGarland,
  PineWreathRing,
  SnowSectionDivider,
} from '../components/seasonal/SeasonalBulbsAndDetails';
import {
  LazyFooterPineRow,
  LazyHeroChristmasVillage,
} from '../components/seasonal/LazyChristmasVillage';

const LEGACY_INVENTED_TESTIMONIAL_IDS = new Set(['test_01', 'test_02', 'test_03', 'test_04']);

function isLegacyOrInvalidText(val?: string): boolean {
  if (!val || !val.trim()) return true;
  if (isKeyLikeString(val)) return true;
  if (/\bielts\b|4-skill|4 skill|bangkok,\s*tokyo,\s*singapore/i.test(val)) return true;
  return false;
}

function cleanPublicText(customVal: string | undefined, fallbackVal: string): string {
  if (!customVal || isLegacyOrInvalidText(customVal)) return fallbackVal;
  return customVal;
}

function mergeLandingConfig(partial?: Partial<LandingPageConfig>): LandingPageConfig {
  if (!partial) return DEFAULT_LANDING_CONFIG;

  const cleanedMetrics = Array.isArray(partial.trustMetrics)
    ? partial.trustMetrics.filter(
        (m) =>
          m &&
          m.value?.trim() &&
          m.label?.trim() &&
          !/1,200\+|14 countries|\bielts\b|Cambridge Empower & IELTS|Average cohort attendance/i.test(
            `${m.value} ${m.label}`
          )
      )
    : [];

  const cleanedCredentials =
    Array.isArray(partial.aboutCredentials) &&
    partial.aboutCredentials.length > 0 &&
    !partial.aboutCredentials.some((c) => isLegacyOrInvalidText(c))
      ? partial.aboutCredentials
      : DEFAULT_LANDING_CONFIG.aboutCredentials;

  const cleanedTiers =
    Array.isArray(partial.pricingTiers) &&
    partial.pricingTiers.length > 0 &&
    !partial.pricingTiers.some(
      (tier) =>
        isLegacyOrInvalidText(tier.summary) ||
        tier.features?.some((f) => isLegacyOrInvalidText(f))
    )
      ? partial.pricingTiers
      : DEFAULT_LANDING_CONFIG.pricingTiers;

  const studentsFrom = Array.isArray(partial.studentsFrom)
    ? partial.studentsFrom.map((s) => String(s).trim()).filter(Boolean)
    : [];

  return {
    ...DEFAULT_LANDING_CONFIG,
    ...partial,
    announcementText: cleanPublicText(
      partial.announcementText,
      DEFAULT_LANDING_CONFIG.announcementText || ''
    ),
    heroKicker: cleanPublicText(partial.heroKicker, DEFAULT_LANDING_CONFIG.heroKicker),
    heroHeadline: cleanPublicText(partial.heroHeadline, DEFAULT_LANDING_CONFIG.heroHeadline),
    heroHighlight: cleanPublicText(partial.heroHighlight, DEFAULT_LANDING_CONFIG.heroHighlight),
    heroSubheadline: cleanPublicText(
      partial.heroSubheadline,
      DEFAULT_LANDING_CONFIG.heroSubheadline
    ),
    heroPrimaryCtaLabel: cleanPublicText(
      partial.heroPrimaryCtaLabel,
      DEFAULT_LANDING_CONFIG.heroPrimaryCtaLabel
    ),
    heroSecondaryCtaLabel: cleanPublicText(
      partial.heroSecondaryCtaLabel,
      DEFAULT_LANDING_CONFIG.heroSecondaryCtaLabel
    ),
    heroCaptionTitle: cleanPublicText(
      partial.heroCaptionTitle,
      DEFAULT_LANDING_CONFIG.heroCaptionTitle
    ),
    heroCaptionBody: cleanPublicText(
      partial.heroCaptionBody,
      DEFAULT_LANDING_CONFIG.heroCaptionBody
    ),
    studentsFrom,
    trustMetrics: cleanedMetrics,
    aboutTitle: cleanPublicText(partial.aboutTitle, DEFAULT_LANDING_CONFIG.aboutTitle),
    aboutBio: cleanPublicText(partial.aboutBio, DEFAULT_LANDING_CONFIG.aboutBio),
    aboutCredentials: cleanedCredentials,
    pricingHeading: cleanPublicText(partial.pricingHeading, DEFAULT_LANDING_CONFIG.pricingHeading),
    pricingSubheading: cleanPublicText(
      partial.pricingSubheading,
      DEFAULT_LANDING_CONFIG.pricingSubheading
    ),
    pricingTiers: cleanedTiers,
  };
}

export const LandingPage: React.FC = () => {
  const {
    firebaseUser,
    profile,
    effectiveProfile,
    effectiveRole,
    isDemoSandbox,
    ownerViewMode,
    loading,
    authError,
    signInWithGoogle,
    language,
    darkMode,
    toggleDarkMode,
  } = useAuth();
  const { t, i18n } = useTranslation();
  const seasonalTheme = getSeasonalThemeState();
  const navigate = useNavigate();
  const { joinCode: pathJoinCode } = useParams<{ joinCode?: string }>();
  const [searchParams] = useSearchParams();
  const initialJoin = pathJoinCode || searchParams.get('code') || searchParams.get('join') || '';

  // Navigation & modals
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [signInPanelOpen, setSignInPanelOpen] = useState(Boolean(initialJoin));
  const [legalModal, setLegalModal] = useState<'privacy' | 'terms' | null>(null);

  // Returning user join code (preserved across Google sign-in cancel/close)
  const [joinCodeInput, setJoinCodeInput] = useState(() => {
    const fromStorage = (() => {
      try {
        return sessionStorage.getItem('heinfinity_pending_join_code') || '';
      } catch {
        return '';
      }
    })();
    return formatJoinCodeInput(initialJoin || fromStorage);
  });
  const [joinCodeChecking, setJoinCodeChecking] = useState(false);
  const [joinCodeResult, setJoinCodeResult] = useState<JoinCodeCheckResult | null>(null);
  const [joinCodeError, setJoinCodeError] = useState<string | null>(null);
  const [joiningNow, setJoiningNow] = useState(false);

  // Public Firestore content (editable in Owner › Website › Courses & Settings)
  const [levels, setLevels] = useState<Level[]>([]);
  const [websiteCourses, setWebsiteCourses] = useState<WebsiteCourse[]>(() =>
    getCachedWebsiteCourses().filter(
      (c) => c.visible && c.status === 'published' && !isLegacySeededWebsiteCourse(c)
    )
  );
  const [landing, setLanding] = useState<LandingPageConfig>(DEFAULT_LANDING_CONFIG);
  const [testimonials, setTestimonials] = useState<TestimonialItem[]>(DEFAULT_TESTIMONIALS);
  const [faqs, setFaqs] = useState<FaqItem[]>(DEFAULT_FAQS);
  const [privacyPolicy, setPrivacyPolicy] = useState<string>(DEFAULT_PRIVACY_POLICY);
  const [termsOfService, setTermsOfService] = useState<string>(DEFAULT_TERMS_OF_SERVICE);
  const [openFaqId, setOpenFaqId] = useState<string>(DEFAULT_FAQS[0]?.id || '');
  const [selectedLevel, setSelectedLevel] = useState<string>('ALL');

  // Time zone & international payment settings
  const [schoolTimeZone, setSchoolTimeZone] = useState<string>(DEFAULT_SCHOOL_TIMEZONE);
  const [intlPaymentsEnabled, setIntlPaymentsEnabled] = useState<boolean>(false);
  const [intlCurrencyLabels, setIntlCurrencyLabels] = useState<string[]>([]);
  const [visitorLocation, setVisitorLocation] = useState<CountryTimeZoneValue>(() => {
    const detectedTz = detectBrowserTimeZone();
    const { country, tzOption } = suggestCountryFromTimeZone(detectedTz);
    return {
      country: country.code,
      countryName: country.name,
      timeZone: tzOption.tz,
    };
  });

  // Image error resilience
  const [heroImgSrc, setHeroImgSrc] = useState<string>(TEACHER_HEIN_AVATAR);
  const [classroomImgFailed, setClassroomImgFailed] = useState(false);
  const [practiceImgFailed, setPracticeImgFailed] = useState(false);

  // Section 11: Quick Inquiry form state
  const [inqName, setInqName] = useState('');
  const [inqContact, setInqContact] = useState('');
  const [inqGoal, setInqGoal] = useState('');
  const [inqSubmitting, setInqSubmitting] = useState(false);
  const [inqError, setInqError] = useState('');
  const [inqDone, setInqDone] = useState(false);

  const dashboardPath = useMemo(
    () => getDashboardPathForRole(effectiveRole, ownerViewMode),
    [effectiveRole, ownerViewMode]
  );
  const isSignedIn = Boolean(!loading && effectiveProfile && effectiveRole);

  // Persist pending join code across Google Sign-In
  useEffect(() => {
    if (initialJoin) {
      sessionStorage.setItem('heinfinity_pending_join_code', initialJoin.toUpperCase());
      setSignInPanelOpen(true);
    }
  }, [initialJoin]);

  // Keep hero image synced with editable landing config
  useEffect(() => {
    const customUrl = (landing.heroPhotoUrl || '').trim();
    setHeroImgSrc(customUrl || TEACHER_HEIN_AVATAR);
  }, [landing.heroPhotoUrl]);

  // One-time load of public Owner-editable Website Courses (uses local cache on quota pause or failure)
  useEffect(() => {
    let active = true;
    const cached = getCachedWebsiteCourses().filter(
      (c) => c.visible && c.status === 'published' && !isLegacySeededWebsiteCourse(c)
    );
    if (cached.length > 0) {
      setWebsiteCourses(cached);
    }
    if (isQuotaPaused()) {
      return () => {
        active = false;
      };
    }

    const q = query(
      collection(db, 'websiteCourses'),
      where('visible', '==', true),
      where('status', '==', 'published'),
      limit(25)
    );
    void getDocs(q)
      .then((snap) => {
        if (!active) return;
        const liveCourses = snap.docs
          .map((d) => d.data() as WebsiteCourse)
          .filter((c) => !isLegacySeededWebsiteCourse(c))
          .sort((a, b) => (a.displayOrder ?? 999) - (b.displayOrder ?? 999));
        setWebsiteCourses(liveCourses);
        setCachedWebsiteCourses(liveCourses);
      })
      .catch((err) => {
        if (isFirestoreQuotaError(err)) markQuotaExceeded();
        console.warn('[LandingPage] Using cached websiteCourses (Firestore unavailable or quota reached):', err);
        if (active) setWebsiteCourses(cached);
      });
    return () => {
      active = false;
    };
  }, []);

  // Load published levels + Settings > Website config from Firestore (one-time load, respects quota pause)
  useEffect(() => {
    let active = true;
    async function loadPublicSite() {
      const demo = buildDemoDataset();
      const sanitizePublicLevels = (list: Level[]) =>
        list.map((lvl) => ({
          ...lvl,
          name: lvl.name.replace(/\s*&\s*IELTS/gi, '').replace(/\bIELTS\b/gi, '').trim(),
          description: (lvl.description || '')
            .replace(/High-band IELTS Academic\/General\s*&\s*/gi, 'Empower C1 ')
            .replace(/\bIELTS\b/gi, 'Empower'),
        }));

      if (isQuotaPaused()) {
        if (active) {
          setLevels(sanitizePublicLevels(demo.levels));
        }
        return;
      }

      try {
        const [lvlSnap, pubSnap, genSnap] = await Promise.all([
          getDocs(query(collection(db, 'levels'), where('published', '==', true), limit(25))).catch((err) => {
            if (isFirestoreQuotaError(err)) markQuotaExceeded();
            return null;
          }),
          getDoc(doc(db, 'settings', 'public')),
          getDoc(doc(db, 'settings', 'general')).catch(() => null),
        ]);
        if (!active) return;

        const loadedLevels = lvlSnap
          ? lvlSnap.docs.map((d) => d.data() as Level).sort((a, b) => a.order - b.order)
          : [];

        setLevels(
          sanitizePublicLevels(loadedLevels.length > 0 ? loadedLevels : demo.levels)
        );

        if (genSnap && genSnap.exists()) {
          const genData = genSnap.data() as Partial<GeneralSettings>;
          if (genData.timezone) setSchoolTimeZone(normalizeTimeZone(genData.timezone));
          setIntlPaymentsEnabled(Boolean(genData.internationalPaymentsEnabled));
          if (genData.internationalCurrencies) {
            setIntlCurrencyLabels(
              genData.internationalCurrencies.filter((c) => c.enabled).map((c) => c.code)
            );
          }
        }

        if (pubSnap.exists()) {
          const cfg = pubSnap.data() as Partial<PublicSiteConfig>;
          setLanding(mergeLandingConfig(cfg.landingConfig));
          if (Array.isArray(cfg.testimonials)) {
            const realTestimonials = cfg.testimonials.filter(
              (item) =>
                item &&
                !LEGACY_INVENTED_TESTIMONIAL_IDS.has(item.id) &&
                !/\bielts\b/i.test(`${item.levelLabel} ${item.quote} ${item.resultBadge || ''}`)
            );
            setTestimonials(realTestimonials);
          }
          if (cfg.faqs && cfg.faqs.length > 0) {
            const cleanFaqs = cfg.faqs.filter(
              (f) => !/\bielts\b/i.test(`${f.question} ${f.answer}`)
            );
            setFaqs(cleanFaqs.length > 0 ? cleanFaqs : DEFAULT_FAQS);
            setOpenFaqId((cleanFaqs[0] || DEFAULT_FAQS[0])?.id || '');
          }
          if (cfg.privacyPolicy) setPrivacyPolicy(cfg.privacyPolicy);
          if (cfg.termsOfService) setTermsOfService(cfg.termsOfService);
        }
      } catch {
        if (!active) return;
        setLevels(sanitizePublicLevels(demo.levels));
      }
    }
    loadPublicSite();
    return () => {
      active = false;
    };
  }, []);

  // Section 1: Redirect to role dashboard ONLY right after the user signs in.
  // If an already signed-in user opens "/", stay on "/" and show "Go to my dashboard" (no logout).
  useEffect(() => {
    if (!loading && effectiveProfile && effectiveRole) {
      let shouldRedirectAfterSignIn = false;
      try {
        shouldRedirectAfterSignIn = sessionStorage.getItem(POST_LOGIN_REDIRECT_KEY) === '1';
      } catch {
        shouldRedirectAfterSignIn = false;
      }
      if (shouldRedirectAfterSignIn) {
        try {
          sessionStorage.removeItem(POST_LOGIN_REDIRECT_KEY);
        } catch {
          // Ignore
        }
        navigate(dashboardPath, { replace: true });
      }
    }
  }, [loading, effectiveProfile, effectiveRole, dashboardPath, navigate]);

  const handleCheckJoinCode = async (e: React.FormEvent) => {
    e.preventDefault();
    const formatted = formatJoinCodeInput(joinCodeInput);
    setJoinCodeInput(formatted);
    if (!isJoinCodeComplete(formatted)) return;
    setJoinCodeChecking(true);
    setJoinCodeError(null);
    setJoinCodeResult(null);
    try {
      const res = await checkJoinCodeDetails(formatted);
      if (res.status === 'invalid') {
        setJoinCodeError(t('landing.joinCodeInvalid'));
        return;
      }
      if (res.status === 'expired') {
        setJoinCodeError(t('landing.joinCodeExpired'));
        return;
      }
      if (res.status === 'full') {
        setJoinCodeError(t('landing.joinCodeFull'));
        return;
      }
      setJoinCodeResult(res);
      try {
        sessionStorage.setItem('heinfinity_pending_join_code', formatted);
      } catch {
        // Ignore storage error
      }
      // If already signed in as a real user, join immediately and open student dashboard
      if (profile && !isDemoSandbox) {
        setJoiningNow(true);
        try {
          await redeemJoinCode(formatted, profile);
          try {
            sessionStorage.removeItem('heinfinity_pending_join_code');
          } catch {
            // Ignore
          }
          navigate('/app', { replace: true });
        } catch (err) {
          setJoinCodeError(err instanceof Error ? err.message : t('landing.joinCodeInvalid'));
        } finally {
          setJoiningNow(false);
        }
      }
    } catch {
      setJoinCodeError(t('landing.joinCodeInvalid'));
    } finally {
      setJoinCodeChecking(false);
    }
  };

  const handleJoinAndSignIn = async () => {
    const formatted = formatJoinCodeInput(joinCodeInput);
    if (formatted) {
      try {
        sessionStorage.setItem('heinfinity_pending_join_code', formatted);
      } catch {
        // Ignore
      }
    }
    await signInWithGoogle();
  };

  const handleQuickInquiry = async (e: React.FormEvent) => {
    e.preventDefault();
    setInqError('');
    if (!inqName.trim() || !inqContact.trim()) {
      setInqError(t('landing.inquiryErrorMissing'));
      return;
    }
    setInqSubmitting(true);
    try {
      await submitPublicLead({
        fullName: inqName.trim(),
        email: '',
        phoneTelegram: inqContact.trim(),
        country: visitorLocation.country,
        countryName: visitorLocation.countryName,
        timeZone: visitorLocation.timeZone,
        city: getCityLabelForTimeZone(visitorLocation.timeZone),
        goals: inqGoal.trim() || 'Quick question from website home page',
        source: 'Website',
        stage: 'New inquiry',
        notes: `Submitted from Landing Page Quick Inquiry (${visitorLocation.countryName} · ${visitorLocation.timeZone})`,
      });
      setInqDone(true);
      setInqName('');
      setInqContact('');
      setInqGoal('');
    } catch {
      setInqError(t('landing.inquiryErrorFailed'));
    } finally {
      setInqSubmitting(false);
    }
  };

  const filteredCourses = useMemo(
    () =>
      selectedLevel === 'ALL'
        ? websiteCourses
        : websiteCourses.filter(
            (c) => normalizeLevelLabelToFilterId(c.levelLabel) === selectedLevel
          ),
    [websiteCourses, selectedLevel]
  );

  const scrollToSignIn = () => {
    setSignInPanelOpen(true);
    setMobileNavOpen(false);
    const el = document.getElementById('signin');
    if (el) el.scrollIntoView({ behavior: 'smooth', block: 'center' });
  };

  const paymentSummaryText = intlPaymentsEnabled
    ? `KBZPay · WavePay · AYA Pay · CB Pay · Myanmar Bank Transfer · International (${
        intlCurrencyLabels.length > 0 ? intlCurrencyLabels.join(', ') : 'Wise / PayPal'
      })`
    : 'KBZPay · WavePay · AYA Pay · CB Pay · Myanmar Bank Transfer';

  return (
    <div className="min-h-screen hq-overflow-x-safe bg-[#FAF5F4] dark:bg-[#141113] text-[#1F1A1C] dark:text-[#F4EDEF] antialiased selection:bg-[#8A1F31]/15 selection:text-[#8A1F31]">
      {/* Optional Owner-Controlled Announcement Strip */}
      {landing.announcementEnabled && landing.announcementText?.trim() && (
        <div className="bg-[#8A1F31] text-white text-xs sm:text-[13px] py-2.5 px-4 text-center">
          <div className="max-w-[1200px] mx-auto flex flex-wrap items-center justify-center gap-x-3 gap-y-1">
            <span>{landing.announcementText}</span>
            <Link
              to="/placement"
              className="underline underline-offset-4 font-semibold text-[#FFD23F] hover:text-white transition-colors whitespace-nowrap"
            >
              {t('landing.startLevelTest')}
            </Link>
          </div>
        </div>
      )}

      {/* SECTION 1: STRICT 3-ZONE STICKY TOP NAVIGATION (no overflow at 1440, 1280, 1024, 768, 390) */}
      <header className="sticky top-0 z-40 min-h-[72px] bg-[#FAF5F4]/92 dark:bg-[#141113]/92 backdrop-blur-md border-b border-[#EFE5E3] dark:border-[#2E272B]">
        <div className="max-w-[1200px] min-h-[72px] mx-auto px-3.5 sm:px-6 lg:px-8 flex items-center justify-between gap-2 sm:gap-4">
          {/* Zone 1: Wordmark */}
          <Link
            to="/"
            className="font-heading text-base sm:text-lg font-bold tracking-tight text-[#1F1A1C] dark:text-[#F4EDEF] whitespace-nowrap shrink-0"
          >
            Heinfinity <span className="text-[#8A1F31] dark:text-[#E0596F]">English</span>
          </Link>

          {/* Zone 2: Single-Line Links */}
          <nav
            aria-label="Main navigation"
            className="hidden lg:flex items-center gap-3.5 xl:gap-5 text-xs xl:text-sm font-medium text-[#5C5256] dark:text-[#C4B9BD] min-w-0"
          >
            {websiteCourses.length > 0 && (
              <a
                href="#courses"
                className="whitespace-nowrap shrink-0 hover:text-[#1F1A1C] dark:hover:text-white transition-colors"
              >
                {t('nav.courses')}
              </a>
            )}
            <a
              href="#method"
              className="whitespace-nowrap shrink-0 hover:text-[#1F1A1C] dark:hover:text-white transition-colors"
            >
              {t('nav.method')}
            </a>
            {landing.showTestimonials && testimonials.length > 0 && (
              <a
                href="#results"
                className="whitespace-nowrap shrink-0 hover:text-[#1F1A1C] dark:hover:text-white transition-colors"
              >
                {t('nav.results')}
              </a>
            )}
            <a
              href="#pricing"
              className="whitespace-nowrap shrink-0 hover:text-[#1F1A1C] dark:hover:text-white transition-colors"
            >
              {t('nav.pricing')}
            </a>
            {isSignedIn ? (
              <Link
                to={dashboardPath}
                className="whitespace-nowrap shrink-0 font-semibold text-[#8A1F31] dark:text-[#E0596F] hover:underline transition-colors"
              >
                {t('landing.goToDashboard')}
              </Link>
            ) : (
              <button
                type="button"
                onClick={scrollToSignIn}
                className="whitespace-nowrap shrink-0 hover:text-[#8A1F31] dark:hover:text-[#E0596F] transition-colors cursor-pointer"
              >
                {t('nav.signIn')}
              </button>
            )}
          </nav>

          {/* Zone 3: Language Switch + Single Primary CTA + Mobile Toggle */}
          <div className="flex items-center gap-1.5 sm:gap-2.5 shrink-0">
            <LanguageSwitch compact />
            <Link
              to="/placement"
              className="hq-btn-primary text-xs sm:text-[13px] py-2 px-2.5 sm:px-3.5 whitespace-nowrap shrink-0"
            >
              <span className="hidden xl:inline">{t('landing.takeFreeTest')}</span>
              <span className="inline xl:hidden">{t('landing.takeFreeTestShort')}</span>
            </Link>
            <button
              type="button"
              onClick={() => setMobileNavOpen((v) => !v)}
              aria-label={t('common.toggleMenu')}
              className="lg:hidden w-9 h-9 sm:w-10 sm:h-10 rounded-xl border border-[#EFE5E3] dark:border-[#2E272B] bg-white dark:bg-[#1F1A1D] flex items-center justify-center text-[#1F1A1C] dark:text-[#F4EDEF] cursor-pointer shrink-0"
            >
              {mobileNavOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
            </button>
          </div>
        </div>

        {/* Mobile Drawer */}
        {mobileNavOpen && (
          <div className="lg:hidden bg-white dark:bg-[#1B171A] border-b border-[#EFE5E3] dark:border-[#2E272B] px-5 py-4 space-y-2 shadow-lg">
            {[
              ...(websiteCourses.length > 0
                ? [{ href: '#courses', label: t('landing.coursesKicker') }]
                : []),
              { href: '#method', label: t('landing.methodKicker') },
              ...(landing.showTestimonials && testimonials.length > 0
                ? [{ href: '#results', label: t('nav.results') }]
                : []),
              { href: '#pricing', label: t('landing.pricingKicker') },
              { href: '#faq', label: t('landing.faqKicker') },
            ].map((item) => (
              <a
                key={item.href}
                href={item.href}
                onClick={() => setMobileNavOpen(false)}
                className="block py-2 text-sm font-medium text-[#1F1A1C] dark:text-[#F4EDEF] border-b border-[#EFE5E3]/70 dark:border-[#2E272B]/70"
              >
                {item.label}
              </a>
            ))}
            <div className="pt-2 flex items-center justify-between gap-2 pb-1">
              <span className="text-xs font-medium text-[#6E6468] dark:text-[#A89CA0]">
                {t('common.language')}
              </span>
              <LanguageSwitch compact />
            </div>
            <div className="pt-1 flex flex-wrap gap-2">
              {isSignedIn ? (
                <Link
                  to={dashboardPath}
                  onClick={() => setMobileNavOpen(false)}
                  className="hq-btn-primary text-xs flex-1 justify-center"
                >
                  {t('landing.goToDashboard')}
                  <ArrowRight className="w-3.5 h-3.5 shrink-0" />
                </Link>
              ) : (
                <button
                  type="button"
                  onClick={scrollToSignIn}
                  className="hq-btn-secondary text-xs flex-1"
                >
                  {t('landing.studentStaffSignIn')}
                </button>
              )}
              <Link
                to="/trial"
                onClick={() => setMobileNavOpen(false)}
                className="hq-btn-ghost text-xs flex-1"
              >
                {t('landing.bookFreeTrial')}
              </Link>
            </div>
          </div>
        )}
      </header>

      {/* Colourful storybook bulb garland under the homepage menu bar */}
      {seasonalTheme.isActive && (
        <HomepageBulbGarland language={i18n.language || language} />
      )}

      <main className="max-w-[1200px] mx-auto px-5 sm:px-8">
        {/* SECTION 2: HERO (2-COLUMN SPLIT, BALANCED VERTICAL ALIGNMENT) */}
        <section className="relative overflow-hidden pt-8 sm:pt-12 pb-6 sm:pb-10">
          {/* Light snowfall in the hero only (<= 22 desktop / 10 phone, z-0 behind content & never over forms) */}
          {seasonalTheme.isActive && <HeroSnowfall />}
          <div className="relative z-10 grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-12 items-center">
            {/* Left Copy & Conversion Column */}
            <div className="lg:col-span-7 flex flex-col justify-center space-y-6">
              <div className="space-y-4">
                <p className="text-xs sm:text-[13px] font-medium text-[#8A1F31] dark:text-[#E0596F] tracking-wide">
                  {t('landing.heroKicker')}
                </p>

                <h1 className="font-heading text-4xl sm:text-5xl lg:text-[54px] font-bold leading-[1.08] tracking-tight text-[#1F1A1C] dark:text-[#F4EDEF] [text-wrap:balance]">
                  {t('landing.heroHeadline')}{' '}
                  <span className="block mt-1 text-[#8A1F31] dark:text-[#E0596F]">
                    <span className="hq-gold-underline">
                      {t('landing.heroHighlight')}
                    </span>
                  </span>
                </h1>

                <p className="text-base sm:text-[17px] text-[#5C5256] dark:text-[#C5B8BC] max-w-[58ch] leading-relaxed">
                  {t('landing.heroSubheadline')}
                </p>

                {/* Primary & Secondary Conversion Actions */}
                <div className="flex flex-wrap items-center gap-3 pt-1">
                  <Link
                    to="/placement"
                    className="hq-btn-primary relative overflow-visible text-sm sm:text-[15px] py-3 px-5"
                  >
                    {seasonalTheme.isActive && <ButtonSnowCap />}
                    <ClipboardCheck className="w-4 h-4 shrink-0" />
                    {t('landing.heroPrimaryCta')}
                  </Link>
                  <Link
                    to="/trial"
                    className="hq-btn-secondary relative overflow-visible text-sm sm:text-[15px] py-3 px-5"
                  >
                    {seasonalTheme.isActive && <ButtonSnowCap />}
                    <Calendar className="w-4 h-4 text-[#8A1F31] dark:text-[#E0596F] shrink-0" />
                    {t('landing.heroSecondaryCta')}
                  </Link>
                </div>
              </div>

              {/* Returning Student / Teacher Sign-in Strip (plain, clear, never covered by snow) */}
              <div
                id="signin"
                className="relative z-20 rounded-2xl bg-white dark:bg-[#1E191C] border border-[#EFE5E3] dark:border-[#2E272B] p-5 space-y-3.5 shadow-[0_4px_20px_rgba(31,26,28,0.04)]"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="text-xs font-medium text-[#5C5256] dark:text-[#C4B9BD]">
                    {t('landing.alreadyEnrolled')}
                  </div>
                  {!isSignedIn && (
                    <button
                      type="button"
                      onClick={() => setSignInPanelOpen((v) => !v)}
                      className="text-xs font-medium text-[#8A1F31] dark:text-[#E0596F] hover:underline cursor-pointer"
                    >
                      {signInPanelOpen ? t('landing.hideJoinCode') : t('landing.haveJoinCode')}
                    </button>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-2.5">
                  {isSignedIn ? (
                    <Link
                      to={dashboardPath}
                      className="hq-btn-primary text-xs sm:text-sm py-2.5 px-4"
                    >
                      <GraduationCap className="w-4 h-4 shrink-0" />
                      {t('landing.goToDashboard')}
                      <ArrowRight className="w-3.5 h-3.5 shrink-0" />
                    </Link>
                  ) : (
                    <button
                      type="button"
                      onClick={signInWithGoogle}
                      disabled={Boolean(firebaseUser && loading)}
                      className="hq-btn-primary text-xs sm:text-sm py-2.5 px-4"
                    >
                      <GraduationCap className="w-4 h-4 shrink-0" />
                      {firebaseUser && loading
                        ? t('landing.openingPortal')
                        : t('landing.signInWithGoogle')}
                      <ArrowRight className="w-3.5 h-3.5 shrink-0" />
                    </button>
                  )}
                  <Link to="/enroll" className="hq-btn-ghost text-xs sm:text-sm py-2.5">
                    {t('landing.enrollDirectly')}
                  </Link>
                </div>

                {authError && (
                  <div className="text-xs font-medium text-[#A42620] dark:text-[#F48A84] bg-[#FCEBEA] dark:bg-[#C4342D]/15 border border-[#C4342D]/25 rounded-xl px-3.5 py-2.5">
                    {authError}
                  </div>
                )}

                {signInPanelOpen && (
                  <form
                    onSubmit={handleCheckJoinCode}
                    className="pt-3 border-t border-[#EFE5E3] dark:border-[#2E272B] space-y-2.5"
                  >
                    <label
                      htmlFor="landing-join-code"
                      className="block text-xs text-[#6E6468] dark:text-[#A89CA0]"
                    >
                      {t('landing.enterJoinCodePrompt')}
                    </label>
                    <div className="flex flex-col sm:flex-row gap-2">
                      <div className="relative flex-1">
                        <KeyRound className="w-4 h-4 text-[#9A8F93] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                        <input
                          id="landing-join-code"
                          type="text"
                          value={joinCodeInput}
                          onChange={(e) => {
                            const next = formatJoinCodeInput(e.target.value);
                            setJoinCodeInput(next);
                            setJoinCodeResult(null);
                            setJoinCodeError(null);
                          }}
                          placeholder={t('landing.joinCodePlaceholder')}
                          autoComplete="off"
                          spellCheck={false}
                          className="hq-input hq-input-with-icon font-mono uppercase tracking-wider text-xs sm:text-sm"
                        />
                      </div>
                      <button
                        type="submit"
                        disabled={!isJoinCodeComplete(joinCodeInput) || joinCodeChecking || joiningNow}
                        className="hq-btn-secondary w-full sm:w-auto text-xs sm:text-sm min-h-[44px] disabled:opacity-45 disabled:cursor-not-allowed"
                      >
                        {(joinCodeChecking || joiningNow) && (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        )}
                        {joiningNow
                          ? t('landing.joiningClass')
                          : joinCodeChecking
                            ? t('landing.checkingCode')
                            : t('landing.joinClassBtn')}
                      </button>
                    </div>

                    {joinCodeError && (
                      <div className="text-xs font-medium text-[#A42620] dark:text-[#F48A84] bg-[#FCEBEA] dark:bg-[#C4342D]/15 border border-[#C4342D]/25 rounded-xl px-3.5 py-2.5">
                        {joinCodeError}
                      </div>
                    )}

                    {joinCodeResult && joinCodeResult.status === 'valid' && (
                      <div className="rounded-xl border border-emerald-200 dark:border-emerald-800/50 bg-emerald-50 dark:bg-emerald-950/30 p-3.5 space-y-2.5">
                        <div className="text-xs sm:text-sm font-semibold text-emerald-900 dark:text-emerald-200">
                          ✓ {joinCodeResult.levelId || 'Class'} ·{' '}
                          {joinCodeResult.className || joinCodeResult.code}
                          {joinCodeResult.scheduleDisplay
                            ? ` · ${joinCodeResult.scheduleDisplay}`
                            : ''}
                          {joinCodeResult.teacherDisplay
                            ? ` — ${joinCodeResult.teacherDisplay}`
                            : ''}
                        </div>
                        {!isSignedIn && (
                          <button
                            type="button"
                            onClick={() => void handleJoinAndSignIn()}
                            className="hq-btn-primary w-full sm:w-auto text-xs py-2 px-4"
                          >
                            <GraduationCap className="w-4 h-4 shrink-0" />
                            {t('landing.signInToJoin')}
                            <ArrowRight className="w-3.5 h-3.5 shrink-0" />
                          </button>
                        )}
                      </div>
                    )}
                  </form>
                )}
              </div>
            </div>

            {/* Right Portrait Column */}
            <div className="lg:col-span-5 flex flex-col">
              <div className="w-full rounded-3xl overflow-hidden bg-[#261E21] border border-[#EFE5E3] dark:border-[#2E272B] shadow-[0_14px_40px_rgba(31,26,28,0.12)] relative min-h-[380px] sm:min-h-[440px]">
                <img
                  src={heroImgSrc}
                  alt={t('landing.heroAlt')}
                  referrerPolicy="no-referrer"
                  onError={() => {
                    if (heroImgSrc !== TEACHER_HEIN_AVATAR) setHeroImgSrc(TEACHER_HEIN_AVATAR);
                  }}
                  className="w-full h-full object-cover object-top"
                />
                <div className="absolute inset-0 bg-gradient-to-t from-[#1F1A1C]/90 via-[#1F1A1C]/25 to-transparent" />
                <div className="absolute bottom-0 inset-x-0 p-6 sm:p-7 text-white space-y-1.5">
                  <div className="text-xs font-semibold uppercase tracking-wider text-[#FFD23F]">
                    {t('landing.teacherCardTitle')}
                  </div>
                  <p className="text-sm text-white/90 leading-relaxed max-w-[38ch]">
                    {t('landing.teacherCardText')}
                  </p>
                </div>
              </div>

              {/* Optional Owner-configured "Students from: ..." chips (hidden if empty) */}
              {landing.studentsFrom && landing.studentsFrom.length > 0 && (
                <div className="mt-3 flex flex-wrap items-center gap-1.5 px-1">
                  <span className="text-xs font-semibold text-[#6E6468] dark:text-[#A89CA0]">
                    {t('landing.studentsFrom')}:
                  </span>
                  {landing.studentsFrom.map((place, idx) => (
                    <span
                      key={`${place}-${idx}`}
                      className="inline-flex items-center rounded-md bg-white dark:bg-[#1E191C] border border-[#E6DAD6] dark:border-[#2E272B] px-2.5 py-0.5 text-xs font-medium text-[#1F1A1C] dark:text-[#F4EDEF]"
                    >
                      {place}
                    </span>
                  ))}
                </div>
              )}
            </div>
          </div>

          {/* Wide illustrated storybook Christmas village below headline, photo, and buttons */}
          {seasonalTheme.isActive && (
            <div className="relative z-10">
              <LazyHeroChristmasVillage />
            </div>
          )}
        </section>

        {/* SECTION 3: 4-COLUMN TRUST & OUTCOME METRICS STRIP (shown only when Owner enters metrics) */}
        {landing.showMetrics && landing.trustMetrics && landing.trustMetrics.length > 0 && (
          <section
            aria-label="School outcomes"
            className="border-y border-[#E6DAD6] dark:border-[#2E272B] py-8 sm:py-10"
          >
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-6 sm:gap-8">
              {landing.trustMetrics.slice(0, 4).map((m, idx) => (
                <div key={idx} className="space-y-1">
                  <div className="font-heading text-2xl sm:text-3xl font-bold tracking-tight text-[#8A1F31] dark:text-[#E0596F] tabular-nums">
                    {m.value}
                  </div>
                  <p className="text-xs sm:text-sm text-[#5C5256] dark:text-[#B9AEB2] leading-snug">
                    {m.label}
                  </p>
                </div>
              ))}
            </div>
          </section>
        )}

        {/* SECTION 4: WHO THIS IS FOR / LEARNER PATHWAYS */}
        <section className="py-16 sm:py-20 space-y-10">
          <div className="max-w-2xl space-y-2.5">
            <p className="text-xs font-semibold uppercase tracking-widest text-[#8A1F31] dark:text-[#E0596F]">
              {t('landing.whoWeTeachKicker')}
            </p>
            <h2 className="font-heading text-2xl sm:text-3xl lg:text-4xl font-bold tracking-tight text-[#1F1A1C] dark:text-[#F4EDEF] [text-wrap:balance]">
              {t('landing.whoWeTeachHeading')}
            </h2>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-8 border-t border-[#E6DAD6] dark:border-[#2E272B] pt-8">
            {[
              {
                num: '01',
                title: t('landing.pathway1Title'),
                meta: t('landing.pathway1Meta'),
                body: t('landing.pathway1Body'),
              },
              {
                num: '02',
                title: t('landing.pathway2Title'),
                meta: t('landing.pathway2Meta'),
                body: t('landing.pathway2Body'),
              },
              {
                num: '03',
                title: t('landing.pathway3Title'),
                meta: t('landing.pathway3Meta'),
                body: t('landing.pathway3Body'),
              },
            ].map((track) => (
              <div key={track.num} className="space-y-3">
                <div className="font-mono text-xs font-semibold text-[#8A1F31] dark:text-[#E0596F]">
                  {track.num}
                </div>
                <h3 className="font-heading text-xl font-semibold text-[#1F1A1C] dark:text-[#F4EDEF]">
                  {track.title}
                </h3>
                <p className="text-xs font-medium text-[#8A1F31]/90 dark:text-[#E0596F]/90">
                  {track.meta}
                </p>
                <p className="text-sm text-[#5C5256] dark:text-[#B9AEB2] leading-relaxed">
                  {track.body}
                </p>
              </div>
            ))}
          </div>
        </section>

        {/* SECTION 5: HOW IT WORKS — THE HEINFINITY METHOD */}
        {seasonalTheme.isActive && <SnowSectionDivider variant="a" />}
        <section
          id="method"
          className={`py-16 sm:py-20 ${
            seasonalTheme.isActive ? '' : 'border-t border-[#E6DAD6] dark:border-[#2E272B]'
          }`}
        >
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-12 items-start">
            <div className="lg:col-span-6 space-y-6">
              <div className="space-y-2.5">
                <p className="text-xs font-semibold uppercase tracking-widest text-[#8A1F31] dark:text-[#E0596F]">
                  {t('landing.methodKicker')}
                </p>
                <h2 className="font-heading text-2xl sm:text-3xl lg:text-4xl font-bold tracking-tight text-[#1F1A1C] dark:text-[#F4EDEF] [text-wrap:balance]">
                  {t('landing.methodHeading')}
                </h2>
              </div>

              <div className="rounded-3xl overflow-hidden border border-[#EFE5E3] dark:border-[#2E272B] bg-[#FFF2EC] dark:bg-[#1E191C] aspect-video shadow-[0_10px_30px_rgba(31,26,28,0.06)]">
                {!classroomImgFailed ? (
                  <img
                    src={liveClassroomImg}
                    alt="Live small-group online English conversation class on a sunlit study desk"
                    referrerPolicy="no-referrer"
                    onError={() => setClassroomImgFailed(true)}
                    className="w-full h-full object-cover"
                  />
                ) : (
                  <div className="w-full h-full flex items-center justify-center p-8 text-center text-sm text-[#6E6468]">
                    Live small-group online speaking classes · Max 6 learners per room
                  </div>
                )}
              </div>
            </div>

            <div className="lg:col-span-6 divide-y divide-[#E6DAD6] dark:divide-[#2E272B]">
              {[
                {
                  step: '01',
                  title: t('landing.methodStep1Title'),
                  desc: t('landing.methodStep1Desc'),
                },
                {
                  step: '02',
                  title: t('landing.methodStep2Title'),
                  desc: t('landing.methodStep2Desc'),
                },
                {
                  step: '03',
                  title: t('landing.methodStep3Title'),
                  desc: t('landing.methodStep3Desc'),
                },
                {
                  step: '04',
                  title: t('landing.methodStep4Title'),
                  desc: t('landing.methodStep4Desc'),
                },
              ].map((item) => (
                <div key={item.step} className="py-5 first:pt-0 last:pb-0 flex gap-5">
                  <span className="font-mono text-sm font-semibold text-[#8A1F31] dark:text-[#E0596F] pt-0.5 shrink-0">
                    {item.step}
                  </span>
                  <div className="space-y-1.5">
                    <h3 className="font-heading text-lg font-semibold text-[#1F1A1C] dark:text-[#F4EDEF]">
                      {item.title}
                    </h3>
                    <p className="text-sm text-[#5C5256] dark:text-[#B9AEB2] leading-relaxed">
                      {item.desc}
                    </p>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* SECTION 6: LIVE COURSES & WORLD-TIME SCHEDULE CATALOGUE (shown only when Owner publishes real courses) */}
        {websiteCourses.length > 0 && (
        <section
          id="courses"
          className="py-16 sm:py-20 border-t border-[#E6DAD6] dark:border-[#2E272B] space-y-7"
        >
          <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
            <div className="space-y-2">
              <p className="text-xs font-semibold uppercase tracking-widest text-[#8A1F31] dark:text-[#E0596F]">
                {t('landing.coursesKicker')}
              </p>
              <h2 className="font-heading text-2xl sm:text-3xl lg:text-4xl font-bold tracking-tight text-[#1F1A1C] dark:text-[#F4EDEF]">
                {t('landing.coursesHeading')}
              </h2>
              <p className="text-sm text-[#5C5256] dark:text-[#B9AEB2]">
                {t('landing.coursesSubheading')}
              </p>
            </div>

            {/* Functional Level Filter Tabs */}
            <div className="hq-segmented shrink-0">
              <button
                type="button"
                onClick={() => setSelectedLevel('ALL')}
                className={`hq-segmented-tab ${
                  selectedLevel === 'ALL' ? 'hq-segmented-tab-active' : ''
                }`}
              >
                {t('landing.allLevels')}
              </button>
              {levels.map((lvl) => (
                <button
                  key={lvl.id}
                  type="button"
                  onClick={() => setSelectedLevel(lvl.id)}
                  className={`hq-segmented-tab ${
                    selectedLevel === lvl.id ? 'hq-segmented-tab-active' : ''
                  }`}
                >
                  {lvl.code}
                </button>
              ))}
            </div>
          </div>

          <PublicVisitorTimeZoneBar
            value={visitorLocation}
            onChange={setVisitorLocation}
            schoolTimeZone={schoolTimeZone}
          />

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
            {filteredCourses.map((course, courseIdx) => {
              const lang: 'en' | 'my' = language === 'my' ? 'my' : 'en';
              const displayTitle =
                lang === 'my' && course.titleMy?.trim() ? course.titleMy.trim() : course.title;
              const displayDescription =
                lang === 'my' && course.descriptionMy?.trim()
                  ? course.descriptionMy.trim()
                  : course.description;
              const displayBadge =
                lang === 'my' && course.badgeTextMy?.trim()
                  ? course.badgeTextMy.trim()
                  : (course.badgeText || '').trim();
              const displayButtonText =
                lang === 'my' && course.buttonTextMy?.trim()
                  ? course.buttonTextMy.trim()
                  : course.buttonText?.trim() || t('landing.joinCourse');
              const schedule = formatWebsiteCourseScheduleDisplay(
                course,
                visitorLocation.timeZone,
                schoolTimeZone
              );
              const { priceLabel, noteLabel } = formatWebsiteCoursePrice(course, lang);
              const { href: ctaHref, isExternal: ctaIsExternal } = buildWebsiteCourseCtaHref(course);

              return (
                <article
                  key={course.id}
                  className="hq-card relative group p-6 flex flex-col justify-between gap-5"
                >
                  {seasonalTheme.isActive && <CourseCardOrnament variant={courseIdx} />}
                  <div className="space-y-3">
                    <div
                      className={`flex items-center justify-between gap-2 flex-wrap ${
                        seasonalTheme.isActive ? 'pr-9' : ''
                      }`}
                    >
                      <div className="text-xs font-medium text-[#8A1F31] dark:text-[#E0596F]">
                        <span>{course.levelLabel}</span>
                        <span aria-hidden="true" className="mx-1.5 text-[#B4A7AB]">
                          ·
                        </span>
                        <span className="text-[#5C5256] dark:text-[#B9AEB2]">
                          {formatWebsiteCourseFormatLabel(course.format, lang)}
                        </span>
                        <span aria-hidden="true" className="mx-1.5 text-[#B4A7AB]">
                          ·
                        </span>
                        <span className="text-[#5C5256] dark:text-[#B9AEB2] tabular-nums">
                          {course.durationWeeks} {t('websiteCourses.weeksUnit')}
                        </span>
                      </div>
                      {displayBadge && (
                        <span className="text-[11px] font-semibold px-2 py-0.5 rounded-md bg-[#8A1F31]/10 text-[#8A1F31] dark:bg-[#E0596F]/15 dark:text-[#F4A6B4]">
                          {displayBadge}
                        </span>
                      )}
                    </div>

                    <h3 className="font-heading text-lg font-semibold leading-snug text-[#1F1A1C] dark:text-[#F4EDEF]">
                      {displayTitle}
                    </h3>

                    <p className="text-sm text-[#5C5256] dark:text-[#B9AEB2] leading-relaxed">
                      {displayDescription}
                    </p>
                  </div>

                  <div className="pt-4 border-t border-[#EFE5E3] dark:border-[#2E272B] space-y-3 text-xs">
                    <div className="space-y-0.5">
                      <div className="inline-flex items-center gap-1.5 font-medium text-[#1F1A1C] dark:text-[#F4EDEF]">
                        <Clock className="w-3.5 h-3.5 text-[#8A1F31] dark:text-[#E0596F] shrink-0" />
                        <span>{schedule.primaryLine}</span>
                      </div>
                      {schedule.secondaryLine && (
                        <div className="text-[11px] text-[#6E6468] dark:text-[#A89CA0] pl-5">
                          {schedule.secondaryLine}
                        </div>
                      )}
                    </div>

                    <div className="flex items-center justify-between gap-2 pt-1">
                      <div className="flex flex-col">
                        <span className="text-base font-semibold text-[#8A1F31] dark:text-[#E0596F] tabular-nums font-mono">
                          {priceLabel}
                        </span>
                        {noteLabel && (
                          <span className="text-[11px] text-[#6E6468] dark:text-[#A89CA0]">
                            {noteLabel}
                          </span>
                        )}
                      </div>
                      {ctaIsExternal ? (
                        <a
                          href={ctaHref}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 text-xs font-semibold text-[#1F1A1C] dark:text-[#F4EDEF] hover:text-[#8A1F31] dark:hover:text-[#E0596F] transition-colors"
                        >
                          {displayButtonText}
                          <ArrowUpRight className="w-3.5 h-3.5" />
                        </a>
                      ) : (
                        <Link
                          to={ctaHref}
                          className="inline-flex items-center gap-1 text-xs font-semibold text-[#1F1A1C] dark:text-[#F4EDEF] hover:text-[#8A1F31] dark:hover:text-[#E0596F] transition-colors"
                        >
                          {displayButtonText}
                          <ArrowRight className="w-3.5 h-3.5" />
                        </Link>
                      )}
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
        </section>
        )}

        {/* SECTION 7: INSIDE THE STUDENT HUB & PORTAL SHOWCASE (No public demo link) */}
        {landing.showPracticeShowcase && (
          <section className="py-16 sm:py-20 border-t border-[#E6DAD6] dark:border-[#2E272B]">
            <div className="rounded-3xl bg-[#FFF2EC] dark:bg-[#1E181B] border border-[#EFE5E3] dark:border-[#2E272B] p-6 sm:p-10 lg:p-12">
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-12 items-center">
                <div className="lg:col-span-6 space-y-5">
                  <p className="text-xs font-semibold uppercase tracking-widest text-[#8A1F31] dark:text-[#E0596F]">
                    {t('landing.insideKicker')}
                  </p>
                  <h2 className="font-heading text-2xl sm:text-3xl font-bold tracking-tight text-[#1F1A1C] dark:text-[#F4EDEF] [text-wrap:balance]">
                    {t('landing.insideHeading')}
                  </h2>
                  <p className="text-sm sm:text-[15px] text-[#5C5256] dark:text-[#C5B8BC] leading-relaxed">
                    {t('landing.insideBody')}
                  </p>

                  <ul className="space-y-3 text-sm text-[#1F1A1C] dark:text-[#EDE6E8]">
                    {[
                      t('landing.insideBullet1'),
                      t('landing.insideBullet2'),
                      t('landing.insideBullet3'),
                      t('landing.insideBullet4'),
                    ].map((line) => (
                      <li key={line} className="flex items-start gap-2.5">
                        <Check className="w-4 h-4 text-[#8A1F31] dark:text-[#E0596F] shrink-0 mt-0.5" />
                        <span>{line}</span>
                      </li>
                    ))}
                  </ul>

                  <div className="pt-2 flex flex-wrap items-center gap-3">
                    <Link to="/enroll" className="hq-btn-primary text-xs sm:text-sm">
                      {t('landing.enrollDirectly').replace(/\s*→$/, '')}
                      <ArrowRight className="w-4 h-4 shrink-0" />
                    </Link>
                    <Link to="/verify" className="hq-btn-ghost text-xs sm:text-sm">
                      <Award className="w-4 h-4 text-[#8A1F31] dark:text-[#E0596F] shrink-0" />
                      {t('landing.verifyCertificate')}
                    </Link>
                  </div>
                </div>

                <div className="lg:col-span-6">
                  <div className="rounded-2xl overflow-hidden border border-[#E6DAD6] dark:border-[#2E272B] bg-white dark:bg-[#161214] aspect-[4/3] shadow-[0_12px_32px_rgba(31,26,28,0.08)]">
                    {!practiceImgFailed ? (
                      <img
                        src={practiceDeskImg}
                        alt="Minimalist English study desk with notebook, headphones, and learning tracker"
                        referrerPolicy="no-referrer"
                        onError={() => setPracticeImgFailed(true)}
                        className="w-full h-full object-cover"
                      />
                    ) : (
                      <div className="w-full h-full flex items-center justify-center p-8 text-center text-sm text-[#6E6468]">
                        Heinfinity Student Hub · Slides, audio drills &amp; progress reports
                      </div>
                    )}
                  </div>
                </div>
              </div>
            </div>
          </section>
        )}

        {/* SECTION 8: MEET TEACHER HEIN */}
        <section
          id="about"
          className="py-16 sm:py-20 border-t border-[#E6DAD6] dark:border-[#2E272B]"
        >
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-12 items-start">
            <div className="lg:col-span-5 space-y-4">
              <div className="flex items-center gap-4">
                <div className="relative w-20 h-20 shrink-0">
                  <img
                    src={landing.aboutPhotoUrl || TEACHER_HEIN_AVATAR}
                    alt={landing.aboutTitle}
                    referrerPolicy="no-referrer"
                    className={`w-20 h-20 object-cover object-top ring-2 ring-[#8A1F31]/20 bg-[#F9ECEE] ${
                      seasonalTheme.isActive ? 'rounded-full' : 'rounded-2xl'
                    }`}
                  />
                  {seasonalTheme.isActive && (
                    <PineWreathRing className="absolute -inset-2.5 w-[100px] h-[100px]" />
                  )}
                </div>
                <div>
                  <p className="text-xs font-semibold uppercase tracking-widest text-[#8A1F31] dark:text-[#E0596F]">
                    {t('landing.meetYourTeacher')}
                  </p>
                  <h2 className="font-heading text-2xl sm:text-3xl font-bold tracking-tight text-[#1F1A1C] dark:text-[#F4EDEF] [text-wrap:balance]">
                    {landing.aboutTitle}
                  </h2>
                </div>
              </div>
              <p className="text-sm font-medium text-[#8A1F31] dark:text-[#E0596F]">
                {t('landing.philosophy')}
              </p>
              {((landing.aboutLanguages && landing.aboutLanguages.length > 0) ||
                (landing.aboutTrialTimes && landing.aboutTrialTimes.length > 0)) && (
                <div className="rounded-2xl border border-[#E6DAD6] dark:border-[#2E272B] bg-white/80 dark:bg-[#1F1A1D] p-4 space-y-2.5 text-xs">
                  {landing.aboutLanguages && landing.aboutLanguages.length > 0 && (
                    <div>
                      <span className="font-semibold text-[#6E6468] dark:text-[#A89CA0]">
                        {t('landing.languagesLabel')}:
                      </span>{' '}
                      <span className="font-medium text-[#1F1A1C] dark:text-[#F4EDEF]">
                        {landing.aboutLanguages.join(' · ')}
                      </span>
                    </div>
                  )}
                  {landing.aboutTrialTimes && landing.aboutTrialTimes.length > 0 && (
                    <div>
                      <span className="font-semibold text-[#6E6468] dark:text-[#A89CA0]">
                        {t('landing.trialAvailabilityLabel')}:
                      </span>
                      <div className="mt-1 flex flex-wrap gap-1.5">
                        {landing.aboutTrialTimes.map((slotLabel) => (
                          <span
                            key={slotLabel}
                            className="inline-flex rounded-lg bg-[#FFF2EC] dark:bg-[#8A1F31]/20 px-2 py-0.5 text-[11px] font-semibold text-[#8A1F31] dark:text-[#FF9EB0]"
                          >
                            {slotLabel}
                          </span>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              )}
            </div>

            <div className="lg:col-span-7 space-y-6">
              <p className="text-base text-[#4A4245] dark:text-[#D1C6CA] leading-relaxed">
                {landing.aboutBio}
              </p>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-2 border-t border-[#E6DAD6] dark:border-[#2E272B]">
                {landing.aboutCredentials.map((cred) => (
                  <div key={cred} className="flex items-start gap-2.5 text-sm text-[#1F1A1C] dark:text-[#EDE6E8]">
                    <CheckCircle2 className="w-4 h-4 text-[#8A1F31] dark:text-[#E0596F] shrink-0 mt-0.5" />
                    <span>{cred}</span>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </section>

        {/* SECTION 9: STUDENT & PARENT RESULTS */}
        {landing.showTestimonials && testimonials.length > 0 && (
          <section
            id="results"
            className="py-16 sm:py-20 border-t border-[#E6DAD6] dark:border-[#2E272B] space-y-8"
          >
            <div className="max-w-2xl space-y-2">
              <p className="text-xs font-semibold uppercase tracking-widest text-[#8A1F31] dark:text-[#E0596F]">
                {t('landing.storiesKicker')}
              </p>
              <h2 className="font-heading text-2xl sm:text-3xl lg:text-4xl font-bold tracking-tight text-[#1F1A1C] dark:text-[#F4EDEF]">
                {t('landing.storiesHeading')}
              </h2>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
              {testimonials.map((t) => (
                <blockquote
                  key={t.id}
                  className="hq-card p-6 sm:p-7 flex flex-col justify-between gap-5"
                >
                  <div className="space-y-3">
                    {t.resultBadge && (
                      <div className="text-xs font-semibold text-[#8A1F31] dark:text-[#E0596F]">
                        {t.resultBadge}
                      </div>
                    )}
                    <p className="text-[15px] leading-relaxed text-[#1F1A1C] dark:text-[#EAE2E5]">
                      “{t.quote}”
                    </p>
                  </div>
                  <footer className="pt-4 border-t border-[#EFE5E3] dark:border-[#2E272B] flex items-center justify-between gap-3 text-xs">
                    <span className="font-semibold text-[#1F1A1C] dark:text-[#F4EDEF]">
                      {t.studentName} · {t.city}
                    </span>
                    <span className="text-[#6E6468] dark:text-[#A89CA0]">{t.levelLabel}</span>
                  </footer>
                </blockquote>
              ))}
            </div>
          </section>
        )}

        {/* SECTION 10: TRANSPARENT TUITION & LEARNING TRACKS */}
        {landing.showPricing && (
          <>
          {seasonalTheme.isActive && <SnowSectionDivider variant="b" />}
          <section
            id="pricing"
            className={`py-16 sm:py-20 space-y-8 ${
              seasonalTheme.isActive ? '' : 'border-t border-[#E6DAD6] dark:border-[#2E272B]'
            }`}
          >
            <div className="max-w-2xl space-y-2.5">
              <p className="text-xs font-semibold uppercase tracking-widest text-[#8A1F31] dark:text-[#E0596F]">
                {t('landing.pricingKicker')}
              </p>
              <h2 className="font-heading text-2xl sm:text-3xl lg:text-4xl font-bold tracking-tight text-[#1F1A1C] dark:text-[#F4EDEF]">
                {language === 'my' ? t('landing.pricingHeading') : landing.pricingHeading}
              </h2>
              <p className="text-sm text-[#5C5256] dark:text-[#B9AEB2] leading-relaxed">
                {language === 'my' ? t('landing.pricingSubheading') : landing.pricingSubheading}
              </p>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 items-stretch">
              {landing.pricingTiers.map((tier) => (
                <div
                  key={tier.id}
                  className={`rounded-2xl p-6 sm:p-7 flex flex-col justify-between gap-6 border transition-colors ${
                    tier.highlighted
                      ? 'bg-[#FFF2EC] dark:bg-[#23191D] border-[#8A1F31]/45 dark:border-[#E0596F]/50 shadow-[0_10px_30px_rgba(138,31,49,0.08)]'
                      : 'bg-white dark:bg-[#1E191C] border-[#EFE5E3] dark:border-[#2E272B]'
                  }`}
                >
                  <div className="space-y-4">
                    <div className="space-y-1">
                      <div className="flex items-baseline justify-between gap-2">
                        <h3 className="font-heading text-xl font-semibold text-[#1F1A1C] dark:text-[#F4EDEF]">
                          {tier.name}
                        </h3>
                        {tier.highlighted && (
                          <span className="text-[11px] font-semibold uppercase tracking-wider text-[#8A1F31] dark:text-[#FFD23F]">
                            Most popular
                          </span>
                        )}
                      </div>
                      <p className="text-xs text-[#6E6468] dark:text-[#A89CA0] leading-relaxed">
                        {tier.summary}
                      </p>
                    </div>

                    <div className="pb-4 border-b border-[#E6DAD6] dark:border-[#2E272B]">
                      <div className="font-heading text-2xl font-bold text-[#8A1F31] dark:text-[#E0596F] tabular-nums">
                        {tier.priceLabel}
                      </div>
                      <div className="text-xs text-[#6E6468] dark:text-[#A89CA0] mt-0.5">
                        {tier.cadence}
                      </div>
                    </div>

                    <ul className="space-y-2.5 text-sm text-[#3E373A] dark:text-[#D5CACE]">
                      {tier.features.map((feat) => (
                        <li key={feat} className="flex items-start gap-2.5">
                          <Check className="w-4 h-4 text-[#8A1F31] dark:text-[#E0596F] shrink-0 mt-0.5" />
                          <span>{feat}</span>
                        </li>
                      ))}
                    </ul>
                  </div>

                  <Link
                    to={tier.ctaPath || '/enroll'}
                    className={
                      tier.highlighted
                        ? 'hq-btn-primary w-full justify-center text-sm'
                        : 'hq-btn-secondary w-full justify-center text-sm'
                    }
                  >
                    {tier.ctaLabel}
                    <ArrowRight className="w-4 h-4" />
                  </Link>
                </div>
              ))}
            </div>

            <div className="text-xs text-[#6E6468] dark:text-[#A89CA0] pt-1">
              <span className="font-semibold text-[#1F1A1C] dark:text-[#F4EDEF]">
                {t('landing.acceptedPaymentMethods')}:{' '}
              </span>
              {paymentSummaryText}
            </div>
          </section>
          </>
        )}

        {/* SECTION 11: FREE LEVEL TEST, TRIAL & QUICK INQUIRY CONVERSION BAND */}
        {landing.showQuickInquiry && (
          <section
            id="inquiry"
            className="py-16 sm:py-20 border-t border-[#E6DAD6] dark:border-[#2E272B]"
          >
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-10 items-stretch">
              {/* Left Direct Action Block */}
              <div className="lg:col-span-5 rounded-3xl bg-[#8A1F31] text-white p-7 sm:p-9 flex flex-col justify-between gap-8">
                <div className="space-y-4">
                  <p className="text-xs font-semibold uppercase tracking-widest text-[#FFD23F]">
                    {t('landing.startTodayKicker')}
                  </p>
                  <h2 className="font-heading text-2xl sm:text-3xl font-bold leading-tight [text-wrap:balance]">
                    {t('landing.notSureHeading')}
                  </h2>
                  <p className="text-sm text-white/85 leading-relaxed">
                    {t('landing.notSureBody')}
                  </p>
                </div>

                <div className="space-y-3">
                  <Link
                    to="/placement"
                    className="w-full inline-flex items-center justify-center gap-2 rounded-xl bg-white text-[#8A1F31] font-semibold text-sm py-3 px-4 hover:bg-[#FFF2EC] transition-colors"
                  >
                    <ClipboardCheck className="w-4 h-4 shrink-0" />
                    {t('landing.take10MinTest')}
                  </Link>
                  <Link
                    to="/trial"
                    className="w-full inline-flex items-center justify-center gap-2 rounded-xl bg-white/12 border border-white/25 text-white font-semibold text-sm py-3 px-4 hover:bg-white/20 transition-colors"
                  >
                    <Calendar className="w-4 h-4 text-[#FFD23F] shrink-0" />
                    {t('landing.book20MinTrial')}
                  </Link>
                  <a
                    href={landing.telegramUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="w-full inline-flex items-center justify-center gap-2 text-xs font-medium text-white/90 hover:text-[#FFD23F] pt-2 transition-colors"
                  >
                    <MessageCircle className="w-4 h-4 shrink-0" />
                    {t('landing.orChatOn')} {landing.telegramLabel}
                    <ArrowUpRight className="w-3.5 h-3.5 shrink-0" />
                  </a>
                </div>
              </div>

              {/* Right Quick Question / Callback Form */}
              <div className="lg:col-span-7 hq-card p-7 sm:p-9 flex flex-col justify-center">
                {inqDone ? (
                  <div className="py-8 text-center space-y-3">
                    <div className="w-12 h-12 rounded-2xl bg-[#E8F5EC] dark:bg-[#1E3B29] text-[#1E7A45] dark:text-[#6EE7A0] mx-auto flex items-center justify-center">
                      <CheckCircle2 className="w-6 h-6" />
                    </div>
                    <h3 className="font-heading text-xl font-semibold text-[#1F1A1C] dark:text-[#F4EDEF]">
                      {t('landing.inquiryThanksTitle')}
                    </h3>
                    <p className="text-sm text-[#5C5256] dark:text-[#B9AEB2] max-w-md mx-auto">
                      {t('landing.inquiryThanksBody', {
                        city: getCityLabelForTimeZone(visitorLocation.timeZone),
                      })}
                    </p>
                    <button
                      type="button"
                      onClick={() => setInqDone(false)}
                      className="hq-btn-secondary text-xs mt-2"
                    >
                      {t('landing.sendAnotherQuestion')}
                    </button>
                  </div>
                ) : (
                  <form onSubmit={handleQuickInquiry} className="space-y-4">
                    <div className="space-y-1">
                      <h3 className="font-heading text-xl font-semibold text-[#1F1A1C] dark:text-[#F4EDEF]">
                        {t('landing.askQuickQuestionTitle')}
                      </h3>
                      <p className="text-xs text-[#6E6468] dark:text-[#A89CA0]">
                        {t('landing.askQuickQuestionSub')}
                      </p>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                      <div>
                        <label
                          htmlFor="inq-name"
                          className="block text-xs font-semibold text-[#1F1A1C] dark:text-[#EDE6E8] mb-1"
                        >
                          {t('landing.yourName')} *
                        </label>
                        <input
                          id="inq-name"
                          type="text"
                          required
                          value={inqName}
                          onChange={(e) => setInqName(e.target.value)}
                          placeholder="e.g. Su Myat Noe"
                          className="hq-input text-sm"
                        />
                      </div>
                      <div>
                        <label
                          htmlFor="inq-contact"
                          className="block text-xs font-semibold text-[#1F1A1C] dark:text-[#EDE6E8] mb-1"
                        >
                          {t('landing.phoneOrTelegram')} *
                        </label>
                        <input
                          id="inq-contact"
                          type="text"
                          required
                          value={inqContact}
                          onChange={(e) => setInqContact(e.target.value)}
                          placeholder="e.g. 09-77... or @username"
                          className="hq-input text-sm"
                        />
                      </div>
                    </div>

                    <CountryTimeZoneSelector
                      value={visitorLocation}
                      onChange={setVisitorLocation}
                      label={t('landing.countryAndTimezone')}
                      compact
                    />

                    <div>
                      <label
                        htmlFor="inq-goal"
                        className="block text-xs font-semibold text-[#1F1A1C] dark:text-[#EDE6E8] mb-1"
                      >
                        {t('landing.questionOrGoal')}
                      </label>
                      <textarea
                        id="inq-goal"
                        rows={3}
                        value={inqGoal}
                        onChange={(e) => setInqGoal(e.target.value)}
                        placeholder={t('landing.questionPlaceholder')}
                        className="hq-input text-sm"
                      />
                    </div>

                    {inqError && (
                      <div className="text-xs font-medium text-[#A42620] dark:text-[#F48A84] bg-[#FCEBEA] dark:bg-[#C4342D]/15 border border-[#C4342D]/25 rounded-xl px-3.5 py-2.5">
                        {inqError}
                      </div>
                    )}

                    <button
                      type="submit"
                      disabled={inqSubmitting}
                      className="hq-btn-primary text-sm"
                    >
                      <Send className="w-4 h-4" />
                      {inqSubmitting ? t('landing.sending') : t('landing.sendInquiry')}
                    </button>
                  </form>
                )}
              </div>
            </div>
          </section>
        )}

        {/* SECTION 12: COMMON QUESTIONS (FAQ ACCORDION) */}
        {landing.showFaqs && faqs.length > 0 && (
          <section
            id="faq"
            className="py-16 sm:py-20 border-t border-[#E6DAD6] dark:border-[#2E272B]"
          >
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-12">
              <div className="lg:col-span-4 space-y-2">
                <p className="text-xs font-semibold uppercase tracking-widest text-[#8A1F31] dark:text-[#E0596F]">
                  {t('landing.faqKicker')}
                </p>
                <h2 className="font-heading text-2xl sm:text-3xl font-bold tracking-tight text-[#1F1A1C] dark:text-[#F4EDEF]">
                  {t('landing.faqHeading')}
                </h2>
                <p className="text-sm text-[#5C5256] dark:text-[#B9AEB2] pt-1">
                  {t('landing.stillUnsure')}{' '}
                  <Link
                    to="/guide"
                    className="font-medium text-[#8A1F31] dark:text-[#E0596F] hover:underline"
                  >
                    {t('landing.readFullGuide')}
                  </Link>
                </p>
              </div>

              <div className="lg:col-span-8 divide-y divide-[#E6DAD6] dark:divide-[#2E272B] border-y border-[#E6DAD6] dark:border-[#2E272B]">
                {faqs.map((faq) => {
                  const isOpen = openFaqId === faq.id;
                  return (
                    <div key={faq.id}>
                      <button
                        type="button"
                        aria-expanded={isOpen}
                        onClick={() => setOpenFaqId(isOpen ? '' : faq.id)}
                        className="w-full py-5 flex items-center justify-between gap-4 text-left font-heading font-semibold text-base text-[#1F1A1C] dark:text-[#F4EDEF] hover:text-[#8A1F31] dark:hover:text-[#E0596F] transition-colors cursor-pointer"
                      >
                        <span>{faq.question}</span>
                        <ChevronDown
                          className={`w-5 h-5 shrink-0 text-[#6E6468] transition-transform ${
                            isOpen ? 'rotate-180 text-[#8A1F31] dark:text-[#E0596F]' : ''
                          }`}
                        />
                      </button>
                      {isOpen && (
                        <div className="pb-5 pr-8 text-sm text-[#5C5256] dark:text-[#B9AEB2] leading-relaxed">
                          {faq.answer}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          </section>
        )}
      </main>

      {/* SECTION 13: QUIET EDITORIAL FOOTER */}
      {seasonalTheme.isActive && <LazyFooterPineRow />}
      <footer
        className={`${
          seasonalTheme.isActive ? '' : 'border-t border-[#E6DAD6] dark:border-[#2E272B]'
        } bg-white dark:bg-[#181417]`}
      >
        <div className="max-w-[1200px] mx-auto px-5 sm:px-8 py-12 space-y-8">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-8 text-sm">
            <div className="space-y-2.5">
              <div className="font-heading text-lg font-bold text-[#1F1A1C] dark:text-[#F4EDEF]">
                Heinfinity <span className="text-[#8A1F31] dark:text-[#E0596F]">English</span>
              </div>
              <p className="text-xs text-[#6E6468] dark:text-[#A89CA0] leading-relaxed max-w-xs">
                {t('landing.footerTagline')}
              </p>
            </div>

            <div className="space-y-2">
              <div className="text-xs font-semibold uppercase tracking-wider text-[#6E6468] dark:text-[#A89CA0]">
                {t('landing.footerGetStarted')}
              </div>
              <ul className="space-y-1.5 text-xs text-[#3E373A] dark:text-[#D1C6CA]">
                <li>
                  <Link to="/placement" className="hover:text-[#8A1F31] dark:hover:text-[#E0596F]">
                    {t('nav.freeLevelTest')}
                  </Link>
                </li>
                <li>
                  <Link to="/trial" className="hover:text-[#8A1F31] dark:hover:text-[#E0596F]">
                    {t('landing.bookFreeTrial')}
                  </Link>
                </li>
                <li>
                  <Link to="/enroll" className="hover:text-[#8A1F31] dark:hover:text-[#E0596F]">
                    {t('landing.courseEnrollment')}
                  </Link>
                </li>
                <li>
                  <Link to="/verify" className="hover:text-[#8A1F31] dark:hover:text-[#E0596F]">
                    {t('landing.verifyCertificate')}
                  </Link>
                </li>
                <li>
                  <Link to="/guide" className="hover:text-[#8A1F31] dark:hover:text-[#E0596F]">
                    {t('landing.howItWorks')}
                  </Link>
                </li>
              </ul>
            </div>

            <div className="space-y-2">
              <div className="text-xs font-semibold uppercase tracking-wider text-[#6E6468] dark:text-[#A89CA0]">
                {t('landing.footerCommunity')}
              </div>
              <ul className="space-y-1.5 text-xs text-[#3E373A] dark:text-[#D1C6CA]">
                <li>
                  <a
                    href={landing.telegramUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="hover:text-[#8A1F31] dark:hover:text-[#E0596F]"
                  >
                    {landing.telegramLabel}
                  </a>
                </li>
                <li>
                  <a
                    href={landing.tiktokUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="hover:text-[#8A1F31] dark:hover:text-[#E0596F]"
                  >
                    TikTok @heinfinityenglish
                  </a>
                </li>
                <li>
                  <a
                    href={landing.youtubeUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="hover:text-[#8A1F31] dark:hover:text-[#E0596F]"
                  >
                    YouTube @heintayza4538
                  </a>
                </li>
              </ul>
            </div>

            <div className="space-y-2.5">
              <div className="text-xs font-semibold uppercase tracking-wider text-[#6E6468] dark:text-[#A89CA0]">
                {t('landing.footerDisplayLegal')}
              </div>
              <div className="flex flex-col items-start gap-2 text-xs text-[#3E373A] dark:text-[#D1C6CA]">
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={toggleDarkMode}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[#EFE5E3] dark:border-[#2E272B] bg-[#FAF5F4] dark:bg-[#221D20] hover:border-[#8A1F31]/40 transition-colors cursor-pointer"
                  >
                    {darkMode ? <Sun className="w-3.5 h-3.5 text-[#FFD23F]" /> : <Moon className="w-3.5 h-3.5 text-[#8A1F31]" />}
                    <span>{darkMode ? t('common.lightMode') : t('common.darkMode')}</span>
                  </button>
                  <LanguageSwitch compact />
                </div>
                <div className="flex items-center gap-3 pt-1">
                  <button
                    type="button"
                    onClick={() => setLegalModal('privacy')}
                    className="hover:text-[#8A1F31] dark:hover:text-[#E0596F] cursor-pointer"
                  >
                    {t('landing.privacyPolicy')}
                  </button>
                  <span aria-hidden="true">·</span>
                  <button
                    type="button"
                    onClick={() => setLegalModal('terms')}
                    className="hover:text-[#8A1F31] dark:hover:text-[#E0596F] cursor-pointer"
                  >
                    {t('landing.termsOfService')}
                  </button>
                </div>
              </div>
            </div>
          </div>

          <div className="pt-6 border-t border-[#EFE5E3] dark:border-[#2E272B] flex flex-col sm:flex-row items-start sm:items-center justify-between gap-2 text-xs text-[#6E6468] dark:text-[#968B8F]">
            <span>
              © {new Date().getFullYear()} Heinfinity English. {t('landing.allRightsReserved')}
            </span>
            <span>
              {t('landing.schoolTimeZone')}: {getCityLabelForTimeZone(schoolTimeZone)} ({schoolTimeZone})
            </span>
          </div>
        </div>
      </footer>

      {/* Privacy / Terms Legal Modal */}
      {legalModal && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={() => setLegalModal(null)}
        >
          <div
            className="w-full max-w-2xl max-h-[80vh] rounded-2xl bg-white dark:bg-[#1E191C] border border-[#EFE5E3] dark:border-[#2E272B] shadow-2xl flex flex-col overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-6 py-4 border-b border-[#EFE5E3] dark:border-[#2E272B] flex items-center justify-between gap-3">
              <h3 className="font-heading text-lg font-semibold text-[#1F1A1C] dark:text-[#F4EDEF]">
                {legalModal === 'privacy'
                  ? t('landing.privacyPolicy')
                  : t('landing.termsOfService')}
              </h3>
              <button
                type="button"
                onClick={() => setLegalModal(null)}
                aria-label={t('common.close')}
                className="w-8 h-8 rounded-lg hover:bg-[#FAF5F4] dark:hover:bg-white/10 flex items-center justify-center cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-6 overflow-y-auto text-sm text-[#4A4245] dark:text-[#D1C6CA] leading-relaxed whitespace-pre-wrap">
              {legalModal === 'privacy' ? privacyPolicy : termsOfService}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
