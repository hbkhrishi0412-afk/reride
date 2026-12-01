/**
 * Parking spot sharing API — /api/parking?action=...
 *
 * Public:  search, spot, quote
 * Signed-in: my-spots, my-bookings, owner-bookings, create-spot, update-spot, set-status,
 *            book, confirm-payment, cancel, check-in, review
 * Admin:   admin-spots, admin-review-spot, admin-payouts, admin-mark-paid
 *
 * Pricing and availability are always recomputed here from utils/parkingPricing.ts; the database
 * exclusion constraint on parking_bookings is the final guard against double booking.
 */
import { randomInt } from 'crypto';
import type { VercelRequest, VercelResponse } from '@vercel/node';
import {
  USE_SUPABASE,
  calculateDistance,
  getSupabaseAdminClient,
  supabaseUserService,
  authenticateRequestDual,
  sanitizeString,
  type HandlerOptions,
} from '../handler-shared.js';
import { insertAppNotifications } from '../insert-app-notification.js';
import {
  PARKING_SERVICE_CITY_VALUES,
  serviceCityDbValues,
  serviceCityFor,
} from '../../utils/parkingAreas.js';
import { refundRazorpayPayment, verifyRazorpayPayment } from '../../lib/razorpay.js';
import {
  coarsenCoordinate,
  describeCancellationPolicy,
  quoteBooking,
  refundForCancellation,
  type PricingSpot,
  type QuoteInput,
} from '../../utils/parkingPricing.js';
import {
  PARKING_AMENITIES,
  PARKING_SPOT_TYPES,
  PARKING_VEHICLE_TYPES,
  type ParkingBooking,
  type ParkingSpotOwner,
  type ParkingSpotPublic,
} from '../../types/parking.js';

type Row = Record<string, any>;
type Supabase = ReturnType<typeof getSupabaseAdminClient>;
interface Actor {
  email: string;
  name: string;
  role: string;
}

const MAX_SPOTS_PER_OWNER = 5;
// ponytail: urban road distance averages ~1.4x straight-line Haversine; upgrade path is a routing/distance-matrix API if exact turn-by-turn road km is needed.
const ROAD_DETOUR_FACTOR = 1.4;
const MAX_OPEN_HOLDS_PER_RENTER = 3;
const LIVE_STATUSES = ['pending_payment', 'confirmed', 'checked_in'];
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const send = (res: VercelResponse, status: number, body: Row) => res.status(status).json(body);
const fail = (res: VercelResponse, status: number, reason: string) => {
  if (status >= 500) console.error('parking 5xx:', reason); // never leak raw DB errors to the client
  return send(res, status, {
    success: false,
    reason:
      status >= 500 ? 'Parking is temporarily unavailable. Please try again shortly.' : reason,
  });
};

// ── Small helpers ───────────────────────────────────────────────────────────

function normalizePhone(v: unknown): string | null {
  let d = String(v ?? '').replace(/\D/g, '');
  if (d.length === 12 && d.startsWith('91')) d = d.slice(2);
  if (d.length === 11 && d.startsWith('0')) d = d.slice(1);
  return /^[6-9]\d{9}$/.test(d) ? d : null;
}

function normalizeVehicleNumber(v: unknown): string | null {
  const n = String(v ?? '')
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '');
  return /^[A-Z0-9]{6,12}$/.test(n) ? n : null;
}

function httpsUrls(v: unknown, max: number): string[] {
  return (Array.isArray(v) ? v : [])
    .map(u => String(u))
    .filter(u => /^https:\/\/\S+$/.test(u) && u.length <= 600)
    .slice(0, max);
}

/** null when blank, NaN when junk — callers must reject NaN. */
const numOrNull = (v: unknown): number | null =>
  v === null || v === undefined || v === '' ? null : Number(v);
const intOrNull = numOrNull;

/** Escape LIKE wildcards so user input cannot widen an ilike match. */
const escapeLike = (s: string) => s.replace(/[\\%_]/g, '\\$&');

async function clean(v: unknown, max: number): Promise<string> {
  return (await sanitizeString(String(v ?? ''))).trim().slice(0, max);
}

async function getActor(req: VercelRequest): Promise<Actor | null> {
  const auth = await authenticateRequestDual(req);
  if (!auth.isValid || !auth.user?.email) return null;
  const email = auth.user.email.toLowerCase().trim();
  const user = await supabaseUserService.findByEmail(email);
  return { email, name: user?.name || email.split('@')[0], role: user?.role ?? auth.user.role };
}

async function notify(email: string, title: string, message: string, meta: Row = {}) {
  try {
    await insertAppNotifications([
      {
        recipientEmail: email,
        type: 'general',
        title,
        message,
        metadata: { parking: true, ...meta },
      },
    ]);
  } catch (e) {
    console.error('parking notify failed:', e instanceof Error ? e.message : e);
  }
}

async function notifyAdmins(supabase: Supabase, title: string, message: string, meta: Row = {}) {
  const { data } = await supabase.from('users').select('email').eq('role', 'admin').limit(10);
  await Promise.all((data || []).map((u: Row) => notify(String(u.email), title, message, meta)));
}

/** First names only: public pages should not expose a full name. */
async function ownerFirstNames(supabase: Supabase, emails: string[]): Promise<Map<string, string>> {
  const map = new Map<string, string>();
  const unique = [...new Set(emails)];
  if (!unique.length) return map;
  const { data } = await supabase.from('users').select('email, name').in('email', unique);
  for (const u of data || [])
    map.set(
      String(u.email).toLowerCase(),
      String(u.name || '')
        .trim()
        .split(/\s+/)[0] || 'Owner'
    );
  return map;
}

function pricingSpot(r: Row): PricingSpot {
  return {
    hourlyPrice: r.hourly_price,
    monthlyPrice: r.monthly_price,
    availDays: (r.avail_days || []).map(Number),
    availStartMin: Number(r.avail_start_min),
    availEndMin: Number(r.avail_end_min),
  };
}

// ── Mappers (DB row → API shape) ────────────────────────────────────────────

function mapPublicSpot(r: Row, ownerName?: string): ParkingSpotPublic {
  return {
    id: r.id,
    title: r.title,
    description: r.description || '',
    spotType: r.spot_type,
    vehicleTypes: r.vehicle_types || [],
    locality: r.locality || '',
    city: r.city,
    lat: coarsenCoordinate(r.lat),
    lng: coarsenCoordinate(r.lng),
    photos: r.photos || [],
    amenities: r.amenities || [],
    hourlyPrice: r.hourly_price ?? null,
    monthlyPrice: r.monthly_price ?? null,
    availDays: (r.avail_days || []).map(Number),
    availStartMin: Number(r.avail_start_min),
    availEndMin: Number(r.avail_end_min),
    verified: !!r.verified,
    ratingAvg: Number(r.rating_avg) || 0,
    ratingCount: Number(r.rating_count) || 0,
    ownerName,
  };
}

