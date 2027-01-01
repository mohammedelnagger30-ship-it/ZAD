import { Suspense, useState, useEffect, useCallback, useMemo, useRef } from 'react';
import { CloudOff, X } from 'lucide-react';
import { useSettings, useTheme, useNavigation } from '@/hooks/useApp';
import { BottomNav } from '@/components/BottomNav';
import { Skeleton } from '@/components/ui';
import { LtrValue } from '@/components/LtrValue';
import { ErrorBoundary } from '@/components/ErrorBoundary';
import { PwaNotice } from '@/components/PwaNotice';
import { AuthScreen } from '@/screens/AuthScreen';
import { generateDailyTasks, markMissedTasks } from '@/utils/taskManager';
import { rescheduleAllNotifications } from '@/utils/notificationScheduler';
import { dismissTopOverlay } from '@/utils/overlayRegistry';
import { onClockChange, startClockService } from '@/utils/clock';
import {
  clearLocalUserData,
  startCloudSync,
  synchronizeNow,
  type CloudSyncState,
  type SignOutOptions,
  type SignOutResult,
} from '@/utils/sync/cloudSync';
import { isSupabaseConfigured, supabase } from '@/utils/sync/supabaseClient';
import { trackAppOpen } from '@/utils/analytics';
import { isAdminAccount } from '@/utils/adminStats';
import { applySystemFontScale } from '@/utils/displayScale';
import { useAppUpdate } from '@/hooks/useAppUpdate';
import { App as CapApp } from '@capacitor/app';
import { Capacitor } from '@capacitor/core';
import { LocalNotifications } from '@capacitor/local-notifications';
import type { Session } from '@supabase/supabase-js';
import type { Settings } from '@/db/database';
import { AzanOverlayModal } from '@/components/AzanOverlayModal';
import { AudioPlayer } from '@/components/AudioPlayer';
import { useRecitationVisible } from '@/hooks/useRecitation';
import { useLecturePlayer } from '@/hooks/useLecturePlayer';
import { useAzanTrigger } from '@/hooks/useAzanTrigger';
import { useWirdWidget } from '@/hooks/useWirdWidget';
import {
  adoptDeviceTimeZone,
  currentDevicePosition,
  notifyTimeZoneAdoption,
  readDeviceTimeZone,
  readLastDeviceTimeZone,
  writeLastDeviceTimeZone,
  TIME_ZONE_ADOPTION_EVENT,
} from '@/utils/prayer/timeZoneTravel';
import { initAutoBackup } from '@/utils/sync/autoBackup';
import { ensurePersistentStorage } from '@/utils/sync/storagePersistence';
import { isEgyptianLocation } from '@/utils/prayer/prayerTimes';
import { toArabicNumber } from '@/data/surahs';
import { getNotificationDestination } from '@/utils/notificationRouting';
import { DhikrReminderNotice } from '@/components/DhikrReminderNotice';
import {
  AdhkarScreen,
  AdminScreen,
  BookmarksScreen,
  ContentLibrary,
  HadithScreen,
  HomeScreen,
  MoreScreen,
  HuwainiScreen,
  NawafilScreen,
  Onboarding,
  PlannerScreen,
  PrayerGuideScreen,
  PrayerScreen,
  ProphetScreen,
  ProgressScreen,
  QuranScreen,
  RecitationLibraryScreen,
  SearchScreen,
  SettingsScreen,
  SunnahScreen,
  TasbihScreen,
} from '@/app/lazyScreens';

const ONBOARDED_KEY = 'hifzi-onboarded';

function App() {
  return (
    <>
      <TimeZoneAdoptionNotice />
      <AppUpdateNotice />
      <Application />
    </>
  );
}

