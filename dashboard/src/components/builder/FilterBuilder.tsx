import React, { useState, useRef, useEffect } from 'react';
import { AudienceFilters, FilterOption, FilterValue } from '../../types/audience';
import { FILTER_OPTIONS, VERTICAL_MARKET_OPTIONS, BRAND_OPTIONS } from '../../data/filterSchema';
import { FileDropzone } from './FileDropzone';

interface FilterBuilderProps {
  filters: AudienceFilters;
  onChange: (filters: AudienceFilters) => void;
  requiredKeys?: (keyof AudienceFilters)[];
}

const FILTER_CATEGORIES: FilterOption['category'][] = [
  'Filters',
  'Business Profile',
  'Exclusions',
  'Decision Makers',
];

const isFileFilterValue = (val: unknown): val is FilterValue =>
  typeof val === 'object' && val !== null && 'file' in val;

const normalizeBrandList = (val: unknown): string[] => {
  if (!val) return [];
  if (Array.isArray(val)) return val.map((v) => String(v).trim()).filter(Boolean);
  if (typeof val === 'string') {
    return val.split(',').map((s) => s.trim()).filter(Boolean);
  }
  if (typeof val === 'object') {
    const fv = val as FilterValue;
    if (Array.isArray(fv.values)) return fv.values.map((v) => String(v).trim()).filter(Boolean);
    if (typeof fv.value === 'string') {
      return fv.value.split(',').map((s) => s.trim()).filter(Boolean);
    }
  }
  return [];
};

interface BrandChecklistProps {
  selected: string[];
  placeholder?: string;
  variant?: 'include' | 'exclude';
  initialOpen?: boolean;
  onChange: (nextSelected: string[]) => void;
}

