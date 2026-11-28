import { useState, useCallback, useEffect, useMemo, useRef } from 'react';
import { Plus, Trash2, Sparkles, Check, X, Calendar, Clock, BookOpenCheck, Search, RotateCcw, CircleDashed, type LucideIcon } from 'lucide-react';
import { Card, Button, Badge, EmptyState } from '@/components/ui';
import { ConfirmDialog } from '@/components/ConfirmDialog';
import { useDialogBehavior } from '@/hooks/useDialogBehavior';
import { db, type DailyTask, type HifzPlan, type HifzProgress, type HifzReview, type ProgressType, type TaskStatus } from '@/db/database';
import { SURAHS, JUZ_INFO, getSurah, toArabicDigits, toArabicNumber, TOTAL_QURAN_PAGES } from '@/data/surahs';
import { describePortion, getRecentTasks, markMissedTasks, suggestPlan, generateDailyTasks } from '@/utils/taskManager';
import { rescheduleAllNotifications } from '@/utils/notificationScheduler';
import { formatArabicDate, getDayNameShort } from '@/utils/dateUtils';
import { trustedNowMs } from '@/utils/clock';
import { getNotificationDestination } from '@/utils/notificationRouting';
import type { NavParams, ScreenName } from '@/hooks/useApp';

const SUGGESTION_EXAMPLES = [
  {
    category: 'حفظ السور',
    goals: [
      'حفظ سورة الملك',
      'حفظ سورة الكهف',
      'حفظ سورة يس',
      'حفظ سورة البقرة',
    ],
  },
  {
    category: 'حفظ الأجزاء',
    goals: [
      'حفظ جزء عمّ',
      'حفظ جزء تبارك',
      'حفظ الجزء الأول',
      'حفظ الجزء الثلاثين',
    ],
  },
];

interface PlanTemplate {
  id: string;
  title: string;
  description: string;
  Icon: LucideIcon;
  values: {
    name: string;
    type: 'hifz' | 'muraja';
    portionType: 'surah' | 'juz' | 'page';
    surahId: number;
    juzId: number;
    pageId: number;
    fromAyah: number;
    toAyah: number | null;
    time: string;
    days: number[];
  };
}

const PLAN_TEMPLATES: PlanTemplate[] = [
  {
    id: 'short-hifz',
    title: 'حفظ يومي قصير',
    description: 'ابدأ بسورة قصيرة، خمس دقائق كل صباح.',
    Icon: BookOpenCheck,
    values: {
      name: 'حفظ يومي قصير',
      type: 'hifz',
      portionType: 'surah',
      surahId: 67,
      juzId: 30,
      pageId: 1,
      fromAyah: 1,
      toAyah: null,
      time: '06:00',
      days: [0, 1, 2, 3, 4, 5, 6],
    },
  },
  {
    id: 'weekly-review',
    title: 'مراجعة أسبوعية',
    description: 'راجع ما حفظته في نهاية الأسبوع.',
    Icon: RotateCcw,
    values: {
      name: 'مراجعة أسبوعية',
      type: 'muraja',
      portionType: 'surah',
      surahId: 2,
      juzId: 30,
      pageId: 1,
      fromAyah: 1,
      toAyah: null,
      time: '20:00',
      days: [5, 6],
    },
  },
  {
    id: 'daily-page',
    title: 'ورد صفحة كل يوم',
    description: 'صفحة واحدة ثابتة بعد الفجر.',
    Icon: Calendar,
    values: {
      name: 'ورد صفحة كل يوم',
      type: 'hifz',
      portionType: 'page',
      surahId: 1,
      juzId: 30,
      pageId: 1,
      fromAyah: 1,
      toAyah: null,
      time: '07:00',
      days: [0, 1, 2, 3, 4, 5, 6],
    },
  },
];

type PlannerTab = 'plans' | 'surahs' | 'history';
type SurahFilter = 'all' | 'memorized' | 'partial' | 'notStarted' | 'reviewed';
type TaskHistoryFilter = 'all' | 'pending' | 'done' | 'missed';

interface SurahProgressSummary {
  memorizedAyahs: number;
  reviewedAyahs: number;
  isMemorized: boolean;
  isPartial: boolean;
  hasReview: boolean;
}

function countCoveredAyahs(records: HifzProgress[], statuses: ProgressType[], surahId: number): number {
  const ayahCount = getSurah(surahId)?.ayahCount ?? 0;
  const latestByAyah = new Map<number, HifzProgress>();
  for (const record of records) {
    if (record.surahId !== surahId) continue;
    const start = Math.max(1, record.ayahStart);
    const end = Math.min(ayahCount, record.ayahEnd);
    for (let ayah = start; ayah <= end; ayah += 1) {
      const previous = latestByAyah.get(ayah);
      if (
        !previous ||
        record.ratedAt > previous.ratedAt ||
        (record.ratedAt === previous.ratedAt && (record.id ?? 0) > (previous.id ?? 0))
      ) {
        latestByAyah.set(ayah, record);
      }
    }
  }
  return [...latestByAyah.values()].filter((record) => statuses.includes(record.status)).length;
}

const TASK_STATUS_LABELS: Record<TaskStatus, string> = {
  pending: 'قيد التنفيذ',
  snoozed: 'مؤجل',
  done: 'مكتمل',
  missed: 'فات',
};

const TASK_STATUS_VARIANTS: Record<TaskStatus, 'success' | 'warning' | 'error' | 'neutral'> = {
  pending: 'neutral',
  snoozed: 'warning',
  done: 'success',
  missed: 'error',
};

