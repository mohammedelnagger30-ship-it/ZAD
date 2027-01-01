import { useState, useEffect, useMemo, useCallback, useRef } from 'react';
import type { CSSProperties } from 'react';
import { Search, BookOpen, BookText, Headphones, Layers, X, ChevronLeft } from 'lucide-react';
import { SURAHS, JUZ_INFO, TOTAL_QURAN_PAGES, getSurah, getAyahPage, getJuzForPage, toArabicNumber, type SurahMeta } from '@/data/surahs';
import { getAyah, getAyahs, hasFullText, type AyahText } from '@/data/quranText';
import { getHizbForPage, SAJDAH_AYAHS } from '@/data/mushafPages';
import { db, type Bookmark as BookmarkType, type Settings } from '@/db/database';
import { MushafReader } from '@/screens/MushafReader';
import { MushafFrameDecoration } from '@/components/mushaf/MushafPage';
import { useViewportStep } from '@/hooks/useViewportStep';
import { KhatmahCard } from '@/components/khatmah/KhatmahCard';
import { AyahSpan } from '@/components/quran/AyahSpan';
import { SurahListItem, PageBrowser } from '@/components/quran/QuranBrowse';
import { AyahSearchPanel } from '@/components/quran/AyahSearchPanel';
import { JuzGrid } from '@/components/quran/JuzGrid';
import { ReaderHeader } from '@/components/quran/ReaderHeader';
import { HifzControls } from '@/components/quran/HifzControls';
import { HifzTestModal } from '@/components/quran/HifzTestModal';
import { Skeleton } from '@/components/ui';
import { ReaderNavigation } from '@/components/quran/ReaderNavigation';
import { AyahVoiceSheet } from '@/components/mushaf/AyahVoiceSheet';
import { AyahVoiceDock } from '@/components/mushaf/AyahVoiceDock';
import { AyahVoicePlayerSheet } from '@/components/mushaf/AyahVoicePlayerSheet';
import { WordAnalysisSheet, type SelectedQuranWord } from '@/components/mushaf/WordAnalysisSheet';
import { useAyahVoice } from '@/hooks/useAyahVoice';
import { useWordMeanings } from '@/hooks/useContent';
import { loadBundledMeaningIndex, type WordMeaningIndex } from '@/utils/quran/wordMeaningIndex';
import { getSurahWordMeanings } from '@/utils/quran/wordMeaningsService';
import { getHighlightColor } from '@/utils/quran/ayahHighlights';
import { composeSharePayload, shareTextOrCopy } from '@/utils/shareCard';
import type { VoiceScope } from '@/components/mushaf/readerConfig';
import { splitBasmala } from '@/utils/basmala';
import { searchAyahs } from '@/utils/quran/ayahSearch';
import { recordReading, READING_STATE_KEY as QURAN_READER_STORAGE_KEY } from '@/utils/quran/readingHistory';
import { getRecitationState, subscribeSurahChange } from '@/utils/audio/recitationEngine';
import type { ScreenName } from '@/hooks/useApp';

interface QuranScreenProps {
  settings: Settings;
  navigate: (screen: ScreenName) => void;
  /** Optional navigation params for reader deep links and the hifz test. */
  params?: Record<string, unknown>;
}

type BrowseMode = 'surah' | 'juz' | 'page' | 'ayah';
type ViewMode = 'list' | 'reader' | 'hifz' | 'mushaf';
type RevelationFilter = 'all' | 'meccan' | 'medinan';

/** Key constant lives with the history module that owns resume-from-position. */

const READER_VIEW_MODES: ViewMode[] = ['list', 'reader', 'hifz', 'mushaf'];

/**
 * Reads the last-opened reading position.
 *
 * Whatever comes out of storage is treated as untrusted: a viewMode outside the
 * known set used to reach the render switch with no matching branch, and a reader
 * view whose surahId no longer resolved fell into `return null` — a blank screen
 * that repeated on every open, with no button to get back. Anything that does not
 * fit simply degrades to the surah list instead.
 */
