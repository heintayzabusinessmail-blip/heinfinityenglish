import React, { useEffect, useMemo, useState } from 'react';
import {
  BarChart3,
  Bell,
  BookOpen,
  CalendarCheck,
  CalendarDays,
  Check,
  ChevronDown,
  ChevronUp,
  ClipboardList,
  Flame,
  Globe,
  GraduationCap,
  HelpCircle,
  Home,
  Languages,
  LogOut,
  Megaphone,
  Moon,
  Receipt,
  Search,
  Shield,
  Sparkles,
  User,
} from 'lucide-react';
import {
  GuidesSettingsDoc,
  GuideStepConfig,
  UserGuideProgress,
  UserProfile,
} from '../types/hq';
import { getGuidesSettings, saveUserGuideProgress } from '../services/firestoreService';
import { getVisibleRoleSteps } from './InteractiveGuideWorkspace';
import { useTranslation } from '../i18n';

export type StudentGuideTabId =
  | 'guide'
  | 'overview'
  | 'practice'
  | 'lessons'
  | 'schedule'
  | 'work'
  | 'results'
  | 'grades'
  | 'attendance'
  | 'invoices'
  | 'comms'
  | 'profile';

interface StudentGuideTabSpec {
  id: StudentGuideTabId;
  navKey: string;
  pointKeys: string[];
  ordered?: boolean;
}

export const STUDENT_GUIDE_TABS: StudentGuideTabSpec[] = [
  { id: 'guide', navKey: 'nav.howToUse', pointKeys: ['p1', 'p2', 'p3'] },
  { id: 'overview', navKey: 'nav.home', pointKeys: ['p1', 'p2', 'p3', 'p4', 'p5'] },
  { id: 'practice', navKey: 'nav.practice', pointKeys: ['p1', 'p2', 'p3', 'p4', 'p5'] },
  { id: 'lessons', navKey: 'nav.lessons', pointKeys: ['p1', 'p2', 'p3', 'p4', 'p5'] },
  { id: 'schedule', navKey: 'nav.schedule', pointKeys: ['p1', 'p2', 'p3'] },
  { id: 'work', navKey: 'nav.homework', pointKeys: ['p1', 'p2', 'p3', 'p4', 'p5'], ordered: true },
  { id: 'results', navKey: 'nav.results', pointKeys: ['p1', 'p2', 'p3', 'p4'] },
  { id: 'grades', navKey: 'nav.certificates', pointKeys: ['p1', 'p2', 'p3'] },
  { id: 'attendance', navKey: 'nav.attendance', pointKeys: ['p1', 'p2', 'p3', 'p4'] },
  {
    id: 'invoices',
    navKey: 'nav.feesReceipts',
    pointKeys: ['p1', 'p2', 'p3', 'p4', 'p5'],
    ordered: true,
  },
  { id: 'comms', navKey: 'nav.messages', pointKeys: ['p1', 'p2', 'p3'] },
  { id: 'profile', navKey: 'nav.profile', pointKeys: ['p1', 'p2'] },
];

const WHICH_TAB_ORDER: StudentGuideTabId[] = [
  'overview',
  'lessons',
  'practice',
  'schedule',
  'work',
  'results',
  'grades',
  'attendance',
  'invoices',
  'comms',
];

const CLASS_DAY_KEYS = ['s1', 's2', 's3', 's4', 's5'] as const;

const LEGACY_HOMEWORK_HOWTO_KEY = 'hf_student_homework_howto_closed';

export function getStudentTabHelpStorageKey(studentId: string, tabId: StudentGuideTabId): string {
  const safeStudentId = (studentId || 'guest').trim() || 'guest';
  return `hf_student_tab_help_closed_${safeStudentId}_${tabId}`;
}

export function readStudentTabHelpOpen(
  studentId: string,
  tabId: StudentGuideTabId,
  storage?: Pick<Storage, 'getItem'> | null
): boolean {
  const store = storage ?? (typeof window !== 'undefined' ? window.localStorage : null);
  if (!store) return true;
  try {
    const key = getStudentTabHelpStorageKey(studentId, tabId);
    const val = store.getItem(key);
    if (val === '1') return false;
    if (val === '0') return true;
    if (tabId === 'work' && store.getItem(LEGACY_HOMEWORK_HOWTO_KEY) === '1') {
      return false;
    }
    return true;
  } catch {
    return true;
  }
}

