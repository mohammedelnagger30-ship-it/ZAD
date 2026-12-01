import { useEffect, useState } from 'react';
import { BarChart3, BatteryCharging, Bell, BellRing, BookOpen, BookText, Check, ChevronLeft, ListChecks, MapPin, Search, Sparkles, type LucideIcon } from 'lucide-react';
import { App as CapApp } from '@capacitor/app';
import { Capacitor } from '@capacitor/core';
import { Button } from '@/components/ui';
import { requestNotificationPermission } from '@/utils/notifications';
import { getProtectionStatus, openProtectionSettings } from '@/utils/adhanOverlay';
import { CITY_PRESETS } from '@/utils/prayer/prayerTimes';
import type { Settings } from '@/db/database';

interface OnboardingProps {
  settings: Settings;
  onComplete: (patch: Partial<Settings>) => void;
}

/** Linear icons in one emerald family replace the mixed-colour emoji list. */
interface Feature {
  icon: LucideIcon;
  label: string;
}

const CORE_FEATURES: Feature[] = [
  { icon: BookOpen, label: 'القرآن الكريم مع التلاوة الصوتية' },
  { icon: Bell, label: 'مواقيت الصلاة مع التنبيهات' },
  { icon: ListChecks, label: 'خطط الحفظ والمراجعة الذكية' },
  { icon: BookText, label: 'مكتبة أحاديث أوفلاين' },
  { icon: Sparkles, label: 'أذكار ومسبحة إلكترونية' },
  { icon: BarChart3, label: 'تتبع التقدم والإحصائيات' },
];