function mapOwnerSpot(r: Row): ParkingSpotOwner {
  return {
    ...mapPublicSpot(r),
    lat: r.lat ?? null,
    lng: r.lng ?? null,
    ownerEmail: r.owner_email,
    addressLine: r.address_line,
    pincode: r.pincode || '',
    accessInstructions: r.access_instructions || '',
    ownerPhone: r.owner_phone || '',
    proofUrl: r.proof_url || '',
    status: r.status,
    rejectionReason: r.rejection_reason || '',
    createdAt: r.created_at,
  };
}

function mapBooking(
  r: Row,
  viewer: 'renter' | 'owner' | 'admin',
  spot?: Row | null,
  reviewed?: boolean
): ParkingBooking {
  // Reveal address, phone and access code immediately on booking (including pay-at-spot pending_payment).
  const live = ['pending_payment', 'confirmed', 'checked_in', 'completed'].includes(r.status);
  const b: ParkingBooking = {
    id: r.id,
    spotId: r.spot_id,
    ownerEmail: r.owner_email,
    renterEmail: r.renter_email,
    bookingType: r.booking_type,
    startsAt: r.starts_at,
    endsAt: r.ends_at,
    vehicleType: r.vehicle_type,
    vehicleNumber: r.vehicle_number,
    amountPaise: r.amount_paise,
    platformFeePaise: r.platform_fee_paise,
    ownerPayoutPaise: r.owner_payout_paise,
    status: r.status,
    holdExpiresAt: r.hold_expires_at ?? null,
    refundPaise: r.refund_paise || 0,
    cancelledBy: r.cancelled_by ?? null,
    payoutStatus: r.payout_status,
    reviewed,
    createdAt: r.created_at,
  };
  if (spot) {
    b.spotTitle = spot.title;
    b.spotCity = spot.city;
    b.spotLocality = spot.locality;
  }
  if (viewer === 'renter' && live) {
    b.accessCode = r.access_code;
    if (spot) {
      b.addressLine = spot.address_line;
      b.lat = spot.lat ?? null;
      b.lng = spot.lng ?? null;
      b.accessInstructions = spot.access_instructions || '';
      b.ownerPhone = spot.owner_phone || '';
    }
  }
  if (viewer === 'owner' && live) b.renterPhone = r.renter_phone || '';
  return b;
}

// ── Input parsing ───────────────────────────────────────────────────────────

type Parsed<T> = { ok: true; value: T } | { ok: false; reason: string };

async function parseSpotInput(body: Row, isCreate: boolean): Promise<Parsed<Row>> {
  const title = await clean(body.title, 120);
  if (title.length < 3)
    return { ok: false, reason: 'Give your spot a title (at least 3 characters).' };

  const spotType = String(body.spotType || '');
  if (!(PARKING_SPOT_TYPES as readonly string[]).includes(spotType))
    return { ok: false, reason: 'Choose a spot type.' };

  const vehicleTypes = [
    ...new Set((Array.isArray(body.vehicleTypes) ? body.vehicleTypes : []).map(String)),
  ].filter(v => (PARKING_VEHICLE_TYPES as readonly string[]).includes(v));
  if (!vehicleTypes.length)
    return { ok: false, reason: 'Choose at least one vehicle type (car or bike).' };

  const addressLine = await clean(body.addressLine, 200);
  const city = serviceCityFor(await clean(body.city, 60));
  if (addressLine.length < 5) return { ok: false, reason: 'Enter the full address.' };
  if (!city) return { ok: false, reason: 'We only list spots in Hyderabad city for now.' };
  const pincode = await clean(body.pincode, 6);
  if (pincode && !/^\d{6}$/.test(pincode))
    return { ok: false, reason: 'Pincode must be 6 digits.' };

  const lat = numOrNull(body.lat);
  const lng = numOrNull(body.lng);
  const badPin =
    (lat === null) !== (lng === null) ||
    (lat !== null &&
      (!Number.isFinite(lat) ||
        !Number.isFinite(lng) ||
        Math.abs(lat) > 90 ||
        Math.abs(lng as number) > 180));
  if (badPin) return { ok: false, reason: 'Location pin is invalid.' };

  const photos = httpsUrls(body.photos, 6);
  if (!photos.length) return { ok: false, reason: 'Add at least one photo of the spot.' };

  const hourly = intOrNull(body.hourlyPrice);
  const monthly = intOrNull(body.monthlyPrice);
  if (hourly === null && monthly === null)
    return { ok: false, reason: 'Set an hourly price, a monthly price, or both.' };
  if (hourly !== null && (!Number.isInteger(hourly) || hourly < 5 || hourly > 5000)) {
    return { ok: false, reason: 'Hourly price must be between ₹5 and ₹5,000.' };
  }
  if (monthly !== null && (!Number.isInteger(monthly) || monthly < 100 || monthly > 100000)) {
    return { ok: false, reason: 'Monthly price must be between ₹100 and ₹1,00,000.' };
  }

  const availDays = [
    ...new Set(
      (Array.isArray(body.availDays) ? body.availDays : [0, 1, 2, 3, 4, 5, 6]).map(Number)
    ),
  ]
    .filter(d => Number.isInteger(d) && d >= 0 && d <= 6)
    .sort();
  const availStart = body.availStartMin === undefined ? 0 : Number(body.availStartMin);
  const availEnd = body.availEndMin === undefined ? 1440 : Number(body.availEndMin);
  if (
    !availDays.length ||
    !Number.isInteger(availStart) ||
    !Number.isInteger(availEnd) ||
    availStart < 0 ||
    availEnd > 1440 ||
    availEnd <= availStart
  ) {
    return { ok: false, reason: 'Choose valid available days and hours.' };
  }

  const ownerPhone = normalizePhone(body.ownerPhone);
  if (!ownerPhone) return { ok: false, reason: 'Enter a valid 10-digit mobile number.' };

  const proofUrl = httpsUrls([body.proofUrl], 1)[0] || '';
  if ((spotType === 'society' || spotType === 'office') && !proofUrl) {
    return {
      ok: false,
      reason:
        'Upload proof of permission (society NOC, office letter or similar) for society and office spots.',
    };
  }
  if (isCreate && body.ownerConfirmedPermission !== true) {
    return { ok: false, reason: 'Confirm that you have the right to rent out this spot.' };
  }

  return {
    ok: true,
    value: {
      title,
      description: await clean(body.description, 1000),
      spot_type: spotType,
      vehicle_types: vehicleTypes,
      address_line: addressLine,
      locality: await clean(body.locality, 80),
      city,
      state: await clean(body.state, 60),
      pincode,
      lat,
      lng,
      photos,
      amenities: (Array.isArray(body.amenities) ? body.amenities : [])
        .map(String)
        .filter((a: string) => (PARKING_AMENITIES as readonly string[]).includes(a)),
      hourly_price: hourly,
      monthly_price: monthly,
      avail_days: availDays,
      avail_start_min: availStart,
      avail_end_min: availEnd,
      access_instructions: await clean(body.accessInstructions, 500),
      owner_phone: ownerPhone,
      proof_url: proofUrl,
      ...(isCreate ? { owner_confirmed_permission: true } : {}),
    },
  };
}

