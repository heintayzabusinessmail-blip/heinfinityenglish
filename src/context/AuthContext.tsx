import React, { createContext, useContext, useEffect, useState, useCallback, useRef } from 'react';
import { onAuthStateChanged, signInWithPopup, signOut, User as FirebaseUser } from 'firebase/auth';
import { doc, getDoc, onSnapshot, setDoc } from 'firebase/firestore';
import { auth, db, googleProvider, handleFirestoreError, OperationType } from '../firebase/config';
import { buildDemoDataset, DemoDataset } from '../data/demoData';
import { RoleInvite, SecuritySettings, UserProfile, UserRole } from '../types/hq';
import { generateReferralCode, OWNER_EMAIL, sha256Hex } from '../utils/myanmar';
import {
  detectBrowserTimeZone,
  normalizeTimeZone,
  suggestCountryFromTimeZone,
} from '../utils/worldTime';
import { updateUserLocationTimeZone } from '../services/firestoreService';
import {
  clearStarterBundleCache,
  loadStaticStarterBundle,
  ParsedStarterBundle,
  StarterSeedProgress,
  syncStarterBankToFirestore,
} from '../services/starterSeedService';

export type PreviewRole = 'none' | 'owner' | 'teacher' | 'student' | 'guardian';
export type OwnerViewMode = 'owner' | 'teacher';
const OWNER_VIEW_MODE_KEY = 'heinfinity_owner_view_mode';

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
  }) => Promise<{ writtenCount: number; preservedOwnerEdits: number; skippedAlreadySeeded: boolean }>;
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
    return localStorage.getItem(OWNER_VIEW_MODE_KEY) === 'teacher' ? 'teacher' : 'owner';
  });
  const [starterBundleLoaded, setStarterBundleLoaded] = useState(false);
  const [starterSeedProgress, setStarterSeedProgress] = useState<StarterSeedProgress | null>(null);
  const ownerAutoSeedTriggeredRef = useRef<string | null>(null);

  // Theme
  const [darkMode, setDarkMode] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    return localStorage.getItem('heinfinity_theme') === 'dark';
  });

  // Admin PIN + 60-minute inactivity timeout
  const [securitySettings, setSecuritySettings] = useState<SecuritySettings>({
    adminPinEnabled: false,
    adminTimeoutMinutes: 60,
  });
  const [adminPinVerified, setAdminPinVerified] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    return sessionStorage.getItem('heinfinity_admin_pin_ok') === 'true';
  });
  const [minutesUntilAutoLogout, setMinutesUntilAutoLogout] = useState<number | null>(null);
  const lastActivityRef = useRef<number>(Date.now());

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
    localStorage.setItem('heinfinity_theme', darkMode ? 'dark' : 'light');
  }, [darkMode]);

  const toggleDarkMode = useCallback(() => {
    setDarkMode((prev) => !prev);
  }, []);

  const dismissStarterSeedProgress = useCallback(() => {
    setStarterSeedProgress(null);
  }, []);

  // Sync Firebase Auth & User Profile document
  useEffect(() => {
    let unsubProfile: (() => void) | null = null;
    let unsubSec: (() => void) | null = null;

    const unsubAuth = onAuthStateChanged(auth, async (fbUser) => {
      if (unsubProfile) {
        unsubProfile();
        unsubProfile = null;
      }
      if (unsubSec) {
        unsubSec();
        unsubSec = null;
      }

      setFirebaseUser(fbUser);
      setAuthError(null);

      if (!fbUser) {
        setProfile(null);
        setLoading(false);
        return;
      }

      // Real login exits local unauthenticated sandbox
      setIsDemoSandbox(false);

      const userRef = doc(db, 'users', fbUser.uid);
      try {
        const snap = await getDoc(userRef);
        if (!snap.exists()) {
          const emailLower = (fbUser.email || '').toLowerCase();
          const now = new Date().toISOString();
          let assignedRole: UserRole = 'pending';
          let status: 'Active' | 'Pending' = 'Pending';
          let isVolunteer = false;
          let hourlyRateMmk = 0;
          let linkedStudentId = '';

          if (emailLower === OWNER_EMAIL && fbUser.emailVerified) {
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
            } catch {
              // No invite exists; remain pending
            }
          }

          const detectedTz = detectBrowserTimeZone();
          const suggestedLoc = suggestCountryFromTimeZone(detectedTz);
          const isOwnerAccount = assignedRole === 'owner';
          const newProfile: UserProfile = {
            uid: fbUser.uid,
            email: emailLower || `${fbUser.uid}@heinfinity.local`,
            displayName: (fbUser.displayName || (isOwnerAccount ? 'Teacher Hein' : 'Heinfinity Member')).slice(0, 120),
            photoUrl: (fbUser.photoURL || '').slice(0, 500),
            role: assignedRole,
            city: suggestedLoc.tzOption.city || 'Yangon',
            country: suggestedLoc.country.code,
            countryName: suggestedLoc.country.name,
            timeZone: detectedTz,
            timeZoneConfirmed: false,
            isVolunteer,
            hourlyRateMmk,
            linkedStudentId,
            referralCode: generateReferralCode(fbUser.displayName || 'HEIN'),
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
            status,
            createdAt: now,
            updatedAt: now,
          };

          await setDoc(userRef, newProfile);
        }
      } catch (err) {
        console.error('Profile bootstrap error:', err);
        setAuthError(
          err instanceof Error ? err.message : 'Unable to initialize your profile. Please retry.'
        );
      }

      // Live profile subscription
      unsubProfile = onSnapshot(
        userRef,
        (docSnap) => {
          if (docSnap.exists()) {
            const p = docSnap.data() as UserProfile;
            setProfile(p);

            // Load admin security settings ONLY if owner/admin
            if ((p.role === 'owner' || p.role === 'admin') && !unsubSec) {
              unsubSec = onSnapshot(
                doc(db, 'settings', 'security'),
                (secSnap) => {
                  if (secSnap.exists()) {
                    setSecuritySettings(secSnap.data() as SecuritySettings);
                  }
                },
                () => {
                  // Ignore if not yet initialized
                }
              );
            }
          }
          setLoading(false);
        },
        (error) => {
          setLoading(false);
          handleFirestoreError(error, OperationType.GET, `users/${fbUser.uid}`);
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
        sessionStorage.removeItem('heinfinity_admin_pin_ok');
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
      await signInWithPopup(auth, googleProvider);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Google Sign-In failed.';
      if (!msg.includes('popup-closed-by-user')) {
        setAuthError(msg);
      }
    }
  }, []);

  const logout = useCallback(async () => {
    setIsDemoSandbox(false);
    setPreviewRoleState('none');
    sessionStorage.removeItem('heinfinity_admin_pin_ok');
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

  const enterDemoSandbox = useCallback((role: Exclude<PreviewRole, 'none'>) => {
    setIsDemoSandbox(true);
    setPreviewRoleState(role);
  }, []);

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
        sessionStorage.setItem('heinfinity_admin_pin_ok', 'true');
        setAdminPinVerified(true);
        return true;
      }
      return false;
    },
    [securitySettings]
  );

  // Determine effective profile & role:
  // REAL students/teachers/guardians/pending NEVER get role-switching!
  // And when the REAL Owner switches to "Teacher view", effectiveProfile stays their real Owner profile (role: 'owner', uid: profile.uid)
  // so they see ONLY their own assigned classes in TeacherPortal while keeping full owner rights!
  let effectiveProfile: UserProfile | null = profile;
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
  } else if (profile?.role === 'owner' && (previewRole === 'student' || previewRole === 'guardian')) {
    if (previewRole === 'student') {
      effectiveProfile = demoData.users.find((u) => u.uid === 'demo_stu_aung') || profile;
    } else if (previewRole === 'guardian') {
      effectiveProfile = demoData.users.find((u) => u.role === 'guardian') || profile;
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
        return { writtenCount: total, preservedOwnerEdits: 0, skippedAlreadySeeded: false };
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

  // Automatic one-time Firestore seeding on first Owner sign-in (checks settings/seed first)
  useEffect(() => {
    if (isDemoSandbox || !profile || profile.role !== 'owner') return;
    if (ownerAutoSeedTriggeredRef.current === profile.uid) return;
    ownerAutoSeedTriggeredRef.current = profile.uid;

    let cancelled = false;
    syncStarterBankToFirestore({
      actor: { uid: profile.uid, displayName: profile.displayName || 'Teacher Hein' },
      forceResync: false,
      onProgress: (p) => {
        if (!cancelled) setStarterSeedProgress(p);
      },
    })
      .then((res) => {
        if (cancelled) return;
        setDemoData((prev) => mergeStarterBundleIntoDemo(prev, res.bundle));
        setStarterBundleLoaded(true);
        if (res.skippedAlreadySeeded) {
          setStarterSeedProgress(null);
        } else {
          window.setTimeout(() => {
            if (!cancelled) setStarterSeedProgress(null);
          }, 5500);
        }
      })
      .catch((err) => {
        if (cancelled) return;
        console.error('Automatic starter bank sync failed:', err);
        setStarterSeedProgress({
          phase: 'error',
          label: 'Automatic starter seed paused — you can retry in Content Studio.',
          detail: err instanceof Error ? err.message : undefined,
          completed: 0,
          total: 1,
        });
      });

    return () => {
      cancelled = true;
    };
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
