/** Client for /api/parking plus the Razorpay checkout step for a booking. */
import { authenticatedFetch, handleApiResponse } from '../utils/authenticatedFetch.js';
import { loadRazorpayCheckoutScript } from './razorpayPlanPayment.js';
import { uploadImage } from './imageUploadService.js';
import type {
  ParkingBooking,
  ParkingReview,
  ParkingSpotOwner,
  ParkingSpotPublic,
  ParkingVehicleType,
} from '../types/parking.js';
import type { QuoteInput } from '../utils/parkingPricing.js';

export class ParkingApiError extends Error {}

type Params = Record<string, string | number | undefined | null>;

function qs(params: Params): string {
  const sp = new URLSearchParams();
  for (const [k, v] of Object.entries(params))
    if (v !== undefined && v !== null && v !== '') sp.set(k, String(v));
  return sp.toString();
}

async function call<T>(action: string, opts: { query?: Params; body?: unknown } = {}): Promise<T> {
  const url = `/api/parking?${qs({ action, ...opts.query })}`;
  const res = await authenticatedFetch(
    url,
    opts.body === undefined ? {} : { method: 'POST', body: JSON.stringify(opts.body) }
  );
  const out = await handleApiResponse<T>(res);
  if (!out.success || out.data === undefined)
    throw new ParkingApiError(out.reason || out.error || 'Something went wrong. Please try again.');
  return out.data;
}

/** Quote query params shared by search / quote endpoints. */
export function quoteParams(input: QuoteInput): Params {
  return input.mode === 'hourly'
    ? { mode: 'hourly', start: input.start.toISOString(), end: input.end.toISOString() }
    : { mode: 'monthly', startDate: input.startDate, months: input.months };
}

export interface SearchFilters {
  city?: string;
  q?: string;
  vehicle?: ParkingVehicleType | '';
  spotType?: string;
  maxPrice?: number;
  amenities?: string[];
  window?: QuoteInput | null;
  mode?: 'hourly' | 'monthly' | '';
  /** Only spots within radiusKm of this point, nearest first. */
  near?: { lat: number; lng: number; radiusKm: number };
}

export type ParkingSearchHit = ParkingSpotPublic & {
  quote: { amountPaise: number; units: number } | null;
  distanceKm?: number | null;
};

export const searchSpots = (f: SearchFilters) =>
  call<{ spots: ParkingSearchHit[] }>('search', {
    query: {
      city: f.city,
      q: f.q,
      vehicle: f.vehicle,
      spotType: f.spotType,
      maxPrice: f.maxPrice,
      lat: f.near?.lat,
      lng: f.near?.lng,
      radiusKm: f.near?.radiusKm,
      amenities: f.amenities?.join(','),
      ...(f.window ? quoteParams(f.window) : { mode: f.mode }),
    },
  });

export const getSpot = (id: string) =>
  call<{
    spot: ParkingSpotPublic | ParkingSpotOwner;
    busy: Array<{ startsAt: string; endsAt: string }>;
    reviews: ParkingReview[];
  }>('spot', {
    query: { id },
  });

export const getQuote = (id: string, input: QuoteInput) =>
  call<{
    available: boolean;
    quote: {
      mode: 'hourly' | 'monthly';
      startsAt: string;
      endsAt: string;
      units: number;
      amountPaise: number;
    };
    cancellationPolicy: string;
  }>('quote', { query: { id, ...quoteParams(input) } });

export const fetchMySpots = () => call<{ spots: ParkingSpotOwner[] }>('my-spots');
export const fetchMyBookings = () => call<{ bookings: ParkingBooking[] }>('my-bookings');
export const fetchOwnerBookings = () =>
  call<{ bookings: ParkingBooking[]; summary: { pendingPayoutPaise: number; paidPaise: number } }>(
    'owner-bookings'
  );

export type SpotPayload = Partial<
  Omit<ParkingSpotOwner, 'id' | 'status' | 'ownerEmail' | 'createdAt'>
> & {
  id?: string;
  state?: string;
  ownerConfirmedPermission?: boolean;
};
export const createSpot = (spot: SpotPayload) =>
  call<{ spot: ParkingSpotOwner }>('create-spot', { body: spot });
export const updateSpot = (spot: SpotPayload & { id: string }) =>
  call<{ spot: ParkingSpotOwner }>('update-spot', { body: spot });
export const setSpotStatus = (id: string, status: 'active' | 'paused') =>
  call<{ status: string }>('set-status', { body: { id, status } });

export const cancelBooking = (bookingId: string) =>
  call<{ refundPaise: number; refundStatus: 'none' | 'processed' | 'failed'; refundDue: number }>(
    'cancel',
    { body: { bookingId } }
  );
