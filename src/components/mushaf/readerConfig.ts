import { FileText, Sun, Moon, Clock, MoveVertical, MoveHorizontal } from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import { getSurah } from '@/data/surahs';

/**
 * Everything the MushafReader reads but does not own: the tuning constants,
 * the saved-reading-prefs contract, the mode/orientation choosers and the two
 * pure predicates. Split out so the reader component itself is left with only
 * the state and handlers that genuinely belong to one mounted instance.
 */

export const ZOOM_STEP = 0.1;
export const ZOOM_MIN = 0.9;
export const ZOOM_MAX = 1.2;
/** Pages are the smallest useful jump target; below this the text stops being readable. */
export const PAGE_KEYBOARD_STEP = 10;
export const SWIPE_DISTANCE = 50;
export const PREFS_KEY = 'zad:mushaf-prefs';

/**
 * The vertical stack never holds the whole mushaf: 602 sheets of set type are far too
 * many to mount. It keeps a sliding window instead — LEAF_PRELOAD sheets to open on,
 * LEAF_CHUNK sheets added at a time when the reader runs out, and never more than
 * LEAF_WINDOW at once, so the tail is trimmed as the head grows.
 */
export const LEAF_PRELOAD = 8;
export const LEAF_CHUNK = 6;
export const LEAF_WINDOW = 40;
/** Within this many pixels of the head the stack pre-loads, so it never dead-ends. */
export const LEAF_HEADROOM = 8;

/**
 * Most word gaps a single flow-table line can hold: the longest line the generator
 * produces is 13 words, so 12 gaps. The reader's word-spacing choice widens the printed
 * measure by this many gaps so no line can outgrow the column it was broken against.
 */
export const MAX_LINE_WORD_GAPS = 12;

/**
 * Width of the printed text column in CSS pixels for a viewport. These breakpoints and
 * insets mirror the reader's scroll padding, page padding, and column max-widths in
 * index.css, so the flow table's column fits the actual sheet rather than browser-wrapped
 * text leaving oversized spaces between words.
 */
export function mushafTextColumnWidth(viewportWidth: number): number {
  // Phones use a tight gutter and symmetric page padding; the wide sheets keep their
  // roomier margins. Both values are duplicated in the mobile block of index.css.
  const isPhone = viewportWidth < 768;
  const scrollWidth = Math.max(0, viewportWidth - (isPhone ? 8 : 24));
  const pageWidth = Math.min(
    scrollWidth,
    viewportWidth >= 1024 ? 54 * 16 : viewportWidth >= 768 ? 48 * 16 : Infinity,
  );
  const pagePadding = isPhone ? 2 * 16 : viewportWidth >= 768 ? 7.6 * 16 : 5.95 * 16;
  return Math.max(0, pageWidth - pagePadding);
}

/**
 * The sheet the reader is printed on. `auto` follows the device clock; the other
 * three are the actual sheets. A resolved paper is always concrete, so the page and
 * the chrome around it can never end up half switched.
 */
export type MushafResolvedPaper = 'ivory' | 'sepia' | 'night';
export type MushafPaper = MushafResolvedPaper | 'auto';
/** Which way the reader travels: down a stack of sheets, or across one sheet at a time. */
export type Orientation = 'vertical' | 'horizontal';
/** What the voice carries when an ayah is asked about: that ayah, or the surah through it. */
export type VoiceScope = 'ayah' | 'surah';
export type JumpTarget = 'page' | 'surah' | 'juz' | 'hizb';
/** Which of the reader's own sheets is up, if any. */
export type SheetName = 'jump' | 'options';

/**
 * How the reader looks, kept in one object on purpose.
 *
 * Night, zoom and spacing used to live in five independent pieces of
 * state, so the shell could end up half themed — chrome in one mode, page in
 * another — and every change was lost on close. One object, one writer, one
 * key in localStorage.
 */
export interface MushafPrefs {
  paper: MushafPaper;
  orientation: Orientation;
  zoom: number;
  readingScale: number;
  lineSpacing: number;
  wordSpacing: number;
  /** Optional quiet colouring of the recognisable tajweed marks in the mushaf. */
  tajweed: boolean;
  /** Thin dotted markers on words that carry a gloss; a reading aid, not default type. */
  showWordMeanings: boolean;
  /** Kept here because a reader who listens to surahs keeps hearing surahs. */
  scope: VoiceScope;
}

export const DEFAULT_PREFS: MushafPrefs = {
  paper: 'ivory',
  orientation: 'vertical',
  zoom: 1,
  readingScale: 1,
  lineSpacing: 1,
  wordSpacing: 0,
  tajweed: false,
  showWordMeanings: false,
  scope: 'ayah',
};

/**
 * The four choices, in the order the header cycles through them. `auto` is last:
 * one tap from any concrete sheet hands the choice back to the device clock.
 */
export const PAPERS: { id: MushafPaper; label: string; hint: string; Icon: LucideIcon }[] = [
  {
    id: 'ivory',
    label: 'عاجي',
    hint: 'ورق عاجي #FBF7EA وحبر أسود دافئ، أخفّ ما يكون على العين في النهار.',
    Icon: FileText,
  },
  {
    id: 'sepia',
    label: 'سيبيا',
    hint: 'ورق دافئ #F1E6CF وحبر بني هادئ، أرفق في الضوء القوي.',
    Icon: Sun,
  },
  {
    id: 'night',
    label: 'ليلي',
    hint: 'خلفية #12100B وحبر عاجي فاتح، هدوء القراءة في الظلام.',
    Icon: Moon,
  },
  {
    id: 'auto',
    label: 'تلقائي',
    hint: 'عاجي من ٦ صباحًا إلى ٦ مساءً، سيبيا حتى ١١ ليلًا، ثم ليلي.',
    Icon: Clock,
  },
];

