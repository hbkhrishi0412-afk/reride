import React, { useState, useRef, useEffect, useMemo, memo } from 'react';
import type { Conversation, ChatMessage, DealLead } from '../types.js';
import ReadReceiptIcon, { OfferMessage, TestDriveMessage } from './ReadReceiptIcon.js';
import { phoneDisplayCompact } from '../utils/numberUtils.js';
import { uploadImage, uploadChatAudio } from '../services/imageUploadService';
import { ChatMessageImage } from './ChatMessageImage';
import { ChatMessageVoice } from './ChatMessageVoice';
import { useVoiceRecorder } from '../hooks/useVoiceRecorder';
import { filterMessagesForViewer } from '../utils/conversationView';
import { isOfferChatMessage } from '../utils/isOfferChatMessage';
import { DealRoomSection } from './chat/DealRoomSection';
import { useDealRoomForConversation } from '../hooks/useDealRoomForConversation';
import {
  scrollContainerToBottom,
  scrollContainerToShowElement,
} from '../utils/scrollWithinContainer.js';
import { useApp } from './AppProvider';

interface InlineChatProps {
  conversation: Conversation;
  currentUserRole: 'customer' | 'seller';
  currentUserEmail?: string;
  otherUserName: string;
  onSendMessage: (messageText: string, type?: ChatMessage['type'], payload?: any) => void;
  typingStatus: { conversationId: string; userRole: 'customer' | 'seller' } | null;
  onUserTyping: (conversationId: string, userRole: 'customer' | 'seller') => void;
  onUserStoppedTyping?: (conversationId: string) => void;
  uploaderEmail?: string;
  onMarkMessagesAsRead: (conversationId: string, readerRole: 'customer' | 'seller') => void;
  onFlagContent: (type: 'vehicle' | 'conversation', id: number | string, reason: string) => void;
  onClearChat?: (conversationId: string) => void | Promise<void>;
  onStartCall?: (phone: string) => void;
  callTargetPhone?: string;
  callTargetName?: string;
  otherUserOnline?: boolean;
  className?: string;
  height?: string;
  dealLead?: DealLead | null;
}

const EMOJIS = ['😀', '😂', '👍', '❤️', '🙏', '😊', '🔥', '🎉', '🚗', '🤔', '👋', '👀'];

const TypingIndicator: React.FC<{ name: string }> = ({ name }) => (
  <div className="flex items-start">
    <div className="flex max-w-lg items-center space-x-2 rounded-xl bg-gray-100 px-4 py-3 text-gray-700">
      <span className="text-sm font-medium">{name} is typing</span>
      <div className="h-1.5 w-1.5 animate-bounce rounded-full bg-gray-400 [animation-delay:-0.3s]"></div>
      <div className="h-1.5 w-1.5 animate-bounce rounded-full bg-gray-400 [animation-delay:-0.15s]"></div>
      <div className="h-1.5 w-1.5 animate-bounce rounded-full bg-gray-400"></div>
    </div>
  </div>
);

