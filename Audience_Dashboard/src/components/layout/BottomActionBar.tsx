import React from 'react';
import { AudienceRequest } from '../../types/audience';

interface BottomActionBarProps {
  data?: AudienceRequest;
  onReview: () => void;
  onSubmit: () => void;
}

export const BottomActionBar: React.FC<BottomActionBarProps> = ({
  onReview,
  onSubmit,
}) => {
  return (
    <div className="fixed bottom-0 left-0 right-0 bg-white border-t border-slate-200 px-6 py-3 flex items-center justify-end space-x-3 shadow-lg z-30">
      <button
        type="button"
        onClick={onReview}
        className="bg-white border border-slate-300 hover:bg-slate-50 text-slate-700 text-xs font-semibold px-4 py-2 rounded shadow-xs transition-colors"
      >
        Review criteria
      </button>
      <button
        type="button"
        onClick={onSubmit}
        className="bg-[#CC0000] hover:bg-red-700 text-white text-xs font-bold px-5 py-2 rounded shadow transition-colors flex items-center space-x-1.5"
      >
        <span>Submit & build audience</span>
        <span className="text-xs">→</span>
      </button>
    </div>
  );
};
