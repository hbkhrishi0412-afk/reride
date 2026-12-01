import type { VercelRequest, VercelResponse } from '@vercel/node';
import { authenticateRequestDual } from '../auth-request.js';
import { getSupabaseAdminClient } from '../../lib/supabase-admin.js';
import { applyCors } from '../../lib/api-route-cors.js';
import { isValidServiceType } from '../../constants/serviceProviderCatalog.js';

interface ProviderService {
  serviceType: string;
  price?: number;
  description?: string;
  etaMinutes?: number;
  active?: boolean;
  updatedAt?: string;
  includedServices?: IncludedService[];
}

interface IncludedService {
  id: string;
  name: string;
  price?: number;
  etaMinutes?: number;
  active?: boolean;
}

function normalizeIncludedServices(input: unknown): IncludedService[] {
  if (!Array.isArray(input)) return [];
  const result: IncludedService[] = [];
  input.forEach((entry, idx) => {
    const raw = entry as Record<string, unknown>;
    const id = String(raw.id || '').trim() || `line-${idx + 1}`;
    const name = String(raw.name || '').trim();
    if (!name) return;
    const priceNum = raw.price != null ? Number(raw.price) : undefined;
    const etaNum = raw.etaMinutes != null ? Number(raw.etaMinutes) : undefined;
    const normalized: IncludedService = {
      id,
      name,
      active: raw.active !== false,
    };
    if (priceNum != null && Number.isFinite(priceNum) && priceNum >= 0) normalized.price = priceNum;
    if (etaNum != null && Number.isFinite(etaNum)) normalized.etaMinutes = etaNum;
    result.push(normalized);
  });
  return result;
}

function normalizeProviderService(serviceType: string, payload: ProviderService): ProviderService {
  const includedServices = normalizeIncludedServices(payload.includedServices);
  const resolvedPrice =
    payload.price != null && Number.isFinite(payload.price)
      ? payload.price
      : includedServices
          .filter(
            line => line.active !== false && line.price != null && Number.isFinite(line.price)
          )
          .reduce((sum, line) => sum + (line.price || 0), 0) || undefined;
  return {
    ...payload,
    serviceType,
    price: resolvedPrice,
    includedServices,
  };
}

function toPublicProviderService(serviceType: string, payload: ProviderService) {
  const normalized = normalizeProviderService(serviceType, payload);
  return {
    serviceType,
    price: normalized.price,
    description: normalized.description,
    etaMinutes: normalized.etaMinutes,
    active: normalized.active,
    updatedAt: normalized.updatedAt,
    includedServices: normalized.includedServices,
  };
}

// Using Supabase service_providers table with services stored in metadata

async function resolveProviderId(req: VercelRequest): Promise<string> {
  const auth = await authenticateRequestDual(req);
  if (auth.isValid && auth.user) {
    const uid = auth.user.userId;
    const email = String(auth.user.email || '')
      .toLowerCase()
      .trim();
    if (uid) {
      const supabase = getSupabaseAdminClient();
      const { data: byId } = await supabase
        .from('service_providers')
        .select('id')
        .eq('id', uid)
        .maybeSingle();
      if (byId?.id) return String(byId.id);
      if (email) {
        const { data: byEmail } = await supabase
          .from('service_providers')
          .select('id')
          .eq('email', email)
          .maybeSingle();
        if (byEmail?.id) return String(byEmail.id);
      }
      return uid;
    }
  }
  throw new Error(auth.error || 'Authentication required');
}

function isAuthFailure(message: string): boolean {
  return (
    message === 'Authentication required' ||
    message === 'No valid authorization header' ||
    message === 'Invalid or expired token' ||
    message.startsWith('Token has expired') ||
    message.startsWith('Invalid token') ||
    message.toLowerCase().includes('session revoked')
  );
}

function nonNegativePrice(value: unknown): { ok: true; price?: number } | { ok: false } {
  if (value === undefined || value === null || value === '') return { ok: true };
  const price = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(price) || price < 0) return { ok: false };
  return { ok: true, price };
}

