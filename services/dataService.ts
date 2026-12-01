import { logInfo } from '../utils/logger.js';
import type { Vehicle, User, VehicleData, StorefrontDiscoveryAggregates } from '../types.js';
import { queueRequest } from '../utils/requestQueue.js';
import {
  getAlternateApiOriginForFallback,
  isCapacitorNative,
  normalizeRerideApiHostToWww,
  resolveApiUrl,
} from '../utils/apiConfig.js';
import { ensureCsrfToken } from '../utils/authenticatedFetch.js';
import { getBrowserAccessTokenForApi } from '../utils/authStorage.js';
import { userRolesEqual } from '../utils/user-role.js';
import {
  currentUserForLocalSession,
  currentUserForLocalSessionJson,
} from '../utils/userLocalStorageSnapshot.js';
import { migrateVehicleListCache, normalizeVehiclesList } from '../utils/vehicleIdentity.js';
import { filterVehiclesBySellerEmail } from '../utils/sellerVehicleFilter.js';
import { mergeVehicleCatalog } from '../utils/mergeVehicleCatalog.js';

/** Local-only accounts when reRideUsers is empty. Same emails as server dev mock login. */
const LOCAL_DEV_USERS: User[] = [
  {
    email: 'admin@test.com',
    name: 'Test Admin',
    password: 'password',
    mobile: '9999999999',
    role: 'admin',
    location: 'Test City',
    status: 'active',
    createdAt: '2020-01-01T00:00:00.000Z',
  },
  {
    email: 'seller@test.com',
    name: 'Test Seller',
    password: 'password',
    mobile: '9999999998',
    role: 'seller',
    location: 'Test City',
    status: 'active',
    createdAt: '2020-01-01T00:00:00.000Z',
  },
  {
    email: 'customer@test.com',
    name: 'Test Customer',
    password: 'password',
    mobile: '9999999997',
    role: 'customer',
    location: 'Test City',
    status: 'active',
    createdAt: '2020-01-01T00:00:00.000Z',
  },
];

function formatServiceUnavailableMessage(errorData: {
  reason?: string;
  issues?: string[];
  requiredActions?: string[];
  diagnostic?: string;
}): string {
  const parts: string[] = [];
  if (errorData.reason) parts.push(errorData.reason);
  if (Array.isArray(errorData.issues) && errorData.issues.length > 0) {
    parts.push(errorData.issues.join(' '));
  }
  if (Array.isArray(errorData.requiredActions) && errorData.requiredActions.length > 0) {
    parts.push(errorData.requiredActions[0]);
  }
  if (errorData.diagnostic) parts.push(errorData.diagnostic);
  return parts.join(' ') || 'Service temporarily unavailable. Please try again later.';
}

function logServiceUnavailableDetails(errorData: {
  reason?: string;
  issues?: string[];
  requiredActions?: string[];
  diagnostic?: string;
}): void {
  console.error(
    '❌ CRITICAL: Service unavailable error when fetching users:',
    errorData.reason || 'Unknown error'
  );
  if (errorData.diagnostic) {
    console.error('   Diagnostic:', errorData.diagnostic);
  }
  if (Array.isArray(errorData.issues) && errorData.issues.length > 0) {
    console.error('   Issues:', errorData.issues.join(' | '));
  }
  if (Array.isArray(errorData.requiredActions) && errorData.requiredActions.length > 0) {
    console.error('   Required actions:', errorData.requiredActions.join(' | '));
  }
}

// Unified data service that handles both local and API data consistently
class DataService {
  private cache: Map<string, { data: any; timestamp: number }> = new Map();
  private readonly CACHE_DURATION = 5 * 60 * 1000; // 5 minutes
  /** Listing reads stay fresh so a seller save shows on the public site within seconds, not five minutes. */
  private readonly VEHICLE_CATALOG_CACHE_MS = 10_000;
  private vehicleCacheMigrated = false;
  /** Coalesce concurrent identical getVehicles() calls (mount + listeners, strict mode, etc.). */
  private vehiclesFetchInflight = new Map<string, Promise<Vehicle[]>>();

  /**
   * Never treat the native app as "development" for data: localhost there is the WebView, not a dev server.
   * Otherwise getVehicles() returns getVehiclesLocal() and ignores Supabase (website would show 7, app 0).
   * Re-evaluates host / env each read so tests and tooling can toggle `import.meta.env` without a stale snapshot.
   */
  private get isDevelopment(): boolean {
    if (typeof window !== 'undefined' && isCapacitorNative()) {
      return false;
    }
    return this.detectDevelopment();
  }

  /** Full `/api/...` URL: same rules as `resolveApiUrl` (WebView → `https://www.reride.co.in/...`). */
  private resolveDataApiUrl(endpoint: string): string {
    const path = endpoint.startsWith('/') ? `/api${endpoint}` : `/api/${endpoint}`;
    return resolveApiUrl(path);
  }

  private detectDevelopment(): boolean {
    try {
      // Safe check for import.meta.env
      // In Jest/CJS environments import.meta might not exist or have env
      const meta = (typeof import.meta !== 'undefined' ? import.meta : {}) as any;

      if (meta && meta.env) {
        if (meta.env.VITE_FORCE_API === 'true') {
          return false;
        }
        if (meta.env.DEV) {
          return true;
        }
      }

      const hostname = typeof window !== 'undefined' ? (window.location?.hostname ?? '') : '';
      const isLocalhost =
        hostname === 'localhost' || hostname === '127.0.0.1' || hostname.includes('localhost');

      const protocol = typeof window !== 'undefined' ? (window.location?.protocol ?? '') : '';

      return isLocalhost || protocol === 'file:';
    } catch {
      return false;
    }
  }

  /** Drop cached public vehicle GETs after a listing create/update/delete. */
  invalidatePublicVehicleReads(): void {
    for (const key of this.cache.keys()) {
      if (key.includes('/vehicles') && !key.includes('type=data')) {
        this.cache.delete(key);
      }
    }
  }