function parseQuoteInput(src: Row): QuoteInput | { error: string } {
  const mode = String(src.mode || '');
  if (mode === 'hourly')
    return { mode, start: new Date(String(src.start || '')), end: new Date(String(src.end || '')) };
  if (mode === 'monthly')
    return { mode, startDate: String(src.startDate || ''), months: Number(src.months) };
  return { error: 'Choose hourly or monthly.' };
}

const OPEN_SPOT: PricingSpot = {
  hourlyPrice: 1,
  monthlyPrice: 1,
  availDays: [0, 1, 2, 3, 4, 5, 6],
  availStartMin: 0,
  availEndMin: 1440,
};

// ── Booking state helpers ───────────────────────────────────────────────────

/** Releases stale unpaid holds and closes finished stays. Cheap; called before reads/writes that depend on them. */
async function sweepBookings(supabase: Supabase) {
  const nowIso = new Date().toISOString();
  await supabase
    .from('parking_bookings')
    .update({ status: 'expired', payout_status: 'void', updated_at: nowIso })
    .eq('status', 'pending_payment')
    .lt('hold_expires_at', nowIso);
  await supabase
    .from('parking_bookings')
    // payout_status is left alone: pay-at-spot stays are 'void' (owner already has the cash), online-paid ones are 'pending'
    // from confirmPayment and only surface to admin payouts once status is 'completed'.
    .update({ status: 'completed', updated_at: nowIso })
    .in('status', ['confirmed', 'checked_in'])
    .lt('ends_at', nowIso);
}

/** Spot ids that have a live booking overlapping [startsAt, endsAt). Unpaid holds count only while fresh. */
async function conflictingSpotIds(
  supabase: Supabase,
  spotIds: string[],
  startsAt: Date,
  endsAt: Date
): Promise<Set<string>> {
  if (!spotIds.length) return new Set();
  const { data } = await supabase
    .from('parking_bookings')
    .select('spot_id, status, hold_expires_at')
    .in('spot_id', spotIds)
    .in('status', LIVE_STATUSES)
    .lt('starts_at', endsAt.toISOString())
    .gt('ends_at', startsAt.toISOString());
  const now = Date.now();
  return new Set(
    (data || [])
      .filter(
        (b: Row) =>
          b.status !== 'pending_payment' ||
          (b.hold_expires_at && new Date(b.hold_expires_at).getTime() > now)
      )
      .map((b: Row) => String(b.spot_id))
  );
}

async function refundBooking(
  booking: Row,
  refundPaise: number,
  reason: string
): Promise<'none' | 'processed' | 'failed'> {
  if (refundPaise <= 0 || !booking.razorpay_payment_id) return 'none';
  const r = await refundRazorpayPayment(booking.razorpay_payment_id, refundPaise, {
    bookingId: booking.id,
    reason,
  });
  if (!r.ok) console.error('parking refund failed', { bookingId: booking.id, reason: r.reason });
  return r.ok ? 'processed' : 'failed';
}

// ── Public actions ──────────────────────────────────────────────────────────

async function search(req: VercelRequest, res: VercelResponse, supabase: Supabase) {
  const q = req.query as Row;
  let query = supabase.from('parking_spots').select('*').eq('status', 'active');

  // Only cities we serve. Spots outside them are never returned.
  const city = String(q.city || '')
    .trim()
    .slice(0, 60);
  if (city) {
    const cityValues = serviceCityDbValues(city);
    if (!cityValues.length) return send(res, 200, { success: true, spots: [] });
    query = query.in('city', cityValues);
  } else {
    query = query.in('city', PARKING_SERVICE_CITY_VALUES);
  }
  const text = String(q.q || '')
    .trim()
    .slice(0, 60);
  if (text) {
    const like = `%${escapeLike(text).replace(/[,()]/g, ' ')}%`;
    query = query.or(`title.ilike.${like},locality.ilike.${like},address_line.ilike.${like}`);
  }
  const vehicle = String(q.vehicle || '');
  if ((PARKING_VEHICLE_TYPES as readonly string[]).includes(vehicle))
    query = query.contains('vehicle_types', [vehicle]);
  const spotType = String(q.spotType || '');
  if ((PARKING_SPOT_TYPES as readonly string[]).includes(spotType))
    query = query.eq('spot_type', spotType);
  const mode = String(q.mode || '');
  if (mode === 'hourly') query = query.not('hourly_price', 'is', null);
  if (mode === 'monthly') query = query.not('monthly_price', 'is', null);
  const amenities = String(q.amenities || '')
    .split(',')
    .filter(a => (PARKING_AMENITIES as readonly string[]).includes(a));
  if (amenities.length) query = query.contains('amenities', amenities);

  // Radius search around a point: SQL bounding box first, then exact distance below.
  const lat = Number(q.lat);
  const lng = Number(q.lng);
  const near =
    !!(q.lat && q.lng) &&
    Number.isFinite(lat) &&
    Number.isFinite(lng) &&
    Math.abs(lat) <= 90 &&
    Math.abs(lng) <= 180;
  const radiusKm = Math.min(Math.max(Number(q.radiusKm) || 5, 0.5), 50);
  const distances = new Map<string, number>();
  if (near) {
    const straightKm = radiusKm / ROAD_DETOUR_FACTOR;
    const dLat = straightKm / 111;
    const dLng = straightKm / (111 * Math.cos((lat * Math.PI) / 180));
    query = query
      .gte('lat', lat - dLat)
      .lte('lat', lat + dLat)
      .gte('lng', lng - dLng)
      .lte('lng', lng + dLng);
  }

  // ponytail: the 100-row cap applies before the radius check, so a very dense 10 km area can miss spots; upgrade path is PostGIS ST_DWithin.
  const { data, error } = await query
    .order('rating_avg', { ascending: false })
    .order('created_at', { ascending: false })
    .limit(100);
  if (error) return fail(res, 500, error.message);
  let spots: Row[] = data || [];

  if (near) {
    for (const s of spots) {
      const d = calculateDistance(lat, lng, Number(s.lat), Number(s.lng)) * ROAD_DETOUR_FACTOR;
      if (Number.isFinite(d) && d <= radiusKm) distances.set(s.id, d);
    }
    spots = spots
      .filter(s => distances.has(s.id))
      .sort((a, b) => (distances.get(a.id) ?? 0) - (distances.get(b.id) ?? 0));
  }

  const quotes = new Map<string, { amountPaise: number; units: number }>();
  const hasWindow = mode && (q.start || q.startDate);
  if (hasWindow) {
    const input = parseQuoteInput(q);
    if ('error' in input) return fail(res, 400, input.error);
    const generic = quoteBooking(OPEN_SPOT, input);
    if (!generic.ok) return fail(res, 400, generic.reason);
    const conflicts = await conflictingSpotIds(
      supabase,
      spots.map(s => s.id),
      generic.startsAt,
      generic.endsAt
    );
    spots = spots.filter(s => {
      if (conflicts.has(s.id)) return false;
      const quote = quoteBooking(pricingSpot(s), input);
      if (!quote.ok) return false;
      quotes.set(s.id, { amountPaise: quote.amountPaise, units: quote.units });
      return true;
    });
  }

  const maxPrice = Number(q.maxPrice);
  if (Number.isFinite(maxPrice) && maxPrice > 0) {
    spots = spots.filter(s => {
      const p =
        mode === 'monthly'
          ? s.monthly_price
          : mode === 'hourly'
            ? s.hourly_price
            : (s.hourly_price ?? s.monthly_price);
      return p !== null && p !== undefined && p <= maxPrice;
    });
  }

  const names = await ownerFirstNames(
    supabase,
    spots.map(s => String(s.owner_email).toLowerCase())
  );
  return send(res, 200, {
    success: true,
    spots: spots.map(s => ({
      ...mapPublicSpot(s, names.get(String(s.owner_email).toLowerCase())),
      quote: quotes.get(s.id) ?? null,
      distanceKm: near ? Math.round((distances.get(s.id) ?? 0) * 10) / 10 : null,
    })),
  });
}

