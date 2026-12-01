/**
 * supabase-auth-service.ts — Core Supabase authentication service
 *
 * All auth operations (sign-in, sign-up, OTP, password reset, etc.)
 * are handled through Supabase Auth.
 */

import { Capacitor } from '@capacitor/core';
import { getSupabaseClient } from '../lib/supabase.js';
import type { User as SupabaseAuthUser, Session } from '@supabase/supabase-js';
import type { User } from '../types.js';
import { formatSupabaseError } from '../utils/errorUtils.js';
import { authenticatedFetch, handleApiResponse } from '../utils/authenticatedFetch.js';
import { resolveSupabaseAccessTokenForApi } from '../utils/authStorage.js';
import {
  formatNativeGoogleSignInError,
  getNativeGoogleWebClientId,
  shouldTryNativeGoogleSignIn,
  signInWithGoogleNative,
  signOutGoogleNativeIfAvailable,
} from '../utils/nativeGoogleSignIn.js';
import {
  isMobileWebBrowser,
  shouldTryWebGoogleIdToken,
  signInWithGoogleWebIdToken,
} from '../utils/webGoogleSignIn.js';
import {
  getNativeOAuthRedirectUrl,
  openGoogleOAuthUrl,
  shouldUseNativeGoogleOAuthFlow,
} from '../utils/oauthMobile.js';
import { clearSupabaseAuthStorage } from '../utils/authStorage.js';

// ── Shared result types ─────────────────────────────────────────────────────

interface AuthResult<T = unknown> {
  success: boolean;
  reason?: string;
  data?: T;
}

interface OAuthSignInResult extends AuthResult {
  /**
   * Null: native id-token sign-in or OAuth opened in Custom Tab (session in app via Supabase).
   * String: web OAuth URL to navigate to.
   */
  user?: { redirectUrl: string | null };
  /** Present after native `signInWithIdToken` succeeds. */
  session?: Session | null;
  /** True when Chrome / Safari was opened — session is completed via deep link + AppProvider. */
  pendingExternalAuth?: boolean;
}

interface CredentialSignInResult extends AuthResult {
  user?: SupabaseAuthUser | null;
  session?: Session | null;
}

interface BackendSyncResult extends AuthResult {
  user?: User;
}

// ── Helpers ─────────────────────────────────────────────────────────────────

function wrapError(error: unknown, fallbackMessage: string): string {
  if (error instanceof Error) {
    return formatSupabaseError(error.message) || fallbackMessage;
  }
  return fallbackMessage;
}

// ── Google Sign-In ──────────────────────────────────────────────────────────

/**
 * OAuth return URL (no `#` fragment). Must be listed under Supabase → Authentication →
 * URL Configuration → Redirect URLs (e.g. `https://www.reride.co.in/**`,
 * `https://reride.co.in/**`, `https://appassets.androidplatform.net/**`,
 * `http://localhost:5173/**`, `com.reride.app://oauth-callback` (Android Custom Tab / PKCE return).
 *
 * MUST use the **current document origin** (never force www): Supabase PKCE stores the
 * code_verifier in localStorage per-origin. If the user is on `https://reride.co.in` but
 * `redirectTo` is `https://www.reride.co.in`, the callback runs on www without the verifier
 * and no session is created (user stays "Guest").
 */
export function getOAuthRedirectUrl(): string | undefined {
  if (typeof window === 'undefined') return undefined;
  const native = getNativeOAuthRedirectUrl();
  if (native) return native;
  try {
    const u = new URL(window.location.href);
    // Stale ?code= / ?error= (e.g. back button, interrupted flow) would poison the next OAuth round-trip.
    u.searchParams.delete('code');
    u.searchParams.delete('state');
    u.searchParams.delete('error');
    u.searchParams.delete('error_description');
    const pathAndQuery = `${u.pathname}${u.search}`;
    return `${u.origin}${pathAndQuery}`;
  } catch {
    const { origin, pathname, search } = window.location;
    return `${origin}${pathname}${search || ''}`;
  }
}

/**
 * Build a hash-based redirect URL for email auth links.
 * Using `/#/...` works on static hosting and mobile WebViews.
 */
