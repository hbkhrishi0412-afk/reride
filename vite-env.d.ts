/// <reference types="vite/client" />
/// <reference types="vite-plugin-pwa/client" />

declare const __RERIDE_CAPACITOR__: boolean;
declare const __RERIDE_BUILD_TIME__: string;

// Optional dependency - types when not installed
declare module '@sentry/react' {
  export function init(options: Record<string, unknown>): void;
  export function captureException(error: Error, options?: Record<string, unknown>): void;
  export function captureMessage(message: string, level?: string): void;
  export function setUser(user: { id: string; email?: string } | null): void;
  export function setContext(key: string, context: Record<string, unknown>): void;
}

interface ImportMetaEnv {
  readonly VITE_FIREBASE_API_KEY: string;
  readonly VITE_FIREBASE_AUTH_DOMAIN: string;
  readonly VITE_FIREBASE_PROJECT_ID: string;
  readonly VITE_FIREBASE_STORAGE_BUCKET: string;
  readonly VITE_FIREBASE_MESSAGING_SENDER_ID: string;
  readonly VITE_FIREBASE_APP_ID: string;
  readonly VITE_APP_URL?: string;
  readonly VITE_API_URL?: string;
  /** Optional second API origin for mobile retries when primary `www` fetch fails (see `getAlternateApiOriginForFallback`). */
  readonly VITE_API_FALLBACK_URL?: string;
  readonly VITE_PRODUCTION_ORIGIN?: string;
  /** When `true` and build `MODE` is `development`, Capacitor uses your PC dev API (see `getMobileLocalApiOrigin`). */
  readonly VITE_MOBILE_LOCAL_DEV?: string;
  /** Port for local dev API (default 3001, same as dev-api-server.js). */
  readonly VITE_LOCAL_API_PORT?: string;
  /** When `true`, skip Socket.io to the local dev API (no console noise if you only run Vite). */
  readonly VITE_DISABLE_DEV_SOCKET?: string;
  readonly VITE_GA_MEASUREMENT_ID?: string;
  /** `whatsapp` | `messagebot` | `firebase`. Omit = Supabase SMS. See .env.example. */
  readonly VITE_OTP_SMS_PROVIDER?: string;
  /** Google OAuth Web client ID for native Android/iOS sign-in (see .env.example). */
  readonly VITE_GOOGLE_WEB_CLIENT_ID?: string;
  /**
   * When `true`, Capacitor Android registers for FCM push.
   * Requires `android/app/google-services.json` and a rebuild (`npm run android:bundle`).
   */
  readonly VITE_ANDROID_PUSH_ENABLED?: string;
  /**
   * Support WhatsApp / click-to-call: full international number, digits only (no +).
   * Example: 4471234567890. Used for service booking confirmation and header “call us” links.
   */
  readonly VITE_SUPPORT_WHATSAPP_E164?: string;
  /** Optional CARTO basemap key (https://carto.com/basemaps/apikey). Without it, dealers map uses OSM. */
  readonly VITE_CARTO_API_KEY?: string;
  /** Optional custom Leaflet raster tile URL template. Overrides CARTO/OSM defaults. */
  readonly VITE_MAP_TILE_URL?: string;
  readonly VITE_MAP_TILE_ATTRIBUTION?: string;
  readonly MODE: string;
  readonly DEV: boolean;
  readonly PROD: boolean;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
