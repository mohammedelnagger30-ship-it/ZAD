import { useEffect, useRef, useState, type RefObject } from 'react';
import {
  BookMarked,
  BookOpen,
  Copy,
  Palette,
  Pause,
  Play,
  Share2,
  StickyNote,
} from 'lucide-react';
import { Sheet } from '@/components/mushaf/Sheet';
import { HighlightLegend } from '@/components/mushaf/HighlightLegend';
import { TafsirContent } from '@/components/TafsirBottomSheet';
import { getSurah, toArabicNumber } from '@/data/surahs';
import {
  HIGHLIGHT_COLORS,
  highlightAriaLabel,
} from '@/utils/quran/ayahHighlights';

type AyahRef = { surahId: number; ayahNumber: number };
type Sublevel = 'share' | 'color' | 'note' | null;

interface AyahVoiceSheetProps {
  /** The ayah menu's own open state. The voice can keep playing when it is false. */
  open: boolean;
  ayahChoice: AyahRef | null;
  /** The tafsir is a step inside this same sheet, never a second dialog. */
  tafsirAyah: AyahRef | null;
  panelRef: RefObject<HTMLDivElement>;
  onClose: () => void;
  onBackFromTafsir: () => void;
  onNavigateTafsir: (delta: number) => void;
  onOpenTafsir: () => void;
  /** Starts the voice when it is idle, pauses it when it is already running. */
  onPlay: () => void;
  voicePlaying: boolean;
  actions?: {
    onCopy: () => void;
    onShare: () => void;
    /** The colour already saved on this ayah, if any. */
    highlightColor: string | null;
    /** Saves the ayah under a colour; `null` clears the colour but keeps the ayah. */
    onSetHighlightColor: (color: string | null) => void;
    bookmarked?: boolean;
    onToggleBookmark?: () => void;
    note?: string;
    onSaveNote?: (note: string) => void;
  };
  actionNotice?: string | null;
}

/**
 * One window for the pressed ayah, used by both the mushaf and the surah reader.
 *
 * The menu is deliberately shallow: six answers on the first level, and only the
 * two-choice answers (share, colour, note) open a small panel underneath. «تفسير»
 * swaps this sheet's body for the commentary behind a back button, so there is
 * never a second `role="dialog"` stacked over this one. The recitation itself is
 * started here but played through `AyahVoiceDock`, which lives outside the sheet.
 */
