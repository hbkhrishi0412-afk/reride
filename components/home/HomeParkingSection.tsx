import React from 'react';
import { useNavigate } from 'react-router-dom';
import { PARKING_SERVICE_CITIES } from '../../utils/parkingAreas';
import { HOME_SECTION_BG } from '../../constants/homeDiscovery';

interface HomeParkingProps {
  compact?: boolean;
}

const SERVICE_CITIES_TEXT = PARKING_SERVICE_CITIES.join(' & ');

const PARKING_HIGHLIGHTS = [
  {
    title: 'Hourly & monthly',
    desc: 'Book verified society, office and home spots for cars & bikes on your schedule.',
    accent: 'bg-orange-500/12 text-orange-700',
    icon: (
      <svg
        className="h-5 w-5"
        fill="none"
        stroke="currentColor"
        viewBox="0 0 24 24"
        aria-hidden="true"
      >
        <path
          strokeLinecap="round"
          strokeLinejoin="round"
          strokeWidth={2}
          d="M12 8v4l3 3m6-3a9 9 0 11-18 0 9 9 0 0118 0z"
        />
      </svg>
    ),
  },
  {
    title: 'No upfront payment',
    desc: 'Reserve in seconds with free cancellation. Get the exact address & access code and pay via cash or UPI.',
    accent: 'bg-emerald-500/12 text-emerald-700',
    icon: (
      <svg
        className="h-5 w-5"
        fill="none"
        stroke="currentColor"
        viewBox="0 0 24 24"
        aria-hidden="true"
      >
        <path
          strokeLinecap="round"
          strokeLinejoin="round"
          strokeWidth={2}
          d="M9 12l2 2 4-4m6 2a9 9 0 11-18 0 9 9 0 0118 0z"
        />
      </svg>
    ),
  },
  {
    title: 'Earn from your empty spot',
    desc: 'Own an unused home, apartment or office bay? List it in minutes and earn monthly or hourly.',
    accent: 'bg-sky-500/12 text-sky-700',
    icon: (
      <svg
        className="h-5 w-5"
        fill="none"
        stroke="currentColor"
        viewBox="0 0 24 24"
        aria-hidden="true"
      >
        <path
          strokeLinecap="round"
          strokeLinejoin="round"
          strokeWidth={2}
          d="M12 8c-1.657 0-3 .895-3 2s1.343 2 3 2 3 .895 3 2-1.343 2-3 2m0-8c1.11 0 2.08.402 2.599 1M12 8V7m0 1v8m0 0v1m0-1c-1.11 0-2.08-.402-2.599-1M21 12a9 9 0 11-18 0 9 9 0 0118 0z"
        />
      </svg>
    ),
  },
];

