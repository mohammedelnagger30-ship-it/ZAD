import { useEffect, useState, type ReactNode, type RefObject } from 'react';
import { BookOpen, Copy, Play, Share2 } from 'lucide-react';
import { Sheet } from '@/components/mushaf/Sheet';
import { getSurah, toArabicNumber } from '@/data/surahs';
import { type VoiceScope } from '@/components/mushaf/readerConfig';
import { AyahVoicePanel } from '@/components/mushaf/AyahVoicePanel';
import { HIGHLIGHT_COLORS } from '@/utils/quran/ayahHighlights';

interface AyahVoiceSheetProps {
  ayahChoice: { surahId: number; ayahNumber: number } | null;
  closeAyahChoice: () => void;
  ayahPanelRef: RefObject<HTMLDivElement>;
  setTafsirAyah: (ayah: { surahId: number; ayahNumber: number } | null) => void;
  openVoice: () => void;
  voiceEngaged: boolean;
  voiceWholeFile: boolean;
  voiceHint: string;
  voiceScope: VoiceScope;
  handleVoiceScope: (scope: VoiceScope) => void;
  reciterId: string;
  handleVoiceReciter: (reciterId: string) => void;
  replayVoice: () => void;
  voicePhase: 'idle' | 'loading' | 'ready' | 'error';
  voiceTime: { current: number; duration: number };
  playbackRate: number;
  repeatCount: number;
  handleVoiceRate: (rate: number) => void;
  handleRepeatCount: (count: number) => void;
  seekVoice: (current: number) => void;
  voicePrimaryDisabled: boolean;
  voicePrimaryLabel: string;
  voiceError: string | null;
  voiceAudioRef: RefObject<HTMLAudioElement>;
  setVoicePlaying: (playing: boolean) => void;
  handleVoiceTime: () => void;
  handleVoiceEnded: () => void;
  /** Currently followed ayah (null when not following). */
  followedAyah: { surahId: number; ayahNumber: number } | null;
  /** The full long-press menu; the two-button sheet is kept for the surah reader. */
  actions?: {
    onCopy: () => void;
    onShare: () => void;
    /** The colour already saved on this ayah, if any. */
    highlightColor: string | null;
    /** Saves the ayah under a colour; `null` clears the colour but keeps the ayah. */
    onSetHighlightColor: (color: string | null) => void;
    onPlayFromHere: () => void;
  };
  actionNotice?: string | null;
  /**
   * Anything else this screen keeps with an ayah, drawn under the recitation.
   *
   * The reader holds marks — a bookmark, a colour, a note — and used to keep them in
   * a sheet of its own, which meant the reader needed a second window with its own
   * copy of «التفسير / التلاوة» at the top of it. One window with a place for the
   * extras is the same screen everywhere: the mushaf passes nothing, the reader passes
   * its marks, and a reader who moves between the two meets the same ayah every time.
   */
  extra?: ReactNode;
}

