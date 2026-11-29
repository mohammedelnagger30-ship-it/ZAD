import { Monitor, Moon, Sun } from 'lucide-react';
import { Card } from '@/components/ui';
import { SectionTitle } from '@/components/settings/SectionTitle';

type ThemeMode = 'light' | 'dark' | 'system';

interface AppearanceSectionProps {
  themeMode: ThemeMode;
  onChangeTheme: (mode: ThemeMode) => void;
}

const MODES: { mode: ThemeMode; label: string; icon: typeof Sun }[] = [
  { mode: 'light', label: 'فاتح', icon: Sun },
  { mode: 'dark', label: 'داكن', icon: Moon },
  { mode: 'system', label: 'النظام', icon: Monitor },
];

/** Light/dark/system only. There is one palette now; a saved palette is ignored. */
export function AppearanceSection({ themeMode, onChangeTheme }: AppearanceSectionProps) {
  return (
    <section className="space-y-3">
      <SectionTitle icon={<Sun size={20} />} title="المظهر" />
      <Card>
        <p className="text-xs font-semibold text-[var(--text)]">وضع الشاشة</p>
        <p className="mt-0.5 text-[13px] leading-6 text-[var(--text-secondary)]">
          الألوان ثابتة؛ اختر ما يناسب قراءتك: فاتحاً أو داكناً أو تابعاً لإعداد النظام.
        </p>
        <div className="mt-3 grid grid-cols-3 gap-2">
          {MODES.map(({ mode, label, icon: Icon }) => {
            const active = themeMode === mode;
            return (
              <button
                key={mode}
                type="button"
                onClick={() => onChangeTheme(mode)}
                aria-label={label}
                aria-pressed={active}
                className={`flex min-h-11 flex-col items-center justify-center gap-1 rounded-xl px-2 py-2 text-xs font-bold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--primary)] ${
                  active
                    ? 'bg-[var(--primary)] text-[var(--text-on-primary)]'
                    : 'border border-[var(--border)] bg-[var(--surface-soft)] text-[var(--text-secondary)] hover:bg-[var(--primary-soft)] hover:text-[var(--primary-dark)]'
                }`}
              >
                <Icon size={18} aria-hidden="true" />
                {label}
              </button>
            );
          })}
        </div>
      </Card>
    </section>
  );
}
