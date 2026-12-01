import { useEffect, useRef, useState } from 'react';
import { Check, Clock, X, Calendar } from 'lucide-react';
import { Button } from '@/components/ui';
import { useDialogBehavior } from '@/hooks/useDialogBehavior';
import {
  PRAYER_LABELS_AR,
  type PrayerKey,
  type PrayerStatus,
} from '@/utils/prayer/prayerTracker';

interface PrayerStatusSheetProps {
  prayer: PrayerKey;
  /** e.g. `٤:٥٢ ص`. Shown as context so the right prayer is obvious. */
  timeLabel?: string;
  status: PrayerStatus | null;
  onPick: (status: PrayerStatus) => void;
  onClose: () => void;
  /** True when the record shown is for a day other than today. */
  isHistorical?: boolean;
  /**
   * A passed, still-unlogged prayer from today. Offers one quiet action that
   * saves `late` instead of asking the whole "did I pray it?" question again.
   */
  qada?: boolean;
  editable?: boolean;
  dateLabel?: string;
  /**
   * The rawatib attached to this prayer for the day being edited. Omitted or
   * empty = no rawatib context (e.g. العصر, which has none), and the section is
   * not rendered at all.
   */
  sunnahs?: { type: string; label: string; done: boolean }[];
  /** Records one rawatib slot for the same day as the sheet. */
  onToggleSunnah?: (type: string) => void;
}

const OPTIONS: { status: PrayerStatus; label: string; icon: typeof Check; variant: 'success' | 'warning' | 'error'; active: string }[] = [
  { status: 'ontime', label: 'صلّيتها في وقتها', icon: Check, variant: 'success', active: 'bg-success-500 text-gray-950 border-success-500' },
  { status: 'late', label: 'صلّتها قضاء', icon: Clock, variant: 'warning', active: 'bg-warning-500 text-gray-950 border-warning-500' },
  { status: 'missed', label: 'ما صليتهاش', icon: X, variant: 'error', active: 'bg-error-500 text-gray-950 border-error-500' },
];

/**
 * One place to answer "did I pray this?".
 *
 * This replaced three 24×24 icon buttons crammed into a 3-column tile on the home
 * screen. Measured, those were 576 px² against the 44×44 (1,936 px²) that a finger
 * reliably hits — and one of them was a grey ✕ sitting right next to a red ✕, so a
 * mistap was likely. Here every action is a full-width button with a text label, so
 * there is nothing to misread and nothing to miss.
 *
 * An answer is saved immediately, and within its day it stays editable: the
 * sheet keeps every option live so a mis-tap can be corrected on the spot —
 * «ما صليتهاش» chosen by accident used to be permanent and skewed a week of
 * statistics with no way back. Finality comes from the day, not the tap: once
 * today (and yesterday, the recordable window) closes, the record is read-only.
 */
