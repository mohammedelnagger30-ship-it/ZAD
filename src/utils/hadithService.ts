// Hadith access: reads the collections the user has downloaded.
//
// Upstream (fawazahmed0/hadith-api) publishes `{ metadata, hadiths }` per collection.
// Two things about that payload shape the code below:
//
//   * Book/chapter identity is a *number* in `reference.book`; the title lives in
//     `metadata.sections` keyed by that number. The titles are English in the source
//     (sunnah.com's section names), so they are kept as a secondary line in the UI rather
//     than presented as Arabic.
//   * Grades are English strings ("Sahih", "Sahih - Bukhari And Muslim") attached by the
//     grading scholar. `normalizeGrade` already understands both languages, so they are
//     carried through and shown with an Arabic label.

import {
  downloadAndStore,
  hadithKey,
  hadithBooksInStore,
  isDownloaded,
  readText,
  removeGroup,
  isQuotaError,
  type DownloadProgress,
} from './contentStore';
import {
  getHadithBook,
  hadithUrl,
  HADITH_BOOKS,
  HADITH_OF_DAY_BOOK,
  type HadithBook,
} from '@/data/contentCatalog';
import { normalizeGrade, type HadithGrade } from '@/data/hadithCollections';
import { arabicQueryTerms, normalizeArabic } from './arabic';

export interface HadithRecord {
  /** `${collectionId}:${number}` — unique across the whole app. */
  id: string;
  collectionId: string;
  collectionTitle: string;
  /** The collection's own numbering. */
  number: number;
  /** Sunnah.com's arabicnumber, which differs from `number` in a few books. */
  arabicNumber: number;
  text: string;
  /** Section index; 0 when the source gives none. */
  section: number;
  /** Section title from the source (English). */
  sectionTitle: string;
  grades: HadithGrade[];
  /** Names of the scholars who graded it, for attribution. */
  graders: string[];
}

/**
 * The bundled muscle source names its chapters in English. This is a display-layer
 * map only: the JSON, its schema and the chapter filter keep the original title, so
 * a reader can still search for "Purification" or "الطهارة" while the heading they
 * read is Arabic. Trailing spaces in `metadata.sections` are normalized away.
 */
