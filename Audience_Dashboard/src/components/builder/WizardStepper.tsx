import React from 'react';

interface WizardStepperProps {
  currentStep: number;
  onStepClick: (step: number) => void;
  steps: { id: number; title: string; subtitle: string }[];
}

export const WizardStepper: React.FC<WizardStepperProps> = ({
  currentStep,
  onStepClick,
  steps,
}) => {
  return (
    <div className="w-full bg-white border border-slate-200 rounded-lg p-3">
      <div className="grid grid-cols-4 gap-2">
        {steps.map((s) => {
          const isActive = currentStep === s.id;
          const isPassed = currentStep > s.id;

          return (
            <button
              key={s.id}
              type="button"
              onClick={() => onStepClick(s.id)}
              className={`text-left p-2.5 rounded transition-all border ${
                isActive
                  ? 'border-[#CC0000] bg-red-50/50'
                  : isPassed
                  ? 'border-slate-200 bg-slate-50 hover:bg-slate-100'
                  : 'border-transparent text-slate-400 hover:bg-slate-50'
              }`}
            >
              <div className="flex items-center space-x-2">
                <span
                  className={`w-5 h-5 rounded-full flex items-center justify-center text-[10px] font-mono font-bold ${
                    isActive
                      ? 'bg-[#CC0000] text-white'
                      : isPassed
                      ? 'bg-slate-700 text-white'
                      : 'bg-slate-200 text-slate-500'
                  }`}
                >
                  {s.id}
                </span>
                <span
                  className={`text-xs font-semibold truncate ${
                    isActive ? 'text-[#CC0000]' : isPassed ? 'text-slate-800' : 'text-slate-500'
                  }`}
                >
                  {s.title}
                </span>
              </div>
              <p className="text-[10px] text-slate-400 mt-1 pl-7 truncate">{s.subtitle}</p>
            </button>
          );
        })}
      </div>
    </div>
  );
};