function AppUpdateNotice() {
  const {
    update,
    error,
    checking,
    downloading,
    progress,
    pending,
    installHint,
    startDownload,
    cancelDownload,
    install,
    openInBrowser,
  } = useAppUpdate();
  const [dismissed, setDismissed] = useState(false);

  const available = update?.status === 'available' ? update : null;
  if (dismissed || (!error && !available && !pending && !downloading)) return null;

  const percent = progress && progress.percent >= 0 ? progress.percent : null;

  return (
    <aside className="fixed inset-x-3 top-[calc(env(safe-area-inset-top,0px)+0.75rem)] z-[100] mx-auto max-w-lg rounded-2xl border border-gold-300 bg-white p-4 shadow-xl dark:border-gold-600 dark:bg-primary-900 md:left-3 md:right-28 lg:right-36" dir="rtl">
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className="font-semibold text-primary-900 dark:text-primary-50">
            {downloading
              ? 'جارٍ تنزيل التحديث…'
              : pending
                ? 'اكتمل تنزيل التحديث'
                : available
                  ? (
                    <>
                      يتوفر تحديث جديد — الإصدار{'\u00a0'}
                      <LtrValue>{available.version}</LtrValue>
                    </>
                  )
                  : 'تعذّر التحقق من تحديث التطبيق'}
          </p>
          {checking && !downloading && !pending && (
            <p className="mt-1 text-xs text-gray-600 dark:text-gray-300">جارٍ التحقق من وجود إصدار جديد...</p>
          )}
          {error && <p className="mt-1 text-xs text-gray-600 dark:text-gray-300">{error}</p>}
          {!downloading && installHint && (
            <p className="mt-1 text-xs text-gray-600 dark:text-gray-300">{installHint}</p>
          )}
          {!error && !downloading && !pending && available && (
            <p className="mt-1 text-xs text-gray-600 dark:text-gray-300">
              يبدأ التنزيل داخل التطبيق مباشرة، ثم اضغط «تثبيت» لإتمام التحديث دون مغادرة التطبيق.
            </p>
          )}
        </div>
        <button type="button" onClick={() => setDismissed(true)} aria-label="إخفاء" className="text-gray-500">×</button>
      </div>

      {downloading ? (
        <div className="mt-3">
          <div className="h-2 w-full overflow-hidden rounded-full bg-primary-100 dark:bg-primary-800">
            <div
              className={`h-full rounded-full bg-primary-600 transition-all ${percent === null ? 'animate-pulse' : ''}`}
              style={{ width: `${percent === null ? 35 : percent}%` }}
            />
          </div>
          <div className="mt-1 flex items-center justify-between text-xs text-gray-600 dark:text-gray-300">
            <span>{percent === null ? 'جارٍ التنزيل...' : `تم ${toArabicNumber(percent)}٪`}</span>
            <button type="button" onClick={() => void cancelDownload()} className="underline">إلغاء</button>
          </div>
        </div>
      ) : pending ? (
        <button
          type="button"
          onClick={() => void install()}
          className="mt-3 w-full rounded-xl bg-primary-700 px-4 py-2.5 text-sm font-semibold text-white"
        >
          تثبيت التحديث{'\u00a0'}
          <LtrValue>{pending.version}</LtrValue>
        </button>
      ) : available ? (
        <button
          type="button"
          onClick={() => void startDownload()}
          className="mt-3 w-full rounded-xl bg-primary-700 px-4 py-2.5 text-sm font-semibold text-white"
        >
          تنزيل التحديث{'\u00a0'}
          <LtrValue>{available.version}</LtrValue>
        </button>
      ) : null}

      {available && error && !downloading && !pending && (
        <button
          type="button"
          onClick={() => void openInBrowser()}
          className="mt-2 w-full text-xs text-gray-600 underline dark:text-gray-300"
        >
          تنزيل عبر المتصفح كبديل
        </button>
      )}
    </aside>
  );
}

/**
 * Said out loud when the app moves itself: a change the reader did not make by
 * hand must not pass unexplained — the times on screen just shifted because the
 * phone crossed into another zone. It informs and goes away on its own; there
 * is nothing here to approve.
 */
function TimeZoneAdoptionNotice() {
  const [cityName, setCityName] = useState<string | null>(null);

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const onAdopted = (event: Event) => {
      setCityName((event as CustomEvent<string>).detail);
      clearTimeout(timer);
      timer = setTimeout(() => setCityName(null), 8000);
    };
    window.addEventListener(TIME_ZONE_ADOPTION_EVENT, onAdopted);
    return () => {
      window.removeEventListener(TIME_ZONE_ADOPTION_EVENT, onAdopted);
      clearTimeout(timer);
    };
  }, []);

  if (!cityName) return null;
  return (
    <aside
      className="fixed inset-x-3 top-[calc(env(safe-area-inset-top,0px)+0.75rem)] z-[90] mx-auto max-w-lg rounded-2xl border border-gold-300 bg-white p-4 shadow-xl dark:border-gold-600 dark:bg-primary-900 md:left-3 md:right-28 lg:right-36"
      dir="rtl"
    >
      <p className="text-sm text-primary-900 dark:text-primary-50">
        تغيّر توقيت الجهاز — المواقيت الآن في <span className="font-semibold">{cityName}</span>، وأُعيد جدولة التنبيهات على المواقيت الجديدة.
      </p>
    </aside>
  );
}

/**
 * The "use without an account" passage. Signing in is the only part of this app
 * that needs the network, so the gate may not be the only way in — otherwise a
 * first-time user offline would be locked out of an app that works entirely on
 * device. The choice is remembered across launches, yields the moment a real
 * session appears, and a deliberate sign-out clears it so the gate returns.
 */
const OFFLINE_USAGE_KEY = 'zad:offline-usage';

function readOfflineUsage(): boolean {
  try {
    return localStorage.getItem(OFFLINE_USAGE_KEY) === 'true';
  } catch {
    return false;
  }
}

const ADMIN_CHECK_RETRY_DELAYS_MS = [1_500, 5_000, 15_000];

