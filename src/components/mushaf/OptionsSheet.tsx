import type { RefObject } from 'react';
import { Sheet } from '@/components/mushaf/Sheet';
import {
  PAPERS,
  ORIENTATIONS,
  DEFAULT_PREFS,
  type MushafPrefs,
  type MushafResolvedPaper,
  type Orientation,
} from '@/components/mushaf/readerConfig';
import { toArabicNumber } from '@/data/surahs';
import { ToggleRow } from '@/components/ui';

/**
 * How the mushaf is read: which way the sheets turn, which of the four papers it
 * is printed on, and the three knobs over the page itself. Every control writes
 * through the reader’s own `updatePrefs` — one writer keeps the saved preferences,
 * the page and the chrome agreeing — and orientation goes through
 * `onOrientationChange` because swapping the stack back on has work to do that a
 * preference write alone cannot see.
 */
export interface OptionsSheetProps {
  open: boolean;
  onClose: () => void;
  panelRef: RefObject<HTMLDivElement>;
  prefs: MushafPrefs;
  resolvedPaper: MushafResolvedPaper;
  updatePrefs: (patch: Partial<MushafPrefs>) => void;
  onOrientationChange: (next: Orientation) => void;
}

export function OptionsSheet({ open, onClose, panelRef, prefs, resolvedPaper, updatePrefs, onOrientationChange }: OptionsSheetProps) {
  const activeOrientation = ORIENTATIONS.find((o) => o.id === prefs.orientation) ?? ORIENTATIONS[0];
  const activePaper = PAPERS.find((p) => p.id === prefs.paper) ?? PAPERS[0];

  return (
    <Sheet
      open={open}
      title="خيارات القراءة"
      onClose={onClose}
      panelRef={panelRef}
      darkSurface={resolvedPaper === 'night'}
    >
      <section className="mushaf-section">
        <p className="mushaf-section__title">التنقّل</p>
        <div className="mushaf-seg">
          {ORIENTATIONS.map(({ id, label, Icon }) => (
            <button
              key={id}
              className="mushaf-seg__item"
              aria-pressed={prefs.orientation === id}
              onClick={() => onOrientationChange(id)}
            >
              <Icon size={18} aria-hidden="true" />
              <span>{label}</span>
            </button>
          ))}
        </div>
        <p className="mushaf-hint">{activeOrientation.hint}</p>
      </section>

      <section className="mushaf-section">
        <p className="mushaf-section__title">الورق</p>
        <div className="mushaf-paper-grid" role="group" aria-label="لون ورق المصحف">
          {PAPERS.map(({ id, label }) => (
            <button
              key={id}
              type="button"
              className="mushaf-paper"
              aria-pressed={prefs.paper === id}
              onClick={() => updatePrefs({ paper: id })}
            >
              <span
                className={`mushaf-paper__swatch mushaf-paper__swatch--${id}`}
                aria-hidden="true"
              />
              <span className="mushaf-paper__label">{label}</span>
            </button>
          ))}
        </div>
        <p className="mushaf-hint">{activePaper.hint}</p>
      </section>

      <section className="mushaf-section">
        <p className="mushaf-section__title">القراءة</p>
        <ToggleRow
          label="تلوين أحكام التجويد"
          description="إبراز هادئ لأحكام التجويد في نص المصحف"
          value={prefs.tajweed}
          onChange={(value) => updatePrefs({ tajweed: value })}
        />
        <ToggleRow
          label="إظهار الكلمات ذات المعنى"
          description="تسطير نقطي رفيع باللون الثانوي للكلمات التي لها معنى"
          value={prefs.showWordMeanings}
          onChange={(value) => updatePrefs({ showWordMeanings: value })}
        />
        <div className="mushaf-fields">
          <label className="mushaf-field">
            <span className="mushaf-field__label">
              تباعد السطور
              <span className="mushaf-field__value">{toArabicNumber(Math.round(prefs.lineSpacing * 100))}٪</span>
            </span>
            <input
              className="mushaf-range"
              type="range"
              min={0.9}
              max={1.35}
              step={0.05}
              value={prefs.lineSpacing}
              onChange={(event) => updatePrefs({ lineSpacing: Number(event.target.value) })}
            />
          </label>

          <label className="mushaf-field">
            <span className="mushaf-field__label">
              مسافة الكلمات
              <span className="mushaf-field__value">{toArabicNumber(Math.round(100 + prefs.wordSpacing * 200))}٪</span>
            </span>
            <input
              className="mushaf-range"
              type="range"
              min={-0.06}
              max={0.14}
              step={0.01}
              value={prefs.wordSpacing}
              onChange={(event) => updatePrefs({ wordSpacing: Number(event.target.value) })}
            />
          </label>
        </div>

        <button className="mushaf-reset" onClick={() => updatePrefs(DEFAULT_PREFS)}>
          إعادة الضبط
        </button>
      </section>
    </Sheet>
  );
}
