import React, { useState } from 'react';
import { AudienceFlags, AudienceRequest, RefreshFrequency } from '../../types/audience';
import { REFRESH_FREQUENCY_OPTIONS } from '../../data/filterSchema';

interface Step3Props {
  data: AudienceRequest;
  onChange: (updated: Partial<AudienceRequest>) => void;
}

export const Step3_Scheduling: React.FC<Step3Props> = ({ data, onChange }) => {
  const [showAdvanced, setShowAdvanced] = useState(false);
  const [filenameMode, setFilenameMode] = useState<'taxonomy' | 'exact'>(
    data.file_name?.exact ? 'exact' : 'taxonomy'
  );

  const updateFlags = (patch: Partial<AudienceFlags>) => {
    onChange({
      flags: {
        ...data.flags,
        ...patch,
      },
    });
  };

  return (
    <div className="space-y-6">
      {/* Scheduling and Refresh Cadence */}
      <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-4">
        <div>
          <h4 className="text-xs font-bold uppercase tracking-wider text-slate-800">
            Databricks Execution & Refresh Cadence
          </h4>
          <p className="text-[11px] text-slate-500 mt-0.5">
            Configure automated run schedule and flight persistence
          </p>
        </div>

        <div className="grid grid-cols-2 gap-4">
          {/* Active status */}
          <div className="bg-slate-50 border border-slate-200 rounded-lg p-3.5 space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold text-slate-800">Active Status</span>
              <span className="text-[10px] font-mono text-slate-500">flags.active</span>
            </div>
            <p className="text-[11px] text-slate-500">Controls if scheduled Databricks job evaluates this row</p>
            <div className="flex space-x-2 pt-1">
              <button
                type="button"
                onClick={() => updateFlags({ active: 'Y' })}
                className={`text-xs px-3.5 py-1.5 rounded font-bold border transition-colors ${
                  data.flags.active === 'Y'
                    ? 'bg-emerald-600 border-emerald-600 text-white'
                    : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-100'
                }`}
              >
                Active (Y)
              </button>
              <button
                type="button"
                onClick={() => updateFlags({ active: 'N' })}
                className={`text-xs px-3.5 py-1.5 rounded font-bold border transition-colors ${
                  data.flags.active === 'N'
                    ? 'bg-slate-700 border-slate-700 text-white'
                    : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-100'
                }`}
              >
                Paused (N)
              </button>
            </div>
          </div>

          {/* Automatic refresh */}
          <div className="bg-slate-50 border border-slate-200 rounded-lg p-3.5 space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold text-slate-800">Refresh Cadence</span>
              <span className="text-[10px] font-mono text-slate-500">flags.automatic_refresh</span>
            </div>
            <p className="text-[11px] text-slate-500">Recurring periodic refresh vs one-time ad-hoc flight</p>
            <div className="flex space-x-2 pt-1">
              <button
                type="button"
                onClick={() => updateFlags({ automatic_refresh: 'Y', onetime: 'N' })}
                className={`text-xs px-3.5 py-1.5 rounded font-bold border transition-colors ${
                  data.flags.automatic_refresh === 'Y'
                    ? 'bg-[#CC0000] border-[#CC0000] text-white'
                    : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-100'
                }`}
              >
                Recurring (Y)
              </button>
              <button
                type="button"
                onClick={() => updateFlags({ automatic_refresh: 'N', onetime: 'Y' })}
                className={`text-xs px-3.5 py-1.5 rounded font-bold border transition-colors ${
                  data.flags.automatic_refresh === 'N'
                    ? 'bg-slate-700 border-slate-700 text-white'
                    : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-100'
                }`}
              >
                One-time (N)
              </button>
            </div>
          </div>
        </div>

        {/* Refresh frequency */}
        {data.flags.automatic_refresh === 'Y' && (
          <div className="pt-3 border-t border-slate-200">
            <label className="text-xs font-semibold text-slate-800 block mb-1.5">
              Scheduled Frequency
            </label>
            <div className="grid grid-cols-6 gap-2">
              {REFRESH_FREQUENCY_OPTIONS.map((opt) => (
                <button
                  key={opt.value}
                  type="button"
                  onClick={() => updateFlags({ refresh_frequency: opt.value as RefreshFrequency })}
                  className={`text-xs py-1.5 px-2 rounded border font-medium text-center transition-colors ${
                    data.flags.refresh_frequency === opt.value
                      ? 'bg-slate-900 border-slate-900 text-white'
                      : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>
        )}
      </div>

      {/* Advanced Parameters & Taxonomy Filenames Accordion */}
      <div className="border border-slate-200 rounded-lg overflow-hidden bg-white shadow-sm">
        <button
          type="button"
          onClick={() => setShowAdvanced(!showAdvanced)}
          className="w-full flex items-center justify-between p-4 bg-slate-50 hover:bg-slate-100 transition-colors text-left"
        >
          <div>
            <span className="text-xs font-bold text-slate-900 uppercase tracking-wide block">
              Advanced Strategy Parameters & File Overrides
            </span>
            <span className="text-[11px] text-slate-500">
              max_emails caps, vendor exclude lookback windows, and LiveRamp CSV filenames
            </span>
          </div>
          <span className="text-xs font-mono font-bold text-slate-600 bg-white border border-slate-200 px-2 py-1 rounded">
            {showAdvanced ? 'Collapse [-]' : 'Expand [+]'}
          </span>
        </button>

        {showAdvanced && (
          <div className="p-5 space-y-5 border-t border-slate-200">
            {/* Parameters */}
            <div className="grid grid-cols-2 gap-4">
              <div className="bg-slate-50 border border-slate-200 p-3 rounded-lg">
                <label className="text-xs font-bold text-slate-800 block mb-1">
                  Max Emails Per Account (params.max_emails)
                </label>
                <input
                  type="number"
                  value={data.params?.max_emails || 999}
                  onChange={(e) =>
                    onChange({
                      params: { ...data.params, max_emails: Number(e.target.value) },
                    })
                  }
                  className="w-full text-xs font-semibold border border-slate-300 rounded p-2 text-slate-900 bg-white"
                />
                <span className="text-[10px] text-slate-500 mt-1 block">
                  Cap marketable emails per master customer ID (default: 999)
                </span>
              </div>

              <div className="bg-slate-50 border border-slate-200 p-3 rounded-lg">
                <label className="text-xs font-bold text-slate-800 block mb-1">
                  Vendor Exclude Lookback (Months)
                </label>
                <input
                  type="number"
                  value={data.params?.vendor_exclude_lookback_months || ''}
                  onChange={(e) =>
                    onChange({
                      params: {
                        ...data.params,
                        vendor_exclude_lookback_months: e.target.value ? Number(e.target.value) : undefined,
                      },
                    })
                  }
                  placeholder="Defaults to audience lookback"
                  className="w-full text-xs font-semibold border border-slate-300 rounded p-2 text-slate-900 bg-white"
                />
                <span className="text-[10px] text-slate-500 mt-1 block">
                  Window for customer-level NOT EXISTS vendor purchase check
                </span>
              </div>
            </div>

            {/* LiveRamp Output Filename Overrides */}
            <div className="pt-3 border-t border-slate-200 space-y-3">
              <div className="flex items-center justify-between">
                <div>
                  <span className="text-xs font-bold text-slate-800 uppercase tracking-wide block">
                    LiveRamp Output Filename (file_name)
                  </span>
                  <span className="text-[11px] text-slate-500">
                    Auto-derived by default. Choose token overrides or an exact custom filename.
                  </span>
                </div>

                <div className="flex items-center space-x-1 bg-slate-100 p-0.5 rounded border border-slate-200 text-xs">
                  <button
                    type="button"
                    onClick={() => {
                      setFilenameMode('taxonomy');
                      if (data.file_name?.exact) {
                        onChange({ file_name: { vendor: data.file_name.vendor, brand: data.file_name.brand, tactic: data.file_name.tactic } });
                      }
                    }}
                    className={`px-2.5 py-1 rounded text-[11px] font-semibold transition-colors ${
                      filenameMode === 'taxonomy' ? 'bg-white shadow-xs text-slate-900' : 'text-slate-600'
                    }`}
                  >
                    Taxonomy Tokens
                  </button>
                  <button
                    type="button"
                    onClick={() => setFilenameMode('exact')}
                    className={`px-2.5 py-1 rounded text-[11px] font-semibold transition-colors ${
                      filenameMode === 'exact' ? 'bg-white shadow-xs text-slate-900' : 'text-slate-600'
                    }`}
                  >
                    Exact Filename
                  </button>
                </div>
              </div>

              {filenameMode === 'exact' ? (
                <div>
                  <label className="text-xs font-semibold text-slate-700 block mb-1">
                    file_name.exact
                  </label>
                  <input
                    type="text"
                    value={data.file_name?.exact || ''}
                    onChange={(e) =>
                      onChange({
                        file_name: { ...data.file_name, exact: e.target.value },
                      })
                    }
                    placeholder="e.g. smn_sa_hp_crm_custom_ink_and_toner_7_to_9_months_audience_list_Q3_2026.csv"
                    className="w-full text-xs font-mono border border-slate-300 rounded p-2 text-slate-900 bg-white"
                  />
                  <span className="text-[10px] text-slate-400 mt-1 block font-mono">
                    Must end with .csv. Directly controls the final SFTP export name.
                  </span>
                </div>
              ) : (
                <div className="grid grid-cols-3 gap-3">
                  <div>
                    <label className="text-xs text-slate-600 block mb-1">file_name.vendor</label>
                    <input
                      type="text"
                      value={data.file_name?.vendor || ''}
                      onChange={(e) =>
                        onChange({
                          file_name: { ...data.file_name, vendor: e.target.value, exact: undefined },
                        })
                      }
                      placeholder="e.g. 3M, NEWELL, P&G"
                      className="w-full text-xs border border-slate-300 rounded p-2 font-mono uppercase bg-white text-slate-900"
                    />
                  </div>
                  <div>
                    <label className="text-xs text-slate-600 block mb-1">file_name.brand</label>
                    <input
                      type="text"
                      value={data.file_name?.brand || ''}
                      onChange={(e) =>
                        onChange({
                          file_name: { ...data.file_name, brand: e.target.value, exact: undefined },
                        })
                      }
                      placeholder="e.g. HEALTHCARE, WIPES"
                      className="w-full text-xs border border-slate-300 rounded p-2 font-mono uppercase bg-white text-slate-900"
                    />
                  </div>
                  <div>
                    <label className="text-xs text-slate-600 block mb-1">file_name.tactic</label>
                    <input
                      type="text"
                      value={data.file_name?.tactic || ''}
                      onChange={(e) =>
                        onChange({
                          file_name: { ...data.file_name, tactic: e.target.value, exact: undefined },
                        })
                      }
                      placeholder="e.g. CUSTOM, NONBUYER"
                      className="w-full text-xs border border-slate-300 rounded p-2 font-mono uppercase bg-white text-slate-900"
                    />
                  </div>
                </div>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
