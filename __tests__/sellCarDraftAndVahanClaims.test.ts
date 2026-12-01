import { readSellCarDraft, saveSellCarDraft, clearSellCarDraft } from '../utils/sellCarDraft';
import { verifyClaimedVahanSnapshot } from '../lib/vahanVerification';

describe('sell-car draft handoff', () => {
  afterEach(() => clearSellCarDraft());

  it('survives the login redirect and clears on demand; corrupt storage reads as null', () => {
    saveSellCarDraft({ currentStep: 7, carDetails: { make: 'Maruti' } });
    expect(readSellCarDraft<{ currentStep: number; carDetails: Record<string, string> }>()).toEqual(
      {
        currentStep: 7,
        carDetails: { make: 'Maruti' },
      }
    );
    clearSellCarDraft();
    expect(readSellCarDraft()).toBeNull();

    sessionStorage.setItem('reride.sellCarDraft', '{bad');
    expect(readSellCarDraft()).toBeNull();
  });
});

describe('server-side Vahan claim verification', () => {
  const originalFetch = global.fetch;
  const originalToken = process.env.SUREPASS_API_TOKEN;
  // jsdom lacks AbortSignal.timeout (present in Node/Vercel runtime).
  (AbortSignal as unknown as { timeout: (ms: number) => AbortSignal }).timeout = () =>
    new AbortController().signal;

  afterEach(() => {
    global.fetch = originalFetch;
    process.env.SUREPASS_API_TOKEN = originalToken;
  });

  it('drops non-surepass claims without calling Surepass', async () => {
    const fetchMock = jest.fn();
    global.fetch = fetchMock as unknown as typeof fetch;
    process.env.SUREPASS_API_TOKEN = 'test-token';

    await expect(verifyClaimedVahanSnapshot(undefined, 'KA01AB1234')).resolves.toBeNull();
    await expect(
      verifyClaimedVahanSnapshot({ source: 'manual' }, 'KA01AB1234')
    ).resolves.toBeNull();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('stores only the server-verified snapshot for a surepass claim', async () => {
    process.env.SUREPASS_API_TOKEN = 'test-token';
    global.fetch = jest.fn(async () => ({
      ok: true,
      status: 200,
      json: async () => ({ data: { owner_name: 'Asha', manufacturer: 'MARUTI', model: 'SWIFT' } }),
    })) as unknown as typeof fetch;

    const snapshot = await verifyClaimedVahanSnapshot(
      { source: 'surepass', ownerName: 'Forged' },
      ' ka01ab1234 '
    );
    expect(snapshot).toEqual(
      expect.objectContaining({
        source: 'surepass',
        ownerName: 'Asha',
        registrationNumber: 'KA01AB1234',
      })
    );

    global.fetch = jest.fn(async () => ({
      ok: false,
      status: 404,
      json: async () => ({}),
    })) as unknown as typeof fetch;
    await expect(
      verifyClaimedVahanSnapshot({ source: 'surepass' }, 'KA01AB1234')
    ).resolves.toBeNull();
  });
});
