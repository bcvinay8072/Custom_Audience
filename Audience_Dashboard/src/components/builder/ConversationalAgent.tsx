import React, { useState } from 'react';
import { processConversationalMessage, ExtractedCriteria } from '../../utils/aiAgent';
import { AudienceRequest } from '../../types/audience';

interface ConversationalAgentProps {
  onApplyCriteria: (partial: Partial<AudienceRequest>) => void;
  onSwitchToGuided: () => void;
}

interface Message {
  role: 'user' | 'assistant';
  content: string;
  extracted?: ExtractedCriteria;
  partialRequest?: Partial<AudienceRequest>;
}

const SAMPLE_INTAKE = `Vendor: DYMO
BU: SB
Campaign length: Nov 15 - Dec 31
Cadence: NA
Audience name: SB DYMO Label printer and label makers past purchasers
Audience Logic: All past purchasers of DYMO label printers and label makers in the last 24 months`;

const INITIAL_MESSAGES: Message[] = [
  {
    role: 'assistant',
    content:
      "Hello! How can I help you build your audience today? You can describe who you'd like to target in plain English (e.g. 'Target past buyers of DYMO printers in SA over the last 24 months') or paste a campaign intake form.",
  },
  {
    role: 'user',
    content:
      'Build an audience for Q3 Workplace Refresh targeting US Education and Tech companies with 51-200 employees and $2,500 min spend',
  },
  {
    role: 'assistant',
    content:
      "Got it! I'll set up an audience targeting US Education and Tech companies with 51-200 employees and a minimum spend of $2,500 for your Q3 Workplace Refresh campaign. Here's the configuration for that audience:\n\nLet me know if you need any adjustments or additional configurations!",
    extracted: {
      campaign_name: 'Q3-Workplace-Refresh',
      channel: 'SA',
      audience_type: 'targeted_companies' as any,
      lookback_months: 24,
      cadence: 'One-time (NA)',
      is_onetime: true,
    },
    partialRequest: {
      name: 'Q3-Workplace-Refresh',
      channel: 'SA',
      audience_type: 'vertical_market',
      buyer_strategy: 'vertical_market',
      params: { lookback_months: 24, max_emails: 999 },
      filters: {
        industry: { value: 'Education, Technology' },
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
    },
  },
];

export const ConversationalAgent: React.FC<ConversationalAgentProps> = ({
  onApplyCriteria,
  onSwitchToGuided,
}) => {
  const [messages, setMessages] = useState<Message[]>(INITIAL_MESSAGES);
  const [inputPrompt, setInputPrompt] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [activePartial, setActivePartial] = useState<Partial<AudienceRequest> | null>(
    INITIAL_MESSAGES[2]?.partialRequest || null
  );
  const [appliedNotice, setAppliedNotice] = useState<string | null>(null);

  const handleSend = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (!inputPrompt.trim() || isLoading) return;

    const userText = inputPrompt.trim();
    setInputPrompt('');

    const newMessages: Message[] = [...messages, { role: 'user', content: userText }];
    setMessages(newMessages);
    setIsLoading(true);

    try {
      const result = await processConversationalMessage(userText, messages);

      const assistantMsg: Message = {
        role: 'assistant',
        content: result.message,
        extracted: result.isAudienceCriteria ? result.criteria : undefined,
        partialRequest: result.isAudienceCriteria ? result.updatedRequestPartial : undefined,
      };

      setMessages([...newMessages, assistantMsg]);

      if (result.isAudienceCriteria && result.updatedRequestPartial) {
        setActivePartial(result.updatedRequestPartial);
        onApplyCriteria(result.updatedRequestPartial);
        setAppliedNotice(result.updatedRequestPartial.name || 'Audience config updated');
      }
    } catch {
      setMessages([
        ...newMessages,
        {
          role: 'assistant',
          content: 'I had trouble processing that. Please try again or switch to the guided form.',
        },
      ]);
    } finally {
      setIsLoading(false);
    }
  };

  const handleApplyNow = (partial?: Partial<AudienceRequest>) => {
    const toApply = partial || activePartial;
    if (toApply) {
      onApplyCriteria(toApply);
      setAppliedNotice(toApply.name || 'Audience config updated');
    }
  };

  const handleLoadSample = () => {
    setInputPrompt(SAMPLE_INTAKE);
  };

  return (
    <div className="space-y-4">
      {/* Header */}
      <div className="flex items-center justify-between pb-3 border-b border-slate-200">
        <div className="flex items-center space-x-2">
          <span className="w-2.5 h-2.5 rounded-full bg-emerald-500" />
          <h3 className="text-sm font-bold text-slate-900 tracking-tight">
            Conversational Audience Builder
          </h3>
        </div>
        <div className="flex items-center space-x-2">
          <button
            type="button"
            onClick={handleLoadSample}
            className="text-[11px] font-semibold text-[#CC0000] hover:text-red-700 bg-red-50 hover:bg-red-100 border border-red-200 px-2.5 py-1 rounded transition-colors"
          >
            Insert Sample Intake
          </button>
        </div>
      </div>

      {appliedNotice && (
        <div className="bg-emerald-50 border border-emerald-300 text-emerald-800 px-3.5 py-2.5 rounded-lg flex items-center justify-between text-xs font-semibold animate-fadeIn">
          <div className="flex items-center space-x-2">
            <span className="w-2 h-2 rounded-full bg-emerald-600" />
            <span>
              Applied to configuration:{' '}
              <code className="bg-emerald-100 px-1.5 py-0.5 rounded text-emerald-900 font-mono">
                {appliedNotice}
              </code>
            </span>
          </div>
          <button
            type="button"
            onClick={onSwitchToGuided}
            className="text-[11px] bg-emerald-600 hover:bg-emerald-700 text-white px-2.5 py-1 rounded transition-colors"
          >
            Review in Form
          </button>
        </div>
      )}

      {/* Chat scroll box */}
      <div className="space-y-4 max-h-[500px] overflow-y-auto pr-1">
        {messages.map((m, idx) => (
          <div key={idx} className="space-y-2">
            {m.role === 'user' ? (
              <div className="flex justify-end">
                <div className="bg-slate-100 text-slate-900 text-xs font-medium p-3 rounded-lg max-w-[85%] border border-slate-200 whitespace-pre-wrap font-sans leading-relaxed">
                  {m.content}
                </div>
              </div>
            ) : (
              <div className="flex items-start space-x-3">
                <div className="w-7 h-7 rounded bg-[#CC0000] text-white text-xs font-black flex items-center justify-center shrink-0 mt-0.5 shadow-xs">
                  S
                </div>
                <div className="space-y-2.5 flex-1">
                  <div className="bg-white border border-slate-200 text-slate-800 text-xs p-3.5 rounded-lg shadow-xs">
                    <p className="font-medium whitespace-pre-wrap leading-relaxed">{m.content}</p>

                    {/* ONLY display criteria box if real criteria were extracted */}
                    {m.extracted && m.extracted.campaign_name && (
                      <div className="bg-slate-50 border border-slate-200 rounded-md p-3 mt-3 space-y-1.5 font-mono text-[11px]">
                        {m.extracted.campaign_name && (
                          <div className="flex justify-between py-0.5 border-b border-slate-200">
                            <span className="text-slate-500 font-sans">Audience Name:</span>
                            <span className="font-bold text-slate-900">{m.extracted.campaign_name}</span>
                          </div>
                        )}
                        {m.extracted.channel && (
                          <div className="flex justify-between py-0.5 border-b border-slate-200">
                            <span className="text-slate-500 font-sans">Channel / BU:</span>
                            <span className="font-bold text-slate-900">{m.extracted.channel}</span>
                          </div>
                        )}
                        {m.extracted.audience_type && (
                          <div className="flex justify-between py-0.5 border-b border-slate-200">
                            <span className="text-slate-500 font-sans">Strategy Type:</span>
                            <span className="font-bold text-slate-900">{m.extracted.audience_type}</span>
                          </div>
                        )}
                        {m.extracted.vendor && (
                          <div className="flex justify-between py-0.5 border-b border-slate-200">
                            <span className="text-slate-500 font-sans">Vendor:</span>
                            <span className="font-bold text-slate-900">{m.extracted.vendor}</span>
                          </div>
                        )}
                        {m.extracted.product_category && (
                          <div className="flex justify-between py-0.5 border-b border-slate-200">
                            <span className="text-slate-500 font-sans">Category:</span>
                            <span className="font-bold text-slate-900">{m.extracted.product_category}</span>
                          </div>
                        )}
                        {m.extracted.lookback_months != null && m.extracted.lookback_months > 0 && (
                          <div className="flex justify-between py-0.5 border-b border-slate-200">
                            <span className="text-slate-500 font-sans">Lookback Window:</span>
                            <span className="font-bold text-slate-900">{m.extracted.lookback_months} Months</span>
                          </div>
                        )}
                        {m.extracted.is_onetime !== undefined && (
                          <div className="flex justify-between py-0.5">
                            <span className="text-slate-500 font-sans">Cadence:</span>
                            <span className="font-bold text-slate-900">
                              {m.extracted.is_onetime
                                ? 'One-time (NA)'
                                : `Recurring (${m.extracted.refresh_frequency || 'monthly'})`}
                            </span>
                          </div>
                        )}
                      </div>
                    )}
                  </div>

                  {m.partialRequest && (
                    <div className="flex items-center space-x-2">
                      <button
                        type="button"
                        onClick={() => handleApplyNow(m.partialRequest)}
                        className="bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold px-3 py-1.5 rounded transition-colors"
                      >
                        Re-apply to Config
                      </button>
                      <button
                        type="button"
                        onClick={onSwitchToGuided}
                        className="bg-white border border-slate-300 hover:bg-slate-50 text-slate-700 text-xs font-semibold px-3 py-1.5 rounded transition-colors"
                      >
                        Edit in Form
                      </button>
                    </div>
                  )}
                </div>
              </div>
            )}
          </div>
        ))}

        {isLoading && (
          <div className="flex items-center space-x-2 text-xs text-slate-500 font-mono">
            <span className="w-2 h-2 rounded-full bg-slate-400 animate-ping" />
            <span>Thinking...</span>
          </div>
        )}
      </div>

      {/* Multi-line input form */}
      <form onSubmit={handleSend} className="space-y-2 pt-2 border-t border-slate-200">
        <textarea
          rows={3}
          value={inputPrompt}
          onChange={(e) => setInputPrompt(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey) {
              e.preventDefault();
              handleSend();
            }
          }}
          placeholder="Ask a question or describe an audience (e.g. 'Target past buyers of DYMO printers over the last 24 months'). Press Enter to send."
          className="w-full text-xs font-sans border border-slate-300 rounded-lg p-3 focus:border-[#CC0000] focus:ring-1 focus:ring-[#CC0000] bg-white text-slate-900 shadow-xs leading-relaxed"
          disabled={isLoading}
        />
        <div className="flex items-center justify-between">
          <span className="text-[11px] text-slate-400">
            Shift + Enter for new line. Enter to send.
          </span>
          <button
            type="submit"
            disabled={!inputPrompt.trim() || isLoading}
            className="bg-[#CC0000] hover:bg-red-700 disabled:bg-slate-200 text-white text-xs font-bold px-4 py-2 rounded shadow-xs transition-colors"
          >
            {isLoading ? 'Processing...' : 'Send'}
          </button>
        </div>
      </form>
    </div>
  );
};
