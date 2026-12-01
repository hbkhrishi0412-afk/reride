/**
 * Geocode proxy — Nominatim from the server avoids WebView fetch quirks on mobile.
 * Supports both reverse geocoding (coords → address) and forward search (query → locations).
 */
import type { VercelRequest, VercelResponse } from '@vercel/node';
import { supportEmail } from '../../constants/legalContact.js';
import { resolveRateLimit } from '../../lib/rate-limit-resolver.js';
import { getSecurityConfig } from '../../utils/security-config.js';
import { getTrustedClientIP } from '../../utils/trusted-client-ip.js';

const NOMINATIM_HEADERS = {
  'User-Agent': 'ReRide-App/1.0 (https://www.reride.co.in)',
  Accept: 'application/json',
  'Accept-Language': 'en,en-IN,en-GB',
};

function firstQueryParam(value: string | string[] | undefined): string | undefined {
  if (Array.isArray(value)) return value[0];
  return value;
}

async function handleReverseGeocode(req: VercelRequest, res: VercelResponse) {
  const lat = parseFloat(firstQueryParam(req.query.lat) ?? '');
  const lon = parseFloat(firstQueryParam(req.query.lon) ?? '');
  if (!Number.isFinite(lat) || !Number.isFinite(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180) {
    return res.status(400).json({ success: false, reason: 'Invalid coordinates' });
  }

  const url =
    `https://nominatim.openstreetmap.org/reverse?format=json` +
    `&lat=${encodeURIComponent(String(lat))}` +
    `&lon=${encodeURIComponent(String(lon))}` +
    `&zoom=18&addressdetails=1&accept-language=en` +
    `&email=${encodeURIComponent(supportEmail)}`;

  try {
    const upstream = await fetch(url, {
      headers: NOMINATIM_HEADERS,
      signal: AbortSignal.timeout(8000),
    });

    if (!upstream.ok) {
      return res.status(502).json({ success: false, reason: 'Geocoding upstream failed' });
    }

    const data = (await upstream.json()) as {
      address?: Record<string, string>;
      display_name?: string;
    };

    return res.status(200).json({
      success: true,
      address: data.address ?? {},
      displayName: data.display_name ?? '',
    });
  } catch {
    return res.status(502).json({ success: false, reason: 'Geocoding failed' });
  }
}

interface ForwardLocation {
  placeId: number;
  displayName: string;
  city: string;
  state: string;
  district: string;
  locality?: string;
  postcode?: string;
  lat: number;
  lon: number;
  type: string;
  importance: number;
}

const INDIA_BBOX = '68.1,6.5,97.4,37.1';

async function searchPhoton(
  q: string,
  countryCode: string,
  limit: number
): Promise<ForwardLocation[] | null> {
  const cc = countryCode.trim().toLowerCase();
  const url =
    `https://photon.komoot.io/api/?q=${encodeURIComponent(q)}` +
    `&limit=${Math.min(limit * 2, 20)}&lang=en` +
    (cc === 'in' ? `&bbox=${INDIA_BBOX}` : '');
  try {
    const upstream = await fetch(url, {
      headers: NOMINATIM_HEADERS,
      signal: AbortSignal.timeout?.(5000),
    });
    if (!upstream.ok) return null;
    type PhotonFeature = {
      properties?: {
        osm_id?: number;
        name?: string;
        street?: string;
        locality?: string;
        district?: string;
        city?: string;
        county?: string;
        state?: string;
        postcode?: string;
        country?: string;
        countrycode?: string;
        type?: string;
      };
      geometry?: { coordinates?: [number, number] };
    };
    const data = (await upstream.json()) as { features?: PhotonFeature[] };
    const out: ForwardLocation[] = [];
    for (const f of data.features ?? []) {
      const p = f.properties ?? {};
      const coords = f.geometry?.coordinates;
      if (!coords || coords.length < 2) continue;
      if (cc && p.countrycode && p.countrycode.toLowerCase() !== cc) continue;
      const parts: string[] = [];
      for (const part of [p.name, p.street, p.locality, p.district, p.city, p.state, p.postcode]) {
        const s = part?.trim();
        if (s && !parts.some(x => x.toLowerCase() === s.toLowerCase())) parts.push(s);
      }
      if (!parts.length) continue;
      out.push({
        placeId: Number(p.osm_id) || out.length + 1,
        displayName: parts.join(', '),
        city: p.city || p.district || p.county || '',
        state: p.state || '',
        district: p.district || p.county || '',
        locality: p.locality || p.district || '',
        postcode: p.postcode || '',
        lat: Number(coords[1]),
        lon: Number(coords[0]),
        type: p.type || 'place',
        importance: 0.5,
      });
      if (out.length >= limit) break;
    }
    return out;
  } catch {
    return null;
  }
}

async function searchNominatim(
  q: string,
  countryCode: string,
  limit: number
): Promise<ForwardLocation[] | null> {
  const url =
    `https://nominatim.openstreetmap.org/search?format=json` +
    `&q=${encodeURIComponent(q)}` +
    `&countrycodes=${encodeURIComponent(countryCode)}` +
    `&limit=${limit}` +
    `&addressdetails=1&accept-language=en` +
    `&email=${encodeURIComponent(supportEmail)}`;

  try {
    const upstream = await fetch(url, {
      headers: NOMINATIM_HEADERS,
      signal: AbortSignal.timeout?.(7000),
    });
    if (!upstream.ok) return null;

    type NominatimResult = {
      place_id: number;
      lat: string;
      lon: string;
      display_name: string;
      type: string;
      class: string;
      address?: Record<string, string>;
      importance: number;
    };

    const results = (await upstream.json()) as NominatimResult[];
    return results.map(r => {
      const addr = r.address ?? {};
      const city =
        addr.city ||
        addr.town ||
        addr.municipality ||
        addr.village ||
        addr.city_district ||
        addr.suburb ||
        addr.county ||
        '';
      const state = addr.state || addr.state_district || '';
      const district = addr.state_district || addr.county || '';

      return {
        placeId: r.place_id,
        displayName: r.display_name,
        city,
        state,
        district,
        locality:
          addr.suburb || addr.neighbourhood || addr.quarter || addr.locality || addr.village || '',
        postcode: addr.postcode || '',
        lat: parseFloat(r.lat),
        lon: parseFloat(r.lon),
        type: r.type,
        importance: r.importance,
      };
    });
  } catch {
    return null;
  }
}

// Photon handles partial/type-ahead queries (e.g. "hotel annapurna hyder"); fall back to Nominatim for exact addresses.
// Returns null only when both upstreams failed.
async function searchUpstream(
  q: string,
  countryCode: string,
  limit: number
): Promise<ForwardLocation[] | null> {
  const photon = await searchPhoton(q, countryCode, limit);
  const nominatim =
    !photon || photon.length < 3 ? await searchNominatim(q, countryCode, limit) : null;
  if (photon === null && nominatim === null) return null;

  const seen = new Set<string>();
  const merged: ForwardLocation[] = [];
  for (const item of [...(photon ?? []), ...(nominatim ?? [])]) {
    if (!Number.isFinite(item.lat) || !Number.isFinite(item.lon)) continue;
    const key = `${Math.round(item.lat * 1000)},${Math.round(item.lon * 1000)}:${item.displayName.toLowerCase()}`;
    if (seen.has(key)) continue;
    seen.add(key);
    merged.push(item);
    if (merged.length >= limit) break;
  }
  return merged;
}

async function handleForwardSearch(req: VercelRequest, res: VercelResponse) {
  const q = (firstQueryParam(req.query.q) ?? '').trim();
  if (!q || q.length < 2) {
    return res.status(400).json({ success: false, reason: 'Query too short' });
  }

  const limit = Math.min(parseInt(firstQueryParam(req.query.limit) ?? '8', 10) || 8, 15);
  const countryCode = firstQueryParam(req.query.country) ?? 'in';

  // "havens colony rampally" has no upstream hits, but "rampally" does. Retry with leading words dropped
  // so the user still gets a pin in the right area.
  // ponytail: at most 3 tries (2 upstream calls each); upgrade path is one cached combined query.
  // Photon fuzzy-matches the full phrase to junk ("Ramalayam", "SubCentre") that never names the area,
  // so only accept hits containing the last word (the area in Indian addresses), or the fallback never runs.
  const words = q.split(/\s+/);
  const area = words[words.length - 1].toLowerCase();
  for (let i = 0; i < Math.min(words.length, 3); i++) {
    const results = await searchUpstream(words.slice(i).join(' '), countryCode, limit);
    if (results === null && i === 0) {
      return res.status(502).json({ success: false, reason: 'Search upstream failed' });
    }
    const hits = results?.filter(r => r.displayName.toLowerCase().includes(area));
    if (hits?.length) return res.status(200).json({ success: true, results: hits });
  }

  return res.status(200).json({ success: true, results: [] });
}

export async function handleGeocode(req: VercelRequest, res: VercelResponse) {
  if (req.method !== 'GET') {
    return res.status(405).json({ success: false, reason: 'Method not allowed' });
  }

  const limits = getSecurityConfig().ENDPOINT_RATE_LIMITS.GEOCODE;
  const rate = await resolveRateLimit('geocode', getTrustedClientIP(req), limits);
  if (!rate.allowed) {
    res.setHeader('Retry-After', String(Math.max(1, Math.ceil(limits.WINDOW_MS / 1000))));
    return res
      .status(429)
      .json({ success: false, reason: 'Too many location requests. Please wait a moment.' });
  }

  const pathname = (req.url ?? '').split('?')[0];

  if (pathname.includes('/search')) {
    return handleForwardSearch(req, res);
  }

  return handleReverseGeocode(req, res);
}
