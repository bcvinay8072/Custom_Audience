import React, { useState } from 'react';
import { AudienceFilters, FilterOption, FilterValue } from '../../types/audience';
import { FILTER_OPTIONS, VERTICAL_MARKET_OPTIONS } from '../../data/filterSchema';

interface FilterBuilderProps {
  filters: AudienceFilters;
  onChange: (filters: AudienceFilters) => void;
  requiredKeys?: (keyof AudienceFilters)[];
}

export const FilterBuilder: React.FC<FilterBuilderProps> = ({
  filters,
  onChange,
  requiredKeys = [],
}) => {
  const [isAddMenuOpen, setIsAddMenuOpen] = useState(false);
  const [filterSearch, setFilterSearch] = useState('');

  // Active filters currently in state
  const activeKeys = Object.keys(filters) as (keyof AudienceFilters)[];

  // Helper to add a filter
  const addFilter = (opt: FilterOption) => {
    setIsAddMenuOpen(false);
    if (activeKeys.includes(opt.key)) return;

    const updated = { ...filters } as Record<string, unknown>;
    if (opt.inputType === 'toggle') {
      updated[opt.key] = { value: 'Y' };
    } else if (opt.inputType === 'multi-select') {
      updated[opt.key] = { values: [] };
    } else if (opt.inputType === 'textarea' || opt.inputType === 'text') {
      if (opt.key === 'sku' || opt.key === 'master_customer_num') {
        updated[opt.key] = '';
      } else {
        updated[opt.key] = { value: '' };
      }
    }
    onChange(updated as AudienceFilters);
  };

  const removeFilter = (key: keyof AudienceFilters) => {
    if (requiredKeys.includes(key)) return;
    const updated = { ...filters };
    delete updated[key];
    onChange(updated);
  };

  const updateFilterValue = (key: keyof AudienceFilters, val: unknown) => {
    const updated = { ...filters } as Record<string, unknown>;
    if (typeof val === 'string' && (key === 'sku' || key === 'master_customer_num')) {
      updated[key] = val;
    } else if (key === 'decision_maker') {
      updated[key] = val === 'Y' ? 'Y' : 'N';
    } else if (key === 'decision_maker_areas') {
      updated[key] = val as string[];
    } else {
      updated[key] = val as FilterValue;
    }
    onChange(updated as AudienceFilters);
  };

  const availableOptions = FILTER_OPTIONS.filter((opt) => !activeKeys.includes(opt.key));
  const filteredAvailableOptions = availableOptions.filter(
    (opt) =>
      opt.label.toLowerCase().includes(filterSearch.toLowerCase()) ||
      opt.category.toLowerCase().includes(filterSearch.toLowerCase())
  );

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <div>
          <h3 className="text-xs font-bold uppercase tracking-wider text-slate-800">
            Active Audience Filters ({activeKeys.length})
          </h3>
          <p className="text-xs text-slate-500 mt-0.5">
            Configure product boundaries, firmographics, and exclusions
          </p>
        </div>

        {/* Add Filter Dropdown Toggle */}
        <div className="relative">
          <button
            type="button"
            onClick={() => setIsAddMenuOpen(!isAddMenuOpen)}
            className="text-xs font-semibold bg-white border border-slate-300 hover:border-slate-400 text-slate-700 px-3 py-1.5 rounded shadow-sm flex items-center space-x-1.5 transition-colors"
          >
            <span>+ Add Filter Criteria</span>
          </button>

          {isAddMenuOpen && (
            <div className="absolute right-0 mt-2 w-72 bg-white rounded-lg shadow-xl border border-slate-200 z-50 overflow-hidden">
              <div className="p-2 border-b border-slate-100 bg-slate-50">
                <input
                  type="text"
                  placeholder="Search filters..."
                  value={filterSearch}
                  onChange={(e) => setFilterSearch(e.target.value)}
                  className="w-full text-xs border border-slate-200 rounded px-2.5 py-1.5 bg-white text-slate-800"
                  autoFocus
                />
              </div>

              <div className="max-h-64 overflow-y-auto p-1 divide-y divide-slate-100">
                {['Product', 'Customer', 'Exclusions', 'Decision Authority'].map((cat) => {
                  const itemsInCat = filteredAvailableOptions.filter((o) => o.category === cat);
                  if (itemsInCat.length === 0) return null;
                  return (
                    <div key={cat} className="py-1">
                      <div className="px-2 py-1 text-[10px] font-bold text-slate-400 uppercase tracking-wider">
                        {cat}
                      </div>
                      {itemsInCat.map((opt) => (
                        <button
                          key={opt.key}
                          type="button"
                          onClick={() => addFilter(opt)}
                          className="w-full text-left px-2 py-1.5 rounded hover:bg-slate-100 text-xs text-slate-700 font-medium flex items-center justify-between"
                        >
                          <span>{opt.label}</span>
                          <span className="text-[10px] text-slate-400 font-mono">+{opt.inputType}</span>
                        </button>
                      ))}
                    </div>
                  );
                })}
                {filteredAvailableOptions.length === 0 && (
                  <div className="p-3 text-center text-xs text-slate-400">
                    No matching filters available
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Render active filter cards */}
      <div className="space-y-3">
        {activeKeys.map((key) => {
          const opt = FILTER_OPTIONS.find((o) => o.key === key);
          const label = opt ? opt.label : String(key);
          const category = opt ? opt.category : 'Custom';
          const helperText = opt?.helperText;
          const isRequired = requiredKeys.includes(key);

          const currentValue = filters[key];

          return (
            <div
              key={key}
              className="bg-white border border-slate-200 rounded-lg p-3.5 shadow-sm space-y-2 transition-all hover:border-slate-300"
            >
              <div className="flex items-center justify-between">
                <div className="flex items-center space-x-2">
                  <span className="text-[10px] font-mono font-semibold bg-slate-100 text-slate-600 px-1.5 py-0.5 rounded uppercase">
                    {category}
                  </span>
                  <span className="text-xs font-bold text-slate-900">{label}</span>
                  {isRequired && (
                    <span className="text-[10px] text-[#CC0000] font-semibold bg-red-50 border border-red-200 px-1.5 py-0.2 rounded">
                      Required
                    </span>
                  )}
                </div>

                {!isRequired && (
                  <button
                    type="button"
                    onClick={() => removeFilter(key)}
                    className="text-xs text-slate-400 hover:text-rose-600 px-1 font-semibold"
                    title="Remove filter"
                  >
                    Remove
                  </button>
                )}
              </div>

              {helperText && <p className="text-[11px] text-slate-500">{helperText}</p>}

              {/* Input rendering according to type */}
              <div>
                {/* SKU or Master Customer Number Textarea or File */}
                {(key === 'sku' || key === 'master_customer_num') && (
                  <div className="space-y-2">
                    <div className="flex items-center space-x-2">
                      <button
                        type="button"
                        onClick={() => {
                          updateFilterValue(key, '');
                        }}
                        className={`text-[10px] font-semibold px-2 py-0.5 rounded border transition-colors ${
                          typeof currentValue !== 'object' || !(currentValue as FilterValue)?.file
                            ? 'bg-slate-900 text-white border-slate-900'
                            : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
                        }`}
                      >
                        Inline IDs / Text
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          const existing = typeof currentValue === 'string' && currentValue.endsWith('.txt') ? currentValue : 'name.txt';
                          updateFilterValue(key, { file: existing });
                        }}
                        className={`text-[10px] font-semibold px-2 py-0.5 rounded border transition-colors ${
                          typeof currentValue === 'object' && (currentValue as FilterValue)?.file !== undefined
                            ? 'bg-slate-900 text-white border-slate-900'
                            : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
                        }`}
                      >
                        File Reference (.txt)
                      </button>
                    </div>

                    {typeof currentValue === 'object' && (currentValue as FilterValue)?.file !== undefined ? (
                      <div className="space-y-1">
                        <div className="flex items-center space-x-2">
                          <span className="text-xs text-slate-500 font-mono font-semibold">file:</span>
                          <input
                            type="text"
                            value={(currentValue as FilterValue)?.file || ''}
                            onChange={(e) => updateFilterValue(key, { file: e.target.value })}
                            placeholder={key === 'sku' ? 'e.g. hp_crm_custom_ink_and_toner.txt' : 'e.g. pg_warewash_laundry_service.txt'}
                            className="w-full text-xs font-mono border border-slate-300 rounded p-2 text-slate-800 bg-white"
                          />
                        </div>
                        <span className="text-[10px] text-slate-400 block font-mono">
                          Referencing file in volume storage: {key === 'sku' ? 'configs/offer_build/sku_lists/' : 'master_customer_lists/'}
                        </span>
                      </div>
                    ) : (
                      <div className="space-y-1.5">
                        <textarea
                          rows={3}
                          value={typeof currentValue === 'string' ? currentValue : (currentValue as FilterValue)?.value || ''}
                          onChange={(e) => {
                            const val = e.target.value;
                            if (val.trim().endsWith('.txt') || val.trim().startsWith('file:')) {
                              updateFilterValue(key, { file: val.replace(/^file:\s*/i, '').trim() });
                            } else {
                              updateFilterValue(key, val);
                            }
                          }}
                          placeholder={opt?.placeholder || 'Enter comma-separated values or file name...'}
                          className="w-full text-xs font-mono border border-slate-200 rounded p-2 text-slate-800 bg-slate-50/50"
                        />
                        <div className="flex items-center justify-between text-[11px] text-slate-400">
                          <span>Separate IDs with commas or enter a filename (e.g. file.txt)</span>
                          <span>Or switch to &quot;File Reference&quot;</span>
                        </div>
                      </div>
                    )}
                  </div>
                )}

                {/* Vertical Market Multi-select */}
                {key === 'vertical_market' && (
                  <div className="space-y-2">
                    <select
                      className="w-full text-xs border border-slate-200 rounded p-2 text-slate-800 bg-white"
                      onChange={(e) => {
                        const val = e.target.value;
                        if (!val) return;
                        const existing = (currentValue as FilterValue)?.values || [];
                        if (!existing.includes(val)) {
                          updateFilterValue(key, { values: [...existing, val] });
                        }
                      }}
                      defaultValue=""
                    >
                      <option value="" disabled>-- Select vertical markets to add --</option>
                      {VERTICAL_MARKET_OPTIONS.map((vm) => (
                        <option key={vm} value={vm}>
                          {vm}
                        </option>
                      ))}
                    </select>

                    {/* Selected chips */}
                    <div className="flex flex-wrap gap-1.5">
                      {((currentValue as FilterValue)?.values || []).map((val) => (
                        <span
                          key={val}
                          className="inline-flex items-center space-x-1.5 bg-slate-100 border border-slate-200 text-slate-700 text-[11px] font-medium px-2 py-0.5 rounded"
                        >
                          <span className="truncate max-w-[240px]">{val}</span>
                          <button
                            type="button"
                            onClick={() => {
                              const existing = (currentValue as FilterValue)?.values || [];
                              updateFilterValue(key, { values: existing.filter((x) => x !== val) });
                            }}
                            className="text-slate-400 hover:text-rose-600 font-bold"
                          >
                            x
                          </button>
                        </span>
                      ))}
                    </div>
                  </div>
                )}

                {/* Decision Maker Areas Multi-select */}
                {key === 'decision_maker_areas' && (
                  <div className="flex flex-wrap gap-2 pt-1">
                    {['Facilities', 'Safety', 'OP', 'Furniture', 'Breakroom', 'Technology'].map((area) => {
                      const selected = Array.isArray(currentValue) && currentValue.includes(area);
                      return (
                        <button
                          key={area}
                          type="button"
                          onClick={() => {
                            const list = Array.isArray(currentValue) ? [...currentValue] : [];
                            if (selected) {
                              updateFilterValue(key, list.filter((a) => a !== area));
                            } else {
                              updateFilterValue(key, [...list, area]);
                            }
                          }}
                          className={`text-xs px-2.5 py-1 rounded border font-medium transition-colors ${
                            selected
                              ? 'bg-slate-900 border-slate-900 text-white'
                              : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
                          }`}
                        >
                          {area}
                        </button>
                      );
                    })}
                  </div>
                )}

                {/* Toggles */}
                {(key === 'eco_id' || key === 'decision_maker') && (
                  <div className="flex items-center space-x-3 pt-1">
                    <button
                      type="button"
                      onClick={() => updateFilterValue(key, key === 'decision_maker' ? 'Y' : { value: 'Y' })}
                      className={`text-xs px-3 py-1 rounded font-semibold border ${
                        (key === 'decision_maker' && currentValue === 'Y') ||
                        (key === 'eco_id' && (currentValue as FilterValue)?.value === 'Y')
                          ? 'bg-emerald-600 border-emerald-600 text-white'
                          : 'bg-white border-slate-200 text-slate-600'
                      }`}
                    >
                      Enabled (Y)
                    </button>
                    <button
                      type="button"
                      onClick={() => updateFilterValue(key, key === 'decision_maker' ? 'N' : { value: 'N' })}
                      className={`text-xs px-3 py-1 rounded font-semibold border ${
                        (key === 'decision_maker' && currentValue === 'N') ||
                        (key === 'eco_id' && (currentValue as FilterValue)?.value === 'N')
                          ? 'bg-slate-600 border-slate-600 text-white'
                          : 'bg-white border-slate-200 text-slate-600'
                      }`}
                    >
                      Disabled (N)
                    </button>
                  </div>
                )}

                {/* Class Numeric (single or multiple) */}
                {key === 'class' && (
                  <div className="space-y-1.5">
                    <input
                      type="text"
                      value={
                        typeof currentValue === 'object' && currentValue !== null
                          ? (currentValue as FilterValue)?.values
                            ? (currentValue as FilterValue).values?.join(', ')
                            : (currentValue as FilterValue)?.value || ''
                          : typeof currentValue === 'string'
                          ? currentValue
                          : ''
                      }
                      onChange={(e) => {
                        const val = e.target.value;
                        if (val.includes(',')) {
                          updateFilterValue(key, {
                            type: 'num',
                            values: val.split(',').map((s) => s.trim()).filter(Boolean),
                          });
                        } else {
                          updateFilterValue(key, {
                            type: 'num',
                            value: val.trim(),
                          });
                        }
                      }}
                      placeholder="e.g. 516 or 557, 567, 586"
                      className="w-full text-xs border border-slate-300 rounded p-2 text-slate-800 bg-white font-mono"
                    />
                    <span className="text-[10px] text-slate-400 block font-mono">
                      Single class (e.g. 516) or comma-separated classes (e.g. 557, 567, 586)
                    </span>
                  </div>
                )}

                {/* Brand Exclude: { values: [Sharpie, Expo, Papermate] } */}
                {key === 'brand_exclude' && (
                  <div className="space-y-1.5">
                    <input
                      type="text"
                      value={
                        typeof currentValue === 'object' && currentValue !== null && (currentValue as FilterValue)?.values
                          ? ((currentValue as FilterValue).values || []).join(', ')
                          : typeof currentValue === 'string'
                          ? currentValue
                          : ''
                      }
                      onChange={(e) => {
                        const list = e.target.value.split(',').map((s) => s.trim()).filter(Boolean);
                        updateFilterValue(key, { values: list });
                      }}
                      placeholder="e.g. Sharpie, Expo, Papermate"
                      className="w-full text-xs border border-slate-300 rounded p-2 text-slate-800 bg-white font-mono"
                    />
                    <span className="text-[10px] text-slate-400 block font-mono">
                      Comma-separated brand names to drop from audience
                    </span>
                  </div>
                )}

                {/* Vendor Exclude: { value: "KIMBERLY CLARK PROFESSIONAL" } */}
                {key === 'vendor_exclude' && (
                  <div className="space-y-1.5">
                    <input
                      type="text"
                      value={
                        typeof currentValue === 'object' && currentValue !== null
                          ? (currentValue as FilterValue)?.value || ''
                          : typeof currentValue === 'string'
                          ? currentValue
                          : ''
                      }
                      onChange={(e) => updateFilterValue(key, { value: e.target.value })}
                      placeholder="e.g. KIMBERLY CLARK PROFESSIONAL or RECKITT BENCKISER, LLC"
                      className="w-full text-xs border border-slate-300 rounded p-2 text-slate-800 bg-white font-mono uppercase"
                    />
                    <span className="text-[10px] text-slate-400 block font-mono">
                      Excludes customers who bought this vendor in lookback window
                    </span>
                  </div>
                )}

                {/* Decision Maker Titles: { values: [...] } */}
                {key === 'decision_maker_titles' && (
                  <div className="space-y-1.5">
                    <textarea
                      rows={4}
                      value={
                        typeof currentValue === 'object' && currentValue !== null && (currentValue as FilterValue)?.values
                          ? ((currentValue as FilterValue).values || []).join('\n')
                          : typeof currentValue === 'string'
                          ? currentValue
                          : ''
                      }
                      onChange={(e) => {
                        const list = e.target.value.split('\n').map((s) => s.trim()).filter(Boolean);
                        updateFilterValue(key, { values: list });
                      }}
                      placeholder={"FACILITY MANAGER\nDIRECTOR OF OPERATIONS\nPURCHASING"}
                      className="w-full text-xs border border-slate-300 rounded p-2 text-slate-800 bg-white font-mono leading-relaxed"
                    />
                    <span className="text-[10px] text-slate-400 block font-mono">
                      One title pattern per line (ILIKE ANY match on NEXT_GEN_SLS_CONTACTS_MSTR_V)
                    </span>
                  </div>
                )}

                {/* Standard Text or FilterValue inputs */}
                {key !== 'sku' &&
                  key !== 'master_customer_num' &&
                  key !== 'vertical_market' &&
                  key !== 'decision_maker_areas' &&
                  key !== 'eco_id' &&
                  key !== 'decision_maker' &&
                  key !== 'class' &&
                  key !== 'brand_exclude' &&
                  key !== 'vendor_exclude' &&
                  key !== 'decision_maker_titles' && (
                    <input
                      type="text"
                      value={
                        typeof currentValue === 'object' && currentValue !== null
                          ? (currentValue as FilterValue)?.value || ''
                          : typeof currentValue === 'string'
                          ? currentValue
                          : ''
                      }
                      onChange={(e) => updateFilterValue(key, { value: e.target.value })}
                      placeholder={opt?.placeholder || 'Enter value...'}
                      className="w-full text-xs border border-slate-200 rounded p-2 text-slate-800 bg-white"
                    />
                  )}
              </div>
            </div>
          );
        })}

        {activeKeys.length === 0 && (
          <div className="text-center p-6 bg-slate-50 border border-dashed border-slate-200 rounded-lg">
            <p className="text-xs font-semibold text-slate-600">No filters configured yet.</p>
            <p className="text-[11px] text-slate-400 mt-1">
              Click &quot;+ Add Filter Criteria&quot; above to select Product Category, Department, Vendor, or Firmographics.
            </p>
          </div>
        )}
      </div>
    </div>
  );
};
