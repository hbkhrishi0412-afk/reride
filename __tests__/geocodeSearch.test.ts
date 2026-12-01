jest.mock('../lib/rate-limit-resolver.js', () => ({
  resolveRateLimit: async () => ({ allowed: true, remaining: 29, resetAt: Date.now() + 60_000 }),
}));
jest.mock('../utils/security-config.js', () => ({
  getSecurityConfig: () => ({ ENDPOINT_RATE_LIMITS: { GEOCODE: { WINDOW_MS: 60_000, MAX: 30 } } }),
}));
jest.mock('../utils/trusted-client-ip.js', () => ({ getTrustedClientIP: () => '127.0.0.1' }));

const runSearch = async (q: string) => {
  const { handleGeocode } = await import('../server/handlers/geocode');
  const out = { status: 0, json: undefined as any };
  const res: any = {
    setHeader: () => res,
    status: (s: number) => ((out.status = s), res),
    json: (j: unknown) => ((out.json = j), res),
  };
  await handleGeocode(
    { method: 'GET', url: '/api/geocode/search', query: { q, country: 'in' } } as any,
    res
  );
  return out;
};

describe('geocode forward search', () => {
  const origFetch = global.fetch;
  afterEach(() => {
    global.fetch = origFetch;
  });

  it('uses Photon autocomplete, keeps only Indian results, and falls back to Nominatim when sparse', async () => {
    global.fetch = jest.fn(async (url: string | URL) => {
      const s = String(url);
      if (s.includes('photon.komoot.io')) {
        return {
          ok: true,
          json: async () => ({
            features: [
              {
                properties: {
                  osm_id: 1,
                  name: 'Hotel Annapurna',
                  city: 'Pokhara',
                  countrycode: 'NP',
                },
                geometry: { coordinates: [83.98, 28.2] },
              },
              {
                properties: {
                  osm_id: 2,
                  name: 'Hotel Annapurna',
                  district: 'Panjagutta',
                  city: 'Hyderabad',
                  state: 'Telangana',
                  countrycode: 'IN',
                },
                geometry: { coordinates: [78.45, 17.42] },
              },
            ],
          }),
        } as any;
      }
      return {
        ok: true,
        json: async () => [
          {
            place_id: 99,
            lat: '17.425',
            lon: '78.451',
            display_name: 'Panjagutta, Hyderabad, Telangana, India',
            type: 'suburb',
            class: 'place',
            address: { city: 'Hyderabad', state: 'Telangana' },
            importance: 0.6,
          },
        ],
      } as any;
    }) as any;

    const out = await runSearch('hotel annapurna hyder');
    expect(out.status).toBe(200);
    expect(out.json.results).toHaveLength(2);
    expect(out.json.results[0].displayName).toContain('Hotel Annapurna');
    expect(out.json.results[0].city).toBe('Hyderabad');
    expect(out.json.results.some((r: any) => r.city === 'Pokhara')).toBe(false);
  });

  it('retries with leading words dropped when the full phrase has no hits', async () => {
    global.fetch = jest.fn(async (url: string | URL) => {
      const s = String(url);
      const hit = /[?&]q=rampally&/.test(s); // only the bare area name resolves upstream
      if (s.includes('photon.komoot.io')) {
        return {
          ok: true,
          json: async () => ({
            // Full phrase gets fuzzy junk (as real Photon does), which must not beat the area-name retry.
            features: hit
              ? [
                  {
                    properties: {
                      osm_id: 3,
                      name: 'Rampally',
                      state: 'Telangana',
                      countrycode: 'IN',
                    },
                    geometry: { coordinates: [78.5, 17.5] },
                  },
                ]
              : [
                  {
                    properties: {
                      osm_id: 4,
                      name: 'Ramalayam',
                      district: 'Defence Colony',
                      state: 'Telangana',
                      countrycode: 'IN',
                    },
                    geometry: { coordinates: [78.4, 17.4] },
                  },
                ],
          }),
        } as any;
      }
      return { ok: true, json: async () => [] } as any;
    }) as any;

    const out = await runSearch('havens colony rampally');
    expect(out.status).toBe(200);
    expect(out.json.results.map((r: any) => r.displayName)).toEqual(['Rampally, Telangana']);
  });
});
