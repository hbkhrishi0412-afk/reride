import React, { useEffect, useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { HOME_DISCOVERY_CITY_ORDER, HOME_HERO_SURFACE } from '../../constants/homeDiscovery';
import { searchSpots, type ParkingSearchHit } from '../../services/parkingService';
import {
  PARKING_MAX_HOURS,
  PARKING_MAX_MONTHS,
  formatMinuteOfDay,
  istDateTimeToIso,
  nextSlotIst,
  todayIst,
} from '../../utils/parkingPricing';
import type { QuoteInput } from '../../utils/parkingPricing';
import type { ParkingVehicleType } from '../../types/parking';
import { areasFor } from '../../utils/parkingAreas';
import ParkingSpotCard from './ParkingSpotCard';
import { EmptyState, ErrorNote, TIME_OPTIONS, errMsg, field, ghostBtn, labelCls, primaryBtn } from './parkingUi';

/** Reads a bookable time window from the URL, or null when the visitor has not picked one yet. */
export function windowFromParams(sp: URLSearchParams): QuoteInput | null {
  const mode = sp.get('mode');
  if (mode === 'hourly' && sp.get('date') && sp.get('time')) {
    return {
      mode,
      start: new Date(istDateTimeToIso(String(sp.get('date')), Number(sp.get('time')))),
      hours: Number(sp.get('hours') || 1),
    };
  }
  if (mode === 'monthly' && sp.get('startDate')) {
    return { mode, startDate: String(sp.get('startDate')), months: Number(sp.get('months') || 1) };
  }
  return null;
}

const STEPS = [
  { n: '1', title: 'Search', body: 'Pick your area, dates and vehicle. We only show spots that are actually free.' },
  { n: '2', title: 'Reserve', body: 'Book in seconds with no upfront payment. You get the exact address and an access code right away.' },
  { n: '3', title: 'Park & pay', body: 'Pay the owner directly (cash or UPI) and show your access code on arrival.' },
];

const ParkingSearch: React.FC = () => {
  const navigate = useNavigate();
  const [sp, setSp] = useSearchParams();
  const slot = useMemo(() => nextSlotIst(), []);

  const [city, setCity] = useState(sp.get('city') || '');
  const [area, setArea] = useState(sp.get('q') || '');
  // Area suggestions come from the unfiltered city results, so they don't shrink as you narrow the search.
  const [areas, setAreas] = useState<string[]>([]);
  const [mode, setMode] = useState<'hourly' | 'monthly'>(sp.get('mode') === 'monthly' ? 'monthly' : 'hourly');
  const [vehicle, setVehicle] = useState<ParkingVehicleType>(sp.get('vehicle') === 'bike' ? 'bike' : 'car');
  const [date, setDate] = useState(sp.get('date') || slot.date);
  const [time, setTime] = useState(Number(sp.get('time') ?? slot.minutes));
  const [hours, setHours] = useState(Number(sp.get('hours') || 2));
  const [startDate, setStartDate] = useState(sp.get('startDate') || todayIst());
  const [months, setMonths] = useState(Number(sp.get('months') || 1));

  const [hits, setHits] = useState<ParkingSearchHit[] | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const spKey = sp.toString();
  const active = useMemo(() => windowFromParams(new URLSearchParams(spKey)), [spKey]);

  useEffect(() => {
    const params = new URLSearchParams(spKey);
    let cancelled = false;
    setLoading(true);
    setError(null);
    searchSpots({
      city: params.get('city') || '',
      q: params.get('q') || '',
      vehicle: (params.get('vehicle') as ParkingVehicleType) || '',
      window: windowFromParams(params),
      mode: (params.get('mode') as 'hourly' | 'monthly') || '',
    })
      .then((r) => {
        if (cancelled) return;
        setHits(r.spots);
        if (!params.get('q')) setAreas([...new Set(r.spots.map((s) => s.locality).filter(Boolean))].sort());
      })
      .catch((e) => !cancelled && (setHits([]), setError(errMsg(e))))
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
      next.set('hours', String(hours));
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

  const unitLabel = active
    ? active.mode === 'hourly'
      ? `${active.hours} hr${active.hours > 1 ? 's' : ''}`
      : `${active.months} month${active.months > 1 ? 's' : ''}`
    : undefined;

  const today = todayIst();

  return (
    <div className="bg-gray-50 pb-16">
      {/* Hero + search */}
      <section className="relative px-4 pb-24 pt-12 text-white md:pb-28 md:pt-16" style={{ background: HOME_HERO_SURFACE }}>
        <div className="mx-auto max-w-5xl text-center">
          <span className="inline-block rounded-full bg-white/15 px-3 py-1 text-xs font-semibold uppercase tracking-widest text-white/90">
            ReRide Parking
          </span>
          <h1 className="mt-4 text-3xl font-extrabold leading-tight tracking-tight md:text-5xl">
            Find a parking spot near you.
            <span className="block text-orange-300">Or earn from the one you don&apos;t use.</span>
          </h1>
          <p className="mx-auto mt-4 max-w-2xl text-base text-white/85 md:text-lg">
            Rent society, office and home parking by the hour or the month. Verified owners, no upfront payment, free cancellation.
          </p>
          <div className="mt-6 flex flex-wrap justify-center gap-3">
            <button type="button" className={primaryBtn} onClick={() => navigate('/parking/list')}>
              List your spot
            </button>
            <button type="button" className="inline-flex items-center rounded-xl border border-white/40 px-5 py-3 text-[15px] font-semibold text-white hover:bg-white/10 focus:outline-none focus-visible:ring-2 focus-visible:ring-white" onClick={() => navigate('/parking/my')}>
              My parking
            </button>
          </div>
        </div>
      </section>

      <form
        onSubmit={submit}
        aria-label="Search parking"
        className="relative z-10 mx-auto -mt-16 max-w-5xl rounded-2xl border border-gray-200 bg-white p-4 text-gray-900 shadow-xl md:-mt-20 md:p-6"
      >
        <div className="mb-4 flex flex-wrap items-center gap-3">
          <div role="group" aria-label="Booking type" className="inline-flex rounded-xl bg-gray-100 p-1">
            {(['hourly', 'monthly'] as const).map((m) => (
              <button
                key={m}
                type="button"
                aria-pressed={mode === m}
                onClick={() => { setMode(m); pick('mode', m); }}
                className={`rounded-lg px-4 py-1.5 text-sm font-semibold transition ${mode === m ? 'bg-white text-orange-600 shadow' : 'text-gray-600 hover:text-gray-900'}`}
              >
                {m === 'hourly' ? 'By the hour' : 'By the month'}
              </button>
            ))}
          </div>
          <div role="group" aria-label="Vehicle" className="inline-flex rounded-xl bg-gray-100 p-1">
            {(['car', 'bike'] as const).map((v) => (
              <button
                key={v}
                type="button"
                aria-pressed={vehicle === v}
                onClick={() => { setVehicle(v); pick('vehicle', v); }}
                className={`rounded-lg px-4 py-1.5 text-sm font-semibold capitalize transition ${vehicle === v ? 'bg-white text-orange-600 shadow' : 'text-gray-600 hover:text-gray-900'}`}
              >
                {v}
              </button>
            ))}
          </div>
        </div>

        <div className="grid grid-cols-1 gap-4 md:grid-cols-12">
          <div className="md:col-span-3">
            <label htmlFor="pk-city" className={labelCls}>City</label>
            <input id="pk-city" list="pk-cities" className={field} placeholder="e.g. Hyderabad" value={city} onChange={(e) => setCity(e.target.value)} autoComplete="off" />
            <datalist id="pk-cities">
              {HOME_DISCOVERY_CITY_ORDER.map((c) => (
                <option key={c} value={c} />
              ))}
            </datalist>
          </div>
          <div className="md:col-span-3">
            <label htmlFor="pk-area" className={labelCls}>Area (optional)</label>
            <input id="pk-area" list="pk-areas" className={field} placeholder="e.g. Banjara Hills" value={area} onChange={(e) => setArea(e.target.value)} autoComplete="off" />
            <datalist id="pk-areas">
              {(areasFor(city).length ? areasFor(city) : areas).map((a) => (
                <option key={a} value={a} />
              ))}
            </datalist>
          </div>

          {mode === 'hourly' ? (
            <>
              <div className="md:col-span-2">
                <label htmlFor="pk-date" className={labelCls}>Date</label>
                <input id="pk-date" type="date" min={today} className={field} value={date} onChange={(e) => setDate(e.target.value)} required />
              </div>
              <div className="md:col-span-2">
                <label htmlFor="pk-time" className={labelCls}>Start</label>
                <select id="pk-time" className={field} value={time} onChange={(e) => setTime(Number(e.target.value))}>
                  {TIME_OPTIONS.map((m) => (
                    <option key={m} value={m}>{formatMinuteOfDay(m)}</option>
                  ))}
                </select>
              </div>
              <div className="md:col-span-2">
                <label htmlFor="pk-hours" className={labelCls}>Hours</label>
                <select id="pk-hours" className={field} value={hours} onChange={(e) => setHours(Number(e.target.value))}>
                  {Array.from({ length: PARKING_MAX_HOURS }, (_, i) => i + 1).map((h) => (
                    <option key={h} value={h}>{h}</option>
                  ))}
                </select>
              </div>
            </>
          ) : (
            <>
              <div className="md:col-span-4">
                <label htmlFor="pk-start" className={labelCls}>Start date</label>
                <input id="pk-start" type="date" min={today} className={field} value={startDate} onChange={(e) => setStartDate(e.target.value)} required />
              </div>
              <div className="md:col-span-2">
                <label htmlFor="pk-months" className={labelCls}>Months</label>
                <select id="pk-months" className={field} value={months} onChange={(e) => setMonths(Number(e.target.value))}>
                  {Array.from({ length: PARKING_MAX_MONTHS }, (_, i) => i + 1).map((m) => (
                    <option key={m} value={m}>{m}</option>
                  ))}
                </select>
              </div>
            </>
          )}

          <div className="md:col-span-12">
            <button type="submit" className={`${primaryBtn} w-full`}>Search</button>
          </div>
        </div>
      </form>

      {/* Results */}
      <section className="mx-auto mt-10 max-w-6xl px-4" aria-live="polite">
        <div className="mb-4 flex items-end justify-between">
          <h2 className="text-xl font-bold text-gray-900 md:text-2xl">
            {active ? 'Available spots' : sp.get('city') ? `Parking spots in ${sp.get('city')}` : 'Popular parking spots'}
            {!loading && hits && <span className="ml-2 text-base font-medium text-gray-500">({hits.length})</span>}
          </h2>
          {active && (
            <button type="button" className="text-sm font-semibold text-orange-600 hover:underline" onClick={() => {
                const keep = new URLSearchParams();
                if (city.trim()) keep.set('city', city.trim());
                if (area.trim()) keep.set('q', area.trim());
                setSp(keep);
              }}>
              Clear dates
            </button>
          )}
        </div>

        <ErrorNote message={error} />

        {loading ? (
          <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-3" aria-busy="true">
            {[0, 1, 2].map((i) => (
              <div key={i} className="h-72 animate-pulse rounded-2xl bg-gray-200" />
            ))}
          </div>
        ) : hits && hits.length > 0 ? (
          <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-3">
            {hits.map((s) => (
              <ParkingSpotCard key={s.id} spot={s} unitLabel={unitLabel} onOpen={(id) => navigate(`/parking/spot/${id}${spKey ? `?${spKey}` : ''}`)} />
            ))}
          </div>
        ) : !error ? (
          <EmptyState
            title="No spots match yet"
            body="Try another time, a nearby city, or list your own spot. New spots are added every day."
            action={<button type="button" className={ghostBtn} onClick={() => navigate('/parking/list')}>List your spot</button>}
          />
        ) : null}
      </section>

      {/* How it works */}
      <section className="mx-auto mt-16 max-w-6xl px-4">
        <h2 className="text-center text-2xl font-bold text-gray-900 md:text-3xl">How it works</h2>
        <ol className="mt-8 grid gap-5 md:grid-cols-3">
          {STEPS.map((s) => (
            <li key={s.n} className="rounded-2xl border border-gray-200 bg-white p-6 shadow-sm">
              <span className="flex h-10 w-10 items-center justify-center rounded-full bg-orange-100 text-lg font-bold text-orange-600">{s.n}</span>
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
                Your society slot while you&apos;re at work, an office bay after hours, or a spare driveway. Set your own price and hours.
                No commission: renters pay you directly.
              </p>
              <button type="button" className={`${primaryBtn} mt-6`} onClick={() => navigate('/parking/list')}>
                Start earning
              </button>
            </div>
            <ul className="space-y-3 text-sm md:text-base">
              {[
                'Free to list. No monthly fees.',
                'You choose the days, hours and price.',
                'Unpaid bookings auto-cancel before they start, so your spot is never blocked.',
                'Pause your listing any time.',
              ].map((t) => (
                <li key={t} className="flex gap-3">
                  <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-orange-500 text-xs font-bold" aria-hidden>✓</span>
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
