import { BookText, ChevronLeft, Copy, LoaderCircle, Share2, Sparkles } from 'lucide-react';
import { Card, SectionHeader } from '@/components/ui';
import { toArabicNumber } from '@/data/surahs';
import type { HadithRecord } from '@/data/hadiths';
import type { NavParams, ScreenName } from '@/hooks/useApp';

interface HomeHadithCardProps {
  hadith: HadithRecord | null;
  seeding: boolean;
  isSharing: boolean;
  shareNotice: string | null;
  navigate: (screen: ScreenName, params?: NavParams) => void;
  onCopy: () => void;
  onShare: () => void;
}

export function HomeHadithCard({
  hadith,
  seeding,
  isSharing,
  shareNotice,
  navigate,
  onCopy,
  onShare,
}: HomeHadithCardProps) {
  return (
    <div>
      <SectionHeader
        title="حديث اليوم"
        icon={<BookText size={20} />}
        action={
          <div className="flex items-center gap-2">
            {hadith && (
              <>
                <button type="button" onClick={onCopy} aria-label="نسخ حديث اليوم" title="نسخ الحديث ومرجعه" className="app-copy-action focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--primary)]">
                  <Copy size={16} aria-hidden="true" />
                </button>
                <button
                  type="button"
                  onClick={onShare}
                  disabled={isSharing}
                  aria-label="مشاركة حديث اليوم كصورة"
                  aria-busy={isSharing}
                  title="مشاركة صورة حديث اليوم"
                  className="app-share-action shadow-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--primary)] focus-visible:ring-offset-2"
                >
                  {isSharing
                    ? <LoaderCircle size={15} className="animate-spin motion-reduce:animate-none" aria-hidden="true" />
                    : <Share2 size={18} aria-hidden="true" />}
                </button>
              </>
            )}
            <button onClick={() => navigate('hadith')} className="text-sm text-[var(--primary)] flex items-center gap-0.5">
              <span>المكتبة</span><ChevronLeft size={16} />
            </button>
          </div>
        }
      />
      {hadith ? (
        <>
          <Card onClick={() => navigate('hadith', { hadithId: hadith.id })} className="card-enter app-featured-card bg-[var(--surface)]">
            <div className="flex items-start gap-3">
              <Sparkles size={20} className="text-[var(--primary)] shrink-0 mt-1" aria-hidden="true" />
              <div className="flex-1">
                <p className="text-lg leading-[2] text-[var(--text)] quran-text whitespace-pre-line">{hadith.text}</p>
                <span className="mt-2 inline-flex text-sm font-bold text-[var(--primary)]">قراءة المزيد ←</span>
                <p className="mt-1 text-[13px] text-[var(--text-secondary)]">
                  {hadith.collectionTitle} — رقم {toArabicNumber(hadith.number)}
                </p>
              </div>
            </div>
          </Card>
          {shareNotice && <p role="status" className="mt-1 text-xs text-success-700 dark:text-success-300">{shareNotice}</p>}
        </>
      ) : (
        <Card onClick={() => navigate('hadith')} className="card-enter app-featured-card bg-[var(--surface)]">
          <div className="flex items-start gap-3">
            <Sparkles size={20} className="text-[var(--primary)] shrink-0 mt-1" aria-hidden="true" />
            <div className="flex-1">
              <p className="text-lg leading-[2] text-[var(--text)]">
                {seeding ? 'جارٍ تحميل صحيح مسلم — قد يطول قليلاً على شبكة بطيئة.' : 'حمّل كتاب حديث لتظهر هنا أحاديث اليوم من فضلك.'}
              </p>
              <p className="mt-2 text-sm text-[var(--text-secondary)]">
                {seeding ? '٧٣٦٠ حديثاً · ٨.٣ ميجابايت · يُحفظ على جهازك مرة واحدة' : 'يبدأ بصحيح مسلم — أساس المكتبة، ٨.٣ ميجابايت مرة واحدة'}
              </p>
            </div>
          </div>
        </Card>
      )}
    </div>
  );
}
