/**
 * A hardware volume key pressed during the adhan must silence it.
 *
 * Android keeps those keys away from the WebView, so the native side takes them while
 * the page reports that it is speaking — and then tells the page (`adhanSilenced`) to
 * stop its own `<audio>`. These tests pin the page half of that contract:
 *
 *  - the page claims the adhan only while it may really make a sound, so the keys are
 *    never swallowed by a page that is already silent;
 *  - the silence event pauses and mutes the page's element instead of leaving the
 *    recording to play under a dismissed page.
 */
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { jest } from '@jest/globals';

import { DEFAULT_SETTINGS, type Settings } from '@/db/database';
import { trustedNow } from '@/utils/clock';
import type { PrayerKey } from '@/utils/prayer/prayerTracker';

/** jsdom ships no media stack, so the page's speaker is stood in for. */
class FakeAudio {
  static lastInstance: FakeAudio | null = null;
  loop = false;
  muted = false;
  volume = 1;
  currentTime = 0;
  paused = true;
  src: string;
  constructor(src: string) {
    this.src = src;
    FakeAudio.lastInstance = this;
  }
  play(): Promise<void> {
    this.paused = false;
    return Promise.resolve();
  }
  pause(): void {
    this.paused = true;
  }
  addEventListener(): void {}
  removeEventListener(): void {}
}

/** The native listener is captured so a test can press the key. */
const silenceHandlers = new Set<() => void>();
const setAdhanActive = jest.fn(async () => undefined);
const onAdhanSilenced = jest.fn(async (handler: () => void) => {
  silenceHandlers.add(handler);
  return () => silenceHandlers.delete(handler);
});
const stopAdhanPlayback = jest.fn(async () => undefined);
const getAdhanPlaybackStatus = jest.fn(async () => ({
  state: 'idle',
  playing: false,
  preparing: false,
  failed: false,
}));
const setAdhanKeepScreenOn = jest.fn(async () => undefined);
const notifyAdhanPageReady = jest.fn(async () => undefined);

jest.unstable_mockModule('@/utils/adhanOverlay', () => ({
  getAdhanPlaybackStatus,
  notifyAdhanPageReady,
  onAdhanSilenced,
  setAdhanActive,
  setAdhanKeepScreenOn,
  stopAdhanPlayback,
  // The rest of the bridge, in case a module the page imports reaches for it.
  scheduleAdhanOverlay: jest.fn(async () => ({ armed: 0, exact: false })),
  setAdhanChannel: jest.fn(async () => undefined),
  cancelAdhanOverlay: jest.fn(async () => undefined),
  getProtectionStatus: jest.fn(async () => null),
  armTestAdhanAlarm: jest.fn(async () => ({})),
  openProtectionSettings: jest.fn(async () => undefined),
  onAdhanOverlay: jest.fn(async () => () => undefined),
}));

const { AzanOverlayModal } = await import('@/components/AzanOverlayModal');

const settings: Settings = { ...DEFAULT_SETTINGS, adhanSound: true };

describe('AzanOverlayModal volume-key silence', () => {
  let container: HTMLDivElement;
  let root: Root;

  async function renderModal(props: Partial<Parameters<typeof AzanOverlayModal>[0]> = {}) {
    await act(async () => {
      root.render(
        <AzanOverlayModal
          isOpen
          prayerKey={'maghrib' as PrayerKey}
          prayerTime={trustedNow()}
          settings={settings}
          onClose={() => undefined}
          {...props}
        />,
      );
    });
  }

  beforeEach(() => {
    FakeAudio.lastInstance = null;
    silenceHandlers.clear();
    setAdhanActive.mockClear();
    notifyAdhanPageReady.mockClear();
    stopAdhanPlayback.mockClear();
    (globalThis as { Audio?: unknown }).Audio = FakeAudio;
    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(async () => {
    await act(async () => root.unmount());
    container.remove();
    silenceHandlers.clear();
  });

  it('claims the adhan while its own recording is the speaker', async () => {
    await renderModal();

    expect(setAdhanActive).toHaveBeenCalledWith(true);
    expect(onAdhanSilenced).toHaveBeenCalledTimes(1);
  });

  it('does not swallow the volume keys while the notification alone is ringing', async () => {
    // Nothing on this page can be muted by a volume key: the sound belongs to the
    // channel. Claiming otherwise would eat the reader's volume presses for nothing.
    await renderModal({
      fromNotification: true,
      ringing: true,
      prayerTime: new Date(trustedNow().getTime() - 5_000),
    });

    expect(setAdhanActive).not.toHaveBeenCalledWith(true);
  });

  it('pauses and mutes the page recording when native reports a volume press', async () => {
    await renderModal();
    const audio = FakeAudio.lastInstance;
    expect(audio).not.toBeNull();
    expect(audio!.paused).toBe(false);
    audio!.currentTime = 42;

    await act(async () => {
      for (const handler of [...silenceHandlers]) handler();
    });

    expect(audio!.paused).toBe(true);
    expect(audio!.muted).toBe(true);
    expect(audio!.volume).toBe(0);
    expect(audio!.currentTime).toBe(0);
    expect(stopAdhanPlayback).toHaveBeenCalled();
    // The page now offers «إلغاء الكتم» instead of pretending to be playing.
    expect(container.querySelector('[aria-label="إلغاء الكتم"]')).not.toBeNull();
  });

  it('gives the claim back when the page closes', async () => {
    await renderModal();
    setAdhanActive.mockClear();

    await act(async () => {
      root.render(
        <AzanOverlayModal
          isOpen={false}
          prayerKey={'maghrib' as PrayerKey}
          settings={settings}
          onClose={() => undefined}
        />,
      );
    });

    expect(setAdhanActive).toHaveBeenCalledWith(false);
  });

  it('releases the native first-frame cover once the page has painted', async () => {
    await renderModal();
    // Not on the same tick as the commit: the hand-off waits for the page's first frame.
    expect(notifyAdhanPageReady).not.toHaveBeenCalled();

    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 150));
    });

    expect(notifyAdhanPageReady).toHaveBeenCalledTimes(1);
  });

  it('never releases the cover for a page that is not open', async () => {
    await renderModal({ isOpen: false });

    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 150));
    });

    expect(notifyAdhanPageReady).not.toHaveBeenCalled();
  });
});
