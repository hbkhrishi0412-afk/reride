import React, { useEffect, useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import type { User } from '../../types';
import type {
  ParkingReview,
  ParkingSpotOwner,
  ParkingSpotPublic,
  ParkingVehicleType,
} from '../../types/parking';
import { ParkingApiError, bookSpot, getQuote, getSpot } from '../../services/parkingService';
import {
  PARKING_MAX_MONTHS,
  describeCancellationPolicy,
  formatIst,
  formatMinuteOfDay,
  formatRupees,
  istDateTimeToIso,
  nextSlotIst,
  quoteBooking,
  todayIst,
  type QuoteInput,
} from '../../utils/parkingPricing';
import { windowFromParams } from './ParkingSearch';
import {
  AMENITY_LABEL,
  DAY_LABELS,
  EmptyState,
  ErrorNote,
  SPOT_TYPE_LABEL,
  Spinner,
  Stars,
  StatusBadge,
  TIME_OPTIONS,
  errMsg,
  field,
  ghostBtn,
  labelCls,
  mapsLink,
  primaryBtn,
  useParkingToast,
} from './parkingUi';

interface Props {
  id: string;
  currentUser: User | null;
  onLogin: () => void;
}

const isOwnerView = (s: ParkingSpotPublic | ParkingSpotOwner): s is ParkingSpotOwner =>
  'addressLine' in s;

const ParkingSpotDetail: React.FC<Props> = ({ id, currentUser, onLogin }) => {
  const navigate = useNavigate();
  const toast = useParkingToast();
  const [sp, setSp] = useSearchParams();
  const slot = useMemo(() => nextSlotIst(), []);

  const [spot, setSpot] = useState<ParkingSpotPublic | ParkingSpotOwner | null>(null);
  const [busy, setBusy] = useState<Array<{ startsAt: string; endsAt: string }>>([]);
  const [reviews, setReviews] = useState<ParkingReview[]>([]);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [photoIdx, setPhotoIdx] = useState(0);

  // Booking form (seeded from the search the visitor just ran).
  const fromUrl = useMemo(() => windowFromParams(sp), []); // eslint-disable-line react-hooks/exhaustive-deps -- seed once
  const [mode, setMode] = useState<'hourly' | 'monthly'>(
    fromUrl?.mode ?? (sp.get('mode') === 'monthly' ? 'monthly' : 'hourly')
  );
  const [date, setDate] = useState(sp.get('date') || slot.date);
  const [time, setTime] = useState(Number(sp.get('time') ?? slot.minutes));
  const [endDate, setEndDate] = useState(sp.get('endDate') || date);
  const [endTime, setEndTime] = useState(Number(sp.get('endTime') ?? Math.min(time + 120, 1410)));
  const [startDate, setStartDate] = useState(sp.get('startDate') || todayIst());
  const [months, setMonths] = useState(Number(sp.get('months') || 1));
  const [vehicle, setVehicle] = useState<ParkingVehicleType>(
    sp.get('vehicle') === 'bike' ? 'bike' : 'car'
  );
  const [vehicleNumber, setVehicleNumber] = useState('');
  const [phone, setPhone] = useState(currentUser?.mobile || '');

  const [available, setAvailable] = useState<boolean | null>(null);
  const [paying, setPaying] = useState(false);
  const [payError, setPayError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    getSpot(id)
      .then(r => {
        if (cancelled) return;
        setSpot(r.spot);
        setBusy(r.busy);
        setReviews(r.reviews);
        const types = r.spot.vehicleTypes;
        if (types.length && !types.includes(vehicle)) setVehicle(types[0]);
        if (r.spot.hourlyPrice == null) setMode('monthly');
        else if (r.spot.monthlyPrice == null) setMode('hourly');
      })
      .catch(e => !cancelled && setLoadError(errMsg(e)));
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- load once per spot id
  }, [id]);

  // Keep the URL in sync so a login redirect (or a shared link) restores the same selection.
  useEffect(() => {
    setSp(
      prev => {
        const next = new URLSearchParams(prev);
        ['date', 'time', 'endDate', 'endTime', 'startDate', 'months'].forEach(k => next.delete(k));
        next.set('mode', mode);
        next.set('vehicle', vehicle);
        if (mode === 'hourly') {
          next.set('date', date);
          next.set('time', String(time));
          next.set('endDate', endDate);
          next.set('endTime', String(endTime));
        } else {
          next.set('startDate', startDate);
          next.set('months', String(months));
        }
        return next;
      },
      { replace: true }
    );
  }, [mode, vehicle, date, time, endDate, endTime, startDate, months, setSp]);

  const input: QuoteInput = useMemo(
    () =>
      mode === 'hourly'
        ? {
            mode,
            start: new Date(istDateTimeToIso(date, time)),
            end: new Date(istDateTimeToIso(endDate, endTime)),
          }
        : { mode, startDate, months },
    [mode, date, time, endDate, endTime, startDate, months]
  );
  const quote = useMemo(() => (spot ? quoteBooking(spot, input) : null), [spot, input]);

  // Availability: the server is the source of truth for conflicts with other bookings.
  useEffect(() => {
    setAvailable(null);
    if (!spot || !quote?.ok || spot.id !== id) return;
    // Owner/admin previews of unbookable spots: the quote endpoint only serves live spots.
    if (
      isOwnerView(spot) &&
      (spot.status !== 'active' || spot.ownerEmail === currentUser?.email.toLowerCase())
    )
      return;
    let cancelled = false;
    const t = setTimeout(() => {
      getQuote(id, input)
        .then(r => !cancelled && setAvailable(r.available))
        .catch(() => !cancelled && setAvailable(null));
    }, 350);
    return () => {
      cancelled = true;
      clearTimeout(t);
    };
  }, [spot, quote, input, id, currentUser?.email]);

  if (loadError) {
    return (
      <div className="mx-auto max-w-3xl px-4 py-16">
        <EmptyState
          title="This spot isn't available"
          body={loadError}
          action={
            <button className={primaryBtn} onClick={() => navigate('/parking')}>
              Browse parking
            </button>
          }
        />
      </div>
    );
  }
  if (!spot) {
    return (
      <div className="flex justify-center py-32">
        <Spinner className="h-8 w-8" />
      </div>
    );
  }

  const owner = isOwnerView(spot);
  const isMine = !!currentUser && owner && spot.ownerEmail === currentUser.email.toLowerCase();
  const bookable = !owner || spot.status === 'active';
  const photos = spot.photos;
  const today = todayIst();

  const pay = async () => {
    setPayError(null);
    if (!currentUser) return onLogin();
    if (!quote?.ok) return setPayError(quote?.reason ?? 'Choose a valid time.');
    if (vehicleNumber.replace(/[^a-z0-9]/gi, '').length < 6)
      return setPayError('Enter your vehicle registration number.');
    if (phone.replace(/\D/g, '').length < 10)
      return setPayError('Enter a valid 10-digit mobile number.');
    setPaying(true);
    try {
      const booking = await bookSpot({
        spotId: spot.id,
        vehicleType: vehicle,
        vehicleNumber,
        renterPhone: phone,
        window: input,
      });
      toast('Spot booked! Your address and access code are in My parking.', 'success');
      navigate(`/parking/my?booked=${booking.id}`);
    } catch (e) {
      setPayError(errMsg(e));
      if (e instanceof ParkingApiError) setAvailable(null);
    } finally {
      setPaying(false);
    }
  };

  const busyList = busy.slice(0, 4);

  return (
    <div className="mx-auto max-w-6xl px-4 py-6 md:py-10">
      <button
        type="button"
        onClick={() =>
          navigate(
            `/parking${sp.get('city') ? `?city=${encodeURIComponent(sp.get('city')!)}` : ''}`
          )
        }
        className="mb-4 text-sm font-semibold text-orange-600 hover:underline"
      >
        ← Back to results
      </button>

      {isMine && (
        <div className="mb-5 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-orange-200 bg-orange-50 px-4 py-3 text-sm text-orange-900">
          <span>
            This is your listing{' '}
            <StatusBadge kind="spot" status={(spot as ParkingSpotOwner).status} />
            {(spot as ParkingSpotOwner).rejectionReason && (
              <span className="ml-2">Reason: {(spot as ParkingSpotOwner).rejectionReason}</span>
            )}
          </span>
          <button
            type="button"
            className={ghostBtn}
            onClick={() => navigate(`/parking/list?edit=${spot.id}`)}
          >
            Edit listing
          </button>
        </div>
      )}

      <div className="grid gap-8 lg:grid-cols-[1fr_380px]">
        {/* Left: details */}
        <div>
          <div className="overflow-hidden rounded-2xl bg-gray-100">
            {photos.length ? (
              <img
                src={photos[photoIdx] ?? photos[0]}
                alt={`${spot.title} photo ${photoIdx + 1}`}
                className="aspect-[16/10] w-full object-cover"
              />
            ) : (
              <div
                className="flex aspect-[16/10] items-center justify-center text-6xl font-black text-gray-300"
                aria-hidden
              >
                P
              </div>
            )}
          </div>
          {photos.length > 1 && (
            <div className="mt-3 flex gap-2 overflow-x-auto pb-1">
              {photos.map((p, i) => (
                <button
                  key={p}
                  type="button"
                  onClick={() => setPhotoIdx(i)}
                  aria-label={`Show photo ${i + 1}`}
                  aria-current={i === photoIdx}
                  className={`h-16 w-24 shrink-0 overflow-hidden rounded-lg border-2 ${i === photoIdx ? 'border-orange-500' : 'border-transparent'}`}
                >
                  <img src={p} alt="" className="h-full w-full object-cover" loading="lazy" />
                </button>
              ))}
            </div>
          )}

          <div className="mt-6 flex flex-wrap items-center gap-2">
            <span className="rounded-full bg-gray-100 px-3 py-1 text-xs font-semibold text-gray-700">
              {SPOT_TYPE_LABEL[spot.spotType]}
            </span>
            {spot.verified && (
              <span className="rounded-full bg-emerald-100 px-3 py-1 text-xs font-semibold text-emerald-800">
                Verified by ReRide
              </span>
            )}
            <Stars value={spot.ratingAvg} count={spot.ratingCount} />
          </div>
          <h1 className="mt-3 text-2xl font-extrabold tracking-tight text-gray-900 md:text-3xl">
            {spot.title}
          </h1>
          <p className="mt-1 text-gray-600">
            {[spot.locality, spot.city].filter(Boolean).join(', ')}
            <span className="ml-2 text-sm text-gray-500">· Exact address shared after booking</span>
          </p>
          <a
            href={mapsLink(
              spot.lat,
              spot.lng,
              [spot.locality, spot.city].filter(Boolean).join(', ')
            )}
            target="_blank"
            rel="noopener noreferrer"
            className="mt-1 inline-block text-sm font-semibold text-orange-700 underline"
          >
            View area on Google Maps
          </a>
          {spot.ownerName && (
            <p className="mt-1 text-sm text-gray-500">Hosted by {spot.ownerName}</p>
          )}
          {/* On phones the booking panel sits below the details; give a direct way to reach it. */}
          <a
            href="#book"
            onClick={e => {
              e.preventDefault();
              document.getElementById('book')?.scrollIntoView({ behavior: 'smooth' });
            }}
            className={`${primaryBtn} mt-4 w-full lg:hidden`}
          >
            {spot.hourlyPrice != null ? `From ₹${spot.hourlyPrice}/hr · ` : ''}Check availability
            &amp; book
          </a>

          {spot.description && (
            <p className="mt-5 whitespace-pre-line leading-relaxed text-gray-700">
              {spot.description}
            </p>
          )}

          <section className="mt-8" aria-labelledby="pk-about">
            <h2 id="pk-about" className="text-lg font-bold text-gray-900">
              About this spot
            </h2>
            <dl className="mt-3 grid grid-cols-2 gap-4 text-sm">
              <div>
                <dt className="text-gray-500">Fits</dt>
                <dd className="font-semibold capitalize text-gray-900">
                  {spot.vehicleTypes.join(' & ')}
                </dd>
              </div>
              <div>
                <dt className="text-gray-500">Available</dt>
                <dd className="font-semibold text-gray-900">
                  {spot.availDays.length === 7
                    ? 'Every day'
                    : spot.availDays.map(d => DAY_LABELS[d]).join(', ')}
                  ,{' '}
                  {spot.availStartMin === 0 && spot.availEndMin === 1440
                    ? '24 hours'
                    : `${formatMinuteOfDay(spot.availStartMin)} – ${formatMinuteOfDay(spot.availEndMin % 1440)}`}
                </dd>
              </div>
            </dl>
            {spot.amenities.length > 0 && (
              <ul className="mt-4 flex flex-wrap gap-2">
                {spot.amenities.map(a => (
                  <li
                    key={a}
                    className="rounded-lg border border-gray-200 bg-white px-3 py-1.5 text-sm font-medium text-gray-700"
                  >
                    {AMENITY_LABEL[a]}
                  </li>
                ))}
              </ul>
            )}
          </section>

          {busyList.length > 0 && (
            <section className="mt-8" aria-labelledby="pk-busy">
              <h2 id="pk-busy" className="text-lg font-bold text-gray-900">
                Already booked
              </h2>
              <ul className="mt-2 space-y-1 text-sm text-gray-600">
                {busyList.map(b => (
                  <li key={b.startsAt}>
                    {formatIst(b.startsAt)} → {formatIst(b.endsAt)}
                  </li>
                ))}
              </ul>
            </section>
          )}

          <section className="mt-8" aria-labelledby="pk-reviews">
            <h2 id="pk-reviews" className="text-lg font-bold text-gray-900">
              Reviews
            </h2>
            {reviews.length === 0 ? (
              <p className="mt-2 text-sm text-gray-500">
                No reviews yet. Be the first to park here.
              </p>
            ) : (
              <ul className="mt-3 space-y-4">
                {reviews.map(r => (
                  <li key={r.bookingId} className="rounded-xl border border-gray-200 bg-white p-4">
                    <div className="flex items-center justify-between">
                      <span className="font-semibold text-gray-900">{r.reviewerName}</span>
                      <Stars value={r.rating} count={1} />
                    </div>
                    {r.comment && <p className="mt-1.5 text-sm text-gray-700">{r.comment}</p>}
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>

        {/* Right: booking panel */}
        <aside id="book" className="scroll-mt-20 lg:sticky lg:top-24 lg:self-start">
          <div className="rounded-2xl border border-gray-200 bg-white p-5 shadow-lg">
            <p className="text-sm text-gray-600">
              {spot.hourlyPrice != null && (
                <span>
                  <span className="text-2xl font-extrabold text-gray-900">₹{spot.hourlyPrice}</span>
                  /hr
                </span>
              )}
              {spot.hourlyPrice != null && spot.monthlyPrice != null && (
                <span className="mx-2 text-gray-300">|</span>
              )}
              {spot.monthlyPrice != null && (
                <span>
                  <span className="text-2xl font-extrabold text-gray-900">
                    ₹{spot.monthlyPrice.toLocaleString('en-IN')}
                  </span>
                  /mo
                </span>
              )}
            </p>

            {!bookable ? (
              <p className="mt-4 rounded-lg bg-amber-50 p-3 text-sm text-amber-900">
                This listing is not open for booking yet.
              </p>
            ) : isMine ? (
              <p className="mt-4 rounded-lg bg-gray-50 p-3 text-sm text-gray-700">
                You can&apos;t book your own spot.
              </p>
            ) : (
              <form
                className="mt-4 space-y-4"
                onSubmit={e => {
                  e.preventDefault();
                  void pay();
                }}
              >
                {spot.hourlyPrice != null && spot.monthlyPrice != null && (
                  <div
                    role="group"
                    aria-label="Booking type"
                    className="inline-flex w-full rounded-xl bg-gray-100 p-1"
                  >
                    {(['hourly', 'monthly'] as const).map(m => (
                      <button
                        key={m}
                        type="button"
                        aria-pressed={mode === m}
                        onClick={() => setMode(m)}
                        className={`flex-1 rounded-lg px-3 py-1.5 text-sm font-semibold ${mode === m ? 'bg-white text-orange-600 shadow' : 'text-gray-600'}`}
                      >
                        {m === 'hourly' ? 'Hourly' : 'Monthly'}
                      </button>
                    ))}
                  </div>
                )}

                {mode === 'hourly' ? (
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label htmlFor="bk-date" className={labelCls}>
                        Start date
                      </label>
                      <input
                        id="bk-date"
                        type="date"
                        min={today}
                        value={date}
                        onChange={e => setDate(e.target.value)}
                        className={field}
                        required
                      />
                    </div>
                    <div>
                      <label htmlFor="bk-time" className={labelCls}>
                        Start time
                      </label>
                      <select
                        id="bk-time"
                        value={time}
                        onChange={e => setTime(Number(e.target.value))}
                        className={field}
                      >
                        {TIME_OPTIONS.map(m => (
                          <option key={m} value={m}>
                            {formatMinuteOfDay(m)}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label htmlFor="bk-end-date" className={labelCls}>
                        End date
                      </label>
                      <input
                        id="bk-end-date"
                        type="date"
                        min={date}
                        value={endDate}
                        onChange={e => setEndDate(e.target.value)}
                        className={field}
                        required
                      />
                    </div>
                    <div>
                      <label htmlFor="bk-end-time" className={labelCls}>
                        End time
                      </label>
                      <select
                        id="bk-end-time"
                        value={endTime}
                        onChange={e => setEndTime(Number(e.target.value))}
                        className={field}
                      >
                        {TIME_OPTIONS.map(m => (
                          <option key={m} value={m}>
                            {formatMinuteOfDay(m)}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>
                ) : (
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label htmlFor="bk-start" className={labelCls}>
                        Start date
                      </label>
                      <input
                        id="bk-start"
                        type="date"
                        min={today}
                        value={startDate}
                        onChange={e => setStartDate(e.target.value)}
                        className={field}
                        required
                      />
                    </div>
                    <div>
                      <label htmlFor="bk-months" className={labelCls}>
                        Months
                      </label>
                      <select
                        id="bk-months"
                        value={months}
                        onChange={e => setMonths(Number(e.target.value))}
                        className={field}
                      >
                        {Array.from({ length: PARKING_MAX_MONTHS }, (_, i) => i + 1).map(m => (
                          <option key={m} value={m}>
                            {m}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>
                )}

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label htmlFor="bk-vehicle" className={labelCls}>
                      Vehicle
                    </label>
                    <select
                      id="bk-vehicle"
                      value={vehicle}
                      onChange={e => setVehicle(e.target.value as ParkingVehicleType)}
                      className={`${field} capitalize`}
                    >
                      {spot.vehicleTypes.map(v => (
                        <option key={v} value={v}>
                          {v}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label htmlFor="bk-number" className={labelCls}>
                      Reg. number
                    </label>
                    <input
                      id="bk-number"
                      value={vehicleNumber}
                      onChange={e => setVehicleNumber(e.target.value.toUpperCase())}
                      placeholder="KA01AB1234"
                      maxLength={14}
                      className={field}
                      autoComplete="off"
                    />
                  </div>
                  <div className="col-span-2">
                    <label htmlFor="bk-phone" className={labelCls}>
                      Your mobile number
                    </label>
                    <input
                      id="bk-phone"
                      type="tel"
                      inputMode="numeric"
                      value={phone}
                      onChange={e => setPhone(e.target.value)}
                      placeholder="10-digit mobile"
                      maxLength={14}
                      className={field}
                      autoComplete="tel"
                    />
                    <p className="mt-1 text-xs text-gray-500">
                      Shared with the owner once you book.
                    </p>
                  </div>
                </div>

                <div className="rounded-xl bg-gray-50 p-4 text-sm" aria-live="polite">
                  {quote?.ok ? (
                    <>
                      <div className="flex justify-between text-gray-600">
                        <span>From</span>
                        <span className="font-medium text-gray-900">
                          {formatIst(quote.startsAt.toISOString(), quote.mode === 'hourly')}
                        </span>
                      </div>
                      <div className="mt-1 flex justify-between text-gray-600">
                        <span>Until</span>
                        <span className="font-medium text-gray-900">
                          {formatIst(quote.endsAt.toISOString(), quote.mode === 'hourly')}
                        </span>
                      </div>
                      <div className="mt-3 flex items-baseline justify-between border-t border-gray-200 pt-3">
                        <span className="font-semibold text-gray-900">Total</span>
                        <span className="text-xl font-extrabold text-gray-900">
                          {formatRupees(quote.amountPaise)}
                        </span>
                      </div>
                      <p className="mt-2 text-xs text-gray-500">
                        Taxes and fees included. {describeCancellationPolicy(quote.mode)}
                      </p>
                      {available === false && (
                        <p role="alert" className="mt-2 font-semibold text-red-700">
                          Someone has already booked this time. Try another slot.
                        </p>
                      )}
                    </>
                  ) : (
                    <p className="text-gray-600">{quote?.reason}</p>
                  )}
                </div>

                <ErrorNote message={payError} />

                <button
                  type="submit"
                  className={`${primaryBtn} w-full`}
                  disabled={paying || !quote?.ok || available === false}
                >
                  {paying ? (
                    <>
                      <Spinner className="h-4 w-4 text-white" /> Booking…
                    </>
                  ) : currentUser ? (
                    `Book now · Pay ${quote?.ok ? formatRupees(quote.amountPaise) : ''} at spot`
                  ) : (
                    'Sign in to book'
                  )}
                </button>
                <p className="text-center text-xs text-gray-500">
                  No upfront payment. Pay the owner directly (cash or UPI). Unpaid bookings
                  auto-cancel 1 hour before start.
                </p>
              </form>
            )}
          </div>
        </aside>
      </div>
    </div>
  );
};

export default ParkingSpotDetail;
