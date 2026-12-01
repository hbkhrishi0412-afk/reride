import React, { memo, useState, useCallback } from 'react';
import type { Conversation } from '../types';
import InlineChat from './InlineChat';
import { getLastVisibleMessageForViewer } from '../utils/conversationView';
import { getThreadLastMessagePreview } from '../utils/messagePreview';
import { createSafetyReport } from '../services/trustSafetyService';
import { useConversationList } from '../hooks/useConversationList';
import { useApp } from './AppProvider';

interface DashboardMessagesProps {
  conversations: Conversation[];
  onSellerSendMessage: (
    conversationId: string,
    messageText: string,
    type?: any,
    payload?: any
  ) => void;
  onMarkConversationAsReadBySeller: (conversationId: string) => void;
  typingStatus: { conversationId: string; userRole: 'customer' | 'seller' } | null;
  onUserTyping: (conversationId: string, userRole: 'customer' | 'seller') => void;
  onUserStoppedTyping?: (conversationId: string) => void;
  sellerEmail?: string | null;
  onMarkMessagesAsRead: (conversationId: string, readerRole: 'customer' | 'seller') => void;
  chatPeerOnlineByConversationId?: Record<string, boolean>;
  onSetConversationReadState?: (conversationId: string, isRead: boolean) => void;
  onMarkAllAsRead?: () => void;
  onDeleteConversation?: (conversationId: string) => void | Promise<void>;
  onArchiveConversation?: (conversationId: string, archived?: boolean) => void | Promise<void>;
}