export function Onboarding({ onComplete }: OnboardingProps) {
  const [step, setStep] = useState(0);
  const [selectedCity, setSelectedCity] = useState<string>('القاهرة');
  const [citySearch, setCitySearch] = useState('');
  const [notifGranted, setNotifGranted] = useState(false);
  const [notificationError, setNotificationError] = useState<string | null>(null);
  // Whether the device still holds the adhan back via battery optimisation. Read on
  // native once the notification step is reached; on web it stays false and no prompt
  // is ever shown.
  const [batteryRestricted, setBatteryRestricted] = useState(false);

  useEffect(() => {
    if (!Capacitor.isNativePlatform()) return;

    let disposed = false;
    let removeListener: (() => void) | undefined;

    CapApp.addListener('backButton', () => {
      setStep((current) => current > 0 ? current - 1 : 0);
    })
      .then((handle) => {
        // Released at once if the step screen was already left behind.
        if (disposed) void handle.remove();
        else removeListener = () => void handle.remove();
      })
      .catch(() => {
        // Ignore native-back behavior when the platform API is unavailable.
      });

    return () => {
      disposed = true;
      removeListener?.();
    };
  }, []);

  const steps: Array<{
    icon: React.ReactNode;
    title: string;
    description: string;
    tips?: Feature[];
    extra?: React.ReactNode;
    action: () => void;
    actionLabel: string;
  }> = [
    // Welcome
    {
      icon: <BookOpen size={64} style={{ color: 'var(--brand-from)' }} />,
      title: 'مرحباً بك في قُرّة',
      description: 'تطبيقك الشامل لحفظ القرآن الكريم وتتبع العبادات اليومية. يعمل دون إنترنت بعد تنزيل المحتوى.',
      tips: CORE_FEATURES,
      action: () => setStep((current) => current + 1),
      actionLabel: 'ابدأ',
    },
    // Notifications
    {
      icon: <Bell size={64} style={{ color: 'var(--brand-from)' }} />,
      title: 'تفعيل التنبيهات',
      description: 'تنبيهات لمواعيد الحفظ والمراجعة وأوقات الصلاة. نحتاج إذنك لإرسالها في الوقت المحدد حتى لو كان التطبيق مغلقاً.',
      tips: [
        { icon: Bell, label: 'تنبيهات الأذان لكل صلاة' },
        { icon: ListChecks, label: 'تذكيرات المهام اليومية' },
        { icon: Sparkles, label: 'تذكيرات الأذكار' },
        { icon: BellRing, label: 'تنبيهات قابلة للتخصيص' },
        // Shown only on the devices that asked for the battery exemption above — it
        // explains the extra system page instead of leaving it a mystery.
        ...(batteryRestricted
          ? [{ icon: BatteryCharging, label: 'أضف التطبيق إلى قائمة الاستثناء ليُرنّ الأذان والتطبيق مغلق' }]
          : []),
      ],
      action: () => {
        setNotificationError(null);
        // Leave this step on the tap, not when the permission promise settles. The
        // system dialog owns its own time and some OEM skins answer the plugin late
        // (or never), which used to leave the button stuck on «جارٍ الطلب...» for
        // 10–20 s after the reader had already pressed «سماح». Ask in the background
        // and fold the answer into the label/protection state whenever it arrives.
        setStep((current) => current + 1);
        void (async () => {
          try {
            const granted = await requestNotificationPermission();
            setNotifGranted(granted);
            if (!granted || !Capacitor.isNativePlatform()) return;
            const protection = await getProtectionStatus();
            if (protection && !protection.ignoringBatteryOptimizations) {
              setBatteryRestricted(true);
            }
          } catch (error) {
            setNotificationError(error instanceof Error ? error.message : 'تعذّر طلب إذن الإشعارات.');
          }
        })();
      },
      actionLabel: notifGranted ? 'تم التفعيل - متابعة' : 'السماح بالتنبيهات',
    },
    // Location
    // This step only advances. It used to also call `onComplete`, which dismissed the
    // whole flow the moment a city was picked — making the "أنت جاهز!" step and its
    // progress dot unreachable. The chosen city is applied on the final step instead.
    {
      icon: <MapPin size={64} style={{ color: 'var(--brand-from)' }} />,
      title: 'حدد موقعك',
      description: 'اختر مدينتك لضبط مواقيت الصلاة بدقة. القاهرة محددة افتراضياً، ويمكنك البحث بين مدن ومحافظات مصر.',
      action: () => setStep((current) => current + 1),
      actionLabel: 'متابعة',
      extra: (
        <div className="w-full mb-4">
          <label className="relative mb-2 block">
            <Search size={17} className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2" style={{ color: 'var(--brand-from)' }} />
            <input
              type="search"
              value={citySearch}
              onChange={(event) => setCitySearch(event.target.value)}
              placeholder="ابحث عن مدينتك..."
              aria-label="ابحث عن مدينة"
              className="w-full rounded-xl border py-2.5 pr-10 pl-3 text-sm outline-none focus:ring-2 bg-white dark:bg-primary-950 transition-all"
              style={{
                borderColor: 'var(--brand-from)',
                color: 'var(--brand-from)',
                '--tw-ring-color': 'var(--brand-from)'
              } as React.CSSProperties}
            />
          </label>
          <div role="radiogroup" aria-label="المدن المصرية" className="max-h-48 md:max-h-80 overflow-y-auto space-y-1">
          {CITY_PRESETS.filter((city) => city.name.includes(citySearch.trim())).map((city) => (
            <button
              key={city.name}
              onClick={() => setSelectedCity(city.name)}
              role="radio"
              aria-checked={selectedCity === city.name}
              className="w-full text-right p-3 rounded-xl flex items-center justify-between transition-smooth"
              style={{
                background: selectedCity === city.name
                  ? 'var(--brand-gradient)'
                  : 'var(--surface-panel)',
                color: selectedCity === city.name ? 'white' : 'var(--text-primary)'
              }}
            >
              <span className="text-sm">{city.name}</span>
              {selectedCity === city.name && <Check size={16} />}
            </button>
          ))}
          {CITY_PRESETS.every((city) => !city.name.includes(citySearch.trim())) && (
            <p className="py-4 text-center text-sm text-gray-500">لا توجد مدينة بهذا الاسم.</p>
          )}
          </div>
        </div>
      ),
    },
    // Ready
    {
      icon: <BookOpen size={64} style={{ color: 'var(--brand-from)' }} />,
      title: 'أنت جاهز!',
      description: 'كل شيء جاهز. ابدأ بإنشاء خطة حفظ، تصفح القرآن، أو تتبع صلواتك.',
      action: () => {
        // Applied here rather than on the location step, so picking a city does not skip
        // this screen. Cairo is preselected; the user can choose another city.
        const city = selectedCity ? CITY_PRESETS.find((c) => c.name === selectedCity) : undefined;
        // `randomDhikrEnabled` is deliberately left untouched: onboarding no longer asks for
        // the random dhikr reminders, so they stay off until the reader opts in from the
        // in-app notice or from Settings.
        onComplete(
          city
            ? {
                latitude: city.latitude,
                longitude: city.longitude,
                cityName: city.name,
                timeZone: city.timeZone,
                locationMethod: 'manual',
              }
            : {},
        );
      },
      actionLabel: 'ابدأ التطبيق',
    },
  ];

  const current = steps[step] as {
    icon: React.ReactNode;
    title: string;
    description: string;
    tips?: Feature[];
    extra?: React.ReactNode;
    action: () => void;
    actionLabel: string;
  };

  return (
    <div
      className="min-h-screen flex items-center justify-center p-6"
      style={{
        background: 'var(--brand-gradient)'
      }}
    >
      <div className="max-w-md sm:max-w-lg md:max-w-xl w-full">
        <div className="bg-white/95 dark:bg-primary-900/95 backdrop-blur-xl rounded-3xl p-8 shadow-2xl animate-scale-in border border-white/20">
          <div className="flex flex-col items-center text-center">
            <div className="mb-6 mt-2 relative">
              <div
                className="absolute inset-0 blur-3xl opacity-30 rounded-full"
                style={{ background: 'var(--brand-from)' }}
              />
              <div className="relative">{current.icon}</div>
            </div>
            <h1
              className="text-2xl md:text-3xl font-bold mb-3"
              style={{ color: 'var(--brand-from)' }}
            >
              {current.title}
            </h1>
            <p className="text-sm text-gray-600 dark:text-gray-300 leading-relaxed mb-6">{current.description}</p>
            {current.tips && (
              <div className="w-full rounded-xl border border-[var(--border)] bg-[var(--surface)] p-4 mb-6">
                <p className="mb-3 text-xs font-semibold text-[var(--primary)]">
                  الميزات الرئيسية:
                </p>
                <ul className="space-y-2">
                  {current.tips.map(({ icon: Icon, label }) => (
                    <li key={label} className="flex items-center gap-3 text-xs text-[var(--text-secondary)]">
                      <span className="app-icon-soft flex h-8 w-8 shrink-0 items-center justify-center rounded-lg">
                        <Icon size={16} aria-hidden="true" />
                      </span>
                      <span>{label}</span>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </div>
          {current.extra}
          {notificationError && step > 1 && (
            <p className="mb-4 text-sm text-red-600 dark:text-red-300" role="alert">
              {notificationError} يمكنك تفعيلها لاحقاً من الإعدادات.
            </p>
          )}
          {batteryRestricted && step > 1 && (
            <button
              type="button"
              onClick={() => void openProtectionSettings('battery')}
              className="mb-4 w-full rounded-xl border px-3 py-2.5 text-xs font-semibold"
              style={{ borderColor: 'var(--brand-from)', color: 'var(--brand-from)' }}
            >
              🔋 استثناء البطارية مطلوب ليُرنّ الأذان والتطبيق مغلق — اضغط هنا
            </button>
          )}
          <Button
            fullWidth
            size="lg"
            variant="primary"
            onClick={current.action}
            className="flex items-center justify-center gap-2 shadow-lg"
            style={{
              background: 'var(--brand-gradient)'
            }}
          >
            <span>{current.actionLabel}</span>
            {step < steps.length - 1 && <ChevronLeft size={20} aria-hidden="true" />}
          </Button>
          {/* Progress dots */}
          <div className="flex justify-center gap-2 mt-6">
            {steps.map((_, i) => (
              <div
                key={i}
                className={`h-2 rounded-full transition-all ${
                  i === step ? 'w-8' : 'w-2'
                }`}
                style={{
                  background: i === step
                    ? 'var(--brand-to)'
                    : i < step
                    ? 'var(--brand-from)'
                    : 'var(--gray-200)'
                }}
              />
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