const SECTION_TITLE_LABELS: Record<string, string> = {
  Introduction: 'المقدمة',
  'The Book of Faith': 'كتاب الإيمان',
  'The Book of Purification': 'كتاب الطهارة',
  'The Book of Menstruation': 'كتاب الحيض',
  'The Book of Prayers': 'كتاب الصلاة',
  'The Book of Mosques and Places of Prayer': 'كتاب المساجد ومواضع الصلاة',
  'The Book of Prayer - Travellers': 'كتاب صلاة المسافرين وقصرها',
  'The Book of Prayer - Friday': 'كتاب الجمعة',
  'The Book of Prayer - Two Eids': 'كتاب صلاة العيدين',
  'The Book of Prayer - Rain': 'كتاب الاستسقاء',
  'The Book of Prayer - Eclipses': 'كتاب الكسوف',
  'The Book of Prayer - Funerals': 'كتاب الجنائز',
  'The Book of Zakat': 'كتاب الزكاة',
  'The Book of Fasting': 'كتاب الصيام',
  "The Book of I'tikaf": 'كتاب الاعتكاف',
  'The Book of Pilgrimage': 'كتاب الحج',
  'The Book of Marriage': 'كتاب النكاح',
  'The Book of Suckling': 'كتاب الرضاع',
  'The Book of Divorce': 'كتاب الطلاق',
  'The Book of Invoking Curses': 'كتاب اللعان',
  'The Book of Emancipating Slaves': 'كتاب العتق',
  'The Book of Transactions': 'كتاب البيوع',
  'The Book of Musaqah': 'كتاب المزارعة',
  'The Book of the Rules of Inheritance': 'كتاب الفرائض',
  'The Book of Gifts': 'كتاب الهبات',
  'The Book of Wills': 'كتاب الوصايا',
  'The Book of Vows': 'كتاب النذور',
  'The Book of Oaths': 'كتاب الأيمان',
  'The Book of Oaths, Muharibin, Qasas (Retaliation), and Diyat (Blood Money)': 'كتاب الأيمان والمحاربين والقصاص والديات',
  'The Book of Legal Punishments': 'كتاب الحدود',
  'The Book of Judicial Decisions': 'كتاب الأحكام',
  'The Book of Lost Property': 'كتاب اللقطة',
  'The Book of Jihad and Expeditions': 'كتاب الجهاد والسير',
  'The Book on Government': 'كتاب الإمارة',
  'The Book of Hunting, Slaughter, and what may be Eaten': 'كتاب الصيد والذبائح وما يؤكل من الحيوان',
  'The Book of Sacrifices': 'كتاب الأضاحي',
  'The Book of Drinks': 'كتاب الأشربة',
  'The Book of Clothes and Adornment': 'كتاب اللباس والزينة',
  'The Book of Manners and Etiquette': 'كتاب الأدب',
  'The Book of Greetings': 'كتاب السلام',
  'The Book Concerning the Use of Correct Words': 'كتاب الألفاظ',
  'The Book of Poetry': 'كتاب الشعر',
  'The Book of Dreams': 'كتاب الرؤيا',
  'The Book of Virtues': 'كتاب الفضائل',
  'The Book of the Merits of the Companions': 'كتاب فضائل الصحابة',
  'The Book of Virtue, Enjoining Good Manners, and Joining of the Ties of Kinship': 'كتاب البر والصلة والآداب',
  'The Book of Destiny': 'كتاب القدر',
  'The Book of Knowledge': 'كتاب العلم',
  'The Book Pertaining to the Remembrance of Allah, Supplication, Repentance and Seeking Forgiveness': 'كتاب الذكر والدعاء والتوبة والاستغفار',
  'The Book of Heart-Melting Traditions': 'كتاب الرقاق',
  'The Book of Repentance': 'كتاب التوبة',
  'Characteristics of The Hypocrites And Rulings Concerning Them': 'كتاب صفات المنافقين وأحكامهم',
  'Characteristics of the Day of Judgment, Paradise, and Hell': 'كتاب صفات يوم القيامة والجنة والنار',
  'The Book of Paradise, its Description, its Bounties and its Inhabitants': 'كتاب الجنة وصفة نعيمها وأهلها',
  'The Book of Tribulations and Portents of the Last Hour': 'كتاب الفتن وأشراط الساعة',
  'The Book of Zuhd and Softening of Hearts': 'كتاب الزهد والرقائق',
  "The Book of Commentary on the Qur'an": 'كتاب التفسير',
};

export function displaySectionTitle(title: string): string {
  return SECTION_TITLE_LABELS[title.trim()] ?? title;
}

/** All mapped headings are Arabic; an unmapped source heading stays LTR. */
export function isArabicSectionTitle(title: string): boolean {
  return displaySectionTitle(title) !== title;
}

/**
 * Some collections (notably the bundled صحيح مسلم) carry no grader names at all.
 * A missing-grade badge on every one of their hadiths says nothing to the reader,
 * so it is shown only when the surrounding records do have source grading info.
 * `graders` is the presence flag: a normalized `unknown` grade can also mean an
 * unrecognized grade string that the source *did* supply.
 */
export function hasMissingSourceGrade(hadith: HadithRecord, peers: readonly HadithRecord[]): boolean {
  if (hadith.graders.length > 0) return false;
  return peers.some((peer) => peer.graders.length > 0 || peer.grades.length > 0);
}

export interface HadithSection {
  number: number;
  title: string;
  count: number;
}

export interface HadithCollection {
  id: string;
  titleAr: string;
  authorAr: string;
  count: number;
  sections: HadithSection[];
  hadiths: HadithRecord[];
}

