import { useState } from 'react';
import { Brain, Check, ChevronDown, EyeOff, Layers } from 'lucide-react';
import { Card } from '@/components/ui';
import { type SurahMeta, toArabicNumber } from '@/data/surahs';

interface HifzControlsProps {
  isHifz: boolean;
  selectedSurah: SurahMeta;
  fromAyah: number;
  setFromAyah: (ayah: number) => void;
  toAyah: number | null;
  setToAyah: (ayah: number) => void;
  hideText: boolean;
  setHideText: (hide: boolean) => void;
  hideWordByWord: boolean;
  setHideWordByWord: (hide: boolean) => void;
  /** Opens the hifz self-test quiz for the selected ayah range. */
  onStartTest: () => void;
}

/**
 * The two hiding switches say what they do with a check on the active one and
 * an eye-off on the inactive one. `aria-pressed` carries the same state to a
 * screen reader; the colour alone never has to.
 */
function HideToggle({
  active,
  onToggle,
  label,
  offLabel,
}: {
  active: boolean;
  onToggle: () => void;
  label: string;
  offLabel: string;
}) {
  return (
    <button
      type="button"
      onClick={onToggle}
      aria-pressed={active}
      aria-label={active ? label : offLabel}
      className={`flex min-h-11 flex-1 items-center justify-center gap-1.5 rounded-lg px-2 py-2 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--primary)] md:max-w-md ${
        active
          ? 'bg-[var(--primary-soft)] text-[var(--primary)]'
          : 'bg-[var(--surface)] text-[var(--text-secondary)]'
      }`}
    >
      {active ? <Check size={16} aria-hidden="true" /> : <EyeOff size={16} aria-hidden="true" />}
      <span>{active ? label : offLabel}</span>
    </button>
  );
}

/** A 44px stepper: the Arabic «أ» says the step is one ayah. */
function AyahStepper({
  sign,
  label,
  onClick,
  disabled,
}: {
  sign: '+' | '-';
  label: string;
  onClick: () => void;
  disabled: boolean;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      aria-label={label}
      title={label}
      className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-lg border border-[var(--border)] bg-[var(--surface)] text-sm font-bold text-[var(--primary-dark)] transition-colors hover:bg-[var(--primary-soft)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--primary)] disabled:cursor-not-allowed disabled:opacity-45"
    >
      أ{sign}
    </button>
  );
}

