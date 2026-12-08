import React, { useState } from 'react';

interface FileDropzoneProps {
  title?: string;
  inputId?: string;
  currentFileName?: string;
  embedded?: boolean;
  onFileUploaded?: (fileName: string) => void;
  onFileCleared?: () => void;
}

export const FileDropzone: React.FC<FileDropzoneProps> = ({
  title,
  inputId = 'file-upload',
  currentFileName = '',
  embedded = false,
  onFileUploaded,
  onFileCleared,
}) => {
  const [fileSize, setFileSize] = useState<string>('');
  const [isDragging, setIsDragging] = useState(false);

  const handleDragOver = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragging(true);
  };

  const handleDragLeave = () => {
    setIsDragging(false);
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragging(false);
    if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
      processFile(e.dataTransfer.files[0]);
    }
  };

  const handleFileInput = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files && e.target.files.length > 0) {
      processFile(e.target.files[0]);
    }
  };

  const processFile = (file: File) => {
    setFileSize(`${(file.size / 1024).toFixed(1)} KB`);
    if (onFileUploaded) {
      onFileUploaded(file.name);
    }
  };

  const handleClear = () => {
    setFileSize('');
    if (onFileCleared) {
      onFileCleared();
    }
  };

  const body = (
    <>
      {title && (
        <div className="flex items-center justify-between mb-2">
          <span className="text-[11px] font-bold text-slate-700 uppercase tracking-wide">
            {title}
          </span>
          <span className="text-[11px] font-mono text-slate-400">.csv, .xlsx, .txt</span>
        </div>
      )}

      <div
        onDragOver={handleDragOver}
        onDragLeave={handleDragLeave}
        onDrop={handleDrop}
        className={`border-2 border-dashed rounded-lg ${embedded ? 'p-4' : 'p-5'} text-center transition-colors cursor-pointer ${
          isDragging
            ? 'border-[#CC0000] bg-red-50/40'
            : 'border-slate-300 hover:border-slate-400 bg-slate-50/60'
        }`}
      >
        <input
          type="file"
          id={inputId}
          className="hidden"
          accept=".csv,.xlsx,.txt"
          onChange={handleFileInput}
        />
        <label htmlFor={inputId} className="cursor-pointer block">
          <div className="text-xs font-semibold text-slate-700">
            Drag and drop file or <span className="text-[#CC0000] underline font-bold">browse</span> to upload
          </div>
          {!title && (
            <div className="text-[10px] font-mono text-slate-400 mt-1">
              Supported formats: .csv, .xlsx, .txt
            </div>
          )}
        </label>
      </div>

      {currentFileName && (
        <div className="mt-2.5 flex items-center justify-between bg-slate-50 border border-slate-200 px-3 py-1.5 rounded text-xs">
          <div className="flex items-center space-x-2 truncate">
            <span className="font-mono text-[10px] bg-emerald-100 text-emerald-700 dark:bg-emerald-900/50 dark:text-emerald-300 px-1.5 py-0.5 rounded uppercase font-semibold">
              Selected
            </span>
            <span className="font-medium text-slate-800 truncate">{currentFileName}</span>
            {fileSize && <span className="text-slate-400 font-mono text-[11px]">({fileSize})</span>}
          </div>
          <button
            type="button"
            onClick={handleClear}
            className="text-slate-400 hover:text-rose-600 font-bold px-1.5"
            title="Remove file"
          >
            X
          </button>
        </div>
      )}
    </>
  );

  if (embedded) {
    return <div className="pt-1">{body}</div>;
  }

  return <div className="bg-white border border-slate-200 rounded-lg p-5">{body}</div>;
};
