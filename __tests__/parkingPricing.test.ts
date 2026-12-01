import {
  coarsenCoordinate,
  formatMinuteOfDay,
  formatRupees,
  istDateTimeToIso,
  nextSlotIst,
  quoteBooking,
  refundForCancellation,
  type PricingSpot,
} from '../utils/parkingPricing';

// Tue 1 Dec 2026, 10:30 IST.
const NOW = new Date('2026-12-01T05:00:00Z');
const ALL_DAY: PricingSpot = {
  hourlyPrice: 40,
  monthlyPrice: 3000,
  availDays: [0, 1, 2, 3, 4, 5, 6],
  availStartMin: 0,
  availEndMin: 1440,
};
const OFFICE_HOURS: PricingSpot = {
  ...ALL_DAY,
  availDays: [1, 2, 3, 4, 5],
  availStartMin: 9 * 60,
  availEndMin: 18 * 60,
};

const hourly = (iso: string, hours: number, spot = ALL_DAY) => {
  const start = new Date(iso);
  return quoteBooking(
    spot,
    { mode: 'hourly', start, end: new Date(start.getTime() + hours * 3_600_000) },
    NOW
  );
};

describe('hourly quotes', () => {
  it('prices in paise at the listed rate, with no platform fee', () => {
    const q = hourly('2026-12-01T06:30:00Z', 3);
    expect(q).toMatchObject({ ok: true, amountPaise: 12000 });
    if (q.ok) expect(q.endsAt.toISOString()).toBe('2026-12-01T09:30:00.000Z');
    expect(hourly('2026-12-01T06:30:00Z', 1.5)).toMatchObject({ ok: true, amountPaise: 6000 }); // half-hour steps
  });

  it('rejects an end time at or before the start', () => {
    const start = new Date('2026-12-01T06:30:00Z');
    expect(quoteBooking(ALL_DAY, { mode: 'hourly', start, end: start }, NOW).ok).toBe(false);
    expect(
      quoteBooking(ALL_DAY, { mode: 'hourly', start, end: new Date('2026-12-01T06:00:00Z') }, NOW)
        .ok
    ).toBe(false);
  });

  it('rejects past, off-grid, over-long and midnight-crossing bookings', () => {
    expect(hourly('2026-12-01T03:00:00Z', 1).ok).toBe(false); // already passed
    expect(hourly('2026-12-01T06:10:00Z', 1).ok).toBe(false); // not on :00 / :30
    expect(hourly('2026-12-01T06:30:00Z', 13).ok).toBe(false); // > 12 hours
    expect(hourly('2026-12-01T06:30:00Z', 0).ok).toBe(false);
    expect(hourly('2026-12-01T17:30:00Z', 2).ok).toBe(false); // 23:00 IST + 2h crosses midnight
    expect(hourly('2027-06-01T06:30:00Z', 1).ok).toBe(false); // beyond 90 days
  });

  it('honours the owner availability window in IST', () => {
    expect(hourly('2026-12-01T10:30:00Z', 2, OFFICE_HOURS).ok).toBe(true); // Tue 16:00–18:00 IST
    expect(hourly('2026-12-01T11:30:00Z', 2, OFFICE_HOURS).ok).toBe(false); // ends 19:00 IST
    expect(hourly('2026-12-01T05:30:00Z', 1, OFFICE_HOURS).ok).toBe(true); // 11:00 IST
    expect(hourly('2026-12-05T06:30:00Z', 1, OFFICE_HOURS).ok).toBe(false); // Saturday
  });

  it('refuses hourly bookings on a monthly-only spot', () => {
    expect(hourly('2026-12-01T06:30:00Z', 1, { ...ALL_DAY, hourlyPrice: null }).ok).toBe(false);
  });
});

