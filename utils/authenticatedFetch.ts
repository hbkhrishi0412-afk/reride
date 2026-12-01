/**
 * Centralized authenticated fetch helper
 * Handles JWT tokens, token refresh, CSRF token, and session cookies
 */

import { logInfo, logWarn, logError } from './logger.js';
import { formatSupabaseError } from './errorUtils.js';
import {
  resolveApiUrl,
  isCapacitorNative,
  isApiRequestCrossOrigin,
  normalizeRerideApiHostToWww,
} from './apiConfig.js';
import {
  fetchWithTimeoutAndFallback,
  getCapacitorAuthFetchTimeoutMs,
} from './capacitorResilientFetch.js';
import {
  setNativeAccessToken,
  setNativeRefreshToken,
  clearNativeTokens,
  getNativeRefreshToken,
} from './nativeTokenStorage.js';

/** Single place: resolve + never emit apex `reride.co.in` (307 breaks CORS preflight). */
function resolvedApiUrl(pathOrUrl: string): string {
  return normalizeRerideApiHostToWww(resolveApiUrl(pathOrUrl));
}
import {
  getBrowserAccessTokenForApi,
  useHttpOnlyRefreshCookie,
  clearSessionStoredAccessToken,
} from './authStorage.js';
import { setWebMemoryAccessToken } from './webTokenStorage.js';

interface FetchOptions extends RequestInit {
  skipAuth?: boolean; // Skip authentication for public endpoints
  retryOn401?: boolean; // Retry request after token refresh (default: true)
}

/** Response constructor rejects status outside 200–599; never pass 0. */
function createJsonErrorResponse(
  status: number,
  statusText: string,
  body: Record<string, unknown>
): Response {
  const safeStatus = status >= 200 && status <= 599 ? status : 503;
  try {
    return new Response(JSON.stringify(body), {
      status: safeStatus,
      statusText,
      headers: { 'Content-Type': 'application/json' },
    });
  } catch {
    return new Response('{"success":false,"error":"Request failed"}', {
      status: 503,
      statusText: 'Service Unavailable',
      headers: { 'Content-Type': 'application/json' },
    });
  }
}

// CSRF token: fetched once and sent with state-changing requests
let csrfToken: string | null = null;
let csrfTokenPromise: Promise<string | null> | null = null;

/** Capacitor sends `X-App-Client: capacitor`; the API skips CSRF for those requests. */
function shouldFetchCsrfToken(): boolean {
  return !isCapacitorNative();
}

export async function ensureCsrfToken(): Promise<string | null> {
  if (!shouldFetchCsrfToken()) return null;
  if (csrfToken) return csrfToken;
  if (csrfTokenPromise) return csrfTokenPromise;
  csrfTokenPromise = (async () => {
    try {
      const csrfUrl = resolvedApiUrl('/api/csrf-token');
      const omitCreds = isCapacitorNative() || isApiRequestCrossOrigin(csrfUrl);
      const csrfTimeoutSignal =
        typeof AbortSignal !== 'undefined' && typeof AbortSignal.timeout === 'function'
          ? AbortSignal.timeout(10_000)
          : undefined;
      const res = await fetch(csrfUrl, {
        credentials: omitCreds ? 'omit' : 'include',
        ...(csrfTimeoutSignal ? { signal: csrfTimeoutSignal } : {}),
      });
      if (!res.ok) return null;
      const data = await res.json();
      if (data?.token) {
        csrfToken = data.token;
        return csrfToken;
      }
      return null;
    } catch {
      return null;
    } finally {
      csrfTokenPromise = null;
    }
  })();
  return csrfTokenPromise;
}

// Track token refresh state to prevent duplicate refresh attempts
let isRefreshing = false;
let refreshPromise: Promise<string | null> | null = null;
let refreshTokenKnownInvalid = false; // Track if refresh token is known to be invalid

/**
 * Get authentication headers with JWT token and CSRF token when available
 * Tries Supabase session first, then falls back to custom token
 */
export const getAuthHeaders = (): HeadersInit => {
  const headers: HeadersInit = {
    'Content-Type': 'application/json',
  };

  if (csrfToken) {
    headers['X-CSRF-Token'] = csrfToken;
  }

  try {
    const token = getBrowserAccessTokenForApi();
    if (token) {
      headers['Authorization'] = `Bearer ${token}`;
    }
  } catch (error) {
    logWarn('Failed to get auth token:', error);
  }

  return headers;
};