function loadSavedReaderState() {
  try {
    const raw = localStorage.getItem(QURAN_READER_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as {
      viewMode?: unknown;
      surahId?: unknown;
      fromAyah?: unknown;
      toAyah?: unknown;
      mushafPage?: unknown;
      hasMushafPosition?: unknown;
      resumePage?: unknown;
    };

    const isInt = (value: unknown): value is number =>
      typeof value === 'number' && Number.isInteger(value);

    const viewMode =
      typeof parsed.viewMode === 'string' && READER_VIEW_MODES.includes(parsed.viewMode as ViewMode)
        ? (parsed.viewMode as ViewMode)
        : 'list';
    const surah = isInt(parsed.surahId) ? getSurah(parsed.surahId) : null;

    // A memorising/reading view without a resolvable surah is unreadable — back to the list.
    const resolvedViewMode =
      (viewMode === 'reader' || viewMode === 'hifz') && !surah ? 'list' : viewMode;

    const fromAyah =
      surah && isInt(parsed.fromAyah) && parsed.fromAyah >= 1 && parsed.fromAyah <= surah.ayahCount
        ? parsed.fromAyah
        : 1;
    const toAyah =
      surah && isInt(parsed.toAyah) && parsed.toAyah >= fromAyah && parsed.toAyah <= surah.ayahCount
        ? parsed.toAyah
        : null;
    const mushafPage =
      isInt(parsed.mushafPage) && parsed.mushafPage >= 1 && parsed.mushafPage <= TOTAL_QURAN_PAGES
        ? parsed.mushafPage
        : 1;

    const hasMushafPosition =
      parsed.hasMushafPosition === true || viewMode === 'mushaf' || mushafPage > 1;
    /**
     * «متابعة القراءة» has its own pinned page, separate from the page the
     * reader happens to be showing: a jump from another screen (a bookmark, the
     * daily wird, a search result) moves the view, never the resume spot. An
     * install that predates the pin simply resumes from the page it had.
     */
    const resumePage =
      isInt(parsed.resumePage) && parsed.resumePage >= 1 && parsed.resumePage <= TOTAL_QURAN_PAGES
        ? parsed.resumePage
        : hasMushafPosition
          ? mushafPage
          : null;

    return {
      viewMode: resolvedViewMode,
      surah,
      fromAyah,
      toAyah,
      mushafPage,
      hasMushafPosition,
      resumePage,
    };
  } catch {
    return null;
  }
}

export function QuranScreen({ settings, params, navigate }: QuranScreenProps) {
  const savedState = useMemo(loadSavedReaderState, []);

  /**
   * A recitation that is already running is the live thing.
   *
   * The player walks on by itself — a surah ending into the next, or «التالي/السابق»
   * from a notification or headset — and when it lands on a surah this reader is not
   * showing, the reader opens on that recitation at its first ayah rather than sitting
   * on a surah nobody is listening to. The reader keeps its own voice for a pressed
   * ayah; this is only about which surah the screen stands on when the app-wide player
   * moves.
   */
  const runningRecitation = useMemo(() => {
    const engine = getRecitationState();
    if (!engine.sessionOpen || engine.surahId === null) return null;
    const surah = getSurah(engine.surahId) ?? null;
    // Same surah: the reader is simply coming back to where it left off.
    if (!surah || savedState?.surah?.id === surah.id) return null;
    return surah;
  }, [savedState]);

  const [browseMode, setBrowseMode] = useState<BrowseMode>('surah');
  // The surah table is bundled, but a frame of skeleton gives the list a visible
  // arrival instead of one instant swap. No setting, no schema: it is only paint.
  const [listLoading, setListLoading] = useState(true);
  const [revelationFilter, setRevelationFilter] = useState<RevelationFilter>('all');
  const [viewMode, setViewMode] = useState<ViewMode>(savedState?.viewMode ?? 'list');
  const [searchQuery, setSearchQuery] = useState('');
  const [ayahQuery, setAyahQuery] = useState('');
  const [selectedSurah, setSelectedSurah] = useState<SurahMeta | null>(
    runningRecitation ?? savedState?.surah ?? null,
  );
  const [fromAyah, setFromAyah] = useState(runningRecitation ? 1 : (savedState?.fromAyah ?? 1));
  const [toAyah, setToAyah] = useState<number | null>(
    runningRecitation ? null : (savedState?.toAyah ?? null),
  );
  const [hideText, setHideText] = useState(false);
  const [hideWordByWord, setHideWordByWord] = useState(false);
  const [bookmarks, setBookmarks] = useState<BookmarkType[]>([]);
  const [fontSize, setFontSize] = useState(settings.fontSize);
  // The page typesets a step larger where there is room for a step, and follows the
  // device when it is rotated under the reader.
  const viewportStep = useViewportStep();
  const [tafsirAyah, setTafsirAyah] = useState<{ surahId: number; ayahNumber: number } | null>(null);
  /** The ayah window is its own state: the voice may keep playing behind it. */
  const [ayahSheetOpen, setAyahSheetOpen] = useState(false);
  const [ayahActionNotice, setAyahActionNotice] = useState<string | null>(null);
  /**
   * The ayah that has been pressed and has not yet been answered: meaning, or voice.
   *
   * It is a pair rather than a number because the same press now opens the window the
   * mushaf opens — which names its own surah — and because the recitation walks down
   * the surah on its own, carrying this with it.
   */
  const [ayahChoice, setAyahChoice] = useState<{ surahId: number; ayahNumber: number } | null>(null);
  const ayahChoicePanelRef = useRef<HTMLDivElement>(null);
  /** The expanded player is a separate window; the dock is its compact face. */
  const voicePlayerPanelRef = useRef<HTMLDivElement>(null);
  const [voicePlayerOpen, setVoicePlayerOpen] = useState(false);
  /** The word whose meaning is on the word sheet. */
  const [selectedWord, setSelectedWord] = useState<SelectedQuranWord | null>(null);
  /** How far a recitation started from an ayah is allowed to run. */
  const [voiceScope, setVoiceScope] = useState<VoiceScope>('ayah');
  const [mushafPage, setMushafPage] = useState(savedState?.mushafPage ?? 1);
  const [hasMushafPosition, setHasMushafPosition] = useState(savedState?.hasMushafPosition ?? false);
  /**
   * The page «متابعة القراءة» promises — pinned while the reader jumps around.
   * It only follows pages the reader turned *to* after standing on a page;
   * being sent to a page (from a bookmark, the wird card, a search hit, or the
   * opening settle itself) re-anchors it without counting as reading.
   */
  const [resumePage, setResumePage] = useState<number | null>(savedState?.resumePage ?? null);
  const resumeAnchorRef = useRef<number | null>(savedState?.mushafPage ?? 1);
  /** The hifz self-test quiz for the currently selected ayah range. */
  const [showHifzTest, setShowHifzTest] = useState(false);

  useEffect(() => {
    try {
      const payload = {
        viewMode,
        surahId: selectedSurah?.id ?? null,
        fromAyah,
        toAyah,
        mushafPage,
        hasMushafPosition,
        resumePage,
      };
      localStorage.setItem(QURAN_READER_STORAGE_KEY, JSON.stringify(payload));
    } catch {
      // LocalStorage is best-effort and must never break the reader.
    }
  }, [fromAyah, hasMushafPosition, mushafPage, resumePage, selectedSurah, toAyah, viewMode]);

  const loadBookmarks = useCallback(async () => {
    const bms = await db.bookmarks.toArray();
    setBookmarks(bms);
  }, []);

  useEffect(() => {
    loadBookmarks();
  }, [loadBookmarks]);

  /**
   * The player can change the surah under the reader: the end of a surah walking on
   * to the next one, or «التالي/السابق» from the notification card, a headset or the
   * expanded player. The reader follows, because a reader showing a surah nobody is
   * reciting is worse than one that moved without being asked.
   *
   * The view mode is deliberately left alone: a listener browsing the surah list must
   * not be yanked into the reader because a surah ended.
   */
  useEffect(
    () =>
      subscribeSurahChange((surahId) => {
        const surah = getSurah(surahId);
        if (!surah) return;
        setSelectedSurah(surah);
        setFromAyah(1);
        setToAyah(null);
        setTafsirAyah(null);
        setShowHifzTest(false);
      }),
    [],
  );

  /**
   * Deep links from other screens — «محفوظاتي» sends `{ openSurahId, openAyah }`
   * for an ayah bookmark or `{ openPage }` for a page bookmark, and the search
   * screen adds `openTafsir` to land with the commentary already open. Running
   * this after the saved-state initializer deliberately overrides it: an
   * explicit tap must land on what was tapped, not on wherever the reader was.
   */
  useEffect(() => {
    if (!params) return;
    if (typeof params.openSurahId === 'number') {
      const surah = getSurah(params.openSurahId);
      if (!surah) return;
      const ayah =
        typeof params.openAyah === 'number' && params.openAyah >= 1 && params.openAyah <= surah.ayahCount
          ? params.openAyah
          : 1;
      const requestedEnd = params.openToAyah;
      const endAyah =
        typeof requestedEnd === 'number' &&
        Number.isInteger(requestedEnd) &&
        requestedEnd >= ayah &&
        requestedEnd <= surah.ayahCount
          ? requestedEnd
          : null;
      setSelectedSurah(surah);
      setFromAyah(ayah);
      setToAyah(endAyah);
      // A search result asking for the commentary lands with the sheet already
      // open; a plain bookmark still closes whatever was showing before it.
      const tafsirChoice =
        params.openTafsir === true ? { surahId: surah.id, ayahNumber: ayah } : null;
      setTafsirAyah(tafsirChoice);
      setAyahChoice(tafsirChoice ?? { surahId: surah.id, ayahNumber: ayah });
      setAyahSheetOpen(tafsirChoice !== null);
      setViewMode(params.openHifzTest === true ? 'hifz' : 'reader');
      setShowHifzTest(params.openHifzTest === true);
      // An explicit tap is a reading: the history follows bookmarks and search
      // results the same way it follows a browse through the list.
      recordReading({ kind: 'surah', surahId: surah.id, ayah });
      return;
    }
    if (
      typeof params.openPage === 'number' &&
      Number.isInteger(params.openPage) &&
      params.openPage >= 1 &&
      params.openPage <= TOTAL_QURAN_PAGES
    ) {
      setMushafPage(params.openPage);
      setHasMushafPosition(true);
      setViewMode('mushaf');
      // Sent here from outside: the view follows, «متابعة القراءة» does not.
      resumeAnchorRef.current = params.openPage;
      recordReading({ kind: 'page', page: params.openPage });
    }
    // Keyed on the params object identity: navigate() creates a new object per call,
    // so re-tapping a bookmark with the same target still re-runs this.
  }, [params]);

  const bookmarkedKeys = useMemo(
    () => new Set(bookmarks.map((b) => `${b.surahId}:${b.ayahNumber}`)),
    [bookmarks]
  );

  /** The bookmark record per ayah key, so the reader can read its colour and note. */
  const bookmarkByKey = useMemo(
    () => new Map(bookmarks.map((b) => [`${b.surahId}:${b.ayahNumber}`, b])),
    [bookmarks]
  );
  const ayahHighlights = useMemo(() => {
    const highlights = new Map<string, string>();
    for (const bookmark of bookmarks) {
      if (bookmark.color) highlights.set(`${bookmark.surahId}:${bookmark.ayahNumber}`, bookmark.color);
    }
    return highlights;
  }, [bookmarks]);

  // Filtered surah list
  const filteredSurahs = useMemo(() => {
    const q = searchQuery.trim().replace(/[٠-٩]/g, (digit) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(digit)));
    return SURAHS.filter(
      (surah) =>
        (revelationFilter === 'all' || surah.revelationType === revelationFilter) &&
        (!q ||
          surah.name.includes(q) ||
          surah.nameLatin.toLowerCase().includes(q.toLowerCase()) ||
          String(surah.id) === q)
    );
  }, [searchQuery, revelationFilter]);

  /**
   * Both ayah searches are debounced the way the hadith screen debounces its
   * own search: every keystroke scans all 6,236 ayahs, and the surah box runs
   * the ayah search in parallel with its name filter — synchronous folding of
   * that much Arabic visibly stutters on a phone. An emptied box clears at once
   * (0ms), so backspacing never feels laggy. The 114-name filter itself stays
   * immediate, keeping the list direct under the finger.
   */
  const [ayahQueryDebounced, setAyahQueryDebounced] = useState(ayahQuery);
  const [surahQueryDebounced, setSurahQueryDebounced] = useState(searchQuery);
  useEffect(() => {
    const timer = setTimeout(() => setAyahQueryDebounced(ayahQuery), ayahQuery.trim() ? 220 : 0);
    return () => clearTimeout(timer);
  }, [ayahQuery]);
  useEffect(() => {
    const timer = setTimeout(() => setSurahQueryDebounced(searchQuery), searchQuery.trim() ? 220 : 0);
    return () => clearTimeout(timer);
  }, [searchQuery]);

  const ayahSearch = useMemo(() => searchAyahs(ayahQueryDebounced), [ayahQueryDebounced]);

  /**
   * When the user types in the surah-list search box we also run an ayah
   * full-text search in parallel, so the same query surface both surah names
   * AND matching verses without switching tabs.
   */
  const inlineSurahAyahSearch = useMemo(() => searchAyahs(surahQueryDebounced), [surahQueryDebounced]);

  const openSurah = (surah: SurahMeta) => {
    setSelectedSurah(surah);
    setFromAyah(1);
    setToAyah(null);
    setTafsirAyah(null);
    setViewMode('reader');
    recordReading({ kind: 'surah', surahId: surah.id });
  };

  /** A search result opens the reader starting at that very ayah. */
  const openAyahFromSearch = (surahId: number, ayahNumber: number) => {
    const surah = SURAHS.find((s) => s.id === surahId);
    if (!surah) return;
    setSelectedSurah(surah);
    setFromAyah(ayahNumber);
    setToAyah(null);
    setTafsirAyah(null);
    setViewMode('reader');
    recordReading({ kind: 'surah', surahId, ayah: ayahNumber });
  };

  const openHifzMode = (surah: SurahMeta) => {
    setSelectedSurah(surah);
    setFromAyah(1);
    setToAyah(surah.ayahCount);
    setTafsirAyah(null);
    setViewMode('hifz');
    recordReading({ kind: 'surah', surahId: surah.id });
  };

  // Opening a juz means "take me to where this juz starts", i.e. its first page. Resolving
  // by "first surah beginning in the juz" would be wrong: many juz start mid-surah, so that
  // would skip the opening pages (juz 4 starts on page 62, inside Al-Imran, but its first
  // boundary is Al-Nisa on 77). Deriving from the overlap list would be wrong the other way
  // — juz 30 would open Al-Mursalat (page 580, still juz 29) instead of An-Naba (582).
  const openJuz = (juzId: number) => {
    const juz = JUZ_INFO.find((j) => j.id === juzId);
    if (juz) openPage(juz.startPage);
  };

  const openPage = (page: number) => {
    setMushafPage(page);
    setHasMushafPosition(true);
    setViewMode('mushaf');
    // A jump to a chosen page is navigation, not reading: the resume spot stays.
    resumeAnchorRef.current = page;
    recordReading({ kind: 'page', page });
  };

  const updateMushafPage = (page: number) => {
    setMushafPage(page);
    setHasMushafPosition(true);
    // Every settled page goes to the history (deduped), so «آخر قرأت» follows
    // the reader even when the resume spot deliberately does not.
    recordReading({ kind: 'page', page });
    // The page we were sent to — an opening settle or a jump from anywhere —
    // re-anchors without counting. Only turning past that page walks
    // «متابعة القراءة» forward, so opening a surah, an ayah or a page from
    // another screen never moves the spot the resume button promises.
    if (page === resumeAnchorRef.current) return;
    resumeAnchorRef.current = page;
    setResumePage(page);
  };

  /** Step through ayahs inside the one sheet, rolling over into the next surah. */
  const stepTafsirAyah = useCallback(
    (delta: number) => {
      if (!tafsirAyah) return;
      const meta = getSurah(tafsirAyah.surahId);
      if (!meta) return;
      const next = tafsirAyah.ayahNumber + delta;
      if (next < 1) return;
      let target: { surahId: number; ayahNumber: number };
      if (next > meta.ayahCount) {
        const nextSurah = getSurah(tafsirAyah.surahId + 1);
        if (!nextSurah) return;
        target = { surahId: nextSurah.id, ayahNumber: 1 };
      } else {
        target = { surahId: tafsirAyah.surahId, ayahNumber: next };
      }
      setTafsirAyah(target);
      setAyahChoice(target);
    },
    [tafsirAyah],
  );

  /**
   * Writes a patch onto an ayah's bookmark, creating it when there is none yet.
   *
   * A colour or a note is a *reason* to keep an ayah, so asking for one keeps the
   * ayah too — the same record the «حفظ» button writes, only with more on it. A
   * patch value of `null` (or a note that trims to nothing) clears that field;
   * the mark itself survives, because the user chose to keep the ayah.
   */
  const saveBookmark = useCallback(
    async (
      surahId: number,
      ayahNumber: number,
      patch: { color?: string | null; note?: string },
    ) => {
      const key = `${surahId}:${ayahNumber}`;
      const found = bookmarks.find((b) => `${b.surahId}:${b.ayahNumber}` === key);
      const next: BookmarkType = found
        ? { ...found }
        : { surahId, ayahNumber, createdAt: Date.now() };

      if ('color' in patch) {
        if (patch.color) next.color = patch.color;
        else delete next.color;
      }
      if ('note' in patch) {
        const trimmed = patch.note?.trim();
        if (trimmed) next.note = trimmed;
        else delete next.note;
      }

      // `put` keeps the id when the row exists and inserts when it does not; the
      // date is what the sync layer reads to decide which side is newer.
      next.syncModifiedAt = Date.now();
      await db.bookmarks.put(next);
      await loadBookmarks();
    },
    [bookmarks, loadBookmarks],
  );

  const toggleBookmark = async (surahId: number, ayahNumber: number) => {
    const key = `${surahId}:${ayahNumber}`;
    const found = bookmarks.find((b) => `${b.surahId}:${b.ayahNumber}` === key);
    if (found) {
      await db.bookmarks.delete(found.id!);
    } else {
      await saveBookmark(surahId, ayahNumber, {});
    }
    await loadBookmarks();
  };

  /**
   * The only preference this screen keeps for the voice is how far it runs: the reader
   * has nothing else to remember, and the scope is a choice the reader makes rather
   * than a page setting.
   */
  const patchVoiceScope = useCallback((patch: { scope?: VoiceScope }) => {
    if (patch.scope) setVoiceScope(patch.scope);
  }, []);

  /**
   * Put the reader on the ayah being asked about.
   *
   * The reader is one long sheet rather than a stack of pages, so unlike the mushaf
   * there is no page to turn — the sheet simply follows the voice, and the mark under
   * the recited ayah moves with it.
   */
  const showAyah = useCallback((surahId: number, ayahNumber: number) => {
    setAyahChoice({ surahId, ayahNumber });
  }, []);

  const {
    voiceChoice,
    voiceEngaged,
    voicePhase,
    voiceTime,
    playbackRate,
    reciterId,
    voiceAudioRef,
    setVoicePlaying,
    openVoice,
    replayVoice,
    playNextAyah,
    atLastAyah,
    stopVoice,
    resetVoice,
    handleVoiceTime,
    handleVoiceEnded,
    handleVoiceRate,
    handleVoiceReciter,
    voicePlaying,
  } = useAyahVoice({
    ayahChoice,
    showAyah,
    updatePrefs: patchVoiceScope,
    voiceScope,
    onAyahChange: (surahId, ayahNumber) => {
      showAyah(surahId, ayahNumber);
    },
  });

  useEffect(() => {
    if (!voiceEngaged) setVoicePlayerOpen(false);
  }, [voiceEngaged]);

  /** Closing the window leaves the recitation running behind it. */
  const closeAyahSheet = useCallback(() => {
    setAyahSheetOpen(false);
    setTafsirAyah(null);
  }, []);

  const openAyahSheet = useCallback((choice: { surahId: number; ayahNumber: number }) => {
    setSelectedWord(null);
    setAyahChoice(choice);
    setTafsirAyah(null);
    setAyahSheetOpen(true);
  }, []);

  /** Tafsir is a step inside the same window, never a second dialog. */
  const openTafsir = useCallback((choice: { surahId: number; ayahNumber: number }) => {
    setSelectedWord(null);
    setAyahChoice(choice);
    setTafsirAyah(choice);
    setAyahSheetOpen(true);
  }, []);

  /** «تشغيل» hands the recitation to the fixed dock and gets out of its way. */
  const playFromAyah = useCallback(() => {
    openVoice();
    closeAyahSheet();
  }, [openVoice, closeAyahSheet]);

  const handleAyahPress = useCallback(
    (surahId: number, ayahNumber: number) => {
      openAyahSheet({ surahId, ayahNumber });
      resetVoice();
    },
    [openAyahSheet, resetVoice],
  );

  const setAyahColor = useCallback(
    async (color: string | null) => {
      if (!ayahChoice) return;
      await saveBookmark(ayahChoice.surahId, ayahChoice.ayahNumber, { color });
    },
    [ayahChoice, saveBookmark],
  );

  const setAyahNote = useCallback(
    async (note: string) => {
      if (!ayahChoice) return;
      await saveBookmark(ayahChoice.surahId, ayahChoice.ayahNumber, { note });
    },
    [ayahChoice, saveBookmark],
  );

  useEffect(() => {
    if (!ayahActionNotice) return;
    const timer = window.setTimeout(() => setAyahActionNotice(null), 1800);
    return () => window.clearTimeout(timer);
  }, [ayahActionNotice]);

  const copyAyahText = useCallback(async (choice: { surahId: number; ayahNumber: number }) => {
    const surah = getSurah(choice.surahId);
    const ayah = getAyah(choice.surahId, choice.ayahNumber);
    if (!surah || !ayah) return;
    try {
      await navigator.clipboard.writeText(
        composeSharePayload({
          surahId: ayah.surahId,
          surahName: surah.name,
          ayahNumber: ayah.ayahNumber,
          ayahText: ayah.text,
        }),
      );
      setAyahActionNotice('تم نسخ الآية');
    } catch {
      setAyahActionNotice('تعذر نسخ الآية');
    }
  }, []);

  const shareAyahText = useCallback(async (choice: { surahId: number; ayahNumber: number }) => {
    const surah = getSurah(choice.surahId);
    const ayah = getAyah(choice.surahId, choice.ayahNumber);
    if (!surah || !ayah) return;
    const outcome = await shareTextOrCopy(
      composeSharePayload({
        surahId: ayah.surahId,
        surahName: surah.name,
        ayahNumber: ayah.ayahNumber,
        ayahText: ayah.text,
      }),
    );
    setAyahActionNotice(
      outcome === 'cancelled'
        ? null
        : outcome === 'failed'
          ? 'تعذرت المشاركة'
          : outcome === 'copied'
            ? 'تم نسخ الآية'
            : 'تمت المشاركة',
    );
  }, []);

  /**
   * Whether this ayah is the one sounding right now.
   *
   * Being the open ayah is not enough: a reader who opened an ayah to read its tafsir
   * has not recited anything, and a medallion that claims otherwise is a lie told in
   * the margin. It lights only while this very ayah's recitation is engaged and the
   * element is actually playing — which is what the mark under «تُتلى الآن» means.
   */
  const isReciting = useCallback(
    (surahId: number, ayahNumber: number) =>
      voiceEngaged &&
      voicePlaying &&
      voiceChoice?.surahId === surahId &&
      voiceChoice?.ayahNumber === ayahNumber,
    [voiceEngaged, voicePlaying, voiceChoice],
  );

  /**
   * A new surah is a new place.
   *
   * The ayah window and the word sheet both speak about a specific ayah of a specific
   * surah — a title naming it, a recitation aimed at it, a mark drawn under it — so
   * neither survives a move to another surah. What the reader used to do by remounting
   * its whole audio panel on `key={surah.id}` is said here in one line instead.
   *
   * It sits below the voice hook on purpose: the dependency list is read during the
   * render, and the closing callbacks are not in scope above the hook that makes them.
   */
  useEffect(() => {
    if (!selectedSurah) return;
    stopVoice();
    closeAyahSheet();
    setSelectedWord(null);
  }, [selectedSurah, stopVoice, closeAyahSheet]);

  // ── Which words of the open surah carry a meaning ────────────────────────────
  // The bundled index is asked for once and remembered, so opening a surah costs a
  // lookup rather than a request. The installed dump, if there is one, is folded in
  // over the top of it: a dump can be newer than this build's copy of the index.
  const { installed: wordMeaningsInstalled } = useWordMeanings();
  const [bundledIndex, setBundledIndex] = useState<WordMeaningIndex | null>(null);
  const [surahMeanings, setSurahMeanings] = useState<Map<number, Set<number>>>(new Map());

  useEffect(() => {
    setListLoading(true);
    const timer = window.setTimeout(() => setListLoading(false), 350);
    return () => window.clearTimeout(timer);
  }, [browseMode]);

  useEffect(() => {
    let cancelled = false;
    void loadBundledMeaningIndex().then((index) => {
      if (!cancelled) setBundledIndex(index);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (!selectedSurah || !wordMeaningsInstalled) {
      setSurahMeanings(new Map());
      return;
    }
    let cancelled = false;
    void getSurahWordMeanings(selectedSurah.id).then((ayahs) => {
      if (cancelled) return;
      const next = new Map<number, Set<number>>();
      for (const [ayahNumber, hits] of ayahs) {
        const indexes = new Set(hits.map((hit) => hit.wordIndex));
        if (indexes.size > 0) next.set(ayahNumber, indexes);
      }
      setSurahMeanings(next);
    }).catch((cause: unknown) => {
      console.error('Unable to load word-meaning markers for the reader:', cause);
      if (!cancelled) setSurahMeanings(new Map());
    });
    return () => {
      cancelled = true;
    };
  }, [selectedSurah, wordMeaningsInstalled]);

  const meaningWords = useMemo(() => {
    const merged = new Map<string, ReadonlySet<number>>();
    if (!selectedSurah) return merged;
    if (bundledIndex) {
      for (const ayah of getAyahs(selectedSurah.id, 1, selectedSurah.ayahCount)) {
        const hits = bundledIndex[`${ayah.surahId}:${ayah.ayahNumber}`];
        if (hits && hits.length > 0) merged.set(`${ayah.surahId}:${ayah.ayahNumber}`, new Set(hits));
      }
    }
    for (const [ayahNumber, indexes] of surahMeanings) {
      merged.set(`${selectedSurah.id}:${ayahNumber}`, indexes);
    }
    return merged;
  }, [bundledIndex, surahMeanings, selectedSurah]);

  /**
   * A word has been pressed.
   *
   * The mark came from the index, so the reader is told at once that this word is
   * worth pressing — and the sheet is where the meaning lives, whether or not the
   * books that write it out have been downloaded yet. It says what it is waiting
   * for, and offers the one tap that fetches them.
   */
  const handleWordPress = useCallback(
    (surahId: number, ayahNumber: number, word: string, wordPosition: number) => {
      const surahName = getSurah(surahId)?.name;
      if (!surahName) return;
      // …and the ayah's window goes down for the same reason: its recitation is aimed
      // at the ayah the word belongs to, and two sheets stacked on one press is not a
      // screen anyone asked for.
      closeAyahSheet();
      setSelectedWord({ surahId, surahName, ayahNumber, word, wordPosition });
    },
    [closeAyahSheet],
  );

  // ---- LIST VIEW ----
  if (viewMode === 'list') {
    return (
      <div className="space-y-6 pb-6">
        {/* Enhanced Hero Section */}
        <section className="app-brand-panel relative isolate overflow-hidden rounded-[2rem] bg-linear-to-br from-primary-600 via-primary-700 to-primary-900 px-5 py-6 text-white shadow-2xl md:px-8 md:py-8">
          {/* One quiet tessellation at 6% — the same veil as home and prayer. */}
          <div className="qura-hero-pattern" aria-hidden="true" />

          <div className="relative flex flex-col gap-4 md:flex-row md:items-start md:justify-between md:gap-6">
            <div className="flex-1 min-w-0">
              <div className="mb-3 inline-flex items-center gap-2 rounded-full bg-white/10 px-3 py-1.5 backdrop-blur-xs">
                <span className="h-2 w-2 rounded-full bg-gold-400 animate-pulse" />
                <p className="text-xs font-semibold tracking-wide text-white/90">نور وهدى للقلوب</p>
              </div>
              <h1 className="qura-hero-title bg-linear-to-r from-white to-white/80 bg-clip-text font-bold">
                القرآن الكريم
              </h1>
              <p className="qura-hero-copy mt-3 max-w-md text-white/80">
                اقرأ، واستمع، وتتبع تلاوتك مع كتاب الله العزيز
              </p>
            </div>
            <div className="flex h-14 w-14 shrink-0 items-center justify-center rounded-3xl border-2 border-white/20 bg-white/15 shadow-2xl backdrop-blur-md md:h-20 md:w-20">
              <BookOpen size={36} strokeWidth={1.5} />
            </div>
          </div>

          {/* The CTA leads; the three counts stack directly under it on a phone so
              they never crowd the title or wrap into an orphan. */}
          <div className="relative mt-6 flex flex-col gap-3 md:flex-row md:flex-wrap md:items-center">
            <button
              onClick={() => {
                // Land on the pinned spot — not on wherever a jump from
                // another screen left the view.
                if (resumePage !== null) {
                  resumeAnchorRef.current = resumePage;
                  setMushafPage(resumePage);
                  setHasMushafPosition(true);
                }
                setViewMode('mushaf');
              }}
              className="group inline-flex min-h-12 items-center justify-center gap-2.5 rounded-2xl bg-white px-5 py-3 text-base font-bold text-primary-800 shadow-lg transition-all hover:scale-105 hover:bg-primary-50 hover:shadow-xl focus-visible:outline-hidden focus-visible:ring-4 focus-visible:ring-white/50"
            >
              <BookText size={20} className="group-hover:scale-110 transition-transform" />
              {resumePage !== null
                ? `متابعة من موضعك · الصفحة ${toArabicNumber(resumePage)}`
                : 'افتح المصحف'}
            </button>
            <button
              type="button"
              onClick={() => navigate('recitation')}
              className="inline-flex min-h-12 items-center justify-center gap-2.5 rounded-2xl border border-white/35 bg-white/10 px-5 py-3 text-base font-bold text-white shadow-sm backdrop-blur-xs transition-all hover:bg-white/20 focus-visible:outline-hidden focus-visible:ring-4 focus-visible:ring-white/50"
            >
              <Headphones size={20} aria-hidden="true" />
              استمع للسور كاملة
            </button>
            <div className="grid grid-cols-3 gap-2 sm:flex sm:items-center">
              <div className="rounded-2xl border border-white/20 bg-white/10 px-3 py-2.5 text-center backdrop-blur-xs sm:px-4">
                <p className="text-xs text-white/70">السور</p>
                <p className="text-lg font-bold">{toArabicNumber(SURAHS.length)}</p>
              </div>
              <div className="rounded-2xl border border-white/20 bg-white/10 px-3 py-2.5 text-center backdrop-blur-xs sm:px-4">
                <p className="text-xs text-white/70">الأجزاء</p>
                <p className="text-lg font-bold">{toArabicNumber(JUZ_INFO.length)}</p>
              </div>
              <div className="rounded-2xl border border-white/20 bg-white/10 px-3 py-2.5 text-center backdrop-blur-xs sm:px-4">
                <p className="text-xs text-white/70">الصفحات</p>
                <p className="text-lg font-bold">{toArabicNumber(TOTAL_QURAN_PAGES)}</p>
              </div>
            </div>
          </div>
        </section>


        {/* Khatmah (Quran completion) plan */}
        <KhatmahCard />
        {/* Enhanced Browse Mode Tabs */}
        <div className="sticky top-0 z-40 rounded-3xl border-2 border-primary-200/80 bg-white/95 p-1.5 shadow-xl backdrop-blur-lg dark:border-primary-800/60 dark:bg-primary-950/90">
          <div className="grid grid-cols-4 gap-1.5">
            {([
              { mode: 'surah' as const, label: 'السور', icon: BookOpen, desc: 'تصفح جميع السور' },
              { mode: 'juz' as const, label: 'الأجزاء', icon: Layers, desc: 'تقسيم ٣٠ جزء' },
              { mode: 'page' as const, label: 'الصفحات', icon: BookText, desc: `${toArabicNumber(TOTAL_QURAN_PAGES)} صفحة` },
              { mode: 'ayah' as const, label: 'الآيات', icon: Search, desc: 'ابحث في النص' },
            ]).map((tab) => (
              <button
                key={tab.mode}
                onClick={() => setBrowseMode(tab.mode)}
                aria-pressed={browseMode === tab.mode}
                className={`group relative flex flex-col items-center justify-center gap-1.5 rounded-2xl py-3 px-2 transition-all duration-300 ${
                  browseMode === tab.mode
                    ? 'bg-gradient-to-br from-primary-600 to-primary-700 text-white shadow-lg dark:from-primary-700 dark:to-primary-800'
                    : 'text-primary-500 hover:bg-primary-50 hover:text-primary-700 dark:text-primary-400 dark:hover:bg-primary-900/50 dark:hover:text-primary-100'
                }`}
              >
                <tab.icon size={20} strokeWidth={2} className={`transition-transform ${browseMode === tab.mode ? 'scale-110' : 'group-hover:scale-110'}`} />
                <span className="text-sm font-bold">{tab.label}</span>
                <span className="text-xs leading-tight opacity-80">{tab.desc}</span>
              </button>
            ))}
          </div>
        </div>

        {browseMode === 'surah' && (
          <>
            {/* One capped, RTL-aware search field for the surah shelf. */}
            <div className="app-search-wrap">
              <Search size={20} className="app-search-icon" aria-hidden="true" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="ابحث باسم السورة أو رقمها..."
                aria-label="ابحث عن سورة"
                className="app-search-input app-search-input--clear text-base outline-none focus-visible:ring-2 focus-visible:ring-[var(--primary)]"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  aria-label="مسح البحث"
                  className="app-search-clear focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--primary)]"
                >
                  <X size={18} aria-hidden="true" />
                </button>
              )}
            </div>

            {/* Enhanced Filter Chips */}
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div className="flex items-center gap-2 rounded-2xl bg-primary-50/90 p-1.5 shadow-inner dark:bg-primary-900/40">
                {([
                  { value: 'all' as const, label: 'الكل', icon: BookOpen },
                  { value: 'meccan' as const, label: 'مكية', icon: null },
                  { value: 'medinan' as const, label: 'مدنية', icon: null },
                ]).map((filter) => (
                  <button
                    key={filter.value}
                    onClick={() => setRevelationFilter(filter.value)}
                    aria-pressed={revelationFilter === filter.value}
                    className={`flex items-center gap-1.5 rounded-xl px-4 py-2.5 text-sm font-semibold transition-all duration-300 ${
                      revelationFilter === filter.value
                        ? 'bg-white text-primary-700 shadow-md dark:bg-primary-800 dark:text-primary-100'
                        : 'text-gray-500 hover:bg-white/70 hover:text-primary-700 dark:text-gray-400 dark:hover:bg-primary-800/70 dark:hover:text-primary-100'
                    }`}
                  >
                    {filter.icon && <filter.icon size={14} />}
                    {filter.label}
                  </button>
                ))}
              </div>
              <div className="flex items-center gap-2 rounded-2xl bg-primary-100/80 px-4 py-2 dark:bg-primary-900/40">
                <span className="text-xs text-gray-600 dark:text-gray-400">النتائج:</span>
                <span className="text-sm font-bold text-primary-700 dark:text-primary-200">{toArabicNumber(filteredSurahs.length)}</span>
              </div>
            </div>

            {/* Enhanced Surah List */}
            {listLoading ? (
              <div className="grid auto-rows-fr grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
                {Array.from({ length: 6 }, (_, index) => (
                  <div key={index} className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-4">
                    <Skeleton lines={3} />
                  </div>
                ))}
              </div>
            ) : filteredSurahs.length > 0 ? (
              <div className="grid auto-rows-fr grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
                {filteredSurahs.map((surah) => (
                  <SurahListItem
                    key={surah.id}
                    surah={surah}
                    // The whole card is the way in: pressing a surah opens its
                    // memorisation page — the one the list exists to lead to. It used
                    // to open the reader instead, with a small «حفظ» chip beside it
                    // for the memorisation page: the bigger, more obvious target went
                    // to the lesser of the two destinations. One card, one way in.
                    onOpen={() => openHifzMode(surah)}
                  />
                ))}
              </div>
            ) : (
              <div className="rounded-3xl border-2 border-dashed border-primary-300 bg-linear-to-br from-white/50 to-primary-50/50 px-6 py-12 text-center shadow-inner dark:border-primary-800 dark:from-primary-950/50 dark:to-primary-900/50">
                <div className="mx-auto mb-4 flex h-16 w-16 items-center justify-center rounded-2xl bg-primary-100 dark:bg-primary-800">
                  <Search size={32} className="text-primary-400 dark:text-primary-500" />
                </div>
                <p className="text-lg font-bold text-primary-800 dark:text-primary-100">لم نعثر على سورة مطابقة</p>
                <p className="mt-2 text-sm text-gray-500 dark:text-gray-400">جرّب اسمًا أو رقمًا مختلفًا، أو غيّر نوع السور</p>
              </div>
            )}

            {/* ── Inline ayah text results ── */}
            {searchQuery.trim() && (
              <div className="space-y-3">
                {/* Divider with label */}
                <div className="flex items-center gap-3">
                  <div className="h-px flex-1 bg-primary-200 dark:bg-primary-800" />
                  <span className="rounded-xl bg-primary-100 px-3 py-1 text-xs font-bold text-primary-700 dark:bg-primary-900 dark:text-primary-300">
                    نتائج في نص القرآن
                  </span>
                  <div className="h-px flex-1 bg-primary-200 dark:bg-primary-800" />
                </div>

                {inlineSurahAyahSearch.results.length === 0 ? (
                  <p className="text-center text-sm text-gray-400 dark:text-gray-500 py-4">
                    لا توجد آيات مطابقة للنص المكتوب
                  </p>
                ) : (
                  <>
                    <div className="flex items-center justify-end">
                      <div className="flex items-center gap-2 rounded-2xl bg-primary-100/80 px-4 py-2 dark:bg-primary-900/40">
                        <span className="text-xs text-gray-600 dark:text-gray-400">الآيات:</span>
                        <span className="text-sm font-bold text-primary-700 dark:text-primary-200">
                          {toArabicNumber(inlineSurahAyahSearch.total)}
                        </span>
                        {inlineSurahAyahSearch.total > inlineSurahAyahSearch.results.length && (
                          <span className="text-[0.625rem] text-gray-500 dark:text-gray-400">
                            (أول {toArabicNumber(inlineSurahAyahSearch.results.length)})
                          </span>
                        )}
                      </div>
                    </div>
                    <div className="space-y-3 md:max-w-3xl">
                      {inlineSurahAyahSearch.results.map((result) => (
                        <button
                          key={`${result.surahId}:${result.ayahNumber}`}
                          type="button"
                          onClick={() => openAyahFromSearch(result.surahId, result.ayahNumber)}
                          className="group w-full rounded-3xl border-2 border-primary-100 bg-white p-5 text-right shadow-xs transition-all hover:-translate-y-0.5 hover:border-primary-300 hover:shadow-md dark:border-primary-800/60 dark:bg-primary-900/30 dark:hover:border-primary-700"
                        >
                          <p className="quran-text text-lg text-primary-900 dark:text-primary-50" dir="rtl">
                            {result.text}
                          </p>
                          <p className="mt-3 flex items-center justify-between text-xs text-primary-600 dark:text-primary-300">
                            <span>
                              سورة {result.surahName} — الآية {toArabicNumber(result.ayahNumber)}
                            </span>
                            <span className="flex items-center gap-1 opacity-0 transition-opacity group-hover:opacity-100">
                              افتح في القارئ <ChevronLeft size={14} />
                            </span>
                          </p>
                        </button>
                      ))}
                    </div>
                  </>
                )}
              </div>
            )}
          </>
        )}

            {browseMode === 'ayah' && (
              <AyahSearchPanel
                ayahQuery={ayahQuery}
                setAyahQuery={setAyahQuery}
                ayahSearch={ayahSearch}
                openAyahFromSearch={openAyahFromSearch}
              />
            )}

            {browseMode === 'juz' && <JuzGrid openJuz={openJuz} />}

        {browseMode === 'page' && <PageBrowser onSelectPage={openPage} />}
      </div>
    );
  }

  // ---- READER / HIFZ VIEW ----
  if (viewMode === 'reader' || viewMode === 'hifz') {
    if (!selectedSurah) return null;
    const ayahs = getAyahs(selectedSurah.id, fromAyah, toAyah ?? selectedSurah.ayahCount);
    const isHifz = viewMode === 'hifz';
    const openingAyah = ayahs.find((ayah) => ayah.ayahNumber === 1);
    const opening = openingAyah ? splitBasmala(openingAyah.text) : null;
    const separateBasmala = opening?.basmala && opening.rest ? opening.basmala : null;

    return (
      <>
      <div className="mx-auto max-w-[56rem] space-y-4 pb-4">
        <ReaderHeader setViewMode={setViewMode} isHifz={isHifz} setFontSize={setFontSize} />

        <HifzControls
          isHifz={isHifz}
          selectedSurah={selectedSurah}
          fromAyah={fromAyah}
          setFromAyah={setFromAyah}
          toAyah={toAyah}
          setToAyah={setToAyah}
          hideText={hideText}
          setHideText={setHideText}
          hideWordByWord={hideWordByWord}
          setHideWordByWord={setHideWordByWord}
          onStartTest={() => setShowHifzTest(true)}
        />

        {/* The printed page this reader is standing on: whichever ayah the recitation
            holds, then whichever one is chosen, then where the surah opens. The margin
            and the folio both name that one page — as they do on a leaf in the reader. */}
        {(() => {
          const currentAyah = ayahChoice?.ayahNumber ?? 1;
          const currentPage = getAyahPage(selectedSurah, currentAyah);
          const sajdahAyahs = new Set(
            SAJDAH_AYAHS.filter((s) => s.surahId === selectedSurah.id).map((s) => s.ayah),
          );

          // The reader runs its text as one justified paragraph, the way a printed page
          // does — the prostration sign is set inline at the end of its own ayah, inside
          // the same unbreakable tail as the medallion, so it never strands alone.
          const renderAyah = (ayah: AyahText) => (
            <AyahSpan
              key={`${ayah.surahId}:${ayah.ayahNumber}`}
              sajdah={sajdahAyahs.has(ayah.ayahNumber)}
              ayah={ayah.ayahNumber === 1 && separateBasmala ? { ...ayah, text: opening!.rest } : ayah}
              isHifz={isHifz}
              bookmarked={bookmarkedKeys.has(`${ayah.surahId}:${ayah.ayahNumber}`)}
              color={bookmarkByKey.get(`${ayah.surahId}:${ayah.ayahNumber}`)?.color}
              hideText={hideText}
              hideWordByWord={hideWordByWord}
              selected={ayahChoice?.surahId === ayah.surahId && ayahChoice?.ayahNumber === ayah.ayahNumber}
              activeAudio={isReciting(ayah.surahId, ayah.ayahNumber)}
              meaningWords={meaningWords}
              onToggleBookmark={() => toggleBookmark(ayah.surahId, ayah.ayahNumber)}
              onShowTafsir={() =>
                openTafsir({ surahId: ayah.surahId, ayahNumber: ayah.ayahNumber })
              }
              onShowChoice={() => handleAyahPress(ayah.surahId, ayah.ayahNumber)}
              onWordPress={handleWordPress}
            />
          );

          return (
            /* The reader caps the sheet at 42rem and centres it in its scroll; this leaf
               takes the very same wrapper, so both screens set type on one sheet of one
               measure — same words per line, same page proportions. */
            <>
              <div className="mushaf-leaf mushaf-leaf--column">
                <div
                  className="mushaf-page mushaf-page--continuous"
                  style={{ '--fs': `${Math.round(fontSize * viewportStep)}px` } as CSSProperties}
                >
                  <MushafFrameDecoration />
                  <header className="mushaf-banner">
                    <div className="mushaf-banner__name">سورة {selectedSurah.name}</div>
                    <div className="mushaf-banner__meta">
                      {selectedSurah.revelationType === 'meccan' ? 'مكية' : 'مدنية'} · {toArabicNumber(selectedSurah.ayahCount)} آية
                    </div>
                  </header>

                  <div className="mushaf-margin" aria-hidden="true">
                    <span>الجزء {toArabicNumber(getJuzForPage(currentPage))}</span>
                    <span>الحزب {toArabicNumber(getHizbForPage(currentPage))}</span>
                  </div>

                  {separateBasmala && (
                    <p className="mushaf-basmala">
                      <span className="mushaf-basmala__rule" aria-hidden="true" />
                      {separateBasmala}
                      <span className="mushaf-basmala__rule" aria-hidden="true" />
                    </p>
                  )}

                  <p className="mushaf-body">{ayahs.map(renderAyah)}</p>

                  <div className="mushaf-folio">{toArabicNumber(currentPage)}</div>
                </div>
              </div>

              {/* The one window for a pressed ayah: تفسير swaps its body behind a
                  back button; تشغيل hands the voice to the dock below. The mark,
                  its colour and its note are answers inside this same window. */}
              <AyahVoiceSheet
                open={ayahSheetOpen}
                ayahChoice={ayahChoice}
                tafsirAyah={tafsirAyah}
                panelRef={ayahChoicePanelRef}
                onClose={closeAyahSheet}
                onBackFromTafsir={() => setTafsirAyah(null)}
                onNavigateTafsir={stepTafsirAyah}
                onOpenTafsir={() => ayahChoice && openTafsir(ayahChoice)}
                onPlay={playFromAyah}
                voicePlaying={voicePlaying}
                actions={
                  ayahChoice
                    ? {
                        onCopy: () => void copyAyahText(ayahChoice),
                        onShare: () => void shareAyahText(ayahChoice),
                        highlightColor: ayahChoice
                          ? (getHighlightColor(
                              bookmarkByKey.get(`${ayahChoice.surahId}:${ayahChoice.ayahNumber}`)?.color ?? '',
                            )?.id ?? null)
                          : null,
                        onSetHighlightColor: (color) => void setAyahColor(color),
                        bookmarked: bookmarkedKeys.has(
                          `${ayahChoice.surahId}:${ayahChoice.ayahNumber}`,
                        ),
                        onToggleBookmark: () =>
                          void toggleBookmark(ayahChoice.surahId, ayahChoice.ayahNumber),
                        note: bookmarkByKey.get(`${ayahChoice.surahId}:${ayahChoice.ayahNumber}`)?.note,
                        onSaveNote: (note) => void setAyahNote(note),
                      }
                    : undefined
                }
                actionNotice={ayahActionNotice}
              />

              {/* The audio element and its 56px dock live outside every sheet. */}
              <AyahVoiceDock
                ayah={voiceChoice}
                engaged={voiceEngaged}
                playing={voicePlaying}
                phase={voicePhase}
                time={voiceTime}
                rate={playbackRate}
                reciterId={reciterId}
                audioRef={voiceAudioRef}
                setPlaying={setVoicePlaying}
                onTime={handleVoiceTime}
                onEnded={handleVoiceEnded}
                onToggle={openVoice}
                onReplay={replayVoice}
                onNext={playNextAyah}
                nextDisabled={atLastAyah}
                onStop={stopVoice}
                onExpand={() => setVoicePlayerOpen(true)}
                onRate={handleVoiceRate}
              />
              <AyahVoicePlayerSheet
                open={voicePlayerOpen}
                ayah={voiceChoice}
                playing={voicePlaying}
                phase={voicePhase}
                time={voiceTime}
                rate={playbackRate}
                reciterId={reciterId}
                nextDisabled={atLastAyah}
                panelRef={voicePlayerPanelRef}
                onClose={() => setVoicePlayerOpen(false)}
                onToggle={openVoice}
                onReplay={replayVoice}
                onNext={playNextAyah}
                onStop={stopVoice}
                onRate={handleVoiceRate}
                onReciterChange={handleVoiceReciter}
              />
            </>
          );
        })()}

        <ReaderNavigation selectedSurah={selectedSurah} openSurah={openSurah} />

        {!hasFullText(selectedSurah.id) && (
          <p className="text-xs text-center text-gray-400 dark:text-gray-500 leading-relaxed">
            * نص هذه السورة غير مُضمَّن في التطبيق بعد، لذا تُعرض الآيات دون نص.
            يمكنك تصفّح المصحف للاطلاع على الصفحات المتاحة فقط.
          </p>
        )}

        <p className="text-xs text-center text-gray-400 dark:text-gray-500">
          {isHifz
            ? 'اضغط على الآية لتعليمها وفتح نافذتها: التلاوة بالقارئ الذي تختاره، والتفسير، ولون التمييز'
            : 'اضغط على أي آية لفتح نافذتها: التفسير والتلاوة، أو على كلمة ملوّنة لمعرفة معناها'}
        </p>
      </div>

      {/* A pressed word's meaning — the same sheet the mushaf opens, so a reader who
          knows a word from one screen meets it again on the other. */}
      <WordAnalysisSheet selectedWord={selectedWord} onClose={() => setSelectedWord(null)} />

      {showHifzTest && selectedSurah && (
        <HifzTestModal
          surah={selectedSurah}
          fromAyah={fromAyah}
          toAyah={toAyah ?? selectedSurah.ayahCount}
          onClose={() => setShowHifzTest(false)}
        />
      )}
      </>
    );
  }

  // ---- MUSHAF VIEW ----
  if (viewMode === 'mushaf') {
    return (
      <MushafReader
        settings={settings}
        initialPage={mushafPage}
        onClose={() => setViewMode('list')}
        onPageChange={updateMushafPage}
        ayahHighlights={ayahHighlights}
        onAyahMarkChange={loadBookmarks}
      />
    );
  }

  return null;
}
