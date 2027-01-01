import { Copy, LoaderCircle, Share2, Sparkles } from 'lucide-react';
import { Card } from '@/components/ui';
import { toArabicNumber } from '@/data/surahs';
import type { DailyQuranMessage } from '@/utils/quran/dailyQuranMessage';

interface HomeDailyAyahCardProps {
  message: DailyQuranMessage | null;
  error: string;
  isSharing: boolean;
  shareNotice: string | null;
  onCopy: () => void;
  onShare: () => void;
}

export function HomeDailyAyahCard({
  message,
  error,
  isSharing,
  shareNotice,
  onCopy,
  onShare,
}: HomeDailyAyahCardProps) {
  return (
    <Card className="card-enter app-featured-card bg-[var(--surface)] shadow-sm">
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[var(--primary)]">
        <Sparkles size={18} className="shrink-0" aria-hidden="true" />
        <h2 className="min-w-0 flex-1 font-bold text-[var(--text)]">رسالة اليوم من القرآن</h2>
        {message && (
          <div className="flex shrink-0 items-center gap-2">
            <button
              type="button"
              onClick={onCopy}
              aria-label="نسخ آية اليوم"
              title="نسخ الآية ومرجعها"
              className="app-copy-action focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--primary)]"
            >
              <Copy size={16} aria-hidden="true" />
            </button>
            <button
              type="button"
              onClick={onShare}
              disabled={isSharing}
              aria-label="مشاركة آية اليوم"
              aria-busy={isSharing}
              title={isSharing ? 'جارٍ تجهيز بطاقة الآية للمشاركة' : 'مشاركة آية اليوم كبطاقة'}
              className="app-share-action shadow-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--primary)] focus-visible:ring-offset-2"
            >
              {isSharing
                ? <LoaderCircle size={15} className="animate-spin motion-reduce:animate-none" aria-hidden="true" />
                : <Share2 size={15} aria-hidden="true" />}
            </button>
          </div>
        )}
      </div>
      {message ? (
        <>
          <p className="mt-3 text-lg leading-[2] text-[var(--text)] quran-text">
            ﴿{message.text}{' '}
            <span className="whitespace-nowrap text-[0.8em] text-[var(--gold-text)]">
              ۝{toArabicNumber(message.ayahNumber)}
            </span>
            ﴾
          </p>
          <p className="mt-2 text-[13px] text-[var(--text-secondary)]">سورة {message.surahName}</p>
          {shareNotice ? (
            <p role="status" className="mt-1 text-sm text-[var(--success)]">{shareNotice}</p>
          ) : (
            <p className="mt-1 text-sm text-[var(--text-secondary)]">
              آية للتدبر من نص المصحف؛ لا تُعرض كتفسير للآية.
            </p>
          )}
        </>
      ) : (
        <p role="status" className="mt-3 text-sm text-error-700 dark:text-error-300">
          {error || 'جارٍ تحميل رسالة اليوم...'}
        </p>
      )}
    </Card>
  );
}