export function AyahVoiceSheet({
  open,
  ayahChoice,
  tafsirAyah,
  panelRef,
  onClose,
  onBackFromTafsir,
  onNavigateTafsir,
  onOpenTafsir,
  onPlay,
  voicePlaying,
  actions,
  actionNotice,
}: AyahVoiceSheetProps) {
  const [sublevel, setSublevel] = useState<Sublevel>(null);
  const [draftNote, setDraftNote] = useState('');
  const [noteSaved, setNoteSaved] = useState(false);
  const noteDirty = draftNote !== (actions?.note ?? '');
  const tafsirButtonRef = useRef<HTMLButtonElement>(null);
  const wasTafsirRef = useRef(false);

  // A new ayah keeps the window open, so an old share/colour/note panel must not
  // follow it into the next one.
  useEffect(() => {
    setSublevel(null);
  }, [ayahChoice, open]);

  useEffect(() => {
    setDraftNote(actions?.note ?? '');
    setNoteSaved(false);
  }, [actions?.note, ayahChoice]);

  // Back leaves the same dialog showing the action list. Return focus to the
  // button that led into the tafsir rather than letting it fall to the body.
  useEffect(() => {
    const was = wasTafsirRef.current;
    wasTafsirRef.current = !!tafsirAyah;
    if (!open || !was || tafsirAyah) return;
    const frame = window.requestAnimationFrame(() => tafsirButtonRef.current?.focus());
    return () => window.cancelAnimationFrame(frame);
  }, [tafsirAyah, open]);

  if (!open || !ayahChoice) return null;

  const toggle = (next: Exclude<Sublevel, null>) =>
    setSublevel((current) => (current === next ? null : next));

  const titleAyah = tafsirAyah ?? ayahChoice;
  const title = `${tafsirAyah ? 'تفسير الآية' : 'الآية'} ${toArabicNumber(titleAyah.ayahNumber)} · ${getSurah(titleAyah.surahId)?.name ?? ''}`;

  return (
    <Sheet
      open
      title={title}
      onClose={onClose}
      panelRef={panelRef}
      onBack={tafsirAyah ? onBackFromTafsir : undefined}
      backLabel="العودة إلى الآية"
      bareClose={!!tafsirAyah}
    >
      {tafsirAyah ? (
        <TafsirContent
          surahId={tafsirAyah.surahId}
          ayahNumber={tafsirAyah.ayahNumber}
          onNavigateAyah={onNavigateTafsir}
        />
      ) : (
        <>
          <div className="mushaf-ayah-actions">
            <button
              ref={tafsirButtonRef}
              type="button"
              className="mushaf-ayah-actions__button"
              onClick={onOpenTafsir}
              aria-label="تفسير الآية"
            >
              <BookOpen size={18} aria-hidden="true" />
              <span>تفسير</span>
            </button>
            <button
              type="button"
              className="mushaf-ayah-actions__button"
              onClick={onPlay}
              aria-label={voicePlaying ? 'إيقاف التلاوة مؤقتاً' : 'تشغيل التلاوة من هذه الآية'}
            >
              {voicePlaying ? (
                <Pause size={18} aria-hidden="true" />
              ) : (
                <Play size={18} aria-hidden="true" />
              )}
              <span>{voicePlaying ? 'إيقاف مؤقت' : 'تشغيل'}</span>
            </button>
            <button
              type="button"
              className="mushaf-ayah-actions__button"
              onClick={() => toggle('share')}
              aria-expanded={sublevel === 'share'}
              aria-label="خيارات مشاركة الآية"
            >
              <Share2 size={18} aria-hidden="true" />
              <span>مشاركة</span>
            </button>
            {actions && (
              <button
                type="button"
                className="mushaf-ayah-actions__button"
                onClick={() => toggle('color')}
                aria-expanded={sublevel === 'color'}
                aria-label="اختيار لون حفظ الآية"
              >
                <Palette size={18} aria-hidden="true" />
                <span>لون الحفظ</span>
              </button>
            )}
            {actions?.onToggleBookmark && (
              <button
                type="button"
                className={`mushaf-ayah-actions__button${actions.bookmarked ? ' mushaf-ayah-actions__button--saved' : ''}`}
                onClick={actions.onToggleBookmark}
                aria-label={
                  actions.bookmarked ? 'محفوظة — إزالة من المحفوظات' : 'حفظ الآية في المحفوظات'
                }
                title={actions.bookmarked ? 'محفوظة ✓' : 'حفظ الآية'}
              >
                {actions.bookmarked ? (
                  <BookMarked size={18} fill="currentColor" aria-hidden="true" />
                ) : null}
                <span>{actions.bookmarked ? 'محفوظة ✓' : 'حفظ'}</span>
              </button>
            )}
            {actions?.onSaveNote && (
              <button
                type="button"
                className="mushaf-ayah-actions__button"
                onClick={() => toggle('note')}
                aria-expanded={sublevel === 'note'}
                aria-label="ملاحظة على الآية"
              >
                <StickyNote size={18} aria-hidden="true" />
                <span>ملاحظة</span>
              </button>
            )}
          </div>

          {sublevel === 'share' && actions && (
            <div className="mushaf-ayah-share-menu" role="group" aria-label="خيارات مشاركة الآية">
              <button
                type="button"
                className="mushaf-ayah-share-menu__item"
                onClick={() => {
                  setSublevel(null);
                  actions.onShare();
                }}
              >
                <Share2 size={16} aria-hidden="true" />
                <span>مشاركة مع التطبيقات</span>
              </button>
              <button
                type="button"
                className="mushaf-ayah-share-menu__item"
                onClick={() => {
                  setSublevel(null);
                  actions.onCopy();
                }}
              >
                <Copy size={16} aria-hidden="true" />
                <span>نسخ الآية</span>
              </button>
            </div>
          )}

          {sublevel === 'color' && actions && (
            /* A colour is a mark with a neutral name — never «محفوظ» or «صعب».
               The glyph makes the four choices tellable apart without hue. */
            <div className="mushaf-highlight-picker">
              <p className="mushaf-highlight-picker__label">لون حفظ الآية</p>
              <div className="mushaf-highlight-picker__colors" role="group" aria-label="لون حفظ الآية">
                {HIGHLIGHT_COLORS.map((color) => {
                  const active = actions.highlightColor === color.id;
                  return (
                    <button
                      key={color.id}
                      type="button"
                      className="mushaf-highlight-picker__swatch"
                      style={{ background: color.swatch, color: color.glyphColor }}
                      aria-pressed={active}
                      aria-label={highlightAriaLabel(color)}
                      title={color.labelAr}
                      onClick={() => actions.onSetHighlightColor(active ? null : color.id)}
                    >
                      {color.symbol}
                    </button>
                  );
                })}
                <button
                  type="button"
                  className="mushaf-highlight-picker__clear"
                  aria-pressed={!actions.highlightColor}
                  onClick={() => actions.onSetHighlightColor(null)}
                >
                  بلا لون
                </button>
              </div>
              <HighlightLegend />
            </div>
          )}

          {sublevel === 'note' && actions?.onSaveNote && (
            <div className="mushaf-ayah-sublevel">
              <label htmlFor="ayah-note" className="mb-1.5 block text-xs font-semibold text-[var(--fg)]">
                ملاحظة على الآية
              </label>
              <textarea
                id="ayah-note"
                className="app-field"
                value={draftNote}
                onChange={(event) => {
                  setDraftNote(event.target.value);
                  setNoteSaved(false);
                }}
                rows={3}
                placeholder="اكتب تدبرًا أو تذكيرًا لهذه الآية..."
              />
              <button
                type="button"
                disabled={!noteDirty}
                className={`mt-2 inline-flex min-h-11 items-center rounded-lg border px-4 py-1.5 text-xs font-bold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--primary)] ${
                  noteDirty
                    ? 'border-[var(--primary-dark)] bg-[var(--primary-dark)] text-[var(--text-on-primary)] hover:opacity-90'
                    : 'border-[var(--border)] bg-[var(--surface-soft)] text-[var(--text-secondary)]'
                }`}
                onClick={() => {
                  actions.onSaveNote?.(draftNote);
                  setNoteSaved(true);
                }}
              >
                {noteSaved && !noteDirty ? 'تم الحفظ' : 'حفظ الملاحظة'}
              </button>
            </div>
          )}

          {actionNotice && <p className="mushaf-action-notice" role="status">{actionNotice}</p>}
        </>
      )}
    </Sheet>
  );
}