function Application() {
  const [session, setSession] = useState<Session | null>(null);
  // Don't block the UI waiting for Supabase: read cached session in background
  // and let the app open immediately so it works fully offline.
  const [offlineUsage, setOfflineUsage] = useState(readOfflineUsage);
  // Opened from Settings → الحساب: the reader who walked in as a guest decides later
  // that they want their data on more than one device. Held here rather than in
  // Settings so a session appearing mid-sign-up swaps the whole view over, as at the gate.
  const [showAuthForGuest, setShowAuthForGuest] = useState(false);
  // Default to 'user' so a logged-in account never gets stuck behind a slow/admin
  // check on poor connections or offline. Upgraded to 'admin' in the background if confirmed.
  const [adminState, setAdminState] = useState<'admin' | 'user'>('user');
  // كل مستخدم — أدمن أو لا — يفتح التطبيق العادى، ولوحة الإدارة تُفتح بالطلب من
  // الإعدادات. الحالة هنا لا داخل `AdminApp`: زر «لوحة الإدارة» يصل إلى هذا المكوّن
  // من تحت، فلا بدّ أن يرفع الطلب إلى هذا المستوى ليُبدّل العرض.
  const [showAdminDashboard, setShowAdminDashboard] = useState(false);
  const sessionUserId = session?.user.id ?? null;

  // Report the open while the identity is settled: a guest counts under the
  // device's random id, an account under its own. Signing in mid-boot changes
  // the identity, so this effect re-runs and the account is counted too.
  useEffect(() => {
    void trackAppOpen(sessionUserId);
  }, [sessionUserId]);

  /**
   * Whether this account opens the dashboard or the ordinary app is decided
   * server-side by `public.admin_emails` — the client only ever learns a yes or
   * a no. The check runs in the background and never blocks rendering; a
   * temporary failure is retried and checked again when connectivity returns.
   */
  useEffect(() => {
    if (!sessionUserId) {
      setAdminState('user');
      return;
    }
    let alive = true;
    let checking = false;
    let retryIndex = 0;
    let retryTimer: number | undefined;
    let removeAppStateListener: (() => void) | undefined;
    setAdminState('user');
    const checkAdmin = async () => {
      if (!alive || checking) return;
      checking = true;
      const status = await isAdminAccount();
      checking = false;
      if (!alive) return;

      if (status === 'unavailable') {
        const delay = ADMIN_CHECK_RETRY_DELAYS_MS[retryIndex];
        if (delay !== undefined) {
          retryIndex += 1;
          retryTimer = window.setTimeout(() => void checkAdmin(), delay);
        }
        return;
      }

      retryIndex = 0;
      if (retryTimer !== undefined) window.clearTimeout(retryTimer);
      setAdminState(status);
    };
    const retryAdminCheck = () => {
      if (retryTimer !== undefined) window.clearTimeout(retryTimer);
      retryIndex = 0;
      void checkAdmin();
    };
    const onVisible = () => {
      if (document.visibilityState === 'visible') retryAdminCheck();
    };

    void checkAdmin();
    window.addEventListener('online', retryAdminCheck);
    document.addEventListener('visibilitychange', onVisible);
    if (Capacitor.isNativePlatform()) {
      void CapApp.addListener('appStateChange', ({ isActive }) => {
        if (isActive) retryAdminCheck();
      })
        .then((handle) => {
          if (alive) removeAppStateListener = () => void handle.remove();
          else void handle.remove();
        })
        .catch((error: unknown) => {
          console.warn('Could not monitor app resume for admin access:', error);
        });
    }

    return () => {
      alive = false;
      if (retryTimer !== undefined) window.clearTimeout(retryTimer);
      window.removeEventListener('online', retryAdminCheck);
      document.removeEventListener('visibilitychange', onVisible);
      removeAppStateListener?.();
    };
  }, [sessionUserId]);

  useEffect(() => {
    if (session) {
      try {
        localStorage.removeItem(OFFLINE_USAGE_KEY);
      } catch {
        // Best-effort: a storage that refuses must not keep anything hidden.
      }
      setOfflineUsage(false);
    }
  }, [session]);

  useEffect(() => {
    if (!supabase) return;
    let alive = true;
    // Read cached session first; never block UI on network. Supabase persists
    // tokens in localStorage so getSession() resolves from cache quickly even offline.
    // Try to read from localStorage immediately for instant boot, then verify in background.
    try {
      // Supabase v2 stores session under keys like sb-<project-ref>-auth-token
      const keys = Object.keys(localStorage);
      for (const key of keys) {
        if (key.startsWith('sb-') && key.endsWith('-auth-token')) {
          const raw = localStorage.getItem(key);
          if (raw) {
            try {
              const parsed = JSON.parse(raw);
              const session = parsed?.currentSession || parsed?.session || parsed;
              if (session?.access_token && session?.user) {
                if (alive) {
                  setSession(session as Session);
                }
                break;
              }
            } catch {
              // ignore parse errors
            }
          }
        }
      }
    } catch {
      // ignore localStorage errors
    }

    // Also call getSession() in background to refresh/validate without blocking
    void supabase.auth
      .getSession()
      .then(({ data }) => {
        if (alive) {
          setSession(data.session ?? null);
        }
      })
      .catch(() => {
        // ignore
      });
    const { data: listener } = supabase.auth.onAuthStateChange((_event, nextSession) => {
      setSession(nextSession);
    });
    return () => {
      alive = false;
      listener.subscription.unsubscribe();
    };
  }, []);

  // Auth check is non-blocking: the app opens immediately (works offline).
  if (isSupabaseConfigured && session) {
    // كل المستخدمين — כולל الأدمن — يفتحوا التطبيق العادى. صفحة الإدارة يمكن
    // فتحها من داخل التطبيق لو احتجنا لاحقًا، لكن مش تلقائياً عند تسجيل الدخول.
    // لوحة الإدارة لا تُفتح تلقائيًا عند تسجيل الدخول: كل الحسابات تدخل التطبيق
    // العادى. الرافع هنا هو هذا المستوى لأن زر «لوحة الإدارة» في الإعدادات يجلس
    // أسفل ثلاث طبقات من المكوّنات ولا يصل إلى هذا المكوّن مباشرة.
    if (adminState === 'admin' && showAdminDashboard) return <AdminApp session={session} />;
    return (
      <AuthenticatedApp
        key={session.user.id}
        session={session}
        onOpenAdmin={adminState === 'admin' ? () => setShowAdminDashboard(true) : undefined}
      />
    );
  }
  if (isSupabaseConfigured && !offlineUsage) {
    return (
      <AuthScreen
        onAuthenticated={() => {}}
        onContinueOffline={() => {
          try {
            localStorage.setItem(OFFLINE_USAGE_KEY, 'true');
          } catch {
            // Even without storage the passage still works for this session.
          }
          setOfflineUsage(true);
        }}
      />
    );
  }
  return (
    <>
      <AppContent
        accountEmail={undefined}
        onSignOut={undefined}
        syncState={null}
        onSyncNow={undefined}
        /* Without a backend there is nothing to sign up to, so the entry in Settings
           is simply not offered rather than failing when pressed. */
        onCreateAccount={isSupabaseConfigured ? () => setShowAuthForGuest(true) : undefined}
      />
      {/* An overlay, not a swap: Settings keeps its place underneath, so closing the
          form returns the reader to the screen they opened it from. */}
      {showAuthForGuest && (
        <div className="fixed inset-0 z-50 overflow-y-auto bg-surface-light dark:bg-surface-dark">
          <AuthScreen
            initialMode="sign-up"
            onAuthenticated={() => {
              // The listener above hands the session to `Application`, which re-renders
              // into the signed-in app; closing first keeps the form from lingering
              // over it for a beat. For an email-confirmation sign-up there is no
              // session yet, so this is what puts the reader back in the app until the
              // confirmation link arrives.
              setShowAuthForGuest(false);
            }}
            onClose={() => setShowAuthForGuest(false)}
            onContinueOffline={() => setShowAuthForGuest(false)}
          />
        </div>
      )}
    </>
  );
}

