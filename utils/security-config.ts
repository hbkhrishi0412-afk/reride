// Security Configuration
// This file centralizes all security-related configuration

function envInt(name: string, productionDefault: number, developmentDefault: number): number {
  const raw = process.env[name]?.trim();
  if (raw) {
    const parsed = parseInt(raw, 10);
    if (Number.isFinite(parsed) && parsed > 0) return parsed;
  }
  return process.env.NODE_ENV === 'production' ? productionDefault : developmentDefault;
}

export const SECURITY_CONFIG = {
  // Password requirements
  PASSWORD: {
    MIN_LENGTH: 8,
    MAX_LENGTH: 128,
    REQUIRE_UPPERCASE: false, // Optional for better UX, but recommended
    REQUIRE_LOWERCASE: true, // Required for security
    REQUIRE_NUMBERS: true, // Required for security
    REQUIRE_SPECIAL_CHARS: false, // Optional for better UX, but recommended
    COMMON_PASSWORDS: [
      'password',
      'password1',
      'password123',
      '123456',
      '12345678',
      '123456789',
      '1234567890',
      'qwerty',
      'qwerty123',
      'abc123',
      'admin',
      'letmein',
      'welcome',
      'monkey',
      'dragon',
      'master',
      'hello',
      'login',
      'pass',
      '1234',
      'test',
      'test123',
      'iloveyou',
      'reride',
      'customer',
      'seller',
      'service',
      'welcome1',
      'changeme',
      'secret',
      'football',
    ],
  },

  // JWT Configuration
  JWT: {
    // Do not throw at module init — any read during bundle load would crash the serverless function.
    // Use getSecurityConfig().JWT.SECRET (getter) for signing; it throws when JWT_SECRET is unset.
    get SECRET() {
      return resolveJwtSecret(process.env.JWT_SECRET?.trim() || '');
    },
    // Token expiration times
    // Access tokens: shorter-lived for security (compromised tokens expire faster)
    // Refresh tokens: longer-lived for better UX (users don't need to re-login frequently)
    // Options: '15m', '30m', '1h', '2h', '4h', '8h', '12h', '24h', '48h', '7d', '14d', '30d'
    ACCESS_TOKEN_EXPIRES_IN: '24h', // Balance between security and UX
    REFRESH_TOKEN_EXPIRES_IN: '14d', // Balance between security and UX
    CLOCK_TOLERANCE_SECONDS: 60, // Grace period for minor clock skew
    ISSUER: 'reride-app',
    AUDIENCE: 'reride-users',
  },

  // Rate Limiting — per-user / per-IP buckets (NOT platform-wide). Vehicle count on the
  // marketplace does not consume these quotas; only concurrent users and their request
  // patterns do. Tune via RATE_LIMIT_* env vars as traffic grows.
  RATE_LIMIT: {
    WINDOW_MS: 15 * 60 * 1000, // 15 minutes
    TIERS: {
      /** Anonymous GET: browse catalog, plans, FAQs — high ceiling per IP. */
      PUBLIC_READ: {
        MAX_REQUESTS: envInt('RATE_LIMIT_PUBLIC_READ_MAX', 4000, 2000),
        WINDOW_MS: 15 * 60 * 1000,
      },
      /** Signed-in GET: messages, notifications, deals, seller inventory reads. */
      AUTH_READ: {
        MAX_REQUESTS: envInt('RATE_LIMIT_AUTH_READ_MAX', 2500, 1200),
        WINDOW_MS: 15 * 60 * 1000,
      },
      /** Signed-in POST/PUT/PATCH/DELETE: create listing, profile, deal actions. */
      AUTH_WRITE: {
        MAX_REQUESTS: envInt('RATE_LIMIT_AUTH_WRITE_MAX', 600, 400),
        WINDOW_MS: 15 * 60 * 1000,
      },
      /** Listing photo uploads — separate bucket so 10+ photos never block saves. */
      UPLOAD: {
        MAX_REQUESTS: envInt('RATE_LIMIT_UPLOAD_MAX', 400, 250),
        WINDOW_MS: 15 * 60 * 1000,
      },
      /** Login / register / OTP — strict per IP. */
      AUTH_SENSITIVE: {
        MAX_REQUESTS: envInt('RATE_LIMIT_AUTH_SENSITIVE_MAX', 40, 30),
        WINDOW_MS: 15 * 60 * 1000,
      },
      /** Unauthenticated writes (rare) — strict per IP. */
      ANONYMOUS_WRITE: {
        MAX_REQUESTS: envInt('RATE_LIMIT_ANONYMOUS_WRITE_MAX', 120, 80),
        WINDOW_MS: 15 * 60 * 1000,
      },
    },
    // Legacy keys — kept for older env configs and in-memory fallback helpers.
    MAX_REQUESTS: envInt('RATE_LIMIT_MAX_REQUESTS', 300, 250),
    AUTHENTICATED_MAX_REQUESTS: envInt('RATE_LIMIT_AUTHENTICATED_MAX', 800, 500),
    AUTHENTICATED_READ_MAX_REQUESTS: envInt('RATE_LIMIT_AUTHENTICATED_READ_MAX', 2500, 1200),
    UPLOAD_MAX_REQUESTS: envInt('RATE_LIMIT_UPLOAD_MAX', 400, 250),
    LOGIN_MAX_ATTEMPTS: 5,
    LOGIN_LOCKOUT_TIME: 30 * 60 * 1000, // 30 minutes
  },

  /** Per-endpoint rate limits (tighter than global gateway bucket). */
  ENDPOINT_RATE_LIMITS: {
    TRACK_VIEW: {
      MAX_REQUESTS: envInt('TRACK_VIEW_RATE_LIMIT_MAX', 30, 30),
      WINDOW_MS: 15 * 60 * 1000,
    },
    CHAT_POST: {
      MAX_REQUESTS: 20,
      WINDOW_MS: 15 * 60 * 1000,
    },
    CHAT_HISTORY: {
      MAX_REQUESTS: 60,
      WINDOW_MS: 15 * 60 * 1000,
    },
    AI_PROXY: {
      MAX_REQUESTS: 60,
      WINDOW_MS: 15 * 60 * 1000,
    },
    GEOCODE: {
      MAX_REQUESTS: envInt('GEOCODE_RATE_LIMIT_MAX', 30, 30),
      WINDOW_MS: 60 * 1000,
    },
    VEHICLE_PRICING: {
      MAX_REQUESTS: envInt('VEHICLE_PRICING_RATE_LIMIT_MAX', 30, 20),
      WINDOW_MS: 15 * 60 * 1000,
    },
  },

  // CORS Configuration
  CORS: {
    // Mobile / WebView shells MUST stay allowlisted even if NODE_ENV is mis-inferred at bundle time.
    ALLOWED_ORIGINS: (() => {
      // Production: Capacitor / WebView shells only — not browser http://localhost (credentialed CORS).
      const capacitorOrigins = [
        'https://appassets.androidplatform.net',
        'https://localhost',
        'capacitor://localhost',
        'ionic://localhost',
      ] as const;
      const productionOrigins = [
        process.env.ALLOWED_ORIGIN || 'https://www.reride.co.in',
        'https://www.reride.co.in',
        'https://reride.co.in',
        'https://reride-app.vercel.app',
        ...capacitorOrigins,
      ];
      const developmentExtra = [
        'http://localhost:3000',
        'http://localhost:5173',
        'http://localhost:5174',
        'http://localhost',
        'http://127.0.0.1',
        'https://127.0.0.1',
        'https://reride--2-.vercel.app',
        ...capacitorOrigins,
      ];
      const merged =
        process.env.NODE_ENV === 'production'
          ? [...productionOrigins]
          : [...productionOrigins, ...developmentExtra];
      return [...new Set(merged)];
    })(),
    ALLOWED_METHODS: ['GET', 'POST', 'PUT', 'DELETE', 'OPTIONS', 'HEAD'],
    ALLOWED_HEADERS: [
      'Content-Type',
      'Authorization',
      'X-Requested-With',
      'X-CSRF-Token',
      'X-App-Client',
      'Accept',
      'Accept-Language',
      'If-None-Match',
      'sentry-trace',
      'baggage',
      'traceparent',
      'tracestate',
    ],
    CREDENTIALS: true,
    MAX_AGE: 86400, // 24 hours
  },

  // Security Headers (Helmet-like configuration)
  // Strong CSP policy with nonce support for inline scripts/styles
  SECURITY_HEADERS: {
    'X-Content-Type-Options': 'nosniff',
    'X-Frame-Options': 'DENY',
    'X-XSS-Protection': '0', // Disabled - CSP provides better protection
    'Strict-Transport-Security': 'max-age=31536000; includeSubDomains; preload',
    // SPA CSP for HTML is in vercel.json. This header is for API responses.
    // Production: no 'unsafe-eval'. 'unsafe-inline' kept for style-src only on API; script-src is self + analytics.
    'Content-Security-Policy':
      process.env.NODE_ENV === 'production'
        ? [
            "default-src 'self'",
            "script-src 'self' https://www.googletagmanager.com https://www.google-analytics.com",
            "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
            "img-src 'self' data: https: blob:",
            "connect-src 'self' https: wss: ws:",
            "font-src 'self' data: https://fonts.gstatic.com",
            "object-src 'none'",
            "base-uri 'self'",
            "form-action 'self'",
            "frame-ancestors 'none'",
            'upgrade-insecure-requests',
          ].join('; ')
        : [
            "default-src 'self'",
            "script-src 'self' 'unsafe-inline' 'unsafe-eval'", // Vite HMR
            "style-src 'self' 'unsafe-inline'",
            "img-src 'self' data: https: blob:",
            "connect-src 'self' https: wss: ws: http://localhost:*",
            "font-src 'self' data: https:",
            "object-src 'none'",
            "base-uri 'self'",
            "form-action 'self'",
          ].join('; '),
    'Referrer-Policy': 'strict-origin-when-cross-origin',
    'Permissions-Policy':
      'geolocation=(self), microphone=(), camera=(), payment=(), usb=(), magnetometer=(), gyroscope=(), accelerometer=()',
    // require-corp on JSON API responses can break cross-origin fetch in some WebViews; keep API embeddable.
    'Cross-Origin-Embedder-Policy': 'unsafe-none',
    'Cross-Origin-Opener-Policy': 'same-origin',
    // Must allow cross-origin reads: Capacitor WebView (https://localhost) fetches this API on www.reride.co.in.
    // same-origin caused fetch() to fail in the native app with "Failed to fetch" / network errors.
    'Cross-Origin-Resource-Policy': 'cross-origin',
  },

  // Input Validation
  VALIDATION: {
    EMAIL_MAX_LENGTH: 254,
    NAME_MIN_LENGTH: 2,
    NAME_MAX_LENGTH: 100,
    MOBILE_LENGTH: 10,
    ALLOWED_ROLES: ['customer', 'seller'],
  },

  // Session Management
  SESSION: {
    MAX_INACTIVITY: 30 * 60 * 1000, // 30 minutes
    MAX_SESSION_DURATION: 24 * 60 * 60 * 1000, // 24 hours
  },

  // Logging
  LOGGING: {
    LOG_AUTHENTICATION_ATTEMPTS: false, // SECURITY: Don't log auth attempts
    LOG_SENSITIVE_DATA: false, // SECURITY: Never log passwords or tokens
    LOG_ERRORS: true,
    LOG_SECURITY_EVENTS: true,
  },
};

