import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Copy,
  Share2,
  BookOpen,
  Download,
  Loader2,
  HardDriveDownload,
} from 'lucide-react';
import {
  DEFAULT_TAFSIR_ID,
  ensureSurahTafsir,
  formatBytes,
  getAyahTafsir,
  getTafsirEdition,
  TAFSIR_EDITIONS,
  type TafsirEdition,
} from '@/data/tafsir';
import { LtrValue } from '@/components/LtrValue';
import { useInstalledContent } from '@/hooks/useContent';
import { getSurah, toArabicNumber, TOTAL_QURAN_AYAHS } from '@/data/surahs';

interface TafsirContentProps {
  surahId: number;
  ayahNumber: number;
  /** Move to a neighbouring ayah while the sheet stays open (delta = -1 | +1). */
  onNavigateAyah?: (delta: number) => void;
}

type LoadState =
  | { status: 'loading' }
  | { status: 'ready'; text: string | null }
  | { status: 'missing' }
  | { status: 'downloading'; percent: number }
  | { status: 'error'; message: string };

/**
 * The tafsir itself, with no window of its own.
 *
 * It used to be a second `role="dialog"` stacked over the ayah's sheet: two
 * Escape listeners, two focus traps and no inert lower pane. The ayah window now
 * swaps its body for this content behind a back button, so there is only one
 * dialog to close and one place for the reader's focus to return to.
 */