export function writeStudentTabHelpOpen(
  studentId: string,
  tabId: StudentGuideTabId,
  isOpen: boolean,
  storage?: Pick<Storage, 'setItem'> | null
): void {
  const store = storage ?? (typeof window !== 'undefined' ? window.localStorage : null);
  if (!store) return;
  try {
    const key = getStudentTabHelpStorageKey(studentId, tabId);
    store.setItem(key, isOpen ? '0' : '1');
  } catch {
    // Ignore storage restrictions
  }
}

export function renderStudentTabIcon(
  tabId: StudentGuideTabId,
  className = 'w-[18px] h-[18px] shrink-0'
): React.ReactNode {
  switch (tabId) {
    case 'guide':
      return <Sparkles className={className} />;
    case 'overview':
      return <Home className={className} />;
    case 'practice':
      return <Flame className={className} />;
    case 'lessons':
      return <BookOpen className={className} />;
    case 'schedule':
      return <CalendarDays className={className} />;
    case 'work':
      return <ClipboardList className={className} />;
    case 'results':
      return <BarChart3 className={className} />;
    case 'grades':
      return <GraduationCap className={className} />;
    case 'attendance':
      return <CalendarCheck className={className} />;
    case 'invoices':
      return <Receipt className={className} />;
    case 'comms':
      return <Megaphone className={className} />;
    case 'profile':
      return <User className={className} />;
  }
}

export function resolveStudentStepTab(step: GuideStepConfig): StudentGuideTabId {
  if (step.id === 'stu_step_5') return 'results';
  switch (step.targetTab) {
    case 'profile':
      return 'profile';
    case 'overview':
      return 'overview';
    case 'practice':
      return 'practice';
    case 'lessons':
      return 'lessons';
    case 'schedule':
      return 'schedule';
    case 'work':
    case 'homework':
      return 'work';
    case 'results':
      return 'results';
    case 'grades':
      return 'grades';
    case 'attendance':
      return 'attendance';
    case 'fees':
    case 'invoices':
      return 'invoices';
    case 'messages':
    case 'comms':
      return 'comms';
    default:
      return 'overview';
  }
}

function getTabSpec(tabId: StudentGuideTabId): StudentGuideTabSpec | undefined {
  return STUDENT_GUIDE_TABS.find((tab) => tab.id === tabId);
}

interface StudentTabPointsListProps {
  tabId: StudentGuideTabId;
}

const StudentTabPointsList: React.FC<StudentTabPointsListProps> = ({ tabId }) => {
  const { t, lang } = useTranslation();
  const isMy = lang === 'my';
  const spec = getTabSpec(tabId);
  if (!spec) return null;

  const lineHeightClass = isMy ? 'leading-[1.7]' : 'leading-relaxed';

  if (spec.ordered) {
    return (
      <ol className={`space-y-2 text-sm text-[#1F1A1C] dark:text-[#F4EDEF] ${lineHeightClass}`}>
        {spec.pointKeys.map((pKey, idx) => (
          <li key={pKey} className="flex items-start gap-2.5 min-w-0">
            <span className="w-5 h-5 mt-0.5 rounded-full bg-[#FCF8F7] dark:bg-[#2A2226] border border-[#EFE5E3] dark:border-[#3A3135] text-xs font-semibold text-[#8A1F31] dark:text-[#FF9EB0] inline-flex items-center justify-center shrink-0 tabular-nums">
              {idx + 1}
            </span>
            <span className="min-w-0 break-words">
              {t(`studentGuide.tabs.${tabId}.${pKey}`)}
            </span>
          </li>
        ))}
      </ol>
    );
  }

  return (
    <ul className={`space-y-2 text-sm text-[#1F1A1C] dark:text-[#F4EDEF] ${lineHeightClass}`}>
      {spec.pointKeys.map((pKey) => (
        <li key={pKey} className="flex items-start gap-2.5 min-w-0">
          <span
            aria-hidden="true"
            className="w-1.5 h-1.5 rounded-full bg-[#8A1F31] dark:bg-[#E0596F] mt-2.5 shrink-0"
          />
          <span className="min-w-0 break-words">
            {t(`studentGuide.tabs.${tabId}.${pKey}`)}
          </span>
        </li>
      ))}
    </ul>
  );
};

// ==========================================
// PART 2: Per-Tab Collapsible Help Box
// ==========================================

