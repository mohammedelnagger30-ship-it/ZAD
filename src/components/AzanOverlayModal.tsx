import { useState, useEffect, useRef, useCallback } from 'react';
import { Play, Volume2, VolumeX, CheckCircle2, Bell, BookOpen, X, Sparkles, Clock, MapPin } from 'lucide-react';
import type { Settings } from '@/db/database';
import { getAdhanSound } from '@/data/adhanSounds';
import {
  downloadedAdhanVoiceIds,
  ensureAdhanVoicesLoaded,
  resolveAdhanPlayUrl,
  usableAdhanSound,
} from '@/utils/adhanStore';
import { formatTime12h, getDateInTimeZone, getIqamahTime, getPrayerTimeZone } from '@/utils/prayer/prayerTimes';
import { confirmPrayer, PRAYER_LABELS_AR, type PrayerKey } from '@/utils/prayer/prayerTracker';
import { formatDateKey, formatArabicDate, getHijriDate } from '@/utils/dateUtils';
import { notificationId } from '@/utils/notifications';
import { NOTIFICATION_BRAND } from '@/utils/notificationScheduler';
import { trustedNow } from '@/utils/clock';
import {
  getAdhanPlaybackStatus,
  notifyAdhanPageReady,
  onAdhanSilenced,
  setAdhanActive,
  setAdhanKeepScreenOn,
  stopAdhanPlayback,
} from '@/utils/adhanOverlay';
import { useOverlayDismiss } from '@/hooks/useOverlayDismiss';
import { LocalNotifications } from '@capacitor/local-notifications';
import { Capacitor } from '@capacitor/core';
import { useTheme } from '@/hooks/useApp';
import { toArabicNumber } from '@/data/surahs';
import {
  registerAudioSource,
  releaseAudioFocus,
  takeAudioFocus,
  unregisterAudioSource,
} from '@/utils/audio/audioFocus';

export interface AzanOverlayProps {
  isOpen: boolean;
  prayerKey: PrayerKey;
  prayerName?: string;
  prayerTime?: Date;
  settings: Settings;
  isPreview?: boolean;
  /**
   * This page is the «اختبار الأذان» self-test.
   *
   * The page stays silent for it whatever the channel did — a page that played its own
   * copy would report a working adhan on a phone whose channel is dead, which is the
   * one failure the test exists to catch. The replay button stays visible, so the
   * reader can tell a dead channel from a dead page.
   */
  isTest?: boolean;
  /**
   * Opened by the native adhan/iqamah notification. The notification posts at the
   * instant itself and rings from its own channel, so the page must not start a second
   * copy of the call on top of it (see `SYSTEM_RING_WINDOW_MS`).
   */
  fromNotification?: boolean;
  /**
   * The native verdict on whether an adhan is already sounding. Undefined on older
   * notification paths, which posted through the ringing channel; false means the
   * channel and the native speaker both failed and this page must speak.
   */
  ringing?: boolean;
  /**
   * The native alarm-stream speaker was armed because the channel could not ring.
   * The page verifies its real playback state before trusting this: starting a service
   * is not the same as a voice actually reaching the speaker.
   */
  nativePlayback?: boolean;
  onClose: () => void;
  onNavigateToAdhkar?: () => void;
}

const AFTER_AZAN_DUAA = {
  title: 'دعاء ما بعد الأذان',
  text: 'اللَّهُمَّ رَبَّ هَذِهِ الدَّعْوَةِ التَّامَّةِ، وَالصَّلاةِ الْقَائِمَةِ، آتِ مُحَمَّدًا الْوَسِيلَةَ وَالْفَضِيلَةَ، وَابْعَثْهُ مَقَامًا مَحْمُودًا الَّذِي وَعَدْتَهُ.',
  benefit: 'حلّت له شفاعتي يوم القيامة (رواة البخاري)',
};

/* This takeover is always a night sheet, whatever the app theme. Its gold text uses
   the night value of --gold (#E0BC66) so it stays legible on this fixed background;
   every other accent resolves from the app's one fixed token set. */
const AZAN_NIGHT_GOLD = '#E0BC66';
const AZAN_PRIMARY = 'var(--primary)';
const AZAN_ACCENT = 'var(--gold)';
const AZAN_PRIMARY_EDGE = 'color-mix(in srgb, var(--primary) 60%, transparent)';
const AZAN_PRIMARY_GLOW = 'color-mix(in srgb, var(--primary) 40%, transparent)';
const AZAN_ACCENT_EDGE = 'color-mix(in srgb, var(--gold) 33%, transparent)';

/**
 * How long the notification's own adhan counts as "still ringing".
 *
 * The prayer alert is posted at the instant itself, so an opening that arrives with it
 * (the full-screen takeover, the banner a second later) already has the adhan in the
 * air and the page stays quiet. A later opening — a tap on the notification minutes
 * afterwards, a preview, the in-app timer — has no sound behind it, so the page starts
 * it by itself.
 *
 * The window covers the longest voice we ship (فَجر ~3:44, مكة ~3:23): starting a
 * second copy of the adhan while the first is still ringing would be worse than a page
 * opened after the call already finished, which carries the words of that call anyway.
 */