function getEmailAuthRedirectUrl(path: string): string | undefined {
  if (typeof window === 'undefined') return undefined;
  const fallbackOrigin =
    (import.meta as ImportMeta).env?.VITE_APP_URL?.trim() || 'https://www.reride.co.in';
  const currentOrigin = window.location.origin;
  const isLocalOrigin = currentOrigin.includes('localhost') || currentOrigin.includes('127.0.0.1');
  const origin = isLocalOrigin ? fallbackOrigin : currentOrigin;
  const normalizedPath = path.startsWith('/') ? path : `/${path}`;
  return `${origin}/#${normalizedPath}`;
}

function mapGoogleProviderError(message: string): string | undefined {
  const m = message.toLowerCase();
  if (
    m.includes('unsupported provider') ||
    (m.includes('provider') && (m.includes('not enabled') || m.includes('disabled')))
  ) {
    return (
      'Google sign-in is not enabled for this project. In the Supabase Dashboard open ' +
      'Authentication → Providers → Google, turn it on, and add the Web Client ID and secret ' +
      'from Google Cloud Console (OAuth 2.0). Also add this app URL under Redirect URLs.'
    );
  }
  if (m.includes('redirect_uri') && m.includes('mismatch')) {
    return (
      'Google rejected the return URL (redirect_uri_mismatch). In Google Cloud Console → ' +
      'APIs & Services → Credentials → your OAuth 2.0 Web client → Authorized redirect URIs, add exactly: ' +
      'https://pqtrsoytudolnvuydvfo.supabase.co/auth/v1/callback ' +
      '(copy the same URL from Supabase → Authentication → Providers → Google). ' +
      'Do not put www.reride.co.in there — that belongs in Supabase Redirect URLs only.'
    );
  }
  if (m.includes('malformed')) {
    return (
      'Google sign-in was interrupted on this browser. Close the Google tab, return here, and try again ' +
      'using the Google account already signed into the browser (avoid “Use another account” on mobile).'
    );
  }
  if (m.includes('access_denied') || m.includes('user denied')) {
    return 'Sign in was canceled.';
  }
  if (m.includes('nonce')) {
    return (
      'Google Sign-In nonce mismatch. In Supabase → Authentication → Providers → Google enable ' +
      '"Skip nonce check", then try again.'
    );
  }
  if (m.includes('bad id token') || m.includes('invalid id token')) {
    return (
      'Google token was rejected. Confirm the Web + Android OAuth client IDs are listed in ' +
      'Supabase → Authentication → Providers → Google and rebuild the app.'
    );
  }
  return undefined;
}

const NATIVE_GOOGLE_SIGN_IN_TIMEOUT_MS = 45_000;
/** Long enough for mobile GIS button overlay (user may take a moment to tap). */
const WEB_GOOGLE_ID_TOKEN_TIMEOUT_MS = 130_000;

async function exchangeGoogleIdToken(
  idToken: string,
  accessToken?: string | null
): Promise<OAuthSignInResult> {
  const supabase = getSupabaseClient();
  const { data, error } = await supabase.auth.signInWithIdToken({
    provider: 'google',
    token: idToken,
    access_token: accessToken ?? undefined,
  });
  if (error) {
    const mapped = mapGoogleProviderError(error.message || '');
    return {
      success: false,
      reason: mapped || formatSupabaseError(error.message || 'Failed to sign in with Google'),
    };
  }
  return { success: true, user: { redirectUrl: null }, session: data.session ?? null };
}