export const InlineChat: React.FC<InlineChatProps> = memo(
  ({
    conversation,
    currentUserRole,
    currentUserEmail,
    otherUserName,
    onSendMessage,
    typingStatus,
    onUserTyping,
    onUserStoppedTyping,
    uploaderEmail,
    onMarkMessagesAsRead,
    onFlagContent,
    onClearChat,
    onStartCall,
    callTargetPhone,
    callTargetName,
    otherUserOnline,
    className = '',
    height = 'h-96',
    dealLead: initialDealLead = null,
  }) => {
    const { runIfConfirmed } = useApp();
    const {
      dealLead,
      setDealLead,
      dealLeadLoading,
      dealPanelOpen,
      setDealPanelOpen,
      dealRoomError,
      setDealRoomError,
      chatBlockedByDeal,
      focusDealRoom,
      handleStartDealRoom,
    } = useDealRoomForConversation(conversation, {
      initialDealLead,
      currentUserRole,
    });
    const [inputText, setInputText] = useState('');
    const [showEmojiPicker, setShowEmojiPicker] = useState(false);
    const [isUploadingPhoto, setIsUploadingPhoto] = useState(false);
    const [isUploadingVoice, setIsUploadingVoice] = useState(false);
    const [attachError, setAttachError] = useState<string | null>(null);
    const voiceRecorder = useVoiceRecorder();

    const visibleMessages = useMemo(
      () => filterMessagesForViewer(conversation, currentUserRole),
      [conversation, currentUserRole]
    );

    const messagesContainerRef = useRef<HTMLDivElement>(null);
    const chatEndRef = useRef<HTMLDivElement>(null);
    const firstUnreadRef = useRef<HTMLDivElement>(null);
    const emojiPickerRef = useRef<HTMLDivElement>(null);
    const attachmentInputRef = useRef<HTMLInputElement>(null);
    const typingStopTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

    const firstUnreadMessageId = useMemo(() => {
      const otherSender = currentUserRole === 'customer' ? 'seller' : 'user';
      const first = visibleMessages.find(m => m.sender === otherSender && !m.isRead);
      return first ? String(first.id) : null;
    }, [visibleMessages, currentUserRole]);

    useEffect(() => {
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
    }, [visibleMessages, typingStatus, firstUnreadMessageId]);

    useEffect(() => {
      onMarkMessagesAsRead(conversation.id, currentUserRole);
    }, [conversation, onMarkMessagesAsRead, currentUserRole]);

    useEffect(() => {
      const handleClickOutside = (event: MouseEvent) => {
        if (emojiPickerRef.current && !emojiPickerRef.current.contains(event.target as Node)) {
          setShowEmojiPicker(false);
        }
      };
      document.addEventListener('mousedown', handleClickOutside);
      return () => document.removeEventListener('mousedown', handleClickOutside);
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

    const dealUserForTimeline =
      currentUserEmail != null
        ? {
            email: currentUserEmail,
            name: '',
            role: currentUserRole === 'seller' ? ('seller' as const) : ('customer' as const),
            mobile: '',
            location: '',
            status: 'active' as const,
            createdAt: '',
          }
        : null;

    return (
      <div
        className={`flex flex-col rounded-lg border border-gray-200 bg-white shadow-md ${className}`}
        style={{ height }}
      >
        {/* Header */}
        <div className="space-y-2 rounded-t-lg border-b border-gray-200 bg-gray-50 p-4">
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0 flex-grow">
              <h3 className="truncate text-lg font-semibold text-gray-900">
                {conversation.vehicleName}
              </h3>
              <div className="flex flex-wrap items-center gap-2">
                <p className="truncate text-sm text-gray-600">Chat with {otherUserName}</p>
                {otherUserOnline !== undefined && (
                  <span
                    className={`h-2 w-2 shrink-0 rounded-full ${otherUserOnline ? 'bg-green-500' : 'bg-gray-400'}`}
                    title={otherUserOnline ? 'Online' : 'Offline'}
                    aria-hidden
                  />
                )}
              </div>
            </div>
            <div className="flex items-center gap-2">
              {callTargetPhone && (
                <div className="flex min-w-0 items-center gap-1.5">
                  <button
                    onClick={() =>
                      onStartCall
                        ? onStartCall(callTargetPhone)
                        : window.open(`tel:${callTargetPhone}`)
                    }
                    className="shrink-0 rounded-full p-2 text-gray-500 transition-colors hover:bg-gray-200"
                    aria-label={`Call ${callTargetName || 'contact'}`}
                    title={`Call ${callTargetName || 'contact'}`}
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
                  {phoneDisplayCompact(callTargetPhone) ? (
                    <span
                      className="max-w-[7rem] truncate text-xs tabular-nums text-gray-600 sm:max-w-[10rem]"
                      title={callTargetPhone}
                    >
                      {phoneDisplayCompact(callTargetPhone)}
                    </span>
                  ) : null}
                </div>
              )}
              {onClearChat && (
                <button
                  type="button"
                  onClick={() => {
                    void runIfConfirmed(
                      'Clear chat history for you only? You will not see earlier messages here. The other person still sees the full chat until they clear it.',
                      () => {
                        void onClearChat!(conversation.id);
                      }
                    );
                  }}
                  className="rounded-full p-2 text-gray-500 transition-colors hover:bg-gray-200"
                  aria-label="Clear chat history"
                  title="Clear chat history"
                >
                  <svg
                    xmlns="http://www.w3.org/2000/svg"
                    className="h-5 w-5"
                    viewBox="0 0 20 20"
                    fill="currentColor"
                    aria-hidden
                  >
                    <path
                      fillRule="evenodd"
                      d="M9 2a1 1 0 00-.894.553L7.382 4H4a1 1 0 000 2v10a2 2 0 002 2h8a2 2 0 002-2V6a1 1 0 100-2h-3.382l-.724-1.447A1 1 0 0011 2H9zM7 8a1 1 0 012 0v6a1 1 0 11-2 0V8zm5-1a1 1 0 00-1 1v6a1 1 0 102 0V8a1 1 0 00-1-1z"
                      clipRule="evenodd"
                    />
                  </svg>
                </button>
              )}
              <button
                onClick={handleFlagClick}
                disabled={conversation.isFlagged}
                className="rounded-full p-2 text-gray-500 transition-colors hover:bg-gray-200 disabled:opacity-50"
                aria-label="Report conversation"
                title={
                  conversation.isFlagged
                    ? 'This conversation has been reported'
                    : 'Report conversation'
                }
              >
                <svg
                  xmlns="http://www.w3.org/2000/svg"
                  className={`h-5 w-5 ${conversation.isFlagged ? 'text-red-500' : ''}`}
                  viewBox="0 0 20 20"
                  fill="currentColor"
                >
                  <path
                    fillRule="evenodd"
                    d="M3 6a3 3 0 013-3h10a1 1 0 01.8 1.6L14.25 8l2.55 3.4A1 1 0 0116 13H6a1 1 0 01-1-1V6z"
                    clipRule="evenodd"
                  />
                </svg>
              </button>
            </div>
          </div>
        </div>

        {currentUserEmail || (currentUserRole === 'customer' && conversation.vehicleId) ? (
          <DealRoomSection
            conversation={conversation}
            dealLead={dealLead}
            dealLeadLoading={dealLeadLoading}
            dealPanelOpen={dealPanelOpen}
            onTogglePanel={() => setDealPanelOpen(o => !o)}
            onDealLeadUpdated={setDealLead}
            currentUserRole={currentUserRole}
            currentUser={
              dealUserForTimeline ?? {
                email: currentUserEmail ?? '',
                name: '',
                role: 'customer',
                mobile: '',
                location: '',
                status: 'active',
                createdAt: '',
              }
            }
            onSendPipelineMessage={(messageText, type, payload) =>
              onSendMessage(messageText, type, payload)
            }
            onStartDealRoom={() => void handleStartDealRoom()}
            panelMaxHeightClass="max-h-80"
          />
        ) : null}

        {/* Messages */}
        <div
          ref={messagesContainerRef}
          className={`flex-grow space-y-4 overflow-y-auto bg-gray-50 p-4 ${height}`}
        >
          {visibleMessages.length === 0 ? (
            <div className="flex h-full items-center justify-center px-4 text-gray-500">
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
                    <div className="w-full py-2 text-center text-xs italic text-gray-600">
                      {msg.text}
                    </div>
                  )}
                  {msg.sender !== 'system' && (
                    <>
                      <div
                        className={`max-w-md px-4 py-3 ${msg.sender === senderType ? 'rounded-l-xl rounded-t-xl text-white' : 'rounded-r-xl rounded-t-xl bg-white text-gray-900 shadow-sm'}`}
                        style={
                          msg.sender === senderType
                            ? { background: 'linear-gradient(135deg, #FF6B35 0%, #FF8456 100%)' }
                            : undefined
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
                      <div className="mt-1 flex items-center px-1 text-xs text-gray-400">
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

        {/* Input */}
        <div className="relative rounded-b-lg border-t border-gray-200 bg-white p-4">
          <input
            ref={attachmentInputRef}
            type="file"
            accept="image/jpeg,image/png,image/webp,image/gif"
            className="hidden"
            onChange={handlePhotoChange}
          />
          {(attachError || dealRoomError) && (
            <p className="mb-2 text-xs text-red-600" role="alert">
              {attachError || dealRoomError}
            </p>
          )}
          {voiceRecorder.error && (
            <p className="mb-2 text-xs text-red-600" role="alert">
              {voiceRecorder.error}
            </p>
          )}
          {showEmojiPicker && (
            <div
              ref={emojiPickerRef}
              className="absolute bottom-full mb-2 grid w-full grid-cols-6 gap-2 rounded-lg border border-gray-200 bg-white p-2 shadow-lg"
            >
              {EMOJIS.map(emoji => (
                <button
                  key={emoji}
                  onClick={() => handleEmojiClick(emoji)}
                  className="rounded-md p-1 text-2xl transition-colors hover:bg-gray-100"
                >
                  {emoji}
                </button>
              ))}
            </div>
          )}
          <form onSubmit={handleSendMessage} className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => attachmentInputRef.current?.click()}
              disabled={
                isUploadingPhoto || isUploadingVoice || voiceRecorder.isRecording || !uploaderEmail
              }
              className="p-2 text-gray-500 transition-colors hover:text-orange-500 disabled:opacity-40"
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
              className={`rounded-full p-2 transition-colors disabled:opacity-40 ${
                voiceRecorder.isRecording
                  ? 'animate-pulse bg-red-500 text-white'
                  : 'text-gray-500 hover:text-orange-500'
              }`}
              aria-label={
                voiceRecorder.isRecording ? 'Stop recording and send voice' : 'Record voice message'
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
            <button
              type="button"
              onClick={() => setShowEmojiPicker(prev => !prev)}
              className="p-2 text-gray-500 transition-colors hover:text-orange-500"
              aria-label="Add emoji"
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
                  d="M14.828 14.828a4 4 0 01-5.656 0M9 10h.01M15 10h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z"
                />
              </svg>
            </button>

            <input
              type="text"
              value={inputText}
              onChange={handleInputChange}
              placeholder={
                voiceRecorder.isRecording
                  ? 'Recording… tap mic to send'
                  : isUploadingPhoto || isUploadingVoice
                    ? 'Uploading…'
                    : 'Type a message...'
              }
              disabled={isUploadingPhoto || isUploadingVoice || voiceRecorder.isRecording}
              className="flex-grow rounded-full border-0 bg-gray-100 px-4 py-2 transition-colors focus:bg-white focus:outline-none focus:ring-2 focus:ring-orange-500 disabled:opacity-60"
            />
            <button
              type="submit"
              disabled={
                chatBlockedByDeal ||
                !inputText.trim() ||
                isUploadingPhoto ||
                isUploadingVoice ||
                voiceRecorder.isRecording
              }
              className="p-2 text-orange-500 transition-colors hover:text-orange-600 disabled:opacity-40"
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
        </div>
      </div>
    );
  }
);

InlineChat.displayName = 'InlineChat';

export default InlineChat;