export async function handleProviderServices(req: VercelRequest, res: VercelResponse) {
  if (applyCors(req, res)) return;
  try {
    const scope = (req.query.scope as string) || 'mine';
    let uid: string | null = null;

    // For GET public scope, token is optional
    if (!(req.method === 'GET' && scope === 'public')) {
      uid = await resolveProviderId(req);
    }

    if (req.method === 'GET') {
      const supabase = getSupabaseAdminClient();

      if (scope === 'mine') {
        if (!uid) return res.status(401).json({ error: 'Not authenticated' });

        const { data: provider, error } = await supabase
          .from('service_providers')
          .select('*')
          .eq('id', uid)
          .single();

        if (error || !provider) {
          return res.status(200).json([]);
        }

        const services = (provider.metadata?.services as Record<string, ProviderService>) || {};
        const list = Object.entries(services).map(([serviceType, payload]) =>
          toPublicProviderService(serviceType, payload)
        );
        return res.status(200).json(list);
      }

      // public: return all providers and their services
      const { data: allProviders, error } = await supabase
        .from('service_providers')
        .select('id, metadata');

      if (error || !allProviders) {
        return res.status(200).json([]);
      }

      const result = allProviders.flatMap(provider => {
        const services = (provider.metadata?.services as Record<string, ProviderService>) || {};
        const activeEntries = Object.entries(services).filter(
          ([, payload]) => payload && payload.active !== false
        );
        if (activeEntries.length === 0) return [];
        return activeEntries.map(([serviceType, payload]) => {
          return {
            providerId: provider.id,
            ...toPublicProviderService(serviceType, payload),
          };
        });
      });
      return res.status(200).json(result);
    }

    if (req.method === 'POST' || req.method === 'PATCH') {
      if (!uid) return res.status(401).json({ error: 'Not authenticated' });
      const auth = await authenticateRequestDual(req);
      if (
        auth.isValid &&
        auth.user?.role &&
        auth.user.role !== 'service_provider' &&
        auth.user.role !== 'admin'
      ) {
        return res.status(403).json({ error: 'Service provider sign-in only for this resource.' });
      }
      const {
        serviceType,
        price,
        description,
        etaMinutes,
        active = true,
        includedServices,
      } = req.body as Partial<ProviderService> & {
        serviceType?: string;
      };
      if (!serviceType) {
        return res.status(400).json({ error: 'Missing serviceType' });
      }
      if (!isValidServiceType(serviceType)) {
        return res.status(400).json({ error: 'Invalid serviceType' });
      }
      const parsedPrice = nonNegativePrice(price);
      if (!parsedPrice.ok) {
        return res.status(400).json({ error: 'Price must be a non-negative number' });
      }
      if (Array.isArray(includedServices)) {
        for (const line of includedServices) {
          const linePrice = nonNegativePrice((line as { price?: unknown })?.price);
          if (!linePrice.ok) {
            return res.status(400).json({ error: 'Price must be a non-negative number' });
          }
        }
      }
      const supabase = getSupabaseAdminClient();

      // Get existing provider to merge services
      const { data: existing, error: fetchError } = await supabase
        .from('service_providers')
        .select('metadata, updated_at')
        .eq('id', uid)
        .single();

      if (fetchError && fetchError.code !== 'PGRST116') {
        throw new Error(`Failed to fetch provider: ${fetchError.message}`);
      }
      if (!existing) {
        return res.status(404).json({ error: 'Service provider profile not found' });
      }

      const currentMetadata = existing?.metadata || {};
      const currentServices = (currentMetadata.services as Record<string, ProviderService>) || {};
      const existingService = (currentServices[serviceType] || {}) as ProviderService;
      const parsedIncludedServices =
        includedServices !== undefined
          ? normalizeIncludedServices(includedServices)
          : normalizeIncludedServices(existingService.includedServices);
      const payload: ProviderService = {
        ...existingService,
        serviceType: serviceType.trim(),
        price: price !== undefined ? parsedPrice.price : existingService.price,
        description:
          description !== undefined ? String(description || '') : existingService.description || '',
        etaMinutes: etaMinutes !== undefined ? Number(etaMinutes) : existingService.etaMinutes,
        active,
        updatedAt: new Date().toISOString(),
        includedServices: parsedIncludedServices,
      };
      const updatedServices = {
        ...currentServices,
        [serviceType]: payload,
      };

      // Update provider with new services in metadata
      const previousUpdatedAt = typeof existing?.updated_at === 'string' ? existing.updated_at : '';
      let serviceUpdate = supabase
        .from('service_providers')
        .update({
          metadata: {
            ...currentMetadata,
            services: updatedServices,
          },
          updated_at: new Date().toISOString(),
        })
        .eq('id', uid);
      if (previousUpdatedAt) serviceUpdate = serviceUpdate.eq('updated_at', previousUpdatedAt);
      const { data: savedServices, error: updateError } = await serviceUpdate
        .select('id')
        .maybeSingle();

      if (updateError) {
        throw new Error(`Failed to update provider services: ${updateError.message}`);
      }
      if (!savedServices) {
        return res
          .status(409)
          .json({ error: 'Services were updated by someone else. Refresh and try again.' });
      }

      // Return updated list
      const list = Object.entries(updatedServices).map(([st, val]) =>
        toPublicProviderService(st, val as ProviderService)
      );
      return res.status(200).json(list);
    }

    if (req.method === 'DELETE') {
      if (!uid) return res.status(401).json({ error: 'Not authenticated' });
      const serviceType = String((req.query.serviceType as string) || '').trim();
      if (!serviceType) {
        return res.status(400).json({ error: 'Missing serviceType' });
      }

      const supabase = getSupabaseAdminClient();
      const { data: existing, error: fetchError } = await supabase
        .from('service_providers')
        .select('metadata, updated_at')
        .eq('id', uid)
        .single();

      if (fetchError && fetchError.code !== 'PGRST116') {
        throw new Error(`Failed to fetch provider: ${fetchError.message}`);
      }
      if (!existing) {
        return res.status(404).json({ error: 'Service provider profile not found' });
      }

      const currentMetadata = existing?.metadata || {};
      const currentServices = (currentMetadata.services as Record<string, ProviderService>) || {};
      if (!(serviceType in currentServices)) {
        const list = Object.entries(currentServices).map(([st, val]) =>
          toPublicProviderService(st, val as ProviderService)
        );
        return res.status(200).json(list);
      }

      const { [serviceType]: _removed, ...restServices } = currentServices;
      const previousUpdatedAt = typeof existing?.updated_at === 'string' ? existing.updated_at : '';
      let serviceUpdate = supabase
        .from('service_providers')
        .update({
          metadata: {
            ...currentMetadata,
            services: restServices,
          },
          updated_at: new Date().toISOString(),
        })
        .eq('id', uid);
      if (previousUpdatedAt) serviceUpdate = serviceUpdate.eq('updated_at', previousUpdatedAt);
      const { data: savedServices, error: updateError } = await serviceUpdate
        .select('id')
        .maybeSingle();

      if (updateError) {
        throw new Error(`Failed to delete provider service: ${updateError.message}`);
      }
      if (!savedServices) {
        return res
          .status(409)
          .json({ error: 'Services were updated by someone else. Refresh and try again.' });
      }

      const list = Object.entries(restServices).map(([st, val]) =>
        toPublicProviderService(st, val as ProviderService)
      );
      return res.status(200).json(list);
    }

    return res.status(405).json({ error: 'Method not allowed' });
  } catch (error) {
    console.error('Provider services API error:', error);
    const message = error instanceof Error ? error.message : 'Unexpected error';
    if (isAuthFailure(message)) {
      return res.status(401).json({ error: 'Authentication required' });
    }
    return res.status(500).json({ error: 'Something went wrong. Please try again.' });
  }
}
