import { useState, useEffect, useCallback, useRef } from 'react';
import { LocalNotifications } from '@capacitor/local-notifications';
import { Capacitor } from '@capacitor/core';
import type { PluginListenerHandle } from '@capacitor/core';
import type { Settings } from '@/db/database';
import {
  calculatePrayerTimes,
  getNextPrayer,
  getPrayerTimeZone,
  type PrayerTimeInfo,
} from '@/utils/prayer/prayerTimes';
import { hasNotificationPermission } from '@/utils/notifications';
import { onAdhanOverlay, stopAdhanPlayback } from '@/utils/adhanOverlay';
import { onClockChange, trustedNow, trustedNowMs } from '@/utils/clock';
import { isNativeOpenFresh, isStaleAzanOpen } from '@/utils/azanOpenPolicy';
import { releaseAudioFocus, takeAudioFocus } from '@/utils/audio/audioFocus';
import type { PrayerKey } from '@/utils/prayer/prayerTracker';

export interface AzanTriggerState {
  isOpen: boolean;
  prayerKey: PrayerKey;
  prayerName?: string;
  prayerTime?: Date;
  isPreview?: boolean;
  isTest?: boolean;
  /**
   * An adhan is already sounding for this prayer — the notification's alarm channel or
   * the native speaker fallback. When this is explicitly false the page is the only
   * speaker left and must start its own recording.
   */
  ringing?: boolean;
  /** The native alarm-stream speaker was armed because the channel could not ring. */
  nativePlayback?: boolean;
  /** The page was raised by a prayer alert/tap rather than a manual preview. */
  fromNotification?: boolean;
}

/**
 * How late an in-app trigger may still open the adhan page.
 *
 * WebView timers are frozen while the screen is off, so a prayer can come due with no
 * timer running at all. Anything inside this window is still "the adhan just happened";
 * beyond it the notification has already had its say and reopening would be noise.
 */
const CATCH_UP_MS = 5 * 60_000;

/**
 * Grace period before falling back to the in-app player on native.
 *
 * The scheduled notification is an exact system alarm: it is the thing that sounds the
 * adhan while the app is closed, so it is given the first attempt. Playing from JS at
 * the same instant would run two adhans at once.
 */
const NOTIFICATION_GRACE_MS = 10_000;

/** Safety net for timers that were suspended with the screen off. */
const SWEEP_MS = 30_000;

/** setTimeout() refuses delays past ~24.8 days; prayers are never that far out. */
const MAX_TIMEOUT_MS = 2_147_000_000;

const FIRED_STORAGE_KEY = 'zad-azan-fired-prayers';
const FIRED_RETENTION_MS = 24 * 60 * 60_000;

/**
 * Prayers that already triggered, keyed by instant and by prayer/day.
 *
 * Kept across remounts (settings changes re-run the effect) and reloads, otherwise a
 * refresh a few seconds after the adhan would open the page a second time.
 */
/**
 * A call is identified by prayer and calendar day, not by its exact millisecond.
 *
 * A stale alarm from an older schedule can sit beside the new one with a time a minute
 * apart (a clock correction moves the armed instant). Both would otherwise pass the old
 * instant-only check and the reader would get two adhan pages for one prayer.
 */
function prayerCallKey(prayerKey: PrayerKey, prayerTime?: Date): string {
  return `${prayerKey}|${prayerTime?.toISOString().slice(0, 10) ?? 'unknown'}`;
}

function readFiredPrayers(): Set<string> {
  try {
    const raw = sessionStorage.getItem(FIRED_STORAGE_KEY);
    if (!raw) return new Set<string>();
    const cutoff = trustedNowMs() - FIRED_RETENTION_MS;
    const dayCutoff = new Date(trustedNowMs() - 2 * 86_400_000).toISOString().slice(0, 10);
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return new Set<string>();
    const kept = new Set<string>();
    for (const value of parsed) {
      if (typeof value !== 'string') continue;
      if (/^\d+$/.test(value)) {
        // An instant written by the previous build.
        if (Number(value) > cutoff) kept.add(value);
      } else {
        const day = value.slice(value.indexOf('|') + 1);
        if (day === 'unknown' || day >= dayCutoff) kept.add(value);
      }
    }
    return kept;
  } catch {
    return new Set<string>();
  }
}