  private async makeApiRequest<T>(
    endpoint: string,
    options: RequestInit = {},
    priority: number = 5
  ): Promise<T> {
    const method = (options.method || 'GET').toUpperCase();
    const shouldSendJson = method !== 'GET' && method !== 'HEAD';

    // Use request queue to prevent rate limiting
    // Higher priority for GET requests (read operations are more critical)
    const requestPriority = method === 'GET' ? Math.max(priority, 7) : priority;

    // Bypass the sequential queue for catalog reads so open is not stalled behind
    // the request stagger. Auth POSTs (/users login/signup) stay queued so concurrent
    // attempts cannot bypass client-side rate limiting.
    const bypassQueue = method === 'GET' && (isCapacitorNative() || endpoint.includes('/vehicles'));

    const doRequest = async () => {
      let csrfHeader: string | undefined;
      if (method === 'POST' || method === 'PUT' || method === 'DELETE') {
        const t = await ensureCsrfToken();
        if (t) csrfHeader = t;
      }

      const headersRecord: Record<string, string> = {
        Accept: 'application/json',
        ...(shouldSendJson ? { 'Content-Type': 'application/json' } : {}),
        ...(csrfHeader ? { 'X-CSRF-Token': csrfHeader } : {}),
        ...(isCapacitorNative() ? { 'X-App-Client': 'capacitor' } : {}),
        ...this.getAuthHeaders(),
        ...((options.headers || {}) as Record<string, string>),
      };

      // Capacitor WebView origin is https://localhost — credentialed cross-origin + third-party cookies
      // often fail; API uses JWT headers and server skips CSRF for X-App-Client: capacitor.
      const credentialsMode: RequestCredentials = isCapacitorNative() ? 'omit' : 'include';

      const fetchOptions: RequestInit = {
        ...options,
        method,
        headers: headersRecord,
        credentials: credentialsMode,
      };

      // Check cache for GET requests (never cache per-user authenticated inventory or admin /users)
      const isUserScopedGet =
        endpoint.includes('action=seller-mine') ||
        endpoint.includes('action=admin-all') ||
        endpoint === '/users' ||
        (endpoint.startsWith('/users?') &&
          !endpoint.includes('role=seller') &&
          !endpoint.includes('role=service_provider'));
      const authFingerprint = isUserScopedGet ? this.getAuthHeaders().Authorization || 'anon' : '';
      const cacheKey = isUserScopedGet
        ? `${endpoint}_${authFingerprint}_${JSON.stringify(options)}`
        : `${endpoint}_${JSON.stringify(options)}`;
      if (method !== 'GET' && method !== 'HEAD' && endpoint.includes('/vehicles')) {
        this.invalidatePublicVehicleReads();
      }
      const vehicleCatalogRead =
        method === 'GET' &&
        !isUserScopedGet &&
        endpoint.includes('/vehicles') &&
        !endpoint.includes('type=data');
      if (method === 'GET' && !isUserScopedGet) {
        const cached = this.cache.get(cacheKey);
        const ttl = vehicleCatalogRead ? this.VEHICLE_CATALOG_CACHE_MS : this.CACHE_DURATION;
        if (cached && Date.now() - cached.timestamp < ttl) {
          // Return cached data immediately to avoid redundant API calls
          if (process.env.NODE_ENV === 'development') {
            logInfo(`✅ Using cached data for ${endpoint}`);
          }
          return cached.data;
        }
      }

      // Helper: perform fetch with timeout so we can retry after token refresh
      const performFetch = async (): Promise<Response> => {
        let timeoutId: NodeJS.Timeout | null = null;
        const primaryUrl = this.resolveDataApiUrl(endpoint);
        let fallbackUrl: string | null = null;
        try {
          const altOrigin = getAlternateApiOriginForFallback();
          if (altOrigin) {
            const pu = new URL(primaryUrl);
            const candidate = `${altOrigin}${pu.pathname}${pu.search}${pu.hash}`;
            const normalized = normalizeRerideApiHostToWww(candidate);
            if (normalized !== primaryUrl) {
              fallbackUrl = normalized;
            }
          }
        } catch {
          fallbackUrl = null;
        }
        const fetchTimeoutMs = isCapacitorNative()
          ? endpoint.includes('/vehicles')
            ? 10000
            : 15000
          : endpoint.includes('/vehicles')
            ? 6000
            : 7000;
        try {
          const controller = new AbortController();
          timeoutId = setTimeout(() => controller.abort(), fetchTimeoutMs);

          // Only log vehicle API URL diagnostics in development
          if (this.isDevelopment && endpoint.includes('/vehicles')) {
            logInfo('VEHICLES_API_URLS', { primaryUrl, fallbackUrl });
          }

          const resp = await fetch(primaryUrl, {
            ...fetchOptions,
            signal: controller.signal,
          });

          if (timeoutId) {
            clearTimeout(timeoutId);
            timeoutId = null;
          }

          return resp;
        } catch (fetchError) {
          if (timeoutId) {
            clearTimeout(timeoutId);
            timeoutId = null;
          }

          if (
            fetchError instanceof Error &&
            (fetchError.name === 'AbortError' || fetchError.message.includes('aborted'))
          ) {
            throw new Error('API request timeout');
          }
          // Best-effort fallback for cases where only one hostname works (common on some networks/DNS).
          // If the fallback also fails, we throw the same user-facing network error.
          if (fetchError instanceof Error) {
            // This will show up in logcat and helps diagnose the exact failure.
            // eslint-disable-next-line no-console
            const shouldDebugVehicles = endpoint.includes('/vehicles');
            if (shouldDebugVehicles) {
              console.warn('API fetch failed (network). Retrying with fallback if available:', {
                message: fetchError.message,
                name: fetchError.name,
                primaryUrl,
                fallbackUrl,
              });
            }
          }

          const fallbackFetchUrl = fallbackUrl;

          if (fallbackFetchUrl) {
            try {
              const shouldDebugVehicles = endpoint.includes('/vehicles');
              if (shouldDebugVehicles) {
                // eslint-disable-next-line no-console
                console.warn('VEHICLES_API_TRY_FALLBACK_URL', fallbackFetchUrl);
              }
              const controller2 = new AbortController();
              const timeoutId2 = setTimeout(() => controller2.abort(), fetchTimeoutMs);
              const resp2 = await fetch(fallbackFetchUrl, {
                ...fetchOptions,
                signal: controller2.signal,
              });
              clearTimeout(timeoutId2);
              if (endpoint.includes('/vehicles')) {
                // eslint-disable-next-line no-console
                console.warn('VEHICLES_API_FALLBACK_RESPONDED', resp2.status);
              }
              return resp2;
            } catch {
              // Swallow and throw the primary network error below.
              if (endpoint.includes('/vehicles')) {
                // eslint-disable-next-line no-console
                console.warn('VEHICLES_API_FALLBACK_FAILED_NETWORK');
              }
            }
          }

          throw new Error('Network error: Unable to reach API server');
        }
      };

      let response: Response = await performFetch();

      // If the access token expired, try one refresh + retry before failing
      if (response.status === 401) {
        try {
          const { refreshAccessToken } = await import('./userService');
          const refreshResult = await refreshAccessToken();
          if (refreshResult.success && refreshResult.accessToken) {
            headersRecord['Authorization'] = `Bearer ${refreshResult.accessToken}`;
            response = await performFetch();
          }
        } catch (authError) {
          console.warn('⚠️ Token refresh during API request failed:', authError);
        }
      }

      if (!response.ok) {
        // Handle rate limiting (429) specially
        if (response.status === 429) {
          const errorText = await response.text();
          let errorMessage = 'Too many requests. Please wait a moment and try again.';
          let retryAfter: number | undefined;

          try {
            const errorData = JSON.parse(errorText);
            errorMessage = errorData.reason || errorData.error || errorMessage;
            if (typeof errorData.retryAfter === 'number') {
              retryAfter = errorData.retryAfter;
            }
          } catch {
            // Use default error message if JSON parsing fails
          }

          const { parseRetryAfterSeconds } = await import('../utils/rateLimitClient.js');
          retryAfter = retryAfter ?? parseRetryAfterSeconds(response) ?? undefined;

          const error: any = new Error(errorMessage);
          error.status = 429;
          error.code = 429;
          if (retryAfter != null) error.retryAfter = retryAfter;
          throw error;
        }

        // Handle 503 Service Unavailable errors (configuration / security prerequisites)
        if (response.status === 503) {
          const errorText = await response.text();
          let errorMessage = 'Service temporarily unavailable. Please try again later.';
          let errorData: any = {};

          try {
            errorData = JSON.parse(errorText);
            errorMessage = formatServiceUnavailableMessage(errorData);
          } catch {
            // Use default error message if JSON parsing fails
          }

          // Throw error with status code and preserve error data
          const error: any = new Error(errorMessage);
          error.status = 503;
          error.code = 503;
          error.errorData = errorData; // Preserve full error object for detailed logging
          throw error;
        }

        // For 404 errors in development, fail silently and let fallback handle it
        if (response.status === 404 && this.isDevelopment) {
          throw new Error('API endpoint not found (expected in development)');
        }

        const errorText = await response.text();
        let errorMessage = `API Error: ${response.status} - ${response.statusText}`;

        try {
          const errorData = JSON.parse(errorText);
          errorMessage = errorData.error || errorData.reason || errorMessage;
        } catch {
          // Use default error message if JSON parsing fails
        }

        throw new Error(errorMessage);
      }

      const contentType = response.headers.get('content-type') || '';
      if (!contentType.includes('application/json')) {
        const text = await response.text();
        console.error('Unexpected non-JSON response from API:', text.slice(0, 300));
        if (text.includes('Authentication Required') || text.includes('Vercel Authentication')) {
          throw new Error(
            'Authentication is required to access the API. Please ensure the deployment protection bypass cookie is set.'
          );
        }
        throw new Error(
          'Unexpected response from server. Expected JSON but received a different format.'
        );
      }

      const data = await response.json();

      // Cache GET requests (public catalog only — never cache per-user inventory)
      if (method === 'GET' && !isUserScopedGet) {
        this.cache.set(cacheKey, { data, timestamp: Date.now() });
      }

      return data;
    };

    if (bypassQueue) {
      return doRequest();
    }

    return queueRequest(doRequest, {
      priority: requestPriority,
      id: `${method}_${endpoint}`,
      maxRetries: method === 'GET' ? 2 : 1,
    });
  }

  private getAuthHeaders(): Record<string, string> {
    try {
      const accessToken =
        getBrowserAccessTokenForApi() ||
        (typeof sessionStorage !== 'undefined' ? sessionStorage.getItem('accessToken') : null);
      if (accessToken) {
        if (process.env.NODE_ENV === 'development') {
          logInfo('📊 getAuthHeaders: Access token found, length:', accessToken.length);
        }
        return { Authorization: `Bearer ${accessToken}` };
      }
      // Many routes (e.g. published vehicles) are public — missing token is normal for anonymous users.
      return {};
    } catch (error) {
      console.error('Failed to get auth headers:', error);
      return {};
    }
  }

  private getLocalStorageData<T>(key: string, fallback: T): T {
    try {
      const data = localStorage.getItem(key);
      return data ? JSON.parse(data) : fallback;
    } catch (error) {
      console.warn(`Failed to parse localStorage data for ${key}:`, error);
      return fallback;
    }
  }

  private setLocalStorageData<T>(key: string, data: T): void {
    try {
      localStorage.setItem(key, JSON.stringify(data));
    } catch (error) {
      console.error(`Failed to save data to localStorage for ${key}:`, error);
      if (error instanceof Error && error.name === 'QuotaExceededError') {
        // Clear old data and try again
        this.clearOldData();
        try {
          localStorage.setItem(key, JSON.stringify(data));
        } catch (retryError) {
          console.error(`Failed to save data after clearing old data:`, retryError);
        }
      }
    }
  }

  private clearOldData(): void {
    const keysToKeep = ['reRideCurrentUser', 'wishlist', 'comparisonList'];
    const allKeys = Object.keys(localStorage);

    for (const key of allKeys) {
      if (!keysToKeep.includes(key) && key.startsWith('reRide')) {
        localStorage.removeItem(key);
      }
    }
  }

  /**
   * Parse GET /users-style JSON. Used for both admin full list and public seller directory.
   */
  private extractUsersFromApiResponse(
    rawResponse:
      | User[]
      | { users?: User[]; data?: User[]; success?: boolean; reason?: string }
      | null
      | undefined
  ): User[] {
    if (!rawResponse || typeof rawResponse !== 'object') return [];
    if (Array.isArray(rawResponse)) return rawResponse;
    if ('success' in rawResponse && rawResponse.success === false) return [];
    if (Array.isArray(rawResponse.users)) return rawResponse.users;
    if (Array.isArray(rawResponse.data)) return rawResponse.data;
    return [];
  }

  /**
   * Public dealer rows (includes `mobile` for listing Call button). Anonymous GET /users returns [];
   * the API exposes sellers at GET /users?role=seller and car-service providers at GET /users?role=service_provider.
   */
  private async fetchPublicSellersForCatalog(): Promise<User[]> {
    try {
      const raw = await this.makeApiRequest<
        User[] | { users?: User[]; data?: User[]; success?: boolean; reason?: string }
      >('/users?role=seller', {}, 7);
      const sellers = this.extractUsersFromApiResponse(raw);
      if (sellers.length > 0) {
        logInfo(
          `✅ Loaded ${sellers.length} public sellers for listing contact (GET /users?role=seller)`
        );
      }
      return sellers;
    } catch (e) {
      console.warn('⚠️ Public sellers fetch failed:', e);
      return [];
    }
  }

  /**
   * Full user list for admins; otherwise public sellers so vehicle detail can resolve seller phone.
   */
  private async resolveProductionUsersFromApi(
    rawResponse:
      | User[]
      | { users?: User[]; data?: User[]; success?: boolean; reason?: string }
      | null
      | undefined
  ): Promise<User[]> {
    const direct = this.extractUsersFromApiResponse(rawResponse);
    if (direct.length > 0) return direct;
    return this.fetchPublicSellersForCatalog();
  }

