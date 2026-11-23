import React from 'react';
import { AudienceRequest } from '../../types/audience';
import { validateAudienceRequest } from '../../utils/validation';

interface Step4Props {
  data: AudienceRequest;
  onSaveDraft: () => void;
  onSubmit: () => void;
}

export const Step4_Review: React.FC<Step4Props> = ({ data, onSaveDraft, onSubmit }) => {
  const issues = validateAudienceRequest(data);
  const errors = issues.filter((i) => i.type === 'error');
  const warnings = issues.filter((i) => i.type === 'warning');
  const isValid = errors.length === 0;

  return (
    <div className="space-y-6">
      {/* Validation status banner */}
      <div
        className={`p-4 rounded-lg border ${
          isValid
            ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
            : 'bg-rose-50 border-rose-200 text-rose-900'
        }`}
      >
        <div className="flex items-center justify-between">
          <div className="flex items-center space-x-2">
            <span
              className={`w-3 h-3 rounded-full ${
                isValid ? 'bg-emerald-600' : 'bg-rose-600'
              }`}
            />
            <span className="text-xs font-bold uppercase tracking-wider">
              {isValid
                ? 'Pre-Flight Validation Passed: Schema is Ready for Snowflake'
                : `Validation Issues Detected (${errors.length} Errors)`}
            </span>
          </div>
          <span className="text-[11px] font-mono">
            {isValid ? 'READY_TO_DEPLOY' : 'BLOCKING_ERRORS'}
          </span>
        </div>

        {issues.length > 0 && (
          <ul className="mt-3 space-y-1.5 text-xs">
            {issues.map((iss, idx) => (
              <li
                key={idx}
                className={`flex items-start space-x-2 ${
                  iss.type === 'error' ? 'text-rose-700 font-medium' : 'text-amber-700'
                }`}
              >
                <span className="font-mono text-[10px] uppercase font-bold px-1 rounded bg-white/70">
                  {iss.type}
                </span>
                <span>
                  <strong>[{iss.field}]</strong> {iss.message}
                </span>
              </li>
            ))}
          </ul>
        )}
      </div>

      {/* Review Summary Grid */}
      <div className="grid grid-cols-2 gap-4">
        {/* Basic specifications */}
        <div className="bg-white border border-slate-200 rounded-lg p-4 space-y-2.5">
          <h4 className="text-xs font-bold uppercase tracking-wider text-slate-800 border-b border-slate-100 pb-1.5">
            1. Campaign Metadata
          </h4>
          <div className="space-y-1 text-xs">
            <div className="flex justify-between">
              <span className="text-slate-500">Name:</span>
              <span className="font-mono font-semibold text-slate-900">{data.name || 'Untitled'}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-slate-500">Audience Type:</span>
              <span className="font-mono text-slate-900">{data.audience_type}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-slate-500">Channel:</span>
              <span className="font-semibold text-slate-900">{data.channel || 'SA'}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-slate-500">Buyer Strategy:</span>
              <span className="font-mono text-slate-900">{data.buyer_strategy || 'default'}</span>
            </div>
          </div>
        </div>

        {/* Execution & Flags */}
        <div className="bg-white border border-slate-200 rounded-lg p-4 space-y-2.5">
          <h4 className="text-xs font-bold uppercase tracking-wider text-slate-800 border-b border-slate-100 pb-1.5">
            2. Flags & Schedule
          </h4>
          <div className="space-y-1 text-xs">
            <div className="flex justify-between">
              <span className="text-slate-500">Active:</span>
              <span className={`font-bold ${data.flags.active === 'Y' ? 'text-emerald-700' : 'text-slate-500'}`}>
                {data.flags.active}
              </span>
            </div>
            <div className="flex justify-between">
              <span className="text-slate-500">Automatic Refresh:</span>
              <span className="font-semibold text-slate-900">{data.flags.automatic_refresh}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-slate-500">Frequency:</span>
              <span className="font-mono text-slate-900">{data.flags.refresh_frequency}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-slate-500">One-time Flight:</span>
              <span className="font-mono text-slate-900">{data.flags.onetime}</span>
            </div>
          </div>
        </div>
      </div>

      {/* Applied Filters Card */}
      <div className="bg-white border border-slate-200 rounded-lg p-4 space-y-2.5">
        <h4 className="text-xs font-bold uppercase tracking-wider text-slate-800 border-b border-slate-100 pb-1.5">
          3. Applied Filters ({Object.keys(data.filters).length})
        </h4>

        {data.audience_type === 'lapsed' && data.lapsed_window && (
          <div className="text-xs bg-slate-50 p-2.5 rounded border border-slate-200 flex justify-between font-mono">
            <span className="font-sans text-slate-600 font-medium">Lapsed Exclusion/Inclusion Window:</span>
            <span className="font-bold text-slate-900">
              Inner: {data.lapsed_window.inner_months}mo / Outer: {data.lapsed_window.outer_months}mo
            </span>
          </div>
        )}

        <div className="divide-y divide-slate-100">
          {Object.entries(data.filters).map(([key, val]) => (
            <div key={key} className="py-2 text-xs flex justify-between items-start">
              <span className="font-mono text-slate-500">{key}:</span>
              <span className="font-mono text-right max-w-[65%] text-slate-900 break-all">
                {typeof val === 'string'
                  ? val
                  : JSON.stringify(val)}
              </span>
            </div>
          ))}
          {Object.keys(data.filters).length === 0 && (
            <p className="text-xs text-slate-400 py-2">No filters configured.</p>
          )}
        </div>
      </div>

      {/* Action buttons */}
      <div className="flex items-center justify-between pt-4 border-t border-slate-200">
        <button
          type="button"
          onClick={onSaveDraft}
          className="bg-white border border-slate-300 hover:bg-slate-50 text-slate-700 text-xs font-semibold px-4 py-2.5 rounded shadow-sm transition-colors"
        >
          Save Draft to LocalStorage
        </button>

        <button
          type="button"
          onClick={onSubmit}
          disabled={!isValid}
          className={`text-xs font-bold px-6 py-2.5 rounded shadow transition-all ${
            isValid
              ? 'bg-[#CC0000] hover:bg-red-700 text-white cursor-pointer'
              : 'bg-slate-300 text-slate-500 cursor-not-allowed'
          }`}
        >
          Submit & Build Audience
        </button>
      </div>
    </div>
  );
};

