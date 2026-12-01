/**
 * server/handlers/content.ts — FAQ & Support Ticket handlers
 */
import type { VercelRequest, VercelResponse } from '@vercel/node';
import {
  USE_SUPABASE,
  adminRead,
  adminReadAll,
  adminCreate,
  adminUpdate,
  adminDelete,
  HandlerOptions,
  authenticateRequestDual,
  sanitizeString,
  type AuthResult,
} from '../handler-shared.js';
import { normalizeUserRoleString } from '../../utils/user-role.js';
import { supabaseUserService } from '../../services/supabase-user-service.js';

export async function handleContent(
  req: VercelRequest,
  res: VercelResponse,
  _options: HandlerOptions
) {
  if (!USE_SUPABASE) {
    if (req.method === 'GET') {
      res.setHeader('X-Data-Fallback', 'true');
      return res.status(200).json([]);
    }
    return res.status(503).json({ success: false, reason: 'Database not configured.' });
  }

  try {
    const { type } = req.query;
    switch (type) {
      case 'faqs':
        return await handleFAQs(req, res);
      case 'support-tickets':
        return await handleSupportTickets(req, res);
      default:
        return res
          .status(400)
          .json({ success: false, error: 'Use ?type=faqs or ?type=support-tickets' });
    }
  } catch (error) {
    console.error('content handler error:', error);
    if (req.method === 'GET') {
      return res.status(503).json({ success: false, error: 'Content temporarily unavailable' });
    }
    return res.status(500).json({ success: false, error: 'Internal server error' });
  }
}

// ── FAQs ────────────────────────────────────────────────────────────────────

async function requireContentAdmin(
  req: VercelRequest,
  res: VercelResponse
): Promise<AuthResult | null> {
  const auth = await authenticateRequestDual(req);
  if (!auth.isValid) {
    res.status(401).json({ success: false, reason: 'Authentication required.' });
    return null;
  }
  let role = auth.user?.role;
  if (role !== 'admin' && auth.user?.email) {
    try {
      const dbUser = await supabaseUserService.findByEmail(auth.user.email.toLowerCase().trim());
      if (dbUser && normalizeUserRoleString(dbUser.role) === 'admin') {
        role = 'admin';
        auth.user = { ...auth.user!, role: 'admin' };
      }
    } catch {
      /* non-fatal */
    }
  }
  if (role !== 'admin') {
    res.status(403).json({ success: false, reason: 'Admin access required.' });
    return null;
  }
  return auth;
}

async function handleFAQs(req: VercelRequest, res: VercelResponse) {
  const path = 'faqs';
  switch (req.method) {
    case 'GET': {
      try {
        const { category } = req.query;
        const all = await adminReadAll<Record<string, unknown>>(path);
        let faqs = Object.entries(all).map(([id, data]) => ({ ...data, id }));
        if (category && category !== 'all' && typeof category === 'string') {
          const cat = await sanitizeString(category);
          faqs = faqs.filter(f => (f as Record<string, unknown>).category === cat);
        }
        return res.status(200).json({ success: true, faqs, count: faqs.length });
      } catch {
        res.setHeader('X-Data-Fallback', 'true');
        return res.status(200).json({ success: true, faqs: [], count: 0 });
      }
    }
    case 'POST': {
      const auth = await requireContentAdmin(req, res);
      if (!auth) return;
      const d = req.body;
      if (!d.question || !d.answer || !d.category)
        return res.status(400).json({ success: false, error: 'Missing required fields' });
      const id = `faq_${Date.now()}`;
      const faq = {
        ...d,
        id,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      };
      await adminCreate(path, faq, id);
      return res.status(201).json({ success: true, faq });
    }
    case 'PUT': {
      const auth = await requireContentAdmin(req, res);
      if (!auth) return;
      const { id } = req.query;
      if (!id) return res.status(400).json({ success: false, error: 'FAQ ID required' });
      const existing = await adminRead<Record<string, unknown>>(path, String(id));
      if (!existing) return res.status(404).json({ success: false, error: 'FAQ not found' });
      await adminUpdate(path, String(id), { ...req.body, updatedAt: new Date().toISOString() });
      return res.status(200).json({ success: true, message: 'FAQ updated' });
    }
    case 'DELETE': {
      const auth = await requireContentAdmin(req, res);
      if (!auth) return;
      const { id } = req.query;
      if (!id) return res.status(400).json({ success: false, error: 'FAQ ID required' });
      await adminDelete(path, String(id));
      return res.status(200).json({ success: true, message: 'FAQ deleted' });
    }
    default:
      return res.status(405).json({ error: 'Method not allowed' });
  }
}

// ── Support Tickets ─────────────────────────────────────────────────────────

async function resolveSupportTicketAuth(
  req: VercelRequest,
  res: VercelResponse
): Promise<AuthResult | null> {
  const auth = await authenticateRequestDual(req);
  if (!auth.isValid || !auth.user) {
    res.status(401).json({
      success: false,
      reason: auth.error || 'Authentication required.',
    });
    return null;
  }

  let role = auth.user.role;
  if (role !== 'admin' && auth.user.email && USE_SUPABASE) {
    try {
      const dbUser = await supabaseUserService.findByEmail(auth.user.email.toLowerCase().trim());
      if (dbUser && normalizeUserRoleString(dbUser.role) === 'admin') {
        role = 'admin';
        auth.user = { ...auth.user, role: 'admin' };
      }
    } catch {
      /* non-fatal */
    }
  }

  return auth;
}