function writeFiredPrayers(fired: Set<string>): void {
  try {
    const cutoff = trustedNowMs() - FIRED_RETENTION_MS;
    const dayCutoff = new Date(trustedNowMs() - 2 * 86_400_000).toISOString().slice(0, 10);
    const kept = [...fired].filter((value) => {
      if (/^\d+$/.test(value)) return Number(value) > cutoff;
      const day = value.slice(value.indexOf('|') + 1);
      return day === 'unknown' || day >= dayCutoff;
    });
    fired.clear();
    for (const value of kept) fired.add(value);
    sessionStorage.setItem(FIRED_STORAGE_KEY, JSON.stringify(kept));
  } catch {
    // Storage unavailable: worst case the adhan page can open twice after a reload.
  }
}

export function useAzanTrigger(settings: Settings | null) {
  const [azanState, setAzanState] = useState<AzanTriggerState>({
    isOpen: false,
    prayerKey: 'fajr',
    isPreview: false,
  });

  const firedRef = useRef<Set<string> | null>(null);
  if (firedRef.current === null) {
    firedRef.current = readFiredPrayers();
  }

  /** True while notifications can actually be delivered — then the system alarm owns the sound. */
  const notificationsUsableRef = useRef(false);

  const isFired = useCallback(
    (instant: number, prayerKey: PrayerKey, prayerTime?: Date) =>
      firedRef.current?.has(String(instant)) === true
      || firedRef.current?.has(prayerCallKey(prayerKey, prayerTime)) === true,
    [],
  );

  const markFired = useCallback((instant: number, prayerKey: PrayerKey, prayerTime?: Date) => {
    const fired = firedRef.current ?? new Set<string>();
    firedRef.current = fired;
    fired.add(String(instant));
    fired.add(prayerCallKey(prayerKey, prayerTime));
    writeFiredPrayers(fired);
  }, []);

  const openAzan = useCallback(
    (
      prayerKey: PrayerKey,
      prayerName: string | undefined,
      prayerTime: Date | undefined,
      options: {
        fromNotification?: boolean;
        force?: boolean;
        isPreview?: boolean;
        isTest?: boolean;
        ringing?: boolean;
        nativePlayback?: boolean;
      } = {},
    ) => {
      const instant = prayerTime?.getTime();
      // `force` is for notification taps: the user asked for the adhan page explicitly,
      // even long after the prayer, so the already-fired bookkeeping must not hide it.
      if (instant != null && !options.force && isFired(instant, prayerKey, prayerTime)) return;
      if (instant != null) markFired(instant, prayerKey, prayerTime);

      // The call may be sounded by the notification channel, the native alarm speaker,
      // or this page — whichever it is, no recitation or lecture may share the air with
      // it. A page with the adhan sound switched off and no channel ringing stays silent,
      // so it must not silence anything either.
      const ringing = options.ringing;
      const nativePlayback = options.nativePlayback;
      const channelOrNativeRings =
        ringing === true ||
        nativePlayback === true ||
        (options.fromNotification === true && ringing !== false);
      const pageWillSpeak =
        Boolean(settings?.adhanSound) && ringing !== true && nativePlayback !== true;
      const adhanSounds =
        options.isPreview === true || options.isTest === true || channelOrNativeRings || pageWillSpeak;
      if (adhanSounds) takeAudioFocus('adhan');

      setAzanState((prev) => {
        if (prev.isOpen && prev.prayerKey === prayerKey) {
          // The plugin's card event and the native takeover event can both arrive for
          // one prayer. Do not freeze the first one's flags: the native `ringing`
          // verdict decides whether the page stays quiet or becomes the speaker.
          const ringing = options.ringing ?? prev.ringing;
          const nativePlayback = options.nativePlayback ?? prev.nativePlayback;
          const isPreview = options.isPreview ?? prev.isPreview ?? false;
          const isTest = options.isTest ?? prev.isTest ?? false;
          const fromNotification = options.fromNotification ?? prev.fromNotification ?? false;
          if (
            ringing === prev.ringing && nativePlayback === prev.nativePlayback
            && isPreview === prev.isPreview
            && isTest === prev.isTest && fromNotification === prev.fromNotification
          ) return prev;
          return { ...prev, ringing, nativePlayback, isPreview, isTest, fromNotification };
        }
        return {
          isOpen: true,
          prayerKey,
          prayerName,
          prayerTime,
          isPreview: options.isPreview ?? false,
          isTest: options.isTest ?? false,
          ringing: options.ringing,
          nativePlayback: options.nativePlayback,
          fromNotification: options.fromNotification ?? false,
        };
      });
    },
    [isFired, markFired, settings?.adhanSound],
  );

  const triggerAzan = useCallback(
    (prayerKey: PrayerKey, prayerName?: string, prayerTime?: Date, isPreview = false) => {
      // Every manual trigger asks for the adhan page to be heard, preview included.
      takeAudioFocus('adhan');
      setAzanState({ isOpen: true, prayerKey, prayerName, prayerTime, isPreview, fromNotification: false });
    },
    [],
  );

  const closeAzan = useCallback(() => {
    setAzanState((prev) => ({ ...prev, isOpen: false, isPreview: false }));
    // If the channel could not ring, the native alarm-stream speaker may still be
    // playing. Closing the page is the reader's explicit «stop»; never leave a call
    // running in the background after the page is gone.
    void stopAdhanPlayback();
    releaseAudioFocus('adhan');
  }, []);

  const refreshNotificationPermission = useCallback(async () => {
    if (!Capacitor.isNativePlatform()) {
      notificationsUsableRef.current = false;
      return;
    }
    try {
      notificationsUsableRef.current = await hasNotificationPermission();
    } catch {
      notificationsUsableRef.current = false;
    }
  }, []);

  // 1. Native notifications: a prayer alert arriving (app in foreground) or being tapped
  // (including the cold start where Capacitor replays the retained intent event) opens the
  // adhan page. The tap path is `force`d — that is the user asking for the page.
  useEffect(() => {
    if (!Capacitor.isNativePlatform()) return;

    let recSub: PluginListenerHandle | undefined;
    let actSub: PluginListenerHandle | undefined;
    let cancelled = false;

    const handlePrayerNotification = (
      notification: { extra?: Record<string, unknown> } | undefined,
      force: boolean,
    ) => {
      const extra = notification?.extra;
      if (!extra || !extra.prayerKey) return;
      if (extra.type !== 'prayer' && extra.type !== 'test') return;
      const isTest = extra.type === 'test';
      if (!isTest && typeof extra.time === 'string' && !isNativeOpenFresh(extra.time, trustedNowMs())) {
        return;
      }
      openAzan(
        extra.prayerKey as PrayerKey,
        typeof extra.prayerName === 'string' ? extra.prayerName : undefined,
        typeof extra.time === 'string' ? new Date(extra.time) : undefined,
        {
          fromNotification: true,
          force,
          isPreview: isTest,
          isTest,
          ringing: typeof extra.ringing === 'boolean' ? extra.ringing : undefined,
          nativePlayback: typeof extra.nativePlayback === 'boolean'
            ? extra.nativePlayback
            : undefined,
        },
      );
    };

    const setupListeners = async () => {
      try {
        recSub = await LocalNotifications.addListener('localNotificationReceived', (notification) =>
          handlePrayerNotification(notification, false),
        );
        actSub = await LocalNotifications.addListener('localNotificationActionPerformed', (action) =>
          handlePrayerNotification(action.notification, true),
        );
      } catch (err) {
        console.warn('LocalNotification listener setup failed:', err);
      } finally {
        if (cancelled) {
          recSub?.remove?.();
          actSub?.remove?.();
        }
      }
    };

    void setupListeners();

    return () => {
      cancelled = true;
      recSub?.remove?.();
      actSub?.remove?.();
    };
  }, [openAzan]);

  // 1b. Native takeover path: the adhan page can now open itself while the app is
  // closed (full-screen intent), and at the prayer instant while it is open.
  // `adhanLaunch` is the activity being brought forward — treat it like a tap.
  useEffect(() => {
    if (!Capacitor.isNativePlatform()) return;

    let cancelled = false;
    let off: (() => void) | undefined;

    void onAdhanOverlay((data, source) => {
      if (!data?.prayerKey) return;
      const isTest = data.type === 'test';
      if (!isTest && typeof data.time === 'string' && !isNativeOpenFresh(data.time, trustedNowMs())) {
        return;
      }
      openAzan(
        data.prayerKey as PrayerKey,
        data.prayerName,
        typeof data.time === 'string' ? new Date(data.time) : undefined,
        {
          fromNotification: true,
          force: source === 'launch',
          isPreview: isTest,
          isTest,
          // The native answer is the only honest one: a card can be posted without a
          // sound, and a page told "ringing" then stands over a silent prayer.
          ringing: data.ringing,
          nativePlayback: data.nativePlayback,
        },
      );
    })
      .then((remove) => {
        if (cancelled) remove();
        else off = remove;
      })
      .catch((err) => {
        console.warn('Adhan overlay listener setup failed:', err);
      });

    return () => {
      cancelled = true;
      off?.();
    };
  }, [openAzan]);

  // 2. Permission state decides who owns the sound at prayer time (see `openForPrayer`).
  useEffect(() => {
    void refreshNotificationPermission();
  }, [refreshNotificationPermission]);

  // 3. Exact trigger: one timeout aimed at the next prayer, plus a sweep that catches
  // prayers that came due while timers were frozen.
  useEffect(() => {
    if (!settings || settings.latitude == null || settings.longitude == null) return;

    const { latitude, longitude, calcMethod, asrMadhab } = settings;
    const timeZone = getPrayerTimeZone(settings.timeZone, settings.cityName);

    let disposed = false;
    let dueTimer: number | undefined;
    let fallbackTimer: number | undefined;
    let pendingInstant: number | undefined;

    const openForPrayer = (prayer: PrayerTimeInfo) => {
      const instant = prayer.time.getTime();

      if (!notificationsUsableRef.current) {
        openAzan(prayer.name as PrayerKey, prayer.arabicName, prayer.time);
        return;
      }
      if (pendingInstant === instant) return;

      // Give the exact system alarm time to deliver before playing from JS.
      if (fallbackTimer !== undefined) window.clearTimeout(fallbackTimer);
      pendingInstant = instant;
      fallbackTimer = window.setTimeout(() => {
        fallbackTimer = undefined;
        pendingInstant = undefined;
        if (disposed || isFired(instant, prayer.name as PrayerKey, prayer.time)) return;
        // This branch runs precisely when the *listener* never heard the alert — the
        // flaky half of the pipeline. The alert itself was posted natively at the
        // prayer instant and is likely still ringing from its channel, so the page is
        // opened as if it came from that notification: within `SYSTEM_RING_WINDOW_MS`
        // it stays quiet (no second copy of the same call over the first), and past
        // that window it becomes the speaker itself. Without this flag the WebView
        // started its own recording on top of the still-ringing channel sound — two
        // copies of the same adhan a beat apart, which is what «الأذان بيقطع» was.
        openAzan(prayer.name as PrayerKey, prayer.arabicName, prayer.time, {
          fromNotification: true,
        });
      }, NOTIFICATION_GRACE_MS);
    };

    const sweep = () => {
      if (disposed) return;

      // A page left open while the screen stayed on never fires a visibilitychange, so
      // the wake handler alone would let it sit there claiming «الآن» for hours. The
      // periodic sweep is the other heartbeat: a page whose moment has passed gets out
      // of the way here too. This covers the exact «مشاكل كتير» report of an old adhan
      // page still on screen the next time the reader looked at the phone.
      setAzanState((prev) =>
        isStaleAzanOpen(prev, trustedNowMs())
          ? { ...prev, isOpen: false, isPreview: false }
          : prev,
      );

      let times;
      try {
        times = calculatePrayerTimes(
          latitude, longitude, trustedNow(), calcMethod, asrMadhab, timeZone,
          settings.prayerTimeAdjustments,
        );
      } catch (err) {
        console.warn('Prayer time calculation failed:', err);
        return;
      }

      // The permission flag is re-read here, immediately before it decides who owns
      // the sound, instead of being trusted from the cache filled at mount and on
      // visibilitychange. Granting notifications from Settings happens while the app
      // is in the foreground and fires no visibilitychange, so that cache stayed
      // "false" for the rest of the session: the native takeover rang the channel
      // sound at the prayer instant while `openForPrayer` took the no-permission
      // branch and played its own copy at the very same moment — two adhans, and the
      // page's "the system is already ringing" window never applied, because the page
      // thought it was the speaker.
      void refreshNotificationPermission().then(() => {
        if (disposed) return;
        const now = trustedNowMs();
        for (const prayer of times.prayers) {
          if (prayer.name === 'sunrise') continue;
          const instant = prayer.time.getTime();
          const lateBy = now - instant;
          if (lateBy < 0 || lateBy > CATCH_UP_MS) continue;
          if (isFired(instant, prayer.name as PrayerKey, prayer.time)) continue;
          openForPrayer(prayer);
          break; // at most one prayer is inside the window
        }
      }).catch(() => {
        // A permission probe that hangs or rejects must not stall the sweep chain.
      });
    };

    const arm = () => {
      if (disposed) return;
      if (dueTimer !== undefined) {
        window.clearTimeout(dueTimer);
        dueTimer = undefined;
      }

      let next: PrayerTimeInfo | null = null;
      try {
        next = getNextPrayer(
          latitude, longitude, calcMethod, asrMadhab, timeZone,
          settings.prayerTimeAdjustments,
        );
      } catch (err) {
        console.warn('Could not schedule the next adhan:', err);
      }
      if (!next) return;

      const delay = Math.min(Math.max(next.time.getTime() - trustedNowMs(), 0), MAX_TIMEOUT_MS);
      dueTimer = window.setTimeout(() => {
        sweep();
        arm();
      }, delay);
    };

    const handleWake = () => {
      if (document.visibilityState === 'hidden') return;
      // A page left open over the lock screen is a claim about «now». Once its moment
      // has passed it must get out of the way on the next visible resume, instead of
      // sitting there looking like a fresh adhan for hours (the reported «مشاكل كتير»).
      setAzanState((prev) =>
        isStaleAzanOpen(prev, trustedNowMs())
          ? { ...prev, isOpen: false, isPreview: false }
          : prev,
      );
      void refreshNotificationPermission().then(() => {
        if (disposed) return;
        sweep();
        arm();
      }).catch(() => {
        // The sweep runs again on its own interval; no need to break the wake handler.
      });
    };

    arm();
    const sweepTimer = window.setInterval(sweep, SWEEP_MS);
    document.addEventListener('visibilitychange', handleWake);
    // A corrected trusted instant — a network sync, or a clock change caught by
    // the watchdog — re-points every deadline: check what is already due and
    // re-aim the next timer.
    const offClockChange = onClockChange(() => {
      sweep();
      arm();
    });

    return () => {
      disposed = true;
      if (dueTimer !== undefined) window.clearTimeout(dueTimer);
      if (fallbackTimer !== undefined) window.clearTimeout(fallbackTimer);
      window.clearInterval(sweepTimer);
      document.removeEventListener('visibilitychange', handleWake);
      offClockChange();
    };
  }, [settings, openAzan, isFired, refreshNotificationPermission]);

  // 4. Custom window event (PrayerScreen / Settings test buttons) previews the page.
  useEffect(() => {
    const handleCustomEvent = (e: Event) => {
      const detail = (e as CustomEvent).detail;
      if (detail) {
        triggerAzan(
          detail.prayerKey || 'fajr',
          detail.prayerName,
          detail.prayerTime,
          detail.isPreview ?? true
        );
      }
    };
    window.addEventListener('zad:trigger-azan', handleCustomEvent);
    return () => window.removeEventListener('zad:trigger-azan', handleCustomEvent);
  }, [triggerAzan]);

  return {
    azanState,
    triggerAzan,
    closeAzan,
  };
}
