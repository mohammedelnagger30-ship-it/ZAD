/**
 * Ayah highlight colours — the wash an ayah wears when it is marked with a colour,
 * distinct from the plain bookmark wash.
 *
 * A highlight is stored as a colour *id*, never a raw CSS value: the record stays
 * meaningful across themes (one id resolves to a light wash or a dark one from the
 * same `--hl-<id>` variable), survives a redesign of the palette, and reads as a
 * name in an export or a sync payload instead of `rgba(...)`. An unknown id
 * resolves to *no* highlight rather than throwing, because a record may outlive the
 * palette entry it named or arrive from another version of the app.
 */

export interface HighlightColor {
  /** Stable id persisted on the bookmark. */
  id: string;
  /** Label shown on the colour's swatch in the reader's «تمييز» row. */
  labelAr: string;
  /**
   * Solid fill for the picker's swatch — a wash (`--hl-<id>`) is right behind an
   * ayah but too faint to recognise as a button, so the choice is shown as a
   * definite colour and applied as a wash.
   */
  swatch: string;
}

/** The four washes the reader offers, in the order they are shown. */
export const HIGHLIGHT_COLORS: HighlightColor[] = [
  { id: 'green', labelAr: 'أخضر', swatch: '#2E7D32' },
  { id: 'red', labelAr: 'أحمر', swatch: '#C62828' },
  { id: 'yellow', labelAr: 'أصفر', swatch: '#F9A825' },
  { id: 'blue', labelAr: 'أزرق', swatch: '#1565C0' },
];

/**
 * Ids from the old gold-tinted palette. A bookmark stores an id, not a CSS value,
 * so an ayah saved before this palette change must still paint instead of losing
 * its colour on upgrade.
 */
const LEGACY_COLOR_IDS: Record<string, string> = {
  gold: 'yellow',
  rose: 'yellow',
  violet: 'blue',
};

/** Resolves a stored id (including an old one) to the id this build paints. */
export function resolveHighlightColorId(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined;
  if (HIGHLIGHT_COLORS.some((c) => c.id === value)) return value;
  const legacy = LEGACY_COLOR_IDS[value];
  return legacy && HIGHLIGHT_COLORS.some((c) => c.id === legacy) ? legacy : undefined;
}

/** True when `value` names a colour this build knows how to paint. */
export function isHighlightColor(value: unknown): value is string {
  return resolveHighlightColorId(value) !== undefined;
}

/** The palette entry an id names, or `undefined` for an unknown/absent id. */
export function getHighlightColor(colorId: string | undefined): HighlightColor | undefined {
  const id = resolveHighlightColorId(colorId);
  return id ? HIGHLIGHT_COLORS.find((c) => c.id === id) : undefined;
}

/**
 * The CSS colour to paint behind a marked ayah, or `undefined` when there is no
 * (valid) highlight — the caller then falls back to the default bookmark wash.
 */
export function highlightWash(colorId: string | undefined): string | undefined {
  const id = resolveHighlightColorId(colorId);
  return id ? `var(--hl-${id})` : undefined;
}
