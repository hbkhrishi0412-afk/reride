import { logInfo } from '../utils/logger.js';
import { getSupabaseAdminClient } from '../lib/supabase-admin.js';
import { resolveSupabaseClient } from '../lib/resolveSupabaseClient.js';
import { emailToKey } from './supabase-user-service.js';

type SupabaseDb = ReturnType<typeof getSupabaseAdminClient>;

/** Resolve app-facing email or id string to `users.id` for FK columns. */
async function resolveUserTableId(
  supabase: SupabaseDb,
  input: string | null | undefined
): Promise<string | null> {
  const t = typeof input === 'string' ? input.toLowerCase().trim() : '';
  if (!t) {
    return null;
  }

  const { data: byEmail } = await supabase.from('users').select('id').eq('email', t).maybeSingle();
  if (byEmail?.id) {
    return String(byEmail.id);
  }

  const { data: byId } = await supabase.from('users').select('id').eq('id', t).maybeSingle();
  if (byId?.id) {
    return String(byId.id);
  }

  const key = emailToKey(t);
  if (key !== t) {
    const { data: byKey } = await supabase.from('users').select('id').eq('id', key).maybeSingle();
    if (byKey?.id) {
      return String(byKey.id);
    }
  }

  return null;
}

/** Distinct values to match `conversations.customer_id` / `seller_id` (legacy rows may use email or key). */
async function participantIdQueryValues(
  supabase: SupabaseDb,
  input: string | null | undefined
): Promise<string[]> {
  const t = typeof input === 'string' ? input.toLowerCase().trim() : '';
  if (!t) {
    return [];
  }
  const resolved = await resolveUserTableId(supabase, input);
  const key = emailToKey(t);
  return [...new Set([resolved, t, key].filter(Boolean) as string[])];
}

/**
 * Delivery states like `sending` are client-only (Socket.io acks). In production there is no socket,
 * but we were persisting `sending` — realtime merge prefers the server row, so messages stayed on the clock forever.
 */
export function sanitizePersistedChatMessage<T extends { status?: string }>(m: T): T {
  if (m?.status !== 'sending') {
    return m;
  }
  const { status: _s, ...rest } = m;
  return rest as T;
}

export function sanitizePersistedChatMessages<T extends { status?: string }>(
  messages: T[] | undefined
): T[] {
  if (!Array.isArray(messages)) {
    return [];
  }
  return messages.map(sanitizePersistedChatMessage);
}

/** Map stored user ids back to emails for API/UI (auth compares emails). */
async function hydrateConversationRows(supabase: SupabaseDb, rows: any[]): Promise<Conversation[]> {
  if (!rows?.length) {
    return [];
  }

  const ids = new Set<string>();
  for (const r of rows) {
    if (r.customer_id != null && r.customer_id !== '') {
      ids.add(String(r.customer_id));
    }
    if (r.seller_id != null && r.seller_id !== '') {
      ids.add(String(r.seller_id));
    }
  }

  const idList = [...ids];
  const emailById = new Map<string, string>();
  // Browser client uses anon key + RLS; batch user reads often fail. Server (admin) hydrates reliably.
  if (idList.length > 0 && isServerSide) {
    try {
      const { data: users, error } = await supabase
        .from('users')
        .select('id,email')
        .in('id', idList);
      if (!error && users) {
        for (const u of users) {
          if (u?.id && u?.email) {
            emailById.set(String(u.id), String(u.email).toLowerCase().trim());
          }
        }
      }
    } catch {
      // Network — fall back to raw ids in row
    }
  }

  return rows.map(r => {
    const base = supabaseRowToConversation(r);
    const cEmail = r.customer_id != null ? emailById.get(String(r.customer_id)) : undefined;
    const sEmail = r.seller_id != null ? emailById.get(String(r.seller_id)) : undefined;
    return {
      ...base,
      customerId: cEmail ?? base.customerId,
      sellerId: sEmail ?? base.sellerId,
    };
  });
}

