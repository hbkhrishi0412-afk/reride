/**
 * Offline Indicator Component
 * Shows offline status and pending actions
 */

import React from 'react';
import { useTranslation } from 'react-i18next';
import { useOfflineMode } from '../hooks/useMobileFeatures';

export const OfflineIndicator: React.FC = () => {
  const { t } = useTranslation();
  const { isOnline, pendingActions } = useOfflineMode();

  if (isOnline && pendingActions.length === 0) {
    return null; // Don't show anything when online with no pending actions
  }

  return (
    <div className="safe-bottom fixed bottom-20 left-0 right-0 z-50 px-4">
      <div
        className={`mx-auto max-w-md rounded-lg p-3 shadow-lg ${
          isOnline ? 'bg-blue-500 text-white' : 'bg-red-500 text-white'
        }`}
      >
        <div className="flex items-center gap-2">
          {isOnline ? (
            <>
              <svg className="h-5 w-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  strokeWidth={2}
                  d="M13 10V3L4 14h7v7l9-11h-7z"
                />
              </svg>
              <span className="text-sm font-medium">
                {pendingActions.length > 0
                  ? t('offline.syncing', { count: pendingActions.length })
                  : t('offline.backOnline')}
              </span>
            </>
          ) : (
            <>
              <svg className="h-5 w-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  strokeWidth={2}
                  d="M18.364 5.636a9 9 0 010 12.728m0 0l-2.829-2.829m2.829 2.829L21 21M15.536 8.464a5 5 0 010 7.072m0 0l-2.829-2.829m-4.243 2.829a4.978 4.978 0 01-1.414-2.83m-1.414 5.658a9 9 0 01-2.167-9.238m7.824 2.167a1 1 0 111.414 1.414m-1.414-1.414L3 3m8.293 8.293l1.414 1.414"
                />
              </svg>
              <span className="text-sm font-medium">
                {t('offline.offlineStatus')}
                {pendingActions.length > 0 &&
                  ` ${t('offline.pendingParen', { count: pendingActions.length })}`}
              </span>
            </>
          )}
        </div>
      </div>
    </div>
  );
};

export default OfflineIndicator;
