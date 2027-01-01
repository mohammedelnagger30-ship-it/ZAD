import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { jest } from '@jest/globals';
import type { RecitationState } from '@/utils/audio/recitationEngine';

const setTrack = jest.fn<(track: { surahId: number; surahName: string; reciterId: string }) => void>();
const toggleSurah = jest.fn<() => Promise<void>>();
const recitationState: RecitationState = {
  surahId: null,
  surahName: null,
  reciterId: null,
  activeAyah: null,
  selectedAyah: 1,
  isPlaying: false,
  sourceLoading: false,
  wholeFile: false,
  error: null,
  playbackRate: 1,
  repeatCount: 3,
  interrupted: false,
  sessionOpen: false,
};

jest.unstable_mockModule('@/hooks/useRecitation', () => ({
  useRecitation: () => recitationState,
}));

jest.unstable_mockModule('@/utils/audio/recitationEngine', () => ({
  setTrack,
  toggleSurah,
}));

const { AUDIO_RECITERS, RECITER_STORAGE_KEY } = await import('@/data/audioReciters');
const { SURAHS } = await import('@/data/surahs');
const { RecitationLibraryScreen } = await import('@/screens/RecitationLibraryScreen');

describe('RecitationLibraryScreen', () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    localStorage.clear();
    setTrack.mockReset();
    toggleSurah.mockReset();
    toggleSurah.mockResolvedValue();
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(async () => {
    await act(async () => root.unmount());
    container.remove();
  });

  it('lists every surah and starts the chosen complete surah with the selected reciter', async () => {
    await act(async () => {
      root.render(<RecitationLibraryScreen navigate={() => {}} />);
    });

    expect(container.querySelectorAll('button[aria-label^="تشغيل سورة "]')).toHaveLength(SURAHS.length);

    const reciterSelect = container.querySelector<HTMLSelectElement>('select[aria-label="اختيار قارئ التلاوة"]');
    expect(reciterSelect).not.toBeNull();
    reciterSelect!.value = AUDIO_RECITERS[1].id;
    await act(async () => {
      reciterSelect!.dispatchEvent(new Event('change', { bubbles: true }));
    });

    const playNas = container.querySelector<HTMLButtonElement>(
      `button[aria-label="تشغيل سورة الناس بصوت ${AUDIO_RECITERS[1].name}"]`,
    );
    expect(playNas).not.toBeNull();
    await act(async () => playNas!.click());

    expect(localStorage.getItem(RECITER_STORAGE_KEY)).toBe(AUDIO_RECITERS[1].id);
    expect(setTrack).toHaveBeenCalledWith({
      surahId: 114,
      surahName: 'الناس',
      reciterId: AUDIO_RECITERS[1].id,
    });
    expect(toggleSurah).toHaveBeenCalledTimes(1);
  });
});
