import { useEffect, useMemo, useState } from 'react';
import { Calendar, ChevronLeft, ChevronRight } from 'lucide-react';
import { Card, SectionHeader } from '@/components/ui';
import { db } from '@/db/database';
import { ARABIC_MONTHS, todayKey } from '@/utils/dateUtils';
import { trustedNow } from '@/utils/clock';
import { toArabicNumber } from '@/data/surahs';
import { buildYearHeatmap } from '@/utils/yearHeatmap';

interface Cell {
  done: number;
  total: number;
}

type Level = 'future' | 'empty' | 'partial' | 'half' | 'complete';

const LEVEL_CLASS: Record<Level, string> = {
  future: 'heat-cell--future',
  empty: 'heat-cell--empty',
  partial: 'heat-cell--partial',
  half: 'heat-cell--half',
  complete: 'heat-cell--complete',
};

function arabicDateLabel(date: string): string {
  const [year, month, day] = date.split('-').map(Number);
  return `${toArabicNumber(day)} ${ARABIC_MONTHS[month - 1] ?? ''} ${toArabicNumber(year)}`;
}

function describeCell(cell: Cell | undefined, isFuture: boolean): string {
  if (isFuture) return 'لم يأتِ وقتها بعد';
  if (!cell) return 'لا توجد مهام مسجّلة';
  if (cell.done === 0) return 'لم يُنجز شيء من مهامها';
  const ratio = cell.done / cell.total;
  if (ratio < 0.5) return 'أُنجز أقل من النصف';
  if (ratio < 1) return 'أُنجز نصفها فأكثر';
  return 'أُنجزت كل مهامها';
}

function levelOf(cell: Cell | undefined, isFuture: boolean): Level {
  if (isFuture) return 'future';
  if (!cell) return 'empty';
  const ratio = cell.done / cell.total;
  if (ratio <= 0) return 'partial';
  if (ratio < 0.5) return 'partial';
  if (ratio < 1) return 'half';
  return 'complete';
}

/**
 * A year of commitment, one column per week.
 *
 * This used to show the last thirty days, loaded with a query *per day* —
 * thirty round trips to IndexedDB for five weeks of squares. A year at that
 * rate would be 365, so the grid decides the range and the whole thing
 * arrives in one `between()`, grouped by date afterwards.
 *
 * The year is steppable because a heatmap for the current year is mostly
 * empty in February, and because the record of last year is the only proof
 * that the streak you are proudest of actually happened.
 */
