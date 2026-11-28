import { describe, it, expect } from '@jest/globals';
import {
  HIGHLIGHT_COLORS,
  isHighlightColor,
  getHighlightColor,
  highlightWash,
} from '@/utils/quran/ayahHighlights';

describe('HIGHLIGHT_COLORS', () => {
  it('offers green, red, yellow and blue', () => {
    expect(HIGHLIGHT_COLORS.map((c) => c.id)).toEqual(['green', 'red', 'yellow', 'blue']);
    expect(HIGHLIGHT_COLORS.map((c) => c.labelAr)).toEqual(['أخضر', 'أحمر', 'أصفر', 'أزرق']);
  });

  it('has unique ids', () => {
    const ids = HIGHLIGHT_COLORS.map((c) => c.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('gives every colour a label and a solid swatch', () => {
    for (const c of HIGHLIGHT_COLORS) {
      expect(c.labelAr.length).toBeGreaterThan(0);
      expect(c.swatch).toMatch(/^#[0-9a-f]{6}$/i);
    }
  });

  it('labels each colour in Arabic', () => {
    for (const c of HIGHLIGHT_COLORS) {
      expect(c.labelAr).toMatch(/[\u0600-\u06FF]/);
    }
  });
});

describe('isHighlightColor', () => {
  it('accepts every palette id', () => {
    for (const c of HIGHLIGHT_COLORS) expect(isHighlightColor(c.id)).toBe(true);
  });

  it('accepts the ids saved by the old palette', () => {
    for (const id of ['gold', 'rose', 'violet']) expect(isHighlightColor(id)).toBe(true);
  });

  it('rejects anything not in the palette', () => {
    expect(isHighlightColor('chartreuse')).toBe(false);
    expect(isHighlightColor('')).toBe(false);
    expect(isHighlightColor(undefined)).toBe(false);
    expect(isHighlightColor(null)).toBe(false);
    expect(isHighlightColor(42)).toBe(false);
  });
});

describe('getHighlightColor', () => {
  it('returns the palette entry for a known id', () => {
    expect(getHighlightColor('yellow')?.labelAr).toBe('أصفر');
  });

  it('maps an old gold id onto its new colour', () => {
    expect(getHighlightColor('gold')?.id).toBe('yellow');
    expect(getHighlightColor('gold')?.labelAr).toBe('أصفر');
  });

  it('returns undefined for unknown or absent ids', () => {
    expect(getHighlightColor('nope')).toBeUndefined();
    expect(getHighlightColor(undefined)).toBeUndefined();
  });
});

describe('highlightWash', () => {
  it('resolves a known id to its theme variable', () => {
    expect(highlightWash('green')).toBe('var(--hl-green)');
    expect(highlightWash('blue')).toBe('var(--hl-blue)');
  });

  it('paints an old id with the new palette instead of dropping it', () => {
    expect(highlightWash('gold')).toBe('var(--hl-yellow)');
    expect(highlightWash('rose')).toBe('var(--hl-yellow)');
    expect(highlightWash('violet')).toBe('var(--hl-blue)');
  });

  it('resolves nothing for an unknown id, so the caller falls back', () => {
    expect(highlightWash('chartreuse')).toBeUndefined();
    expect(highlightWash(undefined)).toBeUndefined();
    expect(highlightWash('')).toBeUndefined();
  });
});