export function TafsirContent({ surahId, ayahNumber, onNavigateAyah }: TafsirContentProps) {
  const surah = getSurah(surahId);
  const [editionId, setEditionId] = useState(DEFAULT_TAFSIR_ID);
  const [state, setState] = useState<LoadState>({ status: 'loading' });
  const [showPicker, setShowPicker] = useState(false);
  const [downloadNotice, setDownloadNotice] = useState('');
  const installed = useInstalledContent();

  // Downloads are keyed by edition+surah; a new request supersedes the previous one so
  // flipping quickly through ayahs cannot leave the wrong text on screen.
  const requestId = useRef(0);

  const edition = getTafsirEdition(editionId);
  const surahInstalled = installed.tafsir[editionId]?.has(surahId) ?? false;

  const load = useCallback(
    async (id: string, surahNum: number, ayah: number) => {
      const ticket = ++requestId.current;
      setState({ status: 'loading' });
      setDownloadNotice('');
      try {
        const text = await getAyahTafsir(id, surahNum, ayah);
        if (requestId.current !== ticket) return;
        setState(text ? { status: 'ready', text } : { status: 'missing' });
      } catch (err) {
        if (requestId.current !== ticket) return;
        setState({
          status: 'error',
          message: `تعذّر فتح التفسير: ${(err as Error).message}`,
        });
      }
    },
    [],
  );

  useEffect(() => {
    void load(editionId, surahId, ayahNumber);
  }, [editionId, surahId, ayahNumber, load]);

  const handleDownload = useCallback(async () => {
    if (!edition) return;
    const ticket = ++requestId.current;
    setState({ status: 'downloading', percent: 0 });

    try {
      await ensureSurahTafsir(editionId, surahId, (progress) => {
        if (requestId.current !== ticket) return;
        const percent =
          progress.total > 0 ? Math.round((progress.received / progress.total) * 100) : 0;
        setState({ status: 'downloading', percent });
      });
      if (requestId.current !== ticket) return;
      const text = await getAyahTafsir(editionId, surahId, ayahNumber);
      setState(text ? { status: 'ready', text } : { status: 'missing' });
      setDownloadNotice(`تم تحميل تفسير سورة ${getSurah(surahId)?.name ?? ''} بنجاح.`);
    } catch (err) {
      if (requestId.current !== ticket) return;
      setState({
        status: 'error',
        message: `تعذّر تحميل التفسير: ${(err as Error).message}`,
      });
    }
  }, [edition, editionId, surahId, ayahNumber]);

  const handleCopy = () => {
    if (state.status !== 'ready' || !state.text || !surah) return;
    const text = `سورة ${surah.name} - آية ${toArabicNumber(ayahNumber)}\n\n${state.text}\n\nالمصدر: ${edition?.titleAr} — ${edition?.authorAr}`;
    void navigator.clipboard?.writeText(text);
  };

  const handleShare = () => {
    if (state.status !== 'ready' || !state.text || !surah) return;
    const text = `سورة ${surah.name} - آية ${toArabicNumber(ayahNumber)}\n\n${state.text}`;
    if (navigator.share) void navigator.share({ text });
    else void navigator.clipboard?.writeText(text);
  };

  const atFirstAyahOfQuran = surahId === 1 && ayahNumber === 1;
  const atLastAyahOfQuran = surahId === 114 && ayahNumber === 6;

  const surahCost = useMemo(
    () => (edition ? edition.surahBytes[surahId] ?? 0 : 0),
    [edition, surahId],
  );

  const switchEdition = (id: string) => {
    setEditionId(id);
    setShowPicker(false);
  };

  return (
    <div className="space-y-3 pb-1">
      <div className="flex items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2">
          <button
            type="button"
            onClick={handleCopy}
            disabled={state.status !== 'ready'}
            title="نسخ"
            aria-label="نسخ التفسير"
            className="app-copy-action disabled:opacity-40 focus-visible:ring-2 focus-visible:ring-[var(--primary)]"
          >
            <Copy size={16} aria-hidden="true" />
          </button>
          <button
            type="button"
            onClick={handleShare}
            disabled={state.status !== 'ready'}
            title="مشاركة"
            aria-label="مشاركة التفسير"
            className="app-share-action disabled:opacity-40 focus-visible:ring-2 focus-visible:ring-[var(--primary)]"
          >
            <Share2 size={16} aria-hidden="true" />
          </button>
        </div>
        <span className="text-xs text-[var(--fg-muted)]">
          سورة {surah?.name} · آية {toArabicNumber(ayahNumber)}
        </span>
      </div>

      <div className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-2">
        {showPicker ? (
          <div className="space-y-2">
            <p className="text-xs text-[var(--fg-muted)]">اختر التفسير</p>
            {TAFSIR_EDITIONS.map((e) => {
              const have = installed.tafsir[e.id]?.size ?? 0;
              return (
                <button
                  type="button"
                  key={e.id}
                  onClick={() => switchEdition(e.id)}
                  className={`w-full rounded-xl p-2.5 text-right transition-smooth ${
                    e.id === editionId
                      ? 'border border-[var(--primary)] bg-[var(--primary-soft)]'
                      : 'border border-[var(--border)]'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-sm font-semibold text-[var(--fg)]">{e.titleAr}</span>
                    {have > 0 && (
                      <span className="shrink-0 text-[0.6875rem] text-[var(--primary-dark)]">
                        {have === e.surahs ? 'كامل' : `${toArabicNumber(have)} من ${toArabicNumber(e.surahs)} سورة`}
                      </span>
                    )}
                  </div>
                  <div className="mt-0.5 flex items-center justify-between gap-2">
                    <span className="text-[0.6875rem] text-[var(--fg-muted)]">{e.authorAr}</span>
                    <span className="shrink-0 text-[0.6875rem] text-[var(--fg-muted)]">
                      <LtrValue>{formatBytes(e.totalBytes)}</LtrValue>
                    </span>
                  </div>
                </button>
              );
            })}
            <button
              type="button"
              onClick={() => setShowPicker(false)}
              className="w-full py-1 text-center text-xs font-bold text-[var(--primary-dark)]"
            >
              إغلاق القائمة
            </button>
          </div>
        ) : (
          <div className="flex w-full items-center gap-1 rounded-xl border border-[var(--border)] bg-[var(--primary-soft)] p-1.5">
            <button
              type="button"
              onClick={() => setShowPicker(true)}
              className="flex min-h-11 min-w-0 flex-1 items-center gap-2 rounded-lg px-1.5 text-right focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--primary)]"
            >
              <BookOpen size={16} className="shrink-0 text-[var(--primary)]" aria-hidden="true" />
              <span className="truncate text-sm font-semibold text-[var(--fg)]">
                {edition?.titleAr ?? 'التفسير'}
              </span>
            </button>
            <button
              type="button"
              onClick={() => setShowPicker(true)}
              aria-label="تغيير التفسير"
              title="تغيير التفسير"
              className="inline-flex min-h-11 min-w-11 shrink-0 items-center justify-center rounded-lg px-3 text-xs font-bold text-[var(--primary-dark)] underline decoration-[var(--primary)] underline-offset-4 transition-colors hover:bg-[var(--accent-soft)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--primary)]"
            >
              تغيير
            </button>
          </div>
        )}
      </div>

      {state.status === 'loading' && (
        <div className="flex items-center justify-center gap-2 py-10 text-[var(--primary)]">
          <Loader2 size={18} className="animate-spin" aria-hidden="true" />
          <span className="text-sm">جارٍ فتح التفسير…</span>
        </div>
      )}

      {state.status === 'downloading' && (
        <div className="space-y-3 py-8 text-center" role="status" aria-live="polite">
          <Download size={26} className="mx-auto text-[var(--primary)]" aria-hidden="true" />
          <p className="text-sm font-bold text-[var(--fg)]">
            جارٍ تحميل تفسير سورة {surah?.name}
          </p>
          <div
            className="mx-auto h-1.5 max-w-[220px] overflow-hidden rounded-full bg-[var(--surface-soft)]"
            role="progressbar"
            aria-label={`تحميل تفسير سورة ${surah?.name ?? ''}`}
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={state.percent}
            aria-valuetext={`${toArabicNumber(state.percent)}٪`}
          >
            <div
              className="h-full bg-[var(--primary)] transition-all duration-200"
              style={{ width: `${state.percent}%` }}
            />
          </div>
          <p className="text-xs text-[var(--fg-muted)]">{toArabicNumber(state.percent)}٪</p>
        </div>
      )}

      {downloadNotice && (
        <p role="status" aria-live="polite" className="rounded-xl bg-[var(--primary-soft)] p-3 text-sm font-bold text-[var(--primary-dark)]">
          {downloadNotice}
        </p>
      )}

      {state.status === 'error' && (
        <div className="space-y-3 rounded-xl border border-[var(--border)] bg-[var(--surface-soft)] p-4">
          <p role="alert" aria-live="assertive" className="text-sm text-[var(--fg)]">
            {state.message}
          </p>
          <button
            type="button"
            onClick={() => void handleDownload()}
            className="inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-[var(--border)] bg-[var(--surface)] px-4 text-sm font-bold text-[var(--primary-dark)] transition-colors hover:bg-[var(--primary-soft)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--primary)]"
          >
            <Download size={16} aria-hidden="true" />
            إعادة المحاولة
          </button>
        </div>
      )}

      {state.status === 'missing' && !surahInstalled && (
        <DownloadPrompt
          edition={edition}
          surahName={surah?.name ?? ''}
          surahCost={surahCost}
          onDownload={handleDownload}
        />
      )}

      {state.status === 'missing' && surahInstalled && (
        <div className="py-10 text-center">
          <BookOpen size={32} className="mx-auto mb-2 text-[var(--fg-muted)]" aria-hidden="true" />
          <p className="text-sm text-[var(--fg)]">هذا التفسير الميسّر لا يشرح هذه الآية.</p>
          <p className="mt-1 text-xs text-[var(--fg-muted)]">جرّب تفسيراً آخر من القائمة بالأعلى.</p>
        </div>
      )}

      {state.status === 'ready' && state.text && (
        <div className="mx-auto max-w-2xl space-y-3">
          <div className="rounded-2xl bg-[var(--primary-soft)] p-4">
            <p className="whitespace-pre-line text-sm leading-loose text-[var(--fg)] md:text-base">
              {state.text}
            </p>
          </div>
          <div className="flex items-center justify-between gap-2 pt-1">
            <p className="text-xs text-[var(--fg-muted)]">
              {edition?.titleAr} — {edition?.authorAr}
            </p>
            {edition && !edition.surahBytes.every((b) => b > 0) && (
              <span className="text-[0.6875rem] text-[var(--fg-muted)]">
                {toArabicNumber(edition.ayahs)} من {toArabicNumber(TOTAL_QURAN_AYAHS)} آية
              </span>
            )}
          </div>
        </div>
      )}

      <div className="flex items-center justify-between border-t border-[var(--border)] pt-3">
        <button
          type="button"
          onClick={() => onNavigateAyah?.(-1)}
          disabled={atFirstAyahOfQuran || !onNavigateAyah}
          aria-label="الآية السابقة"
          title="الآية السابقة"
          className="inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-[var(--border)] bg-[var(--surface)] px-3 text-sm font-bold text-[var(--primary-dark)] transition-colors hover:bg-[var(--primary-soft)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--primary)] disabled:cursor-not-allowed disabled:opacity-45"
        >
          <ChevronRight size={18} aria-hidden="true" />
          <span>الآية السابقة</span>
        </button>
        <button
          type="button"
          onClick={() => onNavigateAyah?.(1)}
          disabled={atLastAyahOfQuran || !onNavigateAyah}
          aria-label="الآية التالية"
          title="الآية التالية"
          className="inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-[var(--border)] bg-[var(--surface)] px-3 text-sm font-bold text-[var(--primary-dark)] transition-colors hover:bg-[var(--primary-soft)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--primary)] disabled:cursor-not-allowed disabled:opacity-45"
        >
          <span>الآية التالية</span>
          <ChevronLeft size={18} aria-hidden="true" />
        </button>
      </div>
    </div>
  );
}

/**
 * Shown when the chosen tafsir has nothing for this surah yet. It offers the one surah
 * rather than the whole edition, because a single surah is what the reader just opened —
 * 12 KB for the concise tafsirs, a few MB for Ibn Kathir on Al-Baqarah.
 */
function DownloadPrompt({
  edition,
  surahName,
  surahCost,
  onDownload,
}: {
  edition: TafsirEdition | undefined;
  surahName: string;
  surahCost: number;
  onDownload: () => void;
}) {
  const unavailable = !edition || surahCost === 0;
  return (
    <div className="space-y-4 py-6 text-center">
      <HardDriveDownload size={34} className="mx-auto text-[var(--primary)]" aria-hidden="true" />
      <div>
        <p className="text-sm font-semibold text-[var(--fg)]">
          {unavailable
            ? `تفسير سورة ${surahName} غير متوفر في هذا المصدر`
            : `تفسير سورة ${surahName} غير محمّل بعد`}
        </p>
        {!unavailable && (
          <p className="mt-1 text-xs text-[var(--fg-muted)]">
            حجم السورة <LtrValue>{formatBytes(surahCost)}</LtrValue> فقط — يُحمَّل مرة واحدة ويبقى داخل التطبيق
            بدون إنترنت.
          </p>
        )}
      </div>
      {!unavailable && (
        <button
          type="button"
          onClick={onDownload}
          className="inline-flex items-center gap-1.5 rounded-xl bg-[var(--primary)] px-4 py-2 text-sm font-bold text-[var(--text-on-primary)]"
        >
          <Download size={16} aria-hidden="true" />
          تحميل تفسير هذه السورة
        </button>
      )}
      {unavailable && (
        <p className="text-xs text-[var(--fg-muted)]">جرّب تفسيراً آخر من القائمة بالأعلى.</p>
      )}
    </div>
  );
}
