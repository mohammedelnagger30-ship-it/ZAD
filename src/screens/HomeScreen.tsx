import { useState, useEffect, useCallback, useRef } from 'react';
import { Check, X, Clock, Flame, BookOpen, Moon, Sunrise, BookText, ChevronLeft, Sparkles, Calendar, Share2, LoaderCircle, Copy, Compass, Bookmark } from 'lucide-react';
import { Card, Button, Badge, SectionHeader, EmptyState, type BadgeProps } from '@/components/ui';
import { PrayerStatusSheet } from '@/components/PrayerStatusSheet';
import { DeviceProtectionBanner } from '@/components/DeviceProtectionBanner';
import { SmartDayCard } from '@/components/home/SmartDayCard';
import { type DailyTask, type Settings, type StrengthRating, type TaskStatus } from '@/db/database';
import { getTodayTasks, confirmTask, snoozeTask, unsnoozeTask, describePortion, getStreakCount, taskNavigationParams, taskTargetLabel } from '@/utils/taskManager';
import { loadKhatmah, describeKhatmah, saveKhatmah, createKhatmahPlan } from '@/utils/quran/khatmah';
import { resumeReading, readingParams } from '@/utils/quran/readingHistory';
import { type KhatmahPlan } from '@/db/database';
// removed
import { rescheduleAllNotifications } from '@/utils/notificationScheduler';
import {
  formatTime12h,
  getTimeUntil,
  isTomorrowPrayer,
} from '@/utils/prayer/prayerTimes';
import { useCountdownClock, usePrayerSchedule } from '@/hooks/usePrayerSchedule';
import { trustedNow, trustedNowMs } from '@/utils/clock';
import {
  getDayPrayerRecords,
  confirmPrayer,
  getDaySunnahRecords,
  setSunnah,
  FIVE_PRAYERS,
  RAWATIB_BY_PRAYER,
  computeRecordingWindows,
  isWindowOpen,
  sunnahDoneMap,
  type PrayerKey,
  type PrayerStatus,
} from '@/utils/prayer/prayerTracker';
import { todayKey, formatArabicDate, getHijriDate, getDayName } from '@/utils/dateUtils';
// The daily message reaches into the whole Quran text (a random ayah), so the
// module is imported on demand in the effect below — a static import here would
// put the full text chunk on the app's very first screen.
import type { DailyQuranMessage } from '@/utils/quran/dailyQuranMessage';
import {
  prepareAyahShare,
  prepareContentShare,
  composeContentSharePayload,
  composeSharePayload,
  shareAyahCard,
  shareContentCard,
  type PreparedAyahShare,
} from '@/utils/shareCard';
import { getHadithCollection, hadithOfDay, installedCollections, HADITH_OF_DAY_BOOK } from '@/data/hadiths';
import { toArabicNumber, TOTAL_QURAN_PAGES } from '@/data/surahs';
import type { ScreenName, NavParams } from '@/hooks/useApp';

let cachedDailyQuranMessage: DailyQuranMessage | null = null;

interface HomeScreenProps {
  settings: Settings;
  navigate: (screen: ScreenName, params?: NavParams) => void;
}

