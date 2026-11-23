import React from 'react';
import { AudienceRequest, AudienceType, Channel } from '../../types/audience';
import { AUDIENCE_TYPE_INFO, CHANNEL_OPTIONS } from '../../data/filterSchema';
import { AUDIENCE_TEMPLATES } from '../../data/templates';

interface Step1Props {
  data: AudienceRequest;
  onChange: (updated: Partial<AudienceRequest>) => void;
  onSelectTemplate: (templateId: string) => void;
}

export const Step1_AudienceType: React.FC<Step1Props> = ({
  data,
  onChange,
  onSelectTemplate,
}) => {
  return (
    <div className="space-y-6">
      {/* Template loader shortcut */}
      <div className="bg-slate-50 border border-slate-200 rounded-lg p-3.5 flex items-center justify-between">
        <div>
          <span className="text-xs font-bold text-slate-800 tracking-wide block">
            Pre-configured Template
          </span>
        </div>
        <select
          defaultValue=""
          onChange={(e) => {
            if (e.target.value) onSelectTemplate(e.target.value);
          }}
          className="text-xs border border-slate-300 rounded px-2.5 py-1.5 bg-white text-slate-800 font-medium"
        >
          <option value="" disabled>-- Select template --</option>
          {AUDIENCE_TEMPLATES.map((tmpl) => (
            <option key={tmpl.id} value={tmpl.id}>
              {tmpl.name} ({tmpl.audience_type})
            </option>
          ))}
        </select>
      </div>

      {/* Audience Type Cards */}
      <div className="space-y-2">
        <label className="text-xs font-bold uppercase tracking-wider text-slate-800 block">
          Audience Strategy Type
        </label>
        <div className="grid grid-cols-2 gap-3">
          {AUDIENCE_TYPE_INFO.map((item) => {
            const isSelected = data.audience_type === item.type;
            return (
              <button
                key={item.type}
                type="button"
                onClick={() => {
                  onChange({
                    audience_type: item.type,
                    channel: data.channel || item.defaultChannel,
                    buyer_strategy: item.type === 'lapsed' ? 'lapsed' : item.type === 'new_and_young' ? 'new_and_young' : 'active',
                  });
                }}
                className={`text-left p-3.5 rounded-lg border transition-all ${
                  isSelected
                    ? 'border-[#CC0000] bg-red-50/40 ring-1 ring-[#CC0000]'
                    : 'border-slate-200 bg-white hover:border-slate-300'
                }`}
              >
                <div className="flex items-center justify-between mb-1">
                  <span className="text-xs font-bold text-slate-900">{item.label}</span>
                  <span className="text-[10px] font-mono uppercase bg-slate-100 text-slate-600 px-1.5 py-0.5 rounded">
                    {item.type}
                  </span>
                </div>
              </button>
            );
          })}
        </div>
      </div>

      {/* Campaign Name */}
      <div className="space-y-1.5">
        <label className="text-xs font-bold uppercase tracking-wider text-slate-800 block">
          Campaign / Audience Name
        </label>
        <input
          type="text"
          value={data.name}
          onChange={(e) => onChange({ name: e.target.value })}
          placeholder="e.g. Q3-Workplace-Refresh-JanSan-Lapsed"
          className="w-full text-xs font-medium border border-slate-300 rounded p-2.5 bg-white text-slate-900 focus:border-[#CC0000] focus:ring-1 focus:ring-[#CC0000]"
        />
      </div>

      {/* Channel selector */}
      <div className="space-y-1.5">
        <label className="text-xs font-bold uppercase tracking-wider text-slate-800 block">
          Activation Channel
        </label>
        <div className="grid grid-cols-3 gap-3">
          {CHANNEL_OPTIONS.map((ch) => {
            const isSelected = data.channel === ch.value;
            return (
              <button
                key={ch.value}
                type="button"
                onClick={() => onChange({ channel: ch.value as Channel })}
                className={`p-3 rounded-lg border text-left transition-all ${
                  isSelected
                    ? 'border-[#CC0000] bg-red-50/40 ring-1 ring-[#CC0000]'
                    : 'border-slate-200 bg-white hover:border-slate-300'
                }`}
              >
                <div className="text-xs font-bold text-slate-900 mb-0.5">{ch.label}</div>
                <div className="text-[10px] text-slate-500">{ch.desc}</div>
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
};
