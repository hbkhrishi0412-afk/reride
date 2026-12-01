import { logInfo } from '../utils/logger.js';
import type { ChatMessage, Conversation } from '../types.js';
import { queueRequest } from '../utils/requestQueue.js';
import { authenticatedFetch, handleApiResponse } from '../utils/authenticatedFetch.js';

/** Mark specific messages as read (persists to Supabase). */
export async function patchConversationMarkRead(
  conversationId: string,
  messageIds: (number | string)[]
): Promise<{ success: boolean; data?: Conversation; error?: string }> {
  try {
    if (!messageIds.length) {
      return { success: true };
    }
    const response = await authenticatedFetch('/api/conversations', {
      method: 'PATCH',
      body: JSON.stringify({ conversationId, markReadMessageIds: messageIds }),
    });
    const result = await handleApiResponse<{
      data?: Conversation;
      reason?: string;
      error?: string;
    }>(response);
    if (!result.success) {
      return {
        success: false,
        error: result.reason || result.error || 'Failed to mark messages read',
      };
    }
    return { success: true, data: result.data?.data };
  } catch (error) {
    console.error('patchConversationMarkRead error:', error);
    return { success: false, error: error instanceof Error ? error.message : 'Unknown error' };
  }
}

/** Explicitly set thread-level read state for one participant. */
export async function patchConversationSetThreadReadState(
  conversationId: string,
  readerRole: 'customer' | 'seller',
  isRead: boolean
): Promise<{ success: boolean; data?: Conversation; error?: string }> {
  try {
    const response = await authenticatedFetch('/api/conversations', {
      method: 'PATCH',
      body: JSON.stringify({
        conversationId,
        threadReadBy: readerRole,
        threadReadState: Boolean(isRead),
      }),
    });
    const result = await handleApiResponse<{
      data?: Conversation;
      reason?: string;
      error?: string;
    }>(response);
    if (!result.success) {
      return {
        success: false,
        error: result.reason || result.error || 'Failed to update read state',
      };
    }
    return { success: true, data: result.data?.data };
  } catch (error) {
    console.error('patchConversationSetThreadReadState error:', error);
    return { success: false, error: error instanceof Error ? error.message : 'Unknown error' };
  }
}

/** Clear all messages in a thread without deleting the conversation row. */
export async function patchConversationClearMessages(
  conversationId: string
): Promise<{ success: boolean; data?: Conversation; error?: string }> {
  try {
    const response = await authenticatedFetch('/api/conversations', {
      method: 'PATCH',
      body: JSON.stringify({ conversationId, clearMessages: true }),
    });
    const result = await handleApiResponse<{
      data?: Conversation;
      reason?: string;
      error?: string;
    }>(response);
    if (!result.success) {
      return { success: false, error: result.reason || result.error || 'Failed to clear chat' };
    }
    return { success: true, data: result.data?.data };
  } catch (error) {
    console.error('patchConversationClearMessages error:', error);
    return { success: false, error: error instanceof Error ? error.message : 'Unknown error' };
  }
}

/** Permanently delete a conversation (participant or admin, via API). Blocked when a deal exists. */
export async function deleteConversationById(
  conversationId: string
): Promise<{ success: boolean; error?: string; action?: string; reason?: string }> {
  const id = String(conversationId || '').trim();
  if (!id) {
    return { success: false, error: 'conversationId required' };
  }
  try {
    const response = await authenticatedFetch(
      `/api/conversations?conversationId=${encodeURIComponent(id)}`,
      { method: 'DELETE' }
    );
    const contentType = response.headers.get('content-type');
    if (contentType?.includes('application/json')) {
      const body = await response.json();
      if (!response.ok || body.success === false) {
        return {
          success: false,
          error:
            body.reason ||
            body.message ||
            body.error ||
            `Failed to delete (HTTP ${response.status})`,
          action: body.action,
          reason: body.reason,
        };
      }
      return { success: true };
    }
    if (!response.ok) {
      return { success: false, error: `Failed to delete (HTTP ${response.status})` };
    }
    return { success: true };
  } catch (error) {
    console.error('deleteConversationById error:', error);
    return { success: false, error: error instanceof Error ? error.message : 'Unknown error' };
  }
}

/** Archive or unarchive a conversation for the current participant (hides from inbox, preserves deal history). */
export async function patchConversationArchive(
  conversationId: string,
  archived: boolean
): Promise<{ success: boolean; data?: Conversation; error?: string }> {
  try {
    const response = await authenticatedFetch('/api/conversations', {
      method: 'PATCH',
      body: JSON.stringify({ conversationId, archive: archived }),
    });
    const result = await handleApiResponse<{
      data?: Conversation;
      reason?: string;
      error?: string;
    }>(response);
    if (!result.success) {
      return {
        success: false,
        error: result.reason || result.error || 'Failed to archive conversation',
      };
    }
    return { success: true, data: result.data?.data };
  } catch (error) {
    console.error('patchConversationArchive error:', error);
    return { success: false, error: error instanceof Error ? error.message : 'Unknown error' };
  }
}

/**
 * Save conversation to Supabase
 */