  /** Normalize GET /vehicles response (array or paginated envelope). */
  private extractVehiclesFromApiResponse(
    response:
      | Vehicle[]
      | {
          vehicles?: Vehicle[];
          pagination?: {
            page?: number;
            limit?: number;
            total?: number;
            pages?: number;
            hasMore?: boolean;
          };
        }
  ): {
    vehicles: Vehicle[];
    pagination?: {
      page?: number;
      limit?: number;
      total?: number;
      pages?: number;
      hasMore?: boolean;
    };
  } {
    if (Array.isArray(response)) {
      return { vehicles: response };
    }
    if (response && typeof response === 'object' && 'vehicles' in response) {
      return {
        vehicles: response.vehicles || [],
        pagination: response.pagination,
      };
    }
    throw new Error('Invalid response format: expected array or object with vehicles property');
  }

  /**
   * If the API returns a paginated envelope with hasMore, fetch remaining pages so the app matches the website inventory.
   * (Public published listing only — admin-all returns a full array in one response.)
   */
  private async expandPublishedVehiclesIfPaginated(
    firstResponse:
      | Vehicle[]
      | {
          vehicles?: Vehicle[];
          pagination?: {
            page?: number;
            limit?: number;
            total?: number;
            pages?: number;
            hasMore?: boolean;
          };
        },
    includeAllStatuses: boolean,
    isNativeWebView: boolean
  ): Promise<Vehicle[]> {
    const { vehicles, pagination } = this.extractVehiclesFromApiResponse(firstResponse);
    if (includeAllStatuses || !pagination) {
      return vehicles;
    }

    const p = pagination;
    const total = typeof p.total === 'number' && !Number.isNaN(p.total) ? p.total : undefined;
    const pages = typeof p.pages === 'number' && !Number.isNaN(p.pages) ? p.pages : undefined;
    const pageNum = Number(p.page) || 1;

    // Do not trust hasMore alone — align with total/pages so we never request page 2 when the server reports a single page (avoids noisy logs and wasted requests).
    if (pages !== undefined && pageNum >= pages) {
      return vehicles;
    }
    if (total !== undefined && vehicles.length >= total) {
      return vehicles;
    }
    if (!p.hasMore) {
      return vehicles;
    }

    const limit = Math.max(1, Number(p.limit) || 50);
    let page = pageNum + 1;
    let hasMore = !!p.hasMore;
    const merged = [...vehicles];
    const maxPages = 100;

    while (hasMore && page <= maxPages) {
      const endpoint = this.buildPublishedVehiclesEndpoint(
        page,
        limit,
        this.publishedCatalogCursor.filters
      );
      const nextRaw = await this.makeApiRequest<
        Vehicle[] | { vehicles: Vehicle[]; pagination?: typeof pagination }
      >(endpoint);
      const next = this.extractVehiclesFromApiResponse(nextRaw);
      merged.push(...next.vehicles);
      if (next.vehicles.length === 0) {
        break;
      }
      const np = next.pagination;
      if (typeof np?.total === 'number' && merged.length >= np.total) {
        break;
      }
      if (typeof np?.pages === 'number' && page >= np.pages) {
        break;
      }
      hasMore = !!np?.hasMore;
      page++;
    }

    if (hasMore && page > maxPages) {
      console.warn(
        `⚠️ Vehicle pagination stopped at ${maxPages} pages (safety cap). Loaded ${merged.length} vehicles.`
      );
    } else if (merged.length > vehicles.length) {
      logInfo(
        `✅ Expanded paginated vehicle listing: ${merged.length} total (was ${vehicles.length} on first page)`
      );
    }
    return merged;
  }

  /**
   * Web storefront: optionally expand remaining pages in the background.
   * Disabled by default — listing uses on-demand page fetches instead of
   * holding the full catalog in memory (company-standard pagination).
   * Re-enable with VITE_VEHICLES_FULL_HYDRATION=true for admin-like full cache.
   */
  private shouldFullHydratePublishedCatalog(): boolean {
    try {
      const meta = (typeof import.meta !== 'undefined' ? import.meta : {}) as {
        env?: { VITE_VEHICLES_FULL_HYDRATION?: string };
      };
      return String(meta?.env?.VITE_VEHICLES_FULL_HYDRATION || '').toLowerCase() === 'true';
    } catch {
      return false;
    }
  }

  /** Optional server-side filters for published listing pagination. */
  private publishedCatalogCursor: {
    page: number;
    limit: number;
    hasMore: boolean;
    total: number;
    filters: Record<string, string>;
  } = { page: 1, limit: 30, hasMore: false, total: 0, filters: {} };

  getPublishedCatalogHasMore(): boolean {
    return this.publishedCatalogCursor.hasMore;
  }

  getPublishedCatalogTotal(): number {
    return this.publishedCatalogCursor.total;
  }

  /** Normalize list filters into stable query-string params. */
  private normalizePublishedFilters(
    filters?: Record<string, string | number | undefined | null> | null
  ): Record<string, string> {
    if (!filters) return {};
    const out: Record<string, string> = {};
    for (const [key, value] of Object.entries(filters)) {
      if (value === undefined || value === null) continue;
      const s = String(value).trim();
      if (!s || s === 'ALL') continue;
      out[key] = s;
    }
    return out;
  }

  private publishedFiltersEqual(a: Record<string, string>, b: Record<string, string>): boolean {
    const keys = new Set([...Object.keys(a), ...Object.keys(b)]);
    for (const key of keys) {
      if ((a[key] || '') !== (b[key] || '')) return false;
    }
    return true;
  }

  private buildPublishedVehiclesEndpoint(
    page: number,
    limit: number,
    filters: Record<string, string> = this.publishedCatalogCursor.filters
  ): string {
    const params = new URLSearchParams();
    params.set('limit', String(limit));
    params.set('page', String(page));
    params.set('skipExpiryCheck', 'true');
    for (const [key, value] of Object.entries(filters)) {
      params.set(key, value);
    }
    return `/vehicles?${params.toString()}`;
  }

  private rememberPublishedCursor(
    pagination?: {
      page?: number;
      limit?: number;
      total?: number;
      pages?: number;
      hasMore?: boolean;
    },
    pageVehiclesLength = 0,
    filters: Record<string, string> = this.publishedCatalogCursor.filters
  ): void {
    if (!pagination) {
      this.publishedCatalogCursor = {
        page: 1,
        limit: this.getWebVehiclesPageSize(),
        hasMore: false,
        total: pageVehiclesLength,
        filters,
      };
      return;
    }
    const page = Number(pagination.page) || 1;
    const limit = Math.max(1, Number(pagination.limit) || this.getWebVehiclesPageSize());
    const total =
      typeof pagination.total === 'number' && !Number.isNaN(pagination.total)
        ? pagination.total
        : pageVehiclesLength;
    const pages =
      typeof pagination.pages === 'number' && !Number.isNaN(pagination.pages)
        ? pagination.pages
        : undefined;
    const hasMore =
      !!pagination.hasMore ||
      (pages !== undefined && page < pages) ||
      (typeof pagination.total === 'number' && page * limit < pagination.total);
    this.publishedCatalogCursor = { page, limit, hasMore, total, filters };
  }

  /**
   * Fetch page 1 under the given filters (replaces cursor). Used when city/filters change.
   */
  async fetchPublishedVehiclesWithFilters(
    filters?: Record<string, string | number | undefined | null> | null
  ): Promise<{ vehicles: Vehicle[]; hasMore: boolean; total: number; reset: true }> {
    const nextFilters = this.normalizePublishedFilters(filters);
    const limit = this.publishedCatalogCursor.limit || this.getWebVehiclesPageSize();
    const endpoint = this.buildPublishedVehiclesEndpoint(1, limit, nextFilters);
    const raw = await this.makeApiRequest<
      | Vehicle[]
      | {
          vehicles?: Vehicle[];
          pagination?: {
            page?: number;
            limit?: number;
            total?: number;
            pages?: number;
            hasMore?: boolean;
          };
        }
    >(endpoint);
    const { vehicles, pagination } = this.extractVehiclesFromApiResponse(raw);
    this.rememberPublishedCursor(pagination, vehicles.length, nextFilters);
    if (!pagination) {
      this.publishedCatalogCursor = {
        page: 1,
        limit,
        hasMore: vehicles.length >= limit,
        total: vehicles.length,
        filters: nextFilters,
      };
    }
    return {
      vehicles: this.finalizeVehicleList(vehicles),
      hasMore: this.publishedCatalogCursor.hasMore,
      total: this.publishedCatalogCursor.total,
      reset: true,
    };
  }

  /**
   * Fetch the next published page and return only the new rows (for catalog append).
   * If `filters` differ from the current cursor, resets to page 1 under those filters.
   */
  async fetchNextPublishedVehiclePage(
    filters?: Record<string, string | number | undefined | null> | null
  ): Promise<{
    vehicles: Vehicle[];
    hasMore: boolean;
    total: number;
    reset: boolean;
  }> {
    const nextFilters =
      filters === undefined || filters === null
        ? this.publishedCatalogCursor.filters
        : this.normalizePublishedFilters(filters);

    if (!this.publishedFiltersEqual(nextFilters, this.publishedCatalogCursor.filters)) {
      return this.fetchPublishedVehiclesWithFilters(nextFilters);
    }

    if (!this.publishedCatalogCursor.hasMore) {
      return {
        vehicles: [],
        hasMore: false,
        total: this.publishedCatalogCursor.total,
        reset: false,
      };
    }
    const nextPage = this.publishedCatalogCursor.page + 1;
    const limit = this.publishedCatalogCursor.limit;
    const endpoint = this.buildPublishedVehiclesEndpoint(nextPage, limit, nextFilters);
    const raw = await this.makeApiRequest<
      | Vehicle[]
      | {
          vehicles?: Vehicle[];
          pagination?: {
            page?: number;
            limit?: number;
            total?: number;
            pages?: number;
            hasMore?: boolean;
          };
        }
    >(endpoint);
    const { vehicles, pagination } = this.extractVehiclesFromApiResponse(raw);
    this.rememberPublishedCursor(pagination, vehicles.length, nextFilters);
    // If API omitted pagination, advance manually when we got a full page.
    if (!pagination) {
      const hasMore = vehicles.length >= limit;
      this.publishedCatalogCursor = {
        page: nextPage,
        limit,
        hasMore,
        total: this.publishedCatalogCursor.total + vehicles.length,
        filters: nextFilters,
      };
    }
    return {
      vehicles: this.finalizeVehicleList(vehicles),
      hasMore: this.publishedCatalogCursor.hasMore,
      total: this.publishedCatalogCursor.total,
      reset: false,
    };
  }

