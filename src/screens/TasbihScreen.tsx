import { useState, useEffect, useCallback, useRef } from 'react';
import { RotateCcw, Undo2, Vibrate, VibrateOff, Volume2, VolumeX, Check, Flame, Trophy, Layers, Target } from 'lucide-react';
import { Button, Card, PageHeader } from '@/components/ui';
import { todayKey } from '@/utils/dateUtils';
import { SCREEN_METADATA } from '@/navigation/screenMetadata';
import { toArabicNumber } from '@/data/surahs';

const TASBIH_PRESETS = [
  { label: 'سبحان الله', text: 'سُبْحَانَ اللَّهِ', target: 33 },
  { label: 'الحمد لله', text: 'الْحَمْدُ لِلَّهِ', target: 33 },
  { label: 'الله أكبر', text: 'اللَّهُ أَكْبَرُ', target: 34 },
  { label: 'لا إله إلا الله', text: 'لَا إِلَهَ إِلَّا اللَّهُ', target: 100 },
  { label: 'أستغفر الله', text: 'أَسْتَغْفِرُ اللَّهَ وَأَتُوبُ إِلَيْهِ', target: 100 },
  { label: 'الصلاة على النبي', text: 'اللَّهُمَّ صَلِّ وَسَلِّمْ عَلَى نَبِيِّنَا مُحَمَّدٍ', target: 100 },
  { label: 'سبحان الله وبحمده', text: 'سُبْحَانَ اللَّهِ وَبِحَمْدِهِ ، سُبْحَانَ اللَّهِ الْعَظِيمِ', target: 100 },
  { label: 'لا حول ولا قوة إلا بالله', text: 'لَا حَوْلَ وَلَا قُوَّةَ إِلَّا بِاللَّهِ العَلِيِّ العَظِيمِ', target: 100 },
  { label: 'دعاء ذي النون', text: 'لَا إِلَهَ إِلَّا أَنْتَ سُبْحَانَكَ إِنِّي كُنْتُ مِنَ الظَّالِمِينَ', target: 100 },
];

const STORAGE_KEY = 'hifzi-tasbih';

interface TasbihState {
  count: number;
  presetIndex: number;
  cycles: number;
  totalToday: number;
  day: string;
}

function emptyState(): TasbihState {
  return { count: 0, presetIndex: 0, cycles: 0, totalToday: 0, day: todayKey() };
}

function loadState(): TasbihState {
  const fresh = emptyState();
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return fresh;
    const parsed = JSON.parse(raw) as Partial<TasbihState>;
    const presetIndex =
      typeof parsed.presetIndex === 'number' && TASBIH_PRESETS[parsed.presetIndex]
        ? parsed.presetIndex
        : 0;

    if (parsed.day !== fresh.day) {
      return { ...fresh, presetIndex };
    }

    const target = TASBIH_PRESETS[presetIndex].target;
    return {
      count: Math.min(Math.max(Number(parsed.count) || 0, 0), target - 1),
      presetIndex,
      cycles: Math.max(Number(parsed.cycles) || 0, 0),
      totalToday: Math.max(Number(parsed.totalToday) || 0, 0),
      day: fresh.day,
    };
  } catch {
    return fresh;
  }
}

const HAPTIC_KEY = 'qura:tasbih-haptics';
const SOUND_KEY = 'qura:tasbih-sound';

function readFlag(key: string): boolean {
  try {
    const raw = localStorage.getItem(key);
    return raw === null ? true : raw === '1';
  } catch {
    return true;
  }
}

function saveFlag(key: string, value: boolean): void {
  try {
    localStorage.setItem(key, value ? '1' : '0');
  } catch {
    // A private session simply forgets the choice.
  }
}

/** A short 10ms tap — only where the platform actually exposes vibration. */
function triggerHaptic(pattern: number | number[]): void {
  if (typeof navigator === 'undefined') return;
  const vibrate = (navigator as Navigator & { vibrate?: (p: number | number[]) => boolean }).vibrate;
  if (typeof vibrate !== 'function') return;
  try {
    (vibrate as (p: number | number[]) => boolean)(pattern);
  } catch {
    // Ignore vibration permissions or restrictions.
  }
}