export const signInWithGoogle = async (): Promise<OAuthSignInResult> => {
  try {
    const supabase = getSupabaseClient();
    const useExternalBrowser = shouldUseNativeGoogleOAuthFlow();

    if (useExternalBrowser && shouldTryNativeGoogleSignIn()) {
      try {
        const nativeSignIn = signInWithGoogleNative();
        const { idToken, accessToken } = await Promise.race([
          nativeSignIn,
          new Promise<never>((_, reject) => {
            setTimeout(
              () => reject(new Error('Google sign-in timed out. Please try again.')),
              NATIVE_GOOGLE_SIGN_IN_TIMEOUT_MS
            );
          }),
        ]);
        return await exchangeGoogleIdToken(idToken, accessToken);
      } catch (nativeErr: unknown) {
        const name = nativeErr instanceof Error ? nativeErr.name : '';
        if (name === 'AbortError') {
          return { success: false, reason: 'Sign in was canceled' };
        }
        const formatted = formatNativeGoogleSignInError(nativeErr);
        // When a Web client ID is configured we expect native sign-in on Android/iOS.
        // Browser OAuth in embedded WebViews is blocked by Google; Custom Tab fallback is unreliable.
        if (getNativeGoogleWebClientId()) {
          console.warn('[ReRide] Native Google Sign-In failed:', nativeErr);
          return { success: false, reason: formatted };
        }
        console.warn(
          '[ReRide] Native Google Sign-In failed; falling back to Supabase browser OAuth.',
          nativeErr
        );
      }
    }

    // Website: GIS One Tap / button → id token (avoids Google mobile OAuth consent 400).
    // Desktop may fall back to full-page OAuth; mobile must not (consent often returns
    // "400 malformed" after account pick — known Google mobile browser issue).
    if (!useExternalBrowser && shouldTryWebGoogleIdToken()) {
      try {
        const { idToken } = await Promise.race([
          signInWithGoogleWebIdToken(),
          new Promise<never>((_, reject) => {
            setTimeout(
              () => reject(new Error('Google sign-in timed out. Please try again.')),
              WEB_GOOGLE_ID_TOKEN_TIMEOUT_MS
            );
          }),
        ]);
        return await exchangeGoogleIdToken(idToken);
      } catch (webErr: unknown) {
        const name = webErr instanceof Error ? webErr.name : '';
        if (name === 'AbortError') {
          return { success: false, reason: 'Sign in was canceled' };
        }
        if (isMobileWebBrowser()) {
          console.warn('[ReRide] Mobile web Google ID-token sign-in failed:', webErr);
          return {
            success: false,
            reason:
              (webErr instanceof Error && webErr.message) ||
              'Google sign-in could not finish on this browser. Close other Google tabs and try again, or use email/OTP.',
          };
        }
        if (name !== 'GisUnavailableError') {
          console.warn(
            '[ReRide] Web Google ID-token sign-in failed; falling back to OAuth.',
            webErr
          );
        }
      }
    }

    // Mobile web: never open full-page Google OAuth — consent URL frequently 400s.
    if (!useExternalBrowser && isMobileWebBrowser()) {
      return {
        success: false,
        reason:
          'Google sign-in is temporarily unavailable in this mobile browser. Try email/OTP, or open ReRide on desktop.',
      };
    }

    const redirectTo = getOAuthRedirectUrl();

    // Do not set `scopes` here. Supabase + GoTrue already send the right Google OpenID
    // scopes; an extra `scopes` string can be merged into a duplicate/invalid `scope=`
    // param and cause accounts.google.com to return 400 "The request is malformed".
    const { data, error } = await supabase.auth.signInWithOAuth({
      provider: 'google',
      options: {
        redirectTo,
        skipBrowserRedirect: useExternalBrowser,
      },
    });

    if (error) {
      const mapped = mapGoogleProviderError(error.message || '');
      return {
        success: false,
        reason: mapped || formatSupabaseError(error.message || 'Failed to sign in with Google'),
      };
    }

    if (!data?.url) {
      return {
        success: false,
        reason: 'Could not start Google sign-in. Please try again.',
      };
    }

    if (useExternalBrowser) {
      await openGoogleOAuthUrl(data.url);
      return { success: true, user: { redirectUrl: null }, pendingExternalAuth: true };
    }

    return { success: true, user: { redirectUrl: data.url } };
  } catch (error: unknown) {
    return { success: false, reason: wrapError(error, 'Failed to sign in with Google') };
  }
};

// ── Email / Password Sign-In ────────────────────────────────────────────────

