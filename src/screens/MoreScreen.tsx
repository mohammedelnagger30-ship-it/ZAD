import { useMemo, useState } from 'react';
import {
  BarChart3,
  BookOpen,
  ChevronLeft,
  HandHeart,
  Info,
  Search,
  Shield,
  X,
  type LucideIcon,
} from 'lucide-react';
import { toArabicNumber } from '@/data/surahs';
import { Card, PageHeader } from '@/components/ui';
import { LtrValue } from '@/components/LtrValue';
import { DeveloperSection } from '@/components/DeveloperSection';
import { SCREEN_METADATA } from '@/navigation/screenMetadata';
import { getRawAppVersion } from '@/utils/appVersion';
import type { ScreenName, NavParams } from '@/hooks/useApp';
import {
  hideScholarBanner,
  isScholarBannerHidden,
  markMoreBadgeSeen,
  moreItemId,
  rankMoreItems,
  readMoreUsage,
  visibleNewBadgeIds,
} from '@/utils/moreUsage';

interface MoreScreenProps {
  navigate: (screen: ScreenName, params?: NavParams) => void;
}

interface MoreItem {
  screen: ScreenName;
  params?: NavParams;
  label: string;
  description: string;
  badge?: string;
}

interface MoreGroup {
  title: string;
  icon: LucideIcon;
  items: MoreItem[];
}

/** Gold is reserved for these two shelf labels; every other badge uses the default family. */
const GOLD_BADGES = new Set(['جديد', 'مكية']);

/**
 * The scholar's library is a full-width cover rather than one more equal tile.
 * It sits *after* the frequently used row, so the four shortcuts a reader came
 * for are the first thing on the page, and it remains part of search.
 */
const FEATURED: MoreItem = {
  screen: 'huwaini',
  label: 'الشيخ أبو إسحاق الحويني',
  description: 'كل دوراته العلمية وسلاسله ومحاضراته، مرتّبة بأجود الأصوات، مع تنزيل ما تريد للاستماع بلا إنترنت',
  badge: 'جديد',
};
const FeaturedIcon = SCREEN_METADATA[FEATURED.screen].icon;
const MoreIcon = SCREEN_METADATA.more.icon;

/**
 * The ﷺ presentation form was drawn as an empty box on some devices even with the
 * bundled fallback face. The shelf spells the supplication out instead; `Label`
 * still passes a plain label through untouched, so search keeps matching it.
 */
function Label({ text }: { text: string }) {
  const [before, after] = text.split('\uFDFA');
  if (after === undefined) return <>{text}</>;
  return (
    <>
      {before}
      <span className="prophet-salla" aria-label="صلى الله عليه وسلم">ﷺ</span>
      {after}
    </>
  );
}

/**
 * Everything else, gathered by what the reader is doing rather than by internal
 * screen names: study the Qur'an and hadith, worship and follow the Prophet ﷺ, then
 * keep the daily habit and tune the app. A flat list of fifteen equal tiles made the
 * page read as an inventory; four named shelves read as a home.
 */