/**
 * Everything a signed-in session owes the device: the background sync loop and
 * a sign-out that uploads before it clears. Shared by the ordinary app and the
 * admin's "open the app" view — they are the same account either way.
 */
function useSessionSync(userId: string) {
  const [syncState, setSyncState] = useState<CloudSyncState>({
    status: 'syncing',
    lastSyncedAt: null,
    error: null,
  });

  useEffect(() => {
    let disposed = false;
    let release: (() => void) | undefined;
    void startCloudSync(userId, setSyncState)
      .then((stop) => {
        // `startCloudSync` holds the loop until its first round finishes, so this
        // can settle after the view is gone. Handing it back then would leave the
        // ref-count permanently one too high and the loop running for a session
        // nobody is watching.
        if (disposed) stop();
        else release = stop;
      })
      .catch((error: unknown) => {
        console.error('Cloud sync initial background error:', error);
      });
    return () => {
      disposed = true;
      release?.();
    };
  }, [userId]);

  const handleSignOut = useCallback(async (options?: SignOutOptions): Promise<SignOutResult> => {
    if (!supabase) return 'signed-out';
    // The dialog promises the data is uploaded before the local copy goes, so the
    // upload runs first — and a failure stops here rather than signing the reader out
    // behind their back. The rows are still on this device; the screen below decides
    // with them whether to continue without uploading.
    if (!options?.skipUpload) {
      try {
        await synchronizeNow();
      } catch (error) {
        console.error('Sign-out upload failed:', error);
        return 'upload-failed';
      }
    }
    const { error } = await supabase.auth.signOut();
    if (error) throw error;
    await clearLocalUserData();
    return 'signed-out';
  }, []);

  return { syncState, handleSignOut };
}

function AuthenticatedApp({ session, onOpenAdmin }: { session: Session; onOpenAdmin?: () => void }) {
  const { syncState, handleSignOut } = useSessionSync(session.user.id);

  return (
    <AppContent
      accountEmail={session.user.email}
      onSignOut={handleSignOut}
      syncState={syncState}
      onSyncNow={() => synchronizeNow()}
      onOpenAdmin={onOpenAdmin}
    />
  );
}

/**
 * The allow-listed account's two faces. It lands on the dashboard, and «فتح
 * التطبيق» puts it in the ordinary app — where Settings → الحساب offers a way
 * back, so no sign-out is needed to see the numbers again.
 */
function AdminApp({ session }: { session: Session }) {
  const [view, setView] = useState<'dashboard' | 'app'>('dashboard');
  // Sync starts here too, so «فتح التطبيق» opens onto an app already at work.
  const { handleSignOut } = useSessionSync(session.user.id);

  if (view === 'app') {
    return (
      <AuthenticatedApp
        key={`admin-app-${session.user.id}`}
        session={session}
        onOpenAdmin={() => setView('dashboard')}
      />
    );
  }

  return (
    <ErrorBoundary>
      <Suspense fallback={<ScreenLoading />}>
        <AdminScreen
          accountEmail={session.user.email}
          onSignOut={handleSignOut}
          onOpenApp={() => setView('app')}
        />
      </Suspense>
    </ErrorBoundary>
  );
}



/**
 * Shown when the device is offline and sync cannot run at all.
 *
 * A *failed* sync is deliberately not shown here. Sync retries on its own — on reconnect,
 * on foreground, on the next local write — so a transient server or network failure used to
 * raise and re-raise this banner every few seconds, which told the listener nothing they
 * could act on and only shouted over the app. Failures are still reported where a listener
 * would go looking for them, in Settings › الحساب والمزامنة السحابية. Being offline is the one
 * state worth interrupting for, because it is the one the listener can fix.
 */