// Parsed collections held in memory. Two at a time is enough: browsing happens in one
// collection, and search only needs the folded text (cached separately, below).
const MEMORY_CACHE_LIMIT = 2;
const memoryCache = new Map<string, HadithCollection>();
const searchIndexCache = new Map<string, HadithSearchEntry[]>();

interface HadithSearchEntry {
  id: string;
  searchText: string;
  hasSahihGrade: boolean;
}

function touchCache(id: string, value: HadithCollection): void {
  memoryCache.delete(id);
  memoryCache.set(id, value);
  while (memoryCache.size > MEMORY_CACHE_LIMIT) {
    const oldest = memoryCache.keys().next();
    if (oldest.done) break;
    memoryCache.delete(oldest.value);
  }
}

// ---------------------------------------------------------------------------
// Parsing
// ---------------------------------------------------------------------------

interface UpstreamHadith {
  hadithnumber?: number;
  arabicnumber?: number;
  text?: string;
  arabic?: string;
  grades?: { name?: string; grade?: string }[];
  reference?: { book?: number; hadith?: number };
}

interface UpstreamCollection {
  metadata?: { name?: string; sections?: Record<string, string> };
  hadiths?: UpstreamHadith[];
}

/**
 * Turns the upstream text into plain text safe to render.
 *
 * sunnah.com's data puts HTML in the text: every hadith of the Forty Nawawi ends with
 * `<br>` before its takhrij, and rendered literally that showed the user a raw `<br>` in
 * the middle of a hadith. A line break becomes a real newline instead, which is what the
 * source meant.
 *
 * Any other tag is removed rather than rendered. Rendering it as HTML would be an injection
 * risk from a third-party feed, and keeping it as text would show the user markup. Neither
 * is acceptable for content displayed as scripture-adjacent text, and the source currently
 * contains no other tag.
 */
export function cleanHadithText(raw: string): string {
  return raw
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<[^>]*>/g, '')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function parseCollection(collectionId: string, raw: string): HadithCollection {
  const book = getHadithBook(collectionId);
  const parsed = JSON.parse(raw) as UpstreamCollection;
  const sectionTitles = parsed.metadata?.sections ?? {};

  const sectionCounts = new Map<number, number>();
  const hadiths: HadithRecord[] = [];

  for (const item of parsed.hadiths ?? []) {
    const text = cleanHadithText(item.text ?? item.arabic ?? '');
    if (!text) continue;

    const section = typeof item.reference?.book === 'number' ? item.reference.book : 0;
    const number = item.hadithnumber ?? item.reference?.hadith ?? hadiths.length + 1;

    hadiths.push({
      id: `${collectionId}:${number}`,
      collectionId,
      collectionTitle: book?.titleAr ?? collectionId,
      number,
      arabicNumber: item.arabicnumber ?? number,
      text,
      section,
      sectionTitle: sectionTitles[String(section)] ?? '',
      grades: [...new Set((item.grades ?? []).map((g) => normalizeGrade(g.grade)))],
      graders: [...new Set((item.grades ?? []).map((g) => (g.name ?? '').trim()).filter(Boolean))],
    });

    sectionCounts.set(section, (sectionCounts.get(section) ?? 0) + 1);
  }

  const sections: HadithSection[] = [...sectionCounts.entries()]
    .map(([number, count]) => ({
      number,
      title: sectionTitles[String(number)] ?? '',
      count,
    }))
    .sort((a, b) => a.number - b.number);

  return {
    id: collectionId,
    titleAr: book?.titleAr ?? collectionId,
    authorAr: book?.authorAr ?? '',
    count: hadiths.length,
    sections,
    hadiths,
  };
}

// ---------------------------------------------------------------------------
// Reading
// ---------------------------------------------------------------------------

export function cachedCollection(id: string): HadithCollection | null {
  const hit = memoryCache.get(id);
  if (hit) {
    touchCache(id, hit);
    return hit;
  }
  return null;
}

