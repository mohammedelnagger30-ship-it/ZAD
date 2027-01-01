import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { CSSProperties, TouchEvent as ReactTouchEvent, WheelEvent as ReactWheelEvent } from 'react';
import { MushafPage } from '@/components/mushaf/MushafPage';
import { JumpSheet } from '@/components/mushaf/JumpSheet';
import { OptionsSheet } from '@/components/mushaf/OptionsSheet';
import { MushafHeader } from '@/components/mushaf/MushafHeader';
import { MushafDock } from '@/components/mushaf/MushafDock';
import { AyahVoiceSheet } from '@/components/mushaf/AyahVoiceSheet';
import { AyahVoiceDock } from '@/components/mushaf/AyahVoiceDock';
import { AyahVoicePlayerSheet } from '@/components/mushaf/AyahVoicePlayerSheet';
import { WordAnalysisSheet, type SelectedQuranWord } from '@/components/mushaf/WordAnalysisSheet';
import { useAyahVoice } from '@/hooks/useAyahVoice';
import { useViewportStep, useViewportWidth } from '@/hooks/useViewportStep';
import {
  ZOOM_STEP,
  ZOOM_MIN,
  ZOOM_MAX,
  PAGE_KEYBOARD_STEP,
  SWIPE_DISTANCE,
  PREFS_KEY,
  LEAF_PRELOAD,
  LEAF_CHUNK,
  LEAF_WINDOW,
  LEAF_HEADROOM,
  MAX_LINE_WORD_GAPS,
  clampNumber,
  loadPrefs,
  resolvePaper,
  mushafTextColumnWidth,
  type MushafPrefs,
  type MushafResolvedPaper,
  type Orientation,
  type JumpTarget,
  type SheetName,
} from '@/components/mushaf/readerConfig';
import { COLUMN_EM } from '@/data/mushafFlow';
import { useWordMeanings } from '@/hooks/useContent';
import { getWordMeanings } from '@/utils/quran/wordMeaningsService';
import { getSurah, getAyahPage, getJuzForPage, getSurahsForPage } from '@/data/surahs';
import { getTotalPages, getHizbForPage } from '@/data/mushafPages';
import { getAyah } from '@/data/quranText';
import { composeSharePayload, shareTextOrCopy } from '@/utils/shareCard';
import { getHighlightColor } from '@/utils/quran/ayahHighlights';
import { db, type Bookmark as AyahBookmark, type Settings } from '@/db/database';
import { creditKhatmahPage } from '@/utils/quran/khatmah';
import { trustedNow } from '@/utils/clock';

interface MushafReaderProps {
  settings: Settings;
  initialPage?: number;
  onClose: () => void;
  /** Reported on every turn, so the caller can reopen the reader where it was left. */
  onPageChange?: (page: number) => void;
  ayahHighlights: ReadonlyMap<string, string>;
  /** Reloads the caller's bookmark map after a colour is saved here. */
  onAyahMarkChange?: () => void | Promise<void>;
}


