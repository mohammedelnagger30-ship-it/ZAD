/**
 * The small switches and the colour key gained names in this phase. A switch
 * has to say its state to a screen reader without asking the reader to infer it
 * from a tint, and a colour has to stay a colour — the palette never carried a
 * memorisation state, so neither the key nor the swatch may claim one.
 */
import { act, useState, type ReactNode } from 'react';
import { createRoot, type Root } from 'react-dom/client';

import { HifzControls } from '@/components/quran/HifzControls';
import { HighlightLegend } from '@/components/mushaf/HighlightLegend';
import { HIGHLIGHT_COLORS, highlightAriaLabel } from '@/utils/quran/ayahHighlights';
import type { SurahMeta } from '@/data/surahs';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const SURAH: SurahMeta = {
  id: 1,
  name: 'الفاتحة',
  nameLatin: 'Al-Fatihah',
  englishName: 'The Opening',
  ayahCount: 7,
  revelationType: 'meccan',
  juzStart: 1,
  pageStart: 1,
  printedPageStart: 1,
};

function mount(node: ReactNode): { container: HTMLDivElement; root: Root } {
  const container = document.createElement('div');
  document.body.appendChild(container);
  const root = createRoot(container);
  act(() => root.render(node));
  return { container, root };
}

function unmount({ container, root }: { container: HTMLDivElement; root: Root }) {
  act(() => root.unmount());
  container.remove();
}

describe('hifz hide switches', () => {
  const controls = (overrides: Partial<Parameters<typeof HifzControls>[0]> = {}) => (
    <HifzControls
      isHifz
      selectedSurah={SURAH}
      fromAyah={1}
      setFromAyah={() => {}}
      toAyah={7}
      setToAyah={() => {}}
      hideText={false}
      setHideText={() => {}}
      hideWordByWord
      setHideWordByWord={() => {}}
      onStartTest={() => {}}
      {...overrides}
    />
  );

  it('names both states and exposes aria-pressed', () => {
    const tree = mount(controls());
    try {
      const off = tree.container.querySelector<HTMLButtonElement>('button[aria-label="إخفاء النص"]');
      const on = tree.container.querySelector<HTMLButtonElement>(
        'button[aria-label="كلمة بكلمة مخفية"]',
      );
      expect(off?.getAttribute('aria-pressed')).toBe('false');
      expect(on?.getAttribute('aria-pressed')).toBe('true');
      expect(off?.textContent).toContain('إخفاء النص');
      expect(on?.textContent).toContain('كلمة بكلمة مخفية');
    } finally {
      unmount(tree);
    }
  });

  it('uses the primary soft wash only when active, and no gold border', () => {
    const tree = mount(controls());
    try {
      const off = tree.container.querySelector<HTMLButtonElement>('button[aria-label="إخفاء النص"]');
      const on = tree.container.querySelector<HTMLButtonElement>(
        'button[aria-label="كلمة بكلمة مخفية"]',
      );
      expect(off?.className).toContain('bg-[var(--surface)]');
      expect(on?.className).toContain('bg-[var(--primary-soft)]');
      expect(tree.container.innerHTML).not.toMatch(/border-gold|bg-gold/);
      for (const button of tree.container.querySelectorAll('button')) {
        expect(button.getAttribute('type')).toBe('button');
      }
    } finally {
      unmount(tree);
    }
  });

  it('gives both ayah fields numeric input, surah caps and 44px Arabic steppers', () => {
    const tree = mount(controls());
    try {
      const from = tree.container.querySelector<HTMLInputElement>('#hifz-from');
      const to = tree.container.querySelector<HTMLInputElement>('#hifz-to');
      expect(from?.getAttribute('inputmode')).toBe('numeric');
      expect(from?.getAttribute('min')).toBe('1');
      expect(from?.getAttribute('max')).toBe(String(SURAH.ayahCount));
      expect(to?.getAttribute('inputmode')).toBe('numeric');
      expect(to?.getAttribute('min')).toBe('1');
      expect(to?.getAttribute('max')).toBe(String(SURAH.ayahCount));

      for (const label of [
        'إنقاص آية البداية',
        'زيادة آية البداية',
        'إنقاص آية النهاية',
        'زيادة آية النهاية',
      ]) {
        const stepper = tree.container.querySelector<HTMLButtonElement>(`button[aria-label="${label}"]`);
        expect(stepper).not.toBeNull();
        expect(stepper!.getAttribute('title')).toBe(label);
        expect(stepper!.className).toContain('h-11');
        expect(stepper!.className).toContain('w-11');
        expect(stepper!.textContent).toMatch(/^أ[+-]$/);
      }
    } finally {
      unmount(tree);
    }
  });

  it('shows an Arabic range error instead of silently accepting a bad ayah', () => {
    const tree = mount(controls());
    try {
      const from = tree.container.querySelector<HTMLInputElement>('#hifz-from')!;
      act(() => {
        const setValue = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;
        setValue.call(from, '9');
        from.dispatchEvent(new Event('input', { bubbles: true }));
      });
      const alert = tree.container.querySelector('[role="alert"]');
      expect(alert?.textContent).toContain('أدخل رقم آية بين ١ و٧');
      expect(from.getAttribute('aria-invalid')).toBe('true');
    } finally {
      unmount(tree);
    }
  });

  it('collapses after the first change and summarises the range and hidden text', () => {
    function Host() {
      const [hidden, setHidden] = useState(false);
      return controls({ hideText: hidden, setHideText: setHidden });
    }
    const tree = mount(<Host />);
    try {
      const toggle = tree.container.querySelector<HTMLButtonElement>('button[aria-label="إخفاء النص"]')!;
      act(() => toggle.dispatchEvent(new MouseEvent('click', { bubbles: true })));
      const header = tree.container.querySelector<HTMLButtonElement>('button[aria-expanded]')!;
      act(() => header.dispatchEvent(new MouseEvent('click', { bubbles: true })));
      expect(header.getAttribute('aria-expanded')).toBe('false');
      expect(header.textContent).toContain('من آية ١ إلى ٧');
      expect(header.textContent).toContain('إخفاء النص');
    } finally {
      unmount(tree);
    }
  });
});

