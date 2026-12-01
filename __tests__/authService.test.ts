/**
 * Auth service tests (Supabase-backed authService.ts).
 *
 * Use require() for the module under test so it loads after jest.mock runs (esbuild + import hoisting).
 */

jest.mock('../services/supabase-auth-service', () => ({
  signInWithGoogle: jest.fn(),
  syncServiceProviderOAuth: jest.fn(),
  syncWithBackend: jest.fn(),
}));

jest.mock('../lib/supabase.js', () => ({
  getSupabaseClient: jest.fn(() => ({
    auth: {
      signInWithOtp: jest.fn().mockResolvedValue({ error: null }),
      verifyOtp: jest.fn().mockResolvedValue({ data: { user: null }, error: null }),
    },
  })),
}));

jest.mock('../utils/authenticatedFetch', () => ({
  authenticatedFetch: jest.fn(),
}));

jest.mock('../services/userService', () => ({
  establishSessionFromBackendAuth: jest.fn(),
}));

const mockConfirm = jest.fn();
const mockSignInWithPhoneNumber = jest.fn();
jest.mock('firebase/app', () => ({
  getApps: () => [],
  initializeApp: jest.fn(() => ({})),
}));
jest.mock('firebase/auth', () => ({
  getAuth: jest.fn(() => ({})),
  RecaptchaVerifier: jest
    .fn()
    .mockImplementation(() => ({ clear: jest.fn(), render: jest.fn().mockResolvedValue(0) })),
  signInWithPhoneNumber: (...args: unknown[]) => mockSignInWithPhoneNumber(...args),
  signOut: jest.fn().mockResolvedValue(undefined),
}));

// eslint-disable-next-line @typescript-eslint/no-require-imports
const authService = require('../services/authService') as typeof import('../services/authService');
const {
  signInWithGoogle,
  syncWithBackend,
  sendOTP,
  verifyOTP,
  initializeRecaptcha,
  resetOtpSessionForTests,
} = authService;

// eslint-disable-next-line @typescript-eslint/no-require-imports
const { authenticatedFetch } = require('../utils/authenticatedFetch') as {
  authenticatedFetch: jest.Mock;
};

const authSvcMock = jest.requireMock('../services/supabase-auth-service') as {
  signInWithGoogle: jest.Mock;
  syncWithBackend: jest.Mock;
};

const supabaseLibMock = jest.requireMock('../lib/supabase.js') as {
  getSupabaseClient: jest.Mock;
};

