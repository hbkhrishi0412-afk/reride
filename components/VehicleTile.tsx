import React, { memo, useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import type { Vehicle } from '../types';
import { getFirstValidImage } from '../utils/imageUtils';
import LazyImage from './LazyImage';
import StarRating from './StarRating';
import { ListingTrustRail } from './ListingTrustRail';
import { useTranslatedFields } from '../hooks/useTranslatedText';

interface VehicleTileProps {
  vehicle: Vehicle;
  onSelect: (vehicle: Vehicle) => void;
  onToggleCompare: (id: number) => void;
  isSelectedForCompare: boolean;
  onToggleWishlist: (id: number) => void;
  isInWishlist: boolean;
  isCompareDisabled: boolean;
  onViewSellerProfile: (sellerEmail: string) => void;
}

const VehicleTile: React.FC<VehicleTileProps> = ({
  vehicle,
  onSelect,
  onToggleCompare,
  isSelectedForCompare,
  onToggleWishlist,
  isInWishlist,
  isCompareDisabled,
  onViewSellerProfile,
}) => {
  const { t } = useTranslation();
  const tf = useTranslatedFields({
    fuelType: vehicle.fuelType,
    transmission: vehicle.transmission,
    city: vehicle.city,
    location: vehicle.location,
  });
  const hubPlace = useMemo(
    () => tf.location || tf.city || t('common.notAvailable'),
    [tf.location, tf.city, t]
  );

  const handleCompareClick = (e: React.MouseEvent) => {
    e.stopPropagation();
    if (isCompareDisabled) return;
    onToggleCompare(vehicle.id);
  };

  const handleWishlistClick = (e: React.MouseEvent) => {
    e.stopPropagation();
    onToggleWishlist(vehicle.id);
  };

  const handleSellerClick = (e: React.MouseEvent) => {
    e.stopPropagation();
    onViewSellerProfile(vehicle.sellerEmail);
  };

  return (
    <div
      onClick={() => onSelect(vehicle)}
      className="dark:ring-offset-brand-gray-dark group flex transform cursor-pointer overflow-hidden rounded-xl bg-white shadow-soft ring-offset-2 transition-all duration-300 hover:-translate-y-1 hover:shadow-soft-lg hover:ring-2"
      style={{ ['--ring-color' as any]: 'var(--reride-orange)' }}
      onMouseEnter={e => (e.currentTarget.style.outline = '2px solid var(--reride-orange)')}
      onMouseLeave={e => (e.currentTarget.style.outline = '')}
    >
      <LazyImage
        src={getFirstValidImage(vehicle.images, vehicle.id)}
        alt={`${vehicle.make} ${vehicle.model}`}
        className="h-full w-32 flex-shrink-0 object-cover sm:w-48"
        width={400}
        quality={80}
      />

      <div className="flex flex-grow flex-col p-4">
        {/* Title: Year Make Model Variant */}
        <h3 className="text-sm font-bold text-reride-text-dark sm:text-base dark:text-reride-text-dark">
          {vehicle.year} {vehicle.make} {vehicle.model} {vehicle.variant || ''}
        </h3>

        {/* Specifications - 2 lines */}
        <div className="mt-2 flex flex-grow flex-col gap-y-1 text-xs text-brand-gray-600 dark:text-reride-text">
          {/* First Line: Mileage, Fuel Type, Transmission */}
          <div className="grid grid-cols-3 gap-x-2">
            <span>
              {t('vehicle.card.mileageCompact', { km: Math.round(vehicle.mileage / 1000) })}
            </span>
            <span data-no-translate>{tf.fuelType}</span>
            <span data-no-translate>{tf.transmission || t('common.manual')}</span>
          </div>
          {/* Second Line: Location, RTO */}
          <div className="grid grid-cols-2 gap-x-4">
            <span>{t('vehicle.tile.hub', { place: hubPlace })}</span>
            {vehicle.rto && <span>{vehicle.rto}</span>}
          </div>
        </div>

        <ListingTrustRail vehicle={vehicle} className="mb-2" />

        <div className="mt-auto border-t border-gray-200 pt-2">
          <div className="mb-1 flex items-baseline justify-between gap-2">
            <p className="text-base font-extrabold sm:text-lg" style={{ color: '#FF6B35' }}>
              {t('vehicle.tile.priceLakh', { value: (vehicle.price / 100000).toFixed(2) })}
            </p>
          </div>
          <div className="mt-1 flex items-center justify-between">
            <p className="text-xs font-medium text-gray-600">
              {t('vehicle.tile.emiHint', {
                amount: Math.round(vehicle.price / 60).toLocaleString('en-IN'),
              })}
            </p>
            <div className="flex items-center gap-2">
              <button
                onClick={handleWishlistClick}
                className="rounded-full p-2 transition-colors hover:bg-reride-light-gray dark:hover:bg-brand-gray-700"
                aria-label={
                  isInWishlist ? t('vehicle.card.wishlistRemove') : t('vehicle.card.wishlistAdd')
                }
              >
                <svg
                  xmlns="http://www.w3.org/2000/svg"
                  className={`h-5 w-5 transition-colors ${isInWishlist ? 'text-reride-orange' : 'text-gray-400'}`}
                  viewBox="0 0 20 20"
                  fill="currentColor"
                >
                  <path
                    fillRule="evenodd"
                    d="M3.172 5.172a4 4 0 015.656 0L10 6.343l1.172-1.171a4 4 0 115.656 5.656L10 17.657l-6.828-6.829a4 4 0 010-5.656z"
                    clipRule="evenodd"
                  />
                </svg>
              </button>
              <button
                onClick={handleCompareClick}
                disabled={isCompareDisabled}
                className={`rounded-full p-2 transition-colors hover:bg-reride-light-gray dark:hover:bg-brand-gray-700 ${isCompareDisabled ? 'cursor-not-allowed opacity-50' : ''}`}
                style={
                  isSelectedForCompare ? { backgroundColor: 'rgba(255, 107, 53, 0.1)' } : undefined
                }
                aria-label={
                  isSelectedForCompare
                    ? t('vehicle.card.compareRemove')
                    : t('vehicle.card.compareAdd')
                }
              >
                <svg
                  xmlns="http://www.w3.org/2000/svg"
                  className="h-5 w-5"
                  fill="none"
                  viewBox="0 0 24 24"
                  stroke="currentColor"
                  style={{ color: isSelectedForCompare ? 'var(--reride-orange)' : undefined }}
                >
                  <path
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    strokeWidth="2"
                    d="M8 7h12m0 0l-4-4m4 4l-4 4m0 6H4m0 0l4 4m-4-4l4-4"
                  />
                </svg>
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};

export default memo(VehicleTile);
