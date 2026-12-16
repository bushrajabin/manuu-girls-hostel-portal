import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import {
  createUserWithEmailAndPassword,
  onAuthStateChanged,
  sendEmailVerification,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut,
  updateProfile,
  type User,
} from 'firebase/auth';
import {
  collection,
  doc,
  getDoc,
  getDocs,
  limit,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
} from 'firebase/firestore';
import {
  Eye,
  EyeOff,
  Home,
  Lightbulb,
  LogOut,
  MailCheck,
  MessageSquareWarning,
  Utensils,
} from 'lucide-react';
import {
  auth,
  db,
  googleProvider,
  handleFirestoreError,
  OperationType,
  WARDEN_BOOTSTRAP_EMAIL,
} from './firebase';
import { OfflineIndicator } from './components/OfflineIndicator';
import { ProfileOnboarding } from './components/ProfileOnboarding';
import { PWAInstallButton } from './components/PWAInstallButton';
import { StudentPortal, type StudentTabId } from './components/StudentPortal';
import { ThemeToggle } from './components/ThemeToggle';
import { WardenDashboard } from './components/WardenDashboard';
import {
  formatIndianPhoneE164,
  getPhoneValidationHint,
  isValidIndianPhoneDigits,
  sanitizeIndianPhoneDigits,
} from './utils/phone';
import type {
  Complaint,
  FoodFeedback,
  HostelBlock,
  HostelConfig,
  MessStats,
  StudentDirectoryEntry,
  Suggestion,
  UserProfile,
} from './types';

type AuthMode = 'login' | 'register';

const HOSTEL_BLOCKS: HostelBlock[] = ['Qurratul Ain', 'Gulzar', 'Ismat'];
const FLOORS = ['Ground', 'Floor 1', 'Floor 2'];

const DEFAULT_HOSTEL_CONFIG: HostelConfig = {
  hostelName: 'MANUU Girls Hostel (Qurratul Ain, Gulzar & Ismat)',
  campusAddress: 'Maulana Azad National Urdu University, Gachibowli, Hyderabad 500032',
  centerLat: 17.42676,
  centerLng: 78.36025,
  radiusMeters: 350,
  maxAccuracyMeters: 150,
  strictGeofenceOnly: true,
  updatedByUid: 'system',
};

function formatAuthError(err: unknown): string {
  const code =
    typeof err === 'object' && err !== null && 'code' in err
      ? String((err as { code?: unknown }).code)
      : '';

  if (code === 'auth/operation-not-allowed') {
    return 'Email/Password sign-in is not enabled in Firebase Console (Authentication -> Sign-in method -> Email/Password). Please use Continue with Google below or enable Email/Password in Firebase Console.';
  }
  if (code === 'auth/invalid-credential' || code === 'auth/wrong-password') {
    return 'Invalid email or password. Check your credentials or click Forgot password.';
  }
  if (code === 'auth/user-not-found') {
    return 'No account found with this email. Switch to New Registration or Continue with Google.';
  }
  if (code === 'auth/email-already-in-use') {
    return 'This email is already registered. Switch to Login or Continue with Google.';
  }
  if (code === 'auth/weak-password') {
    return 'Please choose a password with at least 6 characters.';
  }
  if (code === 'auth/popup-closed-by-user') {
    return 'Google Sign-In popup was closed before completing login.';
  }
  if (code === 'auth/unauthorized-domain') {
    if (typeof window !== 'undefined' && window.location.hostname === '0.0.0.0') {
      return `Open http://localhost:${window.location.port || '3000'} instead of 0.0.0.0 (Firebase Auth and GPS require localhost or an authorized HTTPS domain).`;
    }
    return `Domain "${typeof window !== 'undefined' ? window.location.hostname : ''}" is not authorized in Firebase Console -> Authentication -> Settings -> Authorized domains.`;
  }
  return err instanceof Error ? err.message : 'Authentication failed. Please try again.';
}