  /**
   * Web storefront optimization:
   * return page-1 quickly, then optionally hydrate remaining pages in the background.
   */
  private hydrateRemainingVehiclePagesInBackground(
    firstResponse:
      | Vehicle[]
      | {
          vehicles?: Vehicle[];
          pagination?: {
            page?: number;
            limit?: number;
            total?: number;
            pages?: number;
            hasMore?: boolean;
          };
        },
    includeAllStatuses: boolean,
    isNativeWebView: boolean,
    cacheKey: string
  ): void {
    if (!this.shouldFullHydratePublishedCatalog()) {
      if (typeof window !== 'undefined' && window.dispatchEvent) {
        const { vehicles, pagination } = this.extractVehiclesFromApiResponse(firstResponse);
        this.rememberPublishedCursor(pagination, vehicles.length, {});
        window.dispatchEvent(
          new CustomEvent('vehiclesBackgroundHydration', {
            detail: { status: 'done', count: vehicles.length, deferred: true },
          })
        );
      }
      return;
    }

    if (typeof window !== 'undefined' && window.dispatchEvent) {
      window.dispatchEvent(
        new CustomEvent('vehiclesBackgroundHydration', { detail: { status: 'start' } })
      );
    }

    this.expandPublishedVehiclesIfPaginated(firstResponse, includeAllStatuses, isNativeWebView)
      .then(fullVehicles => {
        if (!Array.isArray(fullVehicles) || fullVehicles.length === 0) {
          if (typeof window !== 'undefined' && window.dispatchEvent) {
            window.dispatchEvent(
              new CustomEvent('vehiclesBackgroundHydration', {
                detail: { status: 'done', count: 0 },
              })
            );
          }
          return;
        }
        this.setLocalStorageData(cacheKey, fullVehicles);
        this.publishedCatalogCursor = {
          page: Math.max(1, Math.ceil(fullVehicles.length / this.getWebVehiclesPageSize())),
          limit: this.getWebVehiclesPageSize(),
          hasMore: false,
          total: fullVehicles.length,
          filters: {},
        };
        if (typeof window !== 'undefined' && window.dispatchEvent) {
          window.dispatchEvent(
            new CustomEvent('vehiclesCacheUpdated', { detail: { vehicles: fullVehicles } })
          );
          window.dispatchEvent(
            new CustomEvent('vehiclesBackgroundHydration', {
              detail: { status: 'done', count: fullVehicles.length },
            })
          );
        }
      })
      .catch(error => {
        console.warn('Background vehicle page hydration failed:', error);
        if (typeof window !== 'undefined' && window.dispatchEvent) {
          window.dispatchEvent(
            new CustomEvent('vehiclesBackgroundHydration', { detail: { status: 'error' } })
          );
        }
      });
  }

  /** Web published listing: page size before merging pages (20–200). Override with VITE_VEHICLES_PAGE_SIZE. */
  private getWebVehiclesPageSize(): number {
    try {
      const meta = (typeof import.meta !== 'undefined' ? import.meta : {}) as any;
      const raw = meta?.env?.VITE_VEHICLES_PAGE_SIZE;
      const n = raw !== undefined && raw !== '' ? parseInt(String(raw), 10) : NaN;
      if (Number.isFinite(n) && n >= 20 && n <= 200) {
        return n;
      }
    } catch {
      /* ignore */
    }
    return 30;
  }

  /**
   * Consume the boot-script prefetch (reride-boot.js) when the React app mounts.
   * Returns null if unavailable, still in flight with no data, or invalid.
   */
  private async tryConsumeEarlyVehiclesPrefetch(): Promise<
    | Vehicle[]
    | {
        vehicles?: Vehicle[];
        pagination?: {
          page?: number;
          limit?: number;
          total?: number;
          pages?: number;
          hasMore?: boolean;
        };
      }
    | null
  > {
    if (typeof window === 'undefined') return null;
    const early = (window as Window & { __RERIDE_EARLY_VEHICLES__?: Promise<unknown> })
      .__RERIDE_EARLY_VEHICLES__;
    if (!early || typeof early.then !== 'function') return null;
    // Never block catalog init on a hung/slow boot prefetch (was awaiting for minutes).
    const PREFETCH_WAIT_MS = 4500;
    try {
      const raw = await Promise.race([
        early,
        new Promise<null>(resolve => {
          setTimeout(() => resolve(null), PREFETCH_WAIT_MS);
        }),
      ]);
      // Clear so a late-resolving hung promise cannot be awaited again.
      try {
        delete (window as Window & { __RERIDE_EARLY_VEHICLES__?: Promise<unknown> })
          .__RERIDE_EARLY_VEHICLES__;
      } catch {
        /* ignore */
      }
      if (!raw) return null;
      if (Array.isArray(raw)) return raw;
      if (typeof raw === 'object' && raw !== null && 'vehicles' in raw) {
        return raw as {
          vehicles?: Vehicle[];
          pagination?: {
            page?: number;
            limit?: number;
            total?: number;
            pages?: number;
            hasMore?: boolean;
          };
        };
      }
    } catch {
      /* fall through to normal fetch */
    }
    return null;
  }

  /** Published list URL: native stays small pages; web uses chunked fetch + merge unless legacy env is set. */
  private buildPublishedVehiclesFirstPageEndpoint(
    includeAllStatuses: boolean,
    isNativeWebView: boolean,
    nativeVehiclesPageLimit: number
  ): string {
    if (includeAllStatuses) {
      return '/vehicles?action=admin-all';
    }
    if (isNativeWebView) {
      return `/vehicles?limit=${nativeVehiclesPageLimit}&page=1&skipExpiryCheck=true`;
    }
    const legacyFull =
      typeof import.meta !== 'undefined' &&
      String((import.meta as any).env?.VITE_VEHICLES_LEGACY_FULL_FETCH || '').toLowerCase() ===
        'true' &&
      (import.meta as any).env?.MODE !== 'production' &&
      (import.meta as any).env?.PROD !== true;
    if (legacyFull) {
      return '/vehicles?limit=0&skipExpiryCheck=true';
    }
    const pageSize = this.getWebVehiclesPageSize();
    return `/vehicles?limit=${pageSize}&page=1&skipExpiryCheck=true`;
  }

  // Vehicle operations
  async getVehicles(
    includeAllStatuses: boolean = false,
    forceRefresh: boolean = false
  ): Promise<Vehicle[]> {
    const useApiInDev =
      this.isDevelopment &&
      typeof import.meta !== 'undefined' &&
      (import.meta as any).env?.VITE_SUPABASE_URL;

    if (this.isDevelopment && !useApiInDev) {
      return this.getVehiclesLocal();
    }

    const isNativeWebView = isCapacitorNative();
    const inflightKey = `${includeAllStatuses}\0${forceRefresh}\0${isNativeWebView}\0${useApiInDev}`;
    const existing = this.vehiclesFetchInflight.get(inflightKey);
    if (existing) {
      return existing;
    }

    const run = this.executeGetVehicles(
      includeAllStatuses,
      forceRefresh,
      useApiInDev,
      isNativeWebView
    );
    this.vehiclesFetchInflight.set(inflightKey, run);
    void run.finally(() => {
      if (this.vehiclesFetchInflight.get(inflightKey) === run) {
        this.vehiclesFetchInflight.delete(inflightKey);
      }
    });
    return run;
  }

  /** Full published listing by canonical id (includes sellerDisclosureChecklist). */
  async getPublishedVehicleDetail(
    id: number | string,
    databaseId?: string
  ): Promise<Vehicle | null> {
    const pk = String(databaseId || id || '').trim();
    if (!pk) return null;
    try {
      const vehicle = await this.makeApiRequest<Vehicle | { success?: boolean; reason?: string }>(
        `/vehicles?action=detail&id=${encodeURIComponent(pk)}`,
        { method: 'GET' },
        12
      );
      if (!vehicle || typeof vehicle !== 'object' || Array.isArray(vehicle)) return null;
      if ('success' in vehicle && vehicle.success === false) return null;
      if (!('id' in vehicle) || (vehicle as Vehicle).id == null) return null;
      return this.finalizeVehicleList([vehicle as Vehicle])[0] || null;
    } catch (error) {
      console.warn('⚠️ getPublishedVehicleDetail failed:', error);
      return null;
    }
  }

  /** Seller dashboard inventory — all statuses for the authenticated seller. */
  async getSellerVehicles(sellerEmail?: string): Promise<Vehicle[]> {
    const normalizedEmail = (sellerEmail || this.getCurrentUser()?.email || '')
      .toLowerCase()
      .trim();
    if (!normalizedEmail) return [];

    const useApiInDev =
      this.isDevelopment &&
      typeof import.meta !== 'undefined' &&
      (import.meta as any).env?.VITE_SUPABASE_URL;

    if (this.isDevelopment && !useApiInDev) {
      const all = await this.getVehiclesLocal();
      return this.finalizeVehicleList(filterVehiclesBySellerEmail(all, normalizedEmail));
    }

    const vehicles = await this.makeApiRequest<Vehicle[]>('/vehicles?action=seller-mine', {
      method: 'GET',
    });
    if (!Array.isArray(vehicles)) {
      throw new Error('Invalid response format: expected array');
    }
    return this.finalizeVehicleList(filterVehiclesBySellerEmail(vehicles, normalizedEmail));
  }

  private ensureVehicleCacheMigrated(): void {
    if (this.vehicleCacheMigrated) return;
    migrateVehicleListCache();
    this.vehicleCacheMigrated = true;
  }

  private finalizeVehicleList(vehicles: Vehicle[]): Vehicle[] {
    return normalizeVehiclesList(vehicles);
  }

