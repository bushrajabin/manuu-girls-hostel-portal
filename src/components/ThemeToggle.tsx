import React from 'react';
import { Moon, Sun } from 'lucide-react';
import { useTheme } from '../hooks/useTheme';

interface Props {
  variant?: 'default' | 'header';
}

export const ThemeToggle: React.FC<Props> = ({ variant = 'default' }) => {
  const { theme, toggleTheme } = useTheme();
  const isDark = theme === 'dark';

  const classes =
    variant === 'header'
      ? 'inline-flex items-center gap-1.5 min-h-[36px] rounded-xl bg-white/15 hover:bg-white/25 border border-white/25 px-3 py-1.5 text-xs font-medium text-white transition-colors whitespace-nowrap shrink-0'
      : 'inline-flex items-center gap-1.5 min-h-[40px] rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-800 hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0';

  return (
    <button
      type="button"
      onClick={toggleTheme}
      aria-label={isDark ? 'Switch to Light Theme' : 'Switch to Dark Theme'}
      title={isDark ? 'Switch to Light Theme' : 'Switch to Dark Theme'}
      className={classes}
    >
      {isDark ? (
        <>
          <Sun className="w-3.5 h-3.5 text-amber-300 shrink-0" />
          <span className="hidden sm:inline">Light</span>
        </>
      ) : (
        <>
          <Moon className="w-3.5 h-3.5 shrink-0" />
          <span className="hidden sm:inline">Dark</span>
        </>
      )}
    </button>
  );
};
