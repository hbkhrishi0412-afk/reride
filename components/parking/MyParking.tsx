import React, { useCallback, useEffect, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import type { User } from '../../types';
import type { ParkingBooking, ParkingSpotOwner } from '../../types/parking';
import {
  adminMarkPaid,
  adminPayouts,
  adminReviewSpot,
  adminSpots,
  cancelBooking,
  checkInBooking,
  fetchMyBookings,
  hideBooking,
  fetchMySpots,
  fetchOwnerBookings,
  markBookingPaid,
  reviewBooking,
  setSpotStatus,
} from '../../services/parkingService';
import { formatIst, formatRupees } from '../../utils/parkingPricing';
import {
  EmptyState,
  ErrorNote,
  SPOT_TYPE_LABEL,
  Spinner,
  StatusBadge,
  errMsg,
  field,
  ghostBtn,
  mapsLink,
  primaryBtn,
  useParkingToast,
} from './parkingUi';

interface Props {
  currentUser: User | null;
  onLogin: () => void;
}

type Tab = 'bookings' | 'owner' | 'spots' | 'review' | 'payouts';

/** Loads a list once and exposes reload; shared by every tab. */
function useLoad<T>(fn: () => Promise<T>) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const reload = useCallback(() => {
    fn()
      .then(d => {
        setData(d);
        setError(null);
      })
      .catch(e => setError(errMsg(e)));
    // eslint-disable-next-line react-hooks/exhaustive-deps -- fn is a stable module-level service call
  }, []);
  useEffect(reload, [reload]);
  return { data, error, reload };
}

const windowText = (b: ParkingBooking) =>
  `${formatIst(b.startsAt, b.bookingType === 'hourly')} → ${formatIst(b.endsAt, b.bookingType === 'hourly')}`;

const mapsHref = (b: ParkingBooking) =>
  mapsLink(b.lat, b.lng, [b.addressLine, b.spotCity].filter(Boolean).join(', '));

const Loading: React.FC = () => (
  <div className="flex justify-center py-16">
    <Spinner className="h-7 w-7" />
  </div>
);

// ── Renter: my bookings ─────────────────────────────────────────────────────

