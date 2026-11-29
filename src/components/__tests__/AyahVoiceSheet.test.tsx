/**
 * The ayah's answers live in one window, and the voice lives outside it.
 *
 * Two regressions are guarded here. First, the recitation used to stop when the
 * ayah's sheet closed, because the `audio` element was mounted inside it; the
 * transport now belongs to the fixed dock, which outlives the sheet. Second,
 * `handleVoiceTime` reads its first argument as «this ayah has run out», but
 * React hands every DOM handler its event first — forwarding it made a single
 * `timeupdate` look like an ending. The audio is wired with a bare `() => ...`
 * so the handler is called with no argument at all.
 */
import { act, useRef } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import type { ReactElement } from 'react';

import { AyahVoiceSheet } from '@/components/mushaf/AyahVoiceSheet';
import { AyahVoiceDock } from '@/components/mushaf/AyahVoiceDock';
import { AyahVoicePlayerSheet } from '@/components/mushaf/AyahVoicePlayerSheet';
import { HIGHLIGHT_COLORS } from '@/utils/quran/ayahHighlights';
import { AUDIO_RECITERS } from '@/data/audioReciters';
import { getAyah } from '@/data/quranText';

type SheetProps = Parameters<typeof AyahVoiceSheet>[0];
type DockProps = Parameters<typeof AyahVoiceDock>[0];
type PlayerSheetProps = Parameters<typeof AyahVoicePlayerSheet>[0];

const AYAH = { surahId: 1, ayahNumber: 1 };

function sheet(overrides: Partial<SheetProps> = {}): ReactElement {
  const props: SheetProps = {
    open: true,
    ayahChoice: AYAH,
    tafsirAyah: null,
    panelRef: { current: null },
    onClose: () => {},
    onBackFromTafsir: () => {},
    onNavigateTafsir: () => {},
    onOpenTafsir: () => {},
    onPlay: () => {},
    voicePlaying: false,
    ...overrides,
  };
  return <AyahVoiceSheet {...props} />;
}

function dock(overrides: Partial<DockProps> = {}): ReactElement {
  const props: DockProps = {
    ayah: AYAH,
    engaged: true,
    playing: true,
    phase: 'ready',
    time: { current: 1, duration: 4 },
    rate: 1,
    reciterId: 'ar.alafasy',
    audioRef: { current: null },
    setPlaying: () => {},
    onTime: () => {},
    onEnded: () => {},
    onToggle: () => {},
    onReplay: () => {},
    onNext: () => {},
    onStop: () => {},
    onExpand: () => {},
    onRate: () => {},
    ...overrides,
  };
  return <AyahVoiceDock {...props} />;
}

/** Mounts the dock with a real ref so React's `audio` element is reachable. */
function dockWithRef(overrides: Partial<DockProps> = {}): ReactElement {
  function Host(): ReactElement {
    const ref = useRef<HTMLAudioElement>(null);
    return dock({ audioRef: ref, ...overrides });
  }
  return <Host />;
}

function playerSheet(overrides: Partial<PlayerSheetProps> = {}): ReactElement {
  const props: PlayerSheetProps = {
    open: true,
    ayah: AYAH,
    playing: false,
    phase: 'ready',
    time: { current: 1, duration: 4 },
    rate: 1,
    reciterId: AUDIO_RECITERS[0].id,
    panelRef: { current: null },
    onClose: () => {},
    onToggle: () => {},
    onReplay: () => {},
    onNext: () => {},
    onStop: () => {},
    onRate: () => {},
    onReciterChange: () => {},
    ...overrides,
  };
  return <AyahVoicePlayerSheet {...props} />;
}

