import { Bookmark, BookOpen, BookText, Compass } from 'lucide-react';
import { resumeReading, readingParams } from '@/utils/quran/readingHistory';
import type { NavParams, ScreenName } from '@/hooks/useApp';

interface HomeQuickShortcutsProps {
  todayWirdPage: number | null;
  navigate: (screen: ScreenName, params?: NavParams) => void;
}

export function HomeQuickShortcuts({ todayWirdPage, navigate }: HomeQuickShortcutsProps) {
  const shortcuts = [
    {
      label: 'كمّل من حيث وقفت',
      icon: BookOpen,
      onClick: () => {
        const target = resumeReading();
        navigate('quran', target ? readingParams(target) : undefined);
      },
    },
    {
      label: 'ورد اليوم',
      icon: BookText,
      onClick: () => navigate(todayWirdPage ? 'quran' : 'planner', todayWirdPage ? { openPage: todayWirdPage } : undefined),
    },
    {
      label: 'القبلة',
      icon: Compass,
      onClick: () => navigate('prayer'),
    },
    {
      label: 'المحفوظات',
      icon: Bookmark,
      onClick: () => navigate('bookmarks'),
    },
  ];

  return (
    <div className="grid auto-rows-fr grid-cols-2 gap-2.5 lg:grid-cols-4 md:gap-3">
      {shortcuts.map(({ label, icon: Icon, onClick }) => (
        <button
          key={label}
          type="button"
          onClick={onClick}
          className="group flex min-h-20 flex-col items-center justify-center rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-3 text-center shadow-sm transition-all duration-200 hover:-translate-y-0.5 hover:shadow-md active:scale-95 md:p-5"
        >
          <div className="app-icon-soft mb-1.5 flex h-11 w-11 items-center justify-center rounded-2xl transition-transform duration-200 group-hover:scale-110">
            <Icon size={21} aria-hidden="true" />
          </div>
          <span className="text-sm font-extrabold text-[var(--text)]">{label}</span>
        </button>
      ))}
    </div>
  );
}
