import { Check, Sun, Moon } from 'lucide-react';
import {
  FIVE_PRAYERS,
  PRAYER_LABELS_AR,
  type DayPrayerGrid,
  type PrayerKey,
  type PrayerStatus,
} from '@/utils/prayer/prayerTracker';

interface PrayerWeekGridProps {
  grid: DayPrayerGrid[];
  /** Opens the status sheet for that (day, prayer). Omitted = read-only report. */
  onEdit?: (date: string, prayer: PrayerKey, status: PrayerStatus | null, label: string) => void;
}

/**
 * Seven days × five prayers, newest day last.
 *
 * Layout: six equal columns (day + five prayers) shared by the header and rows,
 * a ✓ for recorded prayers, and an empty cell for everything still owed. The
 * legend spells out both, so nothing depends on colour alone.
 */
const GRID_COLUMNS = 'repeat(6, minmax(0, 1fr))';

export function PrayerWeekGrid({ grid, onEdit }: PrayerWeekGridProps) {

  // Prayer icons: fajr = sunrise (sun), isha = night (moon), others = neutral sun
  const PRAYER_ICONS = {
    fajr: Sun,
    dhuhr: Sun,
    asr: Sun,
    maghrib: Moon,
    isha: Moon,
  };

  return (
    <div className="w-full">
      {/* Section title area handled by caller; this is just the grid */}
      {/* Column headers — prayer names across the top */}
      <div className="grid gap-1 px-2 mb-3" style={{ gridTemplateColumns: GRID_COLUMNS }}>
        <span className="sr-only">الأسبوع</span>
        {FIVE_PRAYERS.map((key) => {
          const Icon = PRAYER_ICONS[key];
          return (
            <span
              key={key}
              className={`flex min-w-0 flex-col items-center gap-0.5 pb-2 text-center text-xs font-semibold ${
                key === 'fajr' || key === 'isha'
                  ? 'text-accent-600 dark:text-accent-400'
                  : 'text-gray-600 dark:text-gray-400'
              }`}
            >
              <Icon size={12} className="mb-0.5" aria-hidden="true" />
              <span className="w-full truncate">{PRAYER_LABELS_AR[key]}</span>
            </span>
          );
        })}
      </div>

      {/* Day rows */}
      <div className="space-y-1">
        {grid.map((day) => (
          <div
            key={day.date}
            className={`grid gap-1 items-start rounded-xl px-2 py-2 ${day.isToday ? 'bg-primary-50/60 dark:bg-primary-900/40 ring-1 ring-inset ring-primary-200 dark:ring-primary-700/50 shadow-sm' : 'hover:bg-gray-50 dark:hover:bg-primary-800/20'}`}
            style={{ gridTemplateColumns: GRID_COLUMNS }}
          >
            {/* Day label — first of six equal columns, clipped before it can
                ever sit on top of a prayer cell. */}
            <div className="flex min-w-0 flex-col items-stretch text-end">
              <span
                className={`w-full truncate text-xs font-semibold leading-tight ${day.isToday ? 'text-primary-700 dark:text-primary-100' : 'text-gray-600 dark:text-gray-300'}`}
              >
                {day.isToday ? 'اليوم' : day.dayName}
              </span>
              <span className="w-full truncate text-xs text-gray-400 dark:text-gray-500 tabular-nums">
                {day.dayNumber}
              </span>
            </div>

            {FIVE_PRAYERS.map((key) => (
              <GridCell
                key={key}
                day={day}
                prayer={key}
                onEdit={onEdit}
              />
            ))}
          </div>
        ))}
      </div>

      <Legend />
    </div>
  );
}