  private async executeGetVehicles(
    includeAllStatuses: boolean,
    forceRefresh: boolean,
    _useApiInDev: boolean,
    isNativeWebView: boolean
  ): Promise<Vehicle[]> {
    this.ensureVehicleCacheMigrated();
    const nativeVehiclesPageLimit = 30;
    const maxNativeVehiclesCacheChars = 2_000_000; // ~2MB; generous limit so full dataset fits in cache

    const cacheKey = includeAllStatuses ? 'reRideVehicles_admin_prod' : 'reRideVehicles_prod';
    if (isNativeWebView) {
      try {
        const raw = localStorage.getItem(cacheKey);
        if (raw && raw.length > maxNativeVehiclesCacheChars) {
          localStorage.removeItem(cacheKey);
          console.warn(`⚠️ Cleared oversized native vehicle cache (${raw.length} chars)`);
        }
      } catch {
        /* ignore */
      }
    }
    const cachedVehicles = this.getLocalStorageData<Vehicle[]>(cacheKey, []);

    if (cachedVehicles.length > 0 && !forceRefresh && !isNativeWebView) {
      const endpoint = this.buildPublishedVehiclesFirstPageEndpoint(
        includeAllStatuses,
        isNativeWebView,
        nativeVehiclesPageLimit
      );
      this.makeApiRequest<Vehicle[] | { vehicles: Vehicle[]; pagination?: any }>(endpoint)
        .then(async response => {
          try {
            // Storefront: refresh page 1 only — do not re-expand the full catalog in the background.
            const { vehicles: pageVehicles, pagination } =
              this.extractVehiclesFromApiResponse(response);
            this.rememberPublishedCursor(pagination, pageVehicles.length, {});
            let vehicles = pageVehicles;
            if (includeAllStatuses || this.shouldFullHydratePublishedCatalog()) {
              vehicles = await this.expandPublishedVehiclesIfPaginated(
                response,
                includeAllStatuses,
                isNativeWebView
              );
            }
            if (Array.isArray(vehicles) && vehicles.length >= 0) {
              const normalized = this.finalizeVehicleList(vehicles);
              // A finished page (hasMore false, or a raw full list) is the live catalog:
              // drop listings the server no longer returns. A partial page only upserts.
              const authoritative =
                !includeAllStatuses && (pagination == null || pagination.hasMore === false);
              const prevCache = this.getLocalStorageData<Vehicle[]>(cacheKey, []);
              const toStore = mergeVehicleCatalog(prevCache, normalized, includeAllStatuses, {
                authoritative,
              });
              this.setLocalStorageData(cacheKey, toStore);
              logInfo(
                `✅ Background refresh: Updated cache with ${toStore.length} vehicles (page refresh)`
              );
              if (typeof window !== 'undefined' && window.dispatchEvent) {
                window.dispatchEvent(
                  new CustomEvent('vehiclesCacheUpdated', {
                    detail: { vehicles: toStore, authoritative },
                  })
                );
              }
            } else if (vehicles.length === 0) {
              console.warn('⚠️ Background refresh returned 0 vehicles. Keeping cached data.');
            }
          } catch (parseErr) {
            console.warn('⚠️ Invalid background refresh response format:', parseErr);
          }
        })
        .catch(error => {
          console.warn('Background vehicle refresh failed (using cache):', error);
        });

      logInfo(`✅ Returning ${cachedVehicles.length} cached vehicles instantly`);
      return this.finalizeVehicleList(cachedVehicles);
    }

    try {
      const endpoint = this.buildPublishedVehiclesFirstPageEndpoint(
        includeAllStatuses,
        isNativeWebView,
        nativeVehiclesPageLimit
      );
      let response: Vehicle[] | { vehicles?: Vehicle[]; pagination?: any } | null = null;
      if (!forceRefresh && !includeAllStatuses) {
        response = await this.tryConsumeEarlyVehiclesPrefetch();
        if (response) {
          logInfo('✅ Used early vehicle prefetch from boot script');
        }
      }
      if (!response) {
        response = await this.makeApiRequest<
          Vehicle[] | { vehicles?: Vehicle[]; pagination?: any }
        >(endpoint);
      }
      // Paint page 1 immediately on web AND native — never sequentially expand 100 pages on open.
      const shouldFastPaintFirstPage =
        !includeAllStatuses && !forceRefresh && !this.shouldFullHydratePublishedCatalog();

      let vehicles: Vehicle[];
      if (shouldFastPaintFirstPage) {
        const { vehicles: firstPageVehicles, pagination } =
          this.extractVehiclesFromApiResponse(response);
        vehicles = firstPageVehicles;
        this.rememberPublishedCursor(pagination, firstPageVehicles.length, {});

        const hasMorePages =
          !!pagination?.hasMore &&
          ((typeof pagination.pages === 'number' &&
            (Number(pagination.page) || 1) < pagination.pages) ||
            (typeof pagination.total === 'number' && firstPageVehicles.length < pagination.total) ||
            (pagination.pages === undefined && pagination.total === undefined));

        if (hasMorePages && this.shouldFullHydratePublishedCatalog()) {
          this.hydrateRemainingVehiclePagesInBackground(
            response,
            includeAllStatuses,
            isNativeWebView,
            cacheKey
          );
        }
      } else if (!includeAllStatuses && forceRefresh && !this.shouldFullHydratePublishedCatalog()) {
        // Soft force-refresh: page 1 only (realtime/poll) — avoid full expand.
        const { vehicles: firstPageVehicles, pagination } =
          this.extractVehiclesFromApiResponse(response);
        vehicles = firstPageVehicles;
        this.rememberPublishedCursor(pagination, firstPageVehicles.length, {});
      } else {
        vehicles = await this.expandPublishedVehiclesIfPaginated(
          response,
          includeAllStatuses,
          isNativeWebView
        );
        if (!includeAllStatuses) {
          this.publishedCatalogCursor = {
            page: Math.max(1, Math.ceil(vehicles.length / this.getWebVehiclesPageSize())),
            limit: this.getWebVehiclesPageSize(),
            hasMore: false,
            total: vehicles.length,
            filters: {},
          };
        }
      }

      if (!Array.isArray(vehicles)) {
        console.error('❌ Invalid response format: expected array, got:', typeof vehicles);
        throw new Error('Invalid response format: expected array');
      }

      logInfo(
        `✅ Loaded ${vehicles.length} vehicles from production API (response type: ${Array.isArray(response) ? 'array' : 'paginated'}${forceRefresh ? ', forced refresh' : ''})`
      );

      if (vehicles.length === 0) {
        console.warn('⚠️ API returned 0 vehicles. This might indicate:');
        console.warn('   1. No vehicles exist in the database');
        console.warn('   2. All vehicles are filtered out (check status filters)');
        console.warn('   3. Database connection issue');
        console.warn('   4. Authentication/authorization issue');
        if (includeAllStatuses) {
          console.warn('   5. Admin query might be failing - check SUPABASE_SERVICE_ROLE_KEY');
        }
      } else if (includeAllStatuses) {
        const statusCounts = vehicles.reduce(
          (acc, v) => {
            acc[v.status] = (acc[v.status] || 0) + 1;
            return acc;
          },
          {} as Record<string, number>
        );
        logInfo(`📊 Vehicle status breakdown:`, statusCounts);
      }

      const normalized = this.finalizeVehicleList(vehicles);
      this.setLocalStorageData(cacheKey, normalized);
      return normalized;
    } catch (error) {
      const errorMessage = error instanceof Error ? error.message : String(error);
      console.error('❌ Production API failed to load vehicles:', errorMessage);

      if (errorMessage.includes('ECONNREFUSED') || errorMessage.includes('Network error')) {
        console.error('💡 API Server Connection Issue:');
        console.error('   The API server may not be running.');
        console.error('   Solution: Start the API server with: npm run dev:api');
      } else if (errorMessage.includes('timeout')) {
        console.error('💡 API Request Timeout:');
        console.error('   The API server is not responding in time.');
        console.error('   Solution: Check if API server is running and responsive');
      } else if (errorMessage.includes('401') || errorMessage.includes('Unauthorized')) {
        console.error('💡 Authentication Issue:');
        console.error('   Authentication may be required or token expired.');
        console.error('   Solution: Try logging in again');
      }

      if (cachedVehicles.length > 0) {
        console.warn(
          `⚠️ Using stale cached data (${cachedVehicles.length} vehicles) due to API failure`
        );
        return this.finalizeVehicleList(cachedVehicles);
      }

      console.error('❌ No cached production data available. API error details:', {
        message: errorMessage,
        endpoint: includeAllStatuses ? '/vehicles?action=admin-all' : '/vehicles',
        timestamp: new Date().toISOString(),
      });

      if (typeof window !== 'undefined') {
        console.error('💡 Troubleshooting:');
        console.error('   1. Check if API server is running: npm run dev:api');
        console.error('   2. Check if Firebase is properly configured');
        console.error('   3. Verify /api/vehicles endpoint is working');
        console.error('   4. Check browser network tab for API errors');
        console.error('   5. Ensure database is seeded with vehicles');
        console.error('   6. Run diagnostic: node scripts/diagnose-issues.js');
      }

      const status = (error as any)?.status ?? (error as any)?.code;
      if (status === 503) {
        throw error;
      }
      return [];
    }
  }

  /**
   * Server-side discovery counts for home rails (small JSON). Returns null if the API does not support it (older dev servers) or on error.
   */
  async getStorefrontAggregates(): Promise<StorefrontDiscoveryAggregates | null> {
    try {
      const raw = await this.makeApiRequest<{
        success?: boolean;
        categories?: Record<string, number>;
        cities?: Record<string, number>;
      }>('/vehicles?aggregate=storefront', {}, 8);
      if (!raw || raw.success === false || (!raw.categories && !raw.cities)) {
        return null;
      }
      return {
        categories: (raw.categories || {}) as StorefrontDiscoveryAggregates['categories'],
        cities: raw.cities || {},
      };
    } catch {
      return null;
    }
  }

