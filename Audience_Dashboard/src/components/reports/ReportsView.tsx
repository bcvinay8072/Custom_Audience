import React, { useState } from 'react';

interface ReportParam {
  key: string;
  value: string;
  isDefault: boolean;
}

export const ReportsView: React.FC = () => {
  const [selectedReportType, setSelectedReportType] = useState<'iROAS' | 'overlap' | 'lift'>('iROAS');
  
  // Parameters matching Image 2
  const [params, setParams] = useState<ReportParam[]>([
    { key: 'banner', value: 'SA', isDefault: true },
    { key: 'channels', value: 'Programmatic Display,Sponsored Products', isDefault: false },
    { key: 'end_date', value: '2026-04-01', isDefault: true },
    { key: 'start_date', value: '2026-06-30', isDefault: true },
    { key: 'vendors', value: 'RECKITT BENCKISER, LLC', isDefault: true },
  ]);

  const [editingKey, setEditingKey] = useState<string | null>(null);
  const [editValue, setEditValue] = useState<string>('');

  // New parameter row inputs
  const [newKey, setNewKey] = useState('');
  const [newValue, setNewValue] = useState('');
  const [isJsonMode, setIsJsonMode] = useState(false);

  // Execution state
  const [isExecuting, setIsExecuting] = useState(false);
  const [executionResult, setExecutionResult] = useState<string | null>(null);

  const handleStartEdit = (param: ReportParam) => {
    setEditingKey(param.key);
    setEditValue(param.value);
  };

  const handleSaveEdit = (key: string) => {
    setParams((prev) =>
      prev.map((p) => (p.key === key ? { ...p, value: editValue, isDefault: false } : p))
    );
    setEditingKey(null);
  };

  const handleAddParam = () => {
    if (!newKey.trim()) return;
    setParams((prev) => [...prev, { key: newKey.trim(), value: newValue.trim(), isDefault: false }]);
    setNewKey('');
    setNewValue('');
  };

  const handleDeleteParam = (keyToDelete: string) => {
    setParams((prev) => prev.filter((p) => p.key !== keyToDelete));
  };

  const handleRunReport = () => {
    setIsExecuting(true);
    setExecutionResult(null);

    setTimeout(() => {
      setIsExecuting(false);
      setExecutionResult(
        `Job iROAS_ANALYSIS_${Date.now().toString().slice(-6)} submitted to Databricks cluster for banner ${
          params.find((p) => p.key === 'banner')?.value || 'SA'
        } and vendor ${params.find((p) => p.key === 'vendors')?.value || 'RECKITT BENCKISER, LLC'}.`
      );
    }, 1500);
  };

  const handleResetDefaults = () => {
    setParams([
      { key: 'banner', value: 'SA', isDefault: true },
      { key: 'channels', value: 'Programmatic Display,Sponsored Products', isDefault: false },
      { key: 'end_date', value: '2026-04-01', isDefault: true },
      { key: 'start_date', value: '2026-06-30', isDefault: true },
      { key: 'vendors', value: 'RECKITT BENCKISER, LLC', isDefault: true },
    ]);
    setExecutionResult(null);
  };

  return (
    <div className="space-y-5">
      {/* Top Selector Card */}
      <div className="bg-white border border-slate-200 rounded-xl p-5 shadow-xs space-y-3">
        <div className="flex items-center justify-between">
          <div>
            <h3 className="text-sm font-bold text-slate-900 tracking-tight">
              Campaign & Performance Reports
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Select analytical framework and configure job execution parameters
            </p>
          </div>
          <span className="text-[11px] font-mono bg-red-50 text-[#CC0000] border border-red-200 px-2 py-0.5 rounded font-semibold">
            Staples Media Network
          </span>
        </div>

        {/* First field: Dropdown for Report Type */}
        <div className="pt-1">
          <label className="text-xs font-bold uppercase tracking-wider text-slate-700 block mb-1.5">
            Select Report Type
          </label>
          <div className="relative">
            <select
              value={selectedReportType}
              onChange={(e) => setSelectedReportType(e.target.value as typeof selectedReportType)}
              className="w-full sm:w-80 text-xs font-semibold border border-slate-300 rounded-lg p-2.5 bg-white text-slate-900 focus:border-[#CC0000] focus:ring-1 focus:ring-[#CC0000] shadow-xs"
            >
              <option value="iROAS">iROAS (Incremental Return on Ad Spend)</option>
              <option value="overlap">Audience Overlap & Reach Analysis</option>
              <option value="lift">Campaign Performance & Conversion Lift</option>
            </select>
          </div>
        </div>
      </div>

      {/* Execution Alert Banner */}
      {executionResult && (
        <div className="bg-emerald-600 text-white p-4 rounded-xl shadow-md text-xs font-semibold flex items-center justify-between animate-fadeIn">
          <div className="flex items-center space-x-2">
            <span className="w-2 h-2 rounded-full bg-white animate-ping" />
            <span>{executionResult}</span>
          </div>
          <button
            type="button"
            onClick={() => setExecutionResult(null)}
            className="bg-emerald-700 hover:bg-emerald-800 px-2.5 py-1 rounded text-white text-[11px] font-bold"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* iROAS Form — Staples Themed with Compute Section REMOVED */}
      {selectedReportType === 'iROAS' ? (
        <div className="bg-white border border-slate-200 rounded-xl p-6 shadow-xs space-y-6">
          {/* Parameters Section Header */}
          <div className="border-b border-slate-100 pb-4">
            <div className="flex items-center space-x-2.5">
              <span className="w-2.5 h-2.5 rounded-full bg-[#CC0000]" />
              <h2 className="text-base sm:text-lg font-bold text-slate-900 tracking-tight">
                Parameters
              </h2>
            </div>
            <p className="text-xs text-slate-500 mt-1 leading-relaxed">
              Override job parameters for this run. Any parameters that are not overridden here will have their default values.{' '}
              <a href="#learn-more-params" className="text-[#CC0000] hover:underline font-semibold">
                Learn More
              </a>
            </p>
          </div>

          {/* Parameters Table Header */}
          <div className="grid grid-cols-12 text-xs font-bold text-slate-500 pb-2 border-b border-slate-200 uppercase tracking-wider">
            <div className="col-span-4">Key</div>
            <div className="col-span-8">Value</div>
          </div>

          {/* Parameter Rows */}
          <div className="divide-y divide-slate-100">
            {params.map((p) => {
              const isEditing = editingKey === p.key;

              return (
                <div
                  key={p.key}
                  className="grid grid-cols-12 items-center text-xs py-3 hover:bg-slate-50/70 px-2 rounded-lg transition-colors"
                >
                  {/* Key */}
                  <div className="col-span-4 font-mono font-semibold text-slate-800">
                    {p.key}
                  </div>

                  {/* Value */}
                  <div className="col-span-8 flex items-center justify-between pr-1">
                    {isEditing ? (
                      <div className="flex items-center space-x-2 flex-1 mr-3">
                        <input
                          type="text"
                          value={editValue}
                          onChange={(e) => setEditValue(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') handleSaveEdit(p.key);
                            if (e.key === 'Escape') setEditingKey(null);
                          }}
                          className="bg-white border border-[#CC0000] ring-1 ring-[#CC0000] rounded-md px-2.5 py-1 text-xs text-slate-900 flex-1 font-mono focus:outline-none"
                          autoFocus
                        />
                        <button
                          type="button"
                          onClick={() => handleSaveEdit(p.key)}
                          className="bg-[#CC0000] hover:bg-red-700 text-white px-2.5 py-1 rounded text-[11px] font-bold shadow-xs"
                        >
                          Save
                        </button>
                        <button
                          type="button"
                          onClick={() => setEditingKey(null)}
                          className="text-slate-500 hover:text-slate-800 text-[11px] px-1 font-medium"
                        >
                          Cancel
                        </button>
                      </div>
                    ) : (
                      <span className="font-mono text-slate-800">
                        {p.value}{' '}
                        {p.isDefault && (
                          <span className="text-slate-400 font-sans text-[11px]">(default)</span>
                        )}
                      </span>
                    )}

                    {/* Edit Pencil Icon */}
                    {!isEditing && (
                      <button
                        type="button"
                        onClick={() => handleStartEdit(p)}
                        className="text-slate-400 hover:text-[#CC0000] p-1.5 rounded hover:bg-red-50 transition-colors"
                        title={`Edit ${p.key}`}
                      >
                        <svg className="w-3.5 h-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                          <path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7" />
                          <path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z" />
                        </svg>
                      </button>
                    )}
                  </div>
                </div>
              );
            })}

            {/* Dynamic Add Row */}
            <div className="grid grid-cols-12 gap-3 items-center pt-4">
              <div className="col-span-5">
                <input
                  type="text"
                  value={newKey}
                  onChange={(e) => setNewKey(e.target.value)}
                  placeholder="Parameter key"
                  className="w-full bg-white border border-slate-300 rounded-lg p-2 text-xs text-slate-900 placeholder-slate-400 font-mono focus:border-[#CC0000] focus:ring-1 focus:ring-[#CC0000] focus:outline-none"
                />
              </div>
              <div className="col-span-5">
                <input
                  type="text"
                  value={newValue}
                  onChange={(e) => setNewValue(e.target.value)}
                  placeholder="Parameter value"
                  className="w-full bg-white border border-slate-300 rounded-lg p-2 text-xs text-slate-900 placeholder-slate-400 font-mono focus:border-[#CC0000] focus:ring-1 focus:ring-[#CC0000] focus:outline-none"
                />
              </div>
              <div className="col-span-2 flex items-center space-x-1.5">
                <button
                  type="button"
                  onClick={() => setIsJsonMode(!isJsonMode)}
                  className={`p-2 rounded-lg border text-xs font-mono font-bold transition-colors ${
                    isJsonMode
                      ? 'bg-red-50 border-[#CC0000] text-[#CC0000]'
                      : 'bg-slate-50 border-slate-300 text-slate-600 hover:border-slate-400'
                  }`}
                  title="Toggle JSON format"
                >
                  &#123;&#125;
                </button>
                <button
                  type="button"
                  onClick={handleAddParam}
                  disabled={!newKey.trim()}
                  className="bg-[#CC0000] hover:bg-red-700 disabled:bg-slate-200 disabled:text-slate-400 text-white text-xs font-bold px-3 py-2 rounded-lg transition-colors shadow-xs"
                  title="Add Parameter"
                >
                  +
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setNewKey('');
                    setNewValue('');
                  }}
                  className="p-2 text-slate-400 hover:text-red-600 rounded-lg hover:bg-red-50 transition-colors"
                  title="Clear"
                >
                  <svg className="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                    <polyline points="3 6 5 6 21 6" />
                    <path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2" />
                  </svg>
                </button>
              </div>
            </div>
          </div>

          {/* Action Footer */}
          <div className="pt-4 flex items-center justify-between border-t border-slate-200">
            <button
              type="button"
              onClick={handleResetDefaults}
              className="text-xs font-semibold text-slate-500 hover:text-slate-900 transition-colors"
            >
              Reset to Defaults
            </button>

            <div className="flex items-center space-x-3">
              <button
                type="button"
                onClick={handleRunReport}
                disabled={isExecuting}
                className="bg-[#CC0000] hover:bg-red-700 disabled:bg-red-300 text-white text-xs font-bold px-6 py-2.5 rounded-lg shadow-sm transition-all flex items-center space-x-2"
              >
                {isExecuting ? (
                  <>
                    <span className="w-2.5 h-2.5 rounded-full bg-white animate-ping" />
                    <span>Executing iROAS Job...</span>
                  </>
                ) : (
                  <>
                    <span>Run iROAS Job</span>
                    <span>&gt;</span>
                  </>
                )}
              </button>
            </div>
          </div>
        </div>
      ) : selectedReportType === 'overlap' ? (
        /* Audience Overlap Analysis Form */
        <div className="bg-white border border-slate-200 rounded-xl p-6 shadow-xs space-y-5">
          <div>
            <h4 className="text-sm font-bold text-slate-900">Audience Overlap & Reach Configuration</h4>
            <p className="text-xs text-slate-500 mt-0.5">
              Compare overlap between target customer segments and calculate net reach
            </p>
          </div>

          <div className="grid grid-cols-2 gap-4">
            <div>
              <label className="text-xs font-bold uppercase tracking-wider text-slate-700 block mb-1">
                Base Audience
              </label>
              <select className="w-full text-xs border border-slate-300 rounded-lg p-2.5 bg-white text-slate-900 font-medium">
                <option>New-And-Young-JanSan-Shoppers (SA)</option>
                <option>Canon-Ink-Toner-Lapsed-Purchasers (SA)</option>
                <option>Planners-Calendars-Lapsed-Purchasers (BOTH)</option>
              </select>
            </div>
            <div>
              <label className="text-xs font-bold uppercase tracking-wider text-slate-700 block mb-1">
                Comparison Audience
              </label>
              <select className="w-full text-xs border border-slate-300 rounded-lg p-2.5 bg-white text-slate-900 font-medium">
                <option>Facilities-Decision-Makers (SA)</option>
                <option>KCP-Non-Buyers (BOTH)</option>
                <option>Healthcare-Customers-Sampling-3M (SA)</option>
              </select>
            </div>
          </div>

          <button
            type="button"
            className="bg-[#CC0000] hover:bg-red-700 text-white text-xs font-bold px-5 py-2.5 rounded-lg transition-colors shadow-xs"
          >
            Calculate Overlap Matrix
          </button>
        </div>
      ) : (
        /* Lift Analysis Form */
        <div className="bg-white border border-slate-200 rounded-xl p-6 shadow-xs space-y-5">
          <div>
            <h4 className="text-sm font-bold text-slate-900">Campaign Attribution & Lift Analysis</h4>
            <p className="text-xs text-slate-500 mt-0.5">
              Measure incremental sales lift and conversion rate comparison across test vs control groups
            </p>
          </div>

          <div className="grid grid-cols-3 gap-4">
            <div>
              <label className="text-xs font-bold uppercase tracking-wider text-slate-700 block mb-1">
                Attribution Window
              </label>
              <input
                type="text"
                defaultValue="30 days"
                className="w-full text-xs border border-slate-300 rounded-lg p-2.5 bg-white text-slate-900 font-medium"
              />
            </div>
            <div>
              <label className="text-xs font-bold uppercase tracking-wider text-slate-700 block mb-1">
                Control Group Split
              </label>
              <input
                type="text"
                defaultValue="10% Holdout"
                className="w-full text-xs border border-slate-300 rounded-lg p-2.5 bg-white text-slate-900 font-medium"
              />
            </div>
            <div>
              <label className="text-xs font-bold uppercase tracking-wider text-slate-700 block mb-1">
                Metric
              </label>
              <select className="w-full text-xs border border-slate-300 rounded-lg p-2.5 bg-white text-slate-900 font-medium">
                <option>Gross Margin Lift</option>
                <option>Incremental Revenue ($)</option>
                <option>Order Frequency</option>
              </select>
            </div>
          </div>

          <button
            type="button"
            className="bg-[#CC0000] hover:bg-red-700 text-white text-xs font-bold px-5 py-2.5 rounded-lg transition-colors shadow-xs"
          >
            Run Lift Evaluation
          </button>
        </div>
      )}
    </div>
  );
};