const GROUPS: MoreGroup[] = [
  {
    title: 'القرآن والحديث',
    icon: BookOpen,
    items: [
      {
        screen: 'search',
        label: 'البحث الشامل',
        description: 'ابحث في الآيات والأحاديث والأذكار ونصوص التفسير في نتيجة واحدة',
        badge: 'شامل',
      },
      {
        screen: 'bookmarks',
        label: 'محفوظاتي',
        description: 'الآيات والصفحات التي علّمتها في المصحف، عود إليها بضغطة واحدة',
        badge: 'جديد',
      },
      {
        screen: 'recitation',
        label: 'الاستماع للسور',
        description: 'اختر أي قارئ من القائمة واستمع إلى السور كاملة، مع متابعة التشغيل للسورة التالية',
      },
      {
        screen: 'library',
        params: { section: 'audio' },
        label: 'إدارة التلاوات',
        description: 'تنزيل التلاوات وترتيب السور المحفوظة لكل قارئ',
      },
      {
        screen: 'library',
        params: { section: 'tafsir' },
        label: 'إدارة التفاسير',
        description: 'اختيار التفاسير وتنزيلها وإدارة المحفوظ منها',
      },
      {
        screen: 'library',
        params: { section: 'hadith' },
        label: 'إدارة الأحاديث',
        description: 'تنزيل كتب الحديث وإدارة المجموعات المحفوظة',
      },
    ],
  },
  {
    title: 'العبادة والسيرة',
    icon: HandHeart,
    items: [
      {
        screen: 'adhkar',
        label: 'الأذكار اليومية',
        description: 'أذكار الصباح والمساء والنوم وبعد الصلاة، مع أذكار الوضوء والمسجد والطعام والسفر والميت',
        badge: 'مستحسنة',
      },
      {
        screen: 'tasbih',
        label: 'المسبحة الإلكترونية',
        description: 'عداد الذكر التفاعلي بالاهتزاز اللمسي',
        badge: 'تفاعلي',
      },
      {
        screen: 'salah',
        label: 'فقه الصلاة',
        description: 'أركان الصلاة وحركاتها الصحيحة وأخطاؤها وسننها بأدلتها',
        badge: 'دليل',
      },
      {
        screen: 'nawafil',
        label: 'النوافل',
        description: 'السنن الرواتب والوتر والضحى وقيام الليل ونوافل الصلوات بأوقاتها وأفضلها',
        badge: 'جديد',
      },
      {
        screen: 'prophet',
        label: 'النبي محمد صلى الله عليه وسلم',
        description: 'اسمه ونسبه وشمائل خَلْقه وأخلاقه وأسرته وسيرته ومعجزاته',
        badge: 'جديد',
      },
      {
        screen: 'sunnah',
        label: 'سنن عن النبي',
        description: 'سنن يومية وصفات وأخلاق وتعامل، مع الأدلة',
      },
    ],
  },
  {
    title: 'المتابعة والتخصيص',
    icon: BarChart3,
    items: [
      {
        screen: 'planner',
        label: 'خطة الحفظ والمراجعة',
        description: 'جدولة وردك اليومي وتذكيرات التكرار',
      },
      {
        screen: 'progress',
        label: 'إحصائيات الإنجاز',
        description: 'متابعة تقدمك والتزامك اليومي بالأيام المتتالية',
      },
      {
        screen: 'settings',
        label: 'إعدادات التطبيق',
        description: 'تخصيص المظهر، الأذان والنسخ الاحتياطي',
      },
    ],
  },
];

const ALL_ITEMS: MoreItem[] = [FEATURED, ...GROUPS.flatMap((group) => group.items)];
const TOTAL = ALL_ITEMS.length;

/** The four everyone starts with, until their own taps say otherwise. */
const FREQUENT_DEFAULTS = [
  moreItemId({ screen: 'adhkar' }),
  moreItemId({ screen: 'tasbih' }),
  moreItemId({ screen: 'planner' }),
  moreItemId({ screen: 'search' }),
];

/** Diacritics and the alternate hamza/ya forms should not hide a section. */
function searchable(value: string): string {
  return value
    .replace(/[\u064B-\u065F\u0670\u0640]/g, '')
    .replace(/[أإآ]/g, 'ا')
    .replace(/ى/g, 'ي')
    .toLowerCase();
}

/**
 * A lone tile in the last row looks like a mistake rather than a shelf. On the
 * two-column shelf the last odd card takes the full row; at three columns only a
 * count that leaves a single card (e.g. 4 or 7 results) does the same.
 */
function orphanSpan(index: number, count: number): string {
  if (index !== count - 1) return '';
  const sm = count % 2 === 1 ? 'sm:col-span-2 ' : '';
  const lg = count % 3 === 1 ? 'lg:col-span-2' : 'lg:col-span-1';
  return `${sm}${lg}`;
}