  private async getVehiclesLocal(): Promise<Vehicle[]> {
    const fallbackVehicles: Vehicle[] = import.meta.env.PROD
      ? []
      : (await import('../constants/fallback.js')).FALLBACK_VEHICLES;

    let vehicles = this.getLocalStorageData<Vehicle[]>('reRideVehicles', []);

    if (vehicles.length === 0) {
      try {
        // Try to load mock data from constants
        const { MOCK_VEHICLES } = await import('../constants');
        vehicles = await MOCK_VEHICLES();
        this.setLocalStorageData('reRideVehicles', vehicles);
      } catch (error) {
        logInfo('⚠️ Could not load mock vehicles, using fallback:', error);
        vehicles = fallbackVehicles;
        this.setLocalStorageData('reRideVehicles', vehicles);
      }
    }

    return vehicles;
  }

  async addVehicle(vehicleData: Vehicle): Promise<Vehicle> {
    // Apply production enhancements (validation, quality scoring, timestamps)
    const enhancedVehicle = this.applyProductionEnhancements(vehicleData);

    if (this.isDevelopment) {
      return this.addVehicleLocal(enhancedVehicle);
    }

    try {
      const vehicle = await this.makeApiRequest<Vehicle>('/vehicles', {
        method: 'POST',
        body: JSON.stringify(enhancedVehicle),
      });

      // Update local cache (use production cache key in production)
      if (this.isDevelopment) {
        const vehicles = await this.getVehiclesLocal();
        vehicles.unshift(vehicle);
        this.setLocalStorageData('reRideVehicles', vehicles);
      } else {
        const cachedVehicles = this.getLocalStorageData<Vehicle[]>('reRideVehicles_prod', []);
        cachedVehicles.unshift(vehicle);
        this.setLocalStorageData('reRideVehicles_prod', cachedVehicles);
      }

      logInfo('✅ Vehicle added successfully via API:', vehicle.id);
      return vehicle;
    } catch (error) {
      const errorMessage = error instanceof Error ? error.message : 'Unknown error';
      console.error('❌ Failed to add vehicle via API:', errorMessage);

      // In production, don't silently fall back to local storage
      // This would create a mismatch between Firebase and local storage
      if (
        errorMessage.includes('Authentication') ||
        errorMessage.includes('401') ||
        errorMessage.includes('403')
      ) {
        throw new Error('Authentication required. Please log in and try again.');
      }

      // For other errors, still throw to show the error to the user
      throw new Error(`Failed to add vehicle: ${errorMessage}`);
    }
  }

  /**
   * Apply production enhancements to vehicle data before saving
   * This ensures all vehicles get quality scoring, proper timestamps, etc.
   */
  private applyProductionEnhancements(vehicleData: Vehicle): Vehicle {
    const now = new Date().toISOString();
    const imageCount = vehicleData.images?.length || 0;

    // Calculate listing quality score
    let qualityScore = 0;
    // Photos (30 points)
    if (imageCount >= 10) qualityScore += 30;
    else if (imageCount >= 6) qualityScore += 25;
    else if (imageCount >= 4) qualityScore += 20;
    else if (imageCount >= 1) qualityScore += 10;
    // Description (20 points)
    const descLength = vehicleData.description?.length || 0;
    if (descLength >= 500) qualityScore += 20;
    else if (descLength >= 200) qualityScore += 15;
    else if (descLength >= 100) qualityScore += 10;
    else if (descLength >= 50) qualityScore += 5;
    // Essential details (30 points)
    if (vehicleData.make && vehicleData.model) qualityScore += 8;
    if (vehicleData.year) qualityScore += 5;
    if (vehicleData.price) qualityScore += 5;
    if (vehicleData.mileage !== undefined) qualityScore += 5;
    if (vehicleData.fuelType) qualityScore += 4;
    if (vehicleData.transmission) qualityScore += 3;
    // Features & location (20 points)
    if ((vehicleData.features?.length || 0) >= 3) qualityScore += 10;
    if (vehicleData.city || vehicleData.state) qualityScore += 5;
    if (vehicleData.rto) qualityScore += 5;

    return {
      ...vehicleData,
      // Ensure required fields have defaults
      status: vehicleData.status || 'published',
      listingStatus: vehicleData.listingStatus || 'active',
      views: vehicleData.views || 0,
      inquiriesCount: vehicleData.inquiriesCount || 0,
      isFeatured: vehicleData.isFeatured || false,
      // Set quality indicators
      descriptionQuality: Math.min(100, qualityScore),
      photoQuality: imageCount >= 6 ? 'high' : imageCount >= 3 ? 'medium' : 'low',
      hasMinimumPhotos: imageCount >= 6,
      // Normalize string fields
      make: vehicleData.make?.trim(),
      model: vehicleData.model?.trim(),
      description: vehicleData.description?.trim(),
      city: vehicleData.city?.trim(),
      state: vehicleData.state?.trim()?.toUpperCase(),
      // Ensure arrays are not undefined
      features: vehicleData.features || [],
      images: vehicleData.images || [],
      // Set timestamps
      createdAt: vehicleData.createdAt || now,
      updatedAt: now,
      // Set listing expiry (30 days from now)
      listingExpiresAt:
        vehicleData.listingExpiresAt ||
        new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString(),
    };
  }

  private async addVehicleLocal(vehicleData: Vehicle): Promise<Vehicle> {
    // Use production cache key in production, dev key in development
    const cacheKey = this.isDevelopment ? 'reRideVehicles' : 'reRideVehicles_prod';
    const vehicles = this.getLocalStorageData<Vehicle[]>(cacheKey, []);
    vehicles.unshift(vehicleData);
    this.setLocalStorageData(cacheKey, vehicles);
    return vehicleData;
  }

  async updateVehicle(vehicleData: Vehicle): Promise<Vehicle> {
    // Apply production enhancements to updated vehicle data
    const enhancedVehicle = this.applyProductionEnhancements(vehicleData);

    if (this.isDevelopment) {
      return this.updateVehicleLocal(enhancedVehicle);
    }

    try {
      const { getCanonicalPrimaryKey, VehicleMutationIdentityError } =
        await import('../utils/vehicleIdentity');
      const databaseId = getCanonicalPrimaryKey(enhancedVehicle);
      if (!databaseId) {
        throw new VehicleMutationIdentityError();
      }
      const putPayload: Record<string, unknown> = {
        ...enhancedVehicle,
        id: enhancedVehicle.id,
        databaseId,
      };
      const vehicle = await this.makeApiRequest<Vehicle>('/vehicles', {
        method: 'PUT',
        body: JSON.stringify(putPayload),
      });

      // Update local cache (use production cache key in production)
      if (this.isDevelopment) {
        const vehicles = await this.getVehiclesLocal();
        const updatedVehicles = vehicles.map(v => (v.id === vehicleData.id ? vehicle : v));
        this.setLocalStorageData('reRideVehicles', updatedVehicles);
      } else {
        const cachedVehicles = this.getLocalStorageData<Vehicle[]>('reRideVehicles_prod', []);
        const updatedVehicles = cachedVehicles.map(v => (v.id === vehicleData.id ? vehicle : v));
        this.setLocalStorageData('reRideVehicles_prod', updatedVehicles);
      }

      logInfo('✅ Vehicle updated successfully via API:', vehicle.id);
      return vehicle;
    } catch (error) {
      const errorMessage = error instanceof Error ? error.message : 'Unknown error';
      console.error('❌ Failed to update vehicle via API:', errorMessage);

      // In production, don't silently fall back to local storage
      if (
        errorMessage.includes('Authentication') ||
        errorMessage.includes('401') ||
        errorMessage.includes('403')
      ) {
        throw new Error('Authentication required. Please log in and try again.');
      }

      throw new Error(`Failed to update vehicle: ${errorMessage}`);
    }
  }

  private async updateVehicleLocal(vehicleData: Vehicle): Promise<Vehicle> {
    // Use production cache key in production, dev key in development
    const cacheKey = this.isDevelopment ? 'reRideVehicles' : 'reRideVehicles_prod';
    const vehicles = this.getLocalStorageData<Vehicle[]>(cacheKey, []);
    const updatedVehicles = vehicles.map(v => (v.id === vehicleData.id ? vehicleData : v));
    this.setLocalStorageData(cacheKey, updatedVehicles);
    return vehicleData;
  }

  async deleteVehicle(
    vehicleId: number,
    databaseId?: string
  ): Promise<{ success: boolean; id: number }> {
    if (this.isDevelopment) {
      return this.deleteVehicleLocal(vehicleId);
    }

    try {
      const result = await this.makeApiRequest<{ success: boolean; id: number }>('/vehicles', {
        method: 'DELETE',
        body: JSON.stringify({
          id: vehicleId,
          ...(databaseId && String(databaseId).trim() !== ''
            ? { databaseId: String(databaseId).trim() }
            : {}),
        }),
      });

      // Update local cache (use production cache key in production)
      if (this.isDevelopment) {
        const vehicles = await this.getVehiclesLocal();
        const filteredVehicles = vehicles.filter(v => v.id !== vehicleId);
        this.setLocalStorageData('reRideVehicles', filteredVehicles);
      } else {
        const cachedVehicles = this.getLocalStorageData<Vehicle[]>('reRideVehicles_prod', []);
        const filteredVehicles = cachedVehicles.filter(v => v.id !== vehicleId);
        this.setLocalStorageData('reRideVehicles_prod', filteredVehicles);
      }

      logInfo('✅ Vehicle deleted successfully via API:', vehicleId);
      return result;
    } catch (error) {
      const errorMessage = error instanceof Error ? error.message : 'Unknown error';
      console.error('❌ Failed to delete vehicle via API:', errorMessage);

      // In production, don't silently fall back to local storage
      if (
        errorMessage.includes('Authentication') ||
        errorMessage.includes('401') ||
        errorMessage.includes('403')
      ) {
        throw new Error('Authentication required. Please log in and try again.');
      }

      throw new Error(`Failed to delete vehicle: ${errorMessage}`);
    }
  }

  private async deleteVehicleLocal(vehicleId: number): Promise<{ success: boolean; id: number }> {
    // Use production cache key in production, dev key in development
    const cacheKey = this.isDevelopment ? 'reRideVehicles' : 'reRideVehicles_prod';
    const vehicles = this.getLocalStorageData<Vehicle[]>(cacheKey, []);
    const filteredVehicles = vehicles.filter(v => v.id !== vehicleId);
    this.setLocalStorageData(cacheKey, filteredVehicles);
    return { success: true, id: vehicleId };
  }