/** Full ReRide Parking section for both desktop and mobile Home pages. */
export const HomeParkingSection: React.FC<HomeParkingProps> = ({ compact = false }) => {
  const navigate = useNavigate();

  return (
    <section
      aria-labelledby="home-parking-heading"
      data-testid="home-parking-section"
      className={`${compact ? 'px-4 py-8' : 'px-4 py-16 md:py-20'} ${HOME_SECTION_BG.categories}`}
    >
      <div className="mx-auto max-w-7xl">
        <div
          className={`rounded-3xl border border-orange-200/70 bg-gradient-to-br from-white via-orange-50/40 to-amber-50/50 shadow-sm ${
            compact ? 'p-5' : 'p-6 md:p-10'
          }`}
        >
          <div className="mb-6 flex flex-col gap-5 md:mb-8 lg:flex-row lg:items-end lg:justify-between">
            <div className="max-w-2xl space-y-2.5">
              <div className="flex flex-wrap items-center gap-2">
                <span className="inline-flex items-center gap-1.5 text-xs font-bold uppercase tracking-[0.14em] text-orange-700">
                  <span className="h-px w-5 bg-orange-400" />
                  ReRide Parking
                </span>
                <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-800">
                  <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
                  Live in {SERVICE_CITIES_TEXT}
                </span>
              </div>
              <h2
                id="home-parking-heading"
                className={`home-section-heading font-bold leading-tight tracking-tight text-gray-900 ${
                  compact ? 'text-[22px]' : 'text-3xl md:text-4xl'
                }`}
              >
                Find a parking spot near you.{' '}
                <span className="text-orange-600">Or earn from yours.</span>
              </h2>
              <p
                className={`leading-relaxed text-gray-600 ${compact ? 'text-[13px]' : 'text-base'}`}
              >
                Rent society, office and home parking for cars &amp; bikes by the hour or the month.
                Verified owners, no upfront payment, free cancellation.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2.5">
              <button
                type="button"
                onClick={() => navigate('/parking')}
                className="inline-flex items-center gap-1.5 rounded-full bg-orange-500 px-6 py-3 text-sm font-semibold text-white shadow-sm transition-colors hover:bg-orange-600"
              >
                Find parking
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
                    d="M9 5l7 7-7 7"
                  />
                </svg>
              </button>
              <button
                type="button"
                onClick={() => navigate('/parking/list')}
                className="inline-flex items-center gap-1.5 rounded-full border border-gray-300 bg-white px-5 py-3 text-sm font-semibold text-gray-800 transition-colors hover:border-orange-500 hover:text-orange-700"
              >
                List your spot
              </button>
              <button
                type="button"
                onClick={() => navigate('/parking/my')}
                className="inline-flex items-center px-2 py-2 text-sm font-semibold text-orange-700 hover:underline"
              >
                My parking
              </button>
            </div>
          </div>

          <div
            className={`grid gap-4 ${compact ? 'grid-cols-1' : 'grid-cols-1 md:grid-cols-3 md:gap-5'}`}
          >
            {PARKING_HIGHLIGHTS.map(item => (
              <div
                key={item.title}
                className="shadow-xs flex items-start gap-3.5 rounded-2xl border border-gray-200/80 bg-white p-5"
              >
                <div
                  className={`flex h-10 w-10 flex-shrink-0 items-center justify-center rounded-xl ${item.accent}`}
                >
                  {item.icon}
                </div>
                <div className="min-w-0">
                  <h3 className="text-[15px] font-semibold tracking-tight text-gray-900">
                    {item.title}
                  </h3>
                  <p className="mt-1 text-sm leading-relaxed text-gray-600">{item.desc}</p>
                </div>
              </div>
            ))}
          </div>

          <div className="mt-5 flex flex-wrap items-center justify-between gap-3 border-t border-orange-200/60 pt-5">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs font-semibold text-gray-500">Quick search:</span>
              {PARKING_SERVICE_CITIES.map(city => (
                <button
                  key={city}
                  type="button"
                  onClick={() => navigate(`/parking?city=${encodeURIComponent(city)}`)}
                  className="rounded-full border border-gray-200 bg-white px-3.5 py-1.5 text-xs font-semibold text-gray-700 transition-colors hover:border-orange-400 hover:text-orange-700"
                >
                  Parking in {city}
                </button>
              ))}
              <button
                type="button"
                onClick={() => navigate('/parking?mode=hourly')}
                className="rounded-full border border-gray-200 bg-white px-3.5 py-1.5 text-xs font-semibold text-gray-700 transition-colors hover:border-orange-400 hover:text-orange-700"
              >
                Hourly parking
              </button>
              <button
                type="button"
                onClick={() => navigate('/parking?mode=monthly')}
                className="rounded-full border border-gray-200 bg-white px-3.5 py-1.5 text-xs font-semibold text-gray-700 transition-colors hover:border-orange-400 hover:text-orange-700"
              >
                Monthly parking
              </button>
            </div>
            <span className="text-xs text-gray-500">
              Cars &amp; bikes · Pay owner directly · Free cancellation
            </span>
          </div>
        </div>
      </div>
    </section>
  );
};

export default HomeParkingSection;
