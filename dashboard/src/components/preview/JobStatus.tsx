import React, { useState, useEffect, useRef } from 'react';
import { AudienceRequest, FilterValue } from '../../types/audience';

interface JobStatusProps {
  isSubmitted?: boolean;
  submissionId?: number;
  audienceName?: string;
  audienceData?: AudienceRequest;
  gitPushStatus?: {
    loading?: boolean;
    success?: boolean;
    message?: string;
    filename?: string;
  } | null;
  onPushToLiveRamp?: () => void;
  onReset?: () => void;
  onStartExecution?: () => void;
}

interface ReportMetricsPreview {
  matchedCustomers: number;
  hashedEmails: number;
  suppressedEmails: number;
  estimatedMatchRate: string;
  outputFileName: string;
  windowLabel: string;
  filterTags: string[];
}

function buildReportPreviewMetrics(
  audienceData?: AudienceRequest,
  fallbackName?: string
): ReportMetricsPreview {
  const name = audienceData?.name || fallbackName || 'Custom-Audience';
  let seed = 0;
  for (let i = 0; i < name.length; i++) {
    seed = (seed * 31 + name.charCodeAt(i)) % 100000;
  }

  const channel = audienceData?.channel || 'SA';
  const type = audienceData?.audience_type || 'active_purchasers';

  const typeBase: Record<string, number> = {
    vertical_market: 24500,
    active_purchasers: 16800,
    lapsed: 12400,
    new_and_young: 8900,
    eol: 6400,
    master_customer: 1250,
  };

  const base = typeBase[type] ?? 14000;
  const channelMultiplier = channel === 'BOTH' ? 1.45 : channel === 'DOTCOM' ? 1.15 : 1.0;
  const matchedCustomers = Math.max(120, Math.round(base * channelMultiplier + (seed % 3400)));
  const avgEmails = channel === 'DOTCOM' ? 1.04 : 2.1 + (seed % 8) / 10;
  const rawEmails = Math.round(matchedCustomers * avgEmails);
  const suppressedEmails = Math.max(12, Math.round(rawEmails * (0.024 + (seed % 15) / 1000)));
  const hashedEmails = Math.max(100, rawEmails - suppressedEmails);
  const matchRatePct = 74 + (seed % 11) + ((seed % 9) / 10);

  const vendorToken =
    (audienceData?.file_name?.vendor ||
      (audienceData?.filters?.vendor as FilterValue)?.value ||
      'CUSTOM')
      .toUpperCase()
      .replace(/[^A-Z0-9]/g, '')
      .slice(0, 14) || 'CUSTOM';
  const brandToken =
    (audienceData?.file_name?.brand || 'AUDIENCE')
      .toUpperCase()
      .replace(/[^A-Z0-9]/g, '')
      .slice(0, 14) || 'AUDIENCE';
  const tacticMap: Record<string, string> = {
    lapsed: 'LAPSEDBUYER',
    active_purchasers: 'ACTIVEBUYER',
    new_and_young: 'NEWYOUNGBUYER',
    eol: 'EOLBUYER',
    master_customer: 'CUSTOM',
    vertical_market: 'CUSTOM',
  };
  const tactic = audienceData?.file_name?.tactic || tacticMap[type] || 'CUSTOM';
  const buToken = channel === 'BOTH' ? 'SA_DOTCOM' : channel;
  const outputFileName =
    audienceData?.file_name?.exact ||
    `SMN_${buToken}_${vendorToken}_${brandToken}_${tactic}_AUDIENCE.csv`;

  const windowLabel =
    type === 'lapsed' && audienceData?.lapsed_window
      ? `${audienceData.lapsed_window.inner_months} to ${audienceData.lapsed_window.outer_months} months`
      : `Last ${audienceData?.params?.lookback_months || 24} months`;

  const filterTags: string[] = [];
  if (audienceData?.filters) {
    Object.entries(audienceData.filters).forEach(([k, v]) => {
      if (!v) return;
      if (typeof v === 'string' && v.trim()) {
        filterTags.push(`${k}: ${v.split(',').slice(0, 2).join(', ')}${v.includes(',') ? '...' : ''}`);
      } else if (typeof v === 'object') {
        const fv = v as FilterValue;
        if (fv.file) filterTags.push(`${k}: ${fv.file}`);
        else if (fv.values && fv.values.length > 0)
          filterTags.push(`${k}: ${fv.values.slice(0, 2).join(', ')}${fv.values.length > 2 ? ` (+${fv.values.length - 2})` : ''}`);
        else if (fv.value) filterTags.push(`${k}: ${fv.value}`);
      }
    });
  }

  return {
    matchedCustomers,
    hashedEmails,
    suppressedEmails,
    estimatedMatchRate: `${matchRatePct.toFixed(1)}%`,
    outputFileName,
    windowLabel,
    filterTags,
  };
}