/** One shelf entry: an icon in the theme's tint, the name, and what waits behind it. */
function MoreCard({
  item,
  badge,
  onOpen,
  className = '',
}: {
  item: MoreItem;
  badge?: string;
  onOpen: () => void;
  className?: string;
}) {
  const Icon = SCREEN_METADATA[item.screen].icon;

  return (
    <button
      type="button"
      onClick={onOpen}
      className={`card-enter group flex h-full w-full items-start gap-2.5 rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-2.5 text-right shadow-xs transition-all duration-200 hover:-translate-y-0.5 hover:border-[var(--primary)] hover:shadow-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--primary)] focus-visible:ring-offset-2 focus-visible:ring-offset-[var(--bg)] active:scale-[0.99] sm:gap-3 sm:p-3.5 ${className}`}
    >
      <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[var(--primary-soft)] text-[var(--primary-dark)] transition-colors group-hover:bg-[var(--primary-soft)] sm:h-11 sm:w-11">
        <Icon size={18} strokeWidth={1.9} className="sm:h-5 sm:w-5" aria-hidden="true" />
      </span>

      <span className="min-w-0 flex-1">
        <span className="flex flex-wrap items-center gap-1.5">
          <span className="text-[13px] font-bold text-[var(--text)] transition-colors group-hover:text-[var(--primary-dark)] sm:text-sm">
            <Label text={item.label} />
          </span>
          {badge && (
            <span className={`rounded-full px-1.5 py-0.5 text-[0.5625rem] font-extrabold leading-none sm:px-2 sm:text-[0.625rem] ${
              GOLD_BADGES.has(badge)
                ? 'bg-[var(--gold-soft)] text-[var(--gold-text)]'
                : 'bg-[var(--primary-soft)] text-[var(--primary-dark)]'
            }`}>
              {badge}
            </span>
          )}
        </span>
        <span className="mt-1 line-clamp-2 text-[13px] leading-relaxed text-[var(--text-secondary)]">
          {item.description}
        </span>
      </span>

      <ChevronLeft
        size={16}
        aria-hidden="true"
        className="mt-0.5 shrink-0 text-[var(--primary)] transition-transform group-hover:-translate-x-1 sm:mt-1"
      />
    </button>
  );
}

/** The frequent shelf is only a shortcut: icon and name, no second line to repeat. */
function MoreMiniCard({ item, onOpen }: { item: MoreItem; onOpen: () => void }) {
  const Icon = SCREEN_METADATA[item.screen].icon;

  return (
    <button
      type="button"
      onClick={onOpen}
      className="card-enter flex min-h-[88px]! w-full flex-col items-center justify-center gap-2 rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-2 text-center shadow-xs transition-all duration-200 hover:-translate-y-0.5 hover:border-[var(--primary)] hover:shadow-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--primary)] focus-visible:ring-offset-2 focus-visible:ring-offset-[var(--bg)] active:scale-[0.99]"
    >
      <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[var(--primary-soft)] text-[var(--primary-dark)]">
        <Icon size={18} strokeWidth={1.9} aria-hidden="true" />
      </span>
      <span className="line-clamp-2 text-xs font-bold leading-tight text-[var(--text)]">
        <Label text={item.label} />
      </span>
    </button>
  );
}

function SectionTitle({ icon: Icon, title }: { icon: LucideIcon; title: string }) {
  return (
    <div className="flex items-center gap-2">
      <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-primary-100/80 text-primary-700 dark:bg-primary-900/70 dark:text-gold-300">
        <Icon size={15} aria-hidden="true" />
      </span>
      <h2 className="text-sm font-extrabold text-primary-900 dark:text-primary-50">{title}</h2>
      <span
        aria-hidden="true"
        className="h-px flex-1 bg-gradient-to-l from-primary-100 to-transparent dark:from-primary-800"
      />
    </div>
  );
}

