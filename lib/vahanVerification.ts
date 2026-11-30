/**
 * VAHAN / RC verification via Surepass (when configured) or structured manual fallback.
 */
import type { VahanSnapshot } from './vehicleDisclosureChecklist.js';

export function isVahanApiConfigured(): boolean {
  return Boolean(process.env.SUREPASS_API_TOKEN?.trim());
}

export type VahanLookupFailureReason =
  | 'not_configured'
  | 'api_error'
  | 'empty_response'
  | 'not_found';

export interface VahanLookupResult {
  snapshot: VahanSnapshot | null;
  failureReason?: VahanLookupFailureReason;
  httpStatus?: number;
}

export function createManualVahanSnapshot(registrationNumber: string): VahanSnapshot {
  return {
    registrationNumber: registrationNumber.trim().toUpperCase(),
    verifiedAt: new Date().toISOString(),
    source: 'manual',
  };
}

export function vahanLookupMessage(
  lookup: VahanLookupResult,
  registrationNumber: string,
): string {
  if (lookup.snapshot) {
    return 'Vehicle verified against government records';
  }
  switch (lookup.failureReason) {
    case 'not_configured':
      return 'VAHAN auto-verify is not enabled on the server. RC number saved — enter engine and chassis details manually.';
    case 'not_found':
      return `No VAHAN record found for ${registrationNumber}. Double-check the RC number and try again.`;
    case 'api_error':
      return `Could not reach VAHAN records for ${registrationNumber}. Try again in a moment.`;
    case 'empty_response':
      return 'VAHAN returned no vehicle details for this RC. RC number saved for manual entry.';
    default:
      return 'Could not verify automatically. RC number saved.';
  }
}

function baseUrl(): string {
  return (process.env.SUREPASS_API_BASE_URL || 'https://kyc-api.surepass.io').replace(/\/$/, '');
}

function authHeaders(): Record<string, string> {
  return {
    'Content-Type': 'application/json',
    Accept: 'application/json',
    Authorization: `Bearer ${process.env.SUREPASS_API_TOKEN}`,
  };
}

function unwrapData(body: Record<string, unknown>): Record<string, unknown> {
  if (body.data && typeof body.data === 'object' && !Array.isArray(body.data)) {
    return body.data as Record<string, unknown>;
  }
  return body;
}

function pickString(...values: unknown[]): string | undefined {
  for (const v of values) {
    if (typeof v === 'string' && v.trim()) return v.trim();
  }
  return undefined;
}

function pickNumber(...values: unknown[]): number | undefined {
  for (const v of values) {
    if (typeof v === 'number' && Number.isFinite(v)) return v;
    if (typeof v === 'string') {
      const n = Number(v.replace(/[^\d]/g, ''));
      if (Number.isFinite(n)) return n;
    }
  }
  return undefined;
}

function pickBool(...values: unknown[]): boolean | undefined {
  for (const v of values) {
    if (typeof v === 'boolean') return v;
    if (typeof v === 'string') {
      const s = v.toLowerCase();
      if (s === 'yes' || s === 'true' || s === 'y') return true;
      if (s === 'no' || s === 'false' || s === 'n') return false;
    }
  }
  return undefined;
}

export function parseVahanFromSurepass(
  registrationNumber: string,
  body: Record<string, unknown>,
): VahanSnapshot | null {
  const data = unwrapData(body);
  const verifiedAt = new Date().toISOString();

  const ownerCount = pickNumber(
    data.owner_count,
    data.ownerCount,
    data.no_of_owner,
    data.number_of_owners,
  );

  const hypRaw = pickString(data.financer, data.hypothecation, data.financer_name);
  const hypothecation =
    pickBool(data.is_financed, data.hypothecation_status) ??
    Boolean(hypRaw && hypRaw.toLowerCase() !== 'na' && hypRaw.toLowerCase() !== 'none');

  const snapshot: VahanSnapshot = {
    registrationNumber: registrationNumber.toUpperCase(),
    ownerName: pickString(data.owner_name, data.ownerName, data.registered_owner),
    ownerCount,
    registrationDate: pickString(
      data.registration_date,
      data.registrationDate,
      data.reg_date,
    ),
    fuelType: pickString(data.fuel_type, data.fuelType, data.fuel),
    manufacturer: pickString(data.manufacturer, data.maker, data.make),
    model: pickString(data.model, data.model_name),
    fitnessUpto: pickString(data.fitness_upto, data.fitnessUpto, data.fitness_valid_upto),
    insuranceUpto: pickString(
      data.insurance_upto,
      data.insuranceUpto,
      data.insurance_valid_upto,
    ),
    hypothecation,
    hypothecationBank: hypothecation ? hypRaw : undefined,
    engineNumber: pickString(data.engine_number, data.engineNumber, data.engine_no),
    chassisNumber: pickString(data.chassis_number, data.chassisNumber, data.chassis_no),
    rtoCode: pickString(data.rto_code, data.rtoCode, data.rto),
    vehicleClass: pickString(data.vehicle_class, data.class, data.vehicle_category),
    verifiedAt,
    source: 'surepass',
    rawSummary: pickString(data.rc_status, data.status),
  };

  if (
    !snapshot.ownerName &&
    !snapshot.manufacturer &&
    !snapshot.engineNumber &&
    !snapshot.chassisNumber
  ) {
    return null;
  }

  return snapshot;
}

export async function fetchVahanByRegistration(
  registrationNumber: string,
): Promise<VahanLookupResult> {
  const rc = registrationNumber.trim().toUpperCase();
  if (!rc) {
    return { snapshot: null, failureReason: 'not_found' };
  }

  if (!isVahanApiConfigured()) {
    return { snapshot: null, failureReason: 'not_configured' };
  }

  const path =
    process.env.SUREPASS_RC_DETAILS_PATH ||
    process.env.SUREPASS_RC_PATH ||
    '/api/v1/rc/rc-v2';

  const url = `${baseUrl()}${path.startsWith('/') ? path : `/${path}`}`;

  try {
    const response = await fetch(url, {
      method: 'POST',
      headers: authHeaders(),
      body: JSON.stringify({
        rc_number: rc,
        id_number: rc,
        vehicle_number: rc,
        registration_number: rc,
      }),
      signal: AbortSignal.timeout(20000),
    });

    if (!response.ok) {
      console.warn('Vahan/Surepass RC lookup failed', response.status);
      return {
        snapshot: null,
        failureReason: response.status === 404 ? 'not_found' : 'api_error',
        httpStatus: response.status,
      };
    }

    const body = (await response.json()) as Record<string, unknown>;
    const snapshot = parseVahanFromSurepass(rc, body);
    if (!snapshot) {
      return { snapshot: null, failureReason: 'empty_response', httpStatus: response.status };
    }
    return { snapshot };
  } catch (error) {
    console.warn('Vahan lookup error', error instanceof Error ? error.message : error);
    return { snapshot: null, failureReason: 'api_error' };
  }
}

/**
 * Listing payloads may echo a client-side "surepass" snapshot. Only trust it after the server re-checks the RC.
 * ponytail: one paid Surepass call per create (or RC change) that claims verification; upgrade = signed lookup token from vahan-verify.
 */
export async function verifyClaimedVahanSnapshot(
  claimed: unknown,
  registrationNumber: unknown,
): Promise<VahanSnapshot | null> {
  const claimsSurepass = (claimed as { source?: unknown } | null)?.source === 'surepass';
  const rc = typeof registrationNumber === 'string' ? registrationNumber.trim() : '';
  if (!claimsSurepass || !rc) return null;
  return (await fetchVahanByRegistration(rc)).snapshot;
}
