/**
 * @jest-environment jsdom
 */

const mockMakeProxyThrowingOnThen = (
  impl: Record<string, (...args: unknown[]) => Promise<unknown>>,
) =>
  new Proxy(impl, {
    get(target, prop) {
      if (prop === 'then') {
        throw new Error(`"Proxy.then()" is not implemented on web`);
      }
      return target[prop as string];
    },
  });

const mockStore = new Map<string, string>();

jest.mock('@aparajita/capacitor-secure-storage', () => ({
  SecureStorage: mockMakeProxyThrowingOnThen({
    getItem: async () => {
      throw new Error('SecureStorage.getItem() not implemented on web');
    },
    setItem: async () => {
      throw new Error('SecureStorage.setItem() not implemented on web');
    },
    removeItem: async () => {
      throw new Error('SecureStorage.removeItem() not implemented on web');
    },
  }),
}));

jest.mock('@capacitor/preferences', () => ({
  Preferences: mockMakeProxyThrowingOnThen({
    get: async ({ key }: { key: string }) => ({ value: mockStore.get(key) ?? null }),
    set: async ({ key, value }: { key: string; value: string }) => {
      mockStore.set(key, value);
    },
    remove: async ({ key }: { key: string }) => {
      mockStore.delete(key);
    },
  }),
}));

import { nativeKvGet, nativeKvRemove, nativeKvSet } from '../utils/nativeKeyValueStorage';

describe('nativeKeyValueStorage', () => {
  beforeEach(() => {
    mockStore.clear();
  });

  it('never triggers .then on Capacitor plugin proxies and falls back to Preferences', async () => {
    await expect(nativeKvSet('session_key', 'abc123')).resolves.toBe('preferences');
    await expect(nativeKvGet('session_key')).resolves.toBe('abc123');
    await expect(nativeKvRemove('session_key')).resolves.toBeUndefined();
    await expect(nativeKvGet('session_key')).resolves.toBeNull();
  });
});
