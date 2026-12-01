import { useState, useEffect, useCallback, useMemo, useRef, type ReactNode } from 'react';
import { Search, Heart, BookText, X, ChevronLeft, ChevronRight, ChevronDown, Filter, AlertTriangle, Library, Loader2, Download, Copy, Check, Share2 } from 'lucide-react';
import { Card, Badge, EmptyState, PageHeader, Skeleton } from '@/components/ui';
import { SCREEN_METADATA } from '@/navigation/screenMetadata';
import { HadithSharh } from '@/components/HadithSharh';
import { ContentLibrary } from '@/screens/ContentLibrary';
import {
  GRADE_INFO,
  getHadithCollection,
  hadithOfDay,
  installedCollections,
  searchInstalledHadiths,
  type HadithCollection,
  type HadithRecord,
} from '@/data/hadiths';
import {
  carriesDistinctiveTerms,
  countMatches,
  displaySectionTitle,
  hasMissingSourceGrade,
  isArabicSectionTitle,
} from '@/utils/hadithService';
import { arabicQueryTerms, stripTashkeel } from '@/utils/arabic';
import { HADITH_BOOKS, HADITH_OF_DAY_BOOK, getHadithBook } from '@/data/contentCatalog';
import { toArabicNumber } from '@/data/surahs';
import { db } from '@/db/database';
import { prepareContentShare, shareContentCard, type PreparedAyahShare } from '@/utils/shareCard';

type ViewMode = 'search' | 'browse' | 'detail' | 'manager';
const SEARCH_PAGE_SIZE = 50;
const BROWSE_PAGE_SIZE = 30;
const HADITH_CATEGORIES = [
  { title: 'الكتب الستة', ids: ['sahih_bukhari', 'sahih_muslim', 'sunan_abi_dawud', 'jami_tirmidhi', 'sunan_nasai', 'sunan_ibn_majah'] },
  { title: 'الموطأ', ids: ['muwatta_malik'] },
  { title: 'المتون المختصرة', ids: ['arbaeen_nawawi', 'forty_qudsi'] },
];

interface HadithScreenProps {
  /** Optional navigation params, e.g. `{ hadithId }` to deep-link into a hadith. */
  params?: Record<string, unknown>;
}

/**
 * A card shows four lines of the narration. When the text actually runs past that
 * measure, its own control reveals the rest instead of making the reader open the
 * detail page just to finish a sentence. `stopPropagation` keeps browse cards —
 * whose whole surface is the open target — from opening on the same tap.
 */