describe('the highlight key', () => {
  it('names only colours, with no memorisation states', () => {
    const tree = mount(<HighlightLegend />);
    try {
      const legend = tree.container.querySelector('[role="group"]');
      expect(legend?.getAttribute('aria-label')).toBe('دليل ألوان حفظ الآية');
      const text = legend?.textContent ?? '';
      for (const color of HIGHLIGHT_COLORS) expect(text).toContain(color.labelAr);
      for (const state of ['محفوظ', 'مراجعة', 'صعب', 'جديد']) expect(text).not.toContain(state);
    } finally {
      unmount(tree);
    }
  });

  it('gives every swatch an Arabic label that carries its symbol', () => {
    for (const color of HIGHLIGHT_COLORS) {
      const label = highlightAriaLabel(color);
      expect(label).toContain(color.labelAr);
      expect(label).toContain(color.symbol);
      expect(label).toMatch(/[\u0600-\u06FF]/);
    }
    expect(new Set(HIGHLIGHT_COLORS.map((c) => c.symbol)).size).toBe(HIGHLIGHT_COLORS.length);
  });

  it('keeps the glyph on its swatch at 3:1 or better', () => {
    const luminance = (hex: string) => {
      const channels = [1, 3, 5].map((at) => parseInt(hex.slice(at, at + 2), 16) / 255);
      const linear = channels.map((c) =>
        c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4,
      );
      return linear[0] * 0.2126 + linear[1] * 0.7152 + linear[2] * 0.0722;
    };
    for (const color of HIGHLIGHT_COLORS) {
      const a = luminance(color.swatch);
      const b = luminance(color.glyphColor);
      const ratio = (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
      expect(ratio).toBeGreaterThanOrEqual(3);
    }
  });
});