export const hideBooking = (bookingId: string) =>
  call<object>('hide-booking', { body: { bookingId } });
export const markBookingPaid = (bookingId: string) =>
  call<object>('mark-paid', { body: { bookingId } });
export const checkInBooking = (bookingId: string, code: string) =>
  call<object>('check-in', { body: { bookingId, code } });
export const reviewBooking = (bookingId: string, rating: number, comment: string) =>
  call<object>('review', { body: { bookingId, rating, comment } });

export const adminSpots = (status = 'pending_review') =>
  call<{ spots: ParkingSpotOwner[] }>('admin-spots', { query: { status } });
export const adminReviewSpot = (id: string, decision: 'approve' | 'reject', reason = '') =>
  call<object>('admin-review-spot', { body: { id, decision, reason } });
export const adminPayouts = () => call<{ bookings: ParkingBooking[] }>('admin-payouts');
export const adminMarkPaid = (bookingIds: string[]) =>
  call<{ updated: number }>('admin-mark-paid', { body: { bookingIds } });

export interface BookPayload {
  spotId: string;
  vehicleType: ParkingVehicleType;
  vehicleNumber: string;
  renterPhone: string;
  window: QuoteInput;
}

/** Reserves the spot immediately (pay-at-spot). Unpaid bookings auto-expire 1 hour before start. */
export async function bookSpot(payload: BookPayload): Promise<ParkingBooking> {
  const { spotId, vehicleType, vehicleNumber, renterPhone, window: w } = payload;
  const { booking } = await call<{ booking: ParkingBooking }>('book', {
    body: { spotId, vehicleType, vehicleNumber, renterPhone, ...quoteParams(w) },
  });
  return booking;
}

/** Creates the booking hold, opens Razorpay, and confirms the payment on the server. */
export async function bookAndPay(
  payload: BookPayload,
  user: { email: string; name?: string },
  description: string
): Promise<ParkingBooking> {
  const { spotId, vehicleType, vehicleNumber, renterPhone, window: w } = payload;
  const { booking, order } = await call<{
    booking: ParkingBooking;
    order: { orderId: string; keyId: string; amount: number; currency: string };
  }>('book', { body: { spotId, vehicleType, vehicleNumber, renterPhone, ...quoteParams(w) } });

  const loaded = await loadRazorpayCheckoutScript();
  if (!loaded || !window.Razorpay)
    throw new ParkingApiError('Could not load the payment gateway. Please try again.');
  const keyFromEnv = import.meta.env?.VITE_RAZORPAY_KEY_ID
    ? String(import.meta.env.VITE_RAZORPAY_KEY_ID).trim()
    : '';

  return new Promise<ParkingBooking>((resolve, reject) => {
    const rzp = new window.Razorpay!({
      key: keyFromEnv || order.keyId,
      amount: order.amount,
      currency: order.currency,
      name: 'ReRide Parking',
      description,
      order_id: order.orderId,
      prefill: {
        email: user.email,
        name: user.name || user.email.split('@')[0],
        contact: renterPhone,
      },
      handler: (r: {
        razorpay_payment_id: string;
        razorpay_order_id: string;
        razorpay_signature: string;
      }) => {
        call<{ booking: ParkingBooking }>('confirm-payment', {
          body: { bookingId: booking.id, ...r },
        })
          .then(out => resolve(out.booking))
          .catch(reject);
      },
      modal: {
        ondismiss: () =>
          reject(new ParkingApiError('Payment cancelled. Your slot is held for a few minutes.')),
      },
    });
    rzp.open();
  });
}

/** Uploads one photo and returns its public URL. */
export async function uploadParkingPhoto(file: File, email: string): Promise<string> {
  const r = await uploadImage(file, 'vehicles', email);
  if (!r.success || !r.url)
    throw new ParkingApiError(r.error || 'Photo upload failed. Try a smaller image.');
  return r.url;
}

/** Forward-geocode a free-text address (rate-limited server proxy over OpenStreetMap). */
export async function geocodeAddress(query: string): Promise<
  Array<{
    displayName: string;
    city: string;
    state: string;
    locality?: string;
    postcode?: string;
    lat: number;
    lon: number;
  }>
> {
  const res = await authenticatedFetch(`/api/geocode/search?${qs({ q: query })}`);
  const out = await handleApiResponse<{
    results: Array<{
      displayName: string;
      city: string;
      state: string;
      locality?: string;
      postcode?: string;
      lat: number;
      lon: number;
    }>;
  }>(res);
  if (!out.success) throw new ParkingApiError(out.reason || 'Location search failed.');
  return out.data?.results ?? [];
}
