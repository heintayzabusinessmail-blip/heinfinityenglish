import React, { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import {
  AlertTriangle,
  CheckCircle2,
  Code2,
  Database,
  Download,
  ExternalLink,
  FileSpreadsheet,
  Flag,
  Globe,
  HelpCircle,
  Languages,
  LayoutTemplate,
  MessageSquare,
  Plus,
  RefreshCw,
  RotateCcw,
  Save,
  Search,
  Settings,
  Shield,
  Sparkles,
  Trash2,
  Wrench,
} from 'lucide-react';
import {
  AuditLogEntry,
  GeneralSettings,
  InternationalCurrencyOption,
  InternationalPaymentMethod,
  LandingPageConfig,
  MessageTemplate,
  PublicSiteConfig,
  UserProfile,
} from '../types/hq';
import { DEFAULT_LANDING_CONFIG } from '../data/placementBank';
import {
  DataHealthFinding,
  deleteMessageTemplate,
  DuplicatePracticeScanReport,
  mergeDuplicatePracticeSets,
  removeDataHealthFindings,
  repairAllEnrollmentsAndRosters,
  saveGeneralSettings,
  saveMessageTemplate,
  savePublicSiteConfig,
  saveTranslationsSettings,
  scanDataHealth,
  scanDuplicatePracticeSets,
} from '../services/firestoreService';
import {
  DEFAULT_SCHOOL_TIMEZONE,
  getCityLabelForTimeZone,
  getTimeZoneOffsetSummary,
  normalizeTimeZone,
  WORLD_COUNTRIES,
} from '../utils/worldTime';
import { useAuth } from '../context/AuthContext';
import {
  applyMyanmarOverrides,
  BASE_EN_FLAT,
  BASE_MY_FLAT,
  setMyanmarDigitsEnabled,
} from '../i18n';

interface SettingsExportsWorkspaceProps {
  generalSettings: GeneralSettings;
  publicSiteConfig: PublicSiteConfig;
  templates: MessageTemplate[];
  fullExportData: Record<string, unknown>;
  csvTables: Record<string, Record<string, unknown>[]>;
  actor: { uid: string; email: string; role: string };
  isDemoSandbox: boolean;
  onDemoSaveGeneral: (s: GeneralSettings) => void;
  onGeneralSaved?: (s: GeneralSettings) => void;
  onDemoSavePublic: (c: PublicSiteConfig) => void;
  onDemoSaveTemplate: (t: MessageTemplate) => void;
  onDemoDeleteTemplate: (id: string) => void;
  onToast: (msg: string) => void;
  auditLog?: AuditLogEntry[];
  students?: UserProfile[];
}

function downloadBlob(content: string, filename: string, mime: string) {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

function toCsv(rows: Record<string, unknown>[]): string {
  if (!rows.length) return 'No data\n';
  const keys = Array.from(new Set(rows.flatMap((r) => Object.keys(r))));
  const esc = (v: unknown) => {
    const s = v === null || v === undefined ? '' : typeof v === 'object' ? JSON.stringify(v) : String(v);
    return `"${s.replace(/"/g, '""')}"`;
  };
  return [keys.join(','), ...rows.map((r) => keys.map((k) => esc(r[k])).join(','))].join('\n');
}

export const SettingsExportsWorkspace: React.FC<SettingsExportsWorkspaceProps> = ({
  generalSettings,
  publicSiteConfig,
  templates,
  fullExportData,
  csvTables,
  actor,
  isDemoSandbox,
  onDemoSaveGeneral,
  onGeneralSaved,
  onDemoSavePublic,
  onDemoSaveTemplate,
  onDemoDeleteTemplate,
  onToast,
  auditLog = [],
  students = [],
}) => {
  const navigate = useNavigate();
  const { t } = useTranslation();
  const {
    profile,
    myanmarDigits,
    translationOverrides,
    developerDemoEnabled,
    enterDemoSandbox,
    exitDemoSandbox,
  } = useAuth();
  const isRealOwner = profile?.role === 'owner';

  const [section, setSection] = useState<
    | 'profile'
    | 'languages'
    | 'developer'
    | 'intl_payments'
    | 'holidays'
    | 'public'
    | 'templates'
    | 'legal'
    | 'ai_usage'
    | 'exports'
  >('profile');

  // Languages & Translations editor drafts
  const [myDigitsDraft, setMyDigitsDraft] = useState<boolean>(myanmarDigits);
  const [overridesDraft, setOverridesDraft] = useState<Record<string, string>>(translationOverrides);
  const [translationSearch, setTranslationSearch] = useState('');
  const [translationFilter, setTranslationFilter] = useState<'all' | 'missing' | 'custom'>('all');

  useEffect(() => {
    setMyDigitsDraft(myanmarDigits);
  }, [myanmarDigits]);

  useEffect(() => {
    setOverridesDraft(translationOverrides);
  }, [translationOverrides]);

  // Developer › Demo workspace switch (Owner only, default OFF)
  const [devDemoDraft, setDevDemoDraft] = useState<boolean>(
    Boolean(generalSettings.developerDemoEnabled ?? developerDemoEnabled)
  );
  useEffect(() => {
    setDevDemoDraft(Boolean(generalSettings.developerDemoEnabled ?? developerDemoEnabled));
  }, [generalSettings.developerDemoEnabled, developerDemoEnabled]);

  const allTranslationKeys = useMemo(() => Object.keys(BASE_EN_FLAT).sort(), []);

  const translationStats = useMemo(() => {
    let missingCount = 0;
    let customCount = 0;
    for (const k of allTranslationKeys) {
      const customVal = overridesDraft[k];
      const effectiveMy = (customVal !== undefined ? customVal : BASE_MY_FLAT[k] || '').trim();
      if (!effectiveMy) missingCount += 1;
      if (customVal !== undefined && customVal.trim() !== (BASE_MY_FLAT[k] || '').trim()) {
        customCount += 1;
      }
    }
    return { total: allTranslationKeys.length, missingCount, customCount };
  }, [allTranslationKeys, overridesDraft]);

  const filteredTranslationKeys = useMemo(() => {
    const q = translationSearch.trim().toLowerCase();
    return allTranslationKeys.filter((k) => {
      const enVal = BASE_EN_FLAT[k] || '';
      const baseMy = BASE_MY_FLAT[k] || '';
      const currentMy = overridesDraft[k] !== undefined ? overridesDraft[k] : baseMy;
      const isMissing = !currentMy.trim();
      const isCustom = overridesDraft[k] !== undefined && overridesDraft[k].trim() !== baseMy.trim();

      if (translationFilter === 'missing' && !isMissing) return false;
      if (translationFilter === 'custom' && !isCustom) return false;
      if (!q) return true;
      return (
        k.toLowerCase().includes(q) ||
        enVal.toLowerCase().includes(q) ||
        currentMy.toLowerCase().includes(q)
      );
    });
  }, [allTranslationKeys, overridesDraft, translationFilter, translationSearch]);

  const aiUsageEntries = auditLog.filter(
    (entry) =>
      entry.entityType === 'ai_assistant' ||
      String(entry.action || '').startsWith('AI_')
  );

  // Local editable drafts
  const [schoolName, setSchoolName] = useState(generalSettings.schoolName);
  const [tagline, setTagline] = useState(generalSettings.tagline);
  const [schoolTimezone, setSchoolTimezone] = useState(
    normalizeTimeZone(generalSettings.timezone || DEFAULT_SCHOOL_TIMEZONE)
  );
  const [domainsText, setDomainsText] = useState((generalSettings.allowedPracticeDomains || []).join('\n'));

  // Exam Portal for students rollout setting (default OFF)
  const [examPortalMode, setExamPortalMode] = useState<'off' | 'test_students' | 'on'>(
    generalSettings.examPortalMode || 'off'
  );
  const [examTestStudentIds, setExamTestStudentIds] = useState<string[]>(
    Array.isArray(generalSettings.examPortalTestStudentIds)
      ? generalSettings.examPortalTestStudentIds
      : []
  );
  const [examStudentSearch, setExamStudentSearch] = useState('');
  const [settingsSaveError, setSettingsSaveError] = useState<string | null>(null);

  useEffect(() => {
    setExamPortalMode(generalSettings.examPortalMode || 'off');
    setExamTestStudentIds(
      Array.isArray(generalSettings.examPortalTestStudentIds)
        ? generalSettings.examPortalTestStudentIds
        : []
    );
  }, [generalSettings.examPortalMode, generalSettings.examPortalTestStudentIds]);

  // Optional International Payments (OFF by default)
  const [intlEnabled, setIntlEnabled] = useState<boolean>(
    Boolean(generalSettings.internationalPaymentsEnabled)
  );
  const [intlCurrencies, setIntlCurrencies] = useState<InternationalCurrencyOption[]>(
    generalSettings.internationalCurrencies || [
      { code: 'USD', symbol: '$', label: 'US Dollar (USD)', rateFromMmk: 3600, enabled: true },
      { code: 'THB', symbol: '฿', label: 'Thai Baht (THB)', rateFromMmk: 105, enabled: true },
      { code: 'SGD', symbol: 'S$', label: 'Singapore Dollar (SGD)', rateFromMmk: 2700, enabled: true },
      { code: 'JPY', symbol: '¥', label: 'Japanese Yen (JPY)', rateFromMmk: 24, enabled: true },
    ]
  );
  const [intlMethods, setIntlMethods] = useState<InternationalPaymentMethod[]>(
    generalSettings.internationalPaymentMethods || [
      {
        id: 'intl_wise',
        name: 'Wise International Transfer',
        type: 'Wise',
        currency: 'USD',
        accountName: 'Heinfinity English International',
        accountDetails: 'wise.com/pay/heinfinity-english',
        instructions: 'Include your invoice number in the Wise reference.',
        countries: ['ALL_INTL'],
        enabled: true,
      },
      {
        id: 'intl_paypal',
        name: 'PayPal',
        type: 'PayPal',
        currency: 'USD',
        accountName: 'payments@heinfinityenglish.com',
        accountDetails: 'paypal.me/heinfinityenglish',
        instructions: 'For students paying outside Myanmar.',
        countries: ['ALL_INTL'],
        enabled: true,
      },
    ]
  );
  const [newCurrCode, setNewCurrCode] = useState('');
  const [newCurrSymbol, setNewCurrSymbol] = useState('');
  const [newCurrRate, setNewCurrRate] = useState(3600);
  const [newMethodName, setNewMethodName] = useState('');
  const [newMethodType, setNewMethodType] = useState<InternationalPaymentMethod['type']>('Bank Transfer');
  const [newMethodCurrency, setNewMethodCurrency] = useState('USD');
  const [newMethodAccount, setNewMethodAccount] = useState('');
  const [newMethodDetails, setNewMethodDetails] = useState('');
  const [newMethodCountries, setNewMethodCountries] = useState('ALL_INTL');

  const [pubDraft, setPubDraft] = useState<PublicSiteConfig>(publicSiteConfig);
  const [landingDraft, setLandingDraft] = useState<LandingPageConfig>(() => ({
    ...DEFAULT_LANDING_CONFIG,
    ...(publicSiteConfig.landingConfig || {}),
    trustMetrics:
      publicSiteConfig.landingConfig?.trustMetrics && publicSiteConfig.landingConfig.trustMetrics.length > 0
        ? publicSiteConfig.landingConfig.trustMetrics
        : DEFAULT_LANDING_CONFIG.trustMetrics,
    aboutCredentials:
      publicSiteConfig.landingConfig?.aboutCredentials && publicSiteConfig.landingConfig.aboutCredentials.length > 0
        ? publicSiteConfig.landingConfig.aboutCredentials
        : DEFAULT_LANDING_CONFIG.aboutCredentials,
    pricingTiers:
      publicSiteConfig.landingConfig?.pricingTiers && publicSiteConfig.landingConfig.pricingTiers.length > 0
        ? publicSiteConfig.landingConfig.pricingTiers
        : DEFAULT_LANDING_CONFIG.pricingTiers,
  }));

  useEffect(() => {
    setPubDraft(publicSiteConfig);
    setLandingDraft({
      ...DEFAULT_LANDING_CONFIG,
      ...(publicSiteConfig.landingConfig || {}),
      trustMetrics:
        publicSiteConfig.landingConfig?.trustMetrics && publicSiteConfig.landingConfig.trustMetrics.length > 0
          ? publicSiteConfig.landingConfig.trustMetrics
          : DEFAULT_LANDING_CONFIG.trustMetrics,
      aboutCredentials:
        publicSiteConfig.landingConfig?.aboutCredentials && publicSiteConfig.landingConfig.aboutCredentials.length > 0
          ? publicSiteConfig.landingConfig.aboutCredentials
          : DEFAULT_LANDING_CONFIG.aboutCredentials,
      pricingTiers:
        publicSiteConfig.landingConfig?.pricingTiers && publicSiteConfig.landingConfig.pricingTiers.length > 0
          ? publicSiteConfig.landingConfig.pricingTiers
          : DEFAULT_LANDING_CONFIG.pricingTiers,
    });
  }, [publicSiteConfig]);

  const [newHolDate, setNewHolDate] = useState('');
  const [newHolName, setNewHolName] = useState('');

  // New Testimonial
  const [newTestName, setNewTestName] = useState('');
  const [newTestCity, setNewTestCity] = useState('Yangon');
  const [newTestLevel, setNewTestLevel] = useState('Empower B2');
  const [newTestQuote, setNewTestQuote] = useState('');

  // New FAQ
  const [newFaqQ, setNewFaqQ] = useState('');
  const [newFaqA, setNewFaqA] = useState('');

  // New Template
  const [tplCat, setTplCat] = useState<MessageTemplate['category']>('Welcome');
  const [tplTitle, setTplTitle] = useState('');
  const [tplBody, setTplBody] = useState('');

  const [busy, setBusy] = useState(false);

  const allSchoolTimeZones = React.useMemo(() => {
    const seen = new Set<string>();
    const list: Array<{ tz: string; label: string }> = [];
    for (const c of WORLD_COUNTRIES) {
      for (const tz of c.timeZones) {
        if (seen.has(tz.tz)) continue;
        seen.add(tz.tz);
        list.push({
          tz: tz.tz,
          label: `${c.flag} ${c.name} — ${tz.city} (${tz.tz} · ${getTimeZoneOffsetSummary(tz.tz)})`,
        });
      }
    }
    return list;
  }, []);

  const persistGeneralSettings = async (next: GeneralSettings, toastMsg: string) => {
    setBusy(true);
    setSettingsSaveError(null);
    try {
      if (isDemoSandbox) {
        onDemoSaveGeneral(next);
      } else {
        const saved = await saveGeneralSettings(next, actor);
        onGeneralSaved?.(saved);
      }
      onToast(toastMsg);
    } catch (err) {
      const msg =
        err instanceof Error && err.message
          ? err.message
          : 'Could not save settings. Please try again.';
      setSettingsSaveError(msg);
      onToast(msg);
    } finally {
      setBusy(false);
    }
  };

  const handleSaveGeneral = async (e: React.FormEvent) => {
    e.preventDefault();
    const updated: GeneralSettings = {
      ...generalSettings,
      schoolName: schoolName.trim() || 'Heinfinity English',
      tagline: tagline.trim() || 'Say it out loud.',
      timezone: normalizeTimeZone(schoolTimezone),
      allowedPracticeDomains: domainsText
        .split('\n')
        .map((d) => d.trim())
        .filter(Boolean)
        .slice(0, 30),
      internationalPaymentsEnabled: intlEnabled,
      internationalCurrencies: intlCurrencies,
      internationalPaymentMethods: intlMethods,
      examPortalMode,
      examPortalTestStudentIds: examTestStudentIds.slice(0, 100),
      updatedAt: new Date().toISOString(),
    };
    await persistGeneralSettings(
      updated,
      `School profile saved! Default school time zone: ${getCityLabelForTimeZone(updated.timezone)} (${updated.timezone}).`
    );
  };

  const handleSaveExamPortalRollout = async () => {
    const updated: GeneralSettings = {
      ...generalSettings,
      schoolName: schoolName.trim() || generalSettings.schoolName || 'Heinfinity English',
      tagline: tagline.trim() || generalSettings.tagline || 'Say it out loud.',
      timezone: normalizeTimeZone(schoolTimezone),
      examPortalMode,
      examPortalTestStudentIds: examTestStudentIds.slice(0, 100),
      updatedAt: new Date().toISOString(),
    };
    const label =
      examPortalMode === 'on'
        ? 'On for all students'
        : examPortalMode === 'test_students'
          ? `Test students only (${examTestStudentIds.length} selected)`
          : 'Off (hidden from all students)';
    await persistGeneralSettings(updated, `Exam Portal for students updated: ${label}.`);
  };

  const handleSaveInternationalPayments = async () => {
    const updated: GeneralSettings = {
      ...generalSettings,
      schoolName: schoolName.trim() || generalSettings.schoolName,
      tagline: tagline.trim() || generalSettings.tagline,
      timezone: normalizeTimeZone(schoolTimezone),
      internationalPaymentsEnabled: intlEnabled,
      internationalCurrencies: intlCurrencies,
      internationalPaymentMethods: intlMethods,
      updatedAt: new Date().toISOString(),
    };
    await persistGeneralSettings(
      updated,
      intlEnabled
        ? 'International payments enabled and saved!'
        : 'International payments turned off — Myanmar MMK setup remains default.'
    );
  };

  const persistPublicConfig = async (nextCfg: PublicSiteConfig, msg: string) => {
    setBusy(true);
    setPubDraft(nextCfg);
    try {
      if (isDemoSandbox) {
        onDemoSavePublic({ ...nextCfg, updatedAt: new Date().toISOString() });
      } else {
        await savePublicSiteConfig(nextCfg, actor);
      }
      onToast(msg);
    } finally {
      setBusy(false);
    }
  };

  const handleAddHoliday = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newHolDate || !newHolName.trim()) return;
    const next: PublicSiteConfig = {
      ...pubDraft,
      holidays: [...pubDraft.holidays, { id: `hol_${Date.now()}`, date: newHolDate, name: newHolName.trim() }].sort((a, b) =>
        a.date.localeCompare(b.date)
      ),
    };
    setNewHolDate('');
    setNewHolName('');
    await persistPublicConfig(next, 'Myanmar public holiday added!');
  };

  const handleAddTestimonial = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newTestName.trim() || !newTestQuote.trim()) return;
    const next: PublicSiteConfig = {
      ...pubDraft,
      testimonials: [
        ...pubDraft.testimonials,
        {
          id: `test_${Date.now()}`,
          studentName: newTestName.trim(),
          city: newTestCity.trim() || 'Yangon',
          levelLabel: newTestLevel.trim() || 'Heinfinity Learner',
          quote: newTestQuote.trim(),
        },
      ],
    };
    setNewTestName('');
    setNewTestQuote('');
    await persistPublicConfig(next, 'Testimonial added to Landing Page!');
  };

  const handleAddFaq = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newFaqQ.trim() || !newFaqA.trim()) return;
    const next: PublicSiteConfig = {
      ...pubDraft,
      faqs: [...pubDraft.faqs, { id: `faq_${Date.now()}`, question: newFaqQ.trim(), answer: newFaqA.trim() }],
    };
    setNewFaqQ('');
    setNewFaqA('');
    await persistPublicConfig(next, 'FAQ added to Landing Page!');
  };

  const handleSaveTemplate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!tplTitle.trim() || !tplBody.trim()) return;
    setBusy(true);
    const now = new Date().toISOString();
    const tpl: MessageTemplate = {
      id: `tpl_${Date.now()}`,
      category: tplCat,
      title: tplTitle.trim(),
      body: tplBody.trim(),
      updatedAt: now,
    };
    try {
      if (isDemoSandbox) {
        onDemoSaveTemplate(tpl);
      } else {
        await saveMessageTemplate(tpl, actor);
      }
      setTplTitle('');
      setTplBody('');
      onToast('Message template saved!');
    } finally {
      setBusy(false);
    }
  };

  const handleExportFullJson = () => {
    const stamp = new Date().toISOString().slice(0, 10);
    downloadBlob(
      JSON.stringify({ exportedAt: new Date().toISOString(), school: schoolName, ...fullExportData }, null, 2),
      `heinfinity-english-full-backup-${stamp}.json`,
      'application/json'
    );
    onToast('Downloaded full Heinfinity English JSON backup!');
  };

  const handleExportCsv = (tableName: string) => {
    const rows = csvTables[tableName] || [];
    const stamp = new Date().toISOString().slice(0, 10);
    downloadBlob(toCsv(rows), `heinfinity-${tableName}-${stamp}.csv`, 'text/csv;charset=utf-8;');
    onToast(`Exported ${tableName} CSV (${rows.length} rows).`);
  };

  const handleSaveTranslations = async () => {
    setBusy(true);
    try {
      const cleanOverrides: Record<string, string> = {};
      for (const [k, v] of Object.entries(overridesDraft)) {
        const trimmed = (v || '').trim();
        const baseVal = (BASE_MY_FLAT[k] || '').trim();
        if (trimmed && trimmed !== baseVal) {
          cleanOverrides[k] = trimmed;
        }
      }
      if (isDemoSandbox) {
        // Demo mode NEVER writes to Firestore
        applyMyanmarOverrides(cleanOverrides);
        setMyanmarDigitsEnabled(myDigitsDraft);
        onToast('Translations updated locally in demo mode (not saved to Firestore).');
      } else {
        await saveTranslationsSettings(
          { overrides: cleanOverrides, myanmarDigits: myDigitsDraft },
          actor
        );
        applyMyanmarOverrides(cleanOverrides);
        setMyanmarDigitsEnabled(myDigitsDraft);
        onToast(t('admin.translationsSaved'));
      }
    } finally {
      setBusy(false);
    }
  };

  const handleToggleDeveloperDemo = async (nextEnabled: boolean) => {
    setDevDemoDraft(nextEnabled);
    if (isDemoSandbox) {
      onToast('Exit demo mode first to change Developer settings.');
      return;
    }
    const nextGeneral: GeneralSettings = {
      ...generalSettings,
      developerDemoEnabled: nextEnabled,
      updatedAt: new Date().toISOString(),
    };
    await persistGeneralSettings(
      nextGeneral,
      nextEnabled
        ? 'Developer Demo workspace turned ON (visible to Owner only).'
        : 'Developer Demo workspace turned OFF.'
    );
  };

  // Developer › Data health check & Repair enrolments state
  const [healthScanning, setHealthScanning] = useState(false);
  const [healthFindings, setHealthFindings] = useState<DataHealthFinding[] | null>(null);
  const [cleanedFindingsHistory, setCleanedFindingsHistory] = useState<DataHealthFinding[]>(() => {
    try {
      const raw = localStorage.getItem('heinfinity_data_health_history_v1');
      return raw ? JSON.parse(raw) : [];
    } catch {
      return [];
    }
  });
  const [repairingRosters, setRepairingRosters] = useState(false);
  const [repairReport, setRepairReport] = useState<{
    repairedCount: number;
    details: string[];
  } | null>(null);
  const [scanningDupPractice, setScanningDupPractice] = useState(false);
  const [mergingDupPractice, setMergingDupPractice] = useState(false);
  const [dupPracticeReport, setDupPracticeReport] =
    useState<DuplicatePracticeScanReport | null>(null);
  const [dupPracticeMergeSummary, setDupPracticeMergeSummary] = useState<string | null>(null);

  const handleScanDuplicatePracticeSets = async () => {
    if (isDemoSandbox) {
      onToast('Exit demo mode first to scan real Firestore practice sets.');
      return;
    }
    setScanningDupPractice(true);
    setDupPracticeMergeSummary(null);
    try {
      const report = await scanDuplicatePracticeSets();
      setDupPracticeReport(report);
      const totalIssues =
        report.totalDuplicateQuizzes +
        report.duplicateClassLessonBlocks.length +
        report.duplicateLessonItems.length;
      onToast(
        totalIssues === 0
          ? 'No duplicate practice sets found — every lesson has one canonical practice set!'
          : `Preview ready: ${report.totalDuplicateQuizzes} duplicate quiz(zes), ${report.duplicateClassLessonBlocks.length} lesson block(s), ${report.duplicateLessonItems.length} item(s).`
      );
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Duplicate practice scan failed.');
    } finally {
      setScanningDupPractice(false);
    }
  };

  const handleApplyDuplicatePracticeMerge = async () => {
    if (!dupPracticeReport || isDemoSandbox) return;
    setMergingDupPractice(true);
    try {
      const res = await mergeDuplicatePracticeSets(dupPracticeReport, actor);
      const summary = `Merged ${res.mergedQuizzesCount} duplicate quiz(zes), safely moved ${res.migratedAttemptsCount} student attempt(s) & ${res.migratedSubmissionsCount} submission(s), cleaned ${res.cleanedClassLessonsCount} class lesson(s) & ${res.updatedLessonItemsCount} lesson item(s).`;
      setDupPracticeMergeSummary(summary);
      setDupPracticeReport(null);
      onToast(summary);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Merge failed.');
    } finally {
      setMergingDupPractice(false);
    }
  };

  const handleRunDataHealthCheck = async () => {
    if (isDemoSandbox) {
      onToast('Exit demo mode first to scan real Firestore data.');
      return;
    }
    setHealthScanning(true);
    try {
      const findings = await scanDataHealth();
      setHealthFindings(findings);
      onToast(
        findings.length === 0
          ? 'Data health check passed: 0 impossible or demo records found!'
          : `Data health check found ${findings.length} record(s) to review.`
      );
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Data health scan failed.');
    } finally {
      setHealthScanning(false);
    }
  };

  const handleRemoveHealthFindings = async (items: DataHealthFinding[]) => {
    if (!items.length || isDemoSandbox) return;
    setHealthScanning(true);
    try {
      const count = await removeDataHealthFindings(items, actor);
      const nextHistory = [...items, ...cleanedFindingsHistory].slice(0, 50);
      setCleanedFindingsHistory(nextHistory);
      try {
        localStorage.setItem('heinfinity_data_health_history_v1', JSON.stringify(nextHistory));
      } catch {
        // Ignore storage error
      }
      const remaining = (healthFindings || []).filter(
        (f) => !items.some((rem) => rem.id === f.id)
      );
      setHealthFindings(remaining);
      onToast(`Moved ${count} record(s) to Trash (restorable for 30 days).`);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Failed to move records to Trash.');
    } finally {
      setHealthScanning(false);
    }
  };

  const handleRunRepairEnrolments = async () => {
    if (isDemoSandbox) {
      onToast('Exit demo mode first to repair real enrolments.');
      return;
    }
    setRepairingRosters(true);
    try {
      const res = await repairAllEnrollmentsAndRosters(actor);
      const details: string[] = [
        ...res.repairedStudents.map(
          (s) =>
            `${s.studentName} (${s.studentEmail}) → ${s.className}: ${s.details} (${s.sessionsUpdated} sessions synced)`
        ),
        ...(res.sessionsUpgradedToTimestamp > 0
          ? [`Upgraded ${res.sessionsUpgradedToTimestamp} session(s) to Firestore Timestamp startAtUtc.`]
          : []),
        ...(res.joinCodesSynced > 0
          ? [`Synced ${res.joinCodesSynced} joinCode lookup doc(s).`]
          : []),
        ...(res.placeholderEnrollmentsRemoved > 0
          ? [`Removed ${res.placeholderEnrollmentsRemoved} duplicate placeholder enrolment(s).`]
          : []),
      ];
      const repairedCount =
        res.repairedStudents.length +
        res.sessionsUpgradedToTimestamp +
        res.joinCodesSynced +
        res.placeholderEnrollmentsRemoved;
      setRepairReport({ repairedCount, details });
      onToast(
        repairedCount > 0
          ? `Repaired ${repairedCount} enrolment/roster item(s).`
          : 'All enrolments, class rosters, and future session studentIds are already in sync!'
      );
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Repair enrolments failed.');
    } finally {
      setRepairingRosters(false);
    }
  };

  useEffect(() => {
    if (section === 'developer' && isRealOwner && !isDemoSandbox && healthFindings === null) {
      void handleRunDataHealthCheck();
      try {
        const raw = localStorage.getItem('heinfinity_data_health_history_v1');
        if (raw) setCleanedFindingsHistory(JSON.parse(raw));
      } catch {
        // Ignore
      }
    }
  }, [section, isRealOwner, isDemoSandbox]);

  return (
    <div className="space-y-5">
      {/* Sub-navigation */}
      <div className="flex flex-wrap gap-2">
        {(
          [
            { id: 'profile', label: 'School Profile', icon: Settings },
            { id: 'languages', label: t('admin.languagesTitle'), icon: Languages },
            ...(isRealOwner
              ? [{ id: 'developer' as const, label: `${t('admin.developerTab')} (${devDemoDraft ? 'ON' : 'OFF'})`, icon: Code2 }]
              : []),
            { id: 'intl_payments', label: `International Payments (${intlEnabled ? 'ON' : 'OFF'})`, icon: Globe },
            { id: 'holidays', label: 'Myanmar Holidays', icon: Flag },
            { id: 'public', label: 'Website & Landing Page', icon: LayoutTemplate },
            { id: 'templates', label: 'Message Templates', icon: MessageSquare },
            { id: 'legal', label: 'Privacy & Terms', icon: Shield },
            { id: 'ai_usage', label: `AI Usage Log (${aiUsageEntries.length})`, icon: Sparkles },
            { id: 'exports', label: 'JSON & CSV Exports', icon: Database },
          ] as const
        ).map((tab) => {
          const Icon = tab.icon;
          const active = section === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setSection(tab.id)}
              className={`px-3.5 py-2 rounded-xl text-xs font-semibold border inline-flex items-center gap-1.5 cursor-pointer ${
                active ? 'bg-[#8A1F31] text-white border-[#1B1B1F]' : 'bg-white dark:bg-[#1F1A1D] border-[#1B1B1F]/25'
              }`}
            >
              <Icon className="w-3.5 h-3.5 shrink-0" />
              {tab.label}
            </button>
          );
        })}
      </div>

      {/* 1. SCHOOL PROFILE */}
      {section === 'profile' && (
        <form onSubmit={handleSaveGeneral} className="hq-card p-6 space-y-4 text-xs">
          <h3 className="font-heading text-lg">School Profile, School Time Zone & Practice Domains</h3>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="font-bold block mb-1">School Name</label>
              <input type="text" value={schoolName} onChange={(e) => setSchoolName(e.target.value)} className="hq-input text-xs" />
            </div>
            <div>
              <label className="font-bold block mb-1">Slogan / Tagline</label>
              <input type="text" value={tagline} onChange={(e) => setTagline(e.target.value)} className="hq-input text-xs" />
            </div>
            <div>
              <label className="font-bold block mb-1">School Time Zone (Default: Asia/Yangon)</label>
              <select
                value={schoolTimezone}
                onChange={(e) => setSchoolTimezone(e.target.value)}
                className="hq-input text-xs"
              >
                {allSchoolTimeZones.map((opt) => (
                  <option key={opt.tz} value={opt.tz}>
                    {opt.label}
                  </option>
                ))}
              </select>
              <p className="text-[11px] text-[#6E6468] mt-1">
                All classes, sessions, and deadlines are saved in UTC and shown in each student’s own local time automatically.
              </p>
            </div>
            <div>
              <label className="font-bold block mb-1">Base Currency (Default)</label>
              <input type="text" disabled value="MMK (Ks) · Optional extra currencies in International Payments" className="hq-input text-xs opacity-75" />
            </div>
          </div>
          <div>
            <label className="font-bold block mb-1">Allowed Practice Website Origins (one URL origin per line)</label>
            <textarea
              rows={4}
              value={domainsText}
              onChange={(e) => setDomainsText(e.target.value)}
              className="hq-input font-mono text-xs"
            />
          </div>
          <button type="submit" disabled={busy} className="hq-btn-primary text-xs">
            <Save className="w-4 h-4" />
            Save School Settings
          </button>

          {/* Exam Portal for students rollout switch (Owner only, default Off) */}
          <div className="mt-6 pt-6 border-t border-[#EFE5E3] dark:border-[#2E272B] space-y-4">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <h4 className="font-heading text-base text-[#1F1A1C] dark:text-[#F4EDEF]">
                  Exam Portal for students
                </h4>
                <p className="text-[11px] text-[#6E6468] dark:text-[#A99EA2] mt-0.5">
                  Keep Exams hidden until you have tested the SAMPLE exam. When Off, students do not see the Exams menu and no exam queries are sent.
                </p>
              </div>
              <button
                type="button"
                disabled={busy}
                onClick={() => void handleSaveExamPortalRollout()}
                className="hq-btn-primary text-xs shrink-0"
              >
                <Save className="w-4 h-4" />
                {busy ? 'Saving...' : 'Save Exam Portal setting'}
              </button>
            </div>

            {settingsSaveError && (
              <div className="p-3 rounded-xl border border-rose-300 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/40 text-xs text-rose-800 dark:text-rose-200">
                {settingsSaveError}
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
              {(
                [
                  { id: 'off', label: 'Off (default)', desc: 'Hidden from all students' },
                  { id: 'test_students', label: 'Test students only', desc: 'Visible only to selected students' },
                  { id: 'on', label: 'On', desc: 'Visible to all students' },
                ] as const
              ).map((opt) => (
                <label
                  key={opt.id}
                  className={`p-3 rounded-xl border cursor-pointer flex items-start gap-2.5 transition-colors ${
                    examPortalMode === opt.id
                      ? 'border-[#8A1F31] bg-[#FDF6F7] dark:bg-[#2A191D]'
                      : 'border-[#EFE5E3] dark:border-[#2E272B] bg-white dark:bg-[#181417]'
                  }`}
                >
                  <input
                    type="radio"
                    name="examPortalMode"
                    checked={examPortalMode === opt.id}
                    onChange={() => setExamPortalMode(opt.id)}
                    className="mt-0.5 accent-[#8A1F31]"
                  />
                  <div>
                    <div className="font-semibold text-xs text-[#1F1A1C] dark:text-[#F4EDEF]">{opt.label}</div>
                    <div className="text-[11px] text-[#6E6468] dark:text-[#A99EA2]">{opt.desc}</div>
                  </div>
                </label>
              ))}
            </div>

            {examPortalMode === 'test_students' && (
              <div className="p-4 rounded-xl border border-[#EFE5E3] dark:border-[#2E272B] bg-[#FCF8F7] dark:bg-[#181417] space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-semibold text-xs">
                    Choose test students by name ({examTestStudentIds.length} selected)
                  </span>
                  <input
                    type="text"
                    value={examStudentSearch}
                    onChange={(e) => setExamStudentSearch(e.target.value)}
                    placeholder="Search student name or email..."
                    className="hq-input text-xs w-60"
                  />
                </div>
                <div className="max-h-48 overflow-y-auto divide-y divide-[#EFE5E3] dark:divide-[#2E272B] border border-[#EFE5E3] dark:border-[#2E272B] rounded-lg bg-white dark:bg-[#1F1A1D]">
                  {students
                    .filter((s) => s.role === 'student')
                    .filter((s) => {
                      const q = examStudentSearch.trim().toLowerCase();
                      if (!q) return true;
                      return (
                        (s.displayName || '').toLowerCase().includes(q) ||
                        (s.name || '').toLowerCase().includes(q) ||
                        (s.email || '').toLowerCase().includes(q)
                      );
                    })
                    .map((s) => {
                      const checked = examTestStudentIds.includes(s.uid);
                      return (
                        <label
                          key={s.uid}
                          className="px-3 py-2 flex items-center justify-between gap-2 text-xs cursor-pointer hover:bg-stone-50 dark:hover:bg-stone-800/40"
                        >
                          <div className="flex items-center gap-2 min-w-0">
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={(e) =>
                                setExamTestStudentIds((prev) =>
                                  e.target.checked
                                    ? Array.from(new Set([...prev, s.uid])).slice(0, 100)
                                    : prev.filter((id) => id !== s.uid)
                                )
                              }
                              className="accent-[#8A1F31]"
                            />
                            <span className="font-medium truncate">
                              {s.displayName || s.name || s.email}
                            </span>
                          </div>
                          <span className="text-[11px] text-[#6E6468] truncate">{s.email}</span>
                        </label>
                      );
                    })}
                  {students.filter((s) => s.role === 'student').length === 0 && (
                    <p className="p-3 text-xs text-[#6E6468]">No student accounts loaded yet.</p>
                  )}
                </div>
              </div>
            )}
          </div>
        </form>
      )}

      {/* 1A. LANGUAGES & TRANSLATIONS (EN / မြန်မာ) */}
      {section === 'languages' && (
        <div className="hq-card p-6 space-y-5 text-xs">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-[#EFE5E3] dark:border-[#2E272B]">
            <div>
              <h3 className="font-heading text-lg flex items-center gap-2">
                <Languages className="w-5 h-5 text-[#8A1F31]" />
                {t('admin.editTranslations')}
              </h3>
              <p className="text-xs text-[#6E6468] dark:text-[#A99EA2] mt-0.5">
                {t('admin.editTranslationsDesc')}
              </p>
            </div>
            <button
              type="button"
              disabled={busy}
              onClick={handleSaveTranslations}
              className="hq-btn-primary text-xs shrink-0"
            >
              <Save className="w-4 h-4" />
              {t('admin.saveTranslations')}
            </button>
          </div>

          {/* Myanmar Digits Setting */}
          <div className="p-4 rounded-2xl bg-[#FCF8F7] dark:bg-[#181417] border border-[#EFE5E3] dark:border-[#2E272B] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="space-y-0.5">
              <div className="font-semibold text-sm text-[#1F1A1C] dark:text-[#F4EDEF]">
                {t('admin.myanmarDigitsLabel')}
              </div>
              <div className="text-xs text-[#6E6468] dark:text-[#A99EA2]">
                {t('admin.myanmarDigitsDesc')} · Preview:{' '}
                <span className="font-semibold text-[#8A1F31] dark:text-[#FF9EB0]">
                  {myDigitsDraft ? '၁၅၀,၀၀၀ ကျပ်' : '150,000 ကျပ်'}
                </span>
              </div>
            </div>
            <label className="inline-flex items-center gap-2.5 px-3.5 py-2 rounded-xl border border-[#EFE5E3] dark:border-[#2E272B] bg-white dark:bg-[#1F1A1D] cursor-pointer shrink-0">
              <input
                type="checkbox"
                checked={myDigitsDraft}
                onChange={(e) => setMyDigitsDraft(e.target.checked)}
                className="w-4 h-4 accent-[#8A1F31]"
              />
              <span className="font-semibold">
                {myDigitsDraft ? 'ON (၀–၉)' : 'OFF (0–9)'}
              </span>
            </label>
          </div>

          {/* Search, Filter & Summary Bar */}
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
            <div className="relative flex-1 max-w-md">
              <Search className="w-4 h-4 text-[#9A8F93] absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={translationSearch}
                onChange={(e) => setTranslationSearch(e.target.value)}
                placeholder={t('admin.searchTranslationsPlaceholder')}
                className="hq-input pl-9 text-xs"
              />
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => setTranslationFilter('all')}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold border cursor-pointer ${
                  translationFilter === 'all'
                    ? 'bg-[#8A1F31] text-white border-[#8A1F31]'
                    : 'bg-white dark:bg-[#1F1A1D] border-[#EFE5E3] dark:border-[#2E272B]'
                }`}
              >
                {t('admin.allKeys')} ({translationStats.total})
              </button>
              <button
                type="button"
                onClick={() => setTranslationFilter('missing')}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold border cursor-pointer ${
                  translationFilter === 'missing'
                    ? 'bg-[#B7791F] text-white border-[#B7791F]'
                    : 'bg-white dark:bg-[#1F1A1D] border-[#EFE5E3] dark:border-[#2E272B]'
                }`}
              >
                {t('admin.missingOnly')} ({translationStats.missingCount})
              </button>
              <button
                type="button"
                onClick={() => setTranslationFilter('custom')}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold border cursor-pointer ${
                  translationFilter === 'custom'
                    ? 'bg-[#8A1F31] text-white border-[#8A1F31]'
                    : 'bg-white dark:bg-[#1F1A1D] border-[#EFE5E3] dark:border-[#2E272B]'
                }`}
              >
                {t('admin.customOverrides')} ({translationStats.customCount})
              </button>
            </div>
          </div>

          {/* Side-by-side Translation Table */}
          <div className="overflow-x-auto rounded-2xl border border-[#EFE5E3] dark:border-[#2E272B] max-h-[560px] overflow-y-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead className="sticky top-0 z-10 bg-[#FCF8F7] dark:bg-[#181417] border-b border-[#EFE5E3] dark:border-[#2E272B]">
                <tr>
                  <th className="p-3 font-semibold w-[22%]">{t('admin.translationKey')}</th>
                  <th className="p-3 font-semibold w-[34%]">{t('admin.englishText')} (en.json)</th>
                  <th className="p-3 font-semibold w-[44%]">{t('admin.myanmarText')} (my.json / override)</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#EFE5E3] dark:divide-[#2E272B]">
                {filteredTranslationKeys.length === 0 ? (
                  <tr>
                    <td colSpan={3} className="p-6 text-center text-[#6E6468] dark:text-[#A99EA2]">
                      {t('common.noData')}
                    </td>
                  </tr>
                ) : (
                  filteredTranslationKeys.map((key) => {
                    const enVal = BASE_EN_FLAT[key] || '';
                    const baseMy = BASE_MY_FLAT[key] || '';
                    const currentMy = overridesDraft[key] !== undefined ? overridesDraft[key] : baseMy;
                    const isMissing = !currentMy.trim();
                    const isCustom =
                      overridesDraft[key] !== undefined &&
                      overridesDraft[key].trim() !== baseMy.trim();

                    return (
                      <tr
                        key={key}
                        className={
                          isMissing
                            ? 'bg-[#FFF6E0]/75 dark:bg-[#B7791F]/15'
                            : 'hover:bg-[#FAF5F4]/70 dark:hover:bg-white/5'
                        }
                      >
                        <td className="p-3 align-top">
                          <div className="font-mono text-[11px] font-semibold text-[#1F1A1C] dark:text-[#F4EDEF] break-all">
                            {key}
                          </div>
                          <div className="flex flex-wrap gap-1 mt-1">
                            {isMissing && (
                              <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-[#B7791F]/20 text-[#8F5B14] dark:text-[#FFD23F] text-[10px] font-semibold">
                                <AlertTriangle className="w-3 h-3" />
                                {t('admin.missingTranslation')}
                              </span>
                            )}
                            {isCustom && (
                              <span className="inline-flex items-center px-1.5 py-0.5 rounded bg-[#8A1F31]/15 text-[#8A1F31] dark:text-[#FF9EB0] text-[10px] font-semibold">
                                Custom
                              </span>
                            )}
                          </div>
                        </td>
                        <td className="p-3 align-top text-[#4A4245] dark:text-[#D1C6CA] leading-relaxed">
                          {enVal}
                        </td>
                        <td className="p-3 align-top">
                          <div className="flex items-start gap-2">
                            <textarea
                              rows={currentMy.length > 70 ? 2 : 1}
                              value={currentMy}
                              onChange={(e) =>
                                setOverridesDraft((prev) => ({
                                  ...prev,
                                  [key]: e.target.value,
                                }))
                              }
                              className={`hq-input text-xs flex-1 ${
                                isMissing ? 'border-[#B7791F]' : ''
                              }`}
                            />
                            {isCustom && (
                              <button
                                type="button"
                                title={t('admin.resetToDefault')}
                                onClick={() =>
                                  setOverridesDraft((prev) => {
                                    const next = { ...prev };
                                    delete next[key];
                                    return next;
                                  })
                                }
                                className="px-2 py-1.5 rounded-lg border border-[#EFE5E3] dark:border-[#2E272B] hover:bg-[#FAF5F4] dark:hover:bg-white/10 text-[11px] shrink-0 cursor-pointer"
                              >
                                <RotateCcw className="w-3.5 h-3.5" />
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* 1A2. DEVELOPER › DEMO WORKSPACE, DATA HEALTH CHECK & REPAIR ENROLMENTS (OWNER ONLY) */}
      {section === 'developer' && isRealOwner && (
        <div className="space-y-5">
          {/* Card 1: Data Health Check */}
          <div className="hq-card p-6 space-y-4 text-xs">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-[#EFE5E3] dark:border-[#2E272B]">
              <div>
                <h3 className="font-heading text-lg flex items-center gap-2">
                  <Shield className="w-5 h-5 text-[#8A1F31]" />
                  Data health check (Audit &amp; clean real data)
                </h3>
                <p className="text-xs text-[#6E6468] dark:text-[#A99EA2] mt-0.5 max-w-2xl">
                  Scans every real account and collection for impossible or fake records: future-dated attendance, results for missing students/classes, placeholder enrolments, orphan sessions, or demo/seed records. Removed records are moved to Trash (restorable for 30 days).
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2 shrink-0">
                <button
                  type="button"
                  disabled={healthScanning}
                  onClick={() => void handleRunDataHealthCheck()}
                  className="hq-btn-secondary text-xs"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${healthScanning ? 'animate-spin' : ''}`} />
                  {healthScanning ? 'Scanning…' : 'Scan all collections'}
                </button>
                {healthFindings && healthFindings.length > 0 && (
                  <button
                    type="button"
                    disabled={healthScanning}
                    onClick={() => void handleRemoveHealthFindings(healthFindings)}
                    className="hq-btn-danger text-xs"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    Remove all ({healthFindings.length}) to Trash
                  </button>
                )}
              </div>
            </div>

            {healthFindings && healthFindings.length === 0 && (
              <div className="p-4 rounded-2xl bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-800/50 flex items-center gap-3 text-emerald-900 dark:text-emerald-200">
                <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0" />
                <div>
                  <div className="font-semibold text-sm">
                    0 impossible, future-dated, placeholder, or demo records in live collections
                  </div>
                  <div className="text-xs opacity-80">
                    All attendance records, enrolments, sessions, and results in Firestore are verified real data.
                  </div>
                </div>
              </div>
            )}

            {healthFindings && healthFindings.length > 0 && (
              <div className="space-y-2.5">
                <div className="font-semibold text-sm text-[#8A1F31]">
                  Active findings requiring cleanup ({healthFindings.length})
                </div>
                <div className="divide-y divide-[#EFE5E3] dark:divide-[#2E272B] rounded-2xl border border-[#EFE5E3] dark:border-[#2E272B] overflow-hidden">
                  {healthFindings.map((f) => (
                    <div
                      key={f.id}
                      className="p-3.5 bg-white dark:bg-[#1C1C22] flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                    >
                      <div className="space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="px-2 py-0.5 rounded bg-[#8A1F31]/10 text-[#8A1F31] font-mono text-[11px] font-bold">
                            {f.collectionName}/{f.docId}
                          </span>
                          <span className="font-semibold text-[#1F1A1C] dark:text-[#F4EDEF]">
                            {f.title}
                          </span>
                        </div>
                        <p className="text-xs text-[#6E6468] dark:text-[#A99EA2]">{f.reason}</p>
                        <div className="text-[11px] font-mono text-[#6E6468] dark:text-[#A99EA2]">
                          createdAt: {f.createdAt || '—'} · createdBy: {f.createdBy || '—'}
                        </div>
                      </div>
                      <button
                        type="button"
                        disabled={healthScanning}
                        onClick={() => void handleRemoveHealthFindings([f])}
                        className="hq-btn-danger text-xs shrink-0"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        Move to Trash
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {cleanedFindingsHistory.length > 0 && (
              <div className="space-y-2 pt-2">
                <div className="font-semibold text-xs text-[#1F1A1C] dark:text-[#F4EDEF]">
                  Audit log of records found &amp; moved to Trash (30-day restore)
                </div>
                <div className="divide-y divide-[#EFE5E3] dark:divide-[#2E272B] rounded-2xl border border-[#EFE5E3] dark:border-[#2E272B] bg-[#FCF8F7] dark:bg-[#181417] overflow-hidden">
                  {cleanedFindingsHistory.map((f, idx) => (
                    <div key={`${f.id}_${idx}`} className="p-3 space-y-1">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="px-2 py-0.5 rounded bg-emerald-100 text-emerald-900 font-semibold text-[10px]">
                            Moved to Trash ✓
                          </span>
                          <span className="font-mono text-[11px] font-bold text-[#8A1F31]">
                            {f.collectionName}/{f.docId}
                          </span>
                          <span className="font-semibold text-[#1F1A1C] dark:text-[#F4EDEF]">
                            {f.title}
                          </span>
                        </div>
                        <span className="font-mono text-[11px] text-[#6E6468]">
                          createdAt: {f.createdAt || '—'} · creator: {f.createdBy || '—'}
                        </span>
                      </div>
                      <p className="text-[11px] text-[#6E6468] dark:text-[#A99EA2]">{f.reason}</p>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>

          {/* Card 2: Repair Enrolments & Rosters */}
          <div className="hq-card p-6 space-y-4 text-xs">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <h3 className="font-heading text-lg flex items-center gap-2">
                  <Wrench className="w-5 h-5 text-[#8A1F31]" />
                  Repair enrolments &amp; class rosters
                </h3>
                <p className="text-xs text-[#6E6468] dark:text-[#A99EA2] mt-0.5 max-w-2xl">
                  Re-links any placeholder &ldquo;Join Code Enrollment&rdquo; records to their real class, syncs <code className="font-mono">classes.studentIds</code> and <code className="font-mono">enrolledCount</code>, adds enrolled students to all future <code className="font-mono">sessions.studentIds</code>, and sets <code className="font-mono">users.activeLevelIds</code>.
                </p>
              </div>
              <button
                type="button"
                disabled={repairingRosters}
                onClick={() => void handleRunRepairEnrolments()}
                className="hq-btn-primary text-xs shrink-0"
              >
                <Wrench className={`w-3.5 h-3.5 ${repairingRosters ? 'animate-spin' : ''}`} />
                {repairingRosters ? 'Repairing…' : 'Repair enrolments'}
              </button>
            </div>
            {repairReport && (
              <div className="p-3.5 rounded-2xl bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 text-emerald-900 dark:text-emerald-200 space-y-1">
                <div className="font-semibold">
                  Repair completed ({repairReport.repairedCount} item(s) updated)
                </div>
                {repairReport.details.length > 0 && (
                  <ul className="list-disc pl-5 space-y-0.5 text-[11px]">
                    {repairReport.details.map((d, i) => (
                      <li key={i}>{d}</li>
                    ))}
                  </ul>
                )}
              </div>
            )}
          </div>

          {/* Card 2B: Duplicate Practice Sets — Preview & Safe Merge */}
          <div className="hq-card p-6 space-y-4 text-xs">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <h3 className="font-heading text-lg flex items-center gap-2">
                  <Sparkles className="w-5 h-5 text-[#8A1F31]" />
                  Duplicate practice sets — preview &amp; safe merge
                </h3>
                <p className="text-xs text-[#6E6468] dark:text-[#A99EA2] mt-0.5 max-w-2xl">
                  Finds duplicate lesson practice sets (e.g. two copies of <code className="font-mono">L5-B2-U01-1A</code>), keeps the canonical seed set (<code className="font-mono">…-PRAC</code>), shows a full preview first, and migrates every student attempt and submission so zero student results are ever lost.
                </p>
              </div>
              <button
                type="button"
                disabled={scanningDupPractice || mergingDupPractice}
                onClick={() => void handleScanDuplicatePracticeSets()}
                className="hq-btn-secondary text-xs shrink-0"
              >
                <Search className={`w-3.5 h-3.5 ${scanningDupPractice ? 'animate-spin' : ''}`} />
                {scanningDupPractice ? 'Scanning…' : 'Preview duplicates'}
              </button>
            </div>

            {dupPracticeMergeSummary && (
              <div className="p-3.5 rounded-2xl bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 text-emerald-900 dark:text-emerald-200 font-semibold">
                {dupPracticeMergeSummary}
              </div>
            )}

            {dupPracticeReport && (
              <div className="space-y-3 rounded-2xl border border-[#EFE5E3] dark:border-[#2E272B] bg-[#FCF8F7] dark:bg-[#181417] p-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="space-y-0.5">
                    <div className="font-semibold text-sm text-[#1F1A1C] dark:text-[#F4EDEF]">
                      Preview ({dupPracticeReport.totalQuizzesScanned} practice sets scanned)
                    </div>
                    <div className="text-[11px] text-[#6E6468] dark:text-[#A99EA2]">
                      {dupPracticeReport.totalDuplicateQuizzes} duplicate quiz doc(s) ·{' '}
                      {dupPracticeReport.totalAttemptsToMigrate} student attempt(s) &amp;{' '}
                      {dupPracticeReport.totalSubmissionsToMigrate} submission(s) to migrate safely ·{' '}
                      {dupPracticeReport.duplicateClassLessonBlocks.length} class lesson block cleanup(s) ·{' '}
                      {dupPracticeReport.duplicateLessonItems.length} redundant quiz item(s)
                    </div>
                  </div>

                  {dupPracticeReport.totalDuplicateQuizzes +
                    dupPracticeReport.duplicateClassLessonBlocks.length +
                    dupPracticeReport.duplicateLessonItems.length >
                    0 && (
                    <button
                      type="button"
                      disabled={mergingDupPractice}
                      onClick={() => void handleApplyDuplicatePracticeMerge()}
                      className="hq-btn-primary text-xs shrink-0"
                    >
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      {mergingDupPractice ? 'Merging…' : 'Apply merge (keep all student results)'}
                    </button>
                  )}
                </div>

                {dupPracticeReport.duplicateQuizGroups.length > 0 && (
                  <div className="overflow-x-auto">
                    <table className="w-full text-left border-collapse text-[11px]">
                      <thead>
                        <tr className="border-b border-[#EFE5E3] dark:border-[#2E272B] text-[#6E6468]">
                          <th className="py-1.5 pr-3">Lesson</th>
                          <th className="py-1.5 pr-3">Kept canonical set</th>
                          <th className="py-1.5 pr-3">Duplicate(s) to merge</th>
                          <th className="py-1.5">Student results moved</th>
                        </tr>
                      </thead>
                      <tbody>
                        {dupPracticeReport.duplicateQuizGroups.map((g) => (
                          <tr
                            key={`${g.levelId}_${g.lessonCode}`}
                            className="border-b border-[#EFE5E3]/60 dark:border-[#2E272B]/60"
                          >
                            <td className="py-2 pr-3 font-mono font-bold text-[#8A1F31]">
                              {g.lessonCode}
                            </td>
                            <td className="py-2 pr-3">
                              <div className="font-semibold">{g.keptQuizTitle}</div>
                              <div className="font-mono text-[10px] text-[#6E6468]">
                                {g.keptQuizId} ({g.keptQuestionCount} Qs)
                              </div>
                            </td>
                            <td className="py-2 pr-3 space-y-1">
                              {g.duplicateQuizzes.map((dq) => (
                                <div key={dq.id}>
                                  <span className="font-semibold">{dq.title}</span>{' '}
                                  <span className="font-mono text-[10px] text-[#6E6468]">
                                    ({dq.id} · {dq.questionCount} Qs)
                                  </span>
                                </div>
                              ))}
                            </td>
                            <td className="py-2 font-semibold text-emerald-700 dark:text-emerald-300">
                              {g.duplicateQuizzes.reduce((s, d) => s + d.attemptsToMove, 0)} attempt(s),{' '}
                              {g.duplicateQuizzes.reduce((s, d) => s + d.submissionsToMove, 0)} submission(s)
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}

                {dupPracticeReport.duplicateClassLessonBlocks.length > 0 && (
                  <div className="text-[11px] space-y-1">
                    <div className="font-semibold text-[#1F1A1C] dark:text-[#F4EDEF]">
                      Duplicate quiz blocks inside class lessons:
                    </div>
                    <ul className="list-disc pl-5 space-y-0.5 text-[#6E6468] dark:text-[#A99EA2]">
                      {dupPracticeReport.duplicateClassLessonBlocks.map((b) => (
                        <li key={b.classLessonId}>
                          <strong>{b.className}</strong> ·{' '}
                          <code className="font-mono">{b.lessonCode || b.classLessonId}</code> — remove{' '}
                          {b.duplicateBlockCount} duplicate quiz block(s)
                        </li>
                      ))}
                    </ul>
                  </div>
                )}

                {dupPracticeReport.duplicateLessonItems.length > 0 && (
                  <div className="text-[11px] space-y-1">
                    <div className="font-semibold text-[#1F1A1C] dark:text-[#F4EDEF]">
                      Redundant quiz lesson items to align to canonical set:
                    </div>
                    <ul className="list-disc pl-5 space-y-0.5 text-[#6E6468] dark:text-[#A99EA2]">
                      {dupPracticeReport.duplicateLessonItems.slice(0, 20).map((li) => (
                        <li key={li.lessonItemId}>
                          <code className="font-mono">{li.lessonCode}</code> · {li.title} →{' '}
                          <code className="font-mono">{li.canonicalQuizId}</code>
                        </li>
                      ))}
                      {dupPracticeReport.duplicateLessonItems.length > 20 && (
                        <li>
                          …and {dupPracticeReport.duplicateLessonItems.length - 20} more item(s).
                        </li>
                      )}
                    </ul>
                  </div>
                )}

                {dupPracticeReport.totalDuplicateQuizzes +
                  dupPracticeReport.duplicateClassLessonBlocks.length +
                  dupPracticeReport.duplicateLessonItems.length ===
                  0 && (
                  <div className="text-emerald-700 dark:text-emerald-300 font-semibold">
                    All practice sets are clean — no duplicates found!
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Card 3: Demo Workspace Toggle */}
          <div className="hq-card p-6 space-y-5 text-xs">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-[#EFE5E3] dark:border-[#2E272B]">
              <div>
                <h3 className="font-heading text-lg flex items-center gap-2">
                  <Code2 className="w-5 h-5 text-[#8A1F31]" />
                  {t('admin.demoWorkspaceTitle')}
                </h3>
                <p className="text-xs text-[#6E6468] dark:text-[#A99EA2] mt-0.5 max-w-2xl">
                  {t('admin.demoWorkspaceDesc')}
                </p>
              </div>
              <label className="inline-flex items-center gap-2.5 px-3.5 py-2 rounded-xl border border-[#EFE5E3] dark:border-[#2E272B] bg-[#FCF8F7] dark:bg-[#181417] cursor-pointer shrink-0">
                <input
                  type="checkbox"
                  checked={devDemoDraft}
                  disabled={busy}
                  onChange={(e) => void handleToggleDeveloperDemo(e.target.checked)}
                  className="w-4 h-4 accent-[#8A1F31]"
                />
                <span className="font-semibold text-[#1F1A1C] dark:text-[#F4EDEF]">
                  {devDemoDraft ? 'ON (Owner only)' : 'OFF (Default)'}
                </span>
              </label>
            </div>

            <div className="p-4 rounded-2xl bg-[#FFF6E0] dark:bg-[#B7791F]/15 border border-[#EFE5E3] dark:border-[#2E272B] text-xs text-[#5C5256] dark:text-[#E6D9DC]">
              <strong>Safety guarantee:</strong> Public demo links are completely removed from the landing page and <code className="font-mono">/demo</code> URLs always redirect to <code className="font-mono">/</code>. Demo mode uses isolated in-memory sample data and <strong>never writes to Firestore</strong>.
            </div>

            {devDemoDraft ? (
              <div className="space-y-3">
                <div className="font-semibold text-sm text-[#1F1A1C] dark:text-[#F4EDEF]">
                  {t('admin.launchDemoAs')}
                </div>
                <div className="flex flex-wrap gap-2.5">
                  {(
                    [
                      ['owner', '/admin', t('roles.owner')],
                      ['teacher', '/teach', t('roles.teacher')],
                      ['student', '/app', t('roles.student')],
                      ['guardian', '/app', t('roles.guardian')],
                    ] as const
                  ).map(([role, path, label]) => (
                    <button
                      key={role}
                      type="button"
                      onClick={() => {
                        enterDemoSandbox(role);
                        navigate(path);
                      }}
                      className="hq-btn-secondary text-xs"
                    >
                      <ExternalLink className="w-3.5 h-3.5" />
                      {label} demo
                    </button>
                  ))}
                  {isDemoSandbox && (
                    <button
                      type="button"
                      onClick={exitDemoSandbox}
                      className="hq-btn-danger text-xs"
                    >
                      {t('common.exitDemo')}
                    </button>
                  )}
                </div>
              </div>
            ) : (
              <div className="p-4 rounded-2xl bg-[#FCF8F7] dark:bg-[#181417] border border-[#EFE5E3] dark:border-[#2E272B] text-xs text-[#6E6468] dark:text-[#A99EA2]">
                Demo workspace is currently <strong>OFF</strong>. Switch it ON above whenever you want to inspect the sample workspace as Owner.
              </div>
            )}
          </div>
        </div>
      )}

      {/* 1B. INTERNATIONAL PAYMENTS (OFF BY DEFAULT) */}
      {section === 'intl_payments' && (
        <div className="hq-card p-6 space-y-5 text-xs">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-[#EFE5E3] dark:border-[#2E272B]">
            <div>
              <h3 className="font-heading text-lg flex items-center gap-2">
                <Globe className="w-5 h-5 text-[#8A1F31]" />
                International Payments
              </h3>
              <p className="text-xs text-[#6E6468] dark:text-[#A99EA2] mt-0.5">
                Keep OFF to use your Myanmar MMK setup (KBZPay, WavePay, AYA Pay, CB Pay) only. Turn ON when you want to accept international currencies and methods for students abroad.
              </p>
            </div>
            <label className="inline-flex items-center gap-2.5 px-3.5 py-2 rounded-xl border border-[#EFE5E3] dark:border-[#2E272B] bg-[#FCF8F7] dark:bg-[#181417] cursor-pointer shrink-0">
              <input
                type="checkbox"
                checked={intlEnabled}
                onChange={(e) => setIntlEnabled(e.target.checked)}
                className="w-4 h-4 accent-[#8A1F31]"
              />
              <span className="font-semibold text-[#1F1A1C] dark:text-[#F4EDEF]">
                Enable international payments
              </span>
            </label>
          </div>

          {!intlEnabled ? (
            <div className="p-4 rounded-2xl bg-[#FFF2EC] dark:bg-[#221A1D] border border-[#EFE5E3] dark:border-[#2E272B] text-xs text-[#5C5256] dark:text-[#C4B9BD]">
              International payments are currently <strong>OFF</strong>. All students see your standard Myanmar MMK invoices and Myanmar payment methods. Toggle the switch above and save whenever you are ready to offer USD, THB, SGD, JPY, Wise, PayPal, or overseas bank transfers.
            </div>
          ) : (
            <div className="space-y-6">
              {/* Extra Currencies */}
              <div className="space-y-3">
                <div className="font-semibold text-sm text-[#1F1A1C] dark:text-[#F4EDEF]">
                  Extra Currencies ({intlCurrencies.length})
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
                  {intlCurrencies.map((c) => (
                    <div
                      key={c.code}
                      className="p-3 rounded-xl border border-[#EFE5E3] dark:border-[#2E272B] bg-[#FCF8F7] dark:bg-[#181417] space-y-2"
                    >
                      <div className="flex items-center justify-between">
                        <span className="font-semibold">
                          {c.symbol} {c.code}
                        </span>
                        <label className="inline-flex items-center gap-1 text-[11px] cursor-pointer">
                          <input
                            type="checkbox"
                            checked={c.enabled}
                            onChange={(e) =>
                              setIntlCurrencies((prev) =>
                                prev.map((x) => (x.code === c.code ? { ...x, enabled: e.target.checked } : x))
                              )
                            }
                            className="accent-[#8A1F31]"
                          />
                          Active
                        </label>
                      </div>
                      <div className="text-[11px] text-[#6E6468]">MMK per 1 {c.code}:</div>
                      <div className="flex items-center gap-1.5">
                        <input
                          type="number"
                          min={1}
                          value={c.rateFromMmk}
                          onChange={(e) =>
                            setIntlCurrencies((prev) =>
                              prev.map((x) =>
                                x.code === c.code ? { ...x, rateFromMmk: Math.max(1, Number(e.target.value) || 1) } : x
                              )
                            )
                          }
                          className="hq-input text-xs py-1"
                        />
                        <button
                          type="button"
                          onClick={() => setIntlCurrencies((prev) => prev.filter((x) => x.code !== c.code))}
                          className="text-[#C4342D] p-1 cursor-pointer"
                          title="Remove currency"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-4 gap-2 pt-1">
                  <input
                    type="text"
                    placeholder="Code (e.g. GBP)"
                    value={newCurrCode}
                    onChange={(e) => setNewCurrCode(e.target.value.toUpperCase())}
                    className="hq-input text-xs uppercase"
                  />
                  <input
                    type="text"
                    placeholder="Symbol (e.g. £)"
                    value={newCurrSymbol}
                    onChange={(e) => setNewCurrSymbol(e.target.value)}
                    className="hq-input text-xs"
                  />
                  <input
                    type="number"
                    min={1}
                    placeholder="MMK per 1 unit"
                    value={newCurrRate}
                    onChange={(e) => setNewCurrRate(Number(e.target.value) || 1)}
                    className="hq-input text-xs"
                  />
                  <button
                    type="button"
                    onClick={() => {
                      const code = newCurrCode.trim().toUpperCase();
                      if (!code || intlCurrencies.some((c) => c.code === code)) return;
                      setIntlCurrencies((prev) => [
                        ...prev,
                        {
                          code,
                          symbol: newCurrSymbol.trim() || code,
                          label: code,
                          rateFromMmk: Math.max(1, newCurrRate),
                          enabled: true,
                        },
                      ]);
                      setNewCurrCode('');
                      setNewCurrSymbol('');
                    }}
                    className="hq-btn-secondary text-xs"
                  >
                    <Plus className="w-3.5 h-3.5" /> Add currency
                  </button>
                </div>
              </div>

              {/* International Payment Methods */}
              <div className="space-y-3 pt-4 border-t border-[#EFE5E3] dark:border-[#2E272B]">
                <div className="font-semibold text-sm text-[#1F1A1C] dark:text-[#F4EDEF]">
                  International Payment Methods ({intlMethods.length})
                </div>
                <p className="text-[11px] text-[#6E6468]">
                  Students outside Myanmar see only the methods enabled for their country (use ISO codes like <code>TH, SG, JP, US</code> or <code>ALL_INTL</code> for all countries outside Myanmar).
                </p>

                <div className="space-y-2">
                  {intlMethods.map((m) => (
                    <div
                      key={m.id}
                      className="p-3.5 rounded-xl border border-[#EFE5E3] dark:border-[#2E272B] bg-[#FCF8F7] dark:bg-[#181417] flex flex-wrap items-center justify-between gap-2"
                    >
                      <div className="space-y-0.5">
                        <div className="font-semibold">
                          {m.name} · {m.currency} ({m.type})
                        </div>
                        <div className="text-[11px] text-[#6E6468]">
                          {m.accountName} · <span className="font-mono">{m.accountDetails}</span>
                        </div>
                        <div className="text-[11px] text-[#8A1F31] dark:text-[#FF9EB0]">
                          Countries: {(m.countries || []).join(', ')}
                        </div>
                      </div>
                      <div className="flex items-center gap-3">
                        <label className="inline-flex items-center gap-1.5 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={m.enabled}
                            onChange={(e) =>
                              setIntlMethods((prev) =>
                                prev.map((x) => (x.id === m.id ? { ...x, enabled: e.target.checked } : x))
                              )
                            }
                            className="accent-[#8A1F31]"
                          />
                          Enabled
                        </label>
                        <button
                          type="button"
                          onClick={() => setIntlMethods((prev) => prev.filter((x) => x.id !== m.id))}
                          className="text-[#C4342D] cursor-pointer"
                          title="Remove method"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>

                <div className="p-3.5 rounded-xl bg-[#FFF2EC]/70 dark:bg-[#1F1A1D] border border-[#EFE5E3] dark:border-[#2E272B] grid grid-cols-1 sm:grid-cols-3 gap-2">
                  <input
                    type="text"
                    placeholder="Method name (e.g. Wise, DBS PayNow)"
                    value={newMethodName}
                    onChange={(e) => setNewMethodName(e.target.value)}
                    className="hq-input text-xs"
                  />
                  <select
                    value={newMethodType}
                    onChange={(e) => setNewMethodType(e.target.value as InternationalPaymentMethod['type'])}
                    className="hq-input text-xs"
                  >
                    <option value="Bank Transfer">Bank Transfer</option>
                    <option value="Wise">Wise</option>
                    <option value="PayPal">PayPal</option>
                    <option value="Local Wallet">Local Wallet</option>
                    <option value="Card / Link">Card / Link</option>
                  </select>
                  <input
                    type="text"
                    placeholder="Currency (e.g. USD, THB, SGD)"
                    value={newMethodCurrency}
                    onChange={(e) => setNewMethodCurrency(e.target.value.toUpperCase())}
                    className="hq-input text-xs uppercase"
                  />
                  <input
                    type="text"
                    placeholder="Account name"
                    value={newMethodAccount}
                    onChange={(e) => setNewMethodAccount(e.target.value)}
                    className="hq-input text-xs"
                  />
                  <input
                    type="text"
                    placeholder="Account number / PayPal or Wise link"
                    value={newMethodDetails}
                    onChange={(e) => setNewMethodDetails(e.target.value)}
                    className="hq-input text-xs"
                  />
                  <input
                    type="text"
                    placeholder="Countries (e.g. TH, SG or ALL_INTL)"
                    value={newMethodCountries}
                    onChange={(e) => setNewMethodCountries(e.target.value.toUpperCase())}
                    className="hq-input text-xs font-mono"
                  />
                  <div className="sm:col-span-3">
                    <button
                      type="button"
                      onClick={() => {
                        if (!newMethodName.trim() || !newMethodDetails.trim()) return;
                        const countries = newMethodCountries
                          .split(',')
                          .map((c) => c.trim().toUpperCase())
                          .filter(Boolean);
                        setIntlMethods((prev) => [
                          ...prev,
                          {
                            id: `intl_${Date.now()}`,
                            name: newMethodName.trim(),
                            type: newMethodType,
                            currency: newMethodCurrency.trim().toUpperCase() || 'USD',
                            accountName: newMethodAccount.trim() || schoolName,
                            accountDetails: newMethodDetails.trim(),
                            countries: countries.length ? countries : ['ALL_INTL'],
                            enabled: true,
                          },
                        ]);
                        setNewMethodName('');
                        setNewMethodAccount('');
                        setNewMethodDetails('');
                      }}
                      className="hq-btn-secondary text-xs"
                    >
                      <Plus className="w-3.5 h-3.5" /> Add international payment method
                    </button>
                  </div>
                </div>
              </div>
            </div>
          )}

          <div className="pt-2">
            <button
              type="button"
              disabled={busy}
              onClick={handleSaveInternationalPayments}
              className="hq-btn-primary text-xs"
            >
              <Save className="w-4 h-4" />
              Save International Payment Settings
            </button>
          </div>
        </div>
      )}

      {/* 2. MYANMAR PUBLIC HOLIDAYS */}
      {section === 'holidays' && (
        <div className="hq-card p-6 space-y-4 text-xs">
          <h3 className="font-heading text-lg">Myanmar Public Holidays ({pubDraft.holidays.length})</h3>
          <form onSubmit={handleAddHoliday} className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
            <input type="date" required value={newHolDate} onChange={(e) => setNewHolDate(e.target.value)} className="hq-input text-xs" />
            <input type="text" required placeholder="Holiday Name (e.g. Thingyan)" value={newHolName} onChange={(e) => setNewHolName(e.target.value)} className="hq-input text-xs" />
            <button type="submit" disabled={busy} className="hq-btn-primary text-xs">
              <Plus className="w-4 h-4" />
              Add Holiday
            </button>
          </form>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            {pubDraft.holidays.map((h) => (
              <div key={h.id} className="p-3 rounded-xl bg-[#FFF2EC] dark:bg-[#1F1A1D] border border-[#EFE5E3] dark:border-[#2E272B] flex items-center justify-between">
                <div>
                  <span className="font-mono font-bold text-[#8A1F31] dark:text-[#E0596F] mr-2">{h.date}</span>
                  <span className="font-bold">{h.name}</span>
                </div>
                <button
                  type="button"
                  onClick={() =>
                    persistPublicConfig(
                      { ...pubDraft, holidays: pubDraft.holidays.filter((x) => x.id !== h.id) },
                      'Removed holiday.'
                    )
                  }
                  className="text-[#C4342D] cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* 3. WEBSITE & LANDING PAGE EDITOR + TESTIMONIALS & FAQS */}
      {section === 'public' && (
        <div className="space-y-6 text-xs">
          {/* Full Landing Page Config Editor */}
          <div className="hq-card p-6 space-y-6">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-[#EFE5E3] dark:border-[#2E272B]">
              <div>
                <h3 className="font-heading text-lg flex items-center gap-2 text-[#1F1A1C] dark:text-[#F4EDEF]">
                  <LayoutTemplate className="w-5 h-5 text-[#8A1F31] dark:text-[#E0596F]" />
                  Public Website &amp; Landing Page
                </h3>
                <p className="text-xs text-[#6E6468] dark:text-[#A99EA2] mt-0.5">
                  Edit your public home page headlines, hero photo, announcement strip, metrics, Teacher Hein bio, tuition tiers, and contact links. Changes go live immediately after saving.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2 shrink-0">
                <a
                  href="/"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="hq-btn-ghost text-xs"
                >
                  Open live site
                  <ExternalLink className="w-3.5 h-3.5" />
                </a>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => {
                    setLandingDraft(DEFAULT_LANDING_CONFIG);
                    onToast('Reset draft to defaults — click Save Website Changes to publish.');
                  }}
                  className="hq-btn-secondary text-xs"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  Reset defaults
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() =>
                    persistPublicConfig(
                      { ...pubDraft, landingConfig: landingDraft },
                      'Website & landing page changes published!'
                    )
                  }
                  className="hq-btn-primary text-xs"
                >
                  <Save className="w-4 h-4" />
                  Save Website Changes
                </button>
              </div>
            </div>

            {/* Announcement Banner */}
            <div className="p-4 rounded-2xl bg-[#FCF8F7] dark:bg-[#181417] border border-[#EFE5E3] dark:border-[#2E272B] space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="font-semibold text-sm text-[#1F1A1C] dark:text-[#F4EDEF]">
                  Top Announcement Strip
                </div>
                <label className="inline-flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={landingDraft.announcementEnabled}
                    onChange={(e) =>
                      setLandingDraft((prev) => ({ ...prev, announcementEnabled: e.target.checked }))
                    }
                    className="w-4 h-4 accent-[#8A1F31]"
                  />
                  <span className="font-medium">Show announcement bar above navigation</span>
                </label>
              </div>
              <input
                type="text"
                value={landingDraft.announcementText}
                onChange={(e) =>
                  setLandingDraft((prev) => ({ ...prev, announcementText: e.target.value }))
                }
                placeholder="e.g. New Empower B2 & C1 cohorts starting next Monday — free 10-minute level test open."
                className="hq-input text-xs"
              />
            </div>

            {/* Hero Copy & Photo */}
            <div className="space-y-3">
              <div className="font-semibold text-sm text-[#1F1A1C] dark:text-[#F4EDEF]">
                Hero Section
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="sm:col-span-2">
                  <label className="font-semibold block mb-1">Top Kicker Line</label>
                  <input
                    type="text"
                    value={landingDraft.heroKicker}
                    onChange={(e) => setLandingDraft((prev) => ({ ...prev, heroKicker: e.target.value }))}
                    className="hq-input text-xs"
                  />
                </div>
                <div>
                  <label className="font-semibold block mb-1">Main Headline</label>
                  <input
                    type="text"
                    value={landingDraft.heroHeadline}
                    onChange={(e) => setLandingDraft((prev) => ({ ...prev, heroHeadline: e.target.value }))}
                    className="hq-input text-xs"
                  />
                </div>
                <div>
                  <label className="font-semibold block mb-1">Highlighted Second Line</label>
                  <input
                    type="text"
                    value={landingDraft.heroHighlight}
                    onChange={(e) => setLandingDraft((prev) => ({ ...prev, heroHighlight: e.target.value }))}
                    className="hq-input text-xs"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="font-semibold block mb-1">Hero Description</label>
                  <textarea
                    rows={3}
                    value={landingDraft.heroSubheadline}
                    onChange={(e) =>
                      setLandingDraft((prev) => ({ ...prev, heroSubheadline: e.target.value }))
                    }
                    className="hq-input text-xs"
                  />
                </div>
                <div>
                  <label className="font-semibold block mb-1">Primary Button Label (links to /placement)</label>
                  <input
                    type="text"
                    value={landingDraft.heroPrimaryCtaLabel}
                    onChange={(e) =>
                      setLandingDraft((prev) => ({ ...prev, heroPrimaryCtaLabel: e.target.value }))
                    }
                    className="hq-input text-xs"
                  />
                </div>
                <div>
                  <label className="font-semibold block mb-1">Secondary Button Label (links to /trial)</label>
                  <input
                    type="text"
                    value={landingDraft.heroSecondaryCtaLabel}
                    onChange={(e) =>
                      setLandingDraft((prev) => ({ ...prev, heroSecondaryCtaLabel: e.target.value }))
                    }
                    className="hq-input text-xs"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="font-semibold block mb-1">
                    Hero Portrait Photo URL (optional — leave blank to keep Teacher Hein’s default portrait)
                  </label>
                  <input
                    type="url"
                    value={landingDraft.heroPhotoUrl || ''}
                    onChange={(e) =>
                      setLandingDraft((prev) => ({ ...prev, heroPhotoUrl: e.target.value }))
                    }
                    placeholder="https://... (leave empty for default portrait)"
                    className="hq-input text-xs"
                  />
                </div>
                <div>
                  <label className="font-semibold block mb-1">Portrait Caption Title</label>
                  <input
                    type="text"
                    value={landingDraft.heroCaptionTitle}
                    onChange={(e) =>
                      setLandingDraft((prev) => ({ ...prev, heroCaptionTitle: e.target.value }))
                    }
                    className="hq-input text-xs"
                  />
                </div>
                <div>
                  <label className="font-semibold block mb-1">Portrait Caption Text</label>
                  <input
                    type="text"
                    value={landingDraft.heroCaptionBody}
                    onChange={(e) =>
                      setLandingDraft((prev) => ({ ...prev, heroCaptionBody: e.target.value }))
                    }
                    className="hq-input text-xs"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="font-semibold block mb-1">
                    Where my students are from (comma-separated — shown as chips under the hero card; leave empty to hide)
                  </label>
                  <input
                    type="text"
                    value={(landingDraft.studentsFrom || []).join(', ')}
                    onChange={(e) =>
                      setLandingDraft((prev) => ({
                        ...prev,
                        studentsFrom: e.target.value
                          .split(',')
                          .map((s) => s.trim())
                          .filter(Boolean),
                      }))
                    }
                    placeholder="Leave empty to hide, or enter cities/countries separated by commas"
                    className="hq-input text-xs"
                  />
                </div>
              </div>
            </div>

            {/* Trust Metrics Strip */}
            <div className="space-y-3 pt-4 border-t border-[#EFE5E3] dark:border-[#2E272B]">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="font-semibold text-sm text-[#1F1A1C] dark:text-[#F4EDEF]">
                  Trust &amp; Outcome Numbers (hidden on landing page when empty)
                </div>
                {landingDraft.trustMetrics.length < 4 && (
                  <button
                    type="button"
                    onClick={() =>
                      setLandingDraft((prev) => ({
                        ...prev,
                        trustMetrics: [...prev.trustMetrics, { value: '', label: '' }],
                      }))
                    }
                    className="hq-btn-secondary text-xs py-1 px-2.5"
                  >
                    + Add metric
                  </button>
                )}
              </div>
              {landingDraft.trustMetrics.length === 0 ? (
                <p className="text-xs text-[#6E6468] dark:text-[#A89CA0]">
                  No trust metrics added — this strip is currently hidden on the public landing page.
                </p>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                  {landingDraft.trustMetrics.slice(0, 4).map((metric, idx) => (
                    <div
                      key={idx}
                      className="p-3 rounded-xl bg-[#FCF8F7] dark:bg-[#181417] border border-[#EFE5E3] dark:border-[#2E272B] space-y-2"
                    >
                      <div className="flex items-center justify-between">
                        <span className="text-[11px] font-semibold text-[#6E6468]">Metric #{idx + 1}</span>
                        <button
                          type="button"
                          onClick={() =>
                            setLandingDraft((prev) => ({
                              ...prev,
                              trustMetrics: prev.trustMetrics.filter((_, i) => i !== idx),
                            }))
                          }
                          className="text-[11px] text-[#C4342D] hover:underline cursor-pointer"
                        >
                          Remove
                        </button>
                      </div>
                      <input
                        type="text"
                        value={metric.value}
                        onChange={(e) =>
                          setLandingDraft((prev) => ({
                            ...prev,
                            trustMetrics: prev.trustMetrics.map((m, i) =>
                              i === idx ? { ...m, value: e.target.value } : m
                            ),
                          }))
                        }
                        placeholder="Value (e.g. A1 – C1)"
                        className="hq-input text-xs font-semibold"
                      />
                      <input
                        type="text"
                        value={metric.label}
                        onChange={(e) =>
                          setLandingDraft((prev) => ({
                            ...prev,
                            trustMetrics: prev.trustMetrics.map((m, i) =>
                              i === idx ? { ...m, label: e.target.value } : m
                            ),
                          }))
                        }
                        placeholder="Label"
                        className="hq-input text-xs"
                      />
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Meet Teacher Hein */}
            <div className="space-y-3 pt-4 border-t border-[#EFE5E3] dark:border-[#2E272B]">
              <div className="font-semibold text-sm text-[#1F1A1C] dark:text-[#F4EDEF]">
                Meet Teacher Hein Section
              </div>
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
                <div className="space-y-2">
                  <label className="font-semibold block">Section Heading</label>
                  <input
                    type="text"
                    value={landingDraft.aboutTitle}
                    onChange={(e) => setLandingDraft((prev) => ({ ...prev, aboutTitle: e.target.value }))}
                    className="hq-input text-xs"
                  />
                  <label className="font-semibold block pt-1">Founder Story / Bio</label>
                  <textarea
                    rows={4}
                    value={landingDraft.aboutBio}
                    onChange={(e) => setLandingDraft((prev) => ({ ...prev, aboutBio: e.target.value }))}
                    className="hq-input text-xs"
                  />
                </div>
                <div className="space-y-2">
                  <label className="font-semibold block">Credentials &amp; Highlights (one per line)</label>
                  <textarea
                    rows={7}
                    value={(landingDraft.aboutCredentials || []).join('\n')}
                    onChange={(e) =>
                      setLandingDraft((prev) => ({
                        ...prev,
                        aboutCredentials: e.target.value
                          .split('\n')
                          .map((line) => line.trim())
                          .filter(Boolean),
                      }))
                    }
                    className="hq-input text-xs"
                  />
                </div>
              </div>
            </div>

            {/* Tuition & Pricing Tiers */}
            <div className="space-y-3 pt-4 border-t border-[#EFE5E3] dark:border-[#2E272B]">
              <div className="font-semibold text-sm text-[#1F1A1C] dark:text-[#F4EDEF]">
                Tuition &amp; Learning Tracks
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="font-semibold block mb-1">Pricing Section Heading</label>
                  <input
                    type="text"
                    value={landingDraft.pricingHeading}
                    onChange={(e) =>
                      setLandingDraft((prev) => ({ ...prev, pricingHeading: e.target.value }))
                    }
                    className="hq-input text-xs"
                  />
                </div>
                <div>
                  <label className="font-semibold block mb-1">Pricing Subheading</label>
                  <input
                    type="text"
                    value={landingDraft.pricingSubheading}
                    onChange={(e) =>
                      setLandingDraft((prev) => ({ ...prev, pricingSubheading: e.target.value }))
                    }
                    className="hq-input text-xs"
                  />
                </div>
              </div>
              <div className="grid grid-cols-1 lg:grid-cols-3 gap-3">
                {landingDraft.pricingTiers.map((tier, idx) => (
                  <div
                    key={tier.id}
                    className="p-3.5 rounded-xl bg-[#FCF8F7] dark:bg-[#181417] border border-[#EFE5E3] dark:border-[#2E272B] space-y-2"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-[#8A1F31] dark:text-[#E0596F]">
                        Track {idx + 1}
                      </span>
                      <label className="inline-flex items-center gap-1.5 text-[11px] cursor-pointer">
                        <input
                          type="checkbox"
                          checked={Boolean(tier.highlighted)}
                          onChange={(e) =>
                            setLandingDraft((prev) => ({
                              ...prev,
                              pricingTiers: prev.pricingTiers.map((t, i) =>
                                i === idx ? { ...t, highlighted: e.target.checked } : t
                              ),
                            }))
                          }
                          className="accent-[#8A1F31]"
                        />
                        Featured
                      </label>
                    </div>
                    <input
                      type="text"
                      value={tier.name}
                      onChange={(e) =>
                        setLandingDraft((prev) => ({
                          ...prev,
                          pricingTiers: prev.pricingTiers.map((t, i) =>
                            i === idx ? { ...t, name: e.target.value } : t
                          ),
                        }))
                      }
                      placeholder="Track name"
                      className="hq-input text-xs font-semibold"
                    />
                    <div className="grid grid-cols-2 gap-2">
                      <input
                        type="text"
                        value={tier.priceLabel}
                        onChange={(e) =>
                          setLandingDraft((prev) => ({
                            ...prev,
                            pricingTiers: prev.pricingTiers.map((t, i) =>
                              i === idx ? { ...t, priceLabel: e.target.value } : t
                            ),
                          }))
                        }
                        placeholder="Price (e.g. 150,000 Ks)"
                        className="hq-input text-xs"
                      />
                      <input
                        type="text"
                        value={tier.cadence}
                        onChange={(e) =>
                          setLandingDraft((prev) => ({
                            ...prev,
                            pricingTiers: prev.pricingTiers.map((t, i) =>
                              i === idx ? { ...t, cadence: e.target.value } : t
                            ),
                          }))
                        }
                        placeholder="Per course / package"
                        className="hq-input text-xs"
                      />
                    </div>
                    <input
                      type="text"
                      value={tier.summary}
                      onChange={(e) =>
                        setLandingDraft((prev) => ({
                          ...prev,
                          pricingTiers: prev.pricingTiers.map((t, i) =>
                            i === idx ? { ...t, summary: e.target.value } : t
                          ),
                        }))
                      }
                      placeholder="Short summary"
                      className="hq-input text-xs"
                    />
                    <textarea
                      rows={4}
                      value={(tier.features || []).join('\n')}
                      onChange={(e) =>
                        setLandingDraft((prev) => ({
                          ...prev,
                          pricingTiers: prev.pricingTiers.map((t, i) =>
                            i === idx
                              ? {
                                  ...t,
                                  features: e.target.value
                                    .split('\n')
                                    .map((line) => line.trim())
                                    .filter(Boolean),
                                }
                              : t
                          ),
                        }))
                      }
                      placeholder="One bullet per line"
                      className="hq-input text-xs"
                    />
                  </div>
                ))}
              </div>
            </div>

            {/* Social & Contact Links + Visibility */}
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 pt-4 border-t border-[#EFE5E3] dark:border-[#2E272B]">
              <div className="space-y-2.5">
                <div className="font-semibold text-sm text-[#1F1A1C] dark:text-[#F4EDEF]">
                  Contact &amp; Social Channels
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <div>
                    <label className="font-semibold block mb-1">Telegram Label</label>
                    <input
                      type="text"
                      value={landingDraft.telegramLabel}
                      onChange={(e) =>
                        setLandingDraft((prev) => ({ ...prev, telegramLabel: e.target.value }))
                      }
                      className="hq-input text-xs"
                    />
                  </div>
                  <div>
                    <label className="font-semibold block mb-1">Telegram URL</label>
                    <input
                      type="url"
                      value={landingDraft.telegramUrl}
                      onChange={(e) =>
                        setLandingDraft((prev) => ({ ...prev, telegramUrl: e.target.value }))
                      }
                      className="hq-input text-xs"
                    />
                  </div>
                  <div>
                    <label className="font-semibold block mb-1">TikTok URL</label>
                    <input
                      type="url"
                      value={landingDraft.tiktokUrl}
                      onChange={(e) =>
                        setLandingDraft((prev) => ({ ...prev, tiktokUrl: e.target.value }))
                      }
                      className="hq-input text-xs"
                    />
                  </div>
                  <div>
                    <label className="font-semibold block mb-1">YouTube URL</label>
                    <input
                      type="url"
                      value={landingDraft.youtubeUrl}
                      onChange={(e) =>
                        setLandingDraft((prev) => ({ ...prev, youtubeUrl: e.target.value }))
                      }
                      className="hq-input text-xs"
                    />
                  </div>
                </div>
              </div>

              <div className="space-y-2.5">
                <div className="font-semibold text-sm text-[#1F1A1C] dark:text-[#F4EDEF]">
                  Landing Page Sections Visibility
                </div>
                <div className="grid grid-cols-2 gap-2 p-3.5 rounded-xl bg-[#FCF8F7] dark:bg-[#181417] border border-[#EFE5E3] dark:border-[#2E272B]">
                  {(
                    [
                      ['showMetrics', 'Trust metrics strip'],
                      ['showPracticeShowcase', 'Student hub showcase'],
                      ['showPricing', 'Tuition & tracks'],
                      ['showQuickInquiry', 'Quick inquiry form'],
                      ['showTestimonials', 'Student stories'],
                      ['showFaqs', 'Common questions'],
                    ] as const
                  ).map(([key, label]) => (
                    <label key={key} className="inline-flex items-center gap-2 cursor-pointer py-1">
                      <input
                        type="checkbox"
                        checked={Boolean(landingDraft[key])}
                        onChange={(e) =>
                          setLandingDraft((prev) => ({ ...prev, [key]: e.target.checked }))
                        }
                        className="w-4 h-4 accent-[#8A1F31]"
                      />
                      <span>{label}</span>
                    </label>
                  ))}
                </div>
              </div>
            </div>

            <div className="pt-2 flex justify-end">
              <button
                type="button"
                disabled={busy}
                onClick={() =>
                  persistPublicConfig(
                    { ...pubDraft, landingConfig: landingDraft },
                    'Website & landing page changes published!'
                  )
                }
                className="hq-btn-primary text-xs"
              >
                <Save className="w-4 h-4" />
                Save Website Changes
              </button>
            </div>
          </div>

          {/* Testimonials & FAQs Editors */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
            <div className="hq-card p-5 space-y-4">
              <h3 className="font-heading text-base flex items-center gap-2">
                <MessageSquare className="w-4 h-4 text-[#8A1F31]" />
                Landing Page Testimonials ({pubDraft.testimonials.length})
              </h3>
            <form onSubmit={handleAddTestimonial} className="space-y-2">
              <div className="grid grid-cols-3 gap-2">
                <input type="text" required placeholder="Name" value={newTestName} onChange={(e) => setNewTestName(e.target.value)} className="hq-input text-xs" />
                <input type="text" placeholder="City" value={newTestCity} onChange={(e) => setNewTestCity(e.target.value)} className="hq-input text-xs" />
                <input type="text" placeholder="Level" value={newTestLevel} onChange={(e) => setNewTestLevel(e.target.value)} className="hq-input text-xs" />
              </div>
              <textarea rows={2} required placeholder="Student/parent quote..." value={newTestQuote} onChange={(e) => setNewTestQuote(e.target.value)} className="hq-input text-xs" />
              <button type="submit" disabled={busy} className="hq-btn-primary text-xs">Add Testimonial</button>
            </form>
            <div className="space-y-2 max-h-72 overflow-y-auto">
              {pubDraft.testimonials.map((t) => (
                <div key={t.id} className="p-3 rounded-xl bg-[#FFF2EC] dark:bg-[#1F1A1D] border border-[#EFE5E3] dark:border-[#2E272B] flex justify-between gap-2">
                  <div>
                    <div className="font-semibold">{t.studentName} ({t.city}) · {t.levelLabel}</div>
                    <p className="opacity-80 mt-0.5">“{t.quote}”</p>
                  </div>
                  <button
                    type="button"
                    onClick={() =>
                      persistPublicConfig(
                        { ...pubDraft, testimonials: pubDraft.testimonials.filter((x) => x.id !== t.id) },
                        'Testimonial removed.'
                      )
                    }
                    className="text-[#C4342D] shrink-0 cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              ))}
            </div>
          </div>

          <div className="hq-card p-5 space-y-4">
            <h3 className="font-heading text-base flex items-center gap-2">
              <HelpCircle className="w-4 h-4 text-[#8A1F31]" />
              Landing Page FAQs ({pubDraft.faqs.length})
            </h3>
            <form onSubmit={handleAddFaq} className="space-y-2">
              <input type="text" required placeholder="Question *" value={newFaqQ} onChange={(e) => setNewFaqQ(e.target.value)} className="hq-input text-xs" />
              <textarea rows={2} required placeholder="Answer *" value={newFaqA} onChange={(e) => setNewFaqA(e.target.value)} className="hq-input text-xs" />
              <button type="submit" disabled={busy} className="hq-btn-primary text-xs">Add FAQ</button>
            </form>
            <div className="space-y-2 max-h-72 overflow-y-auto">
              {pubDraft.faqs.map((f) => (
                <div key={f.id} className="p-3 rounded-xl bg-[#FFF2EC] dark:bg-[#1F1A1D] border border-[#EFE5E3] dark:border-[#2E272B] flex justify-between gap-2">
                  <div>
                    <div className="font-semibold">{f.question}</div>
                    <p className="opacity-80 mt-0.5">{f.answer}</p>
                  </div>
                  <button
                    type="button"
                    onClick={() =>
                      persistPublicConfig(
                        { ...pubDraft, faqs: pubDraft.faqs.filter((x) => x.id !== f.id) },
                        'FAQ removed.'
                      )
                    }
                    className="text-[#C4342D] shrink-0 cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              ))}
            </div>
          </div>
          </div>
        </div>
      )}

      {/* 4. MESSAGE TEMPLATES */}
      {section === 'templates' && (
        <div className="hq-card p-6 space-y-4 text-xs">
          <h3 className="font-heading text-lg">Telegram & Message Templates ({templates.length})</h3>
          <p className="text-[#6E6468]">Use placeholders: <code>{`{name}`}</code>, <code>{`{class}`}</code>, <code>{`{amount}`}</code>, <code>{`{dueDate}`}</code>, <code>{`{date}`}</code>, <code>{`{time}`}</code>.</p>
          <form onSubmit={handleSaveTemplate} className="space-y-2.5 p-4 rounded-2xl bg-[#FFF2EC] dark:bg-[#1F1A1D] border border-[#EFE5E3] dark:border-[#2E272B]">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
              <select value={tplCat} onChange={(e) => setTplCat(e.target.value as MessageTemplate['category'])} className="hq-input text-xs">
                {(['Welcome', 'Payment reminder', 'Missed class', 'Congratulations', 'Renewal', 'Custom'] as const).map((c) => (
                  <option key={c} value={c}>{c}</option>
                ))}
              </select>
              <input type="text" required placeholder="Template Title" value={tplTitle} onChange={(e) => setTplTitle(e.target.value)} className="hq-input text-xs sm:col-span-2" />
            </div>
            <textarea rows={3} required placeholder="Message body with {name}, {class}, {amount}..." value={tplBody} onChange={(e) => setTplBody(e.target.value)} className="hq-input text-xs" />
            <button type="submit" disabled={busy} className="hq-btn-primary text-xs">Save New Template</button>
          </form>

          <div className="space-y-2">
            {templates.map((t) => (
              <div key={t.id} className="p-3.5 rounded-xl border border-[#EFE5E3] dark:border-[#2E272B] flex justify-between gap-3">
                <div>
                  <div className="font-semibold">[{t.category}] {t.title}</div>
                  <p className="opacity-80 mt-1 whitespace-pre-wrap">{t.body}</p>
                </div>
                <button
                  type="button"
                  onClick={async () => {
                    if (isDemoSandbox) onDemoDeleteTemplate(t.id);
                    else await deleteMessageTemplate(t.id, actor);
                    onToast('Template deleted.');
                  }}
                  className="text-[#C4342D] shrink-0 cursor-pointer"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* 5. PRIVACY POLICY & TERMS */}
      {section === 'legal' && (
        <div className="hq-card p-6 space-y-4 text-xs">
          <h3 className="font-heading text-lg">Privacy Policy & Terms of Service</h3>
          <div>
            <label className="font-bold block mb-1">Privacy Policy</label>
            <textarea
              rows={7}
              value={pubDraft.privacyPolicy}
              onChange={(e) => setPubDraft({ ...pubDraft, privacyPolicy: e.target.value })}
              className="hq-input text-xs"
            />
          </div>
          <div>
            <label className="font-bold block mb-1">Terms of Service</label>
            <textarea
              rows={7}
              value={pubDraft.termsOfService}
              onChange={(e) => setPubDraft({ ...pubDraft, termsOfService: e.target.value })}
              className="hq-input text-xs"
            />
          </div>
          <button
            type="button"
            disabled={busy}
            onClick={() => persistPublicConfig(pubDraft, 'Privacy Policy & Terms updated!')}
            className="hq-btn-primary text-xs"
          >
            <Save className="w-4 h-4" />
            Save Legal Policies
          </button>
        </div>
      )}

      {/* 5B. AI USAGE LOG (WHO, WHEN, FEATURE) */}
      {section === 'ai_usage' && (
        <div className="hq-card p-6 space-y-4 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="font-heading text-lg flex items-center gap-2">
                <Sparkles className="w-5 h-5 text-[#8A1F31]" />
                AI Usage Log ({aiUsageEntries.length} calls)
              </h3>
              <p className="text-xs text-[#6E6468] dark:text-neutral-300 mt-0.5">
                Every AI Question Assistant, Quality Check, Draft Feedback, and AI Score Suggestion call is logged here with user, timestamp, and feature.
              </p>
            </div>
            <button
              type="button"
              onClick={() => {
                const stamp = new Date().toISOString().slice(0, 10);
                downloadBlob(
                  toCsv(aiUsageEntries as unknown as Record<string, unknown>[]),
                  `heinfinity-ai-usage-log-${stamp}.csv`,
                  'text/csv;charset=utf-8;'
                );
                onToast(`Exported AI Usage Log (${aiUsageEntries.length} rows).`);
              }}
              className="hq-btn-secondary text-xs"
            >
              <Download className="w-3.5 h-3.5" /> Export AI Usage CSV
            </button>
          </div>

          {aiUsageEntries.length === 0 ? (
            <div className="p-6 rounded-2xl border border-dashed border-[#DECFC9] text-center text-[#6E6468]">
              No AI calls logged yet. Generate questions with AI Question Assistant, run Quality Check, or generate Draft Feedback in Marking to see usage logs here.
            </div>
          ) : (
            <div className="overflow-x-auto rounded-2xl border border-[#EFE5E3] dark:border-[#2E272B]">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="bg-[#FCF8F7] dark:bg-[#181417] border-b border-[#EFE5E3] dark:border-[#2E272B]">
                    <th className="p-3 font-semibold">When</th>
                    <th className="p-3 font-semibold">Who</th>
                    <th className="p-3 font-semibold">Feature</th>
                    <th className="p-3 font-semibold">Details</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#EFE5E3] dark:divide-[#2E272B]">
                  {aiUsageEntries.map((log) => (
                    <tr key={log.id} className="hover:bg-[#FAF5F4] dark:hover:bg-white/5">
                      <td className="p-3 font-mono text-[11px] whitespace-nowrap">
                        {new Date(log.createdAt).toLocaleString()}
                      </td>
                      <td className="p-3 font-medium whitespace-nowrap">
                        {log.actorEmail || log.actorUid} ({log.actorRole})
                      </td>
                      <td className="p-3 font-semibold text-[#8A1F31] dark:text-[#FF9EB0] whitespace-nowrap">
                        {log.action.replace(/^AI_/, '').replace(/_/g, ' ')}
                      </td>
                      <td className="p-3 text-[#6E6468] dark:text-[#C4B9BD]">
                        {log.newValue || log.oldValue || '—'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* 6. FULL DATA EXPORTS (JSON BACKUP + CSV PER TABLE) */}
      {section === 'exports' && (
        <div className="hq-card p-6 space-y-5">
          <div>
            <h3 className="font-heading text-lg flex items-center gap-2">
              <Database className="w-5 h-5 text-[#8A1F31]" />
              Full School Data Exports (JSON Backup & CSV)
            </h3>
            <p className="text-xs text-[#6E6468] dark:text-neutral-300 mt-1">
              Download a complete portable backup of Heinfinity English anytime—zero lock-in.
            </p>
          </div>

          <div className="p-4 rounded-2xl bg-[#FFF6E0] dark:bg-[#B7791F]/15 border border-[#EFE5E3] dark:border-[#2E272B] flex flex-wrap items-center justify-between gap-3">
            <div>
              <div className="font-semibold text-sm">Complete Heinfinity English Snapshot (.JSON)</div>
              <div className="text-xs text-[#6E6468] dark:text-neutral-300">
                Includes students, enrollments, attendance, grades, invoices, payments, leads, payroll, and settings.
              </div>
            </div>
            <button type="button" onClick={handleExportFullJson} className="hq-btn-primary text-xs">
              <Download className="w-4 h-4" />
              Download Full JSON Backup
            </button>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-3">
            {Object.entries(csvTables).map(([tableName, rows]) => (
              <button
                key={tableName}
                type="button"
                onClick={() => handleExportCsv(tableName)}
                className="p-3.5 rounded-2xl bg-[#FFF2EC] dark:bg-[#1F1A1D] border border-[#EFE5E3] dark:border-[#2E272B] hover:border-[#8A1F31] text-left transition-colors cursor-pointer"
              >
                <div className="flex items-center justify-between">
                  <FileSpreadsheet className="w-4 h-4 text-[#8A1F31] dark:text-[#E0596F]" />
                  <span className="text-[11px] font-bold tabular-nums">{rows.length} rows</span>
                </div>
                <div className="font-semibold text-xs capitalize mt-2">{tableName} (.csv)</div>
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
};