function HadithExcerpt({ text, stopPropagation = false }: { text: string; stopPropagation?: boolean }) {
  const [expanded, setExpanded] = useState(false);
  const [overflows, setOverflows] = useState(false);
  const paragraphRef = useRef<HTMLParagraphElement>(null);

  useEffect(() => {
    if (expanded) return;
    const element = paragraphRef.current;
    if (!element) return;
    const measure = () => setOverflows(element.scrollHeight > element.clientHeight + 2);
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, [text, expanded]);

  return (
    <>
      <p
        ref={paragraphRef}
        className={`quran-text rounded-xl border-r-2 border-gold-400 bg-primary-50/60 px-3 py-3 text-[1.0625rem] leading-[2.1] text-primary-900 dark:bg-primary-800/30 dark:text-primary-50 whitespace-pre-line md:max-w-3xl${
          expanded ? '' : ' line-clamp-4'
        }`}
      >
        {text}
      </p>
      {overflows && (
        <button
          type="button"
          aria-expanded={expanded}
          onClick={(event) => {
            if (stopPropagation) event.stopPropagation();
            setExpanded((value) => !value);
          }}
          className="pointer-events-auto -my-1 inline-flex min-h-11 items-center gap-1 rounded-lg px-1 text-xs font-bold text-[var(--primary-dark)] transition-colors hover:bg-[var(--primary-soft)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--primary)]"
        >
          {expanded ? 'عرض أقل' : 'اقرأ المزيد'}
          <ChevronDown size={14} aria-hidden="true" className={expanded ? 'rotate-180 transition-transform' : 'transition-transform'} />
        </button>
      )}
    </>
  );
}

export function HadithScreen({ params }: HadithScreenProps) {
  const [viewMode, setViewMode] = useState<ViewMode>('search');
  const [managerReturnView, setManagerReturnView] = useState<ViewMode>('search');
  const [query, setQuery] = useState('');
  const [sahihOnly, setSahihOnly] = useState(false);
  const [collectionFilter, setCollectionFilter] = useState<string>('all');
  const [favorites, setFavorites] = useState<Set<string>>(new Set());
  const [selected, setSelected] = useState<HadithRecord | null>(null);
  const [showFavoritesOnly, setShowFavoritesOnly] = useState(false);
  const [installed, setInstalled] = useState<string[]>([]);

  // Browse state: collection -> section
  const [browseCollection, setBrowseCollection] = useState<string | null>(null);
  const [browseSection, setBrowseSection] = useState<number | null>(null);
  const [browseSectionQuery, setBrowseSectionQuery] = useState('');
  const [browseHadithPage, setBrowseHadithPage] = useState(1);
  const [browseData, setBrowseData] = useState<HadithCollection | null>(null);
  const [loading, setLoading] = useState(false);
  const [browseError, setBrowseError] = useState<string | null>(null);
  const [searchError, setSearchError] = useState<string | null>(null);

  const loadFavorites = useCallback(async () => {
    const favs = await db.hadithFavorites.toArray();
    setFavorites(new Set(favs.map((f) => f.hadithId)));
  }, []);

  const refreshInstalled = useCallback(async () => {
    setInstalled([...(await installedCollections())]);
  }, []);

  useEffect(() => {
    void loadFavorites();
    void refreshInstalled();
  }, [loadFavorites, refreshInstalled]);

  const toggleFavorite = async (hadithId: string) => {
    if (favorites.has(hadithId)) {
      const fav = await db.hadithFavorites.where('hadithId').equals(hadithId).first();
      if (fav) await db.hadithFavorites.delete(fav.id!);
    } else {
      const collectionId = hadithId.split(':')[0];
      await db.hadithFavorites.add({ hadithId, collection: collectionId, createdAt: Date.now() });
    }
    void loadFavorites();
  };

  // ---- results ----
  //
  // Search runs against whatever is on the device. It is debounced because folding tens of
  // thousands of Arabic strings on every keystroke visibly stutters on a phone.
  const [hits, setHits] = useState<HadithRecord[]>([]);
  const [searching, setSearching] = useState(false);
  const [searchPage, setSearchPage] = useState(1);
  const [hasMore, setHasMore] = useState(false);
  const [copyError, setCopyError] = useState<string | null>(null);
  const [shareNotice, setShareNotice] = useState<string | null>(null);
  const [preparedSelectedShare, setPreparedSelectedShare] = useState<{
    hadithId: string;
    prepared: PreparedAyahShare | null;
  } | null>(null);
  const [sharingHadith, setSharingHadith] = useState(false);
  const [copiedHadithId, setCopiedHadithId] = useState<string | null>(null);
  const [detailReturnView, setDetailReturnView] = useState<ViewMode>('search');
  // The query whose results are in `hits`. Distinguishes "search done, nothing found"
  // from "debounce still pending", which keeps a deep-link fallback from firing early.
  const [completedQuery, setCompletedQuery] = useState<string | null>(null);
  const [searchRetryKey, setSearchRetryKey] = useState(0);

  useEffect(() => {
    let cancelled = false;
    const ranFor = query;
    const run = async () => {
      setSearching(true);
      setSearchError(null);
      try {
        const found = await searchInstalledHadiths(query, {
          limit: SEARCH_PAGE_SIZE * searchPage + 1,
          ...(showFavoritesOnly ? { hadithIds: favorites } : {}),
          ...(sahihOnly ? { sahihOnly: true } : {}),
          ...(collectionFilter !== 'all' ? { collectionId: collectionFilter } : {}),
        });
        if (cancelled) return;
        setHasMore(found.length > SEARCH_PAGE_SIZE * searchPage);
        setHits(found.slice(0, SEARCH_PAGE_SIZE * searchPage).map((h) => h.hadith));
      } catch (error) {
        if (!cancelled) {
          setHits([]);
          setHasMore(false);
          setSearchError(error instanceof Error ? error.message : 'تعذّر البحث في كتب الحديث المحمّلة');
        }
      } finally {
        if (!cancelled) {
          setCompletedQuery(ranFor);
          setSearching(false);
        }
      }
    };
    const timer = setTimeout(run, query.trim() ? 220 : 0);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [query, collectionFilter, installed, favorites, showFavoritesOnly, searchPage, sahihOnly, searchRetryKey]);

  useEffect(() => {
    setSearchPage(1);
  }, [query, collectionFilter, showFavoritesOnly, sahihOnly]);

  const visibleHits = hits;
  // Collections whose source actually supplied grading info. Used only to decide
  // whether a missing-grade badge means anything in a list; the data itself is unchanged.
  const gradedCollections = useMemo(
    () => new Set(hits.filter((h) => h.graders.length > 0 || h.grades.length > 0).map((h) => h.collectionId)),
    [hits],
  );

  // Deep-link support. Depends on the id itself, not on `params`, which gets a fresh
  // identity on every navigate() and kept forcing the detail view open.
  const deepLinkId = typeof params?.hadithId === 'string' ? params.hadithId : null;
  useEffect(() => {
    if (!deepLinkId) return;
    const collectionId = deepLinkId.split(':')[0];
    void (async () => {
      try {
        const collection = await getHadithCollection(collectionId);
        const found = collection.hadiths.find((h) => h.id === deepLinkId);
        if (found) {
          setSelected(found);
          setDetailReturnView('search');
          setViewMode('detail');
        }
      } catch {
        // The collection is not on the device; the empty state explains how to get it.
      }
    })();
  }, [deepLinkId]);

  // "Hadith of the day" deep link — the notification that quotes a hadith's opening
  // words. Unlike a bookmark or a search hit it cannot carry an id: the hadith is
  // derived from the day of the year over whichever collection is on the device, and
  // the scheduler cannot know that. It resolves the same entry the home card shows,
  // through the same path, so the tap lands on exactly the hadith that was announced.
  const deepLinkHadithOfDay = params?.hadithOfDay === true;
  useEffect(() => {
    if (!deepLinkHadithOfDay) return;
    let cancelled = false;
    void (async () => {
      try {
        const installed = await installedCollections();
        const id = installed.has(HADITH_OF_DAY_BOOK) ? HADITH_OF_DAY_BOOK : [...installed].sort()[0];
        await getHadithCollection(id ?? HADITH_OF_DAY_BOOK);
        if (cancelled) return;
        const record = hadithOfDay();
        if (!record) return;
        setSelected(record);
        setDetailReturnView('search');
        setViewMode('detail');
      } catch {
        // The collection is not on the device; the empty state explains how to get it.
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [deepLinkHadithOfDay]);

  // Deep-link by search term: other screens ("سنن عن النبي") quote a hadith fragment and
  // want a tap to land on the full text here. Depends on the query string itself, for the
  // same reason as `deepLinkId` above.
  //
  // A citation is a paraphrase more often than a verbatim excerpt — "من توضأ فأحسن وضوءه"
  // against a source that reads "فَأَحْسَنَ الْوُضُوءَ" — and the index matches every term,
  // so a literal quote can find nothing. Candidates therefore fall back to the most
  // distinctive words of the quote (the longest ones), never to the generic openers like
  // "من" that a drop-from-the-end trim would have kept.
  const deepLinkQuery = typeof params?.query === 'string' ? params.query.trim() : null;
  const deepLinkCandidates = useMemo(() => {
    if (!deepLinkQuery) return [];
    const byLength = [...arabicQueryTerms(deepLinkQuery)].sort((a, b) => b.length - a.length);
    const candidates = [deepLinkQuery];
    if (byLength.length >= 2) candidates.push(byLength.slice(0, 2).join(' '));
    if (byLength.length >= 1) candidates.push(byLength[0]);
    return [...new Set(candidates)];
  }, [deepLinkQuery]);
  const [deepLinkStage, setDeepLinkStage] = useState(0);
  useEffect(() => {
    if (!deepLinkQuery) return;
    setDeepLinkStage(0);
    setCompletedQuery(null);
    setQuery(deepLinkQuery);
    setShowFavoritesOnly(false);
    setCollectionFilter('all');
    setSahihOnly(false);
    setSearchPage(1);
    setViewMode('search');
  }, [deepLinkQuery]);

  // Empty result? Try the next candidate. Only after the search for the current candidate
  // has actually finished (`completedQuery`), otherwise the debounce window reads as "no
  // results" and the walk skips ahead. A search that finished on a query outside the
  // candidate list can only be the user's own typing — that stops the walk.
  useEffect(() => {
    if (!deepLinkQuery || searching) return;
    if (completedQuery !== deepLinkCandidates[deepLinkStage]) {
      if (completedQuery !== null && completedQuery === query && !deepLinkCandidates.includes(query)) {
        setDeepLinkStage(deepLinkCandidates.length);
      }
      return;
    }
    if (hits.length > 0) return;
    const next = deepLinkStage + 1;
    if (next >= deepLinkCandidates.length) return;
    setDeepLinkStage(next);
    setCompletedQuery(null);
    setQuery(deepLinkCandidates[next]);
    setSearchPage(1);
  }, [deepLinkQuery, deepLinkCandidates, deepLinkStage, searching, hits, query, completedQuery]);

  // Once results are in, open the closest one instead of leaving the user in a list.
  // Candidates are ranked on the whole original quote, and opening needs at least two of
  // its words in the hadith — and, past that, every long one: two shared fillers are a
  // keyword collision, not an identification, and the list stays for the user to pick.
  // State resets when the screen unmounts, so tapping the same citation again reopens it.
  const [openedDeepLink, setOpenedDeepLink] = useState<string | null>(null);
  useEffect(() => {
    if (!deepLinkQuery || searching || hits.length === 0) return;
    if (completedQuery !== query) return;
    if (openedDeepLink === deepLinkQuery) return;
    // Only the quotation itself identifies a hadith. The shorter candidates are what
    // give the list something to show when a citation turns out to be a paraphrase —
    // opening on one of them is opening on a guess, and the guess that got measured
    // here opened «لشيء» (21 unrelated narrations) on the urination-in-the-mosque
    // hadith when the citation was Anas's «ما قال لشيء كُنتُه…». So a candidate
    // shorter than the quote may inform the list, never the detail view.
    if (query !== deepLinkQuery) return;
    if (arabicQueryTerms(deepLinkQuery).length < 2) return;
    const best = hits.reduce((top, hit) => (
      countMatches(hit, deepLinkQuery) > countMatches(top, deepLinkQuery) ? hit : top
    ), hits[0]);
    if (countMatches(best, deepLinkQuery) < 2) return;
    if (!carriesDistinctiveTerms(best, deepLinkQuery)) return;
    setOpenedDeepLink(deepLinkQuery);
    setSelected(best);
    setDetailReturnView('search');
    setViewMode('detail');
  }, [deepLinkQuery, searching, hits, openedDeepLink, completedQuery, query]);

  // ---- browse ----
  const openCollection = useCallback(async (id: string) => {
    setBrowseCollection(id);
    setBrowseSection(null);
    setBrowseSectionQuery('');
    setBrowseHadithPage(1);
    setBrowseError(null);
    setLoading(true);
    try {
      setBrowseData(await getHadithCollection(id));
    } catch (error) {
      setBrowseData(null);
      setBrowseError(
        typeof navigator !== 'undefined' && !navigator.onLine
          ? 'هذا الكتاب غير محفوظ على جهازك بعد. اتصل بالإنترنت لفتحه مرة واحدة، ثم سيعمل بدون اتصال.'
          : `تعذّر فتح مجموعة الأحاديث. ${error instanceof Error ? error.message : 'تحقق من الاتصال ثم أعد المحاولة.'}`,
      );
    } finally {
      setLoading(false);
    }
  }, []);

  const copyHadith = async (hadith: HadithRecord) => {
    setCopyError(null);
    try {
      // Copy without tashkeel for cleaner text
      const textWithoutTashkeel = stripTashkeel(hadith.text);
      await navigator.clipboard.writeText(textWithoutTashkeel);
      setCopiedHadithId(hadith.id);
    } catch {
      setCopyError('تعذّر نسخ الحديث. تحقق من إذن الحافظة وحاول مرة أخرى.');
    }
  };

  useEffect(() => {
    if (!selected || viewMode !== 'detail') return;
    let active = true;
    void prepareContentShare({
      type: 'hadith',
      text: selected.text,
      reference: `${selected.collectionTitle} — رقم ${toArabicNumber(selected.arabicNumber)}`,
    }).then((prepared) => {
      if (active) setPreparedSelectedShare({ hadithId: selected.id, prepared });
    });
    return () => {
      active = false;
    };
  }, [selected, viewMode]);

  const shareHadith = async (hadith: HadithRecord) => {
    setShareNotice(null);
    setSharingHadith(true);
    try {
      const outcome = await shareContentCard({
        type: 'hadith',
        text: hadith.text,
        reference: `${hadith.collectionTitle} — رقم ${toArabicNumber(hadith.arabicNumber)}`,
      }, preparedSelectedShare?.hadithId === hadith.id
        ? preparedSelectedShare.prepared
        : undefined);
      if (outcome === 'failed') setShareNotice('تعذّرت مشاركة صورة الحديث. استخدم زر النسخ لإرسال نصه.');
    } catch (error) {
      console.error('Hadith sharing failed:', error);
      setShareNotice('تعذّرت مشاركة الحديث الآن. حاول مرة أخرى.');
    } finally {
      setSharingHadith(false);
    }
  };

  const openHadith = (hadith: HadithRecord, returnTo: ViewMode) => {
    setSelected(hadith);
    setDetailReturnView(returnTo);
    setCopyError(null);
    setViewMode('detail');
  };

  const openContentManager = () => {
    setManagerReturnView(viewMode);
    setViewMode('manager');
  };

  // ---- detail ----
  if (viewMode === 'detail' && selected) {
    const grade = selected.grades[0] ?? 'unknown';
    const book = getHadithBook(selected.collectionId);
    const detailPeers = detailReturnView === 'browse'
      ? browseData?.hadiths.filter((h) => h.collectionId === selected.collectionId) ?? []
      : hits.filter((h) => h.collectionId === selected.collectionId);
    const showSourceBadge = hasMissingSourceGrade(selected, detailPeers);
    return (
      <div className="space-y-4 pb-4">
        <div className="flex items-center justify-between sticky top-0 z-30 bg-surface-light dark:bg-surface-dark/95 backdrop-blur-lg py-2 -mx-4 px-4 md:-mx-6 md:px-6 border-b border-primary-100 dark:border-primary-800/30">
          <button
            onClick={() => setViewMode(detailReturnView)}
            className="-my-2.5 flex items-center gap-1 py-2.5 text-primary-600 dark:text-gold-400"
          >
            <ChevronRight size={20} />
            <span className="text-sm">رجوع</span>
          </button>
          <button
            onClick={() => void toggleFavorite(selected.id)}
            aria-label={favorites.has(selected.id) ? 'إزالة من المفضلة' : 'إضافة إلى المفضلة'}
            className="-m-2.5 p-2.5"
          >
            {favorites.has(selected.id) ? (
              <Heart size={22} className="text-error-500 fill-error-500" />
            ) : (
              <Heart size={22} className="text-gray-400" />
            )}
          </button>
        </div>

        <Card className="animate-fade-in md:max-w-3xl mx-auto">
          <div className="space-y-4">
            <div className="flex flex-wrap items-center gap-2">
              <Badge variant="primary">{selected.collectionTitle}</Badge>
              {selected.grades.map((g) => (
                <span key={g} className={`px-2.5 py-0.5 rounded-full text-xs font-medium ${GRADE_INFO[g].badgeClass}`}>
                  {GRADE_INFO[g].label}
                </span>
              ))}
              {showSourceBadge && (
                <span className={`px-2.5 py-0.5 rounded-full text-xs font-medium ${GRADE_INFO.unknown.badgeClass}`}>
                  غير مذكور بالمصدر
                </span>
              )}
              <Badge variant="neutral">رقم {toArabicNumber(selected.arabicNumber)}</Badge>
            </div>

            {(grade === 'daif' || grade === 'mawdu') && (
              <div className="flex items-start gap-2 bg-error-50 dark:bg-error-900/20 rounded-xl p-3 border border-error-200 dark:border-error-800/40">
                <AlertTriangle size={18} className="text-error-500 shrink-0 mt-0.5" />
                <p className="text-xs text-error-700 dark:text-error-300 leading-relaxed">
                  تنبيه: درجة هذا الحديث في المصدر {GRADE_INFO[grade].label}، فلا يُحتجّ به في
                  الأحكام الشرعية.
                </p>
              </div>
            )}

            {showSourceBadge && (
              <div className="bg-gray-50 dark:bg-gray-800/20 rounded-xl p-3">
                <p className="text-xs text-gray-500 dark:text-gray-400 leading-relaxed">
                  المصدر لم يذكر درجة لهذا الحديث — لم تُخمَّن ولا تُختلق درجة.
                </p>
              </div>
            )}

            <div>
              <p className="hadith-text quran-text whitespace-pre-line text-primary-900 dark:text-primary-50">
                {selected.text}
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2 border-t border-primary-100 pt-3 dark:border-primary-800">
              <button
                onClick={() => void copyHadith(selected)}
                aria-label={copiedHadithId === selected.id ? 'تم نسخ الحديث' : 'نسخ نص الحديث'}
                title={copiedHadithId === selected.id ? 'تم نسخ الحديث' : 'نسخ نص الحديث'}
                className="app-copy-action focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--primary)]"
              >
                {copiedHadithId === selected.id ? <Check size={18} /> : <Copy size={18} />}
              </button>
              <button
                onClick={() => void shareHadith(selected)}
                disabled={sharingHadith}
                aria-label="مشاركة الحديث كصورة"
                aria-busy={sharingHadith}
                title="مشاركة الحديث كصورة"
                className="app-share-action focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--primary)]"
              >
                {sharingHadith ? <Loader2 size={16} className="animate-spin" /> : <Share2 size={16} />}
              </button>
              {copyError && <p role="alert" className="text-xs text-error-600 dark:text-error-300">{copyError}</p>}
              {shareNotice && <p role="status" className="text-xs text-primary-700 dark:text-primary-300">{shareNotice}</p>}
            </div>

            <HadithSharh hadithId={selected.id} text={selected.text} />

            <div className="border-t border-primary-100 dark:border-primary-800 pt-3 space-y-1">
              <p className="text-xs text-gray-500 dark:text-gray-400">
                <span className="font-medium">المصدر:</span> {book?.titleAr}
                {selected.sectionTitle && (
                  <>
                    <span aria-hidden="true"> · </span>
                    <span dir={isArabicSectionTitle(selected.sectionTitle) ? 'rtl' : 'ltr'}>
                      {displaySectionTitle(selected.sectionTitle)}
                    </span>
                  </>
                )}
              </p>
              {selected.graders.length > 0 && (
                <p className="text-xs text-gray-500 dark:text-gray-400">
                  <span className="font-medium">الدرجات من:</span>{' '}
                  <span dir="ltr">{selected.graders.join('، ')}</span>
                </p>
              )}
            </div>
          </div>
        </Card>
      </div>
    );
  }

  // ---- browse ----
  if (viewMode === 'browse') {
    const sectionQuery = stripTashkeel(browseSectionQuery.trim()).toLocaleLowerCase();
    const filteredBrowseSections = browseData?.sections.filter((section) =>
      stripTashkeel(section.title).toLocaleLowerCase().includes(sectionQuery) ||
      stripTashkeel(displaySectionTitle(section.title)).toLocaleLowerCase().includes(sectionQuery),
    ) ?? [];

    if (!browseCollection) {
      return (
        <div className="space-y-4 pb-4">
          <BackBar onBack={() => setViewMode('search')} />
          <div>
            <h2 className="text-xl font-bold text-primary-800 dark:text-primary-100">فهرس كتب الحديث</h2>
            <p className="mt-1 text-sm leading-6 text-gray-500 dark:text-gray-400">
              {toArabicNumber(HADITH_BOOKS.length)} مجموعات عربية متاحة، تضم{' '}
              {toArabicNumber(HADITH_BOOKS.reduce((sum, book) => sum + book.count, 0))} حديثاً بحسب بيانات المصدر.
              تظهر المجموعات المحفوظة دون اتصال، ويمكن تنزيل البقية من مكتبة المحتوى.
            </p>
          </div>

          {HADITH_CATEGORIES.map((category) => {
            const books = category.ids
              .map((id) => HADITH_BOOKS.find((book) => book.id === id))
              .filter((book): book is (typeof HADITH_BOOKS)[number] => book !== undefined);
            if (books.length === 0) return null;
            return (
              <section key={category.title} className="space-y-2">
                <h3 className="text-sm font-semibold text-primary-700 dark:text-primary-200">{category.title}</h3>
                {books.map((book) => {
                  const isInstalled = installed.includes(book.id);
                  return (
                    <Card
                      key={book.id}
                      onClick={() => isInstalled ? void openCollection(book.id) : openContentManager()}
                      className="flex items-center gap-3 hover:border-primary-300"
                    >
                      <div className={`w-11 h-11 rounded-xl flex items-center justify-center shrink-0 ${
                        isInstalled ? 'bg-success-100 dark:bg-success-900/30' : 'bg-primary-100 dark:bg-primary-800'
                      }`}>
                        {isInstalled
                          ? <BookText size={21} className="text-success-600 dark:text-success-400" />
                          : <Download size={20} className="text-primary-600 dark:text-gold-400" />}
                      </div>
                      <div className="flex-1 min-w-0">
                        <p className="font-bold text-primary-800 dark:text-primary-100">{book.titleAr}</p>
                        <p className="mt-0.5 text-[13px] text-[var(--text-secondary)]">{book.authorAr}</p>
                        <p className="mt-1 text-[13px] text-[var(--text-secondary)]">
                          {toArabicNumber(book.count)} حديث · {isInstalled ? 'متاح للتصفح دون إنترنت' : 'اضغط لعرض خيارات التنزيل'}
                        </p>
                      </div>
                      <ChevronLeft size={20} className="text-gray-300 shrink-0" />
                    </Card>
                  );
                })}
              </section>
            );
          })}
        </div>
      );
    }

    if (browseSection === null) {
      return (
        <div className="space-y-3 pb-4">
          <BackBar onBack={() => setBrowseCollection(null)} />
          <h2 className="text-xl font-bold text-primary-800 dark:text-primary-100">
            {getHadithBook(browseCollection)?.titleAr}
          </h2>

          {loading ? (
            <div className="py-6">
              <Skeleton lines={4} />
            </div>
          ) : browseError ? (
            <Card className="border-error-200 dark:border-error-800">
              <p className="text-sm text-error-700 dark:text-error-300">{browseError}</p>
              <button onClick={() => void openCollection(browseCollection)} className="mt-3 text-sm font-medium text-primary-600 dark:text-gold-400">
                إعادة المحاولة
              </button>
            </Card>
          ) : !browseData ? (
            <EmptyState
              icon={<BookText size={40} />}
              title="تعذّر عرض الكتاب"
              description="قد لا يكون الكتاب محفوظاً على جهازك بعد. اتصل بالإنترنت لفتحه مرة واحدة، ثم سيعمل بدون اتصال."
              action={
                <button
                  onClick={() => void openCollection(browseCollection)}
                  className="min-h-11 rounded-xl border border-[var(--border)] bg-[var(--surface)] px-4 text-[13px] font-semibold text-[var(--primary-dark)] transition-colors hover:bg-[var(--primary-soft)]"
                >
                  إعادة المحاولة
                </button>
              }
            />
          ) : (
            <>
              <p className="text-xs text-gray-500 dark:text-gray-400">
                {toArabicNumber(browseData.count)} حديث في{' '}
                {toArabicNumber(browseData.sections.length)} باباً. تُعرض أسماء الأبواب بالعربية، ويمكن البحث بالاسم العربي أو الإنجليزي.
              </p>
              <div className="app-search-wrap">
                <Search size={17} className="app-search-icon" aria-hidden="true" />
                <input
                  type="search"
                  value={browseSectionQuery}
                  onChange={(event) => setBrowseSectionQuery(event.target.value)}
                  placeholder="ابحث باسم الباب بالعربية أو الإنجليزية"
                  aria-label="البحث في أبواب الكتاب"
                  dir="auto"
                  className="app-search-input outline-none focus-visible:ring-2 focus-visible:ring-[var(--primary)]"
                />
              </div>
              <div className="space-y-2 md:space-y-0 md:grid md:grid-cols-2 md:gap-3 md:items-start">
                {filteredBrowseSections.map((section) => (
                  <Card
                    key={section.number}
                    onClick={() => {
                      setBrowseSection(section.number);
                      setBrowseHadithPage(1);
                    }}
                    className="flex items-center justify-between hover:border-primary-300"
                  >
                    <div className="min-w-0">
                      <p className="text-xs text-gray-400 dark:text-gray-500">
                        الباب {toArabicNumber(section.number)}
                      </p>
                      <p className="font-medium text-primary-800 dark:text-primary-100 text-sm" dir={isArabicSectionTitle(section.title) ? 'rtl' : 'ltr'}>
                        {displaySectionTitle(section.title) || '—'}
                      </p>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <Badge variant="neutral">{toArabicNumber(section.count)}</Badge>
                      <ChevronLeft size={18} className="text-gray-300" />
                    </div>
                  </Card>
                  ))}
                {filteredBrowseSections.length === 0 && (
                  <EmptyState
                    icon={<Search size={36} />}
                    title="لا توجد أبواب مطابقة"
                    description="جرّب جزءاً آخر من اسم الباب بالعربية أو الإنجليزية."
                  />
                )}
              </div>
            </>
          )}
        </div>
      );
    }

    const sectionHadiths =
      browseData?.hadiths.filter((h) => h.section === browseSection) ?? [];
    const visibleSectionHadiths = sectionHadiths.slice(0, browseHadithPage * BROWSE_PAGE_SIZE);
    const sectionTitle = browseData?.sections.find((section) => section.number === browseSection)?.title;
    const hasMoreSectionHadiths = visibleSectionHadiths.length < sectionHadiths.length;
    const sectionHasGrading = sectionHadiths.some((h) => h.graders.length > 0 || h.grades.length > 0);

    return (
      <div className="space-y-3 pb-4">
        <BackBar onBack={() => {
          setBrowseSection(null);
          setBrowseHadithPage(1);
        }} />
        <div className="min-w-0">
          <h2 className="text-lg font-bold text-primary-800 dark:text-primary-100">{browseData?.titleAr}</h2>
          {sectionTitle && (
            <p className="mt-1 text-sm text-gray-500 dark:text-gray-400" dir={isArabicSectionTitle(sectionTitle) ? 'rtl' : 'ltr'}>
              {displaySectionTitle(sectionTitle)}
            </p>
          )}
        </div>
        {/* The count and its "show more" belong to the same sentence: keep them on one
            line beside each other instead of sending the action to the far edge. */}
        <div className="flex flex-wrap items-center gap-2">
          <p className="text-[13px] text-[var(--text-secondary)]">
            عرض {toArabicNumber(visibleSectionHadiths.length)} من {toArabicNumber(sectionHadiths.length)} حديثاً
          </p>
          {hasMoreSectionHadiths && (
            <button
              onClick={() => setBrowseHadithPage((page) => page + 1)}
              className="inline-flex min-h-11 shrink-0 items-center justify-center gap-1.5 rounded-xl border border-[var(--border)] bg-[var(--surface)] px-3 text-[13px] font-semibold text-[var(--primary-dark)] transition-colors hover:bg-[var(--primary-soft)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--primary)]"
            >
              <ChevronLeft size={15} aria-hidden="true" />
              عرض المزيد
            </button>
          )}
        </div>
        <div className="space-y-3">
          {visibleSectionHadiths.map((hadith) => (
            <Card
              key={hadith.id}
              onClick={() => {
                openHadith(hadith, 'browse');
              }}
              className="hover:border-primary-300"
            >
              <div className="flex items-start justify-between gap-2 mb-2">
                <div className="flex items-center gap-2 flex-wrap">
                  {hadith.grades.map((g) => (
                    <span
                      key={g}
                      className={`px-2.5 py-0.5 rounded-full text-xs font-medium ${GRADE_INFO[g].badgeClass}`}
                    >
                      {GRADE_INFO[g].label}
                    </span>
                  ))}
                  {sectionHasGrading && hadith.graders.length === 0 && (
                    <span className={`px-2.5 py-0.5 rounded-full text-xs font-medium ${GRADE_INFO.unknown.badgeClass}`}>
                      غير مذكور بالمصدر
                    </span>
                  )}
                  <Badge variant="neutral">رقم {toArabicNumber(hadith.arabicNumber)}</Badge>
                </div>
                <button
                  onClick={(e) => {
                    e.stopPropagation();
                    void toggleFavorite(hadith.id);
                  }}
                  aria-label={favorites.has(hadith.id) ? 'إزالة من المفضلة' : 'إضافة إلى المفضلة'}
                  className="shrink-0 -m-2.5 p-2.5"
                >
                  <Heart
                    size={18}
                    className={
                      favorites.has(hadith.id)
                        ? 'text-error-500 fill-error-500'
                        : 'text-gray-300 dark:text-gray-600'
                    }
                  />
                </button>
              </div>
              <HadithExcerpt text={hadith.text} stopPropagation />
            </Card>
          ))}
        </div>
      </div>
    );
  }

  // ---- library ----
  if (viewMode === 'manager') {
    return (
      <div className="space-y-4 pb-4">
        <BackBar onBack={() => {
          setViewMode(managerReturnView);
          void refreshInstalled();
        }} />
        <ContentLibrary showTitle={false} initialSection="hadith" />
      </div>
    );
  }

  // ---- search (default) ----
  return (
    <div className="space-y-4 pb-4">
      <PageHeader
        title="مكتبة الأحاديث"
        icon={<SCREEN_METADATA.hadith.icon size={20} />}
        actions={
          <div className="flex items-center gap-2">
          <button
            onClick={() => setViewMode('browse')}
            className="w-10 h-10 rounded-lg bg-primary-100 dark:bg-primary-800 flex items-center justify-center text-primary-600 dark:text-gold-400"
            title="تصفح"
            aria-label="تصفح كتب الحديث"
          >
            <BookText size={20} />
          </button>
          <button
            onClick={openContentManager}
            className="w-10 h-10 rounded-lg bg-primary-100 dark:bg-primary-800 flex items-center justify-center text-primary-600 dark:text-gold-400"
            title="مكتبة المحتوى"
            aria-label="مكتبة المحتوى"
          >
            <Library size={20} />
          </button>
          </div>
        }
      />

      <Card className="card-enter border-[var(--border)] bg-[var(--surface)]">
        <div className="flex items-start gap-3">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[var(--primary-soft)] text-[var(--primary-dark)]">
            <BookText size={21} aria-hidden="true" />
          </div>
          <div className="min-w-0 flex-1">
            <p className="font-semibold text-[var(--text)]">
              {toArabicNumber(installed.length)} من {toArabicNumber(HADITH_BOOKS.length)} مجموعات محفوظة
            </p>
            <p className="mt-1 text-[13px] leading-5 text-[var(--text-secondary)]">
              {toArabicNumber(HADITH_BOOKS.filter((book) => installed.includes(book.id)).reduce((sum, book) => sum + book.count, 0))} حديث متاح على جهازك.
              الفهرس يضم المجموعات التسع المنشورة في المصدر المتصل بالتطبيق، وليس حصرًا لكل كتب وروايات الحديث.
            </p>
            <button
              type="button"
              onClick={() => setViewMode('browse')}
              className="mt-3 inline-flex min-h-11 items-center justify-center gap-2 rounded-xl border border-[var(--border)] bg-[var(--surface)] px-4 text-sm font-semibold text-[var(--primary-dark)] transition-colors hover:bg-[var(--primary-soft)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--primary)]"
            >
              <BookText size={16} aria-hidden="true" />
              استعراض فهرس الكتب
            </button>
          </div>
        </div>
      </Card>

      <div className="app-search-wrap">
        <Search size={18} className="app-search-icon" aria-hidden="true" />
        <input
          type="text"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="ابحث في الكتب المحفوظة على جهازك..."
          aria-label="ابحث في الكتب المحفوظة"
          className="app-search-input app-search-input--clear outline-none focus-visible:ring-2 focus-visible:ring-[var(--primary)]"
        />
        {query && (
          <button
            type="button"
            onClick={() => setQuery('')}
            aria-label="مسح البحث"
            className="app-search-clear focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--primary)]"
          >
            <X size={16} aria-hidden="true" />
          </button>
        )}
      </div>

      {/* One shelf of filters: reset, the two toggles, then the saved book names. */}
      {installed.length > 0 && (
        <div className="flex items-center gap-2 overflow-x-auto pb-1 -mx-4 px-4">
          <FilterChip
            label="الكل"
            active={collectionFilter === 'all'}
            onClick={() => setCollectionFilter('all')}
          />
          <FilterChip
            label="المفضلة"
            icon={<Heart size={14} className={showFavoritesOnly ? 'fill-current' : ''} />}
            active={showFavoritesOnly}
            onClick={() => setShowFavoritesOnly(!showFavoritesOnly)}
          />
          <FilterChip
            label="صحيح"
            icon={<Filter size={14} />}
            active={sahihOnly}
            onClick={() => setSahihOnly(!sahihOnly)}
          />
          {/* The default collection's chip leads; the rest follow catalogue order. */}
          {HADITH_BOOKS.filter((b) => installed.includes(b.id) && b.id === HADITH_OF_DAY_BOOK)
            .concat(HADITH_BOOKS.filter((b) => installed.includes(b.id) && b.id !== HADITH_OF_DAY_BOOK))
            .map((book) => (
              <FilterChip
                key={book.id}
                label={book.titleAr}
                active={collectionFilter === book.id}
                onClick={() => setCollectionFilter(book.id)}
              />
            ))}
        </div>
      )}

      {installed.length === 0 ? (
        <EmptyState
          icon={<Library size={48} />}
          title="لم تحمّل أي كتاب حديث بعد"
          description="اختر كتاباً من الفهرس ثم نزّله. بعد التنزيل يمكنك البحث والتصفح دون اتصال."
          action={
            <button
              onClick={openContentManager}
              className="mt-3 inline-flex items-center gap-1.5 px-4 py-2 bg-primary-600 text-white rounded-xl text-sm font-medium hover:bg-primary-700 transition-smooth"
            >
              <Library size={16} />
              فتح مكتبة المحتوى
            </button>
          }
        />
      ) : (
        <>
          {searchError && (
            <Card className="border-error-200 bg-error-50 dark:border-error-800 dark:bg-error-900/20">
              <div className="flex items-start gap-2 text-sm text-error-700 dark:text-error-300">
                <AlertTriangle size={18} className="mt-0.5 shrink-0" />
                <p className="flex-1">{searchError}</p>
                <button
                  type="button"
                  onClick={() => setSearchRetryKey((key) => key + 1)}
                  className="shrink-0 rounded-lg border border-error-500 px-3 py-1.5 text-xs font-bold transition hover:bg-error-500 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-error-500"
                >
                  إعادة المحاولة
                </button>
              </div>
            </Card>
          )}

          {(installed.length > 0 || searching) && (
            <div className="flex flex-wrap items-center gap-2">
              <p aria-live="polite" className="text-[13px] text-[var(--text-secondary)]">
                {searching ? 'جارٍ البحث…' : `${toArabicNumber(visibleHits.length)} نتيجة معروضة`}
              </p>
              {hasMore && !searching && (
                <button
                  onClick={() => setSearchPage((page) => page + 1)}
                  className="inline-flex min-h-11 items-center justify-center gap-1.5 rounded-xl border border-[var(--border)] bg-[var(--surface)] px-4 text-[13px] font-semibold text-[var(--primary-dark)] transition-colors hover:bg-[var(--primary-soft)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--primary)]"
                >
                  <ChevronLeft size={15} aria-hidden="true" />
                  عرض المزيد
                </button>
              )}
            </div>
          )}

          {visibleHits.length === 0 && (searching || query.trim() || showFavoritesOnly || installed.length > 0) ? (
            <EmptyState
              icon={searching ? <Loader2 size={40} className="animate-spin" /> : <BookText size={48} />}
              title={searching ? 'جارٍ البحث' : 'لا توجد أحاديث مطابقة'}
              description={
                searching
                  ? 'جارٍ تحميل الأحاديث المحفوظة على هذا الجهاز.'
                  : query.trim()
                  ? 'جرّب كلمات أخرى — البحث لا يتأثر لتشكيل الحروف'
                  : showFavoritesOnly
                    ? 'لا توجد مفضلات في الكتب المحفوظة على هذا الجهاز'
                    : sahihOnly
                      ? 'لم تُسجّل بيانات المصدر درجة صحيح لأحاديث هذا الكتاب.'
                      : 'تظهر الأحاديث تلقائياً من الكتب المحفوظة. ابحث بكلمة أو اختر كتاباً لتصفية النتائج؛ البحث يتجاهل التشكيل.'
              }
            />
          ) : visibleHits.length > 0 ? (
            <div className="space-y-3 md:max-w-3xl">
              {visibleHits.map((hadith) => (
                <Card
                  key={hadith.id}
                  className="relative hover:border-primary-300 transition-smooth animate-slide-up"
                >
                  {/*
                   * The open target is a sibling, not the Card itself: making the
                   * wrapper role=button while it held the favourite button nested
                   * focusable controls inside another control. The overlay keeps
                   * the whole tile tappable; only the favourite lifts above it.
                   */}
                  <button
                    type="button"
                    onClick={() => {
                      openHadith(hadith, 'search');
                    }}
                    aria-label={`فتح حديث ${hadith.collectionTitle} رقم ${toArabicNumber(hadith.arabicNumber)}`}
                    className="absolute inset-0 z-0 rounded-2xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--primary)]"
                  />
                  <div className="pointer-events-none relative z-10 flex items-start justify-between gap-2 mb-2">
                    <div className="min-w-0 space-y-1">
                      <div className="flex items-center gap-2 flex-wrap">
                        <Badge variant="primary">{hadith.collectionTitle}</Badge>
                        {hadith.grades.map((g) => (
                          <span key={g} className={`px-2.5 py-0.5 rounded-full text-xs font-medium ${GRADE_INFO[g].badgeClass}`}>
                            {GRADE_INFO[g].label}
                          </span>
                        ))}
                        {gradedCollections.has(hadith.collectionId) && hadith.graders.length === 0 && (
                          <span className={`px-2.5 py-0.5 rounded-full text-xs font-medium ${GRADE_INFO.unknown.badgeClass}`}>
                            غير مذكور بالمصدر
                          </span>
                        )}
                      </div>
                      {hadith.sectionTitle && (
                        <p className="text-xs text-gray-500 dark:text-gray-400" dir={isArabicSectionTitle(hadith.sectionTitle) ? 'rtl' : 'ltr'}>
                          {displaySectionTitle(hadith.sectionTitle)}
                        </p>
                      )}
                    </div>
                    <button
                      onClick={(e) => {
                        e.stopPropagation();
                        void toggleFavorite(hadith.id);
                      }}
                      aria-label={favorites.has(hadith.id) ? 'إزالة من المفضلة' : 'إضافة إلى المفضلة'}
                      className="pointer-events-auto shrink-0 -m-2.5 p-2.5"
                    >
                      <Heart
                        size={18}
                        className={
                          favorites.has(hadith.id)
                            ? 'text-error-500 fill-error-500'
                            : 'text-gray-300 dark:text-gray-600'
                        }
                      />
                    </button>
                  </div>
                  <HadithExcerpt text={hadith.text} />
                  <p className="mt-2 text-xs text-gray-500 dark:text-gray-400">
                    رقم {toArabicNumber(hadith.arabicNumber)} · {hadith.section ? `باب ${toArabicNumber(hadith.section)}` : 'دون تبويب في المصدر'}
                  </p>
                </Card>
              ))}
            </div>
          ) : null}
        </>
      )}
    </div>
  );
}

function BackBar({ onBack }: { onBack: () => void }) {
  return (
    <div className="flex items-center justify-between sticky top-0 z-30 bg-surface-light dark:bg-surface-dark/95 backdrop-blur-lg py-2 -mx-4 px-4 md:-mx-6 md:px-6 border-b border-primary-100 dark:border-primary-800/30">
      <button onClick={onBack} className="-my-2.5 flex items-center gap-1 py-2.5 text-primary-600 dark:text-gold-400">
        <ChevronRight size={20} />
        <span className="text-sm">رجوع</span>
      </button>
    </div>
  );
}

function FilterChip({
  label,
  icon,
  active,
  onClick,
}: {
  label: string;
  icon?: ReactNode;
  active: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      className={`inline-flex min-h-11 items-center gap-1.5 rounded-xl px-3.5 text-sm font-semibold whitespace-nowrap transition-smooth flex-shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--primary)] ${
        active
          ? 'bg-[var(--primary)] text-[var(--text-on-primary)]'
          : 'border border-[var(--border)] bg-[var(--surface)] text-[var(--text-secondary)]'
      }`}
    >
      {icon}
      {label}
    </button>
  );
}