/** Searchable dropdown checklist supporting preset + custom brands. */
const BrandChecklist: React.FC<BrandChecklistProps> = ({
  selected,
  placeholder = 'Select brands...',
  variant = 'include',
  initialOpen = false,
  onChange,
}) => {
  const [isOpen, setIsOpen] = useState(initialOpen);
  const [search, setSearch] = useState('');
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!isOpen) return;
    const handleOutside = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setIsOpen(false);
      }
    };
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setIsOpen(false);
    };
    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('keydown', handleEsc);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('keydown', handleEsc);
    };
  }, [isOpen]);

  // Merge preset brands and any custom selected brands (case-insensitive dedup)
  const seen = new Set<string>();
  const allBrands: string[] = [];
  for (const b of [...selected, ...BRAND_OPTIONS]) {
    const norm = b.trim().toLowerCase();
    if (norm && !seen.has(norm)) {
      seen.add(norm);
      allBrands.push(b.trim());
    }
  }

  const trimmedSearch = search.trim();
  const filteredBrands = allBrands.filter((b) =>
    b.toLowerCase().includes(trimmedSearch.toLowerCase())
  );
  const exactCustomExists =
    !trimmedSearch || seen.has(trimmedSearch.toLowerCase());

  const isBrandChecked = (brand: string) =>
    selected.some((s) => s.toLowerCase() === brand.toLowerCase());

  const toggleBrand = (brand: string) => {
    if (isBrandChecked(brand)) {
      onChange(selected.filter((s) => s.toLowerCase() !== brand.toLowerCase()));
    } else {
      onChange([...selected, brand]);
    }
  };

  const addCustomBrand = () => {
    if (!trimmedSearch) return;
    if (!isBrandChecked(trimmedSearch)) {
      onChange([...selected, trimmedSearch]);
    }
    setSearch('');
  };

  return (
    <div className="space-y-2" ref={containerRef}>
      <div className="relative">
        <button
          type="button"
          onClick={() => setIsOpen((prev) => !prev)}
          className="w-full flex items-center justify-between text-xs border border-slate-200 hover:border-slate-300 rounded px-2.5 py-2 bg-white text-slate-800 transition-colors text-left"
        >
          <span className={selected.length === 0 ? 'text-slate-400' : 'font-semibold text-slate-800'}>
            {selected.length === 0
              ? placeholder
              : `${selected.length} brand${selected.length === 1 ? '' : 's'} selected`}
          </span>
          <svg
            className={`w-3.5 h-3.5 text-slate-400 transition-transform ${isOpen ? 'rotate-180' : ''}`}
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2.5"
          >
            <polyline points="6 9 12 15 18 9" />
          </svg>
        </button>

        {isOpen && (
          <div className="mt-1.5 bg-white border border-slate-200 rounded-lg shadow-lg overflow-hidden z-30">
            <div className="p-2 border-b border-slate-100 bg-slate-50 flex items-center justify-between gap-2">
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !exactCustomExists) {
                    e.preventDefault();
                    addCustomBrand();
                  }
                }}
                placeholder="Search brands or type custom brand..."
                className="w-full text-xs border border-slate-200 rounded px-2 py-1 bg-white text-slate-800 focus:outline-none focus:border-slate-400"
              />
              {selected.length > 0 && (
                <button
                  type="button"
                  onClick={() => onChange([])}
                  className="text-[10px] font-semibold text-slate-500 hover:text-rose-600 shrink-0 px-1.5"
                >
                  Clear
                </button>
              )}
            </div>

            {!exactCustomExists && (
              <button
                type="button"
                onClick={addCustomBrand}
                className="w-full text-left px-3 py-1.5 text-xs font-semibold text-[#CC0000] hover:bg-red-50 border-b border-slate-100 flex items-center justify-between"
              >
                <span>+ Add &quot;{trimmedSearch}&quot;</span>
                <span className="text-[10px] text-slate-400">Custom brand</span>
              </button>
            )}

            <div className="max-h-48 overflow-y-auto p-1.5 grid grid-cols-2 sm:grid-cols-3 gap-1">
              {filteredBrands.map((brand) => {
                const checked = isBrandChecked(brand);
                return (
                  <label
                    key={brand}
                    className={`flex items-center space-x-2 px-2 py-1.5 rounded text-xs cursor-pointer transition-colors select-none ${
                      checked
                        ? variant === 'exclude'
                          ? 'bg-red-50 text-[#CC0000] font-semibold'
                          : 'bg-slate-100 text-slate-900 font-semibold'
                        : 'text-slate-700 hover:bg-slate-50'
                    }`}
                  >
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() => toggleBrand(brand)}
                      className="rounded border-slate-300 text-[#CC0000] focus:ring-[#CC0000] accent-[#CC0000]"
                    />
                    <span className="truncate">{brand}</span>
                  </label>
                );
              })}
              {filteredBrands.length === 0 && exactCustomExists && (
                <div className="col-span-full py-3 text-center text-xs text-slate-400">
                  No matching brands found
                </div>
              )}
            </div>
          </div>
        )}
      </div>

      {/* Selected brand chips */}
      {selected.length > 0 && (
        <div className="flex flex-wrap gap-1.5">
          {selected.map((brand) => (
            <span
              key={brand}
              className={`inline-flex items-center space-x-1.5 text-[11px] font-medium px-2 py-0.5 rounded border ${
                variant === 'exclude'
                  ? 'bg-red-50 border-red-200 text-[#CC0000]'
                  : 'bg-slate-100 border-slate-200 text-slate-700'
              }`}
            >
              <span>{brand}</span>
              <button
                type="button"
                onClick={() => toggleBrand(brand)}
                className="text-slate-400 hover:text-rose-600 font-bold"
              >
                x
              </button>
            </span>
          ))}
        </div>
      )}
    </div>
  );
};

interface FilterHoverCardProps {
  option: FilterOption;
  className?: string;
}

/** Light & non-technical VS Code-style hover info card that matches the active Light/Dark theme. */
const FilterHoverCard: React.FC<FilterHoverCardProps> = ({ option, className = '' }) => (
  <div
    className={`bg-white text-slate-800 border border-slate-200 shadow-xl dark:bg-[#1e1e1e] dark:text-[#d4d4d4] dark:border-[#3c3c3c] dark:shadow-2xl rounded-lg overflow-hidden text-left pointer-events-none ${className}`}
  >
    {/* Header bar */}
    <div className="px-3 py-2 bg-slate-50 border-b border-slate-200 dark:bg-[#252526] dark:border-[#333333] flex items-center justify-between gap-2">
      <span className="text-xs font-bold text-slate-900 dark:text-slate-100 truncate">
        {option.label}
      </span>
      <span className="text-[10px] font-medium px-1.5 py-0.5 rounded bg-slate-200/80 text-slate-600 dark:bg-[#333333] dark:text-slate-300 shrink-0">
        {option.category}
      </span>
    </div>

    {/* Simple plain-English info & example */}
    <div className="px-3 py-2.5 space-y-2.5">
      <p className="text-[11px] leading-relaxed text-slate-600 dark:text-[#cccccc]">
        {option.description || option.helperText}
      </p>

      {option.example && (
        <div className="bg-slate-50 border border-slate-200 dark:bg-[#181818] dark:border-[#333333] rounded px-2.5 py-2 space-y-0.5">
          <div className="text-[9px] font-semibold uppercase tracking-wider text-slate-400 dark:text-[#858585]">
            Example Usage
          </div>
          <div className="text-[11px] font-medium text-slate-800 dark:text-emerald-300 leading-snug">
            {option.example}
          </div>
        </div>
      )}
    </div>
  </div>
);

