import React from 'react';
import { useTranslation } from 'react-i18next';
import { LISTING_TRUST_SIGNALS, type TrustFilterValue } from '../utils/listingTrust.js';

interface ListingTrustFilterBarProps {
  value: TrustFilterValue;
  onChange: (value: TrustFilterValue) => void;
  className?: string;
}

export const ListingTrustFilterBar: React.FC<ListingTrustFilterBarProps> = ({
  value,
  onChange,
  className = '',
}) => {
  const { t } = useTranslation();

  return (
    <div
      className={`scrollbar-hide flex gap-2 overflow-x-auto pb-0.5 ${className}`}
      style={{ scrollbarWidth: 'none', WebkitOverflowScrolling: 'touch' }}
      role="group"
      aria-label={t('listings.trustFilter.aria', { defaultValue: 'Trust filters' })}
    >
      {LISTING_TRUST_SIGNALS.map(opt => {
        const active = value === opt.id;
        return (
          <button
            key={opt.id}
            type="button"
            aria-pressed={active}
            onClick={() => onChange(active ? '' : opt.id)}
            className={`flex-shrink-0 whitespace-nowrap rounded-full border px-3 py-1.5 text-xs font-semibold transition-all active:scale-[0.98] ${
              active
                ? 'border-emerald-600 bg-emerald-600 text-white shadow-sm'
                : 'border-gray-300 bg-white text-gray-800 hover:border-emerald-400 hover:text-emerald-800'
            }`}
          >
            {t(opt.labelKey, { defaultValue: opt.defaultLabel })}
          </button>
        );
      })}
    </div>
  );
};

export default ListingTrustFilterBar;