async function spotDetail(req: VercelRequest, res: VercelResponse, supabase: Supabase) {
  const id = String(req.query.id || '');
  if (!UUID_RE.test(id)) return fail(res, 400, 'Invalid spot id.');
  const { data: spot } = await supabase
    .from('parking_spots')
    .select('*')
    .eq('id', id)
    .maybeSingle();
  if (!spot) return fail(res, 404, 'Spot not found.');

  const actor = await getActor(req).catch(() => null);
  const isOwner =
    !!actor && (actor.email === String(spot.owner_email).toLowerCase() || actor.role === 'admin');
  if (spot.status !== 'active' && !isOwner) return fail(res, 404, 'Spot not found.');

  const nowIso = new Date().toISOString();
  const horizon = new Date(Date.now() + 90 * 86_400_000).toISOString();
  const [{ data: busy }, { data: reviews }, names] = await Promise.all([
    supabase
      .from('parking_bookings')
      .select('starts_at, ends_at, status, hold_expires_at')
      .eq('spot_id', id)
      .in('status', LIVE_STATUSES)
      .gt('ends_at', nowIso)
      .lt('starts_at', horizon)
      .order('starts_at'),
    supabase
      .from('parking_reviews')
      .select('booking_id, rating, comment, reviewer_name, created_at')
      .eq('spot_id', id)
      .order('created_at', { ascending: false })
      .limit(20),
    ownerFirstNames(supabase, [String(spot.owner_email).toLowerCase()]),
  ]);

  const nowMs = Date.now();
  return send(res, 200, {
    success: true,
    spot: isOwner
      ? { ...mapOwnerSpot(spot), ownerName: names.get(String(spot.owner_email).toLowerCase()) }
      : mapPublicSpot(spot, names.get(String(spot.owner_email).toLowerCase())),
    // Busy windows only: no renter details.
    busy: (busy || [])
      .filter(
        (b: Row) =>
          b.status !== 'pending_payment' ||
          (b.hold_expires_at && new Date(b.hold_expires_at).getTime() > nowMs)
      )
      .map((b: Row) => ({ startsAt: b.starts_at, endsAt: b.ends_at })),
    reviews: (reviews || []).map((r: Row) => ({
      bookingId: r.booking_id,
      rating: r.rating,
      comment: r.comment,
      reviewerName: String(r.reviewer_name || 'Guest').split(/\s+/)[0],
      createdAt: r.created_at,
    })),
  });
}

async function quote(req: VercelRequest, res: VercelResponse, supabase: Supabase) {
  const id = String(req.query.id || '');
  if (!UUID_RE.test(id)) return fail(res, 400, 'Invalid spot id.');
  const { data: spot } = await supabase
    .from('parking_spots')
    .select('*')
    .eq('id', id)
    .eq('status', 'active')
    .maybeSingle();
  if (!spot) return fail(res, 404, 'Spot not found.');
  const input = parseQuoteInput(req.query as Row);
  if ('error' in input) return fail(res, 400, input.error);
  const result = quoteBooking(pricingSpot(spot), input);
  if (!result.ok) return fail(res, 400, result.reason);
  const conflicts = await conflictingSpotIds(supabase, [id], result.startsAt, result.endsAt);
  return send(res, 200, {
    success: true,
    available: !conflicts.has(id),
    quote: {
      mode: result.mode,
      startsAt: result.startsAt.toISOString(),
      endsAt: result.endsAt.toISOString(),
      units: result.units,
      amountPaise: result.amountPaise,
    },
    cancellationPolicy: describeCancellationPolicy(result.mode),
  });
}

// ── Owner actions ───────────────────────────────────────────────────────────

async function mySpots(res: VercelResponse, supabase: Supabase, actor: Actor) {
  const { data, error } = await supabase
    .from('parking_spots')
    .select('*')
    .eq('owner_email', actor.email)
    .order('created_at', { ascending: false });
  if (error) return fail(res, 500, error.message);
  return send(res, 200, { success: true, spots: (data || []).map(mapOwnerSpot) });
}

async function createSpot(body: Row, res: VercelResponse, supabase: Supabase, actor: Actor) {
  const { count } = await supabase
    .from('parking_spots')
    .select('id', { count: 'exact', head: true })
    .eq('owner_email', actor.email);
  if ((count ?? 0) >= MAX_SPOTS_PER_OWNER) {
    return fail(
      res,
      400,
      `You can list up to ${MAX_SPOTS_PER_OWNER} spots. Contact support if you need more.`
    );
  }
  const parsed = await parseSpotInput(body, true);
  if (!parsed.ok) return fail(res, 400, parsed.reason);
  const { data, error } = await supabase
    .from('parking_spots')
    .insert({ ...parsed.value, owner_email: actor.email, status: 'pending_review' })
    .select('*')
    .single();
  if (error) return fail(res, 500, error.message);
  await notifyAdmins(
    supabase,
    'New parking spot to review',
    `${actor.name} listed "${data.title}" in ${data.city}.`,
    { spotId: data.id }
  );
  return send(res, 201, { success: true, spot: mapOwnerSpot(data) });
}