export function MushafReader({
  settings,
  initialPage = 1,
  onClose,
  onPageChange,
  ayahHighlights,
  onAyahMarkChange,
}: MushafReaderProps) {
  const totalPages = getTotalPages();
  const startPage = Math.min(totalPages, Math.max(1, Math.round(initialPage) || 1));

  const [currentPage, setCurrentPage] = useState(startPage);
  const [prefs, setPrefs] = useState<MushafPrefs>(loadPrefs);
  // Only read when `auto` is selected. A single timeout to the next hour boundary
  // keeps the sheet in step with the device clock without a per-minute repaint.
  const [paperNow, setPaperNow] = useState(() => trustedNow());
  const [sheet, setSheet] = useState<SheetName | null>(null);
  const [jumpTarget, setJumpTarget] = useState<JumpTarget>('surah');
  const [pageField, setPageField] = useState('');
  const [turnDir, setTurnDir] = useState<'next' | 'prev'>('next');
  const [bookmarkedPages, setBookmarkedPages] = useState<Set<number>>(() => new Set<number>());
  const bookmarkedPagesRef = useRef(bookmarkedPages);
  const bookmarkTouchedPagesRef = useRef(new Set<number>());
  const bookmarkWritesRef = useRef(new Map<number, Promise<void>>());
  const [bookmarkError, setBookmarkError] = useState<string | null>(null);
  const [tafsirAyah, setTafsirAyah] = useState<{ surahId: number; ayahNumber: number } | null>(null);
  /** The ayah window's own state — the voice can go on after it closes. */
  const [ayahSheetOpen, setAyahSheetOpen] = useState(false);
  const [selectedWord, setSelectedWord] = useState<SelectedQuranWord | null>(null);
  const { installed: wordMeaningsInstalled } = useWordMeanings();
  const wordLookupRef = useRef(0);
  // ---- Page‑read progress tracking ----
  const [readPages, setReadPages] = useState<Set<number>>(() => {
    try {
      const stored = localStorage.getItem('qran-read-pages');
      return stored ? new Set<number>(JSON.parse(stored)) : new Set<number>();
    } catch {
      return new Set<number>();
    }
  });

  // Update progress whenever the current page changes.
  //
  // The write lives outside the updater, not inside it. A React updater is
  // free to run more than once for the same change — it does under StrictMode,
  // and it does whenever React re-invokes it while re-rendering — so a
  // localStorage write placed there was a side effect from a function the
  // framework re-enters at will. Returning the same Set when the page is
  // already counted also keeps the object identical, so a re-visit costs no
  // render and no write.
  useEffect(() => {
    if (!readPages.has(currentPage)) {
      const next = new Set(readPages);
      next.add(currentPage);
      setReadPages(next);
      try {
        localStorage.setItem('qran-read-pages', JSON.stringify(Array.from(next)));
      } catch {
        /* A page read that can't be remembered costs nothing. */
      }
    }
    onPageChange?.(currentPage);
  }, [currentPage, onPageChange, readPages]);

  // The khatmah plan follows the reader: landing on a page past the plan's
  // cursor advances it there — forward only, since re-reading and jumping
  // backwards claim no new ground. Never on the opening settle, so a fresh plan
  // reopened at yesterday's page doesn't inherit it before a page is turned.
  const landedPageRef = useRef(startPage);
  useEffect(() => {
    if (currentPage === landedPageRef.current) return;
    landedPageRef.current = currentPage;
    void creditKhatmahPage(currentPage);
  }, [currentPage]);

  const progressInfo = `قراءة ${readPages.size} من ${totalPages} صفحة (${Math.round((readPages.size / totalPages) * 100)} ٪)`;
  /**
   * The ayah last pressed, and which of its two uses the reader is being asked
   * about: the meaning behind «التفسير», the voice behind «التلاوة».
   */
  const [ayahChoice, setAyahChoice] = useState<{ surahId: number; ayahNumber: number } | null>(null);
  const [ayahMark, setAyahMark] = useState<AyahBookmark | null>(null);
  const [ayahActionNotice, setAyahActionNotice] = useState<string | null>(null);
  const orientation = prefs.orientation;
  /**
   * What the transport carries: this one ayah, or the surah through it. It is a
   * preference rather than a mood — a reader who came back for a whole surah is
   * not asked again — so it lives with the rest of them, saved under the same key
   * and read back the next time the mushaf opens.
   */
  const voiceScope = prefs.scope;

  /**
   * The window of sheets the vertical stack has in the DOM. Horizontal mode never
   * touches it: it renders one page, and comes back to this window if the reader
   * switches to the stack later.
   */
  const [leaves, setLeaves] = useState(() => ({
    first: startPage,
    last: Math.min(totalPages, startPage + LEAF_PRELOAD - 1),
  }));

  const currentPageRef = useRef(startPage);
  const leavesRef = useRef(leaves);
  const anchorRef = useRef<{ page: number; top: number; scrollTop: number } | null>(null);
  /** A jump whose sheet is not mounted yet, landed the moment the stack has it. */
  const pendingLeafRef = useRef<number | null>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const sheetPanelRef = useRef<HTMLDivElement>(null);
  /** The ayah's own panel: it can sit under the tafsir, which takes the focus. */
  const ayahPanelRef = useRef<HTMLDivElement>(null);
  /** Whether the ayah's sheet is up, so a new focus ask is an opening, not an advance. */
  const ayahSheetOpenRef = useRef(false);
  /** The expanded player is a separate window; the dock is its compact face. */
  const voicePlayerPanelRef = useRef<HTMLDivElement>(null);
  const [voicePlayerOpen, setVoicePlayerOpen] = useState(false);
  const touchStartRef = useRef<{ x: number; y: number } | null>(null);
  const touchEndRef = useRef<{ x: number; y: number } | null>(null);

  const leafEl = useCallback(
    (page: number) => scrollRef.current?.querySelector<HTMLElement>(`[data-page="${page}"]`) ?? null,
    [],
  );

  /** Put the top of a sheet level with the top of the reading area. */
  const scrollToLeaf = useCallback(
    (page: number) => {
      const container = scrollRef.current;
      const el = leafEl(page);
      if (!container || !el) return false;
      // Scroll coordinates start at the content box, `getBoundingClientRect` at the
      // border box: without the scroller's own padding a jump lands the sheet a
      // gutter too high, touching the top bar.
      const gutter = parseFloat(getComputedStyle(container).paddingTop) || 0;
      container.scrollTop += el.getBoundingClientRect().top - container.getBoundingClientRect().top - gutter;
      return true;
    },
    [leafEl],
  );

  /**
   * Land on a sheet now if the stack already holds it, and remember it if the stack is
   * still rendering — a jump is asked for in an event, but the sheet it is aiming at may
   * only exist after the commit that follows it.
   */
  const landOnLeaf = useCallback(
    (page: number) => {
      pendingLeafRef.current = scrollToLeaf(page) ? null : page;
    },
    [scrollToLeaf],
  );

  // The other half of `landOnLeaf`: sheet present, jump owed, land on it. Runs before
  // the browser paints, so the reader never sees the old position first.
  useLayoutEffect(() => {
    const target = pendingLeafRef.current;
    if (target === null) return;
    if (orientation !== 'vertical') {
      pendingLeafRef.current = null;
      return;
    }
    if (scrollToLeaf(target)) pendingLeafRef.current = null;
  }, [leaves, orientation, scrollToLeaf]);

  /**
   * Slide the window. Moving its head changes where every sheet below it sits in the
   * document, so the sheet that stays visible across the change is measured first and
   * the scroller is corrected by however far that sheet moved — the pages are meant to
   * arrive and leave underneath the eye, not to jump it.
   */
  const applyLeaves = useCallback(
    (next: { first: number; last: number }) => {
      const prev = leavesRef.current;
      if (prev.first === next.first && prev.last === next.last) return;
      if (next.first !== prev.first) {
        const anchorPage = next.first > prev.first ? next.first : prev.first;
        const container = scrollRef.current;
        const el = leafEl(anchorPage);
        // A sheet that is not in the document yet (the stack is re-opening around a
        // jumped-to page) has no position to hold on to — but a sheet that is still to
        // come does, and dropping it would drop the reader's place: two moves can be
        // asked for before one commit, and the correction is measured against the
        // layout both of them started from.
        if (container && el) {
          anchorRef.current = {
            page: anchorPage,
            top: el.getBoundingClientRect().top,
            scrollTop: container.scrollTop,
          };
        }
      }
      leavesRef.current = next;
      setLeaves(next);
    },
    [leafEl],
  );

  /** Ask for the sheets above the stack. Stopped by the reader having reached page 1. */
  const prependLeaves = useCallback(
    (headroom: number) => {
      const container = scrollRef.current;
      if (!container || container.scrollTop > headroom) return;
      const current = leavesRef.current;
      if (current.first <= 1) return;
      const first = Math.max(1, current.first - LEAF_CHUNK);
      applyLeaves({ first, last: Math.min(current.last, first + LEAF_WINDOW - 1) });
    },
    [applyLeaves],
  );

  // Runs after the window moved, before the browser paints the result of it.
  useLayoutEffect(() => {
    const anchor = anchorRef.current;
    if (!anchor) return;
    anchorRef.current = null;
    const container = scrollRef.current;
    const el = leafEl(anchor.page);
    if (!container || !el) return;
    // Measured in the document rather than on the screen: a scroll that slipped in
    // while React was still committing belongs to the reader, not to the stack, and
    // paying for it here would cancel the reader's own movement.
    const was = anchor.top + anchor.scrollTop;
    const now = el.getBoundingClientRect().top + container.scrollTop;
    container.scrollTop += now - was;
  }, [leaves.first, leafEl]);

  // A reloaded document restores every scroll box to where it was, which drops a
  // freshly opened page half way down its sheet. The reader owns its scroller, so
  // it takes scroll restoration back while it is on screen, and puts the scroller
  // back on the page being read — the head of a sheet in horizontal mode, the top
  // of that sheet's leaf in the stack.
  const resetScroll = useCallback(() => {
    const container = scrollRef.current;
    if (!container) return;
    if (orientation === 'vertical') scrollToLeaf(currentPageRef.current);
    else container.scrollTo({ top: 0 });
  }, [orientation, scrollToLeaf]);

  useEffect(() => {
    const previous = history.scrollRestoration;
    try {
      history.scrollRestoration = 'manual';
    } catch {
      /* Not every context allows the flag; the reset below still runs. */
    }

    resetScroll();
    // The type is set by a font that may still be arriving on a cold open: when it
    // lands the lines re-break and the sheet the reader opened on moves under them.
    // Land on it again — but only if the reader has not moved on since.
    const openedOn = currentPageRef.current;
    document.fonts.ready
      .then(() => {
        if (currentPageRef.current === openedOn) resetScroll();
      })
      .catch(() => {});
    window.addEventListener('pageshow', resetScroll);

    return () => {
      window.removeEventListener('pageshow', resetScroll);
      try {
        history.scrollRestoration = previous;
      } catch {
        /* Ignore a rejected restore of the flag. */
      }
    };
  }, [resetScroll]);

  // Load persisted page bookmarks. Component state would lose them on every close.
  // Kept as a callback with a retry key so a failed read can be attempted again
  // without leaving the reader with a permanent error and no way forward.
  const [bookmarkLoadRetryKey, setBookmarkLoadRetryKey] = useState(0);
  const loadBookmarks = useCallback(() => {
    let cancelled = false;
    setBookmarkError(null);
    db.pageBookmarks
      .toArray()
      .then((rows) => {
        if (cancelled) return;
        const loaded = new Set(rows.map((r) => r.page));
        for (const page of bookmarkTouchedPagesRef.current) {
          if (bookmarkedPagesRef.current.has(page)) loaded.add(page);
          else loaded.delete(page);
        }
        bookmarkedPagesRef.current = loaded;
        setBookmarkedPages(loaded);
      })
      .catch((error: unknown) => {
        console.error('تعذر تحميل علامات صفحات المصحف:', error);
        if (!cancelled) setBookmarkError('تعذّر تحميل العلامات المحفوظة. حاول مرة أخرى.');
      });
    return () => {
      cancelled = true;
    };
  }, []);
  useEffect(() => loadBookmarks(), [loadBookmarks, bookmarkLoadRetryKey]);

  const goToPage = useCallback(
    (page: number) => {
      const target = Math.min(totalPages, Math.max(1, Math.round(page) || 1));
      if (target !== currentPageRef.current) {
        // The direction decides which way the new sheet slides in.
        setTurnDir(target > currentPageRef.current ? 'next' : 'prev');
        currentPageRef.current = target;
        setCurrentPage(target);
        onPageChange?.(target);
      }
      setSheet(null);

      if (orientation !== 'vertical') return;
      // Open the window around the target if the stack does not hold it yet, then land
      // on it — now if the sheet is already there, right after the commit if it is not.
      const stack = leavesRef.current;
      if (target < stack.first || target > stack.last) {
        applyLeaves({ first: target, last: Math.min(totalPages, target + LEAF_PRELOAD - 1) });
      }
      landOnLeaf(target);
    },
    [totalPages, onPageChange, orientation, applyLeaves, landOnLeaf],
  );

  const updatePrefs = useCallback((patch: Partial<MushafPrefs>) => {
    setPrefs((prev) => {
      const next = { ...prev, ...patch };
      try {
        localStorage.setItem(PREFS_KEY, JSON.stringify(next));
      } catch {
        /* Losing a preference costs nothing; breaking a render would. */
      }
      return next;
    });
  }, []);

  useEffect(() => {
    if (prefs.paper !== 'auto') return;
    const now = trustedNow();
    const hour = now.getHours();
    const boundary = hour < 6 ? 6 : hour < 18 ? 18 : hour < 23 ? 23 : 6;
    const next = new Date(now);
    if (boundary === 6 && hour >= 23) next.setDate(next.getDate() + 1);
    next.setHours(boundary, 0, 0, 0);
    const timer = window.setTimeout(
      () => setPaperNow(trustedNow()),
      Math.max(1000, next.getTime() - now.getTime() + 1000),
    );
    return () => window.clearTimeout(timer);
  }, [prefs.paper, paperNow]);

  const zoomIn = useCallback(() => updatePrefs({ zoom: clampNumber(prefs.zoom + ZOOM_STEP, ZOOM_MIN, ZOOM_MAX, 1) }), [prefs.zoom, updatePrefs]);
  const zoomOut = useCallback(() => updatePrefs({ zoom: clampNumber(prefs.zoom - ZOOM_STEP, ZOOM_MIN, ZOOM_MAX, 1) }), [prefs.zoom, updatePrefs]);

  /**
   * Swap between the stack and the single sheet. The stack has to open around the
   * page being read — otherwise it would come back on whatever window the last
   * vertical session left behind — and `resetScroll` puts the scroller on it.
   */
  const setOrientation = useCallback(
    (next: Orientation) => {
      if (next === orientation) return;
      updatePrefs({ orientation: next });
      if (next !== 'vertical') return;
      const target = currentPageRef.current;
      const stack = leavesRef.current;
      if (target < stack.first || target > stack.last) {
        applyLeaves({ first: target, last: Math.min(totalPages, target + LEAF_PRELOAD - 1) });
      }
    },
    [orientation, updatePrefs, applyLeaves, totalPages],
  );


  /**
   * What a scrolled stack owes the rest of the reader: the sheet hanging over the top
   * of the reading area owns the header, the progress line and the bookmark — exactly
   * as the sheet a page turn lands on does — and the window is fed from whichever end
   * is running out. Done on the scroll event itself: the browser already delivers those
   * once a frame, and a reader whose tab has stopped painting must not stop keeping up.
   */
  const handleVerticalScroll = useCallback(() => {
    const box = scrollRef.current;
    if (!box) return;

    // The top sheet is the first one reaching into the reading area, not the last one
    // starting above it — between two sheets there is a gap showing the shell, and
    // counting the sheet behind that gap would name a page nobody is looking at.
    const sheets = box.querySelectorAll<HTMLElement>('[data-page]');
    if (sheets.length > 0) {
      const boxTop = box.getBoundingClientRect().top;
      let top = Number(sheets[sheets.length - 1].dataset.page);
      for (const leaf of sheets) {
        if (leaf.getBoundingClientRect().bottom > boxTop) {
          top = Number(leaf.dataset.page);
          break;
        }
      }
      if (Number.isFinite(top) && top !== currentPageRef.current) {
        currentPageRef.current = top;
        setCurrentPage(top);
        onPageChange?.(top);
      }
    }

    const current = leavesRef.current;
    const runningOut = box.scrollHeight - (box.scrollTop + box.clientHeight) < box.clientHeight;
    if (runningOut && current.last < totalPages) {
      const last = Math.min(totalPages, current.last + LEAF_CHUNK);
      applyLeaves({ first: Math.max(current.first, last - LEAF_WINDOW + 1), last });
    } else if (box.scrollTop < LEAF_HEADROOM) {
      prependLeaves(LEAF_HEADROOM);
    }
  }, [applyLeaves, onPageChange, prependLeaves, totalPages]);

  // A turned sheet opens at its head. The stack never joins in: there, scrolling is
  // the reading, and pulling it back to the top on every crossing would be a jump.
  useEffect(() => {
    if (orientation === 'horizontal') scrollRef.current?.scrollTo({ top: 0 });
  }, [currentPage, orientation]);

  // Zoom scales the whole sheet, so the stack's scroll offset would land the reader on a
  // different page after the change. Put them back on the page they were reading.
  const previousZoomRef = useRef(prefs.zoom);
  useLayoutEffect(() => {
    if (previousZoomRef.current === prefs.zoom) return;
    previousZoomRef.current = prefs.zoom;
    if (orientation === 'vertical') scrollToLeaf(currentPageRef.current);
    else scrollRef.current?.scrollTo({ top: 0 });
  }, [prefs.zoom, orientation, scrollToLeaf]);

  /**
   * A pressed ayah asks a question of its own: does the reader want what it means,
   * or how it sounds, and in how much of the book — this one ayah, or the surah
   * right through it? The sheet holds the answers: the tafsir behind one button,
   * the recitation behind the other, in the reciter already chosen for this mushaf
   * and changeable without leaving the ayah.
   */
  /**
   * Put the reader on the ayah being recited: the sheet takes it, the page
   * highlights it, and the mushaf opens the page it is actually printed on — the
   * recitation walks the surah, and the page is meant to walk with it.
   */
  const showAyah = useCallback(
    (surahId: number, ayahNumber: number) => {
      const target = getSurah(surahId);
      if (!target) return;
      const choice = { surahId, ayahNumber };
      const page = getAyahPage(target, ayahNumber);
      if (page !== currentPageRef.current) goToPage(page);
      setAyahChoice(choice);
    },
    [goToPage],
  );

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
    updatePrefs,
    voiceScope,
    onAyahChange: (surahId, ayahNumber) => {
      showAyah(surahId, ayahNumber);
    },
  });
  useEffect(() => {
    if (!voiceEngaged) setVoicePlayerOpen(false);
  }, [voiceEngaged]);

  /** Close the one window without touching the voice behind it. */
  const closeAyahSheet = useCallback(() => {
    setAyahSheetOpen(false);
    setTafsirAyah(null);
  }, []);

  const openAyahSheet = useCallback((choice: { surahId: number; ayahNumber: number }) => {
    setAyahChoice(choice);
    setTafsirAyah(null);
    setAyahSheetOpen(true);
  }, []);

  const openTafsir = useCallback(
    (choice: { surahId: number; ayahNumber: number }) => {
      setAyahChoice(choice);
      setTafsirAyah(choice);
      setAyahSheetOpen(true);
    },
    [],
  );

  /** «تشغيل» starts (or pauses) the voice and gets the dock out of the sheet's way. */
  const playFromAyah = useCallback(() => {
    openVoice();
    closeAyahSheet();
  }, [openVoice, closeAyahSheet]);

  const handleAyahPress = useCallback(
    (surahId: number, ayahNumber: number) => {
      // A pressed ayah is a new question, so the old recitation stands down; its
      // window opens on the answers to this one.
      openAyahSheet({ surahId, ayahNumber });
      resetVoice();
    },
    [openAyahSheet, resetVoice],
  );
  useEffect(() => {
    if (!ayahChoice) {
      setAyahMark(null);
      return;
    }
    let active = true;
    void db.bookmarks.toArray().then(
      (rows) => {
        if (active) {
          setAyahMark(
            rows.find(
              (row) => row.surahId === ayahChoice.surahId && row.ayahNumber === ayahChoice.ayahNumber,
            ) ?? null,
          );
        }
      },
      () => {
        if (active) setAyahMark(null);
      },
    );
    return () => {
      active = false;
    };
  }, [ayahChoice]);

  useEffect(() => {
    if (!ayahActionNotice) return;
    const timer = window.setTimeout(() => setAyahActionNotice(null), 1800);
    return () => window.clearTimeout(timer);
  }, [ayahActionNotice]);

  const ayahShareInput = useMemo(() => {
    if (!ayahChoice) return null;
    const surah = getSurah(ayahChoice.surahId);
    const ayah = getAyah(ayahChoice.surahId, ayahChoice.ayahNumber);
    if (!surah || !ayah) return null;
    return {
      surahId: ayah.surahId,
      surahName: surah.name,
      ayahNumber: ayah.ayahNumber,
      ayahText: ayah.text,
    };
  }, [ayahChoice]);

  const copyAyah = useCallback(async () => {
    if (!ayahShareInput) return;
    try {
      await navigator.clipboard.writeText(composeSharePayload(ayahShareInput));
      setAyahActionNotice('تم نسخ الآية');
    } catch {
      setAyahActionNotice('تعذر نسخ الآية');
    }
  }, [ayahShareInput]);

  const shareAyah = useCallback(async () => {
    if (!ayahShareInput) return;
    const outcome = await shareTextOrCopy(composeSharePayload(ayahShareInput));
    setAyahActionNotice(
      outcome === 'cancelled'
        ? null
        : outcome === 'failed'
          ? 'تعذرت المشاركة'
          : outcome === 'copied'
            ? 'تم نسخ الآية'
            : 'تمت المشاركة',
    );
  }, [ayahShareInput]);

  /**
   * Saves the ayah under a colour. The colour is a field on the same bookmark the
   * surah reader writes, so clearing it keeps the ayah saved — only the wash goes.
   */
  const setAyahColor = useCallback(
    async (color: string | null) => {
      if (!ayahChoice) return;
      const { surahId, ayahNumber } = ayahChoice;
      try {
        const rows = await db.bookmarks.toArray();
        const found = rows.find(
          (row) => row.surahId === surahId && row.ayahNumber === ayahNumber,
        );
        const next: AyahBookmark = found
          ? { ...found }
          : { surahId, ayahNumber, createdAt: Date.now() };
        if (color) next.color = color;
        else delete next.color;
        next.syncModifiedAt = Date.now();
        await db.bookmarks.put(next);
        setAyahMark(next);
        setAyahActionNotice(
          color
            ? `تم حفظ الآية بلون ${getHighlightColor(color)?.labelAr ?? ''}`
            : 'تمت إزالة اللون',
        );
        await onAyahMarkChange?.();
      } catch (cause) {
        console.error('تعذر حفظ لون الآية:', cause);
        setAyahActionNotice('تعذر حفظ لون الآية');
      }
    },
    [ayahChoice, onAyahMarkChange],
  );

  /** The plain bookmark — the colour and the note are fields on the same record. */
  const toggleAyahBookmark = useCallback(async () => {
    if (!ayahChoice) return;
    const { surahId, ayahNumber } = ayahChoice;
    try {
      if (ayahMark?.id !== undefined) {
        await db.bookmarks.delete(ayahMark.id);
        setAyahMark(null);
        setAyahActionNotice('تمت إزالة الآية من المحفوظات');
      } else {
        const next: AyahBookmark = { surahId, ayahNumber, createdAt: Date.now() };
        await db.bookmarks.put(next);
        setAyahMark(next);
        setAyahActionNotice('تم حفظ الآية');
      }
      await onAyahMarkChange?.();
    } catch (cause) {
      console.error('تعذر حفظ الآية:', cause);
      setAyahActionNotice('تعذر حفظ الآية');
    }
  }, [ayahChoice, ayahMark, onAyahMarkChange]);

  const setAyahNote = useCallback(
    async (note: string) => {
      if (!ayahChoice) return;
      const { surahId, ayahNumber } = ayahChoice;
      try {
        const rows = await db.bookmarks.toArray();
        const found = rows.find(
          (row) => row.surahId === surahId && row.ayahNumber === ayahNumber,
        );
        const next: AyahBookmark = found
          ? { ...found }
          : { surahId, ayahNumber, createdAt: Date.now() };
        const trimmed = note.trim();
        if (trimmed) next.note = trimmed;
        else delete next.note;
        next.syncModifiedAt = Date.now();
        await db.bookmarks.put(next);
        setAyahMark(next);
        setAyahActionNotice(trimmed ? 'تم حفظ الملاحظة' : 'تمت إزالة الملاحظة');
        await onAyahMarkChange?.();
      } catch (cause) {
        console.error('تعذر حفظ ملاحظة الآية:', cause);
        setAyahActionNotice('تعذر حفظ الملاحظة');
      }
    },
    [ayahChoice, onAyahMarkChange],
  );

  const handleWordPress = useCallback(
    async (
      surahId: number,
      ayahNumber: number,
      word: string,
      wordPosition: number,
      hasMeaning: boolean,
    ) => {
      const surahName = getSurah(surahId)?.name;
      if (!surahName) return;
      const lookupId = ++wordLookupRef.current;
      // A marked word opens its meaning at once. The mark came from the index that ships
      // with the app, so the reader has already been told this word is worth pressing —
      // and the sheet is where the meaning lives, whether or not the books that write it
      // out have been downloaded yet: it says what it is waiting for, and offers the one
      // tap that fetches them. Asking the dump first and falling back to the ayah's
      // options when it had nothing was the wrong answer for a reader who had never been
      // to the content library: they saw a coloured, underlined word, pressed it, and got
      // the same sheet every plain word gets.
      if (hasMeaning) {
        setSelectedWord({ surahId, surahName, ayahNumber, word, wordPosition });
        return;
      }
      if (!wordMeaningsInstalled) {
        handleAyahPress(surahId, ayahNumber);
        return;
      }
      // An unmarked word is still worth one query while a dump is on the device: the books
      // annotate in their own spelling, so a word the index passed over may still be one
      // that some book knows. Nothing is queried for an unmarked word when it is not.
      try {
        const meanings = await getWordMeanings(surahId, ayahNumber, wordPosition);
        if (lookupId !== wordLookupRef.current) return;
        if (meanings.length > 0) {
          setSelectedWord({ surahId, surahName, ayahNumber, word, wordPosition });
        } else {
          handleAyahPress(surahId, ayahNumber);
        }
      } catch (cause) {
        console.error('Unable to look up a tapped Quran word:', cause);
        if (lookupId === wordLookupRef.current) handleAyahPress(surahId, ayahNumber);
      }
    },
    [handleAyahPress, wordMeaningsInstalled],
  );

  // Focus lands in the sheet that just opened, and Escape gives it back.
  useEffect(() => {
    if (sheet) sheetPanelRef.current?.focus();
  }, [sheet]);
  useEffect(() => {
    // Focus the panel as the sheet opens, and only then: the recitation moves this
    // value on its own as it walks down the surah, and taking the button's focus on
    // every ayah would cost the reader the tap already on its way.
    const opening = ayahChoice !== null && !ayahSheetOpenRef.current;
    ayahSheetOpenRef.current = ayahChoice !== null;
    if (opening) ayahPanelRef.current?.focus();
  }, [ayahChoice]);

  // Page turns are the primary interaction here, so bind them to the keyboard as well.
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      const typing =
        !!target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable);

      if (event.key === 'Escape') {
        // The open sheet owns Escape through `useDialogBehavior`; this listener
        // only handles the surfaces that do not own a dialog of their own.
        if (selectedWord) {
          setSelectedWord(null);
          event.preventDefault();
        } else if (sheet) {
          setSheet(null);
          event.preventDefault();
        }
        return;
      }

      if (sheet || ayahSheetOpen || selectedWord || typing) return;
      // In an RTL layout the left arrow advances, matching the reading direction; in
      // the stack the down arrow does the same job under the thumb.
      const step = event.shiftKey ? PAGE_KEYBOARD_STEP : 1;
      const forward = orientation === 'vertical' ? ['ArrowLeft', 'ArrowDown'] : ['ArrowLeft'];
      const backward = orientation === 'vertical' ? ['ArrowRight', 'ArrowUp'] : ['ArrowRight'];
      if (forward.includes(event.key)) {
        event.preventDefault();
        goToPage(currentPage + step);
      } else if (backward.includes(event.key)) {
        event.preventDefault();
        goToPage(currentPage - step);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [currentPage, goToPage, orientation, sheet, ayahSheetOpen, selectedWord]);

  // Page turns by swipe. Bound to the scroller (not to the sheet inside it), so a
  // gesture started on the margin counts too and a vertical scroll never turns a page.
  const handleTouchStart = (event: ReactTouchEvent<HTMLDivElement>) => {
    touchStartRef.current = { x: event.changedTouches[0].clientX, y: event.changedTouches[0].clientY };
    touchEndRef.current = null;
  };

  const handleTouchMove = (event: ReactTouchEvent<HTMLDivElement>) => {
    touchEndRef.current = { x: event.changedTouches[0].clientX, y: event.changedTouches[0].clientY };
  };

  const handleTouchEnd = () => {
    const start = touchStartRef.current;
    const end = touchEndRef.current;
    touchStartRef.current = null;
    touchEndRef.current = null;
    if (!start || !end || prefs.zoom > 1) return;

    const deltaX = start.x - end.x;
    const deltaY = Math.abs(start.y - end.y);
    if (deltaY > SWIPE_DISTANCE) return;

    if (deltaX > SWIPE_DISTANCE) goToPage(currentPage + 1);
    else if (deltaX < -SWIPE_DISTANCE) goToPage(currentPage - 1);
  };

  const handleTouchCancel = () => {
    touchStartRef.current = null;
    touchEndRef.current = null;
  };

  // In the stack, a drag or a wheel aimed at the head of the pages has nothing to
  // move yet — no movement means no scroll event, which means no chance to ask for
  // the sheets above. It asks here instead, once, and the scroll carries on.
  const handleVerticalTouchMove = (event: ReactTouchEvent<HTMLDivElement>) => {
    const start = touchStartRef.current;
    if (!start) return;
    if (event.changedTouches[0].clientY - start.y > 6) prependLeaves(1);
  };

  const handleVerticalWheel = (event: ReactWheelEvent<HTMLDivElement>) => {
    if (event.deltaY < 0) prependLeaves(1);
  };

  const toggleBookmark = useCallback((page: number) => {
    const shouldBookmark = !bookmarkedPagesRef.current.has(page);
    const updated = new Set(bookmarkedPagesRef.current);
    if (shouldBookmark) updated.add(page);
    else updated.delete(page);
    bookmarkedPagesRef.current = updated;
    bookmarkTouchedPagesRef.current.add(page);
    setBookmarkedPages(updated);
    setBookmarkError(null);

    const previousWrite = bookmarkWritesRef.current.get(page) ?? Promise.resolve();
    const write = previousWrite
      .catch(() => undefined)
      .then(async () => {
        if (shouldBookmark) {
          await db.pageBookmarks.put({ page, createdAt: Date.now() });
        } else {
          await db.pageBookmarks.delete(page);
        }
      })
      .catch(async (error: unknown) => {
        console.error('تعذر حفظ علامة صفحة المصحف:', error);
        if (bookmarkWritesRef.current.get(page) !== write) return;
        setBookmarkError('تعذر حفظ العلامة. حاول مرة أخرى.');
        try {
          const record = await db.pageBookmarks.get(page);
          if (bookmarkWritesRef.current.get(page) !== write) return;
          const reconciled = new Set(bookmarkedPagesRef.current);
          if (record) reconciled.add(page);
          else reconciled.delete(page);
          bookmarkedPagesRef.current = reconciled;
          setBookmarkedPages(reconciled);
        } catch (readError: unknown) {
          console.error('تعذر التحقق من علامة صفحة المصحف:', readError);
        }
      })
      .finally(() => {
        if (bookmarkWritesRef.current.get(page) === write) {
          bookmarkWritesRef.current.delete(page);
        }
      });
    bookmarkWritesRef.current.set(page, write);
  }, []);

  /** Step the open tafsir sheet to a neighbouring ayah, crossing surah and page breaks. */
  const stepTafsirAyah = useCallback(
    (delta: number) => {
      if (!tafsirAyah) return;
      const current = getSurah(tafsirAyah.surahId);
      if (!current) return;

      let surahId = current.id;
      let ayahNumber = tafsirAyah.ayahNumber + delta;

      if (ayahNumber < 1) {
        const prev = getSurah(current.id - 1);
        if (!prev) return; // already at 1:1
        surahId = prev.id;
        ayahNumber = prev.ayahCount;
      } else if (ayahNumber > current.ayahCount) {
        const next = getSurah(current.id + 1);
        if (!next) return; // already at the last ayah
        surahId = next.id;
        ayahNumber = 1;
      }

      const target = getSurah(surahId);
      if (!target) return;
      const next = { surahId, ayahNumber };
      setTafsirAyah(next);
      setAyahChoice(next);
      // Follow the reader to the page the ayah is actually printed on.
      goToPage(getAyahPage(target, ayahNumber));
    },
    [tafsirAyah, goToPage],
  );

  // `getSurahsForPage` is the authority on which surahs a page carries; the estimate in
  // the old header (ayahs/15 pages per surah) disagreed with it, so the header could name
  // a surah that was not printed on the page being read.
  const surahsOnPage = useMemo(() => getSurahsForPage(currentPage), [currentPage]);
  const currentJuz = useMemo(() => getJuzForPage(currentPage), [currentPage]);
  const currentHizb = useMemo(() => getHizbForPage(currentPage), [currentPage]);

  // Word meanings are read from the sheet that opens on a pressed word, and are never
  // printed on the page itself. They used to be: a gloss under every unusual word turned
  // the mushaf into a glossary — 371 sentences of 30px running text on one page — which
  // is not a mushaf anyone can read, and the meaning is a thing you ask for, not a thing
  // you read past. The page keeps the marker that says *this* word is worth pressing;
  // everything the books have to say stays behind the tap.

  const isBookmarked = bookmarkedPages.has(currentPage);
  const zoomPercent = Math.round(prefs.zoom * 100);
  // The reader's own size keeps the reader's zoom and reading scale multiplying it exactly
  // as before; the viewport only lifts the base a step on a wider sheet, so a tablet reads
  // at a tablet size while the reader's saved size stays the size the reader asked for.
  const viewportStep = useViewportStep();
  const viewportWidth = useViewportWidth();
  // Fixed-page contract: the font is always the largest size the printed 18em measure
  // can take on this sheet. The flow table broke every line against that exact measure,
  // so nothing here may push the type past it — including zoom. Zoom scales the finished
  // sheet instead, which keeps all fifteen printed lines on every viewport.
  const columnWidth = mushafTextColumnWidth(viewportWidth);
  const pageMeasureEm = COLUMN_EM + Math.max(0, prefs.wordSpacing) * MAX_LINE_WORD_GAPS;
  const printCap = columnWidth / pageMeasureEm;
  const effectiveFontSize = Math.round(Math.min(settings.fontSize * viewportStep, printCap) * 100) / 100;
  const bodyLineHeight = 1.9 + (prefs.lineSpacing - 1) * 0.55;
  const pageZoomStyle = { zoom: prefs.zoom } as CSSProperties;
  const paper = resolvePaper(prefs.paper, paperNow);
  const nightPaper = paper === 'night';
  /** The ayah under discussion, held on the page while either of its sheets is open. */
  const activeReadingAyah = tafsirAyah ?? ayahChoice ?? selectedWord;

  // Bring what the reader is already on into view when the jump sheet opens: the
  // surah carrying this page in the list, or the page in the grid. Both mark
  // themselves the same way, so one query answers for every tab.
  useEffect(() => {
    if (sheet !== 'jump') return;
    sheetPanelRef.current?.querySelector<HTMLElement>('[aria-current="true"]')?.scrollIntoView({ block: 'center' });
  }, [sheet, jumpTarget]);

  const openJumpSheet = () => {
    setPageField('');
    setJumpTarget('surah');
    setSheet(sheet === 'jump' ? null : 'jump');
  };

  const openJuzPicker = () => {
    setPageField('');
    setJumpTarget('juz');
    setSheet('jump');
  };

  /** The sheets the stack is currently holding, as page numbers. */
  const leafPages = useMemo(() => {
    const pages: number[] = [];
    for (let page = leaves.first; page <= leaves.last; page += 1) pages.push(page);
    return pages;
  }, [leaves]);

  return (
    <div
      className="mushaf-shell"
      data-mode={nightPaper ? 'night' : 'day'}
      data-paper={paper}
      data-zoomed={prefs.zoom > 1 ? 'true' : 'false'}
    >
      <MushafHeader
        onClose={onClose}
        surahsOnPage={surahsOnPage}
        currentJuz={currentJuz}
        currentHizb={currentHizb}
        currentPage={currentPage}
        openJuzPicker={openJuzPicker}
        isBookmarked={isBookmarked}
        toggleBookmark={toggleBookmark}
        paperMode={prefs.paper}
        displayPaper={paper}
        updatePrefs={updatePrefs}
        sheet={sheet}
        setSheet={setSheet} progressInfo={progressInfo}
      />
      {bookmarkError && (
        <div className="mushaf-bookmark-error" role="alert">
          <span>{bookmarkError}</span>
          <button
            type="button"
            onClick={() => setBookmarkLoadRetryKey((key) => key + 1)}
            className="shrink-0 rounded-lg border border-current px-3 py-1.5 text-xs font-bold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-current"
          >
            إعادة المحاولة
          </button>
        </div>
      )}

      {/* ── The page ───────────────────────────────────────────────────── */}
      <div
        className="mushaf-scroll"
        ref={scrollRef}
        onScroll={orientation === 'vertical' ? handleVerticalScroll : undefined}
        onWheel={orientation === 'vertical' ? handleVerticalWheel : undefined}
        onTouchStart={handleTouchStart}
        onTouchMove={orientation === 'vertical' ? handleVerticalTouchMove : handleTouchMove}
        onTouchEnd={orientation === 'horizontal' ? handleTouchEnd : undefined}
        onTouchCancel={handleTouchCancel}
      >
        {orientation === 'vertical' ? (
          /* Sheets end to end: scrolling down is turning the page. */
          <div className="mushaf-stack" style={pageZoomStyle}>
            {leafPages.map((page) => (
              <MushafLeaf
                key={page}
                page={page}
                readingPosition={page === currentPage}
                bookmarked={bookmarkedPages.has(page)}
                fontSize={effectiveFontSize}
                paper={paper}
                lineHeight={bodyLineHeight}
                wordSpacing={prefs.wordSpacing}
                wordMeaningsInstalled={wordMeaningsInstalled}
                onAyahPress={handleAyahPress}
                onAyahLongPress={handleAyahPress}
                tajweed={prefs.tajweed}
                showWordMeanings={prefs.showWordMeanings}
                onWordPress={handleWordPress}
                activeAyah={activeReadingAyah}
                ayahHighlights={ayahHighlights}
              />
            ))}
          </div>
        ) : (
          <div
            className="mushaf-turn mushaf-turn--column"
            data-dir={turnDir}
            key={currentPage}
            style={pageZoomStyle}
          >
            <MushafPage
              page={currentPage}
              readingPosition
              bookmarked={bookmarkedPages.has(currentPage)}
              fontSize={effectiveFontSize}
              paper={paper}
              lineHeight={bodyLineHeight}
              wordSpacing={prefs.wordSpacing}
              wordMeaningsInstalled={wordMeaningsInstalled}
              onAyahPress={handleAyahPress}
              onAyahLongPress={handleAyahPress}
              tajweed={prefs.tajweed}
              showWordMeanings={prefs.showWordMeanings}
              onWordPress={handleWordPress}
              activeAyah={activeReadingAyah}
              ayahHighlights={ayahHighlights}
            />
          </div>
        )}
        <WordAnalysisSheet
          selectedWord={selectedWord}
          onClose={() => setSelectedWord(null)}
        />
      </div>

      {/* The 56px player is outside every sheet: closing the ayah menu leaves it
          alone, and the recitation carries on while the reader turns pages. */}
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

      <MushafDock
        currentPage={currentPage}
        totalPages={totalPages}
        openJumpSheet={openJumpSheet}
        sheet={sheet}
        setSheet={setSheet}
        zoomOut={zoomOut}
        zoomIn={zoomIn}
        zoomPercent={zoomPercent}
        zoomInDisabled={prefs.zoom >= ZOOM_MAX}
        zoomOutDisabled={prefs.zoom <= ZOOM_MIN}
        prefs={prefs}
      />

      {/* ── Jump sheet ─────────────────────────────────────────────────── */}
      <JumpSheet
        open={sheet === 'jump'}
        onClose={() => setSheet(null)}
        panelRef={sheetPanelRef}
        jumpTarget={jumpTarget}
        setJumpTarget={setJumpTarget}
        pageField={pageField}
        setPageField={setPageField}
        totalPages={totalPages}
        currentPage={currentPage}
        goToPage={goToPage}
        bookmarkedPages={bookmarkedPages}
        surahsOnPage={surahsOnPage}
        currentJuz={currentJuz}
        currentHizb={currentHizb}
      />

      {/* ── Reading options sheet ─────────────────────────────────────────────── */}
      <OptionsSheet
        open={sheet === 'options'}
        onClose={() => setSheet(null)}
        panelRef={sheetPanelRef}
        prefs={prefs}
        resolvedPaper={paper}
        updatePrefs={updatePrefs}
        onOrientationChange={setOrientation}
      />

      <AyahVoiceSheet
        open={ayahSheetOpen}
        ayahChoice={ayahChoice}
        tafsirAyah={tafsirAyah}
        panelRef={ayahPanelRef}
        onClose={closeAyahSheet}
        onBackFromTafsir={() => setTafsirAyah(null)}
        onNavigateTafsir={stepTafsirAyah}
        onOpenTafsir={() => ayahChoice && openTafsir(ayahChoice)}
        onPlay={playFromAyah}
        voicePlaying={voicePlaying}
        actions={{
          onCopy: () => void copyAyah(),
          onShare: () => void shareAyah(),
          highlightColor: ayahMark?.color ? (getHighlightColor(ayahMark.color)?.id ?? null) : null,
          onSetHighlightColor: (color) => void setAyahColor(color),
          bookmarked: !!ayahMark,
          onToggleBookmark: () => void toggleAyahBookmark(),
          note: ayahMark?.note,
          onSaveNote: (note) => void setAyahNote(note),
        }}
        actionNotice={ayahActionNotice}
      />
    </div>
  );
}

