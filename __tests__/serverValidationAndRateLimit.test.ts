import fs from 'node:fs';
import path from 'node:path';
import type { VercelRequest, VercelResponse } from '@vercel/node';
import { resolveGatewayRateLimit } from '../lib/rate-limit-policy.js';
import { getSecurityConfig } from '../utils/security-config.js';

function createMockRes() {
  const headers: Record<string, string> = {};
  let statusCode = 200;
  let body: unknown = undefined;
  const res = {
    setHeader(name: string, value: string) {
      headers[name] = value;
      return res;
    },
    status(code: number) {
      statusCode = code;
      return res;
    },
    json(payload: unknown) {
      body = payload;
      return res;
    },
    end() {
      return res;
    },
  } as unknown as VercelResponse;
  return {
    res,
    get statusCode() {
      return statusCode;
    },
    get body() {
      return body;
    },
    get headers() {
      return headers;
    },
  };
}

describe('Rate limit policy & server validation hardening', () => {
  it('classifies unauthenticated GET /api/sell-car as auth-sensitive and signed-in GET as auth-read', () => {
    const anon = resolveGatewayRateLimit({
      pathname: '/api/sell-car',
      method: 'GET',
      clientIp: '203.0.113.55',
      userEmail: null,
    });
    expect(anon.tier).toBe('auth-sensitive');
    expect(anon.identifier).toBe('ip:203.0.113.55');

    const admin = resolveGatewayRateLimit({
      pathname: '/api/sell-car',
      method: 'GET',
      clientIp: '203.0.113.55',
      userEmail: 'admin@reride.co.in',
    });
    expect(admin.tier).toBe('auth-read');
    expect(admin.identifier).toBe('user:admin@reride.co.in');
  });

  it('defines tight per-endpoint limits for GEOCODE and VEHICLE_PRICING', () => {
    const limits = getSecurityConfig().ENDPOINT_RATE_LIMITS;
    expect(limits.GEOCODE.MAX_REQUESTS).toBeLessThanOrEqual(60);
    expect(limits.GEOCODE.WINDOW_MS).toBe(60 * 1000);
    expect(limits.VEHICLE_PRICING.MAX_REQUESTS).toBeLessThanOrEqual(60);
  });

  it('returns 429 on /api/geocode when rate limit is exceeded without calling upstream fetch', async () => {
    jest.resetModules();
    jest.doMock('../lib/rate-limit-resolver.js', () => ({
      __esModule: true,
      resolveRateLimit: jest
        .fn()
        .mockResolvedValue({ allowed: false, remaining: 0, configured: true }),
    }));
    const fetchSpy = jest.spyOn(global, 'fetch' as never).mockImplementation(jest.fn() as never);
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const { handleGeocode } = require('../server/handlers/geocode.js');

    const mock = createMockRes();
    const req = {
      method: 'GET',
      url: '/api/geocode/search?q=Pune',
      query: { q: 'Pune' },
      headers: {},
    } as unknown as VercelRequest;

    await handleGeocode(req, mock.res);
    expect(mock.statusCode).toBe(429);
    expect(mock.headers['Retry-After']).toBeDefined();
    expect(fetchSpy).not.toHaveBeenCalled();
    fetchSpy.mockRestore();
  });

  it('filters PATCH /api/services updates to allowlisted columns only', async () => {
    jest.resetModules();
    const updateSpy = jest.fn(() => ({
      eq: () => ({
        select: () => ({
          single: async () => ({ data: { id: 'svc_1', active: false }, error: null }),
        }),
      }),
    }));
    jest.doMock('../lib/supabase-admin.js', () => ({
      __esModule: true,
      getSupabaseAdminClient: () => ({
        from: (table: string) => {
          if (table === 'users') {
            return {
              select: () => ({
                eq: () => ({
                  single: async () => ({ data: { role: 'admin' }, error: null }),
                }),
              }),
            };
          }
          return { update: updateSpy };
        },
      }),
    }));
    jest.doMock('../server/auth-request.js', () => ({
      __esModule: true,
      authenticateRequestDual: async () => ({
        isValid: true,
        user: { email: 'admin@reride.co.in', role: 'admin' },
      }),
    }));
    jest.doMock('../lib/api-route-cors.js', () => ({
      __esModule: true,
      applyCors: () => false,
    }));

    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const { handleServices: handler } = require('../server/handlers/services.js');

    const mock = createMockRes();
    const req = {
      method: 'PATCH',
      headers: {},
      body: {
        id: 'svc_1',
        active: false,
        injected_admin_flag: true,
        created_at: '1999-01-01',
      },
    } as unknown as VercelRequest;

    await handler(req, mock.res);
    expect(mock.statusCode).toBe(200);
    expect(updateSpy).toHaveBeenCalledWith({ active: false });

    const emptyMock = createMockRes();
    await handler(
      {
        method: 'PATCH',
        headers: {},
        body: { id: 'svc_1', injected_only: 'x' },
      } as unknown as VercelRequest,
      emptyMock.res
    );
    expect(emptyMock.statusCode).toBe(400);
  });

  it('sanitizes FAQ/support ticket handlers and drops VITE_UNSPLASH_ACCESS_KEY server fallback', () => {
    const platformSrc = fs.readFileSync(
      path.resolve(__dirname, '..', 'server', 'main-api', 'platform-handlers.ts'),
      'utf8'
    );
    const faqSection = platformSrc.slice(
      platformSrc.indexOf('async function handleCreateFAQ'),
      platformSrc.indexOf('async function handleDeleteFAQ')
    );
    expect(faqSection).not.toContain('...faqData');
    expect(faqSection).not.toContain('...updateData');
    expect(platformSrc).toContain('core.sanitizeString(String(ticketData.subject');

    const imgFetchSrc = fs.readFileSync(
      path.resolve(__dirname, '..', 'services', 'vehicleImageFetchService.ts'),
      'utf8'
    );
    expect(imgFetchSrc).not.toContain('VITE_UNSPLASH_ACCESS_KEY');
  });
});
