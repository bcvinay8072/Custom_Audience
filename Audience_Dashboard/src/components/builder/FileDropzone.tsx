import React, { useState } from 'react';

interface FileDropzoneProps {
  onFileUploaded?: (fileName: string, type: 'seed' | 'suppression') => void;
}

export const FileDropzone: React.FC<FileDropzoneProps> = ({ onFileUploaded }) => {
  const [uploadedFiles, setUploadedFiles] = useState<{ name: string; size: string; type: string }[]>([]);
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
      processFiles(e.dataTransfer.files);
    }
  };

  const handleFileInput = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files && e.target.files.length > 0) {
      processFiles(e.target.files);
    }
  };

  const processFiles = (files: FileList) => {
    const newFiles = Array.from(files).map((f) => ({
      name: f.name,
      size: `${(f.size / 1024).toFixed(1)} KB`,
      type: f.name.toLowerCase().includes('suppress') ? 'suppression' : 'seed',
    }));
    setUploadedFiles((prev) => [...prev, ...newFiles]);
    if (onFileUploaded && newFiles[0]) {
      onFileUploaded(newFiles[0].name, newFiles[0].type as 'seed' | 'suppression');
    }
  };

  const removeFile = (index: number) => {
    setUploadedFiles((prev) => prev.filter((_, i) => i !== index));
  };

  return (
    <div className="bg-white border border-slate-200 rounded-lg p-5">
      <div className="flex items-center justify-between mb-3">
        <div className="flex items-center space-x-2">
          <span className="text-xs font-bold text-slate-800 uppercase tracking-wide">
            Upload Seed or Suppression CSV / XLSX (Optional)
          </span>
        </div>
        <span className="text-[11px] font-mono text-slate-400">Supported: .csv, .xlsx, .txt</span>
      </div>

      <div
        onDragOver={handleDragOver}
        onDragLeave={handleDragLeave}
        onDrop={handleDrop}
        className={`border-2 border-dashed rounded-lg p-6 text-center transition-colors cursor-pointer ${
          isDragging
            ? 'border-[#CC0000] bg-red-50/40'
            : 'border-slate-300 hover:border-slate-400 bg-slate-50/60'
        }`}
      >
        <input
          type="file"
          id="file-upload"
          className="hidden"
          multiple
          accept=".csv,.xlsx,.txt"
          onChange={handleFileInput}
        />
        <label htmlFor="file-upload" className="cursor-pointer">
          <div className="text-xs font-semibold text-slate-700">
            Drag and drop files or <span className="text-[#CC0000] underline font-bold">browse</span> to upload seed or suppression lists
          </div>
          <p className="text-[11px] text-slate-400 mt-1">
            Files placed in volume storage at /Volumes/staples_b2b/uploads/
          </p>
        </label>
      </div>

      {uploadedFiles.length > 0 && (
        <div className="mt-3 space-y-2">
          {uploadedFiles.map((file, idx) => (
            <div
              key={idx}
              className="flex items-center justify-between bg-slate-50 border border-slate-200 px-3 py-1.5 rounded text-xs"
            >
              <div className="flex items-center space-x-2 truncate">
                <span className="font-mono text-[10px] bg-slate-200 text-slate-700 px-1 py-0.5 rounded uppercase">
                  {file.type}
                </span>
                <span className="font-medium text-slate-800 truncate">{file.name}</span>
                <span className="text-slate-400 font-mono text-[11px]">({file.size})</span>
              </div>
              <button
                type="button"
                onClick={() => removeFile(idx)}
                className="text-slate-400 hover:text-rose-600 font-bold px-1.5"
              >
                X
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};

