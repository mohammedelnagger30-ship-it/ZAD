import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { jest } from '@jest/globals';
import { FontSection } from '@/components/settings/FontSection';
import { DEFAULT_SETTINGS } from '@/db/database';

describe('FontSection reading levels', () => {
  let container: HTMLDivElement;
  let root: Root;
  let save: ReturnType<typeof jest.fn>;

  beforeEach(() => {
    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
    save = jest.fn();
  });

  afterEach(async () => {
    await act(async () => root.unmount());
    container.remove();
  });

  const render = async (hadithFontSize: 'small' | 'medium' | 'large' = 'medium') => {
    await act(async () => {
      root.render(
        <FontSection
          settings={{ ...DEFAULT_SETTINGS, fontSize: 32, hadithFontSize }}
          onSaveSettings={save}
        />,
      );
    });
  };

  const group = (label: string) =>
    Array.from(container.querySelectorAll('[role="group"]')).find(
      (item) => item.getAttribute('aria-label') === label,
    );

  it('offers three pressed-state Quran levels', async () => {
    await render();
    const quran = group('مستوى خط المصحف');
    expect(quran).toBeDefined();
    const levels = Array.from(quran!.querySelectorAll('button'));
    expect(levels).toHaveLength(3);
    expect(levels.map((item) => item.textContent)).toEqual(['صغير', 'متوسط', 'كبير']);
    expect(levels.filter((item) => item.getAttribute('aria-pressed') === 'true')).toHaveLength(1);
  });

  it('saves a named hadith level immediately', async () => {
    await render();
    const hadith = group('مستوى خط الأحاديث');
    const large = Array.from(hadith!.querySelectorAll('button')).find(
      (item) => item.textContent === 'كبير',
    );
    await act(async () => large!.click());
    expect(save).toHaveBeenCalledWith({ hadithFontSize: 'large' });

    // The settings screen owns the value; once it writes the new level back,
    // the pressed state follows it for screen readers and sighted readers alike.
    await render('large');
    const updated = Array.from(group('مستوى خط الأحاديث')!.querySelectorAll('button')).find(
      (item) => item.textContent === 'كبير',
    );
    expect(updated!.getAttribute('aria-pressed')).toBe('true');
  });
});
