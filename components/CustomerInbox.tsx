import React, { useState, useEffect, useRef, useCallback } from 'react';
import type { Conversation, User, ChatMessage, Vehicle } from '../types.js';
import {
  findUserByParticipantId,
  resolveSellerPhoneFromProfileOrListing,
} from '../utils/chatContact.js';
import InlineChat from './InlineChat.js';
import { useConversationList } from '../hooks/useConversationList';
import { formatRelativeTime } from '../utils/date';
import { getThreadLastMessagePreview } from '../utils/messagePreview';
import { filterMessagesForViewer, getLastVisibleMessageForViewer } from '../utils/conversationView';
import { useApp } from './AppProvider';

interface CustomerInboxProps {
  conversations: Conversation[];
  onSendMessage: (
    conversationId: string,
    messageText: string,
    type?: ChatMessage['type'],
    payload?: any
  ) => void;
  onMarkAsRead: (conversationId: string) => void;
  users: User[];
  vehicles?: Vehicle[];
  typingStatus: { conversationId: string; userRole: 'customer' | 'seller' } | null;
  onUserTyping: (conversationId: string, userRole: 'customer' | 'seller') => void;
  onUserStoppedTyping?: (conversationId: string) => void;
  onMarkMessagesAsRead: (conversationId: string, readerRole: 'customer' | 'seller') => void;
  onFlagContent: (type: 'vehicle' | 'conversation', id: number | string, reason: string) => void;
  /** Open this thread when landing from a notification (Messenger-style deep link). */
  initialOpenConversationId?: string | null;
  onConsumedInitialConversation?: () => void;
  currentUserEmail?: string | null;
  onClearChat?: (conversationId: string) => void | Promise<void>;
  /** Permanently delete the conversation (API + state). Only allowed when no deal exists. */
  onDeleteConversation?: (conversationId: string) => void | Promise<void>;
  /** Hide from inbox without deleting (preserves deal / message history). */
  onArchiveConversation?: (conversationId: string, archived?: boolean) => void | Promise<void>;
  chatPeerOnlineByConversationId?: Record<string, boolean>;
  onSetConversationReadState?: (conversationId: string, isRead: boolean) => void;
  onMarkAllAsRead?: () => void;
}

// Helper function to count unread messages
const countUnreadMessages = (
  conversation: Conversation,
  userRole: 'customer' | 'seller'
): number => {
  const visible = filterMessagesForViewer(conversation, userRole);
  if (userRole === 'customer') {
    return visible.filter(msg => msg.sender === 'seller' && !msg.isRead).length;
  }
  return visible.filter(msg => msg.sender === 'user' && !msg.isRead).length;
};