const SYSTEM_RING_WINDOW_MS = 4 * 60_000;

/**
 * A native event may arrive a few seconds before the trusted clock reaches the prayer.
 * Without a lower bound such a page was treated as "the channel is still ringing" and
 * stayed silent — a future instant must never suppress this page's own speaker.
 */
const SYSTEM_SKEW_MS = 60_000;

/**
 * Hard cap on holding the screen awake with the adhan page open: the page normally
 * releases it on close, this only covers a page left open by itself.
 */
const KEEP_SCREEN_ON_MAX_MS = 5 * 60_000;

/**
 * How long the "first touch starts it" retry stays armed after auto-play was refused.
 *
 * A takeover can open while nobody holds the phone (over the lock screen, screen on in
 * a pocket), and the WebView then needs a gesture before it will make a sound. That
 * retry is the right answer for the moment — but not hours later: the first touch of a
 * person picking the phone up at Asr must not start a Dhuhr that never rang. Past this
 * window the visible fallback button remains the deliberate way in.
 */
const BLOCKED_RETRY_MAX_MS = 2 * 60_000;

/**
 * Confirm that the native fallback really reached audio.
 *
 * The receiver used to turn "a foreground service was started" into a `ringing: true`
 * verdict and freeze it into an immutable PendingIntent. A voice that then failed to
 * open left a silent page over a silent prayer. The page now asks the service itself;
 * while the player is still preparing it waits briefly (a downloaded voice can take a
 * moment) before deciding it must speak for itself.
 */
async function nativeAdhanIsPlaying(isCancelled: () => boolean): Promise<boolean> {
  const deadline = Date.now() + 3_000;
  while (!isCancelled()) {
    let status;
    try {
      status = await getAdhanPlaybackStatus();
    } catch {
      return false;
    }
    if (status.playing) return true;
    if (!status.preparing || Date.now() >= deadline) return false;
    await new Promise<void>((resolve) => window.setTimeout(resolve, 120));
  }
  return false;
}