/** True when running on Vercel (production, preview, or dev deployments). */
function isDeployedEnvironment(): boolean {
  return Boolean(process.env.VERCEL || process.env.VERCEL_ENV);
}

/**
 * Resolve JWT signing secret. No well-known fallback — prevents forged tokens on misconfigured deploys.
 * Jest (NODE_ENV=test) uses an isolated test-only secret.
 */
function resolveJwtSecret(envSecret: string): string {
  if (envSecret) return envSecret;
  if (process.env.NODE_ENV === 'test') {
    return 'jest-test-jwt-secret-do-not-use-in-deploy';
  }
  return '';
}

// Environment-specific overrides.
// JWT_SECRET must be set in production for auth — but getSecurityConfig() must NOT throw at call time:
// Vercel loads api/main.ts as one bundle; throwing here prevents the function from booting, so every
// request returns FUNCTION_INVOCATION_FAILED with no CORS headers (browsers report a CORS error).
// Token helpers throw only when SECRET is actually read (see getter below).
export const getSecurityConfig = () => {
  const isProduction = process.env.NODE_ENV === 'production';
  const envSecret = process.env.JWT_SECRET?.trim() || '';

  const jwtStatic = SECURITY_CONFIG.JWT;
  return {
    ...SECURITY_CONFIG,
    JWT: {
      ACCESS_TOKEN_EXPIRES_IN: jwtStatic.ACCESS_TOKEN_EXPIRES_IN,
      REFRESH_TOKEN_EXPIRES_IN: jwtStatic.REFRESH_TOKEN_EXPIRES_IN,
      CLOCK_TOLERANCE_SECONDS: jwtStatic.CLOCK_TOLERANCE_SECONDS,
      ISSUER: jwtStatic.ISSUER,
      AUDIENCE: jwtStatic.AUDIENCE,
      get SECRET(): string {
        // Read live env — serverless bundles must not rely on a stale closure from first import.
        const secret = resolveJwtSecret(process.env.JWT_SECRET?.trim() || envSecret);
        if (secret) return secret;
        const hint = isDeployedEnvironment()
          ? 'Configure JWT_SECRET in Vercel → Environment Variables (Production AND Preview).'
          : 'Configure JWT_SECRET in .env (run: node scripts/generate-jwt-secret.js).';
        throw new Error(`JWT_SECRET is required in this environment but is not set. ${hint}`);
      },
    },
    LOGGING: {
      ...SECURITY_CONFIG.LOGGING,
      LOG_AUTHENTICATION_ATTEMPTS: !isProduction,
      LOG_SENSITIVE_DATA: false,
    },
  };
};