interface MushafLeafProps {
  page: number;
  readingPosition: boolean;
  bookmarked: boolean;
  fontSize: number;
  paper: MushafResolvedPaper;
  tajweed: boolean;
  showWordMeanings: boolean;
  lineHeight: number;
  wordSpacing: number;
  /** Whether the meanings pack is on the device — decides what a pressed word can offer. */
  wordMeaningsInstalled: boolean;
  onAyahPress: (surahId: number, ayahNumber: number) => void;
  onAyahLongPress?: (surahId: number, ayahNumber: number) => void;
  onWordPress: (
    surahId: number,
    ayahNumber: number,
    word: string,
    wordPosition: number,
    hasMeaning: boolean,
  ) => void;
  activeAyah: { surahId: number; ayahNumber: number } | null;
  ayahHighlights: ReadonlyMap<string, string>;
}

/**
 * One sheet of the vertical stack, and what makes holding forty of them affordable: a
 * page crossing repaints the header, the progress line and the bookmark, never the
 * sheets themselves, so a leaf whose props have not changed is not re-rendered. It
 * carries `data-page` because that is what the scroll maths reads to know where it is.
 */
const MushafLeaf = memo(function MushafLeaf({
  page,
  readingPosition,
  bookmarked,
  ...sheet
}: MushafLeafProps) {
  return (
    <div className="mushaf-leaf mushaf-leaf--column" data-page={page}>
      <MushafPage
        page={page}
        readingPosition={readingPosition}
        bookmarked={bookmarked}
        {...sheet}
      />
    </div>
  );
});