export function YearHeatmap() {
  const [year, setYear] = useState(() => trustedNow().getFullYear());
  const [data, setData] = useState<Record<string, Cell>>({});
  const [loading, setLoading] = useState(true);

  const grid = useMemo(() => buildYearHeatmap(year), [year]);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setData({});
    void db.tasks
      .where('date')
      .between(grid.start, grid.end, true, true)
      .toArray()
      .then((tasks) => {
        if (cancelled) return;
        const byDate: Record<string, Cell> = {};
        for (const task of tasks) {
          const cell = byDate[task.date] ?? { done: 0, total: 0 };
          cell.total += 1;
          if (task.status === 'done') cell.done += 1;
          byDate[task.date] = cell;
        }
        setData(byDate);
        setLoading(false);
      })
      .catch((error) => {
        console.error('Failed to load the commitment map:', error);
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [grid.start, grid.end]);

  const today = todayKey();
  const currentYear = trustedNow().getFullYear();
  const hasData = Object.keys(data).length > 0;

  return (
    <Card>
      <SectionHeader title="خريطة الالتزام" icon={<Calendar size={20} />} />

      <div className="mb-3 flex items-center justify-between">
        <button
          type="button"
          onClick={() => setYear((value) => value - 1)}
          aria-label="العام السابق"
          className="inline-flex h-9 w-9 items-center justify-center rounded-lg text-gray-500 transition-colors hover:bg-primary-50 hover:text-primary-700 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-primary-500 disabled:cursor-not-allowed disabled:opacity-30 dark:text-gray-400 dark:hover:bg-primary-800/40 dark:hover:text-gold-300"
        >
          <ChevronRight size={18} />
        </button>
        <p className="text-sm font-bold text-primary-800 dark:text-gold-300">
          {toArabicNumber(year)}
        </p>
        <button
          type="button"
          onClick={() => setYear((value) => value + 1)}
          disabled={year >= currentYear}
          aria-label="العام التالي"
          className="inline-flex h-9 w-9 items-center justify-center rounded-lg text-gray-500 transition-colors hover:bg-primary-50 hover:text-primary-700 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-primary-500 disabled:cursor-not-allowed disabled:opacity-30 dark:text-gray-400 dark:hover:bg-primary-800/40 dark:hover:text-gold-300"
        >
          <ChevronLeft size={18} />
        </button>
      </div>

      {/* An empty year is not a failed year: it simply has nothing to draw yet.
          Say that once, instead of showing 365 quiet squares with no explanation. */}
      {!loading && !hasData ? (
        <div className="rounded-2xl border border-dashed border-[var(--border)] bg-[var(--surface-soft)] px-4 py-6 text-center">
          <Calendar size={24} className="mx-auto text-[var(--primary)]" aria-hidden="true" />
          <p className="mt-2 text-sm font-bold text-[var(--text)]">
            لا توجد مهام مسجّلة في {toArabicNumber(year)}
          </p>
          <p className="mt-1 text-xs leading-6 text-[var(--text-secondary)]">
            ستظهر هنا الأيام التي سجّلت فيها مهامك، ودرجات الإنجاز كلما تقدّمت.
          </p>
        </div>
      ) : (
        <div className="overflow-x-auto pb-1">
          <div className="min-w-max">
            {/* Month labels share the columns' gap, so they line up without a grid. */}
            <div className="mb-1 flex gap-1">
              {grid.monthLabels.map((month, index) => (
                <div
                  key={index}
                  className="w-4 shrink-0 overflow-visible whitespace-nowrap text-[0.5625rem] leading-none text-gray-500 dark:text-gray-400 md:w-5"
                >
                  {month !== null ? ARABIC_MONTHS[month] : ''}
                </div>
              ))}
            </div>

            <div className="flex gap-1">
              {grid.weeks.map((week, weekIndex) => (
                <div key={weekIndex} className="flex flex-col gap-1">
                  {week.map((date) => {
                    const cell = data[date];
                    const isFuture = date > today;
                    const level = levelOf(cell, isFuture);
                    const label = `${arabicDateLabel(date)}: ${describeCell(cell, isFuture)}${
                      cell ? ` (${toArabicNumber(cell.done)}/${toArabicNumber(cell.total)})` : ''
                    }${date === today ? '، اليوم' : ''}`;
                    return (
                      <div
                        key={date}
                        role="img"
                        aria-label={label}
                        title={label}
                        className={`heat-cell h-4 w-4 transition-smooth md:h-5 md:w-5 ${LEVEL_CLASS[level]} ${
                          date === today ? 'ring-2 ring-gold-400 ring-offset-1 ring-offset-[var(--surface)]' : ''
                        }`}
                      />
                    );
                  })}
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* A gold-to-green scale: neither gold nor green accuses the reader of a
          missed prayer. Every swatch is named so the colours are never the only
          way to read the map. */}
      <div className="mt-3 flex flex-wrap gap-x-3 gap-y-2 text-xs text-[var(--text-secondary)]">
        {(
          [
            ['future', 'لم يأتِ وقتها'],
            ['empty', 'لا مهام مسجّلة'],
            ['partial', 'أقل من النصف'],
            ['half', 'النصف فأكثر'],
            ['complete', 'مكتمل'],
          ] as const
        ).map(([level, label]) => (
          <span key={level} className="inline-flex items-center gap-1.5">
            <span className={`heat-cell h-3 w-3 ${LEVEL_CLASS[level]}`} aria-hidden="true" />
            {label}
          </span>
        ))}
        <span className="inline-flex items-center gap-1.5">
          <span
            className="h-3 w-3 rounded-[3px] ring-2 ring-gold-400 ring-offset-1 ring-offset-[var(--surface)]"
            aria-hidden="true"
          />
          اليوم
        </span>
      </div>
    </Card>
  );
}
