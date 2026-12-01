/** Shared (client + server) types for parking spot sharing. */

export const PARKING_SPOT_TYPES = ['society', 'office', 'home', 'other'] as const;
export type ParkingSpotType = (typeof PARKING_SPOT_TYPES)[number];

export const PARKING_VEHICLE_TYPES = ['car', 'bike'] as const;
export type ParkingVehicleType = (typeof PARKING_VEHICLE_TYPES)[number];

export const PARKING_AMENITIES = [
  'covered',
  'cctv',
  'gated',
  'guard',
  'ev_charger',
  'open_24x7',
] as const;
export type ParkingAmenity = (typeof PARKING_AMENITIES)[number];

export type ParkingSpotStatus = 'pending_review' | 'active' | 'paused' | 'rejected';
export type ParkingBookingType = 'hourly' | 'monthly';
export type ParkingBookingStatus =
  | 'pending_payment'
  | 'confirmed'
  | 'checked_in'
  | 'completed'
  | 'cancelled'
  | 'expired';

/** What anyone can see: coarse location only, no street address or access details. */
export interface ParkingSpotPublic {
  id: string;
  title: string;
  description: string;
  spotType: ParkingSpotType;
  vehicleTypes: ParkingVehicleType[];
  locality: string;
  city: string;
  /** Rounded to ~1 km so the exact spot stays private until a booking is confirmed. */
  lat: number | null;
  lng: number | null;
  photos: string[];
  amenities: ParkingAmenity[];
  hourlyPrice: number | null;
  monthlyPrice: number | null;
  availDays: number[];
  availStartMin: number;
  availEndMin: number;
  verified: boolean;
  ratingAvg: number;
  ratingCount: number;
  ownerName?: string;
}

/** Owner / admin view: includes private fields and review state. */
export interface ParkingSpotOwner extends ParkingSpotPublic {
  ownerEmail: string;
  addressLine: string;
  pincode: string;
  accessInstructions: string;
  ownerPhone: string;
  proofUrl: string;
  status: ParkingSpotStatus;
  rejectionReason: string;
  createdAt: string;
}

export interface ParkingBooking {
  id: string;
  spotId: string;
  spotTitle?: string;
  spotCity?: string;
  spotLocality?: string;
  /** Exact address and pin, revealed to the renter once the booking exists. */
  addressLine?: string;
  lat?: number | null;
  lng?: number | null;
  accessInstructions?: string;
  /** Each side sees the other's phone once the booking is confirmed. */
  ownerPhone?: string;
  renterPhone?: string;
  ownerEmail: string;
  renterEmail: string;
  bookingType: ParkingBookingType;
  startsAt: string;
  endsAt: string;
  vehicleType: ParkingVehicleType;
  vehicleNumber: string;
  amountPaise: number;
  platformFeePaise: number;
  ownerPayoutPaise: number;
  status: ParkingBookingStatus;
  holdExpiresAt: string | null;
  /** Shown to the renter; the owner types it back at check-in. Never sent to the owner. */
  accessCode?: string;
  refundPaise: number;
  cancelledBy: 'renter' | 'owner' | 'admin' | null;
  payoutStatus: 'pending' | 'paid' | 'void';
  reviewed?: boolean;
  createdAt: string;
}

export interface ParkingReview {
  bookingId: string;
  rating: number;
  comment: string;
  reviewerName: string;
  createdAt: string;
}