async function updateSpot(body: Row, res: VercelResponse, supabase: Supabase, actor: Actor) {
  const id = String(body.id || '');
  if (!UUID_RE.test(id)) return fail(res, 400, 'Invalid spot id.');
  const { data: existing } = await supabase
    .from('parking_spots')
    .select('*')
    .eq('id', id)
    .maybeSingle();
  if (!existing) return fail(res, 404, 'Spot not found.');
  if (existing.owner_email !== actor.email && actor.role !== 'admin')
    return fail(res, 403, 'Not your spot.');

  const parsed = await parseSpotInput(body, false);
  if (!parsed.ok) return fail(res, 400, parsed.reason);

  // Changing where the spot is, or the proof behind it, needs a fresh review.
  const sensitive = ['address_line', 'city', 'lat', 'lng', 'proof_url', 'spot_type'].some(
    k => String(existing[k] ?? '') !== String(parsed.value[k] ?? '')
  );
  const status = sensitive || existing.status === 'rejected' ? 'pending_review' : existing.status;
  const { data, error } = await supabase
    .from('parking_spots')
    .update({
      ...parsed.value,
      status,
      verified: status === 'pending_review' ? false : existing.verified,
      rejection_reason: status === 'pending_review' ? '' : existing.rejection_reason,
      updated_at: new Date().toISOString(),
    })
    .eq('id', id)
    .select('*')
    .single();
  if (error) return fail(res, 500, error.message);
  if (status === 'pending_review' && existing.status !== 'pending_review') {
    await notifyAdmins(
      supabase,
      'Parking spot needs re-review',
      `"${data.title}" in ${data.city} was edited.`,
      { spotId: id }
    );
  }
  return send(res, 200, { success: true, spot: mapOwnerSpot(data) });
}

async function setStatus(body: Row, res: VercelResponse, supabase: Supabase, actor: Actor) {
  const id = String(body.id || '');
  const next = String(body.status || '');
  if (!UUID_RE.test(id) || !['active', 'paused'].includes(next))
    return fail(res, 400, 'Invalid request.');
  const { data: spot } = await supabase
    .from('parking_spots')
    .select('owner_email, status')
    .eq('id', id)
    .maybeSingle();
  if (!spot || spot.owner_email !== actor.email) return fail(res, 404, 'Spot not found.');
  if (!['active', 'paused'].includes(spot.status))
    return fail(res, 400, 'Only approved spots can be paused or resumed.');
  await supabase
    .from('parking_spots')
    .update({ status: next, updated_at: new Date().toISOString() })
    .eq('id', id);
  return send(res, 200, { success: true, status: next });
}

async function ownerBookings(res: VercelResponse, supabase: Supabase, actor: Actor) {
  await sweepBookings(supabase);
  const { data, error } = await supabase
    .from('parking_bookings')
    .select('*')
    .eq('owner_email', actor.email)
    .in('status', ['pending_payment', 'confirmed', 'checked_in', 'completed', 'cancelled'])
    .order('starts_at', { ascending: false })
    .limit(200);
  if (error) return fail(res, 500, error.message);
  const rows: Row[] = data || [];
  const spotIds = [...new Set(rows.map(b => b.spot_id))];
  const { data: spots } = spotIds.length
    ? await supabase.from('parking_spots').select('*').in('id', spotIds)
    : { data: [] };
  const byId = new Map<string, Row>((spots || []).map((s: Row) => [s.id, s]));
  const sum = (status: string) =>
    rows
      .filter(b => b.payout_status === status)
      .reduce((n, b) => n + (b.owner_payout_paise || 0), 0);
  return send(res, 200, {
    success: true,
    bookings: rows
      .filter(b => !b.owner_hidden)
      .map(b => mapBooking(b, 'owner', byId.get(b.spot_id))),
    summary: { pendingPayoutPaise: sum('pending'), paidPaise: sum('paid') },
  });
}

async function markPaid(body: Row, res: VercelResponse, supabase: Supabase, actor: Actor) {
  const id = String(body.bookingId || '');
  if (!UUID_RE.test(id)) return fail(res, 400, 'Invalid booking id.');
  await sweepBookings(supabase);
  const { data: b } = await supabase
    .from('parking_bookings')
    .select('*')
    .eq('id', id)
    .maybeSingle();
  if (!b || b.owner_email !== actor.email) return fail(res, 404, 'Booking not found.');
  if (b.status !== 'pending_payment')
    return fail(res, 400, 'This booking is no longer awaiting payment.');
  const nowIso = new Date().toISOString();
  const { data: updated, error } = await supabase
    .from('parking_bookings')
    .update({ status: 'confirmed', hold_expires_at: null, updated_at: nowIso })
    .eq('id', id)
    .eq('status', 'pending_payment')
    .select('id')
    .maybeSingle();
  if (error || !updated) return fail(res, 409, 'This booking was already updated.');
  await notify(
    b.renter_email,
    'Parking payment confirmed',
    `The owner confirmed your payment for ${b.vehicle_number}. Your booking is locked in.`,
    { bookingId: id }
  );
  return send(res, 200, { success: true });
}

async function checkIn(body: Row, res: VercelResponse, supabase: Supabase, actor: Actor) {
  const id = String(body.bookingId || '');
  if (!UUID_RE.test(id)) return fail(res, 400, 'Invalid booking id.');
  const { data: b } = await supabase
    .from('parking_bookings')
    .select('*')
    .eq('id', id)
    .maybeSingle();
  if (!b || b.owner_email !== actor.email) return fail(res, 404, 'Booking not found.');
  if (b.status !== 'confirmed') return fail(res, 400, 'This booking cannot be checked in.');
  if (Date.now() >= new Date(b.ends_at).getTime())
    return fail(res, 400, 'This booking has already ended.');
  // ponytail: no attempt counter on the 6-digit code; the gateway's per-user write rate limit is the ceiling.
  if (String(body.code || '').trim() !== b.access_code)
    return fail(res, 400, 'That code does not match this booking.');
  const nowIso = new Date().toISOString();
  await supabase
    .from('parking_bookings')
    .update({ status: 'checked_in', checked_in_at: nowIso, updated_at: nowIso })
    .eq('id', id)
    .eq('status', 'confirmed');
  await notify(
    b.renter_email,
    'Checked in',
    `You are checked in at your parking spot (${b.vehicle_number}).`,
    { bookingId: id }
  );
  return send(res, 200, { success: true });
}

// ── Renter actions ──────────────────────────────────────────────────────────

