/**
 * Web Google Sign-In via Google Identity Services.
 * Returns an ID token for Supabase `signInWithIdToken` — avoids full-page OAuth when possible.
 *
 * Mobile Chrome/Safari often hit Google's 400 "request is malformed" on the OAuth consent
 * redirect (`/signin/oauth/v3/consent`). Prefer GIS One Tap / button → id_token on mobile.
 *
 * Requires VITE_GOOGLE_WEB_CLIENT_ID (Web OAuth client) listed in Supabase Google provider
 * and the site origin under Google Cloud → Authorized JavaScript origins.
 */

import { Capacitor } from '@capacitor/core';
import { getNativeGoogleWebClientId } from './nativeGoogleSignIn.js';

const GIS_SCRIPT_SRC = 'https://accounts.google.com/gsi/client';
const GIS_PROMPT_FALLBACK_MS = 4_000;
const GIS_BUTTON_FALLBACK_MS = 120_000;

type CredentialResponse = { credential?: string };
type PromptMomentNotification = {
  isNotDisplayed: () => boolean;
  isSkippedMoment: () => boolean;
  isDismissedMoment: () => boolean;
  getDismissedReason?: () => string;
};

type GoogleAccountsId = {
  initialize: (opts: Record<string, unknown>) => void;
  prompt: (momentListener?: (n: PromptMomentNotification) => void) => void;
  cancel: () => void;
  renderButton: (parent: HTMLElement, options: Record<string, unknown>) => void;
};

declare global {
  interface Window {
    google?: { accounts?: { id?: GoogleAccountsId } };
  }
}

let scriptPromise: Promise<void> | null = null;

/** True for phone/tablet browsers (not Capacitor WebView). */
export function isMobileWebBrowser(): boolean {
  if (typeof navigator === 'undefined') return false;
  const ua = navigator.userAgent || '';
  if (/Android|iPhone|iPad|iPod|Mobile/i.test(ua)) return true;
  return /Macintosh/i.test(ua) && navigator.maxTouchPoints > 1;
}

export function shouldTryWebGoogleIdToken(): boolean {
  if (typeof window === 'undefined') return false;
  if (Capacitor.isNativePlatform()) return false;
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

function promptForIdToken(
  googleId: GoogleAccountsId,
  clientId: string
): Promise<{ idToken: string }> {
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
      auto_select: false,
      cancel_on_tap_outside: true,
      // FedCM is desktop-Chrome oriented; skip on mobile UAs.
      use_fedcm_for_prompt: !isMobileWebBrowser(),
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

/**
 * Mobile fallback when One Tap cannot show: official GIS button in an overlay.
 * Avoids full-page OAuth consent which returns Google 400 malformed on many mobile browsers.
 */
function renderButtonForIdToken(
  googleId: GoogleAccountsId,
  clientId: string
): Promise<{ idToken: string }> {
  return new Promise<{ idToken: string }>((resolve, reject) => {
    let settled = false;
    const overlay = document.createElement('div');
    overlay.setAttribute('role', 'dialog');
    overlay.setAttribute('aria-modal', 'true');
    overlay.setAttribute('aria-label', 'Continue with Google');
    overlay.style.cssText =
      'position:fixed;inset:0;z-index:2147483000;display:flex;align-items:center;justify-content:center;' +
      'padding:24px;background:rgba(15,23,42,0.55);backdrop-filter:blur(2px);';

    const card = document.createElement('div');
    card.style.cssText =
      'width:min(100%,360px);border-radius:16px;background:#fff;padding:20px 16px 16px;' +
      'box-shadow:0 20px 50px rgba(0,0,0,0.28);text-align:center;font-family:system-ui,sans-serif;';

    const title = document.createElement('p');
    title.textContent = 'Continue with Google';
    title.style.cssText = 'margin:0 0 6px;font-size:16px;font-weight:700;color:#0f172a;';

    const hint = document.createElement('p');
    hint.textContent = 'Tap the Google button below to finish signing in.';
    hint.style.cssText = 'margin:0 0 16px;font-size:13px;line-height:1.4;color:#64748b;';

    const buttonHost = document.createElement('div');
    buttonHost.style.cssText = 'display:flex;justify-content:center;min-height:44px;';

    const cancel = document.createElement('button');
    cancel.type = 'button';
    cancel.textContent = 'Cancel';
    cancel.style.cssText =
      'margin-top:14px;border:0;background:transparent;color:#64748b;font-size:13px;' +
      'font-weight:600;cursor:pointer;padding:8px 12px;';

    card.append(title, hint, buttonHost, cancel);
    overlay.appendChild(card);
    document.body.appendChild(overlay);

    const cleanup = () => {
      try {
        overlay.remove();
      } catch {
        /* ignore */
      }
    };

    const finish = (fn: () => void) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      cleanup();
      fn();
    };

    const timer = setTimeout(() => {
      finish(() => {
        const err = new Error('Google Sign-In timed out. Please try again.');
        err.name = 'GisUnavailableError';
        reject(err);
      });
    }, GIS_BUTTON_FALLBACK_MS);

    cancel.addEventListener('click', () => {
      finish(() => {
        const err = new Error('Sign in was canceled');
        err.name = 'AbortError';
        reject(err);
      });
    });

    overlay.addEventListener('click', e => {
      if (e.target === overlay) {
        finish(() => {
          const err = new Error('Sign in was canceled');
          err.name = 'AbortError';
          reject(err);
        });
      }
    });

    googleId.initialize({
      client_id: clientId,
      auto_select: false,
      cancel_on_tap_outside: true,
      use_fedcm_for_prompt: false,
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

    try {
      googleId.renderButton(buttonHost, {
        type: 'standard',
        theme: 'outline',
        size: 'large',
        text: 'continue_with',
        shape: 'rectangular',
        logo_alignment: 'left',
        width: 320,
      });
    } catch (e) {
      finish(() => {
        const err = new Error(
          e instanceof Error ? e.message : 'Google Sign-In button unavailable'
        );
        err.name = 'GisUnavailableError';
        reject(err);
      });
    }
  });
}

/**
 * Shows Google's account chooser and resolves with an ID token.
 * Mobile: One Tap first, then official GIS button overlay (never relies on OAuth redirect).
 * Throws `GisUnavailableError` when GIS cannot complete (desktop caller may fall back to OAuth).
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

  try {
    return await promptForIdToken(googleId, clientId);
  } catch (e: unknown) {
    const name = e instanceof Error ? e.name : '';
    if (name === 'AbortError') throw e;
    if (!isMobileWebBrowser()) throw e;
    // Mobile One Tap often cannot display; official button still yields an id_token
    // without the broken full-page OAuth consent redirect.
    return renderButtonForIdToken(googleId, clientId);
  }
}