// One shared audio context for every click. Building a fresh AudioContext per
// tap exhausts the browser's context limit (6 in Chrome/WebView) after a few
// rapid presses — every new context then starts suspended and the click sound
// dies until the page reloads.
let sharedAudioCtx: AudioContext | null = null;

function getAudioContext(): AudioContext | null {
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return null;
    if (!sharedAudioCtx) sharedAudioCtx = new AudioCtx();
    // Some WebViews keep the context suspended until an explicit resume.
    if (sharedAudioCtx.state === 'suspended') void sharedAudioCtx.resume();
    return sharedAudioCtx;
  } catch {
    return null;
  }
}

// Web Audio click synthesizer for instant tactile audio feedback
function playClickAudio() {
  try {
    const ctx = getAudioContext();
    if (!ctx) return;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();

    osc.type = 'sine';
    osc.frequency.setValueAtTime(650, ctx.currentTime);
    osc.frequency.exponentialRampToValueAtTime(180, ctx.currentTime + 0.03);

    gain.gain.setValueAtTime(0.12, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.005, ctx.currentTime + 0.03);

    osc.connect(gain);
    gain.connect(ctx.destination);

    osc.start();
    osc.stop(ctx.currentTime + 0.03);
  } catch {
    // Ignore audio context errors
  }
}