export async function saveConversationToSupabase(
  conversation: Conversation
): Promise<{ success: boolean; data?: Conversation; error?: string }> {
  try {
    const response = await authenticatedFetch('/api/conversations', {
      method: 'POST',
      body: JSON.stringify(conversation),
    });

    const result = await handleApiResponse<{
      data?: Conversation;
      reason?: string;
      error?: string;
    }>(response);
    if (!result.success) {
      return {
        success: false,
        error: result.reason || result.error || 'Failed to save conversation',
      };
    }
    return { success: true, data: result.data?.data };
  } catch (error) {
    console.error('Error saving conversation to Supabase:', error);
    return { success: false, error: error instanceof Error ? error.message : 'Unknown error' };
  }
}

/**
 * Add message to conversation in Supabase
 */
export async function addMessageToConversation(
  conversationId: string,
  message: any
): Promise<{ success: boolean; data?: Conversation; error?: string }> {
  try {
    logInfo('📡 Calling API to save message:', {
      url: `/api/conversations`,
      conversationId,
      messageId: message?.id,
      method: 'PUT',
    });

    const response = await authenticatedFetch('/api/conversations', {
      method: 'PUT',
      body: JSON.stringify({ conversationId, message }),
    });

    logInfo('📡 API response status:', response.status, response.statusText);

    const result = await handleApiResponse<{
      data?: Conversation;
      reason?: string;
      error?: string;
    }>(response);
    if (!result.success) {
      const errorMessage =
        result.reason || result.error || `HTTP ${response.status}: ${response.statusText}`;
      console.error('❌ API error response:', {
        status: response.status,
        statusText: response.statusText,
        error: errorMessage,
        conversationId,
        messageId: message?.id,
      });
      return { success: false, error: errorMessage };
    }

    logInfo('✅ API success response:', { conversationId, hasData: !!result.data?.data });
    return { success: true, data: result.data?.data };
  } catch (error) {
    console.error('❌ Network error adding message to conversation:', {
      error: error instanceof Error ? error.message : 'Unknown error',
      errorType: error instanceof TypeError ? 'NetworkError' : 'Unknown',
      conversationId,
      messageId: message?.id,
    });
    return { success: false, error: error instanceof Error ? error.message : 'Unknown error' };
  }
}

/**
 * Get conversations from Supabase
 */
/**
 * Fetch one conversation by id (authenticated). Bypasses the global request queue so open-chat polling stays snappy.
 */
export async function getConversationByIdFromSupabase(
  conversationId: string
): Promise<{ success: boolean; data?: Conversation; error?: string }> {
  const id = String(conversationId || '').trim();
  if (!id) {
    return { success: false, error: 'conversationId required' };
  }
  try {
    const response = await authenticatedFetch(
      `/api/conversations?conversationId=${encodeURIComponent(id)}`
    );
    const parsed = await handleApiResponse<{ data?: Conversation | null; success?: boolean }>(
      response
    );
    if (!parsed.success || !parsed.data) {
      return {
        success: false,
        error: parsed.reason || parsed.error || 'Failed to load conversation',
      };
    }
    const body = parsed.data as { data?: Conversation | null };
    const conv = body?.data;
    if (!conv || typeof conv !== 'object' || Array.isArray(conv)) {
      return { success: false, error: 'Not found' };
    }
    return { success: true, data: conv as Conversation };
  } catch (error) {
    console.error('getConversationByIdFromSupabase error:', error);
    return {
      success: false,
      error: error instanceof Error ? error.message : 'Unknown error',
    };
  }
}

export async function getConversationsFromSupabase(
  customerId?: string,
  sellerId?: string
): Promise<{ success: boolean; data?: Conversation[]; error?: string }> {
  try {
    const result = await queueRequest(
      async () => {
        const params = new URLSearchParams();
        if (customerId) params.append('customerId', customerId);
        if (sellerId) params.append('sellerId', sellerId);

        // Only add query string if there are params, otherwise just use the base URL
        const queryString = params.toString();
        const url = queryString ? `/api/conversations?${queryString}` : `/api/conversations`;

        const response = await authenticatedFetch(url);

        // Handle 404 gracefully - API route might not be available in development
        // Silently fall back to localStorage (no console error - this is expected in dev)
        if (response.status === 404) {
          return { success: false, error: 'API route not available' };
        }

        const parsed = await handleApiResponse<{
          data?: Conversation[];
          reason?: string;
          error?: string;
        }>(response);
        if (!parsed.success) {
          return {
            success: false,
            error: parsed.reason || parsed.error || 'Failed to get conversations',
          };
        }
        return { success: true, data: parsed.data?.data || [] };
      },
      { priority: 5, id: 'conversations', maxRetries: 2 }
    );

    return result;
  } catch (error) {
    // Network errors or other fetch failures - gracefully fall back
    if (error instanceof TypeError && error.message.includes('Failed to fetch')) {
      console.warn('Failed to fetch conversations from API. Using localStorage fallback.');
      return { success: false, error: 'Network error - API unavailable' };
    }
    console.error('Error getting conversations from Supabase:', error);
    return { success: false, error: error instanceof Error ? error.message : 'Unknown error' };
  }
}

// Backward compatibility aliases
export const saveConversationToMongoDB = saveConversationToSupabase;
export const getConversationsFromMongoDB = getConversationsFromSupabase;
