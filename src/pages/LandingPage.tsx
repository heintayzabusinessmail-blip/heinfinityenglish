import React, { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { collection, doc, getDoc, getDocs, query, where } from 'firebase/firestore';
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
  Menu,
  MessageCircle,
  Moon,
  Send,
  Sun,
  X,
} from 'lucide-react';
import { db } from '../firebase/config';
import { useAuth } from '../context/AuthContext';
import { buildDemoDataset } from '../data/demoData';
import {
  DEFAULT_FAQS,
  DEFAULT_LANDING_CONFIG,
  DEFAULT_PRIVACY_POLICY,
  DEFAULT_TERMS_OF_SERVICE,
  DEFAULT_TESTIMONIALS,
} from '../data/placementBank';
import {
  Course,
  FaqItem,
  GeneralSettings,
  LandingPageConfig,
  Level,
  PublicSiteConfig,
  TestimonialItem,
} from '../types/hq';
import { submitPublicLead } from '../services/firestoreService';
import { formatMmk, TEACHER_HEIN_AVATAR } from '../utils/myanmar';
import {
  DEFAULT_SCHOOL_TIMEZONE,
  detectBrowserTimeZone,
  formatRecurringScheduleInTimeZone,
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

function parseScheduleSummaryForConversion(summary?: string): {
  days: string[];
  time24: string;
} | null {
  if (!summary) return null;
  const timeMatch = summary.match(/(\d{1,2}):(\d{2})\s*(am|pm)?/i);
  if (!timeMatch) return null;
  let hh = parseInt(timeMatch[1], 10);
  const mm = parseInt(timeMatch[2], 10);
  const mer = (timeMatch[3] || '').toLowerCase();
  if (mer === 'pm' && hh < 12) hh += 12;
  if (mer === 'am' && hh === 12) hh = 0;
  const time24 = `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`;
  const dayTokens = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
  const days = dayTokens.filter((d) => new RegExp(`\\b${d}`, 'i').test(summary));
  return { days: days.length > 0 ? days : ['Mon', 'Wed'], time24 };
}

function mergeLandingConfig(partial?: Partial<LandingPageConfig>): LandingPageConfig {
  if (!partial) return DEFAULT_LANDING_CONFIG;
  return {
    ...DEFAULT_LANDING_CONFIG,
    ...partial,
    trustMetrics:
      partial.trustMetrics && partial.trustMetrics.length > 0
        ? partial.trustMetrics
        : DEFAULT_LANDING_CONFIG.trustMetrics,
    aboutCredentials:
      partial.aboutCredentials && partial.aboutCredentials.length > 0
        ? partial.aboutCredentials
        : DEFAULT_LANDING_CONFIG.aboutCredentials,
    pricingTiers:
      partial.pricingTiers && partial.pricingTiers.length > 0
        ? partial.pricingTiers
        : DEFAULT_LANDING_CONFIG.pricingTiers,
  };
}

export const LandingPage: React.FC = () => {
  const {
    effectiveProfile,
    effectiveRole,
    loading,
    authError,
    signInWithGoogle,
    enterDemoSandbox,
    darkMode,
    toggleDarkMode,
  } = useAuth();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const initialJoin = searchParams.get('join') || '';

  // Navigation & modals
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [signInPanelOpen, setSignInPanelOpen] = useState(Boolean(initialJoin));
  const [legalModal, setLegalModal] = useState<'privacy' | 'terms' | null>(null);

  // Returning user join code
  const [joinCodeInput, setJoinCodeInput] = useState(initialJoin);

  // Public Firestore content (editable in Settings > Website)
  const [levels, setLevels] = useState<Level[]>([]);
  const [courses, setCourses] = useState<Course[]>([]);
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

  // Load published catalogue + Settings > Website config from Firestore
  useEffect(() => {
    let active = true;
    async function loadPublicSite() {
      const demo = buildDemoDataset();
      try {
        const [lvlSnap, crsSnap, pubSnap, genSnap] = await Promise.all([
          getDocs(query(collection(db, 'levels'), where('published', '==', true))),
          getDocs(query(collection(db, 'courses'), where('published', '==', true))),
          getDoc(doc(db, 'settings', 'public')),
          getDoc(doc(db, 'settings', 'general')).catch(() => null),
        ]);
        if (!active) return;

        const loadedLevels = lvlSnap.docs
          .map((d) => d.data() as Level)
          .sort((a, b) => a.order - b.order);
        const loadedCourses = crsSnap.docs.map((d) => d.data() as Course);
        setLevels(loadedLevels.length > 0 ? loadedLevels : demo.levels);
        setCourses(loadedCourses.length > 0 ? loadedCourses : demo.courses);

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
          if (cfg.testimonials && cfg.testimonials.length > 0) setTestimonials(cfg.testimonials);
          if (cfg.faqs && cfg.faqs.length > 0) {
            setFaqs(cfg.faqs);
            setOpenFaqId(cfg.faqs[0].id);
          }
          if (cfg.privacyPolicy) setPrivacyPolicy(cfg.privacyPolicy);
          if (cfg.termsOfService) setTermsOfService(cfg.termsOfService);
        }
      } catch {
        if (!active) return;
        setLevels(demo.levels);
        setCourses(demo.courses);
      }
    }
    loadPublicSite();
    return () => {
      active = false;
    };
  }, []);

  // Auto-redirect authenticated users to their portal
  useEffect(() => {
    if (!loading && effectiveProfile && effectiveRole) {
      const target =
        effectiveRole === 'owner' || effectiveRole === 'admin'
          ? '/admin'
          : effectiveRole === 'teacher'
          ? '/teach'
          : effectiveRole === 'student' || effectiveRole === 'guardian'
          ? '/app'
          : '/pending';
      navigate(target, { replace: true });
    }
  }, [loading, effectiveProfile, effectiveRole, navigate]);

  const handleJoinAndSignIn = async (e: React.FormEvent) => {
    e.preventDefault();
    if (joinCodeInput.trim()) {
      sessionStorage.setItem('heinfinity_pending_join_code', joinCodeInput.trim().toUpperCase());
    }
    await signInWithGoogle();
  };

  const handleQuickInquiry = async (e: React.FormEvent) => {
    e.preventDefault();
    setInqError('');
    if (!inqName.trim() || !inqContact.trim()) {
      setInqError('Please enter your name and phone number or Telegram handle.');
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
      setInqError(
        'Could not send right now. Please message Teacher Hein directly on Telegram below.'
      );
    } finally {
      setInqSubmitting(false);
    }
  };

  const filteredCourses = useMemo(
    () => (selectedLevel === 'ALL' ? courses : courses.filter((c) => c.levelId === selectedLevel)),
    [courses, selectedLevel]
  );

  const sameAsSchoolTz =
    normalizeTimeZone(visitorLocation.timeZone) === normalizeTimeZone(schoolTimeZone);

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
    <div className="min-h-screen bg-[#FAF5F4] dark:bg-[#141113] text-[#1F1A1C] dark:text-[#F4EDEF] antialiased selection:bg-[#8A1F31]/15 selection:text-[#8A1F31]">
      {/* Optional Owner-Controlled Announcement Strip */}
      {landing.announcementEnabled && landing.announcementText?.trim() && (
        <div className="bg-[#8A1F31] text-white text-xs sm:text-[13px] py-2.5 px-4 text-center">
          <div className="max-w-[1200px] mx-auto flex flex-wrap items-center justify-center gap-x-3 gap-y-1">
            <span>{landing.announcementText}</span>
            <Link
              to="/placement"
              className="underline underline-offset-4 font-semibold text-[#FFD23F] hover:text-white transition-colors whitespace-nowrap"
            >
              Start level test →
            </Link>
          </div>
        </div>
      )}

      {/* SECTION 1: STRICT 3-ZONE STICKY TOP NAVIGATION */}
      <header className="sticky top-0 z-40 h-[72px] bg-[#FAF5F4]/92 dark:bg-[#141113]/92 backdrop-blur-md border-b border-[#EFE5E3] dark:border-[#2E272B]">
        <div className="max-w-[1200px] h-full mx-auto px-5 sm:px-8 flex items-center justify-between gap-8">
          {/* Zone 1: Wordmark */}
          <Link
            to="/"
            className="font-heading text-lg font-bold tracking-tight text-[#1F1A1C] dark:text-[#F4EDEF] whitespace-nowrap shrink-0"
          >
            Heinfinity <span className="text-[#8A1F31] dark:text-[#E0596F]">English</span>
          </Link>

          {/* Zone 2: 5 Single-Line Links */}
          <nav
            aria-label="Main navigation"
            className="hidden md:flex items-center gap-7 text-sm font-medium text-[#5C5256] dark:text-[#C4B9BD]"
          >
            <a
              href="#courses"
              className="whitespace-nowrap shrink-0 hover:text-[#1F1A1C] dark:hover:text-white transition-colors"
            >
              Courses
            </a>
            <a
              href="#method"
              className="whitespace-nowrap shrink-0 hover:text-[#1F1A1C] dark:hover:text-white transition-colors"
            >
              Method
            </a>
            <a
              href="#results"
              className="whitespace-nowrap shrink-0 hover:text-[#1F1A1C] dark:hover:text-white transition-colors"
            >
              Results
            </a>
            <a
              href="#pricing"
              className="whitespace-nowrap shrink-0 hover:text-[#1F1A1C] dark:hover:text-white transition-colors"
            >
              Pricing
            </a>
            <button
              type="button"
              onClick={scrollToSignIn}
              className="whitespace-nowrap shrink-0 hover:text-[#8A1F31] dark:hover:text-[#E0596F] transition-colors cursor-pointer"
            >
              Sign in
            </button>
          </nav>

          {/* Zone 3: Single Primary CTA + Mobile Toggle */}
          <div className="flex items-center gap-3 shrink-0">
            <Link
              to="/placement"
              className="hq-btn-primary text-xs sm:text-sm py-2.5 px-4 whitespace-nowrap shrink-0"
            >
              Take free test
              <ArrowRight className="w-4 h-4" />
            </Link>
            <button
              type="button"
              onClick={() => setMobileNavOpen((v) => !v)}
              aria-label="Toggle menu"
              className="md:hidden w-10 h-10 rounded-xl border border-[#EFE5E3] dark:border-[#2E272B] bg-white dark:bg-[#1F1A1D] flex items-center justify-center text-[#1F1A1C] dark:text-[#F4EDEF] cursor-pointer"
            >
              {mobileNavOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
            </button>
          </div>
        </div>

        {/* Mobile Drawer */}
        {mobileNavOpen && (
          <div className="md:hidden bg-white dark:bg-[#1B171A] border-b border-[#EFE5E3] dark:border-[#2E272B] px-5 py-4 space-y-2 shadow-lg">
            {[
              { href: '#courses', label: 'Courses & Schedules' },
              { href: '#method', label: 'The Method' },
              { href: '#results', label: 'Student Results' },
              { href: '#pricing', label: 'Tuition & Tracks' },
              { href: '#faq', label: 'Common Questions' },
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
            <div className="pt-2 flex flex-wrap gap-2">
              <button
                type="button"
                onClick={scrollToSignIn}
                className="hq-btn-secondary text-xs flex-1"
              >
                Student / Staff Sign in
              </button>
              <Link
                to="/trial"
                onClick={() => setMobileNavOpen(false)}
                className="hq-btn-ghost text-xs flex-1"
              >
                Book free trial
              </Link>
            </div>
          </div>
        )}
      </header>

      <main className="max-w-[1200px] mx-auto px-5 sm:px-8">
        {/* SECTION 2: HERO (2-COLUMN SPLIT, ITEMS-STRETCH) */}
        <section className="pt-10 sm:pt-14 pb-12 sm:pb-16">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-12 items-stretch">
            {/* Left Copy & Conversion Column */}
            <div className="lg:col-span-7 flex flex-col justify-between space-y-8">
              <div className="space-y-5">
                <p className="text-xs sm:text-[13px] font-medium text-[#8A1F31] dark:text-[#E0596F] tracking-wide">
                  {landing.heroKicker}
                </p>

                <h1 className="font-heading text-4xl sm:text-5xl lg:text-[56px] font-bold leading-[1.06] tracking-tight text-[#1F1A1C] dark:text-[#F4EDEF] [text-wrap:balance]">
                  {landing.heroHeadline}{' '}
                  <span className="block mt-1 text-[#8A1F31] dark:text-[#E0596F]">
                    <span className="hq-gold-underline">{landing.heroHighlight}</span>
                  </span>
                </h1>

                <p className="text-base sm:text-[17px] text-[#5C5256] dark:text-[#C5B8BC] max-w-[58ch] leading-relaxed">
                  {landing.heroSubheadline}
                </p>

                {/* Primary & Secondary Conversion Actions */}
                <div className="flex flex-wrap items-center gap-3 pt-1">
                  <Link to="/placement" className="hq-btn-primary text-sm sm:text-[15px] py-3 px-5">
                    <ClipboardCheck className="w-4 h-4" />
                    {landing.heroPrimaryCtaLabel}
                  </Link>
                  <Link to="/trial" className="hq-btn-secondary text-sm sm:text-[15px] py-3 px-5">
                    <Calendar className="w-4 h-4 text-[#8A1F31] dark:text-[#E0596F]" />
                    {landing.heroSecondaryCtaLabel}
                  </Link>
                </div>
              </div>

              {/* Returning Student / Teacher Sign-in & Demo Access Strip */}
              <div
                id="signin"
                className="rounded-2xl bg-white dark:bg-[#1E191C] border border-[#EFE5E3] dark:border-[#2E272B] p-5 space-y-3.5 shadow-[0_4px_20px_rgba(31,26,28,0.04)]"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="text-xs font-medium text-[#5C5256] dark:text-[#C4B9BD]">
                    Already enrolled or teaching? Open your portal:
                  </div>
                  <button
                    type="button"
                    onClick={() => setSignInPanelOpen((v) => !v)}
                    className="text-xs font-medium text-[#8A1F31] dark:text-[#E0596F] hover:underline cursor-pointer"
                  >
                    {signInPanelOpen ? 'Hide class join code' : 'Have a class join code?'}
                  </button>
                </div>

                <div className="flex flex-wrap items-center gap-2.5">
                  <button
                    type="button"
                    onClick={signInWithGoogle}
                    className="hq-btn-primary text-xs sm:text-sm py-2.5 px-4"
                  >
                    <GraduationCap className="w-4 h-4" />
                    Sign in with Google
                    <ArrowRight className="w-3.5 h-3.5" />
                  </button>
                  <Link to="/enroll" className="hq-btn-ghost text-xs sm:text-sm py-2.5">
                    Enroll directly →
                  </Link>
                </div>

                {authError && (
                  <div className="text-xs font-medium text-[#A42620] dark:text-[#F48A84] bg-[#FCEBEA] dark:bg-[#C4342D]/15 border border-[#C4342D]/25 rounded-xl px-3.5 py-2.5">
                    {authError}
                  </div>
                )}

                {signInPanelOpen && (
                  <form
                    onSubmit={handleJoinAndSignIn}
                    className="pt-3 border-t border-[#EFE5E3] dark:border-[#2E272B] space-y-2"
                  >
                    <label
                      htmlFor="landing-join-code"
                      className="block text-xs text-[#6E6468] dark:text-[#A89CA0]"
                    >
                      Enter your teacher’s class code, then sign in with Google:
                    </label>
                    <div className="flex flex-col sm:flex-row gap-2">
                      <div className="relative flex-1">
                        <KeyRound className="w-4 h-4 text-[#9A8F93] absolute left-3.5 top-1/2 -translate-y-1/2" />
                        <input
                          id="landing-join-code"
                          type="text"
                          value={joinCodeInput}
                          onChange={(e) => setJoinCodeInput(e.target.value.toUpperCase())}
                          placeholder="e.g. B2-EVE-4M9P"
                          className="hq-input pl-10 font-mono uppercase tracking-wider text-xs"
                        />
                      </div>
                      <button type="submit" className="hq-btn-secondary text-xs">
                        Join class
                      </button>
                    </div>
                  </form>
                )}

                <div className="pt-2.5 border-t border-[#EFE5E3]/80 dark:border-[#2E272B] flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-[#6E6468] dark:text-[#A89CA0]">
                  <span>Try live demo workspace:</span>
                  {(
                    [
                      ['owner', '/admin', 'School owner'],
                      ['teacher', '/teach', 'Teacher'],
                      ['student', '/app', 'Student'],
                      ['guardian', '/app', 'Parent'],
                    ] as const
                  ).map(([role, path, label], idx) => (
                    <React.Fragment key={role}>
                      {idx > 0 && <span aria-hidden="true">·</span>}
                      <button
                        type="button"
                        onClick={() => {
                          enterDemoSandbox(role);
                          navigate(path);
                        }}
                        className="font-medium text-[#8A1F31] dark:text-[#E0596F] hover:underline cursor-pointer"
                      >
                        {label}
                      </button>
                    </React.Fragment>
                  ))}
                </div>
              </div>
            </div>

            {/* Right Portrait Column */}
            <div className="lg:col-span-5 flex">
              <div className="w-full rounded-3xl overflow-hidden bg-[#261E21] border border-[#EFE5E3] dark:border-[#2E272B] shadow-[0_14px_40px_rgba(31,26,28,0.12)] relative min-h-[420px] sm:min-h-[480px]">
                <img
                  src={heroImgSrc}
                  alt="Teacher Hein, Founder of Heinfinity English"
                  referrerPolicy="no-referrer"
                  onError={() => {
                    if (heroImgSrc !== TEACHER_HEIN_AVATAR) setHeroImgSrc(TEACHER_HEIN_AVATAR);
                  }}
                  className="w-full h-full object-cover object-top"
                />
                <div className="absolute inset-0 bg-gradient-to-t from-[#1F1A1C]/90 via-[#1F1A1C]/25 to-transparent" />
                <div className="absolute bottom-0 inset-x-0 p-6 sm:p-7 text-white space-y-1.5">
                  <div className="text-xs font-semibold uppercase tracking-wider text-[#FFD23F]">
                    {landing.heroCaptionTitle}
                  </div>
                  <p className="text-sm text-white/90 leading-relaxed max-w-[38ch]">
                    {landing.heroCaptionBody}
                  </p>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* SECTION 3: 4-COLUMN TRUST & OUTCOME METRICS STRIP */}
        {landing.showMetrics && (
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
              Who we teach
            </p>
            <h2 className="font-heading text-2xl sm:text-3xl lg:text-4xl font-bold tracking-tight text-[#1F1A1C] dark:text-[#F4EDEF] [text-wrap:balance]">
              Built for learners who understand grammar, yet want to speak smoothly
            </h2>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-8 border-t border-[#E6DAD6] dark:border-[#2E272B] pt-8">
            {[
              {
                num: '01',
                title: 'Working professionals',
                meta: 'Meetings · Interviews · International teams',
                body: 'Present ideas clearly in English calls, write concise work emails, and stop translating sentence by sentence in your head.',
              },
              {
                num: '02',
                title: 'University & IELTS candidates',
                meta: 'Band 6.5 – 8.0 · Academic speaking & writing',
                body: 'Practice real speaking cues and Task 1 / Task 2 essays with written rubric feedback and timed mock exams before test day.',
              },
              {
                num: '03',
                title: 'Everyday speakers worldwide',
                meta: 'Myanmar · Thailand · Japan · Singapore · Abroad',
                body: 'Whether you live in Yangon or study abroad, join warm small-group rooms automatically synced to your own local clock.',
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
        <section id="method" className="py-16 sm:py-20 border-t border-[#E6DAD6] dark:border-[#2E272B]">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-12 items-start">
            <div className="lg:col-span-6 space-y-6">
              <div className="space-y-2.5">
                <p className="text-xs font-semibold uppercase tracking-widest text-[#8A1F31] dark:text-[#E0596F]">
                  The Heinfinity Method
                </p>
                <h2 className="font-heading text-2xl sm:text-3xl lg:text-4xl font-bold tracking-tight text-[#1F1A1C] dark:text-[#F4EDEF] [text-wrap:balance]">
                  Four simple steps from quiet reading to confident speaking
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
                  title: 'Check your exact CEFR level in 10 minutes',
                  desc: 'Take our free online grammar, vocabulary, reading, and optional speaking placement test—with instant A1 to C1 placement.',
                },
                {
                  step: '02',
                  title: 'Meet Teacher Hein in a free 20-minute trial',
                  desc: 'Experience our speaking-first classroom style, hear your pronunciation notes, and pick a class schedule in your local time.',
                },
                {
                  step: '03',
                  title: 'Speak in every live session (max 6 learners)',
                  desc: 'No crowded 40-person webinars. Every learner gets real speaking turns, gentle correction, and guided Cambridge Empower lessons.',
                },
                {
                  step: '04',
                  title: 'Practice 15 minutes a day & track real mastery',
                  desc: 'Finish short 4-skill exercises, review recordings, earn unit feedback, and graduate with a verifiable Heinfinity certificate.',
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

        {/* SECTION 6: LIVE COURSES & WORLD-TIME SCHEDULE CATALOGUE */}
        <section
          id="courses"
          className="py-16 sm:py-20 border-t border-[#E6DAD6] dark:border-[#2E272B] space-y-7"
        >
          <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
            <div className="space-y-2">
              <p className="text-xs font-semibold uppercase tracking-widest text-[#8A1F31] dark:text-[#E0596F]">
                Courses &amp; schedules
              </p>
              <h2 className="font-heading text-2xl sm:text-3xl lg:text-4xl font-bold tracking-tight text-[#1F1A1C] dark:text-[#F4EDEF]">
                Structured classes from Beginner A1 to Advanced C1
              </h2>
              <p className="text-sm text-[#5C5256] dark:text-[#B9AEB2]">
                Every class time converts automatically to your country and city. Tuition shown transparently in MMK.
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
                All levels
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
            {filteredCourses.map((course) => {
              const lvl = levels.find((l) => l.id === course.levelId);
              const parsedSchedule = parseScheduleSummaryForConversion(course.scheduleSummary);
              const convertedSchedule = parsedSchedule
                ? formatRecurringScheduleInTimeZone({
                    scheduleDays: parsedSchedule.days,
                    scheduleTimeMmt: parsedSchedule.time24,
                    sourceTimeZone: schoolTimeZone,
                    targetTimeZone: visitorLocation.timeZone,
                    schoolTimeZone,
                  })
                : null;

              return (
                <article
                  key={course.id}
                  className="hq-card p-6 flex flex-col justify-between gap-5"
                >
                  <div className="space-y-3">
                    <div className="text-xs font-medium text-[#8A1F31] dark:text-[#E0596F]">
                      <span>{lvl?.code || course.levelId}</span>
                      <span aria-hidden="true" className="mx-1.5 text-[#B4A7AB]">
                        ·
                      </span>
                      <span className="text-[#5C5256] dark:text-[#B9AEB2]">{course.courseType}</span>
                      <span aria-hidden="true" className="mx-1.5 text-[#B4A7AB]">
                        ·
                      </span>
                      <span className="text-[#5C5256] dark:text-[#B9AEB2] tabular-nums">
                        {course.durationWeeks} weeks
                      </span>
                    </div>

                    <h3 className="font-heading text-lg font-semibold leading-snug text-[#1F1A1C] dark:text-[#F4EDEF]">
                      {course.title}
                    </h3>

                    <p className="text-sm text-[#5C5256] dark:text-[#B9AEB2] leading-relaxed">
                      {course.description}
                    </p>
                  </div>

                  <div className="pt-4 border-t border-[#EFE5E3] dark:border-[#2E272B] space-y-3 text-xs">
                    <div className="space-y-0.5">
                      <div className="inline-flex items-center gap-1.5 font-medium text-[#1F1A1C] dark:text-[#F4EDEF]">
                        <Clock className="w-3.5 h-3.5 text-[#8A1F31] dark:text-[#E0596F] shrink-0" />
                        <span>
                          {convertedSchedule
                            ? convertedSchedule.localSummary
                            : course.scheduleSummary || 'Myanmar Time (MMT)'}
                        </span>
                      </div>
                      {convertedSchedule && !sameAsSchoolTz && (
                        <div className="text-[11px] text-[#6E6468] dark:text-[#A89CA0] pl-5">
                          {convertedSchedule.schoolSummary}
                          {convertedSchedule.dayShifted ? ' · Day differs locally' : ''}
                        </div>
                      )}
                    </div>

                    <div className="flex items-center justify-between pt-1">
                      <span className="text-base font-semibold text-[#8A1F31] dark:text-[#E0596F] tabular-nums font-mono">
                        {formatMmk(course.priceMmk)}
                      </span>
                      <Link
                        to={`/enroll?course=${encodeURIComponent(course.id)}`}
                        className="inline-flex items-center gap-1 text-xs font-semibold text-[#1F1A1C] dark:text-[#F4EDEF] hover:text-[#8A1F31] dark:hover:text-[#E0596F] transition-colors"
                      >
                        Join course
                        <ArrowRight className="w-3.5 h-3.5" />
                      </Link>
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
        </section>

        {/* SECTION 7: INSIDE THE STUDENT HUB & PORTAL SHOWCASE */}
        {landing.showPracticeShowcase && (
          <section className="py-16 sm:py-20 border-t border-[#E6DAD6] dark:border-[#2E272B]">
            <div className="rounded-3xl bg-[#FFF2EC] dark:bg-[#1E181B] border border-[#EFE5E3] dark:border-[#2E272B] p-6 sm:p-10 lg:p-12">
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-12 items-center">
                <div className="lg:col-span-6 space-y-5">
                  <p className="text-xs font-semibold uppercase tracking-widest text-[#8A1F31] dark:text-[#E0596F]">
                    Inside Heinfinity English
                  </p>
                  <h2 className="font-heading text-2xl sm:text-3xl font-bold tracking-tight text-[#1F1A1C] dark:text-[#F4EDEF] [text-wrap:balance]">
                    One calm student portal for lessons, homework, and progress
                  </h2>
                  <p className="text-sm sm:text-[15px] text-[#5C5256] dark:text-[#C5B8BC] leading-relaxed">
                    No scattered chat links or lost PDFs. Every enrolled learner gets a personal workspace that keeps classes, practice quizzes, grades, and certificates in one tidy place.
                  </p>

                  <ul className="space-y-3 text-sm text-[#1F1A1C] dark:text-[#EDE6E8]">
                    {[
                      '4-skill interactive drills (Reading, Listening, Grammar, Writing & Speaking audio)',
                      'Local-time class calendar with 1-click Google Calendar & .ics reminders',
                      'Detailed unit mastery scores and direct teacher comments on every assignment',
                      'Optional read-only Parent view and QR-verifiable completion certificates',
                    ].map((line) => (
                      <li key={line} className="flex items-start gap-2.5">
                        <Check className="w-4 h-4 text-[#8A1F31] dark:text-[#E0596F] shrink-0 mt-0.5" />
                        <span>{line}</span>
                      </li>
                    ))}
                  </ul>

                  <div className="pt-2 flex flex-wrap items-center gap-3">
                    <button
                      type="button"
                      onClick={() => {
                        enterDemoSandbox('student');
                        navigate('/app');
                      }}
                      className="hq-btn-primary text-xs sm:text-sm"
                    >
                      Explore Student Portal Demo
                      <ArrowRight className="w-4 h-4" />
                    </button>
                    <Link to="/verify" className="hq-btn-ghost text-xs sm:text-sm">
                      <Award className="w-4 h-4 text-[#8A1F31] dark:text-[#E0596F]" />
                      Verify a certificate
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
                <img
                  src={landing.aboutPhotoUrl || TEACHER_HEIN_AVATAR}
                  alt={landing.aboutTitle}
                  referrerPolicy="no-referrer"
                  className="w-20 h-20 rounded-2xl object-cover object-top ring-2 ring-[#8A1F31]/20 bg-[#F9ECEE] shrink-0"
                />
                <div>
                  <p className="text-xs font-semibold uppercase tracking-widest text-[#8A1F31] dark:text-[#E0596F]">
                    Meet your teacher
                  </p>
                  <h2 className="font-heading text-2xl sm:text-3xl font-bold tracking-tight text-[#1F1A1C] dark:text-[#F4EDEF] [text-wrap:balance]">
                    {landing.aboutTitle}
                  </h2>
                </div>
              </div>
              <p className="text-sm font-medium text-[#8A1F31] dark:text-[#E0596F]">
                Philosophy: “Say it out loud.”
              </p>
              {((landing.aboutLanguages && landing.aboutLanguages.length > 0) ||
                (landing.aboutTrialTimes && landing.aboutTrialTimes.length > 0)) && (
                <div className="rounded-2xl border border-[#E6DAD6] dark:border-[#2E272B] bg-white/80 dark:bg-[#1F1A1D] p-4 space-y-2.5 text-xs">
                  {landing.aboutLanguages && landing.aboutLanguages.length > 0 && (
                    <div>
                      <span className="font-semibold text-[#6E6468] dark:text-[#A89CA0]">
                        Languages:
                      </span>{' '}
                      <span className="font-medium text-[#1F1A1C] dark:text-[#F4EDEF]">
                        {landing.aboutLanguages.join(' · ')}
                      </span>
                    </div>
                  )}
                  {landing.aboutTrialTimes && landing.aboutTrialTimes.length > 0 && (
                    <div>
                      <span className="font-semibold text-[#6E6468] dark:text-[#A89CA0]">
                        Trial lesson availability:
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
                Student &amp; parent stories
              </p>
              <h2 className="font-heading text-2xl sm:text-3xl lg:text-4xl font-bold tracking-tight text-[#1F1A1C] dark:text-[#F4EDEF]">
                Real progress from learners across Myanmar and abroad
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
          <section
            id="pricing"
            className="py-16 sm:py-20 border-t border-[#E6DAD6] dark:border-[#2E272B] space-y-8"
          >
            <div className="max-w-2xl space-y-2.5">
              <p className="text-xs font-semibold uppercase tracking-widest text-[#8A1F31] dark:text-[#E0596F]">
                Tuition &amp; tracks
              </p>
              <h2 className="font-heading text-2xl sm:text-3xl lg:text-4xl font-bold tracking-tight text-[#1F1A1C] dark:text-[#F4EDEF]">
                {landing.pricingHeading}
              </h2>
              <p className="text-sm text-[#5C5256] dark:text-[#B9AEB2] leading-relaxed">
                {landing.pricingSubheading}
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
                Accepted payment methods:{' '}
              </span>
              {paymentSummaryText}
            </div>
          </section>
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
                    Start today · Zero obligation
                  </p>
                  <h2 className="font-heading text-2xl sm:text-3xl font-bold leading-tight [text-wrap:balance]">
                    Not sure which class fits your level?
                  </h2>
                  <p className="text-sm text-white/85 leading-relaxed">
                    Take our free 10-minute placement test for an immediate CEFR recommendation, or book a friendly 20-minute trial call with Teacher Hein.
                  </p>
                </div>

                <div className="space-y-3">
                  <Link
                    to="/placement"
                    className="w-full inline-flex items-center justify-center gap-2 rounded-xl bg-white text-[#8A1F31] font-semibold text-sm py-3 px-4 hover:bg-[#FFF2EC] transition-colors"
                  >
                    <ClipboardCheck className="w-4 h-4" />
                    Take free 10-minute level test
                  </Link>
                  <Link
                    to="/trial"
                    className="w-full inline-flex items-center justify-center gap-2 rounded-xl bg-white/12 border border-white/25 text-white font-semibold text-sm py-3 px-4 hover:bg-white/20 transition-colors"
                  >
                    <Calendar className="w-4 h-4 text-[#FFD23F]" />
                    Book a free 20-minute trial class
                  </Link>
                  <a
                    href={landing.telegramUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="w-full inline-flex items-center justify-center gap-2 text-xs font-medium text-white/90 hover:text-[#FFD23F] pt-2 transition-colors"
                  >
                    <MessageCircle className="w-4 h-4" />
                    Or chat on {landing.telegramLabel}
                    <ArrowUpRight className="w-3.5 h-3.5" />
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
                      Message received — thank you!
                    </h3>
                    <p className="text-sm text-[#5C5256] dark:text-[#B9AEB2] max-w-md mx-auto">
                      Teacher Hein’s admissions team has your question and your local time zone ({getCityLabelForTimeZone(visitorLocation.timeZone)}). We will reply shortly on Telegram or phone.
                    </p>
                    <button
                      type="button"
                      onClick={() => setInqDone(false)}
                      className="hq-btn-secondary text-xs mt-2"
                    >
                      Send another question
                    </button>
                  </div>
                ) : (
                  <form onSubmit={handleQuickInquiry} className="space-y-4">
                    <div className="space-y-1">
                      <h3 className="font-heading text-xl font-semibold text-[#1F1A1C] dark:text-[#F4EDEF]">
                        Ask a quick question or request a callback
                      </h3>
                      <p className="text-xs text-[#6E6468] dark:text-[#A89CA0]">
                        Leave your contact details and goal. We will reply with the best matching cohort and schedule in your local time.
                      </p>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                      <div>
                        <label
                          htmlFor="inq-name"
                          className="block text-xs font-semibold text-[#1F1A1C] dark:text-[#EDE6E8] mb-1"
                        >
                          Your name *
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
                          Phone or Telegram *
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
                      label="Your country & time zone"
                      compact
                    />

                    <div>
                      <label
                        htmlFor="inq-goal"
                        className="block text-xs font-semibold text-[#1F1A1C] dark:text-[#EDE6E8] mb-1"
                      >
                        Question or learning goal
                      </label>
                      <textarea
                        id="inq-goal"
                        rows={3}
                        value={inqGoal}
                        onChange={(e) => setInqGoal(e.target.value)}
                        placeholder="e.g. I want to join Empower B2 evening class or prepare for IELTS Band 7."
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
                      {inqSubmitting ? 'Sending...' : 'Send inquiry'}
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
                  Common questions
                </p>
                <h2 className="font-heading text-2xl sm:text-3xl font-bold tracking-tight text-[#1F1A1C] dark:text-[#F4EDEF]">
                  Everything you want to know before joining
                </h2>
                <p className="text-sm text-[#5C5256] dark:text-[#B9AEB2] pt-1">
                  Still unsure?{' '}
                  <Link
                    to="/guide"
                    className="font-medium text-[#8A1F31] dark:text-[#E0596F] hover:underline"
                  >
                    Read the full guide →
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
      <footer className="border-t border-[#E6DAD6] dark:border-[#2E272B] bg-white dark:bg-[#181417]">
        <div className="max-w-[1200px] mx-auto px-5 sm:px-8 py-12 space-y-8">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-8 text-sm">
            <div className="space-y-2.5">
              <div className="font-heading text-lg font-bold text-[#1F1A1C] dark:text-[#F4EDEF]">
                Heinfinity <span className="text-[#8A1F31] dark:text-[#E0596F]">English</span>
              </div>
              <p className="text-xs text-[#6E6468] dark:text-[#A89CA0] leading-relaxed max-w-xs">
                Say it out loud. Small live online English classes from Beginner (A1) to Advanced (C1) for learners in Myanmar and worldwide.
              </p>
            </div>

            <div className="space-y-2">
              <div className="text-xs font-semibold uppercase tracking-wider text-[#6E6468] dark:text-[#A89CA0]">
                Get started
              </div>
              <ul className="space-y-1.5 text-xs text-[#3E373A] dark:text-[#D1C6CA]">
                <li>
                  <Link to="/placement" className="hover:text-[#8A1F31] dark:hover:text-[#E0596F]">
                    Free 10-min level test
                  </Link>
                </li>
                <li>
                  <Link to="/trial" className="hover:text-[#8A1F31] dark:hover:text-[#E0596F]">
                    Book a free trial class
                  </Link>
                </li>
                <li>
                  <Link to="/enroll" className="hover:text-[#8A1F31] dark:hover:text-[#E0596F]">
                    Course enrollment
                  </Link>
                </li>
                <li>
                  <Link to="/verify" className="hover:text-[#8A1F31] dark:hover:text-[#E0596F]">
                    Verify a certificate
                  </Link>
                </li>
                <li>
                  <Link to="/guide" className="hover:text-[#8A1F31] dark:hover:text-[#E0596F]">
                    How Heinfinity works
                  </Link>
                </li>
              </ul>
            </div>

            <div className="space-y-2">
              <div className="text-xs font-semibold uppercase tracking-wider text-[#6E6468] dark:text-[#A89CA0]">
                Community &amp; contact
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
                Display &amp; legal
              </div>
              <div className="flex flex-col items-start gap-2 text-xs text-[#3E373A] dark:text-[#D1C6CA]">
                <button
                  type="button"
                  onClick={toggleDarkMode}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[#EFE5E3] dark:border-[#2E272B] bg-[#FAF5F4] dark:bg-[#221D20] hover:border-[#8A1F31]/40 transition-colors cursor-pointer"
                >
                  {darkMode ? <Sun className="w-3.5 h-3.5 text-[#FFD23F]" /> : <Moon className="w-3.5 h-3.5 text-[#8A1F31]" />}
                  <span>{darkMode ? 'Light mode' : 'Dark mode'}</span>
                </button>
                <div className="flex items-center gap-3 pt-1">
                  <button
                    type="button"
                    onClick={() => setLegalModal('privacy')}
                    className="hover:text-[#8A1F31] dark:hover:text-[#E0596F] cursor-pointer"
                  >
                    Privacy Policy
                  </button>
                  <span aria-hidden="true">·</span>
                  <button
                    type="button"
                    onClick={() => setLegalModal('terms')}
                    className="hover:text-[#8A1F31] dark:hover:text-[#E0596F] cursor-pointer"
                  >
                    Terms of Service
                  </button>
                </div>
              </div>
            </div>
          </div>

          <div className="pt-6 border-t border-[#EFE5E3] dark:border-[#2E272B] flex flex-col sm:flex-row items-start sm:items-center justify-between gap-2 text-xs text-[#6E6468] dark:text-[#968B8F]">
            <span>© {new Date().getFullYear()} Heinfinity English. All rights reserved.</span>
            <span>School time zone: {getCityLabelForTimeZone(schoolTimeZone)} ({schoolTimeZone})</span>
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
                {legalModal === 'privacy' ? 'Privacy Policy' : 'Terms of Service'}
              </h3>
              <button
                type="button"
                onClick={() => setLegalModal(null)}
                aria-label="Close"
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