export const signInWithEmail = async (
  email: string,
  password: string
): Promise<CredentialSignInResult> => {
  try {
    const supabase = getSupabaseClient();

    const { data, error } = await supabase.auth.signInWithPassword({
      email: email.toLowerCase().trim(),
      password,
    });

    if (error) {
      return {
        success: false,
        reason: formatSupabaseError(error.message || 'Invalid email or password'),
      };
    }

    return { success: true, user: data.user, session: data.session };
  } catch (error: unknown) {
    return { success: false, reason: wrapError(error, 'Failed to sign in') };
  }
};

// ── Email / Password Sign-Up ────────────────────────────────────────────────

export const signUpWithEmail = async (
  email: string,
  password: string,
  metadata?: { name?: string; mobile?: string; role?: string }
): Promise<CredentialSignInResult> => {
  try {
    const supabase = getSupabaseClient();

    const { data, error } = await supabase.auth.signUp({
      email: email.toLowerCase().trim(),
      password,
      options: {
        data: metadata || {},
        emailRedirectTo: getEmailAuthRedirectUrl('/login'),
      },
    });

    if (error) {
      return {
        success: false,
        reason: formatSupabaseError(error.message || 'Failed to create account'),
      };
    }

    return { success: true, user: data.user, session: data.session };
  } catch (error: unknown) {
    return {
      success: false,
      reason: wrapError(error, 'Failed to create account'),
    };
  }
};

// ── Sign Out ────────────────────────────────────────────────────────────────

export const signOut = async (): Promise<AuthResult> => {
  try {
    const supabase = getSupabaseClient();
    const { error } = await supabase.auth.signOut({ scope: 'local' });

    if (error) {
      return { success: false, reason: formatSupabaseError(error.message) };
    }
    await signOutGoogleNativeIfAvailable();
    return { success: true };
  } catch (error: unknown) {
    return { success: false, reason: wrapError(error, 'Failed to sign out') };
  } finally {
    clearSupabaseAuthStorage();
  }
};

// ── Session helpers ─────────────────────────────────────────────────────────

export const getSession = async (): Promise<{
  success: boolean;
  session?: Session | null;
  user?: SupabaseAuthUser | null;
  reason?: string;
}> => {
  try {
    const supabase = getSupabaseClient();
    const {
      data: { session },
      error,
    } = await supabase.auth.getSession();

    if (error) {
      return { success: false, reason: formatSupabaseError(error.message) };
    }
    return { success: true, session, user: session?.user ?? null };
  } catch (error: unknown) {
    return {
      success: false,
      reason: wrapError(error, 'Failed to get session'),
    };
  }
};

/**
 * Resolves a Supabase access token for `Authorization: Bearer` on API calls.
 * Proactively calls `refreshSession` when the access token is missing or expires
 * within ~60s so the server (getUser) does not see an expired JWT.
 */
export const getValidAccessToken = async (): Promise<{
  success: boolean;
  accessToken?: string;
  reason?: string;
}> => {
  try {
    const supabase = getSupabaseClient();
    const {
      data: { session },
      error,
    } = await supabase.auth.getSession();
    if (error) {
      return { success: false, reason: formatSupabaseError(error.message) };
    }

    const accessToken = session?.access_token;
    const expSec = session?.expires_at;
    const stillValid =
      Boolean(accessToken) && (typeof expSec !== 'number' || expSec * 1000 > Date.now() + 60_000);

    if (stillValid) {
      return { success: true, accessToken: accessToken! };
    }

    const { data, error: refError } = await supabase.auth.refreshSession();
    if (refError) {
      return { success: false, reason: formatSupabaseError(refError.message) };
    }
    const t = data.session?.access_token;
    if (!t) {
      return { success: false, reason: 'Not authenticated' };
    }
    return { success: true, accessToken: t };
  } catch (error: unknown) {
    return { success: false, reason: wrapError(error, 'Failed to get access token') };
  }
};

