import React from 'react';
import { useNavigate } from 'react-router-dom';
import { PARKING_SERVICE_CITIES } from '../../utils/parkingAreas';

interface HomeServicesHeroProps {
  compact?: boolean;
}

const CITIES = PARKING_SERVICE_CITIES.join(' & ');

/** Above-the-fold row: RC transfer, parking, and car service are on this site. */
export const HomeServicesHero: React.FC<HomeServicesHeroProps> = ({ compact = false }) => {
  const navigate = useNavigate();
  const shell =
    'flex h-full min-w-0 flex-col rounded-2xl bg-white text-left text-stone-900 shadow-[0_16px_36px_-20px_rgba(0,0,0,0.75)] transition hover:-translate-y-0.5';
  const card = `${shell} p-3`;

  return (
    <section
      aria-label="Also on ReRide"
      data-testid="home-services-hero"
      className={compact ? 'mt-3' : 'mb-6'}
    >
      <p
        className={`font-semibold leading-snug text-white ${compact ? 'mb-2 text-center text-[13px]' : 'mb-2.5 text-[14px]'}`}
      >
        <span
          className={`block text-[11px] font-bold uppercase tracking-[0.14em] text-orange-200 ${compact ? '' : 'mb-0.5'}`}
        >
          Also on ReRide
        </span>
        {compact ? null : 'RC transfer, parking and car service are all on this website.'}
      </p>

      {compact ? (
        <div className="flex flex-col gap-2">
          {(
            [
              {
                label: 'See RC transfer',
                title: 'RC transfer',
                desc: 'Official ownership transfer',
                href: '/used-cars',
                tone: 'bg-emerald-600',
              },
              {
                label: 'Find parking',
                title: 'Parking',
                desc: 'Rent or list a spot',
                href: '/parking',
                tone: 'bg-orange-500',
              },
              {
                label: 'Book car service',
                title: 'Car service',
                desc: 'Book a verified workshop',
                href: '/car-services',
                tone: 'bg-sky-600',
              },
            ] as const
          ).map(row => (
            <button
              key={row.href}
              type="button"
              aria-label={row.label}
              onClick={() => navigate(row.href)}
              className="flex h-14 items-center gap-3 rounded-2xl bg-white px-3 text-left text-stone-900"
            >
              <span
                className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-[12px] font-extrabold leading-none text-white ${row.tone}`}
              >
                {row.title === 'Parking' ? 'P' : row.title === 'RC transfer' ? 'RC' : 'S'}
              </span>
              <span className="min-w-0 flex-1">
                <span className="block text-[14px] font-bold leading-tight">{row.title}</span>
                <span className="mt-0.5 block truncate text-[12px] leading-none text-stone-500">
                  {row.desc}
                </span>
              </span>
              <svg
                className="h-4 w-4 shrink-0 text-stone-400"
                fill="none"
                stroke="currentColor"
                viewBox="0 0 24 24"
                aria-hidden="true"
              >
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  strokeWidth={2}
                  d="M9 5l7 7-7 7"
                />
              </svg>
            </button>
          ))}
        </div>
      ) : (
        <div className="grid grid-cols-3 gap-2">
          <button
            type="button"
            aria-label="See RC transfer"
            onClick={() => navigate('/used-cars')}
            className={card}
          >
            <span className="mb-2 flex h-8 w-8 items-center justify-center rounded-lg bg-emerald-600 text-white">
              <svg
                className="h-4 w-4"
                fill="none"
                stroke="currentColor"
                viewBox="0 0 24 24"
                aria-hidden="true"
              >
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  strokeWidth={2}
                  d="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z"
                />
              </svg>
            </span>
            <span className="text-[13px] font-bold leading-tight">RC transfer</span>
            <span className="mt-1 text-[11px] leading-snug text-stone-600">
              Tracked in every deal room.
            </span>
          </button>

          <div className={shell}>
            <button
              type="button"
              aria-label="Find parking"
              onClick={() => navigate('/parking')}
              className="flex flex-1 flex-col p-3 text-left"
            >
              <span className="mb-2 flex h-8 w-8 items-center justify-center rounded-lg bg-orange-500 text-[13px] font-extrabold text-white">
                P
              </span>
              <span className="text-[13px] font-bold leading-tight">Parking</span>
              <span className="mt-1 text-[11px] leading-snug text-stone-600">
                Live in {CITIES}.
              </span>
            </button>
            <button
              type="button"
              onClick={() => navigate('/parking/list')}
              className="mx-3 mb-3 text-left text-[11px] font-semibold text-orange-700 hover:underline"
            >
              List your spot
            </button>
          </div>

          <button
            type="button"
            aria-label="Book car service"
            onClick={() => navigate('/car-services')}
            className={card}
          >
            <span className="mb-2 flex h-8 w-8 items-center justify-center rounded-lg bg-sky-600 text-white">
              <svg
                className="h-4 w-4"
                fill="none"
                stroke="currentColor"
                viewBox="0 0 24 24"
                aria-hidden="true"
              >
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  strokeWidth={2}
                  d="M10.325 4.317c.426-1.756 2.924-1.756 3.35 0a1.724 1.724 0 002.573 1.066c1.543-.94 3.31.826 2.37 2.37a1.724 1.724 0 001.065 2.572c1.756.426 1.756 2.924 0 3.35a1.724 1.724 0 00-1.066 2.573c.94 1.543-.826 3.31-2.37 2.37a1.724 1.724 0 00-2.572 1.065c-.426 1.756-2.924 1.756-3.35 0a1.724 1.724 0 00-2.573-1.066c-1.543.94-3.31-.826-2.37-2.37a1.724 1.724 0 00-1.065-2.572c-1.756-.426-1.756-2.924 0-3.35a1.724 1.724 0 001.066-2.573c-.94-1.543.826-3.31 2.37-2.37.996.608 2.296.07 2.572-1.065z"
                />
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  strokeWidth={2}
                  d="M15 12a3 3 0 11-6 0 3 3 0 016 0z"
                />
              </svg>
            </span>
            <span className="text-[13px] font-bold leading-tight">Car service</span>
            <span className="mt-1 text-[11px] leading-snug text-stone-600">
              Book a verified workshop.
            </span>
          </button>
        </div>
      )}
    </section>
  );
};

export default HomeServicesHero;