export const FilterBuilder: React.FC<FilterBuilderProps> = ({
  filters,
  onChange,
  requiredKeys = [],
}) => {
  const [isAddMenuOpen, setIsAddMenuOpen] = useState(false);
  const [filterSearch, setFilterSearch] = useState('');
  const [hoveredMenuOption, setHoveredMenuOption] = useState<FilterOption | null>(null);
  const [hoveredActiveId, setHoveredActiveId] = useState<string | null>(null);
  const [justAddedKey, setJustAddedKey] = useState<string | null>(null);

  const menuContainerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!isAddMenuOpen) return;

    const handleClickOutside = (e: MouseEvent) => {
      if (menuContainerRef.current && !menuContainerRef.current.contains(e.target as Node)) {
        setIsAddMenuOpen(false);
        setHoveredMenuOption(null);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setIsAddMenuOpen(false);
        setHoveredMenuOption(null);
      }
    };

    document.addEventListener('mousedown', handleClickOutside);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [isAddMenuOpen]);

  const activeKeys = Object.keys(filters) as (keyof AudienceFilters)[];

  const isOptionActive = (opt: FilterOption): boolean => {
    if (!activeKeys.includes(opt.key)) return false;
    if (opt.key === 'sku' || opt.key === 'master_customer_num') {
      const fileActive = isFileFilterValue(filters[opt.key]);
      return opt.mode === 'file' ? fileActive : !fileActive;
    }
    return true;
  };

  const resolveOptionForKey = (key: keyof AudienceFilters): FilterOption | undefined => {
    if (key === 'sku' || key === 'master_customer_num') {
      const fileMode = isFileFilterValue(filters[key]);
      return FILTER_OPTIONS.find(
        (o) => o.key === key && (o.mode === 'file' ? fileMode : !fileMode)
      );
    }
    return FILTER_OPTIONS.find((o) => o.key === key);
  };

  const addFilter = (opt: FilterOption) => {
    setIsAddMenuOpen(false);
    setHoveredMenuOption(null);
    if (isOptionActive(opt)) return;
    setJustAddedKey(opt.id);

    const updated = { ...filters } as Record<string, unknown>;
    if (opt.mode === 'file') {
      updated[opt.key] = { file: '' };
    } else if (opt.inputType === 'toggle') {
      updated[opt.key] = opt.key === 'decision_maker' ? 'Y' : { value: 'Y' };
    } else if (opt.inputType === 'multi-select') {
      updated[opt.key] = opt.key === 'decision_maker_areas' ? [] : { values: [] };
    } else if (opt.inputType === 'textarea' || opt.inputType === 'text') {
      if (opt.key === 'sku' || opt.key === 'master_customer_num') {
        updated[opt.key] = '';
      } else if (opt.key === 'brand_exclude' || opt.key === 'decision_maker_titles') {
        updated[opt.key] = { values: [] };
      } else if (opt.key === 'class') {
        updated[opt.key] = { type: 'num', value: '' };
      } else {
        updated[opt.key] = { value: '' };
      }
    }
    onChange(updated as AudienceFilters);
  };

  const removeFilter = (key: keyof AudienceFilters) => {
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

  const availableOptions = FILTER_OPTIONS.filter((opt) => !isOptionActive(opt));
  const filteredAvailableOptions = availableOptions.filter(
    (opt) =>
      opt.label.toLowerCase().includes(filterSearch.toLowerCase()) ||
      opt.category.toLowerCase().includes(filterSearch.toLowerCase())
  );

  const displayedHoverOption = hoveredMenuOption || filteredAvailableOptions[0] || null;

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <div>
          <h3 className="text-xs font-bold uppercase tracking-wider text-slate-800">
            Active Audience Filters ({activeKeys.length})
          </h3>
          <p className="text-xs text-slate-500 mt-0.5">
            Configure product boundaries, business profile, and exclusions
          </p>
        </div>

        {/* Add Filter Dropdown + Hover Documentation Window */}
        <div className="relative" ref={menuContainerRef}>
          <button
            type="button"
            onClick={() => {
              const nextOpen = !isAddMenuOpen;
              setIsAddMenuOpen(nextOpen);
              if (!nextOpen) {
                setHoveredMenuOption(null);
              }
            }}
            className="text-xs font-semibold bg-white border border-slate-300 hover:border-slate-400 text-slate-700 px-3 py-1.5 rounded shadow-sm flex items-center space-x-1.5 transition-colors"
          >
            <span>+ Add Filter Criteria</span>
          </button>

          {isAddMenuOpen && (
            <div className="absolute right-0 mt-2 z-50 flex items-start">
              {/* Theme-matching Hover Info Card (appears beside dropdown on md+ screens) */}
              {displayedHoverOption && (
                <FilterHoverCard
                  option={displayedHoverOption}
                  className="hidden md:block w-72 mr-2 shrink-0"
                />
              )}

              {/* Filter Selection Dropdown */}
              <div className="w-80 bg-white rounded-lg shadow-xl border border-slate-200 overflow-hidden shrink-0">
                <div className="p-2 border-b border-slate-100 bg-slate-50">
                  <input
                    type="text"
                    placeholder="Search filters... (hover for details)"
                    value={filterSearch}
                    onChange={(e) => setFilterSearch(e.target.value)}
                    className="w-full text-xs border border-slate-200 rounded px-2.5 py-1.5 bg-white text-slate-800 focus:outline-none focus:border-slate-400"
                    autoFocus
                  />
                </div>

                {/* Compact hover info on mobile screens */}
                {displayedHoverOption && (
                  <div className="md:hidden p-2.5 border-b border-slate-200 bg-slate-50 dark:bg-[#1e1e1e] text-slate-700 dark:text-[#d4d4d4]">
                    <div className="text-[11px] font-bold text-slate-900 dark:text-slate-100">
                      {displayedHoverOption.label}
                    </div>
                    <p className="text-[10px] text-slate-600 dark:text-[#cccccc] mt-0.5">
                      {displayedHoverOption.description || displayedHoverOption.helperText}
                    </p>
                  </div>
                )}

                <div
                  className="max-h-72 overflow-y-auto p-1 divide-y divide-slate-100"
                  onMouseLeave={() => setHoveredMenuOption(null)}
                >
                  {FILTER_CATEGORIES.map((cat) => {
                    const itemsInCat = filteredAvailableOptions.filter((o) => o.category === cat);
                    if (itemsInCat.length === 0) return null;
                    return (
                      <div key={cat} className="py-1">
                        <div className="px-2 py-1 text-[10px] font-bold text-slate-400 uppercase tracking-wider">
                          {cat}
                        </div>
                        {itemsInCat.map((opt) => {
                          const isHovered = displayedHoverOption?.id === opt.id;
                          return (
                            <button
                              key={opt.id}
                              type="button"
                              onMouseEnter={() => setHoveredMenuOption(opt)}
                              onFocus={() => setHoveredMenuOption(opt)}
                              onClick={() => addFilter(opt)}
                              className={`w-full text-left px-2.5 py-1.5 rounded text-xs font-medium flex items-center justify-between transition-colors ${
                                isHovered
                                  ? 'bg-slate-900 text-white dark:bg-slate-700'
                                  : 'text-slate-700 hover:bg-slate-100'
                              }`}
                            >
                              <span className="truncate pr-2">{opt.label}</span>
                            </button>
                          );
                        })}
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
            </div>
          )}
        </div>
      </div>

      {/* Render active filter cards */}
      <div className="space-y-3">
        {activeKeys.map((key) => {
          const opt = resolveOptionForKey(key);
          const label = opt ? opt.label : String(key);
          const helperText = opt?.helperText;
          const isRequired = requiredKeys.includes(key);

          const currentValue = filters[key];
          const isFileMode =
            (key === 'sku' || key === 'master_customer_num') && isFileFilterValue(currentValue);

          return (
            <div
              key={key}
              className="bg-white border border-slate-200 rounded-lg p-3.5 shadow-sm space-y-2 transition-all hover:border-slate-300"
            >
              <div className="flex items-center justify-between">
                <div
                  className="relative flex items-center space-x-2"
                  onMouseEnter={() => opt && setHoveredActiveId(opt.id)}
                  onMouseLeave={() => setHoveredActiveId(null)}
                >
                  <span className="text-xs font-bold text-slate-900 cursor-help">
                    {label}
                  </span>
                  {opt && (
                    <span
                      className="inline-flex items-center justify-center w-4 h-4 rounded-full bg-slate-100 text-slate-500 text-[10px] font-semibold cursor-help border border-slate-200"
                      aria-label="Filter info"
                    >
                      i
                    </span>
                  )}
                  {isRequired && (
                    <span className="text-[10px] text-[#CC0000] font-semibold bg-red-50 border border-red-200 px-1.5 py-0.2 rounded">
                      Required
                    </span>
                  )}

                  {/* Theme-matching Hover Info Card on active filter label */}
                  {opt && hoveredActiveId === opt.id && (
                    <FilterHoverCard
                      option={opt}
                      className="absolute left-0 top-full mt-2 w-72 z-40"
                    />
                  )}
                </div>

                <button
                  type="button"
                  onClick={() => removeFilter(key)}
                  className="text-xs text-slate-400 hover:text-rose-600 px-1 font-semibold"
                  title="Remove filter"
                >
                  Remove
                </button>
              </div>

              {helperText && <p className="text-[11px] text-slate-500">{helperText}</p>}

              {/* Input rendering according to type */}
              <div>
                {/* SKU or Master Customer Number — Inline File Upload Embedded Directly in Filter Card */}
                {(key === 'sku' || key === 'master_customer_num') && isFileMode && (
                  <FileDropzone
                    embedded
                    inputId={`file-upload-${key}`}
                    currentFileName={(currentValue as FilterValue)?.file || ''}
                    onFileUploaded={(fileName) => updateFilterValue(key, { file: fileName })}
                    onFileCleared={() => updateFilterValue(key, { file: '' })}
                  />
                )}

                {/* SKU or Master Customer Number — Existing Inline Text Mode */}
                {(key === 'sku' || key === 'master_customer_num') && !isFileMode && (
                  <div className="space-y-1">
                    <textarea
                      rows={3}
                      value={
                        typeof currentValue === 'string'
                          ? currentValue
                          : (currentValue as FilterValue)?.value || ''
                      }
                      onChange={(e) => updateFilterValue(key, e.target.value)}
                      placeholder={opt?.placeholder || 'Enter comma-separated values...'}
                      className="w-full text-xs font-mono border border-slate-200 rounded p-2 text-slate-800 bg-slate-50/50"
                    />
                    <span className="text-[10px] text-slate-400 block">
                      Separate multiple IDs with commas.
                    </span>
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

                {/* Purchasing Areas (decision_maker_areas) Multi-select */}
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
                    <span className="text-[10px] text-slate-400 block">
                      Enter a single class number (e.g. 516) or multiple separated by commas
                    </span>
                  </div>
                )}

                {/* Brand Checklist (Include Brands) */}
                {key === 'brand' && (
                  <BrandChecklist
                    selected={normalizeBrandList(currentValue)}
                    placeholder={opt?.placeholder || 'Select brands to include...'}
                    variant="include"
                    initialOpen={justAddedKey === 'brand'}
                    onChange={(nextBrands) => {
                      if (nextBrands.length === 1) {
                        updateFilterValue(key, { value: nextBrands[0] });
                      } else {
                        updateFilterValue(key, { values: nextBrands });
                      }
                    }}
                  />
                )}

                {/* Exclude Brands Checklist */}
                {key === 'brand_exclude' && (
                  <BrandChecklist
                    selected={normalizeBrandList(currentValue)}
                    placeholder={opt?.placeholder || 'Select brands to exclude...'}
                    variant="exclude"
                    initialOpen={justAddedKey === 'brand_exclude'}
                    onChange={(nextBrands) => updateFilterValue(key, { values: nextBrands })}
                  />
                )}

                {/* Vendor Exclude */}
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
                    <span className="text-[10px] text-slate-400 block">
                      Excludes customers who purchased from this vendor in the selected timeframe
                    </span>
                  </div>
                )}

                {/* Job Titles (decision_maker_titles) */}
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
                      placeholder={'Facility Manager\nDirector of Operations\nPurchasing'}
                      className="w-full text-xs border border-slate-300 rounded p-2 text-slate-800 bg-white font-mono leading-relaxed"
                    />
                    <span className="text-[10px] text-slate-400 block">
                      Enter one job title per line (e.g. Facility Manager, Purchasing Director)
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
                  key !== 'brand' &&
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
              Click &quot;+ Add Filter Criteria&quot; above to add filters, business profile options, or exclusions.
            </p>
          </div>
        )}
      </div>
    </div>
  );
};