function SyncNotice({
  syncState,
  onSyncNow,
}: {
  syncState: CloudSyncState | null;
  onSyncNow: (() => Promise<void>) | undefined;
}) {
  // Dismissal lasts for the session, the same as the update banner.
  const offline = syncState?.status === 'offline';
  const [dismissed, setDismissed] = useState(false);
  const [retrying, setRetrying] = useState(false);

  if (!offline || dismissed) return null;

  const retry = async () => {
    if (!onSyncNow) return;
    setRetrying(true);
    try {
      await onSyncNow();
    } finally {
      setRetrying(false);
    }
  };

  return (
    <div
      role="status"
      className="mb-3 flex items-start gap-3 rounded-2xl border border-gold-300 bg-gold-50 p-3 text-sm dark:border-gold-700 dark:bg-primary-900"
      dir="rtl"
    >
      <CloudOff size={18} className="mt-0.5 shrink-0 text-gold-600 dark:text-gold-300" />
      <div className="flex-1">
        <p className="font-semibold text-primary-900 dark:text-primary-50">لا يوجد اتصال بالإنترنت</p>
        <p className="mt-0.5 text-primary-800 dark:text-primary-100">
          التطبيق يعمل ببياناته المحفوظة على الجهاز، وستُرفع تعديلاتك تلقائياً عند عودة الاتصال.
        </p>
        {onSyncNow && (
          <button
            type="button"
            onClick={() => void retry()}
            disabled={retrying}
            className="mt-2 rounded-lg bg-primary-700 px-3 py-1.5 text-xs font-semibold text-white disabled:opacity-60"
          >
            {retrying ? 'جارٍ المحاولة…' : 'حاول الآن'}
          </button>
        )}
      </div>
      <button
        type="button"
        onClick={() => setDismissed(true)}
        aria-label="إخفاء تنبيه المزامنة"
        className="shrink-0 rounded-lg p-1 text-primary-600 hover:bg-gold-100 dark:text-primary-200 dark:hover:bg-primary-800"
      >
        <X size={16} />
      </button>
    </div>
  );
}

