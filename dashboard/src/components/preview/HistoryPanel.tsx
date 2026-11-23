import React from 'react';

export const HistoryPanel: React.FC = () => {
  const historyEntries = [
    {
      name: 'New-And-Young-JanSan-Shoppers',
      type: 'new_and_young',
      channel: 'SA',
      timestamp: '2026-11-10 04:12 UTC',
      status: 'SUCCESS',
      contacts: '22,410',
    },
    {
      name: 'Canon-Ink-Toner-Lapsed-Purchasers',
      type: 'lapsed',
      channel: 'SA',
      timestamp: '2026-11-08 09:30 UTC',
      status: 'SUCCESS',
      contacts: '48,150',
    },
    {
      name: 'Facilities-Decision-Makers',
      type: 'vertical_market',
      channel: 'SA',
      timestamp: '2026-11-06 14:05 UTC',
      status: 'SUCCESS',
      contacts: '104,580',
    },
    {
      name: 'KCP-Non-Buyers',
      type: 'active_purchasers',
      channel: 'BOTH',
      timestamp: '2026-11-04 18:22 UTC',
      status: 'WARNING',
      contacts: '12,900',
    },
    {
      name: 'Healthcare-Customers-Sampling-3M',
      type: 'master_customer',
      channel: 'SA',
      timestamp: '2026-11-01 02:40 UTC',
      status: 'SUCCESS',
      contacts: '8,420',
    },
  ];

  return (
    <div className="bg-white border border-slate-200 rounded-lg p-5 shadow-sm space-y-4">
      <div className="flex items-center justify-between">
        <div>
          <h4 className="text-xs font-bold uppercase tracking-wider text-slate-800">
            Recent Databricks Automation Runs
          </h4>
          <span className="text-[11px] text-slate-500">LiveRamp SFTP audit history</span>
        </div>
        <span className="text-[10px] font-mono text-slate-400">Total: 5</span>
      </div>

      <div className="divide-y divide-slate-100 text-xs">
        {historyEntries.map((row, idx) => (
          <div key={idx} className="py-2.5 flex items-center justify-between">
            <div className="space-y-0.5 truncate max-w-[65%]">
              <span className="font-semibold text-slate-900 block truncate">{row.name}</span>
              <div className="flex items-center space-x-2 text-[10px] font-mono text-slate-500">
                <span>{row.type}</span>
                <span>•</span>
                <span>{row.channel}</span>
                <span>•</span>
                <span>{row.contacts} contacts</span>
              </div>
            </div>

            <div className="text-right space-y-1">
              <span
                className={`text-[10px] font-mono font-bold px-1.5 py-0.5 rounded ${
                  row.status === 'SUCCESS'
                    ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                    : 'bg-amber-50 text-amber-700 border border-amber-200'
                }`}
              >
                {row.status}
              </span>
              <span className="text-[10px] text-slate-400 block font-mono">{row.timestamp}</span>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
};