  // User operations
  async getUsers(forceRefresh: boolean = false): Promise<User[]> {
    if (this.isDevelopment) {
      return this.getUsersLocal();
    }

    // CRITICAL FIX: For admin operations, bypass cache and fetch fresh data
    const cacheKey = 'reRideUsers_prod';
    const cachedUsers = this.getLocalStorageData<User[]>(cacheKey, []);

    // If we have cached data and NOT forcing refresh, return it immediately and fetch fresh data in background
    if (cachedUsers.length > 0 && !forceRefresh) {
      // Fetch fresh data in background (don't await)
      this.makeApiRequest<
        | User[]
        | { users?: User[]; data?: User[]; success?: boolean; reason?: string; diagnostic?: string }
      >('/users')
        .then(async rawResponse => {
          // Non-admin sessions can legitimately get /users errors; fall back to public sellers
          // so seller profile metadata (e.g. partnerBanks) still refreshes in the catalog.
          if (
            rawResponse &&
            typeof rawResponse === 'object' &&
            'success' in rawResponse &&
            rawResponse.success === false
          ) {
            console.warn(
              '⚠️ Background user refresh returned error; retrying with public sellers:',
              rawResponse.reason
            );
          }

          const users = await this.resolveProductionUsersFromApi(rawResponse);

          if (Array.isArray(users) && users.length >= 0) {
            this.setLocalStorageData(cacheKey, users);
            logInfo(`✅ Background refresh: Updated cache with ${users.length} users`);
            // Notify UI so user data stays in sync (e.g. after Supabase/API updates)
            if (typeof window !== 'undefined' && window.dispatchEvent) {
              window.dispatchEvent(new CustomEvent('usersCacheUpdated', { detail: { users } }));
            }
          }
        })
        .catch(error => {
          console.warn('Background user refresh failed (using cache):', error);
        });

      // Return cached data immediately
      logInfo(`✅ Returning ${cachedUsers.length} cached users instantly`);
      return cachedUsers;
    }

    try {
      // Check if we have an access token before making the request
      let accessToken =
        getBrowserAccessTokenForApi() ||
        (typeof sessionStorage !== 'undefined' ? sessionStorage.getItem('accessToken') : null);
      if (!accessToken) {
        // Try refresh-token flow before giving up.
        // This is critical in production where currentUser may be restored from storage
        // but access token is temporarily missing.
        try {
          const { refreshAccessToken } = await import('./userService');
          const refreshResult = await refreshAccessToken();
          if (refreshResult.success && refreshResult.accessToken) {
            accessToken = refreshResult.accessToken;
            logInfo('✅ getUsers: Refreshed missing access token successfully');
          }
        } catch (refreshError) {
          console.warn('⚠️ getUsers: Token refresh failed when token was missing:', refreshError);
        }

        if (!accessToken) {
          console.warn(
            '⚠️ No access token found. Will attempt unauthenticated API call (public endpoints like sellers still work).'
          );
        }
      }

      logInfo('📊 getUsers: Making API request to /api/users...');
      const rawResponse = await this.makeApiRequest<
        | User[]
        | { users?: User[]; data?: User[]; success?: boolean; reason?: string; diagnostic?: string }
      >('/users');

      // Check if response indicates an error (503 or other error format)
      if (
        rawResponse &&
        typeof rawResponse === 'object' &&
        'success' in rawResponse &&
        rawResponse.success === false
      ) {
        const errorReason = rawResponse.reason || 'Unknown error';
        const errorDiagnostic = rawResponse.diagnostic || '';

        // Store error message in localStorage for UI to display
        const errorInfo = {
          reason: errorReason,
          diagnostic: errorDiagnostic,
          timestamp: Date.now(),
        };
        if (typeof window !== 'undefined') {
          localStorage.setItem('reRideUsers_error', JSON.stringify(errorInfo));
        }

        // Check if it's a 503/configuration error
        if (
          errorReason.includes('SUPABASE_SERVICE_ROLE_KEY') ||
          errorReason.includes('Service temporarily unavailable') ||
          errorReason.includes('Production security prerequisites') ||
          errorDiagnostic.includes('Service role key')
        ) {
          logServiceUnavailableDetails({
            reason: errorReason,
            diagnostic: errorDiagnostic,
            issues: (rawResponse as { issues?: string[] }).issues,
            requiredActions: (rawResponse as { requiredActions?: string[] }).requiredActions,
          });

          // Throw error with specific message so UI can display it
          const configError: any = new Error(
            formatServiceUnavailableMessage({
              reason: errorReason,
              diagnostic: errorDiagnostic,
              issues: (rawResponse as { issues?: string[] }).issues,
              requiredActions: (rawResponse as { requiredActions?: string[] }).requiredActions,
            })
          );
          configError.status = 503;
          configError.code = 503;
          configError.errorData = { reason: errorReason, diagnostic: errorDiagnostic };
          throw configError;
        }

        // For other errors, throw with the reason
        throw new Error(errorReason);
      }

      const users = await this.resolveProductionUsersFromApi(rawResponse);

      // Validate response is an array
      if (!Array.isArray(users)) {
        console.error(
          '❌ getUsers: Invalid response format - expected array, got:',
          typeof rawResponse,
          rawResponse
        );
        throw new Error('Invalid response format: expected array');
      }

      // Clear any previous error messages on success
      if (typeof window !== 'undefined') {
        localStorage.removeItem('reRideUsers_error');
      }

      logInfo(
        `✅ getUsers: Successfully fetched ${users.length} users from API${forceRefresh ? ' (forced refresh)' : ''}`
      );

      if (users.length === 0) {
        console.warn('⚠️ getUsers: API returned 0 users. This might indicate:');
        console.warn('   1. No users exist in the database');
        console.warn('   2. Authentication/authorization issue');
        console.warn('   3. Database connection problem');
        console.warn(
          '   4. SUPABASE_SERVICE_ROLE_KEY might be missing (check Vercel environment variables)'
        );
      }

      // Cache the API data locally for offline use (use production cache key)
      this.setLocalStorageData('reRideUsers_prod', users);
      return users;
    } catch (error) {
      const errorMessage = error instanceof Error ? error.message : String(error);
      const errorAny = error as any;

      // Check for 503 Service Unavailable errors (configuration / security prerequisites)
      if (
        errorAny?.status === 503 ||
        errorAny?.code === 503 ||
        errorMessage.includes('503') ||
        errorMessage.includes('Service temporarily unavailable') ||
        errorMessage.includes('Production security prerequisites')
      ) {
        const detailedError = errorAny?.errorData || {};
        const reason = detailedError.reason || errorMessage;
        const diagnostic = detailedError.diagnostic || '';

        logServiceUnavailableDetails({
          reason,
          diagnostic,
          issues: detailedError.issues,
          requiredActions: detailedError.requiredActions,
        });

        // Store error so AdminPanel can show the configuration banner (getUsers returns [] so fetchUsers doesn't catch)
        const errorInfo = { reason, diagnostic, timestamp: Date.now() };
        if (typeof window !== 'undefined') {
          try {
            localStorage.setItem('reRideUsers_error', JSON.stringify(errorInfo));
          } catch (e) {
            // Ignore storage errors
          }
        }

        // Don't use cached data for 503 errors - they indicate a configuration problem
        // Return empty array so the UI shows 0 users, which will prompt admin to check configuration
        return [];
      }

      console.error('❌ Production API failed to load users:', errorMessage);

      // Check if it's an authentication/authorization error
      if (
        errorMessage.includes('403') ||
        errorMessage.includes('Forbidden') ||
        errorMessage.includes('Admin access required')
      ) {
        console.error(
          '❌ Access denied: Admin role required to fetch users. Please ensure you are logged in as an admin.'
        );
        // Still try to use cached data if available
        const cachedUsers = this.getLocalStorageData<User[]>('reRideUsers_prod', []);
        if (cachedUsers.length > 0) {
          console.warn('⚠️ Using cached users data due to access denied');
          return cachedUsers;
        }
        const sellers = await this.fetchPublicSellersForCatalog();
        if (sellers.length > 0) {
          this.setLocalStorageData('reRideUsers_prod', sellers);
          return sellers;
        }
        return [];
      }

      if (errorMessage.includes('401') || errorMessage.includes('Authentication')) {
        console.error('❌ Authentication failed: Please log in again.');
        // Clear potentially stale tokens
        try {
          localStorage.removeItem('reRideAccessToken');
          sessionStorage.removeItem('accessToken');
        } catch (e) {
          // Ignore storage errors
        }
      }

      // In production, try to use cached API data (not mock data)
      const cachedUsers = this.getLocalStorageData<User[]>('reRideUsers_prod', []);
      if (cachedUsers.length > 0) {
        console.warn('⚠️ Using cached production data due to API failure');
        return cachedUsers;
      }
      // If no cached data, return empty array (don't use mock data in production)
      console.error('❌ No cached production data available, returning empty array');
      return [];
    }
  }

  private async getUsersLocal(): Promise<User[]> {
    let users = this.getLocalStorageData<User[]>('reRideUsers', []);

    if (users.length === 0) {
      users = LOCAL_DEV_USERS;
      this.setLocalStorageData('reRideUsers', users);
    }

    return users;
  }

  async login(credentials: {
    email: string;
    password: string;
    role?: string;
  }): Promise<{ success: boolean; user?: User; reason?: string }> {
    if (this.isDevelopment) {
      return this.loginLocal(credentials);
    }

    try {
      const result = await this.makeApiRequest<{ success: boolean; user?: User; reason?: string }>(
        '/users',
        {
          method: 'POST',
          body: JSON.stringify({ action: 'login', ...credentials }),
        }
      );

      if (result.success && result.user) {
        try {
          localStorage.setItem('reRideCurrentUser', currentUserForLocalSessionJson(result.user));
        } catch {
          /* storage unavailable */
        }
      }

      return result;
    } catch (error) {
      const reason =
        error instanceof Error
          ? error.message
          : 'Login failed. Please check your connection and try again.';
      return {
        success: false,
        reason: reason || 'Login failed. Please check your connection and try again.',
      };
    }
  }