export function PlannerScreen({ navigate, params }: {
  navigate: (screen: ScreenName, params?: NavParams) => void;
  params?: NavParams;
}) {
  const [plans, setPlans] = useState<HifzPlan[]>([]);
  const [progress, setProgress] = useState<HifzProgress[]>([]);
  const [reviews, setReviews] = useState<HifzReview[]>([]);
  const [recentTasks, setRecentTasks] = useState<DailyTask[]>([]);
  const [activeTab, setActiveTab] = useState<PlannerTab>('plans');
  const [surahFilter, setSurahFilter] = useState<SurahFilter>('all');
  const [taskHistoryFilter, setTaskHistoryFilter] = useState<TaskHistoryFilter>('all');
  const [surahSearch, setSurahSearch] = useState('');
  const [showCreate, setShowCreate] = useState(false);
  const [template, setTemplate] = useState<PlanTemplate | null>(null);
  const [showSuggest, setShowSuggest] = useState(false);
  const [goalText, setGoalText] = useState('');
  /** The plan awaiting delete confirmation — a trash tap used to remove it instantly. */
  const [planPendingDelete, setPlanPendingDelete] = useState<HifzPlan | null>(null);
  const goalSuggestion = useMemo(
    () => (goalText.trim() ? suggestPlan(goalText) : null),
    [goalText],
  );
  const suggestRef = useRef<HTMLDivElement | null>(null);
  // Escape, the backdrop and the Android back button all dismiss the suggestion
  // sheet; Tab stays inside it. Back used to fall through to screen navigation
  // and unmount the planner from behind the dialog.
  useDialogBehavior(showSuggest, () => setShowSuggest(false), suggestRef);

  const load = useCallback(async () => {
    await markMissedTasks();
    const [storedPlans, storedProgress, storedReviews, storedTasks] = await Promise.all([
      db.plans.toArray(),
      db.hifzProgress.toArray(),
      db.hifzReviews.toArray(),
      getRecentTasks(30),
    ]);
    setPlans(storedPlans.filter((plan) => !plan.syncPlaceholder).sort((a, b) => b.createdAt - a.createdAt));
    setProgress(storedProgress);
    setReviews(storedReviews);
    setRecentTasks(storedTasks);
  }, []);

  useEffect(() => { load(); }, [load]);

  // A quick template chosen on Home opens the very same CreatePlanModal, prefilled.
  // Saving still goes through the existing onSave handler below — no second path.
  const requestedTemplateId = typeof params?.templateId === 'string' ? params.templateId : null;
  useEffect(() => {
    if (!requestedTemplateId) return;
    const match = PLAN_TEMPLATES.find((item) => item.id === requestedTemplateId);
    if (!match) return;
    setTemplate(match);
    setShowCreate(true);
  }, [requestedTemplateId]);

  // Regenerating today's tasks and rebuilding the notification queue are both
  // slow, and neither one changes what is already on screen. Kick them off and
  // refresh the visible lists immediately so a toggle or a delete feels instant.
  const refreshTodayTasks = () => {
    void (async () => {
      try {
        await generateDailyTasks();
        await rescheduleAllNotifications();
      } catch (error) {
        console.error('Refreshing tasks failed:', error);
      }
    })();
  };

  const deletePlan = async (id: number) => {
    setPlans((prev) => prev.filter((plan) => plan.id !== id));
    try {
      await db.plans.delete(id);
    } catch (error) {
      console.error('Deleting plan failed:', error);
    }
    refreshTodayTasks();
    void load();
  };

  const toggleActive = async (plan: HifzPlan) => {
    const next = !plan.active;
    setPlans((prev) => prev.map((p) => (p.id === plan.id ? { ...p, active: next } : p)));
    try {
      await db.plans.update(plan.id!, { active: next });
    } catch (error) {
      console.error('Toggling plan failed:', error);
    }
    refreshTodayTasks();
    void load();
  };

  const handleSuggest = async () => {
    const suggestion = suggestPlan(goalText);
    const progressionId = `${Date.now()}-${Math.random().toString(36).slice(2)}`;
    try {
      await Promise.all(suggestion.plans.map((plan) =>
        db.plans.add({ ...plan, progressionId, createdAt: Date.now() }),
      ));
    } catch (error) {
      console.error('Adding suggested plans failed:', error);
    }
    refreshTodayTasks();
    setGoalText('');
    setShowSuggest(false);
    void load();
  };

  const surahSummaries = useMemo(() => SURAHS.map((surah) => {
    const memorizedAyahs = countCoveredAyahs(progress, ['memorized', 'strong', 'weak'], surah.id);
    const reviewedAyahs = countCoveredAyahs(progress, ['reviewing', 'strong', 'weak'], surah.id);
    return {
      surah,
      summary: {
        memorizedAyahs,
        reviewedAyahs,
        isMemorized: memorizedAyahs >= surah.ayahCount,
        isPartial: memorizedAyahs > 0 && memorizedAyahs < surah.ayahCount,
        hasReview: reviewedAyahs > 0,
      },
    };
  }), [progress]);
  const memorizedSurahs = surahSummaries.filter(({ summary }) => summary.isMemorized).length;
  const partiallyMemorizedSurahs = surahSummaries.filter(({ summary }) => summary.isPartial).length;
  const reviewedSurahs = surahSummaries.filter(({ summary }) => summary.hasReview).length;
  const now = trustedNowMs();
  const dueReviews = reviews
    .filter((review) => review.dueAt <= now)
    .sort((a, b) => a.dueAt - b.dueAt);
  const upcomingReviews = reviews
    .filter((review) => review.dueAt > now && review.dueAt <= now + 7 * 24 * 60 * 60 * 1000)
    .sort((a, b) => a.dueAt - b.dueAt);
  const taskHistoryCounts = {
    all: recentTasks.length,
    pending: recentTasks.filter((task) => task.status === 'pending' || task.status === 'snoozed').length,
    done: recentTasks.filter((task) => task.status === 'done').length,
    missed: recentTasks.filter((task) => task.status === 'missed').length,
  };
  const visibleTasks = recentTasks.filter((task) =>
    taskHistoryFilter === 'all' ||
    (taskHistoryFilter === 'pending' && (task.status === 'pending' || task.status === 'snoozed')) ||
    task.status === taskHistoryFilter,
  );
  const visibleSurahs = surahSummaries.filter(({ surah, summary }) => {
    const query = surahSearch.trim().replace(/[٠-٩]/g, (digit) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(digit))).toLowerCase();
    const matchesSearch = !query || surah.name.toLowerCase().includes(query) ||
      surah.nameLatin.toLowerCase().includes(query) || String(surah.id) === query;
    const matchesFilter = surahFilter === 'all' ||
      (surahFilter === 'memorized' && summary.isMemorized) ||
      (surahFilter === 'partial' && summary.isPartial) ||
      (surahFilter === 'notStarted' && summary.memorizedAyahs === 0) ||
      (surahFilter === 'reviewed' && summary.hasReview);
    return matchesSearch && matchesFilter;
  });

  const markSurahProgress = async (surahId: number, status: 'memorized' | 'reviewing') => {
    const surah = getSurah(surahId);
    if (!surah) return;
    const optimistic: HifzProgress = {
      surahId,
      ayahStart: 1,
      ayahEnd: surah.ayahCount,
      status,
      ratedAt: Date.now(),
    };
    setProgress((prev) => [...prev, optimistic]);
    try {
      await db.hifzProgress.add({
        surahId,
        ayahStart: 1,
        ayahEnd: surah.ayahCount,
        status,
        ratedAt: Date.now(),
      });
    } catch (error) {
      console.error('Recording surah progress failed:', error);
    }
    void load();
  };

  return (
    <div className="space-y-4 pb-4">
      <section className="relative overflow-hidden rounded-3xl bg-linear-to-bl from-primary-700 via-primary-800 to-primary-950 p-5 md:p-7 text-white shadow-lg">
        <div className="pointer-events-none absolute -left-8 -top-10 h-40 w-40 rounded-full border border-white/10" />
        <div className="relative flex items-start justify-between gap-3">
          <div>
            <p className="text-xs font-semibold tracking-wide text-white/70">رحلتك مع كتاب الله</p>
            <h1 className="mt-1 text-2xl md:text-3xl font-bold">الحفظ والمراجعة</h1>
            <p className="mt-2 text-sm leading-6 text-white/75">خطط يومية وسجل واضح لما حفظته وما يحتاج إلى مراجعة</p>
          </div>
          <BookOpenCheck size={30} className="mt-1 shrink-0 text-gold-300" />
        </div>
        <div className="relative mt-5 grid grid-cols-3 gap-2 md:gap-3">
          <ProgressStat value={memorizedSurahs} label="سورة محفوظة" />
          <ProgressStat value={partiallyMemorizedSurahs} label="قيد الحفظ" />
          <ProgressStat value={reviewedSurahs} label="تمت مراجعتها" />
        </div>
      </section>

      <div className="flex gap-1.5 rounded-2xl border border-primary-100/80 bg-white/75 p-1.5 shadow-xs dark:border-primary-800/60 dark:bg-primary-950/45">
        {([
          { tab: 'plans' as const, label: 'خططي', icon: Calendar },
          { tab: 'surahs' as const, label: 'سجل السور', icon: BookOpenCheck },
          { tab: 'history' as const, label: 'متابعة الورد', icon: Clock },
        ]).map(({ tab, label, icon: Icon }) => (
          <button
            key={tab}
            type="button"
            onClick={() => setActiveTab(tab)}
            aria-pressed={activeTab === tab}
            className={`flex min-h-11 flex-1 items-center justify-center gap-2 rounded-xl px-2 text-sm font-semibold transition-all ${
              activeTab === tab
                ? 'bg-primary-700 text-white shadow-sm dark:bg-primary-600'
                : 'text-gray-500 hover:bg-primary-50 hover:text-primary-700 dark:text-gray-400 dark:hover:bg-primary-900/60 dark:hover:text-primary-100'
            }`}
          >
            <Icon size={16} />
            {label}
          </button>
        ))}
      </div>

      {activeTab === 'plans' && (
        <>
          <div className="flex flex-wrap justify-end gap-2">
            <Button size="sm" variant="gold" onClick={() => setShowSuggest(true)}>
              <Sparkles size={16} /> اقترح خطة
            </Button>
            <Button size="sm" variant="primary" onClick={() => setShowCreate(true)}>
              <Plus size={16} /> خطة جديدة
            </Button>
          </div>

          {plans.length === 0 && !showCreate && (
            <section className="rounded-3xl border border-[var(--border)] bg-[var(--surface)] p-4 shadow-sm md:p-5">
              <h2 className="text-sm font-bold text-[var(--text)]">ابدأ من قالب جاهز</h2>
              <p className="mt-1 text-[13px] leading-[1.8] text-[var(--text-secondary)]">
                قوالب فارغة تفتح نافذة الخطة مع قيم أولية؛ عدّلها قبل الحفظ.
              </p>
              <div className="mt-3 grid gap-2 sm:grid-cols-3">
                {PLAN_TEMPLATES.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => { setTemplate(item); setShowCreate(true); }}
                    className="flex min-h-20 items-start gap-2.5 rounded-2xl border border-[var(--border)] bg-[var(--surface-soft)] p-3 text-right transition-all duration-200 hover:-translate-y-0.5 hover:shadow-sm active:scale-95"
                  >
                    <span className="app-icon-soft flex h-9 w-9 shrink-0 items-center justify-center rounded-xl">
                      <item.Icon size={17} aria-hidden="true" />
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block text-sm font-extrabold text-[var(--text)]">{item.title}</span>
                      <span className="mt-0.5 block text-[13px] leading-[1.7] text-[var(--text-secondary)]">{item.description}</span>
                    </span>
                  </button>
                ))}
              </div>
            </section>
          )}

      {/* Plans list */}
      <div className="space-y-3">
        {plans.map((plan) => (
          <PlanCard
            key={plan.id}
            plan={plan}
            onDelete={() => setPlanPendingDelete(plan)}
            onToggle={() => toggleActive(plan)}
          />
        ))}
      </div>
        </>
      )}

      {activeTab === 'surahs' && (
        <section className="space-y-3">
          <DueReviewsCard
            dueReviews={dueReviews}
            upcomingReviews={upcomingReviews}
            onOpen={(review) => navigate('quran', {
              openSurahId: review.surahId,
              openAyah: review.fromAyah,
              openToAyah: review.toAyah,
              openHifzTest: true,
            })}
          />
          <div className="relative">
            <Search size={17} className="pointer-events-none absolute right-3.5 top-1/2 -translate-y-1/2 text-primary-500 dark:text-primary-300" />
            <input
              type="search"
              value={surahSearch}
              onChange={(event) => setSurahSearch(event.target.value)}
              aria-label="ابحث في سجل السور"
              placeholder="ابحث باسم السورة أو رقمها..."
              className="min-h-12 w-full md:max-w-xl rounded-2xl border border-primary-100 bg-white py-3 pl-4 pr-11 text-sm text-primary-800 shadow-xs outline-hidden transition focus:border-primary-400 focus:ring-4 focus:ring-primary-100/70 placeholder:text-gray-400 dark:border-primary-800 dark:bg-primary-900/40 dark:text-primary-100 dark:focus:ring-primary-900/60"
            />
          </div>
          <div className="flex gap-1 overflow-x-auto rounded-xl bg-primary-50/80 p-1 dark:bg-primary-900/35">
            {([
              { filter: 'all' as const, label: 'الكل' },
              { filter: 'memorized' as const, label: 'محفوظة' },
              { filter: 'partial' as const, label: 'قيد الحفظ' },
              { filter: 'notStarted' as const, label: 'لم تبدأ' },
              { filter: 'reviewed' as const, label: 'تمت مراجعتها' },
            ]).map(({ filter, label }) => (
              <button
                key={filter}
                type="button"
                onClick={() => setSurahFilter(filter)}
                aria-pressed={surahFilter === filter}
                className={`shrink-0 rounded-lg px-3 py-2 text-xs font-semibold transition ${
                  surahFilter === filter
                    ? 'bg-white text-primary-700 shadow-sm dark:bg-primary-800 dark:text-primary-100'
                    : 'text-gray-500 hover:text-primary-700 dark:text-gray-400 dark:hover:text-primary-100'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
          <div className="flex items-center justify-between px-1">
            <p className="text-xs text-gray-500 dark:text-gray-400">يمكنك تحديث حالة السورة من أزرارها</p>
            <p className="text-xs font-semibold text-primary-700 dark:text-primary-200">{toArabicNumber(visibleSurahs.length)} سورة</p>
          </div>
          {visibleSurahs.length ? (
            <div className="grid auto-rows-fr grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-4">
              {visibleSurahs.map(({ surah, summary }) => (
                <SurahProgressCard
                  key={surah.id}
                  surahId={surah.id}
                  name={surah.name}
                  latinName={surah.nameLatin}
                  ayahCount={surah.ayahCount}
                  summary={summary}
                  onMarkMemorized={() => markSurahProgress(surah.id, 'memorized')}
                  onMarkReviewed={() => markSurahProgress(surah.id, 'reviewing')}
                />
              ))}
            </div>
          ) : (
            <div className="rounded-2xl border border-dashed border-primary-200 bg-white/60 px-4 py-10 text-center dark:border-primary-800 dark:bg-primary-950/30">
              <Search size={24} className="mx-auto mb-2 text-gray-400" />
              <p className="text-sm font-semibold text-primary-800 dark:text-primary-100">لا توجد سور في هذا التصنيف</p>
              <p className="mt-1 text-xs text-gray-500 dark:text-gray-400">غيّر الفلتر أو ابحث باسم سورة أخرى</p>
            </div>
          )}
        </section>
      )}

      {activeTab === 'history' && (
        <TaskHistory
          tasks={visibleTasks}
          counts={taskHistoryCounts}
          filter={taskHistoryFilter}
          onFilterChange={setTaskHistoryFilter}
          onOpen={(task) => {
            const destination = getNotificationDestination({
              type: 'task',
              taskType: task.type,
              portion: task.portion,
            });
            if (destination) navigate(destination.screen, destination.params);
          }}
        />
      )}

      {/* Create plan modal */}
      {showCreate && (
        <CreatePlanModal
          initial={template}
          onClose={() => { setShowCreate(false); setTemplate(null); }}
          onSave={async (plan) => {
            await db.plans.add({ ...plan, createdAt: Date.now() });
            await refreshTodayTasks();
            setShowCreate(false);
            setTemplate(null);
            load();
          }}
        />
      )}

      {/* Plan deletion needs confirmation: it also regenerates today's tasks and
          reschedules every notification, so a stray trash tap is not cheap. */}
      <ConfirmDialog
        open={planPendingDelete !== null}
        destructive
        title="حذف الخطة؟"
        description={
          planPendingDelete
            ? `ستُحذف خطة «${planPendingDelete.name}» ومهامها غير المنجزة، وستُعاد جدولة التنبيهات. لا يمكن التراجع.`
            : undefined
        }
        confirmLabel="حذف الخطة"
        onConfirm={async () => {
          if (planPendingDelete) await deletePlan(planPendingDelete.id!);
          setPlanPendingDelete(null);
        }}
        onCancel={() => setPlanPendingDelete(null)}
      />

      {/* Suggest plan modal */}
      {showSuggest && (
        <div
          className="fixed inset-0 z-[100] flex items-center justify-center bg-black/40 p-4 md:pr-24 lg:pr-32 xl:pr-36"
          onClick={(e) => e.target === e.currentTarget && setShowSuggest(false)}
        >
          <div
            ref={suggestRef}
            role="dialog"
            aria-modal="true"
            aria-labelledby="suggest-plan-title"
            tabIndex={-1}
            className="flex max-h-full w-full max-w-xl flex-col overflow-hidden rounded-2xl border border-primary-100 bg-white shadow-xs animate-scale-in outline-none dark:border-primary-800 dark:bg-primary-900"
          >
            <div className="flex items-center justify-between p-4 border-b border-primary-100 dark:border-primary-800">
              <h2 id="suggest-plan-title" className="text-lg font-bold text-primary-800 dark:text-primary-100">اقتراح خطة</h2>
              <button onClick={() => setShowSuggest(false)} aria-label="إغلاق" className="flex h-11 w-11 items-center justify-center rounded-xl text-gray-400 transition hover:bg-gray-100 hover:text-gray-600 focus-visible:ring-2 focus-visible:ring-primary-500 dark:hover:bg-primary-800">
                <X size={20} />
              </button>
            </div>
            <div className="min-h-0 flex-1 overflow-y-auto p-4 space-y-4">
              <div className="space-y-1">
                <p className="text-sm text-gray-600 dark:text-gray-300">اختر هدفاً أو اكتب اسم السورة أو الجزء:</p>
                <p className="text-xs leading-5 text-gray-500 dark:text-gray-400">
                  التقدير يفترض نصف صفحة في جلسة الحفظ وخمس جلسات جديدة أسبوعياً. يتدرج الحفظ مقطعاً مقطعاً، وتُختار المراجعة من المقاطع التي أُنجزت. سنّ ٢١ لا يحدد سرعة واحدة؛ عدّل الوتيرة حسب وقتك وثبات التسميع.
                </p>
              </div>
              {SUGGESTION_EXAMPLES.map(({ category, goals }) => (
                <section key={category} className="space-y-2">
                  <h3 className="text-xs font-semibold text-gray-500 dark:text-gray-400">{category}</h3>
                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                    {goals.map((example) => (
                      <button
                        key={example}
                        type="button"
                        aria-pressed={goalText === example}
                        onClick={() => setGoalText(example)}
                        className={`w-full rounded-lg border px-3 py-2 text-right text-sm transition-smooth ${
                          goalText === example
                            ? 'border-primary-400 bg-primary-100 text-primary-800 dark:border-primary-500 dark:bg-primary-800 dark:text-primary-100'
                            : 'border-primary-100 bg-primary-50 text-primary-700 hover:bg-primary-100 dark:border-primary-800 dark:bg-primary-800/40 dark:text-primary-200 dark:hover:bg-primary-800'
                        }`}
                      >
                        {example}
                      </button>
                    ))}
                  </div>
                </section>
              ))}
              <textarea
                value={goalText}
                onChange={(e) => setGoalText(e.target.value)}
                placeholder="مثال: حفظ سورة الملك"
                className="min-h-20 w-full rounded-xl border border-primary-100 bg-gray-50 p-3 text-sm text-primary-800 focus:outline-hidden focus:border-primary-400 dark:border-primary-800 dark:bg-primary-800/30 dark:text-primary-100"
              />
              {goalSuggestion && (
                <div className="bg-gold-50 dark:bg-gold-900/20 rounded-xl p-3">
                  <p className="text-sm text-gold-800 dark:text-gold-300">
                    {goalSuggestion.description}
                  </p>
                  <div className="mt-2 space-y-1">
                    {goalSuggestion.plans.map((p, i) => (
                      <div key={i} className="text-xs text-gray-600 dark:text-gray-300 flex items-center gap-2">
                        <Badge variant={p.type === 'hifz' ? 'gold' : 'primary'}>
                          {p.type === 'hifz' ? 'حفظ' : 'مراجعة'}
                        </Badge>
                        <span>
                          {p.portionSequence
                            ? p.type === 'hifz'
                              ? `${p.portionSequence.length} مقطع حفظ تدريجي`
                              : 'مراجعة المقاطع المنجزة'
                            : describePortion(p.portion)} — {p.time}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
            <div className="p-4 border-t border-primary-100 dark:border-primary-800">
              <Button fullWidth variant="gold" onClick={handleSuggest} disabled={!goalText.trim()}>
                <Sparkles size={18} /> إنشاء الخطة المقترحة
              </Button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function DueReviewsCard({
  dueReviews,
  upcomingReviews,
  onOpen,
}: {
  dueReviews: HifzReview[];
  upcomingReviews: HifzReview[];
  onOpen: (review: HifzReview) => void;
}) {
  const reviewLabel = (review: HifzReview) =>
    describePortion(`surah:${review.surahId}:${review.fromAyah}-${review.toAyah}`);

  return (
    <Card className="border-gold-200 bg-linear-to-bl from-gold-50/80 to-white dark:border-gold-800/50 dark:from-gold-900/20 dark:to-primary-900/40">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h2 className="font-bold text-primary-900 dark:text-primary-100">مراجعات الحفظ</h2>
          <p className="mt-1 text-xs leading-5 text-gray-500 dark:text-gray-400">
            مواعيد المراجعة المحسوبة من اختباراتك؛ افتح الورد وابدأ الاختبار.
          </p>
        </div>
        <Badge variant={dueReviews.length ? 'warning' : 'success'}>
          {dueReviews.length ? `${toArabicNumber(dueReviews.length)} مستحقة` : 'لا توجد مراجعات متأخرة'}
        </Badge>
      </div>
      {dueReviews.length > 0 ? (
        <div className="mt-3 space-y-2">
          {dueReviews.slice(0, 6).map((review) => (
            <div key={review.key} className="flex items-center gap-3 rounded-xl border border-gold-200/70 bg-white/80 p-3 dark:border-gold-800/40 dark:bg-primary-950/30">
              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-gold-100 text-gold-700 dark:bg-gold-900/40 dark:text-gold-300">
                <RotateCcw size={16} />
              </span>
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-semibold text-primary-800 dark:text-primary-100">{reviewLabel(review)}</p>
                <p className="text-xs text-gray-500 dark:text-gray-400">
                  {review.lapses > 0 ? `تعثر سابق: ${toArabicNumber(review.lapses)} · ` : ''}
                  استحقت {new Date(review.dueAt).toLocaleDateString('ar-EG')}
                </p>
              </div>
              <Button size="sm" variant="primary" onClick={() => onOpen(review)}>ابدأ</Button>
            </div>
          ))}
          {dueReviews.length > 6 && (
            <p className="text-center text-xs text-gray-500 dark:text-gray-400">
              وهناك {toArabicNumber(dueReviews.length - 6)} مراجعات أخرى مستحقة.
            </p>
          )}
        </div>
      ) : (
        <p className="mt-3 rounded-xl bg-success-50 px-3 py-2.5 text-sm text-success-800 dark:bg-success-900/20 dark:text-success-200">
          أحسنت، لا توجد مراجعة مستحقة الآن.
        </p>
      )}
      {upcomingReviews.length > 0 && (
        <p className="mt-3 border-t border-primary-100 pt-3 text-xs text-gray-500 dark:border-primary-800 dark:text-gray-400">
          القادم خلال ٧ أيام: {upcomingReviews.slice(0, 3).map(reviewLabel).join('، ')}
          {upcomingReviews.length > 3 ? `، و${toArabicNumber(upcomingReviews.length - 3)} أخرى` : ''}
        </p>
      )}
    </Card>
  );
}

function TaskHistory({
  tasks,
  counts,
  filter,
  onFilterChange,
  onOpen,
}: {
  tasks: DailyTask[];
  counts: Record<TaskHistoryFilter, number>;
  filter: TaskHistoryFilter;
  onFilterChange: (filter: TaskHistoryFilter) => void;
  onOpen: (task: DailyTask) => void;
}) {
  const filters: { key: TaskHistoryFilter; label: string }[] = [
    { key: 'all', label: 'الكل' },
    { key: 'pending', label: 'قيد التنفيذ' },
    { key: 'done', label: 'مكتمل' },
    { key: 'missed', label: 'فات' },
  ];

  return (
    <section className="space-y-4">
      <Card className="border-primary-100 bg-linear-to-l from-primary-50 to-white dark:border-primary-800 dark:from-primary-900/50 dark:to-primary-950/30">
        <div className="flex items-center justify-between gap-3">
          <div>
            <h2 className="font-bold text-primary-900 dark:text-primary-100">متابعة آخر ٣٠ يومًا</h2>
            <p className="mt-1 text-xs text-gray-500 dark:text-gray-400">سجل واضح للحفظ والمراجعة وما اكتمل أو فات.</p>
          </div>
          <BookOpenCheck size={24} className="shrink-0 text-primary-600 dark:text-gold-300" />
        </div>
        <div className="mt-4 grid grid-cols-3 gap-2">
          <HistoryStat label="مكتمل" value={counts.done} style="text-success-700 dark:text-success-300" />
          <HistoryStat label="قيد التنفيذ" value={counts.pending} style="text-primary-700 dark:text-primary-200" />
          <HistoryStat label="فات" value={counts.missed} style="text-error-700 dark:text-error-300" />
        </div>
      </Card>

      <div className="flex gap-1 overflow-x-auto rounded-xl bg-primary-50/80 p-1 dark:bg-primary-900/35">
        {filters.map(({ key, label }) => (
          <button
            key={key}
            type="button"
            onClick={() => onFilterChange(key)}
            aria-pressed={filter === key}
            className={`shrink-0 rounded-lg px-3 py-2 text-xs font-semibold transition ${
              filter === key
                ? 'bg-white text-primary-700 shadow-sm dark:bg-primary-800 dark:text-primary-100'
                : 'text-gray-500 hover:text-primary-700 dark:text-gray-400 dark:hover:text-primary-100'
            }`}
          >
            {label} ({toArabicNumber(counts[key])})
          </button>
        ))}
      </div>

      {tasks.length ? (
        <div className="space-y-2.5">
          {tasks.map((task) => (
            <Card key={`${task.date}-${task.id ?? task.planId}-${task.portion}`} className="p-4!">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0 flex-1">
                  <div className="mb-1.5 flex flex-wrap items-center gap-1.5">
                    <Badge variant={task.type === 'hifz' ? 'gold' : 'primary'}>
                      {task.type === 'hifz' ? 'حفظ' : 'مراجعة'}
                    </Badge>
                    <Badge variant={TASK_STATUS_VARIANTS[task.status]}>
                      {task.status === 'done' && <Check size={11} />}
                      {task.status === 'missed' && <X size={11} />}
                      {TASK_STATUS_LABELS[task.status]}
                    </Badge>
                    {task.status === 'done' && task.strength && (
                      <Badge variant={task.strength === 'strong' ? 'success' : task.strength === 'medium' ? 'warning' : 'error'}>
                        {task.strength === 'strong' ? 'قوي' : task.strength === 'medium' ? 'متوسط' : 'يحتاج تثبيت'}
                      </Badge>
                    )}
                  </div>
                  <p className="truncate text-sm font-bold text-primary-900 dark:text-primary-100">
                    {describePortion(task.portion)}
                  </p>
                  <p className="mt-1 text-xs text-gray-500 dark:text-gray-400">
                    {formatArabicDate(new Date(`${task.date}T12:00:00`))} · {toArabicDigits(task.scheduledTime)}
                  </p>
                </div>
                <Button size="sm" variant="secondary" onClick={() => onOpen(task)}>افتح الورد</Button>
              </div>
            </Card>
          ))}
        </div>
      ) : (
        <EmptyState
          icon={<Calendar size={44} />}
          title={filter === 'all' ? 'لا يوجد سجل خلال آخر ٣٠ يومًا' : 'لا توجد مهام بهذا التصنيف'}
          description="ستظهر هنا مهام خطط الحفظ والمراجعة مع حالتها وتاريخها."
        />
      )}
    </section>
  );
}

function HistoryStat({ label, value, style }: { label: string; value: number; style: string }) {
  return (
    <div className="rounded-xl bg-white/80 px-2 py-2 text-center dark:bg-primary-950/50">
      <p className={`text-lg font-bold ${style}`}>{toArabicNumber(value)}</p>
      <p className="text-[0.625rem] leading-4 text-gray-500 dark:text-gray-400">{label}</p>
    </div>
  );
}

function ProgressStat({ value, label }: { value: number; label: string }) {
  return (
    <div className="rounded-xl border border-white/10 bg-white/10 px-2 py-2.5 text-center backdrop-blur-xs">
      <p className="text-xl font-bold">{toArabicNumber(value)}</p>
      <p className="mt-0.5 text-[0.625rem] leading-4 text-white/75 sm:text-xs">{label}</p>
    </div>
  );
}

function SurahProgressCard({
  surahId,
  name,
  latinName,
  ayahCount,
  summary,
  onMarkMemorized,
  onMarkReviewed,
}: {
  surahId: number;
  name: string;
  latinName: string;
  ayahCount: number;
  summary: SurahProgressSummary;
  onMarkMemorized: () => void;
  onMarkReviewed: () => void;
}) {
  const percentage = Math.round((summary.memorizedAyahs / ayahCount) * 100);
  const status = summary.isMemorized
    ? { label: 'محفوظة', icon: BookOpenCheck, style: 'bg-success-100 text-success-700 dark:bg-success-900/30 dark:text-success-300' }
    : summary.isPartial
      ? { label: 'قيد الحفظ', icon: CircleDashed, style: 'bg-gold-100 text-gold-700 dark:bg-gold-900/30 dark:text-gold-300' }
      : { label: 'لم تبدأ', icon: CircleDashed, style: 'bg-gray-100 text-gray-600 dark:bg-gray-800 dark:text-gray-300' };
  const StatusIcon = status.icon;

  return (
    <Card className="p-3 md:p-4! lg:p-5! transition-all hover:border-primary-300 hover:shadow-md">
      <div className="flex items-start gap-3">
        <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-primary-200 bg-primary-50 text-sm font-bold text-primary-700 dark:border-primary-700 dark:bg-primary-800 dark:text-gold-300">
          {toArabicNumber(surahId)}
        </div>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <h3 className="font-bold text-primary-800 dark:text-primary-100">{name}</h3>
            <span className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[0.625rem] md:text-xs font-semibold ${status.style}`}>
              <StatusIcon size={12} />
              {status.label}
            </span>
          </div>
          <p className="mt-0.5 truncate text-xs text-gray-500 dark:text-gray-400">{latinName} · {toArabicNumber(ayahCount)} آية</p>
        </div>
      </div>

      <div className="mt-3 space-y-2">
        <div className="flex items-center justify-between text-xs">
          <span className="text-gray-500 dark:text-gray-400">الحفظ</span>
          <span className="font-semibold text-primary-700 dark:text-primary-200">
            {toArabicNumber(summary.memorizedAyahs)} / {toArabicNumber(ayahCount)} · {toArabicNumber(percentage)}٪
          </span>
        </div>
        <div
          className="h-1.5 overflow-hidden rounded-full bg-gray-100 dark:bg-primary-800"
          role="progressbar"
          aria-label={`تقدم حفظ سورة ${name}`}
          aria-valuemin={0}
          aria-valuemax={ayahCount}
          aria-valuenow={summary.memorizedAyahs}
        >
          <div className="h-full rounded-full bg-linear-to-l from-primary-500 to-gold-400 transition-all" style={{ width: `${percentage}%` }} />
        </div>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className={`inline-flex items-center gap-1 text-xs ${summary.hasReview ? 'text-primary-700 dark:text-primary-200' : 'text-gray-400 dark:text-gray-500'}`}>
            <RotateCcw size={13} />
            {summary.hasReview
              ? `تمت مراجعة ${toArabicNumber(summary.reviewedAyahs)} آية`
              : 'لم تسجل لها مراجعة'}
          </span>
          <div className="flex gap-1.5">
            {!summary.isMemorized && (
              <button
                type="button"
                onClick={onMarkMemorized}
                className="rounded-lg bg-success-50 px-2.5 py-1.5 text-[0.6875rem] md:text-xs font-semibold text-success-700 transition hover:bg-success-100 dark:bg-success-900/25 dark:text-success-300 dark:hover:bg-success-900/40"
              >
                تم الحفظ
              </button>
            )}
            <button
              type="button"
              onClick={onMarkReviewed}
              className="rounded-lg bg-primary-50 px-2.5 py-1.5 text-[0.6875rem] md:text-xs font-semibold text-primary-700 transition hover:bg-primary-100 dark:bg-primary-800/60 dark:text-primary-200 dark:hover:bg-primary-800"
            >
              تمت المراجعة
            </button>
          </div>
        </div>
      </div>
    </Card>
  );
}

function PlanCard({ plan, onDelete, onToggle }: { plan: HifzPlan; onDelete: () => void; onToggle: () => void }) {
  const typeLabel = plan.type === 'hifz' ? 'حفظ جديد' : 'مراجعة';
  return (
    <Card className={`border-r-4 ${plan.active ? 'border-r-primary-500' : 'border-r-gray-300 dark:border-r-gray-600'} animate-slide-up`}>
      <div className="flex items-start justify-between">
        <div className="flex-1">
          <div className="flex items-center gap-2 mb-1">
            <Badge variant={plan.type === 'hifz' ? 'gold' : 'primary'}>{typeLabel}</Badge>
            {plan.active ? <Badge variant="success">نشط</Badge> : <Badge variant="neutral">متوقف</Badge>}
          </div>
          <h3 className="font-bold text-primary-800 dark:text-primary-100">{plan.name}</h3>
          <p className="text-sm text-gray-500 dark:text-gray-400 mt-0.5">{describePortion(plan.portion)}</p>
          <div className="flex flex-wrap items-center gap-3 gap-y-1 mt-2 text-xs text-gray-500 dark:text-gray-400">
            <span className="flex items-center gap-1"><Clock size={12} /> {plan.time}</span>
            <span className="flex items-center gap-1">
              {plan.daysOfWeek.sort().map((d) => getDayNameShort(d)).join('، ')}
            </span>
          </div>
        </div>
        <div className="flex gap-1">
          <button
            onClick={onToggle}
            aria-label={plan.active ? 'إيقاف الخطة' : 'تفعيل الخطة'}
            aria-pressed={plan.active}
            className={`w-8 h-8 rounded-lg flex items-center justify-center transition-smooth ${
              plan.active ? 'bg-success-100 text-success-600 dark:bg-success-900/30' : 'bg-gray-100 text-gray-400 dark:bg-gray-800'
            }`}
          >
            <Check size={16} />
          </button>
          <button
            onClick={onDelete}
            aria-label={`حذف خطة ${plan.name}`}
            className="w-8 h-8 rounded-lg bg-error-100 dark:bg-error-900/30 text-error-600 dark:text-error-400 flex items-center justify-center hover:bg-error-200 transition-smooth"
          >
            <Trash2 size={16} />
          </button>
        </div>
      </div>
    </Card>
  );
}

function CreatePlanModal({
  onClose,
  onSave,
  initial,
}: {
  onClose: () => void;
  onSave: (plan: Omit<HifzPlan, 'id' | 'createdAt'>) => void;
  initial?: PlanTemplate | null;
}) {
  const panelRef = useRef<HTMLDivElement | null>(null);
  // Mounted only while open, so the dialog is unconditionally the top overlay.
  useDialogBehavior(true, onClose, panelRef);
  const [name, setName] = useState(initial?.values.name ?? '');
  const [type, setType] = useState<'hifz' | 'muraja'>(initial?.values.type ?? 'hifz');
  const [portionType, setPortionType] = useState<'surah' | 'juz' | 'page'>(initial?.values.portionType ?? 'surah');
  const [surahId, setSurahId] = useState(initial?.values.surahId ?? 1);
  const [juzId, setJuzId] = useState(initial?.values.juzId ?? 30);
  const [pageId, setPageId] = useState(initial?.values.pageId ?? TOTAL_QURAN_PAGES);
  const [fromAyah, setFromAyah] = useState(initial?.values.fromAyah ?? 1);
  const [toAyah, setToAyah] = useState<number | null>(initial?.values.toAyah ?? null);
  const [time, setTime] = useState(initial?.values.time ?? '06:00');
  const [days, setDays] = useState<number[]>(initial?.values.days ?? [0, 1, 2, 3, 4, 5, 6]);

  const toggleDay = (day: number) => {
    setDays((prev) => prev.includes(day) ? prev.filter((d) => d !== day) : [...prev, day]);
  };

  const getPortionString = () => {
    if (portionType === 'surah') {
      const surah = getSurah(surahId);
      const range = fromAyah > 1 || (toAyah && toAyah < (surah?.ayahCount || 0))
        ? `${fromAyah}-${toAyah ?? surah?.ayahCount}`
        : '';
      return `surah:${surahId}${range ? ':' + range : ''}`;
    }
    if (portionType === 'juz') return `juz:${juzId}`;
    return `page:${pageId}`;
  };

  const handleSave = () => {
    if (!name.trim()) return;
    onSave({
      name: name.trim(),
      type,
      portion: getPortionString(),
      daysOfWeek: days,
      time,
      active: true,
    });
  };

  return (
    <div
      className="fixed inset-0 z-[60] flex items-center justify-center bg-black/50 p-3 sm:p-4 md:pr-24 lg:pr-32 xl:pr-36"
      onClick={(e) => e.target === e.currentTarget && onClose()}
    >
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="create-plan-title"
        tabIndex={-1}
        className="flex max-h-[calc(100dvh-1.5rem)] w-full max-w-lg md:max-w-2xl flex-col overflow-hidden rounded-2xl border border-primary-100 bg-white shadow-xl animate-scale-in outline-none dark:border-primary-800 dark:bg-primary-900 sm:max-h-[calc(100dvh-2rem)]"
      >
        <div className="flex shrink-0 items-center justify-between border-b border-primary-100 bg-white p-4 dark:border-primary-800 dark:bg-primary-900">
          <h2 id="create-plan-title" className="text-lg font-bold text-primary-800 dark:text-primary-100">خطة جديدة</h2>
          <button onClick={onClose} aria-label="إغلاق" className="flex h-11 w-11 items-center justify-center rounded-xl text-gray-400 transition hover:bg-gray-100 hover:text-gray-600 dark:hover:bg-primary-800">
            <X size={20} />
          </button>
        </div>
        <div className="min-h-0 flex-1 space-y-4 overflow-y-auto p-4">
        {/* Name */}
        <div>
          <label htmlFor="plan-name" className="text-sm font-medium text-primary-700 dark:text-primary-200 mb-1 block">اسم الخطة</label>
          <input
            id="plan-name"
            type="text"
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="مثال: حفظ جزء عمّ"
            className="w-full bg-gray-50 dark:bg-primary-800/30 border border-primary-100 dark:border-primary-800 rounded-xl py-2.5 px-3 text-sm text-primary-800 dark:text-primary-100 focus:outline-hidden focus:border-primary-400"
          />
        </div>

        {/* Type */}
        <div>
          <label className="text-sm font-medium text-primary-700 dark:text-primary-200 mb-1 block">النوع</label>
          <div className="flex gap-2">
            <button
              onClick={() => setType('hifz')}
              className={`flex-1 py-2 rounded-lg text-sm font-medium ${type === 'hifz' ? 'bg-gold-500 text-gray-950' : 'bg-gray-50 dark:bg-primary-800/30 text-gray-600 dark:text-gray-300'}`}
            >
              حفظ جديد
            </button>
            <button
              onClick={() => setType('muraja')}
              className={`flex-1 py-2 rounded-lg text-sm font-medium ${type === 'muraja' ? 'bg-primary-500 text-white' : 'bg-gray-50 dark:bg-primary-800/30 text-gray-600 dark:text-gray-300'}`}
            >
              مراجعة
            </button>
          </div>
        </div>

        {/* Portion type */}
        <div>
          <label className="text-sm font-medium text-primary-700 dark:text-primary-200 mb-1 block">الجزء</label>
          <div className="flex gap-2 mb-2">
            {(['surah', 'juz', 'page'] as const).map((pt) => (
              <button
                key={pt}
                onClick={() => setPortionType(pt)}
                className={`flex-1 py-1.5 rounded-lg text-xs font-medium ${portionType === pt ? 'bg-primary-500 text-white' : 'bg-gray-50 dark:bg-primary-800/30 text-gray-600 dark:text-gray-300'}`}
              >
                {pt === 'surah' ? 'سورة' : pt === 'juz' ? 'جزء' : 'صفحة'}
              </button>
            ))}
          </div>
          {portionType === 'surah' && (
            <div className="space-y-2">
              <select
                value={surahId}
                onChange={(e) => { setSurahId(parseInt(e.target.value)); setFromAyah(1); setToAyah(null); }}
                className="w-full bg-gray-50 dark:bg-primary-800/30 border border-primary-100 dark:border-primary-800 rounded-xl py-2 px-3 text-sm text-primary-800 dark:text-primary-100"
              >
                {SURAHS.map((s) => (
                  <option key={s.id} value={s.id}>{s.id}. {s.name} ({s.ayahCount} آية)</option>
                ))}
              </select>
              <div className="grid grid-cols-[auto_minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-2">
                <label htmlFor="plan-from-ayah" className="text-xs text-gray-500">من آية:</label>
                <input id="plan-from-ayah" type="number" min={1} value={fromAyah} onChange={(e) => setFromAyah(parseInt(e.target.value) || 1)}
                  className="min-w-0 rounded-lg border border-primary-100 bg-gray-50 px-2 py-1 text-center text-sm dark:bg-primary-800/30" />
                <label htmlFor="plan-to-ayah" className="text-xs text-gray-500">إلى:</label>
                <input id="plan-to-ayah" type="number" min={fromAyah} value={toAyah ?? ''} placeholder="النهاية"
                  onChange={(e) => setToAyah(e.target.value ? parseInt(e.target.value) : null)}
                  className="min-w-0 rounded-lg border border-primary-100 bg-gray-50 px-2 py-1 text-center text-sm dark:bg-primary-800/30" />
              </div>
            </div>
          )}
          {portionType === 'juz' && (
            <select
              value={juzId}
              onChange={(e) => setJuzId(parseInt(e.target.value))}
              className="w-full bg-gray-50 dark:bg-primary-800/30 border border-primary-100 dark:border-primary-800 rounded-xl py-2 px-3 text-sm text-primary-800 dark:text-primary-100"
            >
              {JUZ_INFO.map((j) => (
                <option key={j.id} value={j.id}>{j.name} (صفحة {j.startPage}-{j.endPage})</option>
              ))}
            </select>
          )}
          {portionType === 'page' && (
            <input
              type="number"
              min={1}
              max={TOTAL_QURAN_PAGES}
              value={pageId}
              onChange={(e) => setPageId(parseInt(e.target.value) || 1)}
              className="w-full bg-gray-50 dark:bg-primary-800/30 border border-primary-100 dark:border-primary-800 rounded-xl py-2 px-3 text-sm text-primary-800 dark:text-primary-100"
            />
          )}
        </div>

        {/* Time */}
        <div>
          <label className="text-sm font-medium text-primary-700 dark:text-primary-200 mb-1 block">الوقت</label>
          <input
            type="time"
            value={time}
            onChange={(e) => setTime(e.target.value)}
            className="w-full bg-gray-50 dark:bg-primary-800/30 border border-primary-100 dark:border-primary-800 rounded-xl py-2.5 px-3 text-sm text-primary-800 dark:text-primary-100"
          />
        </div>

        {/* Days */}
        <div>
          <label className="text-sm font-medium text-primary-700 dark:text-primary-200 mb-1 block">أيام الأسبوع</label>
          <div className="grid grid-cols-4 gap-1.5 sm:grid-cols-7">
            {[0, 1, 2, 3, 4, 5, 6].map((day) => (
              <button
                key={day}
                onClick={() => toggleDay(day)}
                className={`flex-1 py-2 rounded-lg text-xs font-medium transition-smooth ${
                  days.includes(day)
                    ? 'bg-primary-500 text-white'
                    : 'bg-gray-50 dark:bg-primary-800/30 text-gray-500 dark:text-gray-400'
                }`}
              >
                {getDayNameShort(day)}
              </button>
            ))}
          </div>
        </div>
        </div>
        <div className="shrink-0 border-t border-primary-100 bg-white p-4 pb-[calc(1rem+env(safe-area-inset-bottom))] dark:border-primary-800 dark:bg-primary-900">
          <Button fullWidth variant="primary" onClick={handleSave} disabled={!name.trim() || days.length === 0}>
            <Check size={18} /> حفظ الخطة
          </Button>
        </div>
      </div>
    </div>
  );
}