export function HomeScreen({ settings, navigate }: HomeScreenProps) {
  const messageDayKey = todayKey();
  const [tasks, setTasks] = useState<DailyTask[]>([]);
  const [khatmahPlan, setKhatmahPlan] = useState<KhatmahPlan | null>(null);
  const [streak, setStreak] = useState(0);
  const [prayerRecords, setPrayerRecords] = useState<Record<string, PrayerStatus | null>>({});
  const [sunnahRecords, setSunnahRecords] = useState<Record<string, boolean>>({});
  const [dailyQuranMessage, setDailyQuranMessage] = useState<DailyQuranMessage | null>(() =>
    cachedDailyQuranMessage?.date === messageDayKey ? cachedDailyQuranMessage : null,
  );
  const [dailyQuranMessageError, setDailyQuranMessageError] = useState('');
  const [shareNotice, setShareNotice] = useState<string | null>(null);
  const [preparedAyahCard, setPreparedAyahCard] = useState<PreparedAyahShare | null>(null);
  const [isSharingAyah, setIsSharingAyah] = useState(false);
  const [isSharingHadith, setIsSharingHadith] = useState(false);
  const [hadithShareNotice, setHadithShareNotice] = useState<string | null>(null);
  const [preparedHadithCard, setPreparedHadithCard] = useState<PreparedAyahShare | null>(null);
  const shareInProgress = useRef(false);
  const hadithShareInProgress = useRef(false);
  // Reference clock for the countdown: armed once, ticking per-second only in the
  // last minute before the next prayer (see useCountdownClock) instead of
  // re-rendering this screen every second of the day.
  const nextPrayerTargetRef = useRef<number | null>(null);
  const now = useCountdownClock(nextPrayerTargetRef);
  // Which prayer the confirmation sheet is open for, if any.
  const [sheetPrayer, setSheetPrayer] = useState<PrayerKey | null>(null);
  const today = trustedNow();

  const load = useCallback(async () => {
    // Four independent reads — run them together so a refresh is one round-trip
    // wide instead of four deep. The streak scan is the slowest and used to hold
    // up the task list behind it.
    const [t, s, records, sunnahRecords, plan] = await Promise.all([
      getTodayTasks(),
      getStreakCount(),
      getDayPrayerRecords(todayKey()),
      getDaySunnahRecords(todayKey()),
      loadKhatmah(),
    ]);
    setTasks(t);
    setStreak(s);
    setKhatmahPlan(plan);
    const map: Record<string, PrayerStatus | null> = {};
    records.forEach((r) => {
      map[r.prayer] = r.status;
    });
    setPrayerRecords(map);
    setSunnahRecords(sunnahDoneMap(sunnahRecords));
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  /** One tap starts the same 30-day khatmah the KhatmahCard offers — no new logic. */
  const startMonthKhatmah = useCallback(async () => {
    const plan = await saveKhatmah(createKhatmahPlan(todayKey(), 30));
    setKhatmahPlan(plan);
  }, []);

  // The message is one per local day, so the work (and the whole-Quran chunk it
  // pulls in) is keyed to the day — not to the every-second countdown tick.
  useEffect(() => {
    let alive = true;
    if (cachedDailyQuranMessage?.date === messageDayKey) return;
    void import('@/utils/quran/dailyQuranMessage')
      .then(({ getDailyQuranMessage }) => {
        if (!alive) return;
        const message = getDailyQuranMessage(trustedNow());
        cachedDailyQuranMessage = message;
        setDailyQuranMessage(message);
        setPreparedAyahCard(null);
        setDailyQuranMessageError('');
      })
      .catch((error: unknown) => {
        if (!alive) return;
        setDailyQuranMessage(null);
        setDailyQuranMessageError(error instanceof Error ? error.message : 'تعذّر تحميل رسالة القرآن اليومية.');
      });
    return () => {
      alive = false;
    };
  }, [messageDayKey]);

  useEffect(() => {
    if (!dailyQuranMessage) return;
    let alive = true;
    void prepareAyahShare({
      surahId: dailyQuranMessage.surahId,
      ayahText: dailyQuranMessage.text,
      surahName: dailyQuranMessage.surahName,
      ayahNumber: dailyQuranMessage.ayahNumber,
      palette: settings.colorPalette,
    }).then((blob) => {
      if (alive) setPreparedAyahCard(blob);
    });
    return () => {
      alive = false;
    };
  }, [dailyQuranMessage, settings.colorPalette]);

  /**
   * Sends the day's ayah as a picture.
   *
   * The card does the work; what is decided here is only what to say
   * afterwards. A share sheet that opened is the feature doing its job, and a
   * person who closed it changed their mind — neither is a message worth
   * putting on the screen. Only the two cases that left the ayah stuck on the
   * phone say anything.
   */
  const shareDailyAyah = async () => {
    if (!dailyQuranMessage || shareInProgress.current) return;
    shareInProgress.current = true;
    setIsSharingAyah(true);
    try {
      const outcome = await shareAyahCard({
        surahId: dailyQuranMessage.surahId,
        ayahText: dailyQuranMessage.text,
        surahName: dailyQuranMessage.surahName,
        ayahNumber: dailyQuranMessage.ayahNumber,
        palette: settings.colorPalette,
      }, preparedAyahCard ?? undefined);
      if (outcome === 'shared' || outcome === 'cancelled') return;
      setShareNotice('تعذّرت مشاركة صورة الآية. استخدم زر النسخ لإرسال نصها.');
      setTimeout(() => setShareNotice(null), 3000);
    } catch (error) {
      console.error('Daily Quran ayah sharing failed:', error);
      setShareNotice('تعذّرت المشاركة الآن. حاول مرة أخرى.');
      setTimeout(() => setShareNotice(null), 3000);
    } finally {
      shareInProgress.current = false;
      setIsSharingAyah(false);
    }
  };

  const copyDailyAyah = async () => {
    if (!dailyQuranMessage) return;
    try {
      await navigator.clipboard.writeText(composeSharePayload({
        surahId: dailyQuranMessage.surahId,
        ayahText: dailyQuranMessage.text,
        surahName: dailyQuranMessage.surahName,
        ayahNumber: dailyQuranMessage.ayahNumber,
      }));
      setShareNotice('تم نسخ الآية ومرجعها.');
      setTimeout(() => setShareNotice(null), 2500);
    } catch (error) {
      console.error('Daily Quran ayah copy failed:', error);
      setShareNotice('تعذّر نسخ الآية على هذا الجهاز.');
      setTimeout(() => setShareNotice(null), 3000);
    }
  };

  // Prayer times for a calendar day never change while the day lasts; the shared
  // hook pins the calculation to the city's day (see usePrayerSchedule), and the
  // countdown clock above keeps re-renders to a minute outside the last minute.
  const [scheduleRetryKey, setScheduleRetryKey] = useState(0);
  const retrySchedule = () => setScheduleRetryKey((key) => key + 1);
  const { prayerTimeZone, prayerResult, nextPrayer, prayerError } = usePrayerSchedule({
    latitude: settings.latitude,
    longitude: settings.longitude,
    calcMethod: settings.calcMethod,
    asrMadhab: settings.asrMadhab,
    timeZone: settings.timeZone,
    cityName: settings.cityName,
    prayerTimeAdjustments: settings.prayerTimeAdjustments,
    now,
    retryKey: scheduleRetryKey,
  });

  // The clock re-reads the ref at every wake, so pointing it at the next prayer's
  // instant is all the coordination the countdown needs: the clock is already
  // per-second by then, so the flip at prayer time happens within a second.
  useEffect(() => {
    nextPrayerTargetRef.current = nextPrayer?.time.getTime() ?? null;
  });

  const [hadith, setHadith] = useState(() => hadithOfDay());
  // True while the default collection is being put on the device on a fresh
  // install. Sahih Muslim is ~8.3 MB, so the prompt card says what is
  // happening instead of sitting still.
  const [seedingHadith, setSeedingHadith] = useState(false);

  // "Hadith of the day" needs a collection on the device. On a fresh install none
  // exists, so the default collection (صحيح مسلم) is installed once — it is
  // bundled inside the app itself, so this copies the local asset with no
  // network at all — and the card then works offline from then on.
  //
  // The installed case has to *open* a collection, not merely find one on the device:
  // `hadithOfDay()` reads a synchronous in-memory snapshot that is empty on every fresh
  // boot, and only parsing a collection fills it. Checking the store and then calling
  // `hadithOfDay()` without opening anything left the snapshot empty, so the card fell back
  // to its "download a book" prompt on every launch after the first — including offline
  // launches, with the collection sitting right there in IndexedDB.
  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const installed = await installedCollections();
        // Prefer the default collection so the card is stable, otherwise take the first
        // installed id in a fixed order so the choice does not vary with store iteration.
        const id = installed.has(HADITH_OF_DAY_BOOK)
          ? HADITH_OF_DAY_BOOK
          : [...installed].sort()[0];
        if (!id && !cancelled) setSeedingHadith(true);
        try {
          // `getHadithCollection` reads from IndexedDB when the file is already there, so
          // this costs nothing offline and never re-downloads.
          const ids = installed.size > 0 ? [...installed].sort() : [HADITH_OF_DAY_BOOK];
      await Promise.all(ids.map((collectionId) => getHadithCollection(collectionId)));
        } finally {
          if (!cancelled) setSeedingHadith(false);
        }
        if (!cancelled) setHadith(hadithOfDay());
      } catch {
        // Offline or blocked: the card renders its own prompt.
        if (!cancelled) setSeedingHadith(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    let cancelled = false;
    setPreparedHadithCard(null);
    if (!hadith) return () => { cancelled = true; };
    void prepareContentShare({
      type: 'hadith',
      text: hadith.text,
      reference: `${hadith.collectionTitle} — رقم ${toArabicNumber(hadith.number)}`,
      title: 'حديث اليوم',
      palette: settings.colorPalette,
    }).then((prepared) => {
      if (!cancelled) setPreparedHadithCard(prepared);
    });
    return () => { cancelled = true; };
  }, [hadith, settings.colorPalette]);

  const shareDailyHadith = async () => {
    if (!hadith || hadithShareInProgress.current) return;
    hadithShareInProgress.current = true;
    setIsSharingHadith(true);
    setHadithShareNotice(null);
    try {
      const outcome = await shareContentCard({
        type: 'hadith',
        text: hadith.text,
        reference: `${hadith.collectionTitle} — رقم ${toArabicNumber(hadith.number)}`,
        title: 'حديث اليوم',
        palette: settings.colorPalette,
      }, preparedHadithCard ?? undefined);
      if (outcome === 'shared' || outcome === 'cancelled') return;
      if (outcome === 'failed') {
        setHadithShareNotice('تعذّرت مشاركة صورة الحديث. استخدم زر النسخ لإرسال نصه.');
        setTimeout(() => setHadithShareNotice(null), 3000);
      }
    } catch (error) {
      console.error('Daily hadith sharing failed:', error);
      setHadithShareNotice('تعذّرت مشاركة الحديث الآن. حاول مرة أخرى.');
      setTimeout(() => setHadithShareNotice(null), 3000);
    } finally {
      hadithShareInProgress.current = false;
      setIsSharingHadith(false);
    }
  };

  const copyDailyHadith = async () => {
    if (!hadith) return;
    try {
      await navigator.clipboard.writeText(composeContentSharePayload({
        type: 'hadith',
        text: hadith.text,
        reference: `${hadith.collectionTitle} — رقم ${toArabicNumber(hadith.number)}`,
      }));
      setHadithShareNotice('تم نسخ الحديث ومرجعه.');
      setTimeout(() => setHadithShareNotice(null), 2500);
    } catch (error) {
      console.error('Daily hadith copy failed:', error);
      setHadithShareNotice('تعذّر نسخ الحديث على هذا الجهاز.');
      setTimeout(() => setHadithShareNotice(null), 3000);
    }
  };

  // Task actions paint the new state immediately and let the database, the
  // notification queue, and the streak refresh catch up in the background.
  // Waiting on all three made a single tap feel like a page load; the task row
  // is the only thing the user is looking at, so it moves first.
  const handleConfirm = async (taskId: number, status: 'done' | 'missed', strength?: 'weak' | 'medium' | 'strong') => {
    setTasks((prev) =>
      prev.map((t) =>
        t.id === taskId
          ? { ...t, status, confirmedAt: trustedNowMs(), ...(strength ? { strength } : {}) }
          : t,
      ),
    );
    try {
      await confirmTask(taskId, status, strength);
    } catch (error) {
      console.error('Confirming task failed:', error);
    }
    void load();
    void rescheduleAllNotifications().catch((error) => {
      console.error('Rescheduling notifications failed:', error);
    });
  };

  const handleSnooze = async (taskId: number, minutes: number) => {
    setTasks((prev) =>
      prev.map((t) =>
        t.id === taskId
          ? {
              ...t,
              status: 'snoozed',
              snoozedUntil: trustedNowMs() + minutes * 60_000,
            }
          : t,
      ),
    );
    try {
      await snoozeTask(taskId, minutes);
    } catch (error) {
      console.error('Snoozing task failed:', error);
    }
    void load();
    void rescheduleAllNotifications().catch((error) => {
      console.error('Rescheduling notifications failed:', error);
    });
  };

  const handleUnsnooze = async (taskId: number) => {
    setTasks((prev) =>
      prev.map((t) =>
        t.id === taskId ? { ...t, status: 'pending', snoozedUntil: undefined } : t,
      ),
    );
    try {
      await unsnoozeTask(taskId);
    } catch (error) {
      console.error('Unsnoozing task failed:', error);
    }
    void load();
    void rescheduleAllNotifications().catch((error) => {
      console.error('Rescheduling notifications failed:', error);
    });
  };

  const handlePrayerPick = async (status: PrayerStatus) => {
    if (!sheetPrayer) return;
    const prayer = sheetPrayer;
    setPrayerRecords((prev) => ({ ...prev, [prayer]: status }));
    setSheetPrayer(null);
    try {
      await confirmPrayer(todayKey(), prayer, status);
    } catch (error) {
      console.error('Recording prayer failed:', error);
    }
    void load();
  };

  /** Records one rawatib slot attached to the prayer the sheet is open for. */
  const handleSunnahToggle = async (type: string) => {
    if (!sheetPrayer) return;
    const next = !sunnahRecords[type];
    setSunnahRecords((prev) => ({ ...prev, [type]: next }));
    try {
      await setSunnah(todayKey(), type, next);
    } catch (error) {
      console.error('Recording sunnah failed:', error);
    }
    void load();
  };

  // The strip distinguishes "still in its window" from "window closed without a
  // log" the same way the prayer screen does, so the neutral label and the hollow
  // circle never swap early at the adhan.
  const recordingWindows = computeRecordingWindows(
    (prayerResult?.prayers ?? [])
      .filter((prayer) => (FIVE_PRAYERS as readonly string[]).includes(prayer.name))
      .map((prayer) => ({ name: prayer.name, time: prayer.time })),
  );
  const inPrayerWindow = (name: string) =>
    isWindowOpen(recordingWindows, name, now.getTime());

  const tomorrowFajr = isTomorrowPrayer(nextPrayer, now, prayerTimeZone);

  const completedPrayers = FIVE_PRAYERS.filter(
    (name) => prayerRecords[name] === 'ontime' || prayerRecords[name] === 'late',
  ).length;

  const pendingTasks = tasks.filter((t) => t.status === 'pending' || t.status === 'snoozed');
  const doneTasks = tasks.filter((t) => t.status === 'done');

  // Resume target and today's wird are read synchronously so the shortcuts can
  // render on the first paint without a loading state.
  const todayWirdPage = khatmahPlan && !describeKhatmah(khatmahPlan, todayKey()).finished
    ? Math.min(TOTAL_QURAN_PAGES, khatmahPlan.currentPage + 1)
    : null;

  return (
    <div className="space-y-5 pb-4">
      {/* Header with greeting */}
      <div
        className="app-brand-panel relative isolate overflow-hidden rounded-[2rem] bg-linear-to-br from-primary-600 via-primary-700 to-primary-900 px-5 py-5 text-white shadow-2xl md:px-6 md:py-6"
      >
        <div className="qura-hero-pattern" aria-hidden="true" />
        <div className="relative">
          <div className="mb-2 flex flex-col gap-2 md:flex-row md:items-center md:justify-between">
            <div>
              <p className="text-sm text-white/90 font-semibold">{getDayName(today)}</p>
              <h1 className="qura-hero-title mt-0.5 font-extrabold">السلام عليكم</h1>
            </div>
            <div className="text-left">
              <p className="text-sm text-white/90 font-medium">{formatArabicDate(today)}</p>
              <p className="text-sm text-white/90 font-semibold mt-0.5">{getHijriDate(today, settings.hijriAdjustment)}</p>
            </div>
          </div>

          {/* Next prayer card */}
          {nextPrayer && (
            <div
              className="mt-4 rounded-2xl p-4 backdrop-blur-lg"
              style={{
                background: 'rgba(0,0,0,.18)',
                border: '1px solid rgba(255,255,255,.14)',
                backdropFilter: 'blur(10px)',
                WebkitBackdropFilter: 'blur(10px)',
              }}
            >
              <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
                <div className="flex items-center gap-2.5">
                  <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-white/15 text-white ring-1 ring-white/20">
                    <Sunrise size={20} />
                  </div>
                  <div>
                    <p className="text-sm text-white/90 font-semibold">
                      {tomorrowFajr ? 'فجر الغد' : 'الصلاة القادمة'}
                    </p>
                    <p className="qura-hero-heading font-extrabold text-white">{nextPrayer.arabicName}</p>
                  </div>
                </div>
                <div className="text-left">
                  <p className="qura-hero-time font-black text-white">{formatTime12h(nextPrayer.time, prayerTimeZone)}</p>
                  <span className="inline-block mt-1 rounded-full bg-white/15 px-2.5 py-0.5 text-sm font-bold text-white/90">{getTimeUntil(nextPrayer.time, now)}</span>
                </div>
              </div>

              {/* Five slots: gold for what is done, a quiet veil for what remains. */}
              <div
                className="mt-3 flex items-center justify-between gap-3 border-t border-white/20 pt-2.5"
                role="img"
                aria-label={`${toArabicNumber(completedPrayers)} من ${toArabicNumber(5)} صلوات مكتملة اليوم`}
              >
                <div className="flex items-center gap-1" aria-hidden="true">
                  {[0, 1, 2, 3, 4].map((index) => (
                    <span
                      key={index}
                      className="text-lg leading-none"
                      style={{ color: index < completedPrayers ? 'var(--gold)' : 'rgba(255,255,255,.4)' }}
                    >
                      ●
                    </span>
                  ))}
                </div>
                <span className="text-[13px] font-bold text-white/90">
                  {toArabicNumber(completedPrayers)} من {toArabicNumber(5)}
                </span>
              </div>
            </div>
          )}
          {prayerError && (
            <div role="alert" className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-2xl bg-[var(--surface-soft)] px-3 py-2 text-sm font-bold text-[var(--danger)]">
              <span>{prayerError}</span>
              <button
                type="button"
                onClick={retrySchedule}
                className="rounded-lg border border-[var(--danger)] px-3 py-1.5 text-xs font-bold text-[var(--danger)] transition hover:bg-[var(--danger)] hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--danger)]"
              >
                إعادة المحاولة
              </button>
            </div>
          )}
        </div>
      </div>

      {/* A phone that can silence the adhan says so here, on the first screen — the
          fix lives in the system settings, and nobody opens those on a hint alone. */}
      <DeviceProtectionBanner />

      <SmartDayCard now={now} navigate={navigate} />

            {/* Quick shortcuts — the four places the reader actually returns to. */}
      <div className="grid auto-rows-fr grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-4 md:gap-3">
        <button
          type="button"
          onClick={() => {
            const target = resumeReading();
            navigate('quran', target ? readingParams(target) : undefined);
          }}
          className="group flex min-h-20 flex-col items-center justify-center rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-3 text-center shadow-sm transition-all duration-200 hover:-translate-y-0.5 hover:shadow-md active:scale-95 md:p-5"
        >
          <div className="app-icon-soft mb-1.5 flex h-11 w-11 items-center justify-center rounded-2xl transition-transform duration-200 group-hover:scale-110">
            <BookOpen size={21} aria-hidden="true" />
          </div>
          <span className="text-sm font-extrabold text-[var(--text)]">كمّل من حيث وقفت</span>
        </button>

        <button
          type="button"
          onClick={() => navigate(todayWirdPage ? 'quran' : 'planner', todayWirdPage ? { openPage: todayWirdPage } : undefined)}
          className="group flex min-h-20 flex-col items-center justify-center rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-3 text-center shadow-sm transition-all duration-200 hover:-translate-y-0.5 hover:shadow-md active:scale-95 md:p-5"
        >
          <div className="app-icon-soft mb-1.5 flex h-11 w-11 items-center justify-center rounded-2xl transition-transform duration-200 group-hover:scale-110">
            <BookText size={21} aria-hidden="true" />
          </div>
          <span className="text-sm font-extrabold text-[var(--text)]">ورد اليوم</span>
        </button>

        <button
          type="button"
          onClick={() => navigate('prayer')}
          className="group flex min-h-20 flex-col items-center justify-center rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-3 text-center shadow-sm transition-all duration-200 hover:-translate-y-0.5 hover:shadow-md active:scale-95 md:p-5"
        >
          <div className="app-icon-soft mb-1.5 flex h-11 w-11 items-center justify-center rounded-2xl transition-transform duration-200 group-hover:scale-110">
            <Compass size={21} aria-hidden="true" />
          </div>
          <span className="text-sm font-extrabold text-[var(--text)]">القبلة</span>
        </button>

        <button
          type="button"
          onClick={() => navigate('bookmarks')}
          className="group flex min-h-20 flex-col items-center justify-center rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-3 text-center shadow-sm transition-all duration-200 hover:-translate-y-0.5 hover:shadow-md active:scale-95 md:p-5"
        >
          <div className="app-icon-soft mb-1.5 flex h-11 w-11 items-center justify-center rounded-2xl transition-transform duration-200 group-hover:scale-110">
            <Bookmark size={21} aria-hidden="true" />
          </div>
          <span className="text-sm font-extrabold text-[var(--text)]">المحفوظات</span>
        </button>
      </div>

      {/* Resume reading + recent reads (utils/readingHistory) — the gap the
          surah list's own «متابعة» button could not cover: the position has to
          be visible from the first screen, before the Quran tab is opened. */}
      <Card className="card-enter app-featured-card bg-[var(--surface)] shadow-sm">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[var(--primary)]">
          <Sparkles size={18} className="shrink-0" aria-hidden="true" />
          <h2 className="min-w-0 flex-1 font-bold text-[var(--text)]">رسالة اليوم من القرآن</h2>
          {dailyQuranMessage && (
            <div className="flex shrink-0 items-center gap-2">
              <button
                type="button"
                onClick={() => void copyDailyAyah()}
                aria-label="نسخ آية اليوم"
                title="نسخ الآية ومرجعها"
                className="app-copy-action focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--primary)]"
              >
                <Copy size={16} aria-hidden="true" />
              </button>
              <button
                type="button"
                onClick={() => void shareDailyAyah()}
                disabled={isSharingAyah}
                aria-label="مشاركة آية اليوم"
                aria-busy={isSharingAyah}
                title={isSharingAyah ? 'جارٍ تجهيز بطاقة الآية للمشاركة' : 'مشاركة آية اليوم كبطاقة'}
                className="app-share-action shadow-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--primary)] focus-visible:ring-offset-2"
              >
                {isSharingAyah ? (
                  <LoaderCircle size={15} className="animate-spin motion-reduce:animate-none" aria-hidden="true" />
                ) : (
                  <Share2 size={15} aria-hidden="true" />
                )}
              </button>
            </div>
          )}

        </div>
        {dailyQuranMessage ? (
          <>
            <p className="mt-3 text-lg leading-[2] text-[var(--text)] quran-text">
              ﴿{dailyQuranMessage.text}{' '}
              <span className="whitespace-nowrap text-[0.8em] text-[var(--gold-text)]">
                ۝{toArabicNumber(dailyQuranMessage.ayahNumber)}
              </span>
              ﴾
            </p>
            <p className="mt-2 text-[13px] text-[var(--text-secondary)]">
              سورة {dailyQuranMessage.surahName}
            </p>
            {shareNotice ? (
              <p role="status" className="mt-1 text-sm text-[var(--success)]">
                {shareNotice}
              </p>
            ) : (
              <p className="mt-1 text-sm text-[var(--text-secondary)]">
                آية للتدبر من نص المصحف؛ لا تُعرض كتفسير للآية.
              </p>
            )}
          </>
        ) : (
          <p role="status" className="mt-3 text-sm text-error-700 dark:text-error-300">
            {dailyQuranMessageError || 'جارٍ تحميل رسالة اليوم...'}
          </p>
        )}
      </Card>

      {/* Hadith of the day */}
      <div>
        <SectionHeader
          title="حديث اليوم"
          icon={<BookText size={20} />}
          action={
            <div className="flex items-center gap-2">
              {hadith && (
                <>
                  <button
                    type="button"
                    onClick={() => void copyDailyHadith()}
                    aria-label="نسخ حديث اليوم"
                    title="نسخ الحديث ومرجعه"
                    className="app-copy-action focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--primary)]"
                  >
                    <Copy size={16} aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    onClick={() => void shareDailyHadith()}
                    disabled={isSharingHadith}
                    aria-label="مشاركة حديث اليوم كصورة"
                    aria-busy={isSharingHadith}
                    title="مشاركة صورة حديث اليوم"
                    className="app-share-action shadow-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--primary)] focus-visible:ring-offset-2"
                  >
                    {isSharingHadith ? (
                      <LoaderCircle size={15} className="animate-spin motion-reduce:animate-none" aria-hidden="true" />
                    ) : (
                      <Share2 size={18} aria-hidden="true" />
                    )}
                  </button>
                </>
              )}
              <button onClick={() => navigate('hadith')} className="text-sm text-[var(--primary)] flex items-center gap-0.5">
                <span>المكتبة</span>
                <ChevronLeft size={16} />
              </button>
            </div>
          }
        />
        {hadith ? (
          <>
            <Card
              onClick={() => navigate('hadith', { hadithId: hadith.id })}
              className="card-enter app-featured-card bg-[var(--surface)]"
            >
              <div className="flex items-start gap-3">
                <Sparkles size={20} className="text-[var(--primary)] shrink-0 mt-1" aria-hidden="true" />
                <div className="flex-1">
                  <p className="text-lg leading-[2] text-[var(--text)] quran-text whitespace-pre-line">
                    {hadith.text}
                  </p>
                  <span className="mt-2 inline-flex text-sm font-bold text-[var(--primary)]">
                    قراءة المزيد ←
                  </span>
                  <p className="mt-1 text-[13px] text-[var(--text-secondary)]">
                    {hadith.collectionTitle} — رقم {toArabicNumber(hadith.number)}
                  </p>
                </div>
              </div>
            </Card>
            {hadithShareNotice && (
              <p role="status" className="mt-1 text-xs text-success-700 dark:text-success-300">
                {hadithShareNotice}
              </p>
            )}
          </>
        ) : (
          <Card
            onClick={() => navigate('hadith')}
            className="card-enter app-featured-card bg-[var(--surface)]"
          >
            <div className="flex items-start gap-3">
              <Sparkles size={20} className="text-[var(--primary)] shrink-0 mt-1" aria-hidden="true" />
              <div className="flex-1">
                <p className="text-lg leading-[2] text-[var(--text)]">
                  {seedingHadith
                    ? 'جارٍ تحميل صحيح مسلم — قد يطول قليلاً على شبكة بطيئة.'
                    : 'حمّل كتاب حديث لتظهر هنا أحاديث اليوم من فضلك.'}
                </p>
                <p className="mt-2 text-sm text-[var(--text-secondary)]">
                  {seedingHadith
                    ? '٧٣٦٠ حديثاً · ٨.٣ ميجابايت · يُحفظ على جهازك مرة واحدة'
                    : 'يبدأ بصحيح مسلم — أساس المكتبة، ٨.٣ ميجابايت مرة واحدة'}
                </p>
              </div>
            </div>
          </Card>
        )}
      </div>      {khatmahPlan && (() => {
        const status = describeKhatmah(khatmahPlan, todayKey());
        const startPage = Math.min(TOTAL_QURAN_PAGES, khatmahPlan.currentPage + 1);
        const endPage = Math.min(TOTAL_QURAN_PAGES, startPage + (status.pagesPerDay ?? 1) - 1);
        if (status.finished) return null;
        return (
          <section className="rounded-3xl border border-[var(--border)] bg-[var(--surface)] p-4 shadow-sm md:p-5">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0 flex-1">
                <p className="text-sm font-bold text-[var(--text-secondary)]">ورد اليوم من الختمة</p>
                <h2 className="mt-1 text-lg font-extrabold text-[var(--text)]">
                  صفحات {toArabicNumber(startPage)}–{toArabicNumber(endPage)}
                </h2>
                <p className="mt-1 text-sm text-[var(--text-secondary)]">
                  {status.pagesPerDay ? `${toArabicNumber(status.pagesPerDay)} صفحات/يوم` : 'تابع قراءتك'} · {toArabicNumber(status.percent)}٪ من الختمة
                </p>
              </div>
              <button
                type="button"
                onClick={() => navigate('quran', { openPage: startPage })}
                className="shrink-0 rounded-xl bg-[var(--primary)] px-3 py-2 text-sm font-bold text-[var(--text-on-primary)]"
              >
                فتح
              </button>
            </div>
          </section>
        );
      })()}

      {streak === 0 && doneTasks.length === 0 && pendingTasks.length === 0 ? (
        <Card data-streak className="border-[var(--border)] bg-[var(--surface)] shadow-sm">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <div className="app-icon-gold flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl">
                <Flame size={22} aria-hidden="true" />
              </div>
              <div>
                <p className="text-sm font-extrabold text-[var(--text)]">ابدأ سلسلتك اليوم</p>
                <p className="text-sm leading-[1.9] text-[var(--text-secondary)]">أول مهمة تُنهيها تفتح لك سلسلة متتالية.</p>
              </div>
            </div>
            <Button onClick={() => navigate('planner')} variant="primary" size="sm">ابدأ الآن</Button>
          </div>
        </Card>
      ) : (
      <div className="grid grid-cols-3 gap-3 md:gap-4">
        <Card data-streak className="flex flex-col items-center text-center p-3 md:p-4! group transition-all duration-300 hover:shadow-md hover:-translate-y-0.5">
          <div className="app-icon-gold flex h-11 w-11 items-center justify-center rounded-2xl transition-transform duration-200 group-hover:scale-110">
            <Flame size={22} className={streak > 0 ? 'animate-flame' : 'opacity-70'} aria-hidden="true" />
          </div>
          <p className="mt-2 text-2xl font-extrabold text-[var(--text)]">{streak}</p>
          <p className="text-sm font-medium text-[var(--text-secondary)]">أيام متتالية</p>
        </Card>
        <Card className="flex flex-col items-center text-center p-3 md:p-4! group transition-all duration-300 hover:shadow-md hover:-translate-y-0.5">
          <div className="app-icon-soft flex h-11 w-11 items-center justify-center rounded-2xl transition-transform duration-200 group-hover:scale-110">
            <Check size={22} aria-hidden="true" />
          </div>
          <p className="mt-2 text-2xl font-extrabold text-[var(--text)]">{doneTasks.length}</p>
          <p className="text-sm font-medium text-[var(--text-secondary)]">مهام مكتملة</p>
        </Card>
        <Card className="flex flex-col items-center text-center p-3 md:p-4! group transition-all duration-300 hover:shadow-md hover:-translate-y-0.5">
          <div className="app-icon-soft flex h-11 w-11 items-center justify-center rounded-2xl transition-transform duration-200 group-hover:scale-110">
            <Clock size={22} aria-hidden="true" />
          </div>
          <p className="mt-2 text-2xl font-extrabold text-[var(--text)]">{pendingTasks.length}</p>
          <p className="text-sm font-medium text-[var(--text-secondary)]">مهام معلقة</p>
        </Card>
      </div>

      )}

      {/* Today's tasks */}
      <div>
        <SectionHeader
          title="مهام اليوم"
          icon={<BookOpen size={20} />}
          action={
            <button onClick={() => navigate('planner')} className="text-sm text-[var(--primary)] flex items-center gap-0.5">
              <span>الخطة</span>
              <ChevronLeft size={16} />
            </button>
          }
        />
        {tasks.length === 0 ? (
          <div className="[&>div]:py-8">
            <EmptyState
              icon={<Calendar size={40} />}
              title="لا توجد مهام اليوم"
              description="أنشئ خطة حفظ ومراجعة لترى مهامك اليومية هنا"
              action={
                <div className="flex w-full flex-col items-center gap-3">
                  <div className="flex flex-wrap justify-center gap-2">
                    <Button variant="secondary" size="sm" onClick={() => void startMonthKhatmah()}>
                      ختمة في شهر
                    </Button>
                    <Button variant="secondary" size="sm" onClick={() => navigate('planner', { templateId: 'daily-page' })}>
                      صفحة يومياً
                    </Button>
                    <Button variant="secondary" size="sm" onClick={() => navigate('planner', { templateId: 'short-hifz' })}>
                      ورد بسيط
                    </Button>
                  </div>
                  <Button onClick={() => navigate('planner')} variant="primary" size="sm">إنشاء خطة</Button>
                </div>
              }
            />
          </div>
        ) : (
          <div className="space-y-3 md:space-y-0 md:grid md:grid-cols-2 md:gap-3">
            {tasks.map((task) => (
              <TaskCard
                key={task.id}
                task={task}
                navigate={navigate}
                snoozeMinutes={settings.snoozeMinutes}
                onConfirm={handleConfirm}
                onSnooze={handleSnooze}
                onUnsnooze={handleUnsnooze}
              />
            ))}
          </div>
        )}
      </div>

      {/* Prayer times today */}
      {prayerResult && (
        <div>
          <SectionHeader
            title="مواقيت الصلاة"
            icon={<Moon size={20} />}
            action={
              <button onClick={() => navigate('prayer')} className="text-sm text-[var(--primary)] flex items-center gap-0.5">
                <span>تفاصيل</span>
                <ChevronLeft size={16} />
              </button>
            }
          />
          <Card noPadding>
            <div className="grid grid-cols-3 gap-1.5 p-2 md:grid-cols-6 md:gap-2.5 md:p-3">
              {prayerResult.prayers.map((prayer) => {
                const isSunrise = prayer.name === 'sunrise';
                const isNext = nextPrayer?.name === prayer.name;
                const record = prayerRecords[prayer.name] ?? null;
                const answerable = !isSunrise && prayer.passed;

                const body = (
                  <>
                    <p className={`text-xs font-semibold ${isSunrise ? 'text-accent-600 dark:text-accent-400' : isNext ? 'text-primary-800 dark:text-primary-200 font-bold' : 'text-primary-700 dark:text-primary-300'}`}>
                      {prayer.arabicName}
                    </p>
                    <p className="text-sm font-bold text-primary-900 dark:text-primary-100 mt-0.5">
                      {formatTime12h(prayer.time, prayerTimeZone)}
                    </p>
                    <div className="mt-1.5 min-h-[1.25rem] flex items-center justify-center">
                      {isSunrise ? (
                        <Badge variant="gold">شروق</Badge>
                      ) : isNext ? (
                        <span className="inline-flex items-center gap-1 rounded-full bg-[var(--primary)] px-2 py-0.5 text-sm font-bold text-[var(--text-on-primary)] shadow-xs">
                          <span className="h-1.5 w-1.5 rounded-full bg-white dark:bg-primary-950 animate-ping-soft" />
                          القادمة
                        </span>
                      ) : !prayer.passed ? null : record === 'ontime' ? (
                        <Badge variant="success"><Check size={10} style={{ color: 'var(--success)' }} aria-hidden="true" /> تمت</Badge>
                      ) : record === 'late' ? (
                        <Badge variant="warning"><Clock size={10} /> قضاء</Badge>
                      ) : record === 'missed' ? (
                        <Badge variant="error"><X size={10} /> لم صلَّ</Badge>
                      ) : inPrayerWindow(prayer.name) ? (
                        <Badge variant="neutral">سجّلها</Badge>
                      ) : (
                        <span
                          className="text-lg leading-none text-[var(--text-secondary)]"
                          aria-hidden="true"
                        >
                          ○
                        </span>
                      )}
                    </div>
                  </>
                );

                // The whole tile is the target.
                if (!answerable) {
                  return (
                    <div
                      key={prayer.name}
                      className={`rounded-xl p-2.5 text-center transition-all ${
                        isNext
                          ? 'border-2 border-primary-500/80 dark:border-primary-400/70 bg-primary-100 dark:bg-primary-900/40 shadow-sm scale-[1.02]'
                          : prayer.passed
                          ? 'bg-primary-50/60 dark:bg-gray-800/30'
                          : 'bg-primary-50/60 dark:bg-gray-800/30'
                      }`}
                    >
                      {body}
                    </div>
                  );
                }

                const key = prayer.name as PrayerKey;
                return (
                  <button
                    key={prayer.name}
                    onClick={() => setSheetPrayer(key)}
                    aria-label={`صلاة ${prayer.arabicName} — ${
                      record
                        ? 'مسجّلة، اضغط للعرض'
                        : inPrayerWindow(prayer.name)
                          ? 'سجّلها، اضغط للتأكيد'
                          : 'فات وقتها، اضغط للتسجيل قضاءً'
                    }`}
                    className={`rounded-xl p-2.5 text-center transition-all active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-500 dark:focus-visible:ring-primary-400 ${
                      isNext
                        ? 'border-2 border-primary-500/80 dark:border-primary-400/70 bg-primary-100 dark:bg-primary-900/50 shadow-sm ring-2 ring-primary-400/20 scale-[1.02]'
                        : record
                        ? 'bg-primary-50 dark:bg-primary-800/30'
                        : 'bg-primary-50/60 dark:bg-gray-800/30 hover:bg-primary-100 dark:hover:bg-primary-800/50'
                    }`}
                  >
                    {body}
                  </button>
                );
              })}
            </div>
          </Card>
        </div>
      )}

      {/* Prayer confirmation */}
      {sheetPrayer && prayerResult && (
        <PrayerStatusSheet
          prayer={sheetPrayer}
          timeLabel={formatTime12h(
            prayerResult.prayers.find((p) => p.name === sheetPrayer)!.time,
            prayerTimeZone,
          )}
          status={prayerRecords[sheetPrayer] ?? null}
          qada={!prayerRecords[sheetPrayer] && !inPrayerWindow(sheetPrayer)}
          sunnahs={RAWATIB_BY_PRAYER[sheetPrayer].map((slot) => ({
            ...slot,
            done: !!sunnahRecords[slot.type],
          }))}
          onToggleSunnah={(type) => void handleSunnahToggle(type)}
          onPick={handlePrayerPick}
          onClose={() => setSheetPrayer(null)}
        />
      )}


    </div>
  );
}

/**
 * How the portion went, as the memoriser said when confirming it.
 *
 * The rating has been recorded since the first build and never once shown
 * back — the question was asked, and the answer filed away. Beside «تم» it
 * becomes what it was always for: yesterday's card saying which portions to
 * lean on again, and which to expect a weak answer from.
 *
 * The colours are a traffic light on purpose: green held, amber is holding,
 * red slipped.
 */
const STRENGTH_LABELS_AR: Record<StrengthRating, string> = {
  weak: 'ضعيف',
  medium: 'متوسط',
  strong: 'قوي',
};

const STRENGTH_VARIANTS: Record<StrengthRating, BadgeProps['variant']> = {
  weak: 'error',
  medium: 'warning',
  strong: 'success',
};

// Task card component with confirmation buttons
function TaskCard({
  task,
  snoozeMinutes,
  navigate,
  onConfirm,
  onSnooze,
  onUnsnooze,
}: {
  task: DailyTask;
  snoozeMinutes: number;
  navigate: (screen: ScreenName, params?: NavParams) => void;
  onConfirm: (id: number, status: 'done' | 'missed', strength?: 'weak' | 'medium' | 'strong') => void;
  onSnooze: (id: number, minutes: number) => void;
  onUnsnooze: (id: number) => void;
}) {
  const [showStrength, setShowStrength] = useState(false);
  const [showSnooze, setShowSnooze] = useState(false);

  const typeLabel = task.type === 'hifz' ? 'حفظ' : 'مراجعة';
  const typeColor: BadgeProps['variant'] = task.type === 'hifz' ? 'gold' : 'primary';
  const portionDesc = describePortion(task.portion);

  const statusBg: Record<TaskStatus, string> = {
    done: 'border-r-success-500 bg-success-50/50 dark:bg-success-900/20',
    missed: 'border-r-error-500 bg-error-50/50 dark:bg-error-900/20',
    pending: 'border-r-primary-500',
    snoozed: 'border-r-warning-500 bg-warning-50/50 dark:bg-warning-900/20',
  };

  return (
    <Card className={`border-r-4 ${statusBg[task.status]} animate-slide-up`}>
      <div className="flex items-start justify-between gap-3">
        <div className="flex-1">
          <div className="flex items-center gap-2 mb-1">
            <Badge variant={typeColor}>{typeLabel}</Badge>
            <span className="text-xs text-gray-500 dark:text-gray-400">
              {task.status === 'snoozed' && task.snoozedUntil
                ? new Date(task.snoozedUntil).toLocaleTimeString('ar-EG', { hour: '2-digit', minute: '2-digit' })
                : task.scheduledTime}
            </span>
            {task.status === 'done' && <Badge variant="success"><Check size={10} /> تم</Badge>}
            {/* The answer to «كيف كان حفظك؟», finally shown back. */}
            {task.status === 'done' && task.strength && (
              <Badge variant={STRENGTH_VARIANTS[task.strength]}>
                {STRENGTH_LABELS_AR[task.strength]}
              </Badge>
            )}
            {task.status === 'missed' && <Badge variant="error"><X size={10} /> فات</Badge>}
            {task.status === 'snoozed' && <Badge variant="warning"><Clock size={10} /> مؤجل</Badge>}
          </div>
          <p className="font-semibold text-primary-800 dark:text-primary-100">{portionDesc}</p>
          {taskTargetLabel(task) && (
            <p className="mt-0.5 text-[11px] text-gray-500 dark:text-gray-400">
              سيتم الحفظ من {taskTargetLabel(task)} — حسب آخر مكان
            </p>
          )}
        </div>
        {taskNavigationParams(task) && (
          <button
            type="button"
            onClick={() => {
              const params = taskNavigationParams(task);
              if (params) navigate('quran', params);
            }}
            className="shrink-0 rounded-xl bg-primary-50 px-2.5 py-1 text-[11px] font-bold text-primary-700 transition hover:bg-primary-100 dark:bg-primary-900/40 dark:text-primary-200"
            aria-label="فتح موضع الحفظ"
          >
            فتح
          </button>
        )}

      </div>

      {task.status === 'pending' && !showStrength && !showSnooze && (
        <div className="flex gap-2 mt-3">
          <Button size="sm" variant="success" onClick={() => setShowStrength(true)} className="flex-1">
            <Check size={16} /> تم
          </Button>
          <Button size="sm" variant="error" onClick={() => onConfirm(task.id!, 'missed')} className="flex-1">
            <X size={16} /> لم أتمكن
          </Button>
          <Button size="sm" variant="secondary" onClick={() => setShowSnooze(true)}>
            <Clock size={16} /> أجّل
          </Button>
        </div>
      )}

      {task.status === 'snoozed' && !showStrength && (
        <div className="flex gap-2 mt-3">
          <Button size="sm" variant="success" onClick={() => setShowStrength(true)} className="flex-1">
            <Check size={16} /> تم
          </Button>
          <Button size="sm" variant="error" onClick={() => onConfirm(task.id!, 'missed')} className="flex-1">
            <X size={16} /> لم أتمكن
          </Button>
          <Button size="sm" variant="secondary" onClick={() => onUnsnooze(task.id!)} className="flex-1">
            إلغاء التأجيل
          </Button>
        </div>
      )}

      {showStrength && (
        <div className="mt-3 animate-slide-down">
          <p className="text-xs text-gray-600 dark:text-gray-300 mb-2">كيف كان حفظك؟</p>
          <div className="flex gap-2">
            <Button size="sm" variant="success" onClick={() => { onConfirm(task.id!, 'done', 'strong'); setShowStrength(false); }} className="flex-1">
              قوي
            </Button>
            <Button size="sm" variant="warning" onClick={() => { onConfirm(task.id!, 'done', 'medium'); setShowStrength(false); }} className="flex-1">
              متوسط
            </Button>
            <Button size="sm" variant="error" onClick={() => { onConfirm(task.id!, 'done', 'weak'); setShowStrength(false); }} className="flex-1">
              ضعيف
            </Button>
          </div>
        </div>
      )}

      {showSnooze && (
        <div className="mt-3 animate-slide-down">
          <div className="flex gap-2">
            <Button
              size="sm"
              variant="secondary"
              onClick={() => { onSnooze(task.id!, snoozeMinutes); setShowSnooze(false); }}
              className="flex-1"
            >
              {snoozeMinutes} دقيقة
            </Button>
            <Button
              size="sm"
              variant="secondary"
              onClick={() => { onSnooze(task.id!, snoozeMinutes * 2); setShowSnooze(false); }}
              className="flex-1"
            >
              {snoozeMinutes * 2} دقيقة
            </Button>
            <Button size="sm" variant="ghost" onClick={() => setShowSnooze(false)}>
              إلغاء
            </Button>
          </div>
        </div>
      )}
    </Card>
  );
}
