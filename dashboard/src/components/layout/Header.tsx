import React from 'react';

interface HeaderProps {
  onNewAudience?: () => void;
  onExportYaml?: () => void;
  onContactSupport?: () => void;
}

export const Header: React.FC<HeaderProps> = ({
  onNewAudience,
  onExportYaml,
  onContactSupport,
}) => {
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
