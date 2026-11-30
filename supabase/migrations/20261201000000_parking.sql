-- Parking spot sharing: owners list society / office / home spots; renters book by the hour or month.
-- Identity is email (same convention as deal_leads / complaint_cases). All reads/writes go through
-- the API with the service role; RLS below only lets a signed-in user see their own rows directly.
-- Requires public.reride_auth_email() and public.reride_is_admin() from 20260711000000_deal_platform_rls.sql.

CREATE EXTENSION IF NOT EXISTS btree_gist;

-- ── Spots ───────────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS parking_spots (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_email text NOT NULL,
  title text NOT NULL CHECK (char_length(title) BETWEEN 3 AND 120),
  description text NOT NULL DEFAULT '',
  spot_type text NOT NULL CHECK (spot_type IN ('society', 'office', 'home', 'other')),
  vehicle_types text[] NOT NULL DEFAULT '{car}',
  -- Exact address / coordinates stay private until a booking is confirmed.
  address_line text NOT NULL,
  locality text NOT NULL DEFAULT '',
  city text NOT NULL,
  state text NOT NULL DEFAULT '',
  pincode text NOT NULL DEFAULT '',
  lat double precision,
  lng double precision,
  photos text[] NOT NULL DEFAULT '{}',
  amenities text[] NOT NULL DEFAULT '{}',
  hourly_price integer CHECK (hourly_price IS NULL OR hourly_price BETWEEN 5 AND 5000),
  monthly_price integer CHECK (monthly_price IS NULL OR monthly_price BETWEEN 100 AND 100000),
  -- Weekly availability in IST: 0 = Sunday … 6 = Saturday; minutes after midnight.
  avail_days smallint[] NOT NULL DEFAULT '{0,1,2,3,4,5,6}',
  avail_start_min smallint NOT NULL DEFAULT 0 CHECK (avail_start_min BETWEEN 0 AND 1439),
  avail_end_min smallint NOT NULL DEFAULT 1440 CHECK (avail_end_min BETWEEN 1 AND 1440),
  access_instructions text NOT NULL DEFAULT '',
  -- Shared with the renter only after payment is confirmed (not OTP-verified in v1).
  owner_phone text NOT NULL DEFAULT '',
  proof_url text NOT NULL DEFAULT '',
  owner_confirmed_permission boolean NOT NULL DEFAULT false,
  status text NOT NULL DEFAULT 'pending_review'
    CHECK (status IN ('pending_review', 'active', 'paused', 'rejected')),
  rejection_reason text NOT NULL DEFAULT '',
  verified boolean NOT NULL DEFAULT false,
  rating_avg numeric(3, 2) NOT NULL DEFAULT 0,
  rating_count integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (hourly_price IS NOT NULL OR monthly_price IS NOT NULL),
  CHECK (avail_end_min > avail_start_min)
);

CREATE INDEX IF NOT EXISTS idx_parking_spots_status_city ON parking_spots (status, lower(city));
CREATE INDEX IF NOT EXISTS idx_parking_spots_owner ON parking_spots (lower(owner_email));

