import React from 'react';
import { LapsedWindow } from '../../types/audience';

interface LapsedWindowSliderProps {
  value: LapsedWindow;
  onChange: (val: LapsedWindow) => void;
}

export const LapsedWindowSlider: React.FC<LapsedWindowSliderProps> = ({ value, onChange }) => {
  const maxMonths = 36;
  const inner = Math.min(Math.max(value.inner_months || 6, 1), maxMonths - 1);
  const outer = Math.min(Math.max(value.outer_months || 24, inner + 1), maxMonths);

  const innerPercent = (inner / maxMonths) * 100;
  const outerPercent = (outer / maxMonths) * 100;

  const handleInnerChange = (newInner: number) => {
    if (newInner < outer) {
      onChange({ inner_months: newInner, outer_months: outer });
    }
  };

  const handleOuterChange = (newOuter: number) => {
    if (newOuter > inner) {
      onChange({ inner_months: inner, outer_months: newOuter });
    }
  };

  return (
    <div className="bg-slate-50 border border-slate-200 rounded-lg p-4 space-y-4">
      <div className="flex items-center justify-between">
        <div>
          <h4 className="text-xs font-bold uppercase tracking-wider text-slate-700">
            Lapsed Purchase Window Timeline
          </h4>
          <p className="text-xs text-slate-500 mt-0.5">
            Target customers who made qualifying purchases in historical window but NOT recently
          </p>
        </div>
        <div className="text-right">
          <span className="text-xs font-mono font-semibold text-slate-700 bg-white border border-slate-200 px-2 py-1 rounded">
            [{inner}mo - {outer}mo ago]
          </span>
        </div>
      </div>

      {/* Visual Timeline Bar */}
      <div className="relative pt-6 pb-2">
        {/* Timeline base bar */}
        <div className="h-3 w-full bg-slate-200 rounded-full relative overflow-hidden flex">
          {/* Recent exclusion zone (0 to inner) */}
          <div
            style={{ width: `${innerPercent}%` }}
            className="h-full bg-rose-400 border-r border-rose-500"
            title={`Excluded recent window: 0 to ${inner} months`}
          />
          {/* Target lapsed window (inner to outer) */}
          <div
            style={{ width: `${outerPercent - innerPercent}%` }}
            className="h-full bg-emerald-500 border-r border-emerald-600"
            title={`Target window: ${inner} to ${outer} months`}
          />
          {/* Beyond outer window */}
          <div
            style={{ width: `${100 - outerPercent}%` }}
            className="h-full bg-slate-200"
            title="Beyond outer window (Not included)"
          />
        </div>

        {/* Sliders */}
        <div className="relative -mt-3">
          <input
            type="range"
            min={1}
            max={maxMonths}
            value={inner}
            onChange={(e) => handleInnerChange(Number(e.target.value))}
            className="absolute w-full appearance-none bg-transparent pointer-events-auto cursor-pointer accent-rose-600 h-3"
          />
          <input
            type="range"
            min={1}
            max={maxMonths}
            value={outer}
            onChange={(e) => handleOuterChange(Number(e.target.value))}
            className="absolute w-full appearance-none bg-transparent pointer-events-auto cursor-pointer accent-emerald-600 h-3"
          />
        </div>

        {/* Ticks & Labels */}
        <div className="flex justify-between text-[10px] text-slate-400 font-mono mt-4">
          <span>Today (0m)</span>
          <span>6m</span>
          <span>12m</span>
          <span>18m</span>
          <span>24m</span>
          <span>36m Past</span>
        </div>
      </div>

      {/* Inputs and Legend */}
      <div className="grid grid-cols-2 gap-4 pt-2 border-t border-slate-200">
        <div className="bg-white p-2.5 rounded border border-rose-200">
          <div className="flex items-center justify-between mb-1">
            <span className="text-xs font-medium text-rose-700">Inner Exclusion (Months)</span>
            <span className="text-[10px] uppercase font-bold text-rose-600 bg-rose-50 px-1 rounded">Excluded</span>
          </div>
          <div className="flex items-center space-x-2">
            <input
              type="number"
              min={1}
              max={outer - 1}
              value={inner}
              onChange={(e) => handleInnerChange(Number(e.target.value))}
              className="w-full text-sm font-semibold border border-slate-200 rounded px-2 py-1 text-slate-800"
            />
            <span className="text-xs text-slate-500 font-mono">mo</span>
          </div>
          <span className="text-[10px] text-slate-500 mt-1 block">
            No purchase within last {inner} months
          </span>
        </div>

        <div className="bg-white p-2.5 rounded border border-emerald-200">
          <div className="flex items-center justify-between mb-1">
            <span className="text-xs font-medium text-emerald-800">Outer Inclusion (Months)</span>
            <span className="text-[10px] uppercase font-bold text-emerald-700 bg-emerald-50 px-1 rounded">Included</span>
          </div>
          <div className="flex items-center space-x-2">
            <input
              type="number"
              min={inner + 1}
              max={maxMonths}
              value={outer}
              onChange={(e) => handleOuterChange(Number(e.target.value))}
              className="w-full text-sm font-semibold border border-slate-200 rounded px-2 py-1 text-slate-800"
            />
            <span className="text-xs text-slate-500 font-mono">mo</span>
          </div>
          <span className="text-[10px] text-slate-500 mt-1 block">
            Had purchase between {inner} and {outer} months ago
          </span>
        </div>
      </div>
    </div>
  );
};

