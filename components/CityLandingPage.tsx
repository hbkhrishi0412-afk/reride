import React, { useMemo } from 'react';
import type { Vehicle } from '../types';
import { getCityStats } from '../services/locationService';
import { useIsMobileApp } from '../hooks/useIsMobileApp';
import VehicleCard from './VehicleCard';
import MobileVehicleCard from './MobileVehicleCard';
import { useApp } from './AppProvider';
import { isCompareDisabledForVehicle } from '../utils/compareList.js';
import WebsitePageShell from './WebsitePageShell';

interface CityLandingPageProps {
  city: string;
  vehicles: Vehicle[];
  onSelectVehicle: (vehicle: Vehicle) => void;
  onToggleWishlist: (id: number) => void;
  onToggleCompare: (id: number) => void;
  wishlist: number[];
  comparisonList: number[];
  onViewSellerProfile: (email: string) => void;
}

const CityLandingPage: React.FC<CityLandingPageProps> = ({
  city,
  vehicles,
  onSelectVehicle,
  onToggleWishlist,
  onToggleCompare,
  wishlist,
  comparisonList,
  onViewSellerProfile,
}) => {
  const { isMobileApp } = useIsMobileApp();
  const { comparisonCategory } = useApp();
  const cityStats = useMemo(() => getCityStats(vehicles, city), [vehicles, city]);
  const cityVehicles = useMemo(
    () => vehicles.filter(v => v.city === city && v.status === 'published'),
    [vehicles, city]
  );

  if (!cityStats) {
    if (isMobileApp) {
      return (
        <div className="flex min-h-screen items-center justify-center bg-gray-50 px-4">
          <div className="text-center">
            <p className="mb-2 text-gray-600">No vehicles found in {city}</p>
            <p className="text-sm text-gray-500">Check back later for listings</p>
          </div>
        </div>
      );
    }
    return (
      <WebsitePageShell>
        <div className="py-16 text-center">
          <h2 className="text-2xl font-bold text-gray-600">No vehicles found in {city}</h2>
          <p className="mt-4 text-gray-500">Check back later for listings in this area.</p>
        </div>
      </WebsitePageShell>
    );
  }

  if (isMobileApp) {
    return (
      <div className="min-h-full bg-gray-50">
        <div className="bg-gradient-to-r from-orange-500 to-orange-600 px-4 py-8 text-white">
          <h1 className="mb-2 text-3xl font-bold">Used Cars in {city}</h1>
          <p className="mb-4 text-white/90">
            Find your perfect car from {cityStats.totalListings} quality listings
          </p>
          <div className="mt-6 grid grid-cols-3 gap-4">
            <div>
              <p className="text-2xl font-bold">{cityStats.totalListings}</p>
              <p className="text-sm text-white/80">Listings</p>
            </div>
            <div>
              <p className="text-2xl font-bold">
                {cityStats.averagePrice ? `₹${Math.round(cityStats.averagePrice / 1000)}K` : 'N/A'}
              </p>
              <p className="text-sm text-white/80">Avg Price</p>
            </div>
            <div>
              <p className="text-2xl font-bold">{cityStats.popularMakes?.length ?? 0}</p>
              <p className="text-sm text-white/80">Brands</p>
            </div>
          </div>
        </div>

        <div className="px-4 py-4">
          <div className="mb-4 flex items-center justify-between">
            <h2 className="text-lg font-bold text-gray-900">Available Vehicles</h2>
            <p className="text-sm text-gray-600">{cityVehicles.length} results</p>
          </div>

          {cityVehicles.length === 0 ? (
            <div className="py-12 text-center">
              <p className="text-gray-600">No vehicles found</p>
            </div>
          ) : (
            <div className="space-y-4">
              {cityVehicles.map(vehicle => (
                <MobileVehicleCard
                  key={vehicle.id}
                  vehicle={vehicle}
                  onSelect={onSelectVehicle}
                  isInWishlist={wishlist.includes(vehicle.id)}
                  isInCompare={comparisonList.includes(vehicle.id)}
                  isCompareDisabled={isCompareDisabledForVehicle(
                    vehicle,
                    comparisonList,
                    comparisonCategory
                  )}
                  onToggleWishlist={() => onToggleWishlist(vehicle.id)}
                  onToggleCompare={() => onToggleCompare(vehicle.id)}
                />
              ))}
            </div>
          )}
        </div>
      </div>
    );
  }

  return (
    <WebsitePageShell className="pb-24 lg:pb-8">
      <div className="animate-fade-in mb-6 rounded-2xl bg-gradient-to-r from-reride-orange to-orange-600 p-4 text-white sm:mb-8 sm:p-8">
        <h1 className="mb-3 break-words text-2xl font-bold sm:mb-4 sm:text-3xl md:text-4xl">
          Used Cars in {city}
        </h1>
        <p className="mb-4 text-base sm:mb-6 sm:text-xl">
          Find your perfect car from {cityStats.totalListings} quality listings
        </p>
        <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
          <div className="rounded-lg bg-white/10 p-4 backdrop-blur-sm">
            <h3 className="mb-1 text-sm font-medium">Average Price</h3>
            <p className="text-2xl font-bold">₹{(cityStats.averagePrice / 100000).toFixed(2)} L</p>
          </div>
          <div className="rounded-lg bg-white/10 p-4 backdrop-blur-sm">
            <h3 className="mb-1 text-sm font-medium">Popular Brands</h3>
            <p className="text-lg font-semibold">{cityStats.popularMakes.slice(0, 3).join(', ')}</p>
          </div>
          <div className="rounded-lg bg-white/10 p-4 backdrop-blur-sm">
            <h3 className="mb-1 text-sm font-medium">Total Listings</h3>
            <p className="text-2xl font-bold">{cityStats.totalListings}</p>
          </div>
        </div>
      </div>

      <div className="mb-6">
        <h2 className="mb-4 text-2xl font-bold text-reride-text-dark">Latest Cars in {city}</h2>
        <p className="mb-6 text-gray-600">
          Browse through our verified listings with quality checks and transparent pricing
        </p>
      </div>

      <div className="grid grid-cols-1 gap-6 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
        {cityVehicles.map(vehicle => (
          <VehicleCard
            key={vehicle.id}
            vehicle={vehicle}
            onSelect={onSelectVehicle}
            onToggleWishlist={onToggleWishlist}
            onToggleCompare={onToggleCompare}
            isInWishlist={wishlist.includes(vehicle.id)}
            isSelectedForCompare={comparisonList.includes(vehicle.id)}
            isCompareDisabled={isCompareDisabledForVehicle(
              vehicle,
              comparisonList,
              comparisonCategory
            )}
            onViewSellerProfile={onViewSellerProfile}
          />
        ))}
      </div>

      <div className="prose mt-12 max-w-none">
        <h2 className="mb-4 text-2xl font-bold text-reride-text-dark">Buy Used Cars in {city}</h2>
        <p className="mb-4 text-gray-600">
          Looking to buy a used car in {city}? ReRide lists pre-owned vehicles from sellers and
          dealers in {city}. Browse {cityStats.totalListings} listings, compare details like RC and
          ownership, and contact sellers directly by call, chat, or WhatsApp. Always inspect the
          vehicle and verify documents before you pay.
        </p>
        <h3 className="mb-3 text-xl font-semibold text-reride-text-dark">
          Popular Car Brands in {city}
        </h3>
        <p className="mb-4 text-gray-600">
          Popular brands in {city} include {cityStats.popularMakes.join(', ')}. Filter by budget,
          fuel type, and body style to find hatchbacks, sedans, SUVs, and more. Listing details vary
          by seller — check photos, RC, insurance, and owner count on each page.
        </p>
        <h3 className="mb-3 text-xl font-semibold text-reride-text-dark">
          Why Buy from ReRide in {city}?
        </h3>
        <ul className="list-inside list-disc space-y-2 text-gray-600">
          <li>RC, owners, insurance, and photos on listings where provided</li>
          <li>Clear asking price — negotiate directly with the seller</li>
          <li>Call, WhatsApp, or in-app chat with sellers</li>
          <li>Compare up to four vehicles side by side</li>
          <li>Report suspicious listings to our team</li>
          <li>Inspect in person and verify documents before payment</li>
        </ul>
      </div>
    </WebsitePageShell>
  );
};

export default CityLandingPage;