async function myBookings(res: VercelResponse, supabase: Supabase, actor: Actor) {
  await sweepBookings(supabase);
  const { data, error } = await supabase
    .from('parking_bookings')
    .select('*')
    .eq('renter_email', actor.email)
    .in('status', ['pending_payment', 'confirmed', 'checked_in', 'completed', 'cancelled'])
    .order('starts_at', { ascending: false })
    .limit(200);
  if (error) return fail(res, 500, error.message);
  const rows: Row[] = data || [];
  const spotIds = [...new Set(rows.map(b => b.spot_id))];
  const ids = rows.map(b => b.id);
  const [{ data: spots }, { data: reviews }] = await Promise.all([
    spotIds.length
      ? supabase.from('parking_spots').select('*').in('id', spotIds)
      : Promise.resolve({ data: [] as Row[] }),
    ids.length
      ? supabase.from('parking_reviews').select('booking_id').in('booking_id', ids)
      : Promise.resolve({ data: [] as Row[] }),
  ]);
  const byId = new Map<string, Row>((spots || []).map((s: Row) => [s.id, s]));
  const reviewed = new Set((reviews || []).map((r: Row) => r.booking_id));
  const now = Date.now();
  const visible = rows.filter(
    b =>
      !b.renter_hidden &&
      (b.status !== 'pending_payment' ||
        (b.hold_expires_at && new Date(b.hold_expires_at).getTime() > now))
  );
  return send(res, 200, {
    success: true,
    bookings: visible.map(b => mapBooking(b, 'renter', byId.get(b.spot_id), reviewed.has(b.id))),
  });
}

async function book(body: Row, res: VercelResponse, supabase: Supabase, actor: Actor) {
  const spotId = String(body.spotId || '');
  if (!UUID_RE.test(spotId)) return fail(res, 400, 'Invalid spot id.');
  const vehicleType = String(body.vehicleType || '');
  if (!(PARKING_VEHICLE_TYPES as readonly string[]).includes(vehicleType))
    return fail(res, 400, 'Choose car or bike.');
  const vehicleNumber = normalizeVehicleNumber(body.vehicleNumber);
  if (!vehicleNumber) return fail(res, 400, 'Enter a valid vehicle registration number.');
  const renterPhone = normalizePhone(body.renterPhone);
  if (!renterPhone) return fail(res, 400, 'Enter a valid 10-digit mobile number.');

  const { data: spot } = await supabase
    .from('parking_spots')
    .select('*')
    .eq('id', spotId)
    .eq('status', 'active')
    .maybeSingle();
  if (!spot) return fail(res, 404, 'This spot is no longer available.');
  if (spot.owner_email === actor.email) return fail(res, 400, 'You cannot book your own spot.');
  if (!(spot.vehicle_types || []).includes(vehicleType))
    return fail(res, 400, `This spot does not accept a ${vehicleType}.`);

  const input = parseQuoteInput(body);
  if ('error' in input) return fail(res, 400, input.error);
  const q = quoteBooking(pricingSpot(spot), input);
  if (!q.ok) return fail(res, 400, q.reason);

  await sweepBookings(supabase);
  const nowIso = new Date().toISOString();
  const { count } = await supabase
    .from('parking_bookings')
    .select('id', { count: 'exact', head: true })
    .eq('renter_email', actor.email)
    .eq('status', 'pending_payment')
    .gt('hold_expires_at', nowIso);
  if ((count ?? 0) >= MAX_OPEN_HOLDS_PER_RENTER) {
    return fail(
      res,
      429,
      'You have several unpaid bookings open. Complete or wait for them to expire first.'
    );
  }

  // Unpaid pay-at-spot bookings auto-expire 1 hour before start (or 15 min from now if booked last-minute, never past start).
  const payByMs = Math.min(
    q.startsAt.getTime(),
    Math.max(q.startsAt.getTime() - 60 * 60_000, Date.now() + 15 * 60_000)
  );
  const { data: booking, error } = await supabase
    .from('parking_bookings')
    .insert({
      spot_id: spotId,
      owner_email: spot.owner_email,
      renter_email: actor.email,
      booking_type: q.mode,
      starts_at: q.startsAt.toISOString(),
      ends_at: q.endsAt.toISOString(),
      vehicle_type: vehicleType,
      vehicle_number: vehicleNumber,
      renter_phone: renterPhone,
      amount_paise: q.amountPaise,
      // Owner collects cash/UPI directly at the spot, so ReRide holds nothing for payout.
      platform_fee_paise: 0,
      owner_payout_paise: q.amountPaise,
      payout_status: 'void',
      status: 'pending_payment',
      hold_expires_at: new Date(payByMs).toISOString(),
      access_code: String(randomInt(100000, 1000000)),
    })
    .select('*')
    .single();
  if (error) {
    if (error.code === '23P01')
      return fail(res, 409, 'Someone just booked that time. Please pick another slot.');
    return fail(res, 500, error.message);
  }

  const when = new Date(booking.starts_at).toLocaleString('en-IN', {
    timeZone: 'Asia/Kolkata',
    dateStyle: 'medium',
    timeStyle: 'short',
  });
  await Promise.all([
    notify(
      booking.owner_email,
      'New parking booking (pay at spot)',
      `${booking.vehicle_number} reserved "${spot.title}" from ${when}. Mark paid once you receive payment.`,
      { bookingId: booking.id }
    ),
    notify(
      actor.email,
      'Parking spot reserved',
      `"${spot.title}" is reserved from ${when}. Pay the owner directly and show code ${booking.access_code} on arrival.`,
      { bookingId: booking.id }
    ),
  ]);
  return send(res, 201, {
    success: true,
    booking: mapBooking(booking, 'renter', spot),
  });
}