describe('the one ayah window', () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(async () => {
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

  const render = async (element: ReactElement) => {
    await act(async () => {
      root.render(element);
    });
  };

  const click = async (element: Element | null) => {
    expect(element).not.toBeNull();
    await act(async () => {
      element!.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });
  };

  it('never stacks a second dialog for the tafsir step', async () => {
    await render(sheet());
    expect(container.querySelectorAll('[role="dialog"]')).toHaveLength(1);

    await render(sheet({ tafsirAyah: AYAH }));
    expect(container.querySelectorAll('[role="dialog"]')).toHaveLength(1);
    expect(
      container.querySelector('.mushaf-sheet__back')?.getAttribute('aria-label'),
    ).toBe('العودة إلى الآية');
  });

  it('keeps Share as the only door to Copy', async () => {
    const copies: unknown[][] = [];
    const shares: unknown[][] = [];
    await render(
      sheet({
        actions: {
          onCopy: (...args) => copies.push(args),
          onShare: (...args) => shares.push(args),
          highlightColor: null,
          onSetHighlightColor: () => {},
        },
      }),
    );

    expect(container.textContent).not.toContain('نسخ الآية');
    const shareButton = [...container.querySelectorAll('.mushaf-ayah-actions__button')].find(
      (button) => button.getAttribute('aria-label') === 'خيارات مشاركة الآية',
    );
    await click(shareButton ?? null);
    expect(container.textContent).toContain('نسخ الآية');

    const items = [...container.querySelectorAll('.mushaf-ayah-share-menu__item')];
    await click(items.find((item) => item.textContent?.includes('نسخ الآية')) ?? null);
    expect(copies).toHaveLength(1);
    expect(shares).toHaveLength(0);
  });

  it('offers four neutrally named colours with a legend', async () => {
    const picked: (string | null)[] = [];
    await render(
      sheet({
        actions: {
          onCopy: () => {},
          onShare: () => {},
          highlightColor: null,
          onSetHighlightColor: (color) => picked.push(color),
        },
      }),
    );

    const colourButton = [...container.querySelectorAll('.mushaf-ayah-actions__button')].find(
      (button) => button.getAttribute('aria-label') === 'اختيار لون حفظ الآية',
    );
    await click(colourButton ?? null);

    const swatches = [...container.querySelectorAll('.mushaf-highlight-picker__swatch')];
    expect(swatches).toHaveLength(HIGHLIGHT_COLORS.length);
    expect(container.querySelector('.mushaf-highlight-legend')).not.toBeNull();
    expect(container.textContent).not.toMatch(/محفوظ|مراجعة|صعب|جديد/);

    await click(swatches[0]);
    expect(picked).toEqual([HIGHLIGHT_COLORS[0].id]);
    await click(container.querySelector('.mushaf-highlight-picker__clear'));
    expect(picked).toEqual([HIGHLIGHT_COLORS[0].id, null]);
  });

  it('leaves the audio element to the dock, not the sheet', async () => {
    await render(sheet());
    expect(container.querySelector('audio')).toBeNull();
    expect(container.textContent).toContain('تشغيل');
  });

  it('keeps tafsir ayah navigation at 44px and marks the first ayah boundary', async () => {
    await render(sheet({ tafsirAyah: AYAH }));
    const previous = container.querySelector<HTMLButtonElement>('[aria-label="الآية السابقة"]');
    const next = container.querySelector<HTMLButtonElement>('[aria-label="الآية التالية"]');
    expect(previous?.className).toContain('min-h-11');
    expect(next?.className).toContain('min-h-11');
    expect(previous?.disabled).toBe(true);
    expect(next?.disabled).toBe(false);
  });

  it('shows bookmark as a saved state, not a gold removal action', async () => {
    await render(
      sheet({
        actions: {
          onCopy: () => {},
          onShare: () => {},
          highlightColor: null,
          onSetHighlightColor: () => {},
          bookmarked: true,
          onToggleBookmark: () => {},
        },
      }),
    );
    const bookmark = [...container.querySelectorAll('.mushaf-ayah-actions__button')].find(
      (button) => button.textContent?.includes('محفوظة'),
    );
    expect(bookmark).not.toBeNull();
    expect(bookmark!.className).toContain('mushaf-ayah-actions__button--saved');
    expect(bookmark!.querySelector('svg')?.getAttribute('fill')).toBe('currentColor');
    expect(container.innerHTML).not.toMatch(/bg-gold|border-gold/);
  });

  it('keeps Save Note disabled until the text changes, then uses the dark fill', async () => {
    await render(
      sheet({
        actions: {
          onCopy: () => {},
          onShare: () => {},
          highlightColor: null,
          onSetHighlightColor: () => {},
          note: '原',
          onSaveNote: () => {},
        },
      }),
    );
    const noteButton = [...container.querySelectorAll('.mushaf-ayah-actions__button')].find(
      (button) => button.getAttribute('aria-label') === 'ملاحظة على الآية',
    );
    await click(noteButton ?? null);

    const save = [...container.querySelectorAll('button')].find(
      (button) => button.textContent === 'حفظ الملاحظة',
    );
    expect(save).not.toBeNull();
    expect(save!.disabled).toBe(true);
    expect(save!.className).toContain('bg-[var(--surface-soft)]');

    const textarea = container.querySelector<HTMLTextAreaElement>('#ayah-note')!;
    await act(async () => {
      const setValue = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!;
      setValue.call(textarea, 'تدبر جديد');
      textarea.dispatchEvent(new Event('input', { bubbles: true }));
    });
    expect(save!.disabled).toBe(false);
    expect(save!.className).toContain('bg-[var(--primary-dark)]');
  });
});

describe('the fixed voice dock', () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(async () => {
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

  it('sends timeupdate with no argument, so «انتهى» stays false', async () => {
    const heard: unknown[][] = [];
    await act(async () => {
      root.render(dockWithRef({ onTime: (...args) => heard.push(args) }));
    });

    const audio = container.querySelector('audio');
    expect(audio).not.toBeNull();
    await act(async () => {
      audio!.dispatchEvent(new Event('timeupdate'));
    });
    await act(async () => {
      audio!.dispatchEvent(new Event('loadedmetadata'));
    });

    expect(heard.length).toBeGreaterThan(0);
    expect(heard.every((args) => args.length === 0)).toBe(true);
  });

  it('receives the event on ended — harmless, because that handler ignores it', async () => {
    const heard: unknown[][] = [];
    await act(async () => {
      root.render(dockWithRef({ onEnded: (...args) => heard.push(args) }));
    });

    const audio = container.querySelector('audio');
    expect(audio).not.toBeNull();
    await act(async () => {
      audio!.dispatchEvent(new Event('ended'));
    });

    expect(heard).toHaveLength(1);
    expect((heard[0][0] as { type: string }).type).toBe('ended');
  });

  it('names the transport controls and gives replay the آية tooltip', async () => {
    await act(async () => {
      root.render(dock({ playing: true }));
    });

    expect(container.querySelector('[aria-label="إيقاف التلاوة مؤقتاً"]')).not.toBeNull();
    expect(container.querySelector('[aria-label="إعادة الآية"][title="إعادة الآية"]')).not.toBeNull();
    expect(container.querySelector('[aria-label="الآية التالية"]')).not.toBeNull();
    expect(container.querySelector('[aria-label="فتح مشغل التلاوة"]')).not.toBeNull();
    expect(container.querySelector('[aria-label="إيقاف التلاوة وإغلاق المشغل"]')).not.toBeNull();
    expect(container.textContent).toContain('١×');
    expect(container.querySelector('.app-voice-dock__progress')).not.toBeNull();
  });

  it('opens the player from the expand control, not the ayah options', async () => {
    const expanded: unknown[][] = [];
    await act(async () => {
      root.render(dock({ onExpand: (...args) => expanded.push(args) }));
    });

    const expand = container.querySelector<HTMLButtonElement>('[aria-label="فتح مشغل التلاوة"]');
    expect(expand?.title).toBe('مشغل التلاوة');
    await act(async () => {
      expand!.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });
    expect(expanded).toHaveLength(1);
  });

  it('disables next at the last ayah of the surah', async () => {
    await act(async () => {
      root.render(dock({ nextDisabled: true }));
    });

    const next = container.querySelector('[aria-label="الآية التالية"]');
    expect(next).not.toBeNull();
    expect(next!.getAttribute('disabled')).not.toBeNull();
    expect(next!.getAttribute('title')).toBe('لا توجد آية تالية في هذه السورة');
  });
});

describe('the expanded ayah player', () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(async () => {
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

  const click = async (element: Element | null) => {
    expect(element).not.toBeNull();
    await act(async () => {
      element!.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });
  };

  it('shows the player instead of the ayah answers, with the same transport', async () => {
    const toggled: unknown[][] = [];
    const closed: unknown[][] = [];
    await act(async () => {
      root.render(
        playerSheet({
          playing: true,
          onToggle: (...args) => toggled.push(args),
          onClose: (...args) => closed.push(args),
        }),
      );
    });

    expect(container.querySelector('[role="dialog"]')?.getAttribute('aria-label')).toBe('مشغل التلاوة');
    expect(container.querySelector('[role="progressbar"]')?.getAttribute('aria-label')).toBe('موضع التلاوة');
    expect(container.querySelector('.app-voice-dock__ayah-text')?.textContent).toContain(
      getAyah(AYAH.surahId, AYAH.ayahNumber)!.text,
    );
    expect(container.querySelector('.app-voice-dock__ayah-sign')?.getAttribute('aria-hidden')).toBe('true');
    expect(container.querySelector('audio')).toBeNull();
    expect(container.textContent).not.toContain('لون الحفظ');
    expect(container.textContent).not.toContain('حفظ الآية');
    expect(container.querySelector('[aria-label="إيقاف التلاوة مؤقتاً"]')).not.toBeNull();
    expect(container.querySelector('[aria-label="إعادة الآية"]')).not.toBeNull();
    expect(container.querySelector('[aria-label="الآية التالية"]')).not.toBeNull();
    expect(container.querySelector('[aria-label="إيقاف التلاوة وإغلاق المشغل"]')).not.toBeNull();

    await click(container.querySelector('[aria-label="إيقاف التلاوة مؤقتاً"]'));
    await click(container.querySelector('[aria-label="إغلاق"]'));
    expect(toggled).toHaveLength(1);
    expect(closed).toHaveLength(1);
  });

  it('cycles the rate and stays closed when there is no voice', async () => {
    const rates: number[] = [];
    await act(async () => {
      root.render(playerSheet({ rate: 1.25, onRate: (rate) => rates.push(rate) }));
    });

    await click(container.querySelector('[aria-label="تغيير سرعة التلاوة، الحالية ١٫٢٥×"]'));
    expect(rates).toEqual([1.5]);

    await act(async () => {
      root.render(playerSheet({ open: false, ayah: null, rate: 1.25, onRate: (rate) => rates.push(rate) }));
    });
    expect(container.querySelector('[role="dialog"]')).toBeNull();
  });

  it('lets the listener pick a reciter and reports the chosen id', async () => {
    const picked: string[] = [];
    await act(async () => {
      root.render(playerSheet({ onReciterChange: (id) => picked.push(id) }));
    });

    const select = container.querySelector<HTMLSelectElement>('select[aria-label="اختيار القارئ"]');
    expect(select).not.toBeNull();
    expect([...select!.options].map((option) => option.value)).toEqual(AUDIO_RECITERS.map((reciter) => reciter.id));

    await act(async () => {
      const setValue = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value')!.set!;
      setValue.call(select!, AUDIO_RECITERS[1].id);
      select!.dispatchEvent(new Event('change', { bubbles: true }));
    });
    expect(picked).toEqual([AUDIO_RECITERS[1].id]);
  });
});