export function MoreScreen({ navigate }: MoreScreenProps) {
  const appVersion = getRawAppVersion();
  const [query, setQuery] = useState('');
  const [bannerHidden, setBannerHidden] = useState(isScholarBannerHidden);

  const needle = searchable(query.trim());
  const results = useMemo(
    () => (needle ? ALL_ITEMS.filter((item) => searchable(`${item.label} ${item.description}`).includes(needle)) : ALL_ITEMS),
    [needle],
  );
  const frequent = rankMoreItems(ALL_ITEMS, FREQUENT_DEFAULTS, readMoreUsage());
  const newBadgeIds = visibleNewBadgeIds(ALL_ITEMS);

  const badgeFor = (item: MoreItem) =>
    item.badge === 'جديد' && !newBadgeIds.has(moreItemId(item)) ? undefined : item.badge;

  const openItem = (item: MoreItem) => {
    markMoreBadgeSeen(item);
    navigate(item.screen, item.params);
  };

  return (
    <div
      className="w-full space-y-5 pb-[calc(env(safe-area-inset-bottom,0)+1.75rem)] pt-1 sm:space-y-6"
      dir="rtl"
    >
      {/* Page title — one line of purpose, and how much sits behind it. */}
      <PageHeader
        title="جميع الأقسام والخدمات"
        description="تصفح كافة ميزات وأقسام تطبيق قُرّة"
        icon={<MoreIcon size={20} />}
        actions={
          <span className="rounded-full bg-primary-50 px-2.5 py-1 text-xs font-bold text-primary-700 dark:bg-primary-900/60 dark:text-primary-200">
            {toArabicNumber(needle ? results.length : TOTAL)} قسمًا
          </span>
        }
      />

      {/* One search over all fifteen sections, including the scholar cover. */}
      <div className="app-search-wrap">
        <Search size={18} aria-hidden="true" className="app-search-icon" />
        <input
          type="text"
          inputMode="search"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          aria-label="ابحث في الأقسام والخدمات"
          placeholder="ابحث عن قسم أو خدمة..."
          className="app-search-input app-search-input--clear font-semibold outline-none focus-visible:ring-2 focus-visible:ring-[var(--primary)] focus-visible:ring-offset-2 focus-visible:ring-offset-[var(--bg)]"
        />
        {query && (
          <button
            type="button"
            aria-label="مسح البحث"
            onClick={() => setQuery('')}
            className="app-search-clear focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--primary)]"
          >
            <X size={16} aria-hidden="true" />
          </button>
        )}
      </div>

      {needle ? (
        results.length > 0 ? (
          <section aria-label="نتائج البحث" className="app-search-list space-y-2.5">
            <SectionTitle icon={Search} title="نتائج البحث" />
            <div className="grid auto-rows-fr grid-cols-1 items-stretch gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
              {results.map((item, index) => (
                <MoreCard
                  key={moreItemId(item)}
                  item={item}
                  badge={badgeFor(item)}
                  onOpen={() => openItem(item)}
                  className={orphanSpan(index, results.length)}
                />
              ))}
            </div>
          </section>
        ) : (
          <p className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-6 text-center text-sm font-bold text-[var(--text-secondary)]">
            لا توجد أقسام مطابقة لبحثك.
          </p>
        )
      ) : (
        <>
          {/* Ranked from real taps, with familiar defaults filling any empty slots. */}
          <section aria-label="الأكثر استخدامًا" className="space-y-2.5">
            <SectionTitle icon={BarChart3} title="الأكثر استخدامًا" />
            <div className="grid auto-rows-fr grid-cols-1 items-stretch gap-2.5 sm:grid-cols-2 lg:grid-cols-4">
              {frequent.map((item) => (
                <MoreMiniCard
                  key={moreItemId(item)}
                  item={item}
                  onOpen={() => openItem(item)}
                />
              ))}
            </div>
          </section>

          {/* The scholar cover follows the shortcuts, and remembers being hidden. */}
          {!bannerHidden && (
            <div className="relative">
              <button
                type="button"
                onClick={() => openItem(FEATURED)}
                className="app-brand-panel group relative w-full overflow-hidden rounded-3xl bg-gradient-to-br from-primary-600 via-primary-700 to-primary-900 p-3.5 pl-14 text-right text-white shadow-lg shadow-primary-900/15 transition-all duration-200 hover:-translate-y-0.5 hover:shadow-xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-400 focus-visible:ring-offset-2 active:scale-[0.995] sm:p-4 sm:pl-14 md:p-5 md:pl-14 dark:focus-visible:ring-offset-primary-950"
              >
                <span className="qura-hero-pattern" aria-hidden="true" />
                <span
                  aria-hidden="true"
                  className="pointer-events-none absolute -left-10 -top-12 h-36 w-36 rounded-full bg-white/10 blur-2xl"
                />
                <span className="relative flex items-center gap-2.5 sm:gap-3.5">
                  <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-white/15 ring-1 ring-white/25 backdrop-blur-sm sm:h-12 sm:w-12 md:h-14 md:w-14">
                    <FeaturedIcon size={22} className="sm:h-6 sm:w-6" aria-hidden="true" />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="flex flex-wrap items-center gap-2">
                      <span className="text-sm font-extrabold sm:text-base md:text-lg">{FEATURED.label}</span>
                      {badgeFor(FEATURED) && (
                        <span className="rounded-full bg-white/20 px-2 py-0.5 text-[0.625rem] font-extrabold leading-none">
                          {badgeFor(FEATURED)}
                        </span>
                      )}
                    </span>
                    <span className="mt-1 line-clamp-2 block text-[13px] leading-relaxed text-white/85">
                      {FEATURED.description}
                    </span>
                  </span>
                  <ChevronLeft
                    size={18}
                    aria-hidden="true"
                    className="shrink-0 text-white/70 transition-transform group-hover:-translate-x-1"
                  />
                </span>
              </button>
              <button
                type="button"
                aria-label="إخفاء بطاقة الشيخ"
                onClick={() => {
                  hideScholarBanner();
                  setBannerHidden(true);
                }}
                className="absolute left-2 top-2 z-10 flex h-11 w-11 items-center justify-center rounded-full bg-black/20 text-white transition-colors hover:bg-black/35 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white focus-visible:ring-offset-2 focus-visible:ring-offset-primary-800"
              >
                <X size={16} aria-hidden="true" />
              </button>
            </div>
          )}

          {/* The shelves. */}
          {GROUPS.map((group) => {
            const GroupIcon = group.icon;
            return (
              <section key={group.title} aria-label={group.title} className="space-y-2.5">
                <SectionTitle icon={GroupIcon} title={group.title} />
                <div className="grid auto-rows-fr grid-cols-1 items-stretch gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
                  {group.items.map((item, index) => (
                    <MoreCard
                      key={moreItemId(item)}
                      item={item}
                      badge={badgeFor(item)}
                      onOpen={() => openItem(item)}
                      className={orphanSpan(index, group.items.length)}
                    />
                  ))}
                </div>
              </section>
            );
          })}
        </>
      )}

      {/* The developer lives with the services, not in Settings: anyone browsing what the
          app offers can reach him and send a suggestion from the same page. */}
      <DeveloperSection />

      {/* Foot of the page — what the app promises, stated once. */}
      <div className="grid auto-rows-fr grid-cols-1 gap-2.5 pt-1 sm:grid-cols-2">
        <Card className="border border-[var(--border)]">
          <div className="flex items-start gap-3">
            <div className="app-icon-soft shrink-0 rounded-xl p-2">
              <Shield size={20} aria-hidden="true" />
            </div>
            <div>
              <p className="mb-1 text-sm font-bold text-[var(--text)]">الخصوصية والأمان</p>
              <p className="text-sm leading-[1.9] text-[var(--text-secondary)]">
                لا إعلانات. يُحصى فتح التطبيق فقط: معرّف جهاز عشوائي أو حسابك، وإصدار التطبيق، ووقت الفتح، مع تخزين عنوان الشبكة على الخادم لمنع التكرار. بياناتك محفوظة على جهازك، وتُزامَن تلقائياً بعد تسجيل الدخول. لا مفتاح لإيقاف هذا الإحصاء حالياً.
              </p>
            </div>
          </div>
        </Card>

        <Card className="border border-[var(--border)]">
          <div className="flex items-start gap-3">
            <div className="app-icon-soft shrink-0 rounded-xl p-2">
              <Info size={20} aria-hidden="true" />
            </div>
            <div>
              <p className="mb-1 text-sm font-bold text-[var(--text)]">عن قُرّة</p>
              <p className="text-sm leading-[1.9] text-[var(--text-secondary)]">
                رفيقك اليومي لتلاوة وتدبر وحفظ القرآن الكريم وإتمام الأذكار والصلوات بدون إنترنت.
              </p>
              <p className="mt-1.5 text-sm font-semibold text-[var(--text-secondary)]">
                الإصدار{'\u00a0'}
                <LtrValue>{appVersion ? `v${appVersion}` : 'نسخة التطوير'}</LtrValue>
                {'\u00a0'}• تطوير متكامل
              </p>
            </div>
          </div>
        </Card>
      </div>
    </div>
  );
}