function AppContent({
  accountEmail,
  onSignOut,
  syncState,
  onSyncNow,
  onOpenAdmin,
  onCreateAccount,
}: {
  accountEmail: string | undefined;
  onSignOut: ((options?: SignOutOptions) => Promise<SignOutResult>) | undefined;
  syncState: CloudSyncState | null;
  onSyncNow: (() => Promise<void>) | undefined;
  /** Only supplied for an allow-listed account — the way back to the dashboard. */
  onOpenAdmin?: (() => void) | undefined;
  /** Supplied only to a guest: the way from Settings to creating an account. */
  onCreateAccount?: (() => void) | undefined;
}) {
  const { settings, loading, error: settingsError, save, reload: reloadSettings } = useSettings();
  const { themeMode, changeTheme } = useTheme();
  const { screen, params, navigate, resetNonce, goBack } = useNavigation();
  const navigateRef = useRef(navigate);
  navigateRef.current = navigate;
  const [onboarded, setOnboarded] = useState<boolean | null>(null);
  const { azanState, closeAzan } = useAzanTrigger(settings);
  // A single boolean, so the engine's per-ayah patches while a surah sounds do not
  // re-render this component — only the bar appearing or going away does.
  const recitationVisible = useRecitationVisible();
  const lectureActive = useLecturePlayer().current !== null;

  useEffect(() => {
    if (!Capacitor.isNativePlatform()) return;

    let disposed = false;
    let removeListener: (() => void) | undefined;
    void LocalNotifications.addListener('localNotificationActionPerformed', ({ notification }) => {
      const destination = getNotificationDestination(notification.extra);
      if (destination) navigateRef.current(destination.screen, destination.params);
    })
      .then((handle) => {
        if (disposed) void handle.remove();
        else removeListener = () => void handle.remove();
      })
      .catch((error: unknown) => {
        console.error('Could not register notification navigation listener:', error);
      });

    return () => {
      disposed = true;
      removeListener?.();
    };
  }, []);

  useEffect(() => {
    if (!Capacitor.isNativePlatform() || onboarded === null || !onboarded) return;

    let disposed = false;
    let removeListener: (() => void) | undefined;

    CapApp.addListener('backButton', () => {
      // An open overlay — the adhan page, a sheet, a dialog — takes the
      // press first; back during the adhan used to exit the app entirely,
      // silencing the call mid-flight.
      if (dismissTopOverlay()) return;
      if (screen === 'home') {
        void CapApp.exitApp();
        return;
      }
      goBack();
    })
      .then((handle) => {
        // The registration can settle after this effect was torn down — and this
        // effect re-runs on every navigation, so that is the common case, not a
        // rare one. A handle landing late still holds a live `goBack`; releasing
        // it at once keeps one leaked listener from jumping two screens per press.
        if (disposed) void handle.remove();
        else removeListener = () => void handle.remove();
      })
      .catch(() => {
        // Native back-button support is optional on some devices/builds.
      });

    return () => {
      disposed = true;
      removeListener?.();
    };
  }, [goBack, onboarded, screen]);

  useEffect(() => {
    const onSyncComplete = () => {
      // Silent: a finished sync must refresh the settings in place, not bounce
      // the app back to its loading screen (scroll position, playing audio…).
      // The reload is what updates an open screen — the `settings` prop changes
      // and React re-renders it. It used to *also* bump a revision baked into
      // SettingsScreen's `key`, which remounted the screen on every finished
      // round: the scroll position went, and so did whatever the person was
      // midway through typing. Nothing in that screen is held in local state,
      // so the remount bought nothing but the loss.
      void reloadSettings({ silent: true });
    };
    window.addEventListener('zad:cloud-sync-complete', onSyncComplete);
    return () => window.removeEventListener('zad:cloud-sync-complete', onSyncComplete);
  }, [reloadSettings]);

  useEffect(() => {
    const flag = localStorage.getItem(ONBOARDED_KEY);
    setOnboarded(flag === 'true');
  }, []);

  // Keep time by the trusted clock — a phone whose clock the reader moved must
  // still show the city's prayer times and sound the adhan at the real instant.
  // The queue re-arms whenever the clock corrects itself: a jump the watchdog
  // catches against the monotonic anchor, or a network sync re-capturing it.
  useEffect(() => {
    startClockService();
    return onClockChange(() => {
      void rescheduleAllNotifications();
    });
  }, []);

  // Icon style rides on <html> exactly like the theme mode: index.css turns it into a
  // single stroke-width rule, so the choice repaints every Lucide glyph in the app —
  // no per-icon prop threading, and the default adds no rule at all.
  useEffect(() => {
    document.documentElement.dataset.iconStyle = settings?.iconStyle ?? 'lucide';
  }, [settings?.iconStyle]);

  // The text-scale hold, applied on every boot as well as on change: without the boot
  // application the app would open at the system's scale and only settle once Settings
  // was visited, which is the flash this switch exists to prevent.
  useEffect(() => {
    void applySystemFontScale(settings?.ignoreSystemFontScale === true);
  }, [settings?.ignoreSystemFontScale]);

  // Which settings actually change what is armed on the device. Everything else
  // (font size, icon style, tips…) must not pay for a queue rebuild:
  // the effect below used to key on the whole settings object, so every slider
  // tick re-armed 7 days × 5 prayers and regenerated the day's tasks.
  const scheduleFingerprint = useMemo(() => {
    if (!settings) return '';
    return [
      settings.calcMethod,
      settings.asrMadhab,
      settings.locationMethod,
      settings.cityName,
      settings.latitude,
      settings.longitude,
      settings.prePrayerReminder,
      // The four daily content notifications (hadith, Qur'an message, Sunnah, Prophet
      // ﷺ) are armed at exactly these hours. Leaving them out would let a row move a
      // notification on screen while every alarm kept ringing at the old time.
      settings.hadithNotificationTime,
      settings.quranMessageTime,
      settings.sunnahNotificationTime,
      settings.prophetNotificationTime,
      settings.snoozeMinutes,
      settings.adhanSound,
      settings.adhanVoiceId,
      settings.notificationSound,
      settings.notificationVoiceId,
      settings.randomDhikrEnabled,
      settings.randomDhikrCategory,
      settings.randomDhikrIntervalMinutes,
      settings.randomDhikrStartTime,
      settings.randomDhikrEndTime,
      // The iqamah offsets move every iqamah alert; without them in the key,
      // editing a جماعة minute would not re-arm a single notification.
      JSON.stringify(settings.iqamahOffsets ?? null),
      // Mosque corrections move every prayer, iqamah and reminder alarm.
      JSON.stringify(settings.prayerTimeAdjustments ?? null),
    ].join('|');
  }, [settings]);

  // Generate daily tasks, mark missed ones, and reschedule notifications — but
  // only when the schedule-relevant settings change (including the first load:
  // the fingerprint goes from '' to its real value once settings arrive).
  useEffect(() => {
    if (!scheduleFingerprint) return;
    void (async () => {
      await generateDailyTasks();
      await markMissedTasks();
      await rescheduleAllNotifications();
    })();
    // Initialize auto-backup system (latched inside — runs once per session).
    initAutoBackup();
  }, [scheduleFingerprint]);

  // Egypt is the only prayer-time scope. A device-zone change can refresh an
  // automatically selected GPS position only if the fix remains inside Egypt;
  // otherwise the last saved Egyptian coordinates and Cairo timezone stay intact.
  useEffect(() => {
    if (!settings || !onboarded) return;

    let adopting = false;
    const adoptZone = () => {
      if (adopting) return;
      adopting = true;
      void adoptDeviceTimeZone(settings, readLastDeviceTimeZone(), readDeviceTimeZone(), {
        position: currentDevicePosition,
        save,
        writePreviousZone: writeLastDeviceTimeZone,
        notify: notifyTimeZoneAdoption,
      })
        .catch(() => {
          // A failed save keeps the old baseline, so the next check retries it
          // instead of the trip being lost.
        })
        .finally(() => {
          adopting = false;
        });
    };

    adoptZone();
    const onVisible = () => {
      if (document.visibilityState === 'visible') adoptZone();
    };
    document.addEventListener('visibilitychange', onVisible);
    const interval = setInterval(adoptZone, 10 * 60_000);
    return () => {
      document.removeEventListener('visibilitychange', onVisible);
      clearInterval(interval);
    };
  }, [settings, onboarded, save]);

  // Auto mode refreshes GPS while the app is in use, but only accepts fixes inside
  // Egypt. Settings are persisted locally, so a later offline launch continues from
  // the last accepted fix and never waits for a network location service.
  const autoLocationMethod = settings?.locationMethod;
  const savedLatitude = settings?.latitude;
  const savedLongitude = settings?.longitude;
  const savedCityName = settings?.cityName;
  const savedTimeZone = settings?.timeZone;

  useEffect(() => {
    if (autoLocationMethod !== 'auto') return;
    const geolocation = globalThis.navigator?.geolocation;
    if (!geolocation) return;

    let active = true;
    let requesting = false;
    const refreshEgyptLocation = () => {
      if (requesting || document.visibilityState === 'hidden') return;
      requesting = true;
      geolocation.getCurrentPosition(
        ({ coords }) => {
          requesting = false;
          if (!active || !isEgyptianLocation(coords.latitude, coords.longitude)) return;

          const latDelta = (coords.latitude - (savedLatitude ?? 0)) * 111_000;
          const lngDelta = (coords.longitude - (savedLongitude ?? 0)) *
            111_000 * Math.cos((coords.latitude * Math.PI) / 180);
          const movedMeters = Math.hypot(latDelta, lngDelta);
          if (
            movedMeters < 250 &&
            savedCityName === 'موقعي داخل مصر' &&
            savedTimeZone === 'Africa/Cairo'
          ) return;

          void save({
            latitude: coords.latitude,
            longitude: coords.longitude,
            cityName: 'موقعي داخل مصر',
            timeZone: 'Africa/Cairo',
            locationMethod: 'auto',
          }).catch((error: unknown) => {
            console.error('تعذّر حفظ آخر موقع مصري للمواقيت.', error);
          });
        },
        () => {
          requesting = false;
        },
        { enableHighAccuracy: false, timeout: 15_000, maximumAge: 10 * 60_000 },
      );
    };

    refreshEgyptLocation();
    document.addEventListener('visibilitychange', refreshEgyptLocation);
    const interval = setInterval(refreshEgyptLocation, 10 * 60_000);
    return () => {
      active = false;
      document.removeEventListener('visibilitychange', refreshEgyptLocation);
      clearInterval(interval);
    };
  }, [
    autoLocationMethod,
    savedLatitude,
    savedLongitude,
    savedCityName,
    savedTimeZone,
    save,
  ]);

  // The launcher's widget is drawn from the last snapshot the app left behind,
  // so it is refreshed here rather than on any task toggle: at the settings
  // change that moves the prayers, and whenever the person stops looking.
  useWirdWidget(settings);

  // Android drops pending alarms when the app is killed or the device reboots, and the
  // armed window is finite. Re-arming on every foreground keeps the schedule honest
  // instead of assuming it survived.
  useEffect(() => {
    if (!Capacitor.isNativePlatform()) return;

    let disposed = false;
    let remove: (() => void) | undefined;

    CapApp.addListener('resume', () => {
      void (async () => {
        await generateDailyTasks();
        await markMissedTasks();
        await rescheduleAllNotifications();
      })();
    })
      .then((handle) => {
        if (disposed) void handle.remove();
        else remove = () => void handle.remove();
      })
      .catch(() => {
        // No plugin available (e.g. running the web build in a native shell) — the
        // open-time reschedule above still covers the common case.
      });

    return () => {
      disposed = true;
      remove?.();
    };
  }, []);

  const handleOnboardComplete = useCallback(async (patch: Partial<Settings>) => {
    if (patch && Object.keys(patch).length > 0) {
      await save(patch);
    }
    localStorage.setItem(ONBOARDED_KEY, 'true');
    setOnboarded(true);
    // The second attempt at the persist mark, and the one that counts: a cold-start
    // request on a brand-new install is often declined for lack of engagement, while
    // finishing this setup is the first real interaction the browser has seen. Silent
    // either way — see storagePersistence.ts.
    void ensurePersistentStorage();
    // The first session's own arming moment. The open-time attempt above ran
    // *before* the permission existed (onboarding asks for it mid-flow), and the
    // settings fingerprint need not move at all — keeping the default city
    // changes nothing in it — so nothing would arm the adhan until the next
    // app open. The permission is granted by now; arm the queue here.
    void rescheduleAllNotifications();
  }, [save]);

  if (loading || onboarded === null) {
    return <ScreenLoading />;
  }

  if (settingsError) {
    return (
      <div className="min-h-screen bg-surface-light dark:bg-surface-dark flex items-center justify-center px-4" dir="rtl">
        <div role="alert" className="w-full max-w-md rounded-2xl border border-error-200 bg-white p-6 text-center shadow-xs dark:border-error-800 dark:bg-primary-900">
          <h1 className="text-lg font-bold text-error-700 dark:text-error-300">تعذّر تحميل إعدادات التطبيق</h1>
          <p className="mt-2 text-sm text-gray-600 dark:text-gray-300">
            تحقق من مساحة التخزين ثم أعد المحاولة. {settingsError}
          </p>
          <button
            type="button"
            onClick={() => { void reloadSettings(); }}
            className="mt-4 rounded-xl bg-primary-700 px-5 py-2.5 text-sm font-semibold text-white transition hover:bg-primary-800 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-primary-500 focus-visible:ring-offset-2"
          >
            إعادة المحاولة
          </button>
        </div>
      </div>
    );
  }

  if (!onboarded && settings) {
    return (
      <ErrorBoundary>
        <Suspense fallback={<ScreenLoading />}>
          <Onboarding settings={settings} onComplete={handleOnboardComplete} />
        </Suspense>
      </ErrorBoundary>
    );
  }

  if (!settings) return null;

  return (
    <ErrorBoundary>
      <div className="app-shell min-h-screen bg-surface-light dark:bg-surface-dark text-primary-900 dark:text-primary-50" dir="rtl">
        <main className={`min-h-screen min-h-dvh px-4 pt-4 sm:px-6 md:pr-[6.75rem] md:pl-6 md:pt-8 lg:pr-[7.5rem] xl:pr-[9.5rem] ${
          /* Room for the 64px tab bar plus the device inset — plus, on mobile, the
             56px docked player stacked directly above it. The desktop rail has no
             tab bar, so only the docked player needs clearance there. */
          recitationVisible || lectureActive
            ? 'pb-[calc(7.5rem+env(safe-area-inset-bottom,0px))] md:pb-24'
            : 'pb-[calc(5.5rem+env(safe-area-inset-bottom,0px))] md:pb-8'
        }`}>
          <div className="mx-auto w-full max-w-[60rem]">
            <PwaNotice />
            <SyncNotice syncState={syncState} onSyncNow={onSyncNow} />
            {/* Hidden while the reader is on Settings: the very switch this points at is
                already on that screen, so repeating the pitch there would be noise. */}
            <DhikrReminderNotice
              settings={settings}
              onSaveSettings={save}
              navigate={navigate}
              hidden={screen === 'settings'}
            />
            <Suspense fallback={<ScreenLoading />}>
              <div key={`${screen}-${resetNonce}`} className="app-route-enter">
              {/* Selecting the active tab again remounts its screen. */}
              {screen === 'home' && <HomeScreen key={`home-${resetNonce}`} settings={settings} navigate={navigate} />}
              {screen === 'quran' && <QuranScreen key={`quran-${resetNonce}`} settings={settings} params={params} navigate={navigate} />}
              {screen === 'recitation' && <RecitationLibraryScreen key={`recitation-${resetNonce}`} navigate={navigate} />}
              {screen === 'planner' && <PlannerScreen key={`planner-${resetNonce}`} navigate={navigate} params={params} />}
              {screen === 'prayer' && <PrayerScreen key={`prayer-${resetNonce}`} settings={settings} onSaveSettings={save} navigate={navigate} params={params} />}
              {screen === 'salah' && <PrayerGuideScreen key={`salah-${resetNonce}`} navigate={navigate} />}
              {screen === 'hadith' && <HadithScreen key={`hadith-${resetNonce}`} params={params} />}
              {screen === 'sunnah' && <SunnahScreen key={`sunnah-${resetNonce}`} navigate={navigate} params={params} />}
              {screen === 'prophet' && <ProphetScreen key={`prophet-${resetNonce}`} navigate={navigate} params={params} />}
              {screen === 'huwaini' && <HuwainiScreen key={`huwaini-${resetNonce}`} navigate={navigate} />}
              {screen === 'nawafil' && <NawafilScreen key={`nawafil-${resetNonce}`} settings={settings} params={params} />}
              {screen === 'progress' && <ProgressScreen key={`progress-${resetNonce}`} settings={settings} />}
              {/* Selecting the active tab again remounts its screen. A cloud
                  sync does not: it reloads settings, which re-render — the
                  key stays put so the person keeps their scroll and their
                  half-typed input. */}
              {screen === 'settings' && (
                <SettingsScreen
                  key={`settings-${resetNonce}`}
                  settings={settings}
                  onSaveSettings={save}
                  params={params}
                  themeMode={themeMode}
                  onChangeTheme={changeTheme}
                  accountEmail={accountEmail}
                  syncState={syncState}
                  onSyncNow={onSyncNow}
                  onSignOut={onSignOut}
                  onOpenAdmin={onOpenAdmin}
                  onCreateAccount={onCreateAccount}
                />
              )}
              {screen === 'more' && <MoreScreen key={`more-${resetNonce}`} navigate={navigate} />}
              {screen === 'library' && (
                <ContentLibrary
                  key={`library-${resetNonce}`}
                  initialSection={
                    params.section === 'tafsir' ||
                    params.section === 'hadith' ||
                    params.section === 'meanings' ||
                    params.section === 'audio'
                      ? params.section
                      : 'audio'
                  }
                />
              )}
              {screen === 'adhkar' && <AdhkarScreen key={`adhkar-${resetNonce}`} params={params} />}
              {screen === 'tasbih' && <TasbihScreen key={`tasbih-${resetNonce}`} params={params} />}
              {screen === 'bookmarks' && <BookmarksScreen key={`bookmarks-${resetNonce}`} navigate={navigate} />}
              {screen === 'search' && <SearchScreen key={`search-${resetNonce}`} navigate={navigate} />}
              </div>
            </Suspense>
          </div>
        </main>
        <BottomNav current={screen} onNavigate={navigate} />
        {/* One player for whichever of the two engines holds the sound — recitation or
            lecture — dormant until something has actually been started. */}
        <AudioPlayer />
        {settings && (
          <AzanOverlayModal
            isOpen={azanState.isOpen}
            prayerKey={azanState.prayerKey}
            prayerName={azanState.prayerName}
            prayerTime={azanState.prayerTime}
            settings={settings}
            isPreview={azanState.isPreview}
            isTest={azanState.isTest}
            fromNotification={azanState.fromNotification}
            ringing={azanState.ringing}
            nativePlayback={azanState.nativePlayback}
            onClose={closeAzan}
            onNavigateToAdhkar={() => navigate('adhkar')}
          />
        )}
      </div>
    </ErrorBoundary>
  );
}

function ScreenLoading() {
  return (
    <div className="min-h-24 rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-4">
      <Skeleton lines={3} />
    </div>
  );
}

export default App;
