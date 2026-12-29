import React, { useEffect, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { collection, limit, onSnapshot, query, where } from 'firebase/firestore';
import {
  Bell,
  BookOpen,
  CheckCheck,
  ChevronUp,
  Clock,
  Eye,
  Globe,
  GraduationCap,
  HelpCircle,
  LogOut,
  Menu,
  Moon,
  Search,
  Shield,
  Sun,
  X,
} from 'lucide-react';
import { db, isFirestoreQuotaError } from '../firebase/config';
import {
  estimateSnapshotReadUnits,
  getSessionSafetyBrakeInfo,
  isAutomaticFirestorePaused,
  markQuotaExceeded,
  recordSessionReadUnits,
  setCurrentUsagePageName,
  subscribeSafetyBrake,
} from '../utils/firestoreQuotaGuard';
import { useAuth, PreviewRole } from '../context/AuthContext';
import { markNotificationRead } from '../services/firestoreService';
import { AppNotification } from '../types/hq';
import { TEACHER_HEIN_AVATAR } from '../utils/myanmar';
import {
  countryCodeToFlag,
  getCityLabelForTimeZone,
  getTimeZoneOffsetSummary,
} from '../utils/worldTime';
import { GlobalSearchItem, GlobalSearchModal } from './GlobalSearchModal';
import { PageHelpDrawer, PageHelpSection } from './UxPrimitives';
import { FirstSignInTimeZoneBanner, ProfileTimeZoneModal } from './WorldTimeComponents';
import { LanguageSwitch } from './LanguageSwitch';
import { getSeasonalThemeState } from '../config/seasonalTheme';
import {
  PageTitleSprig,
  PineWreathRing,
  SidebarBulbGarland,
  SidebarPineTree,
} from './seasonal/SeasonalBulbsAndDetails';

interface NavItem {
  label: string;
  to: string;
}

export interface SidebarNavItem {
  id: string;
  label: string;
  icon: React.ReactNode;
  active?: boolean;
  badge?: number | string;
  onClick?: () => void;
  to?: string;
}

export interface SidebarNavGroup {
  title: string;
  items: SidebarNavItem[];
}

export interface PageHeaderConfig {
  title: string;
  summary: string;
  primaryAction?: React.ReactNode;
}

export interface NotificationBannerAction {
  label: string;
  onClick: () => void;
}

export interface NotificationBannerConfig {
  id: string;
  count: number;
  title: string;
  detail: string;
  timeLabel?: string;
  actions?: NotificationBannerAction[];
}

export interface MobileBottomTab {
  id: string;
  label: string;
  icon: React.ReactNode;
  active: boolean;
  onClick: () => void;
  badge?: number;
}

export interface PageHelpConfig {
  pageTitle: string;
  summary: string;
  steps: PageHelpSection[];
}

function getDefaultHelpForPath(pathname: string): PageHelpConfig {
  if (pathname.startsWith('/admin')) {
    return {
      pageTitle: 'Owner & Admin Workspace',
      summary:
        'Manage your entire school in one place — classes, teachers, students, grades, Myanmar payments, and full manual edits.',
      steps: [
        {
          heading: 'Create classes step-by-step',
          body: 'Open Classes from the sidebar and click "+ New class" to launch the 6-step wizard with calendar preview and autosave.',
        },
        {
          heading: 'Edit anything by hand',
          body: 'Open Manual Control / Trash to click-to-edit any cell inline, run bulk edits, inspect Version History, or restore deleted items from 30-day Trash.',
        },
        {
          heading: 'Find anything fast',
          body: 'Use the Search button in the sidebar (or press Ctrl+K / Cmd+K) to jump straight to any student, class, lesson, quiz, or invoice.',
        },
      ],
    };
  }
  if (pathname.startsWith('/teach')) {
    return {
      pageTitle: 'Teacher Workspace',
      summary:
        'Teach your assigned classes, take attendance, mark homework with your Comment Bank, and preview student views.',
      steps: [
        {
          heading: 'Fast marking with #shortcuts',
          body: 'Inside the Marking Queue, click any Comment Bank chip or type # (like #tense or #fluency) inside feedback to insert saved comments.',
        },
        {
          heading: 'Preview as student',
          body: 'Click "Preview as student" on any class, lesson, or quiz to verify what your learners see before class.',
        },
        {
          heading: 'Mobile friendly',
          body: 'On your phone, use the bottom bar to switch between Today, Classes, Marking, and Homework with one tap.',
        },
      ],
    };
  }
  if (pathname.startsWith('/app')) {
    return {
      pageTitle: 'Student Home',
      summary:
        'Join your live classes, open lessons, complete homework, practise quizzes, check your scores, and upload your KBZPay or WavePay payment slip.',
      steps: [
        {
          heading: 'Join your live class',
          body: 'Tap "Join live class" on your Home page. Your attendance is marked automatically.',
        },
        {
          heading: 'Do your homework & practice quizzes',
          body: 'Open Homework to read What to do, submit your work, and read teacher feedback. Visit Practice & Quizzes for auto-marked lesson quizzes.',
        },
        {
          heading: 'Pay fees and get receipts',
          body: 'Open Fees & receipts to upload your transfer slip and download your official receipt.',
        },
      ],
    };
  }
  return {
    pageTitle: 'Heinfinity English',
    summary:
      'See our English courses, take a free 10-minute level test, book a free trial class, or sign in with Google.',
    steps: [
      {
        heading: 'Find your English level',
        body: 'Take the free level test to see which level (Beginner A1 to Advanced C1) fits you best.',
      },
      {
        heading: 'Book a free trial class',
        body: 'Choose a Myanmar Time (MMT) slot to meet Teacher Hein or one of our teachers.',
      },
      {
        heading: 'Already a student or teacher?',
        body: 'Click "Sign in with Google" at the top right to open your classes.',
      },
    ],
  };
}

export const Layout: React.FC<{
  children: React.ReactNode;
  portalTitle?: string;
  portalSubtitle?: string;
  navItems?: NavItem[];
  sidebarGroups?: SidebarNavGroup[];
  pageHeader?: PageHeaderConfig;
  notificationBanner?: NotificationBannerConfig | null;
  searchItems?: GlobalSearchItem[];
  pageHelp?: PageHelpConfig;
  mobileBottomTabs?: MobileBottomTab[];
  onOpenMobileDrawerRef?: (fn: () => void) => void;
  fullWidth?: boolean;
  topBarExtra?: React.ReactNode;
  onOpenGuide?: () => void;
  seasonalMode?: 'none' | 'student_home' | 'student_other' | 'staff';
}> = ({
  children,
  portalSubtitle,
  navItems = [],
  sidebarGroups,
  pageHeader,
  notificationBanner,
  searchItems,
  pageHelp,
  mobileBottomTabs,
  onOpenMobileDrawerRef,
  fullWidth = false,
  topBarExtra,
  onOpenGuide,
  seasonalMode = 'none',
}) => {
  const {
    firebaseUser,
    profile,
    effectiveProfile,
    effectiveRole,
    loading,
    isDemoSandbox,
    demoData,
    setDemoData,
    previewRole,
    setPreviewRole,
    ownerViewMode,
    setOwnerViewMode,
    exitDemoSandbox,
    logout,
    darkMode,
    toggleDarkMode,
    minutesUntilAutoLogout,
    signInWithGoogle,
    userTimeZone,
    updateMyTimeZone,
  } = useAuth();

  const [mobileDrawerOpen, setMobileDrawerOpen] = useState(false);
  const [userMenuOpen, setUserMenuOpen] = useState(false);
  const [bellOpen, setBellOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [helpOpen, setHelpOpen] = useState(false);
  const [tzModalOpen, setTzModalOpen] = useState(false);
  const [dismissedBannerId, setDismissedBannerId] = useState<string | null>(null);
  const [liveNotifications, setLiveNotifications] = useState<AppNotification[]>([]);
  const [safetyBrake, setSafetyBrake] = useState(() => getSessionSafetyBrakeInfo());
  const [pendingSignInRedirect, setPendingSignInRedirect] = useState(false);
  const location = useLocation();
  const navigate = useNavigate();
  const { t } = useTranslation();

  useEffect(() => {
    setSafetyBrake(getSessionSafetyBrakeInfo());
    return subscribeSafetyBrake((info) => setSafetyBrake(info));
  }, []);

  useEffect(() => {
    const label = pageHeader?.title || location.pathname || 'App';
    setCurrentUsagePageName(label);
  }, [pageHeader?.title, location.pathname]);

  const publicNavItems: NavItem[] = [
    { label: t('nav.courses'), to: '/' },
    { label: t('nav.freeLevelTest'), to: '/placement' },
    { label: t('nav.freeTrial'), to: '/trial' },
    { label: t('nav.joinClass'), to: '/enroll' },
    { label: t('nav.help'), to: '/guide' },
  ];

  useEffect(() => {
    if (!pendingSignInRedirect || loading || !effectiveProfile || !effectiveRole || isDemoSandbox) {
      return;
    }
    setPendingSignInRedirect(false);
    const target =
      effectiveRole === 'owner'
        ? ownerViewMode === 'teacher'
          ? '/teach'
          : '/admin'
        : effectiveRole === 'admin'
          ? '/admin'
          : effectiveRole === 'teacher'
            ? '/teach'
            : effectiveRole === 'student' || effectiveRole === 'guardian'
              ? '/app'
              : '/pending';
    navigate(target, { replace: true });
  }, [
    pendingSignInRedirect,
    loading,
    effectiveProfile,
    effectiveRole,
    isDemoSandbox,
    ownerViewMode,
    navigate,
  ]);

  useEffect(() => {
    if (onOpenMobileDrawerRef) {
      onOpenMobileDrawerRef(() => setMobileDrawerOpen(true));
    }
  }, [onOpenMobileDrawerRef]);

  // Global Ctrl+K / Cmd+K shortcut for search
  useEffect(() => {
    if (!searchItems || searchItems.length === 0) return;
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setSearchOpen((v) => !v);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [searchItems]);

  const resolvedHelp = pageHelp || getDefaultHelpForPath(location.pathname);
  const useSidebarShell = Boolean(sidebarGroups && sidebarGroups.length > 0);
  const effectiveNavItems =
    navItems.length > 0 ? navItems : !effectiveProfile ? publicNavItems : [];
  const canUseRoleSwitcher = isDemoSandbox || profile?.role === 'owner';
  const isRealOrDemoOwner =
    profile?.role === 'owner' || (isDemoSandbox && (previewRole === 'owner' || previewRole === 'none' || previewRole === 'teacher'));

  const isInTeacherView =
    location.pathname.startsWith('/teach') ||
    (profile?.role === 'owner' && !location.pathname.startsWith('/admin') && ownerViewMode === 'teacher');

  const handleSelectOwnerOrTeacherView = (mode: 'owner' | 'teacher') => {
    setOwnerViewMode(mode);
    if (isDemoSandbox) {
      setPreviewRole(mode === 'teacher' ? 'teacher' : 'owner');
    } else {
      setPreviewRole('none');
    }
    setUserMenuOpen(false);
    setMobileDrawerOpen(false);
    navigate(mode === 'teacher' ? '/teach' : '/admin');
  };

  // Sync ownerViewMode when Owner navigates directly to /admin or /teach
  useEffect(() => {
    if (profile?.role !== 'owner') return;
    if (location.pathname.startsWith('/teach') && ownerViewMode !== 'teacher') {
      setOwnerViewMode('teacher');
    } else if (location.pathname.startsWith('/admin') && ownerViewMode !== 'owner') {
      setOwnerViewMode('owner');
    }
  }, [location.pathname, ownerViewMode, profile?.role, setOwnerViewMode]);

  const renderOwnerTeacherViewSwitch = (compact = false) => {
    if (!isRealOrDemoOwner) return null;
    const activeMode: 'owner' | 'teacher' = location.pathname.startsWith('/teach')
      ? 'teacher'
      : location.pathname.startsWith('/admin')
        ? 'owner'
        : ownerViewMode;

    return (
      <div
        role="group"
        aria-label="Switch between Owner view and Teacher view"
        className={`inline-flex items-center rounded-xl border border-[#8A1F31]/25 bg-white dark:bg-[#1F1A1D] p-1 shadow-xs ${
          compact ? 'text-[11px]' : 'text-xs'
        }`}
      >
        <button
          type="button"
          onClick={() => handleSelectOwnerOrTeacherView('owner')}
          className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 font-semibold transition-colors cursor-pointer ${
            activeMode === 'owner'
              ? 'bg-[#8A1F31] text-white shadow-xs'
              : 'text-[#5C5256] dark:text-[#D5CBD0] hover:text-[#1F1A1C] dark:hover:text-white'
          }`}
        >
          <Shield className="w-3.5 h-3.5 shrink-0" />
          <span>{t('nav.ownerView')}</span>
        </button>
        <button
          type="button"
          onClick={() => handleSelectOwnerOrTeacherView('teacher')}
          className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 font-semibold transition-colors cursor-pointer ${
            activeMode === 'teacher'
              ? 'bg-[#8A1F31] text-white shadow-xs'
              : 'text-[#5C5256] dark:text-[#D5CBD0] hover:text-[#1F1A1C] dark:hover:text-white'
          }`}
        >
          <BookOpen className="w-3.5 h-3.5 shrink-0" />
          <span>{t('nav.teacherView')}</span>
        </button>
      </div>
    );
  };

  // Live Notification Centre listener (strictly scoped to recipientUid == effectiveProfile.uid, bounded to 50)
  // Unsubscribes immediately if the 10-minute session safety brake trips.
  useEffect(() => {
    if (!effectiveProfile?.uid || isDemoSandbox || isAutomaticFirestorePaused() || safetyBrake.tripped) {
      if (!effectiveProfile?.uid || isDemoSandbox) {
        setLiveNotifications([]);
      }
      return;
    }
    const q = query(
      collection(db, 'notifications'),
      where('recipientUid', '==', effectiveProfile.uid),
      limit(50)
    );
    const unsub = onSnapshot(
      q,
      (snap) => {
        recordSessionReadUnits(estimateSnapshotReadUnits(snap), 'notifications:live');
        const list = snap.docs
          .map((d) => d.data() as AppNotification)
          .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
        setLiveNotifications(list);
      },
      (err) => {
        if (isFirestoreQuotaError(err)) {
          markQuotaExceeded();
        }
      }
    );
    return () => unsub();
  }, [effectiveProfile?.uid, isDemoSandbox, safetyBrake.tripped]);

  const notifications: AppNotification[] = effectiveProfile
    ? isDemoSandbox
      ? (demoData.notifications || [])
          .filter((n) => n.recipientUid === effectiveProfile.uid)
          .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      : liveNotifications
    : [];

  const unreadCount = notifications.filter((n) => !n.read).length;

  const handleMarkRead = async (notif: AppNotification) => {
    if (notif.read) return;
    if (isDemoSandbox) {
      setDemoData((prev) => ({
        ...prev,
        notifications: (prev.notifications || []).map((n) =>
          n.id === notif.id ? { ...n, read: true } : n
        ),
      }));
    } else {
      try {
        await markNotificationRead(notif.id);
      } catch {
        // non-blocking
      }
    }
  };

  const handleMarkAllRead = async () => {
    const unread = notifications.filter((n) => !n.read);
    if (unread.length === 0) return;
    if (isDemoSandbox) {
      setDemoData((prev) => ({
        ...prev,
        notifications: (prev.notifications || []).map((n) =>
          n.recipientUid === effectiveProfile?.uid ? { ...n, read: true } : n
        ),
      }));
    } else {
      await Promise.all(unread.map((n) => markNotificationRead(n.id).catch(() => undefined)));
    }
  };

  const handleSwitchPreview = (nextRole: PreviewRole) => {
    setUserMenuOpen(false);
    setMobileDrawerOpen(false);
    if (nextRole === 'owner' || nextRole === 'none') {
      setOwnerViewMode('owner');
      setPreviewRole(isDemoSandbox ? 'owner' : 'none');
      navigate('/admin');
    } else if (nextRole === 'teacher') {
      setOwnerViewMode('teacher');
      setPreviewRole(isDemoSandbox ? 'teacher' : 'none');
      navigate('/teach');
    } else if (nextRole === 'student' || nextRole === 'guardian') {
      setPreviewRole(nextRole);
      navigate('/app');
    }
  };

  const roleSubtitle =
    portalSubtitle ||
    (effectiveRole === 'owner' && isInTeacherView
      ? `${t('nav.teacherView')} · ${t('roles.owner')}`
      : effectiveRole === 'owner'
        ? t('roles.ownerCommandCenter')
        : effectiveRole === 'admin'
          ? t('roles.adminWorkspace')
          : effectiveRole === 'teacher'
            ? t('roles.teacherWorkspace')
            : effectiveRole === 'guardian'
              ? t('roles.guardianView')
              : t('roles.studentPortal'));

  const userRoleLabel =
    effectiveRole === 'owner' && isInTeacherView
      ? `${t('roles.owner')} · ${t('nav.teacherView')}`
      : effectiveRole === 'owner'
        ? t('roles.owner')
        : effectiveRole === 'admin'
          ? t('roles.admin')
          : effectiveRole === 'teacher'
            ? t('roles.teacher')
            : effectiveRole === 'guardian'
              ? t('roles.guardian')
              : t('roles.student');

  const userInitial = (effectiveProfile?.displayName || 'H').charAt(0).toUpperCase();

  const resolveNotificationTarget = (n: AppNotification): {
    url: string;
    actionLabel: string;
  } => {
    const rawPath = (n.linkPath || '').trim();
    const isHomeworkNotif =
      rawPath.startsWith('/app/homework') ||
      rawPath.startsWith('/app/quizzes') ||
      /^(Homework reminder|New homework|Homework marked|Feedback ready)/i.test(n.title);

    if (isHomeworkNotif) {
      const qIndex = rawPath.indexOf('?');
      const params = new URLSearchParams(qIndex >= 0 ? rawPath.slice(qIndex + 1) : '');
      if (!params.get('hwTitle')) {
        let titleHint = '';
        if (/^(Homework reminder|New homework):\s*/i.test(n.title)) {
          titleHint = n.title.replace(/^(Homework reminder|New homework):\s*/i, '').trim();
        } else {
          const quoteMatch = (n.body || '').match(/"([^"]+)"/);
          if (quoteMatch && quoteMatch[1]) {
            titleHint = quoteMatch[1].trim();
          } else if (/^Homework marked:/i.test(n.title) && n.body) {
            const receivedIdx = n.body.indexOf(' received ');
            if (receivedIdx > 0) {
              titleHint = n.body.slice(0, receivedIdx).trim();
            }
          }
        }
        if (titleHint) {
          params.set('hwTitle', titleHint);
        }
      }
      params.set('n', n.id);
      return {
        url: `/app/homework?${params.toString()}`,
        actionLabel: 'Open homework →',
      };
    }

    const isLessonNotif =
      n.type === 'lesson_updated' ||
      /^(New materials|Lesson updated)/i.test(n.title) ||
      rawPath.includes('tab=lessons');

    if (isLessonNotif) {
      const qIndex = rawPath.indexOf('?');
      const params = new URLSearchParams(qIndex >= 0 ? rawPath.slice(qIndex + 1) : '');
      if (!params.get('tab')) params.set('tab', 'lessons');
      params.set('n', n.id);
      return {
        url: `/app?${params.toString()}`,
        actionLabel: 'Open lessons →',
      };
    }

    if (rawPath) {
      const sep = rawPath.includes('?') ? '&' : '?';
      return {
        url: `${rawPath}${sep}n=${encodeURIComponent(n.id)}`,
        actionLabel: 'Open →',
      };
    }

    // Fallback for old notifications that were saved without a linkPath
    const titleAndType = `${n.type || ''} ${n.title || ''} ${n.body || ''}`.toLowerCase();
    const isStaffView =
      location.pathname.startsWith('/teach') || location.pathname.startsWith('/admin');

    if (/homework/.test(titleAndType)) {
      return {
        url: isStaffView ? `/teach/homework?n=${encodeURIComponent(n.id)}` : `/app/homework?n=${encodeURIComponent(n.id)}`,
        actionLabel: 'Open homework →',
      };
    }
    if (/invoice|payment|receipt|fee|overdue/.test(titleAndType)) {
      return {
        url: location.pathname.startsWith('/admin')
          ? `/admin?tab=payments&n=${encodeURIComponent(n.id)}`
          : `/app?tab=billing&n=${encodeURIComponent(n.id)}`,
        actionLabel: 'Open fees & receipts →',
      };
    }
    if (/attendance|present|absent/.test(titleAndType)) {
      return {
        url: isStaffView ? `/teach?n=${encodeURIComponent(n.id)}` : `/app?tab=attendance&n=${encodeURIComponent(n.id)}`,
        actionLabel: 'Open attendance →',
      };
    }
    if (/grade|marked|feedback|score|result|quiz/.test(titleAndType)) {
      return {
        url: isStaffView ? `/teach?tab=marking&n=${encodeURIComponent(n.id)}` : `/app/results?n=${encodeURIComponent(n.id)}`,
        actionLabel: 'Open results →',
      };
    }
    if (/certificate|report card/.test(titleAndType)) {
      return {
        url: `/app?tab=reports&n=${encodeURIComponent(n.id)}`,
        actionLabel: 'Open reports →',
      };
    }
    if (/schedule|session|reschedule/.test(titleAndType)) {
      return {
        url: isStaffView ? `/teach?n=${encodeURIComponent(n.id)}` : `/app?tab=schedule&n=${encodeURIComponent(n.id)}`,
        actionLabel: 'Open schedule →',
      };
    }
    if (/message|announcement/.test(titleAndType)) {
      return {
        url: isStaffView ? `/teach?tab=messages&n=${encodeURIComponent(n.id)}` : `/app?tab=messages&n=${encodeURIComponent(n.id)}`,
        actionLabel: 'Open messages →',
      };
    }

    const fallback = location.pathname.startsWith('/teach')
      ? `/teach?n=${encodeURIComponent(n.id)}`
      : location.pathname.startsWith('/admin')
        ? `/admin?n=${encodeURIComponent(n.id)}`
        : `/app?n=${encodeURIComponent(n.id)}`;
    return {
      url: fallback,
      actionLabel: 'Open →',
    };
  };

  // Notification Bell Popover (shared between desktop sidebar shell & mobile/public bars)
  const renderBellPopover = () => (
    <div className="relative">
      <button
        type="button"
        onClick={() => setBellOpen((v) => !v)}
        aria-label="Notifications"
        className="relative w-10 h-10 rounded-xl border border-[#EFE5E3] dark:border-[#2E272B] bg-white dark:bg-[#1F1A1D] flex items-center justify-center text-[#6E6468] dark:text-[#C4B9BD] hover:text-[#1F1A1C] dark:hover:text-white hover:bg-[#FAF5F4] dark:hover:bg-[#292327] transition-colors shrink-0 cursor-pointer"
      >
        <Bell className="w-[18px] h-[18px]" strokeWidth={1.75} />
        {unreadCount > 0 && (
          <span className="absolute -top-1 -right-1 min-w-[18px] h-[18px] px-1 rounded-full bg-[#C4342D] text-white text-[10px] font-semibold flex items-center justify-center tabular-nums">
            {unreadCount > 9 ? '9+' : unreadCount}
          </span>
        )}
      </button>

      {bellOpen && (
        <div className="absolute right-0 mt-2 w-80 sm:w-96 rounded-2xl border border-[#EFE5E3] dark:border-[#2E272B] bg-white dark:bg-[#1F1A1D] shadow-[0_12px_32px_rgba(31,26,28,0.12)] z-50 overflow-hidden">
          <div className="px-4 py-3 border-b border-[#EFE5E3] dark:border-[#2E272B] flex items-center justify-between gap-2 bg-[#FCF8F7] dark:bg-[#1A1618]">
            <div className="text-sm font-semibold text-[#1F1A1C] dark:text-[#F4EDEF] flex items-center gap-2">
              <Bell className="w-4 h-4 text-[#8A1F31] dark:text-[#E0596F]" strokeWidth={1.75} />
              {t('notifications.title')}
              {unreadCount > 0 && (
                <span className="text-xs font-medium text-[#8A1F31] dark:text-[#E0596F]">
                  ({t('notifications.newCount', { count: unreadCount })})
                </span>
              )}
            </div>
            {unreadCount > 0 && (
              <button
                type="button"
                onClick={handleMarkAllRead}
                className="text-xs font-medium text-[#8A1F31] dark:text-[#E0596F] hover:underline inline-flex items-center gap-1 cursor-pointer"
              >
                <CheckCheck className="w-3.5 h-3.5" />
                {t('notifications.markAllRead')}
              </button>
            )}
          </div>
          <div className="max-h-80 overflow-y-auto divide-y divide-[#F4ECEA] dark:divide-[#292326]">
            {notifications.length === 0 ? (
              <div className="p-6 text-center text-xs text-[#6E6468] dark:text-[#A99EA2]">
                {t('notifications.empty')}
              </div>
            ) : (
              notifications.slice(0, 12).map((n) => {
                const target = resolveNotificationTarget(n);
                return (
                  <button
                    key={n.id}
                    type="button"
                    onClick={() => {
                      handleMarkRead(n);
                      setBellOpen(false);
                      navigate(target.url);
                    }}
                    className={`w-full text-left px-4 py-3 hover:bg-[#FAF5F4] dark:hover:bg-[#262023] transition-colors cursor-pointer group ${
                      !n.read ? 'bg-[#F9ECEE]/55 dark:bg-[#E0596F]/10' : ''
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <span className="text-xs font-semibold text-[#1F1A1C] dark:text-[#F4EDEF] leading-snug group-hover:text-[#8A1F31] dark:group-hover:text-[#E0596F] transition-colors">
                        {n.title}
                      </span>
                      {!n.read && (
                        <span className="w-2 h-2 rounded-full bg-[#8A1F31] dark:bg-[#E0596F] shrink-0 mt-1" />
                      )}
                    </div>
                    <p className="text-xs text-[#6E6468] dark:text-[#B4A9AD] mt-1 line-clamp-2">
                      {n.body}
                    </p>
                    <div className="flex items-center justify-between gap-2 mt-1.5">
                      <span className="text-[11px] text-[#9A8F93]">
                        {n.createdAt.slice(0, 10)} · {n.type.replace('_', ' ')}
                      </span>
                      <span className="text-[11px] font-semibold text-[#8A1F31] dark:text-[#E0596F] group-hover:underline">
                        {target.actionLabel}
                      </span>
                    </div>
                  </button>
                );
              })
            )}
          </div>
        </div>
      )}
    </div>
  );

  // Sidebar content (reused for fixed desktop sidebar & mobile slide-in drawer)
  const renderSidebarContent = (isDrawer = false) => (
    <div className="flex flex-col h-full bg-white dark:bg-[#1F1A1D]">
      {/* Top Logo Card */}
      <div className="px-4 pt-5 pb-4 flex items-center justify-between gap-2 border-b border-[#EFE5E3]/70 dark:border-[#2E272B]">
        <Link
          to="/"
          onClick={() => setMobileDrawerOpen(false)}
          className="flex items-center gap-3 min-w-0 group"
        >
          <div className="relative w-10 h-10 shrink-0">
            <div className="w-10 h-10 rounded-full overflow-hidden ring-1 ring-[#EFE5E3] dark:ring-[#352D31] bg-[#F9ECEE]">
              <img
                src={TEACHER_HEIN_AVATAR}
                alt="Teacher Hein — Heinfinity English"
                referrerPolicy="no-referrer"
                className="w-full h-full object-cover object-top"
              />
            </div>
            {(seasonalMode === 'student_home' || seasonalMode === 'student_other') &&
              getSeasonalThemeState().isActive && (
                <PineWreathRing className="absolute -inset-1.5 w-[52px] h-[52px]" />
              )}
          </div>
          <div className="min-w-0 leading-tight">
            <div className="font-brand text-[15px] font-semibold text-[#1F1A1C] dark:text-[#F4EDEF] truncate">
              Heinfinity <span className="text-[#8A1F31] dark:text-[#E0596F]">English</span>
            </div>
            <div className="text-xs text-[#9A8F93] truncate mt-0.5">{roleSubtitle}</div>
          </div>
        </Link>
        {isDrawer && (
          <button
            type="button"
            onClick={() => setMobileDrawerOpen(false)}
            aria-label="Close navigation"
            className="w-9 h-9 rounded-lg flex items-center justify-center text-[#6E6468] hover:bg-[#FAF5F4] dark:hover:bg-[#292327] cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        )}
      </div>

      {/* Seasonal bulbs directly under sidebar logo (Student, Teacher, and Owner on non-excluded tabs) */}
      {seasonalMode !== 'none' && getSeasonalThemeState().isActive && <SidebarBulbGarland />}

      {/* Quick Search Trigger */}
      {searchItems && searchItems.length > 0 && (
        <div className="px-3 pt-3 pb-1">
          <button
            type="button"
            onClick={() => {
              setMobileDrawerOpen(false);
              setSearchOpen(true);
            }}
            className="w-full h-10 px-3 rounded-[10px] border border-[#EFE5E3] dark:border-[#2E272B] bg-[#FCF8F7] dark:bg-[#151214] flex items-center justify-between text-xs text-[#6E6468] dark:text-[#A99EA2] hover:border-[#DECFC9] hover:text-[#1F1A1C] dark:hover:text-[#F4EDEF] transition-colors cursor-pointer"
          >
            <span className="inline-flex items-center gap-2">
              <Search className="w-4 h-4 text-[#9A8F93]" strokeWidth={1.75} />
              <span>{t('common.searchPlaceholder')}</span>
            </span>
            <kbd className="font-mono text-[10px] text-[#9A8F93] px-1.5 py-0.5 rounded bg-white dark:bg-[#1F1A1D] border border-[#EFE5E3] dark:border-[#2E272B]">
              ⌘K
            </kbd>
          </button>
        </div>
      )}

      {/* Grouped Navigation */}
      <nav className="flex-1 overflow-y-auto px-3 py-3 flex flex-col gap-5" aria-label="Portal navigation">
        {(sidebarGroups || []).map((group) => (
          <div key={group.title} className="space-y-1">
            <div className="px-3 pb-1 text-[12px] font-medium text-[#9A8F93]">
              {group.title}
            </div>
            {group.items.map((item) => {
              const baseClasses = `w-full min-h-[44px] px-3 rounded-[10px] flex items-center justify-between gap-2.5 text-[14px] transition-colors cursor-pointer ${
                item.active
                  ? 'bg-[#F9ECEE] dark:bg-[#E0596F]/15 text-[#8A1F31] dark:text-[#FF8FA3] font-semibold'
                  : 'text-[#4E464A] dark:text-[#D5CBD0] font-normal hover:bg-[#FAF5F4] dark:hover:bg-white/5 hover:text-[#1F1A1C] dark:hover:text-white'
              }`;

              const inner = (
                <>
                  <span className="flex items-center gap-3 min-w-0">
                    <span
                      className={`shrink-0 ${
                        item.active
                          ? 'text-[#8A1F31] dark:text-[#FF8FA3]'
                          : 'text-[#8A7F84] dark:text-[#9A8F93]'
                      }`}
                    >
                      {item.icon}
                    </span>
                    <span className="truncate">{item.label}</span>
                  </span>
                  {item.badge !== undefined && item.badge !== 0 && item.badge !== '' && (
                    <span
                      className={`px-2 py-0.5 rounded-full text-[11px] font-semibold tabular-nums shrink-0 ${
                        item.active
                          ? 'bg-[#8A1F31] text-white dark:bg-[#C93D55]'
                          : 'bg-[#F9ECEE] text-[#8A1F31] dark:bg-[#E0596F]/20 dark:text-[#FF9EB0]'
                      }`}
                    >
                      {item.badge}
                    </span>
                  )}
                </>
              );

              if (item.to) {
                return (
                  <Link
                    key={item.id}
                    to={item.to}
                    onClick={() => setMobileDrawerOpen(false)}
                    className={baseClasses}
                  >
                    {inner}
                  </Link>
                );
              }

              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    item.onClick?.();
                    setMobileDrawerOpen(false);
                  }}
                  className={baseClasses}
                >
                  {inner}
                </button>
              );
            })}
          </div>
        ))}
        {/* Small pine tree tucked into empty bottom space of Student sidebar only */}
        {(seasonalMode === 'student_home' || seasonalMode === 'student_other') &&
          getSeasonalThemeState().isActive && <SidebarPineTree className="mt-auto" />}
      </nav>

      {/* Bottom User Card + Owner "View as" Popover + Quiet Dark/Sign-out Row */}
      <div className="p-3 border-t border-[#EFE5E3] dark:border-[#2E272B] space-y-2 relative">
        {/* Owner-only "View as" & Auto-logout popover menu */}
        {userMenuOpen && canUseRoleSwitcher && (
          <div className="absolute bottom-[calc(100%+6px)] left-3 right-3 rounded-2xl border border-[#EFE5E3] dark:border-[#2E272B] bg-white dark:bg-[#1F1A1D] shadow-[0_12px_32px_rgba(31,26,28,0.14)] p-3 space-y-3 z-50">
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium text-[#6E6468] dark:text-[#A99EA2]">
                View portal as
              </span>
              {isDemoSandbox && (
                <span className="px-2 py-0.5 rounded-full text-[11px] font-medium bg-[#FFF6E0] text-[#8F5B14]">
                  Demo mode
                </span>
              )}
            </div>
            <div className="space-y-1">
              {(
                [
                  { key: 'owner', label: 'Owner (/admin)', icon: Shield },
                  { key: 'teacher', label: 'Teacher (/teach)', icon: BookOpen },
                  { key: 'student', label: 'Student (/app)', icon: GraduationCap },
                  { key: 'guardian', label: 'Guardian (read-only)', icon: Eye },
                ] as const
              ).map((opt) => {
                const Icon = opt.icon;
                const active =
                  (opt.key === 'owner' && (previewRole === 'owner' || previewRole === 'none')) ||
                  previewRole === opt.key;
                return (
                  <button
                    key={opt.key}
                    type="button"
                    onClick={() => handleSwitchPreview(opt.key)}
                    className={`w-full px-2.5 py-2 rounded-lg text-xs font-medium flex items-center gap-2 transition-colors cursor-pointer ${
                      active
                        ? 'bg-[#F9ECEE] text-[#8A1F31] dark:bg-[#E0596F]/20 dark:text-[#FF9EB0] font-semibold'
                        : 'text-[#4E464A] dark:text-[#D5CBD0] hover:bg-[#FAF5F4] dark:hover:bg-white/5'
                    }`}
                  >
                    <Icon className="w-4 h-4 shrink-0" strokeWidth={1.75} />
                    <span>{opt.label}</span>
                  </button>
                );
              })}
            </div>
            {minutesUntilAutoLogout !== null && (
              <div className="pt-2 border-t border-[#EFE5E3] dark:border-[#2E272B] flex items-center justify-between text-[11px] text-[#6E6468] dark:text-[#A99EA2] tabular-nums">
                <span className="inline-flex items-center gap-1.5">
                  <Clock className="w-3.5 h-3.5 text-[#9A8F93]" />
                  Auto-logout timer
                </span>
                <span className="font-medium text-[#1F1A1C] dark:text-[#F4EDEF]">
                  {minutesUntilAutoLogout}m left
                </span>
              </div>
            )}
          </div>
        )}

        {effectiveProfile && (
          <button
            type="button"
            onClick={() => canUseRoleSwitcher && setUserMenuOpen((v) => !v)}
            className={`w-full p-2 rounded-xl flex items-center gap-2.5 text-left transition-colors ${
              canUseRoleSwitcher
                ? 'hover:bg-[#FAF5F4] dark:hover:bg-white/5 cursor-pointer'
                : 'cursor-default'
            }`}
            title={canUseRoleSwitcher ? 'Open View as & session menu' : undefined}
          >
            {effectiveRole === 'owner' ? (
              <img
                src={TEACHER_HEIN_AVATAR}
                alt={effectiveProfile.displayName}
                referrerPolicy="no-referrer"
                className="w-9 h-9 rounded-full object-cover object-top shrink-0 ring-1 ring-[#EFE5E3] dark:ring-[#352D31]"
              />
            ) : (
              <div className="w-9 h-9 rounded-full bg-[#F9ECEE] dark:bg-[#E0596F]/20 text-[#8A1F31] dark:text-[#FF9EB0] font-semibold text-sm flex items-center justify-center shrink-0">
                {userInitial}
              </div>
            )}
            <div className="min-w-0 flex-1 leading-tight">
              <div className="text-[13px] font-semibold text-[#1F1A1C] dark:text-[#F4EDEF] truncate">
                {effectiveProfile.displayName}
              </div>
              <div className="text-[12px] text-[#6E6468] dark:text-[#A99EA2] truncate mt-0.5">
                {userRoleLabel}
              </div>
            </div>
            {canUseRoleSwitcher && (
              <ChevronUp
                className={`w-4 h-4 text-[#9A8F93] shrink-0 transition-transform ${
                  userMenuOpen ? 'rotate-180' : ''
                }`}
              />
            )}
          </button>
        )}

        {/* Country & Time Zone quick button (accessible anytime in Profile) */}
        {effectiveProfile && (
          <button
            type="button"
            onClick={() => {
              setMobileDrawerOpen(false);
              setTzModalOpen(true);
            }}
            className="w-full h-9 px-2.5 rounded-[10px] border border-[#EFE5E3] dark:border-[#2E272B] bg-[#FCF8F7] dark:bg-[#151214] text-xs font-medium text-[#5C5256] dark:text-[#D5CBD0] hover:border-[#8A1F31]/40 hover:text-[#1F1A1C] dark:hover:text-white flex items-center justify-between gap-2 transition-colors cursor-pointer"
            title="Change your country & time zone"
          >
            <span className="inline-flex items-center gap-1.5 min-w-0">
              <span className="text-sm leading-none shrink-0" aria-hidden="true">
                {countryCodeToFlag(effectiveProfile.country || 'MM')}
              </span>
              <span className="truncate">{getCityLabelForTimeZone(userTimeZone)} time</span>
            </span>
            <span className="text-[10px] text-[#8A1F31] dark:text-[#FF9EB0] font-semibold shrink-0">
              {t('common.change')}
            </span>
          </button>
        )}

        {/* Language switch inside mobile drawer */}
        {isDrawer && (
          <div className="flex items-center justify-between px-2 py-1">
            <span className="text-xs font-medium text-[#6E6468] dark:text-[#A99EA2]">
              {t('common.language')}
            </span>
            <LanguageSwitch compact />
          </div>
        )}

        {/* Quiet Bottom Action Pair: Dark Toggle & Sign Out */}
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={toggleDarkMode}
            className="flex-1 h-9 px-3 rounded-[10px] border border-[#EFE5E3] dark:border-[#2E272B] bg-[#FCF8F7] dark:bg-[#151214] text-xs font-medium text-[#5C5256] dark:text-[#D5CBD0] hover:bg-[#FAF5F4] dark:hover:bg-[#292327] inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
          >
            {darkMode ? (
              <>
                <Sun className="w-3.5 h-3.5 text-[#FFD23F]" />
                <span>{t('common.lightMode')}</span>
              </>
            ) : (
              <>
                <Moon className="w-3.5 h-3.5 text-[#6E6468]" />
                <span>{t('common.darkMode')}</span>
              </>
            )}
          </button>
          <button
            type="button"
            onClick={() => {
              setMobileDrawerOpen(false);
              if (onOpenGuide) {
                onOpenGuide();
              } else {
                setHelpOpen(true);
              }
            }}
            aria-label={t('nav.help')}
            title={t('nav.help')}
            className="w-9 h-9 rounded-[10px] border border-[#EFE5E3] dark:border-[#2E272B] bg-[#FCF8F7] dark:bg-[#151214] text-[#5C5256] dark:text-[#D5CBD0] hover:bg-[#FAF5F4] dark:hover:bg-[#292327] inline-flex items-center justify-center transition-colors cursor-pointer"
          >
            <HelpCircle className="w-4 h-4" strokeWidth={1.75} />
          </button>
          {effectiveProfile && (
            <button
              type="button"
              onClick={isDemoSandbox ? exitDemoSandbox : logout}
              aria-label={isDemoSandbox ? t('common.exitDemo') : t('common.signOut')}
              title={isDemoSandbox ? t('common.exitDemo') : t('common.signOut')}
              className="w-9 h-9 rounded-[10px] border border-[#EFE5E3] dark:border-[#2E272B] bg-[#FCF8F7] dark:bg-[#151214] text-[#5C5256] dark:text-[#D5CBD0] hover:text-[#C4342D] hover:bg-[#FCEBEA] dark:hover:bg-[#C4342D]/20 inline-flex items-center justify-center transition-colors cursor-pointer"
            >
              <LogOut className="w-4 h-4" strokeWidth={1.75} />
            </button>
          )}
        </div>
      </div>
    </div>
  );

  // ==========================================
  // RENDER 1: SIDEBAR WORKSPACE SHELL (Owner / Admin / Teacher / Student)
  // ==========================================
  if (useSidebarShell) {
    const showNotificationBanner =
      notificationBanner &&
      notificationBanner.count > 0 &&
      dismissedBannerId !== notificationBanner.id;

    return (
      <div className="min-h-screen supports-[min-height:100dvh]:min-h-[100dvh] flex bg-[#FCF8F7] dark:bg-[#151214] text-[#1F1A1C] dark:text-[#F4EDEF]">
        {/* Fixed Left Sidebar (Desktop/Tablet >= lg) */}
        <aside className="hidden lg:block w-[260px] shrink-0 border-r border-[#EFE5E3] dark:border-[#2E272B] sticky top-0 h-screen supports-[height:100dvh]:h-[100dvh] z-30">
          {renderSidebarContent(false)}
        </aside>

        {/* Mobile Slide-in Sidebar Drawer */}
        {mobileDrawerOpen && (
          <div
            className="lg:hidden fixed inset-0 z-50 flex bg-black/40 backdrop-blur-[1px]"
            onClick={() => setMobileDrawerOpen(false)}
          >
            <div
              className="w-[272px] max-w-[85vw] h-full shadow-2xl"
              onClick={(e) => e.stopPropagation()}
            >
              {renderSidebarContent(true)}
            </div>
          </div>
        )}

        {/* Right Main Column */}
        <div className="flex-1 min-w-0 flex flex-col">
          {/* Mobile & Tablet Compact Header (< lg) */}
          <header className="lg:hidden sticky top-0 z-30 min-h-14 py-2 px-4 bg-white/95 dark:bg-[#1F1A1D]/95 backdrop-blur border-b border-[#EFE5E3] dark:border-[#2E272B] flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2.5 min-w-0">
              <button
                type="button"
                onClick={() => setMobileDrawerOpen(true)}
                aria-label="Open menu"
                className="w-10 h-10 -ml-1 rounded-xl flex items-center justify-center text-[#1F1A1C] dark:text-[#F4EDEF] hover:bg-[#FAF5F4] dark:hover:bg-[#292327] cursor-pointer shrink-0"
              >
                <Menu className="w-5 h-5" strokeWidth={1.75} />
              </button>
              <div className="relative w-7 h-7 shrink-0">
                <img
                  src={TEACHER_HEIN_AVATAR}
                  alt="Heinfinity English"
                  referrerPolicy="no-referrer"
                  className="w-7 h-7 rounded-full object-cover object-top"
                />
                {(seasonalMode === 'student_home' || seasonalMode === 'student_other') &&
                  getSeasonalThemeState().isActive && (
                    <PineWreathRing className="absolute -inset-1 w-9 h-9" />
                  )}
              </div>
              <span className="font-brand text-sm font-semibold truncate">
                Heinfinity <span className="text-[#8A1F31] dark:text-[#E0596F]">English</span>
              </span>
            </div>
            <div className="flex flex-wrap items-center justify-end gap-1.5 shrink-0">
              <LanguageSwitch compact />
              {renderOwnerTeacherViewSwitch(true)}
              {searchItems && searchItems.length > 0 && (
                <button
                  type="button"
                  onClick={() => setSearchOpen(true)}
                  aria-label={t('common.search')}
                  className="w-10 h-10 rounded-xl border border-[#EFE5E3] dark:border-[#2E272B] bg-white dark:bg-[#1F1A1D] flex items-center justify-center text-[#6E6468] dark:text-[#C4B9BD]"
                >
                  <Search className="w-[18px] h-[18px]" strokeWidth={1.75} />
                </button>
              )}
              {effectiveProfile && renderBellPopover()}
              <button
                type="button"
                onClick={() => (onOpenGuide ? onOpenGuide() : setHelpOpen(true))}
                aria-label={t('nav.help')}
                title={t('nav.help')}
                className="w-10 h-10 rounded-xl border border-[#EFE5E3] dark:border-[#2E272B] bg-white dark:bg-[#1F1A1D] flex items-center justify-center text-[#6E6468] dark:text-[#C4B9BD]"
              >
                <HelpCircle className="w-[18px] h-[18px]" strokeWidth={1.75} />
              </button>
            </div>
          </header>

          {/* Main Workspace Container */}
          <main
            className={`flex-1 min-w-0 w-full ${
              fullWidth ? 'max-w-[1600px]' : 'max-w-[1200px]'
            } mx-auto px-4 sm:px-6 lg:px-8 py-6 sm:py-8 space-y-6 ${
              mobileBottomTabs && mobileBottomTabs.length > 0 ? 'pb-24 md:pb-8' : ''
            }`}
          >
            {/* Top-Right Quiet Utility Strip on Desktop (Owner view / Teacher view Switch, Language Switch, Time Zone Switcher, Notifications & Demo/Preview Indicator) */}
            <div className="hidden lg:flex flex-wrap items-center justify-between gap-x-3 gap-y-2 relative z-20">
              <div className="flex flex-wrap items-center gap-2 text-xs text-[#9A8F93] min-w-0">
                {renderOwnerTeacherViewSwitch(false)}
                {previewRole !== 'none' && profile?.role === 'owner' && (
                  <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-[#FFF6E0] text-[#8F5B14] font-medium">
                    <Eye className="w-3.5 h-3.5" />
                    Previewing as {previewRole}
                  </span>
                )}
                {isDemoSandbox && (
                  <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-[#FFF6E0] text-[#8F5B14] font-medium">
                    {t('common.localDemoData')}
                  </span>
                )}
                {topBarExtra}
              </div>
              <div className="flex flex-wrap items-center justify-end gap-2 ml-auto">
                <LanguageSwitch />
                {effectiveProfile && (
                  <button
                    type="button"
                    onClick={() => setTzModalOpen(true)}
                    className="h-10 px-3 rounded-xl border border-[#EFE5E3] dark:border-[#2E272B] bg-white dark:bg-[#1F1A1D] text-xs font-medium text-[#6E6468] dark:text-[#C4B9BD] hover:text-[#1F1A1C] dark:hover:text-white hover:bg-[#FAF5F4] dark:hover:bg-[#292327] inline-flex items-center gap-1.5 transition-colors cursor-pointer shrink-0"
                    title={t('landing.countryAndTimezone')}
                  >
                    <Globe className="w-3.5 h-3.5 text-[#8A1F31]" />
                    <span>{countryCodeToFlag(effectiveProfile.country || 'MM')}</span>
                    <span className="whitespace-nowrap">{getCityLabelForTimeZone(userTimeZone)}</span>
                  </button>
                )}
                {effectiveProfile && renderBellPopover()}
                <button
                  type="button"
                  onClick={() => (onOpenGuide ? onOpenGuide() : setHelpOpen(true))}
                  className="h-10 px-3 rounded-xl border border-[#EFE5E3] dark:border-[#2E272B] bg-white dark:bg-[#1F1A1D] text-xs font-medium text-[#6E6468] dark:text-[#C4B9BD] hover:text-[#1F1A1C] dark:hover:text-white hover:bg-[#FAF5F4] dark:hover:bg-[#292327] inline-flex items-center gap-1.5 transition-colors cursor-pointer shrink-0 whitespace-nowrap"
                >
                  <HelpCircle className="w-4 h-4" strokeWidth={1.75} />
                  {t('nav.help')}
                </button>
              </div>
            </div>

            {/* Mobile topBarExtra (e.g. Owner/Admin Show times in switcher) */}
            {topBarExtra && <div className="lg:hidden">{topBarExtra}</div>}

            {/* Owner-only session safety brake notice (never shown to students or teachers) */}
            {profile?.role === 'owner' && safetyBrake.tripped && (
              <div
                role="alert"
                className="rounded-xl border border-amber-300 bg-amber-50 dark:bg-amber-950/40 dark:border-amber-800 px-4 py-3 text-sm font-medium text-amber-950 dark:text-amber-100"
              >
                High usage detected on {safetyBrake.pageName}
              </div>
            )}

            {/* First Sign-In Auto-Detected Time Zone Confirmation Banner */}
            {effectiveProfile && !effectiveProfile.timeZoneConfirmed && (
              <FirstSignInTimeZoneBanner
                profile={effectiveProfile}
                onConfirm={async (next) => {
                  await updateMyTimeZone({
                    ...next,
                    city: getCityLabelForTimeZone(next.timeZone),
                    timeZoneConfirmed: true,
                  });
                }}
              />
            )}

            {/* Deep Crimson Gradient Notification Banner (Dismissible) */}
            {showNotificationBanner && (
              <div className="hq-alert-banner px-5 py-4 flex flex-col md:flex-row md:items-center justify-between gap-4">
                <div className="flex items-start sm:items-center gap-3.5 min-w-0">
                  <div className="relative w-10 h-10 rounded-full bg-white/15 flex items-center justify-center shrink-0">
                    <Bell className="w-[18px] h-[18px] text-white" strokeWidth={1.75} />
                    <span className="absolute -top-1 -right-1 min-w-[20px] h-5 px-1 rounded-full bg-[#C4342D] text-white text-[11px] font-semibold flex items-center justify-center ring-2 ring-[#6D1827] tabular-nums">
                      {notificationBanner.count}
                    </span>
                  </div>
                  <div className="min-w-0">
                    <div className="text-[15px] font-semibold text-white leading-snug">
                      {notificationBanner.title}
                    </div>
                    <p className="text-xs text-white/85 mt-0.5 leading-relaxed">
                      {notificationBanner.detail}
                      {notificationBanner.timeLabel && (
                        <span className="text-white/65"> · {notificationBanner.timeLabel}</span>
                      )}
                    </p>
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  {(notificationBanner.actions || []).slice(0, 3).map((act, idx) => (
                    <button
                      key={idx}
                      type="button"
                      onClick={act.onClick}
                      className={`h-9 px-3.5 rounded-[10px] text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
                        idx === 0
                          ? 'bg-white text-[#8A1F31] hover:bg-[#FFF2EC]'
                          : 'bg-white/15 text-white hover:bg-white/25'
                      }`}
                    >
                      {act.label}
                    </button>
                  ))}
                  <button
                    type="button"
                    onClick={() => setDismissedBannerId(notificationBanner.id)}
                    aria-label="Dismiss notification banner"
                    className="w-8 h-8 rounded-lg flex items-center justify-center text-white/75 hover:bg-white/15 hover:text-white transition-colors cursor-pointer"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
              </div>
            )}

            {/* Calm Standard Page Header: Title + "In short:" + ONE Primary Action */}
            {pageHeader && (
              <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 pb-1">
                <div className="space-y-1">
                  <h1 className="text-[28px] sm:text-[32px] font-semibold tracking-tight text-[#1F1A1C] dark:text-[#F4EDEF] leading-tight inline-flex items-center gap-2.5 flex-wrap">
                    <span>{pageHeader.title}</span>
                    {seasonalMode === 'student_other' && getSeasonalThemeState().isActive && (
                      <PageTitleSprig className="w-9 h-[18px]" />
                    )}
                  </h1>
                  <p className="text-sm text-[#6E6468] dark:text-[#A99EA2] max-w-2xl">
                    {pageHeader.summary.replace(/^In short:\s*/i, '')}
                  </p>
                </div>
                {pageHeader.primaryAction && (
                  <div className="shrink-0">{pageHeader.primaryAction}</div>
                )}
              </div>
            )}

            {/* Page Body */}
            <div>{children}</div>
          </main>

          {/* Subtle Quiet Footer */}
          <footer
            className={`border-t border-[#EFE5E3] dark:border-[#2E272B] bg-white/70 dark:bg-[#1F1A1D]/70 mt-auto ${
              mobileBottomTabs && mobileBottomTabs.length > 0 ? 'mb-16 md:mb-0' : ''
            }`}
          >
            <div className="max-w-[1200px] mx-auto px-4 sm:px-8 py-4 flex flex-col sm:flex-row items-center justify-between gap-2 text-xs text-[#9A8F93]">
              <span className="font-medium text-[#8A1F31] dark:text-[#E0596F]">
                Heinfinity English · Say it out loud.
              </span>
              <div className="flex flex-wrap items-center gap-4">
                <Link to="/guide" className="hover:text-[#1F1A1C] dark:hover:text-white">
                  {t('nav.howToUse')}
                </Link>
                <Link to="/verify" className="hover:text-[#1F1A1C] dark:hover:text-white">
                  {t('nav.verifyCertificate')}
                </Link>
                <button
                  type="button"
                  onClick={() => setTzModalOpen(true)}
                  className="hover:text-[#1F1A1C] dark:hover:text-white cursor-pointer"
                >
                  {getCityLabelForTimeZone(userTimeZone)} ({getTimeZoneOffsetSummary(userTimeZone)}) · MMK
                </button>
              </div>
            </div>
          </footer>
        </div>

        {/* Phone-Friendly Bottom Navigation Bar (Students & Teachers) */}
        {mobileBottomTabs && mobileBottomTabs.length > 0 && (
          <nav
            aria-label="Mobile quick navigation"
            className="md:hidden fixed bottom-0 inset-x-0 z-40 border-t border-[#EFE5E3] dark:border-[#2E272B] bg-white/95 dark:bg-[#1F1A1D]/95 backdrop-blur px-2 py-1.5"
          >
            <div
              className="grid gap-1"
              style={{
                gridTemplateColumns: `repeat(${Math.min(5, mobileBottomTabs.length)}, minmax(0, 1fr))`,
              }}
            >
              {mobileBottomTabs.slice(0, 5).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={tab.onClick}
                  className={`relative flex min-h-[50px] flex-col items-center justify-center gap-1 rounded-xl px-1 py-1 text-[11px] font-medium transition-colors cursor-pointer ${
                    tab.active
                      ? 'bg-[#F9ECEE] dark:bg-[#E0596F]/15 text-[#8A1F31] dark:text-[#FF8FA3] font-semibold'
                      : 'text-[#6E6468] dark:text-[#A99EA2] hover:bg-[#FAF5F4]'
                  }`}
                >
                  {tab.icon}
                  <span className="truncate max-w-full leading-none">{tab.label}</span>
                  {typeof tab.badge === 'number' && tab.badge > 0 && (
                    <span className="absolute top-1 right-2 min-w-[16px] h-4 px-1 rounded-full bg-[#C4342D] text-white text-[10px] font-semibold flex items-center justify-center tabular-nums">
                      {tab.badge > 9 ? '9+' : tab.badge}
                    </span>
                  )}
                </button>
              ))}
            </div>
          </nav>
        )}

        {/* Global Search Modal */}
        {searchItems && searchItems.length > 0 && (
          <GlobalSearchModal
            open={searchOpen}
            onClose={() => setSearchOpen(false)}
            items={searchItems}
          />
        )}

        {/* Contextual Page Help Drawer */}
        <PageHelpDrawer
          open={helpOpen}
          onClose={() => setHelpOpen(false)}
          pageTitle={resolvedHelp.pageTitle}
          summary={resolvedHelp.summary}
          steps={resolvedHelp.steps}
        />

        {/* Profile Country & Time Zone Modal */}
        {effectiveProfile && (
          <ProfileTimeZoneModal
            open={tzModalOpen}
            onClose={() => setTzModalOpen(false)}
            profile={effectiveProfile}
            onSave={async (next) => {
              await updateMyTimeZone({
                country: next.country,
                countryName: next.countryName,
                timeZone: next.timeZone,
                city: next.city,
                timeZoneConfirmed: true,
              });
            }}
          />
        )}
      </div>
    );
  }

  // ==========================================
  // RENDER 2: CALM PUBLIC / STANDALONE TOP BAR SHELL
  // ==========================================
  return (
    <div className="min-h-screen flex flex-col bg-[#FCF8F7] dark:bg-[#151214] text-[#1F1A1C] dark:text-[#F4EDEF]">
      {/* Clean 3-Zone Calm Top Bar (No heavy black pill, no 2px border) */}
      <header className="sticky top-0 z-40 bg-white/95 dark:bg-[#1F1A1D]/95 backdrop-blur border-b border-[#EFE5E3] dark:border-[#2E272B]">
        <div className="max-w-[1200px] mx-auto px-4 sm:px-8 h-16 flex items-center justify-between gap-6">
          {/* Zone 1: Teacher Hein Round Photo + Clean Brand Wordmark */}
          <Link to="/" className="flex items-center gap-3 shrink-0">
            <div className="w-10 h-10 rounded-full overflow-hidden ring-1 ring-[#EFE5E3] dark:ring-[#352D31] bg-[#F9ECEE] shrink-0">
              <img
                src={TEACHER_HEIN_AVATAR}
                alt="Teacher Hein — Heinfinity English"
                referrerPolicy="no-referrer"
                className="w-full h-full object-cover object-top"
              />
            </div>
            <span className="font-brand text-base font-semibold tracking-tight text-[#1F1A1C] dark:text-[#F4EDEF] whitespace-nowrap shrink-0">
              Heinfinity <span className="text-[#8A1F31] dark:text-[#E0596F]">English</span>
            </span>
          </Link>

          {/* Zone 2: Clean single-line text nav links */}
          {effectiveNavItems.length > 0 && (
            <nav className="hidden md:flex items-center gap-6 text-sm font-medium">
              {effectiveNavItems.map((item) => {
                const active = location.pathname === item.to;
                return (
                  <Link
                    key={item.to}
                    to={item.to}
                    className={`whitespace-nowrap shrink-0 py-1 transition-colors ${
                      active
                        ? 'text-[#8A1F31] dark:text-[#FF8FA3] font-semibold'
                        : 'text-[#6E6468] dark:text-[#B4A9AD] hover:text-[#1F1A1C] dark:hover:text-white'
                    }`}
                  >
                    {item.label}
                  </Link>
                );
              })}
            </nav>
          )}

          {/* Zone 3: Language Switch + Quiet utilities + single primary CTA */}
          <div className="flex items-center gap-2 shrink-0">
            <LanguageSwitch compact />
            <button
              type="button"
              onClick={toggleDarkMode}
              aria-label={darkMode ? t('common.lightMode') : t('common.darkMode')}
              className="w-10 h-10 rounded-xl border border-[#EFE5E3] dark:border-[#2E272B] bg-white dark:bg-[#1F1A1D] flex items-center justify-center text-[#6E6468] dark:text-[#C4B9BD] hover:bg-[#FAF5F4] dark:hover:bg-[#292327] transition-colors shrink-0 cursor-pointer"
            >
              {darkMode ? <Sun className="w-4 h-4 text-[#FFD23F]" /> : <Moon className="w-4 h-4" />}
            </button>

            {effectiveProfile ? (
              <div className="hidden sm:flex items-center gap-2">
                {renderOwnerTeacherViewSwitch(true)}
                <Link
                  to={
                    effectiveRole === 'owner'
                      ? ownerViewMode === 'teacher'
                        ? '/teach'
                        : '/admin'
                      : effectiveRole === 'admin'
                        ? '/admin'
                        : effectiveRole === 'teacher'
                          ? '/teach'
                          : effectiveRole === 'pending'
                            ? '/pending'
                            : '/app'
                  }
                  className="hq-btn-primary text-xs sm:text-sm"
                >
                  {t('nav.openWorkspace')}
                </Link>
                <button
                  type="button"
                  onClick={isDemoSandbox ? exitDemoSandbox : logout}
                  className="hq-btn-secondary text-xs px-3"
                >
                  <LogOut className="w-4 h-4" />
                  <span>{isDemoSandbox ? t('common.exitDemo') : t('common.signOut')}</span>
                </button>
              </div>
            ) : (
              <button
                type="button"
                disabled={Boolean(firebaseUser && loading)}
                onClick={() => {
                  setPendingSignInRedirect(true);
                  signInWithGoogle();
                }}
                className="hq-btn-primary text-xs sm:text-sm"
              >
                {firebaseUser && loading ? t('common.signingIn') : t('common.signInWithGoogle')}
              </button>
            )}

            {/* Mobile menu button */}
            <button
              type="button"
              onClick={() => setMobileDrawerOpen((v) => !v)}
              aria-label="Toggle menu"
              className="md:hidden w-10 h-10 rounded-xl border border-[#EFE5E3] dark:border-[#2E272B] bg-white dark:bg-[#1F1A1D] flex items-center justify-center shrink-0"
            >
              {mobileDrawerOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
            </button>
          </div>
        </div>

        {/* Mobile Public Menu Drawer */}
        {mobileDrawerOpen && (
          <div className="md:hidden border-t border-[#EFE5E3] dark:border-[#2E272B] bg-white dark:bg-[#1F1A1D] px-4 py-4 space-y-1.5">
            {effectiveNavItems.map((item) => (
              <Link
                key={item.to}
                to={item.to}
                onClick={() => setMobileDrawerOpen(false)}
                className="block py-2.5 px-3 rounded-[10px] font-medium text-sm text-[#1F1A1C] dark:text-[#F4EDEF] hover:bg-[#FAF5F4] dark:hover:bg-white/5"
              >
                {item.label}
              </Link>
            ))}
            <div className="pt-2 px-3 flex items-center justify-between gap-2">
              <span className="text-xs font-medium text-[#6E6468] dark:text-[#A99EA2]">
                {t('common.language')}
              </span>
              <LanguageSwitch compact />
            </div>
            {effectiveProfile && (
              <div className="pt-3 mt-2 border-t border-[#EFE5E3] dark:border-[#2E272B] flex items-center justify-between gap-2">
                <div className="text-xs">
                  <div className="font-semibold">{effectiveProfile.displayName}</div>
                  <div className="text-[#6E6468] dark:text-[#A99EA2] capitalize">{effectiveRole}</div>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setMobileDrawerOpen(false);
                    if (isDemoSandbox) exitDemoSandbox();
                    else logout();
                  }}
                  className="hq-btn-secondary text-xs h-9 min-h-0 px-3"
                >
                  {isDemoSandbox ? t('common.exitDemo') : t('common.signOut')}
                </button>
              </div>
            )}
          </div>
        )}
      </header>

      {/* Main Public Content */}
      <main className="flex-1 min-w-0 w-full max-w-[1200px] mx-auto px-4 sm:px-8 py-8 sm:py-10">
        {children}
      </main>

      {/* Calm Footer */}
      <footer className="border-t border-[#EFE5E3] dark:border-[#2E272B] bg-white dark:bg-[#1F1A1D] mt-auto">
        <div className="max-w-[1200px] mx-auto px-4 sm:px-8 py-6 flex flex-col sm:flex-row items-center justify-between gap-3 text-sm">
          <div className="font-brand font-semibold text-[#8A1F31] dark:text-[#E0596F]">
            Heinfinity English · Say it out loud.
          </div>
          <div className="flex flex-wrap items-center gap-5 text-xs text-[#6E6468] dark:text-[#A99EA2]">
            <Link to="/placement" className="hover:text-[#1F1A1C] dark:hover:text-white">
              Placement test
            </Link>
            <Link to="/trial" className="hover:text-[#1F1A1C] dark:hover:text-white">
              Free trial
            </Link>
            <Link to="/enroll" className="hover:text-[#1F1A1C] dark:hover:text-white">
              Enroll
            </Link>
            <Link to="/verify" className="hover:text-[#1F1A1C] dark:hover:text-white">
              Verify certificate
            </Link>
            <Link to="/guide" className="hover:text-[#1F1A1C] dark:hover:text-white">
              How to use
            </Link>
            <span>Myanmar Time (Asia/Yangon) · MMK</span>
          </div>
        </div>
      </footer>

      <PageHelpDrawer
        open={helpOpen}
        onClose={() => setHelpOpen(false)}
        pageTitle={resolvedHelp.pageTitle}
        summary={resolvedHelp.summary}
        steps={resolvedHelp.steps}
      />
    </div>
  );
};
