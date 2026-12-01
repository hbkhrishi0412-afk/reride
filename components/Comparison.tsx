import React, { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { Vehicle } from '../types';
import { getFirstValidImage, swapToPlaceholderOnError } from '../utils/imageUtils';
import PageHeader from './PageHeader';
import { getCategoryDisplayName } from '../utils/compareList.js';
import WebsitePageShell from './WebsitePageShell';

interface ComparisonProps {
  vehicles: Vehicle[];
  comparisonCategory?: string | null;
  onBack: () => void;
  onToggleCompare: (id: number) => void;
  onClearCompare: () => void;
}

const specFields: (keyof Vehicle)[] = [
  'price',
  'year',
  'mileage',
  'engine',
  'transmission',
  'fuelType',
  'fuelEfficiency',
  'color',
  'sellerName',
  'city',
  'averageRating',
  'sellerAverageRating',
  'registrationYear',
  'noOfOwners',
  'displacement',
];

const CheckIcon: React.FC = () => (
  <svg
    className="mx-auto h-6 w-6 text-reride-orange"
    fill="none"
    stroke="currentColor"
    viewBox="0 0 24 24"
    xmlns="http://www.w3.org/2000/svg"
  >
    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M5 13l4 4L19 7"></path>
  </svg>
);

const XIcon: React.FC = () => (
  <svg
    className="mx-auto h-6 w-6 text-reride-orange"
    fill="none"
    stroke="currentColor"
    viewBox="0 0 24 24"
    xmlns="http://www.w3.org/2000/svg"
  >
    <path
      strokeLinecap="round"
      strokeLinejoin="round"
      strokeWidth="2"
      d="M6 18L18 6M6 6l12 12"
    ></path>
  </svg>
);

const Comparison: React.FC<ComparisonProps> = ({
  vehicles,
  comparisonCategory = null,
  onBack: onBackToHome,
  onToggleCompare,
  onClearCompare,
}) => {
  const { t, i18n } = useTranslation();
  const [highlightDiffs, setHighlightDiffs] = useState(true);

  const specLabels = useMemo(
    (): Partial<Record<keyof Vehicle, string>> => ({
      price: t('compare.field.price'),
      year: t('compare.field.year'),
      mileage: t('compare.field.mileage'),
      engine: t('compare.field.engine'),
      transmission: t('compare.field.transmission'),
      fuelType: t('compare.field.fuelType'),
      fuelEfficiency: t('compare.field.fuelEfficiency'),
      color: t('compare.field.color'),
      sellerName: t('compare.field.sellerName'),
      city: t('compare.field.city'),
      averageRating: t('compare.field.averageRating'),
      sellerAverageRating: t('compare.field.sellerAverageRating'),
      registrationYear: t('compare.field.registrationYear'),
      noOfOwners: t('compare.field.noOfOwners'),
      displacement: t('compare.field.displacement'),
    }),
    [t, i18n.language]
  );

  // Must run unconditionally — never place hooks after a conditional return.
  const allFeatures = useMemo(() => {
    if (vehicles.length === 0) return [];
    const featureSet = new Set<string>();
    vehicles.forEach(v => {
      (v.features ?? []).forEach(feature => featureSet.add(feature));
    });
    return Array.from(featureSet).sort();
  }, [vehicles]);

  if (vehicles.length === 0) {
    return (
      <WebsitePageShell>
        <div className="rounded-xl bg-white py-20 text-center shadow-soft-lg">
          <h2 className="text-2xl font-bold text-reride-text-dark dark:text-reride-text-dark">
            {t('compare.title')}
          </h2>
          <p className="mt-4 text-brand-gray-600 dark:text-reride-text-dark">
            {t('compare.emptyLine1')}
          </p>
          <p className="text-reride-text dark:text-reride-text">{t('compare.emptyLine2')}</p>
          <button
            type="button"
            onClick={onBackToHome}
            className="btn-brand-primary mt-6 rounded-lg px-6 py-2 font-bold text-white transition-colors"
          >
            &larr; {t('compare.backToListings')}
          </button>
        </div>
      </WebsitePageShell>
    );
  }

  // Find best values
  const minPrice = Math.min(...vehicles.map(v => v.price));
  const minMileage = Math.min(...vehicles.map(v => v.mileage));
  const maxYear = Math.max(...vehicles.map(v => v.year));
  const maxAverageRating = Math.max(...vehicles.map(v => v.averageRating || 0));
  const maxSellerAverageRating = Math.max(...vehicles.map(v => v.sellerAverageRating || 0));

  const isBestValue = (key: keyof Vehicle, value: number) => {
    if (key === 'price' && value === minPrice) return true;
    if (key === 'mileage' && value === minMileage) return true;
    if (key === 'year' && value === maxYear) return true;
    if (key === 'averageRating' && value > 0 && value === maxAverageRating) return true;
    if (key === 'sellerAverageRating' && value > 0 && value === maxSellerAverageRating) return true;
    return false;
  };

  const areValuesDifferent = (key: keyof Vehicle) => {
    if (vehicles.length <= 1) return false;
    const firstValue = JSON.stringify(vehicles[0][key]);
    return vehicles.slice(1).some(v => JSON.stringify(v[key]) !== firstValue);
  };

  return (
    <WebsitePageShell>
      <div className="overflow-hidden rounded-xl bg-white p-4 shadow-soft-lg sm:p-6">
        <PageHeader
          title={t('compare.pageTitle')}
          backLabel={t('compare.backToListings')}
          onBack={onBackToHome}
          rightSlot={
            <div className="flex flex-wrap items-center justify-end gap-2 sm:gap-3">
              <button
                type="button"
                onClick={onClearCompare}
                className="rounded-lg border border-reride-orange/40 px-3 py-1.5 text-sm font-semibold text-reride-orange transition-colors hover:bg-reride-orange/10 hover:text-reride-orange/90"
              >
                {t('compare.clearAll')}
              </button>
              <div className="flex items-center space-x-3 rounded-lg bg-reride-off-white p-2 dark:bg-brand-gray-700">
                <label
                  htmlFor="highlight-toggle"
                  className="text-sm font-medium text-reride-text-dark dark:text-brand-gray-200"
                >
                  {t('compare.highlightDiffs')}
                </label>
                <button
                  type="button"
                  onClick={() => setHighlightDiffs(!highlightDiffs)}
                  id="highlight-toggle"
                  className={`${highlightDiffs ? '' : 'bg-brand-gray-300 dark:bg-brand-gray-600'} relative inline-flex h-6 w-11 items-center rounded-full transition-colors`}
                  style={highlightDiffs ? { background: '#FF6B35' } : undefined}
                >
                  <span
                    className={`${highlightDiffs ? 'translate-x-6' : 'translate-x-1'} inline-block h-4 w-4 transform rounded-full bg-white transition-transform`}
                  />
                </button>
              </div>
            </div>
          }
        />
        {comparisonCategory && (
          <p className="mb-4 text-sm font-medium text-gray-600">
            {t('compare.categoryLabel', { category: getCategoryDisplayName(comparisonCategory) })}
          </p>
        )}

        <div className="responsive-table-scroll -mx-4 px-4 sm:mx-0 sm:px-0">
          <table className="w-full min-w-[480px] border-collapse sm:min-w-[640px]">
            <thead>
              <tr className="border-b-2 border-gray-300 dark:border-gray-300">
                <th className="sticky left-0 z-10 bg-white p-3 text-left text-base font-bold text-reride-text-dark shadow-[2px_0_4px_-2px_rgba(0,0,0,0.08)] sm:p-4 sm:text-lg">
                  {t('compare.featureColumn')}
                </th>
                {vehicles.map(vehicle => (
                  <th
                    key={vehicle.id}
                    className="min-w-[140px] p-3 sm:min-w-[180px] sm:p-4 md:min-w-[220px]"
                  >
                    <img
                      src={getFirstValidImage(vehicle.images, vehicle.id)}
                      alt={`${vehicle.make} ${vehicle.model}`}
                      className="mb-2 h-28 w-full rounded-lg object-cover sm:h-40"
                      loading="lazy"
                      decoding="async"
                      onError={e => swapToPlaceholderOnError(e.currentTarget)}
                    />
                    <h3 className="break-words text-sm font-bold sm:text-lg dark:text-reride-text-dark">
                      {vehicle.year} {vehicle.make} {vehicle.model} {vehicle.variant || ''}
                    </h3>
                    <button
                      type="button"
                      onClick={() => onToggleCompare(vehicle.id)}
                      className="mt-2 text-sm text-reride-orange hover:text-reride-orange"
                    >
                      {t('compare.remove')}
                    </button>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {specFields.map(key => {
                const hasDifference = areValuesDifferent(key);
                return (
                  <tr key={String(key)} className="border-b border-gray-200 dark:border-gray-200">
                    <td className="sticky left-0 z-10 bg-white p-3 font-semibold text-brand-gray-600 shadow-[2px_0_4px_-2px_rgba(0,0,0,0.08)] sm:p-4 dark:text-reride-text-dark">
                      {specLabels[key] ?? String(key)}
                    </td>
                    {vehicles.map(vehicle => {
                      let value = vehicle[key];
                      if (key === 'city') {
                        value = `${vehicle.city}, ${vehicle.state}`;
                      }

                      const isBest = typeof value === 'number' && isBestValue(key, value);
                      const cellClass = highlightDiffs && hasDifference ? '' : '';
                      // Removed unused cellStyle variable
                      return (
                        <td
                          key={`${vehicle.id}-${String(key)}`}
                          className={`p-3 text-center transition-colors sm:p-4 dark:text-brand-gray-200 ${cellClass} ${isBest ? 'bg-reride-orange-light dark:bg-reride-orange/20' : ''}`}
                        >
                          <span
                            className={`inline-flex items-center gap-2 ${isBest ? 'font-bold text-reride-orange dark:text-reride-orange' : ''}`}
                          >
                            {(() => {
                              if (value === undefined || value === null) return '-';
                              if (key === 'averageRating' || key === 'sellerAverageRating') {
                                const countKey =
                                  key === 'averageRating' ? 'ratingCount' : 'sellerRatingCount';
                                const count = vehicle[countKey] || 0;
                                const rating = typeof value === 'number' ? value : 0;
                                if (rating === 0) return t('compare.notAvailable');
                                return `${rating.toFixed(1)} (${count})`;
                              }
                              if (typeof value === 'number') {
                                if (key === 'price') return `₹${value.toLocaleString('en-IN')}`;
                                return value.toLocaleString('en-IN');
                              }
                              return String(value);
                            })()}
                            {isBest && (
                              <span className="rounded-full bg-reride-orange px-2 py-0.5 text-xs font-semibold text-reride-orange">
                                {t('compare.bestBadge')}
                              </span>
                            )}
                          </span>
                        </td>
                      );
                    })}
                  </tr>
                );
              })}
              <tr className="h-4"></tr>
              <tr>
                <td colSpan={vehicles.length + 1} className="pb-2 pt-6">
                  <h2 className="border-b-2 border-gray-300 pb-2 text-2xl font-bold text-reride-text-dark dark:border-gray-300 dark:text-reride-text-dark">
                    {t('compare.featuresSection')}
                  </h2>
                </td>
              </tr>
              {allFeatures.map(feature => {
                const hasDifference = areValuesDifferent('features');
                return (
                  <tr key={feature} className="border-b border-gray-200 dark:border-gray-200">
                    <td className="sticky left-0 z-10 bg-white p-3 font-semibold text-brand-gray-600 shadow-[2px_0_4px_-2px_rgba(0,0,0,0.08)] sm:p-4 dark:text-reride-text-dark">
                      {feature}
                    </td>
                    {vehicles.map(vehicle => (
                      <td
                        key={`${vehicle.id}-${feature}`}
                        className="p-3 transition-colors sm:p-4"
                        style={
                          highlightDiffs && hasDifference
                            ? { backgroundColor: 'rgba(30, 136, 229, 0.1)' }
                            : undefined
                        }
                      >
                        {vehicle.features.includes(feature) ? <CheckIcon /> : <XIcon />}
                      </td>
                    ))}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
    </WebsitePageShell>
  );
};

export default Comparison;
