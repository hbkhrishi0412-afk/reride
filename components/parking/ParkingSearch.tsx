import React, { useEffect, useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { HOME_HERO_SURFACE } from '../../constants/homeDiscovery';
import { geocodeAddress, searchSpots, type ParkingSearchHit } from '../../services/parkingService';
import {
  PARKING_MAX_MONTHS,
  formatMinuteOfDay,
  istDateTimeToIso,
  nextSlotIst,
  todayIst,
} from '../../utils/parkingPricing';
import type { QuoteInput } from '../../utils/parkingPricing';
import {
  PARKING_AMENITIES,
  PARKING_SPOT_TYPES,
  type ParkingAmenity,
  type ParkingSpotType,
  type ParkingVehicleType,
} from '../../types/parking';
import { PARKING_SERVICE_CITIES, areasFor, serviceCityFor } from '../../utils/parkingAreas';
import { getCurrentPositionUnified } from '../../utils/getCurrentPositionUnified';
import ParkingSpotCard from './ParkingSpotCard';
import ParkingResultsMap from './ParkingResultsMap';
import {
  AMENITY_LABEL,
  EmptyState,
  ErrorNote,
  SPOT_TYPE_LABEL,
  TIME_OPTIONS,
  errMsg,
  field,
  ghostBtn,
  labelCls,
  primaryBtn,
  toggle,
} from './parkingUi';

/** Reads a bookable time window from the URL, or null when the visitor has not picked one yet. */
export function windowFromParams(sp: URLSearchParams): QuoteInput | null {
  const mode = sp.get('mode');
  if (
    mode === 'hourly' &&
    sp.get('date') &&
    sp.get('time') &&
    sp.get('endDate') &&
    sp.get('endTime')
  ) {
    return {
      mode,
      start: new Date(istDateTimeToIso(String(sp.get('date')), Number(sp.get('time')))),
      end: new Date(istDateTimeToIso(String(sp.get('endDate')), Number(sp.get('endTime')))),
    };
  }
  if (mode === 'monthly' && sp.get('startDate')) {
    return { mode, startDate: String(sp.get('startDate')), months: Number(sp.get('months') || 1) };
  }
  return null;
}

const RADIUS_KM = [1, 5, 25];
/** Radius from the URL, else 5 km around a typed area or your location, else 25 km around the city centre. */
const radiusFor = (params: URLSearchParams) => {
  const r = Number(params.get('r'));
  return RADIUS_KM.includes(r) ? r : params.get('q') || params.get('lat') ? 5 : 25;
};

const PRICE_STEPS = { hourly: [20, 40, 60, 100, 200], monthly: [1000, 2500, 5000, 10000] };
const priceFor = (s: ParkingSearchHit, mode: 'hourly' | 'monthly') =>
  mode === 'monthly' ? s.monthlyPrice : s.hourlyPrice;
const selectCls =
  'rounded-xl border border-gray-300 bg-white px-3 py-2 text-sm font-semibold text-gray-800 shadow-sm focus:border-orange-500 focus:outline-none focus:ring-2 focus:ring-orange-500/30';

const STEPS = [
  {
    n: '1',
    title: 'Search',
    body: 'Pick your area, dates and vehicle. We only show spots that are actually free.',
  },
  {
    n: '2',
    title: 'Reserve',
    body: 'Book in seconds with no upfront payment. You get the exact address and an access code right away.',
  },
  {
    n: '3',
    title: 'Park & pay',
    body: 'Pay the owner directly (cash or UPI) and show your access code on arrival.',
  },
];

const ParkingSearch: React.FC = () => {
  const navigate = useNavigate();
  const [sp, setSp] = useSearchParams();
  const slot = useMemo(() => nextSlotIst(), []);

  const [city, setCity] = useState(sp.get('city') || '');
  const [area, setArea] = useState(sp.get('q') || '');
  // Area suggestions come from the unfiltered city results, so they don't shrink as you narrow the search.
  const [areas, setAreas] = useState<string[]>([]);
  const [mode, setMode] = useState<'hourly' | 'monthly'>(
    sp.get('mode') === 'monthly' ? 'monthly' : 'hourly'
  );
  const [vehicle, setVehicle] = useState<ParkingVehicleType>(
    sp.get('vehicle') === 'bike' ? 'bike' : 'car'
  );
  const [date, setDate] = useState(sp.get('date') || slot.date);
  const [time, setTime] = useState(Number(sp.get('time') ?? slot.minutes));
  const [endDate, setEndDate] = useState(sp.get('endDate') || date);
  const [endTime, setEndTime] = useState(Number(sp.get('endTime') ?? Math.min(time + 120, 1410)));
  const [startDate, setStartDate] = useState(sp.get('startDate') || todayIst());
  const [months, setMonths] = useState(Number(sp.get('months') || 1));
  const [view, setView] = useState<'list' | 'map'>('list');
  const [spotType, setSpotType] = useState<ParkingSpotType | ''>('');
  const [amenities, setAmenities] = useState<ParkingAmenity[]>([]);
  const [maxPrice, setMaxPrice] = useState(0);
  const [sort, setSort] = useState<'rec' | 'price' | 'rating' | 'distance'>('rec');
  const [locating, setLocating] = useState(false);

  const [hits, setHits] = useState<ParkingSearchHit[] | null>(null);
  // Set when the results are a radius search rather than an exact area match.
  const [nearby, setNearby] = useState<{
    label: string;
    fromArea: boolean;
    center: [number, number];
  } | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const spKey = sp.toString();
  const active = useMemo(() => windowFromParams(new URLSearchParams(spKey)), [spKey]);

  useEffect(() => {
    const params = new URLSearchParams(spKey);
    let cancelled = false;
    setLoading(true);
    setError(null);
    const q = params.get('q') || '';
    const city = params.get('city') || '';
    const base = {
      vehicle: (params.get('vehicle') as ParkingVehicleType) || '',
      window: windowFromParams(params),
      mode: (params.get('mode') as 'hourly' | 'monthly') || '',
    };
    const radiusKm = radiusFor(params);
    const [lat, lng] = [Number(params.get('lat')), Number(params.get('lng'))];
    const here =
      params.get('lat') && params.get('lng') && Number.isFinite(lat) && Number.isFinite(lng)
        ? { lat, lng }
        : null;
    // Typed area first. If it has no spots (or no area was typed), search within radiusKm of the area or city centre.
    const run = async () => {
      if (here)
        return {
          spots: (await searchSpots({ ...base, near: { ...here, radiusKm } })).spots,
          nearby: {
            label: 'your location',
            fromArea: false,
            center: [here.lat, here.lng] as [number, number],
          },
        };
      if (city && !serviceCityFor(city)) return { spots: [], nearby: null };
      let text: ParkingSearchHit[] | null = null;
      if (q) {
        text = (await searchSpots({ city, q, ...base })).spots;
        if (text.length) return { spots: text, nearby: null };
      } else if (!city) {
        return { spots: (await searchSpots(base)).spots, nearby: null };
      }
      const [place] = await geocodeAddress([q, city].filter(Boolean).join(', '));
      // No centre to measure from: fall back to the plain city or area search.
      if (!place)
        return { spots: text ?? (await searchSpots({ city, ...base })).spots, nearby: null };
      const near = await searchSpots({
        ...base,
        near: { lat: place.lat, lng: place.lon, radiusKm },
      });
      return {
        spots: near.spots,
        nearby: {
          label: q || city,
          fromArea: !!q,
          center: [place.lat, place.lon] as [number, number],
        },
      };
    };
    run()
      .then(r => {
        if (cancelled) return;
        setHits(r.spots);
        setNearby(r.nearby);
        if (!q) setAreas([...new Set(r.spots.map(s => s.locality).filter(Boolean))].sort());
      })
      .catch(e => !cancelled && (setHits([]), setError(errMsg(e))))
      .finally(() => !cancelled && setLoading(false));
    return () => {
      cancelled = true;
    };
  }, [spKey]);

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    const next = new URLSearchParams({ mode, vehicle });
    if (city.trim()) next.set('city', city.trim());
    if (area.trim()) next.set('q', area.trim());
    if (mode === 'hourly') {
      next.set('date', date);
      next.set('time', String(time));
      next.set('endDate', endDate);
      next.set('endTime', String(endTime));
    } else {
      next.set('startDate', startDate);
      next.set('months', String(months));
    }
    setSp(next);
  };

  const pick = (key: 'mode' | 'vehicle', value: string) => {
    const next = new URLSearchParams(spKey);
    next.set(key, value);
    setSp(next);
  };

  // Drops only the date fields, so the booking type and vehicle stay in the URL and on screen.
  const clearDates = () => {
    const next = new URLSearchParams(spKey);
    ['date', 'time', 'endDate', 'endTime', 'startDate', 'months'].forEach(k => next.delete(k));
    setSp(next);
  };

  const clearFilters = () => {
    setSpotType('');
    setAmenities([]);
    setMaxPrice(0);
  };

  const nearMe = async () => {
    setLocating(true);
    setError(null);
    try {
      const pos = await getCurrentPositionUnified();
      const next = new URLSearchParams(spKey);
      next.set('lat', pos.coords.latitude.toFixed(5));
      next.set('lng', pos.coords.longitude.toFixed(5));
      setSp(next);
    } catch {
      setError('We could not read your location. Allow location access or search by area.');
    } finally {
      setLocating(false);
    }
  };

  const spotPath = (id: string) => `/parking/spot/${id}${spKey ? `?${spKey}` : ''}`;

  const hrs =
    active?.mode === 'hourly' ? (active.end.getTime() - active.start.getTime()) / 3_600_000 : 0;
  const unitLabel = active
    ? active.mode === 'hourly'
      ? `${hrs} hr${hrs > 1 ? 's' : ''}`
      : `${active.months} month${active.months > 1 ? 's' : ''}`
    : undefined;

  const today = todayIst();
  const radiusKm = radiusFor(sp);

  // ponytail: filters and sort run on the (up to 100) rows the server returns; upgrade path is server-side ORDER BY for price.
  const shown = useMemo(() => {
    if (!hits) return null;
    const out = hits.filter(
      s =>
        (!spotType || s.spotType === spotType) &&
        amenities.every(a => s.amenities.includes(a)) &&
        (!maxPrice || (priceFor(s, mode) ?? Infinity) <= maxPrice)
    );
    if (sort === 'price')
      return out.sort((a, b) => (priceFor(a, mode) ?? Infinity) - (priceFor(b, mode) ?? Infinity));
    if (sort === 'rating') return out.sort((a, b) => b.ratingAvg - a.ratingAvg);
    if (sort === 'distance')
      return out.sort((a, b) => (a.distanceKm ?? Infinity) - (b.distanceKm ?? Infinity));
    return out;
  }, [hits, spotType, amenities, maxPrice, sort, mode]);

  return (
    <div className="bg-gray-50 pb-16">
      {/* Hero + search */}
      <section
        className="relative px-4 pb-20 pt-8 text-white md:pb-28 md:pt-16"
        style={{ background: HOME_HERO_SURFACE }}
      >
        <div className="mx-auto max-w-5xl text-center">
          <span className="inline-block rounded-full bg-white/15 px-3 py-1 text-xs font-semibold uppercase tracking-widest text-white/90">
            ReRide Parking
          </span>
          <h1 className="mt-4 text-3xl font-extrabold leading-tight tracking-tight md:text-5xl">
            Find a parking spot near you.
            <span className="block text-orange-300">Or earn from the one you don&apos;t use.</span>
          </h1>
          <p className="mx-auto mt-4 max-w-2xl text-base text-white/85 md:text-lg">
            Rent society, office and home parking by the hour or the month. Verified owners, no
            upfront payment, free cancellation.
          </p>
          <div className="mt-6 flex flex-wrap justify-center gap-3">
            <button type="button" className={primaryBtn} onClick={() => navigate('/parking/list')}>
              List your spot
            </button>
            <button
              type="button"
              className="inline-flex items-center rounded-xl border border-white/40 px-5 py-3 text-[15px] font-semibold text-white hover:bg-white/10 focus:outline-none focus-visible:ring-2 focus-visible:ring-white"
              onClick={() => navigate('/parking/my')}
            >
              My parking
            </button>
          </div>
        </div>
      </section>

      <form
        onSubmit={submit}
        aria-label="Search parking"
        className="relative z-10 mx-4 -mt-16 max-w-5xl rounded-2xl border border-gray-200 bg-white p-4 text-gray-900 shadow-xl md:-mt-20 md:p-6 lg:mx-auto"
      >
        <div className="mb-4 flex flex-wrap items-center gap-3">
          <div
            role="group"
            aria-label="Booking type"
            className="inline-flex rounded-xl bg-gray-100 p-1"
          >
            {(['hourly', 'monthly'] as const).map(m => (
              <button
                key={m}
                type="button"
                aria-pressed={mode === m}
                onClick={() => {
                  setMode(m);
                  setMaxPrice(0);
                  pick('mode', m);
                }}
                className={`rounded-lg px-4 py-1.5 text-sm font-semibold transition ${mode === m ? 'bg-white text-orange-600 shadow' : 'text-gray-600 hover:text-gray-900'}`}
              >
                {m === 'hourly' ? 'By the hour' : 'By the month'}
              </button>
            ))}
          </div>
          <div role="group" aria-label="Vehicle" className="inline-flex rounded-xl bg-gray-100 p-1">
            {(['car', 'bike'] as const).map(v => (
              <button
                key={v}
                type="button"
                aria-pressed={vehicle === v}
                onClick={() => {
                  setVehicle(v);
                  pick('vehicle', v);
                }}
                className={`rounded-lg px-4 py-1.5 text-sm font-semibold capitalize transition ${vehicle === v ? 'bg-white text-orange-600 shadow' : 'text-gray-600 hover:text-gray-900'}`}
              >
                {v}
              </button>
            ))}
          </div>
        </div>

        <div className="grid grid-cols-2 gap-3 md:grid-cols-12 md:gap-4">
          <div className="col-span-2 md:col-span-3">
            <label htmlFor="pk-city" className={labelCls}>
              City
            </label>
            <input
              id="pk-city"
              list="pk-cities"
              className={field}
              placeholder="e.g. Hyderabad"
              value={city}
              onChange={e => setCity(e.target.value)}
              autoComplete="off"
            />
            <datalist id="pk-cities">
              {PARKING_SERVICE_CITIES.map(c => (
                <option key={c} value={c} />
              ))}
            </datalist>
          </div>
          <div className="col-span-2 md:col-span-3">
            <label htmlFor="pk-area" className={labelCls}>
              Area (optional)
            </label>
            <input
              id="pk-area"
              list="pk-areas"
              className={field}
              placeholder="e.g. Banjara Hills"
              value={area}
              onChange={e => setArea(e.target.value)}
              autoComplete="off"
            />
            <datalist id="pk-areas">
              {(areasFor(city).length ? areasFor(city) : areas).map(a => (
                <option key={a} value={a} />
              ))}
            </datalist>
          </div>

          {mode === 'hourly' ? (
            <>
              <div className="md:col-span-3">
                <label htmlFor="pk-date" className={labelCls}>
                  Start date
                </label>
                <input
                  id="pk-date"
                  type="date"
                  min={today}
                  className={field}
                  value={date}
                  onChange={e => setDate(e.target.value)}
                  required
                />
              </div>
              <div className="md:col-span-3">
                <label htmlFor="pk-time" className={labelCls}>
                  Start time
                </label>
                <select
                  id="pk-time"
                  className={field}
                  value={time}
                  onChange={e => setTime(Number(e.target.value))}
                >
                  {TIME_OPTIONS.map(m => (
                    <option key={m} value={m}>
                      {formatMinuteOfDay(m)}
                    </option>
                  ))}
                </select>
              </div>
              <div className="md:col-span-3">
                <label htmlFor="pk-end-date" className={labelCls}>
                  End date
                </label>
                <input
                  id="pk-end-date"
                  type="date"
                  min={date}
                  className={field}
                  value={endDate}
                  onChange={e => setEndDate(e.target.value)}
                  required
                />
              </div>
              <div className="md:col-span-3">
                <label htmlFor="pk-end-time" className={labelCls}>
                  End time
                </label>
                <select
                  id="pk-end-time"
                  className={field}
                  value={endTime}
                  onChange={e => setEndTime(Number(e.target.value))}
                >
                  {TIME_OPTIONS.map(m => (
                    <option key={m} value={m}>
                      {formatMinuteOfDay(m)}
                    </option>
                  ))}
                </select>
              </div>
            </>
          ) : (
            <>
              <div className="md:col-span-4">
                <label htmlFor="pk-start" className={labelCls}>
                  Start date
                </label>
                <input
                  id="pk-start"
                  type="date"
                  min={today}
                  className={field}
                  value={startDate}
                  onChange={e => setStartDate(e.target.value)}
                  required
                />
              </div>
              <div className="md:col-span-2">
                <label htmlFor="pk-months" className={labelCls}>
                  Months
                </label>
                <select
                  id="pk-months"
                  className={field}
                  value={months}
                  onChange={e => setMonths(Number(e.target.value))}
                >
                  {Array.from({ length: PARKING_MAX_MONTHS }, (_, i) => i + 1).map(m => (
                    <option key={m} value={m}>
                      {m}
                    </option>
                  ))}
                </select>
              </div>
            </>
          )}

          <div className="col-span-2 md:col-span-12">
            <button type="submit" className={`${primaryBtn} w-full`}>
              Search
            </button>
          </div>
        </div>
      </form>

      {/* Results */}
      <section className="mx-auto mt-10 max-w-6xl px-4" aria-live="polite">
        <div className="mb-4 flex items-end justify-between">
          <h2 className="text-xl font-bold text-gray-900 md:text-2xl">
            {active
              ? 'Available spots'
              : sp.get('city')
                ? `Parking spots in ${sp.get('city')}`
                : 'Popular parking spots'}
            {!loading && shown && (
              <span className="ml-2 text-base font-medium text-gray-500">({shown.length})</span>
            )}
          </h2>
          {active && (
            <button
              type="button"
              className="text-sm font-semibold text-orange-600 hover:underline"
              onClick={clearDates}
            >
              Clear dates
            </button>
          )}
        </div>

        <div className="mb-3 flex flex-wrap items-center gap-2">
          <select
            aria-label="Spot type"
            className={selectCls}
            value={spotType}
            onChange={e => setSpotType(e.target.value as ParkingSpotType | '')}
          >
            <option value="">All types</option>
            {PARKING_SPOT_TYPES.map(t => (
              <option key={t} value={t}>
                {SPOT_TYPE_LABEL[t]}
              </option>
            ))}
          </select>
          <select
            aria-label="Max price"
            className={selectCls}
            value={maxPrice}
            onChange={e => setMaxPrice(Number(e.target.value))}
          >
            <option value={0}>Any price</option>
            {PRICE_STEPS[mode].map(p => (
              <option key={p} value={p}>
                Up to ₹{p.toLocaleString('en-IN')}
                {mode === 'hourly' ? '/hr' : '/mo'}
              </option>
            ))}
          </select>
          <select
            aria-label="Sort by"
            className={selectCls}
            value={sort}
            onChange={e => setSort(e.target.value as typeof sort)}
          >
            <option value="rec">Recommended</option>
            <option value="price">Price: low to high</option>
            <option value="rating">Top rated</option>
            <option value="distance" disabled={!nearby}>
              Nearest first
            </option>
          </select>
          <button
            type="button"
            className={ghostBtn}
            onClick={() => void nearMe()}
            disabled={locating}
          >
            {locating ? 'Locating…' : 'Near me'}
          </button>
          <div
            role="group"
            aria-label="View"
            className="ml-auto inline-flex rounded-lg bg-gray-100 p-1"
          >
            {(['list', 'map'] as const).map(v => (
              <button
                key={v}
                type="button"
                aria-pressed={view === v}
                onClick={() => setView(v)}
                className={`rounded-md px-3 py-1 text-sm font-semibold capitalize ${view === v ? 'bg-white text-orange-600 shadow' : 'text-gray-600 hover:text-gray-900'}`}
              >
                {v}
              </button>
            ))}
          </div>
        </div>
        <div role="group" aria-label="Amenities" className="mb-4 flex flex-wrap gap-2">
          {PARKING_AMENITIES.map(a => (
            <button
              key={a}
              type="button"
              aria-pressed={amenities.includes(a)}
              onClick={() => setAmenities(toggle(amenities, a))}
              className={`rounded-full border px-3 py-1 text-sm font-medium ${amenities.includes(a) ? 'border-orange-500 bg-orange-50 text-orange-700' : 'border-gray-300 text-gray-700 hover:bg-gray-50'}`}
            >
              {AMENITY_LABEL[a]}
            </button>
          ))}
        </div>

        {nearby && (
          <div className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-xl bg-orange-50 px-4 py-3 text-sm text-gray-800">
            <span>
              {nearby.fromArea
                ? `No spots in ${nearby.label}. Showing spots around it`
                : `Showing spots around ${nearby.label}`}{' '}
              within {radiusKm} km.
            </span>
            <div
              role="group"
              aria-label="Search radius"
              className="inline-flex rounded-lg bg-white p-1"
            >
              {RADIUS_KM.map(km => (
                <button
                  key={km}
                  type="button"
                  aria-pressed={radiusKm === km}
                  onClick={() => {
                    const next = new URLSearchParams(spKey);
                    next.set('r', String(km));
                    setSp(next);
                  }}
                  className={`rounded-md px-3 py-1 text-sm font-semibold ${radiusKm === km ? 'bg-orange-500 text-white' : 'text-gray-600 hover:text-gray-900'}`}
                >
                  {km} km
                </button>
              ))}
            </div>
          </div>
        )}

        <ErrorNote message={error} />

        {loading ? (
          <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-3" aria-busy="true">
            {[0, 1, 2].map(i => (
              <div key={i} className="h-72 animate-pulse rounded-2xl bg-gray-200" />
            ))}
          </div>
        ) : !error ? (
          <div className="space-y-4">
            {view === 'map' && (
              <ParkingResultsMap
                spots={shown ?? []}
                mode={mode}
                center={nearby?.center}
                city={sp.get('city') || undefined}
                radiusKm={nearby ? radiusKm : undefined}
                onOpen={id => navigate(spotPath(id))}
              />
            )}
            {shown && shown.length > 0 ? (
              view === 'list' && (
                <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-3">
                  {shown.map(s => (
                    <ParkingSpotCard
                      key={s.id}
                      spot={s}
                      unitLabel={unitLabel}
                      href={spotPath(s.id)}
                    />
                  ))}
                </div>
              )
            ) : (
              <EmptyState
                title="No spots match yet"
                body={
                  hits?.length
                    ? 'Your filters hid every spot. Try removing one.'
                    : 'Try another time, a nearby city, or list your own spot. New spots are added every day.'
                }
                action={
                  <div className="flex flex-wrap justify-center gap-2">
                    {(spotType || amenities.length > 0 || maxPrice > 0) && (
                      <button type="button" className={ghostBtn} onClick={clearFilters}>
                        Clear filters
                      </button>
                    )}
                    {active && (
                      <button type="button" className={ghostBtn} onClick={clearDates}>
                        Clear dates
                      </button>
                    )}
                    <button
                      type="button"
                      className={ghostBtn}
                      onClick={() => navigate('/parking/list')}
                    >
                      List your spot
                    </button>
                  </div>
                }
              />
            )}
          </div>
        ) : null}
      </section>

      {/* How it works */}
      <section className="mx-auto mt-16 max-w-6xl px-4">
        <h2 className="text-center text-2xl font-bold text-gray-900 md:text-3xl">How it works</h2>
        <ol className="mt-8 grid gap-5 md:grid-cols-3">
          {STEPS.map(s => (
            <li key={s.n} className="rounded-2xl border border-gray-200 bg-white p-6 shadow-sm">
              <span className="flex h-10 w-10 items-center justify-center rounded-full bg-orange-100 text-lg font-bold text-orange-600">
                {s.n}
              </span>
              <h3 className="mt-4 text-lg font-bold text-gray-900">{s.title}</h3>
              <p className="mt-1.5 text-sm leading-relaxed text-gray-600">{s.body}</p>
            </li>
          ))}
        </ol>
      </section>

      {/* Owners */}
      <section className="mx-auto mt-16 max-w-6xl px-4">
        <div className="overflow-hidden rounded-3xl bg-gray-900 px-6 py-10 text-white md:px-12 md:py-14">
          <div className="grid items-center gap-8 md:grid-cols-2">
            <div>
              <h2 className="text-2xl font-bold md:text-3xl">Got a spot sitting empty?</h2>
              <p className="mt-3 text-white/80">
                Your society slot while you&apos;re at work, an office bay after hours, or a spare
                driveway. Set your own price and hours. No commission: renters pay you directly.
              </p>
              <button
                type="button"
                className={`${primaryBtn} mt-6`}
                onClick={() => navigate('/parking/list')}
              >
                Start earning
              </button>
            </div>
            <ul className="space-y-3 text-sm md:text-base">
              {[
                'Free to list. No monthly fees.',
                'You choose the days, hours and price.',
                'Unpaid bookings auto-cancel before they start, so your spot is never blocked.',
                'Pause your listing any time.',
              ].map(t => (
                <li key={t} className="flex gap-3">
                  <span
                    className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-orange-500 text-xs font-bold"
                    aria-hidden
                  >
                    ✓
                  </span>
                  {t}
                </li>
              ))}
            </ul>
          </div>
        </div>
      </section>
    </div>
  );
};

export default ParkingSearch;
