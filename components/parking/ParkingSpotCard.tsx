import React from 'react';
import { Link } from 'react-router-dom';
import type { ParkingSearchHit } from '../../services/parkingService';
import { formatRupees } from '../../utils/parkingPricing';
import { AMENITY_LABEL, SPOT_TYPE_LABEL, Stars } from './parkingUi';

interface Props {
  spot: ParkingSearchHit;
  /** e.g. "3 hrs" / "1 month" — shown next to the quoted total when a time window was searched. */
  unitLabel?: string;
  href: string;
}

const ParkingSpotCard: React.FC<Props> = ({ spot, unitLabel, href }) => {
  const photo = spot.photos[0];
  return (
    <Link
      to={href}
      className="group flex h-full w-full flex-col overflow-hidden rounded-2xl border border-gray-200 bg-white text-left shadow-sm transition hover:-translate-y-0.5 hover:shadow-lg focus:outline-none focus-visible:ring-2 focus-visible:ring-orange-500"
    >
      <div className="relative aspect-[4/3] w-full overflow-hidden bg-gray-100">
        {photo ? (
          <img
            src={photo}
            alt={spot.title}
            loading="lazy"
            className="h-full w-full object-cover transition duration-300 group-hover:scale-105"
          />
        ) : (
          <div
            className="flex h-full items-center justify-center text-4xl font-black text-gray-300"
            aria-hidden
          >
            P
          </div>
        )}
        <span className="absolute left-3 top-3 rounded-full bg-white/95 px-2.5 py-1 text-xs font-semibold text-gray-800 shadow">
          {SPOT_TYPE_LABEL[spot.spotType]}
        </span>
        {spot.distanceKm != null && (
          <span className="absolute left-3 top-12 rounded-full bg-orange-500 px-2.5 py-1 text-xs font-bold text-white shadow">
            {spot.distanceKm} km away
          </span>
        )}
        {spot.verified && (
          <span className="absolute right-3 top-3 rounded-full bg-emerald-600 px-2.5 py-1 text-xs font-semibold text-white shadow">
            Verified
          </span>
        )}
      </div>

      <div className="flex flex-1 flex-col gap-2 p-4">
        <div className="flex items-start justify-between gap-3">
          <h3 className="line-clamp-2 text-base font-bold leading-snug text-gray-900">
            {spot.title}
          </h3>
          <Stars value={spot.ratingAvg} count={spot.ratingCount} />
        </div>
        <p className="text-sm text-gray-600">
          {[spot.locality, spot.city].filter(Boolean).join(', ')}
        </p>

        {spot.amenities.length > 0 && (
          <ul className="flex flex-wrap gap-1.5">
            {spot.amenities.slice(0, 3).map(a => (
              <li
                key={a}
                className="rounded-md bg-gray-100 px-2 py-0.5 text-xs font-medium text-gray-700"
              >
                {AMENITY_LABEL[a]}
              </li>
            ))}
          </ul>
        )}

        <div className="mt-auto flex items-end justify-between pt-2">
          <p className="text-sm text-gray-600">
            {spot.hourlyPrice != null && (
              <span>
                <span className="text-lg font-bold text-gray-900">₹{spot.hourlyPrice}</span>/hr
              </span>
            )}
            {spot.hourlyPrice != null && spot.monthlyPrice != null && (
              <span className="mx-1.5 text-gray-300">|</span>
            )}
            {spot.monthlyPrice != null && (
              <span>
                <span className="text-lg font-bold text-gray-900">
                  ₹{spot.monthlyPrice.toLocaleString('en-IN')}
                </span>
                /mo
              </span>
            )}
          </p>
          {spot.quote && (
            <p className="text-right text-xs text-gray-600">
              <span className="block text-sm font-bold text-orange-600">
                {formatRupees(spot.quote.amountPaise)}
              </span>
              {unitLabel}
            </p>
          )}
        </div>
      </div>
    </Link>
  );
};

export default ParkingSpotCard;
