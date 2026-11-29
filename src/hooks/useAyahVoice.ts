import { useCallback, useLayoutEffect, useRef, useState } from 'react';
import { loadPreferredReciter, savePreferredReciter } from '@/data/audioReciters';
import { getSurah } from '@/data/surahs';
import { loadSurahAudio, type SurahAudioSource, type VerseTiming } from '@/utils/audio/quranAudio';
import { isSurahEnd, type MushafPrefs, type VoiceScope } from '@/components/mushaf/readerConfig';
import {
  registerAudioSource,
  releaseAudioFocus,
  takeAudioFocus,
  unregisterAudioSource,
} from '@/utils/audio/audioFocus';

interface UseAyahVoiceOptions {
  /** The ayah the reader last pressed. Its window can close while the voice goes on. */
  ayahChoice: { surahId: number; ayahNumber: number } | null;
  showAyah: (surahId: number, ayahNumber: number) => void;
  updatePrefs: (patch: Partial<MushafPrefs>) => void;
  voiceScope: VoiceScope;
  /** Called when the followed ayah changes (e.g. sheikh advances to next ayah). */
  onAyahChange?: (surahId: number, ayahNumber: number) => void;
}

export function useAyahVoice({
  ayahChoice,
  showAyah,
  updatePrefs,
  voiceScope,
  onAyahChange,
}: UseAyahVoiceOptions) {
  const [reciterId, setReciterId] = useState(loadPreferredReciter);
  /** The voice has been started and owns the dock, whether or not its menu is up. */
  const [voiceEngaged, setVoiceEngaged] = useState(false);
  /** The ayah the recitation is actually reading — independent of the pressed menu. */
  const [voiceChoice, setVoiceChoice] = useState<{ surahId: number; ayahNumber: number } | null>(null);
  /** True when the loaded source holds no verse timings: the whole file plays. */
  const [voiceWholeFile, setVoiceWholeFile] = useState(false);
  const [voicePhase, setVoicePhase] = useState<'idle' | 'loading' | 'ready' | 'error'>('idle');
  const [voicePlaying, setVoicePlaying] = useState(false);
  const [voiceTime, setVoiceTime] = useState({ current: 0, duration: 0 });
  /** The ayah currently being read (followed), derived from audio position. */
  const [currentFollowedAyah, setCurrentFollowedAyah] = useState<{ surahId: number; ayahNumber: number } | null>(null);
  const [playbackRate, setPlaybackRate] = useState(1);
  /** Total plays per ayah, including the first play. */
  const [repeatCount, setRepeatCount] = useState(1);
  /** Read by the stable transport callbacks, so changing the count cannot re-run
   *  the screen-level effect that closes a sheet on a surah change. */
  const repeatCountRef = useRef(repeatCount);
  repeatCountRef.current = repeatCount;
  const repeatRemainingRef = useRef(0);
  /** Set when this ayah has run to its end: «متابعة» then means the one after it. */
  const [voiceDone, setVoiceDone] = useState(false);
  const [voiceError, setVoiceError] = useState<string | null>(null);
  const voiceAudioRef = useRef<HTMLAudioElement>(null);
  /** The surah's file, held once per reciter and read for every ayah in it.
   *  Per-ayah streams hold only the ayah named here. */
  const voiceSourceRef = useRef<{ surahId: number; ayah: number; source: SurahAudioSource } | null>(null);
  const voiceTimingRef = useRef<VerseTiming | null>(null);
  /** The blob URL's only handle — nothing else can release the file it maps to. */
  const voiceUrlRef = useRef<string | null>(null);
  /** Last ayah reported via onAyahChange, to avoid duplicate callbacks. */
  const lastReportedFollowedAyahRef = useRef<{ surahId: number; ayahNumber: number } | null>(null);
  const pauseVoice = useCallback(() => {
    voiceAudioRef.current?.pause();
    setVoicePlaying(false);
  }, []);

  /** A load still in flight, cancelled when the sheet closes or the voice changes. */
  const loadControllerRef = useRef<AbortController | null>(null);
  const loadTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const cancelLoad = useCallback(() => {
    if (loadTimeoutRef.current) clearTimeout(loadTimeoutRef.current);
    loadTimeoutRef.current = null;
    loadControllerRef.current?.abort();
    loadControllerRef.current = null;
  }, []);

  /** The file is held only for as long as the ayah is being asked about. */
  const releaseVoice = useCallback(() => {
    if (voiceUrlRef.current) URL.revokeObjectURL(voiceUrlRef.current);
    voiceUrlRef.current = null;
    voiceSourceRef.current = null;
    voiceTimingRef.current = null;
  }, []);

  /**
   * Stop the recitation and take the dock down. This is deliberately separate
   * from closing the ayah's window: a reader who closes the menu to carry on
   * reading must not lose the voice they started.
   */
  const stopVoice = useCallback(() => {
    pauseVoice();
    const audio = voiceAudioRef.current;
    if (audio) {
      audio.removeAttribute('src');
      audio.load();
    }
    releaseVoice();
    cancelLoad();
    setVoiceChoice(null);
    setVoiceEngaged(false);
    setVoiceWholeFile(false);
    setVoicePhase('idle');
    setVoicePlaying(false);
    setVoiceDone(false);
    setVoiceError(null);
    setVoiceTime({ current: 0, duration: 0 });
    setCurrentFollowedAyah(null);
    lastReportedFollowedAyahRef.current = null;
    repeatRemainingRef.current = repeatCountRef.current - 1;
  }, [pauseVoice, releaseVoice, cancelLoad]);

  /**
   * One ayah at a time, out of the surah's own file: playback opens at the
   * millisecond this ayah opens and is cut at the millisecond the next one does.
   * A pause inside the ayah resumes where it stopped; a finished ayah, or a
   * deliberate replay, starts from the top of it.
   */
  const playAyahFrom = useCallback((source: SurahAudioSource, ayah: number, restart = false) => {
    const audio = voiceAudioRef.current;
    if (!audio) {
      setVoicePhase('error');
      setVoiceError('تعذّر تشغيل التلاوة — أعد المحاولة.');
      return;
    }
    // Per-ayah reciters stream one small MP3 at a time: no surah-wide stitching,
    // no 300-request wait before the first sound. The element's own `ended`
    // event is the ayah boundary, so there are no verse timings to consult.
    if (source.singleAyah && source.ayahUrl) {
      voiceTimingRef.current = null;
      const url = source.ayahUrl(ayah);
      const changed = audio.src !== url;
      if (changed) audio.src = url;
      audio.playbackRate = playbackRate;
      if (restart || audio.ended || changed) audio.currentTime = 0;
      setVoiceTime({ current: 0, duration: Number.isFinite(audio.duration) ? audio.duration : 0 });
      const play = () => {
        // The reader's voice is a sound of its own: the recitation, a lecture or a
        // preview must stand down before this one reaches the speaker.
        takeAudioFocus('ayahVoice');
        audio.play().catch(() => {
          setVoicePhase('error');
          setVoiceError('تعذّر تشغيل التلاوة — أعد المحاولة.');
        });
      };
      if (audio.readyState >= 2) {
        play();
      } else {
        const onCanPlay = () => {
          audio.removeEventListener('canplay', onCanPlay);
          play();
        };
        audio.addEventListener('canplay', onCanPlay, { once: true });
        setTimeout(() => {
          audio.removeEventListener('canplay', onCanPlay);
          play();
        }, 1_000);
      }
      setVoiceDone(false);
      return;
    }
    // A recording with no verse timings (the children-repetition muallim)
    // plays as one whole surah file: any ayah press starts it.
    if (source.verseTimings.length === 0) {
      voiceTimingRef.current = null;
      if (audio.src !== source.url) audio.src = source.url;
      audio.playbackRate = playbackRate;
      if (restart || audio.ended) {
        audio.currentTime = 0;
      }
      setVoiceTime({ current: audio.currentTime, duration: Number.isFinite(audio.duration) ? audio.duration : 0 });
      takeAudioFocus('ayahVoice');
      audio.play().catch(() => {
        setVoicePhase('error');
        setVoiceError('تعذّر تشغيل التلاوة — أعد المحاولة.');
      });
      setVoiceDone(false);
      return;
    }
    const timing = source.verseTimings.find((entry) => entry.ayah === ayah);
    if (!timing) {
      setVoicePhase('error');
      setVoiceError('لم يُعثر على تلاوة لهذه الآية داخل ملف السورة.');
      return;
    }
    voiceTimingRef.current = timing;
    if (audio.src !== source.url) audio.src = source.url;
    audio.playbackRate = playbackRate;
    const start = timing.startMs / 1000;
    const end = timing.endMs / 1000;
    // A file that already ran out plays its last ayah again from that ayah, not
    // from the surah's beginning — `ended` outranks a stale position inside it.
    if (restart || audio.ended || audio.currentTime < start || audio.currentTime >= end) {
      audio.currentTime = start;
    }
    setVoiceTime({ current: Math.max(0, audio.currentTime - start), duration: end - start });
    // Wait for the audio to be ready before playing, so we don't hit a silent
    // failure when the source URL changed but the decoder hasn't caught up.
    const play = () => {
      takeAudioFocus('ayahVoice');
      audio.play().catch(() => {
        setVoicePhase('error');
        setVoiceError('تعذّر تشغيل التلاوة — أعد المحاولة.');
      });
    };
    if (audio.readyState >= 2) {
      play();
    } else {
      const onCanPlay = () => {
        audio.removeEventListener('canplay', onCanPlay);
        play();
      };
      audio.addEventListener('canplay', onCanPlay, { once: true });
      // Fallback: if canplay never fires, try playing anyway after a short delay.
      setTimeout(() => {
        audio.removeEventListener('canplay', onCanPlay);
        play();
      }, 1_000);
    }
    setVoiceDone(false);
  }, [playbackRate]);

  /**
   * Get the surah's file, then play this ayah out of it. The reader's own reciter
   * starts from the first tap; one never heard before needs the network first, so
   * the transport says so instead of looking broken.
   */
  const startVoice = useCallback(
    (
      reciter = reciterId,
      ayahNumber?: number,
      choice: { surahId: number; ayahNumber: number } | null = voiceChoice ?? ayahChoice,
    ) => {
      if (!choice) return;
      // The recitation opens at the ayah being asked about — where the reader is
      // now, not back at the top — and the scope only says where it is to stop:
      // at this ayah's end, or at the surah's.
      const ayah = ayahNumber ?? choice.ayahNumber;
      const surahId = choice.surahId;
      setVoiceChoice({ surahId, ayahNumber: ayah });
      const cached = voiceSourceRef.current;
      if (
        cached &&
        cached.surahId === surahId &&
        (!cached.source.singleAyah || cached.source.singleAyah === ayah)
      ) {
        setVoicePhase('ready');
        playAyahFrom(cached.source, ayah);
        return;
      }
      cancelLoad();
      const controller = new AbortController();
      loadControllerRef.current = controller;
      loadTimeoutRef.current = setTimeout(() => controller.abort(), 45_000);
      setVoicePhase('loading');
      setVoiceError(null);
      repeatRemainingRef.current = repeatCountRef.current - 1;

      void loadSurahAudio(reciter, surahId, controller.signal, ayah)
        .then((source) => {
          if (controller.signal.aborted || loadControllerRef.current !== controller) {
            if (source.blob) URL.revokeObjectURL(source.url);
            return;
          }
          if (!voiceAudioRef.current) {
            if (source.blob) URL.revokeObjectURL(source.url);
            return;
          }
          releaseVoice();
          if (source.blob) voiceUrlRef.current = source.url;
          voiceSourceRef.current = { surahId, ayah, source };
          setVoiceWholeFile(source.verseTimings.length === 0 && !source.singleAyah);
          setVoicePhase('ready');
          playAyahFrom(source, ayah);
        })
        .catch((cause: unknown) => {
          if (controller.signal.aborted || loadControllerRef.current !== controller) return;
          setVoicePhase('error');
          setVoiceError(
            (cause as Error).name === 'AbortError'
              ? 'توقّف تجهيز التلاوة — تحقّق من الإنترنت وحاول مجددًا.'
              : cause instanceof Error
                ? cause.message
                : 'تعذّر تجهيز التلاوة.',
          );
          releaseVoice();
        })
        .finally(() => {
          if (loadControllerRef.current === controller) cancelLoad();
        });
    },
    [ayahChoice, voiceChoice, reciterId, playAyahFrom, releaseVoice, cancelLoad],
  );

  /**
   * This ayah has had its full stretch: stop here, and offer what follows rather
   * than the same ayah a second time.
   */
  const finishVoice = useCallback(() => {
    voiceAudioRef.current?.pause();
    setVoicePlaying(false);
    setVoiceDone(true);
  }, []);

  /**
   * The recitation moves down one ayah without being asked. The boundary this ayah
   * ended on is the next one's, so the timing is replaced before React has committed
   * anything — the transport asks on the very next tick — and the sheet, the
   * highlight and the page follow the voice down the surah.
   */
  const advanceAyah = useCallback(
    (surahId: number, ayahNumber: number) => {
      const timing = voiceSourceRef.current?.source.verseTimings.find((entry) => entry.ayah === ayahNumber);
      if (timing) {
        voiceTimingRef.current = timing;
        repeatRemainingRef.current = repeatCountRef.current - 1;
      }
      setVoiceChoice({ surahId, ayahNumber });
      showAyah(surahId, ayahNumber);
    },
    [showAyah],
  );

  /**
   * The cut at the millisecond an ayah ends is where a one-ayah listen stops — and
   * where a whole-surah listen simply turns over: the next ayah of the file already
   * in hand takes over with nothing to fetch and nothing to press.
   */
  const handleVoiceTime = useCallback((atEnd = false) => {
    const audio = voiceAudioRef.current;
    const timing = voiceTimingRef.current;
    if (!audio) return;
    if (!timing) {
      const source = voiceSourceRef.current?.source;
      setVoiceTime({
        current: audio.currentTime,
        duration: Number.isFinite(audio.duration) ? audio.duration : 0,
      });
      // A streamed single ayah has no surah-wide timings: its own `ended` event
      // is the boundary, where the same repeat / next-ayah rules apply.
      if (source?.singleAyah) {
        if (!atEnd) return;
        const ayah = source.singleAyah;
        if (repeatRemainingRef.current > 0) {
          repeatRemainingRef.current -= 1;
          playAyahFrom(source, ayah, true);
          return;
        }
        const choice = voiceChoice ?? ayahChoice;
        const surah = choice ? getSurah(choice.surahId) : undefined;
        if (voiceScope === 'surah' && choice && surah && ayah < surah.ayahCount) {
          advanceAyah(choice.surahId, ayah + 1);
          startVoice(reciterId, ayah + 1, { surahId: choice.surahId, ayahNumber: ayah + 1 });
          return;
        }
        finishVoice();
        return;
      }
      // Whole-surah file with no per-ayah timings: estimate current ayah proportionally.
      const surahId = (voiceChoice ?? ayahChoice)?.surahId;
      if (surahId && voiceWholeFile && audio.duration > 0) {
        const proportion = Math.min(1, audio.currentTime / audio.duration);
        const surah = getSurah(surahId);
        if (surah) {
          const estimatedAyah = Math.max(1, Math.ceil(proportion * surah.ayahCount));
          const last = lastReportedFollowedAyahRef.current;
          if (!last || last.surahId !== surahId || last.ayahNumber !== estimatedAyah) {
            lastReportedFollowedAyahRef.current = { surahId, ayahNumber: estimatedAyah };
            setCurrentFollowedAyah({ surahId, ayahNumber: estimatedAyah });
            onAyahChange?.(surahId, estimatedAyah);
          }
        }
      }
      return;
    }
    const start = timing.startMs / 1000;
    const end = timing.endMs / 1000;
    setVoiceTime({
      current: Math.min(end - start, Math.max(0, audio.currentTime - start)),
      duration: end - start,
    });

    // Report which ayah is currently being read so the page can follow along.
    const source = voiceSourceRef.current?.source;
    const timings = source?.verseTimings;
    const surahId = (voiceChoice ?? ayahChoice)?.surahId;
    if (surahId && timings && timings.length > 0 && audio.duration > 0) {
      const currentMs = audio.currentTime * 1000;
      let estimatedAyah: number | null = null;
      for (const t of timings) {
        if (currentMs >= t.startMs && currentMs < t.endMs) {
          estimatedAyah = t.ayah;
          break;
        }
      }
      if (estimatedAyah === null && currentMs >= timings[timings.length - 1].endMs) {
        estimatedAyah = timings[timings.length - 1].ayah;
      }
      if (estimatedAyah !== null) {
        const last = lastReportedFollowedAyahRef.current;
        if (!last || last.surahId !== surahId || last.ayahNumber !== estimatedAyah) {
          lastReportedFollowedAyahRef.current = { surahId, ayahNumber: estimatedAyah };
          setCurrentFollowedAyah({ surahId, ayahNumber: estimatedAyah });
          onAyahChange?.(surahId, estimatedAyah);
        }
      }
    } else if (surahId && voiceWholeFile && audio.duration > 0) {
      const proportion = Math.min(1, audio.currentTime / audio.duration);
      const surah = getSurah(surahId);
      if (surah) {
        const estimatedAyah = Math.max(1, Math.ceil(proportion * surah.ayahCount));
        const last = lastReportedFollowedAyahRef.current;
        if (!last || last.surahId !== surahId || last.ayahNumber !== estimatedAyah) {
          lastReportedFollowedAyahRef.current = { surahId, ayahNumber: estimatedAyah };
          setCurrentFollowedAyah({ surahId, ayahNumber: estimatedAyah });
          onAyahChange?.(surahId, estimatedAyah);
        }
      }
    }

    if (!atEnd && audio.currentTime < end) return;
    if (repeatRemainingRef.current > 0) {
      const source = voiceSourceRef.current?.source;
      if (!source) {
        finishVoice();
        return;
      }
      repeatRemainingRef.current -= 1;
      playAyahFrom(source, (voiceChoice ?? ayahChoice)?.ayahNumber ?? timing.ayah, true);
      return;
    }
    const choice = voiceChoice ?? ayahChoice;
    const surah = choice ? getSurah(choice.surahId) : undefined;
    if (voiceScope === 'surah' && choice && surah && choice.ayahNumber < surah.ayahCount) {
      advanceAyah(choice.surahId, choice.ayahNumber + 1);
      return;
    }
    finishVoice();
  }, [finishVoice, advanceAyah, ayahChoice, voiceChoice, voiceScope, playAyahFrom, startVoice, reciterId, onAyahChange, voiceWholeFile]);

  const handleVoiceEnded = useCallback(() => {
    if (voiceTimingRef.current || voiceSourceRef.current?.source.singleAyah) {
      handleVoiceTime(true);
      return;
    }
    finishVoice();
  }, [finishVoice, handleVoiceTime]);

  /**
   * Carry on with the next ayah out of the file already in hand — no refetch, the
   * same recitation simply moves down one, taking the sheet, the highlight and the
   * printed page with it. A surah's last ayah has nothing after it, and says so.
   */
  const playNextAyah = useCallback(() => {
    const choice = voiceChoice ?? ayahChoice;
    const surah = choice ? getSurah(choice.surahId) : undefined;
    if (!choice || !surah) return;
    const next = choice.ayahNumber + 1;
    if (next > surah.ayahCount) return;
    setVoiceChoice({ surahId: choice.surahId, ayahNumber: next });
    showAyah(choice.surahId, next);
    setVoiceDone(false);
    repeatRemainingRef.current = repeatCountRef.current - 1;
    const cached = voiceSourceRef.current;
    if (
      cached &&
      cached.surahId === choice.surahId &&
      (!cached.source.singleAyah || cached.source.singleAyah === next)
    ) {
      playAyahFrom(cached.source, next);
      return;
    }
    startVoice(reciterId, next, { surahId: choice.surahId, ayahNumber: next });
  }, [ayahChoice, voiceChoice, showAyah, playAyahFrom, startVoice, reciterId]);

  /**
   * The whole surah from its opening ayah — «من الأول», offered only once a
   * whole-surah listen has run the full length of it. Getting there by hand is
   * simply pressing its first ayah.
   */
  const startSurah = useCallback(() => {
    const choice = voiceChoice ?? ayahChoice;
    if (!choice) return;
    setVoiceChoice({ surahId: choice.surahId, ayahNumber: 1 });
    showAyah(choice.surahId, 1);
    repeatRemainingRef.current = repeatCountRef.current - 1;
    startVoice(reciterId, 1, { surahId: choice.surahId, ayahNumber: 1 });
  }, [ayahChoice, voiceChoice, showAyah, startVoice, reciterId]);

  /**
   * One ayah, or the whole of it. The choice says only where the recitation is to
   * stop, so taking the whole surah carries on from the ayah the reader is on —
   * where they left off, rather than jumping back to the top — and leaves alone
   * whatever is already playing. It is kept: the reader need not choose again.
   */
  const handleVoiceScope = useCallback(
    (next: VoiceScope) => {
      if (next === voiceScope) return;
      updatePrefs({ scope: next });
    },
    [voiceScope, updatePrefs],
  );

  /**
   * Play or pause while it runs; once it has run out, the same button takes the
   * reader on — to the ayah after this one, or, where a whole-surah listen has
   * reached the end of its surah, back to the opening of it, which is why it
   * reads «من الأول» there.
   */
  const toggleVoice = useCallback(() => {
    if (voicePlaying) {
      pauseVoice();
      return;
    }
    if (voiceDone && isSurahEnd(voiceChoice ?? ayahChoice)) {
      // The whole of it has been heard, and is offered again; a one-ayah listen
      // standing here has nothing after it, and its button is disabled anyway.
      if (voiceScope === 'surah') startSurah();
      return;
    }
    if (voiceDone) {
      // In the surah's scope that step is simply the next one, and it keeps going
      // from there to the end of the surah.
      playNextAyah();
      return;
    }
    const cached = voiceSourceRef.current;
    if (!cached) {
      startVoice(); // a first run, or a retry after an error
      return;
    }
    const choice = voiceChoice ?? ayahChoice;
    if (!choice) return;
    playAyahFrom(cached.source, choice.ayahNumber);
  }, [
    voicePlaying,
    voiceDone,
    voiceScope,
    pauseVoice,
    startSurah,
    playNextAyah,
    startVoice,
    ayahChoice,
    voiceChoice,
    playAyahFrom,
  ]);

  const replayVoice = useCallback(() => {
    const cached = voiceSourceRef.current;
    const choice = voiceChoice ?? ayahChoice;
    if (!cached || !choice) return;
    repeatRemainingRef.current = repeatCountRef.current - 1;
    playAyahFrom(cached.source, choice.ayahNumber, true);
  }, [ayahChoice, voiceChoice, playAyahFrom]);

  /** The first tap opens the voice; every tap after it plays or pauses this ayah. */
  const openVoice = () => {
    const choice = voiceChoice ?? ayahChoice;
    if (!choice) return;
    if (voiceEngaged) {
      toggleVoice();
      return;
    }
    setVoiceEngaged(true);
    setVoiceChoice(choice);
    startVoice(undefined, undefined, choice);
  };

  /** Mid-listen the reader switches voice: the same ayah is picked up in the new one. */
  const handleVoiceReciter = (nextReciterId: string) => {
    if (nextReciterId === reciterId) return;
    pauseVoice();
    releaseVoice();
    cancelLoad();
    setReciterId(nextReciterId);
    savePreferredReciter(nextReciterId);
    repeatRemainingRef.current = repeatCountRef.current - 1;
    // The new voice picks up the ayah being heard, not the top of the surah.
    startVoice(nextReciterId, (voiceChoice ?? ayahChoice)?.ayahNumber);
  };

  /** A newly pressed ayah is a new question: the old recitation stands down. */
  const resetVoice = useCallback(() => {
    stopVoice();
  }, [stopVoice]);

  const handleVoiceRate = (rate: number) => {
    setPlaybackRate(rate);
    if (voiceAudioRef.current) voiceAudioRef.current.playbackRate = rate;
  };

  const handleRepeatCount = (count: number) => {
    setRepeatCount(count);
    repeatRemainingRef.current = count - 1;
  };

  const seekVoice = (current: number) => {
    const audio = voiceAudioRef.current;
    if (!audio) return;
    const timing = voiceTimingRef.current;
    if (timing) {
      const duration = (timing.endMs - timing.startMs) / 1000;
      const bounded = Math.max(0, Math.min(duration, current));
      audio.currentTime = timing.startMs / 1000 + bounded;
      setVoiceTime({ current: bounded, duration });
      return;
    }
    const duration = Number.isFinite(audio.duration) ? audio.duration : 0;
    const bounded = Math.max(0, Math.min(duration, current));
    audio.currentTime = bounded;
    setVoiceTime({ current: bounded, duration });
  };

  // The reader's voice is one more sound in the app's one-at-a-time registry. Its
  // element lives in the fixed dock, so the hook — not the engine — owns the stopper.
  useLayoutEffect(() => {
    registerAudioSource('ayahVoice', pauseVoice);
    return () => {
      unregisterAudioSource('ayahVoice');
      releaseAudioFocus('ayahVoice');
    };
  }, [pauseVoice]);

  // Leaving the reader while the ayah's voice is up must not leave the recitation
  // behind it: the element goes out of the document, and that alone never stops it.
  useLayoutEffect(() => () => void voiceAudioRef.current?.pause(), []);

  /** Nothing follows the surah's own last ayah, so the transport stops offering it. */
  const atLastAyah = isSurahEnd(voiceChoice ?? ayahChoice);
  const voicePrimaryLabel =
    voicePhase === 'loading'
      ? 'جارٍ التجهيز…'
      : voicePlaying
        ? 'إيقاف مؤقت'
        : voiceDone && atLastAyah
          ? voiceScope === 'surah'
            ? 'من الأول'
            : 'آخر آية'
          : voicePhase === 'ready'
            ? 'متابعة'
            : 'استماع';
  // A whole-surah listen that reached the end of its surah offers itself again,
  // which is what «من الأول» is for; a one-ayah one has nothing after the last.
  const voicePrimaryDisabled =
    voicePhase === 'loading' || (voiceDone && atLastAyah && voiceScope === 'ayah');
  return {
    /** The ayah the dock is reciting — kept while the ayah's menu is closed. */
    voiceChoice,
    voiceEngaged,
    voiceWholeFile,
    voicePhase,
    voiceError,
    voiceTime,
    playbackRate,
    repeatCount,
    voiceAudioRef,
    setVoicePlaying,
    reciterId,
    handleVoiceReciter,
    openVoice,
    replayVoice,
    playNextAyah,
    atLastAyah,
    handleVoiceScope,
    stopVoice,
    resetVoice,
    finishVoice,
    handleVoiceTime,
    handleVoiceEnded,
    handleVoiceRate,
    handleRepeatCount,
    seekVoice,
    voicePrimaryLabel,
    voicePrimaryDisabled,
    /** Whether the element is sounding right now — the reader marks the ayah it is on. */
    voicePlaying,
    /** The ayah currently being read (followed), derived from audio position. */
    currentFollowedAyah,
  };
}