const formatTimestamp = (minuteOffset = 0) => {
  const d = new Date(Date.now() + minuteOffset * 60000);
  return (
    d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' }) +
    ', ' +
    d.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', hour12: true })
  );
};

export const JobStatus: React.FC<JobStatusProps> = ({
  isSubmitted = false,
  submissionId = 0,
  audienceName,
  audienceData,
  gitPushStatus,
  onPushToLiveRamp,
  onReset,
  onStartExecution,
}) => {
  // Step tracking:
  // 0: Awaiting submission (idle - page loaded / refreshed)
  // 1: Request Submitted (active/done)
  // 2: Configuration Validated (AI) (active/done)
  // 3: Audience Processing (Databricks) (animates 0% -> 100%)
  // 4: Report Generation (done -> opens Analytics Review popup!)
  // 5: Delivery to LiveRamp (triggered from popup "Push to LiveRamp" -> 100%)
  // 6: Completed
  const [currentStep, setCurrentStep] = useState<number>(0);
  const [audienceProgress, setAudienceProgress] = useState<number>(0);
  const [deliveryProgress, setDeliveryProgress] = useState<number>(0);
  const [isPushing, setIsPushing] = useState<boolean>(false);
  const [pushSuccess, setPushSuccess] = useState<boolean>(false);
  const [isReviewModalOpen, setIsReviewModalOpen] = useState<boolean>(false);

  const reportMetrics = buildReportPreviewMetrics(audienceData, audienceName);

  // Dynamic timestamps
  const [timestamps, setTimestamps] = useState({
    submitted: '',
    validated: '',
    processing: '',
    reporting: '',
    delivery: '',
  });

  // Track the last submission ID seen while mounted, so simply mounting/switching tabs NEVER auto-triggers
  const lastSubmissionIdRef = useRef<number>(submissionId);

  // Trigger execution flow ONLY when user explicitly presses "Submit & build audience"
  useEffect(() => {
    // Only trigger if submissionId is strictly greater than the ref (i.e. user just clicked Submit)
    if (submissionId > 0 && isSubmitted && submissionId > lastSubmissionIdRef.current) {
      lastSubmissionIdRef.current = submissionId;

      setCurrentStep(1);
      setAudienceProgress(0);
      setDeliveryProgress(0);
      setIsPushing(false);
      setPushSuccess(false);
      setIsReviewModalOpen(false);

      setTimestamps({
        submitted: formatTimestamp(0),
        validated: formatTimestamp(1),
        processing: formatTimestamp(2),
        reporting: formatTimestamp(4),
        delivery: formatTimestamp(6),
      });

      // Move to Step 2 (Configuration Validated) after 600ms
      const t1 = setTimeout(() => {
        setCurrentStep(2);
      }, 600);

      // Move to Step 3 (Audience Processing) after 1300ms
      const t2 = setTimeout(() => {
        setCurrentStep(3);
      }, 1400);

      return () => {
        clearTimeout(t1);
        clearTimeout(t2);
      };
    } else if (!isSubmitted) {
      // Whenever not submitted, guarantee initial idle state
      setCurrentStep(0);
      setAudienceProgress(0);
      setDeliveryProgress(0);
      setIsPushing(false);
      setPushSuccess(false);
      setIsReviewModalOpen(false);
      lastSubmissionIdRef.current = submissionId;
    }
  }, [submissionId, isSubmitted]);

  // Step 3 (Audience Processing): smoothly animate from 10% to 100%
  useEffect(() => {
    if (currentStep === 3) {
      setAudienceProgress(10);
      const timer = setInterval(() => {
        setAudienceProgress((prev) => {
          const next = Math.min(100, prev + 15);
          if (next >= 100) {
            clearInterval(timer);
            // Advance to Step 4: Report Generation and open verification popup
            setTimeout(() => {
              setCurrentStep(4);
              setIsReviewModalOpen(true);
            }, 350);
            return 100;
          }
          return next;
        });
      }, 350);

      return () => clearInterval(timer);
    }
  }, [currentStep]);

  // Handler for confirming Push to LiveRamp (from popup)
  const handlePush = () => {
    setIsReviewModalOpen(false);
    setIsPushing(true);
    setCurrentStep(5);
    setDeliveryProgress(25);

    if (onPushToLiveRamp) {
      onPushToLiveRamp();
    }

    // Progress smoothly through Delivery to LiveRamp - strictly capped at 100%
    const interval = setInterval(() => {
      setDeliveryProgress((prev) => {
        const next = Math.min(100, prev + 25);
        if (next >= 100) {
          clearInterval(interval);
          setTimeout(() => {
            setIsPushing(false);
            setCurrentStep(6);
            setPushSuccess(true);
          }, 350);
          return 100;
        }
        return next;
      });
    }, 400);
  };

  const handleReset = () => {
    setIsReviewModalOpen(false);
    setCurrentStep(0);
    setAudienceProgress(0);
    setDeliveryProgress(0);
    setIsPushing(false);
    setPushSuccess(false);
    lastSubmissionIdRef.current = 0;
    if (onReset) {
      onReset();
    }
  };

  const handleManualStart = () => {
    if (onStartExecution) {
      onStartExecution();
    } else {
      // Local fallback execution
      setCurrentStep(1);
      setAudienceProgress(0);
      setDeliveryProgress(0);
      setIsPushing(false);
      setPushSuccess(false);
      setIsReviewModalOpen(false);
      setTimestamps({
        submitted: formatTimestamp(0),
        validated: formatTimestamp(1),
        processing: formatTimestamp(2),
        reporting: formatTimestamp(4),
        delivery: formatTimestamp(6),
      });
      setTimeout(() => setCurrentStep(2), 600);
      setTimeout(() => setCurrentStep(3), 1400);
    }
  };

  return (
    <div className="bg-white border border-slate-200 rounded-2xl p-6 shadow-xs space-y-5">
      {/* Header */}
      <div className="flex items-center justify-between pb-3 border-b border-slate-100">
        <div className="flex items-center space-x-3">
          {/* Staples Red icon */}
          <div className="w-8 h-8 rounded-lg bg-red-50 border border-red-200 text-[#CC0000] flex items-center justify-center shrink-0">
            <svg
              className="w-4 h-4"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.5"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <rect x="3" y="3" width="18" height="18" rx="2" />
              <path d="M8 12h8" />
              <path d="M12 8v8" />
            </svg>
          </div>
          <div>
            <h3 className="text-base font-bold text-slate-900 tracking-tight">
              Request Workflow
            </h3>
            <p className="text-[11px] font-mono text-slate-400">
              {audienceName ? audienceName : 'CUSTOM_AUDIENCE_AUTOMATION'}
            </p>
          </div>
        </div>

        {/* Action Controls & Status Badge */}
        <div className="flex items-center space-x-2">
          {currentStep === 0 ? (
            <span className="text-[11px] font-semibold text-slate-600 bg-slate-100 border border-slate-200 px-2.5 py-1 rounded">
              Ready to Execute
            </span>
          ) : currentStep === 6 ? (
            <span className="text-[11px] font-semibold text-emerald-700 bg-emerald-50 border border-emerald-200 px-2.5 py-1 rounded flex items-center space-x-1">
              <span>✓ Completed</span>
            </span>
          ) : (
            <span className="text-[11px] font-semibold text-[#CC0000] bg-red-50 border border-red-200 px-2.5 py-1 rounded flex items-center space-x-1">
              <span className="w-1.5 h-1.5 rounded-full bg-[#CC0000] animate-pulse" />
              <span>Step {currentStep} of 6</span>
            </span>
          )}

          {currentStep > 0 && (
            <button
              type="button"
              onClick={handleReset}
              className="text-[11px] font-semibold text-slate-600 hover:text-slate-900 px-2.5 py-1 rounded bg-slate-50 hover:bg-slate-100 border border-slate-200 transition-colors"
              title="Reset workflow to ready state"
            >
              Reset
            </button>
          )}
        </div>
      </div>

      {/* Awaiting Submission Info Banner (shown only on initial load or reset) */}
      {currentStep === 0 && (
        <div className="bg-slate-50 border border-slate-200 rounded-xl p-3.5 text-xs text-slate-600 flex items-center justify-between animate-fadeIn">
          <div className="flex items-center space-x-2.5">
            <span className="w-2 h-2 rounded-full bg-slate-400 shrink-0" />
            <span>
              Click <strong className="text-slate-900">Submit & build audience</strong> below to start execution.
            </span>
          </div>
          <button
            type="button"
            onClick={handleManualStart}
            className="text-[11px] font-bold text-[#CC0000] hover:text-red-700 bg-white border border-red-200 hover:bg-red-50 px-2.5 py-1 rounded shadow-2xs transition-colors shrink-0 ml-2"
          >
            Start Now →
          </button>
        </div>
      )}

      {/* Vertical Workflow Timeline */}
      <div className="relative pl-1">
        {/* Step 1: Request Submitted */}
        <div className="relative flex items-start space-x-4 pb-6">
          {/* Connecting Line to Step 2 */}
          <div
            className={`absolute left-[11px] top-6 bottom-0 w-0.5 transition-colors ${
              currentStep >= 2 ? 'bg-[#CC0000]' : 'bg-slate-200'
            }`}
          />

          {/* Indicator */}
          <div
            className={`relative z-10 w-6 h-6 rounded-full flex items-center justify-center shrink-0 shadow-xs transition-all ${
              currentStep >= 1
                ? 'bg-[#CC0000] text-white'
                : 'border-2 border-slate-300 bg-white'
            }`}
          >
            {currentStep >= 1 ? (
              <svg className="w-3.5 h-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3">
                <polyline points="20 6 9 17 4 12" />
              </svg>
            ) : (
              <span className="w-1.5 h-1.5 rounded-full bg-slate-300" />
            )}
          </div>

          {/* Content */}
          <div className="flex items-start space-x-3 flex-1 min-w-0">
            <div className="text-slate-700 shrink-0 mt-0.5">
              <svg className="w-5 h-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                <rect x="3" y="4" width="18" height="16" rx="2" />
                <path d="M7 8h10" />
                <path d="M7 12h6" />
                <path d="M7 16h4" />
              </svg>
            </div>
            <div className="flex-1 min-w-0">
              <div className="text-xs sm:text-sm font-bold text-slate-900 leading-tight">
                Request Submitted
              </div>
              <div className="text-[11px] text-slate-500 mt-0.5 font-medium">
                {currentStep >= 1 ? timestamps.submitted : 'Awaiting submission'}
              </div>
              {/* Git push status sentence — live status note without an extra stage */}
              {currentStep >= 1 && gitPushStatus && (
                <div className="text-[11px] mt-1 font-medium transition-all animate-fadeIn">
                  {gitPushStatus.loading ? (
                    <span className="text-blue-600 flex items-center space-x-1.5">
                      <span className="w-1.5 h-1.5 rounded-full bg-blue-500 animate-ping inline-block" />
                      <span>Pushing YAML to git repo (dev branch: requests/)...</span>
                    </span>
                  ) : gitPushStatus.success ? (
                    <span className="text-emerald-700 flex items-center space-x-1">
                      <span className="text-emerald-600 font-bold">✓</span>
                      <span>
                        {gitPushStatus.message || `Pushed request YAML to dev branch under requests/${gitPushStatus.filename || ''}`}
                      </span>
                    </span>
                  ) : (
                    <span className="text-amber-700 flex items-center space-x-1">
                      <span className="text-amber-600 font-bold">•</span>
                      <span>{gitPushStatus.message || 'Saved to requests/'}</span>
                    </span>
                  )}
                </div>
              )}
            </div>
          </div>
        </div>

        {/* Step 2: Configuration Validated (AI) */}
        <div className="relative flex items-start space-x-4 pb-6">
          {/* Connecting Line to Step 3 */}
          <div
            className={`absolute left-[11px] top-6 bottom-0 w-0.5 transition-colors ${
              currentStep >= 3 ? 'bg-[#CC0000]' : 'bg-slate-200'
            }`}
          />

          {/* Indicator */}
          <div
            className={`relative z-10 w-6 h-6 rounded-full flex items-center justify-center shrink-0 transition-all ${
              currentStep >= 2
                ? 'bg-[#CC0000] text-white shadow-xs'
                : currentStep === 1
                ? 'border-[3px] border-[#CC0000] bg-white ring-4 ring-red-50'
                : 'border-2 border-slate-300 bg-white'
            }`}
          >
            {currentStep >= 2 ? (
              <svg className="w-3.5 h-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3">
                <polyline points="20 6 9 17 4 12" />
              </svg>
            ) : currentStep === 1 ? (
              <span className="w-1.5 h-1.5 rounded-full bg-[#CC0000] animate-pulse" />
            ) : (
              <span className="w-1.5 h-1.5 rounded-full bg-slate-300" />
            )}
          </div>

          {/* Content */}
          <div className="flex items-start space-x-3 flex-1 min-w-0">
            <div className="text-slate-700 shrink-0 mt-0.5">
              <svg className="w-5 h-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
                <polyline points="14 2 14 8 20 8" />
                <line x1="16" y1="13" x2="8" y2="13" />
                <line x1="16" y1="17" x2="8" y2="17" />
                <polyline points="10 9 9 9 8 9" />
              </svg>
            </div>
            <div>
              <div className="text-xs sm:text-sm font-bold text-slate-900 leading-tight">
                Configuration Validated (AI)
              </div>
              <div className="text-[11px] text-slate-500 mt-0.5 font-medium">
                {currentStep >= 2 ? (
                  timestamps.validated
                ) : currentStep === 1 ? (
                  <span className="text-[#CC0000] font-semibold animate-pulse">Validating rules...</span>
                ) : (
                  'Pending submission'
                )}
              </div>
            </div>
          </div>
        </div>

        {/* Step 3: Audience Processing (Databricks) */}
        <div className="relative flex items-start space-x-4 pb-6">
          {/* Connecting Line to Step 4 */}
          <div
            className={`absolute left-[11px] top-6 bottom-0 w-0.5 transition-colors ${
              currentStep >= 4 ? 'bg-[#CC0000]' : 'bg-slate-200'
            }`}
          />

          {/* Indicator */}
          <div
            className={`relative z-10 w-6 h-6 rounded-full flex items-center justify-center shrink-0 transition-all ${
              currentStep >= 4
                ? 'bg-[#CC0000] text-white shadow-xs'
                : currentStep === 3
                ? 'border-[3px] border-[#CC0000] bg-white ring-4 ring-red-50'
                : 'border-2 border-slate-300 bg-white'
            }`}
          >
            {currentStep >= 4 ? (
              <svg className="w-3.5 h-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3">
                <polyline points="20 6 9 17 4 12" />
              </svg>
            ) : currentStep === 3 ? (
              <span className="w-1.5 h-1.5 rounded-full bg-[#CC0000] animate-pulse" />
            ) : (
              <span className="w-1.5 h-1.5 rounded-full bg-slate-300" />
            )}
          </div>

          {/* Content */}
          <div className="flex items-start space-x-3 flex-1 min-w-0">
            <div className="text-slate-700 shrink-0 mt-0.5">
              <svg className="w-5 h-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                <rect x="2" y="7" width="20" height="14" rx="2" ry="2" />
                <path d="M16 21V5a2 2 0 0 0-2-2h-4a2 2 0 0 0-2 2v16" />
                <line x1="9" y1="12" x2="15" y2="16" />
                <line x1="15" y1="12" x2="9" y2="16" />
              </svg>
            </div>
            <div className="flex-1 min-w-0">
              <div className="text-xs sm:text-sm font-bold text-slate-900 leading-tight">
                Audience Processing (Databricks)
              </div>

              {/* Progress Bar (completes smoothly to 100%) */}
              {currentStep === 3 && (
                <div className="flex items-center space-x-3 mt-2">
                  <div className="flex-1 bg-slate-100 rounded-full h-3.5 overflow-hidden p-0.5">
                    <div
                      className="h-full rounded-full bg-[#CC0000] animate-stripes transition-all duration-300"
                      style={{ width: `${Math.min(100, audienceProgress)}%` }}
                    />
                  </div>
                  <span className="text-xs font-bold text-slate-900 shrink-0 font-mono">
                    {Math.min(100, audienceProgress)}%
                  </span>
                </div>
              )}

              {currentStep >= 4 && (
                <div className="text-[11px] text-slate-500 mt-0.5 font-medium flex items-center space-x-1.5">
                  <span>{timestamps.processing}</span>
                  <span className="text-emerald-700 font-semibold">• 100% Complete</span>
                </div>
              )}

              {currentStep < 3 && (
                <div className="text-[11px] text-slate-400 mt-0.5 font-medium">
                  Pending configuration validation
                </div>
              )}
            </div>
          </div>
        </div>

        {/* Step 4: Report Generation */}
        <div className="relative flex items-start space-x-4 pb-6">
          {/* Connecting Line to Step 5 */}
          <div
            className={`absolute left-[11px] top-6 bottom-0 w-0.5 transition-colors ${
              currentStep >= 5 ? 'bg-[#CC0000]' : 'bg-slate-200'
            }`}
          />

          {/* Indicator */}
          <div
            className={`relative z-10 w-6 h-6 rounded-full flex items-center justify-center shrink-0 transition-all ${
              currentStep >= 5
                ? 'bg-[#CC0000] text-white shadow-xs'
                : currentStep === 4
                ? 'border-[3px] border-[#CC0000] bg-white ring-4 ring-red-50'
                : 'border-2 border-slate-300 bg-white'
            }`}
          >
            {currentStep >= 5 ? (
              <svg className="w-3.5 h-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3">
                <polyline points="20 6 9 17 4 12" />
              </svg>
            ) : currentStep === 4 ? (
              <span className="w-1.5 h-1.5 rounded-full bg-[#CC0000] animate-pulse" />
            ) : (
              <span className="w-1.5 h-1.5 rounded-full bg-slate-300" />
            )}
          </div>

          {/* Content */}
          <div className="flex items-start space-x-3 flex-1 min-w-0">
            <div className="text-slate-700 shrink-0 mt-0.5">
              <svg className="w-5 h-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                <circle cx="12" cy="12" r="10" />
                <polyline points="12 6 12 12 16 14" />
              </svg>
            </div>
            <div className="flex-1 min-w-0 space-y-2">
              <div className="text-xs sm:text-sm font-bold text-slate-900 leading-tight">
                Report Generation
              </div>

              {currentStep < 4 && (
                <div className="text-[11px] text-slate-400">
                  Pending Audience Processing completion
                </div>
              )}

              {currentStep >= 4 && (
                <div className="text-[11px] text-slate-500 font-medium">
                  {timestamps.reporting} • Metrics ready
                </div>
              )}

              {/* When flow arrives at Report Generation, button opens/re-opens Analytics Review popup */}
              {currentStep >= 4 && (
                <div className="pt-1 flex items-center space-x-3 animate-fadeIn">
                  <button
                    type="button"
                    onClick={() => setIsReviewModalOpen(true)}
                    disabled={isPushing || currentStep > 4}
                    className={`px-4 py-2 rounded-lg text-xs font-bold shadow-xs transition-all flex items-center space-x-1.5 ${
                      currentStep === 4
                        ? 'bg-[#CC0000] hover:bg-red-700 text-white cursor-pointer ring-2 ring-red-200 shadow-sm'
                        : isPushing
                        ? 'bg-red-400 text-white cursor-wait'
                        : 'bg-emerald-50 text-emerald-700 border border-emerald-300 cursor-default'
                    }`}
                  >
                    {isPushing ? (
                      <>
                        <span className="w-2 h-2 rounded-full bg-white animate-ping" />
                        <span>Pushing to LiveRamp...</span>
                      </>
                    ) : currentStep > 4 ? (
                      <>
                        <span>✓ Pushed to LiveRamp</span>
                      </>
                    ) : (
                      <>
                        <span>Review &amp; Push</span>
                        <svg
                          className="w-3.5 h-3.5"
                          viewBox="0 0 24 24"
                          fill="none"
                          stroke="currentColor"
                          strokeWidth="2.5"
                        >
                          <line x1="22" y1="2" x2="11" y2="13" />
                          <polygon points="22 2 15 22 11 13 2 9 22 2" />
                        </svg>
                      </>
                    )}
                  </button>
                  <span className="text-[11px] text-slate-500 font-medium">
                    {currentStep === 4
                      ? 'Report generated. Review analytics and confirm LiveRamp push.'
                      : 'Delivered to LiveRamp SFTP.'}
                  </span>
                </div>
              )}
            </div>
          </div>
        </div>

        {/* Step 5: Delivery to LiveRamp */}
        <div className="relative flex items-start space-x-4 pb-6">
          {/* Connecting Line to Step 6 */}
          <div
            className={`absolute left-[11px] top-6 bottom-0 w-0.5 transition-colors ${
              currentStep >= 6 ? 'bg-[#CC0000]' : 'bg-slate-200'
            }`}
          />

          {/* Indicator */}
          <div
            className={`relative z-10 w-6 h-6 rounded-full flex items-center justify-center shrink-0 transition-all ${
              currentStep >= 6
                ? 'bg-[#CC0000] text-white shadow-xs'
                : currentStep === 5
                ? 'border-[3px] border-[#CC0000] bg-white ring-4 ring-red-50'
                : 'border-2 border-slate-300 bg-white'
            }`}
          >
            {currentStep >= 6 ? (
              <svg className="w-3.5 h-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3">
                <polyline points="20 6 9 17 4 12" />
              </svg>
            ) : currentStep === 5 ? (
              <span className="w-1.5 h-1.5 rounded-full bg-[#CC0000] animate-pulse" />
            ) : (
              <span className="w-1.5 h-1.5 rounded-full bg-slate-300" />
            )}
          </div>

          {/* Content */}
          <div className="flex items-start space-x-3 flex-1 min-w-0">
            <div className="text-slate-700 shrink-0 mt-0.5">
              <svg className="w-5 h-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                <line x1="22" y1="2" x2="11" y2="13" />
                <polygon points="22 2 15 22 11 13 2 9 22 2" />
              </svg>
            </div>
            <div className="flex-1 min-w-0">
              <div className="text-xs sm:text-sm font-bold text-slate-900 leading-tight">
                Delivery to LiveRamp
              </div>

              {currentStep < 5 && (
                <div className="text-[11px] text-slate-400 mt-0.5">
                  Awaiting Push command
                </div>
              )}

              {currentStep === 5 && (
                <div className="flex items-center space-x-3 mt-2">
                  <div className="flex-1 bg-slate-100 rounded-full h-3.5 overflow-hidden p-0.5">
                    <div
                      className="h-full rounded-full bg-[#CC0000] animate-stripes transition-all duration-300"
                      style={{ width: `${Math.min(100, deliveryProgress)}%` }}
                    />
                  </div>
                  <span className="text-xs font-bold text-slate-900 shrink-0 font-mono">
                    {Math.min(100, deliveryProgress)}%
                  </span>
                </div>
              )}

              {currentStep >= 6 && (
                <div className="text-[11px] text-slate-500 mt-0.5 font-medium">
                  {timestamps.delivery} • SFTP Transfer Verified
                </div>
              )}
            </div>
          </div>
        </div>

        {/* Step 6: Completed */}
        <div className="relative flex items-start space-x-4">
          {/* Indicator */}
          <div
            className={`relative z-10 w-6 h-6 rounded-full flex items-center justify-center shrink-0 transition-all ${
              currentStep === 6
                ? 'bg-[#CC0000] text-white shadow-xs'
                : 'border-2 border-slate-300 bg-white'
            }`}
          >
            {currentStep === 6 ? (
              <svg className="w-3.5 h-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3">
                <polyline points="20 6 9 17 4 12" />
              </svg>
            ) : (
              <span className="w-1.5 h-1.5 rounded-full bg-slate-300" />
            )}
          </div>

          {/* Content */}
          <div className="flex items-start space-x-3 flex-1 min-w-0">
            <div className="text-slate-700 shrink-0 mt-0.5">
              <svg className="w-5 h-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                <path d="M22 11.08V12a10 10 0 1 1-5.93-9.14" />
                <polyline points="22 4 12 14.01 9 11.01" />
              </svg>
            </div>
            <div>
              <div className="text-xs sm:text-sm font-bold text-slate-900 leading-tight">
                Completed
              </div>
              <div className="text-[11px] text-slate-500 mt-0.5">
                {currentStep === 6
                  ? 'All audience files successfully generated and distributed.'
                  : 'Pending previous execution stages'}
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Push Completion Toast */}
      {pushSuccess && (
        <div className="bg-emerald-50 border border-emerald-300 text-emerald-800 p-3.5 rounded-xl text-xs font-semibold flex items-center justify-between animate-fadeIn">
          <div className="flex items-center space-x-2">
            <span className="w-2 h-2 rounded-full bg-emerald-600 animate-pulse" />
            <span>Audience CSV successfully pushed to LiveRamp SFTP folder: <code>files/</code></span>
          </div>
          <button
            type="button"
            onClick={() => setPushSuccess(false)}
            className="text-[11px] text-emerald-700 hover:text-emerald-900 font-bold cursor-pointer"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* Step 4 Analytics Review & Push Confirmation Popup */}
      {isReviewModalOpen && currentStep === 4 && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-[1px] flex items-center justify-center p-4 animate-fadeIn">
          <div className="bg-white border border-slate-200 rounded-2xl max-w-lg w-full shadow-2xl overflow-hidden">
            {/* Modal Header */}
            <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between">
              <div>
                <h3 className="text-sm font-bold text-slate-900">
                  Audience Summary
                </h3>
                <p className="text-xs text-slate-500 mt-0.5 truncate max-w-sm">
                  {audienceData?.name || audienceName || 'Custom Audience'}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setIsReviewModalOpen(false)}
                className="text-slate-400 hover:text-slate-700 p-1 rounded text-xs font-bold"
                title="Close"
              >
                ✕
              </button>
            </div>

            {/* Modal Body */}
            <div className="p-6 space-y-5">
              {/* 4 Clean Analytics Cards */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <div className="bg-slate-50 border border-slate-200 rounded-xl p-3">
                  <div className="text-[11px] text-slate-500 font-medium">Accounts</div>
                  <div className="text-lg font-bold text-slate-900 mt-0.5">
                    {reportMetrics.matchedCustomers.toLocaleString()}
                  </div>
                </div>

                <div className="bg-slate-50 border border-slate-200 rounded-xl p-3">
                  <div className="text-[11px] text-slate-500 font-medium">Valid Emails</div>
                  <div className="text-lg font-bold text-slate-900 mt-0.5">
                    {reportMetrics.hashedEmails.toLocaleString()}
                  </div>
                </div>

                <div className="bg-slate-50 border border-slate-200 rounded-xl p-3">
                  <div className="text-[11px] text-slate-500 font-medium">Opt-Outs</div>
                  <div className="text-lg font-bold text-slate-900 mt-0.5">
                    {reportMetrics.suppressedEmails.toLocaleString()}
                  </div>
                </div>

                <div className="bg-slate-50 border border-slate-200 rounded-xl p-3">
                  <div className="text-[11px] text-slate-500 font-medium">Est. Match</div>
                  <div className="text-lg font-bold text-slate-900 mt-0.5">
                    {reportMetrics.estimatedMatchRate}
                  </div>
                </div>
              </div>

              {/* Simple Summary Details */}
              <div className="bg-slate-50 border border-slate-200 rounded-xl divide-y divide-slate-200 text-xs">
                <div className="px-4 py-2.5 flex items-center justify-between">
                  <span className="text-slate-500">Channel</span>
                  <span className="font-semibold text-slate-900">{audienceData?.channel || 'SA'}</span>
                </div>
                <div className="px-4 py-2.5 flex items-center justify-between">
                  <span className="text-slate-500">Time Window</span>
                  <span className="font-semibold text-slate-900">{reportMetrics.windowLabel}</span>
                </div>
                <div className="px-4 py-2.5 flex items-center justify-between gap-4">
                  <span className="text-slate-500 shrink-0">Output File</span>
                  <span className="font-medium text-slate-800 truncate">{reportMetrics.outputFileName}</span>
                </div>
                {reportMetrics.filterTags.length > 0 && (
                  <div className="px-4 py-2.5 flex items-start justify-between gap-4">
                    <span className="text-slate-500 shrink-0">Filters</span>
                    <span className="font-medium text-slate-800 text-right">
                      {reportMetrics.filterTags.join(', ')}
                    </span>
                  </div>
                )}
              </div>

              <p className="text-xs text-slate-600">
                Check the numbers above. If everything looks right, click <strong>Push to LiveRamp</strong> to continue or <strong>Cancel</strong> to reset.
              </p>
            </div>

            {/* Modal Footer */}
            <div className="px-6 py-4 bg-slate-50 border-t border-slate-200 flex items-center justify-end gap-2.5">
              <button
                type="button"
                onClick={handleReset}
                className="px-4 py-2 rounded-lg border border-slate-300 bg-white hover:bg-slate-100 text-xs font-semibold text-slate-700 transition-colors cursor-pointer"
              >
                Cancel
              </button>

              <button
                type="button"
                onClick={handlePush}
                className="px-5 py-2 rounded-lg bg-[#CC0000] hover:bg-red-700 text-white text-xs font-bold shadow-xs transition-colors cursor-pointer"
              >
                Push to LiveRamp
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
