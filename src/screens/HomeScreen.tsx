import { useState, useEffect, useCallback, useRef } from 'react';
import { Check, X, Clock, Flame, BookOpen, ChevronLeft, Calendar } from 'lucide-react';
import { Card, Button, Badge, SectionHeader, EmptyState, type BadgeProps } from '@/components/ui';
import { DeviceProtectionBanner } from '@/components/DeviceProtectionBanner';
import { SmartDayCard } from '@/components/home/SmartDayCard';
import { HomeHero } from '@/components/home/HomeHero';
import { HomeQuickShortcuts } from '@/components/home/HomeQuickShortcuts';
import { HomeDailyAyahCard } from '@/components/home/HomeDailyAyahCard';
import { HomeHadithCard } from '@/components/home/HomeHadithCard';
import { HomePrayerTimes } from '@/components/home/HomePrayerTimes';
import { type DailyTask, type Settings, type StrengthRating, type TaskStatus } from '@/db/database';
import { getTodayTasks, confirmTask, snoozeTask, unsnoozeTask, describePortion, getStreakCount, taskNavigationParams, taskTargetLabel } from '@/utils/taskManager';
import { loadKhatmah, describeKhatmah, saveKhatmah, createKhatmahPlan } from '@/utils/quran/khatmah';
import { type KhatmahPlan } from '@/db/database';
// removed
import { rescheduleAllNotifications } from '@/utils/notificationScheduler';
import { isTomorrowPrayer } from '@/utils/prayer/prayerTimes';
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
import { todayKey } from '@/utils/dateUtils';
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
    }).then((blob) => {
      if (alive) setPreparedAyahCard(blob);
    });
    return () => {
      alive = false;
    };
  }, [dailyQuranMessage]);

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
    }).then((prepared) => {
      if (!cancelled) setPreparedHadithCard(prepared);
    });
    return () => { cancelled = true; };
  }, [hadith]);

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
      <HomeHero
        today={today}
        now={now}
        settings={settings}
        nextPrayer={nextPrayer}
        prayerTimeZone={prayerTimeZone}
        tomorrowFajr={tomorrowFajr}
        completedPrayers={completedPrayers}
        prayerError={prayerError}
        retrySchedule={retrySchedule}
      />

      {/* A phone that can silence the adhan says so here, on the first screen — the
          fix lives in the system settings, and nobody opens those on a hint alone. */}
      <DeviceProtectionBanner />

      <SmartDayCard now={now} navigate={navigate} />

      {/* Quick shortcuts — the four places the reader actually returns to. */}
      <HomeQuickShortcuts todayWirdPage={todayWirdPage} navigate={navigate} />

      {/* Resume reading + recent reads (utils/readingHistory) — the gap the
          surah list's own «متابعة» button could not cover: the position has to
          be visible from the first screen, before the Quran tab is opened. */}
      <HomeDailyAyahCard
        message={dailyQuranMessage}
        error={dailyQuranMessageError}
        isSharing={isSharingAyah}
        shareNotice={shareNotice}
        onCopy={() => void copyDailyAyah()}
        onShare={() => void shareDailyAyah()}
      />

      {/* Hadith of the day */}
      <HomeHadithCard
        hadith={hadith}
        seeding={seedingHadith}
        isSharing={isSharingHadith}
        shareNotice={hadithShareNotice}
        navigate={navigate}
        onCopy={() => void copyDailyHadith()}
        onShare={() => void shareDailyHadith()}
      />

      {khatmahPlan && (() => {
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
      <HomePrayerTimes
        prayerResult={prayerResult}
        prayerTimeZone={prayerTimeZone}
        nextPrayerName={nextPrayer?.name ?? null}
        prayerRecords={prayerRecords}
        sunnahRecords={sunnahRecords}
        inPrayerWindow={inPrayerWindow}
        sheetPrayer={sheetPrayer}
        sunnahSlots={(prayer) => RAWATIB_BY_PRAYER[prayer]}
        navigate={navigate}
        onOpenSheet={setSheetPrayer}
        onCloseSheet={() => setSheetPrayer(null)}
        onToggleSunnah={(type) => void handleSunnahToggle(type)}
        onPick={handlePrayerPick}
      />


    </div>
  );
}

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