export function installedCollections(): Promise<Set<string>> {
  return hadithBooksInStore();
}

export function isCollectionInstalled(id: string): Promise<boolean> {
  return isDownloaded(hadithKey(id));
}

export interface SearchHit {
  hadith: HadithRecord;
  collection: HadithCollection;
}

/**
 * Searches every downloaded collection, the default collection first.
 *
 * An empty query returns the first page of everything rather than everything, so a caller
 * that forgets to handle it cannot pull 36,000 rows into the DOM.
 */
export async function searchInstalledHadiths(
  query: string,
  options: {
    limit?: number;
    collectionId?: string;
    hadithIds?: ReadonlySet<string>;
    sahihOnly?: boolean;
  } = {},
): Promise<SearchHit[]> {
  const limit = Math.max(0, options.limit ?? 100);
  if (limit === 0) return [];
  const ids = await installedCollections();
  // Catalogue order, lifted so the base collection leads: with several books on the
  // device, صحيح مسلم should reach the first page before a smaller booklet does.
  const order = HADITH_BOOKS.filter((book) => ids.has(book.id)).map((book) => book.id);
  const wanted = options.collectionId
    ? [...ids].filter((id) => id === options.collectionId)
    : [
        ...order.filter((id) => id === HADITH_OF_DAY_BOOK),
        ...order.filter((id) => id !== HADITH_OF_DAY_BOOK),
      ];

  // Keep only folded text in the long-lived search index; full collection records stay LRU-cached.
  const collections = new Map<string, HadithCollection>();
  for (const id of wanted) {
    let index = searchIndexCache.get(id);
    if (!index) {
      const collection = await getHadithCollection(id);
      collections.set(id, collection);
      index = collection.hadiths.map((hadith) => ({
        id: hadith.id,
        searchText: normalizeArabic(
          `${hadith.text} ${hadith.sectionTitle} ${hadith.graders.join(' ')}`,
        ),
        hasSahihGrade: hadith.grades.includes('sahih'),
      }));
      searchIndexCache.set(id, index);
    }
  }

  const terms = arabicQueryTerms(query);
  const candidates: { id: string; collectionId: string }[] = [];
  for (const id of wanted) {
    const index = searchIndexCache.get(id) ?? [];
    for (const entry of index) {
      if (options.hadithIds && !options.hadithIds.has(entry.id)) continue;
      if (options.sahihOnly && !entry.hasSahihGrade) continue;
      if (terms.length > 0 && !terms.every((term) => entry.searchText.includes(term))) continue;
      candidates.push({ id: entry.id, collectionId: id });
      if (candidates.length >= limit) break;
    }
    if (candidates.length >= limit) break;
  }

  const recordsByCollection = new Map<string, Map<string, HadithRecord>>();
  for (const id of new Set(candidates.map((candidate) => candidate.collectionId))) {
    const collection = collections.get(id) ?? await getHadithCollection(id);
    collections.set(id, collection);
    recordsByCollection.set(id, new Map(collection.hadiths.map((hadith) => [hadith.id, hadith])));
  }

  return candidates.flatMap((candidate) => {
    const collection = collections.get(candidate.collectionId) ?? cachedCollection(candidate.collectionId);
    const hadith = recordsByCollection.get(candidate.collectionId)?.get(candidate.id);
    return collection && hadith ? [{ hadith, collection }] : [];
  });
}

export function countMatches(hadith: HadithRecord, query: string): number {
  const terms = arabicQueryTerms(query);
  if (terms.length === 0) return 0;
  const haystack = normalizeArabic(`${hadith.text} ${hadith.sectionTitle}`);
  return terms.filter((term) => haystack.includes(term)).length;
}

