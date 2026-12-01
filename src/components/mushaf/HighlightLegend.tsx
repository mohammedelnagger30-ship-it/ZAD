import { HIGHLIGHT_COLORS } from '@/utils/quran/ayahHighlights';

/**
 * The one key for the four ayah colours. The palette has no memorisation states —
 * a colour is just a mark, and the note carries the reason — so the legend names
 * only the colour and repeats the glyph printed inside its swatch.
 */
export function HighlightLegend({ className = '' }: { className?: string }) {
  return (
    <div className={`mushaf-highlight-legend ${className}`} role="group" aria-label="دليل ألوان حفظ الآية">
      {HIGHLIGHT_COLORS.map((color) => (
        <span className="mushaf-highlight-legend__item" key={color.id}>
          <span
            className="mushaf-highlight-legend__dot"
            style={{ background: color.swatch, color: color.glyphColor }}
            aria-hidden="true"
          >
            {color.symbol}
          </span>
          <span>{color.labelAr}</span>
        </span>
      ))}
    </div>
  );
}
