import React, { useState, useEffect } from 'react';
import { AudienceRequest, ThemeMode } from './types/audience';
import { Header } from './components/layout/Header';
import { Sidebar } from './components/layout/Sidebar';
import { GuidedForm } from './components/builder/GuidedForm';
import { ConversationalAgent } from './components/builder/ConversationalAgent';
import { ReportsView } from './components/reports/ReportsView';
import { RightPanel } from './components/layout/RightPanel';
import { BottomActionBar } from './components/layout/BottomActionBar';
import { generateYamlConfig } from './utils/yamlGenerator';
import { pushYamlToGitRepo, GitPushStatus } from './utils/gitService';

const DEFAULT_AUDIENCE: AudienceRequest = {
  name: 'Q3-Workplace-Refresh',
  audience_type: 'vertical_market',
  channel: 'SA',
  buyer_strategy: 'vertical_market',
  filters: {
    industry: { value: 'Education, Technology' },
  },
  params: {
    lookback_months: 24,
    max_emails: 999,
  },
  flags: {
    active: 'Y',
    automatic_refresh: 'N',
    refresh_frequency: 'monthly',
    onetime: 'Y',
  },
  file_name: {
    vendor: 'CUSTOM',
    brand: 'CUSTOM',
    tactic: 'CUSTOM',
  },
};

