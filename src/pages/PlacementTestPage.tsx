import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { doc, getDoc } from 'firebase/firestore';
import {
  ArrowLeft,
  ArrowRight,
  Award,
  Calendar,
  CheckCircle2,
  ClipboardCheck,
  Mic,
  Sparkles,
} from 'lucide-react';
import { db } from '../firebase/config';
import { useAuth } from '../context/AuthContext';
import {
  DEFAULT_PLACEMENT_QUESTIONS,
  evaluatePlacementResult,
  PlacementEvaluation,
} from '../data/placementBank';
import { submitPublicLead } from '../services/firestoreService';
import { LeadSource, PlacementQuestion, PublicSiteConfig } from '../types/hq';
import { Layout } from '../components/Layout';
import { StatusChip } from '../components/StatusChip';
import {
  CountryTimeZoneSelector,
  CountryTimeZoneValue,
} from '../components/WorldTimeComponents';
import {
  detectBrowserTimeZone,
  getCityLabelForTimeZone,
  suggestCountryFromTimeZone,
} from '../utils/worldTime';

export const PlacementTestPage: React.FC = () => {
  const { t } = useTranslation();
  const { isDemoSandbox, setDemoData } = useAuth();
  const [questions, setQuestions] = useState<PlacementQuestion[]>(DEFAULT_PLACEMENT_QUESTIONS);
  const [step, setStep] = useState<'intro' | 'quiz' | 'contact' | 'result'>('intro');
  const [currentIdx, setCurrentIdx] = useState(0);
  const [answers, setAnswers] = useState<Record<string, number>>({});

  // Contact & optional speaking sample
  const [visitorLocation, setVisitorLocation] = useState<CountryTimeZoneValue>(() => {
    const detectedTz = detectBrowserTimeZone();
    const { country, tzOption } = suggestCountryFromTimeZone(detectedTz);
    return {
      country: country.code,
      countryName: country.name,
      timeZone: tzOption.tz,
    };
  });
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [phoneTelegram, setPhoneTelegram] = useState('');
  const [city, setCity] = useState(() => getCityLabelForTimeZone(detectBrowserTimeZone()));
  const [source, setSource] = useState<LeadSource>('Website');
  const [speakingSampleUrl, setSpeakingSampleUrl] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [evaluation, setEvaluation] = useState<PlacementEvaluation | null>(null);
  const [savedNotice, setSavedNotice] = useState('');

  // Load owner-edited placement questions from /settings/public if available
  useEffect(() => {
    let active = true;
    async function loadBank() {
      try {
        const snap = await getDoc(doc(db, 'settings', 'public'));
        if (!active || !snap.exists()) return;
        const data = snap.data() as Partial<PublicSiteConfig>;
        if (data.placementQuestions && data.placementQuestions.length >= 10) {
          setQuestions(
            data.placementQuestions.map((q) => ({
              ...q,
              prompt: (q.prompt || '').replace(/\bIELTS\b/gi, 'English proficiency'),
            }))
          );
        }
      } catch {
        // fallback to default 30-question bank
      }
    }
    loadBank();
    return () => {
      active = false;
    };
  }, []);

  const currentQ = questions[currentIdx];
  const answeredCount = Object.keys(answers).length;
  const progressPct = Math.round(((currentIdx + 1) / questions.length) * 100);

  const handleSelectOption = (qId: string, optionIdx: number) => {
    setAnswers((prev) => ({ ...prev, [qId]: optionIdx }));
  };

  const handleSubmitTest = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!fullName.trim() || !phoneTelegram.trim()) return;
    setSubmitting(true);
    const result = evaluatePlacementResult(answers, questions);
    setEvaluation(result);

    const leadPayload = {
      fullName: fullName.trim(),
      email: email.trim(),
      phoneTelegram: phoneTelegram.trim(),
      city: city.trim() || getCityLabelForTimeZone(visitorLocation.timeZone),
      country: visitorLocation.country,
      countryName: visitorLocation.countryName,
      timeZone: visitorLocation.timeZone,
      source,
      placementScore: result.score,
      placementTotal: result.total,
      placementPct: result.pct,
      recommendedLevel: result.recommendedLevel,
      speakingSampleUrl: speakingSampleUrl.trim() || undefined,
      stage: 'Placement test done' as const,
      notes: `Placement breakdown: Grammar ${result.breakdown.Grammar.correct}/${result.breakdown.Grammar.total}, Vocab ${result.breakdown.Vocabulary.correct}/${result.breakdown.Vocabulary.total}, Reading ${result.breakdown.Reading.correct}/${result.breakdown.Reading.total}.`,
      agreedToTerms: true,
    };

    try {
      if (isDemoSandbox) {
        const now = new Date().toISOString();
        setDemoData((prev) => ({
          ...prev,
          leads: [
            {
              ...leadPayload,
              id: `lead_pl_${Date.now()}`,
              createdAt: now,
              updatedAt: now,
            },
            ...(prev.leads || []),
          ],
        }));
        setSavedNotice('Saved to Demo CRM pipeline under "Placement test done"!');
      } else {
        await submitPublicLead(leadPayload);
        setSavedNotice('Your score has been sent to Teacher Hein’s CRM pipeline!');
      }
    } catch {
      setSavedNotice('Result calculated! Screenshot this card or message Teacher Hein on Telegram.');
    } finally {
      setSubmitting(false);
      setStep('result');
    }
  };

  return (
    <Layout>
      <div className="max-w-3xl mx-auto space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="text-xs font-semibold uppercase tracking-wider text-[#8A1F31] dark:text-[#E0596F]">
              Heinfinity English · A1 – C1
            </div>
            <h1 className="text-3xl sm:text-4xl font-bold mt-1">{t('public.placementTitle')}</h1>
            <p className="text-sm text-[#6E6468] dark:text-neutral-300 mt-1">{t('public.placementSubtitle')}</p>
          </div>
          <Link to="/" className="hq-btn-ghost text-xs">
            <ArrowLeft className="w-4 h-4" />
            {t('common.back')}
          </Link>
        </div>

        {step === 'intro' && (
          <div className="hq-card p-6 sm:p-8 space-y-6">
            <div className="flex flex-wrap gap-2">
              <StatusChip label={`${questions.length} Questions`} tone="crimson" />
              <StatusChip label="Grammar · Vocab · Reading" tone="gold" />
              <StatusChip label="Instant CEFR Result" tone="success" />
            </div>
            <p className="text-base text-[#1F1A1C] dark:text-neutral-200 leading-relaxed">
              {t('public.placementSubtitle')}
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
              <div className="p-4 rounded-2xl bg-[#FFF2EC] dark:bg-[#1F1A1D] border border-[#EFE5E3] dark:border-[#2E272B]">
                <div className="font-semibold text-[#8A1F31] dark:text-[#E0596F]">12 Grammar</div>
                <div className="text-[#6E6468] dark:text-neutral-300 mt-1">Tenses, conditionals, inversion & clauses.</div>
              </div>
              <div className="p-4 rounded-2xl bg-[#FFF2EC] dark:bg-[#1F1A1D] border border-[#EFE5E3] dark:border-[#2E272B]">
                <div className="font-semibold text-[#8A1F31] dark:text-[#E0596F]">10 Vocabulary</div>
                <div className="text-[#6E6468] dark:text-neutral-300 mt-1">Phrasal verbs, collocations & academic lexis.</div>
              </div>
              <div className="p-4 rounded-2xl bg-[#FFF2EC] dark:bg-[#1F1A1D] border border-[#EFE5E3] dark:border-[#2E272B]">
                <div className="font-semibold text-[#8A1F31] dark:text-[#E0596F]">8 Reading</div>
                <div className="text-[#6E6468] dark:text-neutral-300 mt-1">Short real-world passages & nuance checks.</div>
              </div>
            </div>
            <div className="flex flex-wrap gap-3 pt-2">
              <button type="button" onClick={() => setStep('quiz')} className="hq-btn-primary text-base px-6 py-3">
                <ClipboardCheck className="w-5 h-5" />
                {t('public.startPlacement')}
                <ArrowRight className="w-4 h-4" />
              </button>
              <Link to="/trial" className="hq-btn-secondary text-sm py-3">
                <Calendar className="w-4 h-4" />
                Or Book a Free Live Trial
              </Link>
            </div>
          </div>
        )}

        {step === 'quiz' && currentQ && (
          <div className="hq-card p-6 sm:p-8 space-y-5">
            <div className="flex items-center justify-between gap-3 text-xs font-bold">
              <div className="flex items-center gap-2">
                <StatusChip label={`Q ${currentIdx + 1} / ${questions.length}`} tone="crimson" />
                <StatusChip label={currentQ.skill} tone="gold" />
                <StatusChip label={currentQ.cefrLevel} tone="neutral" />
              </div>
              <span className="text-[#6E6468] dark:text-neutral-400 tabular-nums">
                {answeredCount}/{questions.length} answered
              </span>
            </div>

            <div className="w-full h-2.5 rounded-full bg-[#1B1B1F]/10 dark:bg-white/10 overflow-hidden">
              <div
                className="h-full bg-[#8A1F31] dark:bg-[#FFD23F] transition-all"
                style={{ width: `${progressPct}%` }}
              />
            </div>

            {currentQ.passage && (
              <div className="p-4 rounded-2xl bg-[#FFF2EC] dark:bg-[#1F1A1D] border border-[#EFE5E3] dark:border-[#2E272B] text-sm leading-relaxed italic">
                “{currentQ.passage}”
              </div>
            )}

            <h2 className="text-lg sm:text-xl font-semibold leading-snug">{currentQ.prompt}</h2>

            <div className="grid grid-cols-1 gap-2.5">
              {currentQ.options.map((opt, idx) => {
                const selected = answers[currentQ.id] === idx;
                const letter = ['A', 'B', 'C', 'D'][idx];
                return (
                  <button
                    key={idx}
                    type="button"
                    onClick={() => handleSelectOption(currentQ.id, idx)}
                    className={`w-full text-left px-4 py-3.5 rounded-2xl border font-semibold text-sm flex items-center gap-3 transition-all cursor-pointer ${
                      selected
                        ? 'bg-[#8A1F31] text-white border-[#1B1B1F]'
                        : 'bg-white dark:bg-[#1F1A1D] border-[#1B1B1F]/25 dark:border-white/20 hover:border-[#8A1F31]'
                    }`}
                  >
                    <span className="w-7 h-7 rounded-lg bg-[#1B1B1F] text-white text-xs font-bold flex items-center justify-center shrink-0">
                      {letter}
                    </span>
                    <span>{opt}</span>
                  </button>
                );
              })}
            </div>

            <div className="flex items-center justify-between gap-3 pt-4 border-t border-[#EFE5E3] dark:border-[#2E272B]">
              <button
                type="button"
                disabled={currentIdx === 0}
                onClick={() => setCurrentIdx((i) => Math.max(0, i - 1))}
                className="hq-btn-ghost text-xs disabled:opacity-40"
              >
                <ArrowLeft className="w-4 h-4" />
                Previous
              </button>

              {currentIdx < questions.length - 1 ? (
                <button
                  type="button"
                  onClick={() => setCurrentIdx((i) => Math.min(questions.length - 1, i + 1))}
                  className="hq-btn-primary text-xs"
                >
                  Next Question
                  <ArrowRight className="w-4 h-4" />
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => setStep('contact')}
                  className="hq-btn-primary text-sm"
                >
                  Finish & See My CEFR Level
                  <Sparkles className="w-4 h-4" />
                </button>
              )}
            </div>

            {/* Quick Question Navigator */}
            <div className="pt-2 flex flex-wrap gap-1.5">
              {questions.map((q, idx) => {
                const isDone = answers[q.id] !== undefined;
                const isCurrent = idx === currentIdx;
                return (
                  <button
                    key={q.id}
                    type="button"
                    onClick={() => setCurrentIdx(idx)}
                    className={`w-7 h-7 rounded-lg text-[11px] font-bold border cursor-pointer ${
                      isCurrent
                        ? 'bg-[#8A1F31] text-white border-[#1B1B1F]'
                        : isDone
                        ? 'bg-[#2E8B57]/20 text-[#1E633D] dark:text-[#7BE0A8] border-[#2E8B57]'
                        : 'bg-white dark:bg-[#1F1A1D] border-[#1B1B1F]/20'
                    }`}
                  >
                    {idx + 1}
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {step === 'contact' && (
          <form onSubmit={handleSubmitTest} className="hq-card p-6 sm:p-8 space-y-5">
            <div>
              <StatusChip label={`Answered ${answeredCount} / ${questions.length}`} tone="success" />
              <h2 className="text-2xl font-semibold mt-2">Almost done! Unlock your CEFR level</h2>
              <p className="text-sm text-[#6E6468] dark:text-neutral-300 mt-1">
                Enter your contact details so Teacher Hein can share your placement breakdown and suggest the right cohort.
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-bold mb-1.5">Full Name *</label>
                <input
                  type="text"
                  required
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  placeholder="e.g. Aung Ko Min"
                  className="hq-input"
                />
              </div>
              <div>
                <label className="block text-xs font-bold mb-1.5">Phone / Telegram Handle *</label>
                <input
                  type="text"
                  required
                  value={phoneTelegram}
                  onChange={(e) => setPhoneTelegram(e.target.value)}
                  placeholder="e.g. 09988265078 or @username"
                  className="hq-input"
                />
              </div>
              <div>
                <label className="block text-xs font-bold mb-1.5">Email Address</label>
                <input
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="you@gmail.com"
                  className="hq-input"
                />
              </div>
              <div>
                <label className="block text-xs font-bold mb-1.5">City</label>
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
              label="Country & time zone (auto-detected)"
            />

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-bold mb-1.5">How did you find Heinfinity?</label>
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
                <label className="block text-xs font-bold mb-1.5 flex items-center gap-1">
                  <Mic className="w-3.5 h-3.5 text-[#8A1F31]" />
                  Optional Speaking Voice-Note Link (1 min)
                </label>
                <input
                  type="url"
                  value={speakingSampleUrl}
                  onChange={(e) => setSpeakingSampleUrl(e.target.value)}
                  placeholder="https://vocaroo.com/... or Google Drive link"
                  className="hq-input"
                />
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
              <button type="button" onClick={() => setStep('quiz')} className="hq-btn-ghost text-xs">
                <ArrowLeft className="w-4 h-4" />
                Review Answers
              </button>
              <button type="submit" disabled={submitting} className="hq-btn-primary text-sm px-6">
                {submitting ? 'Calculating...' : 'Get My Recommended CEFR Level'}
                <ArrowRight className="w-4 h-4" />
              </button>
            </div>
          </form>
        )}

        {step === 'result' && evaluation && (
          <div className="hq-card p-6 sm:p-8 space-y-6">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-5 border-t border-[#EFE5E3] dark:border-[#2E272B] dark:border-white/15">
              <div>
                <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#2E8B57]">
                  <CheckCircle2 className="w-4 h-4" />
                  Placement Test Complete
                </div>
                <h2 className="text-3xl font-bold mt-1">
                  Recommended Level: <span className="text-[#8A1F31] dark:text-[#E0596F]">{evaluation.recommendedLevel}</span>
                </h2>
                <p className="text-sm text-[#6E6468] dark:text-neutral-300 mt-1">{evaluation.levelSummary}</p>
              </div>
              <div className="p-4 rounded-2xl bg-[#8A1F31] text-white border border-[#EFE5E3] dark:border-[#2E272B] text-center shrink-0 min-w-[130px]">
                <div className="text-3xl font-bold tabular-nums">{evaluation.pct}%</div>
                <div className="text-xs font-semibold tabular-nums">
                  {evaluation.score} / {evaluation.total} correct
                </div>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              {(['Grammar', 'Vocabulary', 'Reading'] as const).map((skill) => {
                const item = evaluation.breakdown[skill];
                const skillPct = item.total > 0 ? Math.round((item.correct / item.total) * 100) : 0;
                return (
                  <div key={skill} className="p-4 rounded-2xl bg-[#FFF2EC] dark:bg-[#1F1A1D] border border-[#EFE5E3] dark:border-[#2E272B]">
                    <div className="text-xs font-bold text-[#6E6468] dark:text-neutral-400">{skill}</div>
                    <div className="text-xl font-bold mt-1 tabular-nums">
                      {item.correct} / {item.total} ({skillPct}%)
                    </div>
                  </div>
                );
              })}
            </div>

            {savedNotice && (
              <div className="p-3.5 rounded-xl bg-[#2E8B57]/12 border border-[#2E8B57]/35 text-xs font-bold text-[#1E633D] dark:text-[#7BE0A8]">
                {savedNotice}
              </div>
            )}

            <div className="flex flex-wrap gap-3 pt-2">
              <Link
                to={`/trial?level=${encodeURIComponent(evaluation.recommendedLevel)}&name=${encodeURIComponent(fullName)}`}
                className="hq-btn-primary text-sm"
              >
                <Calendar className="w-4 h-4" />
                Book Your Free 20-Min Trial
              </Link>
              <Link
                to={`/enroll?level=${encodeURIComponent(evaluation.recommendedLevelId)}&name=${encodeURIComponent(fullName)}`}
                className="hq-btn-secondary text-sm"
              >
                <Award className="w-4 h-4" />
                Enroll in {evaluation.recommendedLevel} Now
              </Link>
            </div>
          </div>
        )}
      </div>
    </Layout>
  );
};
