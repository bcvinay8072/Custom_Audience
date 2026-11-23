import React, { useState } from 'react';
import { AudienceRequest } from '../../types/audience';
import { WizardStepper } from './WizardStepper';
import { Step1_AudienceType } from './Step1_AudienceType';
import { Step2_Filters } from './Step2_Filters';
import { Step3_Scheduling } from './Step3_Scheduling';
import { Step4_Review } from './Step4_Review';
import { AUDIENCE_TEMPLATES } from '../../data/templates';

interface GuidedFormProps {
  data: AudienceRequest;
  onChange: (updated: AudienceRequest) => void;
  onSubmit: () => void;
}

export const GuidedForm: React.FC<GuidedFormProps> = ({ data, onChange, onSubmit }) => {
  const [currentStep, setCurrentStep] = useState(1);
  const [saveNotice, setSaveNotice] = useState<string | null>(null);

  const steps = [
    { id: 1, title: 'Audience Type', subtitle: 'Strategy & Campaign' },
    { id: 2, title: 'Target Criteria', subtitle: 'Filters & Windows' },
    { id: 3, title: 'Schedule & Flags', subtitle: 'Execution & Cadence' },
    { id: 4, title: 'Review & Push', subtitle: 'Pre-flight Validation' },
  ];

  const handleUpdate = (patch: Partial<AudienceRequest>) => {
    onChange({
      ...data,
      ...patch,
    });
  };

  const handleSelectTemplate = (templateId: string) => {
    const tmpl = AUDIENCE_TEMPLATES.find((t) => t.id === templateId);
    if (tmpl) {
      onChange({
        ...data,
        ...tmpl.data,
      } as AudienceRequest);
      setSaveNotice(`Template applied: ${tmpl.name}`);
      setTimeout(() => setSaveNotice(null), 3000);
    }
  };

  const handleSaveDraft = () => {
    try {
      localStorage.setItem('staples_audience_draft', JSON.stringify(data));
      setSaveNotice('Draft saved to browser storage!');
      setTimeout(() => setSaveNotice(null), 3000);
    } catch (e) {
      console.error(e);
    }
  };

  return (
    <div className="space-y-6">
      {/* Wizard stepper header */}
      <WizardStepper
        currentStep={currentStep}
        onStepClick={(step) => setCurrentStep(step)}
        steps={steps}
      />

      {/* Save notification toast if any */}
      {saveNotice && (
        <div className="bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs px-3 py-2 rounded flex justify-between items-center font-medium">
          <span>{saveNotice}</span>
          <button
            onClick={() => setSaveNotice(null)}
            className="text-emerald-700 hover:text-emerald-900 font-bold"
          >
            x
          </button>
        </div>
      )}

      {/* Active step contents */}
      <div className="bg-white border border-slate-200 rounded-lg p-6 shadow-sm">
        {currentStep === 1 && (
          <Step1_AudienceType
            data={data}
            onChange={handleUpdate}
            onSelectTemplate={handleSelectTemplate}
          />
        )}

        {currentStep === 2 && (
          <Step2_Filters
            data={data}
            onChange={handleUpdate}
          />
        )}

        {currentStep === 3 && (
          <Step3_Scheduling
            data={data}
            onChange={handleUpdate}
          />
        )}

        {currentStep === 4 && (
          <Step4_Review
            data={data}
            onSaveDraft={handleSaveDraft}
            onSubmit={onSubmit}
          />
        )}
      </div>

      {/* Stepper navigation footer */}
      <div className="flex items-center justify-between pt-2">
        <button
          type="button"
          onClick={() => setCurrentStep((prev) => Math.max(prev - 1, 1))}
          disabled={currentStep === 1}
          className="text-xs font-semibold px-4 py-2 rounded border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
        >
          &lt; Previous Step
        </button>

        <div className="flex space-x-2">
          {currentStep < 4 ? (
            <button
              type="button"
              onClick={() => setCurrentStep((prev) => Math.min(prev + 1, 4))}
              className="text-xs font-bold px-5 py-2 rounded bg-slate-900 hover:bg-slate-800 text-white shadow-sm transition-colors"
            >
              Continue to Step {currentStep + 1} &gt;
            </button>
          ) : (
            <button
              type="button"
              onClick={onSubmit}
              className="text-xs font-bold px-6 py-2 rounded bg-[#CC0000] hover:bg-red-700 text-white shadow transition-colors"
            >
              Submit & Build Audience
            </button>
          )}
        </div>
      </div>
    </div>
  );
};

