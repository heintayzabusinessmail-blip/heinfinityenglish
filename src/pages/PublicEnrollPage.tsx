import React, { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { collection, doc, getDoc, getDocs, query, where } from 'firebase/firestore';
import { ArrowLeft, CheckCircle2, FileText, GraduationCap, X } from 'lucide-react';
import { db } from '../firebase/config';
import { useAuth } from '../context/AuthContext';
import { DEFAULT_PRIVACY_POLICY, DEFAULT_TERMS_OF_SERVICE } from '../data/placementBank';
import { submitPublicLead } from '../services/firestoreService';
import { LeadSource, PublicSiteConfig, WebsiteCourse } from '../types/hq';
import {
  formatWebsiteCoursePrice,
  getCachedWebsiteCourses,
  isLegacySeededWebsiteCourse,
  normalizeLevelLabelToFilterId,
  setCachedWebsiteCourses,
} from '../utils/websiteCourses';
import {
  detectBrowserTimeZone,
  getCityLabelForTimeZone,
  suggestCountryFromTimeZone,
} from '../utils/worldTime';
import { Layout } from '../components/Layout';
import {
  CountryTimeZoneSelector,
  CountryTimeZoneValue,
} from '../components/WorldTimeComponents';

export const PublicEnrollPage: React.FC = () => {
  const { t, i18n } = useTranslation();
  const lang: 'en' | 'my' = i18n.language?.startsWith('my') ? 'my' : 'en';
  const { isDemoSandbox, setDemoData } = useAuth();
  const [searchParams] = useSearchParams();
  const presetLevel = searchParams.get('level') || '';
  const presetCourseId = searchParams.get('course') || '';
  const presetClassId = searchParams.get('classId') || '';
  const presetName = searchParams.get('name') || '';

  const [courses, setCourses] = useState<WebsiteCourse[]>(() =>
    getCachedWebsiteCourses().filter(
      (c) => c.visible && c.status === 'published' && !isLegacySeededWebsiteCourse(c)
    )
  );
  const [privacyPolicy, setPrivacyPolicy] = useState(DEFAULT_PRIVACY_POLICY);
  const [termsOfService, setTermsOfService] = useState(DEFAULT_TERMS_OF_SERVICE);
  const [legalModal, setLegalModal] = useState<'privacy' | 'terms' | null>(null);

  const [visitorLocation, setVisitorLocation] = useState<CountryTimeZoneValue>(() => {
    const detectedTz = detectBrowserTimeZone();
    const { country, tzOption } = suggestCountryFromTimeZone(detectedTz);
    return {
      country: country.code,
      countryName: country.name,
      timeZone: tzOption.tz,
    };
  });

  const [fullName, setFullName] = useState(presetName);
  const [email, setEmail] = useState('');
  const [phoneTelegram, setPhoneTelegram] = useState('');
  const [city, setCity] = useState(() => getCityLabelForTimeZone(detectBrowserTimeZone()));
  const [ageGroup, setAgeGroup] = useState('Adult (18+)');
  const [chosenCourseId, setChosenCourseId] = useState(presetCourseId);
  const [preferredSchedule, setPreferredSchedule] = useState('Weekday Evenings (7:00 PM – 9:00 PM)');
  const [goals, setGoals] = useState('');
  const [source, setSource] = useState<LeadSource>('Website');
  const [referredByCode, setReferredByCode] = useState('');
  const [agreedToTerms, setAgreedToTerms] = useState(false);

  const [submitting, setSubmitting] = useState(false);
  const [submitted, setSubmitted] = useState(false);

  useEffect(() => {
    let active = true;
    async function loadPublic() {
      try {
        const [crsSnap, pubSnap] = await Promise.all([
          getDocs(
            query(
              collection(db, 'websiteCourses'),
              where('visible', '==', true),
              where('status', '==', 'published')
            )
          ),
          getDoc(doc(db, 'settings', 'public')),
        ]);
        if (!active) return;
        const loadedCourses = crsSnap.docs
          .map((d) => d.data() as WebsiteCourse)
          .filter((c) => !isLegacySeededWebsiteCourse(c))
          .sort((a, b) => (a.displayOrder ?? 999) - (b.displayOrder ?? 999));
        setCachedWebsiteCourses(loadedCourses);
        setCourses(loadedCourses);
        if (!presetCourseId) {
          if (loadedCourses.length > 0) {
            const match = presetLevel
              ? loadedCourses.find(
                  (c) => normalizeLevelLabelToFilterId(c.levelLabel) === presetLevel
                )
              : loadedCourses[0];
            if (match) setChosenCourseId(match.id);
          } else {
            setChosenCourseId(presetLevel || 'GENERAL_ENQUIRY');
          }
        }
        if (pubSnap.exists()) {
          const cfg = pubSnap.data() as Partial<PublicSiteConfig>;
          if (cfg.privacyPolicy) setPrivacyPolicy(cfg.privacyPolicy);
          if (cfg.termsOfService) setTermsOfService(cfg.termsOfService);
        }
      } catch (err) {
        console.error('[PublicEnrollPage] Failed to load websiteCourses:', err);
        if (!active) return;
        const fallbackCourses = getCachedWebsiteCourses().filter(
          (c) => c.visible && c.status === 'published' && !isLegacySeededWebsiteCourse(c)
        );
        setCourses(fallbackCourses);
        if (!presetCourseId) {
          setChosenCourseId(fallbackCourses[0]?.id || presetLevel || 'GENERAL_ENQUIRY');
        }
      }
    }
    loadPublic();
    return () => {
      active = false;
    };
  }, [presetCourseId, presetLevel]);

  const selectedCourse = courses.find((c) => c.id === chosenCourseId);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!agreedToTerms || !fullName.trim() || !phoneTelegram.trim()) return;
    setSubmitting(true);
    const linkedClassId = selectedCourse?.linkedClassId || presetClassId || '';
    const payload = {
      fullName: fullName.trim(),
      email: email.trim(),
      phoneTelegram: phoneTelegram.trim(),
      city: city.trim() || getCityLabelForTimeZone(visitorLocation.timeZone),
      country: visitorLocation.country,
      countryName: visitorLocation.countryName,
      timeZone: visitorLocation.timeZone,
      ageGroup,
      goals: goals.trim(),
      preferredSchedule,
      source,
      referredByCode: referredByCode.trim().toUpperCase() || undefined,
      chosenCourseId: selectedCourse?.id || chosenCourseId || undefined,
      chosenCourseTitle:
        selectedCourse?.title ||
        (chosenCourseId && chosenCourseId !== 'GENERAL_ENQUIRY'
          ? `Level ${chosenCourseId} English Inquiry`
          : 'General English Inquiry'),
      recommendedLevel: selectedCourse
        ? normalizeLevelLabelToFilterId(selectedCourse.levelLabel)
        : ['A1', 'A2', 'B1', 'B1P', 'B2', 'C1'].includes(chosenCourseId)
          ? chosenCourseId
          : undefined,
      notes: linkedClassId ? `Linked class ID: ${linkedClassId}` : undefined,
      stage: 'New inquiry' as const,
      agreedToTerms: true,
    };
    try {
      if (isDemoSandbox) {
        const now = new Date().toISOString();
        setDemoData((prev) => ({
          ...prev,
          leads: [{ ...payload, id: `lead_enr_${Date.now()}`, createdAt: now, updatedAt: now }, ...(prev.leads || [])],
        }));
      } else {
        await submitPublicLead(payload);
      }
      setSubmitted(true);
    } catch {
      setSubmitted(true);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Layout>
      <div className="max-w-3xl mx-auto space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="text-xs font-semibold uppercase tracking-wider text-[#8A1F31] dark:text-[#E0596F]">
              Heinfinity English · {t('nav.enroll')}
            </div>
            <h1 className="text-3xl sm:text-4xl font-bold mt-1">{t('public.enrollTitle')}</h1>
            <p className="text-sm text-[#6E6468] dark:text-neutral-300 mt-1">{t('public.enrollSubtitle')}</p>
          </div>
          <Link to="/" className="hq-btn-ghost text-xs">
            <ArrowLeft className="w-4 h-4" />
            {t('common.back')}
          </Link>
        </div>

        {submitted ? (
          <div className="hq-card p-6 sm:p-8 space-y-4">
            <div className="inline-flex items-center gap-2 text-sm font-semibold text-[#2E8B57]">
              <CheckCircle2 className="w-5 h-5" />
              Enrollment Application Received!
            </div>
            <h2 className="text-2xl font-bold">Thank you, {fullName}!</h2>
            <p className="text-sm text-[#6E6468] dark:text-neutral-300 leading-relaxed">
              Your application for <strong>{selectedCourse?.title || 'Heinfinity English'}</strong> has been recorded
              in Teacher Hein’s admissions pipeline. We will reach out to <strong>{phoneTelegram}</strong> with your
              cohort confirmation, join code, and MMK payment instructions.
            </p>
            <div className="flex flex-wrap gap-3 pt-2">
              <Link to="/placement" className="hq-btn-secondary text-sm">
                Take Placement Test (Optional)
              </Link>
              <Link to="/" className="hq-btn-primary text-sm">
                Return to Heinfinity English
              </Link>
            </div>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="hq-card p-6 sm:p-8 space-y-5">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-bold mb-1">Full Name *</label>
                <input
                  type="text"
                  required
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  placeholder="Your full name"
                  className="hq-input"
                />
              </div>
              <div>
                <label className="block text-xs font-bold mb-1">Email Address (for Google Sign-In) *</label>
                <input
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="you@gmail.com"
                  className="hq-input"
                />
              </div>
              <div>
                <label className="block text-xs font-bold mb-1">Phone / Telegram *</label>
                <input
                  type="text"
                  required
                  value={phoneTelegram}
                  onChange={(e) => setPhoneTelegram(e.target.value)}
                  placeholder="09... or @telegram"
                  className="hq-input"
                />
              </div>
              <div>
                <label className="block text-xs font-bold mb-1">City</label>
                <input
                  type="text"
                  value={city}
                  onChange={(e) => setCity(e.target.value)}
                  placeholder="Yangon, Bangkok, Tokyo, London..."
                  className="hq-input"
                />
              </div>
              <div>
                <label className="block text-xs font-bold mb-1">Age Group</label>
                <select value={ageGroup} onChange={(e) => setAgeGroup(e.target.value)} className="hq-input">
                  <option value="Kids (8-12)">Kids (8–12)</option>
                  <option value="Teen (13-17)">Teen (13–17)</option>
                  <option value="Adult (18+)">Adult (18+)</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-bold mb-1">
                  Preferred Schedule ({getCityLabelForTimeZone(visitorLocation.timeZone)} time)
                </label>
                <input
                  type="text"
                  value={preferredSchedule}
                  onChange={(e) => setPreferredSchedule(e.target.value)}
                  className="hq-input"
                />
              </div>
            </div>

            <CountryTimeZoneSelector
              value={visitorLocation}
              onChange={(next) => {
                setVisitorLocation(next);
                setCity(getCityLabelForTimeZone(next.timeZone));
              }}
              label="Country & time zone (auto-detected)"
            />

            <div>
              <label className="block text-xs font-bold mb-1">
                {courses.length > 0 ? 'Chosen Course *' : 'Preferred Level / Program *'}
              </label>
              <select
                required
                value={chosenCourseId}
                onChange={(e) => setChosenCourseId(e.target.value)}
                className="hq-input"
              >
                {courses.length > 0 ? (
                  courses.map((c) => {
                    const titleText = lang === 'my' && c.titleMy?.trim() ? c.titleMy.trim() : c.title;
                    const { priceLabel, noteLabel } = formatWebsiteCoursePrice(c, lang);
                    return (
                      <option key={c.id} value={c.id}>
                        [{c.levelLabel}] {titleText} — {priceLabel}
                        {noteLabel ? ` (${noteLabel})` : ''}
                      </option>
                    );
                  })
                ) : (
                  <>
                    <option value="GENERAL_ENQUIRY">
                      General English — Help me choose my level
                    </option>
                    <option value="A1">A1 · Starter</option>
                    <option value="A2">A2 · Elementary</option>
                    <option value="B1">B1 · Pre-Intermediate</option>
                    <option value="B2">B2 · Upper-Intermediate</option>
                    <option value="C1">C1 · Advanced</option>
                    <option value="ONE_ON_ONE">1-on-1 Private Coaching</option>
                  </>
                )}
              </select>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-bold mb-1">How did you find Heinfinity?</label>
                <select value={source} onChange={(e) => setSource(e.target.value as LeadSource)} className="hq-input">
                  {(['Facebook', 'TikTok', 'YouTube', 'Telegram', 'Friend referral', 'Website', 'Other'] as LeadSource[]).map((s) => (
                    <option key={s} value={s}>{s}</option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-bold mb-1">Friend Referral Code (optional)</label>
                <input
                  type="text"
                  value={referredByCode}
                  onChange={(e) => setReferredByCode(e.target.value.toUpperCase())}
                  placeholder="e.g. AUNG4821"
                  className="hq-input font-mono uppercase"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-bold mb-1">Learning Goals</label>
              <textarea
                rows={3}
                value={goals}
                onChange={(e) => setGoals(e.target.value)}
                placeholder="Tell Teacher Hein what you want to achieve (e.g. speak confidently at work, pass international interviews, scholarship preparation)..."
                className="hq-input"
              />
            </div>

            <label className="flex items-start gap-3 p-4 rounded-2xl bg-[#FFF2EC] dark:bg-[#1F1A1D] border border-[#EFE5E3] dark:border-[#2E272B] cursor-pointer">
              <input
                type="checkbox"
                required
                checked={agreedToTerms}
                onChange={(e) => setAgreedToTerms(e.target.checked)}
                className="mt-1 w-4 h-4 accent-[#8A1F31]"
              />
              <span className="text-xs leading-relaxed">
                I agree to Heinfinity English’s{' '}
                <button
                  type="button"
                  onClick={() => setLegalModal('terms')}
                  className="font-semibold underline text-[#8A1F31] dark:text-[#E0596F] cursor-pointer"
                >
                  Terms of Service
                </button>{' '}
                and{' '}
                <button
                  type="button"
                  onClick={() => setLegalModal('privacy')}
                  className="font-semibold underline text-[#8A1F31] dark:text-[#E0596F] cursor-pointer"
                >
                  Privacy Policy
                </button>
                .
              </span>
            </label>

            <button
              type="submit"
              disabled={submitting || !agreedToTerms}
              className="hq-btn-primary w-full py-3.5 text-sm disabled:opacity-50"
            >
              <GraduationCap className="w-5 h-5" />
              {submitting ? 'Submitting Application...' : 'Submit Enrollment Application'}
            </button>
          </form>
        )}

        {/* Privacy / Terms Modal */}
        {legalModal && (
          <div className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4">
            <div className="hq-card max-w-xl w-full max-h-[80vh] flex flex-col overflow-hidden">
              <div className="px-5 py-4 border-t border-[#EFE5E3] dark:border-[#2E272B] flex items-center justify-between">
                <h3 className="font-heading text-lg flex items-center gap-2">
                  <FileText className="w-5 h-5 text-[#8A1F31]" />
                  {legalModal === 'privacy' ? 'Privacy Policy' : 'Terms of Service'}
                </h3>
                <button type="button" onClick={() => setLegalModal(null)} className="hq-btn-ghost p-2">
                  <X className="w-4 h-4" />
                </button>
              </div>
              <div className="p-5 overflow-y-auto whitespace-pre-wrap text-sm leading-relaxed">
                {legalModal === 'privacy' ? privacyPolicy : termsOfService}
              </div>
            </div>
          </div>
        )}
      </div>
    </Layout>
  );
};