interface StudentTabHelpBoxProps {
  studentId: string;
  tabId: StudentGuideTabId;
}

export const StudentTabHelpBox: React.FC<StudentTabHelpBoxProps> = ({
  studentId,
  tabId,
}) => {
  const { t, lang } = useTranslation();
  const isMy = lang === 'my';
  const [isOpen, setIsOpen] = useState<boolean>(() =>
    readStudentTabHelpOpen(studentId, tabId)
  );

  useEffect(() => {
    setIsOpen(readStudentTabHelpOpen(studentId, tabId));
  }, [studentId, tabId]);

  if (tabId === 'guide') return null;

  const panelId = `student-tab-help-panel-${tabId}`;

  const handleToggle = () => {
    setIsOpen((prev) => {
      const next = !prev;
      writeStudentTabHelpOpen(studentId, tabId, next);
      return next;
    });
  };

  return (
    <section
      aria-label={t('studentGuide.helpBoxToggle')}
      className="rounded-xl border border-[#EFE5E3] dark:border-[#2E272B] bg-white dark:bg-[#1F1A1D] overflow-hidden min-w-0"
    >
      <button
        type="button"
        onClick={handleToggle}
        aria-expanded={isOpen}
        aria-controls={panelId}
        className="w-full min-h-[44px] px-4 sm:px-5 py-2.5 flex items-center justify-between gap-3 text-left hover:bg-[#FCF8F7] dark:hover:bg-white/5 transition-colors cursor-pointer"
      >
        <span className="flex items-center gap-2.5 min-w-0">
          <HelpCircle className="w-4 h-4 text-[#8A1F31] dark:text-[#FF9EB0] shrink-0" />
          <span
            className={`text-sm font-semibold text-[#1F1A1C] dark:text-[#F4EDEF] break-words ${
              isMy ? 'leading-[1.7]' : 'leading-snug'
            }`}
          >
            {t('studentGuide.helpBoxToggle')}
          </span>
        </span>
        <span className="inline-flex items-center gap-1 text-xs font-medium text-[#6E6468] dark:text-[#A89CA0] shrink-0">
          <span>{isOpen ? t('studentGuide.hideLabel') : t('studentGuide.showLabel')}</span>
          {isOpen ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
        </span>
      </button>

      {isOpen && (
        <div
          id={panelId}
          className="px-4 sm:px-5 py-4 border-t border-[#EFE5E3] dark:border-[#2E272B] bg-[#FCF8F7] dark:bg-[#181417]"
        >
          <StudentTabPointsList tabId={tabId} />
        </div>
      )}
    </section>
  );
};

// ==========================================
// PART 1: Student "How to use" Page
// ==========================================

interface StudentHowToUsePageProps {
  profile: UserProfile | null;
  customGuides?: GuidesSettingsDoc | null;
  onOpenTab: (tabId: StudentGuideTabId) => void;
  onProgressUpdated?: (nextProgress: UserGuideProgress) => void;
}

export const StudentHowToUsePage: React.FC<StudentHowToUsePageProps> = ({
  profile,
  customGuides: externalGuides,
  onOpenTab,
  onProgressUpdated,
}) => {
  const { t, lang } = useTranslation();
  const isMy = lang === 'my';
  const bodyLeading = isMy ? 'leading-[1.7]' : 'leading-relaxed';

  const [loadedGuides, setLoadedGuides] = useState<GuidesSettingsDoc | null>(
    externalGuides || null
  );

  useEffect(() => {
    if (externalGuides) {
      setLoadedGuides(externalGuides);
      return;
    }
    let mounted = true;
    getGuidesSettings().then((doc) => {
      if (mounted && doc) setLoadedGuides(doc);
    });
    return () => {
      mounted = false;
    };
  }, [externalGuides]);

  const steps = useMemo(
    () => getVisibleRoleSteps('student', loadedGuides),
    [loadedGuides]
  );

  const [completedIds, setCompletedIds] = useState<string[]>(
    profile?.guideProgress?.completedStepIds || []
  );
  const [savingStepId, setSavingStepId] = useState<string | null>(null);

  useEffect(() => {
    if (profile?.guideProgress?.completedStepIds) {
      setCompletedIds(profile.guideProgress.completedStepIds);
    }
  }, [profile?.guideProgress?.completedStepIds]);

  // Part 1D: all closed at first except the first tab ('guide')
  const [openTabs, setOpenTabs] = useState<Record<StudentGuideTabId, boolean>>(() => {
    const initial = {} as Record<StudentGuideTabId, boolean>;
    STUDENT_GUIDE_TABS.forEach((tab, idx) => {
      initial[tab.id] = idx === 0;
    });
    return initial;
  });

  const completedSet = useMemo(() => new Set(completedIds), [completedIds]);
  const completedCount = useMemo(
    () => steps.filter((s) => completedSet.has(s.id)).length,
    [steps, completedSet]
  );
  const totalSteps = steps.length;

  const handleToggleStep = async (stepId: string) => {
    const exists = completedSet.has(stepId);
    const nextIds = exists
      ? completedIds.filter((id) => id !== stepId)
      : Array.from(new Set([...completedIds, stepId]));

    const finished = steps.length > 0 && steps.every((s) => nextIds.includes(s.id));
    const nextProgress: UserGuideProgress = {
      ...(profile?.guideProgress || {}),
      completedStepIds: nextIds,
      tourFinished: finished || Boolean(profile?.guideProgress?.tourFinished),
      updatedAt: new Date().toISOString(),
    };

    setCompletedIds(nextIds);
    onProgressUpdated?.(nextProgress);

    if (profile?.uid && !profile.uid.startsWith('demo_')) {
      setSavingStepId(stepId);
      try {
        await saveUserGuideProgress(profile.uid, nextProgress);
      } finally {
        setSavingStepId(null);
      }
    }
  };

  const toggleTabAccordion = (tabId: StudentGuideTabId) => {
    setOpenTabs((prev) => ({ ...prev, [tabId]: !prev[tabId] }));
  };

  const globalButtonRows = [
    {
      key: 'search',
      icon: <Search className="w-4 h-4 text-[#8A1F31] dark:text-[#FF9EB0] shrink-0" />,
      label: t('studentGuide.buttons.searchLabel'),
      desc: t('studentGuide.buttons.searchDesc'),
    },
    {
      key: 'lang',
      icon: <Languages className="w-4 h-4 text-[#8A1F31] dark:text-[#FF9EB0] shrink-0" />,
      label: t('studentGuide.buttons.langLabel'),
      desc: t('studentGuide.buttons.langDesc'),
    },
    {
      key: 'time',
      icon: <Globe className="w-4 h-4 text-[#8A1F31] dark:text-[#FF9EB0] shrink-0" />,
      label: t('studentGuide.buttons.timeLabel'),
      desc: t('studentGuide.buttons.timeDesc'),
    },
    {
      key: 'bell',
      icon: <Bell className="w-4 h-4 text-[#8A1F31] dark:text-[#FF9EB0] shrink-0" />,
      label: t('studentGuide.buttons.bellLabel'),
      desc: t('studentGuide.buttons.bellDesc'),
    },
    {
      key: 'dark',
      icon: <Moon className="w-4 h-4 text-[#8A1F31] dark:text-[#FF9EB0] shrink-0" />,
      label: t('studentGuide.buttons.darkLabel'),
      desc: t('studentGuide.buttons.darkDesc'),
    },
    {
      key: 'help',
      icon: <HelpCircle className="w-4 h-4 text-[#8A1F31] dark:text-[#FF9EB0] shrink-0" />,
      label: t('studentGuide.buttons.helpLabel'),
      desc: t('studentGuide.buttons.helpDesc'),
    },
    {
      key: 'signOut',
      icon: <LogOut className="w-4 h-4 text-[#8A1F31] dark:text-[#FF9EB0] shrink-0" />,
      label: t('studentGuide.buttons.signOutLabel'),
      desc: t('studentGuide.buttons.signOutDesc'),
    },
  ];

  return (
    <div className="space-y-6 min-w-0">
      {/* A. "Start here" checklist (preserves existing 7 step IDs & saved progress) */}
      <section className="rounded-xl border border-[#EFE5E3] dark:border-[#2E272B] bg-white dark:bg-[#1F1A1D] p-4 sm:p-6 space-y-4 min-w-0">
        <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-[#EFE5E3] dark:border-[#2E272B]">
          <h2
            className={`text-base sm:text-lg font-semibold text-[#1F1A1C] dark:text-[#F4EDEF] ${
              isMy ? 'leading-[1.7]' : 'leading-snug'
            }`}
          >
            {t('studentGuide.sections.startHere')}
          </h2>
          <span className="text-sm font-semibold tabular-nums text-[#8A1F31] dark:text-[#FF9EB0]">
            {completedCount}/{totalSteps}
          </span>
        </div>

        <ol className="divide-y divide-[#EFE5E3] dark:divide-[#2E272B]">
          {steps.map((step, idx) => {
            const isDone = completedSet.has(step.id);
            const targetTab = resolveStudentStepTab(step);
            const titleText = isMy ? step.titleMy : step.titleEn;
            const descText = isMy ? step.descriptionMy : step.descriptionEn;
            const targetSpec = getTabSpec(targetTab);
            const targetTabLabel = targetSpec ? t(targetSpec.navKey) : t('studentGuide.openBtn');

            return (
              <li
                key={step.id}
                className="py-3 first:pt-1 last:pb-1 flex flex-col sm:flex-row sm:items-center justify-between gap-3 min-w-0"
              >
                <div className="flex items-start gap-3 min-w-0 flex-1">
                  <button
                    type="button"
                    onClick={() => void handleToggleStep(step.id)}
                    disabled={savingStepId === step.id}
                    aria-pressed={isDone}
                    aria-label={
                      isDone
                        ? `${t('studentGuide.markNotDoneAria')}: ${titleText}`
                        : `${t('studentGuide.markDoneAria')}: ${titleText}`
                    }
                    className="min-w-[44px] min-h-[44px] -ml-2 -my-1.5 inline-flex items-center justify-center rounded-lg hover:bg-[#FCF8F7] dark:hover:bg-white/5 cursor-pointer shrink-0"
                  >
                    <span
                      className={`w-6 h-6 rounded-md border flex items-center justify-center transition-colors ${
                        isDone
                          ? 'bg-[#8A1F31] border-[#8A1F31] text-white'
                          : 'bg-white dark:bg-[#181417] border-[#D7C9C6] dark:border-[#4A3F44] text-transparent'
                      }`}
                    >
                      <Check className="w-4 h-4" strokeWidth={2.5} />
                    </span>
                  </button>

                  <div className="min-w-0 flex-1">
                    <div
                      className={`text-sm font-semibold break-words ${
                        isDone
                          ? 'line-through text-[#6E6468] dark:text-[#A89CA0]'
                          : 'text-[#1F1A1C] dark:text-[#F4EDEF]'
                      } ${bodyLeading}`}
                    >
                      <span className="tabular-nums mr-1.5 text-[#6E6468] dark:text-[#A89CA0]">
                        {idx + 1}.
                      </span>
                      {titleText}
                    </div>
                    <p
                      className={`text-xs sm:text-sm text-[#6E6468] dark:text-[#A89CA0] mt-0.5 break-words ${bodyLeading}`}
                    >
                      {descText}
                    </p>
                  </div>
                </div>

                <div className="shrink-0 pl-10 sm:pl-0">
                  <button
                    type="button"
                    onClick={() => onOpenTab(targetTab)}
                    className="min-h-[44px] px-4 py-2 rounded-xl border border-[#EFE5E3] dark:border-[#3A3135] bg-[#FCF8F7] dark:bg-[#181417] hover:border-[#8A1F31] text-xs sm:text-sm font-semibold text-[#8A1F31] dark:text-[#FF9EB0] inline-flex items-center justify-center gap-1.5 cursor-pointer w-full sm:w-auto"
                  >
                    <span>
                      {t('studentGuide.openBtn')} · {targetTabLabel}
                    </span>
                  </button>
                </div>
              </li>
            );
          })}
        </ol>
      </section>

      {/* B. "Which tab do I need?" */}
      <section className="rounded-xl border border-[#EFE5E3] dark:border-[#2E272B] bg-white dark:bg-[#1F1A1D] p-4 sm:p-6 space-y-4 min-w-0">
        <h2
          className={`text-base sm:text-lg font-semibold text-[#1F1A1C] dark:text-[#F4EDEF] pb-3 border-b border-[#EFE5E3] dark:border-[#2E272B] ${
            isMy ? 'leading-[1.7]' : 'leading-snug'
          }`}
        >
          {t('studentGuide.sections.whichTab')}
        </h2>

        <ul className="divide-y divide-[#EFE5E3] dark:divide-[#2E272B]">
          {WHICH_TAB_ORDER.map((tabId) => {
            const spec = getTabSpec(tabId);
            if (!spec) return null;
            const tabLabel = t(spec.navKey);
            return (
              <li
                key={tabId}
                className="py-2.5 first:pt-0 last:pb-0 flex items-center justify-between gap-3 min-w-0"
              >
                <div className="min-w-0 flex-1">
                  <div
                    className={`text-sm font-medium text-[#1F1A1C] dark:text-[#F4EDEF] break-words ${bodyLeading}`}
                  >
                    {t(`studentGuide.whichTab.${tabId}`)}
                  </div>
                  <div className="inline-flex items-center gap-1.5 text-xs text-[#6E6468] dark:text-[#A89CA0] mt-0.5">
                    <span className="text-[#8A1F31] dark:text-[#FF9EB0]">
                      {renderStudentTabIcon(tabId, 'w-3.5 h-3.5 shrink-0')}
                    </span>
                    <span className="break-words">{tabLabel}</span>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => onOpenTab(tabId)}
                  className="min-h-[44px] px-4 py-2 rounded-xl bg-[#8A1F31] hover:bg-[#701827] text-white text-xs sm:text-sm font-semibold inline-flex items-center justify-center shrink-0 cursor-pointer"
                >
                  {t('studentGuide.openBtn')}
                </button>
              </li>
            );
          })}
        </ul>
      </section>

      {/* C. "What to do on a class day" */}
      <section className="rounded-xl border border-[#EFE5E3] dark:border-[#2E272B] bg-white dark:bg-[#1F1A1D] p-4 sm:p-6 space-y-4 min-w-0">
        <h2
          className={`text-base sm:text-lg font-semibold text-[#1F1A1C] dark:text-[#F4EDEF] pb-3 border-b border-[#EFE5E3] dark:border-[#2E272B] ${
            isMy ? 'leading-[1.7]' : 'leading-snug'
          }`}
        >
          {t('studentGuide.sections.classDay')}
        </h2>

        <ol className={`space-y-3 text-sm text-[#1F1A1C] dark:text-[#F4EDEF] ${bodyLeading}`}>
          {CLASS_DAY_KEYS.map((key, idx) => (
            <li key={key} className="flex items-start gap-3 min-w-0">
              <span className="w-6 h-6 mt-0.5 rounded-full bg-[#FCF8F7] dark:bg-[#2A2226] border border-[#EFE5E3] dark:border-[#3A3135] text-xs font-semibold text-[#8A1F31] dark:text-[#FF9EB0] inline-flex items-center justify-center shrink-0 tabular-nums">
                {idx + 1}
              </span>
              <span className="min-w-0 break-words">{t(`studentGuide.classDay.${key}`)}</span>
            </li>
          ))}
        </ol>
      </section>

      {/* D. "Every tab explained" — exact sidebar order & icons, first open by default */}
      <section className="rounded-xl border border-[#EFE5E3] dark:border-[#2E272B] bg-white dark:bg-[#1F1A1D] p-4 sm:p-6 space-y-4 min-w-0">
        <h2
          className={`text-base sm:text-lg font-semibold text-[#1F1A1C] dark:text-[#F4EDEF] pb-3 border-b border-[#EFE5E3] dark:border-[#2E272B] ${
            isMy ? 'leading-[1.7]' : 'leading-snug'
          }`}
        >
          {t('studentGuide.sections.everyTab')}
        </h2>

        <div className="divide-y divide-[#EFE5E3] dark:divide-[#2E272B] border border-[#EFE5E3] dark:border-[#2E272B] rounded-xl overflow-hidden">
          {STUDENT_GUIDE_TABS.map((tab) => {
            const isOpen = Boolean(openTabs[tab.id]);
            const panelId = `guide-tab-panel-${tab.id}`;
            const tabLabel = t(tab.navKey);

            return (
              <div key={tab.id} className="bg-white dark:bg-[#1F1A1D] min-w-0">
                <button
                  type="button"
                  onClick={() => toggleTabAccordion(tab.id)}
                  aria-expanded={isOpen}
                  aria-controls={panelId}
                  className={`w-full min-h-[48px] px-4 py-3 flex items-center justify-between gap-3 text-left transition-colors cursor-pointer ${
                    isOpen
                      ? 'bg-[#FCF8F7] dark:bg-[#251E22]'
                      : 'hover:bg-[#FCF8F7] dark:hover:bg-white/5'
                  }`}
                >
                  <span className="flex items-center gap-3 min-w-0">
                    <span
                      className={
                        isOpen
                          ? 'text-[#8A1F31] dark:text-[#FF9EB0]'
                          : 'text-[#6E6468] dark:text-[#A89CA0]'
                      }
                    >
                      {renderStudentTabIcon(tab.id)}
                    </span>
                    <span
                      className={`text-sm font-semibold break-words ${
                        isOpen
                          ? 'text-[#8A1F31] dark:text-[#FF9EB0]'
                          : 'text-[#1F1A1C] dark:text-[#F4EDEF]'
                      } ${isMy ? 'leading-[1.7]' : 'leading-snug'}`}
                    >
                      {tabLabel}
                    </span>
                  </span>
                  {isOpen ? (
                    <ChevronUp className="w-4 h-4 text-[#6E6468] dark:text-[#A89CA0] shrink-0" />
                  ) : (
                    <ChevronDown className="w-4 h-4 text-[#6E6468] dark:text-[#A89CA0] shrink-0" />
                  )}
                </button>

                {isOpen && (
                  <div
                    id={panelId}
                    className="px-4 sm:px-5 py-4 border-t border-[#EFE5E3] dark:border-[#2E272B] bg-[#FCF8F7] dark:bg-[#181417] space-y-4"
                  >
                    <StudentTabPointsList tabId={tab.id} />
                    <div>
                      <button
                        type="button"
                        onClick={() => {
                          if (tab.id === 'guide') {
                            window.scrollTo({ top: 0, behavior: 'smooth' });
                          } else {
                            onOpenTab(tab.id);
                          }
                        }}
                        className="min-h-[44px] px-4 py-2 rounded-xl bg-[#8A1F31] hover:bg-[#701827] text-white text-xs sm:text-sm font-semibold inline-flex items-center justify-center cursor-pointer"
                      >
                        {t('studentGuide.openThisTabBtn')}
                      </button>
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </section>

      {/* E. "Buttons on every page" and "Your privacy" */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 min-w-0">
        <section className="rounded-xl border border-[#EFE5E3] dark:border-[#2E272B] bg-white dark:bg-[#1F1A1D] p-4 sm:p-6 space-y-4 min-w-0">
          <h2
            className={`text-base sm:text-lg font-semibold text-[#1F1A1C] dark:text-[#F4EDEF] pb-3 border-b border-[#EFE5E3] dark:border-[#2E272B] ${
              isMy ? 'leading-[1.7]' : 'leading-snug'
            }`}
          >
            {t('studentGuide.sections.buttonsEveryPage')}
          </h2>

          <ul className="divide-y divide-[#EFE5E3] dark:divide-[#2E272B]">
            {globalButtonRows.map((row) => (
              <li key={row.key} className="py-2.5 first:pt-0 last:pb-0 flex items-start gap-3 min-w-0">
                <span className="mt-1">{row.icon}</span>
                <div className="min-w-0 flex-1">
                  <div className="text-sm font-semibold text-[#1F1A1C] dark:text-[#F4EDEF] break-words">
                    {row.label}
                  </div>
                  <p
                    className={`text-xs sm:text-sm text-[#6E6468] dark:text-[#A89CA0] break-words ${bodyLeading}`}
                  >
                    {row.desc}
                  </p>
                </div>
              </li>
            ))}
          </ul>
        </section>

        <section className="rounded-xl border border-[#EFE5E3] dark:border-[#2E272B] bg-white dark:bg-[#1F1A1D] p-4 sm:p-6 space-y-4 min-w-0">
          <div className="flex items-center gap-2 pb-3 border-b border-[#EFE5E3] dark:border-[#2E272B]">
            <Shield className="w-5 h-5 text-[#8A1F31] dark:text-[#FF9EB0] shrink-0" />
            <h2
              className={`text-base sm:text-lg font-semibold text-[#1F1A1C] dark:text-[#F4EDEF] ${
                isMy ? 'leading-[1.7]' : 'leading-snug'
              }`}
            >
              {t('studentGuide.sections.yourPrivacy')}
            </h2>
          </div>

          <p className={`text-sm text-[#1F1A1C] dark:text-[#F4EDEF] break-words ${bodyLeading}`}>
            {t('studentGuide.privacyBody')}
          </p>
        </section>
      </div>
    </div>
  );
};
