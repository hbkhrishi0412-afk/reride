import { logInfo } from '../utils/logger.js';
import React, { useState, useRef, useEffect, memo } from 'react';
import { createPortal } from 'react-dom';
import { getMobileLocalApiOrigin, isLocalDevApiReachable } from '../utils/apiConfig';

interface ChatMessage {
  id: string;
  text: string;
  sender: 'user' | 'bot' | 'admin';
  timestamp: string;
  isRead?: boolean;
}

interface SupportChatWidgetProps {
  currentUser?: { email: string; name: string; role?: string } | null;
}

const SupportChatWidget: React.FC<SupportChatWidgetProps> = memo(({ currentUser }) => {
  const [isOpen, setIsOpen] = useState(false);
  const [isMinimized, setIsMinimized] = useState(true);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [inputText, setInputText] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [isTyping, setIsTyping] = useState(false);
  const [socket, setSocket] = useState<WebSocket | null>(null);
  const [isConnected, setIsConnected] = useState(false);
  const [isMobile, setIsMobile] = useState(false);
  const [sessionId, setSessionId] = useState<string | null>(null);

  const messagesEndRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const socketRef = useRef<WebSocket | null>(null);
  const reconnectTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const reconnectAttemptsRef = useRef(0);
  const [portalTarget, setPortalTarget] = useState<HTMLElement | null>(null);

  // Initialize portal target
  useEffect(() => {
    if (typeof document !== 'undefined' && document.body) {
      setPortalTarget(document.body);
    } else {
      const checkBody = () => {
        if (document.body) {
          setPortalTarget(document.body);
        } else {
          setTimeout(checkBody, 50);
        }
      };
      checkBody();
    }
  }, []);

  // Detect mobile
  useEffect(() => {
    const checkMobile = () => setIsMobile(window.innerWidth < 768);
    checkMobile();
    window.addEventListener('resize', checkMobile);
    return () => window.removeEventListener('resize', checkMobile);
  }, []);

  const clearReconnectTimer = () => {
    if (reconnectTimerRef.current) {
      clearTimeout(reconnectTimerRef.current);
      reconnectTimerRef.current = null;
    }
  };

  const closeActiveSocket = () => {
    const active = socketRef.current;
    if (active) {
      active.onclose = null;
      active.close();
    }
    socketRef.current = null;
    setSocket(null);
    setIsConnected(false);
  };

  // Initialize WebSocket connection (with automatic reconnect while chat is open)
  useEffect(() => {
    if (!isOpen) {
      clearReconnectTimer();
      closeActiveSocket();
      reconnectAttemptsRef.current = 0;
      return;
    }

    let cancelled = false;

    const scheduleReconnect = () => {
      if (cancelled) return;
      clearReconnectTimer();
      const delay = Math.min(30_000, 1000 * 2 ** reconnectAttemptsRef.current);
      reconnectAttemptsRef.current += 1;
      reconnectTimerRef.current = setTimeout(() => {
        reconnectTimerRef.current = null;
        void connect();
      }, delay);
    };

    const connect = async () => {
      const isProd = process.env.NODE_ENV === 'production';
      if (!isProd) {
        const disable =
          typeof import.meta !== 'undefined' &&
          String(import.meta.env?.VITE_DISABLE_DEV_SOCKET || '').toLowerCase() === 'true';
        if (disable) return;
        const apiOk = await isLocalDevApiReachable();
        if (cancelled || !apiOk) return;
      }

      const wsUrl = isProd
        ? `${window.location.protocol === 'https:' ? 'wss:' : 'ws:'}//www.reride.co.in/chat`
        : `${getMobileLocalApiOrigin().replace(/^http/, 'ws')}/chat`;

      if (cancelled) return;

      closeActiveSocket();

      const sock = new WebSocket(wsUrl);
      socketRef.current = sock;
      setSocket(sock);

      sock.onopen = () => {
        if (cancelled) return;
        reconnectAttemptsRef.current = 0;
        setIsConnected(true);
        if (process.env.NODE_ENV === 'development') {
          logInfo('🔧 SupportChat: WebSocket connected');
        }

        if (currentUser) {
          sock.send(
            JSON.stringify({
              type: 'init',
              userId: currentUser.email,
              userName: currentUser.name,
              role: currentUser.role,
            })
          );
        } else {
          const rand = new Uint8Array(9);
          globalThis.crypto.getRandomValues(rand);
          const randHex = Array.from(rand, b => b.toString(16).padStart(2, '0')).join('');
          const anonSessionId = `anon_${Date.now()}_${randHex}`;
          setSessionId(anonSessionId);
          sock.send(
            JSON.stringify({
              type: 'init',
              sessionId: anonSessionId,
            })
          );
        }
      };

      sock.onmessage = event => {
        let raw: string;
        try {
          raw = typeof event.data === 'string' ? event.data : String(event.data);
        } catch {
          return;
        }
        queueMicrotask(() => {
          try {
            const data = JSON.parse(raw) as {
              type?: string;
              id?: string;
              text?: string;
              sender?: string;
              timestamp?: string;
              isTyping?: boolean;
              messages?: ChatMessage[];
              sessionId?: string;
            };

            if (data.type === 'message') {
              setMessages(prev => [
                ...prev,
                {
                  id: data.id || `msg_${Date.now()}`,
                  text: data.text ?? '',
                  sender: (data.sender as ChatMessage['sender']) || 'bot',
                  timestamp: data.timestamp || new Date().toISOString(),
                  isRead: false,
                },
              ]);
              setIsTyping(false);
            } else if (data.type === 'typing') {
              setIsTyping(data.isTyping || false);
            } else if (data.type === 'history') {
              if (Array.isArray(data.messages)) {
                setMessages(data.messages);
              }
            } else if (data.type === 'session') {
              setSessionId(data.sessionId ?? null);
            }
          } catch (error) {
            console.error('Error parsing WebSocket message:', error);
          }
        });
      };

      sock.onerror = error => {
        console.error('WebSocket error:', error);
        setIsConnected(false);
      };

      sock.onclose = () => {
        setIsConnected(false);
        if (socketRef.current === sock) {
          socketRef.current = null;
          setSocket(null);
        }
        if (process.env.NODE_ENV === 'development') {
          logInfo('🔧 SupportChat: WebSocket disconnected');
        }
        if (!cancelled) {
          scheduleReconnect();
        }
      };
    };

    void connect();
    // Authenticated users can load history immediately; guests wait for sessionId (see effect below).
    if (currentUser?.email) {
      void loadChatHistory();
    }

    return () => {
      cancelled = true;
      clearReconnectTimer();
      closeActiveSocket();
      reconnectAttemptsRef.current = 0;
    };
  }, [isOpen, currentUser]);

  // Guest support history depends on WebSocket-assigned sessionId
  useEffect(() => {
    if (!isOpen || currentUser?.email || !sessionId) return;
    void loadChatHistory();
  }, [isOpen, currentUser?.email, sessionId]);

  // Load chat history from API
  const loadChatHistory = async () => {
    try {
      const { authenticatedFetch, publicApiFetch } = await import('../utils/apiFetch');
      const chatFetch = currentUser?.email ? authenticatedFetch : publicApiFetch;
      const historyUrl = currentUser?.email
        ? `/api/chat/history?userId=${encodeURIComponent(currentUser.email)}`
        : sessionId
          ? `/api/chat/history?sessionId=${encodeURIComponent(sessionId)}`
          : null;
      if (!historyUrl) return;

      const response = await chatFetch(historyUrl);
      if (response.ok) {
        const data = await response.json();
        if (data.success && Array.isArray(data.messages)) {
          setMessages(data.messages);
        }
      }
    } catch (error) {
      console.error('Error loading chat history:', error);
    }
  };

  // Auto-scroll to bottom when new messages arrive
  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, isTyping]);

  // Focus input when chat opens
  useEffect(() => {
    if (isOpen && !isMinimized && inputRef.current) {
      inputRef.current.focus();
    }
  }, [isOpen, isMinimized]);

  const handleToggle = () => {
    if (!isOpen) {
      setIsOpen(true);
      setIsMinimized(false);
    } else {
      setIsMinimized(!isMinimized);
    }
  };

  const handleClose = () => {
    setIsOpen(false);
    setIsMinimized(true);
    clearReconnectTimer();
    closeActiveSocket();
    reconnectAttemptsRef.current = 0;
  };

  const handleSendMessage = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!inputText.trim() || isLoading) return;

    const messageText = inputText.trim();
    setInputText('');
    setIsLoading(true);

    // Add user message to UI immediately
    const userMessage: ChatMessage = {
      id: `user_${Date.now()}`,
      text: messageText,
      sender: 'user',
      timestamp: new Date().toISOString(),
    };
    setMessages(prev => [...prev, userMessage]);

    const liveSocket = socketRef.current;
    if (liveSocket && liveSocket.readyState === WebSocket.OPEN) {
      liveSocket.send(
        JSON.stringify({
          type: 'message',
          text: messageText,
          userId: currentUser?.email || sessionId,
          userName: currentUser?.name || 'Guest',
        })
      );
      setIsLoading(false);
      return;
    }

    // Fallback to REST API if WebSocket is not available (prod often has no WS).
    // Guests must omit userId — server 401s when body.userId is set without a valid login.
    try {
      const { authenticatedFetch, publicApiFetch } = await import('../utils/apiFetch');
      const chatFetch = currentUser?.email ? authenticatedFetch : publicApiFetch;
      const guestSessionId =
        sessionId ||
        (() => {
          const rand = new Uint8Array(9);
          globalThis.crypto.getRandomValues(rand);
          const randHex = Array.from(rand, b => b.toString(16).padStart(2, '0')).join('');
          const id = `anon_${Date.now()}_${randHex}`;
          setSessionId(id);
          return id;
        })();
      const response = await chatFetch('/api/chat', {
        method: 'POST',
        body: JSON.stringify({
          message: messageText,
          ...(currentUser?.email ? { userId: currentUser.email } : {}),
          userName: currentUser?.name || 'Guest',
          sessionId: currentUser?.email ? sessionId : guestSessionId,
        }),
      });

      const data = await response.json();
      if (data?.sessionId && !currentUser?.email) {
        setSessionId(String(data.sessionId));
      }
      if (data.success && data.response) {
        setMessages(prev => [
          ...prev,
          {
            id: `bot_${Date.now()}`,
            text: data.response,
            sender: 'bot',
            timestamp: new Date().toISOString(),
          },
        ]);
      }
    } catch (error) {
      console.error('Error sending message:', error);
      setMessages(prev => [
        ...prev,
        {
          id: `error_${Date.now()}`,
          text: 'Sorry, I encountered an error. Please try again.',
          sender: 'bot',
          timestamp: new Date().toISOString(),
        },
      ]);
    } finally {
      setIsLoading(false);
    }
  };

  // Floating chat button
  const chatButton = (
    <div
      style={{
        position: 'fixed',
        bottom: isMobile ? '20px' : '24px',
        right: isMobile ? '20px' : '24px',
        // CRITICAL FIX: Use lower z-index than ChatWidget button to prevent overlap
        // Support chat should be below vehicle chat (999999 vs 999997)
        zIndex: 999997,
        pointerEvents: 'auto',
      }}
      onClick={e => e.stopPropagation()}
    >
      <button
        onClick={handleToggle}
        className="relative flex h-14 w-14 items-center justify-center rounded-full font-bold text-white shadow-2xl transition-all duration-300 hover:scale-110 active:scale-95"
        style={{
          background: 'linear-gradient(135deg, #0084FF 0%, #0066CC 100%)',
          boxShadow: '0 4px 16px rgba(0, 132, 255, 0.4), 0 0 0 1px rgba(0, 0, 0, 0.05)',
          cursor: 'pointer',
          border: 'none',
          outline: 'none',
          visibility: 'visible',
          display: 'block',
        }}
        aria-label={isOpen ? 'Close chat' : 'Open chat'}
      >
        {isOpen ? (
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
              d="M6 18L18 6M6 6l12 12"
            />
          </svg>
        ) : (
          <svg
            xmlns="http://www.w3.org/2000/svg"
            className="h-7 w-7"
            fill="none"
            viewBox="0 0 24 24"
            stroke="currentColor"
          >
            <path
              strokeLinecap="round"
              strokeLinejoin="round"
              strokeWidth={2}
              d="M8 12h.01M12 12h.01M16 12h.01M21 12c0 4.418-4.03 8-9 8a9.863 9.863 0 01-4.255-.949L3 20l1.395-3.72C3.512 15.042 3 13.574 3 12c0-4.418 4.03-8 9-8s9 3.582 9 8z"
            />
          </svg>
        )}
        {/* Unread badge */}
        {!isOpen && messages.some(m => !m.isRead && m.sender !== 'user') && (
          <span className="absolute -right-1 -top-1 flex h-5 min-w-[20px] animate-pulse items-center justify-center rounded-full bg-red-500 px-1.5 text-xs font-bold text-white">
            {messages.filter(m => !m.isRead && m.sender !== 'user').length}
          </span>
        )}
        {/* Connection indicator */}
        {isOpen && (
          <span
            className="absolute -bottom-1 -right-1 h-3 w-3 rounded-full border-2 border-white"
            style={{
              backgroundColor: isConnected ? '#10B981' : '#EF4444',
            }}
            title={isConnected ? 'Connected' : 'Disconnected'}
          />
        )}
      </button>
    </div>
  );

  // Chat window
  const chatWindow =
    !isMinimized && isOpen ? (
      <div
        className="flex flex-col overflow-hidden rounded-t-2xl bg-white shadow-2xl"
        style={{
          position: 'fixed',
          bottom: isMobile ? '80px' : '90px',
          right: isMobile ? '20px' : '24px',
          width: isMobile ? 'calc(100vw - 40px)' : '380px',
          maxWidth: 'calc(100vw - 48px)',
          height: isMobile ? 'calc(100vh - 100px)' : '500px',
          maxHeight: 'calc(100vh - 100px)',
          // CRITICAL FIX: Use lower z-index than ChatWidget window to prevent overlap
          // Support chat window should be below vehicle chat window (999998 vs 99996)
          zIndex: 999996,
          boxShadow: '0 -4px 24px rgba(0, 0, 0, 0.15), 0 0 0 1px rgba(0, 0, 0, 0.05)',
          borderTopLeftRadius: '16px',
          borderTopRightRadius: '16px',
        }}
        onClick={e => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between border-b border-gray-200 bg-gradient-to-r from-blue-500 to-blue-600 px-4 py-3">
          <div className="flex min-w-0 flex-grow items-center gap-3">
            <div className="flex h-10 w-10 flex-shrink-0 items-center justify-center rounded-full bg-white/20">
              <span className="text-sm font-semibold text-white">💬</span>
            </div>
            <div className="min-w-0 flex-grow">
              <h3 className="truncate text-sm font-semibold text-white">Support Chat</h3>
              <p className="truncate text-xs text-white/90">
                {isConnected ? 'Online' : 'Connecting...'}
              </p>
            </div>
          </div>
          <div className="flex items-center gap-1">
            <button
              onClick={() => setIsMinimized(true)}
              className="rounded-full p-2 text-white transition-colors hover:bg-white/20"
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
              onClick={handleClose}
              className="rounded-full p-2 text-white transition-colors hover:bg-white/20"
              aria-label="Close chat"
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
                  d="M6 18L18 6M6 6l12 12"
                />
              </svg>
            </button>
          </div>
        </div>

        {/* Messages */}
        <div
          className="flex-grow space-y-3 overflow-y-auto bg-gray-50 p-4"
          style={{ backgroundColor: '#F0F2F5' }}
        >
          {messages.length === 0 ? (
            <div className="flex h-full items-center justify-center text-gray-500">
              <div className="text-center">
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
                <p className="text-sm">Start a conversation with our support team!</p>
                <p className="mt-2 text-xs text-gray-400">We're here to help you.</p>
              </div>
            </div>
          ) : (
            <>
              {messages.map(msg => (
                <div
                  key={msg.id}
                  className={`flex flex-col ${msg.sender === 'user' ? 'items-end' : 'items-start'}`}
                >
                  <div
                    className={`max-w-xs rounded-2xl px-3 py-2 ${
                      msg.sender === 'user'
                        ? 'rounded-tr-sm text-white'
                        : 'rounded-tl-sm bg-white text-gray-900'
                    }`}
                    style={
                      msg.sender === 'user'
                        ? { background: 'linear-gradient(135deg, #0084FF 0%, #0066CC 100%)' }
                        : { backgroundColor: '#FFFFFF', boxShadow: '0 1px 2px rgba(0, 0, 0, 0.1)' }
                    }
                  >
                    <p className="break-words text-sm">{msg.text}</p>
                  </div>
                  <div className="mt-1 px-1 text-xs text-gray-400">
                    {new Date(msg.timestamp).toLocaleTimeString([], {
                      hour: '2-digit',
                      minute: '2-digit',
                    })}
                  </div>
                </div>
              ))}
              {isTyping && (
                <div className="flex items-start">
                  <div className="flex max-w-lg items-center space-x-2 rounded-xl bg-white px-4 py-3 text-gray-900">
                    <span className="text-sm font-medium">Support is typing</span>
                    <div className="h-1.5 w-1.5 animate-bounce rounded-full bg-gray-400 [animation-delay:-0.3s]"></div>
                    <div className="h-1.5 w-1.5 animate-bounce rounded-full bg-gray-400 [animation-delay:-0.15s]"></div>
                    <div className="h-1.5 w-1.5 animate-bounce rounded-full bg-gray-400"></div>
                  </div>
                </div>
              )}
              <div ref={messagesEndRef} />
            </>
          )}
        </div>

        {/* Input */}
        <div className="border-t border-gray-200 bg-white p-3">
          <form onSubmit={handleSendMessage} className="flex items-center gap-2">
            <input
              ref={inputRef}
              type="text"
              value={inputText}
              onChange={e => setInputText(e.target.value)}
              placeholder="Type your message..."
              className="flex-grow rounded-full border-0 bg-gray-100 px-4 py-2.5 text-sm focus:outline-none"
              style={{
                backgroundColor: '#F0F2F5',
              }}
              disabled={isLoading}
              onFocus={e => {
                e.currentTarget.style.backgroundColor = '#FFFFFF';
                e.currentTarget.style.boxShadow = '0 0 0 1px rgba(0, 132, 255, 0.2)';
              }}
              onBlur={e => {
                e.currentTarget.style.backgroundColor = '#F0F2F5';
                e.currentTarget.style.boxShadow = '';
              }}
            />
            <button
              type="submit"
              disabled={!inputText.trim() || isLoading}
              className="rounded-full p-2 transition-colors hover:bg-gray-100 disabled:cursor-not-allowed disabled:opacity-50"
              style={{ color: '#0084FF' }}
              aria-label="Send message"
            >
              {isLoading ? (
                <svg
                  className="h-6 w-6 animate-spin"
                  xmlns="http://www.w3.org/2000/svg"
                  fill="none"
                  viewBox="0 0 24 24"
                >
                  <circle
                    className="opacity-25"
                    cx="12"
                    cy="12"
                    r="10"
                    stroke="currentColor"
                    strokeWidth="4"
                  ></circle>
                  <path
                    className="opacity-75"
                    fill="currentColor"
                    d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"
                  ></path>
                </svg>
              ) : (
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
              )}
            </button>
          </form>
        </div>
      </div>
    ) : null;

  if (!portalTarget) {
    return null;
  }

  return (
    <>
      {createPortal(chatButton, portalTarget)}
      {chatWindow && createPortal(chatWindow, portalTarget)}
    </>
  );
});

SupportChatWidget.displayName = 'SupportChatWidget';

export default SupportChatWidget;