/**
 * Whether `hadith` carries every long term of `query` — the terms that name a narration
 * rather than merely fill it.
 *
 * Length stands in for rarity here: «ما» and «لم» occur in almost every text in the
 * library, so finding two of them together identifies nothing, while «كنته» or «الوضوء»
 * identify a specific one. Without this, a tap on Anas's «ما قال لشيء كُنتُه ولا قال
 * لشيء لم أفعله: أف» counted six shared words against the narration of the man who
 * urinated in the mosque — same words, different hadith — and opened it.
 *
 * It also settles the case where the quoted source is not installed. الترمذي cannot be
 * opened on a device holding only مسلم, the distinctive term never appears, and the
 * caller keeps its results list instead of guessing. No distinctive term at all (a short
 * citation) leaves the older word-count test in charge.
 */
export function carriesDistinctiveTerms(hadith: HadithRecord, query: string): boolean {
  const distinctive = arabicQueryTerms(query).filter((term) => term.length >= 5);
  if (distinctive.length === 0) return true;
  const haystack = normalizeArabic(`${hadith.text} ${hadith.sectionTitle}`);
  return distinctive.every((term) => haystack.includes(term));
}

/** Collections currently parsed in memory, newest use first. */
export async function installedCollectionList(): Promise<HadithCollection[]> {
  const ids = await installedCollections();
  const out: HadithCollection[] = [];
  for (const id of ids) {
    const cached = cachedCollection(id);
    if (cached) out.push(cached);
  }
  return out;
}

// ---------------------------------------------------------------------------
// Snapshot for synchronous callers
// ---------------------------------------------------------------------------
//
// The home screen shows a hadith of the day inline and should not have to become a
// loading state to do it. This snapshot holds the records of whatever has been parsed so
// far, so that screen can read it synchronously.

const snapshot = new Set<string>();
const snapshotRecords = new Map<string, HadithRecord>();

function addToSnapshot(collection: HadithCollection): void {
  snapshot.add(collection.id);
  for (const hadith of collection.hadiths) {
    // Delete first: re-opening a collection must move its records to the *newest* end
    // (Map keeps an existing key's original position), so eviction always sacrifices the
    // books nobody has touched lately and the default book is refreshed on every open.
    snapshotRecords.delete(hadith.id);
    snapshotRecords.set(hadith.id, hadith);
  }
  // Bound the snapshot so it cannot grow into every collection the user ever opened —
  // but keep the bound above the largest single book (صحيح البخاري, 7580 hadiths): the
  // default collection is 7360 records, and if the cap sliced it in half, "hadith of the
  // day" would pick from a pool whose size depends on browsing history and the daily
  // card would change between launches. One whole book always fits, so the pool is
  // complete whenever the default book has been opened.
  while (snapshotRecords.size > 8000) {
    const oldest = snapshotRecords.keys().next();
    if (oldest.done) break;
    snapshotRecords.delete(oldest.value);
  }
}

/** Every record currently held in memory. Empty until something has been opened. */
export function loadedHadithRecords(): HadithRecord[] {
  return [...snapshotRecords.values()];
}

/**
 * A hadith for today, chosen from what is on the device so it works offline.
 * Returns null when nothing has been opened yet.
 */
export function hadithOfDay(): HadithRecord | null {
  return hadithOfDayFrom(loadedHadithRecords());
}

// ---------------------------------------------------------------------------
// Downloading
// ---------------------------------------------------------------------------

/**
 * Where a collection that is not yet on the device is fetched from.
 *
 * The essential collection (صحيح مسلم) is bundled inside the app itself:
 * `public/hadith/<slug>.json` ships in the webDir, so on Android it is on
 * disk from the first launch with no network at all, and the daily card,
 * search and browsing read it from IndexedDB once the file has been copied
 * there on first use. On the web build that copy is one fetch: the file is
 * deliberately left out of the service worker's precache (it is 8.3MB and
 * read exactly once) and served from a runtime cache after it, so a reader
 * who has opened the tab online once can read it offline forever after. The
 * source CDN stays the fallback (for web deploys that predate the bundled
 * asset; the payload is byte-for-byte the same) and remains the only source
 * for every other book, which the user still downloads on demand.
 */
