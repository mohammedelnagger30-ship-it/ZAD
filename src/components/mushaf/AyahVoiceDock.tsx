import type { CSSProperties, RefObject } from 'react';
import { Maximize2, Pause, Play, RotateCcw, SkipForward, X } from 'lucide-react';
import { LtrValue } from '@/components/LtrValue';
import { getSurah, toArabicNumber } from '@/data/surahs';
import { AUDIO_RECITERS } from '@/data/audioReciters';
import { VOICE_RATE_LABELS, VOICE_RATES } from '@/components/mushaf/voiceRateOptions';

interface AyahVoiceDockProps {
  /** The ayah the voice is reading. Kept while the ayah's menu is closed. */
  ayah: { surahId: number; ayahNumber: number } | null;
  engaged: boolean;
  playing: boolean;
  phase: 'idle' | 'loading' | 'ready' | 'error';
  time: { current: number; duration: number };
  rate: number;
  reciterId: string;
  audioRef: RefObject<HTMLAudioElement>;
  setPlaying: (playing: boolean) => void;
  onTime: () => void;
  onEnded: () => void;
  onToggle: () => void;
  onReplay: () => void;
  onNext: () => void;
  nextDisabled?: boolean;
  onStop: () => void;
  onExpand: () => void;
  onRate: (rate: number) => void;
}

/**
 * The one player for both readers: a 56px dock above the tab bar, outside every
 * sheet. The audio element lives here rather than in the ayah menu, so closing
 * that menu — or stepping through its tafsir — cannot take the recitation with it.
 *
 * `onTime` is called with no argument on purpose. React hands an event to every
 * handler it wires, and the hook reads its first argument as «this ayah has run
 * out»; forwarding the event once made every `timeupdate` look like an ending.
 */
export function AyahVoiceDock({
  ayah,
  engaged,
  playing,
  phase,
  time,
  rate,
  reciterId,
  audioRef,
  setPlaying,
  onTime,
  onEnded,
  onToggle,
  onReplay,
  onNext,
  nextDisabled = false,
  onStop,
  onExpand,
  onRate,
}: AyahVoiceDockProps) {
  const rateIndex = Math.max(
    0,
    VOICE_RATES.findIndex((option) => Math.abs(option - rate) < 0.001),
  );
  const rateLabel = VOICE_RATE_LABELS[rateIndex];
  const nextRate = VOICE_RATES[(rateIndex + 1) % VOICE_RATES.length];
  const percent =
    time.duration > 0 ? Math.min(100, Math.max(0, (time.current / time.duration) * 100)) : 0;
  const reciterName = AUDIO_RECITERS.find((reciter) => reciter.id === reciterId)?.name ?? '';

  return (
    <>
      <audio
        ref={audioRef}
        preload="auto"
        onPlay={() => setPlaying(true)}
        onPause={() => setPlaying(false)}
        onLoadedMetadata={() => onTime()}
        onTimeUpdate={() => onTime()}
        onEnded={onEnded}
      />
      {engaged && ayah && (
        <div className="app-voice-dock" dir="rtl" role="region" aria-label="مشغل التلاوة">
          <div
            className="app-voice-dock__progress"
            style={{ '--voice-progress': `${percent}%` } as CSSProperties}
            aria-hidden="true"
          />
          <div className="app-voice-dock__card">
            <div className="app-voice-dock__text">
              <span className="app-voice-dock__title">
                {getSurah(ayah.surahId)?.name ?? ''} · الآية {toArabicNumber(ayah.ayahNumber)}
              </span>
              <span className="app-voice-dock__meta">
                {phase === 'loading'
                  ? 'جارٍ تجهيز التلاوة…'
                  : phase === 'error'
                    ? 'تعذّر التشغيل — اضغط للمحاولة مجددًا'
                    : `${reciterName} · ${rateLabel}`}
              </span>
            </div>
            <button
              type="button"
              className="app-voice-dock__control"
              onClick={() => onRate(nextRate)}
              aria-label={`تغيير سرعة التلاوة، الحالية ${rateLabel}`}
              title="سرعة التلاوة"
            >
              <LtrValue>{rateLabel}</LtrValue>
            </button>
            <button
              type="button"
              className="app-voice-dock__control"
              onClick={onReplay}
              aria-label="إعادة الآية"
              title="إعادة الآية"
            >
              <RotateCcw size={17} aria-hidden="true" />
            </button>
            <button
              type="button"
              className="app-voice-dock__control"
              onClick={onNext}
              disabled={nextDisabled}
              aria-label="الآية التالية"
              title={nextDisabled ? 'لا توجد آية تالية في هذه السورة' : 'الآية التالية'}
            >
              <SkipForward size={17} aria-hidden="true" />
            </button>
            <button
              type="button"
              className="app-voice-dock__control"
              onClick={onExpand}
              aria-label="فتح مشغل التلاوة"
              title="مشغل التلاوة"
            >
              <Maximize2 size={17} aria-hidden="true" />
            </button>
            <button
              type="button"
              className="app-voice-dock__play mushaf-mini-play"
              onClick={onToggle}
              aria-label={playing ? 'إيقاف التلاوة مؤقتاً' : 'متابعة التلاوة'}
              title={playing ? 'إيقاف مؤقت' : 'تشغيل'}
            >
              {playing ? (
                <Pause size={18} aria-hidden="true" />
              ) : (
                <Play size={18} aria-hidden="true" />
              )}
            </button>
            <button
              type="button"
              className="app-voice-dock__control"
              onClick={onStop}
              aria-label="إيقاف التلاوة وإغلاق المشغل"
              title="إيقاف"
            >
              <X size={16} aria-hidden="true" />
            </button>
          </div>
        </div>
      )}
    </>
  );
}
