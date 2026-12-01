import React, { useState, useMemo, useRef } from 'react';
import type { Vehicle, User } from '../types';
import { View as ViewEnum } from '../types';
import { getFirstValidImage, swapToPlaceholderOnError } from '../utils/imageUtils';

interface MobileWishlistProps {
  vehicles: Vehicle[];
  wishlist: number[];
  onToggleWishlist: (vehicleId: number) => void;
  onSelectVehicle: (vehicle: Vehicle) => void;
  onToggleCompare: (vehicleId: number) => void;
  comparisonList: number[];
  currentUser: User | null;
  onViewSellerProfile?: (sellerEmail: string) => void;
  onNavigate?: (view: ViewEnum) => void;
  /** True while the vehicle catalog is still hydrating saved wishlist ids. */
  isCatalogLoading?: boolean;
}

/**
 * Mobile-Optimized Wishlist Component
 * Features:
 * - Swipe-to-reveal delete
 * - Grid/list toggle
 * - Quick actions (compare, share)
 */
export const MobileWishlist: React.FC<MobileWishlistProps> = ({
  vehicles,
  wishlist,
  onToggleWishlist,
  onSelectVehicle,
  onToggleCompare,
  comparisonList,
  currentUser: _currentUser,
  onViewSellerProfile,
  onNavigate,
  isCatalogLoading = false,
}) => {
  const [viewMode, setViewMode] = useState<'grid' | 'list'>('list');
  const [swipedId, setSwipedId] = useState<number | null>(null);
  const touchStartX = useRef<number>(0);
  const touchEndX = useRef<number>(0);

  const wishlistVehicles = useMemo(() => {
    return vehicles.filter(v => wishlist.includes(v.id));
  }, [vehicles, wishlist]);

  const handleSwipeStart = (e: React.TouchEvent, _vehicleId: number) => {
    touchStartX.current = e.touches[0].clientX;
    touchEndX.current = e.touches[0].clientX;
  };

  const handleSwipeMove = (e: React.TouchEvent) => {
    touchEndX.current = e.touches[0].clientX;
  };

  const handleSwipeEnd = (vehicleId: number) => {
    const distance = touchStartX.current - touchEndX.current;
    const minSwipeDistance = 56;

    if (distance > minSwipeDistance) {
      setSwipedId(vehicleId);
      return;
    }
    if (distance < -minSwipeDistance) {
      setSwipedId(null);
    }
  };

  const isHydratingWishlist =
    isCatalogLoading && wishlist.length > 0 && wishlistVehicles.length === 0;

  if (isHydratingWishlist) {
    return (
      <div className="min-h-full bg-gray-50" aria-busy="true" aria-label="Loading wishlist">
        <div className="border-b border-gray-200 bg-white p-4">
          <div className="h-6 w-40 animate-pulse rounded bg-gray-200" />
        </div>
        <div className="space-y-3 p-4">
          {[0, 1, 2].map(i => (
            <div key={i} className="overflow-hidden rounded-xl border border-gray-100 bg-white">
              <div className="aspect-[4/3] animate-pulse bg-gray-200" />
              <div className="space-y-2 p-4">
                <div className="h-4 w-3/4 animate-pulse rounded bg-gray-200" />
                <div className="h-4 w-1/2 animate-pulse rounded bg-gray-200" />
              </div>
            </div>
          ))}
        </div>
      </div>
    );
  }

  if (wishlistVehicles.length === 0) {
    return (
      <div className="flex min-h-full items-center justify-center bg-gray-50">
        <div className="px-4 text-center">
          <svg
            className="mx-auto mb-4 h-20 w-20 text-gray-300"
            fill="none"
            stroke="currentColor"
            viewBox="0 0 24 24"
          >
            <path
              strokeLinecap="round"
              strokeLinejoin="round"
              strokeWidth={2}
              d="M4.318 6.318a4.5 4.5 0 000 6.364L12 20.364l7.682-7.682a4.5 4.5 0 00-6.364-6.364L12 7.636l-1.318-1.318a4.5 4.5 0 00-6.364 0z"
            />
          </svg>
          <h2 className="mb-2 text-xl font-bold text-gray-900">Your wishlist is empty</h2>
          <p className="mb-6 text-gray-600">Start saving vehicles you like!</p>
          {onNavigate && (
            <button
              onClick={() => onNavigate(ViewEnum.USED_CARS)}
              className="rounded-xl bg-orange-500 px-6 py-3 font-semibold text-white"
            >
              Browse Vehicles
            </button>
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-full bg-gray-50">
      <div className="flex items-center justify-between border-b border-gray-200 bg-white p-4">
        <h1 className="text-xl font-bold text-gray-900">My Wishlist ({wishlistVehicles.length})</h1>
        <div className="flex gap-2">
          <button
            onClick={() => setViewMode(viewMode === 'grid' ? 'list' : 'grid')}
            className="rounded-lg bg-gray-100 p-2 text-gray-700"
            style={{ minWidth: '44px', minHeight: '44px' }}
          >
            {viewMode === 'grid' ? (
              <svg className="h-5 w-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  strokeWidth={2}
                  d="M4 6h16M4 12h16M4 18h16"
                />
              </svg>
            ) : (
              <svg className="h-5 w-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  strokeWidth={2}
                  d="M4 6a2 2 0 012-2h2a2 2 0 012 2v2a2 2 0 01-2 2H6a2 2 0 01-2-2V6zM14 6a2 2 0 012-2h2a2 2 0 012 2v2a2 2 0 01-2 2h-2a2 2 0 01-2-2V6zM4 16a2 2 0 012-2h2a2 2 0 012 2v2a2 2 0 01-2 2H6a2 2 0 01-2-2v-2zM14 16a2 2 0 012-2h2a2 2 0 012 2v2a2 2 0 01-2 2h-2a2 2 0 01-2-2v-2z"
                />
              </svg>
            )}
          </button>
        </div>
      </div>

      {viewMode === 'list' ? (
        <div className="divide-y divide-gray-200">
          {wishlistVehicles.map(vehicle => {
            const open = swipedId === vehicle.id;
            return (
              <div key={vehicle.id} className="relative overflow-hidden bg-white">
                <button
                  type="button"
                  aria-label="Remove from wishlist"
                  className="absolute inset-y-0 right-0 w-20 bg-red-500 text-sm font-semibold text-white"
                  onClick={e => {
                    e.stopPropagation();
                    onToggleWishlist(vehicle.id);
                    setSwipedId(null);
                  }}
                >
                  Remove
                </button>
                <div
                  className="relative bg-white p-4 transition-transform active:bg-gray-50"
                  style={{ transform: open ? 'translateX(-5rem)' : 'translateX(0)' }}
                  onClick={() => {
                    if (open) {
                      setSwipedId(null);
                      return;
                    }
                    onSelectVehicle(vehicle);
                  }}
                  onTouchStart={e => handleSwipeStart(e, vehicle.id)}
                  onTouchMove={handleSwipeMove}
                  onTouchEnd={() => handleSwipeEnd(vehicle.id)}
                >
                  <div className="flex gap-4">
                    <img
                      src={getFirstValidImage(vehicle.images ?? [], vehicle.id)}
                      alt={`${vehicle.make} ${vehicle.model}`}
                      className="h-24 w-24 flex-shrink-0 rounded-xl object-cover"
                      loading="lazy"
                      decoding="async"
                      onError={e => swapToPlaceholderOnError(e.currentTarget)}
                    />
                    <div className="min-w-0 flex-1">
                      <h3 className="mb-1 font-semibold text-gray-900">
                        {vehicle.year} {vehicle.make} {vehicle.model}
                      </h3>
                      {vehicle.variant && (
                        <p className="mb-2 text-sm text-gray-600">{vehicle.variant}</p>
                      )}
                      <p className="mb-2 text-lg font-bold text-orange-500">
                        ₹{vehicle.price.toLocaleString('en-IN')}
                      </p>
                      <div className="flex items-center gap-4 text-xs text-gray-600">
                        <span>{vehicle.mileage.toLocaleString()} km</span>
                        <span>•</span>
                        <span>{vehicle.fuelType}</span>
                        <span>•</span>
                        <span>{vehicle.transmission}</span>
                      </div>
                    </div>
                    <button
                      onClick={e => {
                        e.stopPropagation();
                        onToggleWishlist(vehicle.id);
                      }}
                      className="flex-shrink-0 p-2 text-red-500"
                      style={{ minWidth: '44px', minHeight: '44px' }}
                    >
                      <svg className="h-6 w-6" fill="currentColor" viewBox="0 0 24 24">
                        <path d="M4.318 6.318a4.5 4.5 0 000 6.364L12 20.364l7.682-7.682a4.5 4.5 0 00-6.364-6.364L12 7.636l-1.318-1.318a4.5 4.5 0 00-6.364 0z" />
                      </svg>
                    </button>
                  </div>
                  <div className="mt-3 flex gap-2">
                    <button
                      onClick={e => {
                        e.stopPropagation();
                        onToggleCompare(vehicle.id);
                      }}
                      className={`flex-1 rounded-lg px-4 py-2 text-sm font-semibold ${
                        comparisonList.includes(vehicle.id)
                          ? 'bg-orange-500 text-white'
                          : 'bg-gray-100 text-gray-700'
                      }`}
                    >
                      {comparisonList.includes(vehicle.id) ? 'Remove from Compare' : 'Compare'}
                    </button>
                    {onViewSellerProfile && vehicle.sellerEmail && (
                      <button
                        onClick={e => {
                          e.stopPropagation();
                          onViewSellerProfile(vehicle.sellerEmail);
                        }}
                        className="rounded-lg bg-gray-100 px-4 py-2 text-sm font-semibold text-gray-700"
                      >
                        Seller
                      </button>
                    )}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      ) : (
        <div className="grid grid-cols-2 gap-3 p-4">
          {wishlistVehicles.map(vehicle => (
            <div
              key={vehicle.id}
              className="overflow-hidden rounded-xl bg-white shadow-sm transition-transform active:scale-95"
              onClick={() => onSelectVehicle(vehicle)}
            >
              <div className="relative">
                <img
                  src={getFirstValidImage(vehicle.images ?? [], vehicle.id)}
                  alt={`${vehicle.make} ${vehicle.model}`}
                  className="h-32 w-full object-cover"
                  loading="lazy"
                  decoding="async"
                  onError={e => swapToPlaceholderOnError(e.currentTarget)}
                />
                <button
                  onClick={e => {
                    e.stopPropagation();
                    onToggleWishlist(vehicle.id);
                  }}
                  className="absolute right-2 top-2 rounded-full bg-white/90 p-2 text-red-500 backdrop-blur-sm"
                  style={{ minWidth: '36px', minHeight: '36px' }}
                >
                  <svg className="h-5 w-5" fill="currentColor" viewBox="0 0 24 24">
                    <path d="M4.318 6.318a4.5 4.5 0 000 6.364L12 20.364l7.682-7.682a4.5 4.5 0 00-6.364-6.364L12 7.636l-1.318-1.318a4.5 4.5 0 00-6.364 0z" />
                  </svg>
                </button>
              </div>
              <div className="p-3">
                <h3 className="mb-1 line-clamp-1 text-sm font-semibold text-gray-900">
                  {vehicle.year} {vehicle.make} {vehicle.model}
                </h3>
                <p className="mb-1 text-base font-bold text-orange-500">
                  ₹{vehicle.price.toLocaleString('en-IN')}
                </p>
                <p className="text-xs text-gray-600">
                  {vehicle.mileage.toLocaleString()} km • {vehicle.fuelType}
                </p>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};

export default MobileWishlist;
