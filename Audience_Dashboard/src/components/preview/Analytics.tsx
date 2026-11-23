import React, { useState } from 'react';

export const Analytics: React.FC = () => {
  const [timeframe, setTimeframe] = useState('30 days');
  const [isEditing, setIsEditing] = useState(false);

  // Editable mock metrics
  const [metrics, setMetrics] = useState({
    audiencesGenerated: 42,
    totalVolume: '184.2K',
    matchRate: '76.4%',
    qualityScore: '94/100',
    processedContacts: '184.2K',
  });

  // Mock bar chart data
  const chartBars = [
    { label: 'W1', value: 35 },
    { label: 'W2', value: 48 },
    { label: 'W3', value: 65 },
    { label: 'W4', value: 50 },
    { label: 'W5', value: 72 },
    { label: 'W6', value: 85 },
    { label: 'W7', value: 60 },
    { label: 'W8', value: 94 },
  ];

  return (
    <div className="bg-white border border-slate-200 rounded-lg p-5 shadow-sm space-y-4">
      {/* Header */}
      <div className="flex items-center justify-between">
        <div>
          <h4 className="text-xs font-bold uppercase tracking-wider text-slate-800">
            Audience Analytics
          </h4>
          <span className="text-[11px] text-slate-500">Live operational telemetry</span>
        </div>
        <div className="flex items-center space-x-2">
          <button
            type="button"
            onClick={() => setIsEditing(!isEditing)}
            className="text-[10px] font-mono px-2 py-1 rounded border border-slate-200 hover:bg-slate-50 text-slate-600"
          >
            {isEditing ? 'Save Metrics' : 'Edit Metrics'}
          </button>
          <select
            value={timeframe}
            onChange={(e) => setTimeframe(e.target.value)}
            className="text-xs border border-slate-300 rounded px-2.5 py-1 font-medium bg-white text-slate-800"
          >
            <option value="7 days">7 days</option>
            <option value="30 days">30 days</option>
            <option value="90 days">90 days</option>
            <option value="Quarter">Quarter to date</option>
          </select>
        </div>
      </div>

      {/* 4 Cards Grid */}
      <div className="grid grid-cols-3 gap-3">
        {/* Card 1 */}
        <div className="bg-slate-50 border border-slate-200 rounded-lg p-3">
          <div className="text-[11px] font-semibold text-slate-500">Audiences Generated</div>
          {isEditing ? (
            <input
              type="number"
              value={metrics.audiencesGenerated}
              onChange={(e) =>
                setMetrics({ ...metrics, audiencesGenerated: Number(e.target.value) })
              }
              className="text-lg font-bold text-slate-900 w-full bg-white border border-slate-300 rounded px-1.5 py-0.5 mt-1"
            />
          ) : (
            <div className="text-xl font-black text-slate-900 mt-0.5">
              {metrics.audiencesGenerated}
            </div>
          )}
          <div className="flex items-center space-x-1.5 mt-1 text-[10px] font-mono">
            <span className="text-slate-600 font-semibold">{metrics.totalVolume}</span>
            <span className="text-emerald-700 font-bold bg-emerald-50 px-1 rounded">▲ 1.8%</span>
          </div>
        </div>

        {/* Card 2 */}
        <div className="bg-slate-50 border border-slate-200 rounded-lg p-3">
          <div className="text-[11px] font-semibold text-slate-500">Match Rate</div>
          {isEditing ? (
            <input
              type="text"
              value={metrics.matchRate}
              onChange={(e) => setMetrics({ ...metrics, matchRate: e.target.value })}
              className="text-lg font-bold text-slate-900 w-full bg-white border border-slate-300 rounded px-1.5 py-0.5 mt-1 font-mono"
            />
          ) : (
            <div className="text-xl font-black text-slate-900 mt-0.5">
              {metrics.matchRate}
            </div>
          )}
          <div className="flex items-center space-x-1.5 mt-1 text-[10px] font-mono">
            <span className="text-emerald-700 font-bold bg-emerald-50 px-1 rounded">▲ 4.2%</span>
            <span className="text-slate-400">vs target</span>
          </div>
        </div>

        {/* Card 3 */}
        <div className="bg-slate-50 border border-slate-200 rounded-lg p-3">
          <div className="text-[11px] font-semibold text-slate-500">Quality Score</div>
          {isEditing ? (
            <input
              type="text"
              value={metrics.qualityScore}
              onChange={(e) => setMetrics({ ...metrics, qualityScore: e.target.value })}
              className="text-lg font-bold text-slate-900 w-full bg-white border border-slate-300 rounded px-1.5 py-0.5 mt-1 font-mono"
            />
          ) : (
            <div className="text-xl font-black text-slate-900 mt-0.5">
              {metrics.qualityScore}
            </div>
          )}
          <div className="text-[10px] font-bold text-emerald-700 mt-1 uppercase tracking-wide">
            Excellent
          </div>
        </div>
      </div>

      {/* Bar Chart Section */}
      <div className="pt-2 border-t border-slate-100">
        <div className="flex justify-between items-center mb-2">
          <span className="text-[11px] font-bold uppercase tracking-wider text-slate-700">
            Audiences Processed Volume (Trailing 8 Weeks)
          </span>
          <span className="text-[10px] font-mono text-slate-400">Unit: Thousands</span>
        </div>

        {/* CSS Bar Chart */}
        <div className="h-28 flex items-end justify-between space-x-2 pt-2 px-2 bg-slate-50/70 border border-slate-200 rounded-lg">
          {chartBars.map((bar, idx) => (
            <div key={idx} className="flex-1 flex flex-col items-center group">
              <div
                style={{ height: `${bar.value}%` }}
                className="w-full bg-[#CC0000] rounded-t transition-all group-hover:bg-red-700"
                title={`${bar.label}: ${bar.value}k processed`}
              />
              <span className="text-[9px] font-mono text-slate-500 mt-1 block">
                {bar.label}
              </span>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
};

