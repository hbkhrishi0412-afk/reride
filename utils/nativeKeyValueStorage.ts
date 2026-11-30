/**
 * Native key/value storage with graceful backend selection.
 *
 * - Prefers encrypted SecureStorage (iOS Keychain / Android Keystore) when the native plugin is registered.
 * - Falls back to @capacitor/preferences when SecureStorage is unavailable. This matters on iOS, where
 *   @aparajita/capacitor-secure-storage ships as a CocoaPods-only plugin and is therefore NOT linked into
 *   the Swift Package Manager (CapApp-SPM) build. Without this fallback, iPhone users would be silently
 *   logged out on app restart because the native Keychain calls reject.
 *
 * @capacitor/preferences IS SPM-compatible and already installed, so it guarantees persistence everywhere.
 */

let secureUnavailable = false;

/** Serialize native I/O — concurrent SecureStorage/Preferences writes can hang on some devices. */
let kvQueue: Promise<unknown> = Promise.resolve();

const NATIVE_KV_TIMEOUT_MS = 8_000;

function withNativeKvLock<T>(label: string, op: () => Promise<T>): Promise<T> {
  const run = async (): Promise<T> => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const timeout = new Promise<never>((_, reject) => {
      timer = setTimeout(
        () => reject(new Error(`Native storage timed out (${label})`)),
        NATIVE_KV_TIMEOUT_MS,
      );
    });
    try {
      return await Promise.race([op(), timeout]);
    } finally {
      if (timer !== undefined) clearTimeout(timer);
    }
  };
  const chained = kvQueue.then(run, run);
  kvQueue = chained.catch(() => {});
  return chained;
}

async function trySecure(): Promise<{
  plugin: typeof import('@aparajita/capacitor-secure-storage').SecureStorage;
} | null> {
  if (secureUnavailable) return null;
  try {
    const { SecureStorage } = await import('@aparajita/capacitor-secure-storage');
    // Wrap in a plain object so `async` return never probes `.then` on Capacitor's Proxy.
    return { plugin: SecureStorage };
  } catch {
    secureUnavailable = true;
    return null;
  }
}

async function preferences(): Promise<{
  plugin: typeof import('@capacitor/preferences').Preferences;
}> {
  const { Preferences } = await import('@capacitor/preferences');
  return { plugin: Preferences };
}

export type KvBackend = 'secure' | 'preferences' | 'none';

export async function nativeKvGet(key: string): Promise<string | null> {
  return withNativeKvLock(`get:${key}`, async () => {
    const secure = await trySecure();
    if (secure) {
      try {
        return await secure.plugin.getItem(key);
      } catch {
        // Native Keychain not implemented (e.g. iOS SPM build) — switch to Preferences for the session.
        secureUnavailable = true;
      }
    }
    try {
      const prefs = await preferences();
      const res = await prefs.plugin.get({ key });
      return res.value ?? null;
    } catch {
      return null;
    }
  });
}

export async function nativeKvSet(key: string, value: string): Promise<KvBackend> {
  return withNativeKvLock(`set:${key}`, async () => {
    const secure = await trySecure();
    if (secure) {
      try {
        await secure.plugin.setItem(key, value);
        return 'secure';
      } catch {
        secureUnavailable = true;
      }
    }
    try {
      const prefs = await preferences();
      await prefs.plugin.set({ key, value });
      return 'preferences';
    } catch {
      return 'none';
    }
  });
}

export async function nativeKvRemove(key: string): Promise<void> {
  await withNativeKvLock(`remove:${key}`, async () => {
    const secure = await trySecure();
    if (secure) {
      try {
        await secure.plugin.removeItem(key);
      } catch {
        secureUnavailable = true;
      }
    }
    // Always clear the Preferences fallback copy too, so a key can never linger in either store.
    try {
      const prefs = await preferences();
      await prefs.plugin.remove({ key });
    } catch {
      /* ignore */
    }
  });
}