export const getCurrentUser = async (): Promise<{
  success: boolean;
  user?: SupabaseAuthUser | null;
  reason?: string;
}> => {
  try {
    const supabase = getSupabaseClient();
    const {
      data: { user },
      error,
    } = await supabase.auth.getUser();

    if (error) {
      return { success: false, reason: formatSupabaseError(error.message) };
    }
    return { success: true, user };
  } catch (error: unknown) {
    return {
      success: false,
      reason: wrapError(error, 'Failed to get current user'),
    };
  }
};

export const refreshSession = async (): Promise<{
  success: boolean;
  session?: Session | null;
  reason?: string;
}> => {
  try {
    const supabase = getSupabaseClient();
    const {
      data: { session },
      error,
    } = await supabase.auth.refreshSession();

    if (error) {
      return { success: false, reason: formatSupabaseError(error.message) };
    }
    return { success: true, session };
  } catch (error: unknown) {
    return {
      success: false,
      reason: wrapError(error, 'Failed to refresh session'),
    };
  }
};

// ── Password Reset ──────────────────────────────────────────────────────────

export const resetPassword = async (email: string): Promise<AuthResult> => {
  try {
    const supabase = getSupabaseClient();
    const { error } = await supabase.auth.resetPasswordForEmail(email.toLowerCase().trim(), {
      redirectTo: getEmailAuthRedirectUrl('/forgot-password'),
    });

    if (error) {
      return {
        success: false,
        reason: formatSupabaseError(error.message) || 'Failed to send password reset email',
      };
    }
    return { success: true };
  } catch (error: unknown) {
    return {
      success: false,
      reason: wrapError(error, 'Failed to send password reset email'),
    };
  }
};

export const updatePassword = async (newPassword: string): Promise<AuthResult> => {
  try {
    const supabase = getSupabaseClient();
    const { error } = await supabase.auth.updateUser({
      password: newPassword,
    });

    if (error) {
      return {
        success: false,
        reason: formatSupabaseError(error.message) || 'Failed to update password',
      };
    }
    return { success: true };
  } catch (error: unknown) {
    return {
      success: false,
      reason: wrapError(error, 'Failed to update password'),
    };
  }
};

// ── Phone OTP ───────────────────────────────────────────────────────────────

export const verifyOTP = async (phone: string, token: string): Promise<CredentialSignInResult> => {
  try {
    const supabase = getSupabaseClient();
    const { data, error } = await supabase.auth.verifyOtp({
      phone,
      token,
      type: 'sms',
    });

    if (error) {
      return {
        success: false,
        reason: formatSupabaseError(error.message || 'Invalid OTP'),
      };
    }

    return { success: true, user: data.user, session: data.session };
  } catch (error: unknown) {
    return {
      success: false,
      reason: wrapError(error, 'Failed to verify OTP'),
    };
  }
};

// ── Backend Sync ────────────────────────────────────────────────────────────

/**
 * After authenticating with Supabase, sync the user with the ReRide backend
 * to create/retrieve the full application user profile.
 */
export type ServiceProviderOAuthPayload = Record<string, unknown> & {
  id?: string;
  uid?: string;
  email?: string;
  name?: string;
  phone?: string;
  city?: string;
};

/**
 * After Google (or other Supabase) sign-in as a service provider: ensure `service_providers`
 * row exists and return profile for the car-services dashboard.
 */
const OAUTH_API_FETCH_TIMEOUT_MS = 12_000;

// Preload so oauth-login sync doesn't wait on a dynamic import after Google returns.
void import('./userService.js').catch(() => {});

async function oauthApiAuthHeaders(accessTokenOverride?: string): Promise<Record<string, string>> {
  const token =
    (typeof accessTokenOverride === 'string' && accessTokenOverride.length > 10
      ? accessTokenOverride
      : null) || (await resolveSupabaseAccessTokenForApi());
  return token ? { Authorization: `Bearer ${token}` } : {};
}

function oauthFetchSignal(): AbortSignal {
  if (typeof AbortSignal !== 'undefined' && typeof AbortSignal.timeout === 'function') {
    return AbortSignal.timeout(OAUTH_API_FETCH_TIMEOUT_MS);
  }
  const controller = new AbortController();
  setTimeout(() => controller.abort(), OAUTH_API_FETCH_TIMEOUT_MS);
  return controller.signal;
}

