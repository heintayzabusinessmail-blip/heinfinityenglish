import React, { createContext, useContext, useEffect, useState, useCallback, useRef } from 'react';
import {
  browserLocalPersistence,
  onAuthStateChanged,
  setPersistence,
  signInWithPopup,
  signOut,
  User as FirebaseUser,
} from 'firebase/auth';
import { doc, getDoc, onSnapshot, setDoc } from 'firebase/firestore';
import {
  auth,
  authPersistenceReady,
  db,
  googleProvider,
  isFirestoreQuotaError,
} from '../firebase/config';
import { buildDemoDataset, DemoDataset } from '../data/demoData';
import {
  GeneralSettings,
  RoleInvite,
  SecuritySettings,
  TranslationsSettings,
  UserProfile,
  UserRole,
} from '../types/hq';
import {
  generateReferralCode,
  normalizeUserProfile,
  OWNER_EMAIL,
  sha256Hex,
} from '../utils/myanmar';
import {
  detectBrowserTimeZone,
  normalizeTimeZone,
  suggestCountryFromTimeZone,
} from '../utils/worldTime';
import {
  runOneTimeHghHomeworkMigration,
  updateUserLanguage,
  updateUserLocationTimeZone,
} from '../services/firestoreService';
import i18n, {
  AppLanguage,
  applyMyanmarOverrides,
  detectDefaultLanguage,
  loadMyanmarFontIfNeeded,
  readSavedVisitorLanguage,
  saveVisitorLanguage,
  setMyanmarDigitsEnabled,
} from '../i18n';
import {
  clearStarterBundleCache,
  loadStaticStarterBundle,
  ParsedStarterBundle,
  StarterSeedFailedDoc,
  StarterSeedProgress,
  syncStarterBankToFirestore,
} from '../services/starterSeedService';

export type PreviewRole = 'none' | 'owner' | 'teacher' | 'student' | 'guardian';
export type OwnerViewMode = 'owner' | 'teacher';
const OWNER_VIEW_MODE_KEY = 'heinfinity_owner_view_mode';
export const POST_LOGIN_REDIRECT_KEY = 'heinfinity_post_login_redirect';

const CACHED_PROFILE_PREFIX = 'heinfinity_cached_profile_v1_';

function saveCachedUserProfile(p: UserProfile): void {
  if (!p?.uid) return;
  try {
    localStorage.setItem(`${CACHED_PROFILE_PREFIX}${p.uid}`, JSON.stringify(p));
  } catch {
    // ignore storage errors
  }
}

