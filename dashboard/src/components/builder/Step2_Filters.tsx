import React from 'react';
import { AudienceRequest, LapsedWindow } from '../../types/audience';
import { FilterBuilder } from './FilterBuilder';
import { LapsedWindowSlider } from './LapsedWindowSlider';
import { FileDropzone } from './FileDropzone';

interface Step2Props {
  data: AudienceRequest;
  onChange: (updated: Partial<AudienceRequest>) => void;
}

export const Step2_Filters: React.FC<Step2Props> = ({ data, onChange }) => {
  // Required keys depending on audience type
  const requiredKeys: (keyof typeof data.filters)[] = [];
  if (data.audience_type === 'master_customer') {
    requiredKeys.push('master_customer_num');
  } else if (data.audience_type === 'vertical_market') {
    requiredKeys.push('vertical_market');
  }

  const handleLapsedWindowChange = (lapsed_window: LapsedWindow) => {
    onChange({ lapsed_window });
  };

  return (
    <div className="space-y-6">
      {/* Lapsed window slider if audience type is lapsed */}
      {data.audience_type === 'lapsed' && (
        <LapsedWindowSlider
          value={data.lapsed_window || { inner_months: 6, outer_months: 24 }}
          onChange={handleLapsedWindowChange}
        />
      )}

      {/* Lookback months if applicable */}
      {data.audience_type !== 'lapsed' && (
        <div className="bg-white border border-slate-200 rounded-lg p-3.5 flex items-center justify-between">
          <div>
            <label className="text-xs font-bold uppercase tracking-wider text-slate-800 block">
              Lookback History Window (Months)
            </label>
            <p className="text-[11px] text-slate-500">
              Transaction history lookback period evaluated against anchor date
            </p>
          </div>
          <div className="flex items-center space-x-2">
            <input
              type="number"
              min={1}
              max={60}
              value={data.params?.lookback_months || 24}
              onChange={(e) =>
                onChange({
                  params: { ...data.params, lookback_months: Number(e.target.value) },
                })
              }
              className="w-20 text-xs font-semibold border border-slate-300 rounded p-1.5 text-center text-slate-900"
            />
            <span className="text-xs text-slate-500 font-mono">months</span>
          </div>
        </div>
      )}

      {/* Dynamic Filter Builder */}
      <FilterBuilder
        filters={data.filters}
        requiredKeys={requiredKeys}
        onChange={(filters) => onChange({ filters })}
      />

      {/* File Upload Section */}
      <FileDropzone
        onFileUploaded={(fileName) => {
          if (data.audience_type === 'master_customer') {
            onChange({
              filters: {
                ...data.filters,
                master_customer_num: { file: fileName },
              },
            });
          }
        }}
      />
    </div>
  );
};