function GridCell({
  day,
  prayer,
  onEdit,
}: {
  day: DayPrayerGrid;
  prayer: PrayerKey;
  onEdit?: PrayerWeekGridProps['onEdit'];
}) {
  const status = day.status[prayer];
  const due = day.due[prayer];
  const name = PRAYER_LABELS_AR[prayer];
  const slots = day.sunnah[prayer];

  // Not time yet — nothing is owed, so an empty cell is the honest answer.
  if (!due && !status) {
    return (
      <span
        role="img"
        className="h-12 md:h-16 rounded-xl bg-[var(--surface-soft)] flex items-center justify-center"
        aria-label={`${name} لم يحن وقتها بعد`}
        title="لم يحن وقتها بعد"
      />
    );
  }

  const visual = VISUALS[status ?? 'unconfirmed'];
  const Icon = visual.icon;
  const stateLabel = status ? AR_STATE[status] : 'بانتظار التسجيل';

  // Today's cell opens only inside the prayer's window — its own adhan until the
  // next adhan. Yesterday stays open for corrections all day and older days stay
  // shut: `getPrayerGrid` already packed that whole rule into `open`.
  const editable = !!onEdit && day.open[prayer];

  const doneCount = slots.filter((slot) => slot.done).length;
  const rawatibLabel =
    slots.length === 0
      ? ''
      : doneCount === 0
        ? '، السنة الراتبة بانتظار التسجيل'
        : doneCount === slots.length
          ? '، السنة الراتبة صُلّيت'
          : `، ${doneCount} من ${slots.length} رواتب`;

  // Due but shut is its own state: the cell says why instead of silently
  // refusing a tap. The correction opens again when the date turns it to أمس.
  const closedNote =
    day.isToday && !day.open[prayer]
      ? ' — فات وقتها، تُسجَّل قضاءً'
      : '';

  const label = `${name} — ${stateLabel}${rawatibLabel}${closedNote}`;

  const dots =
    slots.length > 0 ? (
      <span className="flex gap-1 mt-0.5" aria-hidden="true">
        {slots.map((slot) => (
          <span
            key={slot.type}
            className={`h-2 w-2 rounded-[2px] shrink-0 ${slot.done ? 'bg-[var(--success)]' : 'border border-[var(--text-secondary)]'}`}
          />
        ))}
      </span>
    ) : null;

  const mark = Icon ? <Icon size={16} className={visual.iconClass} aria-hidden="true" /> : null;

  if (!editable) {
    return (
      <span
        role="img"
        className={`h-12 md:h-16 rounded-xl flex flex-col items-center justify-center gap-1 ${visual.cell}`}
        aria-label={label}
        title={label}
      >
        {mark}
        {dots}
      </span>
    );
  }

  return (
    <button
      onClick={() => onEdit(day.date, prayer, status, `${day.isToday ? 'اليوم' : day.dayName} ${day.dayNumber}`)}
      aria-label={label}
      title={label}
      className={`h-12 md:h-16 rounded-xl flex flex-col items-center justify-center gap-1 ${visual.cell} ring-offset-1 hover:ring-2 hover:ring-primary-300 dark:hover:ring-primary-500 transition-shadow active:scale-95`}
    >
      {mark}
      {dots}
    </button>
  );
}

const AR_STATE: Record<PrayerStatus, string> = {
  ontime: 'تمت',
  late: 'قضاء',
  missed: 'ما صليتهاش',
};

const VISUALS: Record<
  PrayerStatus | 'unconfirmed',
  { cell: string; iconClass: string; icon: typeof Check | null }
> = {
  ontime: {
    cell: 'bg-[var(--primary-soft)]',
    iconClass: 'text-[var(--success)]',
    icon: Check,
  },
  late: {
    cell: 'bg-[var(--gold-soft)]',
    iconClass: 'text-[var(--gold-text)]',
    icon: Check,
  },
  missed: {
    cell: 'bg-[var(--surface-soft)]',
    iconClass: 'text-[var(--text-secondary)]',
    icon: null,
  },
  unconfirmed: {
    // Due but never logged. Empty on purpose — the reader may simply not have
    // opened the app, and a loud cross would be a lie about the prayer itself.
    cell: 'bg-[var(--surface-soft)] border border-dashed border-[var(--border)]',
    iconClass: 'text-[var(--text-secondary)]',
    icon: null,
  },
};

function Legend() {
  const items: { label: string; cls: string; glyph?: string }[] = [
    { label: 'تمت', cls: 'rounded bg-[var(--primary-soft)] text-[var(--success)]', glyph: '✓' },
    { label: 'قضاء', cls: 'rounded bg-[var(--gold-soft)] text-[var(--gold-text)]', glyph: '✓' },
    { label: 'ما صليتهاش', cls: 'rounded bg-[var(--surface-soft)]' },
    { label: 'بانتظار التسجيل', cls: 'rounded bg-[var(--surface-soft)] border border-dashed border-[var(--border)]' },
    { label: 'راتبة مسجّلة', cls: 'rounded-[2px] bg-[var(--success)]' },
    { label: 'راتبة لم تُسجَّل', cls: 'rounded-[2px] border border-[var(--text-secondary)]' },
  ];
  return (
    <div className="flex flex-wrap gap-x-3 gap-y-1 mt-4 pt-2.5 border-t border-primary-100 dark:border-primary-800/50">
      {items.map((i) => (
        <span key={i.label} className="inline-flex items-center gap-1.5 text-xs text-gray-500 dark:text-gray-400">
          <span className={`flex h-4 w-4 shrink-0 items-center justify-center font-bold leading-none ${i.cls}`}>
            {i.glyph ?? ''}
          </span>
          {i.label}
        </span>
      ))}
    </div>
  );
}