function newConversationDbId(): string {
  const c = globalThis.crypto;
  if (c && typeof c.randomUUID === 'function') {
    return c.randomUUID();
  }
  throw new Error('crypto.randomUUID is not available in this environment');
}

/** True if value is a UUID-shaped string (avoids invalid uuid casts on Postgres uuid columns). */
export function isConversationUuid(value: string): boolean {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value.trim());
}

export interface ChatMessage {
  id: number;
  sender: 'user' | 'seller' | 'system';
  text: string;
  timestamp: string;
  isRead: boolean;
  /** Client-only; never rely on this field from persisted rows (see sanitizePersistedChatMessage). */
  status?: 'sending' | 'sent' | 'delivered' | 'read' | 'failed';
  type?: 'text' | 'test_drive_request' | 'offer' | 'image' | 'voice';
  payload?: {
    date?: string;
    time?: string;
    offerPrice?: number;
    counterPrice?: number;
    price?: number;
    message?: string;
    imageUrl?: string;
    audioUrl?: string;
    durationSeconds?: number;
    status?: 'pending' | 'accepted' | 'rejected' | 'countered' | 'confirmed';
  };
}

export interface Conversation {
  id: string;
  customerId: string;
  customerName: string;
  sellerId: string;
  sellerName?: string;
  vehicleId: number;
  vehicleName: string;
  vehiclePrice?: number;
  messages: ChatMessage[];
  lastMessage?: string;
  lastMessageAt: string;
  isReadBySeller: boolean;
  isReadByCustomer: boolean;
  isFlagged?: boolean;
  flagReason?: string;
  flaggedAt?: string;
  /** ISO: customer cleared their view of history (messages still stored for the other party). */
  customerHistoryClearedAt?: string;
  /** ISO: seller cleared their view of history. */
  sellerHistoryClearedAt?: string;
  /** ISO: customer archived/hid thread from inbox (deal history preserved). */
  customerArchivedAt?: string;
  /** ISO: seller archived/hid thread from inbox (deal history preserved). */
  sellerArchivedAt?: string;
  /** Server-enriched when listing inbox (not stored on row). */
  hasDeal?: boolean;
  createdAt?: string;
  updatedAt?: string;
}

/** Keep inbox payloads bounded — full history loads when a thread is opened/synced. */
function capConversationMessagesForInbox(conv: Conversation, maxMessages = 5): Conversation {
  const messages = conv.messages || [];
  if (messages.length <= maxMessages) return conv;
  return { ...conv, messages: messages.slice(-maxMessages) };
}

function messageRowToChatMessage(row: any): ChatMessage {
  return sanitizePersistedChatMessage({
    id: Number(row.id),
    sender: (row.sender || 'user') as ChatMessage['sender'],
    text: row.text || '',
    timestamp: row.created_at || new Date().toISOString(),
    isRead: !!row.is_read,
    type: (row.message_type || 'text') as ChatMessage['type'],
    payload: row.payload && typeof row.payload === 'object' ? row.payload : undefined,
  } as ChatMessage);
}

/** Prefer normalized `messages` table when rows exist for this conversation. */
async function loadMessagesFromTable(
  supabase: SupabaseDb,
  conversationId: string
): Promise<ChatMessage[] | null> {
  if (!isConversationUuid(conversationId)) return null;
  try {
    const { data, error } = await supabase
      .from('messages')
      .select('id, conversation_id, sender, text, message_type, payload, is_read, created_at')
      .eq('conversation_id', conversationId)
      .order('created_at', { ascending: true });
    if (error || !data || data.length === 0) return null;
    return data.map(messageRowToChatMessage);
  } catch {
    return null;
  }
}