/** The one sheet `auto` resolves to at a given moment. */
export function resolvePaper(paper: MushafPaper, date: Date): MushafResolvedPaper {
  if (paper !== 'auto') return paper;
  const hour = date.getHours();
  if (hour >= 6 && hour < 18) return 'ivory';
  if (hour >= 18 && hour < 23) return 'sepia';
  return 'night';
}

export function isResolvedPaperDark(paper: MushafResolvedPaper): boolean {
  return paper === 'night';
}

/** What the paper means for the chrome around it. */
export function isDarkPaper(paper: MushafPaper, date: Date = new Date()): boolean {
  return isResolvedPaperDark(resolvePaper(paper, date));
}

export function isMushafPaper(value: unknown): value is MushafPaper {
  return value === 'ivory' || value === 'sepia' || value === 'night' || value === 'auto';
}

/** Old saved sheet ids are migrated to their nearest new sheet, never discarded. */
function migratePaper(value: unknown, mode: unknown): MushafPaper {
  if (value === 'white' || value === 'ivory') return 'ivory';
  if (value === 'warm' || value === 'sepia') return 'sepia';
  if (value === 'navy' || value === 'black' || value === 'night') return 'night';
  if (value === 'auto') return 'auto';
  return mode === 'night' ? 'night' : DEFAULT_PREFS.paper;
}

/**
 * The ways into the mushaf, ordered by how a reader reaches for them: the surah by
 * name first — the list is the front door — then the parts, then a page number
 * typed by someone who already knows it.
 */
export const JUMP_TABS: { id: JumpTarget; label: string }[] = [
  { id: 'surah', label: 'سورة' },
  { id: 'juz', label: 'جزء' },
  { id: 'hizb', label: 'حزب' },
  { id: 'page', label: 'صفحة' },
];

export const ORIENTATIONS: { id: Orientation; label: string; hint: string; Icon: LucideIcon }[] = [
  {
    id: 'vertical',
    label: 'بالطول',
    hint: 'التنقّل الافتراضي: تنزل بالصفحة تحتها فتأتي التي بعدها، بلا أزرار.',
    Icon: MoveVertical,
  },
  {
    id: 'horizontal',
    label: 'بالعرض',
    hint: 'ورقة واحدة أمامك: اسحب يميناً أو يساراً لقلبها، أو استخدم أسهم لوحة المفاتيح.',
    Icon: MoveHorizontal,
  },
];

export function clampNumber(value: unknown, min: number, max: number, fallback: number): number {
  const n = typeof value === 'number' && Number.isFinite(value) ? value : fallback;
  return Math.min(max, Math.max(min, n));
}

/**
 * How much a sheet of type grows once there is sheet to grow into.
 *
 * The saved size is the size the reader asked for and must not be rewritten by the
 * device it happens to be read on; the viewport only lifts it a step where there is
 * room for a step, so the same reader opens at the same size on a phone and reads
 * a little larger on the tablet in front of them. Both screens that typeset a page
 * — the reader and the surah view — take it from here so they never drift apart.
 */
export function readerViewportStep(): number {
  if (typeof window === 'undefined') return 1;
  return window.innerWidth >= 1024 ? 1.15 : window.innerWidth >= 768 ? 1.07 : 1;
}

/** Nothing follows a surah's own last ayah, so the transport has nothing to offer there. */
export function isSurahEnd(choice: { surahId: number; ayahNumber: number } | null): boolean {
  if (!choice) return false;
  const surah = getSurah(choice.surahId);
  return !!surah && choice.ayahNumber >= surah.ayahCount;
}

export function loadPrefs(): MushafPrefs {
  try {
    const raw = localStorage.getItem(PREFS_KEY);
    if (!raw) return DEFAULT_PREFS;
    const parsed = JSON.parse(raw) as Partial<MushafPrefs> & { mode?: unknown };
    return {
      // Older builds saved four different sheet ids and even older ones saved a
      // day/night flag. Each has a nearest new sheet, so a returning reader keeps
      // the reading light they chose rather than snapping to ivory.
      paper: migratePaper(parsed.paper, parsed.mode),
      // Saved before the option existed, so it opens the way it reads by default.
      orientation: parsed.orientation === 'horizontal' ? 'horizontal' : 'vertical',
      zoom: clampNumber(parsed.zoom, ZOOM_MIN, ZOOM_MAX, DEFAULT_PREFS.zoom),
      readingScale: clampNumber(parsed.readingScale, 0.85, 1.35, DEFAULT_PREFS.readingScale),
      lineSpacing: clampNumber(parsed.lineSpacing, 0.9, 1.35, DEFAULT_PREFS.lineSpacing),
      wordSpacing: clampNumber(parsed.wordSpacing, -0.08, 0.2, DEFAULT_PREFS.wordSpacing),
      // Saved before the option existed, so colouring never arrives uninvited.
      tajweed: typeof parsed.tajweed === 'boolean' ? parsed.tajweed : DEFAULT_PREFS.tajweed,
      // Saved before the option existed, so the printed page starts clean.
      showWordMeanings:
        typeof parsed.showWordMeanings === 'boolean'
          ? parsed.showWordMeanings
          : DEFAULT_PREFS.showWordMeanings,
      // Saved before the option existed, so it opens the way it reads by default.
      scope: parsed.scope === 'surah' ? 'surah' : 'ayah',
    };
  } catch {
    return DEFAULT_PREFS;
  }
}