export default function App() {
  const [authReady, setAuthReady] = useState(false);
  const [firebaseUser, setFirebaseUser] = useState<User | null>(null);
  const [emailVerifiedFlag, setEmailVerifiedFlag] = useState(false);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [loadingProfile, setLoadingProfile] = useState(false);
  const [studentTab, setStudentTab] = useState<StudentTabId>('complaints');

  // Auth UI state
  const [authMode, setAuthMode] = useState<AuthMode>('login');
  const [wardenLoginMode, setWardenLoginMode] = useState(false);
  const [authBusy, setAuthBusy] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [authInfo, setAuthInfo] = useState<string | null>(null);
  const pendingIntentRef = useRef<'student' | 'warden' | null>(null);

  // Login inputs
  const [loginEmail, setLoginEmail] = useState('');
  const [loginPassword, setLoginPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);

  // Registration inputs (Student accounts only)
  const [regName, setRegName] = useState('');
  const [regRoll, setRegRoll] = useState('');
  const [regPhone, setRegPhone] = useState('');
  const [regBlock, setRegBlock] = useState<HostelBlock>('Qurratul Ain');
  const [regFloor, setRegFloor] = useState('Floor 1');
  const [regRoom, setRegRoom] = useState('');
  const [regDepartment, setRegDepartment] = useState('');
  const [regEmail, setRegEmail] = useState('');
  const [regPassword, setRegPassword] = useState('');

  // Domain State
  const [complaints, setComplaints] = useState<Complaint[]>([]);
  const [suggestions, setSuggestions] = useState<Suggestion[]>([]);
  const [myFoodFeedback, setMyFoodFeedback] = useState<FoodFeedback[]>([]);
  const [messStats, setMessStats] = useState<MessStats | null>(null);
  const [hostelConfig, setHostelConfig] = useState<HostelConfig>(DEFAULT_HOSTEL_CONFIG);

  const todayIso = new Date().toISOString().slice(0, 10);

  useEffect(() => {
    const unsub = onAuthStateChanged(auth, (user) => {
      setFirebaseUser(user);
      setEmailVerifiedFlag(Boolean(user?.emailVerified));
      setAuthReady(true);
      if (!user) {
        setProfile(null);
      }
    });
    return unsub;
  }, []);

  const loadDomainData = useCallback(
    async (userProfile: UserProfile) => {
      try {
        // Hostel perimeter config
        const cfgSnap = await getDoc(doc(db, 'settings', 'hostelConfig'));
        if (cfgSnap.exists()) {
          setHostelConfig(cfgSnap.data() as HostelConfig);
        } else if (userProfile.role === 'warden') {
          await setDoc(doc(db, 'settings', 'hostelConfig'), {
            ...DEFAULT_HOSTEL_CONFIG,
            updatedByUid: userProfile.uid,
            updatedAt: serverTimestamp(),
          });
        }

        // Student-specific records
        if (userProfile.role === 'student') {
          const cmpQ = query(
            collection(db, 'complaints'),
            where('studentUid', '==', userProfile.uid),
            limit(30)
          );
          const cmpSnap = await getDocs(cmpQ);
          setComplaints(cmpSnap.docs.map((d) => d.data() as Complaint));

          const sugQ = query(
            collection(db, 'suggestions'),
            where('studentUid', '==', userProfile.uid),
            limit(30)
          );
          const sugSnap = await getDocs(sugQ);
          setSuggestions(sugSnap.docs.map((d) => d.data() as Suggestion));

          const fbQ = query(
            collection(db, 'food_feedback'),
            where('studentUid', '==', userProfile.uid),
            limit(20)
          );
          const fbSnap = await getDocs(fbQ);
          setMyFoodFeedback(fbSnap.docs.map((d) => d.data() as FoodFeedback));

          const statsSnap = await getDoc(doc(db, 'mess_stats', todayIso));
          setMessStats(statsSnap.exists() ? (statsSnap.data() as MessStats) : null);
        }
      } catch (err) {
        handleFirestoreError(err, OperationType.LIST, 'portal-sync');
      }
    },
    [todayIso]
  );

  useEffect(() => {
    if (!authReady || !firebaseUser || !emailVerifiedFlag) return;
    let cancelled = false;

    async function fetchProfile() {
      const currentUser = firebaseUser!;
      setLoadingProfile(true);
      try {
        const userRef = doc(db, 'users', currentUser.uid);
        const [snap, adminSnap] = await Promise.all([
          getDoc(userRef),
          getDoc(doc(db, 'admins', currentUser.uid)),
        ]);
        if (cancelled) return;

        const isAdminByEmailOrDoc =
          currentUser.email?.toLowerCase() === WARDEN_BOOTSTRAP_EMAIL.toLowerCase() ||
          adminSnap.exists();

        const loadedProfile = snap.exists() ? (snap.data() as UserProfile) : null;
        const resolvedRole: 'student' | 'warden' =
          isAdminByEmailOrDoc || loadedProfile?.role === 'warden' ? 'warden' : 'student';

        // Strict account separation between Student Login and Warden Login
        const intent = pendingIntentRef.current;
        pendingIntentRef.current = null;

        if (intent === 'warden' && resolvedRole !== 'warden') {
          await signOut(auth);
          if (!cancelled) {
            setWardenLoginMode(false);
            setAuthError('This email belongs to a Student account. Please use Student Login.');
            setProfile(null);
          }
          return;
        }

        if (intent === 'student' && resolvedRole === 'warden') {
          await signOut(auth);
          if (!cancelled) {
            setWardenLoginMode(true);
            setAuthMode('login');
            setAuthError(
              'This email is a Warden / Caretaker account. Please sign in here on Warden Login.'
            );
            setProfile(null);
          }
          return;
        }

        if (loadedProfile) {
          const finalProfile: UserProfile = {
            ...loadedProfile,
            role: resolvedRole,
          };
          setProfile(finalProfile);
          await loadDomainData(finalProfile);
        } else {
          const pendingKey = `manuu_pending_profile_${currentUser.uid}`;
          const pendingRaw = localStorage.getItem(pendingKey);
          if (pendingRaw) {
            try {
              const parsed = JSON.parse(pendingRaw) as Omit<UserProfile, 'uid' | 'role'>;
              const newProfile: UserProfile = {
                ...parsed,
                uid: currentUser.uid,
                email: currentUser.email || parsed.email,
                role: resolvedRole,
              };
              await setDoc(userRef, {
                ...newProfile,
                createdAt: serverTimestamp(),
                updatedAt: serverTimestamp(),
              });

              if (resolvedRole === 'student') {
                try {
                  const studentRef = doc(db, 'students', newProfile.rollNumber);
                  const studentSnap = await getDoc(studentRef);
                  if (studentSnap.exists()) {
                    const entry = studentSnap.data() as StudentDirectoryEntry;
                    if (!entry.linkedUid) {
                      await updateDoc(studentRef, {
                        linkedUid: currentUser.uid,
                        updatedAt: serverTimestamp(),
                      });
                    }
                  }
                } catch {
                  // Non-fatal
                }
              }

              localStorage.removeItem(pendingKey);
              if (cancelled) return;
              setProfile(newProfile);
              await loadDomainData(newProfile);
              return;
            } catch {
              localStorage.removeItem(pendingKey);
            }
          }
          setProfile(null);
        }
      } catch (err) {
        handleFirestoreError(err, OperationType.GET, `users/${currentUser.uid}`);
      } finally {
        if (!cancelled) setLoadingProfile(false);
      }
    }

    fetchProfile();
    return () => {
      cancelled = true;
    };
  }, [authReady, firebaseUser, emailVerifiedFlag, loadDomainData]);

  const handleGoogleSignIn = async () => {
    setAuthError(null);
    setAuthInfo(null);
    setAuthBusy(true);
    pendingIntentRef.current = wardenLoginMode ? 'warden' : 'student';
    try {
      await signInWithPopup(auth, googleProvider);
    } catch (err) {
      pendingIntentRef.current = null;
      setAuthError(formatAuthError(err));
    } finally {
      setAuthBusy(false);
    }
  };

  const handleEmailLogin = async (e: FormEvent) => {
    e.preventDefault();
    setAuthError(null);
    setAuthInfo(null);
    setAuthBusy(true);
    pendingIntentRef.current = wardenLoginMode ? 'warden' : 'student';
    try {
      await signInWithEmailAndPassword(auth, loginEmail.trim(), loginPassword);
    } catch (err) {
      pendingIntentRef.current = null;
      setAuthError(formatAuthError(err));
    } finally {
      setAuthBusy(false);
    }
  };

  const handleForgotPassword = async () => {
    setAuthError(null);
    setAuthInfo(null);
    if (!loginEmail.trim()) {
      setAuthError('Enter your email address first, then click Forgot password.');
      return;
    }
    setAuthBusy(true);
    try {
      await sendPasswordResetEmail(auth, loginEmail.trim());
      setAuthInfo(`Password reset link sent to ${loginEmail.trim()}. Check your inbox.`);
    } catch (err) {
      setAuthError(formatAuthError(err));
    } finally {
      setAuthBusy(false);
    }
  };

  const handleEmailRegister = async (e: FormEvent) => {
    e.preventDefault();
    setAuthError(null);
    setAuthInfo(null);

    const cleanRoll = regRoll.trim().toUpperCase().replace(/[^A-Z0-9_-]/g, '');
    if (cleanRoll.length < 2 || cleanRoll.length > 32) {
      setAuthError('Enter a valid Roll Number / Hostel ID (2–32 characters).');
      return;
    }
    if (!regName.trim() || !regRoom.trim()) {
      setAuthError('Full Name and Room No. are required.');
      return;
    }
    const cleanPhone = sanitizeIndianPhoneDigits(regPhone);
    if (!isValidIndianPhoneDigits(cleanPhone)) {
      setAuthError('Enter a valid 10-digit Indian mobile number (+91) starting with 6–9.');
      return;
    }
    if (regPassword.length < 6) {
      setAuthError('Password must be at least 6 characters.');
      return;
    }

    setAuthBusy(true);
    pendingIntentRef.current = 'student';
    try {
      const cred = await createUserWithEmailAndPassword(auth, regEmail.trim(), regPassword);
      await updateProfile(cred.user, { displayName: regName.trim().slice(0, 100) });

      const pendingProfile = {
        email: regEmail.trim(),
        displayName: regName.trim().slice(0, 100),
        rollNumber: cleanRoll,
        hostelBlock: regBlock,
        floor: regFloor,
        roomNumber: regRoom.trim().slice(0, 24),
        phone: formatIndianPhoneE164(cleanPhone),
        department: regDepartment.trim().slice(0, 80),
      };
      localStorage.setItem(
        `manuu_pending_profile_${cred.user.uid}`,
        JSON.stringify(pendingProfile)
      );

      await sendEmailVerification(cred.user);
      setAuthInfo(
        `Account created! Verification link sent to ${regEmail.trim()}. Verify your email to enter.`
      );
    } catch (err) {
      pendingIntentRef.current = null;
      setAuthError(formatAuthError(err));
    } finally {
      setAuthBusy(false);
    }
  };

  const handleCheckVerification = async () => {
    if (!firebaseUser) return;
    setAuthError(null);
    setAuthBusy(true);
    try {
      await firebaseUser.reload();
      await firebaseUser.getIdToken(true);
      setEmailVerifiedFlag(firebaseUser.emailVerified);
      if (!firebaseUser.emailVerified) {
        setAuthError('Email is not verified yet. Please click the link sent to your inbox.');
      }
    } catch (err) {
      setAuthError(formatAuthError(err));
    } finally {
      setAuthBusy(false);
    }
  };

  const handleResendVerification = async () => {
    if (!firebaseUser) return;
    setAuthError(null);
    setAuthInfo(null);
    setAuthBusy(true);
    try {
      await sendEmailVerification(firebaseUser);
      setAuthInfo(`Verification email resent to ${firebaseUser.email}.`);
    } catch (err) {
      setAuthError(formatAuthError(err));
    } finally {
      setAuthBusy(false);
    }
  };

  const handleSignOut = async () => {
    pendingIntentRef.current = null;
    await signOut(auth);
    setStudentTab('complaints');
    setWardenLoginMode(false);
  };

  if (!authReady || loadingProfile) {
    return (
      <div className="min-h-screen bg-[#F7F5FA] dark:bg-[#0e0b16] flex items-center justify-center p-6">
        <div className="text-center">
          <div className="h-9 w-9 rounded-full border-2 border-purple-700 border-t-transparent animate-spin mx-auto" />
          <p className="mt-3 text-sm font-medium text-slate-600">
            Loading MANUU Girls Hostel Portal...
          </p>
        </div>
      </div>
    );
  }

  // Unauthenticated View (Separate Student & Warden Login / Student New Registration)
  if (!firebaseUser) {
    return (
      <div className="min-h-screen bg-[#F7F5FA] dark:bg-[#0e0b16] flex flex-col transition-colors duration-200">
        <header className="bg-gradient-to-r from-purple-700 via-fuchsia-600 to-pink-500 dark:from-purple-950 dark:via-fuchsia-950 dark:to-pink-950 text-white shadow-sm">
          <div className="max-w-7xl mx-auto px-4 sm:px-6 h-14 sm:h-16 flex items-center justify-between gap-3">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="h-8 w-8 rounded-lg bg-white/20 flex items-center justify-center shrink-0">
                <Home className="w-4 h-4 text-white" />
              </div>
              <span className="font-display text-base sm:text-lg font-bold tracking-tight text-white whitespace-nowrap truncate">
                {wardenLoginMode ? 'Hostel Admin Portal' : 'Girls Hostel Portal'}
              </span>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              <ThemeToggle variant="header" />
              <PWAInstallButton variant="header" />
            </div>
          </div>
        </header>

        <main className="flex-1 flex flex-col items-center justify-center px-4 py-8 sm:py-12">
          <div className="w-full max-w-md bg-white rounded-2xl border border-slate-200 shadow-lg shadow-purple-950/5 p-6 sm:p-8">
            <div className="mb-4">
              <p className="text-[11px] font-semibold uppercase tracking-wider text-purple-700">
                MANUU Girls Hostel · Gachibowli, Hyderabad
              </p>
            </div>

            {!wardenLoginMode ? (
              <div className="flex items-center gap-2.5">
                <button
                  type="button"
                  onClick={() => {
                    setAuthMode('login');
                    setAuthError(null);
                    setAuthInfo(null);
                  }}
                  className={`min-h-[40px] rounded-full px-5 py-2 text-xs sm:text-sm font-semibold transition-all whitespace-nowrap ${
                    authMode === 'login'
                      ? 'bg-purple-700 text-white shadow-xs'
                      : 'border border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  Student Login
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setAuthMode('register');
                    setAuthError(null);
                    setAuthInfo(null);
                  }}
                  className={`min-h-[40px] rounded-full px-5 py-2 text-xs sm:text-sm font-semibold transition-all whitespace-nowrap ${
                    authMode === 'register'
                      ? 'bg-purple-700 text-white shadow-xs'
                      : 'border border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  New Registration
                </button>
              </div>
            ) : (
              <div className="rounded-xl border border-purple-200 bg-purple-50 px-3.5 py-2.5">
                <p className="text-xs font-bold text-purple-900">Warden / Caretaker Login</p>
                <p className="text-[11px] text-purple-800 mt-0.5">
                  Authorized Warden accounts only. Students should use Student Login.
                </p>
              </div>
            )}

            {wardenLoginMode || authMode === 'login' ? (
              <form onSubmit={handleEmailLogin} className="mt-5 space-y-4">
                <div>
                  <label className="block text-xs font-semibold text-slate-800 mb-1.5">
                    Email
                  </label>
                  <input
                    type="email"
                    required
                    value={loginEmail}
                    onChange={(e) => setLoginEmail(e.target.value)}
                    placeholder={
                      wardenLoginMode ? 'warden@manuu.edu.in' : 'student@manuu.edu.in'
                    }
                    className="w-full min-h-[44px] rounded-xl border border-slate-300 px-3.5 text-sm focus:outline-none focus:border-purple-600 focus:ring-2 focus:ring-purple-600/20"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-800 mb-1.5">
                    Password
                  </label>
                  <div className="relative">
                    <input
                      type={showPassword ? 'text' : 'password'}
                      required
                      value={loginPassword}
                      onChange={(e) => setLoginPassword(e.target.value)}
                      placeholder="••••••••"
                      className="w-full min-h-[44px] rounded-xl border border-slate-300 pl-3.5 pr-11 text-sm focus:outline-none focus:border-purple-600 focus:ring-2 focus:ring-purple-600/20"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((p) => !p)}
                      aria-label={showPassword ? 'Hide password' : 'Show password'}
                      className="absolute right-2 top-1/2 -translate-y-1/2 h-8 w-8 flex items-center justify-center rounded-lg text-slate-500 hover:text-slate-800"
                    >
                      {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                  <div className="mt-1.5 text-right">
                    <button
                      type="button"
                      onClick={handleForgotPassword}
                      disabled={authBusy}
                      className="text-xs font-medium text-purple-700 hover:underline"
                    >
                      Forgot password?
                    </button>
                  </div>
                </div>

                <div className="relative py-1 flex items-center">
                  <div className="flex-grow border-t border-slate-200" />
                  <span className="shrink mx-3 text-xs text-slate-500">
                    Or Continue with Google
                  </span>
                  <div className="flex-grow border-t border-slate-200" />
                </div>

                <button
                  type="button"
                  onClick={handleGoogleSignIn}
                  disabled={authBusy}
                  className="w-full min-h-[46px] inline-flex items-center justify-center gap-2.5 rounded-xl border border-slate-300 bg-white px-4 text-sm font-semibold text-slate-800 hover:bg-slate-50 disabled:opacity-60 transition-colors"
                >
                  <svg className="w-4 h-4 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
                    <path
                      fill="#4285F4"
                      d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-9.17Z"
                    />
                    <path
                      fill="#34A853"
                      d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3.05c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.77-2.11-6.72-4.96H1.29v3.14C3.26 21.3 7.31 24 12 24Z"
                    />
                    <path
                      fill="#FBBC05"
                      d="M5.28 14.24c-.24-.72-.38-1.49-.38-2.24s.14-1.52.38-2.24V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.99-3.14Z"
                    />
                    <path
                      fill="#EA4335"
                      d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.99 3.14c.95-2.85 3.6-4.96 6.72-4.96Z"
                    />
                  </svg>
                  <span>Continue with Google</span>
                </button>

                {authError && (
                  <div className="rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs text-red-800">
                    {authError}
                  </div>
                )}

                {authInfo && (
                  <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-xs text-emerald-900">
                    {authInfo}
                  </div>
                )}

                <div>
                  <button
                    type="submit"
                    disabled={authBusy}
                    className="min-h-[44px] rounded-xl bg-purple-700 hover:bg-purple-800 px-7 text-sm font-semibold text-white disabled:opacity-60 transition-colors"
                  >
                    {authBusy ? 'Signing in...' : wardenLoginMode ? 'Warden Login' : 'Login'}
                  </button>
                </div>

                <div className="pt-2 text-center">
                  <button
                    type="button"
                    onClick={() => {
                      setWardenLoginMode((prev) => !prev);
                      setAuthMode('login');
                      setAuthError(null);
                      setAuthInfo(null);
                    }}
                    className="text-xs text-slate-600 hover:text-slate-900"
                  >
                    {wardenLoginMode ? (
                      <>
                        Student Resident?{' '}
                        <span className="font-semibold text-purple-700 underline">
                          Student Login
                        </span>
                      </>
                    ) : (
                      <>
                        Warden / Caretaker?{' '}
                        <span className="font-semibold text-purple-700 underline">Login</span>
                      </>
                    )}
                  </button>
                </div>
              </form>
            ) : (
              <form onSubmit={handleEmailRegister} className="mt-5 space-y-3.5">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-semibold text-slate-800 mb-1">
                      Full Name
                    </label>
                    <input
                      type="text"
                      required
                      maxLength={100}
                      value={regName}
                      onChange={(e) => setRegName(e.target.value)}
                      placeholder="Student full name"
                      className="w-full min-h-[42px] rounded-xl border border-slate-300 px-3 text-sm focus:outline-none focus:ring-2 focus:ring-purple-700"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-800 mb-1">
                      Roll Number
                    </label>
                    <input
                      type="text"
                      required
                      value={regRoll}
                      onChange={(e) => setRegRoll(e.target.value)}
                      placeholder="24MANUU0142"
                      className="w-full min-h-[42px] rounded-xl border border-slate-300 px-3 text-sm font-mono uppercase focus:outline-none focus:ring-2 focus:ring-purple-700"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-3 gap-2.5">
                  <div>
                    <label className="block text-xs font-semibold text-slate-800 mb-1">Block</label>
                    <select
                      value={regBlock}
                      onChange={(e) => setRegBlock(e.target.value as HostelBlock)}
                      className="w-full min-h-[42px] rounded-xl border border-slate-300 bg-white px-2 text-xs focus:outline-none focus:ring-2 focus:ring-purple-700"
                    >
                      {HOSTEL_BLOCKS.map((b) => (
                        <option key={b} value={b}>
                          {b}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-800 mb-1">Floor</label>
                    <select
                      value={regFloor}
                      onChange={(e) => setRegFloor(e.target.value)}
                      className="w-full min-h-[42px] rounded-xl border border-slate-300 bg-white px-2 text-xs focus:outline-none focus:ring-2 focus:ring-purple-700"
                    >
                      {FLOORS.map((f) => (
                        <option key={f} value={f}>
                          {f}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-800 mb-1">
                      Room No.
                    </label>
                    <input
                      type="text"
                      required
                      maxLength={24}
                      value={regRoom}
                      onChange={(e) => setRegRoom(e.target.value)}
                      placeholder="208"
                      className="w-full min-h-[42px] rounded-xl border border-slate-300 px-2.5 text-sm font-mono focus:outline-none focus:ring-2 focus:ring-purple-700"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-semibold text-slate-800 mb-1">
                      Phone Number (+91)
                    </label>
                    <div className="flex items-stretch rounded-xl border border-slate-300 overflow-hidden focus-within:ring-2 focus-within:ring-purple-700">
                      <span className="inline-flex items-center px-2.5 bg-slate-50 border-r border-slate-200 text-xs font-mono font-semibold text-slate-700 select-none">
                        +91
                      </span>
                      <input
                        type="tel"
                        required
                        inputMode="numeric"
                        maxLength={10}
                        pattern="[6-9][0-9]{9}"
                        title="Enter 10-digit Indian mobile number starting with 6–9"
                        value={regPhone}
                        onChange={(e) => setRegPhone(sanitizeIndianPhoneDigits(e.target.value))}
                        placeholder="9876543210"
                        className="w-full min-w-0 min-h-[42px] px-3 text-sm font-mono focus:outline-none"
                      />
                    </div>
                    {(() => {
                      const hint = getPhoneValidationHint(regPhone);
                      if (!hint) return null;
                      return (
                        <p
                          className={`mt-1 text-[11px] font-medium ${
                            hint.valid ? 'text-emerald-700' : 'text-amber-700'
                          }`}
                        >
                          {hint.message}
                        </p>
                      );
                    })()}
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-800 mb-1">
                      Department
                    </label>
                    <input
                      type="text"
                      maxLength={80}
                      value={regDepartment}
                      onChange={(e) => setRegDepartment(e.target.value)}
                      placeholder="B.Tech CS / M.A."
                      className="w-full min-h-[42px] rounded-xl border border-slate-300 px-3 text-sm focus:outline-none focus:ring-2 focus:ring-purple-700"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-800 mb-1">Email</label>
                  <input
                    type="email"
                    required
                    value={regEmail}
                    onChange={(e) => setRegEmail(e.target.value)}
                    placeholder="student@manuu.edu.in"
                    className="w-full min-h-[42px] rounded-xl border border-slate-300 px-3 text-sm focus:outline-none focus:ring-2 focus:ring-purple-700"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-800 mb-1">
                    Create Password
                  </label>
                  <input
                    type="password"
                    required
                    minLength={6}
                    value={regPassword}
                    onChange={(e) => setRegPassword(e.target.value)}
                    placeholder="Minimum 6 characters"
                    className="w-full min-h-[42px] rounded-xl border border-slate-300 px-3 text-sm focus:outline-none focus:ring-2 focus:ring-purple-700"
                  />
                </div>

                {authError && (
                  <div className="rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs text-red-800">
                    {authError}
                  </div>
                )}

                {authInfo && (
                  <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-xs text-emerald-900">
                    {authInfo}
                  </div>
                )}

                <button
                  type="submit"
                  disabled={authBusy}
                  className="w-full min-h-[44px] rounded-xl bg-purple-700 hover:bg-purple-800 px-5 text-sm font-semibold text-white disabled:opacity-60 transition-colors"
                >
                  {authBusy ? 'Creating Account...' : 'Create Student Account'}
                </button>

                <div className="relative py-1 flex items-center">
                  <div className="flex-grow border-t border-slate-200" />
                  <span className="shrink mx-3 text-xs text-slate-500">
                    Or Quick Register with Google
                  </span>
                  <div className="flex-grow border-t border-slate-200" />
                </div>

                <button
                  type="button"
                  onClick={handleGoogleSignIn}
                  disabled={authBusy}
                  className="w-full min-h-[44px] inline-flex items-center justify-center gap-2 rounded-xl border border-slate-300 bg-white px-4 text-xs font-semibold text-slate-800 hover:bg-slate-50 disabled:opacity-60 transition-colors"
                >
                  <span>Continue with Google</span>
                </button>
              </form>
            )}
          </div>

          <p className="mt-8 text-xs text-slate-500 text-center">
            Developed by: <span className="font-semibold text-purple-700">Bushra Jabin</span>
          </p>
        </main>

        <OfflineIndicator />
      </div>
    );
  }

  // Email verification gate for unverified Email/Password accounts
  if (!emailVerifiedFlag) {
    return (
      <div className="min-h-screen bg-[#F7F5FA] dark:bg-[#0e0b16] flex flex-col transition-colors duration-200">
        <header className="bg-gradient-to-r from-purple-700 via-fuchsia-600 to-pink-500 dark:from-purple-950 dark:via-fuchsia-950 dark:to-pink-950 text-white shadow-sm">
          <div className="max-w-7xl mx-auto px-4 sm:px-6 h-14 flex items-center justify-between gap-3">
            <span className="font-display text-lg font-bold tracking-tight text-white">
              Girls Hostel Portal
            </span>
            <div className="flex items-center gap-2">
              <ThemeToggle variant="header" />
              <button
                type="button"
                onClick={handleSignOut}
                className="rounded-xl bg-white/20 hover:bg-white/30 px-4 py-1.5 text-xs font-semibold text-white transition-colors"
              >
                Logout
              </button>
            </div>
          </div>
        </header>

        <main className="flex-1 flex items-center justify-center p-4">
          <div className="w-full max-w-md bg-white rounded-2xl border border-slate-200 shadow-sm p-6 sm:p-8 text-center">
            <div className="h-12 w-12 rounded-2xl bg-purple-50 text-purple-700 flex items-center justify-center mx-auto">
              <MailCheck className="w-6 h-6" />
            </div>
            <h1 className="mt-4 text-xl font-bold text-slate-900">Verify Your Email Address</h1>
            <p className="mt-2 text-sm text-slate-600 leading-relaxed">
              We sent a verification link to{' '}
              <span className="font-semibold text-slate-900">{firebaseUser.email}</span>. Click the
              link in your inbox, then press continue below.
            </p>

            {authError && (
              <div className="mt-4 rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs text-red-800 text-left">
                {authError}
              </div>
            )}
            {authInfo && (
              <div className="mt-4 rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-xs text-emerald-900 text-left">
                {authInfo}
              </div>
            )}

            <div className="mt-6 space-y-2.5">
              <button
                type="button"
                onClick={handleCheckVerification}
                disabled={authBusy}
                className="w-full min-h-[44px] rounded-xl bg-purple-700 hover:bg-purple-800 px-4 text-sm font-semibold text-white disabled:opacity-60 transition-colors"
              >
                {authBusy ? 'Checking...' : 'I Verified My Email — Enter Portal'}
              </button>
              <button
                type="button"
                onClick={handleResendVerification}
                disabled={authBusy}
                className="w-full min-h-[42px] rounded-xl border border-slate-300 bg-white hover:bg-slate-50 px-4 text-xs font-semibold text-slate-700 transition-colors"
              >
                Resend Verification Email
              </button>
              <button
                type="button"
                onClick={handleSignOut}
                className="w-full min-h-[40px] text-xs font-medium text-purple-700 hover:underline"
              >
                Sign out and Continue with Google instead
              </button>
            </div>
          </div>
        </main>
        <OfflineIndicator />
      </div>
    );
  }

  // First-time onboarding for verified Google users without a Firestore profile yet
  if (!profile) {
    return (
      <>
        <ProfileOnboarding
          uid={firebaseUser.uid}
          email={firebaseUser.email || ''}
          defaultName={firebaseUser.displayName || ''}
          onComplete={(saved) => {
            setProfile(saved);
            loadDomainData(saved);
          }}
        />
        <OfflineIndicator />
      </>
    );
  }

  // SEPARATE ACCOUNT VIEW 1: WARDEN / ADMIN ACCOUNT -> STRICTLY HOSTEL ADMIN PANEL
  if (profile.role === 'warden') {
    return (
      <div className="min-h-screen bg-[#F7F5FA] dark:bg-[#0e0b16] flex flex-col transition-colors duration-200">
        <header className="sticky top-0 z-30 bg-gradient-to-r from-purple-700 via-fuchsia-600 to-pink-500 dark:from-purple-950 dark:via-fuchsia-950 dark:to-pink-950 text-white shadow-sm">
          <div className="max-w-7xl mx-auto px-4 sm:px-6 h-14 md:h-16 flex items-center justify-between gap-3">
            <span className="font-display text-base sm:text-lg font-bold tracking-tight text-white whitespace-nowrap shrink-0">
              Hostel Admin Panel
            </span>

            <div className="flex items-center gap-2 shrink-0">
              <span className="hidden md:inline text-xs font-medium text-white/95 whitespace-nowrap">
                {profile.email} (Admin)
              </span>

              <ThemeToggle variant="header" />

              <div className="hidden sm:block">
                <PWAInstallButton variant="header" />
              </div>

              <button
                type="button"
                onClick={handleSignOut}
                className="inline-flex items-center gap-1.5 min-h-[36px] rounded-xl bg-white/20 hover:bg-white/30 px-3 sm:px-3.5 py-1.5 text-xs font-semibold text-white transition-colors whitespace-nowrap shrink-0"
              >
                <LogOut className="w-3.5 h-3.5 hidden sm:inline" />
                <span>Logout</span>
              </button>
            </div>
          </div>
        </header>

        <main className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 py-6">
          <WardenDashboard
            profile={profile}
            hostelConfig={hostelConfig}
            onRefreshGlobal={() => loadDomainData(profile)}
          />
        </main>

        <OfflineIndicator />
      </div>
    );
  }

  // SEPARATE ACCOUNT VIEW 2: STUDENT ACCOUNT -> STRICTLY SIMPLE STUDENT PORTAL
  const studentMobileTabs: { id: StudentTabId; label: string; icon: typeof Home }[] = [
    { id: 'complaints', label: 'Complaints', icon: MessageSquareWarning },
    { id: 'mess', label: 'Food', icon: Utensils },
    { id: 'suggestions', label: 'Suggestions', icon: Lightbulb },
  ];

  return (
    <div className="min-h-screen bg-[#F7F5FA] dark:bg-[#0e0b16] flex flex-col pb-20 md:pb-0 transition-colors duration-200">
      <header className="sticky top-0 z-30 bg-gradient-to-r from-purple-700 via-fuchsia-600 to-pink-500 dark:from-purple-950 dark:via-fuchsia-950 dark:to-pink-950 text-white shadow-sm">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 h-14 md:h-16 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2 min-w-0">
            <div className="h-8 w-8 rounded-lg bg-white/20 flex items-center justify-center shrink-0">
              <Home className="w-4 h-4 text-white" />
            </div>
            <span className="font-display text-base sm:text-lg font-bold tracking-tight text-white whitespace-nowrap truncate">
              Girls Hostel Portal
            </span>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <span className="hidden md:inline text-xs font-medium text-white/95 whitespace-nowrap">
              {profile.displayName} (Room {profile.roomNumber})
            </span>

            <ThemeToggle variant="header" />

            <div className="hidden sm:block">
              <PWAInstallButton variant="header" />
            </div>

            <button
              type="button"
              onClick={handleSignOut}
              className="inline-flex items-center gap-1.5 min-h-[36px] rounded-xl bg-white/20 hover:bg-white/30 px-3 sm:px-3.5 py-1.5 text-xs font-semibold text-white transition-colors whitespace-nowrap shrink-0"
            >
              <LogOut className="w-3.5 h-3.5 hidden sm:inline" />
              <span>Logout</span>
            </button>
          </div>
        </div>
      </header>

      <main className="flex-1 max-w-6xl w-full mx-auto px-4 sm:px-6 py-6">
        <StudentPortal
          profile={profile}
          activeTab={studentTab}
          onChangeTab={setStudentTab}
          complaints={complaints}
          suggestions={suggestions}
          myFoodFeedback={myFoodFeedback}
          messStats={messStats}
          onRefresh={() => loadDomainData(profile)}
        />
      </main>

      <nav
        aria-label="Mobile Navigation"
        className="md:hidden fixed bottom-0 left-0 right-0 z-40 bg-white/95 backdrop-blur-md border-t border-slate-200 pb-safe"
      >
        <div className="grid grid-cols-3 items-center h-16">
          {studentMobileTabs.map((item) => {
            const Icon = item.icon;
            const active = studentTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setStudentTab(item.id)}
                className={`min-h-[44px] flex flex-col items-center justify-center px-1 ${
                  active ? 'text-purple-700' : 'text-slate-500'
                }`}
              >
                <Icon className="w-5 h-5" />
                <span className="mt-1 text-[10px] font-medium tracking-tight truncate max-w-full">
                  {item.label}
                </span>
              </button>
            );
          })}
        </div>
      </nav>

      <OfflineIndicator />
    </div>
  );
}