/**
 * Native Google Sign-In (Credential Manager on Android, Google SDK on iOS) via
 * @capawesome/capacitor-google-sign-in. Tokens are exchanged with Supabase using
 * signInWithIdToken — no Chrome Custom Tab for the OAuth round-trip.
 *
 * Requires VITE_GOOGLE_WEB_CLIENT_ID = OAuth **Web application** client ID from Google Cloud
 * (same type as Supabase Google provider uses). Android also needs an Android OAuth client
 * with your app SHA-1 + package com.reride.app registered in the same GCP project.
 */

import { Capacitor } from '@capacitor/core';

const GOOGLE_SCOPES = [
  'openid',
  'https://www.googleapis.com/auth/userinfo.email',
  'https://www.googleapis.com/auth/userinfo.profile',
] as const;

let initPromise: Promise<void> | null = null;
type GoogleSignInPlugin = {
  initialize: (opts: { clientId: string; scopes: string[] }) => Promise<void>;
  signIn: () => Promise<{ idToken?: string; accessToken?: string | null }>;
  signOut: () => Promise<void>;
};
let googleSignInPlugin: GoogleSignInPlugin | null = null;

export function getNativeGoogleWebClientId(): string | undefined {
  if (typeof window === 'undefined') return undefined;
  const id = import.meta.env.VITE_GOOGLE_WEB_CLIENT_ID?.trim();
  return id || undefined;
}

/** True on native Capacitor when a Web client ID is configured (try native sign-in first). */
export function shouldTryNativeGoogleSignIn(): boolean {
  if (typeof window === 'undefined') return false;
  if (!getNativeGoogleWebClientId()) return false;
  const p = Capacitor.getPlatform();
  return p === 'android' || p === 'ios';
}

async function loadGoogleSignInPlugin(): Promise<GoogleSignInPlugin> {
  if (googleSignInPlugin) return googleSignInPlugin;
  const mod = await import('@capawesome/capacitor-google-sign-in');
  googleSignInPlugin = mod.GoogleSignIn as GoogleSignInPlugin;
  return googleSignInPlugin;
}

async function ensureGoogleSignInInitialized(clientId: string): Promise<GoogleSignInPlugin> {
  if (!initPromise) {
    initPromise = (async () => {
      const plugin = await loadGoogleSignInPlugin();
      await plugin.initialize({
        clientId,
        scopes: [...GOOGLE_SCOPES],
      });
    })().catch((err: unknown) => {
      initPromise = null;
      throw err;
    });
  }
  await initPromise;
  return loadGoogleSignInPlugin();
}

/**
 * Pre-load Google Sign-In on native (Android/iOS) so the first tap is faster
 * (typical app behavior: SDK ready before the user opens the login screen).
 */
export function warmUpNativeGoogleSignIn(): void {
  if (!shouldTryNativeGoogleSignIn()) return;
  const id = getNativeGoogleWebClientId();
  if (!id) return;
  void ensureGoogleSignInInitialized(id).catch(() => {
    /* next sign-in tap will retry initialize */
  });
}

function isUserCanceledError(e: unknown): boolean {
  if (!e || typeof e !== 'object') return false;
  const o = e as { code?: string; message?: string };
  const code = (o.code || '').toString();
  if (code === 'SIGN_IN_CANCELED' || code.includes('CANCEL')) return true;
  const msg = (o.message || '').toLowerCase();
  return msg.includes('cancel') || msg.includes('canceled') || msg.includes('cancelled');
}

/** Maps Credential Manager / Play Services errors to actionable copy for the login UI. */
export function formatNativeGoogleSignInError(err: unknown): string {
  const o =
    err && typeof err === 'object' ? (err as { code?: string | number; message?: string }) : null;
  const code = String(o?.code ?? '');
  const msg = (o?.message || (err instanceof Error ? err.message : '') || '').toLowerCase();

  if (code === '10' || msg.includes('developer_error') || msg.includes('developer error')) {
    return (
      'Google Sign-In is not configured for this app build. In Google Cloud Console add an Android OAuth ' +
      'client for package com.reride.app with your debug/release SHA-1, list the Web + Android client IDs in ' +
      'Supabase → Authentication → Providers → Google, then rebuild the app (npm run android:bundle).'
    );
  }
  if (code === '7' || msg.includes('network')) {
    return 'Network error during Google Sign-In. Check your connection and try again.';
  }
  if (code === '8' || msg.includes('internal')) {
    return 'Google Sign-In is temporarily unavailable. Update Google Play Services and try again.';
  }
  if (msg.includes('nonce')) {
    return (
      'Google Sign-In nonce mismatch. In Supabase → Authentication → Providers → Google enable ' +
      '"Skip nonce check" (or align nonce in your Google provider settings), then try again.'
    );
  }
  if (msg.includes('id token') || msg.includes('id_token')) {
    return 'Google did not return a valid sign-in token. Confirm VITE_GOOGLE_WEB_CLIENT_ID matches your Google Cloud Web OAuth client and rebuild the app.';
  }
  if (err instanceof Error && err.message.trim()) {
    return err.message;
  }
  return 'Google Sign-In failed. Confirm Google Cloud + Supabase Google provider settings, then rebuild the app.';
}

/**
 * Presents the system Google account picker and returns ID (and optional access) tokens.
 */
export async function signInWithGoogleNative(): Promise<{
  idToken: string;
  accessToken: string | null;
}> {
  const clientId = getNativeGoogleWebClientId();
  if (!clientId) {
    throw new Error('VITE_GOOGLE_WEB_CLIENT_ID is not set');
  }
  const GoogleSignIn = await ensureGoogleSignInInitialized(clientId);
  try {
    const result = await GoogleSignIn.signIn();
    if (!result?.idToken) {
      throw new Error('Google did not return an ID token');
    }
    return { idToken: result.idToken, accessToken: result.accessToken ?? null };
  } catch (e: unknown) {
    if (isUserCanceledError(e)) {
      const err = new Error('Sign in was canceled');
      err.name = 'AbortError';
      throw err;
    }
    throw e;
  }
}

/** Clears native Google session state (best-effort after Supabase sign-out). */
export async function signOutGoogleNativeIfAvailable(): Promise<void> {
  if (!shouldTryNativeGoogleSignIn()) return;
  try {
    const GoogleSignIn = await loadGoogleSignInPlugin();
    await GoogleSignIn.signOut();
  } catch {
    /* ignore */
  }
}