export function TasbihScreen({ params }: { params?: Record<string, unknown> } = {}) {
  const [state, setState] = useState<TasbihState>(() => {
    const savedState = loadState();
    const presetIndex = params?.presetIndex;
    if (typeof presetIndex !== 'number' || !Number.isInteger(presetIndex) || !TASBIH_PRESETS[presetIndex]) {
      return savedState;
    }
    return { ...savedState, presetIndex, count: 0 };
  });
  const [hapticEnabled, setHapticEnabled] = useState(() => readFlag(HAPTIC_KEY));
  const [soundEnabled, setSoundEnabled] = useState(() => readFlag(SOUND_KEY));
  const [fullScreenTap, setFullScreenTap] = useState(false);
  const [justCompleted, setJustCompleted] = useState(false);
  const [isPressing, setIsPressing] = useState(false);
  const [undoSnapshot, setUndoSnapshot] = useState<TasbihState | null>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  // Live mirrors of the counter so rapid taps within one render cycle
  // still see the true count (the closure values lag a frame behind).
  const countRef = useRef(state.count);
  const presetRef = useRef(state.presetIndex);
  const pressTimerRef = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const undoTimerRef = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  useEffect(() => {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  }, [state]);

  // The two feedback switches are reader choices, not temporary render state.
  useEffect(() => saveFlag(HAPTIC_KEY, hapticEnabled), [hapticEnabled]);
  useEffect(() => saveFlag(SOUND_KEY, soundEnabled), [soundEnabled]);

  useEffect(() => () => {
    clearTimeout(pressTimerRef.current);
    clearTimeout(undoTimerRef.current);
  }, []);

  // Hide completion banner after 3 seconds
  useEffect(() => {
    if (!justCompleted) return;
    const timer = setTimeout(() => setJustCompleted(false), 3000);
    return () => clearTimeout(timer);
  }, [justCompleted]);

  // Midnight rollover check
  useEffect(() => {
    const check = setInterval(() => {
      setState((prev) => (prev.day === todayKey() ? prev : { ...emptyState(), presetIndex: prev.presetIndex }));
    }, 30000);
    return () => clearInterval(check);
  }, []);

  // Keep tap-time refs in sync when the counter changes outside handleTap
  // (reset, preset switch, midnight rollover).
  useEffect(() => {
    countRef.current = state.count;
    presetRef.current = state.presetIndex;
  }, [state.count, state.presetIndex]);

  const currentPreset = TASBIH_PRESETS[state.presetIndex];
  const progress = state.count / currentPreset.target;

  const handleTap = useCallback(() => {
    const target = TASBIH_PRESETS[presetRef.current].target;
    const willComplete = countRef.current + 1 >= target;

    // A crisp 10ms tap for every count, with a short celebratory pattern when a
    // cycle closes. `triggerHaptic` already checks platform support.
    if (hapticEnabled) {
      triggerHaptic(willComplete ? [10, 40, 10, 40, 120] : 10);
    }

    if (soundEnabled) {
      playClickAudio();
    }

    setIsPressing(true);
    clearTimeout(pressTimerRef.current);
    pressTimerRef.current = setTimeout(() => setIsPressing(false), 100);

    // Advance the mirror first so a burst of taps in the same render
    // cycle counts every press and fires the completion pattern at the
    // exact tap that finishes the cycle.
    countRef.current = willComplete ? 0 : countRef.current + 1;

    setState((prev) => {
      const next = prev.count + 1;
      const newTotal = prev.totalToday + 1;

      return next >= TASBIH_PRESETS[prev.presetIndex].target
        ? { ...prev, count: 0, cycles: prev.cycles + 1, totalToday: newTotal }
        : { ...prev, count: next, totalToday: newTotal };
    });

    if (willComplete) {
      setJustCompleted(true);
    }
  }, [hapticEnabled, soundEnabled]);

  const offerUndo = (snapshot: TasbihState) => {
    setUndoSnapshot(snapshot);
    clearTimeout(undoTimerRef.current);
    undoTimerRef.current = setTimeout(() => setUndoSnapshot(null), 6000);
  };

  const handleReset = () => {
    if (state.count === 0) return;
    offerUndo(state);
    if (hapticEnabled) triggerHaptic(10);
    setState((prev) => ({ ...prev, count: 0 }));
    setJustCompleted(false);
  };

  const handleUndo = () => {
    if (!undoSnapshot) return;
    clearTimeout(undoTimerRef.current);
    setState(undoSnapshot);
    setUndoSnapshot(null);
    setJustCompleted(false);
  };

  const handleSwitchPreset = (index: number) => {
    if (state.presetIndex === index) return;
    offerUndo(state);
    if (hapticEnabled) triggerHaptic(10);
    setState((prev) => ({ ...prev, presetIndex: index, count: 0 }));
    setJustCompleted(false);
  };

  const circumference = 2 * Math.PI * 115;
  const strokeDashoffset = circumference * (1 - Math.min(progress, 1));

  return (
    <div
      ref={containerRef}
      className={`relative space-y-5 pb-6 flex flex-col min-h-[calc(100vh-7.5rem)] md:min-h-[calc(100vh-4rem)] select-none ${
        fullScreenTap ? 'cursor-pointer' : ''
      }`}
      dir="rtl"
      onClick={fullScreenTap ? handleTap : undefined}
    >
      <PageHeader
        title="المسبحة الإلكترونية"
        description="تسبيح تفاعلي واهتزاز عالي الدقة بدون إنترنت"
        icon={<SCREEN_METADATA.tasbih.icon size={20} />}
        actions={
          <div className="flex items-center gap-2 rounded-2xl border border-primary-200/60 bg-primary-50 p-1 dark:border-primary-800/60 dark:bg-primary-900/60">
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              setHapticEnabled(!hapticEnabled);
            }}
            title={hapticEnabled ? 'إيقاف الاهتزاز' : 'تفعيل الاهتزاز'}
            aria-label={hapticEnabled ? 'إيقاف الاهتزاز' : 'تفعيل الاهتزاز'}
            aria-pressed={hapticEnabled}
            className={`flex min-h-11 min-w-11 items-center justify-center rounded-xl p-3 text-xs font-semibold transition md:p-3.5 ${
              hapticEnabled
                ? 'bg-primary-600 text-white shadow-md'
                : 'text-gray-500 dark:text-gray-400 hover:text-primary-700'
            }`}
          >
            {hapticEnabled ? <Vibrate size={18} /> : <VibrateOff size={18} />}
          </button>

          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              setSoundEnabled(!soundEnabled);
            }}
            title={soundEnabled ? 'إيقاف الصوت' : 'تفعيل الصوت'}
            aria-label={soundEnabled ? 'إيقاف الصوت' : 'تفعيل الصوت'}
            aria-pressed={soundEnabled}
            className={`flex min-h-11 min-w-11 items-center justify-center rounded-xl p-3 text-xs font-semibold transition md:p-3.5 ${
              soundEnabled
                ? 'bg-primary-600 text-white shadow-md'
                : 'text-gray-500 dark:text-gray-400 hover:text-primary-700'
            }`}
          >
            {soundEnabled ? <Volume2 size={18} /> : <VolumeX size={18} />}
          </button>
          </div>
        }
      />

      {/* Preset Dhikr Selector Horizontal Strip */}
      <div className="app-tabs-wrap relative -mx-4 px-4 md:mx-0 md:px-0">
        <div className="flex gap-2 overflow-x-auto pb-1.5 scrollbar-hide">
          {TASBIH_PRESETS.map((preset, i) => {
            const active = state.presetIndex === i;
            return (
              <button
                key={preset.label}
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  handleSwitchPreset(i);
                }}
                className={`shrink-0 rounded-2xl px-4 py-2.5 text-xs font-bold transition-all shadow-sm md:py-3 md:text-sm ${
                  active
                    ? 'bg-gradient-to-r from-primary-700 to-primary-600 text-white shadow-primary-900/30 ring-2 ring-gold-400/50 scale-[1.02]'
                    : 'bg-white text-primary-800 hover:bg-primary-50 dark:bg-primary-900/40 dark:text-primary-100 dark:hover:bg-primary-800/60 border border-primary-100 dark:border-primary-800/80'
                }`}
              >
                {preset.label}
                <span className={`mr-1.5 text-[0.625rem] opacity-75 ${active ? 'text-amber-300' : 'text-primary-500'}`}>
                  ({preset.target})
                </span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Main Interactive Counter Disk */}
      <div className="flex-1 flex flex-col items-center justify-center my-auto">
        <div className="relative flex items-center justify-center">
          {/* Main Counter Radial Button */}
          <button
            type="button"
            onClick={(e) => {
              if (fullScreenTap) return;
              e.stopPropagation();
              handleTap();
            }}
            aria-label={`عدّاد التسبيح، العدد الحالي ${toArabicNumber(state.count)}`}
            className={`relative group rounded-full outline-none transition-transform duration-100 ${
              isPressing ? 'scale-90' : 'hover:scale-[1.02] active:scale-95'
            }`}
          >
            {/* Ambient Background Glow */}
            <div className="absolute -inset-4 rounded-full bg-linear-to-tr from-primary-600/20 via-amber-500/20 to-primary-600/10 blur-2xl opacity-80 group-hover:opacity-100 transition-opacity" />

            {/* SVG Ring Progress Art */}
            <svg viewBox="0 0 270 270" className="relative z-10 h-auto w-[min(72vw,270px)] drop-shadow-xl md:w-[300px] lg:w-[330px]">
              <defs>
                <linearGradient id="ringGradient" x1="0%" y1="0%" x2="100%" y2="100%">
                  <stop offset="0%" style={{ stopColor: 'var(--brand-to)' }} />
                  <stop offset="50%" style={{ stopColor: 'rgb(var(--primary-400))' }} />
                  <stop offset="100%" style={{ stopColor: 'rgb(var(--primary-700))' }} />
                </linearGradient>
              </defs>

              {/* Background Outer Ring */}
              <circle
                cx="135"
                cy="135"
                r="115"
                fill="none"
                stroke="currentColor"
                strokeWidth="10"
                className="text-primary-100/70 dark:text-primary-900/60"
              />

              {/* Progress Animated Ring */}
              <circle
                cx="135"
                cy="135"
                r="115"
                fill="none"
                stroke={justCompleted ? undefined : 'url(#ringGradient)'}
                style={justCompleted ? { stroke: 'var(--func-success)' } : undefined}
                strokeWidth="11"
                strokeLinecap="round"
                strokeDasharray={circumference}
                strokeDashoffset={strokeDashoffset}
                transform="rotate(-90 135 135)"
                className="transition-all duration-300 ease-out"
              />
            </svg>

            {/* Inner Content Display */}
            <div className="absolute inset-0 z-20 flex flex-col items-center justify-center p-6 text-center pointer-events-none">
              {/* Main Big Count Number — largest figure on the screen, with a
                  digit face that keeps zero and five legible. */}
              <p className="tasbih-counter text-primary-900 dark:text-primary-50 my-1" data-testid="tasbih-counter">
                {toArabicNumber(state.count)}
              </p>

              {/* Target sits under the counter, not above it. */}
              <span className="text-xs font-semibold text-primary-600 dark:text-gold-400 bg-primary-100/70 dark:bg-primary-900/80 px-3 py-0.5 rounded-full">
                الهدف: {toArabicNumber(currentPreset.target)}
              </span>

              {/* Dhikr Arabic Phrase */}
              <p className="text-base font-serif font-bold text-primary-800 dark:text-gold-300 max-w-[68%] leading-snug">
                {currentPreset.text}
              </p>

              {/* Completion Celebratory Toast */}
              {justCompleted && (
                <div className="mt-2 flex items-center gap-1 rounded-full bg-emerald-600 px-3 py-1 text-xs font-bold text-white shadow-lg animate-bounce">
                  <Check size={14} /> تمّت الدورة بنجاح!
                </div>
              )}
            </div>
          </button>
        </div>

        {/* Quick Mode, Reset and Undo Bar */}
        <div className="mt-6 flex flex-wrap items-center justify-center w-full max-w-xs gap-2 sm:max-w-sm md:max-w-md">
          <Button
            variant="secondary"
            onClick={handleReset}
            className="flex-1 flex items-center justify-center gap-2 font-bold text-xs py-2.5 rounded-xl border border-primary-200 dark:border-primary-800"
          >
            <RotateCcw size={16} /> تصفير العداد
          </Button>

          {undoSnapshot && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                handleUndo();
              }}
              aria-label="تراجع عن التصفير أو تغيير الذكر"
              className="flex min-h-11 flex-1 items-center justify-center gap-2 rounded-xl border border-[var(--primary)] bg-[var(--primary-soft)] px-3 py-2.5 text-xs font-bold text-[var(--primary-dark)] transition-colors hover:bg-primary-100 dark:hover:bg-primary-800"
            >
              <Undo2 size={16} /> تراجع
            </button>
          )}

          {/* Tap Anywhere Toggle */}
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              setFullScreenTap(!fullScreenTap);
            }}
            aria-pressed={fullScreenTap}
            className={`flex min-h-11 flex-1 items-center justify-center gap-2 rounded-xl border px-3 py-2.5 text-xs font-bold transition-all ${
              fullScreenTap
                ? 'bg-amber-500 text-slate-950 border-amber-400 shadow-md font-extrabold'
                : 'bg-white dark:bg-primary-900/50 border-primary-200 dark:border-primary-800 text-primary-800 dark:text-primary-100'
            }`}
          >
            <Layers size={15} />
            {fullScreenTap ? 'الضغط في أي مكان: مفعل' : 'الضغط بأي مكان'}
          </button>
        </div>
      </div>

      {/* Stats Dashboard Card */}
      <Card className="border border-primary-200/80 dark:border-primary-800/80 shadow-md bg-white/90 dark:bg-primary-950/80 backdrop-blur-xs">
        <div className="grid grid-cols-3 gap-2 text-center divide-x divide-x-reverse divide-primary-100 dark:divide-primary-800/60 md:mx-auto md:max-w-xl">
          <div className="px-2">
            <div className="flex items-center justify-center gap-1 text-amber-500 mb-1">
              <Trophy size={16} />
            </div>
            <p className="text-xl font-extrabold text-primary-900 dark:text-primary-50">{toArabicNumber(state.cycles)}</p>
            <p className="text-[0.6875rem] font-semibold text-gray-500 dark:text-gray-400">دورات مكتملة اليوم</p>
          </div>

          <div className="px-2">
            <div className="flex items-center justify-center gap-1 text-emerald-500 mb-1">
              <Flame size={16} />
            </div>
            <p className="text-xl font-extrabold text-primary-900 dark:text-primary-50">{toArabicNumber(state.totalToday)}</p>
            <p className="text-[0.6875rem] font-semibold text-gray-500 dark:text-gray-400">مجموع تسبيحات اليوم</p>
          </div>

          <div className="px-2">
            <div className="flex items-center justify-center gap-1 text-primary-600 dark:text-gold-400 mb-1">
              <Target size={16} />
            </div>
            <p className="text-xl font-extrabold text-primary-900 dark:text-primary-50">{toArabicNumber(Math.round(progress * 100))}٪</p>
            <p className="text-[0.6875rem] font-semibold text-gray-500 dark:text-gray-400">التقدم بالدورة</p>
          </div>
        </div>
      </Card>
    </div>
  );
}