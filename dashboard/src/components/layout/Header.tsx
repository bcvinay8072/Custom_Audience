import React from 'react';
import { ThemeMode } from '../../types/audience';

interface HeaderProps {
  onNewAudience?: () => void;
  onExportYaml?: () => void;
  onContactSupport?: () => void;
  themeMode?: ThemeMode;
  onCycleTheme?: () => void;
}

export const Header: React.FC<HeaderProps> = ({
  onNewAudience,
  onExportYaml,
  onContactSupport,
  themeMode = 'system',
  onCycleTheme,
}) => {
  const themeLabel =
    themeMode === 'system' ? 'System' : themeMode === 'dark' ? 'Dark' : 'Light';

  return (
    <header className="h-14 bg-slate-900 text-white px-6 flex items-center justify-between border-b border-slate-800 shadow-sm shrink-0">
      {/* Top Left: Logo & Portal Title */}
      <div className="flex items-center space-x-3.5">
        <img
          src="/favicon.png"
          alt="Audience Self Service Portal"
          className="h-8 w-auto object-contain shrink-0"
        />
        <div className="flex items-center space-x-2">
          <span className="font-bold text-white text-sm sm:text-base tracking-tight">
            Audience Self Service Portal
          </span>
        </div>
      </div>

      {/* Top Right: Actions */}
      <div className="flex items-center space-x-2.5">
        {onCycleTheme && (
          <button
            type="button"
            onClick={onCycleTheme}
            title={`Theme: ${themeLabel} (click to switch between System, Light, Dark)`}
            className="text-xs font-semibold px-2.5 py-1.5 rounded bg-slate-800/80 hover:bg-slate-700 text-slate-200 border border-slate-700 flex items-center space-x-1.5 transition-colors"
          >
            {themeMode === 'dark' ? (
              <svg className="w-3.5 h-3.5 text-amber-300" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                <path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z" />
              </svg>
            ) : themeMode === 'light' ? (
              <svg className="w-3.5 h-3.5 text-amber-400" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                <circle cx="12" cy="12" r="5" />
                <line x1="12" y1="1" x2="12" y2="3" />
                <line x1="12" y1="21" x2="12" y2="23" />
                <line x1="4.22" y1="4.22" x2="5.64" y2="5.64" />
                <line x1="18.36" y1="18.36" x2="19.78" y2="19.78" />
                <line x1="1" y1="12" x2="3" y2="12" />
                <line x1="21" y1="12" x2="23" y2="12" />
                <line x1="4.22" y1="19.78" x2="5.64" y2="18.36" />
                <line x1="18.36" y1="5.64" x2="19.78" y2="4.22" />
              </svg>
            ) : (
              <svg className="w-3.5 h-3.5 text-sky-300" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                <rect x="2" y="3" width="20" height="14" rx="2" ry="2" />
                <line x1="8" y1="21" x2="16" y2="21" />
                <line x1="12" y1="17" x2="12" y2="21" />
              </svg>
            )}
            <span>{themeLabel}</span>
          </button>
        )}
        {onNewAudience && (
          <button
            type="button"
            onClick={onNewAudience}
            className="text-xs font-semibold px-3 py-1.5 rounded text-slate-300 hover:text-white hover:bg-slate-800 transition-colors"
          >
            New Audience
          </button>
        )}
        {onExportYaml && (
          <button
            type="button"
            onClick={onExportYaml}
            className="text-xs font-semibold px-3 py-1.5 rounded bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 transition-colors"
          >
            Export YAML
          </button>
        )}
        {onContactSupport && (
          <button
            type="button"
            onClick={onContactSupport}
            className="text-xs font-semibold px-3 py-1.5 rounded text-slate-400 hover:text-slate-200 hover:bg-slate-800 transition-colors"
          >
            Support
          </button>
        )}
      </div>
    </header>
  );
};
