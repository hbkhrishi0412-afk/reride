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
      <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 8v4l3 3m6-3a9 9 0 11-18 0 9 9 0 0118 0z" />
      </svg>
    ),
  },
  {
    title: 'No upfront payment',
    desc: 'Reserve in seconds with free cancellation. Get the exact address & access code and pay via cash or UPI.',
    accent: 'bg-emerald-500/12 text-emerald-700',
    icon: (
      <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 12l2 2 4-4m6 2a9 9 0 11-18 0 9 9 0 0118 0z" />
      </svg>
    ),
  },
  {
    title: 'Earn from your empty spot',
    desc: 'Own an unused home, apartment or office bay? List it in minutes and earn monthly or hourly.',
    accent: 'bg-sky-500/12 text-sky-700',
    icon: (
      <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 8c-1.657 0-3 .895-3 2s1.343 2 3 2 3 .895 3 2-1.343 2-3 2m0-8c1.11 0 2.08.402 2.599 1M12 8V7m0 1v8m0 0v1m0-1c-1.11 0-2.08-.402-2.599-1M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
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
      className={`${compact ? 'px-4 py-8' : 'py-16 md:py-20 px-4'} ${HOME_SECTION_BG.categories}`}
    >
      <div className="max-w-7xl mx-auto">
        <div
          className={`rounded-3xl border border-orange-200/70 bg-gradient-to-br from-white via-orange-50/40 to-amber-50/50 shadow-sm ${
            compact ? 'p-5' : 'p-6 md:p-10'
          }`}
        >
          <div className="flex flex-col lg:flex-row lg:items-end lg:justify-between gap-5 mb-6 md:mb-8">
            <div className="space-y-2.5 max-w-2xl">
              <div className="flex flex-wrap items-center gap-2">
                <span className="inline-flex items-center gap-1.5 text-xs font-bold uppercase tracking-[0.14em] text-orange-700">
                  <span className="h-px w-5 bg-orange-400" />
                  ReRide Parking
                </span>
                <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-50 border border-emerald-200 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-800">
                  <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" />
                  Live in {SERVICE_CITIES_TEXT}
                </span>
              </div>
              <h2
                id="home-parking-heading"
                className={`home-section-heading font-bold text-gray-900 tracking-tight leading-tight ${
                  compact ? 'text-[22px]' : 'text-3xl md:text-4xl'
                }`}
              >
                Find a parking spot near you.{' '}
                <span className="text-orange-600">Or earn from yours.</span>
              </h2>
              <p className={`text-gray-600 leading-relaxed ${compact ? 'text-[13px]' : 'text-base'}`}>
                Rent society, office and home parking for cars &amp; bikes by the hour or the month. Verified owners, no upfront payment, free cancellation.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2.5">
              <button
                type="button"
                onClick={() => navigate('/parking')}
                className="inline-flex items-center gap-1.5 rounded-full bg-orange-500 hover:bg-orange-600 text-white px-6 py-3 text-sm font-semibold shadow-sm transition-colors"
              >
                Find parking
                <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 5l7 7-7 7" />
                </svg>
              </button>
              <button
                type="button"
                onClick={() => navigate('/parking/list')}
                className="inline-flex items-center gap-1.5 rounded-full border border-gray-300 bg-white hover:border-orange-500 hover:text-orange-700 text-gray-800 px-5 py-3 text-sm font-semibold transition-colors"
              >
                List your spot
              </button>
              <button
                type="button"
                onClick={() => navigate('/parking/my')}
                className="inline-flex items-center text-sm font-semibold text-orange-700 hover:underline px-2 py-2"
              >
                My parking
              </button>
            </div>
          </div>

          <div className={`grid gap-4 ${compact ? 'grid-cols-1' : 'grid-cols-1 md:grid-cols-3 md:gap-5'}`}>
            {PARKING_HIGHLIGHTS.map((item) => (
              <div
                key={item.title}
                className="rounded-2xl bg-white border border-gray-200/80 p-5 shadow-xs flex items-start gap-3.5"
              >
                <div className={`w-10 h-10 rounded-xl flex items-center justify-center flex-shrink-0 ${item.accent}`}>
                  {item.icon}
                </div>
                <div className="min-w-0">
                  <h3 className="font-semibold text-gray-900 text-[15px] tracking-tight">{item.title}</h3>
                  <p className="text-gray-600 text-sm leading-relaxed mt-1">{item.desc}</p>
                </div>
              </div>
            ))}
          </div>

          <div className="mt-5 pt-5 border-t border-orange-200/60 flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs font-semibold text-gray-500">Quick search:</span>
              {PARKING_SERVICE_CITIES.map((city) => (
                <button
                  key={city}
                  type="button"
                  onClick={() => navigate(`/parking?city=${encodeURIComponent(city)}`)}
                  className="rounded-full border border-gray-200 bg-white hover:border-orange-400 hover:text-orange-700 px-3.5 py-1.5 text-xs font-semibold text-gray-700 transition-colors"
                >
                  Parking in {city}
                </button>
              ))}
              <button
                type="button"
                onClick={() => navigate('/parking?mode=hourly')}
                className="rounded-full border border-gray-200 bg-white hover:border-orange-400 hover:text-orange-700 px-3.5 py-1.5 text-xs font-semibold text-gray-700 transition-colors"
              >
                Hourly parking
              </button>
              <button
                type="button"
                onClick={() => navigate('/parking?mode=monthly')}
                className="rounded-full border border-gray-200 bg-white hover:border-orange-400 hover:text-orange-700 px-3.5 py-1.5 text-xs font-semibold text-gray-700 transition-colors"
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