function collectionDownloadUrls(book: HadithBook): string[] {
  const urls: string[] = [];
  if (book.bundled) {
    urls.push(`${import.meta.env.BASE_URL}hadith/${book.slug}.json`);
  }
  urls.push(hadithUrl(book.slug));
  return urls;
}

/** Returns the collection, downloading it first if it is not on the device. */
export async function getHadithCollection(
  id: string,
  onProgress?: (progress: DownloadProgress) => void,
  signal?: AbortSignal,
): Promise<HadithCollection> {
  const key = hadithKey(id);
  const hit = memoryCache.get(id);
  if (hit) {
    touchCache(id, hit);
    // Refresh the snapshot too, not just the LRU: the home card reads the snapshot
    // synchronously, and without this re-opening the default book would leave its records
    // wherever older browsing had pushed them — half-evicted, so the daily pick drifted.
    addToSnapshot(hit);
    return hit;
  }

  const existing = await readText(key);
  if (existing !== null) {
    const parsed = parseCollection(id, existing);
    touchCache(id, parsed);
    addToSnapshot(parsed);
    return parsed;
  }

  const book = getHadithBook(id);
  if (!book) throw new Error(`unknown hadith collection: ${id}`);

  // Try the bundled asset first, then the source CDN. A missing bundled
  // asset (older web deploy) is not worth surfacing as an error — the CDN
  // copy is the same payload. Aborts and quota errors still propagate.
  let failure: unknown;
  let stored = false;
  for (const url of collectionDownloadUrls(book)) {
    try {
      await downloadAndStore(
        key,
        url,
        { kind: 'hadith', group: id, surah: 0 },
        onProgress,
        signal,
        book.sha256,
      );
      stored = true;
      break;
    } catch (err) {
      if (isQuotaError(err)) {
        throw new Error('مساحة التخزين ممتلئة — احذف مجموعة أخرى ثم أعد المحاولة');
      }
      if ((err as Error).name === 'AbortError') throw err;
      failure = err;
    }
  }
  if (!stored) throw failure;

  const raw = await readText(key);
  const parsed = parseCollection(id, raw ?? '');
  touchCache(id, parsed);
  addToSnapshot(parsed);
  return parsed;
}

/** Alias that reads better at the call site, where the user asked to download it. */
export function downloadHadithCollection(
  id: string,
  onProgress?: (progress: DownloadProgress) => void,
  signal?: AbortSignal,
): Promise<HadithCollection> {
  return getHadithCollection(id, onProgress, signal);
}

export async function deleteHadithCollection(id: string): Promise<number> {
  memoryCache.delete(id);
  searchIndexCache.delete(id);
  return removeGroup('hadith', id);
}

/** Releases parsed collections; called when the library screen unmounts. */
export function clearHadithMemory(): void {
  memoryCache.clear();
}

/**
 * Picks a hadith for today from a pool, deterministically by day of year.
 *
 * The default collection leads whenever it is on the device: the home card is the site's
 * daily voice, and that voice is صحيح مسلم — not whichever book happened to be parsed
 * most recently. Within the pool, graded-sahih entries are preferred: a "hadith of the
 * day" that is weak or fabricated would be misleading, so an ungraded pool is only used
 * when nothing has been graded.
 */
export function hadithOfDayFrom(hadiths: HadithRecord[], date = new Date()): HadithRecord | null {
  if (hadiths.length === 0) return null;
  const dayOfYear = Math.floor(
    (date.getTime() - new Date(date.getFullYear(), 0, 0).getTime()) / 86400000,
  );
  const sahih = hadiths.filter((h) => h.grades.includes('sahih'));
  const pool = sahih.length > 0 ? sahih : hadiths;
  return pool[dayOfYear % pool.length];
}