import { Check, Clock, Moon, X } from 'lucide-react';
import { Badge, Card, SectionHeader } from '@/components/ui';
import { PrayerStatusSheet } from '@/components/PrayerStatusSheet';
import { formatTime12h, type PrayerTimesResult } from '@/utils/prayer/prayerTimes';
import type {
  PrayerKey,
  PrayerStatus,
} from '@/utils/prayer/prayerTracker';
import type { NavParams, ScreenName } from '@/hooks/useApp';

interface SunnahSlot {
  type: string;
  label: string;
}

interface HomePrayerTimesProps {
  prayerResult: PrayerTimesResult | null;
  prayerTimeZone: string;
  nextPrayerName: string | null;
  prayerRecords: Record<string, PrayerStatus | null>;
  sunnahRecords: Record<string, boolean>;
  inPrayerWindow: (name: string) => boolean;
  sheetPrayer: PrayerKey | null;
  sunnahSlots: (prayer: PrayerKey) => SunnahSlot[];
  navigate: (screen: ScreenName, params?: NavParams) => void;
  onOpenSheet: (prayer: PrayerKey) => void;
  onCloseSheet: () => void;
  onToggleSunnah: (type: string) => void;
  onPick: (status: PrayerStatus) => void;
}

export function HomePrayerTimes({
  prayerResult,
  prayerTimeZone,
  nextPrayerName,
  prayerRecords,
  sheetPrayer,
  sunnahRecords,
  inPrayerWindow,
  sunnahSlots,
  navigate,
  onOpenSheet,
  onCloseSheet,
  onToggleSunnah,
  onPick,
}: HomePrayerTimesProps) {
  if (!prayerResult) return null;

  return (
    <>
      <div>
        <SectionHeader
          title="مواقيت الصلاة"
          icon={<Moon size={20} />}
          action={
            <button onClick={() => navigate('prayer')} className="text-sm text-[var(--primary)] flex items-center gap-0.5">
              <span>تفاصيل</span>
            </button>
          }
        />
        <Card noPadding>
          <div className="grid grid-cols-3 gap-1.5 p-2 md:grid-cols-6 md:gap-2.5 md:p-3">
            {prayerResult.prayers.map((prayer) => {
              const isSunrise = prayer.name === 'sunrise';
              const isNext = nextPrayerName === prayer.name;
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
                        <span className="h-1.5 w-1.5 rounded-full bg-white dark:bg-primary-950 animate-ping-soft" /> القادمة
                      </span>
                    ) : !prayer.passed ? null : record === 'ontime' ? (
                      <Badge variant="success"><Check size={10} aria-hidden="true" /> تمت</Badge>
                    ) : record === 'late' ? (
                      <Badge variant="warning"><Clock size={10} /> قضاء</Badge>
                    ) : record === 'missed' ? (
                      <Badge variant="error"><X size={10} /> لم صلَّ</Badge>
                    ) : inPrayerWindow(prayer.name) ? (
                      <Badge variant="neutral">سجّلها</Badge>
                    ) : (
                      <span className="text-lg leading-none text-[var(--text-secondary)]" aria-hidden="true">○</span>
                    )}
                  </div>
                </>
              );
              if (!answerable) {
                return (
                  <div key={prayer.name} className={`rounded-xl p-2.5 text-center transition-all ${isNext ? 'border-2 border-primary-500/80 dark:border-primary-400/70 bg-primary-100 dark:bg-primary-900/40 shadow-sm scale-[1.02]' : 'bg-primary-50/60 dark:bg-gray-800/30'}`}>
                    {body}
                  </div>
                );
              }
              const key = prayer.name as PrayerKey;
              return (
                <button
                  key={prayer.name}
                  onClick={() => onOpenSheet(key)}
                  aria-label={`صلاة ${prayer.arabicName} — ${record ? 'مسجّلة، اضغط للعرض' : inPrayerWindow(prayer.name) ? 'سجّلها، اضغط للتأكيد' : 'فات وقتها، اضغط للتسجيل قضاءً'}`}
                  className={`rounded-xl p-2.5 text-center transition-all active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-500 dark:focus-visible:ring-primary-400 ${isNext ? 'border-2 border-primary-500/80 dark:border-primary-400/70 bg-primary-100 dark:bg-primary-900/50 shadow-sm ring-2 ring-primary-400/20 scale-[1.02]' : record ? 'bg-primary-50 dark:bg-primary-800/30' : 'bg-primary-50/60 dark:bg-gray-800/30 hover:bg-primary-100 dark:hover:bg-primary-800/50'}`}
                >
                  {body}
                </button>
              );
            })}
          </div>
        </Card>
      </div>

      {sheetPrayer && (
        <PrayerStatusSheet
          prayer={sheetPrayer}
          timeLabel={formatTime12h(prayerResult.prayers.find((p) => p.name === sheetPrayer)!.time, prayerTimeZone)}
          status={prayerRecords[sheetPrayer] ?? null}
          qada={!prayerRecords[sheetPrayer] && !inPrayerWindow(sheetPrayer)}
          sunnahs={sunnahSlots(sheetPrayer).map((slot) => ({ ...slot, done: !!sunnahRecords[slot.type] }))}
          onToggleSunnah={onToggleSunnah}
          onPick={onPick}
          onClose={onCloseSheet}
        />
      )}
    </>
  );
}
