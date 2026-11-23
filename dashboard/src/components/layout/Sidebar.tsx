import React from 'react';

interface SidebarProps {
  currentTab: string;
  onSelectTab: (tab: string) => void;
  isCollapsed: boolean;
  onToggleCollapse: () => void;
}

export const Sidebar: React.FC<SidebarProps> = ({
  currentTab,
  onSelectTab,
  isCollapsed,
  onToggleCollapse,
}) => {
  const navItems = [
    { id: 'builder', label: 'Builder', prefix: 'BU', badge: null },
    { id: 'audiences', label: 'Audiences', prefix: 'AU', badge: '12' },
    { id: 'reports', label: 'Reports', prefix: 'RE', badge: null },
    { id: 'analytics', label: 'Analytics', prefix: 'AN', badge: null },
    { id: 'history', label: 'Job History', prefix: 'JO', badge: null },
    { id: 'settings', label: 'Configuration', prefix: 'CO', badge: null },
  ];

  return (
    <aside
      className={`h-full bg-white border-r border-slate-200 flex flex-col justify-between transition-all duration-200 shrink-0 z-20 ${
        isCollapsed ? 'w-16' : 'w-60'
      }`}
    >
      <div>
        {/* Sidebar Header with Toggle */}
        <div className="p-3 border-b border-slate-100 flex items-center justify-between">
          {!isCollapsed && (
            <div className="flex items-center space-x-2">
              <img
                src="/favicon.png"
                alt="Audience Self Service Portal"
                className="h-6 w-auto object-contain shrink-0"
              />
              <span className="font-bold text-slate-900 text-xs tracking-tight truncate">
                Audience Portal
              </span>
            </div>
          )}
          <button
            type="button"
            onClick={onToggleCollapse}
            className={`text-slate-400 hover:text-slate-700 p-1.5 rounded hover:bg-slate-100 text-xs font-mono transition-colors ${
              isCollapsed ? 'mx-auto' : ''
            }`}
            title={isCollapsed ? 'Expand sidebar' : 'Collapse sidebar'}
          >
            {isCollapsed ? '>>' : '<<'}
          </button>
        </div>

        {/* Navigation list */}
        <nav className="p-2 space-y-1">
          {navItems.map((item) => {
            const isActive = currentTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => onSelectTab(item.id)}
                className={`w-full flex items-center justify-between px-3 py-2.5 rounded text-sm transition-all ${
                  isActive
                    ? 'bg-red-50 text-[#CC0000] border-l-4 border-[#CC0000] font-bold'
                    : 'text-slate-600 hover:bg-slate-50 hover:text-slate-900 font-medium'
                }`}
              >
                <div className="flex items-center space-x-2.5 truncate">
                  <span
                    className={`text-xs font-mono uppercase shrink-0 ${
                      isActive ? 'text-[#CC0000] font-bold' : 'text-slate-400'
                    }`}
                  >
                    {item.prefix}
                  </span>
                  {!isCollapsed && <span className="truncate">{item.label}</span>}
                </div>
                {!isCollapsed && item.badge && (
                  <span className="text-[10px] font-semibold bg-slate-100 text-slate-600 px-1.5 py-0.5 rounded">
                    {item.badge}
                  </span>
                )}
              </button>
            );
          })}
        </nav>
      </div>

      {/* User profile footer */}
      <div className="p-3 border-t border-slate-100">
        <div className="flex items-center space-x-3">
          <div className="w-8 h-8 rounded-full bg-slate-800 text-white font-semibold text-xs flex items-center justify-center shrink-0">
            AM
          </div>
          {!isCollapsed && (
            <div className="truncate text-left leading-tight">
              <span className="text-xs font-semibold text-slate-800 block truncate">
                Audience Manager
              </span>
              <span className="text-[10px] text-slate-400 block truncate">
                Staples B2B Media
              </span>
            </div>
          )}
        </div>
      </div>
    </aside>
  );
};