function loadCachedUserProfile(uid: string): UserProfile | null {
  if (!uid) return null;
  try {
    const raw = localStorage.getItem(`${CACHED_PROFILE_PREFIX}${uid}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as UserProfile;
    return parsed && parsed.uid === uid ? parsed : null;
  } catch {
    return null;
  }
}

export function getDashboardPathForRole(
  role: UserRole | null | undefined,
  ownerViewMode: OwnerViewMode = 'owner'
): string {
  if (role === 'owner') return ownerViewMode === 'teacher' ? '/teach' : '/admin';
  if (role === 'admin') return '/admin';
  if (role === 'teacher') return '/teach';
  if (role === 'student' || role === 'guardian') return '/app';
  if (role === 'pending') return '/pending';
  return '/';
}

function mergeById<T extends { id: string }>(existing: T[], incoming: T[], preserveEdited = false): T[] {
  const existingMap = new Map<string, T>();
  existing.forEach((item) => existingMap.set(item.id, item));
  const incomingIds = new Set<string>();
  const merged: T[] = [];

  incoming.forEach((item) => {
    incomingIds.add(item.id);
    const prev = existingMap.get(item.id);
    if (prev && preserveEdited && (prev as { editedByOwner?: boolean }).editedByOwner) {
      merged.push(prev);
    } else {
      merged.push(item);
    }
  });

  existing.forEach((item) => {
    if (!incomingIds.has(item.id)) {
      merged.push(item);
    }
  });

  return merged;
}

function mergeStarterBundleIntoDemo(prev: DemoDataset, bundle: ParsedStarterBundle): DemoDataset {
  const starterQuizzes = [...bundle.lessonPracticeQuizzes, ...bundle.b2ReviewQuizzes];
  const starterQuestions = [...bundle.lessonPracticeQuestions, ...bundle.b2BankQuestions];
  return {
    ...prev,
    levels: mergeById(prev.levels, bundle.levels).sort((a, b) => a.order - b.order),
    courses: mergeById(prev.courses, bundle.courses),
    units: mergeById(prev.units, bundle.units),
    contentTree: mergeById(prev.contentTree || [], bundle.contentLessons),
    lessonItems: mergeById(prev.lessonItems, bundle.lessonItems),
    quizzes: mergeById(prev.quizzes, starterQuizzes, true),
    questionBank: mergeById(prev.questionBank || [], starterQuestions, true),
  };
}

function buildUserProfileFromAuth(
  fbUser: FirebaseUser,
  params: {
    assignedRole: UserRole;
    status: 'Active' | 'Pending' | 'Inactive';
    isVolunteer?: boolean;
    hourlyRateMmk?: number;
    linkedStudentId?: string;
    now?: string;
  }
): UserProfile {
  const emailLower = (fbUser.email || '').trim().toLowerCase();
  const now = params.now || new Date().toISOString();
  const detectedTz = detectBrowserTimeZone();
  const suggestedLoc = suggestCountryFromTimeZone(detectedTz);
  const isOwnerAccount = params.assignedRole === 'owner' || emailLower === OWNER_EMAIL;
  const resolvedRole: UserRole = isOwnerAccount ? 'owner' : params.assignedRole;
  const resolvedStatus = isOwnerAccount ? 'Active' : params.status;

  return {
    uid: fbUser.uid,
    email: emailLower || `${fbUser.uid}@heinfinity.local`,
    displayName: (
      fbUser.displayName || (isOwnerAccount ? 'Teacher Hein' : 'Heinfinity Member')
    ).slice(0, 120),
    photoUrl: (fbUser.photoURL || '').slice(0, 500),
    role: resolvedRole,
    city: suggestedLoc.tzOption.city || 'Yangon',
    country: suggestedLoc.country.code,
    countryName: suggestedLoc.country.name,
    timeZone: detectedTz,
    timeZoneConfirmed: false,
    language: readSavedVisitorLanguage() || detectDefaultLanguage(suggestedLoc.country.code),
    isVolunteer: Boolean(params.isVolunteer),
    hourlyRateMmk: Number(params.hourlyRateMmk) || 0,
    linkedStudentId: params.linkedStudentId || '',
    referralCode: generateReferralCode(fbUser.displayName || 'HEIN'),
    activeLevelIds: [],
    levelHistory: [],
    completedLessonIds: [],
    ...(isOwnerAccount
      ? {
          teacherTitle: 'Founder & Lead English Teacher',
          bio: 'Founder & Lead Cambridge Empower 2nd Edition instructor at Heinfinity English. Specialising in A1–C1 communicative fluency, academic writing, and IELTS exam preparation.',
          credentials: [
            'CELTA / TESOL Certified English Instructor',
            'Cambridge Empower 2nd Edition Curriculum Specialist',
            'IELTS Academic & Speaking Coach',
          ],
          languages: ['English (C2)', 'Burmese (Native)'],
          availableTrialTimes: [
            'Tue / Thu · 6:00 PM – 9:00 PM MMT',
            'Sat / Sun · 10:00 AM – 5:00 PM MMT',
          ],
        }
      : {}),
    status: resolvedStatus,
    createdAt: now,
    updatedAt: now,
  };
}

interface AuthContextValue {
  firebaseUser: FirebaseUser | null;
  profile: UserProfile | null;
  effectiveProfile: UserProfile | null;
  effectiveRole: UserRole | null;
  loading: boolean;
  authError: string | null;
  isDemoSandbox: boolean;
  demoData: DemoDataset;
  setDemoData: React.Dispatch<React.SetStateAction<DemoDataset>>;
  previewRole: PreviewRole;
  setPreviewRole: (role: PreviewRole) => void;
  ownerViewMode: OwnerViewMode;
  setOwnerViewMode: (mode: OwnerViewMode) => void;
  enterDemoSandbox: (role: Exclude<PreviewRole, 'none'>) => void;
  exitDemoSandbox: () => void;
  signInWithGoogle: () => Promise<void>;
  logout: () => Promise<void>;
  darkMode: boolean;
  toggleDarkMode: () => void;
  // Admin security controls (Section B2)
  securitySettings: SecuritySettings;
  adminPinVerified: boolean;
  verifyAdminPin: (pin: string) => Promise<boolean>;
  minutesUntilAutoLogout: number | null;
  // World time zone (Part B)
  userTimeZone: string;
  updateMyTimeZone: (payload: {
    country: string;
    countryName: string;
    timeZone: string;
    city?: string;
    timeZoneConfirmed?: boolean;
  }) => Promise<void>;
  // Language & Translations (EN / မြန်မာ)
  language: AppLanguage;
  setLanguage: (lang: AppLanguage) => Promise<void>;
  myanmarDigits: boolean;
  translationOverrides: Record<string, string>;
  translationsVersion: number;
  // Owner-only Developer Demo switch (default OFF)
  developerDemoEnabled: boolean;
  // Automatic Empower Starter Bank sync
  starterBundleLoaded: boolean;
  starterSeedProgress: StarterSeedProgress | null;
  dismissStarterSeedProgress: () => void;
  resyncStarterBank: (options?: {
    forceResync?: boolean;
    customCsvTexts?: {
      empowerStructureCsv?: string;
      lessonPracticeCsv?: string;
      b2UnitBankCsv?: string;
    };
  }) => Promise<{
    writtenCount: number;
    preservedOwnerEdits: number;
    skippedAlreadySeeded: boolean;
    failedDocs: StarterSeedFailedDoc[];
  }>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [firebaseUser, setFirebaseUser] = useState<FirebaseUser | null>(null);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [loading, setLoading] = useState(true);
  const [authError, setAuthError] = useState<string | null>(null);

  // Local Demo Sandbox (unauthenticated exploration) + Owner Preview Switcher
  const [isDemoSandbox, setIsDemoSandbox] = useState(false);
  const [demoData, setDemoData] = useState<DemoDataset>(() => buildDemoDataset('demo_owner_hein'));
  const [previewRole, setPreviewRoleState] = useState<PreviewRole>('none');
  const [ownerViewMode, setOwnerViewModeState] = useState<OwnerViewMode>(() => {
    if (typeof window === 'undefined') return 'owner';
    try {
      return localStorage.getItem(OWNER_VIEW_MODE_KEY) === 'teacher' ? 'teacher' : 'owner';
    } catch {
      return 'owner';
    }
  });
  const [starterBundleLoaded, setStarterBundleLoaded] = useState(false);
  const [starterSeedProgress, setStarterSeedProgress] = useState<StarterSeedProgress | null>(null);
  const ownerAutoSeedTriggeredRef = useRef<string | null>(null);

  // Theme
  const [darkMode, setDarkMode] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    try {
      return localStorage.getItem('heinfinity_theme') === 'dark';
    } catch {
      return false;
    }
  });

  // Admin PIN + 60-minute inactivity timeout
  const [securitySettings, setSecuritySettings] = useState<SecuritySettings>({
    adminPinEnabled: false,
    adminTimeoutMinutes: 60,
  });
  const [adminPinVerified, setAdminPinVerified] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    try {
      return sessionStorage.getItem('heinfinity_admin_pin_ok') === 'true';
    } catch {
      return false;
    }
  });
  const [minutesUntilAutoLogout, setMinutesUntilAutoLogout] = useState<number | null>(null);
  const lastActivityRef = useRef<number>(Date.now());

  // Language & Myanmar translation overrides
  const [language, setLanguageState] = useState<AppLanguage>(
    () => readSavedVisitorLanguage() || detectDefaultLanguage()
  );
  const [myanmarDigits, setMyanmarDigitsState] = useState<boolean>(false);
  const [translationOverrides, setTranslationOverrides] = useState<Record<string, string>>({});
  const [translationsVersion, setTranslationsVersion] = useState<number>(0);

  // Owner-only developer demo workspace switch (default OFF)
  const [developerDemoEnabled, setDeveloperDemoEnabled] = useState<boolean>(false);

  // Automatically load static Empower 2nd Edition CSVs from /public/seed/ to hydrate Demo Sandbox
  useEffect(() => {
    let active = true;
    loadStaticStarterBundle({ uid: 'demo_owner_hein', displayName: 'Teacher Hein' })
      .then((bundle) => {
        if (!active) return;
        setDemoData((prev) => mergeStarterBundleIntoDemo(prev, bundle));
        setStarterBundleLoaded(true);
      })
      .catch((err) => {
        console.warn('Unable to pre-load static starter CSV bundle:', err);
      });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    document.documentElement.classList.toggle('dark', darkMode);
    try {
      localStorage.setItem('heinfinity_theme', darkMode ? 'dark' : 'light');
    } catch {
      // Ignore storage error
    }
  }, [darkMode]);

  const toggleDarkMode = useCallback(() => {
    setDarkMode((prev) => !prev);
  }, []);

  const dismissStarterSeedProgress = useCallback(() => {
    setStarterSeedProgress(null);
  }, []);

  // Apply language changes to i18next, HTML lang attribute, and dynamic Noto Sans Myanmar font
  useEffect(() => {
    loadMyanmarFontIfNeeded(language);
    if (i18n.language !== language) {
      i18n.changeLanguage(language).catch(() => undefined);
    }
  }, [language]);

  // Live subscription to public settings/translations (Owner-editable Myanmar overrides + Myanmar digits flag)
  useEffect(() => {
    const unsub = onSnapshot(
      doc(db, 'settings', 'translations'),
      (snap) => {
        if (snap.exists()) {
          const data = snap.data() as TranslationsSettings;
          const overrides =
            data.overrides && typeof data.overrides === 'object' ? data.overrides : {};
          const digitsOn = Boolean(data.myanmarDigits);
          setTranslationOverrides(overrides);
          setMyanmarDigitsState(digitsOn);
          setMyanmarDigitsEnabled(digitsOn);
          applyMyanmarOverrides(overrides);
          setTranslationsVersion((v) => v + 1);
        } else {
          setTranslationOverrides({});
          setMyanmarDigitsState(false);
          setMyanmarDigitsEnabled(false);
          applyMyanmarOverrides({});
          setTranslationsVersion((v) => v + 1);
        }
      },
      (err) => {
        console.warn('[Heinfinity i18n] Translations settings listener warning:', err);
      }
    );
    return () => unsub();
  }, []);

  // Live subscription to settings/general for Owner-only developerDemoEnabled toggle
  useEffect(() => {
    if (!profile || profile.role !== 'owner') {
      setDeveloperDemoEnabled(false);
      return;
    }
    const unsub = onSnapshot(
      doc(db, 'settings', 'general'),
      (snap) => {
        if (snap.exists()) {
          const data = snap.data() as GeneralSettings;
          const enabled = Boolean(data.developerDemoEnabled);
          setDeveloperDemoEnabled(enabled);
          if (!enabled) {
            setIsDemoSandbox(false);
            setPreviewRoleState('none');
          }
        } else {
          setDeveloperDemoEnabled(false);
        }
      },
      () => undefined
    );
    return () => unsub();
  }, [profile]);

  // One-time safe migration for pre-existing "hgh" homework in "Private class with Henary"
  const hghMigrationStartedRef = useRef(false);
  useEffect(() => {
    if (!profile || isDemoSandbox) return;
    if (profile.role !== 'owner' && profile.role !== 'admin' && profile.role !== 'teacher') return;
    if (hghMigrationStartedRef.current) return;
    const DONE_KEY = 'heinfinity_hgh_migration_done_v1';
    try {
      if (localStorage.getItem(DONE_KEY) === '1') {
        hghMigrationStartedRef.current = true;
        return;
      }
    } catch {
      // ignore
    }
    hghMigrationStartedRef.current = true;
    runOneTimeHghHomeworkMigration({
      uid: profile.uid,
      email: profile.email,
      displayName: profile.displayName,
    })
      .then(() => {
        try {
          localStorage.setItem(DONE_KEY, '1');
        } catch {
          // ignore
        }
      })
      .catch(() => undefined);
  }, [profile, isDemoSandbox]);

  // Sync signed-in user's preferred language (or default to Myanmar for MM country / my browser)
  useEffect(() => {
    if (!profile || isDemoSandbox) return;
    if (profile.language === 'en' || profile.language === 'my') {
      setLanguageState(profile.language);
      saveVisitorLanguage(profile.language);
      return;
    }
    const savedVisitor = readSavedVisitorLanguage();
    const resolved = savedVisitor || detectDefaultLanguage(profile.country);
    setLanguageState(resolved);
    saveVisitorLanguage(resolved);
  }, [profile, isDemoSandbox]);

  const setLanguage = useCallback(
    async (nextLang: AppLanguage) => {
      const cleanLang: AppLanguage = nextLang === 'my' ? 'my' : 'en';
      setLanguageState(cleanLang);
      saveVisitorLanguage(cleanLang);
      loadMyanmarFontIfNeeded(cleanLang);
      await i18n.changeLanguage(cleanLang);
      if (isDemoSandbox) {
        // Demo mode NEVER writes to Firestore
        return;
      }
      if (firebaseUser && profile?.uid) {
        setProfile((prev) => (prev ? { ...prev, language: cleanLang } : prev));
        try {
          await updateUserLanguage(profile.uid, cleanLang);
        } catch (err) {
          console.warn('[Heinfinity i18n] Could not persist language to user profile:', err);
        }
      }
    },
    [firebaseUser, isDemoSandbox, profile?.uid]
  );

  // Sync Firebase Auth & User Profile document
  useEffect(() => {
    let unsubProfile: (() => void) | null = null;
    let unsubSec: (() => void) | null = null;
    let currentAuthUid: string | null = null;
    let persistenceReadyComplete = false;

    authPersistenceReady.finally(() => {
      persistenceReadyComplete = true;
      if (!auth.currentUser) {
        setLoading(false);
      }
    });

    const unsubAuth = onAuthStateChanged(auth, async (fbUser) => {
      if (unsubProfile) {
        unsubProfile();
        unsubProfile = null;
      }
      if (unsubSec) {
        unsubSec();
        unsubSec = null;
      }

      currentAuthUid = fbUser?.uid ?? null;
      setFirebaseUser(fbUser);
      setAuthError(null);

      if (!fbUser) {
        setProfile(null);
        if (persistenceReadyComplete) {
          setLoading(false);
        }
        return;
      }

      // CRITICAL: Hold loading = true while resolving/bootstrapping users/{uid}
      // so RoleGuard waits for both onAuthStateChanged AND the Firestore profile before redirecting!
      setLoading(true);
      setIsDemoSandbox(false);

      const emailLower = (fbUser.email || '').trim().toLowerCase();
      const isOwnerEmail = emailLower === OWNER_EMAIL;
      const userRef = doc(db, 'users', fbUser.uid);
      let resolvedInitialProfile: UserProfile | null = null;

      // Immediately guarantee Owner profile even while Firestore doc is loading
      if (isOwnerEmail) {
        const immediateOwner = buildUserProfileFromAuth(fbUser, {
          assignedRole: 'owner',
          status: 'Active',
        });
        resolvedInitialProfile = immediateOwner;
        setProfile((prev) =>
          prev && prev.uid === fbUser.uid
            ? { ...prev, role: 'owner', status: 'Active' }
            : immediateOwner
        );
      }

      try {
        const snap = await getDoc(userRef);
        if (currentAuthUid !== fbUser.uid) return;

        if (!snap.exists()) {
          const now = new Date().toISOString();
          let assignedRole: UserRole = 'pending';
          let status: 'Active' | 'Pending' = 'Pending';
          let isVolunteer = false;
          let hourlyRateMmk = 0;
          let linkedStudentId = '';

          if (isOwnerEmail) {
            assignedRole = 'owner';
            status = 'Active';
          } else if (emailLower && fbUser.emailVerified) {
            // Check owner-issued invite in /roles/{email}
            try {
              const inviteSnap = await getDoc(doc(db, 'roles', emailLower));
              if (inviteSnap.exists()) {
                const invite = inviteSnap.data() as RoleInvite;
                if (invite.active) {
                  assignedRole = invite.role;
                  status = 'Active';
                  isVolunteer = Boolean(invite.isVolunteer);
                  hourlyRateMmk = Number(invite.hourlyRateMmk) || 0;
                  linkedStudentId = invite.linkedStudentId || '';
                }
              }
            } catch (inviteErr) {
              console.warn('[Heinfinity Auth] Unable to check /roles invite for new user:', inviteErr);
            }
          }

          const newProfile = buildUserProfileFromAuth(fbUser, {
            assignedRole,
            status,
            isVolunteer,
            hourlyRateMmk,
            linkedStudentId,
            now,
          });

          resolvedInitialProfile = newProfile;
          setProfile(newProfile);
          await setDoc(userRef, newProfile);
        } else {
          let existingProfile = normalizeUserProfile(snap.data() as UserProfile);

          // Owner email is always recognised as 'owner' and 'Active'
          if (isOwnerEmail && (existingProfile.role !== 'owner' || existingProfile.status !== 'Active')) {
            const now = new Date().toISOString();
            existingProfile = {
              ...existingProfile,
              role: 'owner',
              status: 'Active',
              updatedAt: now,
            };
            try {
              await setDoc(userRef, existingProfile, { merge: true });
            } catch (ownerSyncErr) {
              console.warn('[Heinfinity Auth] Could not persist owner role upgrade:', ownerSyncErr);
            }
          } else if (
            !isOwnerEmail &&
            existingProfile.role === 'pending' &&
            emailLower &&
            fbUser.emailVerified
          ) {
            // If user previously signed in as 'pending' and the Owner later added an invite in /roles/{email},
            // automatically upgrade their profile role to match the active invite.
            try {
              const inviteSnap = await getDoc(doc(db, 'roles', emailLower));
              if (inviteSnap.exists()) {
                const invite = inviteSnap.data() as RoleInvite;
                if (invite.active && invite.role) {
                  const now = new Date().toISOString();
                  const upgradedProfile: UserProfile = {
                    ...existingProfile,
                    role: invite.role,
                    status: 'Active',
                    ...(invite.isVolunteer !== undefined
                      ? { isVolunteer: Boolean(invite.isVolunteer) }
                      : {}),
                    ...(invite.hourlyRateMmk !== undefined
                      ? { hourlyRateMmk: Number(invite.hourlyRateMmk) || 0 }
                      : {}),
                    ...(invite.linkedStudentId
                      ? { linkedStudentId: invite.linkedStudentId }
                      : {}),
                    updatedAt: now,
                  };
                  await setDoc(userRef, upgradedProfile);
                  existingProfile = upgradedProfile;
                }
              }
            } catch (upgradeErr) {
              console.warn('[Heinfinity Auth] Pending user invite upgrade check skipped:', upgradeErr);
            }
          }

          resolvedInitialProfile = existingProfile;
          saveCachedUserProfile(existingProfile);
          if (currentAuthUid === fbUser.uid) {
            setProfile(existingProfile);
          }
        }
      } catch (err) {
        if (currentAuthUid !== fbUser.uid) return;
        const cachedProfile = loadCachedUserProfile(fbUser.uid);
        const fallbackRole: UserRole = isOwnerEmail
          ? 'owner'
          : cachedProfile?.role || 'pending';
        const fallbackProfile =
          cachedProfile && (!isOwnerEmail || cachedProfile.role === 'owner')
            ? cachedProfile
            : buildUserProfileFromAuth(fbUser, {
                assignedRole: fallbackRole,
                status: isOwnerEmail ? 'Active' : cachedProfile?.status || 'Pending',
              });
        resolvedInitialProfile = fallbackProfile;
        saveCachedUserProfile(fallbackProfile);
        setProfile((prev) => prev || fallbackProfile);
        if (isFirestoreQuotaError(err)) {
          console.warn('[Heinfinity Auth] Firestore quota reached during profile read; using cached profile.');
          setAuthError(null);
        } else {
          console.warn('[Heinfinity Auth] Profile bootstrap/read warning:', err);
          setAuthError(
            err instanceof Error ? err.message : 'Unable to initialize your profile. Please retry.'
          );
        }
      }

      if (currentAuthUid !== fbUser.uid) return;

      // Live profile subscription
      unsubProfile = onSnapshot(
        userRef,
        (docSnap) => {
          if (currentAuthUid !== fbUser.uid) return;
          if (docSnap.exists()) {
            const raw = normalizeUserProfile(docSnap.data() as UserProfile);
            const p: UserProfile =
              isOwnerEmail && (raw.role !== 'owner' || raw.status !== 'Active')
                ? { ...raw, role: 'owner', status: 'Active' }
                : raw;
            saveCachedUserProfile(p);
            setProfile((prev) => {
              if (
                prev &&
                prev.uid === p.uid &&
                prev.role === p.role &&
                prev.status === p.status &&
                prev.displayName === p.displayName &&
                prev.language === p.language &&
                prev.timeZone === p.timeZone &&
                prev.updatedAt === p.updatedAt
              ) {
                return prev;
              }
              return p;
            });

            // Load admin security settings ONLY if owner/admin
            if ((p.role === 'owner' || p.role === 'admin') && !unsubSec) {
              unsubSec = onSnapshot(
                doc(db, 'settings', 'security'),
                (secSnap) => {
                  if (secSnap.exists()) {
                    setSecuritySettings(secSnap.data() as SecuritySettings);
                  }
                },
                (secErr) => {
                  console.warn('[Heinfinity Auth] Security settings snapshot warning:', secErr);
                }
              );
            }
          } else if (resolvedInitialProfile) {
            setProfile((prev) => prev || resolvedInitialProfile);
          }
          setLoading(false);
        },
        (error) => {
          console.warn(`[Heinfinity Auth] Live profile listener warning on users/${fbUser.uid}:`, error);
          if (resolvedInitialProfile) {
            setProfile((prev) => prev || resolvedInitialProfile);
          }
          setLoading(false);
        }
      );
    });

    return () => {
      unsubAuth();
      if (unsubProfile) unsubProfile();
      if (unsubSec) unsubSec();
    };
  }, []);

  // Section B2: 60-minute inactivity auto-sign-out for Admin/Owner sessions
  useEffect(() => {
    const isAdminSession =
      !isDemoSandbox && profile && (profile.role === 'owner' || profile.role === 'admin');
    if (!isAdminSession) {
      setMinutesUntilAutoLogout(null);
      return;
    }

    const timeoutMs = (securitySettings.adminTimeoutMinutes || 60) * 60 * 1000;
    const resetActivity = () => {
      lastActivityRef.current = Date.now();
    };

    const events = ['mousedown', 'keydown', 'touchstart', 'scroll'];
    events.forEach((e) => window.addEventListener(e, resetActivity, { passive: true }));

    const interval = window.setInterval(() => {
      const elapsed = Date.now() - lastActivityRef.current;
      const remainingMin = Math.max(0, Math.ceil((timeoutMs - elapsed) / 60000));
      setMinutesUntilAutoLogout(remainingMin);
      if (elapsed >= timeoutMs) {
        try {
          sessionStorage.removeItem('heinfinity_admin_pin_ok');
        } catch {
          // Ignore
        }
        setAdminPinVerified(false);
        signOut(auth).catch(() => undefined);
      }
    }, 30000);

    return () => {
      events.forEach((e) => window.removeEventListener(e, resetActivity));
      window.clearInterval(interval);
    };
  }, [profile, isDemoSandbox, securitySettings.adminTimeoutMinutes]);

  const signInWithGoogle = useCallback(async () => {
    setAuthError(null);
    try {
      try {
        sessionStorage.setItem(POST_LOGIN_REDIRECT_KEY, '1');
      } catch {
        // Ignore storage error
      }
      await authPersistenceReady;
      await setPersistence(auth, browserLocalPersistence);
      setLoading(true);
      await signInWithPopup(auth, googleProvider);
    } catch (err) {
      console.error('[Heinfinity Auth] signInWithPopup error:', err);
      const code = (err as { code?: string })?.code || '';
      const msg = err instanceof Error ? err.message : 'Google Sign-In failed.';

      try {
        sessionStorage.removeItem(POST_LOGIN_REDIRECT_KEY);
      } catch {
        // Ignore
      }
      if (!auth.currentUser) {
        setLoading(false);
      }

      const isPopupBlockedOrClosed =
        code === 'auth/popup-blocked' ||
        code === 'auth/popup-closed-by-user' ||
        code === 'auth/cancelled-popup-request' ||
        code === 'auth/operation-not-supported-in-this-environment' ||
        msg.includes('popup-blocked') ||
        msg.includes('popup-closed-by-user');

      if (isPopupBlockedOrClosed) {
        const isMyanmar = (i18n.resolvedLanguage || i18n.language || 'en') === 'my';
        setAuthError(
          isMyanmar
            ? 'ဤဆိုက်အတွက် pop-up ကို ခွင့်ပြုပြီး ထပ်မံကြိုးစားပါ။'
            : 'Please allow pop-ups for this site and try again.'
        );
      } else {
        setAuthError(msg);
      }
    }
  }, []);

  const logout = useCallback(async () => {
    setIsDemoSandbox(false);
    setPreviewRoleState('none');
    try {
      sessionStorage.removeItem('heinfinity_admin_pin_ok');
      sessionStorage.removeItem(POST_LOGIN_REDIRECT_KEY);
    } catch {
      // Ignore
    }
    setAdminPinVerified(false);
    if (auth.currentUser) {
      await signOut(auth);
    }
  }, []);

  const setPreviewRole = useCallback((role: PreviewRole) => {
    setPreviewRoleState(role);
  }, []);

  const setOwnerViewMode = useCallback((mode: OwnerViewMode) => {
    setOwnerViewModeState(mode);
    try {
      localStorage.setItem(OWNER_VIEW_MODE_KEY, mode);
    } catch {
      // Ignore storage error
    }
  }, []);

  const enterDemoSandbox = useCallback(
    (role: Exclude<PreviewRole, 'none'>) => {
      // Strictly Owner-only and only when Developer › Demo workspace is switched ON
      if (!profile || profile.role !== 'owner' || !developerDemoEnabled) {
        return;
      }
      setIsDemoSandbox(true);
      setPreviewRoleState(role);
    },
    [profile, developerDemoEnabled]
  );

  const exitDemoSandbox = useCallback(() => {
    setIsDemoSandbox(false);
    setPreviewRoleState('none');
  }, []);

  const verifyAdminPin = useCallback(
    async (pin: string) => {
      if (!securitySettings.adminPinEnabled || !securitySettings.adminPinHash) {
        setAdminPinVerified(true);
        return true;
      }
      const hashed = await sha256Hex(pin.trim());
      if (hashed === securitySettings.adminPinHash) {
        try {
          sessionStorage.setItem('heinfinity_admin_pin_ok', 'true');
        } catch {
          // Ignore
        }
        setAdminPinVerified(true);
        return true;
      }
      return false;
    },
    [securitySettings]
  );

  // Determine effective profile & role:
  // Owner (heintayzabusinessmail@gmail.com) is ALWAYS recognised as role = 'owner' and status = 'Active',
  // even while the Firestore users/{uid} document is still loading.
  let effectiveProfile: UserProfile | null = profile;
  const isGuaranteedOwner =
    !isDemoSandbox &&
    Boolean(firebaseUser) &&
    (firebaseUser?.email || '').trim().toLowerCase() === OWNER_EMAIL;

  if (isGuaranteedOwner && !effectiveProfile && firebaseUser) {
    effectiveProfile = buildUserProfileFromAuth(firebaseUser, {
      assignedRole: 'owner',
      status: 'Active',
    });
  } else if (
    isGuaranteedOwner &&
    effectiveProfile &&
    (effectiveProfile.role !== 'owner' || effectiveProfile.status !== 'Active')
  ) {
    effectiveProfile = {
      ...effectiveProfile,
      role: 'owner',
      status: 'Active',
    };
  }

  if (isDemoSandbox) {
    if (previewRole === 'teacher') {
      effectiveProfile = demoData.users.find((u) => u.role === 'teacher') || demoData.users[1];
    } else if (previewRole === 'student') {
      effectiveProfile = demoData.users.find((u) => u.uid === 'demo_stu_aung') || demoData.users[2];
    } else if (previewRole === 'guardian') {
      effectiveProfile = demoData.users.find((u) => u.role === 'guardian') || demoData.users[10];
    } else {
      effectiveProfile = demoData.users[0];
    }
  } else if (
    effectiveProfile?.role === 'owner' &&
    (previewRole === 'student' || previewRole === 'guardian')
  ) {
    if (previewRole === 'student') {
      effectiveProfile = demoData.users.find((u) => u.uid === 'demo_stu_aung') || effectiveProfile;
    } else if (previewRole === 'guardian') {
      effectiveProfile =
        demoData.users.find((u) => u.role === 'guardian') || effectiveProfile;
    }
  }

  const effectiveRole: UserRole | null = effectiveProfile?.role ?? null;
  const userTimeZone = normalizeTimeZone(effectiveProfile?.timeZone || detectBrowserTimeZone());

  const updateMyTimeZone = useCallback(
    async (payload: {
      country: string;
      countryName: string;
      timeZone: string;
      city?: string;
      timeZoneConfirmed?: boolean;
    }) => {
      const cleanTz = normalizeTimeZone(payload.timeZone);
      const targetUid = effectiveProfile?.uid;
      if (!targetUid) return;
      const now = new Date().toISOString();
      if (isDemoSandbox || (profile?.role === 'owner' && previewRole !== 'none' && previewRole !== 'owner')) {
        setDemoData((prev) => ({
          ...prev,
          users: prev.users.map((u) =>
            u.uid === targetUid
              ? {
                  ...u,
                  country: payload.country,
                  countryName: payload.countryName,
                  timeZone: cleanTz,
                  timeZoneConfirmed: payload.timeZoneConfirmed ?? true,
                  city: payload.city || u.city,
                  updatedAt: now,
                }
              : u
          ),
        }));
      } else {
        await updateUserLocationTimeZone(targetUid, {
          country: payload.country,
          countryName: payload.countryName,
          timeZone: cleanTz,
          timeZoneConfirmed: payload.timeZoneConfirmed ?? true,
          city: payload.city,
        });
      }
    },
    [effectiveProfile?.uid, isDemoSandbox, profile?.role, previewRole]
  );

  const resyncStarterBank = useCallback(
    async (options?: {
      forceResync?: boolean;
      customCsvTexts?: {
        empowerStructureCsv?: string;
        lessonPracticeCsv?: string;
        b2UnitBankCsv?: string;
      };
    }) => {
      const actor = {
        uid: profile?.uid || effectiveProfile?.uid || 'demo_owner_hein',
        displayName: profile?.displayName || effectiveProfile?.displayName || 'Teacher Hein',
      };

      if (isDemoSandbox || !profile || (profile.role !== 'owner' && profile.role !== 'admin')) {
        clearStarterBundleCache();
        setStarterSeedProgress({
          phase: 'fetching',
          label: 'Refreshing Empower starter bank in demo workspace…',
          completed: 1,
          total: 3,
        });
        let bundle: ParsedStarterBundle;
        if (options?.customCsvTexts) {
          const { parseStarterBundleFromCsvTexts, SEED_CSV_PATHS } = await import(
            '../services/starterSeedService'
          );
          const [sCsv, pCsv, bCsv] = await Promise.all([
            options.customCsvTexts.empowerStructureCsv
              ? Promise.resolve(options.customCsvTexts.empowerStructureCsv)
              : fetch(SEED_CSV_PATHS.empowerStructure).then((r) => r.text()),
            options.customCsvTexts.lessonPracticeCsv
              ? Promise.resolve(options.customCsvTexts.lessonPracticeCsv)
              : fetch(SEED_CSV_PATHS.lessonPractice).then((r) => r.text()),
            options.customCsvTexts.b2UnitBankCsv
              ? Promise.resolve(options.customCsvTexts.b2UnitBankCsv)
              : fetch(SEED_CSV_PATHS.b2UnitBank).then((r) => r.text()),
          ]);
          bundle = parseStarterBundleFromCsvTexts(
            { empowerStructureCsv: sCsv, lessonPracticeCsv: pCsv, b2UnitBankCsv: bCsv },
            actor
          );
        } else {
          bundle = await loadStaticStarterBundle(actor);
        }
        setDemoData((prev) => mergeStarterBundleIntoDemo(prev, bundle));
        setStarterBundleLoaded(true);
        const total =
          bundle.lessonPracticeQuestions.length + bundle.b2BankQuestions.length;
        setStarterSeedProgress({
          phase: 'done',
          label: `Loaded ${bundle.contentLessons.length} lessons · ${bundle.lessonPracticeQuizzes.length + bundle.b2ReviewQuizzes.length} sets · ${total.toLocaleString()} questions`,
          completed: total,
          total,
        });
        window.setTimeout(() => setStarterSeedProgress(null), 5000);
        return {
          writtenCount: total,
          preservedOwnerEdits: 0,
          skippedAlreadySeeded: false,
          failedDocs: [],
        };
      }

      try {
        clearStarterBundleCache();
        const res = await syncStarterBankToFirestore({
          actor,
          forceResync: options?.forceResync ?? true,
          customCsvTexts: options?.customCsvTexts,
          onProgress: (p) => setStarterSeedProgress(p),
        });
        setDemoData((prev) => mergeStarterBundleIntoDemo(prev, res.bundle));
        setStarterBundleLoaded(true);
        if (res.skippedAlreadySeeded) {
          setStarterSeedProgress(null);
        } else {
          window.setTimeout(() => setStarterSeedProgress(null), 6000);
        }
        return {
          writtenCount: res.writtenCount,
          preservedOwnerEdits: res.preservedOwnerEdits,
          skippedAlreadySeeded: res.skippedAlreadySeeded,
          failedDocs: res.failedDocs || [],
        };
      } catch (err) {
        setStarterSeedProgress({
          phase: 'error',
          label: err instanceof Error ? err.message : 'Unable to sync starter bank to Firestore.',
          completed: 0,
          total: 1,
        });
        throw err;
      }
    },
    [effectiveProfile?.displayName, effectiveProfile?.uid, isDemoSandbox, profile]
  );

  // Static starter bundle is already pre-loaded from /public/seed/ CSVs on mount;
  // never trigger automatic 3,900-doc Firestore batch writes on page load (manual sync remains available in Content Studio).
  useEffect(() => {
    if (isDemoSandbox || !profile || profile.role !== 'owner') return;
    if (ownerAutoSeedTriggeredRef.current === profile.uid) return;
    ownerAutoSeedTriggeredRef.current = profile.uid;
    setStarterSeedProgress(null);
  }, [isDemoSandbox, profile]);

  return (
    <AuthContext.Provider
      value={{
        firebaseUser,
        profile,
        effectiveProfile,
        effectiveRole,
        loading,
        authError,
        isDemoSandbox,
        demoData,
        setDemoData,
        previewRole,
        setPreviewRole,
        ownerViewMode,
        setOwnerViewMode,
        enterDemoSandbox,
        exitDemoSandbox,
        signInWithGoogle,
        logout,
        darkMode,
        toggleDarkMode,
        securitySettings,
        adminPinVerified,
        verifyAdminPin,
        minutesUntilAutoLogout,
        userTimeZone,
        updateMyTimeZone,
        language,
        setLanguage,
        myanmarDigits,
        translationOverrides,
        translationsVersion,
        developerDemoEnabled,
        starterBundleLoaded,
        starterSeedProgress,
        dismissStarterSeedProgress,
        resyncStarterBank,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
};

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
