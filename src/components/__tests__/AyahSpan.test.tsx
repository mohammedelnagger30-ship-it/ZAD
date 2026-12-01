import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { jest } from '@jest/globals';
import type { AyahText } from '@/data/quranText';

const { AyahSpan } = await import('@/components/quran/AyahSpan');

const AYAH: AyahText = {
  surahId: 1,
  ayahNumber: 1,
  text: 'بِسْمِ اللَّهِ الرَّحْمَٰنِ الرَّحِيمِ',
  juz: 1,
  page: 1,
};

describe('AyahSpan hidden text', () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(async () => {
    await act(async () => {
      root.unmount();
    });
    container.remove();
  });

  it('opens the ayah options when the hidden verse mask is tapped', async () => {
    const showChoice = jest.fn();
    const showTafsir = jest.fn();

    await act(async () => {
      root.render(
        <AyahSpan
          ayah={AYAH}
          isHifz
          bookmarked={false}
          hideText
          hideWordByWord={false}
          selected={false}
          activeAudio={false}
          onToggleBookmark={() => {}}
          onShowTafsir={showTafsir}
          onShowChoice={showChoice}
        />,
      );
    });

    const hiddenText = container.querySelector<HTMLElement>('.mushaf-ayah .mushaf-word--mask');
    expect(hiddenText).not.toBeNull();
    expect(hiddenText!.tagName).toBe('BUTTON');
    expect(container.querySelectorAll('.mushaf-word--mask')).toHaveLength(AYAH.text.split(' ').length);

    await act(async () => {
      hiddenText!.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });

    expect(showChoice).toHaveBeenCalledTimes(1);
    expect(showTafsir).not.toHaveBeenCalled();
  });

  it('keeps the ayah line non-interactive and puts its action on the medallion', async () => {
    const showChoice = jest.fn();

    await act(async () => {
      root.render(
        <AyahSpan
          ayah={AYAH}
          isHifz
          bookmarked={false}
          hideText={false}
          hideWordByWord={false}
          selected={false}
          activeAudio={false}
          onToggleBookmark={() => {}}
          onShowTafsir={() => {}}
          onShowChoice={showChoice}
        />,
      );
    });

    const line = container.querySelector<HTMLElement>('.mushaf-ayah')!;
    expect(line.getAttribute('role')).toBeNull();
    expect(line.hasAttribute('tabindex')).toBe(false);
    const mark = container.querySelector<HTMLButtonElement>('button.mushaf-ayah-mark--choice')!;
    expect(mark.getAttribute('aria-label')).toContain('خيارات الآية ١');
    expect(mark.textContent).toContain('۝١');
    expect(line.querySelectorAll('button').length).toBeGreaterThan(1);

    await act(async () => {
      mark.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });
    expect(showChoice).toHaveBeenCalledTimes(1);
  });
});
