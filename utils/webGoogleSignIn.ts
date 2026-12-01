/**
 * Web Google Sign-In via Google Identity Services (FedCM / One Tap).
 * Returns an ID token for Supabase `signInWithIdToken` — no full-page OAuth redirect.
 *
 * Requires VITE_GOOGLE_WEB_CLIENT_ID (Web OAuth client) listed in Supabase Google provider
 * and the site origin under Google Cloud → Authorized JavaScript origins.
 */

import { Capacitor } from '@capacitor/core';
import { getNativeGoogleWebClientId } from './nativeGoogleSignIn.js';

const GIS_SCRIPT_SRC = 'https://accounts.google.com/gsi/client';
const GIS_PROMPT_FALLBACK_MS = 4_000;

type CredentialResponse = { credential?: string };
type PromptMomentNotification = {
  isNotDisplayed: () => boolean;
  isSkippedMoment: () => boolean;
  isDismissedMoment: () => boolean;
  getDismissedReason?: () => string;
};

type GoogleAccountsId = {
  initialize: (config: Record<string, unknown>) => void;
  prompt: (momentListener?: (n: PromptMomentNotification) => void) => void;
  cancel: () => void;
};

declare global {
  interface Window {
    google?: { accounts?: { id?: GoogleAccountsId } };
  }
}

let scriptPromise: Promise<void> | null = null;

/** iOS Safari / Chrome iOS: FedCM + account switching often ends at Google's 400 "malformed" page. */
function isIosMobileBrowser(): boolean {
  if (typeof navigator === 'undefined') return false;
  const ua = navigator.userAgent || '';
  return /iPhone|iPad|iPod/i.test(ua) || (/Macintosh/i.test(ua) && navigator.maxTouchPoints > 1);
}

export function shouldTryWebGoogleIdToken(): boolean {
  if (typeof window === 'undefined') return false;
  if (Capacitor.isNativePlatform()) return false;
  // Prefer full-page OAuth on iOS browsers — GIS/FedCM is unreliable there and can hit
  // accounts.google.com 400 "request is malformed" when switching Google accounts.
  if (isIosMobileBrowser()) return false;
  return Boolean(getNativeGoogleWebClientId());
}

function loadGisScript(): Promise<void> {
  if (typeof window === 'undefined') {
    return Promise.reject(new Error('No window'));
  }
  if (window.google?.accounts?.id) return Promise.resolve();
  if (scriptPromise) return scriptPromise;

  scriptPromise = new Promise<void>((resolve, reject) => {
    const fail = (el?: HTMLScriptElement | null) => {
      scriptPromise = null;
      try {
        el?.remove();
      } catch {
        /* ignore */
      }
      const err = new Error('Failed to load Google Sign-In');
      err.name = 'GisUnavailableError';
      reject(err);
    };

    const existing = document.querySelector<HTMLScriptElement>(`script[src="${GIS_SCRIPT_SRC}"]`);
    if (existing) {
      if (window.google?.accounts?.id) {
        resolve();
        return;
      }
      // Remove any stale/CSP-blocked script tag from a prior failed load so we retry cleanly.
      existing.remove();
    }

    const script = document.createElement('script');
    script.src = GIS_SCRIPT_SRC;
    script.async = true;
    let settled = false;
    const timeoutId = window.setTimeout(() => {
      if (settled) return;
      settled = true;
      fail(script);
    }, 6_000);
    script.onload = () => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timeoutId);
      resolve();
    };
    script.onerror = () => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timeoutId);
      fail(script);
    };
    document.head.appendChild(script);
  }).catch((err: unknown) => {
    scriptPromise = null;
    throw err;
  });

  return scriptPromise;
}

/** Pre-load GIS on the login screen so the first Google tap opens the account UI immediately. */
export function warmUpWebGoogleSignIn(): void {
  if (!shouldTryWebGoogleIdToken()) return;
  void loadGisScript().catch(() => {
    /* next tap retries */
  });
}

/**
 * Shows Google's on-page account chooser and resolves with an ID token.
 * Throws `GisUnavailableError` when FedCM/One Tap cannot be shown (caller falls back to OAuth).
 * Throws `AbortError` when the user dismisses the prompt.
 */
export async function signInWithGoogleWebIdToken(): Promise<{ idToken: string }> {
  const clientId = getNativeGoogleWebClientId();
  if (!clientId) {
    throw new Error('VITE_GOOGLE_WEB_CLIENT_ID is not set');
  }

  await loadGisScript();
  const googleId = window.google?.accounts?.id;
  if (!googleId) {
    const err = new Error('Google Sign-In unavailable');
    err.name = 'GisUnavailableError';
    throw err;
  }

  try {
    googleId.cancel();
  } catch {
    /* ignore */
  }

  return new Promise<{ idToken: string }>((resolve, reject) => {
    let settled = false;
    const finish = (fn: () => void) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      fn();
    };

    const timer = setTimeout(() => {
      finish(() => {
        try {
          googleId.cancel();
        } catch {
          /* ignore */
        }
        const err = new Error('Google Sign-In prompt timed out');
        err.name = 'GisUnavailableError';
        reject(err);
      });
    }, GIS_PROMPT_FALLBACK_MS);

    googleId.initialize({
      client_id: clientId,
      // Auto-select + FedCM are fine on desktop Chrome; avoid on narrow/mobile UAs where
      // Google's account switcher can navigate to authuser=unknown → HTTP 400 malformed.
      auto_select: false,
      cancel_on_tap_outside: true,
      use_fedcm_for_prompt: !/Android|Mobile/i.test(navigator.userAgent || ''),
      context: 'signin',
      callback: (response: CredentialResponse) => {
        finish(() => {
          if (response?.credential) {
            resolve({ idToken: response.credential });
            return;
          }
          reject(new Error('Google did not return a sign-in credential'));
        });
      },
    });

    googleId.prompt((notification: PromptMomentNotification) => {
      if (settled) return;
      if (notification.isNotDisplayed() || notification.isSkippedMoment()) {
        finish(() => {
          const err = new Error('Google Sign-In prompt unavailable');
          err.name = 'GisUnavailableError';
          reject(err);
        });
        return;
      }
      if (notification.isDismissedMoment()) {
        const reason = notification.getDismissedReason?.() || '';
        if (reason === 'credential_returned') return;
        finish(() => {
          const err = new Error('Sign in was canceled');
          err.name = 'AbortError';
          reject(err);
        });
      }
    });
  });
}
