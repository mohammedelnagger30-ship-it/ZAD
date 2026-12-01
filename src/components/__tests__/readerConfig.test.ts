import {
  loadPrefs,
  PREFS_KEY,
  isDarkPaper,
  isMushafPaper,
  mushafTextColumnWidth,
  resolvePaper,
} from '@/components/mushaf/readerConfig';

describe('readerConfig paper migration', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  describe('mushafTextColumnWidth', () => {
    it('matches the available printed column at phone and tablet widths', () => {
      expect(mushafTextColumnWidth(390)).toBeCloseTo(350);
      expect(mushafTextColumnWidth(600)).toBeCloseTo(560);
      expect(mushafTextColumnWidth(768)).toBeCloseTo(622.4);
      expect(mushafTextColumnWidth(1200)).toBeCloseTo(742.4);
    });
  });

  it('defaults to the ivory paper when nothing is saved', () => {
    expect(loadPrefs().paper).toBe('ivory');
  });

  it('keeps optional tajweed colouring off until asked for', () => {
    expect(loadPrefs().tajweed).toBe(false);
    localStorage.setItem(PREFS_KEY, JSON.stringify({ tajweed: true }));
    expect(loadPrefs().tajweed).toBe(true);
  });

  it('keeps word-meaning markers off until asked for', () => {
    expect(loadPrefs().showWordMeanings).toBe(false);
    localStorage.setItem(PREFS_KEY, JSON.stringify({ showWordMeanings: true }));
    expect(loadPrefs().showWordMeanings).toBe(true);
  });

  it('migrates a legacy night mode to the night paper', () => {
    localStorage.setItem(PREFS_KEY, JSON.stringify({ mode: 'night' }));
    expect(loadPrefs().paper).toBe('night');
  });

  it('migrates a legacy day mode to the ivory paper', () => {
    localStorage.setItem(PREFS_KEY, JSON.stringify({ mode: 'day' }));
    expect(loadPrefs().paper).toBe('ivory');
  });

  it('migrates every retired sheet id to its nearest new sheet', () => {
    const cases: Record<string, string> = {
      white: 'ivory',
      warm: 'sepia',
      navy: 'night',
      black: 'night',
    };
    Object.entries(cases).forEach(([oldId, expected]) => {
      localStorage.setItem(PREFS_KEY, JSON.stringify({ paper: oldId }));
      expect(loadPrefs().paper).toBe(expected);
    });
  });

  it('preserves an explicit new paper preference over a legacy mode', () => {
    localStorage.setItem(PREFS_KEY, JSON.stringify({ mode: 'night', paper: 'sepia' }));
    expect(loadPrefs().paper).toBe('sepia');
  });

  it('falls back to ivory for an unknown mode', () => {
    localStorage.setItem(PREFS_KEY, JSON.stringify({ mode: 'purple' }));
    expect(loadPrefs().paper).toBe('ivory');
  });

  it('ignores corrupt JSON', () => {
    localStorage.setItem(PREFS_KEY, '{not json');
    expect(loadPrefs().paper).toBe('ivory');
  });

  it('resolves automatic paper at the three hour boundaries', () => {
    const at = (hour: number) => new Date(2026, 0, 1, hour);
    expect(resolvePaper('auto', at(5))).toBe('night');
    expect(resolvePaper('auto', at(6))).toBe('ivory');
    expect(resolvePaper('auto', at(17))).toBe('ivory');
    expect(resolvePaper('auto', at(18))).toBe('sepia');
    expect(resolvePaper('auto', at(22))).toBe('sepia');
    expect(resolvePaper('auto', at(23))).toBe('night');
  });

  it('classifies dark papers correctly', () => {
    expect(isDarkPaper('night')).toBe(true);
    expect(isDarkPaper('ivory')).toBe(false);
    expect(isDarkPaper('sepia')).toBe(false);
    expect(isDarkPaper('auto', new Date(2026, 0, 1, 23))).toBe(true);
    expect(isDarkPaper('auto', new Date(2026, 0, 1, 10))).toBe(false);
  });

  it('guards the paper union', () => {
    expect(isMushafPaper('ivory')).toBe(true);
    expect(isMushafPaper('sepia')).toBe(true);
    expect(isMushafPaper('night')).toBe(true);
    expect(isMushafPaper('auto')).toBe(true);
    expect(isMushafPaper('white')).toBe(false);
    expect(isMushafPaper(42)).toBe(false);
  });
});