export const syncServiceProviderOAuth = async (
  supabaseUser: Record<string, unknown>,
  accessTokenOverride?: string
): Promise<{ success: boolean; provider?: ServiceProviderOAuthPayload; reason?: string }> => {
  try {
    const metadata = (supabaseUser.user_metadata ?? {}) as Record<string, unknown>;

    const response = await authenticatedFetch('/api/users', {
      method: 'POST',
      headers: await oauthApiAuthHeaders(accessTokenOverride),
      signal: oauthFetchSignal(),
      body: JSON.stringify({
        action: 'oauth-service-provider',
        firebaseUid: supabaseUser.id,
        email: supabaseUser.email,
        name:
          (metadata.name as string) ||
          ((supabaseUser.email as string) ?? '').split('@')[0] ||
          'Service provider',
      }),
    });
    const parsed = await handleApiResponse<{
      success?: boolean;
      provider?: ServiceProviderOAuthPayload;
      reason?: string;
      error?: string;
    }>(response);
    if (!parsed.success) {
      if (response.status === 429) {
        return { success: false, reason: 'Too many requests. Please wait a moment and try again.' };
      }
      if (response.status === 503) {
        return {
          success: false,
          reason: 'Service temporarily unavailable. Please try again later.',
        };
      }
      return {
        success: false,
        reason: parsed.reason || parsed.error || 'Failed to complete service provider sign-in',
      };
    }
    const body = parsed.data;
    if (!body?.provider) {
      return { success: false, reason: 'Service provider profile missing from server response.' };
    }
    return { success: true, provider: body.provider };
  } catch (error: unknown) {
    if (error instanceof Error && error.name === 'AbortError') {
      return {
        success: false,
        reason: 'Signing in took too long. Check your connection and try again.',
      };
    }
    return { success: false, reason: 'Failed to sync service provider profile' };
  }
};

export const syncWithBackend = async (
  supabaseUser: Record<string, unknown>,
  role: 'customer' | 'seller',
  authProvider: 'google' | 'phone' | 'email',
  accessTokenOverride?: string
): Promise<BackendSyncResult> => {
  try {
    const metadata = (supabaseUser.user_metadata ?? {}) as Record<string, unknown>;

    const mobile = (supabaseUser.phone as string) || (metadata.mobile as string) || '';

    const response = await authenticatedFetch('/api/users', {
      method: 'POST',
      headers: await oauthApiAuthHeaders(accessTokenOverride),
      signal: oauthFetchSignal(),
      body: JSON.stringify({
        action: 'oauth-login',
        firebaseUid: supabaseUser.id, // API field name kept for backward compat
        email: supabaseUser.email,
        name:
          (metadata.name as string) ||
          ((supabaseUser.email as string) ?? '').split('@')[0] ||
          'User',
        mobile,
        avatarUrl: (metadata.avatar_url as string) || '',
        role,
        authProvider,
      }),
    });
    const parsed = await handleApiResponse<
      BackendSyncResult & { accessToken?: string; refreshToken?: string }
    >(response);
    if (!parsed.success) {
      // Preserve prior user-facing messages for common statuses
      if (response.status === 429) {
        return { success: false, reason: 'Too many requests. Please wait a moment and try again.' };
      }
      if (response.status === 503) {
        return {
          success: false,
          reason: 'Service temporarily unavailable. Please try again later.',
        };
      }
      return {
        success: false,
        reason: parsed.reason || parsed.error || 'Failed to sync with backend',
      };
    }
    const data = parsed.data;
    if (data?.success && data.user && data.accessToken) {
      const { establishSessionFromBackendAuth } = await import('./userService.js');
      establishSessionFromBackendAuth({
        accessToken: data.accessToken,
        refreshToken: data.refreshToken,
        user: data.user,
      });
    }
    return data as BackendSyncResult;
  } catch (error: unknown) {
    if (error instanceof Error && error.name === 'AbortError') {
      return {
        success: false,
        reason: 'Signing in took too long. Check your connection and try again.',
      };
    }
    return { success: false, reason: 'Failed to sync with backend' };
  }
};