-- ── Bookings ────────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS parking_bookings (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  spot_id uuid NOT NULL REFERENCES parking_spots (id) ON DELETE RESTRICT,
  owner_email text NOT NULL,
  renter_email text NOT NULL,
  booking_type text NOT NULL CHECK (booking_type IN ('hourly', 'monthly')),
  starts_at timestamptz NOT NULL,
  ends_at timestamptz NOT NULL,
  vehicle_type text NOT NULL CHECK (vehicle_type IN ('car', 'bike')),
  vehicle_number text NOT NULL,
  renter_phone text NOT NULL DEFAULT '',
  amount_paise integer NOT NULL CHECK (amount_paise > 0),
  platform_fee_paise integer NOT NULL CHECK (platform_fee_paise >= 0),
  owner_payout_paise integer NOT NULL CHECK (owner_payout_paise >= 0),
  status text NOT NULL DEFAULT 'pending_payment'
    CHECK (status IN ('pending_payment', 'confirmed', 'checked_in', 'completed', 'cancelled', 'expired')),
  hold_expires_at timestamptz,
  access_code text NOT NULL,
  razorpay_order_id text,
  razorpay_payment_id text,
  refund_paise integer NOT NULL DEFAULT 0,
  refund_status text NOT NULL DEFAULT 'none' CHECK (refund_status IN ('none', 'processed', 'failed')),
  cancelled_by text CHECK (cancelled_by IS NULL OR cancelled_by IN ('renter', 'owner', 'admin')),
  cancelled_at timestamptz,
  checked_in_at timestamptz,
  payout_status text NOT NULL DEFAULT 'pending' CHECK (payout_status IN ('pending', 'paid', 'void')),
  payout_paid_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (ends_at > starts_at),
  -- The database, not application code, guarantees a spot is never double-booked.
  -- Only live bookings block a slot; unpaid holds are flipped to 'expired' by the API when stale.
  CONSTRAINT parking_bookings_no_overlap EXCLUDE USING gist (
    spot_id WITH =,
    tstzrange(starts_at, ends_at, '[)') WITH &&
  ) WHERE (status IN ('pending_payment', 'confirmed', 'checked_in'))
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_parking_bookings_payment
  ON parking_bookings (razorpay_payment_id) WHERE razorpay_payment_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_parking_bookings_renter ON parking_bookings (lower(renter_email), starts_at DESC);
CREATE INDEX IF NOT EXISTS idx_parking_bookings_owner ON parking_bookings (lower(owner_email), starts_at DESC);
CREATE INDEX IF NOT EXISTS idx_parking_bookings_spot ON parking_bookings (spot_id, starts_at);

-- ── Reviews (one per completed booking) ─────────────────────────────────────
CREATE TABLE IF NOT EXISTS parking_reviews (
  booking_id uuid PRIMARY KEY REFERENCES parking_bookings (id) ON DELETE CASCADE,
  spot_id uuid NOT NULL REFERENCES parking_spots (id) ON DELETE CASCADE,
  reviewer_email text NOT NULL,
  reviewer_name text NOT NULL DEFAULT '',
  rating smallint NOT NULL CHECK (rating BETWEEN 1 AND 5),
  comment text NOT NULL DEFAULT '' CHECK (char_length(comment) <= 1000),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_parking_reviews_spot ON parking_reviews (spot_id, created_at DESC);

-- ── Row level security ──────────────────────────────────────────────────────
ALTER TABLE parking_spots ENABLE ROW LEVEL SECURITY;
ALTER TABLE parking_bookings ENABLE ROW LEVEL SECURITY;
ALTER TABLE parking_reviews ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Parking spots owner access" ON parking_spots;
CREATE POLICY "Parking spots owner access" ON parking_spots FOR ALL
USING (public.reride_is_admin() OR lower(trim(owner_email)) = public.reride_auth_email())
WITH CHECK (public.reride_is_admin() OR lower(trim(owner_email)) = public.reride_auth_email());

DROP POLICY IF EXISTS "Parking bookings participant read" ON parking_bookings;
CREATE POLICY "Parking bookings participant read" ON parking_bookings FOR SELECT
USING (
  public.reride_is_admin()
  OR lower(trim(owner_email)) = public.reride_auth_email()
  OR lower(trim(renter_email)) = public.reride_auth_email()
);

-- Public listing reads and every booking write go through the API (service role),
-- which hides address / access details and enforces pricing.
DROP POLICY IF EXISTS "Parking reviews reviewer read" ON parking_reviews;
CREATE POLICY "Parking reviews reviewer read" ON parking_reviews FOR SELECT
USING (public.reride_is_admin() OR lower(trim(reviewer_email)) = public.reride_auth_email());
