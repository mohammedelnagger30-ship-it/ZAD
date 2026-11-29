/**
 * The tafsir step announces a download only when a download actually happened.
 * It used to say «تم التحميل» on every open, which told the reader a lie and
 * drowned out the real failure message. These tests hold the two states apart.
 */
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { jest } from '@jest/globals';

const EDITION = {
  id: 'mock-tafsir',
  titleAr: 'التفسير الميسّر',
  authorAr: 'نخبة من العلماء',
  blurb: 'تفسير مختصر',
  slug: 'mock',
  ayahs: 6236,
  surahs: 114,
  totalBytes: 1024,
  surahBytes: [0, 512, 512],
};

const getAyahTafsirMock = jest.fn<() => Promise<string | null>>();
const ensureSurahTafsirMock = jest.fn<(...args: unknown[]) => Promise<void>>();
const installedState: { value: { tafsir: Record<string, Set<number>> } } = {
  value: { tafsir: {} },
};

jest.unstable_mockModule('@/data/tafsir', () => ({
  DEFAULT_TAFSIR_ID: EDITION.id,
  TAFSIR_EDITIONS: [EDITION],
  getTafsirEdition: (id: string) => (id === EDITION.id ? EDITION : undefined),
  formatBytes: (bytes: number) => `${bytes} B`,
  getAyahTafsir: (...args: unknown[]) => getAyahTafsirMock(...(args as [])),
  ensureSurahTafsir: (...args: unknown[]) => ensureSurahTafsirMock(...(args as [])),
}));

jest.unstable_mockModule('@/hooks/useContent', () => ({
  useInstalledContent: () => installedState.value,
}));

const { TafsirContent } = await import('@/components/TafsirBottomSheet');

type Props = Parameters<typeof TafsirContent>[0];

describe('tafsir download states', () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(async () => {
    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
    installedState.value = { tafsir: {} };
    getAyahTafsirMock.mockReset();
    ensureSurahTafsirMock.mockReset();
    getAyahTafsirMock.mockResolvedValue(null);
  });

  afterEach(async () => {
    await act(async () => {
      root.unmount();
    });
    container.remove();
  });

  const props: Props = { surahId: 1, ayahNumber: 1 };

  function button(label: string): HTMLButtonElement {
    const found = [...container.querySelectorAll('button')].find((b) =>
      (b.getAttribute('aria-label') ?? b.textContent ?? '').includes(label),
    );
    if (!found) throw new Error(`Button not found: ${label}`);
    return found as HTMLButtonElement;
  }

  async function click(el: HTMLButtonElement) {
    await act(async () => {
      el.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });
  }

  it('shows an Arabic size prompt but no success notice before downloading', async () => {
    await act(async () => {
      root.render(<TafsirContent {...props} />);
    });
    expect(container.textContent).toContain('حجم السورة');
    expect(container.textContent).not.toContain('تم تحميل تفسير');
  });

  it('announces progress, then Arabic success only after the download resolves', async () => {
    let finish!: () => void;
    ensureSurahTafsirMock.mockImplementation((...args: unknown[]) => {
      const onProgress = args[2] as ((p: { received: number; total: number }) => void) | undefined;
      return new Promise<void>((resolve) => {
        finish = () => {
          onProgress?.({ received: 1, total: 2 });
          resolve();
        };
      });
    });
    getAyahTafsirMock.mockResolvedValueOnce(null).mockResolvedValueOnce('محتوى التفسير');

    await act(async () => {
      root.render(<TafsirContent {...props} />);
    });
    await click(button('تحميل تفسير هذه السورة'));

    const progress = container.querySelector<HTMLElement>('[role="progressbar"]')!;
    expect(progress.getAttribute('aria-valuenow')).toBe('0');
    expect(container.textContent).not.toContain('تم تحميل تفسير');

    await act(async () => {
      finish();
      await Promise.resolve();
    });
    expect(container.textContent).toContain('تم تحميل تفسير سورة الفاتحة بنجاح.');
    expect(container.querySelector('[role="status"][aria-live="polite"]')).not.toBeNull();
  });

  it('keeps the failure in an assertive alert and offers a retry', async () => {
    ensureSurahTafsirMock.mockRejectedValue(new Error('انقطع الاتصال'));
    await act(async () => {
      root.render(<TafsirContent {...props} />);
    });
    await click(button('تحميل تفسير هذه السورة'));

    expect(container.querySelector('[role="alert"][aria-live="assertive"]')?.textContent).toContain(
      'تعذّر تحميل التفسير: انقطع الاتصال',
    );
    expect(button('إعادة المحاولة')).not.toBeNull();
    expect(container.textContent).not.toContain('تم تحميل تفسير');
  });
});
