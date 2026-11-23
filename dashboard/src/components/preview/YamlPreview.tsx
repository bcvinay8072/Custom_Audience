import React, { useState } from 'react';
import { AudienceRequest } from '../../types/audience';
import { generateYamlConfig } from '../../utils/yamlGenerator';
import { validateAudienceRequest } from '../../utils/validation';
import { parseYamlToAudienceRequest } from '../../utils/yamlParser';

interface YamlPreviewProps {
  data: AudienceRequest;
  branchName?: string;
  commitHash?: string;
  onContactTeam?: () => void;
  onImportYaml?: (request: AudienceRequest) => void;
}

export const YamlPreview: React.FC<YamlPreviewProps> = ({
  data,
  branchName = 'feature/q3-workplace-refresh',
  commitHash = 'a8f92b',
  onContactTeam,
  onImportYaml,
}) => {
  const [copied, setCopied] = useState(false);
  const [isEditable, setIsEditable] = useState(false);
  const [customYaml, setCustomYaml] = useState('');
  const [importStatus, setImportStatus] = useState<string | null>(null);

  const generatedYaml = generateYamlConfig(data);
  const displayYaml = isEditable ? customYaml : generatedYaml;

  const issues = validateAudienceRequest(data);
  const hasErrors = issues.some((i) => i.type === 'error');

  const handleCopy = () => {
    navigator.clipboard.writeText(displayYaml);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const handleToggleEdit = () => {
    if (!isEditable) {
      setCustomYaml(generatedYaml);
      setIsEditable(true);
    } else {
      setIsEditable(false);
    }
  };

  const handleLoadIntoForm = () => {
    try {
      const textToParse = isEditable ? customYaml : generatedYaml;
      const parsed = parseYamlToAudienceRequest(textToParse);
      if (onImportYaml) {
        onImportYaml(parsed);
        setImportStatus('Successfully synchronized YAML to Form!');
        setTimeout(() => setImportStatus(null), 3000);
      }
    } catch (err) {
      setImportStatus(`Parse error: ${(err as Error).message}`);
      setTimeout(() => setImportStatus(null), 4000);
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Tab') {
      e.preventDefault();
      const textarea = e.currentTarget;
      const start = textarea.selectionStart;
      const end = textarea.selectionEnd;
      const value = textarea.value;

      if (e.shiftKey) {
        // Shift + Tab: Dedent 2 spaces
        const lineStart = value.lastIndexOf('\n', start - 1) + 1;
        if (value.slice(lineStart, lineStart + 2) === '  ') {
          const newValue = value.slice(0, lineStart) + value.slice(lineStart + 2);
          setCustomYaml(newValue);
          setTimeout(() => {
            textarea.selectionStart = Math.max(start - 2, lineStart);
            textarea.selectionEnd = Math.max(end - 2, lineStart);
          }, 0);
        }
      } else {
        // Tab: Insert 2 spaces (standard YAML indentation)
        const newValue = value.substring(0, start) + '  ' + value.substring(end);
        setCustomYaml(newValue);
        setTimeout(() => {
          textarea.selectionStart = textarea.selectionEnd = start + 2;
        }, 0);
      }
    } else if (e.key === 'Enter') {
      // Auto-indent on Enter
      const textarea = e.currentTarget;
      const start = textarea.selectionStart;
      const value = textarea.value;

      // Find current line
      const lineStart = value.lastIndexOf('\n', start - 1) + 1;
      const currentLine = value.substring(lineStart, start);
      const match = currentLine.match(/^(\s*)/);
      let indent = match ? match[1] : '';

      // If line ends with ':' add 2 more spaces for child block
      if (currentLine.trimEnd().endsWith(':') || currentLine.trimEnd().startsWith('-')) {
        indent += '  ';
      }

      if (indent.length > 0) {
        e.preventDefault();
        const end = textarea.selectionEnd;
        const newValue = value.substring(0, start) + '\n' + indent + value.substring(end);
        setCustomYaml(newValue);
        setTimeout(() => {
          textarea.selectionStart = textarea.selectionEnd = start + 1 + indent.length;
        }, 0);
      }
    }
  };

  return (
    <div className="bg-white border border-slate-200 rounded-lg shadow-sm overflow-hidden flex flex-col">
      {/* Branch & Commit Header */}
      <div className="px-4 py-3 bg-slate-50 border-b border-slate-200 flex items-center justify-between text-xs">
        <div className="flex items-center space-x-2">
          <span className="font-mono text-slate-500 text-[11px]">Branch:</span>
          <span className="font-mono font-bold text-slate-800">{branchName}</span>
        </div>
        <div className="flex items-center space-x-2">
          <span className="w-2 h-2 rounded-full bg-emerald-500" />
          <span className="text-[11px] font-mono text-slate-600">
            Pushed • Commit #{commitHash}
          </span>
        </div>
      </div>

      {/* Title & Actions Bar */}
      <div className="px-4 py-2.5 bg-slate-900 text-white flex items-center justify-between">
        <span className="text-xs font-bold tracking-wide">Preview of config.yaml</span>
        <div className="flex items-center space-x-2">
          {isEditable && (
            <button
              type="button"
              onClick={handleLoadIntoForm}
              className="text-[11px] px-2.5 py-1 rounded bg-[#CC0000] hover:bg-red-700 text-white font-bold transition-colors shadow-xs"
              title="Parse edited YAML and update builder form"
            >
              Load into Form
            </button>
          )}
          <button
            type="button"
            onClick={handleToggleEdit}
            className="text-[11px] px-2 py-1 rounded bg-slate-800 hover:bg-slate-700 text-slate-300 font-mono transition-colors"
          >
            {isEditable ? 'Reset Auto-Sync' : 'Edit Manually'}
          </button>
          <button
            type="button"
            onClick={handleCopy}
            className="text-[11px] px-2 py-1 rounded bg-slate-800 hover:bg-slate-700 text-slate-300 font-mono transition-colors"
          >
            {copied ? 'Copied!' : 'Copy YAML'}
          </button>
        </div>
      </div>

      {/* Sync Status Banner */}
      {importStatus && (
        <div
          className={`px-4 py-2 text-xs font-semibold flex items-center justify-between ${
            importStatus.startsWith('Parse error')
              ? 'bg-rose-100 text-rose-800 border-b border-rose-200'
              : 'bg-emerald-100 text-emerald-800 border-b border-emerald-200'
          }`}
        >
          <span>{importStatus}</span>
          <button
            onClick={() => setImportStatus(null)}
            className="font-bold hover:opacity-80 px-1"
          >
            x
          </button>
        </div>
      )}

      {/* Validation status callout */}
      {hasErrors ? (
        <div className="px-4 py-2.5 bg-rose-50 border-b border-rose-200 flex items-center justify-between text-xs text-rose-900">
          <div className="flex items-center space-x-2">
            <span className="w-2 h-2 rounded-full bg-rose-600" />
            <span className="font-medium">
              Config validation warning: Missing required criteria or schema field
            </span>
          </div>
          <button
            type="button"
            onClick={onContactTeam}
            className="text-[11px] font-semibold bg-white border border-rose-300 hover:bg-rose-100 text-rose-800 px-2 py-1 rounded transition-colors"
          >
            Contact Audience Team
          </button>
        </div>
      ) : (
        <div className="px-4 py-2 bg-emerald-50 border-b border-emerald-200 flex items-center justify-between text-xs text-emerald-900">
          <div className="flex items-center space-x-2">
            <span className="w-2 h-2 rounded-full bg-emerald-600" />
            <span className="font-medium">Config schema valid. LiveRamp taxonomy ready.</span>
          </div>
          <span className="text-[10px] font-mono text-emerald-700">VALIDATED</span>
        </div>
      )}

      {/* YAML Code Box */}
      <div className="bg-slate-950 font-mono text-xs text-slate-200 overflow-x-auto max-h-[420px] overflow-y-auto leading-relaxed select-text">
        {isEditable && (
          <div className="bg-slate-900 border-b border-slate-800 px-4 py-1.5 flex items-center justify-between text-[11px] text-slate-400">
            <span>Editor Mode (YAML space indentation enabled)</span>
            <span className="font-mono text-slate-500">
              Tab = 2 spaces • Shift+Tab = dedent • Enter = auto-indent
            </span>
          </div>
        )}

        <div className="p-4 flex">
          {isEditable ? (
            <div className="w-full flex">
              {/* Line numbers for edit mode */}
              <div className="pr-3 text-slate-600 text-[11px] select-none text-right font-mono leading-relaxed">
                {customYaml.split('\n').map((_, idx) => (
                  <div key={idx}>{idx + 1}</div>
                ))}
              </div>

              {/* Textarea with Tab indentation */}
              <textarea
                value={customYaml}
                onChange={(e) => setCustomYaml(e.target.value)}
                onKeyDown={handleKeyDown}
                rows={Math.max(16, customYaml.split('\n').length)}
                spellCheck={false}
                className="w-full bg-transparent text-emerald-400 font-mono text-xs outline-none resize-none leading-relaxed overflow-hidden"
              />
            </div>
          ) : (
            <pre className="text-slate-300 w-full">
              {displayYaml.split('\n').map((line, idx) => {
                const isKey = line.includes(':') && !line.trim().startsWith('-');
                return (
                  <div key={idx} className="table-row">
                    <span className="table-cell pr-4 text-slate-600 text-[10px] select-none text-right">
                      {idx + 1}
                    </span>
                    <span className={`table-cell ${isKey ? 'text-amber-300 font-medium' : 'text-slate-300'}`}>
                      {line}
                    </span>
                  </div>
                );
              })}
            </pre>
          )}
        </div>
      </div>
    </div>
  );
};