describe('monthly quotes', () => {
  const monthly = (startDate: string, months: number) =>
    quoteBooking(ALL_DAY, { mode: 'monthly', startDate, months }, NOW);

  it('runs IST midnight to IST midnight and prices per month', () => {
    const q = monthly('2026-12-05', 2);
    expect(q).toMatchObject({ ok: true, amountPaise: 600000 });
    if (q.ok) {
      expect(q.startsAt.toISOString()).toBe('2026-12-04T18:30:00.000Z');
      expect(q.endsAt.toISOString()).toBe('2027-02-04T18:30:00.000Z');
    }
  });

  it('clamps to the end of a shorter month', () => {
    const q = monthly('2027-01-31', 1);
    expect(q.ok && q.endsAt.toISOString()).toBe('2027-02-27T18:30:00.000Z'); // 28 Feb IST midnight
  });

  it('rejects past dates, impossible dates and out-of-range months', () => {
    expect(monthly('2026-11-30', 1).ok).toBe(false);
    expect(monthly('2026-02-30', 1).ok).toBe(false);
    expect(monthly('not-a-date', 1).ok).toBe(false);
    expect(monthly('2026-12-05', 0).ok).toBe(false);
    expect(monthly('2026-12-05', 13).ok).toBe(false);
  });

  it('allows starting today', () => {
    expect(monthly('2026-12-01', 1).ok).toBe(true);
  });
});

describe('cancellation refunds', () => {
  const at = (iso: string) => new Date(iso);
  const hourlyBooking = {
    bookingType: 'hourly' as const,
    startsAt: at('2026-12-02T06:00:00Z'),
    amountPaise: 8000,
  };
  const monthlyBooking = {
    bookingType: 'monthly' as const,
    startsAt: at('2026-12-10T00:00:00Z'),
    amountPaise: 300000,
  };

  it('refunds renters in full only outside the free-cancel window', () => {
    expect(
      refundForCancellation(hourlyBooking, 'renter', at('2026-12-02T03:00:00Z')).refundPaise
    ).toBe(8000); // 3h before
    expect(
      refundForCancellation(hourlyBooking, 'renter', at('2026-12-02T04:00:00Z')).refundPaise
    ).toBe(8000); // exactly 2h
    expect(
      refundForCancellation(hourlyBooking, 'renter', at('2026-12-02T05:00:00Z')).refundPaise
    ).toBe(0); // 1h before
    expect(
      refundForCancellation(monthlyBooking, 'renter', at('2026-12-06T00:00:00Z')).refundPaise
    ).toBe(300000); // 4 days
    expect(
      refundForCancellation(monthlyBooking, 'renter', at('2026-12-08T00:00:00Z')).refundPaise
    ).toBe(0); // 2 days
  });

  it('always refunds in full when the owner or admin cancels', () => {
    expect(
      refundForCancellation(hourlyBooking, 'owner', at('2026-12-02T05:59:00Z')).refundPaise
    ).toBe(8000);
    expect(
      refundForCancellation(monthlyBooking, 'admin', at('2026-12-09T00:00:00Z')).refundPaise
    ).toBe(300000);
  });
});

describe('helpers', () => {
  it('converts IST pickers to UTC and finds the next bookable half-hour', () => {
    expect(istDateTimeToIso('2026-12-02', 9 * 60 + 30)).toBe('2026-12-02T04:00:00.000Z');
    expect(nextSlotIst(new Date('2026-12-01T05:00:00Z'))).toEqual({
      date: '2026-12-01',
      minutes: 660,
    }); // 10:30 → 11:00
    expect(nextSlotIst(new Date('2026-12-01T18:10:00Z'))).toEqual({
      date: '2026-12-02',
      minutes: 30,
    }); // 23:40 → 00:30 next day
    expect(nextSlotIst(new Date('2026-12-01T17:50:00Z'))).toEqual({
      date: '2026-12-02',
      minutes: 0,
    }); // 23:20 → midnight rollover
    expect(formatRupees(123450)).toBe('₹1,234.5');
  });

  it('formats minutes of day and coarsens coordinates', () => {
    expect(formatMinuteOfDay(0)).toBe('12:00 AM');
    expect(formatMinuteOfDay(13 * 60 + 30)).toBe('1:30 PM');
    expect(coarsenCoordinate(12.971598)).toBe(12.97);
    expect(coarsenCoordinate(null)).toBeNull();
  });
});
