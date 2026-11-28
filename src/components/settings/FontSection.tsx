import { useEffect, useState } from 'react';
import { Type } from 'lucide-react';
import { Card } from '@/components/ui';
import { SectionTitle } from '@/components/settings/SectionTitle';
import { type Settings } from '@/db/database';

interface FontSectionProps {
  settings: Settings;
  onSaveSettings: (patch: Partial<Settings>) => void;
}

const QURAN_LEVELS = [
  { id: 'small', label: 'صغير', px: 24 },
  { id: 'medium', label: 'متوسط', px: 32 },
  { id: 'large', label: 'كبير', px: 42 },
] as const;

const HADITH_LEVELS = [
  { id: 'small', label: 'صغير' },
  { id: 'medium', label: 'متوسط' },
  { id: 'large', label: 'كبير' },
] as const;

/** Three visible levels: the state is spoken and pressed, never colour-only. */
function LevelPicker({
  label,
  levels,
  value,
  onPick,
}: {
  label: string;
  levels: readonly { id: string; label: string }[];
  value: string;
  onPick: (id: string) => void;
}) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-2">
      <span className="text-sm font-bold text-primary-900 dark:text-primary-100">{label}</span>
      <div role="group" aria-label={label} className="flex items-center gap-2">
        {levels.map((level) => (
          <button
            key={level.id}
            type="button"
            aria-pressed={value === level.id}
            onClick={() => onPick(level.id)}
            className={`min-h-11 min-w-11 rounded-xl border px-3 text-sm font-bold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--primary)] focus-visible:ring-offset-2 ${
              value === level.id
                ? 'border-[var(--primary)] bg-[var(--primary-soft)] text-[var(--primary-dark)]'
                : 'border-[var(--border)] bg-[var(--surface)] text-[var(--text-secondary)] hover:border-[var(--primary)]'
            }`}
          >
            {level.label}
          </button>
        ))}
      </div>
    </div>
  );
}

export function FontSection({ settings, onSaveSettings }: FontSectionProps) {
  // The slider paints from this local draft so the preview tracks the finger;
  // the database write behind it is debounced. Every pixel of travel used to be
  // a full save — and, through the settings-changed effect, a rebuild of the
  // whole notification queue.
  const [fontSizeDraft, setFontSizeDraft] = useState(settings.fontSize);
  useEffect(() => {
    setFontSizeDraft(settings.fontSize);
  }, [settings.fontSize]);
  useEffect(() => {
    if (fontSizeDraft === settings.fontSize) return;
    const timer = setTimeout(() => onSaveSettings({ fontSize: fontSizeDraft }), 200);
    return () => clearTimeout(timer);
  }, [fontSizeDraft, settings.fontSize, onSaveSettings]);

  const quranLevel = [...QURAN_LEVELS].reduce((best, level) =>
    Math.abs(level.px - fontSizeDraft) < Math.abs(best.px - fontSizeDraft) ? level : best,
  ).id;
  const hadithLevel = settings.hadithFontSize ?? 'medium';

  return (
    <>
      {/* Font Size Settings */}
      <section className="space-y-2">
        <SectionTitle icon={<Type size={20} />} title="حجم خط القرآن الكريم" />
        <Card className="border border-primary-200/80 dark:border-primary-800/80 shadow-md space-y-4">
          <div className="flex items-center gap-3">
            <span className="text-xs font-semibold text-gray-500">A-</span>
            <input
              type="range"
              min={18}
              max={48}
              value={fontSizeDraft}
              onChange={(e) => setFontSizeDraft(parseInt(e.target.value))}
              aria-label="حجم خط المصحف بالملي بكسل"
              className="flex-1 accent-primary-600 cursor-pointer h-2 bg-primary-100 dark:bg-primary-800 rounded-lg"
            />
            <span className="text-sm font-semibold text-gray-500">A+</span>
          </div>

          {/* Three named levels, on top of the fine slider. */}
          <LevelPicker
            label="مستوى خط المصحف"
            levels={QURAN_LEVELS}
            value={quranLevel}
            onPick={(id) => {
              const level = QURAN_LEVELS.find((item) => item.id === id);
              if (level) setFontSizeDraft(level.px);
            }}
          />

          {/* Live Quran Text Preview */}
          <div className="rounded-2xl border border-gold-400/30 bg-amber-50/40 p-4 text-center dark:bg-primary-950/60 shadow-inner">
            <p className="quran-text font-serif text-primary-900 dark:text-primary-50 transition-all duration-200" style={{ fontSize: fontSizeDraft }}>
              بِسْمِ اللَّهِ الرَّحْمَٰنِ الرَّحِيمِ
            </p>
            <p className="quran-text font-serif text-primary-800 dark:text-primary-200 mt-2 transition-all duration-200" style={{ fontSize: fontSizeDraft * 0.95 }}>
              إِنَّاهَذَا الْقُرْآنَ يَهْدِي لِلَّتِي هِيَ أَقْوَمُ
            </p>
          </div>

          <div className="border-t border-[var(--border)] pt-4">
            <LevelPicker
              label="مستوى خط الأحاديث"
              levels={HADITH_LEVELS}
              value={hadithLevel}
              onPick={(id) => {
                const level = HADITH_LEVELS.find((item) => item.id === id);
                if (level) onSaveSettings({ hadithFontSize: level.id });
              }}
            />
            <p className="hadith-text mt-3 rounded-2xl bg-[var(--surface-soft)] p-3 text-center text-[var(--text)]">
              قَالَ رَسُولُ اللَّهِ ﷺ: «خَيْرُكُمْ مَنْ تَعَلَّمَ الْقُرْآنَ وَعَلَّمَهُ»
            </p>
          </div>
        </Card>
      </section>
    </>
  );
}