export function PrayerStatusSheet({
  prayer,
  timeLabel,
  status,
  onPick,
  onClose,
  isHistorical,
  qada = false,
  editable = true,
  dateLabel,
  sunnahs = [],
  onToggleSunnah,
}: PrayerStatusSheetProps) {
  const [actionError, setActionError] = useState('');
  // Within a writable day every option stays live — the tap can be corrected.
  // Outside it (`editable === false`) nothing is, and the banner explains why.
  const canChange = editable;

  // The page behind a bottom sheet must not scroll with it.
  useEffect(() => {
    const previous = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = previous;
    };
  }, []);

  // One dialog contract for all of them: Escape, the Android back button, focus
  // in and back out, and Tab that cannot walk into the page underneath.
  const panelRef = useRef<HTMLDivElement>(null);
  useDialogBehavior(true, onClose, panelRef);

  const pick = async (value: PrayerStatus) => {
    setActionError('');
    try {
      await onPick(value);
    } catch (error) {
      setActionError(error instanceof Error ? error.message : 'تعذّر حفظ حالة الصلاة.');
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-black/50 flex items-end sm:items-center justify-center animate-fade-in"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        tabIndex={-1}
        aria-label={`تأكيد صلاة ${PRAYER_LABELS_AR[prayer]}`}
        className="flex w-full max-w-md flex-col md:max-w-lg max-h-[85dvh] overflow-hidden bg-white dark:bg-primary-900 rounded-t-3xl sm:rounded-3xl shadow-2xl animate-slide-up outline-none"
      >
        {/* Header stays put; only the answers and the rawatib list scroll. */}
        <div className="shrink-0 border-b border-[var(--border)]">
        <div className="flex items-start justify-between gap-3 p-5 pb-3">
          <div>
            <h2 className="text-xl font-bold text-primary-800 dark:text-primary-100">
              صلاة {PRAYER_LABELS_AR[prayer]}
            </h2>
            <p className="text-sm text-gray-500 dark:text-gray-400 mt-0.5">
              {isHistorical ? (
                <span className="inline-flex items-center gap-1">
                  <Calendar size={12} /> {dateLabel}
                </span>
              ) : qada ? (
                'فات وقتها — سجّلها قضاءً'
              ) : (
                'هل صليتها؟'
              )}
              {timeLabel && <span aria-hidden="true">&nbsp;·&nbsp;</span>}
              {timeLabel}
            </p>
          </div>
          <button
            onClick={onClose}
            aria-label="إغلاق"
            className="w-11 h-11 shrink-0 rounded-full bg-gray-100 dark:bg-primary-800 flex items-center justify-center text-gray-500 dark:text-primary-200 hover:bg-gray-200 dark:hover:bg-primary-700 transition-colors"
          >
            <X size={20} />
          </button>
        </div>

        {/* The three answers. Full width, 56px tall, icon + text — nothing to misread. */}
        {!editable && (
          <p className="mx-5 mb-3 rounded-xl bg-gray-100 px-3 py-2 text-sm text-gray-600 dark:bg-primary-800/50 dark:text-gray-300">
            يمكنك تسجيل صلوات اليوم وأمس فقط. هذا اليوم محفوظ للعرض ولا يمكن تعديله.
          </p>
        )}
        {editable && status && (
          <p
            aria-live="polite"
            className="mx-5 mb-3 rounded-xl bg-success-50 px-3 py-2 text-sm font-semibold text-success-700 dark:bg-success-900/20 dark:text-success-300"
          >
            تم التأكيد. غيّر اختيارك إذا كان خطأً — يُحفظ التصحيح فورًا.
          </p>
        )}
        {actionError && (
          <p role="alert" className="mx-5 mb-3 rounded-xl bg-error-50 px-3 py-2 text-sm text-error-700 dark:bg-error-900/20 dark:text-error-300">
            {actionError}
          </p>
        )}

        </div>

        <div className="min-h-0 flex-1 space-y-2.5 overflow-y-auto overscroll-contain px-5 pb-5 safe-bottom">
          {qada && editable && (
            <>
              <button
                onClick={() => void pick('late')}
                className="flex w-full min-h-14 items-center gap-3 rounded-2xl border-2 border-[var(--gold)] bg-[var(--gold-soft)] px-4 py-3 text-right transition-smooth active:scale-[0.99]"
              >
                <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[var(--surface)] text-[var(--gold-text)]">
                  <Clock size={20} aria-hidden="true" />
                </span>
                <span className="flex-1 font-semibold text-[var(--text)]">صلّيتها قضاء</span>
                <Check size={18} className="text-[var(--success)]" aria-hidden="true" />
              </button>
              <p className="text-sm leading-[1.9] text-[var(--text-secondary)]">
                سيُسجَّل قضاءً بضغطة واحدة. الأوقات ثابتة ولا تتغيّر بتسجيل القضاء.
              </p>
            </>
          )}
          {!qada && OPTIONS.map(({ status: value, label, icon: Icon, active }) => {
            const selected = status === value;
            return (
              <button
                key={value}
                onClick={() => void pick(value)}
                aria-pressed={selected}
                disabled={!canChange}
                className={`w-full min-h-14 px-4 py-3 rounded-2xl border-2 flex items-center gap-3 text-right transition-smooth active:scale-[0.99] ${
                  selected
                    ? active
                    : 'bg-gray-50 dark:bg-primary-800/40 border-transparent text-primary-800 dark:text-primary-100 hover:border-primary-200 dark:hover:border-primary-600'
                } disabled:cursor-not-allowed disabled:opacity-50`}
              >
                <span
                  className={`w-10 h-10 rounded-full flex items-center justify-center shrink-0 ${
                    selected ? 'bg-white/20' : 'bg-gray-100 dark:bg-primary-800'
                  }`}
                >
                  <Icon size={20} className={selected ? '' : 'text-gray-500 dark:text-primary-300'} />
                </span>
                <span className="flex-1 font-semibold">{label}</span>
                {selected && <Check size={18} />}
              </button>
            );
          })}

        {/* The rawatib owed with this prayer, recorded for the same day. A rawatib
            is its own record: saving the prayer locks its answer, never the
            sunnah attached to it. */}
        {editable && onToggleSunnah && sunnahs.length > 0 && (
          <div className="px-5 pt-4">
            <p className="text-xs font-bold text-gray-500 dark:text-gray-400">
              السنن الرواتب المرتبطة بصلاة {PRAYER_LABELS_AR[prayer]}
            </p>
            <div className="mt-2 space-y-2">
              {sunnahs.map((sunnah) => (
                <button
                  key={sunnah.type}
                  type="button"
                  onClick={() => onToggleSunnah(sunnah.type)}
                  aria-pressed={sunnah.done}
                  className={`flex w-full items-center justify-between gap-3 rounded-2xl px-4 py-3 text-right transition-all active:scale-[0.99] ${
                    sunnah.done
                      ? 'bg-success-50 text-success-700 dark:bg-success-900/20 dark:text-success-300 border-2 border-success-200 dark:border-success-800'
                      : 'bg-gray-50 text-gray-700 dark:bg-primary-800/40 dark:text-gray-200 border-2 border-gray-200 dark:border-gray-700 hover:border-primary-300 dark:hover:border-primary-600'
                  }`}
                >
                  <span className="flex-1 text-sm font-bold">{sunnah.label}</span>
                  <span
                    className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full border-2 transition-all ${
                      sunnah.done
                        ? 'border-success-500 bg-success-500 shadow-md'
                        : 'border-gray-300 dark:border-gray-600'
                    }`}
                  >
                    {sunnah.done && <Check size={14} className="text-white" />}
                  </span>
                </button>
              ))}
            </div>
          </div>
        )}

        <div className="px-5 pb-5 pt-3">
          <Button variant="ghost" size="md" fullWidth onClick={onClose}>
            {status ? 'إغلاق' : 'لاحقاً'}
          </Button>
        </div>
        </div>
      </div>
    </div>
  );
}
