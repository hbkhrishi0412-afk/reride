import React, { useCallback, useMemo, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import type { Vehicle } from '../types';
import {
  getFirstValidImage,
  VEHICLE_IMAGE_PLACEHOLDER_DATA_URI,
  isInlineImagePlaceholder,
} from '../utils/imageUtils';
import { showVerifiedListingBadge } from '../utils/listingTrust';
import { ListingStockBadge } from './ListingStockBadge';
import { ListingTrustRail } from './ListingTrustRail';
import { useTranslatedFields, useTranslatedArray } from '../hooks/useTranslatedText';
import { isEffectivelyFeatured } from '../utils/listingPromotion';

interface MobileVehicleCardProps {
  vehicle: Vehicle;
  onSelect: (vehicle: Vehicle) => void;
  onToggleWishlist?: (vehicleId: number) => void;
  onToggleCompare?: (vehicleId: number) => void;
  isInWishlist?: boolean;
  isInCompare?: boolean;
  isCompareDisabled?: boolean;
  showActions?: boolean;
}

/**
 * Mobile-Optimized Vehicle Card
 * Designed specifically for mobile app with touch-friendly interactions
 * Optimized with React.memo for performance
 */
export const MobileVehicleCard: React.FC<MobileVehicleCardProps> = React.memo(
  ({
    vehicle,
    onSelect,
    onToggleWishlist,
    onToggleCompare,
    isInWishlist = false,
    isInCompare = false,
    isCompareDisabled = false,
    showActions = true,
  }) => {
    const { t } = useTranslation();
    const tf = useTranslatedFields({
      fuelType: vehicle.fuelType,
      transmission: vehicle.transmission,
      location: vehicle.location,
    });
    const translatedFeatures = useTranslatedArray(vehicle.features);
    const TAP_SLOP_PX = 40;
    const suppressClickRef = useRef(false);
    const pointerStartRef = useRef<{ x: number; y: number; pointerId: number } | null>(null);
    const touchStartRef = useRef<{ x: number; y: number } | null>(null);

    const imageAlt = useMemo(() => {
      const label = [vehicle.year, vehicle.make, vehicle.model].filter(Boolean).join(' ').trim();
      return label || 'Vehicle listing';
    }, [vehicle.year, vehicle.make, vehicle.model]);

    const openDetails = useCallback(() => {
      suppressClickRef.current = true;
      window.setTimeout(() => {
        suppressClickRef.current = false;
      }, 450);
      onSelect(vehicle);
    }, [onSelect, vehicle]);

    const handleWishlistClick = useCallback(
      (e: React.MouseEvent) => {
        e.stopPropagation();
        if (onToggleWishlist) {
          onToggleWishlist(vehicle.id);
        }
      },
      [onToggleWishlist, vehicle.id]
    );

    const handleCompareClick = useCallback(
      (e: React.MouseEvent) => {
        e.stopPropagation();
        if (isCompareDisabled || !onToggleCompare) return;
        onToggleCompare(vehicle.id);
      },
      [onToggleCompare, vehicle.id, isCompareDisabled]
    );

    const handleSelectClick = useCallback(() => {
      if (suppressClickRef.current) return;
      openDetails();
    }, [openDetails]);

    const isActionTarget = (target: EventTarget | null) =>
      (target as HTMLElement | null)?.closest?.('button, a') != null;

    const handlePointerDown = useCallback((e: React.PointerEvent) => {
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      if (isActionTarget(e.target)) return;
      pointerStartRef.current = { x: e.clientX, y: e.clientY, pointerId: e.pointerId };
    }, []);

    const handlePointerUp = useCallback(
      (e: React.PointerEvent) => {
        if (isActionTarget(e.target)) return;
        const start = pointerStartRef.current;
        if (!start || start.pointerId !== e.pointerId) return;
        pointerStartRef.current = null;
        const dx = Math.abs(e.clientX - start.x);
        const dy = Math.abs(e.clientY - start.y);
        if (dx < TAP_SLOP_PX && dy < TAP_SLOP_PX) {
          e.preventDefault();
          touchStartRef.current = null;
          openDetails();
        }
      },
      [openDetails, TAP_SLOP_PX]
    );

    const handlePointerCancel = useCallback((e: React.PointerEvent) => {
      const start = pointerStartRef.current;
      if (start && start.pointerId === e.pointerId) pointerStartRef.current = null;
      touchStartRef.current = null;
    }, []);

    const handleTouchStart = useCallback((e: React.TouchEvent) => {
      if (isActionTarget(e.target)) return;
      const t = e.touches[0];
      if (!t) return;
      touchStartRef.current = { x: t.clientX, y: t.clientY };
    }, []);

    const handleTouchEnd = useCallback(
      (e: React.TouchEvent) => {
        if (suppressClickRef.current) return;
        if (isActionTarget(e.target)) return;
        const start = touchStartRef.current;
        touchStartRef.current = null;
        if (!start) return;
        const t = e.changedTouches[0];
        if (!t) return;
        const dx = Math.abs(t.clientX - start.x);
        const dy = Math.abs(t.clientY - start.y);
        if (dx < TAP_SLOP_PX && dy < TAP_SLOP_PX) {
          e.preventDefault();
          pointerStartRef.current = null;
          openDetails();
        }
      },
      [openDetails, TAP_SLOP_PX]
    );

    const handleTouchCancel = useCallback(() => {
      touchStartRef.current = null;
    }, []);

    const formattedPrice = useMemo(() => {
      const price = vehicle.price;
      if (price >= 10000000) {
        return `₹${(price / 10000000).toFixed(2)}Cr`;
      } else if (price >= 100000) {
        return `₹${(price / 100000).toFixed(2)}L`;
      } else {
        return `₹${price.toLocaleString('en-IN')}`;
      }
    }, [vehicle.price]);

    const imageSrc = useMemo(
      () => getFirstValidImage(vehicle.images, vehicle.id),
      [vehicle.images, vehicle.id]
    );

    return (
      <div
        role="group"
        tabIndex={0}
        aria-label={t('vehicle.card.viewDetailsAria', {
          make: vehicle.make,
          model: vehicle.model,
        })}
        onClick={handleSelectClick}
        onPointerDown={handlePointerDown}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerCancel}
        onTouchStart={e => {
          void import('./VehicleDetail.js');
          void import('./MobileVehicleDetail.js');
          handleTouchStart(e);
        }}
        onTouchEnd={handleTouchEnd}
        onTouchCancel={handleTouchCancel}
        onKeyDown={e => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            openDetails();
          }
        }}
        className="cursor-pointer touch-manipulation rounded-2xl outline-none focus-visible:ring-2 focus-visible:ring-orange-500 focus-visible:ring-offset-2"
        style={{
          contentVisibility: 'auto',
          containIntrinsicSize: '0 320px',
          background: 'linear-gradient(180deg, #FFFFFF 0%, #FAFAFA 100%)',
          borderRadius: '16px',
          boxShadow: '0 2px 8px rgba(0, 0, 0, 0.06), 0 1px 3px rgba(0, 0, 0, 0.08)',
          border: '0.5px solid rgba(0, 0, 0, 0.04)',
          overflow: 'hidden',
          marginBottom: '16px',
        }}
      >
        {/* Image Section */}
        <div
          className="relative w-full overflow-hidden bg-gray-100"
          style={{ aspectRatio: '16/10' }}
        >
          {/* Native img matches MobileVehicleDetail — LazyImage + getOptimizedImageUrl can break Android WebView (AVIF/WebP, IO). */}
          <img
            src={imageSrc}
            alt={imageAlt}
            className="absolute inset-0 h-full w-full object-cover"
            loading="lazy"
            decoding="async"
            onError={e => {
              const el = e.currentTarget;
              if (!isInlineImagePlaceholder(el.src)) {
                el.src = VEHICLE_IMAGE_PLACEHOLDER_DATA_URI;
              }
            }}
          />

          {/* Badges Overlay */}
          <div className="absolute left-2 top-2 flex flex-col gap-1">
            <ListingStockBadge vehicle={vehicle} hideInStock />
            {isEffectivelyFeatured(vehicle) && (
              <span className="rounded bg-orange-500 px-2 py-1 text-xs font-bold text-white">
                {t('vehicle.card.featured')}
              </span>
            )}
            {showVerifiedListingBadge(vehicle) && (
              <span className="rounded bg-green-500 px-2 py-1 text-xs font-bold text-white">
                {t('common.verified')}
              </span>
            )}
          </div>

          {/* Action Buttons - Top Right */}
          {showActions && (
            <div className="absolute right-2 top-2 flex flex-col gap-2">
              {onToggleWishlist && (
                <button
                  type="button"
                  onPointerDown={e => e.stopPropagation()}
                  onPointerUp={e => e.stopPropagation()}
                  onTouchStart={e => e.stopPropagation()}
                  onTouchEnd={e => e.stopPropagation()}
                  onClick={handleWishlistClick}
                  className="mobile-tap-target rounded-full bg-white/90 p-2 shadow-md backdrop-blur-sm transition-transform active:scale-90"
                  aria-label={
                    isInWishlist ? t('vehicle.card.wishlistRemove') : t('vehicle.card.wishlistAdd')
                  }
                >
                  <svg
                    className="h-5 w-5"
                    fill={isInWishlist ? '#FF6B35' : 'none'}
                    stroke={isInWishlist ? '#FF6B35' : 'currentColor'}
                    viewBox="0 0 24 24"
                  >
                    <path
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      strokeWidth={2}
                      d="M4.318 6.318a4.5 4.5 0 000 6.364L12 20.364l7.682-7.682a4.5 4.5 0 00-6.364-6.364L12 7.636l-1.318-1.318a4.5 4.5 0 00-6.364 0z"
                    />
                  </svg>
                </button>
              )}
              {onToggleCompare && (
                <button
                  type="button"
                  disabled={isCompareDisabled}
                  onPointerDown={e => e.stopPropagation()}
                  onPointerUp={e => e.stopPropagation()}
                  onTouchStart={e => e.stopPropagation()}
                  onTouchEnd={e => e.stopPropagation()}
                  onClick={handleCompareClick}
                  className={`mobile-tap-target rounded-full p-2 shadow-md backdrop-blur-sm transition-transform active:scale-90 ${
                    isInCompare ? 'bg-orange-500/90' : 'bg-white/90'
                  } ${isCompareDisabled ? 'cursor-not-allowed opacity-40' : ''}`}
                  aria-label={
                    isInCompare
                      ? t('vehicle.card.compareRemoveShort')
                      : t('vehicle.card.compareAddShort')
                  }
                >
                  <svg
                    className="h-5 w-5"
                    fill={isInCompare ? 'white' : 'none'}
                    stroke={isInCompare ? 'white' : 'currentColor'}
                    viewBox="0 0 24 24"
                  >
                    <path
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      strokeWidth={2}
                      d="M9 19v-6a2 2 0 00-2-2H5a2 2 0 00-2 2v6a2 2 0 002 2h2a2 2 0 002-2zm0 0V9a2 2 0 012-2h2a2 2 0 012 2v10m-6 0a2 2 0 002 2h2a2 2 0 002-2m0 0V5a2 2 0 012-2h2a2 2 0 012 2v14a2 2 0 01-2 2h-2a2 2 0 01-2-2z"
                    />
                  </svg>
                </button>
              )}
            </div>
          )}

          {/* Premium Price Badge - Bottom Right */}
          <div className="absolute bottom-2 right-2">
            <div
              className="rounded-lg px-3 py-1.5"
              style={{
                background:
                  'linear-gradient(135deg, rgba(0, 0, 0, 0.85) 0%, rgba(0, 0, 0, 0.75) 100%)',
                backdropFilter: 'blur(10px) saturate(180%)',
                WebkitBackdropFilter: 'blur(10px) saturate(180%)',
                border: '0.5px solid rgba(255, 255, 255, 0.1)',
                boxShadow: '0 4px 12px rgba(0, 0, 0, 0.3), 0 2px 4px rgba(0, 0, 0, 0.2)',
              }}
            >
              <span
                className="text-sm font-bold tracking-tight text-white"
                style={{ letterSpacing: '-0.01em' }}
              >
                {formattedPrice}
              </span>
            </div>
          </div>
        </div>

        {/* Content Section */}
        <div className="p-4">
          {/* Title */}
          <h3 className="native-text-title mb-1 line-clamp-1">
            {vehicle.make} {vehicle.model}
            {vehicle.variant && ` ${vehicle.variant}`}
          </h3>

          {/* Details Row */}
          <div className="mb-2 flex flex-wrap items-center gap-3">
            <span className="native-text-caption" data-no-translate>
              {vehicle.year} • {tf.fuelType}
            </span>
            {vehicle.mileage && (
              <span className="native-text-caption">
                • {vehicle.mileage.toLocaleString('en-IN')} {t('vehicle.unit.km')}
              </span>
            )}
            {vehicle.transmission && (
              <span className="native-text-caption" data-no-translate>
                • {tf.transmission}
              </span>
            )}
          </div>

          {/* Location */}
          {vehicle.location && (
            <div className="mb-2 flex items-center gap-1">
              <svg
                className="h-4 w-4 text-gray-500"
                fill="none"
                stroke="currentColor"
                viewBox="0 0 24 24"
              >
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  strokeWidth={2}
                  d="M17.657 16.657L13.414 20.9a1.998 1.998 0 01-2.827 0l-4.244-4.243a8 8 0 1111.314 0z"
                />
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  strokeWidth={2}
                  d="M15 11a3 3 0 11-6 0 3 3 0 016 0z"
                />
              </svg>
              <span className="native-text-caption" data-no-translate>
                {tf.location}
              </span>
            </div>
          )}

          <ListingTrustRail vehicle={vehicle} className="mb-2" />

          {/* Features Preview */}
          {translatedFeatures && translatedFeatures.length > 0 && (
            <div className="mt-2 flex flex-wrap gap-1">
              {translatedFeatures.slice(0, 3).map((feature, index) => (
                <span
                  key={index}
                  className="rounded bg-gray-100 px-2 py-0.5 text-xs text-gray-700"
                  data-no-translate
                >
                  {feature}
                </span>
              ))}
              {translatedFeatures.length > 3 && (
                <span className="px-2 py-0.5 text-xs text-gray-500">
                  {t('vehicle.moreFeaturesShort', { count: translatedFeatures.length - 3 })}
                </span>
              )}
            </div>
          )}
        </div>
      </div>
    );
  }
);

MobileVehicleCard.displayName = 'MobileVehicleCard';

export default MobileVehicleCard;