async function handleSupportTickets(req: VercelRequest, res: VercelResponse) {
  const path = 'support_tickets';
  const auth = await resolveSupportTicketAuth(req, res);
  if (!auth) return;

  const email = auth.user?.email?.toLowerCase().trim() ?? '';
  const isAdmin = auth.user?.role === 'admin';

  switch (req.method) {
    case 'GET': {
      const { userEmail, status } = req.query;
      const all = await adminReadAll<Record<string, unknown>>(path);
      let tickets = Object.entries(all).map(([id, data]) => ({ ...data, id }));

      if (userEmail && typeof userEmail === 'string') {
        const se = (await sanitizeString(userEmail)).toLowerCase().trim();
        if (!isAdmin && email !== se)
          return res.status(403).json({ success: false, error: 'Unauthorized' });
        tickets = tickets.filter(
          t => ((t as Record<string, unknown>).userEmail as string)?.toLowerCase().trim() === se
        );
      } else if (!isAdmin) {
        return res.status(403).json({ success: false, error: 'Unauthorized' });
      }

      if (
        status &&
        typeof status === 'string' &&
        ['Open', 'In Progress', 'Resolved', 'Closed'].includes(status)
      ) {
        tickets = tickets.filter(t => (t as Record<string, unknown>).status === status);
      }

      tickets.sort(
        (a, b) =>
          new Date(String((b as Record<string, unknown>).createdAt ?? 0)).getTime() -
          new Date(String((a as Record<string, unknown>).createdAt ?? 0)).getTime()
      );
      return res.status(200).json({ success: true, tickets, count: tickets.length });
    }
    case 'POST': {
      const d = req.body || {};
      if (!d.userEmail || !d.userName || !d.subject || !d.message)
        return res.status(400).json({ success: false, error: 'Missing required fields' });
      const se = (await sanitizeString(String(d.userEmail))).toLowerCase().trim();
      if (!isAdmin && se !== email)
        return res.status(403).json({ success: false, error: 'Unauthorized' });
      const id = `ticket_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;
      const ticket = {
        userEmail: isAdmin ? se : email,
        userName: await sanitizeString(String(d.userName)),
        subject: await sanitizeString(String(d.subject)),
        message: await sanitizeString(String(d.message)),
        category: d.category ? await sanitizeString(String(d.category)) : undefined,
        id,
        status: 'Open',
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
        replies: [],
      };
      await adminCreate(path, ticket, id);
      return res.status(201).json({ success: true, ticket });
    }
    case 'PUT': {
      const { id } = req.query;
      if (!id) return res.status(400).json({ success: false, error: 'Ticket ID required' });
      const existing = await adminRead<Record<string, unknown>>(path, String(id));
      if (!existing) return res.status(404).json({ success: false, error: 'Ticket not found' });
      const ownerEmail =
        ((existing as Record<string, unknown>).userEmail as string)?.toLowerCase().trim() ?? '';
      if (!isAdmin && ownerEmail !== email)
        return res.status(403).json({ success: false, error: 'Unauthorized' });

      let update: Record<string, unknown> = {};
      if (isAdmin) {
        const allowedStatuses = ['Open', 'In Progress', 'Resolved', 'Closed'];
        if (typeof req.body?.status === 'string' && allowedStatuses.includes(req.body.status)) {
          update.status = req.body.status;
        }
        if (typeof req.body?.subject === 'string') {
          update.subject = await sanitizeString(req.body.subject);
        }
        if (Array.isArray(req.body?.replies)) {
          update.replies = req.body.replies;
        }
        // Admin reply must use `reply` only — ignore body.message so legacy clients
        // that resend the original ticket message on status edits do not create duplicates.
        const adminReply =
          typeof req.body?.reply === 'string' ? (await sanitizeString(req.body.reply)).trim() : '';
        if (adminReply) {
          const priorReplies = Array.isArray((existing as Record<string, unknown>).replies)
            ? ([...(existing as { replies: unknown[] }).replies] as unknown[])
            : [];
          priorReplies.push({
            message: adminReply,
            createdAt: new Date().toISOString(),
            from: 'admin',
            userEmail: email,
          });
          update.replies = priorReplies;
        }
        if (Object.keys(update).length === 0) {
          return res.status(400).json({ success: false, error: 'No valid fields to update' });
        }
      } else {
        // Customers may only append one reply — not forge status / admin replies / ownership.
        const replyText =
          typeof req.body?.reply === 'string'
            ? (await sanitizeString(req.body.reply)).trim()
            : typeof req.body?.message === 'string'
              ? (await sanitizeString(req.body.message)).trim()
              : '';
        if (!replyText) {
          return res.status(400).json({ success: false, error: 'reply is required' });
        }
        const priorReplies = Array.isArray((existing as Record<string, unknown>).replies)
          ? ([...(existing as { replies: unknown[] }).replies] as unknown[])
          : [];
        priorReplies.push({
          message: replyText,
          createdAt: new Date().toISOString(),
          from: 'customer',
          userEmail: email,
        });
        update = { replies: priorReplies };
      }
      await adminUpdate(path, String(id), { ...update, updatedAt: new Date().toISOString() });
      return res.status(200).json({ success: true, message: 'Ticket updated' });
    }
    case 'DELETE': {
      const { id } = req.query;
      if (!id) return res.status(400).json({ success: false, error: 'Ticket ID required' });
      const existing = await adminRead<Record<string, unknown>>(path, String(id));
      if (!existing) return res.status(404).json({ success: false, error: 'Ticket not found' });
      const ownerEmail =
        ((existing as Record<string, unknown>).userEmail as string)?.toLowerCase().trim() ?? '';
      if (!isAdmin && ownerEmail !== email)
        return res.status(403).json({ success: false, error: 'Unauthorized' });
      await adminDelete(path, String(id));
      return res.status(200).json({ success: true, message: 'Ticket deleted' });
    }
    default:
      return res.status(405).json({ error: 'Method not allowed' });
  }
}
