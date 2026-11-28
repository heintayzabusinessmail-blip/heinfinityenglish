import React, { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { collection, doc, getDoc, getDocs, query, where } from 'firebase/firestore';
import {
  ArrowLeft,
  Calendar,
  CheckCircle2,
  Clock,
  Sparkles,
  UserCheck,
} from 'lucide-react';
import { db } from '../firebase/config';
import { useAuth } from '../context/AuthContext';
import { buildDemoDataset } from '../data/demoData';
import { bookPublicTrialSlot } from '../services/firestoreService';
import { LandingPageConfig, LeadSource, PublicSiteConfig, TrialSlot } from '../types/hq';
import { TEACHER_HEIN_AVATAR } from '../utils/myanmar';
import { Layout } from '../components/Layout';
import { StatusChip } from '../components/StatusChip';
import {
  CountryTimeZoneSelector,
  CountryTimeZoneValue,
  PublicVisitorTimeZoneBar,
  SessionLocalTimeDisplay,
} from '../components/WorldTimeComponents';
import {
  computeSessionUtcRange,
  DEFAULT_SCHOOL_TIMEZONE,
  detectBrowserTimeZone,
  formatSessionLocalTime,
  getCityLabelForTimeZone,
  normalizeTimeZone,
  suggestCountryFromTimeZone,
} from '../utils/worldTime';

export const BookTrialPage: React.FC = () => {
  const { t } = useTranslation();
  const { isDemoSandbox, demoData, setDemoData } = useAuth();
  const [searchParams] = useSearchParams();
  const presetName = searchParams.get('name') || '';
  const presetLevel = searchParams.get('level') || '';

  const [slots, setSlots] = useState<TrialSlot[]>([]);
  const [loading, setLoading] = useState(true);
  const [selectedSlotId, setSelectedSlotId] = useState<string>('');
  const [teacherProfile, setTeacherProfile] = useState<Partial<LandingPageConfig> | null>(
    demoData.publicSiteConfig?.landingConfig || null
  );

  const [visitorLocation, setVisitorLocation] = useState<CountryTimeZoneValue>(() => {
    const detectedTz = detectBrowserTimeZone();
    const { country, tzOption } = suggestCountryFromTimeZone(detectedTz);
    return {
      country: country.code,
      countryName: country.name,
      timeZone: tzOption.tz,
    };
  });
  const schoolTimeZone = normalizeTimeZone(
    demoData.generalSettings?.timezone || DEFAULT_SCHOOL_TIMEZONE
  );

  const [fullName, setFullName] = useState(presetName);
  const [email, setEmail] = useState('');
  const [phoneTelegram, setPhoneTelegram] = useState('');
  const [city, setCity] = useState(() => getCityLabelForTimeZone(detectBrowserTimeZone()));
  const [goals, setGoals] = useState(presetLevel ? `Placement result: ${presetLevel}` : '');
  const [source, setSource] = useState<LeadSource>('Website');
  const [referredByCode, setReferredByCode] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [confirmedSlot, setConfirmedSlot] = useState<TrialSlot | null>(null);

  useEffect(() => {
    let active = true;
    async function loadSlots() {
      setLoading(true);
      if (isDemoSandbox) {
        const available = (demoData.trialSlots || [])
          .filter((s) => s.status === 'Available')
          .sort((a, b) => `${a.date}_${a.startTimeMmt}`.localeCompare(`${b.date}_${b.startTimeMmt}`));
        if (active) {
          setSlots(available);
          if (available.length > 0 && !selectedSlotId) setSelectedSlotId(available[0].id);
          setLoading(false);
        }
        return;
      }
      try {
        const [snap, pubSnap] = await Promise.all([
          getDocs(query(collection(db, 'trialSlots'), where('status', '==', 'Available'))),
          getDoc(doc(db, 'settings', 'public')).catch(() => null),
        ]);
        if (!active) return;
        if (pubSnap && pubSnap.exists()) {
          const pubCfg = pubSnap.data() as PublicSiteConfig;
          if (pubCfg.landingConfig) setTeacherProfile(pubCfg.landingConfig);
        }
        const loaded = snap.docs
          .map((d) => d.data() as TrialSlot)
          .sort((a, b) => `${a.date}_${a.startTimeMmt}`.localeCompare(`${b.date}_${b.startTimeMmt}`));
        if (loaded.length > 0) {
          setSlots(loaded);
          setSelectedSlotId(loaded[0].id);
        } else {
          const fallback = buildDemoDataset().trialSlots.filter((s) => s.status === 'Available');
          setSlots(fallback);
          if (fallback.length > 0) setSelectedSlotId(fallback[0].id);
        }
      } catch {
        if (!active) return;
        const fallback = buildDemoDataset().trialSlots.filter((s) => s.status === 'Available');
        setSlots(fallback);
        if (fallback.length > 0) setSelectedSlotId(fallback[0].id);
      } finally {
        if (active) setLoading(false);
      }
    }
    loadSlots();
    return () => {
      active = false;
    };
  }, [isDemoSandbox, demoData.trialSlots]);

  const selectedSlot = slots.find((s) => s.id === selectedSlotId) || null;

  const handleBook = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');
    if (!selectedSlot) {
      setErrorMsg('Please select an available Myanmar Time slot first.');
      return;
    }
    if (!fullName.trim() || !phoneTelegram.trim()) {
      setErrorMsg('Full name and Phone/Telegram are required.');
      return;
    }
    const computedRange = selectedSlot.startAtUtc
      ? { startAtUtc: selectedSlot.startAtUtc, endAtUtc: selectedSlot.endAtUtc }
      : computeSessionUtcRange(
          selectedSlot.date,
          selectedSlot.startTimeMmt,
          selectedSlot.endTimeMmt,
          25,
          selectedSlot.createdInTimeZone || schoolTimeZone
        );

    setSubmitting(true);
    try {
      if (isDemoSandbox) {
        const now = new Date().toISOString();
        const leadId = `lead_trial_${Date.now()}`;
        setDemoData((prev) => ({
          ...prev,
          trialSlots: (prev.trialSlots || []).map((s) =>
            s.id === selectedSlot.id
              ? {
                  ...s,
                  status: 'Booked',
                  bookedLeadId: leadId,
                  bookedStudentName: fullName.trim(),
                  bookedTimeZone: visitorLocation.timeZone,
                  startAtUtc: computedRange.startAtUtc,
                  endAtUtc: computedRange.endAtUtc,
                  updatedAt: now,
                }
              : s
          ),
          leads: [
            {
              id: leadId,
              fullName: fullName.trim(),
              email: email.trim(),
              phoneTelegram: phoneTelegram.trim(),
              city: city.trim() || getCityLabelForTimeZone(visitorLocation.timeZone),
              country: visitorLocation.country,
              countryName: visitorLocation.countryName,
              timeZone: visitorLocation.timeZone,
              goals: goals.trim(),
              source,
              referredByCode: referredByCode.trim().toUpperCase() || undefined,
              recommendedLevel: presetLevel || undefined,
              trialSlotId: selectedSlot.id,
              trialDate: selectedSlot.date,
              trialTimeMmt: selectedSlot.startTimeMmt,
              trialStartAtUtc: computedRange.startAtUtc,
              trialTeacherId: selectedSlot.teacherId,
              trialTeacherName: selectedSlot.teacherName,
              stage: 'Trial booked',
              nextFollowUpDate: selectedSlot.date,
              agreedToTerms: true,
              createdAt: now,
              updatedAt: now,
            },
            ...(prev.leads || []),
          ],
        }));
        setConfirmedSlot({
          ...selectedSlot,
          startAtUtc: computedRange.startAtUtc,
          endAtUtc: computedRange.endAtUtc,
        });
      } else {
        await bookPublicTrialSlot(selectedSlot, {
          fullName: fullName.trim(),
          email: email.trim(),
          phoneTelegram: phoneTelegram.trim(),
          city: city.trim() || getCityLabelForTimeZone(visitorLocation.timeZone),
          country: visitorLocation.country,
          countryName: visitorLocation.countryName,
          timeZone: visitorLocation.timeZone,
          trialStartAtUtc: computedRange.startAtUtc,
          goals: goals.trim(),
          source,
          referredByCode: referredByCode.trim().toUpperCase() || undefined,
          recommendedLevel: presetLevel || undefined,
          agreedToTerms: true,
        });
        setConfirmedSlot({
          ...selectedSlot,
          startAtUtc: computedRange.startAtUtc,
          endAtUtc: computedRange.endAtUtc,
        });
      }
    } catch {
      setErrorMsg('That slot may have just been booked or is unavailable offline. Please pick another slot or message Teacher Hein on Telegram (09988265078).');
    } finally {
      setSubmitting(false);
    }
  };

  const selectedSlotFormatted = selectedSlot
    ? formatSessionLocalTime({
        startAtUtc: selectedSlot.startAtUtc,
        endAtUtc: selectedSlot.endAtUtc,
        date: selectedSlot.date,
        startTimeMmt: selectedSlot.startTimeMmt,
        endTimeMmt: selectedSlot.endTimeMmt,
        sourceTimeZone: selectedSlot.createdInTimeZone || schoolTimeZone,
        targetTimeZone: visitorLocation.timeZone,
        schoolTimeZone,
        contextLabel: 'your time',
      })
    : null;

  return (
    <Layout>
      <div className="max-w-4xl mx-auto space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="text-xs font-semibold uppercase tracking-wider text-[#8A1F31] dark:text-[#E0596F]">
              Heinfinity English · {t('nav.freeTrial')}
            </div>
            <h1 className="text-3xl sm:text-4xl font-bold mt-1">{t('public.bookTrialTitle')}</h1>
            <p className="text-sm text-[#6E6468] dark:text-neutral-300 mt-1">{t('public.bookTrialSubtitle')}</p>
          </div>
          <Link to="/" className="hq-btn-ghost text-xs">
            <ArrowLeft className="w-4 h-4" />
            {t('common.back')}
          </Link>
        </div>

        <PublicVisitorTimeZoneBar
          value={visitorLocation}
          onChange={(next) => {
            setVisitorLocation(next);
            setCity(getCityLabelForTimeZone(next.timeZone));
          }}
          schoolTimeZone={schoolTimeZone}
        />

        {/* Meet Teacher Hein (Owner & Lead Trial Instructor) */}
        <div className="hq-card p-5 flex flex-col sm:flex-row items-start gap-4 bg-white dark:bg-[#1F1A1D]">
          <img
            src={teacherProfile?.aboutPhotoUrl || TEACHER_HEIN_AVATAR}
            alt="Teacher Hein"
            referrerPolicy="no-referrer"
            className="w-16 h-16 rounded-2xl object-cover object-top ring-2 ring-[#8A1F31]/20 shrink-0 bg-[#F9ECEE]"
          />
          <div className="flex-1 min-w-0 space-y-1.5">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-base font-bold text-[#1F1A1C] dark:text-[#F4EDEF]">
                {teacherProfile?.aboutTitle || 'Teacher Hein (Founder & Lead Instructor)'}
              </h2>
              <span className="rounded-md bg-[#FFF2EC] dark:bg-[#8A1F31]/20 px-2 py-0.5 text-[11px] font-semibold text-[#8A1F31] dark:text-[#FF9EB0]">
                Available for Trial Lessons
              </span>
            </div>
            <p className="text-xs text-[#6E6468] dark:text-[#C4B9BD] leading-relaxed">
              {teacherProfile?.aboutBio ||
                'Founder & Lead Cambridge Empower 2nd Edition instructor at Heinfinity English. Meet Teacher Hein or our teaching team for a friendly 25-minute speaking assessment.'}
            </p>
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1 pt-1 text-[11px] text-[#5C5256] dark:text-[#D5CBD0]">
              {(teacherProfile?.aboutLanguages || ['English (C2)', 'Burmese (Native)']).length > 0 && (
                <span>
                  <strong>Languages:</strong>{' '}
                  {(teacherProfile?.aboutLanguages || ['English (C2)', 'Burmese (Native)']).join(' · ')}
                </span>
              )}
              {(teacherProfile?.aboutTrialTimes || ['Tue / Thu · 6:00 PM – 9:00 PM MMT', 'Sat / Sun · 10:00 AM – 5:00 PM MMT']).length > 0 && (
                <span>
                  <strong>Trial hours:</strong>{' '}
                  {(teacherProfile?.aboutTrialTimes || ['Tue / Thu · 6:00 PM – 9:00 PM MMT', 'Sat / Sun · 10:00 AM – 5:00 PM MMT']).join(' · ')}
                </span>
              )}
            </div>
          </div>
        </div>

        {confirmedSlot ? (
          <div className="hq-card p-6 sm:p-8 space-y-5">
            <div className="inline-flex items-center gap-2 text-sm font-semibold text-[#2E8B57]">
              <CheckCircle2 className="w-5 h-5" />
              Your Free Trial Slot Is Reserved!
            </div>
            <h2 className="text-2xl font-bold">
              We look forward to meeting you, {fullName}!
            </h2>
            <div className="p-4 rounded-2xl bg-[#FFF2EC] dark:bg-[#1F1A1D] border border-[#EFE5E3] dark:border-[#2E272B] space-y-3 text-sm">
              <div><strong>Teacher:</strong> {confirmedSlot.teacherName}</div>
              <div><strong>Student:</strong> {fullName} ({phoneTelegram}) · {visitorLocation.countryName}</div>
              <SessionLocalTimeDisplay
                startAtUtc={confirmedSlot.startAtUtc}
                endAtUtc={confirmedSlot.endAtUtc}
                date={confirmedSlot.date}
                startTimeMmt={confirmedSlot.startTimeMmt}
                endTimeMmt={confirmedSlot.endTimeMmt}
                sourceTimeZone={confirmedSlot.createdInTimeZone || schoolTimeZone}
                targetTimeZone={visitorLocation.timeZone}
                schoolTimeZone={schoolTimeZone}
                contextLabel="your time"
                showReminders
                showCalendarButtons
                compactCalendar={false}
                eventUid={`trial-${confirmedSlot.id}`}
                eventTitle={`Heinfinity English Free Trial with ${confirmedSlot.teacherName}`}
                eventDescription={`Free 25-minute speaking assessment with ${confirmedSlot.teacherName}.`}
                eventLocation="Online (Zoom / Google Meet link sent via Telegram)"
              />
            </div>
            <p className="text-sm text-[#6E6468] dark:text-neutral-300">
              Teacher Hein’s team has logged your booking in our CRM and will confirm your Zoom/Google Meet link on Telegram before class.
            </p>
            <div className="flex flex-wrap gap-3">
              <Link to="/placement" className="hq-btn-secondary text-sm">
                Take Placement Test Before Trial
              </Link>
              <Link to="/" className="hq-btn-ghost text-sm">
                Return Home
              </Link>
            </div>
          </div>
        ) : (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            {/* Step 1: Available Teacher Slots */}
            <div className="lg:col-span-5 space-y-3">
              <h2 className="text-lg font-semibold flex items-center gap-2">
                <Calendar className="w-5 h-5 text-[#8A1F31]" />
                1. Pick an Open Slot ({getCityLabelForTimeZone(visitorLocation.timeZone)})
              </h2>
              {loading ? (
                <div className="hq-card p-5 text-sm text-[#6E6468]">Loading available trial slots...</div>
              ) : slots.length === 0 ? (
                <div className="hq-card p-5 text-sm space-y-2">
                  <p className="font-bold">All current trial slots are booked!</p>
                  <p className="text-xs text-[#6E6468] dark:text-neutral-400">
                    Message Teacher Hein on Telegram (09988265078) or fill the Enrollment Inquiry form and we will open a custom slot for you.
                  </p>
                  <Link to="/enroll" className="hq-btn-primary text-xs inline-flex mt-2">
                    Submit Inquiry
                  </Link>
                </div>
              ) : (
                <div className="space-y-2.5">
                  {slots.map((slot) => {
                    const active = slot.id === selectedSlotId;
                    const fmt = formatSessionLocalTime({
                      startAtUtc: slot.startAtUtc,
                      endAtUtc: slot.endAtUtc,
                      date: slot.date,
                      startTimeMmt: slot.startTimeMmt,
                      endTimeMmt: slot.endTimeMmt,
                      sourceTimeZone: slot.createdInTimeZone || schoolTimeZone,
                      targetTimeZone: visitorLocation.timeZone,
                      schoolTimeZone,
                      contextLabel: 'your time',
                    });
                    const sameAsSchool =
                      normalizeTimeZone(visitorLocation.timeZone) === normalizeTimeZone(schoolTimeZone);
                    return (
                      <button
                        key={slot.id}
                        type="button"
                        onClick={() => setSelectedSlotId(slot.id)}
                        className={`w-full text-left p-4 rounded-2xl border transition-all cursor-pointer ${
                          active
                            ? 'bg-[#8A1F31] text-white border-[#8A1F31]'
                            : 'bg-white dark:bg-[#1F1A1D] border-[#EFE5E3] dark:border-[#2E272B] hover:border-[#8A1F31]'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-semibold text-sm">{fmt.primaryCompact}</span>
                          <StatusChip label="Available" tone="success" />
                        </div>
                        <div className="flex items-center gap-1.5 text-xs font-medium mt-1">
                          <Clock className="w-3.5 h-3.5 shrink-0" />
                          <span>
                            {fmt.localTimeShort} – {fmt.localEndTimeShort} ({fmt.cityLabel})
                          </span>
                        </div>
                        {!sameAsSchool && (
                          <div className={`text-[11px] mt-0.5 ${active ? 'text-white/80' : 'text-[#6E6468] dark:text-[#A99EA2]'}`}>
                            {fmt.schoolSecondary}
                            {fmt.dateShifted ? ` · Date differs (${fmt.localDateShort} in ${fmt.cityLabel})` : ''}
                          </div>
                        )}
                        <div className="flex items-center gap-1.5 text-xs opacity-80 mt-1.5">
                          <UserCheck className="w-3.5 h-3.5" />
                          {slot.teacherName}
                        </div>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Step 2: Student Contact Form */}
            <form onSubmit={handleBook} className="lg:col-span-7 hq-card p-6 space-y-4">
              <h2 className="text-lg font-semibold flex items-center gap-2">
                <Sparkles className="w-5 h-5 text-[#8A1F31]" />
                2. Your Details
              </h2>

              {errorMsg && (
                <div className="p-3 rounded-xl bg-[#C4342D]/12 border border-[#C4342D]/40 text-xs font-bold text-[#9E1F19] dark:text-[#FF948E]">
                  {errorMsg}
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div>
                  <label className="block text-xs font-bold mb-1">Full Name *</label>
                  <input
                    type="text"
                    required
                    value={fullName}
                    onChange={(e) => setFullName(e.target.value)}
                    placeholder="e.g. Lin Htet Kyaw"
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
                    placeholder="09... or @telegram_handle"
                    className="hq-input"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold mb-1">Email Address</label>
                  <input
                    type="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="you@gmail.com"
                    className="hq-input"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold mb-1">City</label>
                  <input
                    type="text"
                    value={city}
                    onChange={(e) => setCity(e.target.value)}
                    placeholder="Yangon, Bangkok, Tokyo, New York..."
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
                label="Country & time zone (pre-filled from your device)"
              />

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div>
                  <label className="block text-xs font-bold mb-1">How did you hear about us?</label>
                  <select
                    value={source}
                    onChange={(e) => setSource(e.target.value as LeadSource)}
                    className="hq-input"
                  >
                    {(['Facebook', 'TikTok', 'YouTube', 'Telegram', 'Friend referral', 'Website', 'Other'] as LeadSource[]).map((s) => (
                      <option key={s} value={s}>{s}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-bold mb-1">Friend’s Referral Code (optional)</label>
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
                <label className="block text-xs font-bold mb-1">Your English Goal</label>
                <textarea
                  rows={3}
                  value={goals}
                  onChange={(e) => setGoals(e.target.value)}
                  placeholder="e.g. Speak confidently at work, prepare for international university or scholarship interviews, improve teen school English..."
                  className="hq-input"
                />
              </div>

              <button
                type="submit"
                disabled={submitting || !selectedSlot}
                className="hq-btn-primary w-full py-3 text-sm disabled:opacity-50"
              >
                {submitting
                  ? 'Reserving Slot...'
                  : selectedSlotFormatted
                  ? `Confirm Free Trial (${selectedSlotFormatted.primaryCompact} · ${selectedSlotFormatted.cityLabel})`
                  : 'Select a Slot First'}
              </button>
            </form>
          </div>
        )}
      </div>
    </Layout>
  );
};
