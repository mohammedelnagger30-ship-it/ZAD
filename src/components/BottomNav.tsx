import type { ScreenName } from '@/hooks/useApp';
import { MAIN_TAB_SCREENS, MORE_TAB_SCREENS, SCREEN_METADATA } from '@/navigation/screenMetadata';

const QuranIcon = SCREEN_METADATA.quran.icon;

interface BottomNavProps {
  current: ScreenName;
  onNavigate: (screen: ScreenName) => void;
}

export function BottomNav({ current, onNavigate }: BottomNavProps) {
  const activeScreen: ScreenName = MORE_TAB_SCREENS.includes(current) ? 'more' : current;

  return (
    <>
      <nav aria-label="التنقل الرئيسي" className="qura-tab-bar md:hidden">
        <div className="qura-tab-bar__row">
          {MAIN_TAB_SCREENS.map((screen) => {
            const item = SCREEN_METADATA[screen];
            const Icon = item.icon;
            const isActive = activeScreen === screen;
            return (
              <button
                key={screen}
                onClick={() => onNavigate(screen)}
                aria-current={isActive ? 'page' : undefined}
                /* The row already gives each tab a 64px-tall, >44px-wide target at
                   normal widths; at 200% zoom the global 44px floor would push the
                   RTL-most tabs outside the fixed bar. */
                data-compact-target
                className={`flex h-full min-w-0 flex-1 flex-col items-center justify-center gap-0.5 rounded-xl transition-colors duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--primary)] ${
                  isActive
                    ? 'bg-[var(--primary-soft)] font-bold text-[var(--primary)]'
                    : 'text-[var(--text-secondary)]'
                }`}
              >
                <span className="qura-tab-bar__icon flex h-6 w-9 items-center justify-center" aria-hidden="true">
                  <Icon size={20} strokeWidth={isActive ? 2.5 : 2} />
                </span>
                <span className="qura-tab-bar__label text-[12px] leading-none">{item.label}</span>
              </button>
            );
          })}
        </div>
      </nav>
      <nav
        aria-label="التنقل الرئيسي"
        className="fixed inset-y-0 right-0 z-50 hidden w-[5.25rem] flex-col items-center overflow-y-auto border-l border-[var(--border)] bg-[var(--surface)] py-5 shadow-xs md:flex lg:w-24 xl:w-32"
        style={{ boxShadow: '0 4px 20px var(--brand-glow)' }}
      >
        <div
          className="mb-8 flex h-11 w-11 items-center justify-center rounded-2xl text-[var(--text-on-primary)] shadow-md shadow-primary-700/20 xl:h-12 xl:w-12"
          style={{ background: 'var(--brand-gradient)' }}
          aria-hidden="true"
        >
          <QuranIcon size={23} />
        </div>
        <div className="flex w-full flex-col items-center gap-2.5 px-2">
          {MAIN_TAB_SCREENS.map((screen) => {
            const item = SCREEN_METADATA[screen];
            const Icon = item.icon;
            const isActive = activeScreen === screen;
            return (
              <button
                key={screen}
                onClick={() => onNavigate(screen)}
                aria-current={isActive ? 'page' : undefined}
                className={`flex min-h-[3.5rem]! w-full flex-col items-center justify-center gap-1.5 rounded-2xl transition-all duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--primary)] lg:gap-2 ${
                  isActive
                    ? 'bg-[var(--primary-soft)] font-bold text-[var(--primary)]'
                    : 'text-[var(--text-secondary)] hover:bg-[var(--primary-soft)]'
                }`}
              >
                <Icon size={22} strokeWidth={isActive ? 2.5 : 2} aria-hidden="true" />
                <span className="text-[12px]">{item.label}</span>
              </button>
            );
          })}
        </div>
      </nav>
    </>
  );
}