export function AyahVoiceSheet({
  ayahChoice,
  closeAyahChoice,
  ayahPanelRef,
  setTafsirAyah,
  openVoice,
  voiceEngaged,
  voiceWholeFile,
  voiceHint,
  voiceScope,
  handleVoiceScope,
  reciterId,
  handleVoiceReciter,
  replayVoice,
  voicePhase,
  voiceTime,
  playbackRate,
  repeatCount,
  handleVoiceRate,
  handleRepeatCount,
  seekVoice,
  voicePrimaryDisabled,
  voicePrimaryLabel,
  voiceError,
  voiceAudioRef,
  setVoicePlaying,
  handleVoiceTime,
  handleVoiceEnded,
  followedAyah,
  actions,
  actionNotice,
  extra,
}: AyahVoiceSheetProps) {
  const [shareMenuOpen, setShareMenuOpen] = useState(false);

  // The menu belongs to the ayah in the sheet. A new ayah keeps the window open,
  // so the old choice's menu must not follow it into the next one.
  useEffect(() => {
    setShareMenuOpen(false);
  }, [ayahChoice]);

  return (
    <>
      {/* ── The pressed ayah: what it is needed for ───────────────────────── */}
      {ayahChoice && (
        <Sheet
          open
          title={`الآية ${toArabicNumber(ayahChoice.ayahNumber)} · ${getSurah(ayahChoice.surahId)?.name ?? ''}`}
          onClose={closeAyahChoice}
          panelRef={ayahPanelRef}
        >
          {actions ? (
            <>
              <div className="mushaf-ayah-actions">
                <button
                  className="mushaf-ayah-actions__button"
                  onClick={() => setShareMenuOpen((open) => !open)}
                  aria-expanded={shareMenuOpen}
                  aria-label="خيارات مشاركة الآية"
                >
                  <Share2 size={18} aria-hidden="true" />
                  <span>مشاركة</span>
                </button>
                <button className="mushaf-ayah-actions__button" onClick={() => setTafsirAyah(ayahChoice)} aria-label="تفسير الآية">
                  <BookOpen size={18} aria-hidden="true" />
                  <span>تفسير</span>
                </button>
                <button className="mushaf-ayah-actions__button" onClick={actions.onPlayFromHere} aria-label="تشغيل التلاوة من هذه الآية">
                  <Play size={18} aria-hidden="true" />
                  <span>تشغيل من هنا</span>
                </button>
              </div>

              {shareMenuOpen && (
                <div className="mushaf-ayah-share-menu" role="group" aria-label="خيارات مشاركة الآية">
                  <button
                    type="button"
                    className="mushaf-ayah-share-menu__item"
                    onClick={() => {
                      setShareMenuOpen(false);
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
                      setShareMenuOpen(false);
                      actions.onCopy();
                    }}
                  >
                    <Copy size={16} aria-hidden="true" />
                    <span>نسخ الآية</span>
                  </button>
                </div>
              )}

              {/* The mark used to be a plain bookmark toggle. A colour is the mark now:
                  pressing a swatch saves the ayah under that wash, and pressing the
                  same swatch again — or «بلا لون» — clears only the wash. */}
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
                        style={{ background: color.swatch }}
                        aria-pressed={active}
                        aria-label={`حفظ الآية بلون ${color.labelAr}`}
                        title={color.labelAr}
                        onClick={() => actions.onSetHighlightColor(active ? null : color.id)}
                      />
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
              </div>
            </>
          ) : (
            <div className="mushaf-seg">
              <button className="mushaf-seg__item" onClick={() => setTafsirAyah(ayahChoice)}>
                <BookOpen size={18} aria-hidden="true" />
                <span>التفسير</span>
              </button>
              <button className="mushaf-seg__item" aria-pressed={voiceEngaged} onClick={openVoice}>
                <Play size={18} aria-hidden="true" />
                <span>التلاوة</span>
              </button>
            </div>
          )}
          {actionNotice && <p className="mushaf-action-notice" role="status">{actionNotice}</p>}
          {!voiceEngaged && <p className="mushaf-hint">{voiceHint}</p>}

          {voiceEngaged && (
            <AyahVoicePanel
              ayahChoice={ayahChoice}
              voiceWholeFile={voiceWholeFile}
              voiceScope={voiceScope}
              handleVoiceScope={handleVoiceScope}
              reciterId={reciterId}
              handleVoiceReciter={handleVoiceReciter}
              replayVoice={replayVoice}
              openVoice={openVoice}
              voicePhase={voicePhase}
              voiceTime={voiceTime}
              playbackRate={playbackRate}
              repeatCount={repeatCount}
              handleVoiceRate={handleVoiceRate}
              handleRepeatCount={handleRepeatCount}
              seekVoice={seekVoice}
              voicePrimaryDisabled={voicePrimaryDisabled}
              voicePrimaryLabel={voicePrimaryLabel}
              voiceError={voiceError}
              followedAyah={followedAyah}
            />
          )}

          {extra}

          {/* Outside the choice on purpose: whichever button is taken, the element
              the recitation plays through already exists to be aimed at. Playing is
              the element's own word, not the click's: a seek, a stall or a system
              pause all move the transport without the code asking for it. The end
              event is the cut's backstop — the last ayah of a file reaches it
              before a final timeupdate can report that it stopped.

              `handleVoiceTime` is wrapped rather than passed for a reason of its
              own: React hands every handler its event as the first argument, and
              that handler reads its first argument as «the ayah has run out».
              Passed bare, every tick of playback looked like an ending — a
              one-ayah listen stopped on its first timeupdate, and a whole-surah
              one leapt an ayah per tick. The event is of no interest here; the
              element's own currentTime is. */}
          <audio
            ref={voiceAudioRef}
            preload="auto"
            onPlay={() => setVoicePlaying(true)}
            onPause={() => setVoicePlaying(false)}
            onLoadedMetadata={() => handleVoiceTime()}
            onTimeUpdate={() => handleVoiceTime()}
            onEnded={handleVoiceEnded}
          />
        </Sheet>
      )}
    </>
  );
}