async function confirmPayment(body: Row, res: VercelResponse, supabase: Supabase, actor: Actor) {
  const id = String(body.bookingId || '');
  const orderId = String(body.razorpay_order_id || '');
  const paymentId = String(body.razorpay_payment_id || '');
  const signature = String(body.razorpay_signature || '');
  if (!UUID_RE.test(id) || !orderId || !paymentId || !signature)
    return fail(res, 400, 'Missing payment fields.');

  const { data: b } = await supabase
    .from('parking_bookings')
    .select('*')
    .eq('id', id)
    .maybeSingle();
  if (!b || b.renter_email !== actor.email) return fail(res, 404, 'Booking not found.');
  const { data: spot } = await supabase
    .from('parking_spots')
    .select('*')
    .eq('id', b.spot_id)
    .maybeSingle();

  if (
    ['confirmed', 'checked_in', 'completed'].includes(b.status) &&
    b.razorpay_payment_id === paymentId
  ) {
    return send(res, 200, { success: true, booking: mapBooking(b, 'renter', spot) }); // idempotent retry
  }
  if (b.razorpay_order_id !== orderId)
    return fail(res, 400, 'Payment does not match this booking.');

  const verified = await verifyRazorpayPayment({
    orderId,
    paymentId,
    signature,
    productId: `parking:${id}`,
    payerEmail: actor.email,
  });
  if (!verified.ok) return send(res, verified.status, { success: false, reason: verified.reason });
  if (verified.amountPaise !== b.amount_paise)
    return fail(res, 400, 'Payment amount does not match this booking.');

  // 'expired' is allowed: the renter paid just after the hold lapsed. If the slot is still free we honour it.
  const { data: updated, error } = await supabase
    .from('parking_bookings')
    .update({
      status: 'confirmed',
      razorpay_payment_id: paymentId,
      hold_expires_at: null,
      payout_status: 'pending',
      updated_at: new Date().toISOString(),
    })
    .eq('id', id)
    .in('status', ['pending_payment', 'expired'])
    .select('*')
    .maybeSingle();

  if (error?.code === '23505') {
    const { data: again } = await supabase
      .from('parking_bookings')
      .select('*')
      .eq('id', id)
      .maybeSingle();
    return send(res, 200, { success: true, booking: mapBooking(again ?? b, 'renter', spot) });
  }
  if (error && error.code !== '23P01') {
    // Transient DB failure: the payment is valid, so do not refund. This endpoint is idempotent; the client retries.
    console.error('parking confirm-payment update failed', {
      bookingId: id,
      message: error.message,
    });
    return fail(
      res,
      503,
      'Payment received but we could not confirm it yet. Please retry in a moment.'
    );
  }
  if (!updated) {
    // Slot was taken (or the booking cancelled) while the payment was in flight: return the money.
    // The booking row is left untouched so it never loses a legitimate payment id.
    const refundStatus = await refundBooking(
      { ...b, razorpay_payment_id: paymentId },
      b.amount_paise,
      'slot_unavailable_after_payment'
    );
    if (refundStatus !== 'processed') {
      await notifyAdmins(
        supabase,
        'Parking refund needs attention',
        `Payment ${paymentId} for booking ${id} could not be auto-refunded.`,
        { bookingId: id }
      );
    }
    return fail(
      res,
      409,
      'That slot was taken before your payment completed. Your payment is being refunded in full.'
    );
  }

  const when = new Date(updated.starts_at).toLocaleString('en-IN', {
    timeZone: 'Asia/Kolkata',
    dateStyle: 'medium',
    timeStyle: 'short',
  });
  await Promise.all([
    notify(
      updated.owner_email,
      'New parking booking',
      `${updated.vehicle_number} booked "${spot?.title}" from ${when}.`,
      { bookingId: id }
    ),
    notify(
      actor.email,
      'Parking confirmed',
      `Your spot "${spot?.title}" is booked from ${when}. Show code ${updated.access_code} on arrival.`,
      { bookingId: id }
    ),
  ]);
  return send(res, 200, { success: true, booking: mapBooking(updated, 'renter', spot) });
}

async function cancel(body: Row, res: VercelResponse, supabase: Supabase, actor: Actor) {
  const id = String(body.bookingId || '');
  if (!UUID_RE.test(id)) return fail(res, 400, 'Invalid booking id.');
  const { data: b } = await supabase
    .from('parking_bookings')
    .select('*')
    .eq('id', id)
    .maybeSingle();
  if (!b) return fail(res, 404, 'Booking not found.');
  const isRenter = b.renter_email === actor.email;
  const isOwner = b.owner_email === actor.email;
  const isAdmin = actor.role === 'admin';
  if (!isRenter && !isOwner && !isAdmin) return fail(res, 404, 'Booking not found.');

  const cancellable = isAdmin
    ? ['pending_payment', 'confirmed', 'checked_in']
    : ['pending_payment', 'confirmed'];
  if (!cancellable.includes(b.status))
    return fail(res, 400, 'This booking can no longer be cancelled.');

  const by: 'renter' | 'owner' | 'admin' = isRenter ? 'renter' : isOwner ? 'owner' : 'admin';
  const { refundPaise } =
    b.status === 'pending_payment'
      ? { refundPaise: 0 }
      : refundForCancellation(
          {
            bookingType: b.booking_type,
            startsAt: new Date(b.starts_at),
            amountPaise: b.amount_paise,
          },
          by
        );

  const nowIso = new Date().toISOString();
  // Status guard makes concurrent double-cancels a no-op for the second caller.
  const { data: updated } = await supabase
    .from('parking_bookings')
    .update({
      status: 'cancelled',
      cancelled_by: by,
      cancelled_at: nowIso,
      payout_status: 'void', // cancelled stays never reach checkout, so nothing is owed
      updated_at: nowIso,
    })
    .eq('id', id)
    .in('status', cancellable)
    .select('id')
    .maybeSingle();
  if (!updated) return fail(res, 409, 'This booking was already updated.');

  const refundStatus = await refundBooking(b, refundPaise, `cancelled_by_${by}`);
  if (refundStatus !== 'none') {
    await supabase
      .from('parking_bookings')
      .update({
        refund_paise: refundStatus === 'processed' ? refundPaise : 0,
        refund_status: refundStatus,
      })
      .eq('id', id);
  }
  if (refundStatus === 'failed') {
    await notifyAdmins(
      supabase,
      'Parking refund needs attention',
      `Refund of ₹${refundPaise / 100} failed for booking ${id}.`,
      { bookingId: id }
    );
  }

  const other = by === 'renter' ? b.owner_email : b.renter_email;
  await notify(
    other,
    'Parking booking cancelled',
    `A booking for ${b.vehicle_number} was cancelled by the ${by}.`,
    { bookingId: id }
  );
  return send(res, 200, {
    success: true,
    refundPaise: refundStatus === 'processed' ? refundPaise : 0,
    refundStatus,
    refundDue: refundPaise,
  });
}

async function review(body: Row, res: VercelResponse, supabase: Supabase, actor: Actor) {
  const id = String(body.bookingId || '');
  const rating = Number(body.rating);
  if (!UUID_RE.test(id) || !Number.isInteger(rating) || rating < 1 || rating > 5)
    return fail(res, 400, 'Choose a rating from 1 to 5.');
  await sweepBookings(supabase);
  const { data: b } = await supabase
    .from('parking_bookings')
    .select('*')
    .eq('id', id)
    .maybeSingle();
  if (!b || b.renter_email !== actor.email) return fail(res, 404, 'Booking not found.');
  if (b.status !== 'completed') return fail(res, 400, 'You can review a booking after it ends.');

  const { error } = await supabase.from('parking_reviews').insert({
    booking_id: id,
    spot_id: b.spot_id,
    reviewer_email: actor.email,
    reviewer_name: actor.name,
    rating,
    comment: await clean(body.comment, 1000),
  });
  if (error)
    return error.code === '23505'
      ? fail(res, 409, 'You already reviewed this booking.')
      : fail(res, 500, error.message);

  const { data: all } = await supabase
    .from('parking_reviews')
    .select('rating')
    .eq('spot_id', b.spot_id);
  const ratings = (all || []).map((r: Row) => Number(r.rating));
  const avg = ratings.reduce((n: number, r: number) => n + r, 0) / Math.max(1, ratings.length);
  await supabase
    .from('parking_spots')
    .update({ rating_avg: Math.round(avg * 100) / 100, rating_count: ratings.length })
    .eq('id', b.spot_id);
  return send(res, 201, { success: true });
}