  private async loginLocal(credentials: {
    email: string;
    password: string;
    role?: string;
  }): Promise<{ success: boolean; user?: User; reason?: string }> {
    const users = await this.getUsersLocal();
    const devPassword =
      (typeof import.meta !== 'undefined' && import.meta.env?.VITE_MOCK_USER_PASSWORD) ||
      (typeof process !== 'undefined' && process.env?.MOCK_USER_PASSWORD) ||
      '';
    const user = users.find(u => {
      if (u.email !== credentials.email) return false;
      const expected = u.password || devPassword;
      return Boolean(expected) && credentials.password === expected;
    });

    if (!user) {
      return { success: false, reason: 'Invalid credentials.' };
    }

    if (credentials.role && !userRolesEqual(user.role, credentials.role)) {
      return { success: false, reason: `User is not a registered ${credentials.role}.` };
    }

    if (user.status === 'inactive') {
      return { success: false, reason: 'Your account has been deactivated.' };
    }

    const userWithoutPassword = currentUserForLocalSession(user);
    try {
      localStorage.setItem('reRideCurrentUser', currentUserForLocalSessionJson(user));
    } catch {
      /* storage unavailable */
    }
    return { success: true, user: userWithoutPassword };
  }

  async register(credentials: {
    name: string;
    email: string;
    password: string;
    mobile: string;
    role: string;
  }): Promise<{ success: boolean; user?: User; reason?: string }> {
    if (this.isDevelopment) {
      return this.registerLocal(credentials);
    }

    try {
      const result = await this.makeApiRequest<{ success: boolean; user?: User; reason?: string }>(
        '/users',
        {
          method: 'POST',
          body: JSON.stringify({ action: 'register', ...credentials }),
        }
      );

      if (result.success && result.user) {
        // Update local cache (use production cache key in production)
        if (this.isDevelopment) {
          const users = await this.getUsersLocal();
          users.push(result.user as User);
          this.setLocalStorageData('reRideUsers', users);
        } else {
          const cachedUsers = this.getLocalStorageData<User[]>('reRideUsers_prod', []);
          cachedUsers.push(result.user as User);
          this.setLocalStorageData('reRideUsers_prod', cachedUsers);
        }

        try {
          localStorage.setItem('reRideCurrentUser', currentUserForLocalSessionJson(result.user));
        } catch {
          /* storage unavailable */
        }
      }

      return result;
    } catch (error) {
      const reason =
        error instanceof Error
          ? error.message
          : 'Registration failed. Please check your connection and try again.';
      return {
        success: false,
        reason: reason || 'Registration failed. Please check your connection and try again.',
      };
    }
  }

  private async registerLocal(credentials: {
    name: string;
    email: string;
    password: string;
    mobile: string;
    role: string;
    location?: string;
  }): Promise<{ success: boolean; user?: User; reason?: string }> {
    const users = await this.getUsersLocal();

    if (users.find(u => u.email === credentials.email)) {
      return { success: false, reason: 'An account with this email already exists.' };
    }

    const newUser: User = {
      ...credentials,
      role: credentials.role as 'seller' | 'customer' | 'admin',
      location: credentials.location || 'Mumbai', // Default location if not provided
      status: 'active',
      createdAt: new Date().toISOString(),
      subscriptionPlan: credentials.role === 'seller' ? 'free' : undefined,
      featuredCredits: credentials.role === 'seller' ? 0 : undefined,
      usedCertifications: credentials.role === 'seller' ? 0 : undefined,
    };

    users.push(newUser);
    this.setLocalStorageData('reRideUsers', users);

    const userWithoutPassword = currentUserForLocalSession(newUser);
    localStorage.setItem('reRideCurrentUser', currentUserForLocalSessionJson(newUser));
    return { success: true, user: userWithoutPassword };
  }

  // Vehicle data operations
  async getVehicleData(): Promise<VehicleData> {
    if (this.isDevelopment) {
      return this.getVehicleDataLocal();
    }

    try {
      // Try the correct API endpoint for vehicle data
      const vehicleData = await this.makeApiRequest<VehicleData>('/vehicle-data');
      // Validate response structure
      if (!vehicleData || typeof vehicleData !== 'object') {
        throw new Error('Invalid response format: expected object');
      }
      this.setLocalStorageData('reRideVehicleData', vehicleData);
      return vehicleData;
    } catch (error) {
      console.warn('API failed, falling back to local storage:', error);
      // Always return local data as fallback
      return this.getVehicleDataLocal();
    }
  }

  private async getVehicleDataLocal(): Promise<VehicleData> {
    const fallbackData: VehicleData = {
      FOUR_WHEELER: [],
      TWO_WHEELER: [],
      THREE_WHEELER: [],
    };

    let vehicleData = this.getLocalStorageData<VehicleData>('reRideVehicleData', fallbackData);

    if (Object.keys(vehicleData).length === 0) {
      try {
        const { VEHICLE_DATA } = await import('../components/vehicleData.js');
        vehicleData = VEHICLE_DATA;
        this.setLocalStorageData('reRideVehicleData', vehicleData);
      } catch {
        vehicleData = fallbackData;
        this.setLocalStorageData('reRideVehicleData', vehicleData);
      }
    }

    return vehicleData;
  }

  async saveVehicleData(data: VehicleData): Promise<boolean> {
    if (this.isDevelopment) {
      this.setLocalStorageData('reRideVehicleData', data);
      return true;
    }

    try {
      await this.makeApiRequest('/vehicle-data', {
        method: 'POST',
        body: JSON.stringify(data),
      });

      this.setLocalStorageData('reRideVehicleData', data);
      return true;
    } catch (error) {
      console.warn('API failed, saving to local storage only:', error);
      this.setLocalStorageData('reRideVehicleData', data);
      return false;
    }
  }

  // Utility methods
  getCurrentUser(): User | null {
    try {
      const userJson =
        localStorage.getItem('reRideCurrentUser') || sessionStorage.getItem('currentUser');
      return userJson ? JSON.parse(userJson) : null;
    } catch {
      return null;
    }
  }

  logout(): void {
    try {
      localStorage.removeItem('reRideCurrentUser');
      sessionStorage.removeItem('currentUser');
    } catch {
      /* storage unavailable */
    }
  }

  isOnline(): boolean {
    return typeof navigator !== 'undefined' ? navigator.onLine : true;
  }

  // Sync local data with API when online
  async syncWhenOnline(): Promise<void> {
    if (!this.isOnline() || this.isDevelopment) {
      return;
    }

    try {
      // Sync vehicles (use production cache key)
      const cacheKey = this.isDevelopment ? 'reRideVehicles' : 'reRideVehicles_prod';
      const localVehicles = this.getLocalStorageData<Vehicle[]>(cacheKey, []);
      if (localVehicles.length > 0) {
        const apiVehicles = await this.makeApiRequest<Vehicle[]>('/vehicles');
        // Merge local changes with API data
        const mergedVehicles = this.mergeVehicleData(localVehicles, apiVehicles);
        this.setLocalStorageData(cacheKey, mergedVehicles);
      }

      // Sync users (use production cache key)
      const usersCacheKey = this.isDevelopment ? 'reRideUsers' : 'reRideUsers_prod';
      const localUsers = this.getLocalStorageData<User[]>(usersCacheKey, []);
      if (localUsers.length > 0) {
        const apiUsers = await this.makeApiRequest<User[]>('/users');
        const mergedUsers = this.mergeUserData(localUsers, apiUsers);
        this.setLocalStorageData(usersCacheKey, mergedUsers);
      }
    } catch (error) {
      console.warn('Failed to sync data:', error);
    }
  }

  private mergeVehicleData(local: Vehicle[], api: Vehicle[]): Vehicle[] {
    const apiMap = new Map(api.map(v => [v.id, v]));
    const merged = [...api];

    // Add local vehicles that don't exist in API
    for (const localVehicle of local) {
      if (!apiMap.has(localVehicle.id)) {
        merged.push(localVehicle);
      }
    }

    return merged;
  }

  private mergeUserData(local: User[], api: User[]): User[] {
    const apiMap = new Map(api.map(u => [u.email, u]));
    const merged = [...api];

    // Add local users that don't exist in API
    for (const localUser of local) {
      if (!apiMap.has(localUser.email)) {
        merged.push(localUser);
      }
    }

    return merged;
  }
}

// Export singleton instance
export const dataService = new DataService();

// Export individual methods for backward compatibility
export const getVehicles = () => dataService.getVehicles();
export const fetchNextPublishedVehiclePage = (
  filters?: Record<string, string | number | undefined | null> | null
) => dataService.fetchNextPublishedVehiclePage(filters);
export const fetchPublishedVehiclesWithFilters = (
  filters?: Record<string, string | number | undefined | null> | null
) => dataService.fetchPublishedVehiclesWithFilters(filters);
export const getPublishedCatalogHasMore = () => dataService.getPublishedCatalogHasMore();
export const getPublishedCatalogTotal = () => dataService.getPublishedCatalogTotal();
export const getPublishedVehicleDetail = (id: number | string, databaseId?: string) =>
  dataService.getPublishedVehicleDetail(id, databaseId);
export const getSellerVehicles = () => dataService.getSellerVehicles();
export const addVehicle = (vehicleData: Vehicle) => dataService.addVehicle(vehicleData);
export const updateVehicle = (vehicleData: Vehicle) => dataService.updateVehicle(vehicleData);
export const deleteVehicle = (vehicleId: number, databaseId?: string) =>
  dataService.deleteVehicle(vehicleId, databaseId);
export const getUsers = () => dataService.getUsers();
export const login = (credentials: { email: string; password: string; role?: string }) =>
  dataService.login(credentials);
export const register = (credentials: {
  name: string;
  email: string;
  password: string;
  mobile: string;
  role: string;
}) => dataService.register(credentials);
export const getVehicleData = () => dataService.getVehicleData();
export const saveVehicleData = (data: VehicleData) => dataService.saveVehicleData(data);
export const getCurrentUser = () => dataService.getCurrentUser();
export const logout = () => dataService.logout();
export const syncWhenOnline = () => dataService.syncWhenOnline();