export function HifzControls({
  isHifz,
  selectedSurah,
  fromAyah,
  setFromAyah,
  toAyah,
  setToAyah,
  hideText,
  setHideText,
  hideWordByWord,
  setHideWordByWord,
  onStartTest,
}: HifzControlsProps) {
  const [expanded, setExpanded] = useState(true);
  const [configured, setConfigured] = useState(false);
  const [rangeError, setRangeError] = useState('');

  const max = selectedSurah.ayahCount;
  const effectiveTo = toAyah ?? max;
  const clamp = (value: number) => Math.min(Math.max(value, 1), max);

  const changeFrom = (raw: number) => {
    setConfigured(true);
    if (!Number.isInteger(raw) || raw < 1 || raw > max) {
      setRangeError(`أدخل رقم آية بين ١ و${toArabicNumber(max)}.`);
    } else if (raw > effectiveTo) {
      setRangeError('آية البداية لا يجوز أن تتجاوز آية النهاية.');
    } else {
      setRangeError('');
    }
    const next = clamp(raw || 1);
    if (next > effectiveTo) setToAyah(next);
    setFromAyah(next);
  };

  const changeTo = (raw: number) => {
    setConfigured(true);
    if (!Number.isInteger(raw) || raw < 1 || raw > max) {
      setRangeError(`أدخل رقم آية بين ١ و${toArabicNumber(max)}.`);
    } else if (raw < fromAyah) {
      setRangeError('آية النهاية لا يجوز أن تسبق آية البداية.');
    } else {
      setRangeError('');
    }
    const next = clamp(raw || max);
    if (next < fromAyah) setFromAyah(next);
    setToAyah(next);
  };

  const hidden = [
    hideText ? 'إخفاء النص' : null,
    hideWordByWord ? 'إخفاء كلمة بكلمة' : null,
  ]
    .filter(Boolean)
    .join(' · ');
  const summary = `من آية ${toArabicNumber(fromAyah)} إلى ${toArabicNumber(effectiveTo)} · ${hidden || 'النص ظاهر'}`;

  if (!isHifz) return null;

  return (
    <Card>
      <button
        type="button"
        onClick={() => setExpanded(!expanded)}
        aria-expanded={expanded}
        aria-controls="hifz-options-body"
        className="flex w-full items-center justify-between gap-2 rounded-lg py-1 text-right focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--primary)]"
      >
        <span className="flex min-w-0 items-center gap-2">
          <Layers size={18} className="shrink-0 text-[var(--primary)]" aria-hidden="true" />
          <span className="truncate text-sm font-semibold text-[var(--text)]">
            {configured && !expanded ? summary : 'خيارات الحفظ'}
          </span>
        </span>
        <ChevronDown
          size={18}
          aria-hidden="true"
          className={`shrink-0 text-[var(--text-secondary)] transition-transform ${expanded ? 'rotate-180' : ''}`}
        />
      </button>

      {expanded && (
        <div id="hifz-options-body" className="space-y-3 pt-3">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-2">
            <label htmlFor="hifz-from" className="text-xs text-[var(--text-secondary)]">
              من آية:
            </label>
            <AyahStepper
              sign="-"
              label="إنقاص آية البداية"
              disabled={fromAyah <= 1}
              onClick={() => changeFrom(fromAyah - 1)}
            />
            <input
              id="hifz-from"
              type="number"
              inputMode="numeric"
              min={1}
              max={max}
              step={1}
              value={fromAyah}
              onChange={(event) => changeFrom(Number(event.target.value))}
              aria-invalid={!!rangeError}
              aria-describedby={rangeError ? 'hifz-range-error' : undefined}
              className="app-field w-20 px-2 text-center"
            />
            <AyahStepper
              sign="+"
              label="زيادة آية البداية"
              disabled={fromAyah >= max}
              onClick={() => changeFrom(fromAyah + 1)}
            />
            <label htmlFor="hifz-to" className="text-xs text-[var(--text-secondary)]">
              إلى:
            </label>
            <AyahStepper
              sign="-"
              label="إنقاص آية النهاية"
              disabled={effectiveTo <= 1}
              onClick={() => changeTo(effectiveTo - 1)}
            />
            <input
              id="hifz-to"
              type="number"
              inputMode="numeric"
              min={fromAyah}
              max={max}
              step={1}
              value={effectiveTo}
              onChange={(event) => changeTo(Number(event.target.value))}
              aria-invalid={!!rangeError}
              aria-describedby={rangeError ? 'hifz-range-error' : undefined}
              className="app-field w-20 px-2 text-center"
            />
            <AyahStepper
              sign="+"
              label="زيادة آية النهاية"
              disabled={effectiveTo >= max}
              onClick={() => changeTo(effectiveTo + 1)}
            />
          </div>
          {rangeError && (
            <p id="hifz-range-error" role="alert" className="text-xs font-medium text-[var(--danger)]">
              {rangeError}
            </p>
          )}

          <div className="flex gap-2">
            <HideToggle
              active={hideText}
              onToggle={() => {
                setConfigured(true);
                setHideText(!hideText);
              }}
              label="النص مخفي"
              offLabel="إخفاء النص"
            />
            <HideToggle
              active={hideWordByWord}
              onToggle={() => {
                setConfigured(true);
                setHideWordByWord(!hideWordByWord);
              }}
              label="كلمة بكلمة مخفية"
              offLabel="إخفاء كلمة بكلمة"
            />
          </div>

          {/* The self-test asks instead of showing. Its result feeds the review
              schedule, so the button is the portion's review entry point. */}
          <button
            type="button"
            onClick={() => {
              setConfigured(true);
              setExpanded(false);
              onStartTest();
            }}
            className="flex w-full min-h-11 items-center justify-center gap-2 rounded-xl bg-[var(--primary)] py-2.5 text-sm font-bold text-[var(--text-on-primary)] transition-colors hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--primary)] md:max-w-md"
          >
            <Brain size={17} aria-hidden="true" />
            اختبر حفظي للنطاق المحدد
          </button>
        </div>
      )}
    </Card>
  );
}