/**
 * Refresh access token using refresh token
 * Uses singleton pattern to prevent duplicate refresh attempts
 */
const refreshToken = async (): Promise<string | null> => {
  // If refresh token is known to be invalid, don't try again
  if (refreshTokenKnownInvalid) {
    return null;
  }

  // If a refresh is already in progress, wait for it instead of starting a new one
  if (isRefreshing && refreshPromise) {
    return refreshPromise;
  }

  // Start new refresh attempt
  isRefreshing = true;
  refreshPromise = (async (): Promise<string | null> => {
    try {
      let refreshTokenValue =
        typeof localStorage !== 'undefined' ? localStorage.getItem('reRideRefreshToken') : null;
      if (!refreshTokenValue && isCapacitorNative()) {
        refreshTokenValue = await getNativeRefreshToken();
      }
      const cookieRefresh = useHttpOnlyRefreshCookie() && !refreshTokenValue;

      if (!refreshTokenValue && !cookieRefresh) {
        logWarn('⚠️ No refresh token available');
        refreshTokenKnownInvalid = true;
        // Clear all tokens to prevent inconsistent state with stale access tokens
        clearAuthTokens();
        return null;
      }

      // CSRF is required for POST /api/users (same as authenticatedFetch); missing token causes 403 on production.
      await ensureCsrfToken();
      const refreshHeaders: Record<string, string> = { 'Content-Type': 'application/json' };
      if (csrfToken) {
        refreshHeaders['X-CSRF-Token'] = csrfToken;
      }

      const refreshUrl = resolvedApiUrl('/api/users');
      const omitCreds = isCapacitorNative() || isApiRequestCrossOrigin(refreshUrl);
      if (omitCreds) {
        refreshHeaders['X-App-Client'] = 'capacitor';
      }

      const refreshBody = refreshTokenValue
        ? { action: 'refresh-token', refreshToken: refreshTokenValue }
        : { action: 'refresh-token' };

      const response = await fetch(refreshUrl, {
        method: 'POST',
        headers: refreshHeaders,
        credentials: omitCreds ? 'omit' : 'include',
        body: JSON.stringify(refreshBody),
      });

      if (response.status === 401 || response.status === 400) {
        // Refresh token expired or invalid - mark as invalid and clear all tokens
        refreshTokenKnownInvalid = true;
        logWarn('⚠️ Refresh token expired or invalid. Please log in again.');
        clearAuthTokens();
        return null;
      }

      if (!response.ok) {
        // Handle different error status codes appropriately
        if (response.status === 500 || response.status === 502 || response.status === 503) {
          // Server errors - don't mark as invalid, might be temporary
          logWarn(`⚠️ Token refresh server error (${response.status}). This may be temporary.`);
        } else if (response.status === 429) {
          // Rate limiting - don't mark as invalid, just wait
          logWarn('⚠️ Token refresh rate limited. Please try again later.');
        } else {
          // Other errors (like 403, 404, etc.)
          logWarn(`⚠️ Token refresh request failed with status ${response.status}`);
        }
        // Don't mark as invalid on non-401/400 errors - they might be temporary
        return null;
      }

      const result = await response.json();

      if (result.success && result.accessToken) {
        if (isCapacitorNative()) {
          await setNativeAccessToken(result.accessToken);
          if (result.refreshToken) {
            await setNativeRefreshToken(result.refreshToken);
          }
          try {
            localStorage.removeItem('reRideAccessToken');
            localStorage.removeItem('reRideRefreshToken');
          } catch {
            /* ignore */
          }
        } else if (useHttpOnlyRefreshCookie()) {
          setWebMemoryAccessToken(result.accessToken);
          try {
            sessionStorage.removeItem('reRideAccessToken');
            localStorage.removeItem('reRideAccessToken');
            localStorage.removeItem('reRideRefreshToken');
          } catch {
            /* ignore */
          }
        } else if (typeof sessionStorage !== 'undefined') {
          sessionStorage.setItem('reRideAccessToken', result.accessToken);
          try {
            localStorage.removeItem('reRideAccessToken');
            if (result.refreshToken) {
              localStorage.setItem('reRideRefreshToken', result.refreshToken);
            }
          } catch {
            /* ignore */
          }
        }
        // Reset invalid flag on successful refresh
        refreshTokenKnownInvalid = false;
        logInfo('✅ Token refreshed successfully');
        return result.accessToken;
      }

      logWarn('⚠️ Token refresh response missing access token');
      return null;
    } catch (error) {
      // Debug logging (only in development with DEBUG_ENDPOINT configured)
      if (process.env.NODE_ENV !== 'production' && process.env.DEBUG_ENDPOINT) {
        try {
          fetch(process.env.DEBUG_ENDPOINT, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              location: 'authenticatedFetch.ts:110',
              message: 'Token refresh exception',
              data: { error: error instanceof Error ? error.message : String(error) },
              timestamp: Date.now(),
            }),
          }).catch(() => {});
        } catch {
          // Silently fail if debug endpoint is unavailable
        }
      }
      // CRITICAL FIX: Don't log as error for network issues - might be temporary
      const errorMessage = error instanceof Error ? error.message : String(error);
      if (errorMessage.includes('Failed to fetch') || errorMessage.includes('NetworkError')) {
        // Network error - might be temporary, don't mark token as invalid
        logWarn('⚠️ Token refresh network error (may be temporary):', errorMessage);
      } else {
        logError('❌ Token refresh failed:', error);
      }
      return null;
    } finally {
      // Reset refresh state
      isRefreshing = false;
      refreshPromise = null;
    }
  })();

  return refreshPromise;
};

