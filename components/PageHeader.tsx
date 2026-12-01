import React from 'react';
import { useTranslation } from 'react-i18next';

interface PageHeaderProps {
  title: string;
  subtitle?: React.ReactNode;
  onBack?: () => void;
  backLabel?: string;
  rightSlot?: React.ReactNode;
}

/**
 * Reusable page header with optional back link and right-side controls.
 */
const PageHeader: React.FC<PageHeaderProps> = ({
  title,
  subtitle,
  onBack,
  backLabel,
  rightSlot,
}) => {
  const { t } = useTranslation();
  const resolvedBack = backLabel ?? t('common.back');
  return (
    <div className="mb-4 flex flex-col items-start justify-between gap-3 sm:mb-6 sm:flex-row sm:items-center sm:gap-4">
      <div className="min-w-0 flex-1">
        {onBack && (
          <button
            onClick={onBack}
            className="mb-2 inline-flex min-h-[44px] items-center text-sm transition-colors hover:underline"
            style={{ color: '#FF6B35' }}
            onMouseEnter={e => (e.currentTarget.style.color = 'var(--reride-blue)')}
            onMouseLeave={e => (e.currentTarget.style.color = 'var(--reride-orange)')}
          >
            &larr; {resolvedBack}
          </button>
        )}
        <h1 className="break-words text-2xl font-extrabold text-reride-text-dark sm:text-3xl dark:text-reride-text-dark">
          {title}
        </h1>
        {subtitle && <div className="mt-1 text-sm text-gray-600">{subtitle}</div>}
      </div>
      {rightSlot}
    </div>
  );
};

export default PageHeader;