const CustomerInbox: React.FC<CustomerInboxProps> = ({
  conversations,
  onSendMessage,
  onMarkAsRead,
  users,
  vehicles,
  typingStatus,
  onUserTyping,
  onUserStoppedTyping,
  onMarkMessagesAsRead,
  onFlagContent,
  initialOpenConversationId = null,
  onConsumedInitialConversation,
  currentUserEmail,
  onClearChat,
  onDeleteConversation,
  onArchiveConversation,
  chatPeerOnlineByConversationId,
  onSetConversationReadState,
  onMarkAllAsRead,
}) => {
  const { runIfConfirmed } = useApp();
  const [selectedConv, setSelectedConv] = useState<Conversation | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [filterMode, setFilterMode] = useState<'all' | 'unread' | 'read'>('all');
  const [inboxView, setInboxView] = useState<'active' | 'archived'>('active');
  const [mobileShowsChat, setMobileShowsChat] = useState(false);
  const [isInboxNarrow, setIsInboxNarrow] = useState(false);
  const chatEndRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const mq = window.matchMedia('(max-width: 1023px)');
    const update = () => setIsInboxNarrow(mq.matches);
    update();
    mq.addEventListener('change', update);
    return () => mq.removeEventListener('change', update);
  }, []);

  const getSellerName = useCallback(
    (sellerId: string) => {
      const seller = findUserByParticipantId(users, sellerId);
      return seller?.name || seller?.dealershipName || 'Seller';
    },
    [users]
  );

  const getSellerPhone = useCallback(
    (sellerId: string, vehicleId: number) => {
      return resolveSellerPhoneFromProfileOrListing(users, vehicles, sellerId, vehicleId);
    },
    [users, vehicles]
  );

  const handleStartCall = useCallback((phone: string) => {
    if (!phone) return;
    window.open(`tel:${phone}`);
  }, []);

  const { sortedConversations, filteredConversations, unreadCount, archivedCount } =
    useConversationList(conversations, searchQuery, filterMode, {
      viewerRole: 'customer',
      getCounterpartLabel: c => getSellerName(c.sellerId),
      inboxView,
    });

  const handleArchiveConversation = useCallback(
    (conversationId: string, archived = true) => {
      if (!onArchiveConversation) return;
      const message = archived
        ? 'Archive this conversation? It will be hidden from your inbox. Deal and message history stay intact.'
        : 'Restore this conversation to your inbox?';
      void runIfConfirmed(message, () => {
        void Promise.resolve(onArchiveConversation(conversationId, archived));
      });
    },
    [onArchiveConversation, runIfConfirmed]
  );

  const handleSelectConversation = useCallback(
    (conv: Conversation) => {
      setSelectedConv(conv);
      if (isInboxNarrow) {
        setMobileShowsChat(true);
      }
      if (conv.isReadByCustomer === false) {
        onMarkMessagesAsRead(conv.id, 'customer');
      }
    },
    [isInboxNarrow, onMarkMessagesAsRead]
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

  useEffect(() => {
    if (initialOpenConversationId) {
      const want = String(initialOpenConversationId);
      const match = sortedConversations.find(c => String(c.id) === want);
      if (match) {
        handleSelectConversation(match);
        onConsumedInitialConversation?.();
        return;
      }
    }
    if (!selectedConv && sortedConversations.length > 0) {
      handleSelectConversation(sortedConversations[0]);
    }
    if (selectedConv && !sortedConversations.find(c => c.id === selectedConv.id)) {
      setSelectedConv(null);
      if (isInboxNarrow) {
        setMobileShowsChat(false);
      }
    }
  }, [
    conversations,
    sortedConversations,
    selectedConv,
    handleSelectConversation,
    initialOpenConversationId,
    onConsumedInitialConversation,
    isInboxNarrow,
  ]);

  useEffect(() => {
    chatEndRef.current?.scrollIntoView();
  }, [selectedConv?.messages, typingStatus]);

  useEffect(() => {
    if (selectedConv) {
      const updatedConversation = conversations.find(c => c.id === selectedConv.id);
      if (
        updatedConversation &&
        (updatedConversation.messages.length !== selectedConv.messages.length ||
          updatedConversation.isFlagged !== selectedConv.isFlagged)
      ) {
        setSelectedConv(updatedConversation);
      }
    }
  }, [conversations, selectedConv]);

  // Removed unused handleInputChange function

  // Removed unused handleSendReply function

  // Removed unused handleFlagClick function

  // Removed unused functions: handleInputChange, handleSendReply, handleFlagClick, formInputClass

  return (
    <div className="animate-fade-in">
      {/* Header */}
      <div className="mb-6 border-b border-gray-200 pb-4">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h1 className="text-3xl font-extrabold text-gray-900">Messages</h1>
            <p className="mt-1 text-sm text-gray-600">
              {conversations.length > 0
                ? `${conversations.length} ${conversations.length === 1 ? 'chat' : 'chats'}${unreadCount > 0 ? ` · ${unreadCount} unread` : ''}`
                : 'Your chats with sellers appear here'}
            </p>
          </div>
        </div>
      </div>

      <div className="grid h-[calc(100dvh-12rem)] min-h-[min(600px,70vh)] grid-cols-1 gap-6 overflow-hidden rounded-xl bg-white shadow-lg sm:h-[calc(100vh-220px)] lg:grid-cols-[380px_1fr]">
        {/* Conversation List */}
        <aside
          className={`flex flex-col border-r border-gray-200 bg-gray-50 ${
            isInboxNarrow && mobileShowsChat ? 'hidden' : 'flex'
          } lg:flex`}
        >
          {/* Search and Filter */}
          <div className="border-b border-gray-200 bg-white p-4">
            <div className="relative mb-3">
              <svg
                className="absolute left-3 top-1/2 h-5 w-5 -translate-y-1/2 transform text-gray-400"
                fill="none"
                stroke="currentColor"
                viewBox="0 0 24 24"
              >
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  strokeWidth={2}
                  d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z"
                />
              </svg>
              <input
                type="text"
                placeholder="Search conversations..."
                value={searchQuery}
                onChange={e => setSearchQuery(e.target.value)}
                className="w-full rounded-lg border border-gray-300 py-2 pl-10 pr-4 text-sm focus:border-transparent focus:outline-none focus:ring-2 focus:ring-orange-500"
              />
            </div>
            {conversations.length > 0 && (
              <div className="flex w-full flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => setFilterMode('all')}
                  className={`rounded-lg px-3 py-1.5 text-sm transition-colors ${
                    filterMode === 'all'
                      ? 'bg-orange-500 text-white'
                      : 'bg-gray-100 text-gray-700 hover:bg-gray-200'
                  }`}
                  aria-label="Show all conversations"
                >
                  All
                </button>
                <button
                  type="button"
                  onClick={() => setFilterMode('unread')}
                  className={`flex items-center justify-center gap-2 rounded-lg px-3 py-1.5 text-sm transition-colors ${
                    filterMode === 'unread'
                      ? 'bg-orange-500 text-white'
                      : 'bg-gray-100 text-gray-700 hover:bg-gray-200'
                  }`}
                  aria-label="Show unread conversations"
                >
                  <svg className="h-4 w-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      strokeWidth={2}
                      d="M3 8l7.89 5.26a2 2 0 002.22 0L21 8M5 19h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v10a2 2 0 002 2z"
                    />
                  </svg>
                  Unread ({unreadCount})
                </button>
                <button
                  type="button"
                  onClick={() => setFilterMode('read')}
                  className={`rounded-lg px-3 py-1.5 text-sm transition-colors ${
                    filterMode === 'read'
                      ? 'bg-orange-500 text-white'
                      : 'bg-gray-100 text-gray-700 hover:bg-gray-200'
                  }`}
                  aria-label="Show read conversations"
                >
                  Read
                </button>
                {onArchiveConversation && (
                  <button
                    type="button"
                    onClick={() => setInboxView(v => (v === 'active' ? 'archived' : 'active'))}
                    className={`rounded-lg px-3 py-1.5 text-sm transition-colors ${
                      inboxView === 'archived'
                        ? 'bg-orange-500 text-white'
                        : 'bg-gray-100 text-gray-700 hover:bg-gray-200'
                    }`}
                    aria-label={
                      inboxView === 'archived'
                        ? 'Show active conversations'
                        : 'Show archived conversations'
                    }
                  >
                    {inboxView === 'archived'
                      ? 'Active'
                      : `Archived${archivedCount > 0 ? ` (${archivedCount})` : ''}`}
                  </button>
                )}
                {onMarkAllAsRead && unreadCount > 0 && (
                  <button
                    type="button"
                    onClick={onMarkAllAsRead}
                    className="rounded-lg bg-blue-50 px-3 py-1.5 text-sm text-blue-700"
                    aria-label="Mark all conversations as read"
                  >
                    Mark all read
                  </button>
                )}
              </div>
            )}
          </div>

          {/* Conversations List */}
          <div className="flex-1 overflow-y-auto">
            {filteredConversations.length > 0 ? (
              <ul className="divide-y divide-gray-100">
                {filteredConversations.map(conv => {
                  const lastMessage = getLastVisibleMessageForViewer(conv, 'customer');
                  const unreadMsgCount = countUnreadMessages(conv, 'customer');
                  const preview = getThreadLastMessagePreview(lastMessage, {
                    otherLabel: getSellerName(conv.sellerId),
                  });

                  const isSelected = selectedConv?.id === conv.id;
                  const isUnread = !conv.isReadByCustomer;

                  return (
                    <li key={conv.id}>
                      <div
                        role="button"
                        tabIndex={0}
                        onClick={() => handleSelectConversation(conv)}
                        onKeyDown={e => {
                          if (e.key === 'Enter' || e.key === ' ') {
                            e.preventDefault();
                            handleSelectConversation(conv);
                          }
                        }}
                        className={`w-full cursor-pointer border-l-4 p-4 text-left transition-all duration-200 ${
                          isSelected
                            ? 'border-orange-500 bg-white shadow-sm'
                            : 'border-transparent hover:border-gray-300 hover:bg-white'
                        } ${isUnread ? 'bg-orange-50/50' : ''}`}
                      >
                        <div className="mb-2 flex items-start justify-between">
                          <div className="min-w-0 flex-1">
                            <div className="mb-1 flex items-center gap-2">
                              <p
                                className={`truncate font-bold ${isUnread ? 'text-gray-900' : 'text-gray-800'}`}
                              >
                                {conv.vehicleName}
                              </p>
                              {isUnread && (
                                <span className="h-2 w-2 flex-shrink-0 rounded-full bg-orange-500"></span>
                              )}
                            </div>
                            <p className="truncate text-xs text-gray-600">
                              With {getSellerName(conv.sellerId)}
                            </p>
                          </div>
                          <div className="ml-2 flex flex-shrink-0 flex-col items-end gap-1">
                            <span className="whitespace-nowrap text-xs text-gray-500">
                              {formatRelativeTime(conv.lastMessageAt)}
                            </span>
                            <div className="flex flex-col items-end gap-0.5">
                              {onSetConversationReadState && (
                                <button
                                  type="button"
                                  onClick={e => {
                                    e.stopPropagation();
                                    onSetConversationReadState(conv.id, isUnread);
                                  }}
                                  className="text-[11px] text-gray-500 hover:text-orange-500"
                                  aria-label={
                                    isUnread
                                      ? 'Mark conversation as read'
                                      : 'Mark conversation as unread'
                                  }
                                >
                                  {isUnread ? 'Mark read' : 'Mark unread'}
                                </button>
                              )}
                              {onArchiveConversation && (
                                <button
                                  type="button"
                                  onClick={e => {
                                    e.stopPropagation();
                                    handleArchiveConversation(conv.id, inboxView !== 'archived');
                                  }}
                                  className="text-[11px] text-gray-500 hover:text-orange-600"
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
                                !conv.hasDeal && (
                                  <button
                                    type="button"
                                    onClick={e => {
                                      e.stopPropagation();
                                      handleDeleteConversation(conv.id, conv.hasDeal);
                                    }}
                                    className="text-[11px] text-gray-500 hover:text-red-600"
                                    aria-label="Delete conversation"
                                  >
                                    Delete
                                  </button>
                                )}
                            </div>
                            {unreadMsgCount > 0 && (
                              <span className="inline-flex h-5 min-w-[20px] items-center justify-center rounded-full bg-orange-500 px-1.5 text-xs font-semibold text-white">
                                {unreadMsgCount > 9 ? '9+' : unreadMsgCount}
                              </span>
                            )}
                          </div>
                        </div>
                        <p
                          className={`truncate text-sm ${
                            isUnread ? 'font-medium text-gray-900' : 'text-gray-600'
                          }`}
                        >
                          <span>
                            {preview.prefix && (
                              <span className="font-normal text-gray-500">{preview.prefix}</span>
                            )}
                            {preview.text}
                          </span>
                        </p>
                        {conv.vehiclePrice && (
                          <p className="mt-1 text-xs text-gray-500">
                            ₹{conv.vehiclePrice.toLocaleString('en-IN')}
                          </p>
                        )}
                      </div>
                    </li>
                  );
                })}
              </ul>
            ) : conversations.length === 0 ? (
              <div className="flex h-full flex-col items-center justify-center p-8 text-center">
                <div className="mb-4 flex h-24 w-24 items-center justify-center rounded-full bg-gradient-to-br from-orange-100 to-orange-50">
                  <svg
                    className="h-12 w-12 text-orange-400"
                    fill="none"
                    stroke="currentColor"
                    viewBox="0 0 24 24"
                  >
                    <path
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      strokeWidth={1.5}
                      d="M8 12h.01M12 12h.01M16 12h.01M21 12c0 4.418-4.03 8-9 8a9.863 9.863 0 01-4.255-.949L3 20l1.395-3.72C3.512 15.042 3 13.574 3 12c0-4.418 4.03-8 9-8s9 3.582 9 8z"
                    />
                  </svg>
                </div>
                <h3 className="mb-2 text-lg font-semibold text-gray-900">No conversations yet</h3>
                <p className="mb-4 max-w-xs text-sm text-gray-600">
                  Start inquiring about vehicles to begin conversations with sellers.
                </p>
                <button
                  type="button"
                  onClick={() => window.location.assign('/used-cars')}
                  className="btn-brand-primary px-4 py-2 text-sm"
                >
                  Browse vehicles
                </button>
              </div>
            ) : (
              <div className="flex h-full flex-col items-center justify-center p-8 text-center">
                <svg
                  className="mb-4 h-16 w-16 text-gray-300"
                  fill="none"
                  stroke="currentColor"
                  viewBox="0 0 24 24"
                >
                  <path
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    strokeWidth={1.5}
                    d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z"
                  />
                </svg>
                <h3 className="mb-2 text-lg font-semibold text-gray-900">No conversations found</h3>
                <p className="text-sm text-gray-600">
                  Try adjusting your search or filter criteria.
                </p>
              </div>
            )}
          </div>
        </aside>

        {/* Chat View */}
        <main
          className={`flex-col bg-white ${
            isInboxNarrow && !mobileShowsChat ? 'hidden' : 'flex'
          } lg:flex`}
        >
          {selectedConv ? (
            <>
              {isInboxNarrow && (
                <div className="flex items-center gap-2 border-b border-gray-200 bg-white px-4 py-3 lg:hidden">
                  <button
                    type="button"
                    onClick={() => setMobileShowsChat(false)}
                    className="inline-flex items-center gap-1 text-sm font-semibold text-orange-600 hover:text-orange-700"
                    aria-label="Back to conversation list"
                  >
                    <svg
                      className="h-5 w-5"
                      fill="none"
                      stroke="currentColor"
                      viewBox="0 0 24 24"
                      aria-hidden
                    >
                      <path
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        strokeWidth={2}
                        d="M15 19l-7-7 7-7"
                      />
                    </svg>
                    Messages
                  </button>
                </div>
              )}
              <InlineChat
                conversation={selectedConv}
                currentUserRole="customer"
                currentUserEmail={currentUserEmail ?? undefined}
                otherUserName={getSellerName(selectedConv.sellerId)}
                callTargetPhone={getSellerPhone(selectedConv.sellerId, selectedConv.vehicleId)}
                callTargetName={getSellerName(selectedConv.sellerId)}
                otherUserOnline={chatPeerOnlineByConversationId?.[String(selectedConv.id)]}
                onStartCall={handleStartCall}
                onSendMessage={(messageText, type, payload) => {
                  if (type === 'offer' && payload) {
                    onSendMessage(selectedConv.id, messageText, type, payload);
                  } else if (type === 'image' && payload?.imageUrl) {
                    onSendMessage(selectedConv.id, messageText || '📷 Photo', 'image', payload);
                  } else if (type === 'voice' && payload?.audioUrl) {
                    onSendMessage(
                      selectedConv.id,
                      messageText || '🎤 Voice message',
                      'voice',
                      payload
                    );
                  } else {
                    onSendMessage(selectedConv.id, messageText);
                  }
                }}
                typingStatus={typingStatus}
                onUserTyping={onUserTyping}
                onUserStoppedTyping={onUserStoppedTyping}
                uploaderEmail={currentUserEmail ?? undefined}
                onMarkMessagesAsRead={onMarkMessagesAsRead}
                onFlagContent={onFlagContent}
                onClearChat={onClearChat}
                height="h-full"
              />
            </>
          ) : (
            <div className="flex h-full flex-col items-center justify-center bg-gradient-to-br from-gray-50 to-white p-8 text-center">
              <div className="mb-6 flex h-32 w-32 items-center justify-center rounded-full bg-gradient-to-br from-orange-100 to-orange-50">
                <svg
                  className="h-16 w-16 text-orange-400"
                  fill="none"
                  stroke="currentColor"
                  viewBox="0 0 24 24"
                >
                  <path
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    strokeWidth={1.5}
                    d="M8 12h.01M12 12h.01M16 12h.01M21 12c0 4.418-4.03 8-9 8a9.863 9.863 0 01-4.255-.949L3 20l1.395-3.72C3.512 15.042 3 13.574 3 12c0-4.418 4.03-8 9-8s9 3.582 9 8z"
                  />
                </svg>
              </div>
              <h3 className="mb-2 text-2xl font-semibold text-gray-900">Select a Conversation</h3>
              <p className="max-w-md text-gray-600">
                Choose a conversation from the left panel to view and send messages. Start chatting
                with sellers about vehicles you're interested in.
              </p>
            </div>
          )}
        </main>
      </div>
    </div>
  );
};

export default CustomerInbox;
