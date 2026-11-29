import type { RefObject } from 'react';
import { Pause, Play, RotateCcw, SkipForward, Square } from 'lucide-react';
import { LtrValue } from '@/components/LtrValue';
import { Sheet } from '@/components/mushaf/Sheet';
import { VOICE_RATE_LABELS, VOICE_RATES } from '@/components/mushaf/voiceRateOptions';
import { AUDIO_RECITERS } from '@/data/audioReciters';
import { getSurah, toArabicNumber } from '@/data/surahs';
import { getAyah } from '@/data/quranText';
import { formatClock } from '@/utils/formatClock';

interface AyahVoicePlayerSheetProps {
  open: boolean;
  ayah: { surahId: number; ayahNumber: number } | null;
  playing: boolean;
  phase: 'idle' | 'loading' | 'ready' | 'error';
  time: { current: number; duration: number };
  rate: number;
  reciterId: string;
  nextDisabled?: boolean;
  panelRef: RefObject<HTMLDivElement>;
  onClose: () => void;
  onToggle: () => void;
  onReplay: () => void;
  onNext: () => void;
  onStop: () => void;
  onRate: (rate: number) => void;
  onReciterChange: (reciterId: string) => void;
}

/**
 * The expanded face of the ayah voice dock. The dock stays the transport while
 * reading; this sheet is what the dock's expand button opens when a listener
 * wants the player itself — the same audio, with a readable needle and the
 * same four controls at a calmer size.
 */
export function AyahVoicePlayerSheet({
  open,
  ayah,
  playing,
  phase,
  time,
  rate,
  reciterId,
  nextDisabled = false,
  panelRef,
  onClose,
  onToggle,
  onReplay,
  onNext,
  onStop,
  onRate,
  onReciterChange,
}: AyahVoicePlayerSheetProps) {
  const rateIndex = Math.max(
    0,
    VOICE_RATES.findIndex((option) => Math.abs(option - rate) < 0.001),
  );
  const rateLabel = VOICE_RATE_LABELS[rateIndex];
  const nextRate = VOICE_RATES[(rateIndex + 1) % VOICE_RATES.length];
  const percent =
    time.duration > 0 ? Math.min(100, Math.max(0, (time.current / time.duration) * 100)) : 0;
  const ayahText = ayah ? getAyah(ayah.surahId, ayah.ayahNumber)?.text : undefined;
  const status =
    phase === 'loading'
      ? 'جارٍ تجهيز التلاوة…'
      : phase === 'error'
        ? 'تعذّر التشغيل — اضغط للمحاولة مجددًا'
        : playing
          ? 'تُتلى الآن'
          : 'متوقف مؤقتاً';
  const ayahLabel = ayah
    ? `${getSurah(ayah.surahId)?.name ?? ''} · الآية ${toArabicNumber(ayah.ayahNumber)}`
    : 'تلاوة قرآنية';

  return (
    <Sheet open={open && !!ayah} title="مشغل التلاوة" onClose={onClose} panelRef={panelRef}>
      <div className="space-y-4 p-1">
        <div className="rounded-2xl border border-[var(--border)] bg-[var(--surface-soft)] p-4 text-center">
          <div className="flex items-center justify-between gap-2 text-[0.6875rem] text-[var(--text-secondary)]">
            <span className="truncate font-bold text-[var(--text)]">{ayahLabel}</span>
            <span className="shrink-0">السرعة: {rateLabel}</span>
          </div>
          <p className="app-voice-dock__ayah-text mt-3" dir="rtl">
            {ayahText ?? 'نص الآية غير متاح حالياً.'}
            {ayah && (
              <span className="app-voice-dock__ayah-sign" aria-hidden="true">
                ۝{toArabicNumber(ayah.ayahNumber)}
              </span>
            )}
          </p>
          <p aria-live="polite" className="mt-2 text-xs text-[var(--text-secondary)]">
            {status}
          </p>
          <div
            role="progressbar"
            aria-label="موضع التلاوة"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={Math.round(percent)}
            aria-valuetext={`${formatClock(time.current * 1000)} من ${formatClock(time.duration * 1000)}`}
            className="mt-3 h-1.5 overflow-hidden rounded-full bg-[var(--border)]"
          >
            <div className="h-full bg-[var(--primary)]" style={{ width: `${percent}%` }} />
          </div>
          <div className="mt-1 flex items-center justify-between text-[0.6875rem] text-[var(--text-secondary)]">
            <LtrValue>{formatClock(time.current * 1000)}</LtrValue>
            <LtrValue>{formatClock(time.duration * 1000)}</LtrValue>
          </div>
        </div>

        <label className="block space-y-1">
          <span className="text-xs font-semibold text-[var(--text-secondary)]">القارئ</span>
          <select
            className="app-field"
            value={reciterId}
            onChange={(event) => onReciterChange(event.target.value)}
            aria-label="اختيار القارئ"
          >
            {AUDIO_RECITERS.map((reciter) => (
              <option key={reciter.id} value={reciter.id}>
                {reciter.name}
              </option>
            ))}
          </select>
        </label>

        <div className="flex items-center justify-center gap-1.5">
          <button
            type="button"
            className="app-voice-dock__control"
            onClick={() => onRate(nextRate)}
            aria-label={`تغيير سرعة التلاوة، الحالية ${rateLabel}`}
            title="سرعة التلاوة"
          >
            <LtrValue>{rateLabel}</LtrValue>
          </button>
          <button
            type="button"
            className="app-voice-dock__control"
            onClick={onReplay}
            aria-label="إعادة الآية"
            title="إعادة الآية"
          >
            <RotateCcw size={18} aria-hidden="true" />
          </button>
          <button
            type="button"
            className="app-voice-dock__play mushaf-mini-play"
            onClick={onToggle}
            aria-label={playing ? 'إيقاف التلاوة مؤقتاً' : 'متابعة التلاوة'}
            title={playing ? 'إيقاف مؤقت' : 'تشغيل'}
          >
            {playing ? (
              <Pause size={20} aria-hidden="true" />
            ) : (
              <Play size={20} aria-hidden="true" />
            )}
          </button>
          <button
            type="button"
            className="app-voice-dock__control"
            onClick={onNext}
            disabled={nextDisabled}
            aria-label="الآية التالية"
            title={nextDisabled ? 'لا توجد آية تالية في هذه السورة' : 'الآية التالية'}
          >
            <SkipForward size={18} aria-hidden="true" />
          </button>
          <button
            type="button"
            className="app-voice-dock__control"
            onClick={onStop}
            aria-label="إيقاف التلاوة وإغلاق المشغل"
            title="إيقاف"
          >
            <Square size={17} aria-hidden="true" />
          </button>
        </div>
      </div>
    </Sheet>
  );
}
