import { logInfo } from '../utils/logger.js';

import React, { useState, useRef, useEffect, useMemo, memo } from 'react';
import { createPortal } from 'react-dom';
import type { Conversation, ChatMessage } from '../types';
import ReadReceiptIcon, { OfferMessage, TestDriveMessage } from './ReadReceiptIcon';
import { telHrefFromRawPhone, phoneDisplayCompact } from '../utils/numberUtils';
import { uploadImage, uploadChatAudio } from '../services/imageUploadService';
import { ChatMessageImage } from './ChatMessageImage';
import { ChatMessageVoice } from './ChatMessageVoice';
import { useVoiceRecorder } from '../hooks/useVoiceRecorder';
import { filterMessagesForViewer } from '../utils/conversationView';
import { isOfferChatMessage } from '../utils/isOfferChatMessage';
import { useVisualViewportBottomInset } from '../hooks/useVisualViewportBottomInset';
import {
  scrollContainerToBottom,
  scrollContainerToShowElement,
} from '../utils/scrollWithinContainer.js';
import { DealRoomSection } from './chat/DealRoomSection';
import { useDealRoomForConversation } from '../hooks/useDealRoomForConversation';
import { useApp } from './AppProvider';
import { useIsMobileApp } from '../hooks/useIsMobileApp';
import { mobileChatBottomClearancePx } from '../utils/mobileChatClearance';

interface ChatWidgetProps {
  conversation: Conversation;
  currentUserRole: 'customer' | 'seller';
  currentUserEmail?: string;
  otherUserName: string;
  onClose: () => void;
  onSendMessage: (messageText: string, type?: ChatMessage['type'], payload?: any) => void;
  typingStatus: { conversationId: string; userRole: 'customer' | 'seller' } | null;
  onUserTyping: (conversationId: string, userRole: 'customer' | 'seller') => void;
  onUserStoppedTyping?: (conversationId: string) => void;
  uploaderEmail?: string;
  onMarkMessagesAsRead: (conversationId: string, readerRole: 'customer' | 'seller') => void;
  onFlagContent: (type: 'vehicle' | 'conversation', id: number | string, reason: string) => void;
  onTestDriveResponse?: (
    conversationId: string,
    messageId: number,
    newStatus: 'confirmed' | 'rejected'
  ) => void;
  onClearChat?: (conversationId: string) => void | Promise<void>;
  /** Hide from inbox without deleting (deal history preserved). */
  onArchiveConversation?: (conversationId: string, archived?: boolean) => void | Promise<void>;
  /** Permanently delete when no deal is linked. */
  onDeleteConversation?: (conversationId: string) => void | Promise<void>;
  onStartCall?: (phone: string) => void;
  callTargetPhone?: string;
  callTargetName?: string;
  isInlineLaunch?: boolean;
  otherUserOnline?: boolean; // Online/offline status
  /** Toggle thread-level read state (list + badges); optional. */
  onSetConversationReadState?: (conversationId: string, isRead: boolean) => void;
}

const EMOJIS = ['😀', '😂', '👍', '❤️', '🙏', '😊', '🔥', '🎉', '🚗', '🤔', '👋', '👀'];

const TypingIndicator: React.FC<{ name: string }> = ({ name }) => (
  <div className="flex items-start">
    <div className="flex max-w-lg items-center space-x-2 rounded-xl bg-reride-light-gray px-4 py-3 text-reride-text-dark dark:bg-brand-gray-700 dark:text-brand-gray-200">
      <span className="text-sm font-medium">{name} is typing</span>
      <div className="h-1.5 w-1.5 animate-bounce rounded-full bg-brand-gray-500 [animation-delay:-0.3s] dark:bg-brand-gray-400"></div>
      <div className="h-1.5 w-1.5 animate-bounce rounded-full bg-brand-gray-500 [animation-delay:-0.15s] dark:bg-brand-gray-400"></div>
      <div className="h-1.5 w-1.5 animate-bounce rounded-full bg-brand-gray-500 dark:bg-brand-gray-400"></div>
    </div>
  </div>
);

