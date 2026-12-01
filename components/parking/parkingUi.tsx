import React from 'react';
import { useOptionalToast } from '../../contexts/ToastContext';
import type {
  ParkingAmenity,
  ParkingBookingStatus,
  ParkingSpotStatus,
  ParkingSpotType,
} from '../../types/parking';

export const SPOT_TYPE_LABEL: Record<ParkingSpotType, string> = {
  society: 'Housing society',
  office: 'Office / commercial',
  home: 'Home / independent house',
  other: 'Other',
};

export const AMENITY_LABEL: Record<ParkingAmenity, string> = {
  covered: 'Covered',
  cctv: 'CCTV',
  gated: 'Gated',
  guard: 'Security guard',
  ev_charger: 'EV charging',
  open_24x7: '24×7 access',
};

export const DAY_LABELS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

export const field =
  'w-full rounded-xl border border-gray-300 bg-white px-3.5 py-2.5 text-[15px] text-gray-900 placeholder-gray-400 shadow-sm focus:border-orange-500 focus:outline-none focus:ring-2 focus:ring-orange-500/30';
export const labelCls = 'mb-1.5 block text-sm font-semibold text-gray-800';
export const primaryBtn =
  'inline-flex items-center justify-center gap-2 rounded-xl bg-orange-500 px-5 py-3 text-[15px] font-semibold text-white shadow-sm transition hover:bg-orange-600 focus:outline-none focus-visible:ring-2 focus-visible:ring-orange-500 focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50';
export const ghostBtn =
  'inline-flex items-center justify-center gap-2 rounded-xl border border-gray-300 bg-white px-4 py-2.5 text-sm font-semibold text-gray-800 transition hover:bg-gray-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-orange-500 disabled:cursor-not-allowed disabled:opacity-50';

const BOOKING_BADGE: Record<ParkingBookingStatus, [string, string]> = {
  pending_payment: ['Awaiting payment', 'bg-amber-100 text-amber-800'],
  confirmed: ['Confirmed', 'bg-emerald-100 text-emerald-800'],
  checked_in: ['Checked in', 'bg-blue-100 text-blue-800'],
  completed: ['Completed', 'bg-gray-100 text-gray-700'],
  cancelled: ['Cancelled', 'bg-red-100 text-red-700'],
  expired: ['Expired', 'bg-gray-100 text-gray-500'],
};

const SPOT_BADGE: Record<ParkingSpotStatus, [string, string]> = {
  pending_review: ['In review', 'bg-amber-100 text-amber-800'],
  active: ['Live', 'bg-emerald-100 text-emerald-800'],
  paused: ['Paused', 'bg-gray-100 text-gray-700'],
  rejected: ['Needs changes', 'bg-red-100 text-red-700'],
};

export function StatusBadge({ kind, status }: { kind: 'booking' | 'spot'; status: string }) {
  const [label, cls] = (
    (kind === 'booking' ? BOOKING_BADGE : SPOT_BADGE) as Record<string, [string, string]>
  )[status] || [status, 'bg-gray-100 text-gray-700'];
  return (
    <span
      className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-semibold ${cls}`}
    >
      {label}
    </span>
  );
}

export function Stars({ value, count }: { value: number; count: number }) {
  if (!count) return <span className="text-xs text-gray-500">New</span>;
  return (
    <span
      className="inline-flex items-center gap-1 text-sm font-semibold text-gray-800"
      aria-label={`Rated ${value.toFixed(1)} out of 5 from ${count} reviews`}
    >
      <svg className="h-4 w-4 text-amber-400" viewBox="0 0 20 20" fill="currentColor" aria-hidden>
        <path d="M10 1.5l2.6 5.4 5.9.8-4.3 4.1 1 5.9L10 14.9 4.8 17.7l1-5.9L1.5 7.7l5.9-.8L10 1.5z" />
      </svg>
      {value.toFixed(1)}
      <span className="font-normal text-gray-500">({count})</span>
    </span>
  );
}

export function Spinner({ className = 'h-5 w-5' }: { className?: string }) {
  return (
    <svg
      className={`${className} animate-spin text-orange-500`}
      viewBox="0 0 24 24"
      fill="none"
      role="status"
      aria-label="Loading"
    >
      <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
      <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8v4a4 4 0 00-4 4H4z" />
    </svg>
  );
}

export function EmptyState({
  title,
  body,
  action,
}: {
  title: string;
  body?: string;
  action?: React.ReactNode;
}) {
  return (
    <div className="rounded-2xl border border-dashed border-gray-300 bg-white px-6 py-12 text-center">
      <p className="text-lg font-semibold text-gray-900">{title}</p>
      {body && <p className="mx-auto mt-1 max-w-md text-sm text-gray-600">{body}</p>}
      {action && <div className="mt-5 flex justify-center">{action}</div>}
    </div>
  );
}

export function ErrorNote({ message }: { message: string | null }) {
  if (!message) return null;
  return (
    <div
      role="alert"
      className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800"
    >
      {message}
    </div>
  );
}

/** Toast when inside the app shell; no-op otherwise. */
export function useParkingToast() {
  const toast = useOptionalToast();
  return React.useCallback(
    (message: string, type: 'success' | 'error' | 'info' = 'info') =>
      toast?.addToast(message, type),
    [toast]
  );
}

/** Google Maps search link: pinned coordinates when we have them, otherwise the text query. */
export const mapsLink = (
  lat: number | null | undefined,
  lng: number | null | undefined,
  fallbackQuery: string
) =>
  `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(lat != null && lng != null ? `${lat},${lng}` : fallbackQuery)}`;

export const errMsg = (e: unknown) =>
  e instanceof Error ? e.message : 'Something went wrong. Please try again.';

export function toggle<T>(list: T[], item: T): T[] {
  return list.includes(item) ? list.filter(x => x !== item) : [...list, item];
}

/** 30-minute start-time options for pickers: [{ value: minutes, label }]. */
export const TIME_OPTIONS = Array.from({ length: 48 }, (_, i) => i * 30);
