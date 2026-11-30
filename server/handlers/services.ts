import type { VercelRequest, VercelResponse } from '@vercel/node';
import { getSupabaseAdminClient } from '../../lib/supabase-admin.js';
import { authenticateRequestDual } from '../auth-request.js';
import { applyCors } from '../../lib/api-route-cors.js';

interface Service {
  id: string;
  name: string;
  display_name: string;
  description?: string;
  base_price: number;
  min_price: number;
  max_price: number;
  price_range?: string;
  icon_name?: string;
  active: boolean;
  display_order: number;
  metadata?: Record<string, unknown>;
}

interface AuthContext {
  isAuthenticated: boolean;
  isAdmin: boolean;
  email?: string;
  source: 'dual' | 'none';
  error?: string;
}

async function getUserRoleByEmail(email: string, supabase: ReturnType<typeof getSupabaseAdminClient>): Promise<string | null> {
  try {
    const { data, error } = await supabase
      .from('users')
      .select('role')
      .eq('email', email.toLowerCase().trim())
      .single();

    if (error || !data?.role) {
      return null;
    }

    return data.role;
  } catch {
    return null;
  }
}

async function getAuthContext(req: VercelRequest, supabase: ReturnType<typeof getSupabaseAdminClient>): Promise<AuthContext> {
  const auth = await authenticateRequestDual(req);
  if (!auth.isValid || !auth.user) {
    return {
      isAuthenticated: false,
      isAdmin: false,
      source: 'none',
      error: auth.error || 'Authentication required',
    };
  }

  const email = auth.user.email?.toLowerCase().trim();
  const dbRole = email ? await getUserRoleByEmail(email, supabase) : null;
  const resolvedRole = dbRole || auth.user.role;

  return {
    isAuthenticated: true,
    isAdmin: resolvedRole === 'admin',
    email,
    source: 'dual',
  };
}

function isAuthFailure(message: string): boolean {
  return (
    message === 'Authentication required' ||
    message === 'No valid authorization header' ||
    message === 'Invalid or expired token' ||
    message.startsWith('Token has expired') ||
    message.startsWith('Invalid token')
  );
}

export async function handleServices(req: VercelRequest, res: VercelResponse) {
  if (applyCors(req, res)) return;
  try {
    const supabase = getSupabaseAdminClient();
    const authContext = await getAuthContext(req, supabase);

    if (req.method === 'GET') {
      let query = supabase
        .from('services')
        .select('*');
      
      // Public users only see active services, admins see all
      if (!authContext.isAdmin) {
        query = query.eq('active', true);
      }
      
      const { data, error } = await query.order('display_order', { ascending: true });

      if (error) {
        // If table doesn't exist, return empty array (graceful degradation)
        if (error.code === '42P01' || error.message.includes('does not exist')) {
          console.warn('Services table does not exist. Please run the SQL script to create it.');
          return res.status(200).json([]);
        }
        throw new Error(`Failed to fetch services: ${error.message}`);
      }

      return res.status(200).json(data || []);
    }

    // For write operations, require admin authentication
    if (!authContext.isAuthenticated) {
      return res.status(401).json({ error: authContext.error || 'Authentication required' });
    }

    if (!authContext.isAdmin) {
      return res.status(403).json({ error: 'Admin access required' });
    }

    if (req.method === 'POST') {
      const service = req.body as Partial<Service>;
      
      if (!service.name || !service.display_name) {
        return res.status(400).json({ error: 'Missing required fields: name, display_name' });
      }

      const serviceData: Partial<Service> = {
        id: service.id || service.name.toLowerCase().replace(/\s+/g, '-'),
        name: service.name,
        display_name: service.display_name,
        description: service.description || '',
        base_price: service.base_price || 0,
        min_price: service.min_price || service.base_price || 0,
        max_price: service.max_price || service.base_price || 0,
        price_range: service.price_range || '',
        icon_name: service.icon_name || '',
        active: service.active !== false,
        display_order: service.display_order || 0,
        metadata: service.metadata || {},
      };

      const { data, error } = await supabase
        .from('services')
        .insert(serviceData)
        .select()
        .single();

      if (error) {
        throw new Error(`Failed to create service: ${error.message}`);
      }

      return res.status(201).json(data);
    }

    if (req.method === 'PATCH') {
      const body = (req.body ?? {}) as Partial<Service> & { id?: string };
      const id = body.id;

      if (!id) {
        return res.status(400).json({ error: 'Missing service id' });
      }

      const allowedKeys: Array<keyof Omit<Service, 'id'>> = [
        'name',
        'display_name',
        'description',
        'base_price',
        'min_price',
        'max_price',
        'price_range',
        'icon_name',
        'active',
        'display_order',
        'metadata',
      ];
      const sanitizedUpdates: Partial<Service> = {};
      for (const key of allowedKeys) {
        if (body[key] !== undefined) {
          (sanitizedUpdates as Record<string, unknown>)[key] = body[key];
        }
      }
      if (Object.keys(sanitizedUpdates).length === 0) {
        return res.status(400).json({ error: 'No valid update fields provided' });
      }

      const { data, error } = await supabase
        .from('services')
        .update(sanitizedUpdates)
        .eq('id', id)
        .select()
        .single();

      if (error) {
        throw new Error(`Failed to update service: ${error.message}`);
      }

      return res.status(200).json(data);
    }

    if (req.method === 'DELETE') {
      const { id } = req.query as { id: string };
      
      if (!id) {
        return res.status(400).json({ error: 'Missing service id' });
      }

      // Soft delete by setting active to false
      const { data, error } = await supabase
        .from('services')
        .update({ active: false })
        .eq('id', id)
        .select()
        .single();

      if (error) {
        throw new Error(`Failed to delete service: ${error.message}`);
      }

      return res.status(200).json(data);
    }

    return res.status(405).json({ error: 'Method not allowed' });
  } catch (error) {
    console.error('Services API error:', error);
    const message = error instanceof Error ? error.message : 'Unexpected error';
    if (isAuthFailure(message)) {
      return res.status(401).json({ error: 'Authentication required' });
    }
    return res.status(500).json({ error: 'Something went wrong. Please try again.' });
  }
}