describe('authService (Supabase)', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    resetOtpSessionForTests();
    globalThis.__IMPORT_META__.env.VITE_OTP_SMS_PROVIDER = '';
    sessionStorage.clear();
    supabaseLibMock.getSupabaseClient.mockImplementation(() => ({
      auth: {
        signInWithOtp: jest.fn().mockResolvedValue({ error: null }),
        verifyOtp: jest.fn().mockResolvedValue({ data: { user: null }, error: null }),
      },
    }));
  });

  describe('signInWithGoogle', () => {
    it('maps success from supabase-auth-service', async () => {
      authSvcMock.signInWithGoogle.mockResolvedValue({
        success: true,
        user: { email: 'a@b.com', name: 'A' },
      });

      const result = await signInWithGoogle();

      expect(result.success).toBe(true);
      expect(result.user).toEqual({ email: 'a@b.com', name: 'A' });
      expect(result.firebaseUser).toEqual(result.user);
    });

    it('maps failure reason', async () => {
      authSvcMock.signInWithGoogle.mockResolvedValue({
        success: false,
        reason: 'Popup blocked',
      });

      const result = await signInWithGoogle();

      expect(result.success).toBe(false);
      expect(result.reason).toBe('Popup blocked');
    });
  });

  describe('syncWithBackend', () => {
    it('delegates to supabase syncWithBackend', async () => {
      const user = { id: 'u1' };
      authSvcMock.syncWithBackend.mockResolvedValue({ success: true, user: user as any });

      const result = await syncWithBackend({ sub: 'x' }, 'customer', 'google');

      expect(authSvcMock.syncWithBackend).toHaveBeenCalledWith({ sub: 'x' }, 'customer', 'google');
      expect(result.success).toBe(true);
      expect(result.user).toEqual(user);
    });
  });

  describe('sendOTP', () => {
    it('uses Supabase signInWithOtp when MessageBot is disabled', async () => {
      const signInWithOtp = jest.fn().mockResolvedValue({ error: null });
      supabaseLibMock.getSupabaseClient.mockReturnValue({
        auth: { signInWithOtp, verifyOtp: jest.fn() },
      } as any);

      const result = await sendOTP('9876543210');

      expect(result.success).toBe(true);
      expect(signInWithOtp).toHaveBeenCalledWith(
        expect.objectContaining({ phone: expect.stringContaining('91') })
      );
    });

    it('uses WhatsApp API when VITE_OTP_SMS_PROVIDER is whatsapp', async () => {
      globalThis.__IMPORT_META__.env.VITE_OTP_SMS_PROVIDER = 'whatsapp';
      authenticatedFetch.mockResolvedValue({
        ok: true,
        json: async () => ({ success: true }),
      } as Response);

      const result = await sendOTP('9876543210');

      expect(result.success).toBe(true);
      expect(authenticatedFetch).toHaveBeenCalledWith(
        '/api/users',
        expect.objectContaining({
          method: 'POST',
          body: expect.stringContaining('send-otp-whatsapp'),
        })
      );
    });

    it('uses MessageBot API when VITE_OTP_SMS_PROVIDER is messagebot', async () => {
      globalThis.__IMPORT_META__.env.VITE_OTP_SMS_PROVIDER = 'messagebot';
      authenticatedFetch.mockResolvedValue({
        ok: true,
        json: async () => ({ success: true }),
      } as Response);

      const result = await sendOTP('9876543210');

      expect(result.success).toBe(true);
      expect(authenticatedFetch).toHaveBeenCalledWith(
        '/api/users',
        expect.objectContaining({
          method: 'POST',
          body: expect.stringContaining('send-otp-messagebot'),
        })
      );
    });

    it('Firebase: maps auth error codes to a readable reason', async () => {
      globalThis.__IMPORT_META__.env.VITE_OTP_SMS_PROVIDER = 'firebase';
      mockSignInWithPhoneNumber.mockRejectedValue(
        Object.assign(new Error('Firebase: Error (auth/billing-not-enabled).'), {
          code: 'auth/billing-not-enabled',
        })
      );

      const result = await sendOTP('9876543210');

      expect(result.success).toBe(false);
      expect(result.reason).toMatch(/temporarily unavailable/);
    });
  });

  describe('verifyOTP', () => {
    it('returns error when phone is missing', async () => {
      const result = await verifyOTP(null, '123456');
      expect(result.success).toBe(false);
      expect(result.reason).toBe('Phone number not found. Please request OTP again.');
    });

    it('WhatsApp: verifies the code on the server and stores the session', async () => {
      globalThis.__IMPORT_META__.env.VITE_OTP_SMS_PROVIDER = 'whatsapp';
      authenticatedFetch
        .mockResolvedValueOnce({
          ok: true,
          json: async () => ({ success: true }),
        } as Response)
        .mockResolvedValueOnce({
          ok: true,
          json: async () => ({ success: true, user: { email: 'p@x' }, accessToken: 'at' }),
        } as Response);

      const sent = await sendOTP('9876543210');
      const result = await verifyOTP(sent.confirmationResult!, '123456', 'customer');

      expect(JSON.parse(authenticatedFetch.mock.calls[1][1].body)).toEqual({
        action: 'verify-otp-whatsapp',
        phoneNumber: '+919876543210',
        otp: '123456',
        role: 'customer',
      });
      expect(result).toEqual({ success: true, sessionComplete: true, appUser: { email: 'p@x' } });
    });

    it('Firebase: confirms code, sends ID token to server, stores session without refresh token (web)', async () => {
      globalThis.__IMPORT_META__.env.VITE_OTP_SMS_PROVIDER = 'firebase';
      mockConfirm.mockResolvedValue({ user: { getIdToken: async () => 'fb-id-token' } });
      mockSignInWithPhoneNumber.mockResolvedValue({ confirm: mockConfirm });
      authenticatedFetch.mockResolvedValue({
        ok: true,
        json: async () => ({ success: true, user: { email: 'p@x' }, accessToken: 'at' }),
      } as Response);

      const sent = await sendOTP('9876543210');
      expect(sent).toEqual({ success: true, confirmationResult: { phone: '+919876543210' } });
      expect(mockSignInWithPhoneNumber).toHaveBeenCalledWith(
        expect.anything(),
        '+919876543210',
        expect.anything()
      );

      const result = await verifyOTP(sent.confirmationResult!, '123456', 'seller');

      expect(mockConfirm).toHaveBeenCalledWith('123456');
      expect(JSON.parse(authenticatedFetch.mock.calls[0][1].body)).toEqual({
        action: 'verify-otp-firebase',
        idToken: 'fb-id-token',
        role: 'seller',
      });
      expect(result).toEqual({ success: true, sessionComplete: true, appUser: { email: 'p@x' } });
      const { establishSessionFromBackendAuth } = jest.requireMock('../services/userService');
      expect(establishSessionFromBackendAuth).toHaveBeenCalledWith(
        expect.objectContaining({ accessToken: 'at', refreshToken: undefined })
      );
    });
  });

  describe('initializeRecaptcha', () => {
    it('is a no-op for Supabase', () => {
      expect(initializeRecaptcha('x')).toBeNull();
    });

    it('Firebase: pre-renders the verifier on open and sendOTP reuses it', async () => {
      globalThis.__IMPORT_META__.env.VITE_OTP_SMS_PROVIDER = 'firebase';
      const { RecaptchaVerifier } = jest.requireMock('firebase/auth') as {
        RecaptchaVerifier: jest.Mock;
      };
      mockSignInWithPhoneNumber.mockResolvedValue({ confirm: mockConfirm });

      initializeRecaptcha();
      await new Promise(r => setTimeout(r, 0));
      expect(RecaptchaVerifier).toHaveBeenCalledTimes(1);
      const prewarmed = RecaptchaVerifier.mock.results[0].value;
      expect(prewarmed.render).toHaveBeenCalled();

      await sendOTP('9876543210');
      expect(RecaptchaVerifier).toHaveBeenCalledTimes(1);
      expect(mockSignInWithPhoneNumber).toHaveBeenCalledWith(
        expect.anything(),
        '+919876543210',
        prewarmed
      );
      expect(prewarmed.clear).toHaveBeenCalled();
    });
  });
});