export const App: React.FC = () => {
  const [currentNavTab, setCurrentNavTab] = useState('builder');
  const [isSidebarCollapsed, setIsSidebarCollapsed] = useState(false);
  const [builderMode, setBuilderMode] = useState<'guided' | 'conversational' | 'reports'>('guided');
  const [audienceData, setAudienceData] = useState<AudienceRequest>(DEFAULT_AUDIENCE);
  const [submitSuccessNotice, setSubmitSuccessNotice] = useState<string | null>(null);
  const [isContactModalOpen, setIsContactModalOpen] = useState(false);
  const [isJobSubmitted, setIsJobSubmitted] = useState<boolean>(false);
  const [submissionId, setSubmissionId] = useState<number>(0);
  const [gitPushStatus, setGitPushStatus] = useState<GitPushStatus | null>(null);
  const [themeMode, setThemeMode] = useState<ThemeMode>(() => {
    try {
      const saved = localStorage.getItem('audience_portal_theme');
      if (saved === 'light' || saved === 'dark' || saved === 'system') return saved;
    } catch {
      // ignore storage errors
    }
    return 'system';
  });

  // Synchronize theme mode (System / Light / Dark) with html.dark class
  useEffect(() => {
    try {
      localStorage.setItem('audience_portal_theme', themeMode);
    } catch {
      // ignore storage errors
    }

    const mediaQuery = window.matchMedia('(prefers-color-scheme: dark)');
    const applyTheme = () => {
      const useDark = themeMode === 'dark' || (themeMode === 'system' && mediaQuery.matches);
      document.documentElement.classList.toggle('dark', useDark);
    };

    applyTheme();
    mediaQuery.addEventListener('change', applyTheme);
    return () => mediaQuery.removeEventListener('change', applyTheme);
  }, [themeMode]);

  const handleCycleTheme = () => {
    setThemeMode((prev) => (prev === 'system' ? 'light' : prev === 'light' ? 'dark' : 'system'));
  };

  // Restore draft from localStorage if present (and not a greeting)
  useEffect(() => {
    try {
      const saved = localStorage.getItem('staples_audience_draft');
      if (saved) {
        const parsed = JSON.parse(saved);
        if (
          parsed.name &&
          parsed.audience_type &&
          !['greeting', 'hello', 'hi', 'test'].includes(parsed.name.toLowerCase())
        ) {
          setAudienceData(parsed);
        } else if (parsed.name && ['greeting', 'hello', 'hi', 'test'].includes(parsed.name.toLowerCase())) {
          localStorage.removeItem('staples_audience_draft');
        }
      }
    } catch (e) {
      console.error('Error loading draft from storage:', e);
    }
  }, []);

  const handleSelectNavTab = (tabId: string) => {
    setCurrentNavTab(tabId);
    if (tabId === 'builder') {
      setBuilderMode('guided');
    } else if (tabId === 'reports' || tabId === 'analytics') {
      setBuilderMode('reports');
    }
  };

  const handleSubmit = async () => {
    setIsJobSubmitted(true);
    setSubmissionId((prev) => prev + 1);

    const cleanName = (audienceData.name || 'custom_audience')
      .trim()
      .replace(/[^a-zA-Z0-9_-]/g, '_')
      .replace(/_+/g, '_');
    const filename = `${cleanName}.yml`;

    setGitPushStatus({
      loading: true,
      filename,
    });

    setSubmitSuccessNotice(
      `Audience "${audienceData.name}" submitted. Pushing YAML to dev branch under requests/${filename}...`
    );

    try {
      const yamlContent = generateYamlConfig(audienceData);
      const res = await pushYamlToGitRepo(yamlContent, audienceData.name);
      setGitPushStatus({
        loading: false,
        success: res.success,
        message: res.message,
        filename: res.filename || filename,
        branch: res.branch || 'dev',
      });
      if (res.success) {
        setSubmitSuccessNotice(
          `Audience "${audienceData.name}" submitted & YAML pushed to dev branch under requests/${filename}.`
        );
      }
    } catch (e: any) {
      setGitPushStatus({
        loading: false,
        success: false,
        message: `Failed to push YAML: ${e?.message || 'Error'}`,
        filename,
        branch: 'dev',
      });
    }

    setTimeout(() => setSubmitSuccessNotice(null), 6000);
  };

  const handleExportYaml = () => {
    const yamlString = generateYamlConfig(audienceData);
    const blob = new Blob([yamlString], { type: 'text/yaml;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.setAttribute('download', `${audienceData.name || 'custom_audience'}.yml`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  const handleNewAudience = () => {
    setIsJobSubmitted(false);
    setSubmissionId(0);
    setGitPushStatus(null);
    setAudienceData({
      name: 'Custom-Audience-Request',
      audience_type: 'active_purchasers',
      channel: 'SA',
      buyer_strategy: 'active',
      filters: {},
      params: {
        lookback_months: 24,
        max_emails: 999,
      },
      flags: {
        active: 'Y',
        automatic_refresh: 'N',
        refresh_frequency: 'monthly',
        onetime: 'Y',
      },
    });
  };

  return (
    <div className="min-h-screen bg-slate-100 flex flex-col font-sans text-slate-800">
      {/* Top Header */}
      <Header
        onNewAudience={handleNewAudience}
        onExportYaml={handleExportYaml}
        onContactSupport={() => setIsContactModalOpen(true)}
        themeMode={themeMode}
        onCycleTheme={handleCycleTheme}
      />

      {/* Main workspace container with Left Sidebar */}
      <div className="flex-1 flex overflow-hidden">
        {/* Left Sidebar */}
        <Sidebar
          currentTab={currentNavTab}
          onSelectTab={handleSelectNavTab}
          isCollapsed={isSidebarCollapsed}
          onToggleCollapse={() => setIsSidebarCollapsed(!isSidebarCollapsed)}
        />

        {/* Center/Right Content Area */}
        <main className="flex-1 overflow-y-auto pb-24">
          <div className="max-w-[1720px] mx-auto p-6 space-y-5">
            {/* Top Title Bar */}
            <div className="flex items-center justify-between pb-1">
              <h1 className="text-xl font-black text-slate-900 tracking-tight">
                {builderMode === 'reports' ? 'Audience & Campaign Reports' : 'Target Audience Builder'}
              </h1>

              {/* Mode Switcher Tabs (Guided Form, AI Assistant, Reports) */}
              <div className="flex items-center space-x-1.5 bg-white border border-slate-200 p-1 rounded-lg shadow-xs">
                <button
                  type="button"
                  onClick={() => {
                    setBuilderMode('guided');
                    setCurrentNavTab('builder');
                  }}
                  className={`py-1.5 px-4 rounded text-xs font-bold transition-all ${
                    builderMode === 'guided'
                      ? 'bg-[#CC0000] text-white shadow-xs'
                      : 'text-slate-600 hover:text-slate-900 hover:bg-slate-50'
                  }`}
                >
                  Guided Form
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setBuilderMode('conversational');
                    setCurrentNavTab('builder');
                  }}
                  className={`py-1.5 px-4 rounded text-xs font-bold transition-all ${
                    builderMode === 'conversational'
                      ? 'bg-[#CC0000] text-white shadow-xs'
                      : 'text-slate-600 hover:text-slate-900 hover:bg-slate-50'
                  }`}
                >
                  AI Assistant
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setBuilderMode('reports');
                    setCurrentNavTab('reports');
                  }}
                  className={`py-1.5 px-4 rounded text-xs font-bold transition-all ${
                    builderMode === 'reports'
                      ? 'bg-[#CC0000] text-white shadow-xs'
                      : 'text-slate-600 hover:text-slate-900 hover:bg-slate-50'
                  }`}
                >
                  Reports
                </button>
              </div>
            </div>

            {/* Submission alert */}
            {submitSuccessNotice && (
              <div className="bg-emerald-600 text-white p-4 rounded-lg shadow-md flex items-center justify-between text-xs font-semibold animate-fadeIn">
                <span>{submitSuccessNotice}</span>
                <button
                  type="button"
                  onClick={() => setSubmitSuccessNotice(null)}
                  className="bg-emerald-700 hover:bg-emerald-800 px-2 py-1 rounded text-white"
                >
                  Dismiss
                </button>
              </div>
            )}

            {/* 2-column layout */}
            <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
              {/* Main Panel (7 cols on XL) */}
              <div className="xl:col-span-7 space-y-5">
                {builderMode === 'guided' ? (
                  <GuidedForm
                    data={audienceData}
                    onChange={(updated) => setAudienceData(updated)}
                    onSubmit={handleSubmit}
                  />
                ) : builderMode === 'conversational' ? (
                  <div className="bg-white border border-slate-200 rounded-lg p-6 shadow-xs">
                    <ConversationalAgent
                      onApplyCriteria={(partial) => {
                        if (
                          partial.name &&
                          ['greeting', 'hello', 'hi', 'test', 'untitled'].includes(partial.name.toLowerCase())
                        ) {
                          return;
                        }
                        setAudienceData((prev) => ({
                          ...prev,
                          ...partial,
                          filters:
                            partial.filters && Object.keys(partial.filters).length > 0
                              ? { ...partial.filters }
                              : prev.filters,
                          params: partial.params ? { ...prev.params, ...partial.params } : prev.params,
                          flags: partial.flags ? { ...prev.flags, ...partial.flags } : prev.flags,
                          file_name: partial.file_name
                            ? { ...prev.file_name, ...partial.file_name }
                            : prev.file_name,
                        }));
                      }}
                      onSwitchToGuided={() => setBuilderMode('guided')}
                    />
                  </div>
                ) : (
                  /* Reports View (Requirement 3) */
                  <ReportsView />
                )}
              </div>

              {/* Right Panel: Request Workflow matching Image 1 with "Push" button (5 cols on XL) */}
              <div className="xl:col-span-5 space-y-5 sticky top-6">
                <RightPanel
                  isSubmitted={isJobSubmitted}
                  submissionId={submissionId}
                  audienceName={audienceData.name}
                  audienceData={audienceData}
                  currentNavTab={currentNavTab}
                  gitPushStatus={gitPushStatus}
                  onReset={() => {
                    setIsJobSubmitted(false);
                    setSubmissionId(0);
                    setGitPushStatus(null);
                    setSubmitSuccessNotice(null);
                  }}
                  onStartExecution={handleSubmit}
                />
              </div>
            </div>
          </div>
        </main>
      </div>

      {/* Floating Bottom Action Bar */}
      <BottomActionBar
        data={audienceData}
        onReview={() => {
          setBuilderMode('guided');
          window.scrollTo({ top: 0, behavior: 'smooth' });
        }}
        onSubmit={handleSubmit}
      />

      {/* Contact Team Modal */}
      {isContactModalOpen && (
        <div className="fixed inset-0 bg-slate-900/60 flex items-center justify-center p-4 z-50">
          <div className="bg-white rounded-lg max-w-md w-full p-6 space-y-4 shadow-2xl">
            <h3 className="text-sm font-bold text-slate-900 uppercase tracking-wide">
              Audience Engineering Support
            </h3>
            <p className="text-xs text-slate-600 leading-relaxed">
              For questions regarding custom criteria or activation:
            </p>
            <div className="bg-slate-50 p-3 rounded border border-slate-200 text-xs font-mono space-y-1">
              <div>Email: audience-engineering@staples.com</div>
              <div>Slack: #custom-audience-support</div>
            </div>
            <div className="flex justify-end pt-2">
              <button
                type="button"
                onClick={() => setIsContactModalOpen(false)}
                className="bg-slate-900 text-white text-xs font-semibold px-4 py-2 rounded"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default App;