/** Dual-write new chat rows into `messages` (idempotent upsert). */
async function upsertMessageRow(
  supabase: SupabaseDb,
  conversationId: string,
  message: ChatMessage
): Promise<void> {
  if (!isConversationUuid(conversationId)) return;
  const id = Number(message.id);
  if (!Number.isFinite(id)) return;
  try {
    await supabase.from('messages').upsert(
      {
        id,
        conversation_id: conversationId,
        sender: message.sender,
        text: message.text || '',
        message_type: message.type || 'text',
        payload: message.payload || null,
        is_read: !!message.isRead,
        created_at: message.timestamp || new Date().toISOString(),
      },
      // Client-supplied ids must never overwrite an existing row (possibly in another conversation).
      { onConflict: 'id', ignoreDuplicates: true }
    );
  } catch (err) {
    console.warn('messages upsert skipped:', err);
  }
}

// Detect if we're in a server context (serverless function)
const isServerSide = typeof window === 'undefined';

// Helper to convert Supabase row to Conversation type
export function supabaseRowToConversation(row: any): Conversation {
  const meta = row.metadata && typeof row.metadata === 'object' ? row.metadata : {};
  return {
    id: row.id,
    customerId: row.customer_id || '',
    customerName: row.customer_name || '',
    sellerId: row.seller_id || '',
    sellerName: row.seller_name || undefined,
    vehicleId: row.vehicle_id != null ? Number(row.vehicle_id) : 0,
    vehicleName: row.vehicle_name || '',
    vehiclePrice: row.vehicle_price ? Number(row.vehicle_price) : undefined,
    messages: sanitizePersistedChatMessages((meta.messages || []) as ChatMessage[]),
    lastMessage: row.last_message || undefined,
    lastMessageAt: row.last_message_at || row.lastMessageAt || new Date().toISOString(),
    isReadBySeller: row.is_read_by_seller || false,
    isReadByCustomer: row.is_read_by_customer !== undefined ? row.is_read_by_customer : true,
    isFlagged: row.is_flagged || false,
    flagReason: row.flag_reason || undefined,
    flaggedAt: row.flagged_at || undefined,
    customerHistoryClearedAt:
      typeof meta.customer_history_cleared_at === 'string'
        ? meta.customer_history_cleared_at
        : undefined,
    sellerHistoryClearedAt:
      typeof meta.seller_history_cleared_at === 'string'
        ? meta.seller_history_cleared_at
        : undefined,
    customerArchivedAt:
      typeof meta.customer_archived_at === 'string' ? meta.customer_archived_at : undefined,
    sellerArchivedAt:
      typeof meta.seller_archived_at === 'string' ? meta.seller_archived_at : undefined,
    createdAt: row.created_at || new Date().toISOString(),
    updatedAt: row.updated_at || new Date().toISOString(),
  };
}

// Helper to convert Conversation type to Supabase row
// isUpdate: if true, don't set created_at (preserve original), always set updated_at
function conversationToSupabaseRow(
  conversation: Partial<Conversation>,
  isUpdate: boolean = false
): any {
  // CRITICAL: Normalize sellerId and customerId before saving to ensure consistent matching
  const normalizedSellerId = conversation.sellerId
    ? conversation.sellerId.toLowerCase().trim()
    : null;
  const normalizedCustomerId = conversation.customerId
    ? conversation.customerId.toLowerCase().trim()
    : null;

  const row: any = {
    id: conversation.id,
    customer_id: normalizedCustomerId,
    seller_id: normalizedSellerId,
    vehicle_id: conversation.vehicleId?.toString() || null,
    customer_name: conversation.customerName || null,
    seller_name: conversation.sellerName || null,
    vehicle_name: conversation.vehicleName || null,
    vehicle_price: conversation.vehiclePrice || null,
    last_message: conversation.lastMessage || null,
    last_message_at: conversation.lastMessageAt || null,
    is_read_by_seller:
      conversation.isReadBySeller !== undefined ? conversation.isReadBySeller : false,
    is_read_by_customer:
      conversation.isReadByCustomer !== undefined ? conversation.isReadByCustomer : true,
    is_flagged: conversation.isFlagged || false,
    flag_reason: conversation.flagReason || null,
    flagged_at: conversation.flaggedAt || null,
  };

  // Only set created_at on create, not on update (preserve original timestamp)
  if (!isUpdate) {
    row.created_at = conversation.createdAt || new Date().toISOString();
  }

  // Always set updated_at to current time on updates, or use provided value
  if (isUpdate) {
    row.updated_at = new Date().toISOString();
  } else {
    row.updated_at = conversation.updatedAt || new Date().toISOString();
  }

  const needsMeta =
    conversation.messages !== undefined ||
    conversation.customerHistoryClearedAt !== undefined ||
    conversation.sellerHistoryClearedAt !== undefined ||
    conversation.customerArchivedAt !== undefined ||
    conversation.sellerArchivedAt !== undefined;
  if (needsMeta) {
    row.metadata = {} as Record<string, unknown>;
    if (conversation.messages !== undefined) {
      (row.metadata as Record<string, unknown>).messages = Array.isArray(conversation.messages)
        ? conversation.messages
        : [];
    }
    if (conversation.customerHistoryClearedAt !== undefined) {
      (row.metadata as Record<string, unknown>).customer_history_cleared_at =
        conversation.customerHistoryClearedAt ?? null;
    }
    if (conversation.sellerHistoryClearedAt !== undefined) {
      (row.metadata as Record<string, unknown>).seller_history_cleared_at =
        conversation.sellerHistoryClearedAt ?? null;
    }
    if (conversation.customerArchivedAt !== undefined) {
      (row.metadata as Record<string, unknown>).customer_archived_at =
        conversation.customerArchivedAt ?? null;
    }
    if (conversation.sellerArchivedAt !== undefined) {
      (row.metadata as Record<string, unknown>).seller_archived_at =
        conversation.sellerArchivedAt ?? null;
    }
  }

  return row;
}

