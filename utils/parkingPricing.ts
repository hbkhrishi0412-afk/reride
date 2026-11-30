/**
 * Parking pricing, availability and cancellation rules.
 *
 * Pure functions shared by the API (source of truth — never trust a client amount) and the UI
 * (live price preview). All wall-clock rules use India Standard Time (UTC+5:30, no DST).
 * Money is integer paise throughout; spot prices are whole rupees.
 */

export const PARKING_COMMISSION_RATE = 0.1;
export const PARKING_HOLD_MINUTES = 10;
export const PARKING_MAX_ADVANCE_DAYS = 90;
export const PARKING_MAX_HOURS = 12;
export const PARKING_MAX_MONTHS = 12;
/** Renter gets a full refund at least this long before start; otherwise none. */
export const PARKING_HOURLY_FREE_CANCEL_HOURS = 2;
export const PARKING_MONTHLY_FREE_CANCEL_HOURS = 72;

const MIN_MS = 60_000;
const DAY_MS = 86_400_000;
const IST_OFFSET_MS = 330 * MIN_MS;
const GRACE_PAST_START_MS = 15 * MIN_MS;
const HALF_HOUR_MS = 30 * MIN_MS;

export interface PricingSpot {
  hourlyPrice: number | null;
  monthlyPrice: number | null;
  /** 0 = Sunday … 6 = Saturday (IST). */
  availDays: number[];
  /** Minutes after IST midnight. */
  availStartMin: number;
  availEndMin: number;
}

export type QuoteInput =
  | { mode: 'hourly'; start: Date; hours: number }
  | { mode: 'monthly'; startDate: string; months: number };

export type QuoteResult =
  | {
      ok: true;
      mode: 'hourly' | 'monthly';
      startsAt: Date;
      endsAt: Date;
      units: number;
      amountPaise: number;
      platformFeePaise: number;
      ownerPayoutPaise: number;
    }
  | { ok: false; reason: string };

const fail = (reason: string): { ok: false; reason: string } => ({ ok: false, reason });

export function istParts(date: Date) {
  const s = new Date(date.getTime() + IST_OFFSET_MS);
  return {
    year: s.getUTCFullYear(),
    month: s.getUTCMonth() + 1,
    day: s.getUTCDate(),
    dow: s.getUTCDay(),
    minutes: s.getUTCHours() * 60 + s.getUTCMinutes(),
  };
}

/** IST midnight of a calendar day, as a UTC instant. */
function istMidnight(year: number, month: number, day: number): Date {
  return new Date(Date.UTC(year, month - 1, day) - IST_OFFSET_MS);
}

function parseIsoDate(value: string): { year: number; month: number; day: number } | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!m) return null;
  const [year, month, day] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const probe = new Date(Date.UTC(year, month - 1, day));
  const valid =
    probe.getUTCFullYear() === year && probe.getUTCMonth() === month - 1 && probe.getUTCDate() === day;
  return valid ? { year, month, day } : null;
}

/** Same day-of-month `n` months later, clamped to the month length (Jan 31 + 1 → Feb 28/29). */
function addCalendarMonths(year: number, month: number, day: number, n: number) {
  const idx = month - 1 + n;
  const y = year + Math.floor(idx / 12);
  const m = (idx % 12) + 1;
  const daysInMonth = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return { year: y, month: m, day: Math.min(day, daysInMonth) };
}

export function formatMinuteOfDay(min: number): string {
  const h24 = Math.floor(min / 60) % 24;
  const mm = String(min % 60).padStart(2, '0');
  const suffix = h24 >= 12 ? 'PM' : 'AM';
  const h12 = h24 % 12 === 0 ? 12 : h24 % 12;
  return `${h12}:${mm} ${suffix}`;
}

/** Platform commission comes out of the owner's price; the renter pays exactly the listed price. */
export function splitAmount(amountPaise: number): { platformFeePaise: number; ownerPayoutPaise: number } {
  const platformFeePaise = Math.round(amountPaise * PARKING_COMMISSION_RATE);
  return { platformFeePaise, ownerPayoutPaise: amountPaise - platformFeePaise };
}

