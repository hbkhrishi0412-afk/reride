/**
 * server/handler-shared.ts — Shared utilities for all API handlers
 *
 * Lives in server/ (not server/handlers/) so Vercel @vercel/node resolves
 * parent-directory imports when compiling extracted handler modules.
 */

import type { VercelRequest, VercelResponse } from '@vercel/node';
import type { User as UserType, Vehicle as VehicleType } from '../types.js';
import { getSecurityConfig } from '../utils/security-config.js';
import { getTrustedClientIP } from '../utils/trusted-client-ip.js';
import { verifyToken } from '../utils/security.js';
import { logWarn } from '../utils/logger.js';
import { supabaseUserService } from '../services/supabase-user-service.js';
import { supabaseVehicleService } from '../services/supabase-vehicle-service.js';
import { supabaseConversationService } from '../services/supabase-conversation-service.js';
import { getSupabaseAdminClient } from '../lib/supabase-admin.js';
import { isTokenRevokedForUser, SESSION_REVOKED_ERROR } from '../lib/token-revocation.js';
import {
  adminRead,
  adminReadAll,
  adminCreate,
  adminUpdate,
  adminDelete,
  DB_PATHS,
} from './supabase-admin-db.js';
import {
  hashPassword,
  validatePassword,
  generateAccessToken,
  generateRefreshToken,
  validateUserInput,
  getSecurityHeaders,
  sanitizeObject,
  sanitizeString,
  validateEmail,
} from '../utils/security.js';

// ── Re-exports for handler convenience ──────────────────────────────────────

export {
  adminRead,
  adminReadAll,
  adminCreate,
  adminUpdate,
  adminDelete,
  DB_PATHS,
  hashPassword,
  validatePassword,
  generateAccessToken,
  generateRefreshToken,
  validateUserInput,
  getSecurityHeaders,
  sanitizeObject,
  sanitizeString,
  validateEmail,
  supabaseUserService,
  supabaseVehicleService,
  supabaseConversationService,
  getSupabaseAdminClient,
  logWarn,
};

export type { VercelRequest, VercelResponse, UserType, VehicleType };

// ── Supabase availability flag ──────────────────────────────────────────────

let _useSupabase = false;
try {
  getSupabaseAdminClient();
  _useSupabase = true;
} catch {
  _useSupabase = false;
}

export const USE_SUPABASE = _useSupabase;

export function getSupabaseErrorMessage(): string {
  try {
    getSupabaseAdminClient();
    return '';
  } catch (error) {
    const msg = error instanceof Error ? error.message : 'Unknown error';
    return `Supabase database is not available: ${msg}. Check SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY.`;
  }
}

// ── Handler options ─────────────────────────────────────────────────────────

export type HandlerOptions = Record<string, never>;

// ── Normalized user type ────────────────────────────────────────────────────

export interface NormalizedUser extends Omit<UserType, 'password'> {
  id: string;
  hasPassword: boolean;
}

// ── User normalizer ─────────────────────────────────────────────────────────

