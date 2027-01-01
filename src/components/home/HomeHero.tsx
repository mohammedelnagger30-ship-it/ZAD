import { Sunrise } from 'lucide-react';
import { toArabicNumber } from '@/data/surahs';
import type { Settings } from '@/db/database';
import {
  formatArabicDate,
  getDayName,
  getHijriDate,
} from '@/utils/dateUtils';
import { formatTime12h, getTimeUntil, type PrayerTimeInfo } from '@/utils/prayer/prayerTimes';

interface HomeHeroProps {
  today: Date;
  now: Date;
  settings: Settings;
  nextPrayer: PrayerTimeInfo | null;
  prayerTimeZone: string;
  tomorrowFajr: boolean;
  completedPrayers: number;
  prayerError: string | null;
  retrySchedule: () => void;
}

export function HomeHero({
  today,
  now,
  settings,
  nextPrayer,
  prayerTimeZone,
  tomorrowFajr,
  completedPrayers,
  prayerError,
  retrySchedule,
}: HomeHeroProps) {
  return (
    <div className="app-brand-panel relative isolate overflow-hidden rounded-[2rem] bg-linear-to-br from-primary-600 via-primary-700 to-primary-900 px-5 py-5 text-white shadow-2xl md:px-6 md:py-6">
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

        {nextPrayer && (
          <div className="home-hero-next mt-4 rounded-2xl p-4 backdrop-blur-lg">
            <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
              <div className="flex items-center gap-2.5">
                <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-white/15 text-white ring-1 ring-white/20">
                  <Sunrise size={20} aria-hidden="true" />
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
                <span className="mt-1 inline-block rounded-full bg-white/15 px-2.5 py-0.5 text-sm font-bold text-white/90">
                  {getTimeUntil(nextPrayer.time, now)}
                </span>
              </div>
            </div>

            <div
              className="mt-3 flex items-center justify-between gap-3 border-t border-white/20 pt-2.5"
              role="img"
              aria-label={`${toArabicNumber(completedPrayers)} من ${toArabicNumber(5)} صلوات مكتملة اليوم`}
            >
              <div className="flex items-center gap-1" aria-hidden="true">
                {[0, 1, 2, 3, 4].map((index) => (
                  <span
                    key={index}
                    className={index < completedPrayers ? 'home-hero-prayer-done text-lg leading-none' : 'home-hero-prayer-pending text-lg leading-none'}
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
  );
}