export const ChatWidget: React.FC<ChatWidgetProps> = memo(
  ({
    conversation,
    currentUserRole,
    currentUserEmail,
    otherUserName,
    onClose,
    onSendMessage,
    typingStatus,
    onUserTyping,
    onUserStoppedTyping,
    onMarkMessagesAsRead,
    onFlagContent,
    onTestDriveResponse,
    onClearChat,
    onArchiveConversation,
    onDeleteConversation,
    onStartCall,
    callTargetPhone,
    callTargetName,
    isInlineLaunch,
    otherUserOnline,
    uploaderEmail,
    onSetConversationReadState,
  }) => {
    const { runIfConfirmed, currentView } = useApp();
    const [inputText, setInputText] = useState('');
    const [isMinimized, setIsMinimized] = useState(!isInlineLaunch); // Inline launches (CTA click) start opened
    const [showEmojiPicker, setShowEmojiPicker] = useState(false);
    const [isExiting, setIsExiting] = useState(false);
    const [isMobile, setIsMobile] = useState(false);
    const [isAnimating, setIsAnimating] = useState(false);
    const [hasOpenedOnce, setHasOpenedOnce] = useState(false);
    const [userManuallyClosed, setUserManuallyClosed] = useState(false); // Track if user explicitly closed
    const [isUploadingPhoto, setIsUploadingPhoto] = useState(false);
    const [isUploadingVoice, setIsUploadingVoice] = useState(false);
    const [attachError, setAttachError] = useState<string | null>(null);
    const {
      dealLead,
      setDealLead,
      dealLeadLoading,
      dealPanelOpen,
      setDealPanelOpen,
      dealRoomError,
      chatBlockedByDeal,
      focusDealRoom,
      handleStartDealRoom,
    } = useDealRoomForConversation(conversation, { currentUserRole });
    const [moreMenuOpen, setMoreMenuOpen] = useState(false);
    const voiceRecorder = useVoiceRecorder();

    useEffect(() => {
      if (userManuallyClosed || isExiting) return;
      setIsMinimized(!isInlineLaunch);
      if (isInlineLaunch) setHasOpenedOnce(true);
    }, [isInlineLaunch, conversation.id, userManuallyClosed, isExiting]);

    useEffect(() => {
      setMoreMenuOpen(false);
    }, [conversation.id]);

    const visibleMessages = useMemo(
      () => filterMessagesForViewer(conversation, currentUserRole),
      [conversation, currentUserRole]
    );

    const firstUnreadMessageId = useMemo(() => {
      const otherSender = currentUserRole === 'customer' ? 'seller' : 'user';
      const first = visibleMessages.find(m => m.sender === otherSender && !m.isRead);
      return first ? String(first.id) : null;
    }, [visibleMessages, currentUserRole]);

    // Detect mobile on mount and resize
    useEffect(() => {
      const checkMobile = () => setIsMobile(window.innerWidth < 768);
      checkMobile();
      window.addEventListener('resize', checkMobile);
      return () => window.removeEventListener('resize', checkMobile);
    }, []);

    const { isMobileApp } = useIsMobileApp();
    const bottomTabBarRowPx = mobileChatBottomClearancePx(isMobile, isMobileApp, currentView);
    const keyboardInset = useVisualViewportBottomInset();
    // Auto-open chat when conversation starts (even with no messages) or has new messages
    // BUT only if user hasn't manually closed it
    useEffect(() => {
      // Don't auto-open if user has manually closed the chat or if exiting
      if (userManuallyClosed || isExiting) {
        return;
      }

      // Auto-open when conversation is first set (even with no messages)
      if (!hasOpenedOnce) {
        if (process.env.NODE_ENV === 'development') {
          logInfo('🔧 Auto-opening chat - conversation initialized', {
            conversationId: conversation.id,
            hasMessages: visibleMessages.length > 0,
          });
        }
        setIsMinimized(false);
        setHasOpenedOnce(true);
      } else if (visibleMessages.length > 0 && isMinimized && !userManuallyClosed && !isExiting) {
        // Also auto-open if new messages arrive while minimized (only if not manually closed and not exiting)
        if (process.env.NODE_ENV === 'development') {
          logInfo('🔧 Auto-opening chat - new messages received');
        }
        setIsMinimized(false);
      }
    }, [
      conversation.id,
      visibleMessages.length,
      hasOpenedOnce,
      isMinimized,
      userManuallyClosed,
      isExiting,
    ]);

    // Reset states when conversation changes
    useEffect(() => {
      setHasOpenedOnce(false);
      setUserManuallyClosed(false); // Reset manual close flag for new conversation
      lastMarkReadSignatureRef.current = '';
    }, [conversation.id]);

    const messagesContainerRef = useRef<HTMLDivElement>(null);
    const chatEndRef = useRef<HTMLDivElement>(null);
    const firstUnreadRef = useRef<HTMLDivElement>(null);
    const emojiPickerRef = useRef<HTMLDivElement>(null);
    const attachmentInputRef = useRef<HTMLInputElement>(null);
    const typingStopTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
    const lastMarkReadSignatureRef = useRef<string>('');

    useEffect(() => {
      if (isMinimized) return;
      const container = messagesContainerRef.current;
      if (!container) return;
      if (firstUnreadRef.current) {
        scrollContainerToShowElement(container, firstUnreadRef.current, {
          behavior: 'smooth',
          block: 'center',
        });
        return;
      }
      scrollContainerToBottom(container, 'smooth');
    }, [visibleMessages, typingStatus, firstUnreadMessageId, isMinimized]);

    const lastMessageId =
      visibleMessages.length > 0 ? visibleMessages[visibleMessages.length - 1]?.id : undefined;

    useEffect(() => {
      // Only mark as read when the chat window is actually open. Also debounce rapid
      // message bursts (e.g. several realtime events in quick succession) into a single
      // server call so we don't write-amplify the conversations table.
      if (isMinimized) return;
      const sig = `${conversation.id}:${String(lastMessageId ?? '')}:${currentUserRole}`;
      if (lastMarkReadSignatureRef.current === sig) return;
      const handle = setTimeout(() => {
        lastMarkReadSignatureRef.current = sig;
        onMarkMessagesAsRead(conversation.id, currentUserRole);
      }, 500);
      return () => clearTimeout(handle);
    }, [conversation.id, currentUserRole, lastMessageId, isMinimized, onMarkMessagesAsRead]);

    useEffect(() => {
      const closeIfOutside = (target: EventTarget | null) => {
        if (
          emojiPickerRef.current &&
          target instanceof Node &&
          !emojiPickerRef.current.contains(target)
        ) {
          setShowEmojiPicker(false);
        }
      };
      const onMouseDown = (event: MouseEvent) => closeIfOutside(event.target);
      const onTouchStart = (event: TouchEvent) =>
        closeIfOutside(event.targetTouches[0]?.target ?? null);
      document.addEventListener('mousedown', onMouseDown);
      document.addEventListener('touchstart', onTouchStart, { passive: true });
      return () => {
        document.removeEventListener('mousedown', onMouseDown);
        document.removeEventListener('touchstart', onTouchStart);
      };
    }, []);

    const scheduleTypingStop = () => {
      if (typingStopTimerRef.current) clearTimeout(typingStopTimerRef.current);
      typingStopTimerRef.current = setTimeout(() => {
        onUserStoppedTyping?.(conversation.id);
        typingStopTimerRef.current = null;
      }, 1500);
    };

    const handleInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
      const v = e.target.value;
      setInputText(v);
      setAttachError(null);
      if (v.trim()) {
        onUserTyping(conversation.id, currentUserRole);
        scheduleTypingStop();
      } else {
        if (typingStopTimerRef.current) clearTimeout(typingStopTimerRef.current);
        onUserStoppedTyping?.(conversation.id);
      }
    };

    const handleSendMessage = (e: React.FormEvent) => {
      e.preventDefault();
      if (!inputText.trim()) return;
      if (typingStopTimerRef.current) clearTimeout(typingStopTimerRef.current);
      onUserStoppedTyping?.(conversation.id);
      if (process.env.NODE_ENV === 'development') {
        logInfo('🔧 ChatWidget sending message:', inputText);
      }
      onSendMessage(inputText);
      setInputText('');
    };

    const handlePhotoChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
      const file = e.target.files?.[0];
      e.target.value = '';
      if (!file || !uploaderEmail) {
        if (!uploaderEmail) setAttachError('Sign in to send photos.');
        return;
      }
      setIsUploadingPhoto(true);
      setAttachError(null);
      if (typingStopTimerRef.current) clearTimeout(typingStopTimerRef.current);
      onUserStoppedTyping?.(conversation.id);
      try {
        const result = await uploadImage(file, 'chat-messages', uploaderEmail);
        if (!result.success || !result.url) {
          setAttachError(result.error || 'Upload failed');
          return;
        }
        const cap = inputText.trim();
        onSendMessage(cap || '📷 Photo', 'image', { imageUrl: result.url });
        setInputText('');
      } catch {
        setAttachError('Upload failed. Try again.');
      } finally {
        setIsUploadingPhoto(false);
      }
    };

    const handleVoiceTap = async () => {
      if (!uploaderEmail) {
        setAttachError('Sign in to send voice notes.');
        return;
      }
      setAttachError(null);
      if (voiceRecorder.isRecording) {
        if (typingStopTimerRef.current) clearTimeout(typingStopTimerRef.current);
        onUserStoppedTyping?.(conversation.id);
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
            setAttachError(result.error || 'Voice upload failed');
            return;
          }
          onSendMessage('🎤 Voice message', 'voice', {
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
      return () => {
        if (typingStopTimerRef.current) clearTimeout(typingStopTimerRef.current);
      };
    }, []);

    const handleEmojiClick = (emoji: string) => {
      setInputText(prev => prev + emoji);
      setShowEmojiPicker(false);
    };

    const handleClose = (e?: React.MouseEvent) => {
      if (e) {
        e.stopPropagation();
        e.preventDefault();
      }

      if (process.env.NODE_ENV === 'development') {
        logInfo('🔧 ChatWidget: handleClose called', {
          isExiting,
          isMinimized,
          conversationId: conversation.id,
        });
      }

      // Prevent multiple close calls
      if (isExiting) {
        if (process.env.NODE_ENV === 'development') {
          logInfo('🔧 ChatWidget: Already closing, ignoring duplicate close call');
        }
        return;
      }

      // Set states immediately
      setUserManuallyClosed(true); // Mark that user explicitly closed
      setIsExiting(true);
      setIsMinimized(true); // Ensure it's minimized before closing
      setShowEmojiPicker(false); // Close emoji picker if open

      // Close immediately - call onClose directly
      try {
        if (process.env.NODE_ENV === 'development') {
          logInfo('🔧 ChatWidget: Calling onClose callback immediately');
        }
        // Call onClose directly - no delays
        onClose();
      } catch (error) {
        console.error('❌ Error closing chat:', error);
        // Fallback: try again after a very short delay
        setTimeout(() => {
          try {
            onClose();
          } catch (fallbackError) {
            console.error('❌ Fallback close also failed:', fallbackError);
          }
        }, 50);
      }
    };

    const handleFlagClick = (e: React.MouseEvent) => {
      e.stopPropagation();
      if (conversation && !conversation.isFlagged) {
        void runIfConfirmed('Are you sure you want to report this conversation for review?', () => {
          const reason = window.prompt(
            'Please provide a reason for reporting this conversation (optional):'
          );
          if (reason !== null) {
            onFlagContent('conversation', conversation.id, reason || 'No reason provided');
          }
        });
      }
    };

    const senderType = currentUserRole === 'customer' ? 'user' : 'seller';
    const otherUserRole = currentUserRole === 'customer' ? 'seller' : 'customer';

    const mobileCallHref = callTargetPhone ? telHrefFromRawPhone(callTargetPhone) : null;
    const mobileCallLabel = callTargetPhone ? phoneDisplayCompact(callTargetPhone) : '';

    const threadIsRead =
      currentUserRole === 'seller' ? conversation.isReadBySeller : conversation.isReadByCustomer;

    const hasLinkedDeal = Boolean(dealLead) || Boolean(conversation.hasDeal);
    const handleArchiveFromChat = () => {
      if (!onArchiveConversation) return;
      setMoreMenuOpen(false);
      void runIfConfirmed(
        'Archive this conversation? It will be hidden from your inbox. Deal and message history stay intact.',
        () => {
          void Promise.resolve(onArchiveConversation(conversation.id, true)).then(() => {
            onClose();
          });
        }
      );
    };

    const handleDeleteFromChat = () => {
      if (!onDeleteConversation) return;
      if (hasLinkedDeal) {
        handleArchiveFromChat();
        return;
      }
      setMoreMenuOpen(false);
      void runIfConfirmed(
        'Delete this conversation? This cannot be undone.',
        () => {
          void Promise.resolve(onDeleteConversation(conversation.id)).then(() => {
            onClose();
          });
        },
        { variant: 'danger' }
      );
    };

    // Handle minimize/maximize with animation
    const handleToggleMinimize = () => {
      if (!isMinimized) {
        setUserManuallyClosed(true);
        setIsAnimating(true);
        setTimeout(() => {
          setIsMinimized(true);
          setIsAnimating(false);
        }, 300);
      } else {
        setIsMinimized(false);
        setUserManuallyClosed(false); // Reset manual close flag when user manually opens
      }
    };

    const unreadCount = visibleMessages.filter(msg => {
      return msg.sender !== senderType && msg.sender !== 'system' && !msg.isRead;
    }).length;

    // Use React Portal to render at document body level (like Facebook Messenger)
    // This ensures fixed positioning works correctly regardless of parent containers
    // Try to get document.body immediately, fallback to useEffect if not available
    const [portalTarget, setPortalTarget] = useState<HTMLElement | null>(() => {
      // Try to get document.body synchronously on initial render
      if (typeof document !== 'undefined' && document.body) {
        return document.body;
      }
      return null;
    });

    // Ensure document.body is available before setting portal target
    useEffect(() => {
      if (!portalTarget && typeof document !== 'undefined') {
        // If body isn't ready, try again after a short delay
        const checkBody = () => {
          if (document.body) {
            setPortalTarget(document.body);
            if (process.env.NODE_ENV === 'development') {
              logInfo('🔧 ChatWidget: Portal target set to document.body');
            }
          } else {
            // Retry after a short delay
            setTimeout(checkBody, 50);
          }
        };
        checkBody();
      } else if (portalTarget && process.env.NODE_ENV === 'development') {
        logInfo('🔧 ChatWidget: Portal target already set');
      }
    }, [portalTarget]);

    // Layer above mobile nav (z-40) but below modals (z-110).
    const FLOATING_Z_INDEX = isMinimized ? 90 : 100;

    // Floating chat button - ALWAYS visible
    const chatButton = (
      <div
        style={{
          position: 'fixed',
          bottom: isMobile
            ? `calc(20px + ${bottomTabBarRowPx}px + env(safe-area-inset-bottom, 0px))`
            : '24px',
          right: isMobile ? '20px' : '24px',
          zIndex: FLOATING_Z_INDEX,
          pointerEvents: 'auto',
          transition: 'transform 0.3s cubic-bezier(0.4, 0, 0.2, 1), opacity 0.3s ease',
          transform: isMinimized ? 'scale(1)' : 'scale(0.92)',
          opacity: isMinimized ? 1 : 0.85,
          // Ensure it's always on top
          isolation: 'isolate',
          // Force visibility
          visibility: 'visible',
          display: 'block',
        }}
        onClick={e => {
          // Prevent event bubbling
          e.stopPropagation();
        }}
      >
        <button
          onClick={e => {
            e.stopPropagation();
            if (process.env.NODE_ENV === 'development') {
              logInfo('🔧 Chat button clicked, isMinimized:', isMinimized);
            }
            handleToggleMinimize();
          }}
          className="relative flex h-14 w-16 items-center justify-center rounded-full font-semibold text-white shadow-2xl transition-all duration-300 hover:scale-105 active:scale-95"
          style={{
            background: 'linear-gradient(135deg, #5f48ff 0%, #7b5bff 100%)',
            boxShadow: '0 8px 24px rgba(95,72,255,0.35), 0 0 0 1px rgba(0,0,0,0.05)',
            cursor: 'pointer',
            border: 'none',
            outline: 'none',
            WebkitTapHighlightColor: 'transparent',
            userSelect: 'none',
            paddingLeft: isMinimized ? '10px' : '0px',
            paddingRight: isMinimized ? '12px' : '0px',
            gap: '8px',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
          }}
          aria-label={isMinimized ? 'Open chat' : 'Minimize chat'}
        >
          {isMinimized ? (
            <>
              <div className="flex h-8 w-8 items-center justify-center rounded-full bg-white/20 text-lg font-bold">
                {otherUserName.charAt(0).toUpperCase()}
              </div>
              <span className="max-w-[90px] truncate text-sm text-white">{otherUserName}</span>
            </>
          ) : (
            <svg
              xmlns="http://www.w3.org/2000/svg"
              className="h-6 w-6"
              fill="none"
              viewBox="0 0 24 24"
              stroke="currentColor"
            >
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M20 12H4" />
            </svg>
          )}
          {/* Notification badge if there are unread messages */}
          {unreadCount > 0 && isMinimized && (
            <span className="absolute -right-1 -top-1 flex h-5 min-w-[20px] animate-pulse items-center justify-center rounded-full bg-red-500 px-1.5 text-xs font-bold text-white">
              {unreadCount > 9 ? '9+' : unreadCount}
            </span>
          )}
        </button>
      </div>
    );

    // Chat window - slides up from bottom (like Facebook Messenger)
    const chatWindow = !isMinimized ? (
      <div
        className="flex flex-col overflow-hidden rounded-2xl bg-white shadow-2xl"
        style={{
          position: 'fixed',
          bottom: isMobile
            ? `calc(16px + ${bottomTabBarRowPx}px + env(safe-area-inset-bottom, 0px))`
            : '20px',
          right: isMobile ? '16px' : '20px',
          width: isMobile ? 'calc(100vw - 32px)' : '360px',
          maxWidth: 'calc(100vw - 32px)',
          height: isMobile
            ? `calc(100vh - ${80 + bottomTabBarRowPx}px - env(safe-area-inset-bottom, 0px))`
            : '460px',
          maxHeight: isMobile
            ? `calc(100vh - ${80 + bottomTabBarRowPx}px - env(safe-area-inset-bottom, 0px))`
            : 'calc(100vh - 80px)',
          zIndex: FLOATING_Z_INDEX,
          transition: 'transform 0.3s cubic-bezier(0.4, 0, 0.2, 1), opacity 0.3s ease',
          opacity: isExiting || isAnimating ? 0 : 1,
          transform: isExiting || isAnimating ? 'translateY(calc(100% + 20px))' : 'translateY(0)',
          pointerEvents: isExiting ? 'none' : 'auto',
          boxShadow: '0 12px 40px rgba(0,0,0,0.18), 0 0 0 1px rgba(0,0,0,0.04)',
          borderRadius: '16px',
        }}
        onClick={e => {
          // Prevent clicks inside chat from closing it
          e.stopPropagation();
        }}
      >
        {/* Header - Compact bar */}
        <div
          className="flex items-center justify-between border-b border-gray-200 bg-white px-4 py-3"
          onClick={e => e.stopPropagation()}
          onMouseDown={e => e.stopPropagation()}
        >
          <div className="flex min-w-0 flex-grow items-center gap-3">
            <div className="flex h-10 w-10 flex-shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-purple-500 to-indigo-500 text-white shadow-inner">
              <span className="text-sm font-semibold">{otherUserName.charAt(0).toUpperCase()}</span>
            </div>
            <div className="min-w-0 flex-grow">
              <div className="flex items-center gap-2">
                <h3 className="truncate text-sm font-semibold text-gray-900">{otherUserName}</h3>
                {/* Online/offline indicator */}
                {otherUserOnline !== undefined && (
                  <span
                    className={`h-2 w-2 flex-shrink-0 rounded-full ${otherUserOnline ? 'bg-green-500' : 'bg-gray-400'}`}
                    title={otherUserOnline ? 'Online' : 'Offline'}
                  />
                )}
              </div>
              <p className="truncate text-xs text-gray-500">{conversation.vehicleName}</p>
            </div>
          </div>
          <div className="flex shrink-0 items-center gap-0.5">
            {callTargetPhone && (!isMobile || !mobileCallHref) && (
              <button
                onClick={e => {
                  e.stopPropagation();
                  onStartCall
                    ? onStartCall(callTargetPhone)
                    : window.open(`tel:${callTargetPhone}`);
                }}
                className="rounded-full p-2 text-gray-500 transition-colors hover:bg-gray-100"
                aria-label={`Call ${callTargetName || 'contact'}`}
                title={`Call ${callTargetName || 'contact'}${mobileCallLabel ? ` · ${mobileCallLabel}` : ''}`}
              >
                <svg
                  xmlns="http://www.w3.org/2000/svg"
                  className="h-5 w-5"
                  viewBox="0 0 20 20"
                  fill="currentColor"
                >
                  <path
                    fillRule="evenodd"
                    d="M2.003 5.884c-.005-1.054.917-1.93 1.97-1.823 1.022.105 1.936.563 2.654 1.282l1.12 1.12a1 1 0 01.106 1.31l-.723 1.085c-.195.293-.164.68.09.935l3.142 3.142a.75 .75 0 00.935.09l1.085-.723a1 1 0 011.31.106l1.12 1.12a4.25 4.25 0 011.282 2.654c.107 1.053-.769 1.975-1.823 1.97-2.54-.012-5.02-.998-6.918-2.897-1.898-1.898-2.884-4.378-2.897-6.918z"
                    clipRule="evenodd"
                  />
                </svg>
              </button>
            )}
            <div className="relative">
              <button
                type="button"
                onClick={e => {
                  e.stopPropagation();
                  setMoreMenuOpen(o => !o);
                }}
                className="rounded-full p-2 text-gray-500 transition-colors hover:bg-gray-100"
                aria-expanded={moreMenuOpen}
                aria-haspopup="true"
                aria-label="More chat options"
              >
                <svg className="h-5 w-5" fill="currentColor" viewBox="0 0 24 24" aria-hidden>
                  <path d="M12 8c1.1 0 2-.9 2-2s-.9-2-2-2-2 .9-2 2 .9 2 2 2zm0 2c-1.1 0-2 .9-2 2s.9 2 2 2 2-.9 2-2-.9-2-2-2zm0 6c-1.1 0-2 .9-2 2s.9 2 2 2 2-.9 2-2-.9-2-2-2z" />
                </svg>
              </button>
              {moreMenuOpen && (
                <div
                  className="absolute right-0 top-full z-30 mt-1 w-52 rounded-xl border border-gray-200 bg-white py-1 shadow-lg"
                  role="menu"
                  tabIndex={-1}
                  onClick={e => e.stopPropagation()}
                  onKeyDown={e => {
                    if (e.key === 'Escape') setMoreMenuOpen(false);
                  }}
                >
                  {onSetConversationReadState && (
                    <button
                      type="button"
                      role="menuitem"
                      className="w-full px-4 py-2.5 text-left text-sm text-gray-900 hover:bg-gray-50 active:bg-gray-100"
                      onClick={() => {
                        setMoreMenuOpen(false);
                        onSetConversationReadState(conversation.id, !threadIsRead);
                      }}
                    >
                      {threadIsRead ? 'Mark as unread' : 'Mark as read'}
                    </button>
                  )}
                  {onClearChat && (
                    <button
                      type="button"
                      role="menuitem"
                      className="w-full px-4 py-2.5 text-left text-sm text-gray-900 hover:bg-gray-50 active:bg-gray-100"
                      onClick={() => {
                        setMoreMenuOpen(false);
                        void runIfConfirmed(
                          'Clear chat history for you only? You will not see earlier messages here. The other person still sees the full chat until they clear it.',
                          () => {
                            void onClearChat(conversation.id);
                          }
                        );
                      }}
                    >
                      Clear chat
                    </button>
                  )}
                  {onArchiveConversation && (
                    <button
                      type="button"
                      role="menuitem"
                      className="w-full px-4 py-2.5 text-left text-sm text-gray-900 hover:bg-gray-50 active:bg-gray-100"
                      onClick={handleArchiveFromChat}
                    >
                      Archive conversation
                    </button>
                  )}
                  {onDeleteConversation && !hasLinkedDeal && (
                    <button
                      type="button"
                      role="menuitem"
                      className="w-full px-4 py-2.5 text-left text-sm text-red-600 hover:bg-red-50 active:bg-red-100"
                      onClick={handleDeleteFromChat}
                    >
                      Delete conversation
                    </button>
                  )}
                  <div className="my-1 border-t border-gray-100" role="separator" />
                  <button
                    type="button"
                    role="menuitem"
                    disabled={conversation.isFlagged}
                    className="w-full px-4 py-2.5 text-left text-sm text-red-600 hover:bg-red-50 active:bg-red-100 disabled:text-gray-400 disabled:hover:bg-transparent"
                    onClick={e => {
                      setMoreMenuOpen(false);
                      handleFlagClick(e);
                    }}
                  >
                    {conversation.isFlagged ? 'Reported' : 'Report conversation'}
                  </button>
                </div>
              )}
            </div>
            <button
              onClick={e => {
                e.stopPropagation();
                handleToggleMinimize();
              }}
              className="rounded-full p-2 text-gray-500 transition-colors hover:bg-gray-100"
              aria-label="Minimize chat"
            >
              <svg
                xmlns="http://www.w3.org/2000/svg"
                className="h-5 w-5"
                fill="none"
                viewBox="0 0 24 24"
                stroke="currentColor"
              >
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M20 12H4" />
              </svg>
            </button>
            <button
              onClick={e => {
                e.stopPropagation();
                e.preventDefault();
                if (process.env.NODE_ENV === 'development') {
                  logInfo('🔧 Close button clicked - calling handleClose');
                }
                // Call handleClose directly without delay
                if (!isExiting) {
                  handleClose(e);
                }
              }}
              onMouseDown={e => {
                // Prevent event bubbling but don't close here (let onClick handle it)
                e.stopPropagation();
              }}
              onTouchStart={e => {
                e.stopPropagation();
              }}
              className="rounded-full p-2 text-gray-500 transition-colors hover:bg-gray-100 active:bg-gray-200 active:opacity-70"
              aria-label="Close chat"
              type="button"
              style={{
                pointerEvents: 'auto',
                cursor: 'pointer',
                WebkitTapHighlightColor: 'transparent',
                touchAction: 'manipulation',
                userSelect: 'none',
                zIndex: 1000, // Ensure button is clickable
              }}
            >
              <svg
                xmlns="http://www.w3.org/2000/svg"
                className="h-5 w-5"
                fill="none"
                viewBox="0 0 24 24"
                stroke="currentColor"
                strokeWidth={2.5}
              >
                <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
              </svg>
            </button>
          </div>
        </div>

        {isMobile && mobileCallHref && callTargetPhone && (
          <a
            href={mobileCallHref}
            onClick={e => {
              e.stopPropagation();
              if (onStartCall) {
                e.preventDefault();
                onStartCall(callTargetPhone);
              }
            }}
            className="flex w-full items-center justify-center gap-2 border-b border-gray-200 bg-gray-100 py-3 text-gray-800 active:bg-gray-200"
            aria-label={`Call ${callTargetName || 'contact'} ${mobileCallLabel}`.trim()}
          >
            <svg
              xmlns="http://www.w3.org/2000/svg"
              className="h-5 w-5 shrink-0 text-gray-600"
              viewBox="0 0 20 20"
              fill="currentColor"
              aria-hidden
            >
              <path
                fillRule="evenodd"
                d="M2.003 5.884c-.005-1.054.917-1.93 1.97-1.823 1.022.105 1.936.563 2.654 1.282l1.12 1.12a1 1 0 01.106 1.31l-.723 1.085c-.195.293-.164.68.09.935l3.142 3.142a.75 .75 0 00.935.09l1.085-.723a1 1 0 011.31.106l1.12 1.12a4.25 4.25 0 011.282 2.654c.107 1.053-.769 1.975-1.823 1.97-2.54-.012-5.02-.998-6.918-2.897-1.898-1.898-2.884-4.378-2.897-6.918z"
                clipRule="evenodd"
              />
            </svg>
            <span className="text-sm font-semibold tabular-nums">
              Call{' '}
              <span className="font-medium text-gray-600">
                {mobileCallLabel || callTargetPhone.trim()}
              </span>
            </span>
          </a>
        )}

        {currentUserEmail || (currentUserRole === 'customer' && conversation.vehicleId) ? (
          <DealRoomSection
            conversation={conversation}
            dealLead={dealLead}
            dealLeadLoading={dealLeadLoading}
            dealPanelOpen={dealPanelOpen}
            onTogglePanel={() => setDealPanelOpen(o => !o)}
            onDealLeadUpdated={setDealLead}
            currentUserRole={currentUserRole}
            currentUser={{
              email: currentUserEmail ?? '',
              name: '',
              role: currentUserRole === 'seller' ? 'seller' : 'customer',
              mobile: '',
              location: '',
              status: 'active',
              createdAt: '',
            }}
            onSendPipelineMessage={(messageText, type, payload) =>
              onSendMessage(messageText, type as ChatMessage['type'], payload)
            }
            onStartDealRoom={() => void handleStartDealRoom()}
            panelMaxHeightClass="max-h-[min(28vh,220px)]"
            toggleAccentClass="text-purple-600"
          />
        ) : null}

        {/* Messages - compact list */}
        <div
          ref={messagesContainerRef}
          className="relative flex-grow space-y-3 overflow-y-auto bg-gray-50 p-3"
          style={{ backgroundColor: '#F7F7F9' }}
        >
          {visibleMessages.length === 0 ? (
            <div className="flex h-full flex-col items-center justify-center px-4 text-gray-500">
              <div className="text-center">
                <svg
                  className="mx-auto mb-3 h-12 w-12 text-gray-300"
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
                {chatBlockedByDeal ? (
                  <p className="text-sm text-gray-600">Waiting for the seller to accept chat.</p>
                ) : (
                  <p className="text-sm text-gray-600">No messages yet. Start the conversation!</p>
                )}
                {dealLead && currentUserRole === 'customer' && !chatBlockedByDeal ? (
                  <p className="mt-2 text-xs text-gray-500">Use Deal Room above for offers.</p>
                ) : null}
              </div>
            </div>
          ) : (
            <>
              {visibleMessages.map(msg => (
                <div
                  key={msg.id}
                  ref={
                    firstUnreadMessageId && String(msg.id) === firstUnreadMessageId
                      ? firstUnreadRef
                      : null
                  }
                  className={`flex flex-col ${msg.sender === senderType ? 'items-end' : 'items-start'}`}
                >
                  {msg.sender === 'system' && (
                    <div className="w-full py-2 text-center text-xs italic text-gray-600 dark:text-gray-400">
                      {msg.text}
                    </div>
                  )}
                  {msg.sender !== 'system' && (
                    <>
                      <div
                        className={`max-w-xs px-3 py-2 text-sm leading-5 ${msg.sender === senderType ? 'rounded-2xl rounded-tr-sm text-white' : 'rounded-2xl rounded-tl-sm bg-white text-gray-900'}`}
                        style={
                          msg.sender === senderType
                            ? { background: 'linear-gradient(135deg, #5f48ff 0%, #7b5bff 100%)' }
                            : {
                                backgroundColor: '#FFFFFF',
                                boxShadow: '0 1px 2px rgba(0, 0, 0, 0.08)',
                              }
                        }
                      >
                        {isOfferChatMessage(msg) ? (
                          <OfferMessage
                            msg={msg}
                            currentUserRole={currentUserRole}
                            listingPrice={conversation.vehiclePrice}
                            onOpenDealRoom={dealLead ? focusDealRoom : undefined}
                            dealLead={dealLead}
                          />
                        ) : msg.type === 'test_drive_request' ? (
                          <TestDriveMessage
                            msg={msg}
                            currentUserRole={currentUserRole}
                            messages={conversation.messages}
                            dealLead={dealLead}
                            onRespond={
                              onTestDriveResponse
                                ? (messageId, response) =>
                                    onTestDriveResponse(conversation.id, messageId, response)
                                : undefined
                            }
                          />
                        ) : msg.type === 'image' && msg.payload?.imageUrl ? (
                          <div className="space-y-2">
                            <ChatMessageImage src={msg.payload.imageUrl} />
                            {msg.text?.trim() && msg.text.trim() !== '📷 Photo' && (
                              <p className="break-words text-sm">{msg.text}</p>
                            )}
                          </div>
                        ) : msg.type === 'voice' && msg.payload?.audioUrl ? (
                          <div className="space-y-2">
                            <ChatMessageVoice
                              src={msg.payload.audioUrl}
                              durationSeconds={msg.payload.durationSeconds}
                            />
                            {msg.text?.trim() && msg.text.trim() !== '🎤 Voice message' && (
                              <p className="break-words text-sm">{msg.text}</p>
                            )}
                          </div>
                        ) : (
                          <p className="break-words text-sm">{msg.text}</p>
                        )}
                      </div>
                      <div className="mt-1 flex items-center gap-1 px-1 text-[11px] text-gray-400">
                        {new Date(msg.timestamp).toLocaleTimeString([], {
                          hour: '2-digit',
                          minute: '2-digit',
                        })}
                        {msg.sender === senderType && (
                          <ReadReceiptIcon isRead={msg.isRead} status={msg.status} />
                        )}
                      </div>
                    </>
                  )}
                </div>
              ))}
              {typingStatus?.conversationId === conversation.id &&
                typingStatus?.userRole === otherUserRole && (
                  <TypingIndicator name={otherUserName} />
                )}
              <div ref={chatEndRef} />
            </>
          )}
        </div>

        {/* Composer */}
        <div
          className={`relative shrink-0 bg-white ${
            isMobile ? 'border-t border-black/[0.08] px-2 pt-2' : 'border-t border-gray-200 p-3'
          }`}
          style={
            isMobile
              ? {
                  paddingBottom: `max(0.75rem, env(safe-area-inset-bottom, 0px), ${keyboardInset}px)`,
                }
              : undefined
          }
        >
          {chatBlockedByDeal ? (
            <p className="py-2 text-center text-sm text-slate-500">
              Messaging unlocks when seller accepts chat.
            </p>
          ) : (
            <>
              <input
                ref={attachmentInputRef}
                type="file"
                accept="image/jpeg,image/png,image/webp,image/gif"
                className="hidden"
                onChange={handlePhotoChange}
              />
              {(attachError || dealRoomError) && (
                <div className="mb-2 flex items-center justify-between gap-2 px-1" role="alert">
                  <p className="flex-1 text-xs text-red-600">{attachError || dealRoomError}</p>
                  <button
                    type="button"
                    className="shrink-0 text-xs font-semibold text-[#0084FF]"
                    onClick={() => {
                      setAttachError(null);
                      attachmentInputRef.current?.click();
                    }}
                  >
                    Retry
                  </button>
                </div>
              )}
              {voiceRecorder.error && (
                <p className="mb-2 px-1 text-xs text-red-600" role="alert">
                  {voiceRecorder.error}
                </p>
              )}
              {showEmojiPicker && (
                <div
                  ref={emojiPickerRef}
                  className="absolute bottom-full left-2 right-2 z-30 mb-2 grid grid-cols-6 gap-2 rounded-lg bg-white p-2 shadow-lg dark:bg-brand-gray-700"
                >
                  {EMOJIS.map(emoji => (
                    <button
                      key={emoji}
                      onClick={() => handleEmojiClick(emoji)}
                      className="rounded-md p-1 text-2xl hover:bg-reride-light-gray dark:hover:bg-brand-gray-600"
                    >
                      {emoji}
                    </button>
                  ))}
                </div>
              )}
              {isMobile ? (
                <form onSubmit={handleSendMessage} className="flex items-end gap-1.5 pb-1">
                  <button
                    type="button"
                    onClick={() => attachmentInputRef.current?.click()}
                    disabled={
                      isUploadingPhoto ||
                      isUploadingVoice ||
                      voiceRecorder.isRecording ||
                      !uploaderEmail
                    }
                    className="mb-0.5 flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-[#0084FF] active:bg-black/5 disabled:opacity-40"
                    aria-label="Send a photo"
                  >
                    <svg
                      xmlns="http://www.w3.org/2000/svg"
                      className="h-7 w-7"
                      viewBox="0 0 24 24"
                      fill="currentColor"
                      aria-hidden
                    >
                      <path d="M12 2C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2zm5 11h-4v4h-2v-4H7v-2h4V7h2v4h4v2z" />
                    </svg>
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleVoiceTap()}
                    disabled={isUploadingPhoto || isUploadingVoice || !uploaderEmail}
                    className={`mb-0.5 flex h-10 w-10 shrink-0 items-center justify-center rounded-full disabled:opacity-40 ${
                      voiceRecorder.isRecording
                        ? 'animate-pulse bg-red-500 text-white'
                        : 'text-[#0084FF] active:bg-black/5'
                    }`}
                    aria-label={
                      voiceRecorder.isRecording
                        ? 'Stop recording and send voice'
                        : 'Record voice message'
                    }
                  >
                    <svg
                      xmlns="http://www.w3.org/2000/svg"
                      className="h-6 w-6"
                      viewBox="0 0 24 24"
                      fill="currentColor"
                      aria-hidden
                    >
                      <path d="M12 14c1.66 0 3-1.34 3-3V5c0-1.66-1.34-3-3-3S9 3.34 9 5v6c0 1.66 1.34 3 3 3zm5.91-3c-.49 0-.9.36-.98.85C16.52 14.2 14.47 16 12 16s-4.52-1.8-4.93-4.15c-.08-.49-.49-.85-.98-.85-.61 0-1.09.54-1 1.14.49 3 2.89 5.35 5.91 5.78V20c0 .55.45 1 1 1s1-.45 1-1v-2.08c3.02-.43 5.42-2.78 5.91-5.78.1-.6-.39-1.14-1-1.14z" />
                    </svg>
                  </button>
                  <div className="flex min-h-[44px] min-w-0 flex-1 items-center rounded-[20px] border border-transparent bg-[#F0F2F5] px-3 py-1.5 focus-within:border-[#0084FF]/30 focus-within:bg-white focus-within:ring-1 focus-within:ring-[#0084FF]/20">
                    <input
                      type="text"
                      value={inputText}
                      onChange={handleInputChange}
                      enterKeyHint="send"
                      autoComplete="off"
                      autoCorrect="on"
                      placeholder={
                        voiceRecorder.isRecording
                          ? 'Recording… tap mic to send'
                          : isUploadingPhoto || isUploadingVoice
                            ? 'Uploading…'
                            : 'Message…'
                      }
                      disabled={isUploadingPhoto || isUploadingVoice || voiceRecorder.isRecording}
                      className="min-w-0 flex-1 bg-transparent py-1.5 text-[15px] text-gray-900 outline-none placeholder:text-gray-500 disabled:opacity-60"
                    />
                    <button
                      type="button"
                      onClick={() => setShowEmojiPicker(prev => !prev)}
                      className="shrink-0 rounded-full p-1.5 text-gray-500 active:bg-black/5"
                      aria-label="Add emoji"
                    >
                      <svg
                        xmlns="http://www.w3.org/2000/svg"
                        className="h-5 w-5"
                        fill="none"
                        viewBox="0 0 24 24"
                        stroke="currentColor"
                      >
                        <path
                          strokeLinecap="round"
                          strokeLinejoin="round"
                          strokeWidth={2}
                          d="M14.828 14.828a4 4 0 01-5.656 0M9 10h.01M15 10h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z"
                        />
                      </svg>
                    </button>
                  </div>
                  <button
                    type="submit"
                    disabled={
                      !inputText.trim() ||
                      isUploadingPhoto ||
                      isUploadingVoice ||
                      voiceRecorder.isRecording
                    }
                    className={`mb-0.5 flex h-10 w-10 shrink-0 items-center justify-center rounded-full transition-all ${
                      inputText.trim()
                        ? 'bg-[#0084FF] text-white shadow-md active:scale-95'
                        : 'cursor-not-allowed bg-[#E4E6EB] text-gray-400'
                    }`}
                    aria-label="Send message"
                  >
                    <svg
                      className="ml-0.5 h-5 w-5"
                      fill="currentColor"
                      viewBox="0 0 24 24"
                      aria-hidden
                    >
                      <path d="M2.01 21L23 12 2.01 3 2 10l15 2-15 2z" />
                    </svg>
                  </button>
                </form>
              ) : (
                <form onSubmit={handleSendMessage} className="flex items-end gap-1.5">
                  <button
                    type="button"
                    onClick={() => attachmentInputRef.current?.click()}
                    disabled={
                      isUploadingPhoto ||
                      isUploadingVoice ||
                      voiceRecorder.isRecording ||
                      !uploaderEmail
                    }
                    className="shrink-0 rounded-full p-2 text-gray-500 transition-colors hover:text-gray-700 disabled:opacity-40"
                    aria-label="Send a photo"
                  >
                    <svg
                      xmlns="http://www.w3.org/2000/svg"
                      className="h-6 w-6"
                      viewBox="0 0 24 24"
                      fill="currentColor"
                      aria-hidden
                    >
                      <path d="M12 2C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2zm5 11h-4v4h-2v-4H7v-2h4V7h2v4h4v2z" />
                    </svg>
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleVoiceTap()}
                    disabled={isUploadingPhoto || isUploadingVoice || !uploaderEmail}
                    className={`shrink-0 rounded-full p-2 transition-colors disabled:opacity-40 ${
                      voiceRecorder.isRecording
                        ? 'animate-pulse bg-red-500 text-white'
                        : 'text-gray-500 hover:text-gray-700'
                    }`}
                    aria-label={
                      voiceRecorder.isRecording
                        ? 'Stop recording and send voice'
                        : 'Record voice message'
                    }
                  >
                    <svg
                      xmlns="http://www.w3.org/2000/svg"
                      className="h-6 w-6"
                      viewBox="0 0 24 24"
                      fill="currentColor"
                      aria-hidden
                    >
                      <path d="M12 14c1.66 0 3-1.34 3-3V5c0-1.66-1.34-3-3-3S9 3.34 9 5v6c0 1.66 1.34 3 3 3zm5.91-3c-.49 0-.9.36-.98.85C16.52 14.2 14.47 16 12 16s-4.52-1.8-4.93-4.15c-.08-.49-.49-.85-.98-.85-.61 0-1.09.54-1 1.14.49 3 2.89 5.35 5.91 5.78V20c0 .55.45 1 1 1s1-.45 1-1v-2.08c3.02-.43 5.42-2.78 5.91-5.78.1-.6-.39-1.14-1-1.14z" />
                    </svg>
                  </button>
                  <div className="flex min-h-[40px] min-w-0 flex-1 items-center rounded-full border border-transparent bg-gray-100 px-3 py-1.5 focus-within:border-[#0084FF]/30 focus-within:bg-white focus-within:ring-1 focus-within:ring-[#0084FF]/20">
                    <input
                      type="text"
                      value={inputText}
                      onChange={handleInputChange}
                      enterKeyHint="send"
                      autoComplete="off"
                      autoCorrect="on"
                      placeholder={
                        voiceRecorder.isRecording
                          ? 'Recording… tap mic to send'
                          : isUploadingPhoto || isUploadingVoice
                            ? 'Uploading…'
                            : 'Type a message...'
                      }
                      disabled={isUploadingPhoto || isUploadingVoice || voiceRecorder.isRecording}
                      className="min-w-0 flex-1 bg-transparent py-1 text-sm text-gray-900 outline-none placeholder:text-gray-500 disabled:opacity-60"
                    />
                    <button
                      type="button"
                      onClick={() => setShowEmojiPicker(prev => !prev)}
                      className="shrink-0 rounded-full p-1 text-gray-500 transition-colors hover:text-gray-700"
                      aria-label="Add emoji"
                    >
                      <svg
                        xmlns="http://www.w3.org/2000/svg"
                        className="h-5 w-5"
                        fill="none"
                        viewBox="0 0 24 24"
                        stroke="currentColor"
                      >
                        <path
                          strokeLinecap="round"
                          strokeLinejoin="round"
                          strokeWidth={2}
                          d="M14.828 14.828a4 4 0 01-5.656 0M9 10h.01M15 10h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z"
                        />
                      </svg>
                    </button>
                  </div>
                  <button
                    type="submit"
                    disabled={
                      !inputText.trim() ||
                      isUploadingPhoto ||
                      isUploadingVoice ||
                      voiceRecorder.isRecording
                    }
                    className={`shrink-0 rounded-full p-2 transition-all ${
                      inputText.trim()
                        ? 'text-[#0084FF] hover:bg-blue-50'
                        : 'cursor-not-allowed text-gray-400'
                    }`}
                    aria-label="Send message"
                  >
                    <svg
                      xmlns="http://www.w3.org/2000/svg"
                      className="h-6 w-6"
                      fill="none"
                      viewBox="0 0 24 24"
                      stroke="currentColor"
                    >
                      <path
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        strokeWidth={2}
                        d="M12 19l9 2-9-18-9 18 9-2zm0 0v-8"
                      />
                    </svg>
                  </button>
                </form>
              )}
            </>
          )}
        </div>
      </div>
    ) : null;

    // Render using Portal to ensure it's at document body level (bypasses any parent container positioning)
    // If portal is not available (SSR or initial render), return null
    // The useEffect will set portalTarget once document.body is ready
    if (!portalTarget) {
      if (process.env.NODE_ENV === 'development') {
        logInfo('🔧 ChatWidget: Waiting for portal target (document.body)');
      }
      return null;
    }

    if (process.env.NODE_ENV === 'development') {
      logInfo('🔧 ChatWidget: Rendering chat button and window', {
        isMinimized,
        hasMessages: visibleMessages.length > 0,
        portalTarget: !!portalTarget,
        conversationId: conversation.id,
      });
    }

    // Ensure button is always rendered
    return (
      <>
        {/* Always render button (like Facebook Messenger) - this should always be visible */}
        {portalTarget && createPortal(chatButton, portalTarget)}
        {/* Render chat window when not minimized */}
        {!isMinimized && createPortal(chatWindow, portalTarget)}
      </>
    );
  }
);