const ReviewForm: React.FC<{ id: string; onDone: () => void }> = ({ id, onDone }) => {
  const toast = useParkingToast();
  const [rating, setRating] = useState(5);
  const [comment, setComment] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const send = async () => {
    setBusy(true);
    try {
      await reviewBooking(id, rating, comment);
      toast('Thanks for your review.', 'success');
      onDone();
    } catch (e) {
      setError(errMsg(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="mt-3 rounded-xl bg-gray-50 p-3">
      <div role="radiogroup" aria-label="Rating" className="flex gap-1">
        {[1, 2, 3, 4, 5].map(n => (
          <button
            key={n}
            type="button"
            role="radio"
            aria-checked={rating === n}
            aria-label={`${n} star${n > 1 ? 's' : ''}`}
            onClick={() => setRating(n)}
            className={`text-2xl leading-none ${n <= rating ? 'text-amber-400' : 'text-gray-300'}`}
          >
            ★
          </button>
        ))}
      </div>
      <textarea
        aria-label="Comment"
        rows={2}
        maxLength={500}
        className={`${field} mt-2`}
        placeholder="How was it? (optional)"
        value={comment}
        onChange={e => setComment(e.target.value)}
      />
      <ErrorNote message={error} />
      <button
        type="button"
        className={`${primaryBtn} mt-2 py-2`}
        disabled={busy}
        onClick={() => void send()}
      >
        Submit review
      </button>
    </div>
  );
};

const BookingsTab: React.FC<{ highlight: string | null }> = ({ highlight }) => {
  const navigate = useNavigate();
  const toast = useParkingToast();
  const { data, error, reload } = useLoad(fetchMyBookings);
  const [cancelling, setCancelling] = useState<string | null>(null);
  const [reviewing, setReviewing] = useState<string | null>(null);

  const doHide = async (id: string) => {
    if (!window.confirm('Remove this booking from your list? It stays in ReRide records.')) return;
    try {
      await hideBooking(id);
      toast('Removed from your list.', 'success');
      reload();
    } catch (e) {
      toast(errMsg(e), 'error');
    }
  };

  const doCancel = async (id: string) => {
    try {
      const r = await cancelBooking(id);
      toast('Booking cancelled.', 'success'); // pay-at-spot: ReRide never holds the money, so nothing is refunded here
      if (r.refundStatus === 'failed')
        toast('Your refund needs a manual check. Our team has been notified.', 'info');
    } catch (e) {
      toast(errMsg(e), 'error');
    }
    setCancelling(null);
    reload();
  };

  if (error) return <ErrorNote message={error} />;
  if (!data) return <Loading />;
  const list = data.bookings.filter(b => b.status !== 'expired');
  if (!list.length)
    return (
      <EmptyState
        title="No bookings yet"
        body="Find a safe, nearby spot and book it in under a minute."
        action={
          <button className={primaryBtn} onClick={() => navigate('/parking')}>
            Find parking
          </button>
        }
      />
    );

  return (
    <ul className="space-y-4">
      {list.map(b => {
        const live =
          b.status === 'pending_payment' || b.status === 'confirmed' || b.status === 'checked_in';
        const unpaid = b.status === 'pending_payment';
        return (
          <li
            key={b.id}
            className={`rounded-2xl border bg-white p-5 shadow-sm ${highlight === b.id ? 'border-orange-400 ring-2 ring-orange-200' : 'border-gray-200'}`}
          >
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div>
                <button
                  type="button"
                  onClick={() => navigate(`/parking/spot/${b.spotId}`)}
                  className="text-left text-lg font-bold text-gray-900 hover:text-orange-600"
                >
                  {b.spotTitle || 'Parking spot'}
                </button>
                <p className="text-sm text-gray-600">
                  {[b.spotLocality, b.spotCity].filter(Boolean).join(', ')}
                </p>
              </div>
              <StatusBadge kind="booking" status={b.status} />
            </div>
            <p className="mt-2 text-sm text-gray-800">{windowText(b)}</p>
            <p className="text-sm text-gray-600">
              {b.vehicleNumber} · {formatRupees(b.amountPaise)}
            </p>

            {unpaid && (
              <div className="mt-3 rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-sm text-amber-900">
                Pay <span className="font-semibold">{formatRupees(b.amountPaise)}</span> directly to
                the owner (cash or UPI).
                {b.holdExpiresAt && (
                  <>
                    {' '}
                    Ask the owner to confirm payment by{' '}
                    <span className="font-semibold">{formatIst(b.holdExpiresAt)}</span> or this
                    booking will auto-cancel.
                  </>
                )}
              </div>
            )}

            {live && (
              <div className="mt-4 rounded-xl border border-emerald-200 bg-emerald-50 p-4">
                <p className="text-xs font-semibold uppercase tracking-wide text-emerald-800">
                  Your access code
                </p>
                <p
                  className="mt-1 font-mono text-3xl font-extrabold tracking-[0.3em] text-emerald-900"
                  aria-label={`Access code ${b.accessCode?.split('').join(' ')}`}
                >
                  {b.accessCode}
                </p>
                <p className="mt-1 text-xs text-emerald-900/80">
                  Show this to the owner or guard when you arrive.
                </p>
                {b.addressLine && (
                  <p className="mt-3 text-sm text-gray-900">
                    <span className="font-semibold">Address:</span> {b.addressLine}{' '}
                    <a
                      className="font-semibold text-orange-700 underline"
                      href={mapsHref(b)}
                      target="_blank"
                      rel="noopener noreferrer"
                    >
                      Open in Google Maps
                    </a>
                  </p>
                )}
                {b.accessInstructions && (
                  <p className="mt-1 text-sm text-gray-900">
                    <span className="font-semibold">Access:</span> {b.accessInstructions}
                  </p>
                )}
                {b.ownerPhone && (
                  <p className="mt-1 text-sm">
                    <span className="font-semibold">Owner:</span>{' '}
                    <a className="text-orange-700 underline" href={`tel:${b.ownerPhone}`}>
                      {b.ownerPhone}
                    </a>
                  </p>
                )}
              </div>
            )}
            {b.status === 'cancelled' && b.refundPaise > 0 && (
              <p className="mt-2 text-sm text-gray-600">Refunded {formatRupees(b.refundPaise)}</p>
            )}

            <div className="mt-4 flex flex-wrap gap-2">
              {(b.status === 'pending_payment' || b.status === 'confirmed') &&
                cancelling !== b.id && (
                  <button type="button" className={ghostBtn} onClick={() => setCancelling(b.id)}>
                    Cancel booking
                  </button>
                )}
              {b.status === 'completed' && !b.reviewed && reviewing !== b.id && (
                <button type="button" className={ghostBtn} onClick={() => setReviewing(b.id)}>
                  Leave a review
                </button>
              )}
              {(b.status === 'cancelled' || b.status === 'completed') && (
                <button type="button" className={ghostBtn} onClick={() => void doHide(b.id)}>
                  Remove
                </button>
              )}
            </div>
            {cancelling === b.id && (
              <div className="mt-3 rounded-xl bg-amber-50 p-3 text-sm text-amber-900">
                <p>
                  {unpaid
                    ? 'Cancel this unpaid booking? No charge was taken.'
                    : 'Cancel this booking? If you already paid the owner in cash, settle any refund with them directly.'}
                </p>
                <div className="mt-2 flex gap-2">
                  <button
                    type="button"
                    className={`${primaryBtn} py-2`}
                    onClick={() => void doCancel(b.id)}
                  >
                    Yes, cancel
                  </button>
                  <button type="button" className={ghostBtn} onClick={() => setCancelling(null)}>
                    Keep booking
                  </button>
                </div>
              </div>
            )}
            {reviewing === b.id && (
              <ReviewForm
                id={b.id}
                onDone={() => {
                  setReviewing(null);
                  reload();
                }}
              />
            )}
          </li>
        );
      })}
    </ul>
  );
};

// ── Owner: bookings on my spots ─────────────────────────────────────────────

const OwnerRow: React.FC<{ b: ParkingBooking; onChange: () => void }> = ({ b, onChange }) => {
  const toast = useParkingToast();
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const run = async (fn: () => Promise<unknown>, ok: string) => {
    setBusy(true);
    try {
      await fn();
      toast(ok, 'success');
      onChange();
    } catch (e) {
      toast(errMsg(e), 'error');
    } finally {
      setBusy(false);
    }
  };
  return (
    <li className="rounded-2xl border border-gray-200 bg-white p-5 shadow-sm">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <p className="font-bold text-gray-900">{b.spotTitle || 'Parking spot'}</p>
        <StatusBadge kind="booking" status={b.status} />
      </div>
      <p className="mt-1 text-sm text-gray-800">{windowText(b)}</p>
      <p className="text-sm text-gray-600">
        {b.vehicleType} {b.vehicleNumber} ·{' '}
        {b.status === 'pending_payment'
          ? `Collect ${formatRupees(b.amountPaise)} at spot`
          : `You earn ${formatRupees(b.ownerPayoutPaise)}`}
        {b.payoutStatus === 'paid'
          ? ' (paid)'
          : b.payoutStatus === 'pending'
            ? ' (payout pending)'
            : ''}
      </p>
      {b.renterPhone && (
        <p className="mt-1 text-sm">
          Renter:{' '}
          <a className="text-orange-700 underline" href={`tel:${b.renterPhone}`}>
            {b.renterPhone}
          </a>
        </p>
      )}
      {(b.status === 'cancelled' || b.status === 'completed') && (
        <div className="mt-4">
          <button
            type="button"
            className={ghostBtn}
            disabled={busy}
            onClick={() => {
              if (
                window.confirm('Remove this booking from your list? Your payout records are kept.')
              )
                void run(() => hideBooking(b.id), 'Removed from your list.');
            }}
          >
            Remove
          </button>
        </div>
      )}
      {b.status === 'pending_payment' && (
        <div className="mt-4 space-y-2">
          {b.holdExpiresAt && (
            <p className="text-xs text-amber-800">
              Auto-cancels if unpaid by {formatIst(b.holdExpiresAt)}.
            </p>
          )}
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              className={`${primaryBtn} py-2.5`}
              disabled={busy}
              onClick={() => void run(() => markBookingPaid(b.id), 'Payment confirmed.')}
            >
              Payment received
            </button>
            <button
              type="button"
              className={ghostBtn}
              disabled={busy}
              onClick={() => {
                if (window.confirm('Cancel this unpaid booking?'))
                  void run(() => cancelBooking(b.id), 'Booking cancelled.');
              }}
            >
              Cancel
            </button>
          </div>
        </div>
      )}
      {b.status === 'confirmed' && (
        <div className="mt-4 space-y-2">
          <div className="flex flex-wrap items-end gap-2">
            <div>
              <label
                htmlFor={`code-${b.id}`}
                className="mb-1 block text-xs font-semibold text-gray-700"
              >
                Renter&apos;s access code
              </label>
              <input
                id={`code-${b.id}`}
                inputMode="numeric"
                maxLength={6}
                className={`${field} w-36 font-mono tracking-widest`}
                value={code}
                onChange={e => setCode(e.target.value.replace(/\D/g, ''))}
                placeholder="000000"
              />
            </div>
            <button
              type="button"
              className={`${primaryBtn} py-2.5`}
              disabled={busy || code.length < 4}
              onClick={() => void run(() => checkInBooking(b.id, code), 'Checked in.')}
            >
              Check in
            </button>
            <button
              type="button"
              className={ghostBtn}
              disabled={busy}
              onClick={() => {
                if (
                  window.confirm(
                    'Cancel this booking? ReRide does not hold any money for it. If the renter already paid you in cash, return it to them directly.'
                  )
                )
                  void run(() => cancelBooking(b.id), 'Booking cancelled.');
              }}
            >
              Cancel
            </button>
          </div>
        </div>
      )}
    </li>
  );
};

const OwnerTab: React.FC = () => {
  const { data, error, reload } = useLoad(fetchOwnerBookings);
  if (error) return <ErrorNote message={error} />;
  if (!data) return <Loading />;
  const live = data.bookings.filter(b => b.status !== 'expired');
  return (
    <>
      <div className="mb-5 grid grid-cols-2 gap-3">
        <div className="rounded-2xl bg-orange-50 p-4">
          <p className="text-xs font-semibold text-orange-800">Payout pending</p>
          <p className="text-2xl font-extrabold text-gray-900">
            {formatRupees(data.summary.pendingPayoutPaise)}
          </p>
        </div>
        <div className="rounded-2xl bg-emerald-50 p-4">
          <p className="text-xs font-semibold text-emerald-800">Paid out</p>
          <p className="text-2xl font-extrabold text-gray-900">
            {formatRupees(data.summary.paidPaise)}
          </p>
        </div>
      </div>
      {live.length ? (
        <ul className="space-y-4">
          {live.map(b => (
            <OwnerRow key={b.id} b={b} onChange={reload} />
          ))}
        </ul>
      ) : (
        <EmptyState
          title="No bookings on your spots yet"
          body="Once a renter books, you will see their vehicle and contact details here."
        />
      )}
    </>
  );
};

// ── Owner: my spots ─────────────────────────────────────────────────────────

const SpotsTab: React.FC = () => {
  const navigate = useNavigate();
  const toast = useParkingToast();
  const { data, error, reload } = useLoad(fetchMySpots);
  if (error) return <ErrorNote message={error} />;
  if (!data) return <Loading />;
  if (!data.spots.length)
    return (
      <EmptyState
        title="You haven't listed a spot"
        body="Turn an empty parking slot into monthly income. Free to list."
        action={
          <button className={primaryBtn} onClick={() => navigate('/parking/list')}>
            List a spot
          </button>
        }
      />
    );
  const toggle = async (s: ParkingSpotOwner) => {
    try {
      await setSpotStatus(s.id, s.status === 'active' ? 'paused' : 'active');
      reload();
    } catch (e) {
      toast(errMsg(e), 'error');
    }
  };
  return (
    <ul className="space-y-4">
      {data.spots.map(s => (
        <li
          key={s.id}
          className="flex flex-col gap-4 rounded-2xl border border-gray-200 bg-white p-4 shadow-sm sm:flex-row"
        >
          {s.photos[0] ? (
            <img src={s.photos[0]} alt="" className="h-28 w-full rounded-xl object-cover sm:w-40" />
          ) : (
            <div className="h-28 w-full rounded-xl bg-gray-100 sm:w-40" />
          )}
          <div className="flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <p className="font-bold text-gray-900">{s.title}</p>
              <StatusBadge kind="spot" status={s.status} />
            </div>
            <p className="text-sm text-gray-600">
              {SPOT_TYPE_LABEL[s.spotType]} · {[s.locality, s.city].filter(Boolean).join(', ')}
            </p>
            <p className="text-sm text-gray-600">
              {[
                s.hourlyPrice != null ? `₹${s.hourlyPrice}/hr` : null,
                s.monthlyPrice != null ? `₹${s.monthlyPrice.toLocaleString('en-IN')}/mo` : null,
              ]
                .filter(Boolean)
                .join(' · ')}
            </p>
            {s.status === 'pending_review' && (
              <p className="mt-1 text-xs text-amber-800">
                Waiting for admin approval — hidden from search until approved.
              </p>
            )}
            {s.status === 'rejected' && s.rejectionReason && (
              <p className="mt-1 text-sm text-red-700">Reason: {s.rejectionReason}</p>
            )}
            <div className="mt-3 flex flex-wrap gap-2">
              <button
                type="button"
                className={ghostBtn}
                onClick={() => navigate(`/parking/spot/${s.id}`)}
              >
                View
              </button>
              <button
                type="button"
                className={ghostBtn}
                onClick={() => navigate(`/parking/list?edit=${s.id}`)}
              >
                Edit
              </button>
              {(s.status === 'active' || s.status === 'paused') && (
                <button type="button" className={ghostBtn} onClick={() => void toggle(s)}>
                  {s.status === 'active' ? 'Pause' : 'Resume'}
                </button>
              )}
            </div>
          </div>
        </li>
      ))}
    </ul>
  );
};

// ── Admin ───────────────────────────────────────────────────────────────────

export const ReviewTab: React.FC = () => {
  const toast = useParkingToast();
  const { data, error, reload } = useLoad(adminSpots);
  const [reasons, setReasons] = useState<Record<string, string>>({});
  if (error) return <ErrorNote message={error} />;
  if (!data) return <Loading />;
  if (!data.spots.length)
    return <EmptyState title="Nothing to review" body="New and edited listings show up here." />;
  const decide = async (id: string, decision: 'approve' | 'reject') => {
    if (decision === 'reject' && !(reasons[id] || '').trim())
      return toast('Add a reason so the owner knows what to fix.', 'error');
    try {
      await adminReviewSpot(id, decision, reasons[id] || '');
      toast(decision === 'approve' ? 'Approved and live.' : 'Rejected.', 'success');
      reload();
    } catch (e) {
      toast(errMsg(e), 'error');
    }
  };
  return (
    <ul className="space-y-4">
      {data.spots.map(s => (
        <li key={s.id} className="rounded-2xl border border-gray-200 bg-white p-5 shadow-sm">
          <p className="font-bold text-gray-900">{s.title}</p>
          <p className="text-sm text-gray-600">
            {SPOT_TYPE_LABEL[s.spotType]} · {s.ownerEmail} · {s.ownerPhone}
          </p>
          <p className="mt-1 text-sm text-gray-800">
            {s.addressLine}, {s.locality}, {s.city} {s.pincode}
          </p>
          <div className="mt-3 flex flex-wrap gap-2">
            {s.photos.map(p => (
              <a key={p} href={p} target="_blank" rel="noreferrer">
                <img src={p} alt="Spot" className="h-20 w-28 rounded-lg object-cover" />
              </a>
            ))}
            {s.proofUrl ? (
              <a
                href={s.proofUrl}
                target="_blank"
                rel="noreferrer"
                className="flex h-20 items-center rounded-lg border-2 border-dashed border-orange-300 px-3 text-sm font-semibold text-orange-700"
              >
                View proof document
              </a>
            ) : (
              <span className="flex h-20 items-center text-sm text-gray-500">
                No proof uploaded
              </span>
            )}
          </div>
          <input
            aria-label="Rejection reason"
            className={`${field} mt-3`}
            placeholder="Reason (required to reject)"
            value={reasons[s.id] || ''}
            onChange={e => setReasons(r => ({ ...r, [s.id]: e.target.value }))}
          />
          <div className="mt-3 flex gap-2">
            <button
              type="button"
              className={primaryBtn}
              onClick={() => void decide(s.id, 'approve')}
            >
              Approve
            </button>
            <button type="button" className={ghostBtn} onClick={() => void decide(s.id, 'reject')}>
              Reject
            </button>
          </div>
        </li>
      ))}
    </ul>
  );
};

const PayoutsTab: React.FC = () => {
  const toast = useParkingToast();
  const { data, error, reload } = useLoad(adminPayouts);
  if (error) return <ErrorNote message={error} />;
  if (!data) return <Loading />;
  if (!data.bookings.length)
    return (
      <EmptyState
        title="No payouts due"
        body="Completed bookings appear here once they are ready to pay out."
      />
    );
  const byOwner = new Map<string, ParkingBooking[]>();
  data.bookings.forEach(b => byOwner.set(b.ownerEmail, [...(byOwner.get(b.ownerEmail) ?? []), b]));
  const pay = async (ids: string[]) => {
    try {
      await adminMarkPaid(ids);
      toast('Marked as paid.', 'success');
      reload();
    } catch (e) {
      toast(errMsg(e), 'error');
    }
  };
  return (
    <ul className="space-y-4">
      {[...byOwner].map(([email, list]) => (
        <li key={email} className="rounded-2xl border border-gray-200 bg-white p-5 shadow-sm">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <p className="font-bold text-gray-900">{email}</p>
              <p className="text-sm text-gray-600">
                {list.length} booking{list.length > 1 ? 's' : ''}
                {list[0].ownerPhone ? ` · ${list[0].ownerPhone}` : ''}
              </p>
            </div>
            <div className="text-right">
              <p className="text-xl font-extrabold text-gray-900">
                {formatRupees(list.reduce((n, b) => n + b.ownerPayoutPaise, 0))}
              </p>
              <button
                type="button"
                className={`${primaryBtn} mt-1 py-2`}
                onClick={() => void pay(list.map(b => b.id))}
              >
                Mark paid
              </button>
            </div>
          </div>
        </li>
      ))}
    </ul>
  );
};

// ── Shell ───────────────────────────────────────────────────────────────────

const MyParking: React.FC<Props> = ({ currentUser, onLogin }) => {
  const navigate = useNavigate();
  const [sp, setSp] = useSearchParams();
  if (!currentUser) {
    return (
      <div className="mx-auto max-w-xl px-4 py-16">
        <EmptyState
          title="Sign in to see your parking"
          body="Your bookings, access codes and listings live here."
          action={
            <button type="button" className={primaryBtn} onClick={onLogin}>
              Sign in
            </button>
          }
        />
      </div>
    );
  }
  const isAdmin = currentUser.role === 'admin';
  const tabs: Array<[Tab, string]> = [
    ['bookings', 'My bookings'],
    ['spots', 'My spots'],
    ['owner', 'Spot bookings'],
    ...(isAdmin
      ? ([
          ['review', 'Review queue'],
          ['payouts', 'Payouts'],
        ] as Array<[Tab, string]>)
      : []),
  ];
  const requested = sp.get('tab') as Tab | null;
  const tab: Tab = tabs.some(([t]) => t === requested) ? requested! : 'bookings';

  return (
    <div className="mx-auto max-w-3xl px-4 py-6 md:py-10">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-extrabold tracking-tight text-gray-900 md:text-3xl">
          My parking
        </h1>
        <div className="flex gap-2">
          <button type="button" className={ghostBtn} onClick={() => navigate('/parking')}>
            Find parking
          </button>
          <button type="button" className={primaryBtn} onClick={() => navigate('/parking/list')}>
            List a spot
          </button>
        </div>
      </div>
      {sp.get('booked') && tab === 'bookings' && (
        <div
          role="status"
          className="mt-4 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm font-medium text-emerald-900"
        >
          Spot booked! Pay the owner directly (cash or UPI) and show the access code below when you
          arrive.
        </div>
      )}
      <div
        role="tablist"
        aria-label="Parking sections"
        className="mt-6 flex gap-1 overflow-x-auto border-b border-gray-200"
      >
        {tabs.map(([t, label]) => (
          <button
            key={t}
            role="tab"
            type="button"
            aria-selected={tab === t}
            onClick={() => setSp({ tab: t }, { replace: true })}
            className={`whitespace-nowrap border-b-2 px-4 py-2.5 text-sm font-semibold ${tab === t ? 'border-orange-500 text-orange-600' : 'border-transparent text-gray-600 hover:text-gray-900'}`}
          >
            {label}
          </button>
        ))}
      </div>
      <div className="mt-6" role="tabpanel">
        {tab === 'bookings' && <BookingsTab highlight={sp.get('booked')} />}
        {tab === 'spots' && <SpotsTab />}
        {tab === 'owner' && <OwnerTab />}
        {tab === 'review' && <ReviewTab />}
        {tab === 'payouts' && <PayoutsTab />}
      </div>
    </div>
  );
};

export default MyParking;
