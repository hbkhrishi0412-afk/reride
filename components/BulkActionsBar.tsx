import React, { memo } from 'react';
import useIsMobileApp from '../hooks/useIsMobileApp';

interface BulkActionsBarProps {
  selectedCount: number;
  totalCount: number;
  onSelectAll: () => void;
  onDeselectAll: () => void;
  onBulkDelete?: () => void;
  onBulkMarkAsSold?: () => void;
  onBulkFeature?: () => void;
  onBulkExport?: () => void;
  isProcessing?: boolean;
}

/**
 * Bulk Actions Bar - Website Only Feature
 * Provides bulk operations for selected vehicles/listings
 */
const BulkActionsBar: React.FC<BulkActionsBarProps> = memo(
  ({
    selectedCount,
    totalCount,
    onSelectAll,
    onDeselectAll,
    onBulkDelete,
    onBulkMarkAsSold,
    onBulkFeature,
    onBulkExport,
    isProcessing = false,
  }) => {
    const { isMobileApp } = useIsMobileApp();

    // Don't render on mobile app
    if (isMobileApp) return null;

    if (selectedCount === 0) return null;

    const allSelected = selectedCount === totalCount;

    return (
      <div className="fixed bottom-0 left-0 right-0 z-50 border-t border-gray-200 bg-white p-4 shadow-lg">
        <div className="mx-auto flex max-w-7xl items-center justify-between">
          <div className="flex items-center gap-4">
            <span className="text-sm font-medium text-gray-700">
              {selectedCount} of {totalCount} selected
            </span>
            <button
              onClick={allSelected ? onDeselectAll : onSelectAll}
              className="text-sm font-medium text-blue-600 hover:text-blue-800"
              disabled={isProcessing}
            >
              {allSelected ? 'Deselect All' : 'Select All'}
            </button>
          </div>

          <div className="flex items-center gap-2">
            {onBulkExport && (
              <button
                onClick={onBulkExport}
                disabled={isProcessing}
                className="rounded-lg border border-gray-300 bg-white px-4 py-2 text-sm font-medium text-gray-700 hover:bg-gray-50 disabled:cursor-not-allowed disabled:opacity-50"
              >
                Export ({selectedCount})
              </button>
            )}

            {onBulkFeature && (
              <button
                onClick={onBulkFeature}
                disabled={isProcessing}
                className="rounded-lg bg-purple-600 px-4 py-2 text-sm font-medium text-white hover:bg-purple-700 disabled:cursor-not-allowed disabled:opacity-50"
              >
                Feature ({selectedCount})
              </button>
            )}

            {onBulkMarkAsSold && (
              <button
                onClick={onBulkMarkAsSold}
                disabled={isProcessing}
                className="rounded-lg bg-green-600 px-4 py-2 text-sm font-medium text-white hover:bg-green-700 disabled:cursor-not-allowed disabled:opacity-50"
              >
                Mark as Sold ({selectedCount})
              </button>
            )}

            {onBulkDelete && (
              <button
                onClick={onBulkDelete}
                disabled={isProcessing}
                className="rounded-lg bg-red-600 px-4 py-2 text-sm font-medium text-white hover:bg-red-700 disabled:cursor-not-allowed disabled:opacity-50"
              >
                Delete ({selectedCount})
              </button>
            )}
          </div>
        </div>
      </div>
    );
  }
);

BulkActionsBar.displayName = 'BulkActionsBar';

export default BulkActionsBar;
