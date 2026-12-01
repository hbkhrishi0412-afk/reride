// Gatekeeping checks for /api/parking: auth, admin role, and input validation run before any DB write.
const mockState = {
  user: null as null | { email: string; role: string },
  // When set, every query resolves to this single row (enough to walk the booking path).
  row: null as null | Record<string, unknown>,
  updates: [] as Record<string, unknown>[],
};

// Chainable stand-in for the Supabase query builder: every call returns itself, awaiting yields the canned result.
const mockChain: unknown = new Proxy(() => undefined, {
  get: (_t, p) =>
    p === 'then'
      ? (resolve: (v: unknown) => void) => resolve({ data: mockState.row ?? [], count: 0, error: null })
      : p === 'update'
        ? (patch: Record<string, unknown>) => (mockState.updates.push(patch), mockChain)
        : () => mockChain,
});

jest.mock('../server/handler-shared.js', () => ({
  USE_SUPABASE: true,
  getSupabaseAdminClient: () => ({ from: () => mockChain }),
  supabaseUserService: { findByEmail: async (email: string) => ({ email, name: 'Test', role: mockState.user?.role }) },
  authenticateRequestDual: async () => (mockState.user ? { isValid: true, user: mockState.user } : { isValid: false }),
  sanitizeString: async (s: string) => s,
}));
jest.mock('../server/insert-app-notification.js', () => ({ insertAppNotifications: async () => undefined }));
jest.mock('../lib/razorpay.js', () => ({
  createRazorpayOrderForAmount: async () => ({ ok: false, status: 503, reason: 'Online payments are not configured.' }),
}));

const call = async (method: string, action: string, body: object = {}, query: object = {}) => {
  const { handleParking } = await import('../server/handlers/parking');
  const out = { status: 0, json: undefined as any };
  const res: any = { status: (s: number) => ((out.status = s), res), json: (j: unknown) => ((out.json = j), res) };
  await handleParking({ method, query: { action, ...query }, body } as any, res, {} as any);
  return out;
};

describe('parking handler gatekeeping', () => {
  beforeEach(() => {
    mockState.user = null;
    mockState.row = null;
    mockState.updates = [];
  });

  it('lets an owner remove only a finished booking, and only from their own side', async () => {
    mockState.user = { email: 'owner@x.in', role: 'customer' };
    const id = '33333333-3333-4333-8333-333333333333';
    mockState.row = { id, owner_email: 'owner@x.in', renter_email: 'renter@x.in', status: 'confirmed' };
    expect((await call('POST', 'hide-booking', { bookingId: id })).status).toBe(400);
    mockState.row = { id, owner_email: 'owner@x.in', renter_email: 'renter@x.in', status: 'completed' };
    expect((await call('POST', 'hide-booking', { bookingId: id })).status).toBe(200);
    expect(mockState.updates).toEqual([{ owner_hidden: true }]);
  });

  it('never turns a finished pay-at-spot stay into a ReRide payout', async () => {
    mockState.user = { email: 'renter@x.in', role: 'customer' };
    await call('GET', 'my-bookings');
    expect(mockState.updates.some((u) => u.status === 'completed')).toBe(true);
    expect(mockState.updates.some((u) => u.payout_status === 'pending')).toBe(false);
  });

  it('lets anyone browse', async () => {
    expect((await call('GET', 'search')).status).toBe(200);
  });

  it('requires sign-in for host and renter actions', async () => {
    for (const [m, a] of [['POST', 'create-spot'], ['POST', 'book'], ['GET', 'my-bookings']]) {
      expect((await call(m, a)).status).toBe(401);
    }
  });

  it('keeps admin actions away from regular users', async () => {
    mockState.user = { email: 'u@x.in', role: 'customer' };
    expect((await call('GET', 'admin-payouts')).status).toBe(403);
    expect((await call('POST', 'admin-mark-paid', { bookingIds: [] })).status).toBe(403);
  });

  it('rejects malformed input and unknown actions', async () => {
    mockState.user = { email: 'u@x.in', role: 'customer' };
    expect((await call('POST', 'create-spot', { title: '' })).status).toBe(400);
    expect((await call('POST', 'book', { spotId: 'nope' })).status).toBe(400);
    expect((await call('POST', 'whatever')).status).toBe(404);
  });

  it('reserves a pay-at-spot booking immediately with access code and 1h deadline', async () => {
    mockState.user = { email: 'renter@x.in', role: 'customer' };
    const id = '11111111-1111-4111-8111-111111111111';
    const start = new Date(Math.ceil((Date.now() + 86_400_000) / 1_800_000) * 1_800_000).toISOString();
    mockState.row = {
      id, spot_id: id, owner_email: 'owner@x.in', renter_email: 'renter@x.in', status: 'pending_payment',
      title: 'Panjagutta', address_line: '123 Main Rd', access_instructions: 'Gate 2', owner_phone: '9999999999',
      vehicle_types: ['car'], hourly_price: 40, monthly_price: null,
      avail_days: [0, 1, 2, 3, 4, 5, 6], avail_start_min: 0, avail_end_min: 1440,
      booking_type: 'hourly', starts_at: start, ends_at: start, vehicle_type: 'car', vehicle_number: 'TS09AB1234',
      amount_paise: 8000, platform_fee_paise: 0, owner_payout_paise: 8000, access_code: '654321',
      hold_expires_at: new Date(new Date(start).getTime() - 3_600_000).toISOString(), payout_status: 'void',
    };
    // Note: status on spot check is 'active' for the real DB; our single-row stub returns the same row, so set status:'active' isn't needed because mockChain ignores .eq().
    const out = await call('POST', 'book', {
      spotId: id, vehicleType: 'car', vehicleNumber: 'TS09AB1234', renterPhone: '9876543210', mode: 'hourly', start, hours: 2,
    });
    expect(out.status).toBe(201);
    expect(out.json.booking.accessCode).toBe('654321');
    expect(out.json.booking.addressLine).toBe('123 Main Rd');
    expect(out.json.booking.ownerPhone).toBe('9999999999');
  });

  it('lets the owner mark a pending booking as paid', async () => {
    mockState.user = { email: 'owner@x.in', role: 'customer' };
    const id = '22222222-2222-4222-8222-222222222222';
    mockState.row = { id, owner_email: 'owner@x.in', renter_email: 'renter@x.in', status: 'pending_payment', vehicle_number: 'TS09AB1234' };
    const out = await call('POST', 'mark-paid', { bookingId: id });
    expect(out.status).toBe(200);
    expect(out.json.success).toBe(true);
  });
});
