import React, { useState, useEffect } from 'react';
import { AudienceRequest } from '../../types/audience';
import { JobStatus } from '../preview/JobStatus';
import { Analytics } from '../preview/Analytics';
import { HistoryPanel } from '../preview/HistoryPanel';

interface RightPanelProps {
  isSubmitted?: boolean;
  submissionId?: number;
  audienceName?: string;
  audienceData?: AudienceRequest;
  currentNavTab?: string;
  gitPushStatus?: {
    loading?: boolean;
    success?: boolean;
    message?: string;
    filename?: string;
  } | null;
  onReset?: () => void;
  onStartExecution?: () => void;
}

export const RightPanel: React.FC<RightPanelProps> = ({
  isSubmitted = false,
  submissionId = 0,
  audienceName,
  audienceData,
  currentNavTab,
  gitPushStatus,
  onReset,
  onStartExecution,
}) => {
  const [activeTab, setActiveTab] = useState<'job' | 'analytics' | 'history'>('job');

  // If user navigates via sidebar to history or analytics, switch tab view without resetting job
  useEffect(() => {
    if (currentNavTab === 'history') {
      setActiveTab('history');
    } else if (currentNavTab === 'analytics') {
      setActiveTab('analytics');
    }
  }, [currentNavTab]);

  // Automatically switch to Request Workflow tab when user submits a new job
  useEffect(() => {
    if (submissionId > 0 && isSubmitted) {
      setActiveTab('job');
    }
  }, [submissionId, isSubmitted]);

  return (
    <div className="space-y-4">
      {/* Navigation Tabs */}
      <div className="flex items-center space-x-1 bg-white border border-slate-200 rounded-lg p-1 text-xs shadow-xs">
        {[
          { id: 'job', label: 'Request Workflow' },
          { id: 'analytics', label: 'Analytics' },
          { id: 'history', label: 'Run History' },
        ].map((tab) => (
          <button
            key={tab.id}
            type="button"
            onClick={() => setActiveTab(tab.id as typeof activeTab)}
            className={`flex-1 py-1.5 px-3 rounded font-semibold text-center transition-all ${
              activeTab === tab.id
                ? 'bg-slate-900 text-white shadow-xs'
                : 'text-slate-600 hover:text-slate-900 hover:bg-slate-50'
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {/* Tab Panels: Kept mounted with CSS display toggle so running jobs continue seamlessly across tabs */}
      <div className={activeTab === 'job' ? 'block' : 'hidden'}>
        <JobStatus
          isSubmitted={isSubmitted}
          submissionId={submissionId}
          audienceName={audienceName}
          audienceData={audienceData}
          gitPushStatus={gitPushStatus}
          onReset={onReset}
          onStartExecution={onStartExecution}
        />
      </div>
      <div className={activeTab === 'analytics' ? 'block' : 'hidden'}>
        <Analytics />
      </div>
      <div className={activeTab === 'history' ? 'block' : 'hidden'}>
        <HistoryPanel />
      </div>
    </div>
  );
};