export function normalizeUser(user: UserType | null | undefined): NormalizedUser | null {
  if (!user) return null;

  let id = user.id;
  if (!id && user.email) {
    const emailKey = user.email
      .toLowerCase()
      .trim()
      .replace(/[.#$[\]]/g, '_');
    id = emailKey;
  }
  if (!id) return null;

  const validRoles = [
    'customer',
    'seller',
    'admin',
    'service_provider',
    'finance_partner',
  ] as const;
  let role: (typeof validRoles)[number] = user.role as (typeof validRoles)[number];
  if (!role || !validRoles.includes(role)) {
    role = 'customer';
  }

  const email = user.email?.toLowerCase().trim() ?? '';
  if (!email) return null;

  const hasPassword = !!(user.password && String(user.password).trim());
  const { password: _pw, ...userWithoutPassword } = user;
  return { id, ...userWithoutPassword, email, role, hasPassword };
}

// ── Authentication helpers ──────────────────────────────────────────────────

export interface AuthResult {
  isValid: boolean;
  user?: { userId: string; email: string; role: string; type?: string };
  error?: string;
}

export const authenticateRequest = (req: VercelRequest): AuthResult => {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return { isValid: false, error: 'No valid authorization header' };
  }

  try {
    const token = authHeader.substring(7);
    const securityConfig = getSecurityConfig();
    if (!securityConfig.JWT.SECRET) {
      return { isValid: false, error: 'JWT_SECRET is not configured.' };
    }

    const decoded = verifyToken(token);
    return {
      isValid: true,
      user: { ...decoded, role: decoded.role || 'customer' },
    };
  } catch (error) {
    const msg = error instanceof Error ? error.message : 'Unknown error';
    return { isValid: false, error: msg };
  }
};

/** App JWT (reRideAccessToken) or Supabase access_token in Authorization header. */
export const authenticateRequestDual = async (req: VercelRequest): Promise<AuthResult> => {
  const legacy = authenticateRequest(req);
  if (legacy.isValid) {
    return (await isTokenRevokedForUser(req.headers.authorization, legacy.user?.email))
      ? { isValid: false, error: SESSION_REVOKED_ERROR }
      : legacy;
  }

  try {
    const { verifySupabaseToken } = await import('./supabase-auth.js');
    const sb = await verifySupabaseToken(req.headers.authorization);
    const email = (sb.email || '').toLowerCase().trim();
    if (!email) {
      return { isValid: false, error: 'Invalid Supabase token' };
    }
    if (await isTokenRevokedForUser(req.headers.authorization, email)) {
      return { isValid: false, error: SESSION_REVOKED_ERROR };
    }
    const meta = sb.user?.app_metadata as Record<string, unknown> | undefined;
    const appMetaRole = typeof meta?.role === 'string' ? meta.role : undefined;
    const { resolveAuthRoleFromEmail } = await import('../utils/resolveAuthRole.js');
    const role = await resolveAuthRoleFromEmail(email, appMetaRole);
    return {
      isValid: true,
      user: {
        userId: sb.uid,
        email,
        role,
      },
    };
  } catch {
    return { isValid: false, error: legacy.error || 'Authentication required' };
  }
};

export const requireAuth = async (
  req: VercelRequest,
  res: VercelResponse,
  context: string
): Promise<AuthResult | null> => {
  const auth = await authenticateRequestDual(req);
  if (!auth.isValid) {
    res.status(401).json({
      success: false,
      reason: auth.error || 'Authentication required.',
    });
    return null;
  }
  return auth;
};

export const requireAdmin = async (
  req: VercelRequest,
  res: VercelResponse,
  context: string
): Promise<AuthResult | null> => {
  const auth = await requireAuth(req, res, context);
  if (!auth) return null;
  if (auth.user?.role !== 'admin') {
    res.status(403).json({ success: false, reason: 'Admin access required.' });
    return null;
  }
  return auth;
};

// ── Rate limiting ───────────────────────────────────────────────────────────

const config = getSecurityConfig();

interface RateLimitCacheEntry {
  count: number;
  resetTime: number;
}

const rateLimitCache = new Map<string, RateLimitCacheEntry>();

function cleanupRateLimitCache() {
  const now = Date.now();
  for (const [key, entry] of rateLimitCache.entries()) {
    if (entry.resetTime < now) rateLimitCache.delete(key);
  }
}

export async function checkRateLimit(
  identifier: string
): Promise<{ allowed: boolean; remaining: number }> {
  const now = Date.now();
  cleanupRateLimitCache();

  const cached = rateLimitCache.get(identifier);
  if (cached && cached.resetTime >= now) {
    cached.count += 1;
    if (cached.count > config.RATE_LIMIT.MAX_REQUESTS) {
      return { allowed: false, remaining: 0 };
    }
    return { allowed: true, remaining: Math.max(0, config.RATE_LIMIT.MAX_REQUESTS - cached.count) };
  }

  rateLimitCache.set(identifier, { count: 1, resetTime: now + config.RATE_LIMIT.WINDOW_MS });
  return { allowed: true, remaining: config.RATE_LIMIT.MAX_REQUESTS - 1 };
}

// ── Client IP extraction ────────────────────────────────────────────────────

export function getClientIP(req: VercelRequest): string {
  return getTrustedClientIP(req);
}

// ── Vehicle cache ───────────────────────────────────────────────────────────

interface VehicleCacheEntry {
  vehicles: VehicleType[];
  timestamp: number;
  totalCount?: number;
}

export const vehicleCache = new Map<string, VehicleCacheEntry>();
export const VEHICLE_CACHE_TTL = 30_000; // 30 seconds

export function cleanupVehicleCache() {
  const now = Date.now();
  for (const [key, entry] of vehicleCache.entries()) {
    if (now - entry.timestamp > VEHICLE_CACHE_TTL) vehicleCache.delete(key);
  }
}

// ── Distance calculation ────────────────────────────────────────────────────

export function calculateDistance(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const R = 6371;
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLng = ((lng2 - lng1) * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos((lat1 * Math.PI) / 180) * Math.cos((lat2 * Math.PI) / 180) * Math.sin(dLng / 2) ** 2;
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

// ── Security config re-export ───────────────────────────────────────────────

export { config as securityConfig };