/**
 * Reset the refresh token invalid flag
 * Call this when new tokens are successfully stored (e.g., after login)
 */
export const resetRefreshTokenInvalidFlag = () => {
  refreshTokenKnownInvalid = false;
  isRefreshing = false;
  refreshPromise = null;
};

/**
 * After logout: drop cached CSRF and refresh state so the next login fetches fresh tokens.
 */
export const resetAuthFetchStateAfterLogout = (): void => {
  csrfToken = null;
  csrfTokenPromise = null;
  resetRefreshTokenInvalidFlag();
};

/**
 * Public function to refresh authentication token
 * Use this for proactive token refresh before critical operations (e.g., password updates)
 * @returns Promise<string | null> - New access token or null if refresh failed
 */
export const refreshAuthToken = async (): Promise<string | null> => {
  return refreshToken();
};

/** Clears HttpOnly refresh cookie on the API origin (first-party web only). */
export async function postLogoutClearCookies(): Promise<void> {
  if (!useHttpOnlyRefreshCookie()) return;
  try {
    await ensureCsrfToken();
    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    if (csrfToken) headers['X-CSRF-Token'] = csrfToken;
    const url = resolvedApiUrl('/api/users');
    await fetch(url, {
      method: 'POST',
      headers,
      credentials: 'include',
      body: JSON.stringify({ action: 'logout' }),
    });
  } catch {
    /* ignore */
  }
}

/**
 * Clear all authentication tokens
 * @param resetInvalidFlag - If true, reset the refreshTokenKnownInvalid flag (default: false)
 *                            Set to true when user logs in successfully, false when clearing due to invalid token
 */
const clearAuthTokens = (resetInvalidFlag: boolean = false) => {
  try {
    void clearNativeTokens();
    if (useHttpOnlyRefreshCookie()) {
      void postLogoutClearCookies();
    }
    clearSessionStoredAccessToken();
    localStorage.removeItem('reRideAccessToken');
    localStorage.removeItem('reRideRefreshToken');
    localStorage.removeItem('reRideCurrentUser');
    sessionStorage.removeItem('currentUser');
    // Only reset invalid flag if explicitly requested (e.g., on successful login)
    if (resetInvalidFlag) {
      refreshTokenKnownInvalid = false;
    }
    isRefreshing = false;
    refreshPromise = null;
  } catch (error) {
    logWarn('Failed to clear tokens:', error);
  }
};

/**
 * Check if current access token is valid (not expired)
 * This is a simple check - actual validation happens on server
 * @returns true if token appears valid, false otherwise
 */
export const isTokenLikelyValid = (): boolean => {
  try {
    const token = getBrowserAccessTokenForApi();
    if (!token) return false;

    // Try to decode token to check expiration (without verification)
    // JWT tokens have 3 parts separated by dots
    const parts = token.split('.');
    if (parts.length !== 3) return false;

    try {
      const payload = JSON.parse(atob(parts[1]));
      const exp = payload.exp;
      if (!exp) return true; // No expiration claim, assume valid

      // Check if token expires in next 120 seconds (increased buffer time for production reliability)
      // This gives us more time to refresh before expiration, especially important in production
      // where network latency might be higher
      const now = Math.floor(Date.now() / 1000);
      const bufferSeconds = 120; // 2 minutes buffer for production safety
      return exp > now + bufferSeconds;
    } catch {
      // If we can't parse, be conservative and assume it might be expired
      // This will trigger a proactive refresh
      return false;
    }
  } catch {
    return false;
  }
};