export function quoteBooking(spot: PricingSpot, input: QuoteInput, now: Date = new Date()): QuoteResult {
  let startsAt: Date;
  let endsAt: Date;
  let amountPaise: number;
  let units: number;

  if (input.mode === 'hourly') {
    if (!spot.hourlyPrice || spot.hourlyPrice <= 0) return fail('This spot is not available by the hour.');
    const { start, hours } = input;
    if (!Number.isInteger(hours) || hours < 1 || hours > PARKING_MAX_HOURS) {
      return fail(`Choose between 1 and ${PARKING_MAX_HOURS} hours.`);
    }
    if (!(start instanceof Date) || Number.isNaN(start.getTime())) return fail('Choose a valid start time.');
    if (start.getTime() % HALF_HOUR_MS !== 0) return fail('Start time must be on the hour or half hour.');
    if (start.getTime() < now.getTime() - GRACE_PAST_START_MS) return fail('That start time has already passed.');
    if (start.getTime() > now.getTime() + PARKING_MAX_ADVANCE_DAYS * DAY_MS) {
      return fail(`You can book up to ${PARKING_MAX_ADVANCE_DAYS} days ahead.`);
    }
    const p = istParts(start);
    const endMin = p.minutes + hours * 60;
    if (endMin > 1440) return fail('Hourly bookings must finish by midnight.');
    if (!spot.availDays.includes(p.dow)) return fail('The owner is not available on that day.');
    if (p.minutes < spot.availStartMin || endMin > spot.availEndMin) {
      return fail(
        `Available only ${formatMinuteOfDay(spot.availStartMin)} to ${formatMinuteOfDay(spot.availEndMin % 1440)}.`,
      );
    }
    startsAt = start;
    endsAt = new Date(start.getTime() + hours * 60 * MIN_MS);
    amountPaise = spot.hourlyPrice * 100 * hours;
    units = hours;
  } else {
    if (!spot.monthlyPrice || spot.monthlyPrice <= 0) return fail('This spot is not available monthly.');
    const { months } = input;
    if (!Number.isInteger(months) || months < 1 || months > PARKING_MAX_MONTHS) {
      return fail(`Choose between 1 and ${PARKING_MAX_MONTHS} months.`);
    }
    const d = parseIsoDate(input.startDate);
    if (!d) return fail('Choose a valid start date.');
    startsAt = istMidnight(d.year, d.month, d.day);
    const today = istParts(now);
    if (startsAt.getTime() < istMidnight(today.year, today.month, today.day).getTime()) {
      return fail('That start date has already passed.');
    }
    if (startsAt.getTime() > now.getTime() + PARKING_MAX_ADVANCE_DAYS * DAY_MS) {
      return fail(`You can book up to ${PARKING_MAX_ADVANCE_DAYS} days ahead.`);
    }
    const e = addCalendarMonths(d.year, d.month, d.day, months);
    endsAt = istMidnight(e.year, e.month, e.day);
    amountPaise = spot.monthlyPrice * 100 * months;
    units = months;
  }

  return { ok: true, mode: input.mode, startsAt, endsAt, units, amountPaise, ...splitAmount(amountPaise) };
}

export interface CancellableBooking {
  bookingType: 'hourly' | 'monthly';
  startsAt: Date;
  amountPaise: number;
}

export function describeCancellationPolicy(type: 'hourly' | 'monthly'): string {
  return type === 'hourly'
    ? `Free cancellation up to ${PARKING_HOURLY_FREE_CANCEL_HOURS} hours before the start. No refund after that.`
    : `Free cancellation up to ${PARKING_MONTHLY_FREE_CANCEL_HOURS / 24} days before the start. No refund after that.`;
}

/** Owner or admin cancellations always refund in full; renters follow the policy above. */
export function refundForCancellation(
  booking: CancellableBooking,
  cancelledBy: 'renter' | 'owner' | 'admin',
  now: Date = new Date(),
): { refundPaise: number; full: boolean } {
  if (cancelledBy !== 'renter') return { refundPaise: booking.amountPaise, full: true };
  const freeHours =
    booking.bookingType === 'hourly' ? PARKING_HOURLY_FREE_CANCEL_HOURS : PARKING_MONTHLY_FREE_CANCEL_HOURS;
  const full = booking.startsAt.getTime() - now.getTime() >= freeHours * 60 * MIN_MS;
  return { refundPaise: full ? booking.amountPaise : 0, full };
}

// ── Display helpers (UI) ────────────────────────────────────────────────────

const pad2 = (n: number) => String(n).padStart(2, '0');

/** Today in IST as YYYY-MM-DD (for <input type="date"> min/default). */
export function todayIst(now: Date = new Date()): string {
  const p = istParts(now);
  return `${p.year}-${pad2(p.month)}-${pad2(p.day)}`;
}

/** IST calendar date + minutes-after-midnight → UTC ISO string. */
export function istDateTimeToIso(date: string, minutes: number): string {
  return new Date(`${date}T${pad2(Math.floor(minutes / 60))}:${pad2(minutes % 60)}:00+05:30`).toISOString();
}

/** Next half-hour slot at least 30 minutes away, as { date, minutes } in IST (rolls past midnight to tomorrow 00:00). */
export function nextSlotIst(now: Date = new Date()): { date: string; minutes: number } {
  const ahead = new Date(now.getTime() + 30 * MIN_MS);
  const p = istParts(ahead);
  const minutes = Math.ceil(p.minutes / 30) * 30;
  return minutes >= 1440
    ? { date: todayIst(new Date(ahead.getTime() + DAY_MS)), minutes: 0 }
    : { date: todayIst(ahead), minutes };
}

export function formatIst(iso: string, withTime = true): string {
  return new Date(iso).toLocaleString('en-IN', {
    timeZone: 'Asia/Kolkata',
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    ...(withTime ? { hour: 'numeric', minute: '2-digit', hour12: true } : {}),
  });
}

export function formatRupees(paise: number): string {
  return `₹${(paise / 100).toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;
}

/** ~1 km precision so a public listing never reveals the exact gate. */
export function coarsenCoordinate(value: number | null | undefined): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? Math.round(value * 100) / 100 : null;
}
