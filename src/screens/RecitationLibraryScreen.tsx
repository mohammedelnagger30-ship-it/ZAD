import { useMemo, useState } from 'react';
import { ChevronRight, Headphones, Loader2, Pause, Play, Search } from 'lucide-react';
import { AUDIO_RECITERS, loadPreferredReciter, savePreferredReciter } from '@/data/audioReciters';
import { SURAHS, toArabicNumber } from '@/data/surahs';
import { Button, Card, PageHeader } from '@/components/ui';
import { useRecitation } from '@/hooks/useRecitation';
import type { ScreenName } from '@/hooks/useApp';
import { setTrack, toggleSurah } from '@/utils/audio/recitationEngine';

interface RecitationLibraryScreenProps {
  navigate: (screen: ScreenName) => void;
}

function normalizeSearch(value: string): string {
  return value
    .replace(/[\u064B-\u065F\u0670\u0640]/g, '')
    .replace(/[أإآ]/g, 'ا')
    .replace(/ى/g, 'ي')
    .replace(/[٠-٩]/g, (digit) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(digit)))
    .toLowerCase()
    .trim();
}

export function RecitationLibraryScreen({ navigate }: RecitationLibraryScreenProps) {
  const [reciterId, setReciterId] = useState(loadPreferredReciter);
  const [query, setQuery] = useState('');
  const recitation = useRecitation();
  const reciter = AUDIO_RECITERS.find((item) => item.id === reciterId) ?? AUDIO_RECITERS[0];
  const activeReciterName =
    AUDIO_RECITERS.find((item) => item.id === recitation.reciterId)?.name ?? 'قارئ';
  const needle = normalizeSearch(query);
  const filteredSurahs = useMemo(
    () =>
      needle
        ? SURAHS.filter((surah) =>
            normalizeSearch(`${surah.id} ${surah.name} ${surah.nameLatin} ${surah.englishName}`).includes(needle),
          )
        : SURAHS,
    [needle],
  );

  const playSurah = (surahId: number, surahName: string) => {
    const alreadySelected =
      recitation.surahId === surahId && recitation.reciterId === reciter.id;
    if (!alreadySelected) {
      setTrack({ surahId, surahName, reciterId: reciter.id });
    }
    void toggleSurah();
  };

  return (
    <div className="space-y-5">
      <PageHeader
        title="تلاوة السور"
        description={`اختر القارئ والسورة للاستماع إلى التلاوة كاملة. بعد انتهائها يتابع المشغل بالسورة التالية. ${toArabicNumber(SURAHS.length)} سورة متاحة.`}
        icon={<Headphones size={20} />}
        actions={
          <Button variant="ghost" size="sm" onClick={() => navigate('quran')}>
            <span className="inline-flex items-center gap-1">
              <ChevronRight size={16} aria-hidden="true" />
              القرآن
            </span>
          </Button>
        }
      />

      <Card className="space-y-4">
        <label className="block space-y-1.5">
          <span className="text-sm font-bold text-primary-800 dark:text-primary-100">اختر القارئ</span>
          <select
            className="app-field"
            value={reciter.id}
            onChange={(event) => {
              const nextReciterId = event.target.value;
              setReciterId(nextReciterId);
              savePreferredReciter(nextReciterId);
            }}
            aria-label="اختيار قارئ التلاوة"
          >
            {AUDIO_RECITERS.map((item) => (
              <option key={item.id} value={item.id}>{item.name}</option>
            ))}
          </select>
        </label>

        <div className="app-search-wrap">
          <Search size={20} className="app-search-icon" aria-hidden="true" />
          <input
            type="search"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="ابحث باسم السورة أو رقمها"
            aria-label="ابحث عن سورة"
            className="app-search-input app-search-input--clear text-base outline-none focus-visible:ring-2 focus-visible:ring-[var(--primary)]"
          />
        </div>
        <p className="text-xs text-[var(--text-secondary)]" aria-live="polite">
          {needle
            ? `${toArabicNumber(filteredSurahs.length)} سورة`
            : `${toArabicNumber(SURAHS.length)} سورة — ${reciter.name}`}
        </p>
      </Card>

      {recitation.sessionOpen && recitation.surahId !== null && (
        <Card className="space-y-1 border-primary-200 bg-primary-50/70 dark:border-primary-800 dark:bg-primary-950/40">
          <p className="text-sm font-bold text-primary-900 dark:text-primary-100">
            {recitation.isPlaying ? 'يُشغّل الآن' : recitation.sourceLoading ? 'جارٍ تجهيز التلاوة' : 'متوقف مؤقتاً'}
            {' · '}سورة {recitation.surahName}
          </p>
          <p className="text-xs text-primary-700 dark:text-primary-300">{activeReciterName}</p>
        </Card>
      )}

      {recitation.error && (
        <p role="alert" className="rounded-xl border border-red-300 bg-red-50 px-4 py-3 text-sm text-red-800 dark:border-red-800 dark:bg-red-950/40 dark:text-red-200">
          {recitation.error}
        </p>
      )}

      {filteredSurahs.length > 0 ? (
        <ul className="grid gap-2 sm:grid-cols-2">
          {filteredSurahs.map((surah) => {
            const active =
              recitation.surahId === surah.id && recitation.reciterId === reciter.id;
            const loading = active && recitation.sourceLoading;
            const isPlaying = active && recitation.isPlaying;
            return (
              <li key={surah.id}>
                <Card noPadding className="h-full">
                  <div className="flex min-h-[4.5rem] items-center gap-3 p-3">
                    <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[var(--primary-soft)] text-sm font-bold text-[var(--primary-dark)]">
                      {toArabicNumber(surah.id)}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate font-bold text-[var(--text)]">{surah.name}</span>
                      <span className="mt-0.5 block text-xs text-[var(--text-secondary)]">
                        {toArabicNumber(surah.ayahCount)} آية
                      </span>
                    </span>
                    <button
                      type="button"
                      onClick={() => playSurah(surah.id, surah.name)}
                      aria-label={`${isPlaying ? 'إيقاف مؤقت' : 'تشغيل'} سورة ${surah.name} بصوت ${reciter.name}`}
                      aria-pressed={isPlaying}
                      className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-[var(--primary)] text-white transition-colors hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--primary)] focus-visible:ring-offset-2"
                    >
                      {loading ? (
                        <Loader2 size={19} className="animate-spin" aria-hidden="true" />
                      ) : isPlaying ? (
                        <Pause size={19} aria-hidden="true" />
                      ) : (
                        <Play size={19} aria-hidden="true" />
                      )}
                    </button>
                  </div>
                </Card>
              </li>
            );
          })}
        </ul>
      ) : (
        <p className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-6 text-center text-sm text-[var(--text-secondary)]">
          لا توجد سورة بهذا الاسم أو الرقم.
        </p>
      )}
    </div>
  );
}