/**
 * Authenticated fetch with automatic token refresh on 401
 *
 * @param url - The URL to fetch
 * @param options - Fetch options (extends RequestInit)
 * @returns Promise<Response>
 */
export const authenticatedFetch = async (
  url: string,
  options: FetchOptions = {}
): Promise<Response> => {
  try {
    const resolvedUrl = resolvedApiUrl(url);
    const { skipAuth = false, retryOn401 = true, ...fetchOptions } = options;

    // For state-changing methods, ensure CSRF token is present
    const method = (fetchOptions.method || 'GET').toUpperCase();
    const hasBody = fetchOptions.body !== undefined && fetchOptions.body !== null;
    /** Public GET/HEAD without a body: avoid non-simple headers so browsers skip CORS preflight (fixes Android WebView / appassets failures on /api/users?role=seller). */
    const isSimpleRead = skipAuth && (method === 'GET' || method === 'HEAD') && !hasBody;

    if (
      shouldFetchCsrfToken() &&
      (method === 'POST' || method === 'PUT' || method === 'DELETE' || method === 'PATCH') &&
      !csrfToken
    ) {
      await ensureCsrfToken();
    }

    // Proactively refresh token if it's likely expired (for critical operations like password updates)
    // Only if refresh token is not known to be invalid
    if (!skipAuth && retryOn401 && !isTokenLikelyValid() && !refreshTokenKnownInvalid) {
      try {
        logInfo('🔄 Token appears expired, proactively refreshing...');
        const newToken = await refreshToken();
        if (newToken) {
          logInfo('✅ Token refreshed proactively');
        }
      } catch (refreshError) {
        // Silently handle token refresh errors - don't block the main request
        logWarn('⚠️ Proactive token refresh failed:', refreshError);
      }
    }

    // Prepare headers — skip default JSON Content-Type on simple GET/HEAD (triggers preflight).
    const headers: Record<string, string> = {};
    if (skipAuth) {
      if (!isSimpleRead) {
        headers['Content-Type'] = 'application/json';
      }
    } else {
      Object.assign(headers, getAuthHeaders() as Record<string, string>);
      if ((method === 'GET' || method === 'HEAD') && !hasBody) {
        delete headers['Content-Type'];
      }
    }
    const needsCsrfHeader =
      Boolean(csrfToken) &&
      !isSimpleRead &&
      (method === 'POST' ||
        method === 'PUT' ||
        method === 'DELETE' ||
        method === 'PATCH' ||
        hasBody);
    if (needsCsrfHeader) {
      headers['X-CSRF-Token'] = csrfToken!;
    }

    // Merge with any existing headers
    const mergedHeaders: Record<string, string> = {
      ...headers,
      ...(fetchOptions.headers || {}),
    } as Record<string, string>;

    const crossOriginApi = isApiRequestCrossOrigin(resolvedUrl);
    const omitCredentials = isCapacitorNative() || crossOriginApi;
    if (!isSimpleRead && omitCredentials) {
      mergedHeaders['X-App-Client'] = 'capacitor';
    }

    // Capacitor / cross-origin WebView: omit cookies — credentialed cross-origin CORS often fails preflight.
    // Same-origin web (e.g. www → /api on Vercel) keeps credentials: include for CSRF cookies when needed.
    // Never let callers force credentialed cross-origin fetches on Capacitor (breaks CORS preflight).
    const credentialsMode: RequestCredentials = omitCredentials
      ? 'omit'
      : (fetchOptions.credentials ?? 'include');

    const timeoutMs =
      resolvedUrl.includes('/upload-image') || resolvedUrl.includes('/sell-car')
        ? 120_000
        : getCapacitorAuthFetchTimeoutMs();

    // First attempt - wrap in try-catch to handle network errors
    let response: Response;
    try {
      response = await fetchWithTimeoutAndFallback(
        resolvedUrl,
        {
          ...fetchOptions,
          headers: mergedHeaders,
          credentials: credentialsMode,
        },
        timeoutMs
      );
    } catch (fetchError) {
      // Network error, CORS error, or other fetch failures
      // Return a Response-like object that indicates failure
      // This prevents the error from propagating to ErrorBoundary
      logWarn('⚠️ Fetch error in authenticatedFetch:', fetchError);
      const timedOut =
        fetchError instanceof Error &&
        (fetchError.name === 'TimeoutError' || fetchError.name === 'AbortError');
      // Response() requires status in [200, 599]; never use 0 — it throws.
      return createJsonErrorResponse(
        timedOut ? 408 : 503,
        timedOut ? 'Request Timeout' : 'Network Unavailable',
        {
          success: false,
          error: timedOut ? 'Request timed out' : 'Network error',
          reason: timedOut
            ? 'The request took too long. Please check your connection and try again.'
            : 'Unable to connect to server. Please check your internet connection.',
        }
      );
    }

    // Opaque / blocked responses use status 0 — Response with status 0 cannot be used for JSON APIs
    if (response.status === 0) {
      logWarn('⚠️ Fetch returned status 0 (opaque/blocked or unreachable API)');
      return createJsonErrorResponse(503, 'Network Unavailable', {
        success: false,
        error: 'Network error',
        reason:
          'Unable to reach API server. On Android emulator use http://10.0.2.2:<port> and enable cleartext traffic.',
      });
    }

    // Handle 401 Unauthorized - try to refresh token and retry
    // Skip refresh attempt if refresh token is known to be invalid
    if (response.status === 401 && retryOn401 && !skipAuth && !refreshTokenKnownInvalid) {
      try {
        // Debug logging (only in development with DEBUG_ENDPOINT configured)
        if (process.env.NODE_ENV !== 'production' && process.env.DEBUG_ENDPOINT) {
          try {
            fetch(process.env.DEBUG_ENDPOINT, {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                location: 'authenticatedFetch.ts:269',
                message: '401 received - attempting token refresh',
                data: { url, retryOn401, skipAuth, refreshTokenKnownInvalid },
                timestamp: Date.now(),
              }),
            }).catch(() => {});
          } catch {
            // Silently fail if debug endpoint is unavailable
          }
        }
        logInfo('🔄 401 received, attempting token refresh...');

        const newToken = await refreshToken();
        // Debug logging (only in development with DEBUG_ENDPOINT configured)
        if (process.env.NODE_ENV !== 'production' && process.env.DEBUG_ENDPOINT) {
          try {
            fetch(process.env.DEBUG_ENDPOINT, {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                location: 'authenticatedFetch.ts:273',
                message: 'Token refresh result',
                data: { hasNewToken: !!newToken, refreshTokenKnownInvalid },
                timestamp: Date.now(),
              }),
            }).catch(() => {});
          } catch {
            // Silently fail if debug endpoint is unavailable
          }
        }

        if (newToken) {
          logInfo('✅ Token refreshed, retrying request...');
          // Retry with new token - wrap in try-catch
          try {
            response = await fetchWithTimeoutAndFallback(
              resolvedUrl,
              {
                ...fetchOptions,
                headers: {
                  ...mergedHeaders,
                  Authorization: `Bearer ${newToken}`,
                },
                credentials: credentialsMode,
              },
              timeoutMs
            );
          } catch (retryError) {
            // Network error on retry - return original 401 response
            logWarn('⚠️ Network error on retry after token refresh:', retryError);
            return response; // Return original 401 response
          }

          // CRITICAL FIX: If retry still returns 401, check if it's clearly an auth issue
          if (response.status === 401) {
            logWarn('⚠️ Request still returns 401 after token refresh');
            // Only clear tokens if it's clearly an auth issue, not a permission issue
            try {
              // CRITICAL FIX: Check if body has been consumed before cloning
              // If bodyUsed is true, we can't clone, so check headers or status only
              if (!response.bodyUsed) {
                const errorText = await response.clone().text();
                if (
                  errorText.includes('expired') ||
                  errorText.includes('invalid token') ||
                  errorText.includes('Authentication failed')
                ) {
                  clearAuthTokens();
                }
              } else {
                // Body already consumed, check status code only
                // Be conservative - only clear if we're certain it's an auth issue
                // For now, don't clear tokens if we can't read the error message
                logWarn('⚠️ Response body already consumed, cannot check error message');
              }
            } catch (error) {
              // If we can't read the error, be conservative and don't clear tokens
              logWarn('⚠️ Could not read error response:', error);
            }
            // Don't redirect immediately - let the caller handle the error first
            // The redirect will happen when the error is shown to the user
          }
        } else {
          // Debug logging (only in development with DEBUG_ENDPOINT configured)
          if (process.env.NODE_ENV !== 'production' && process.env.DEBUG_ENDPOINT) {
            try {
              fetch(process.env.DEBUG_ENDPOINT, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                  location: 'authenticatedFetch.ts:319',
                  message: 'Token refresh failed',
                  data: { refreshTokenKnownInvalid, url },
                  timestamp: Date.now(),
                }),
              }).catch(() => {});
            } catch {
              // Silently fail if debug endpoint is unavailable
            }
          }
          // CRITICAL FIX: Don't clear tokens immediately - might be temporary network issue
          logWarn('⚠️ Token refresh failed, but not clearing tokens yet');
          // Only mark as invalid if we're certain it's an auth issue
          if (refreshTokenKnownInvalid) {
            clearAuthTokens();
          }
        }
      } catch (refreshError) {
        // Error during token refresh - return original 401 response
        logWarn('⚠️ Error during token refresh:', refreshError);
        return response; // Return original 401 response
      }
    } else if (response.status === 401 && refreshTokenKnownInvalid) {
      // Refresh token is known to be invalid, don't try to refresh
      // This prevents duplicate refresh attempts and console spam
      // The error will be handled by the caller
    }

    // CSRF token may be missing/stale for PATCH (and other mutations) — refresh once and retry.
    if (
      response.status === 403 &&
      shouldFetchCsrfToken() &&
      (method === 'POST' || method === 'PUT' || method === 'DELETE' || method === 'PATCH')
    ) {
      try {
        let bodyHint = '';
        if (!response.bodyUsed) {
          bodyHint = await response.clone().text();
        }
        const looksLikeCsrf =
          /csrf/i.test(bodyHint) || /invalid.*(token|origin)/i.test(bodyHint) || bodyHint === '';
        if (looksLikeCsrf) {
          csrfToken = null;
          csrfTokenPromise = null;
          await ensureCsrfToken();
          if (csrfToken) {
            const retryHeaders: Record<string, string> = {
              ...mergedHeaders,
              'X-CSRF-Token': csrfToken,
            };
            response = await fetchWithTimeoutAndFallback(
              resolvedUrl,
              {
                ...fetchOptions,
                headers: retryHeaders,
                credentials: credentialsMode,
              },
              timeoutMs
            );
          }
        }
      } catch (csrfRetryError) {
        logWarn('⚠️ CSRF retry failed:', csrfRetryError);
      }
    }

    if (response.status === 0) {
      logWarn('⚠️ Fetch returned status 0 after auth handling');
      return createJsonErrorResponse(503, 'Network Unavailable', {
        success: false,
        error: 'Network error',
        reason:
          'Unable to reach API server. On Android emulator use http://10.0.2.2:<port> and enable cleartext traffic.',
      });
    }

    return response;
  } catch (error) {
    // Catch any unexpected errors and return a safe Response object
    // This prevents errors from propagating to ErrorBoundary
    logError('❌ Unexpected error in authenticatedFetch:', error);
    return createJsonErrorResponse(500, 'Internal Error', {
      success: false,
      error: 'Request failed',
      reason: 'An unexpected error occurred. Please try again.',
    });
  }
};