// Conversation service for Supabase
export const supabaseConversationService = {
  // Create a new conversation
  async create(conversationData: Conversation): Promise<Conversation> {
    const clientProvidedId = conversationData.id?.trim() || '';
    const dbId = newConversationDbId();

    const supabase = await resolveSupabaseClient();

    const customerFk = await resolveUserTableId(supabase, conversationData.customerId);
    const sellerFk = await resolveUserTableId(supabase, conversationData.sellerId);
    if (!customerFk) {
      throw new Error(
        'Cannot create conversation: customer is not registered. Ask them to sign up or complete login.'
      );
    }
    if (!sellerFk) {
      throw new Error('Cannot create conversation: seller account was not found in users.');
    }

    const row = conversationToSupabaseRow(
      { ...conversationData, id: dbId, customerId: customerFk, sellerId: sellerFk },
      false
    ); // false = create operation

    // Client uses stable string ids (e.g. conv_*); DB often uses uuid — keep alias for lookups.
    row.metadata = {
      ...(row.metadata && typeof row.metadata === 'object' ? row.metadata : {}),
      messages: Array.isArray(row.metadata?.messages) ? row.metadata.messages : [],
    };
    if (clientProvidedId && clientProvidedId !== dbId) {
      (row.metadata as Record<string, unknown>).client_conversation_id = clientProvidedId;
    }

    const { data, error } = await supabase.from('conversations').insert(row).select().single();

    if (error) {
      // Check for connection/network errors
      if (
        error.message.includes('fetch') ||
        error.message.includes('network') ||
        error.message.includes('ECONNREFUSED') ||
        error.message.includes('ENOTFOUND')
      ) {
        throw new Error(
          `Supabase connection failed: ${error.message}. Please check your network connection and Supabase configuration.`
        );
      }
      // Check for duplicate key errors
      if (
        error.code === '23505' ||
        error.message.includes('duplicate') ||
        error.message.includes('unique')
      ) {
        throw new Error(`Conversation already exists: ${dbId}`);
      }
      throw new Error(`Failed to create conversation: ${error.message}`);
    }

    if (!data) {
      throw new Error(`Failed to create conversation: No data returned from insert operation.`);
    }

    const [hydrated] = await hydrateConversationRows(supabase, [data]);
    return hydrated;
  },

  // Find conversation by ID
  async findById(id: string): Promise<Conversation | null> {
    const supabase = await resolveSupabaseClient();
    const trimmed = id.trim();

    if (isConversationUuid(trimmed)) {
      const { data, error } = await supabase
        .from('conversations')
        .select('*')
        .eq('id', trimmed)
        .single();

      if (error) {
        if (error.code === 'PGRST116') {
          return null;
        }
        if (
          error.message.includes('fetch') ||
          error.message.includes('network') ||
          error.message.includes('ECONNREFUSED') ||
          error.message.includes('ENOTFOUND')
        ) {
          throw new Error(
            `Supabase connection failed: ${error.message}. Please check your network connection and Supabase configuration.`
          );
        }
        console.error('Error fetching conversation:', error.message);
        return null;
      }

      if (!data) {
        return null;
      }

      const [hydrated] = await hydrateConversationRows(supabase, [data]);
      if (!hydrated) return null;
      const fromTable = await loadMessagesFromTable(supabase, hydrated.id);
      if (fromTable) {
        hydrated.messages = fromTable;
      }
      return hydrated;
    }

    // Non-uuid ids (conv_*, legacy composite keys) — resolve via metadata alias
    const { data: aliasRows, error: aliasError } = await supabase
      .from('conversations')
      .select('*')
      .contains('metadata', { client_conversation_id: trimmed })
      .limit(1);

    if (aliasError) {
      if (
        aliasError.message.includes('fetch') ||
        aliasError.message.includes('network') ||
        aliasError.message.includes('ECONNREFUSED') ||
        aliasError.message.includes('ENOTFOUND')
      ) {
        throw new Error(
          `Supabase connection failed: ${aliasError.message}. Please check your network connection and Supabase configuration.`
        );
      }
      console.error('Error fetching conversation:', aliasError.message);
      return null;
    }

    const row = aliasRows?.[0];
    if (!row) {
      return null;
    }

    const [hydrated] = await hydrateConversationRows(supabase, [row]);
    if (!hydrated) return null;
    const fromTable = await loadMessagesFromTable(supabase, hydrated.id);
    if (fromTable) {
      hydrated.messages = fromTable;
    }
    return hydrated;
  },

  // Get all conversations (used by admin; limit to avoid slow loads)
  async findAll(limitCount: number = 1000): Promise<Conversation[]> {
    const supabase = await resolveSupabaseClient();

    const { data, error } = await supabase
      .from('conversations')
      .select('*')
      .order('last_message_at', { ascending: false })
      .limit(Math.max(1, Math.min(limitCount, 5000)));

    if (error) {
      // Check for connection/network errors
      if (
        error.message.includes('fetch') ||
        error.message.includes('network') ||
        error.message.includes('ECONNREFUSED') ||
        error.message.includes('ENOTFOUND')
      ) {
        throw new Error(
          `Supabase connection failed: ${error.message}. Please check your network connection and Supabase configuration.`
        );
      }
      throw new Error(`Failed to fetch conversations: ${error.message}`);
    }

    return hydrateConversationRows(supabase, data || []);
  },

  // Update conversation
  async update(id: string, updates: Partial<Conversation>): Promise<void> {
    const supabase = await resolveSupabaseClient();

    let canonicalId = id.trim();
    if (!isConversationUuid(canonicalId)) {
      const resolved = await this.findById(canonicalId);
      if (!resolved) {
        throw new Error(`Conversation not found: ${id}`);
      }
      canonicalId = resolved.id;
    }

    // Load full row — partial updates (e.g. addMessage) must merge with existing data.
    // conversationToSupabaseRow() defaults missing fields to null/false; writing that row would
    // wipe seller_id/customer_id and break seller inbox + notifications.
    const { data: existingRow, error: fetchError } = await supabase
      .from('conversations')
      .select('*')
      .eq('id', canonicalId)
      .single();

    // Check if conversation exists
    if (fetchError) {
      if (fetchError.code === 'PGRST116') {
        // Conversation not found
        throw new Error(`Conversation not found: ${canonicalId}`);
      }
      // Other errors (connection issues, etc.)
      throw new Error(`Failed to fetch existing conversation: ${fetchError.message}`);
    }

    if (!existingRow) {
      throw new Error(`Conversation not found: ${canonicalId}`);
    }

    const [existingHydrated] = await hydrateConversationRows(supabase, [existingRow]);
    const existingConv = existingHydrated ?? supabaseRowToConversation(existingRow);
    const merged: Conversation = {
      ...existingConv,
      ...updates,
      id: canonicalId,
      messages:
        updates.messages !== undefined
          ? Array.isArray(updates.messages)
            ? updates.messages
            : []
          : existingConv.messages,
    };

    const customerFk = await resolveUserTableId(supabase, merged.customerId);
    const sellerFk = await resolveUserTableId(supabase, merged.sellerId);
    const mergedForDb: Conversation = {
      ...merged,
      customerId: customerFk ?? merged.customerId,
      sellerId: sellerFk ?? merged.sellerId,
    };
    if (!customerFk || !sellerFk) {
      throw new Error(
        `Cannot update conversation: ${!customerFk ? 'customer' : 'seller'} could not be resolved to a users row (FK).`
      );
    }

    // Convert merged conversation to row format (isUpdate=true to preserve created_at and set updated_at)
    const row = conversationToSupabaseRow(mergedForDb, true); // true = update operation

    // Remove id from updates (don't update the id field)
    delete row.id;

    // Remove created_at from updates (preserve original creation timestamp)
    delete row.created_at;

    // Preserve extra metadata keys not modeled on Conversation (e.g. future fields)
    const existingMeta = (existingRow as { metadata?: Record<string, unknown> }).metadata || {};
    row.metadata = {
      ...existingMeta,
      ...(row.metadata || {}),
      messages: merged.messages,
    };
    const clientAlias =
      updates.id && !isConversationUuid(String(updates.id)) ? String(updates.id).trim() : '';
    if (clientAlias && clientAlias !== canonicalId) {
      (row.metadata as Record<string, unknown>).client_conversation_id = clientAlias;
    }

    // Always ensure messages array exists (even if empty)
    if (row.metadata && !row.metadata.messages) {
      row.metadata.messages = [];
    }

    // Only include metadata if it has at least the messages field
    if (row.metadata && (!row.metadata.messages || Object.keys(row.metadata).length === 0)) {
      // If metadata is empty or has no messages, ensure messages array exists
      row.metadata.messages = row.metadata.messages || [];
    }

    // Update and verify that rows were actually updated
    const { error, data: updateData } = await supabase
      .from('conversations')
      .update(row)
      .eq('id', canonicalId)
      .select();

    if (error) {
      // Check for connection/network errors
      if (
        error.message.includes('fetch') ||
        error.message.includes('network') ||
        error.message.includes('ECONNREFUSED') ||
        error.message.includes('ENOTFOUND')
      ) {
        throw new Error(
          `Supabase connection failed: ${error.message}. Please check your network connection and Supabase configuration.`
        );
      }
      throw new Error(`Failed to update conversation: ${error.message}`);
    }

    // Verify that the update actually affected a row
    if (!updateData || updateData.length === 0) {
      throw new Error(
        `Conversation update failed: No rows were updated. Conversation may not exist or identifier mismatch.`
      );
    }
  },

  // Delete conversation
  async delete(id: string): Promise<void> {
    const supabase = await resolveSupabaseClient();

    let canonicalId = id.trim();
    if (!isConversationUuid(canonicalId)) {
      const resolved = await this.findById(canonicalId);
      if (!resolved) {
        throw new Error(`Conversation delete failed: Conversation not found.`);
      }
      canonicalId = resolved.id;
    }

    const { error, data: deleteData } = await supabase
      .from('conversations')
      .delete()
      .eq('id', canonicalId)
      .select();

    if (error) {
      // Check for connection/network errors
      if (
        error.message.includes('fetch') ||
        error.message.includes('network') ||
        error.message.includes('ECONNREFUSED') ||
        error.message.includes('ENOTFOUND')
      ) {
        throw new Error(
          `Supabase connection failed: ${error.message}. Please check your network connection and Supabase configuration.`
        );
      }
      throw new Error(`Failed to delete conversation: ${error.message}`);
    }

    // Verify that the delete actually affected a row
    if (!deleteData || deleteData.length === 0) {
      throw new Error(
        `Conversation delete failed: No rows were deleted. Conversation may not exist.`
      );
    }
  },

  // Find conversations by customer ID
  async findByCustomerId(customerId: string): Promise<Conversation[]> {
    const supabase = await resolveSupabaseClient();

    const variants = await participantIdQueryValues(supabase, customerId);
    if (variants.length === 0) {
      return [];
    }

    const { data, error } = await supabase
      .from('conversations')
      .select('*')
      .in('customer_id', variants);

    if (error) {
      if (
        error.message.includes('fetch') ||
        error.message.includes('network') ||
        error.message.includes('ECONNREFUSED') ||
        error.message.includes('ENOTFOUND')
      ) {
        throw new Error(
          `Supabase connection failed: ${error.message}. Please check your network connection and Supabase configuration.`
        );
      }
      throw new Error(`Failed to fetch conversations by customer: ${error.message}`);
    }

    const hydrated = await hydrateConversationRows(supabase, data || []);
    return hydrated.map(conv =>
      capConversationMessagesForInbox({
        ...conv,
        sellerId: conv.sellerId ? conv.sellerId.toLowerCase().trim() : conv.sellerId,
        customerId: conv.customerId ? conv.customerId.toLowerCase().trim() : conv.customerId,
      })
    );
  },

  // Find conversations by seller ID
  async findBySellerId(sellerId: string): Promise<Conversation[]> {
    const supabase = await resolveSupabaseClient();

    // CRITICAL: Normalize sellerId for case-insensitive matching
    const normalizedSellerId = sellerId ? sellerId.toLowerCase().trim() : '';

    if (process.env.NODE_ENV === 'development') {
      logInfo('🔍 findBySellerId called:', {
        originalSellerId: sellerId,
        normalizedSellerId,
        isServerSide,
      });
    }

    const variants = await participantIdQueryValues(supabase, sellerId);
    let data: any[] | null = null;
    let error: any = null;

    if (variants.length > 0) {
      const res = await supabase.from('conversations').select('*').in('seller_id', variants);
      data = res.data;
      error = res.error;
    }

    if (process.env.NODE_ENV === 'development') {
      logInfo('🔍 Supabase query result (seller variants):', {
        found: data?.length || 0,
        error: error?.message,
        variants,
        sampleSellerIds: data?.slice(0, 3).map((row: any) => row.seller_id),
      });
    }

    if (error) {
      // Check for connection/network errors
      if (
        error.message.includes('fetch') ||
        error.message.includes('network') ||
        error.message.includes('ECONNREFUSED') ||
        error.message.includes('ENOTFOUND')
      ) {
        throw new Error(
          `Supabase connection failed: ${error.message}. Please check your network connection and Supabase configuration.`
        );
      }
      throw new Error(`Failed to fetch conversations by seller: ${error.message}`);
    }

    const hydrated = await hydrateConversationRows(supabase, data || []);
    return hydrated.map(conv =>
      capConversationMessagesForInbox({
        ...conv,
        sellerId: conv.sellerId ? conv.sellerId.toLowerCase().trim() : conv.sellerId,
        customerId: conv.customerId ? conv.customerId.toLowerCase().trim() : conv.customerId,
      })
    );
  },

  // Find conversation by vehicle ID and customer ID
  async findByVehicleAndCustomer(
    vehicleId: number | string,
    customerId: string
  ): Promise<Conversation | null> {
    const supabase = await resolveSupabaseClient();
    const variants = await participantIdQueryValues(supabase, customerId);
    if (variants.length === 0) {
      return null;
    }

    const { data: rows, error } = await supabase
      .from('conversations')
      .select('*')
      .eq('vehicle_id', String(vehicleId))
      .in('customer_id', variants)
      .limit(1);

    if (error) {
      if (
        error.message.includes('fetch') ||
        error.message.includes('network') ||
        error.message.includes('ECONNREFUSED') ||
        error.message.includes('ENOTFOUND')
      ) {
        throw new Error(
          `Supabase connection failed: ${error.message}. Please check your network connection and Supabase configuration.`
        );
      }
      console.error('Error fetching conversation by vehicle and customer:', error.message);
      return null;
    }

    const row = rows?.[0];
    if (!row) {
      return null;
    }

    const [hydrated] = await hydrateConversationRows(supabase, [row]);
    return hydrated ?? null;
  },

  async markMessagesRead(conversationId: string, messageIds: (number | string)[]): Promise<void> {
    if (!messageIds.length) return;
    const conversation = await this.findById(String(conversationId));
    if (!conversation) {
      throw new Error(`Conversation not found: ${conversationId}`);
    }
    const idSet = new Set(messageIds.map(id => String(id)));
    const updatedMessages = (conversation.messages || []).map(m =>
      idSet.has(String(m.id)) ? { ...m, isRead: true } : m
    );
    await this.update(conversation.id, { messages: updatedMessages });
  },

  /**
   * Clear chat history for one participant only. Messages stay in DB for the other party.
   */
  async clearHistoryForParticipant(
    conversationId: string,
    role: 'customer' | 'seller'
  ): Promise<void> {
    const conversation = await this.findById(String(conversationId));
    if (!conversation) {
      throw new Error(`Conversation not found: ${conversationId}`);
    }
    const now = new Date().toISOString();
    const patch: Partial<Conversation> =
      role === 'customer' ? { customerHistoryClearedAt: now } : { sellerHistoryClearedAt: now };
    await this.update(conversation.id, patch);
  },

  /**
   * Archive or unarchive a thread for one participant. Messages and deal history stay intact.
   */
  async setArchivedForParticipant(
    conversationId: string,
    role: 'customer' | 'seller',
    archived: boolean
  ): Promise<void> {
    const conversation = await this.findById(String(conversationId));
    if (!conversation) {
      throw new Error(`Conversation not found: ${conversationId}`);
    }
    const now = archived ? new Date().toISOString() : undefined;
    const patch: Partial<Conversation> =
      role === 'customer' ? { customerArchivedAt: now } : { sellerArchivedAt: now };
    await this.update(conversation.id, patch);
  },

  // Add message to conversation
  async addMessage(conversationId: string, message: ChatMessage): Promise<void> {
    logInfo('💾 Supabase: Adding message to conversation:', {
      conversationId,
      messageId: message.id,
    });

    const conversation = await this.findById(conversationId);
    if (!conversation) {
      console.error('❌ Supabase: Conversation not found:', conversationId);
      throw new Error(`Conversation not found: ${conversationId}`);
    }

    const sanitized = sanitizePersistedChatMessage(message);
    const readPatch: Partial<Conversation> = {};
    if (message.sender === 'seller') {
      readPatch.isReadBySeller = true;
      readPatch.isReadByCustomer = false;
    } else if (message.sender === 'user') {
      readPatch.isReadBySeller = false;
      readPatch.isReadByCustomer = true;
    }

    try {
      const supabase = await resolveSupabaseClient();
      // Prefer append-only messages table (avoids concurrent RMW drops).
      await upsertMessageRow(supabase, conversation.id, sanitized);

      const patch: Partial<Conversation> = {
        lastMessageAt: message.timestamp,
        lastMessage: message.text,
        ...readPatch,
      };

      // Legacy non-UUID conversations cannot use the messages table — keep array dual-write.
      if (!isConversationUuid(conversation.id)) {
        patch.messages = [...(conversation.messages || []), sanitized];
      }

      await this.update(conversation.id, patch);
      logInfo('✅ Supabase: Message added successfully');
    } catch (error) {
      console.error('❌ Supabase: Error updating conversation:', {
        conversationId,
        messageId: message.id,
        error: error instanceof Error ? error.message : 'Unknown error',
      });
      throw error;
    }
  },
};