export function AzanOverlayModal({
  isOpen,
  prayerKey,
  prayerName,
  prayerTime,
  settings,
  isPreview = false,
  isTest = false,
  fromNotification = false,
  ringing,
  nativePlayback,
  onClose,
  onNavigateToAdhkar,
}: AzanOverlayProps) {
  const { themeMode } = useTheme();
  const [isPlaying, setIsPlaying] = useState(false);
  /** The WebView refused to start the adhan/iqamah without a gesture — fallback control. */
  const [blocked, setBlocked] = useState(false);
  /** The voice file could not be loaded at all — show a real error, not «starting…». */
  const [audioError, setAudioError] = useState(false);
  /** The notification is ringing right now; the page's own audio stays out. */
  const [systemRinging, setSystemRinging] = useState(false);
  /**
   * A «اختبار الأذان» page: the channel is being tested, so this page stays quiet too —
   * but the replay button stays visible, which is how a dead channel gets told apart
   * from a dead page.
   */
  const [selfTestQuiet, setSelfTestQuiet] = useState(false);
  const [ended, setEnded] = useState(false);
  const [isMuted, setIsMuted] = useState(false);
  const [confirmed, setConfirmed] = useState(false);
  const [snoozed, setSnoozed] = useState(false);
  const [showDuaa, setShowDuaa] = useState(true);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  /** True while the modal is mounted — guards setState / callbacks fired by timers. */
  const mountedRef = useRef(true);
  // The page's own adhan joins the app's one-sound-at-a-time registry. A recitation or
  // a lecture can silence it, and it silences them before it speaks.
  useEffect(() => {
    registerAudioSource('adhan', () => {
      audioRef.current?.pause();
      void stopAdhanPlayback();
    });
    return () => {
      unregisterAudioSource('adhan');
      releaseAudioFocus('adhan');
    };
  }, []);

  /**
   * The WebView's audio is private to this page. Telling native that the page is up is
   * what lets a hardware volume key reach it at all — Android never forwards those keys
   * to the web document.
   *
   * The claim is only kept while this page may actually make a sound. A page that ended,
   * was muted by hand, or could not autoplay has nothing to silence, so the volume keys
   * must keep their normal job instead of being swallowed.
   */
  useEffect(() => {
    if (!isOpen) return;
    // The channel's ring window is judged here exactly as the sound effect judges it,
    // so a page that will stay quiet never claims the keys even for one commit.
    const age = prayerTime != null
      ? trustedNow().getTime() - prayerTime.getTime()
      : Number.NaN;
    const channelWindow =
      fromNotification === true && !isPreview && !isTest && ringing !== false &&
      Number.isFinite(age) && age >= -SYSTEM_SKEW_MS && age < SYSTEM_RING_WINDOW_MS;
    const active = !ended && !isMuted && !blocked && !systemRinging && !channelWindow;
    void setAdhanActive(active);
    return () => {
      if (active) void setAdhanActive(false);
    };
  }, [
    isOpen, ended, isMuted, blocked, systemRinging,
    fromNotification, isPreview, isTest, ringing, prayerTime,
  ]);

  /**
   * Hand the screen over from the native first-frame cover to this page.
   *
   * The takeover launches with a native cover over the WebView (MainActivity) so the
   * screen answers the adhan at the instant it rings, not after a cold boot. This page
   * is what that cover is hiding: once React has committed it (effects run after paint)
   * the cover can fade. On the web, and for previews opened inside a warm app, the call
   * is a no-op on the native side.
   */
  useEffect(() => {
    if (!isOpen) return;
    let disposed = false;
    // A beat after paint: the first frame of a takeover can still be settling fonts
    // and the sound effect, and a 60–100 ms hand-off reads as one screen, not a cut.
    const timer = window.setTimeout(() => {
      if (!disposed) void notifyAdhanPageReady();
    }, 80);
    return () => {
      disposed = true;
      window.clearTimeout(timer);
    };
  }, [isOpen, prayerKey]);

  /** A volume key silences the page copy too, not only the native speakers. */
  useEffect(() => {
    if (!isOpen) return;
    let disposed = false;
    let unsubscribe: (() => void) | undefined;
    void onAdhanSilenced(() => {
      if (disposed) return;
      const audio = audioRef.current;
      if (audio) {
        audio.pause();
        audio.currentTime = 0;
        audio.muted = true;
        audio.volume = 0;
      }
      void stopAdhanPlayback();
      setIsPlaying(false);
      setIsMuted(true);
      setSystemRinging(false);
      setEnded(false);
      setBlocked(false);
      releaseAudioFocus('adhan');
    }).then((off) => {
      if (disposed) off();
      else unsubscribe = off;
    });
    return () => {
      disposed = true;
      unsubscribe?.();
    };
  }, [isOpen]);

  /** Timers that outlive the modal (snooze reminders, web fallback) — cleared on unmount. */
  const pendingTimeouts = useRef<number[]>([]);
  const clearPending = () => {
    pendingTimeouts.current.forEach((t) => clearTimeout(t));
    pendingTimeouts.current = [];
  };
  // Back on Android dismisses the page. Before this, back during the
  // call exited the app entirely — silencing the call mid-flight.
  useOverlayDismiss(isOpen, onClose);

  // Keep the mounted flag honest and tear down any timers we armed when the
  // modal unmounts — a 10-minute snooze timer must not fire setState on a gone page.
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      clearPending();
    };
  }, []);

  const displayName = prayerName || PRAYER_LABELS_AR[prayerKey] || 'الصلاة';
  // Whether this open may make noise at all.
  const soundEnabled = settings.adhanSound;

  // The chosen voice is what the card shows; the playable one may fall back to the
  // bundled default if a downloaded file vanished. The scheduler makes the same choice
  // for the notification channel, so the page and the channel cannot disagree.
  const adhanSound = getAdhanSound(settings.adhanVoiceId);
  const [playVoice, setPlayVoice] = useState(adhanSound);
  useEffect(() => {
    let alive = true;
    void ensureAdhanVoicesLoaded().then(() => {
      if (alive) {
        setPlayVoice(usableAdhanSound(settings.adhanVoiceId, downloadedAdhanVoiceIds()));
      }
    });
    return () => {
      alive = false;
    };
  }, [settings.adhanVoiceId]);

  const selectedSound = playVoice;
  const selectedPlayUrl = `/audio/${selectedSound.file}`;

  /**
   * Where the recording lives. A bundled voice is in the package, so its URL is known
   * at once; a downloaded one is answered by the store, and the play effect below waits
   * for it rather than starting a player against a path that isn't there yet.
   */
  const [audioUrl, setAudioUrl] = useState<string | null>(() =>
    adhanSound.bundled ? `/audio/${adhanSound.file}` : null,
  );

  useEffect(() => {
    if (selectedSound.bundled) {
      setAudioUrl(selectedPlayUrl);
      return;
    }
    let alive = true;
    void resolveAdhanPlayUrl(selectedSound)
      .then((url) => {
        if (alive) setAudioUrl(url);
      })
      .catch((err: unknown) => {
        console.warn('Could not resolve the adhan voice file:', err);
        if (alive) {
          // Last resort: a shipped voice always exists in the APK, even when a
          // downloaded one has gone missing from disk.
          const fallback = usableAdhanSound(settings.adhanVoiceId, new Set());
          setPlayVoice(fallback);
          setAudioUrl(`/audio/${fallback.file}`);
        }
      });
    return () => {
      alive = false;
    };
  }, [selectedSound, selectedPlayUrl, settings.adhanVoiceId]);

  const timeZone = getPrayerTimeZone(settings.timeZone, settings.cityName);
  const displayTime = prayerTime
    ? formatTime12h(prayerTime, timeZone)
    : formatTime12h(trustedNow(), timeZone);
  // The جماعة follows the call by the reader's mosque offset — shown so the
  // page answers "when does the prayer *start*?" without leaving it. Previews
  // without a real instant show no iqamah rather than a fabricated one.
  const iqamahTime = prayerTime
    ? formatTime12h(getIqamahTime(prayerTime, prayerKey, settings.iqamahOffsets), timeZone)
    : null;

  // Initialize and play the audio: the adhan is meant to reach the ear together with
  // the page, without anyone pressing anything.
  useEffect(() => {
    if (!isOpen) {
      if (audioRef.current) {
        audioRef.current.pause();
        audioRef.current.currentTime = 0;
      }
      setIsPlaying(false);
      setBlocked(false);
      setAudioError(false);
      setSystemRinging(false);
      setSelfTestQuiet(false);
      setEnded(false);
      setConfirmed(false);
      setSnoozed(false);
      return;
    }

    // Still resolving where the downloaded voice lives — the effect re-runs once known.
    if (audioUrl === null) return;

    const audio = new Audio(audioUrl);
    audioRef.current = audio;
    audio.loop = false;
    audio.volume = 1;
    audio.muted = false;
    setIsMuted(false);
    setBlocked(false);
    setAudioError(false);
    setSystemRinging(false);
    setEnded(false);

    const handleEnded = () => {
      setIsPlaying(false);
      setEnded(true);
    };
    const handleError = () => {
      // A file that will not load must not leave the page claiming «يبدأ صوت الأذان».
      console.warn('The adhan audio element could not load its voice');
      setIsPlaying(false);
      setAudioError(true);
    };
    audio.addEventListener('ended', handleEnded);
    audio.addEventListener('error', handleError);

    let retryTimer: number | undefined;

    const stopFirstTouchRetry = () => {
      window.removeEventListener('pointerdown', startOnFirstTouch, true);
      window.removeEventListener('keydown', startOnFirstTouch, true);
      if (retryTimer !== undefined) {
        window.clearTimeout(retryTimer);
        retryTimer = undefined;
      }
    };

    // Fired only by the retry path below (a first touch, or the fallback control).
    const startOnFirstTouch = () => {
      stopFirstTouchRetry();
      start();
    };

    const start = () => {
      // This branch is reached only when the page is the speaker: the channel/native
      // speaker already ringing and the self-test stay silent and never take the floor.
      takeAudioFocus('adhan');
      audio
        .play()
        .then(() => {
          setIsPlaying(true);
          setBlocked(false);
        })
        .catch((err: unknown) => {
          // The WebView refused to start on its own. Arm a retry on the first touch, so
          // the adhan begins the moment the screen is touched instead of waiting for a
          // button hunt — and keep that button visible as the very last resort. The
          // retry is time-boxed (see BLOCKED_RETRY_MAX_MS) so it cannot detonate on a
          // touch that comes hours later.
          console.warn('Audio auto-play failed (user interaction required):', err);
          setIsPlaying(false);
          setBlocked(true);
          window.addEventListener('pointerdown', startOnFirstTouch, true);
          window.addEventListener('keydown', startOnFirstTouch, true);
          retryTimer = window.setTimeout(stopFirstTouchRetry, BLOCKED_RETRY_MAX_MS);
        });
    };

    /*
     * The prayer/iqamah notification is posted at the instant itself and rings from its own
     * channel, so a page arriving together with it stays quiet — two copies of the
     * call would overlap. Every other opening (preview, the in-app timer, a tap on
     * the notification long after the prayer) arrives to silence: this page is the
     * speaker then.
     */
    const age = prayerTime != null
      ? trustedNow().getTime() - prayerTime.getTime()
      : Number.NaN;
    const inRingWindow =
      Number.isFinite(age) &&
      age >= -SYSTEM_SKEW_MS &&
      age < SYSTEM_RING_WINDOW_MS;

    /*
     * `ringing` now describes the *channel only*. When it is false the native alarm-stream
     * speaker may have been armed instead — but a started service is not proof of sound.
     * The page queries the player before giving up its own voice. The query also covers a
     * race where `notify()` failed after the immutable PendingIntent was created: the
     * frozen payload can still say `nativePlayback: false` while the service is playing.
     */
    const needsNativeCheck =
      fromNotification && inRingWindow &&
      (nativePlayback === true || ringing === false);

    let cancelled = false;

    void (async () => {
      const nativePlaying = needsNativeCheck
        ? await nativeAdhanIsPlaying(() => cancelled)
        : false;
      if (cancelled) return;

      // A «اختبار الأذان» page is a probe of the *other* speakers, not of itself. It must
      // stay quiet whatever verdict arrived — a test that passes because this page sang
      // would say nothing about the channel or the native fallback being tested, which
      // is the one thing the reader opened it to learn. Keyed on the test itself, before
      // any ringing/preview branch, so no combination of flags can start a page copy.
      // The replay button stays visible for telling a dead channel from a dead page.
      if (isTest) {
        setSystemRinging(false);
        setSelfTestQuiet(true);
        return;
      }

      // `undefined` only reaches us from the older local-notification path, whose card
      // posted through the (ringing) channel, so it keeps the old behaviour. A native
      // fallback that really reached audio counts as ringing, whatever the frozen launch
      // payload said.
      const systemRingingNow =
        fromNotification && !isPreview && inRingWindow &&
        (ringing !== false || nativePlaying);

      if (systemRingingNow) {
        setSystemRinging(true);
        setSelfTestQuiet(false);
      } else if (soundEnabled || isPreview) {
        start();
      }
    })();

    return () => {
      cancelled = true;
      audio.removeEventListener('ended', handleEnded);
      audio.removeEventListener('error', handleError);
      stopFirstTouchRetry();
      audio.pause();
      audioRef.current = null;
    };
  }, [
    isOpen, audioUrl, soundEnabled, isPreview, isTest, fromNotification,
    ringing, nativePlayback, prayerTime,
  ]);

  /*
   * The takeover wakes the screen at prayer time, but Android's screen timeout would
   * put it back to sleep while the adhan is still in the air. Hold it for as long as
   * the page is open — released on close, and capped so a page left open by itself
   * cannot keep the display lit all night.
   */
  useEffect(() => {
    if (!isOpen) return;
    void setAdhanKeepScreenOn(true);
    const cap = window.setTimeout(() => {
      void setAdhanKeepScreenOn(false);
    }, KEEP_SCREEN_ON_MAX_MS);
    return () => {
      window.clearTimeout(cap);
      void setAdhanKeepScreenOn(false);
    };
  }, [isOpen]);

  /**
   * Play (or replay) this page's own copy of the call.
   *
   * Always offered, not only when auto-play was refused. The page is the one place a
   * reader can hear the adhan again after a phone came out of Doze with the volume
   * down, a channel the system had muted, or a takeover that arrived while the ringer
   * was on silent — the states this whole reliability work is about. Before, the button
   * existed only when the WebView refused to start, so a person who had heard nothing
   * had nothing to press.
   */
  const replayAudio = useCallback(() => {
    // If the native alarm-stream speaker took over, hand the sound back to the page
    // before replaying; otherwise the same call would play from two speakers at once.
    void stopAdhanPlayback();
    // Replaying is an explicit request to hear this adhan, so it owns the floor again.
    takeAudioFocus('adhan');
    const audio = audioRef.current;
    if (!audio) return;
    // Already speaking: restart rather than stacking a second position on top of it.
    if (!audio.paused) {
      audio.currentTime = 0;
      audio.volume = isMuted ? 0 : 1;
      audio.muted = isMuted;
      return;
    }
    audio.currentTime = 0;
    audio.volume = isMuted ? 0 : 1;
    audio.muted = isMuted;
    audio
      .play()
      .then(() => {
        setIsPlaying(true);
        setBlocked(false);
        setEnded(false);
      })
      .catch(() => setBlocked(true));
  }, [isMuted]);

  const toggleMute = useCallback(() => {
    const audio = audioRef.current;
    if (audio) {
      const nextMuted = !isMuted;
      audio.muted = nextMuted;
      audio.volume = nextMuted ? 0 : 1;
      // The fallback speaker is a separate MediaPlayer. Muting only this element would
      // leave the adhan audible in the background, which is not what «كتم الصوت» means.
      if (nextMuted) void stopAdhanPlayback();
      setIsMuted(nextMuted);
      return;
    }
    // No local audio element (e.g. sound is coming from the system notification/channel).
    // We can't mute the OS notification from here, so just toggle the UI state to avoid confusion.
    setIsMuted((v) => !v);
  }, [isMuted]);

  /** One line telling the person what the sound is doing — never «اضغط للتشغيل». */
  const soundStatus = systemRinging
    ? 'الأذان يُشغَّل تلقائيًا مع التنبيه'
    : selfTestQuiet
      ? 'اختبار: انتظر صوت التنبيه — إن لم يرن فالمشكلة في قناة الهاتف'
      : audioError
        ? 'تعذّر تحميل صوت الأذان — جرّب زر التشغيل'
        : blocked
          ? 'تعذّر التشغيل التلقائي — اضغط زر التشغيل'
          : isPlaying
            ? 'جارٍ تشغيل الأذان الآن…'
            : ended
              ? 'انتهى الأذان — يمكنك تشغيله من جديد'
              : 'يبدأ صوت الأذان تلقائيًا…';

  const handleConfirmPrayer = useCallback(async () => {
    // A preview is a look at the page, never an answer: it must not write a record for
    // a prayer whose time has not come (or any prayer at all).
    if (isPreview) return;
    try {
      // The record belongs to the prayer's own day in the *city's* timezone. The device
      // clock can sit on either side of midnight while the overlay is open — a prayer
      // near midnight, a late notification tap, a device far from the selected zone —
      // and `todayKey()` (the device's day) would stamp the wrong date onto it.
      const prayerDate = formatDateKey(getDateInTimeZone(prayerTime ?? trustedNow(), timeZone));
      await confirmPrayer(prayerDate, prayerKey, 'ontime');
      if (mountedRef.current) setConfirmed(true);
      if (audioRef.current) {
        audioRef.current.pause();
      }
      const closeTimer = window.setTimeout(() => {
        if (mountedRef.current) onClose();
      }, 1400);
      pendingTimeouts.current.push(closeTimer);
    } catch (err) {
      console.error('Failed to confirm prayer:', err);
      if (mountedRef.current) onClose();
    }
  }, [isPreview, prayerKey, prayerTime, timeZone, onClose]);

  const handleSnooze = useCallback(async () => {
    setSnoozed(true);
    if (audioRef.current) {
      audioRef.current.pause();
    }
    // Schedule a reminder in 10 minutes
    if (Capacitor.isNativePlatform()) {
      try {
        const snoozeTime = new Date(Date.now() + 10 * 60000);
        await LocalNotifications.schedule({
          notifications: [
            {
              // Reserved snooze range: recognisable, so the resume rebuild preserves it
              // instead of cancelling it with everything else. A random id was both
              // unknowable (every rebuild deleted the reminder) and free to collide
              // with a prayer alert's id.
              id: notificationId.snooze(),
              title: `تذكير صلاة ${displayName}`,
              body: `انقضت ${toArabicNumber(10)} دقائق على وقت صلاة ${displayName} — لا تنسَ الصلاة`,
              schedule: { at: snoozeTime },
              channelId: 'prayer-reminder',
              ...NOTIFICATION_BRAND,
            },
          ],
        });
      } catch (err) {
        console.error('Failed to schedule snooze notification:', err);
      }
    } else {
      // Web has no alarm queue, so the button used to claim «تم التذكير» while
      // scheduling nothing. Now it arms the two real reminders a browser can give:
      // a notification (permission is requested on this very click, which counts as
      // the user gesture) and — the sturdier one — the adhan page itself reopening
      // through the same event the test buttons use, which replays the call while
      // the tab lives. If the tab is closed, no web reminder can survive; that
      // limit is stated on the button instead of being papered over.
      try {
        if (typeof Notification !== 'undefined') {
          if (Notification.permission === 'default') {
            void Notification.requestPermission();
          }
          window.setTimeout(() => {
            try {
              if (Notification.permission === 'granted') {
                new Notification(`تذكير صلاة ${displayName}`, {
                  body: `انقضت ${toArabicNumber(10)} دقائق على وقت صلاة ${displayName} — لا تنسَ الصلاة`,
                  icon: '/icons/icon-192.png',
                });
              }
            } catch {
              // Some browsers refuse construction; the overlay below is the main reminder.
            }
          }, 10 * 60000);
        }
      } catch {
        // Notifications unavailable: the overlay reopening is still armed below.
      }
      const triggerTimer = window.setTimeout(() => {
        window.dispatchEvent(
          new CustomEvent('zad:trigger-azan', {
            detail: { prayerKey, prayerName, prayerTime, isPreview: true },
          }),
        );
      }, 10 * 60000);
      pendingTimeouts.current.push(triggerTimer);
    }
    const closeTimer = window.setTimeout(() => {
      if (mountedRef.current) onClose();
    }, 1200);
    pendingTimeouts.current.push(closeTimer);
  }, [displayName, onClose, prayerKey, prayerName, prayerTime]);

  const handleGoToAdhkar = () => {
    if (audioRef.current) {
      audioRef.current.pause();
    }
    onClose();
    if (onNavigateToAdhkar) {
      onNavigateToAdhkar();
    }
  };

  if (!isOpen) return null;

  // The adhan page belongs to the selected city, so the date it shows is the city's —
  // on a device far from the selected zone these two days can differ.
  const today = getDateInTimeZone(prayerTime ?? trustedNow(), timeZone);

  return (
    <div
      className="azan-overlay fixed inset-0 z-[9999] flex items-start md:items-center justify-center overflow-y-auto bg-black/90 p-3 py-4 backdrop-blur-sm transition-all duration-300 sm:p-4 sm:py-6"
      dir="rtl"
      role="dialog"
      aria-modal="true"
      data-theme-mode={themeMode}
      style={{ backgroundColor: 'rgba(12, 21, 18, 0.96)' }}
    >
      {/* Main Container Card */}
      <div
        className="relative my-auto w-full max-w-md overflow-hidden rounded-3xl border p-4 text-white shadow-[0_32px_80px_-28px_rgba(0,0,0,0.9)] ring-1 ring-white/10 sm:p-6"
        style={{
          borderColor: AZAN_PRIMARY_EDGE,
          background: 'linear-gradient(160deg, #121E19 0%, #0C1512 42%, #08110D 100%)',
        }}
      >
        {/* Top Header Bar */}
        <div
          className="flex items-center justify-between border-b border-white/10 pb-4"
        >
          <div className="flex items-center gap-2.5">
            <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-white/10" style={{ color: AZAN_ACCENT }}>
              <Bell size={16} />
            </span>
            <span className="text-xs font-bold tracking-wide text-slate-200">
              {isTest
                ? 'اختبار الأذان — تحقّق من وصول الصوت'
                : isPreview
                  ? 'معاينة صفة الأذان'
                  : 'حَانَ الآنْ مَوْعِدُ الأَذَانْ'}
            </span>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="rounded-full min-h-11 min-w-11 p-2.5 text-slate-400 hover:bg-white/10 hover:text-white transition"
            aria-label="إغلاق"
          >
            <X size={20} />
          </button>
        </div>

        {/* Center Visual Circle & Sound Wave */}
        <div className="my-5 rounded-2xl border border-white/10 p-4 text-center sm:p-5" style={{ backgroundColor: '#172620' }}>
          <div
            className="relative mx-auto flex h-24 w-24 items-center justify-center rounded-full p-1 shadow-lg"
            style={{
              backgroundImage: `linear-gradient(135deg, ${AZAN_PRIMARY} 0%, ${AZAN_ACCENT} 100%)`,
              boxShadow: `0 25px 60px -30px ${AZAN_PRIMARY_GLOW}`,
            }}
          >
            {isPlaying && (
              <>
                <div className="absolute inset-0 animate-ping rounded-full duration-1000" style={{ backgroundColor: AZAN_PRIMARY_GLOW }} />
                <div className="absolute -inset-2 animate-pulse rounded-full border" style={{ borderColor: AZAN_ACCENT_EDGE }} />
              </>
            )}
            <div className="flex h-full w-full items-center justify-center rounded-full bg-[#0C1512]">
              <Sparkles size={44} className="animate-pulse" style={{ color: AZAN_ACCENT }} />
            </div>
          </div>

          {/* Prayer Title & Time */}
          <h2 className="mt-4 text-2xl font-extrabold tracking-wide text-white sm:text-3xl">
            صلاة {displayName}
          </h2>
          <p className="mt-1 flex items-center justify-center gap-2 text-2xl font-bold" style={{ color: AZAN_NIGHT_GOLD }}>
            <Clock size={20} style={{ color: AZAN_NIGHT_GOLD }} />
            {displayTime}
          </p>
          {iqamahTime && (
            <p className="mt-1.5 flex items-center justify-center gap-2 text-sm font-semibold text-slate-200">
              <Clock size={15} style={{ color: AZAN_PRIMARY }} />
              الإقامة {iqamahTime}
            </p>
          )}

          {/* Location & Date */}
          <div className="mt-4 flex flex-wrap items-center justify-center gap-x-3 gap-y-1.5 border-t border-white/10 pt-3 text-xs text-slate-300">
            <span className="flex items-center gap-1.5">
              <MapPin size={14} style={{ color: AZAN_ACCENT }} />
              <span>{settings.cityName || 'الموقع الحالي'}</span>
            </span>
            <span className="hidden text-slate-600 sm:inline">•</span>
            <span>{formatArabicDate(today)}</span>
            <span className="hidden text-slate-600 sm:inline">•</span>
            <span>{getHijriDate(today, settings.hijriAdjustment)}</span>
          </div>
        </div>

        {/* Adhan/Iqamah sound — starts by itself with the page, no button to hunt for */}
        {soundEnabled && (
          <div
            className="mb-4 rounded-2xl border border-white/10 p-3.5"
            style={{
              backgroundColor: '#172620',
            }}
          >
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-3 overflow-hidden">
                {/*
                  Always rendered: the reader who heard nothing (Doze held the channel,
                  the ringer was on silent, the phone was in ДND) needs a way to hear the
                  call without hunting. It doubles as the safety net when the WebView
                  refused to auto-start.
                */}
                <button
                  type="button"
                  onClick={replayAudio}
                  className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl font-bold transition"
                  style={{
                    backgroundImage: `linear-gradient(135deg, ${AZAN_ACCENT} 0%, ${AZAN_PRIMARY} 100%)`,
                    color: '#062A1F',
                  }}
                  aria-label="تشغيل الأذان"
                >
                  <Play size={22} className="mr-0.5" />
                </button>
                <div className="truncate text-right">
                  {/* Show the voice actually playing, not the chosen one: a downloaded
                      voice can vanish from disk and silently fall back to a bundled one.
                      Naming the missing file here would claim the reader heard a voice
                      they did not. */}
                  <p className="text-xs font-semibold text-white truncate">{selectedSound.name}</p>
                  <p className="text-[0.6875rem] text-slate-400">{soundStatus}</p>
                </div>
              </div>

              {/* Soundwaves effect when playing */}
              {isPlaying && (
                <div className="flex items-end gap-1 h-6 px-2">
                  <span className="w-1 rounded-full animate-[bounce_1s_infinite_100ms] h-4" style={{ backgroundColor: AZAN_ACCENT }} />
                  <span className="w-1 rounded-full animate-[bounce_1s_infinite_300ms] h-6" style={{ backgroundColor: AZAN_PRIMARY }} />
                  <span className="w-1 rounded-full animate-[bounce_1s_infinite_200ms] h-3" style={{ backgroundColor: AZAN_ACCENT }} />
                  <span className="w-1 rounded-full animate-[bounce_1s_infinite_400ms] h-5" style={{ backgroundColor: AZAN_PRIMARY }} />
                </div>
              )}

              {/*
                The mute switch controls this page's own audio, so it is offered only
                while the page is the speaker — the notification's ringing belongs to
                Android and is stopped by dismissing the alert.
              */}
              {!systemRinging && !isTest && (
                <button
                  type="button"
                  onClick={toggleMute}
                  className="min-h-11 min-w-11 rounded-lg p-2.5 text-slate-400 transition hover:bg-white/10 hover:text-white"
                  aria-label={isMuted ? 'إلغاء الكتم' : 'كتم الصوت'}
                >
                  {isMuted ? <VolumeX size={20} /> : <Volume2 size={20} />}
                </button>
              )}
            </div>
          </div>
        )}

        {/* Supplication After Azan Card — only for adhan, not iqamah */}
        {(
          <div
            className="mb-4 rounded-2xl border border-white/10 p-4"
            style={{
              backgroundColor: '#121E19',
            }}
          >
            <div className="flex items-center justify-between mb-2">
              <h3
                className="flex items-center gap-1.5 font-bold"
                style={{ color: AZAN_NIGHT_GOLD, fontSize: 16, lineHeight: 2 }}
              >
                <Sparkles size={14} />
                {AFTER_AZAN_DUAA.title}
              </h3>
              <button
                type="button"
                onClick={() => setShowDuaa(!showDuaa)}
                className="rounded-lg px-2.5 py-1.5 text-xs text-slate-300 underline-offset-2 transition hover:bg-white/10 hover:text-white hover:underline"
              >
                {showDuaa ? 'إخفاء' : 'عرض'}
              </button>
            </div>

            {showDuaa && (
              <div className="space-y-2 text-right">
                <p className="font-serif font-semibold text-slate-100" style={{ fontSize: 16, lineHeight: 2 }}>
                  «{AFTER_AZAN_DUAA.text}»
                </p>
                <p className="italic" style={{ color: AZAN_NIGHT_GOLD, fontSize: 16, lineHeight: 2 }}>
                  {AFTER_AZAN_DUAA.benefit}
                </p>
              </div>
            )}
          </div>
        )}

        {/* Action Buttons */}
        <div className="space-y-2.5">
          {isPreview ? (
            /*
             * A preview never records and never schedules. The confirm button would
             * stamp «في الموعد» onto a prayer whose time has not come (records are
             * final), and snooze would arm a real reminder minutes from a test — so
             * the only action on a previewed page is leaving it.
             */
            <button
              type="button"
              onClick={onClose}
              className="flex w-full items-center justify-center gap-2 rounded-xl border border-white/10 bg-slate-800 py-3 px-4 text-sm font-bold text-slate-100 transition hover:bg-slate-700"
            >
              إنهاء المعاينة
            </button>
          ) : (
            <>
          {/* Confirm Prayer Done Button */}
          <button
            type="button"
            onClick={handleConfirmPrayer}
            disabled={confirmed}
            className="flex w-full items-center justify-center gap-2 rounded-xl py-3 px-4 text-sm font-bold text-white shadow-lg transition-all"
            style={
              confirmed
                ? { backgroundColor: AZAN_PRIMARY }
                : {
                    backgroundImage: `linear-gradient(90deg, ${AZAN_PRIMARY} 0%, ${AZAN_ACCENT} 100%)`,
                    boxShadow: `0 20px 40px -20px ${AZAN_PRIMARY_GLOW}`,
                  }
            }
          >
            <CheckCircle2 size={18} />
            {confirmed ? 'تم تسجيل أدائك للصلاة بنجاح!' : `تمت صلاة ${displayName} (تسجيل بالجدول)`}
          </button>

          <div className="grid grid-cols-2 gap-2.5">
            {/* Remind in 10 minutes (Snooze) */}
            <button
              type="button"
              onClick={handleSnooze}
              disabled={snoozed}
              className="flex items-center justify-center gap-1.5 rounded-xl border py-2.5 px-3 text-xs font-semibold text-slate-100 transition hover:bg-white/10 md:py-3 md:text-sm"
              style={{
                borderColor: AZAN_PRIMARY_EDGE,
                backgroundColor: '#172620',
              }}
            >
              <Bell size={15} style={{ color: AZAN_ACCENT }} />
              {snoozed
                ? Capacitor.isNativePlatform()
                  ? `تم التذكير بعد ${toArabicNumber(10)} د`
                  : 'سيصل التذكير ما دام التطبيق مفتوحًا'
                : `تذكير بعد ${toArabicNumber(10)} دقائق`}
            </button>

            {/* Go to Adhkar Screen */}
            <button
              type="button"
              onClick={handleGoToAdhkar}
              className="flex items-center justify-center gap-1.5 rounded-xl border py-2.5 px-3 text-xs font-semibold text-slate-100 transition hover:bg-white/10 md:py-3 md:text-sm"
              style={{
                borderColor: AZAN_PRIMARY_EDGE,
                backgroundColor: '#172620',
              }}
            >
              <BookOpen size={15} style={{ color: AZAN_PRIMARY }} />
              أذكار الصلاة
            </button>
          </div>
            </>
          )}
        </div>

      </div>
    </div>
  );
}
