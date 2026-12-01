import type { SupportTicket } from '../types.js';
import { authenticatedFetch, handleApiResponse } from '../utils/authenticatedFetch.js';
const SUPPORT_TICKET_STORAGE_KEY = 'reRideSupportTickets';

export const getSupportTickets = (): SupportTicket[] | null => {
  try {
    if (typeof window === 'undefined' || typeof localStorage === 'undefined') return null;
    const ticketsJson = localStorage.getItem(SUPPORT_TICKET_STORAGE_KEY);
    return ticketsJson ? JSON.parse(ticketsJson) : null;
  } catch (error) {
    console.error('Failed to parse support tickets from localStorage', error);
    return null;
  }
};

export const saveSupportTickets = (tickets: SupportTicket[]) => {
  try {
    localStorage.setItem(SUPPORT_TICKET_STORAGE_KEY, JSON.stringify(tickets));
  } catch (error) {
    console.error('Failed to save support tickets to localStorage', error);
  }
};

const normalizeTicketId = (id: unknown): string | number => {
  if (id === undefined || id === null || id === '') return Date.now();
  if (typeof id === 'number' && Number.isFinite(id)) return id;
  return String(id);
};

const normalizeTicket = (ticket: any): SupportTicket => {
  return {
    id: normalizeTicketId(ticket?.id),
    userEmail: ticket?.userEmail || '',
    userName: ticket?.userName || '',
    subject: ticket?.subject || '',
    message: ticket?.message || '',
    status: (ticket?.status || 'Open') as SupportTicket['status'],
    createdAt: ticket?.createdAt || new Date().toISOString(),
    updatedAt: ticket?.updatedAt || new Date().toISOString(),
    replies: Array.isArray(ticket?.replies) ? ticket.replies : [],
  };
};

export const fetchSupportTicketsFromSupabase = async (
  userEmail?: string,
  status?: SupportTicket['status']
): Promise<SupportTicket[]> => {
  try {
    const params = new URLSearchParams();
    if (userEmail) params.append('userEmail', String(userEmail).toLowerCase().trim());
    if (status) params.append('status', status);

    const query = params.toString();
    const url = query ? `/api/support-tickets?${query}` : '/api/support-tickets';

    const response = await authenticatedFetch(url, { method: 'GET' });
    const parsed = await handleApiResponse<{ tickets?: any[] }>(response);
    if (!parsed.success) {
      throw new Error(parsed.reason || parsed.error || 'Failed to fetch support tickets');
    }

    const tickets = (parsed.data?.tickets || []).map(normalizeTicket);
    saveSupportTickets(tickets);
    return tickets;
  } catch (error) {
    console.warn('Failed to fetch support tickets from API, using local fallback:', error);
    return getSupportTickets() || [];
  }
};

/** Email on the ticket must match the authenticated user or POST /api/support-tickets returns 403. */
function resolveSessionAccountEmail(): string {
  if (typeof window === 'undefined' || typeof localStorage === 'undefined') return '';
  try {
    const raw = localStorage.getItem('reRideCurrentUser');
    if (!raw) return '';
    const u = JSON.parse(raw) as { email?: string };
    return u?.email ? String(u.email).toLowerCase().trim() : '';
  } catch {
    return '';
  }
}

export const createSupportTicketInSupabase = async (
  ticket: Omit<SupportTicket, 'id' | 'createdAt' | 'updatedAt' | 'replies' | 'status'>
): Promise<SupportTicket | null> => {
  try {
    const sessionEmail = resolveSessionAccountEmail();
    const formEmail = String(ticket.userEmail || '')
      .toLowerCase()
      .trim();
    const payload = {
      ...ticket,
      userEmail: sessionEmail || formEmail,
    };
    const response = await authenticatedFetch('/api/support-tickets', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
    const parsed = await handleApiResponse<{ ticket?: any }>(response);
    if (!parsed.success || !parsed.data?.ticket) {
      throw new Error(parsed.reason || parsed.error || 'Failed to create support ticket');
    }
    return normalizeTicket(parsed.data.ticket);
  } catch (error) {
    console.error('Failed to create support ticket in API:', error);
    return null;
  }
};

export const updateSupportTicketInSupabase = async (
  ticket: SupportTicket,
  opts?: { reply?: string }
): Promise<boolean> => {
  try {
    // Never resend the original ticket.message — the server treats `message`/`reply` as a new reply.
    const body: Record<string, unknown> = {
      status: ticket.status,
      subject: ticket.subject,
      replies: ticket.replies,
    };
    if (opts?.reply?.trim()) body.reply = opts.reply.trim();

    const response = await authenticatedFetch(
      `/api/support-tickets?id=${encodeURIComponent(String(ticket.id))}`,
      {
        method: 'PUT',
        body: JSON.stringify(body),
      }
    );
    const parsed = await handleApiResponse(response);
    return parsed.success;
  } catch (error) {
    console.error('Failed to update support ticket in API:', error);
    return false;
  }
};