/** Removes a finished booking from the caller's own list. The row stays for payouts and admin. */
async function hideBooking(body: Row, res: VercelResponse, supabase: Supabase, actor: Actor) {
  const id = String(body.bookingId || '');
  if (!UUID_RE.test(id)) return fail(res, 400, 'Invalid booking id.');
  const { data: b } = await supabase
    .from('parking_bookings')
    .select('*')
    .eq('id', id)
    .maybeSingle();
  const isOwner = !!b && String(b.owner_email || '').toLowerCase() === actor.email;
  if (!b || (!isOwner && String(b.renter_email || '').toLowerCase() !== actor.email))
    return fail(res, 404, 'Booking not found.');
  if (!['cancelled', 'completed', 'expired'].includes(b.status))
    return fail(res, 400, 'Cancel or finish this booking before removing it.');
  const { error } = await supabase
    .from('parking_bookings')
    .update(isOwner ? { owner_hidden: true } : { renter_hidden: true })
    .eq('id', id);
  if (error) return fail(res, 500, error.message);
  return send(res, 200, { success: true });
}

// ── Admin actions ───────────────────────────────────────────────────────────

async function adminSpots(req: VercelRequest, res: VercelResponse, supabase: Supabase) {
  const status = String(req.query.status || 'pending_review');
  const { data, error } = await supabase
    .from('parking_spots')
    .select('*')
    .eq('status', status)
    .order('created_at', { ascending: true })
    .limit(100);
  if (error) return fail(res, 500, error.message);
  return send(res, 200, { success: true, spots: (data || []).map(mapOwnerSpot) });
}

async function adminReviewSpot(body: Row, res: VercelResponse, supabase: Supabase) {
  const id = String(body.id || '');
  const decision = String(body.decision || '');
  if (!UUID_RE.test(id) || !['approve', 'reject'].includes(decision))
    return fail(res, 400, 'Invalid request.');
  const reason = await clean(body.reason, 300);
  if (decision === 'reject' && !reason)
    return fail(res, 400, 'Give the owner a reason for rejecting.');
  const { data, error } = await supabase
    .from('parking_spots')
    .update(
      decision === 'approve'
        ? {
            status: 'active',
            verified: true,
            rejection_reason: '',
            updated_at: new Date().toISOString(),
          }
        : {
            status: 'rejected',
            verified: false,
            rejection_reason: reason,
            updated_at: new Date().toISOString(),
          }
    )
    .eq('id', id)
    .select('title, owner_email')
    .maybeSingle();
  if (error || !data) return fail(res, error ? 500 : 404, error?.message || 'Spot not found.');
  await notify(
    data.owner_email,
    decision === 'approve' ? 'Your parking spot is live' : 'Your parking spot needs changes',
    decision === 'approve'
      ? `"${data.title}" was approved and is now bookable.`
      : `"${data.title}" was not approved: ${reason}`,
    { spotId: id }
  );
  return send(res, 200, { success: true });
}

async function adminPayouts(res: VercelResponse, supabase: Supabase) {
  await sweepBookings(supabase);
  const { data, error } = await supabase
    .from('parking_bookings')
    .select('*')
    .eq('status', 'completed')
    .eq('payout_status', 'pending')
    .order('ends_at')
    .limit(500);
  if (error) return fail(res, 500, error.message);
  return send(res, 200, {
    success: true,
    bookings: (data || []).map((b: Row) => mapBooking(b, 'admin')),
  });
}

async function adminMarkPaid(body: Row, res: VercelResponse, supabase: Supabase) {
  const ids = (Array.isArray(body.bookingIds) ? body.bookingIds : [])
    .map(String)
    .filter((i: string) => UUID_RE.test(i))
    .slice(0, 200);
  if (!ids.length) return fail(res, 400, 'Select at least one booking.');
  const nowIso = new Date().toISOString();
  const { data, error } = await supabase
    .from('parking_bookings')
    .update({ payout_status: 'paid', payout_paid_at: nowIso, updated_at: nowIso })
    .in('id', ids)
    .eq('status', 'completed')
    .eq('payout_status', 'pending')
    .select('owner_email, owner_payout_paise');
  if (error) return fail(res, 500, error.message);
  const perOwner = new Map<string, number>();
  for (const r of data || [])
    perOwner.set(r.owner_email, (perOwner.get(r.owner_email) || 0) + r.owner_payout_paise);
  await Promise.all(
    [...perOwner].map(([email, paise]) =>
      notify(
        email,
        'Parking payout sent',
        `₹${(paise / 100).toLocaleString('en-IN')} has been paid out for completed bookings.`
      )
    )
  );
  return send(res, 200, { success: true, updated: (data || []).length });
}

// ── Router ──────────────────────────────────────────────────────────────────

export async function handleParking(
  req: VercelRequest,
  res: VercelResponse,
  _options: HandlerOptions
) {
  if (!USE_SUPABASE) return fail(res, 503, 'Database not configured.');
  const supabase = getSupabaseAdminClient();
  const action = typeof req.query.action === 'string' ? req.query.action : '';
  const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Row;
  const route = `${req.method} ${action}`;

  try {
    // Public
    if (route === 'GET search') return await search(req, res, supabase);
    if (route === 'GET spot') return await spotDetail(req, res, supabase);
    if (route === 'GET quote') return await quote(req, res, supabase);

    // Everything below needs a signed-in user.
    const actor = await getActor(req);
    if (!actor) return fail(res, 401, 'Please sign in to continue.');

    if (action.startsWith('admin-')) {
      if (actor.role !== 'admin') return fail(res, 403, 'Admin access required.');
      if (route === 'GET admin-spots') return await adminSpots(req, res, supabase);
      if (route === 'POST admin-review-spot') return await adminReviewSpot(body, res, supabase);
      if (route === 'GET admin-payouts') return await adminPayouts(res, supabase);
      if (route === 'POST admin-mark-paid') return await adminMarkPaid(body, res, supabase);
    }

    switch (route) {
      case 'GET my-spots':
        return await mySpots(res, supabase, actor);
      case 'GET my-bookings':
        return await myBookings(res, supabase, actor);
      case 'GET owner-bookings':
        return await ownerBookings(res, supabase, actor);
      case 'POST create-spot':
        return await createSpot(body, res, supabase, actor);
      case 'POST update-spot':
        return await updateSpot(body, res, supabase, actor);
      case 'POST set-status':
        return await setStatus(body, res, supabase, actor);
      case 'POST book':
        return await book(body, res, supabase, actor);
      case 'POST confirm-payment':
        return await confirmPayment(body, res, supabase, actor);
      case 'POST cancel':
        return await cancel(body, res, supabase, actor);
      case 'POST mark-paid':
        return await markPaid(body, res, supabase, actor);
      case 'POST check-in':
        return await checkIn(body, res, supabase, actor);
      case 'POST review':
        return await review(body, res, supabase, actor);
      case 'POST hide-booking':
        return await hideBooking(body, res, supabase, actor);
      default:
        return fail(res, 404, 'Unknown parking action.');
    }
  } catch (error) {
    console.error('parking handler error:', error instanceof Error ? error.message : error);
    return fail(res, 500, 'Parking service is temporarily unavailable.');
  }
}