/**
 * Helper to handle API response with proper error handling
 */
export const handleApiResponse = async <T = any>(
  response: Response
): Promise<{ success: boolean; data?: T; error?: string; reason?: string }> => {
  if (!response.ok) {
    // Handle 401 - already handled by authenticatedFetch, but log it
    if (response.status === 401) {
      return {
        success: false,
        error: 'Unauthorized',
        reason: 'Your session has expired. Please log in again.',
      };
    }

    // Try to parse error response
    const contentType = response.headers.get('content-type');
    if (contentType && contentType.includes('application/json')) {
      try {
        const errorData = await response.json();
        return {
          success: false,
          error: errorData.error || `HTTP ${response.status}`,
          reason: formatSupabaseError(
            errorData.reason || errorData.message || errorData.error || response.statusText
          ),
        };
      } catch {
        // If JSON parsing fails, return status text
        return {
          success: false,
          error: `HTTP ${response.status}`,
          reason: response.statusText,
        };
      }
    }

    // Non-JSON error response
    const errorText = await response.text().catch(() => response.statusText);
    return {
      success: false,
      error: `HTTP ${response.status}`,
      reason: formatSupabaseError(errorText || response.statusText),
    };
  }

  // Success response
  const contentType = response.headers.get('content-type');
  if (contentType && contentType.includes('application/json')) {
    try {
      const data = await response.json();
      return { success: true, data };
    } catch {
      return {
        success: false,
        error: 'Invalid JSON response',
        reason: 'Server returned invalid JSON',
      };
    }
  }

  // Non-JSON success response
  return { success: true };
};