const DashboardMessages: React.FC<DashboardMessagesProps> = memo(
  ({
    conversations,
    onSellerSendMessage,
    onMarkConversationAsReadBySeller,
    typingStatus,
    onUserTyping,
    onUserStoppedTyping,
    sellerEmail,
    onMarkMessagesAsRead,
    chatPeerOnlineByConversationId,
    onSetConversationReadState,
    onMarkAllAsRead,
    onDeleteConversation,
    onArchiveConversation,
  }) => {
    const { runIfConfirmed } = useApp();
    const [selectedConversation, setSelectedConversation] = useState<Conversation | null>(null);
    const [filter, setFilter] = useState<'all' | 'unread' | 'read'>('all');
    const [inboxView, setInboxView] = useState<'active' | 'archived'>('active');

    const safeConversations = conversations || [];

    const { filteredConversations, unreadCount, archivedCount } = useConversationList(
      safeConversations,
      '',
      filter,
      {
        viewerRole: 'seller',
        getCounterpartLabel: c => c.customerName,
        inboxView,
      }
    );

    const handleArchiveConversation = useCallback(
      (conversationId: string, archived = true) => {
        if (!onArchiveConversation) return;
        const message = archived
          ? 'Archive this conversation? Deal and message history stay intact.'
          : 'Restore this conversation to your inbox?';
        void runIfConfirmed(message, () => {
          void Promise.resolve(onArchiveConversation(conversationId, archived));
        });
      },
      [onArchiveConversation, runIfConfirmed]
    );

    const handleDeleteConversation = useCallback(
      (conversationId: string, hasDeal?: boolean) => {
        if (!onDeleteConversation) return;
        if (hasDeal) {
          handleArchiveConversation(conversationId, true);
          return;
        }
        void runIfConfirmed(
          'Delete this conversation? This cannot be undone.',
          () => {
            void Promise.resolve(onDeleteConversation(conversationId));
          },
          { variant: 'danger' }
        );
      },
      [onDeleteConversation, handleArchiveConversation, runIfConfirmed]
    );

    const formatTime = (timestamp: string) => {
      const date = new Date(timestamp);
      const now = new Date();
      const diffInHours = (now.getTime() - date.getTime()) / (1000 * 60 * 60);

      if (diffInHours < 24) {
        return date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
      } else {
        return date.toLocaleDateString();
      }
    };

    const getLastMessage = (conversation: Conversation) => {
      const last = getLastVisibleMessageForViewer(conversation, 'seller');
      const { prefix, text } = getThreadLastMessagePreview(last, {
        otherLabel: conversation.customerName,
        viewer: 'seller',
      });
      return `${prefix}${text}`;
    };

    return (
      <div className="space-y-6">
        {/* Header */}
        <div className="flex items-center justify-between">
          <h2 className="text-xl font-semibold text-reride-text-dark dark:text-reride-text-dark">
            Messages ({safeConversations.length})
          </h2>
          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => setFilter('all')}
              className={`rounded-full px-3 py-1 text-sm ${
                filter === 'all' ? 'bg-reride-orange text-white' : 'bg-gray-200 text-gray-700'
              }`}
            >
              All
            </button>
            <button
              type="button"
              onClick={() => setFilter('unread')}
              className={`rounded-full px-3 py-1 text-sm ${
                filter === 'unread' ? 'bg-reride-orange text-white' : 'bg-gray-200 text-gray-700'
              }`}
            >
              Unread ({unreadCount})
            </button>
            <button
              type="button"
              onClick={() => setFilter('read')}
              className={`rounded-full px-3 py-1 text-sm ${
                filter === 'read' ? 'bg-reride-orange text-white' : 'bg-gray-200 text-gray-700'
              }`}
            >
              Read
            </button>
            {onArchiveConversation && (
              <button
                type="button"
                onClick={() => setInboxView(v => (v === 'active' ? 'archived' : 'active'))}
                className={`rounded-full px-3 py-1 text-sm ${
                  inboxView === 'archived'
                    ? 'bg-reride-orange text-white'
                    : 'bg-gray-200 text-gray-700'
                }`}
              >
                {inboxView === 'archived'
                  ? 'Active'
                  : `Archived${archivedCount > 0 ? ` (${archivedCount})` : ''}`}
              </button>
            )}
            {onMarkAllAsRead && unreadCount > 0 && inboxView === 'active' && (
              <button
                type="button"
                onClick={onMarkAllAsRead}
                className="rounded-full bg-blue-50 px-3 py-1 text-sm text-blue-700"
                aria-label="Mark all conversations as read"
              >
                Mark all read
              </button>
            )}
          </div>
        </div>

        <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
          {/* Conversations List */}
          <div className="lg:col-span-1">
            <div className="rounded-lg bg-white shadow-md">
              <div className="border-b border-gray-200 p-4">
                <h3 className="font-semibold text-reride-text-dark dark:text-reride-text-dark">
                  Conversations
                </h3>
              </div>
              <div className="max-h-96 overflow-y-auto">
                {filteredConversations.length === 0 ? (
                  <div className="p-4 text-center text-gray-500">
                    <p>No conversations found</p>
                  </div>
                ) : (
                  filteredConversations.map(conversation => (
                    <div
                      key={conversation.id}
                      onClick={() => {
                        setSelectedConversation(conversation);
                        onMarkConversationAsReadBySeller(conversation.id);
                      }}
                      className={`cursor-pointer border-b border-gray-100 p-4 transition-colors hover:bg-gray-50 ${
                        !conversation.isReadBySeller ? 'bg-blue-50' : ''
                      }`}
                    >
                      <div className="flex items-start justify-between">
                        <div className="min-w-0 flex-1">
                          <h4 className="truncate font-medium text-reride-text-dark dark:text-reride-text-dark">
                            {conversation.customerName}
                          </h4>
                          <p className="truncate text-sm text-gray-600">
                            {conversation.vehicleName}
                          </p>
                          <p className="truncate text-xs text-gray-500">
                            {getLastMessage(conversation)}
                          </p>
                        </div>
                        <div className="ml-2 flex flex-col items-end">
                          <span className="text-xs text-gray-500">
                            {formatTime(conversation.lastMessageAt)}
                          </span>
                          {onSetConversationReadState && (
                            <button
                              type="button"
                              onClick={e => {
                                e.stopPropagation();
                                onSetConversationReadState(
                                  conversation.id,
                                  !conversation.isReadBySeller
                                );
                              }}
                              className="mt-1 text-[11px] text-gray-500 hover:text-reride-orange"
                              aria-label={
                                conversation.isReadBySeller
                                  ? 'Mark conversation as unread'
                                  : 'Mark conversation as read'
                              }
                            >
                              {conversation.isReadBySeller ? 'Mark unread' : 'Mark read'}
                            </button>
                          )}
                          {onArchiveConversation && (
                            <button
                              type="button"
                              onClick={e => {
                                e.stopPropagation();
                                handleArchiveConversation(
                                  conversation.id,
                                  inboxView !== 'archived'
                                );
                              }}
                              className="mt-1 text-[11px] text-gray-500 hover:text-reride-orange"
                              aria-label={
                                inboxView === 'archived'
                                  ? 'Restore conversation'
                                  : 'Archive conversation'
                              }
                            >
                              {inboxView === 'archived' ? 'Restore' : 'Archive'}
                            </button>
                          )}
                          {onDeleteConversation &&
                            inboxView !== 'archived' &&
                            !conversation.hasDeal && (
                              <button
                                type="button"
                                onClick={e => {
                                  e.stopPropagation();
                                  handleDeleteConversation(conversation.id, conversation.hasDeal);
                                }}
                                className="mt-1 text-[11px] text-gray-500 hover:text-red-600"
                                aria-label="Delete conversation"
                              >
                                Delete
                              </button>
                            )}
                          {!conversation.isReadBySeller && (
                            <div className="mt-1 h-2 w-2 rounded-full bg-blue-500"></div>
                          )}
                        </div>
                      </div>
                    </div>
                  ))
                )}
              </div>
            </div>
          </div>

          {/* Chat Widget */}
          <div className="lg:col-span-2">
            {selectedConversation ? (
              <InlineChat
                conversation={selectedConversation}
                currentUserRole="seller"
                otherUserName={selectedConversation.customerName}
                otherUserOnline={chatPeerOnlineByConversationId?.[String(selectedConversation.id)]}
                onSendMessage={(messageText, type?, payload?) =>
                  selectedConversation &&
                  onSellerSendMessage(selectedConversation.id, messageText, type, payload)
                }
                typingStatus={typingStatus}
                onUserTyping={onUserTyping}
                onUserStoppedTyping={onUserStoppedTyping}
                uploaderEmail={sellerEmail ?? undefined}
                onMarkMessagesAsRead={onMarkMessagesAsRead}
                onFlagContent={(type, id, reason) => {
                  try {
                    createSafetyReport(
                      sellerEmail || 'anonymous',
                      type === 'vehicle' ? 'vehicle' : 'conversation',
                      id,
                      'other',
                      reason || 'No reason provided'
                    );
                  } catch (e) {
                    console.warn('Failed to save safety report:', e);
                  }
                  try {
                    void import('../utils/authenticatedFetch')
                      .then(({ authenticatedFetch }) =>
                        authenticatedFetch('/api/content-reports', {
                          method: 'POST',
                          body: JSON.stringify({
                            reportedBy: sellerEmail || 'anonymous',
                            targetType: type,
                            targetId: id,
                            reason: reason || 'No reason provided',
                            createdAt: new Date().toISOString(),
                          }),
                        })
                      )
                      .catch(() => {
                        /* ignore network errors */
                      });
                  } catch {
                    /* ignore */
                  }
                }}
                height="h-96"
              />
            ) : (
              <div className="flex h-96 items-center justify-center rounded-lg bg-white shadow-md">
                <div className="text-center text-gray-500">
                  <svg
                    className="mx-auto mb-4 h-16 w-16 text-gray-300"
                    fill="none"
                    stroke="currentColor"
                    viewBox="0 0 24 24"
                  >
                    <path
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      strokeWidth={2}
                      d="M8 12h.01M12 12h.01M16 12h.01M21 12c0 4.418-4.03 8-9 8a9.863 9.863 0 01-4.255-.949L3 20l1.395-3.72C3.512 15.042 3 13.574 3 12c0-4.418 4.03-8 9-8s9 3.582 9 8z"
                    />
                  </svg>
                  <p>Select a conversation to start chatting</p>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    );
  }
);

DashboardMessages.displayName = 'DashboardMessages';

export default DashboardMessages;
