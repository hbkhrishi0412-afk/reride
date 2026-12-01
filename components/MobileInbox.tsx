import React, { useState, useRef, useEffect, useCallback, useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import type { Conversation, User, ChatMessage, Vehicle, DealLead } from '../types';
import {
  findUserByParticipantId,
  resolveSellerPhoneFromProfileOrListing,
} from '../utils/chatContact';
import { telHrefFromRawPhone, phoneDisplayCompact } from '../utils/numberUtils';
import { View as ViewEnum } from '../types';
import { useConversationList } from '../hooks/useConversationList';
import { formatRelativeTime } from '../utils/date';
import { getThreadLastMessagePreview } from '../utils/messagePreview';
import { filterMessagesForViewer, getLastVisibleMessageForViewer } from '../utils/conversationView';
import { isOfferChatMessage } from '../utils/isOfferChatMessage';
import { uploadImage, uploadChatAudio } from '../services/imageUploadService';
import { ChatMessageImage } from './ChatMessageImage';
import { ChatMessageVoice } from './ChatMessageVoice';
import ReadReceiptIcon, { OfferMessage, TestDriveMessage } from './ReadReceiptIcon';
import { useVoiceRecorder } from '../hooks/useVoiceRecorder';
import { setHardwareBackHandler } from '../utils/hardwareBackRegistry';
import { useVisualViewportBottomInset } from '../hooks/useVisualViewportBottomInset';
import { MobileInboxDealRoom } from './chat/MobileInboxDealRoom';
import { useApp } from './AppProvider';

interface MobileInboxProps {
  conversations: Conversation[];
  /** Pass conversation id (string) so seller and customer threads resolve reliably. */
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
  /** @deprecated Prefer onTypingActivity for start/stop. */
  onUserTyping?: (conversationId: string, userRole: 'customer' | 'seller') => void;
  /** Fire true while typing, false when idle / sent (drives remote typing indicator). */
  onTypingActivity?: (conversationId: string, isTyping: boolean) => void;
  onMarkMessagesAsRead: (conversationId: string, readerRole: 'customer' | 'seller') => void;
  onFlagContent: (type: 'vehicle' | 'conversation', id: number | string, reason: string) => void;
  onTestDriveResponse?: (
    conversationId: string,
    messageId: number,
    newStatus: 'confirmed' | 'rejected'
  ) => void;
  currentUser: User | null;
  /** Customer inbox vs seller inbox (buyer threads). */
  inboxRole?: 'customer' | 'seller';
  onNavigate?: (view: ViewEnum) => void;
  initialOpenConversationId?: string | null;
  onConsumedInitialConversation?: () => void;
  /** Clear message history for this thread (conversation row kept). */
  onClearChat?: (conversationId: string) => void | Promise<void>;
  /** Permanently delete the conversation (API + state). Swipe left to reveal. Only when no deal exists. */
  onDeleteConversation?: (conversationId: string) => void | Promise<void>;
  /** Hide from inbox without deleting (preserves deal / message history). */
  onArchiveConversation?: (conversationId: string, archived?: boolean) => void | Promise<void>;
  /** Counterpart online per conversation id (Supabase presence / Socket.io). */
  chatPeerOnlineByConversationId?: Record<string, boolean>;
  /** Optional manual read/unread toggle for thread rows. */
  onSetConversationReadState?: (conversationId: string, isRead: boolean) => void;
  onMarkAllAsRead?: (role: 'customer' | 'seller') => void;
  /**
   * When set (e.g. seller on mobile), tapping a thread opens the global floating ChatWidget
   * instead of the built-in full-screen thread (same pattern as the website dashboard).
   */
  openThreadInFloatingChat?: (conversation: Conversation) => void;
}

/**
 * Mobile-Optimized Inbox Component
 * Features:
 * - Swipe actions: right → report (left panel), left → delete (right panel)
 * - Mobile-friendly message bubbles
 * - Full-screen chat view
 */
export const MobileInbox: React.FC<MobileInboxProps> = ({
  conversations,
  onSendMessage,
  onMarkAsRead,
  users,
  vehicles,
  typingStatus,
  onUserTyping,
  onTypingActivity,
  onMarkMessagesAsRead,
  onFlagContent,
  onTestDriveResponse,
  currentUser,
  inboxRole = 'customer',
  onNavigate,
  initialOpenConversationId = null,
  onConsumedInitialConversation,
  onClearChat,
  onDeleteConversation,
  onArchiveConversation,
  chatPeerOnlineByConversationId,
  onSetConversationReadState,
  onMarkAllAsRead,
  openThreadInFloatingChat,
}) => {
  const { t } = useTranslation();
  const { runIfConfirmed } = useApp();
  const [selectedConv, setSelectedConv] = useState<Conversation | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [filterMode, setFilterMode] = useState<'all' | 'unread' | 'read'>('all');
  const [inboxView, setInboxView] = useState<'active' | 'archived'>('active');
  /** Swipe right → report (left panel); swipe left → archive/delete (right panel). */
  const [swipeOpen, setSwipeOpen] = useState<{ id: string; side: 'report' | 'delete' } | null>(
    null
  );
  const [messageText, setMessageText] = useState('');
  const [isUploadingPhoto, setIsUploadingPhoto] = useState(false);
  const [isUploadingVoice, setIsUploadingVoice] = useState(false);
  const [threadMenuOpen, setThreadMenuOpen] = useState(false);
  const [attachError, setAttachError] = useState<string | null>(null);
  const [dealLead, setDealLead] = useState<DealLead | null>(null);
  const voiceRecorder = useVoiceRecorder();
  const keyboardInset = useVisualViewportBottomInset();
  const chatEndRef = useRef<HTMLDivElement>(null);
  const firstUnreadRef = useRef<HTMLDivElement>(null);
  const touchStartX = useRef<number>(0);
  const touchEndX = useRef<number>(0);
  const attachmentInputRef = useRef<HTMLInputElement>(null);
  const typingIdleTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    setHardwareBackHandler(() => {
      if (selectedConv) {
        setSelectedConv(null);
        return true;
      }
      return false;
    });
    return () => setHardwareBackHandler(null);
  }, [selectedConv]);

  const clearTypingIdleTimer = useCallback(() => {
    if (typingIdleTimerRef.current) {
      clearTimeout(typingIdleTimerRef.current);
      typingIdleTimerRef.current = null;
    }
  }, []);

  const signalTyping = useCallback(
    (isTyping: boolean) => {
      if (!selectedConv) return;
      onTypingActivity?.(selectedConv.id, isTyping);
      if (isTyping) {
        onUserTyping?.(selectedConv.id, inboxRole);
      }
    },
    [selectedConv, onTypingActivity, onUserTyping, inboxRole]
  );

  const getSellerName = useCallback(
    (sellerId: string) => {
      const seller = findUserByParticipantId(users, sellerId);
      return seller?.name || seller?.dealershipName || 'Seller';
    },
    [users]
  );

  const getSellerPhone = (sellerId: string, vehicleId: number) =>
    resolveSellerPhoneFromProfileOrListing(users, vehicles, sellerId, vehicleId);

  const getCounterpartLabel = useCallback(
    (c: Conversation) => {
      if (inboxRole === 'seller') {
        return (
          c.customerName?.trim() || findUserByParticipantId(users, c.customerId)?.name || 'Customer'
        );
      }
      return getSellerName(c.sellerId);
    },
    [inboxRole, users, getSellerName]
  );

  const { sortedConversations, filteredConversations, unreadCount, archivedCount } =
    useConversationList(conversations, searchQuery, filterMode, {
      viewerRole: inboxRole,
      getCounterpartLabel,
      inboxView,
    });

  const handleArchiveConversation = useCallback(
    (conversationId: string, archived = true, onSuccess?: () => void) => {
      if (!onArchiveConversation) return;
      const message = archived
        ? 'Archive this conversation? Deal and message history stay intact.'
        : 'Restore this conversation to your inbox?';
      void runIfConfirmed(message, () => {
        void Promise.resolve(onArchiveConversation(conversationId, archived)).then(() => {
          setSwipeOpen(null);
          onSuccess?.();
        });
      });
    },
    [onArchiveConversation, runIfConfirmed]
  );

  const handleDeleteConversation = useCallback(
    (conversationId: string, hasDeal?: boolean, onSuccess?: () => void) => {
      if (!onDeleteConversation) return;
      if (hasDeal) {
        handleArchiveConversation(conversationId, true, onSuccess);
        return;
      }
      void runIfConfirmed(
        'Delete this conversation? This cannot be undone.',
        () => {
          void Promise.resolve(onDeleteConversation(conversationId)).then(() => {
            setSwipeOpen(null);
            onSuccess?.();
          });
        },
        { variant: 'danger' }
      );
    },
    [onDeleteConversation, handleArchiveConversation, runIfConfirmed]
  );

  const closeOpenThread = useCallback(() => {
    setSelectedConv(null);
    setThreadMenuOpen(false);
  }, []);

  const visibleThreadMessages = useMemo(
    () => (selectedConv ? filterMessagesForViewer(selectedConv, inboxRole) : []),
    [selectedConv, inboxRole]
  );

  const handleSelectConversation = useCallback(
    (conv: Conversation) => {
      if (openThreadInFloatingChat) {
        openThreadInFloatingChat(conv);
        return;
      }
      setSelectedConv(conv);
      if (inboxRole === 'customer') {
        if (!conv.isReadByCustomer) {
          onMarkMessagesAsRead(conv.id, 'customer');
        }
      } else if (!conv.isReadBySeller) {
        onMarkMessagesAsRead(conv.id, 'seller');
      }
    },
    [inboxRole, onMarkAsRead, onMarkMessagesAsRead, openThreadInFloatingChat]
  );

  const handleSwipeStart = (e: React.TouchEvent) => {
    const x = e.touches[0].clientX;
    touchStartX.current = x;
    touchEndX.current = x;
  };

  const handleSwipeMove = (e: React.TouchEvent) => {
    touchEndX.current = e.touches[0].clientX;
  };

  const handleSwipeEnd = (convId: string) => {
    const distance = touchStartX.current - touchEndX.current;
    const minSwipeDistance = 56;

    if (Math.abs(distance) < minSwipeDistance) {
      return;
    }
    if (distance > 0) {
      // Finger moved left → reveal delete on the right
      setSwipeOpen({ id: convId, side: 'delete' });
    } else {
      // Finger moved right → reveal report on the left
      setSwipeOpen({ id: convId, side: 'report' });
    }
  };

  const handleSendMessage = () => {
    if (!messageText.trim() || !selectedConv) return;
    if (inboxRole === 'customer' && dealLead?.chatStatus === 'pending') return;

    clearTypingIdleTimer();
    signalTyping(false);

    onSendMessage(selectedConv.id, messageText.trim());
    setMessageText('');

    setTimeout(() => {
      const input = document.getElementById('message-input');
      if (input) input.focus();
    }, 100);
  };

  const handleComposerChange = (value: string) => {
    setMessageText(value);
    setAttachError(null);
    if (!selectedConv) return;
    if (!value.trim()) {
      clearTypingIdleTimer();
      signalTyping(false);
      return;
    }
    signalTyping(true);
    clearTypingIdleTimer();
    typingIdleTimerRef.current = setTimeout(() => {
      signalTyping(false);
      typingIdleTimerRef.current = null;
    }, 1800);
  };

  const handleComposerBlur = () => {
    clearTypingIdleTimer();
    signalTyping(false);
  };

  const handlePickAttachment = () => {
    setAttachError(null);
    attachmentInputRef.current?.click();
  };

  const handleAttachmentSelected = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !selectedConv || !currentUser?.email) return;

    setIsUploadingPhoto(true);
    setAttachError(null);
    clearTypingIdleTimer();
    signalTyping(false);

    try {
      const result = await uploadImage(file, 'chat-messages', currentUser.email);
      if (!result.success || !result.url) {
        setAttachError(result.error || 'Could not upload photo');
        return;
      }
      const caption = messageText.trim();
      onSendMessage(selectedConv.id, caption || '📷 Photo', 'image', { imageUrl: result.url });
      setMessageText('');
    } catch {
      setAttachError('Upload failed. Try again.');
    } finally {
      setIsUploadingPhoto(false);
    }
  };

  const handleVoiceTap = async () => {
    if (!selectedConv || !currentUser?.email) return;
    setAttachError(null);
    if (voiceRecorder.isRecording) {
      clearTypingIdleTimer();
      signalTyping(false);
      const r = await voiceRecorder.stopRecording();
      if (!r) return;
      setIsUploadingVoice(true);
      try {
        const ext = r.mimeType.includes('webm')
          ? 'webm'
          : r.mimeType.includes('mp4')
            ? 'm4a'
            : 'webm';
        const result = await uploadChatAudio(r.blob, `voice_${Date.now()}.${ext}`, r.mimeType);
        if (!result.success || !result.url) {
          setAttachError(result.error || 'Could not upload voice note');
          return;
        }
        onSendMessage(selectedConv.id, '🎤 Voice message', 'voice', {
          audioUrl: result.url,
          durationSeconds: r.durationSeconds,
        });
      } finally {
        setIsUploadingVoice(false);
      }
    } else {
      voiceRecorder.clearError();
      await voiceRecorder.startRecording();
    }
  };

  useEffect(() => {
    return () => clearTypingIdleTimer();
  }, [clearTypingIdleTimer]);

  useEffect(() => {
    setThreadMenuOpen(false);
    setDealLead(null);
  }, [selectedConv?.id]);

  const focusDealRoom = useCallback(() => {
    if (!selectedConv) return;
    requestAnimationFrame(() => {
      document
        .getElementById(`deal-room-${selectedConv.id}`)
        ?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    });
  }, [selectedConv?.id]);

  useEffect(() => {
    if (!selectedConv) return;
    const still = conversations.some(c => c && String(c.id) === String(selectedConv.id));
    if (!still) setSelectedConv(null);
  }, [conversations, selectedConv]);

  const prevOpenConvIdRef = useRef<string | null>(null);
  useEffect(() => {
    const prev = prevOpenConvIdRef.current;
    const cur = selectedConv?.id ?? null;
    if (prev && prev !== cur) {
      onTypingActivity?.(prev, false);
    }
    prevOpenConvIdRef.current = cur;
  }, [selectedConv?.id, onTypingActivity]);

  useEffect(() => {
    firstUnreadRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    if (!firstUnreadRef.current) {
      chatEndRef.current?.scrollIntoView({ behavior: 'smooth' });
    }
  }, [
    selectedConv?.id,
    selectedConv?.messages,
    selectedConv?.customerHistoryClearedAt,
    selectedConv?.sellerHistoryClearedAt,
    inboxRole,
    typingStatus,
  ]);

  const firstUnreadMessageId = useMemo(() => {
    if (!selectedConv) return null;
    const otherSender = inboxRole === 'seller' ? 'user' : 'seller';
    const first = visibleThreadMessages.find(m => m.sender === otherSender && !m.isRead);
    return first ? String(first.id) : null;
  }, [selectedConv, visibleThreadMessages, inboxRole]);

  useEffect(() => {
    if (initialOpenConversationId) {
      const want = String(initialOpenConversationId);
      const match = sortedConversations.find(c => String(c.id) === want);
      if (match) {
        handleSelectConversation(match);
        onConsumedInitialConversation?.();
        return;
      }
      // Wait for this thread to appear — do not auto-open another conversation
      return;
    }
    // List-first: stay on inbox until the user opens a thread (no auto-open).
  }, [
    sortedConversations,
    initialOpenConversationId,
    onConsumedInitialConversation,
    handleSelectConversation,
  ]);

  // Show chat view if conversation is selected (Facebook Messenger–style layout)
  if (selectedConv) {
    const counterpartName = getCounterpartLabel(selectedConv);
    const counterpartInitial = counterpartName.charAt(0).toUpperCase() || '?';
    const otherPartyRole: 'customer' | 'seller' = inboxRole === 'seller' ? 'customer' : 'seller';
    const peerOnline = chatPeerOnlineByConversationId?.[String(selectedConv.id)];
    const chatBlockedByDeal = inboxRole === 'customer' && dealLead?.chatStatus === 'pending';

    return (
      <div className="flex h-screen flex-col bg-[#E5E5EA]">
        {/* Messenger-style header */}
        <header className="safe-top z-10 shrink-0 bg-white shadow-[0_1px_0_rgba(0,0,0,0.08)]">
          <div className="flex min-h-[56px] items-center gap-2 px-2 py-2">
            <button
              type="button"
              onClick={() => setSelectedConv(null)}
              className="flex items-center justify-center rounded-full p-2.5 text-[#0084FF] active:bg-black/5"
              style={{ minWidth: 44, minHeight: 44 }}
              aria-label="Back to conversations"
            >
              <svg className="h-7 w-7" fill="currentColor" viewBox="0 0 24 24" aria-hidden>
                <path d="M20 11H7.83l5.59-5.59L12 4l-8 8 8 8 1.41-1.41L7.83 13H20v-2z" />
              </svg>
            </button>
            <div
              className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-base font-semibold text-white shadow-sm"
              style={{
                background: 'linear-gradient(135deg, #0084FF 0%, #0066CC 100%)',
              }}
              aria-hidden
            >
              {counterpartInitial}
            </div>
            <div className="min-w-0 flex-1">
              <div className="flex min-w-0 items-center gap-2">
                <h2 className="truncate text-[15px] font-bold leading-tight text-gray-900">
                  {counterpartName}
                </h2>
                {peerOnline !== undefined && (
                  <span
                    className={`h-2 w-2 shrink-0 rounded-full ${peerOnline ? 'bg-green-500' : 'bg-gray-400'}`}
                    title={peerOnline ? 'Online' : 'Offline'}
                    aria-hidden
                  />
                )}
              </div>
              <p className="truncate text-[13px] text-gray-500">{selectedConv.vehicleName}</p>
            </div>
            <div className="relative shrink-0">
              <button
                type="button"
                onClick={() => setThreadMenuOpen(o => !o)}
                className="flex items-center justify-center rounded-full p-2.5 text-[#0084FF] active:bg-black/5"
                style={{ minWidth: 44, minHeight: 44 }}
                aria-expanded={threadMenuOpen}
                aria-haspopup="true"
                aria-label="Chat options"
              >
                <svg className="h-6 w-6" fill="currentColor" viewBox="0 0 24 24" aria-hidden>
                  <path d="M12 8c1.1 0 2-.9 2-2s-.9-2-2-2-2 .9-2 2 .9 2 2 2zm0 2c-1.1 0-2 .9-2 2s.9 2 2 2 2-.9 2-2-.9-2-2-2zm0 6c-1.1 0-2 .9-2 2s.9 2 2 2 2-.9 2-2-.9-2-2-2z" />
                </svg>
              </button>
              {threadMenuOpen && (
                <div
                  className="absolute right-0 top-full z-20 mt-1 w-48 rounded-xl border border-black/[0.08] bg-white py-1 shadow-lg"
                  role="menu"
                >
                  {onNavigate && (
                    <button
                      type="button"
                      role="menuitem"
                      className="w-full px-4 py-2.5 text-left text-[15px] text-gray-900 active:bg-black/5"
                      onClick={() => {
                        setThreadMenuOpen(false);
                        onNavigate(ViewEnum.DETAIL);
                      }}
                    >
                      View listing
                    </button>
                  )}
                  {onArchiveConversation && (
                    <button
                      type="button"
                      role="menuitem"
                      className="w-full px-4 py-2.5 text-left text-[15px] text-gray-900 active:bg-black/5"
                      onClick={() => {
                        setThreadMenuOpen(false);
                        handleArchiveConversation(
                          selectedConv.id,
                          inboxView !== 'archived',
                          closeOpenThread
                        );
                      }}
                    >
                      {inboxView === 'archived' ? 'Restore conversation' : 'Archive conversation'}
                    </button>
                  )}
                  {onDeleteConversation &&
                    inboxView !== 'archived' &&
                    !selectedConv.hasDeal &&
                    !dealLead && (
                      <button
                        type="button"
                        role="menuitem"
                        className="w-full px-4 py-2.5 text-left text-[15px] text-red-600 active:bg-red-50"
                        onClick={() => {
                          setThreadMenuOpen(false);
                          handleDeleteConversation(
                            selectedConv.id,
                            selectedConv.hasDeal,
                            closeOpenThread
                          );
                        }}
                      >
                        Delete conversation
                      </button>
                    )}
                  {onClearChat && (
                    <button
                      type="button"
                      role="menuitem"
                      className="w-full px-4 py-2.5 text-left text-[15px] text-red-600 active:bg-red-50"
                      onClick={() => {
                        setThreadMenuOpen(false);
                        void runIfConfirmed(
                          'Clear chat history for you only? You will not see earlier messages here. The other person still sees the full chat until they clear it.',
                          () => {
                            void onClearChat!(selectedConv.id);
                          }
                        );
                      }}
                    >
                      Clear chat
                    </button>
                  )}
                  {onSetConversationReadState && (
                    <button
                      type="button"
                      role="menuitem"
                      className="w-full px-4 py-2.5 text-left text-[15px] text-gray-900 active:bg-black/5"
                      onClick={() => {
                        setThreadMenuOpen(false);
                        const isUnreadNow =
                          inboxRole === 'customer'
                            ? !selectedConv.isReadByCustomer
                            : !selectedConv.isReadBySeller;
                        onSetConversationReadState(selectedConv.id, isUnreadNow);
                      }}
                    >
                      {inboxRole === 'customer'
                        ? selectedConv.isReadByCustomer
                          ? 'Mark unread'
                          : 'Mark read'
                        : selectedConv.isReadBySeller
                          ? 'Mark unread'
                          : 'Mark read'}
                    </button>
                  )}
                </div>
              )}
            </div>
          </div>
        </header>

        {(() => {
          const raw =
            inboxRole === 'customer'
              ? getSellerPhone(selectedConv.sellerId, selectedConv.vehicleId)
              : findUserByParticipantId(users, selectedConv.customerId)?.mobile || '';
          const href = telHrefFromRawPhone(raw);
          const label = phoneDisplayCompact(raw) || raw;
          if (!href || !raw) return null;
          return (
            <a
              href={href}
              className="flex shrink-0 items-center justify-center gap-2 border-b border-black/[0.06] bg-white/90 py-2.5 text-[#0084FF] backdrop-blur-sm active:bg-white"
            >
              <svg className="h-5 w-5 shrink-0" fill="currentColor" viewBox="0 0 20 20" aria-hidden>
                <path d="M2 3a1 1 0 011-1h2.153a1 1 0 01.986.836l.74 4.435a1 1 0 01-.54 1.06l-1.548.773a11.037 11.037 0 006.105 6.105l.774-1.548a1 1 0 011.059-.54l4.435.74a1 1 0 01.836.986V17a1 1 0 01-1 1h-2C7.82 18 2 12.18 2 5V3z" />
              </svg>
              <span className="text-[15px] font-semibold">
                Call <span className="font-medium tabular-nums text-gray-700">{label}</span>
              </span>
            </a>
          );
        })()}

        {currentUser ? (
          <MobileInboxDealRoom
            conversation={selectedConv}
            currentUser={currentUser}
            inboxRole={inboxRole}
            onSendMessage={onSendMessage}
            onDealLeadChange={setDealLead}
          />
        ) : null}

        {/* Message thread — Messenger bubble colors */}
        <div className="flex-1 space-y-1 overflow-y-auto overflow-x-hidden px-2 py-3">
          {visibleThreadMessages.length === 0 &&
            !(
              typingStatus &&
              typingStatus.conversationId === selectedConv.id &&
              typingStatus.userRole === otherPartyRole
            ) && (
              <div className="flex flex-col items-center justify-center px-4 py-16 text-center text-[15px] text-gray-500">
                <p>No messages yet. Say hello!</p>
                {dealLead && inboxRole === 'customer' && !chatBlockedByDeal ? (
                  <p className="mt-3 text-sm text-gray-600">
                    {t('deal.useDealRoomAbove', {
                      defaultValue: 'Use the Deal Room above to make or counter offers.',
                    })}
                  </p>
                ) : null}
              </div>
            )}
          {visibleThreadMessages.map((msg, idx) => {
            const isUser =
              inboxRole === 'customer' ? msg.sender === 'user' : msg.sender === 'seller';
            const isOffer = isOfferChatMessage(msg);
            const isTestDrive = msg.type === 'test_drive_request';
            const isImage = msg.type === 'image' && Boolean(msg.payload?.imageUrl);
            const isVoice = msg.type === 'voice' && Boolean(msg.payload?.audioUrl);
            const viewerRole = inboxRole === 'seller' ? 'seller' : 'customer';

            return (
              <div
                key={msg.id ?? idx}
                ref={
                  firstUnreadMessageId && String(msg.id) === firstUnreadMessageId
                    ? firstUnreadRef
                    : null
                }
                className={`flex items-end gap-2 ${isUser ? 'justify-end' : 'justify-start'}`}
              >
                {!isUser && (
                  <div
                    className="mb-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-xs font-bold text-white shadow-sm"
                    style={{
                      background: 'linear-gradient(135deg, #0084FF 0%, #0066CC 100%)',
                    }}
                    aria-hidden
                  >
                    {counterpartInitial}
                  </div>
                )}
                <div
                  className={`max-w-[min(78%,320px)] px-3.5 py-2 shadow-[0_1px_0.5px_rgba(0,0,0,0.1)] ${
                    isUser
                      ? 'rounded-[18px] rounded-br-[4px] bg-[#0084FF] text-white'
                      : 'rounded-[18px] rounded-bl-[4px] bg-[#E4E6EB] text-gray-900'
                  }`}
                >
                  {isOffer && selectedConv && (
                    <div className="mb-1.5">
                      <OfferMessage
                        msg={msg}
                        currentUserRole={viewerRole}
                        listingPrice={selectedConv.vehiclePrice}
                        onOpenDealRoom={dealLead ? focusDealRoom : undefined}
                        dealLead={dealLead}
                      />
                    </div>
                  )}
                  {isTestDrive && selectedConv && (
                    <div className="mb-1.5">
                      <TestDriveMessage
                        msg={msg}
                        currentUserRole={viewerRole}
                        messages={selectedConv.messages}
                        dealLead={dealLead}
                        onRespond={
                          onTestDriveResponse
                            ? (messageId, response) =>
                                onTestDriveResponse(selectedConv.id, messageId, response)
                            : undefined
                        }
                      />
                    </div>
                  )}
                  {isImage && msg.payload?.imageUrl && (
                    <ChatMessageImage
                      src={msg.payload.imageUrl}
                      className={isUser ? 'ring-1 ring-white/20' : ''}
                    />
                  )}
                  {isVoice && msg.payload?.audioUrl && (
                    <ChatMessageVoice
                      src={msg.payload.audioUrl}
                      durationSeconds={msg.payload.durationSeconds}
                    />
                  )}
                  {msg.text &&
                    (!isImage || (msg.text.trim() && msg.text.trim() !== '📷 Photo')) &&
                    (!isVoice || (msg.text.trim() && msg.text.trim() !== '🎤 Voice message')) && (
                      <p
                        className={`whitespace-pre-wrap break-words text-[15px] leading-snug ${
                          isImage || isVoice ? 'mt-2' : ''
                        }`}
                      >
                        {msg.text}
                      </p>
                    )}
                  <div
                    className={`mt-1 flex items-center gap-1 ${
                      isUser ? 'justify-end text-white/65' : 'text-gray-500'
                    }`}
                  >
                    <span className="text-[11px] tabular-nums">
                      {formatRelativeTime(msg.timestamp)}
                    </span>
                    {isUser && (
                      <ReadReceiptIcon
                        isRead={msg.isRead}
                        status={msg.status}
                        variant="onPrimary"
                      />
                    )}
                  </div>
                </div>
              </div>
            );
          })}

          {typingStatus &&
            typingStatus.conversationId === selectedConv.id &&
            typingStatus.userRole === otherPartyRole && (
              <div className="flex items-end justify-start gap-2">
                <div
                  className="mb-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-xs font-bold text-white shadow-sm"
                  style={{
                    background: 'linear-gradient(135deg, #0084FF 0%, #0066CC 100%)',
                  }}
                  aria-hidden
                >
                  {counterpartInitial}
                </div>
                <div className="rounded-[18px] rounded-bl-[4px] bg-[#E4E6EB] px-4 py-3 shadow-[0_1px_0.5px_rgba(0,0,0,0.1)]">
                  <div className="flex h-4 items-center gap-1">
                    <span
                      className="h-2 w-2 animate-bounce rounded-full bg-gray-500"
                      style={{ animationDelay: '0ms' }}
                    />
                    <span
                      className="h-2 w-2 animate-bounce rounded-full bg-gray-500"
                      style={{ animationDelay: '150ms' }}
                    />
                    <span
                      className="h-2 w-2 animate-bounce rounded-full bg-gray-500"
                      style={{ animationDelay: '300ms' }}
                    />
                  </div>
                </div>
              </div>
            )}

          <div ref={chatEndRef} className="h-1" />
        </div>

        {/* Messenger-style composer */}
        <div
          className="safe-bottom shrink-0 border-t border-black/[0.08] bg-white px-2 pt-2"
          style={{
            paddingBottom: `max(0.75rem, env(safe-area-inset-bottom, 0px), ${keyboardInset}px)`,
          }}
        >
          <input
            ref={attachmentInputRef}
            type="file"
            accept="image/jpeg,image/png,image/webp,image/gif"
            className="hidden"
            onChange={handleAttachmentSelected}
          />
          {attachError && (
            <div className="flex items-center justify-between gap-2 px-2 pb-1" role="alert">
              <p className="flex-1 text-xs text-red-600">{attachError}</p>
              <button
                type="button"
                className="shrink-0 text-xs font-semibold text-[#0084FF]"
                onClick={handlePickAttachment}
              >
                Retry
              </button>
            </div>
          )}
          {voiceRecorder.error && (
            <p className="px-2 pb-1 text-xs text-red-600" role="alert">
              {voiceRecorder.error}
            </p>
          )}
          {chatBlockedByDeal && (
            <p
              className="mx-2 mb-2 rounded-lg border border-amber-200 bg-amber-50 px-2 py-1.5 text-xs text-amber-800"
              role="status"
            >
              {t('deal.messagingBlocked', {
                defaultValue: 'Messaging unlocks when the seller accepts your chat request.',
              })}
            </p>
          )}
          <div className="flex items-end gap-1.5 pb-1">
            <button
              type="button"
              className="mb-0.5 flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-[#0084FF] active:bg-black/5 disabled:opacity-40"
              aria-label="Send a photo"
              onClick={handlePickAttachment}
              disabled={
                chatBlockedByDeal ||
                isUploadingPhoto ||
                isUploadingVoice ||
                voiceRecorder.isRecording ||
                !currentUser?.email
              }
            >
              <svg className="h-7 w-7" fill="currentColor" viewBox="0 0 24 24" aria-hidden>
                <path d="M12 2C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2zm5 11h-4v4h-2v-4H7v-2h4V7h2v4h4v2z" />
              </svg>
            </button>
            <button
              type="button"
              className={`mb-0.5 flex h-10 w-10 shrink-0 items-center justify-center rounded-full disabled:opacity-40 ${
                voiceRecorder.isRecording
                  ? 'animate-pulse bg-red-500 text-white'
                  : 'text-[#0084FF] active:bg-black/5'
              }`}
              aria-label={
                voiceRecorder.isRecording ? 'Stop recording and send' : 'Record voice message'
              }
              onClick={() => void handleVoiceTap()}
              disabled={
                chatBlockedByDeal || isUploadingPhoto || isUploadingVoice || !currentUser?.email
              }
            >
              <svg className="h-6 w-6" fill="currentColor" viewBox="0 0 24 24" aria-hidden>
                <path d="M12 14c1.66 0 3-1.34 3-3V5c0-1.66-1.34-3-3-3S9 3.34 9 5v6c0 1.66 1.34 3 3 3zm5.91-3c-.49 0-.9.36-.98.85C16.52 14.2 14.47 16 12 16s-4.52-1.8-4.93-4.15c-.08-.49-.49-.85-.98-.85-.61 0-1.09.54-1 1.14.49 3 2.89 5.35 5.91 5.78V20c0 .55.45 1 1 1s1-.45 1-1v-2.08c3.02-.43 5.42-2.78 5.91-5.78.1-.6-.39-1.14-1-1.14z" />
              </svg>
            </button>
            <div className="flex min-h-[40px] min-w-0 flex-1 items-center rounded-[20px] border border-transparent bg-[#F0F2F5] px-3 py-1.5 focus-within:border-[#0084FF]/30 focus-within:bg-white focus-within:ring-1 focus-within:ring-[#0084FF]/20">
              <input
                id="message-input"
                type="text"
                value={messageText}
                onChange={e => handleComposerChange(e.target.value)}
                onBlur={handleComposerBlur}
                onKeyDown={e => {
                  if (e.key === 'Enter' && !e.shiftKey) {
                    e.preventDefault();
                    handleSendMessage();
                  }
                }}
                placeholder={
                  chatBlockedByDeal
                    ? t('deal.waitingForSeller', { defaultValue: 'Waiting for seller…' })
                    : voiceRecorder.isRecording
                      ? 'Recording… tap mic to send'
                      : isUploadingPhoto || isUploadingVoice
                        ? 'Uploading…'
                        : 'Message…'
                }
                disabled={
                  chatBlockedByDeal ||
                  isUploadingPhoto ||
                  isUploadingVoice ||
                  voiceRecorder.isRecording
                }
                className="w-full bg-transparent py-1.5 text-[15px] text-gray-900 outline-none placeholder:text-gray-500 disabled:opacity-60"
                autoComplete="off"
                autoCorrect="on"
              />
            </div>
            <button
              type="button"
              onClick={handleSendMessage}
              disabled={
                chatBlockedByDeal ||
                !messageText.trim() ||
                isUploadingPhoto ||
                isUploadingVoice ||
                voiceRecorder.isRecording
              }
              className={`mb-0.5 flex h-10 w-10 shrink-0 items-center justify-center rounded-full transition-opacity ${
                messageText.trim()
                  ? 'bg-[#0084FF] text-white shadow-md active:scale-95'
                  : 'cursor-not-allowed bg-[#E4E6EB] text-gray-400'
              }`}
              aria-label="Send"
            >
              <svg className="ml-0.5 h-5 w-5" fill="currentColor" viewBox="0 0 24 24" aria-hidden>
                <path d="M2.01 21L23 12 2.01 3 2 10l15 2-15 2z" />
              </svg>
            </button>
          </div>
        </div>
      </div>
    );
  }

  // Show conversation list
  return (
    <div
      className="min-h-full"
      style={{ background: 'linear-gradient(180deg, #F8FAFC 0%, #FFFFFF 100%)' }}
    >
      {/* Premium obsidian header */}
      <div
        className="relative sticky top-0 z-30 overflow-hidden px-5"
        style={{
          paddingTop: 'max(1.1rem, env(safe-area-inset-top, 0px))',
          paddingBottom: '1.25rem',
          background: 'linear-gradient(180deg, #0B0B0F 0%, #16161D 70%, #1C1C24 100%)',
          boxShadow: '0 10px 30px -12px rgba(0,0,0,0.55)',
        }}
      >
        <div aria-hidden className="pointer-events-none absolute inset-0">
          <div
            className="absolute -left-16 -top-20 h-64 w-64 rounded-full"
            style={{
              background: 'radial-gradient(closest-side, rgba(255,107,53,0.18), transparent 70%)',
            }}
          />
          <div
            className="absolute -bottom-24 -right-16 h-72 w-72 rounded-full"
            style={{
              background: 'radial-gradient(closest-side, rgba(168,135,255,0.10), transparent 70%)',
            }}
          />
          <div
            className="absolute inset-x-0 bottom-0 h-px"
            style={{
              background:
                'linear-gradient(90deg, transparent, rgba(255,255,255,0.10), transparent)',
            }}
          />
        </div>

        <div className="relative z-10 mb-3 flex items-center gap-2">
          <span className="text-[10.5px] font-semibold uppercase tracking-[0.22em] text-white/45">
            {inboxRole === 'seller' ? 'Seller inbox' : 'Inbox'}
          </span>
        </div>

        <div className="relative z-10 flex items-end justify-between gap-3">
          <div className="min-w-0">
            <h1
              className="font-semibold tracking-tight text-white"
              style={{ fontSize: 24, lineHeight: 1.1, letterSpacing: '-0.03em' }}
            >
              {t('mobileInbox.title')}
              <span className="font-light text-white/40">.</span>
            </h1>
            <p className="mt-1.5 max-w-[80vw] truncate text-[12px] font-medium text-white/55">
              {conversations.length > 0 ? (
                <>
                  {inboxRole === 'seller'
                    ? t('mobileInbox.sellerThreadSummary', { count: conversations.length })
                    : t('mobileInbox.buyerThreadSummary', { count: conversations.length })}
                  {unreadCount > 0
                    ? ` · ${t('mobileInbox.unreadLine', { count: unreadCount })}`
                    : ''}
                </>
              ) : (
                t('mobileInbox.emptySubtitle')
              )}
            </p>
          </div>
          {unreadCount > 0 && (
            <span
              className="inline-flex shrink-0 items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-bold text-white"
              style={{
                background: 'linear-gradient(135deg, #FF8456, #FF6B35)',
                boxShadow: '0 8px 18px -8px rgba(255,107,53,0.55)',
              }}
            >
              {unreadCount > 99 ? '99+' : unreadCount} new
            </span>
          )}
        </div>
      </div>

      {/* Search + filter bar */}
      <div
        className="sticky z-20 px-4 py-3"
        style={{
          top: 'calc(env(safe-area-inset-top, 0px) + 96px)',
          background: 'rgba(255,255,255,0.85)',
          backdropFilter: 'saturate(180%) blur(14px)',
          WebkitBackdropFilter: 'saturate(180%) blur(14px)',
          borderBottom: '1px solid rgba(15, 23, 42, 0.06)',
        }}
      >
        <div className="relative mb-2.5">
          <input
            type="text"
            value={searchQuery}
            onChange={e => setSearchQuery(e.target.value)}
            placeholder="Search conversations…"
            className="w-full rounded-full py-2.5 pl-10 pr-3 text-[13px] font-medium text-slate-900 outline-none"
            style={{ background: 'rgba(15,23,42,0.05)', border: '1px solid rgba(15,23,42,0.06)' }}
          />
          <svg
            className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400"
            fill="none"
            stroke="currentColor"
            viewBox="0 0 24 24"
            strokeWidth={2}
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden
          >
            <path d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z" />
          </svg>
        </div>
        <div className="scrollbar-hide -mx-1 flex gap-1.5 overflow-x-auto px-1">
          {(
            [
              { key: 'all', label: 'All', count: conversations.length },
              { key: 'unread', label: 'Unread', count: unreadCount },
              { key: 'read', label: 'Read', count: undefined },
            ] as { key: 'all' | 'unread' | 'read'; label: string; count?: number }[]
          ).map(f => {
            const active = filterMode === f.key;
            return (
              <button
                key={f.key}
                type="button"
                onClick={() => setFilterMode(f.key)}
                className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-full px-3 py-1.5 text-[12px] font-semibold transition-all active:scale-95"
                style={{
                  background: active ? '#0B0B0F' : 'rgba(15,23,42,0.04)',
                  color: active ? '#FFFFFF' : '#475569',
                  border: active ? '1px solid #0B0B0F' : '1px solid rgba(15,23,42,0.06)',
                }}
                aria-label={`Show ${f.label.toLowerCase()} conversations`}
              >
                {f.label}
                {typeof f.count === 'number' && f.count > 0 && (
                  <span
                    className="inline-flex h-[18px] min-w-[18px] items-center justify-center rounded-full px-1.5 text-[10px] font-bold"
                    style={{
                      background: active ? 'rgba(255,255,255,0.18)' : '#FF6B35',
                      color: '#FFFFFF',
                    }}
                  >
                    {f.count > 99 ? '99+' : f.count}
                  </span>
                )}
              </button>
            );
          })}
          {onArchiveConversation && (
            <button
              type="button"
              onClick={() => setInboxView(v => (v === 'active' ? 'archived' : 'active'))}
              className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-full px-3 py-1.5 text-[12px] font-semibold transition-transform active:scale-95"
              style={{
                background: inboxView === 'archived' ? '#0B0B0F' : 'rgba(15,23,42,0.04)',
                color: inboxView === 'archived' ? '#FFFFFF' : '#475569',
                border:
                  inboxView === 'archived' ? '1px solid #0B0B0F' : '1px solid rgba(15,23,42,0.06)',
              }}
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
          {onMarkAllAsRead && unreadCount > 0 && inboxView === 'active' && (
            <button
              type="button"
              onClick={() => void onMarkAllAsRead(inboxRole)}
              className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-full px-3 py-1.5 text-[12px] font-semibold transition-transform active:scale-95"
              style={{ background: 'rgba(37,99,235,0.10)', color: '#1D4ED8' }}
              aria-label="Mark all conversations as read"
            >
              Mark all read
            </button>
          )}
        </div>
      </div>

      {/* Conversation List */}
      <div>
        {filteredConversations.length === 0 ? (
          <div className="px-4 pt-6">
            <div
              className="rounded-3xl px-6 py-12 text-center"
              style={{
                background: 'linear-gradient(180deg, #FFFFFF, #FAFAFC)',
                border: '1px solid rgba(15,23,42,0.06)',
                boxShadow: '0 1px 2px rgba(15,23,42,0.04), 0 8px 24px -16px rgba(15,23,42,0.20)',
              }}
            >
              <div
                className="mx-auto mb-3 grid h-14 w-14 place-items-center rounded-2xl"
                style={{
                  background:
                    'linear-gradient(135deg, rgba(16,185,129,0.10), rgba(5,150,105,0.18))',
                  color: '#047857',
                }}
              >
                <svg
                  width="24"
                  height="24"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.7"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  aria-hidden
                >
                  <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" />
                </svg>
              </div>
              <h4
                className="mb-1 text-[16px] font-semibold tracking-tight text-slate-900"
                style={{ letterSpacing: '-0.01em' }}
              >
                No conversations
              </h4>
              <p className="mx-auto max-w-sm text-[12.5px] font-medium leading-relaxed text-slate-500">
                {searchQuery ? 'Try a different search.' : 'New chats will appear here.'}
              </p>
            </div>
          </div>
        ) : (
          filteredConversations.map(conv => {
            const lastMessage = getLastVisibleMessageForViewer(conv, inboxRole);
            const counterpart = getCounterpartLabel(conv);
            const preview = getThreadLastMessagePreview(lastMessage, {
              otherLabel: counterpart,
              viewer: inboxRole,
            });
            const isUnread =
              inboxRole === 'customer' ? !conv.isReadByCustomer : !conv.isReadBySeller;
            const isOpen = swipeOpen?.id === conv.id;
            const openSide = isOpen ? swipeOpen.side : null;
            const initials = (counterpart || 'C')
              .split(' ')
              .map(s => s.charAt(0))
              .slice(0, 2)
              .join('')
              .toUpperCase();
            const peerOnline = chatPeerOnlineByConversationId?.[conv.id];

            return (
              <div
                key={conv.id}
                className="relative overflow-hidden"
                style={{ background: '#FFFFFF', borderBottom: '1px solid rgba(15,23,42,0.05)' }}
                onTouchStart={handleSwipeStart}
                onTouchMove={handleSwipeMove}
                onTouchEnd={() => handleSwipeEnd(conv.id)}
                onClick={() => {
                  if (isOpen) {
                    setSwipeOpen(null);
                    return;
                  }
                  handleSelectConversation(conv);
                }}
              >
                {/* Swipe right → report (panel on the left) */}
                <div
                  className={`absolute bottom-0 left-0 top-0 z-0 flex w-28 items-stretch transition-transform duration-200 ease-out ${
                    openSide === 'report' ? 'translate-x-0' : '-translate-x-full'
                  }`}
                >
                  <button
                    type="button"
                    onClick={e => {
                      e.stopPropagation();
                      onFlagContent('conversation', conv.id, 'User reported from inbox swipe');
                      setSwipeOpen(null);
                    }}
                    className="flex h-full w-28 flex-1 items-center justify-center gap-1.5 px-1 text-[12px] font-semibold text-white"
                    style={{ background: 'linear-gradient(135deg, #EA580C 0%, #C2410C 100%)' }}
                    aria-label="Report conversation"
                  >
                    <svg
                      className="h-4 w-4 shrink-0"
                      fill="none"
                      stroke="currentColor"
                      viewBox="0 0 24 24"
                      strokeWidth={2.2}
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      aria-hidden
                    >
                      <path d="M4 21V4M4 14h12l-2-3 2-3H4" />
                    </svg>
                    Report
                  </button>
                </div>

                {isUnread && (
                  <span
                    aria-hidden
                    className="pointer-events-none absolute bottom-3.5 left-0 top-3.5 z-20 w-[3px] rounded-r-full"
                    style={{ background: 'linear-gradient(180deg, #FF8456, #FF6B35)' }}
                  />
                )}
                <div
                  className={`relative z-10 flex items-start gap-3 bg-white px-4 py-3.5 transition-transform duration-200 ease-out ${
                    openSide === 'delete'
                      ? '-translate-x-28'
                      : openSide === 'report'
                        ? 'translate-x-28'
                        : 'translate-x-0'
                  }`}
                >
                  <div className="relative shrink-0">
                    <div
                      className="grid h-11 w-11 place-items-center rounded-xl text-[13px] font-bold tracking-tight text-white"
                      style={{
                        background: 'linear-gradient(160deg, #1F1F28 0%, #0E0E13 100%)',
                        border: '1px solid rgba(255,255,255,0.06)',
                      }}
                    >
                      {initials}
                    </div>
                    {peerOnline && (
                      <span
                        aria-hidden
                        className="absolute -bottom-0.5 -right-0.5 h-3 w-3 rounded-full"
                        style={{ background: '#10B981', boxShadow: '0 0 0 2px #FFFFFF' }}
                      />
                    )}
                    {!peerOnline && isUnread && (
                      <span
                        aria-hidden
                        className="absolute -right-0.5 -top-0.5 h-2.5 w-2.5 rounded-full"
                        style={{ background: '#FF6B35', boxShadow: '0 0 0 2px #FFFFFF' }}
                      />
                    )}
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-baseline justify-between gap-2">
                      <h3
                        className={`truncate text-[14px] tracking-tight ${isUnread ? 'font-bold text-slate-900' : 'font-semibold text-slate-800'}`}
                        style={{ letterSpacing: '-0.01em' }}
                      >
                        {counterpart}
                      </h3>
                      <span className="shrink-0 whitespace-nowrap text-[10.5px] font-medium text-slate-400">
                        {formatRelativeTime(conv.lastMessageAt)}
                      </span>
                    </div>
                    <p className="mt-0.5 truncate text-[11px] font-medium text-slate-500">
                      {conv.vehicleName}
                    </p>
                    <p
                      className={`mt-1 truncate text-[12.5px] ${isUnread ? 'font-semibold text-slate-700' : 'text-slate-500'}`}
                    >
                      {preview.prefix && (
                        <span className="font-normal text-slate-400">{preview.prefix}</span>
                      )}
                      {preview.text}
                    </p>
                    {inboxRole === 'seller' && onSetConversationReadState && (
                      <div className="mt-2">
                        <button
                          type="button"
                          onClick={e => {
                            e.stopPropagation();
                            onSetConversationReadState(conv.id, isUnread);
                          }}
                          className="inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[10.5px] font-semibold transition-transform active:scale-95"
                          style={{
                            background: isUnread ? 'rgba(37,99,235,0.08)' : 'rgba(71,85,105,0.06)',
                            color: isUnread ? '#1D4ED8' : '#475569',
                          }}
                          aria-label={
                            isUnread ? 'Mark conversation as read' : 'Mark conversation as unread'
                          }
                        >
                          {isUnread ? 'Mark read' : 'Mark unread'}
                        </button>
                      </div>
                    )}
                  </div>
                  <span className="mt-1 shrink-0 text-slate-300">
                    <svg
                      width="16"
                      height="16"
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="2"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      aria-hidden
                    >
                      <path d="M9 18l6-6-6-6" />
                    </svg>
                  </span>
                </div>

                {/* Swipe left → archive / delete (panel on the right) */}
                <div
                  className={`absolute bottom-0 right-0 top-0 z-0 flex w-36 items-stretch transition-transform duration-200 ease-out ${
                    openSide === 'delete' ? 'translate-x-0' : 'translate-x-full'
                  }`}
                >
                  {onArchiveConversation || onDeleteConversation ? (
                    <div className="flex h-full w-36 flex-col">
                      {onArchiveConversation && (
                        <button
                          type="button"
                          onClick={e => {
                            e.stopPropagation();
                            handleArchiveConversation(conv.id, inboxView !== 'archived');
                          }}
                          className="flex h-1/2 w-full flex-1 items-center justify-center gap-1 px-1 text-[11px] font-semibold text-white"
                          style={{
                            background: 'linear-gradient(135deg, #F97316 0%, #EA580C 100%)',
                          }}
                          aria-label={
                            inboxView === 'archived'
                              ? 'Restore conversation'
                              : 'Archive conversation'
                          }
                        >
                          {inboxView === 'archived' ? 'Restore' : 'Archive'}
                        </button>
                      )}
                      {onDeleteConversation && inboxView !== 'archived' && !conv.hasDeal && (
                        <button
                          type="button"
                          onClick={e => {
                            e.stopPropagation();
                            handleDeleteConversation(conv.id, conv.hasDeal);
                          }}
                          className="flex h-1/2 w-full flex-1 items-center justify-center gap-1 px-1 text-[11px] font-semibold text-white"
                          style={{
                            background: 'linear-gradient(135deg, #64748B 0%, #1E293B 100%)',
                          }}
                          aria-label="Delete conversation"
                        >
                          Delete
                        </button>
                      )}
                    </div>
                  ) : (
                    <div className="h-full w-36 bg-slate-200" aria-hidden />
                  )}
                </div>
              </div>
            );
          })
        )}
      </div>
    </div>
  );
};

export default MobileInbox;
