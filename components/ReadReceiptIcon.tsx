import React, { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { ChatMessage, DealLead, User } from '../types';
import { pipelineStageIndex } from '../types';

/** Test drive status from the request, the seller's reply, and the deal pipeline (deal wins once past the test drive). */
export const TEST_DRIVE_VEHICLE_SLOT = '\u0001';

export function resolveTestDriveStatus(
  msg: ChatMessage,
  messages: ChatMessage[] = [],
  dealLead?: DealLead | null,
  /** Reply templates with the vehicle replaced by TEST_DRIVE_VEHICLE_SLOT; matches replies sent before they carried originalMessageId. */
  legacyReplyTemplates: { status: string; template: string }[] = []
): string {
  const reply = messages.find(
    m =>
      m?.payload?.originalMessageId != null &&
      String(m.payload.originalMessageId) === String(msg.id) &&
      m.payload.status
  );
  let replyStatus: string | undefined = reply?.payload?.status;
  if (!replyStatus && legacyReplyTemplates.length) {
    const start = messages.findIndex(m => m?.id === msg.id);
    for (const m of start >= 0 ? messages.slice(start + 1) : []) {
      if (m?.type === 'test_drive_request') break;
      if (!m || m.sender === msg.sender || m.payload?.originalMessageId != null) continue;
      const text = String(m.text || '');
      const hit = legacyReplyTemplates.find(({ template }) => {
        const [prefix, suffix = ''] = template.split(TEST_DRIVE_VEHICLE_SLOT);
        return (
          text.length >= prefix.length + suffix.length &&
          text.startsWith(prefix) &&
          text.endsWith(suffix)
        );
      });
      if (hit) {
        replyStatus = hit.status;
        break;
      }
    }
  }
  const status =
    String(replyStatus ?? msg.payload?.status ?? 'pending')
      .trim()
      .toLowerCase() || 'pending';
  if (status !== 'pending' || !dealLead) return status;
  const dealDone =
    dealLead.metadata?.testDrive?.status === 'completed' ||
    pipelineStageIndex(dealLead.currentStage) >= pipelineStageIndex('test_drive_completed');
  return dealDone ? 'completed' : status;
}

/** Offer card status: the linked deal offer record wins over the chat message's own payload. */
export function resolveOfferStatus(msg: ChatMessage, dealLead?: DealLead | null): string {
  const status =
    String(msg.payload?.status ?? 'pending')
      .trim()
      .toLowerCase() || 'pending';
  if (status !== 'pending' || !dealLead) return status;
  const amount = Number(msg.payload?.offerPrice);
  const offers = [...(dealLead.metadata?.offers || []), ...(dealLead.offers || [])];
  const dealOfferId = msg.payload?.dealOfferId;
  // Cards sent before dealOfferId existed fall back to matching by amount (latest wins).
  const match = dealOfferId
    ? offers.find(o => o.id === dealOfferId)
    : [...offers].reverse().find(o => o.amount === amount);
  if (match && match.status !== 'pending') return match.status;
  if (pipelineStageIndex(dealLead.currentStage) >= pipelineStageIndex('offer_accepted')) {
    return amount === dealLead.metadata?.acceptedOfferAmount ? 'accepted' : 'closed';
  }
  return status;
}

interface ReadReceiptIconProps {
  isRead: boolean;
  status?: 'sending' | 'sent' | 'delivered' | 'read' | 'failed'; // Real-time message status
  /** Use on blue / gradient sent bubbles (Messenger-style). */
  variant?: 'default' | 'onPrimary';
}

// Real-time message status indicator
const ReadReceiptIcon: React.FC<ReadReceiptIconProps> = ({
  isRead,
  status,
  variant = 'default',
}) => {
  // Priority: status > isRead (for backward compatibility)
  const messageStatus = status || (isRead ? 'read' : 'sent');
  const onPrimary = variant === 'onPrimary';

  switch (messageStatus) {
    case 'sending':
      // Clock icon for sending
      return (
        <svg
          xmlns="http://www.w3.org/2000/svg"
          className={`ml-1 inline-block h-4 w-4 animate-pulse ${onPrimary ? 'text-white/55' : 'text-gray-400'}`}
          fill="none"
          viewBox="0 0 24 24"
          stroke="currentColor"
        >
          <path
            strokeLinecap="round"
            strokeLinejoin="round"
            strokeWidth="2"
            d="M12 8v4l3 3m6-3a9 9 0 11-18 0 9 9 0 0118 0z"
          />
        </svg>
      );

    case 'sent':
      // Single check (gray) - Sent to server
      return (
        <svg
          xmlns="http://www.w3.org/2000/svg"
          className={`ml-1 inline-block h-4 w-4 ${onPrimary ? 'text-white/55' : 'text-gray-400'}`}
          fill="none"
          viewBox="0 0 24 24"
          stroke="currentColor"
        >
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M5 13l4 4L19 7" />
        </svg>
      );

    case 'delivered':
      // Double check (gray) - Delivered to recipient's device
      return (
        <svg
          xmlns="http://www.w3.org/2000/svg"
          className={`ml-1 inline-block h-4 w-4 ${onPrimary ? 'text-white/65' : 'text-gray-500'}`}
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
        >
          <path
            d="M1.5 12.5L5.5 16.5L11.5 10.5"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <path
            d="M8.5 12.5L12.5 16.5L22.5 6.5"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      );

    case 'read':
      // Double check (blue) - Read by recipient
      return (
        <svg
          xmlns="http://www.w3.org/2000/svg"
          className={`ml-1 inline-block h-4 w-4 ${onPrimary ? 'text-sky-200' : ''}`}
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          style={onPrimary ? undefined : { color: '#1E88E5' }}
        >
          <path
            d="M1.5 12.5L5.5 16.5L11.5 10.5"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <path
            d="M8.5 12.5L12.5 16.5L22.5 6.5"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      );

    case 'failed':
      // X icon for failed
      return (
        <svg
          xmlns="http://www.w3.org/2000/svg"
          className={`ml-1 inline-block h-4 w-4 ${onPrimary ? 'text-red-200' : 'text-red-500'}`}
          fill="none"
          viewBox="0 0 24 24"
          stroke="currentColor"
        >
          <path
            strokeLinecap="round"
            strokeLinejoin="round"
            strokeWidth="2"
            d="M6 18L18 6M6 6l12 12"
          />
        </svg>
      );

    default:
      // Fallback to single check
      return (
        <svg
          xmlns="http://www.w3.org/2000/svg"
          className={`ml-1 inline-block h-4 w-4 ${onPrimary ? 'text-white/55' : 'text-gray-400'}`}
          fill="none"
          viewBox="0 0 24 24"
          stroke="currentColor"
        >
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M5 13l4 4L19 7" />
        </svg>
      );
  }
};

export default ReadReceiptIcon;

// --- Reusable Offer Components ---

const formatCurrency = (value: number) =>
  new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    minimumFractionDigits: 0,
  }).format(value);

export const OfferModal: React.FC<{
  title: string;
  listingPrice?: number;
  onSubmit: (price: number) => void;
  onClose: () => void;
}> = ({ title, listingPrice, onSubmit, onClose }) => {
  const [price, setPrice] = useState('');
  const [error, setError] = useState('');

  const formatNumberWithCommas = (value: string) => {
    // Remove all non-numeric characters
    const numericValue = value.replace(/\D/g, '');
    // Add commas for Indian number format
    return numericValue.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  };

  const handlePriceChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const inputValue = e.target.value;
    // Remove commas and non-numeric characters for storage
    const numericValue = inputValue.replace(/\D/g, '');
    setPrice(numericValue);
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const offerPrice = parseInt(price, 10);
    if (isNaN(offerPrice) || offerPrice <= 0) {
      setError('Please enter a valid price.');
      return;
    }
    setError('');
    onSubmit(offerPrice);
  };

  return (
    <div
      className="fixed inset-0 flex items-center justify-center p-4"
      onClick={onClose}
      style={{
        zIndex: 2147483000, // Higher than chat widget z-index (2147482000)
        position: 'fixed',
        top: 0,
        left: 0,
        right: 0,
        bottom: 0,
        backgroundColor: 'rgba(0, 0, 0, 0.65)',
        backdropFilter: 'blur(4px)',
        WebkitBackdropFilter: 'blur(4px)',
        animation: 'fadeIn 0.2s ease-out',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
      }}
    >
      <div
        className="mx-4 w-full max-w-sm rounded-xl bg-white shadow-2xl"
        onClick={e => e.stopPropagation()}
        style={{
          position: 'relative',
          zIndex: 2147483001,
          maxHeight: '90vh',
          overflowY: 'auto',
          animation: 'fadeInScale 0.3s cubic-bezier(0.34, 1.56, 0.64, 1)',
          transform: 'scale(1)',
        }}
      >
        <form onSubmit={handleSubmit}>
          <div className="p-6">
            <div className="mb-4 flex items-start justify-between">
              <h2 className="text-xl font-bold text-reride-text-dark dark:text-reride-text-dark">
                {title}
              </h2>
              <button type="button" onClick={onClose} className="text-2xl text-gray-400">
                &times;
              </button>
            </div>
            {listingPrice && (
              <p className="mb-4 text-sm text-reride-text dark:text-reride-text">
                Listing Price: {formatCurrency(listingPrice)}
              </p>
            )}
            <div>
              <label
                htmlFor="offer-price"
                className="mb-1 block text-sm font-medium text-reride-text-dark dark:text-reride-text-dark"
              >
                Your Offer Amount (₹)
              </label>
              <input
                type="text"
                id="offer-price"
                value={formatNumberWithCommas(price)}
                onChange={handlePriceChange}
                placeholder="Enter amount"
                style={{ colorScheme: 'light dark' }}
                autoFocus
                required
                className="w-full rounded-lg border border-gray-300 bg-white p-3 text-lg text-gray-900 focus:outline-none dark:border-gray-300 dark:bg-brand-gray-700 dark:text-white"
                onFocus={e => {
                  e.currentTarget.style.borderColor = 'var(--reride-orange)';
                  e.currentTarget.style.boxShadow = '0 0 0 2px rgba(255, 107, 53, 0.1)';
                }}
                onBlur={e => {
                  e.currentTarget.style.borderColor = '';
                  e.currentTarget.style.boxShadow = '';
                }}
              />
            </div>
            {error && <p className="mt-2 text-sm text-reride-orange">{error}</p>}
          </div>
          <div className="flex justify-end rounded-b-xl bg-white px-6 py-4 dark:bg-gray-800">
            <button
              type="submit"
              className="btn-brand-primary rounded-lg px-6 py-2 font-bold text-white transition-colors"
            >
              Submit Offer
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};

export const OfferMessage: React.FC<{
  msg: ChatMessage;
  currentUserRole: User['role'];
  listingPrice?: number;
  onRespond?: (
    messageId: number,
    response: 'accepted' | 'rejected' | 'countered',
    counterPrice?: number
  ) => void;
  onOpenDealRoom?: () => void;
  dealLead?: DealLead | null;
}> = ({ msg, currentUserRole, listingPrice, onRespond, onOpenDealRoom, dealLead }) => {
  const [isCounterModalOpen, setIsCounterModalOpen] = useState(false);
  const { offerPrice, counterPrice } = msg.payload || {};

  const isRecipient =
    (currentUserRole === 'customer' && msg.sender === 'seller') ||
    (currentUserRole === 'seller' && msg.sender === 'user');
  const statusNorm = resolveOfferStatus(msg, dealLead);
  const showActions = !!onRespond && isRecipient && statusNorm === 'pending';
  const showDealRoomCta = !showActions && !!onOpenDealRoom;

  const statusInfo = {
    pending: {
      text: 'Pending',
      color:
        'bg-reride-blue-light text-reride-text-dark dark:bg-reride-blue/50 dark:text-reride-text-dark border-gray-200',
    },
    accepted: {
      text: 'Accepted',
      color:
        'bg-reride-orange-light text-reride-orange dark:bg-reride-orange/50 dark:text-reride-orange border-reride-orange',
    },
    rejected: {
      text: 'Rejected',
      color:
        'bg-reride-orange-light text-reride-orange dark:bg-reride-orange/50 dark:text-reride-orange border-reride-orange',
    },
    countered: {
      text: 'Countered',
      color:
        'bg-gray-100 text-reride-text-dark dark:bg-white dark:text-reride-text-dark border-gray-500',
    },
    confirmed: {
      text: 'Confirmed',
      color:
        'bg-reride-orange-light text-reride-orange dark:bg-reride-orange/50 dark:text-reride-orange border-reride-orange',
    },
    closed: { text: 'Closed', color: 'bg-gray-100 text-gray-600 border-gray-300' },
  };

  const handleCounterSubmit = (price: number) => {
    onRespond?.(msg.id, 'countered', price);
    setIsCounterModalOpen(false);
  };

  return (
    <>
      <div
        className={`relative z-[1] rounded-r-lg border-l-4 border-gray-200 bg-reride-off-white p-3 dark:bg-brand-gray-700/50`}
        style={{ pointerEvents: 'auto', touchAction: 'manipulation' }}
      >
        <div className="flex items-start justify-between">
          <div>
            <p className="font-semibold text-reride-text-dark dark:text-reride-text-dark">
              {msg.sender === 'user' ? 'Offer Made' : 'Counter-Offer'}
            </p>
            <p className="text-xl font-bold text-reride-text-dark dark:text-white">
              {formatCurrency(offerPrice || 0)}
            </p>
            {counterPrice && (
              <p className="text-xs text-reride-text line-through dark:text-gray-300">
                Original: {formatCurrency(counterPrice)}
              </p>
            )}
          </div>
          <span
            className={`whitespace-nowrap rounded-full bg-reride-blue-light px-2 py-0.5 text-xs font-bold text-reride-text-dark`}
          >
            {(statusInfo as Record<string, typeof statusInfo.pending>)[statusNorm]?.text ??
              statusInfo.pending.text}
          </span>
        </div>
        {showActions && (
          <div className="mt-3 flex gap-2 border-t border-gray-200 pt-3 dark:border-gray-300">
            <button
              type="button"
              onClick={e => {
                e.preventDefault();
                e.stopPropagation();
                onRespond(msg.id, 'accepted');
              }}
              className="flex-1 cursor-pointer rounded-md bg-green-500 px-3 py-1.5 text-sm font-bold text-white transition-colors hover:bg-green-600"
              style={{ pointerEvents: 'auto' }}
            >
              Accept
            </button>
            <button
              type="button"
              onClick={e => {
                e.preventDefault();
                e.stopPropagation();
                onRespond(msg.id, 'rejected');
              }}
              className="flex-1 cursor-pointer rounded-md bg-red-500 px-3 py-1.5 text-sm font-bold text-white transition-colors hover:bg-red-600"
              style={{ pointerEvents: 'auto' }}
            >
              Reject
            </button>
            {currentUserRole === 'seller' && (
              <button
                type="button"
                onClick={e => {
                  e.preventDefault();
                  e.stopPropagation();
                  setIsCounterModalOpen(true);
                }}
                className="flex-1 rounded-md bg-reride-orange px-3 py-1.5 text-sm font-bold text-white transition-colors hover:bg-reride-orange-hover"
              >
                Counter
              </button>
            )}
          </div>
        )}
        {showDealRoomCta && (
          <div className="mt-3 border-t border-gray-200 pt-3 dark:border-gray-300">
            <button
              type="button"
              onClick={e => {
                e.preventDefault();
                e.stopPropagation();
                onOpenDealRoom?.();
              }}
              className="w-full rounded-md bg-slate-100 px-3 py-1.5 text-sm font-semibold text-slate-700 transition-colors hover:bg-slate-200"
            >
              Open Deal Room
            </button>
          </div>
        )}
      </div>
      {isCounterModalOpen && (
        <OfferModal
          title="Make a Counter-Offer"
          listingPrice={listingPrice}
          onSubmit={handleCounterSubmit}
          onClose={() => setIsCounterModalOpen(false)}
        />
      )}
    </>
  );
};

export const TestDriveMessage: React.FC<{
  msg: ChatMessage;
  currentUserRole: User['role'];
  onRespond?: (messageId: number, response: 'confirmed' | 'rejected') => void;
  messages?: ChatMessage[];
  dealLead?: DealLead | null;
}> = ({ msg, currentUserRole, onRespond, messages, dealLead }) => {
  const { t, i18n } = useTranslation();
  const { date, time } = msg.payload || {};
  const isSellerRecipient = currentUserRole === 'seller' && msg.sender === 'user';
  const legacyReplyTemplates = useMemo(() => {
    const langs = (i18n.options?.supportedLngs || ['en']).filter(l => l !== 'cimode');
    return langs.flatMap(lng => [
      {
        status: 'confirmed',
        template: i18n.t('chat.testDrive.replyConfirmed', {
          lng,
          vehicle: TEST_DRIVE_VEHICLE_SLOT,
        }),
      },
      {
        status: 'rejected',
        template: i18n.t('chat.testDrive.replyDeclined', { lng, vehicle: TEST_DRIVE_VEHICLE_SLOT }),
      },
    ]);
  }, [i18n]);
  const statusNorm = resolveTestDriveStatus(msg, messages, dealLead, legacyReplyTemplates);
  const showActions = isSellerRecipient && !!onRespond && statusNorm === 'pending';

  const statusInfo = useMemo(
    (): Record<string, { text: string; color: string }> => ({
      pending: { text: t('chat.testDrive.status.pending'), color: 'bg-yellow-100 text-yellow-800' },
      confirmed: {
        text: t('chat.testDrive.status.confirmed'),
        color: 'bg-green-100 text-green-800',
      },
      rejected: { text: t('chat.testDrive.status.declined'), color: 'bg-red-100 text-red-800' },
      completed: {
        text: t('chat.testDrive.status.completed', { defaultValue: 'Completed' }),
        color: 'bg-slate-100 text-slate-700',
      },
    }),
    [t]
  );
  const statusDisplay = statusInfo[statusNorm] ?? statusInfo.pending;

  return (
    <div
      className="relative z-[1] rounded-r-lg border-l-4 border-purple-400 bg-purple-50/80 p-3"
      style={{ pointerEvents: 'auto', touchAction: 'manipulation' }}
    >
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="text-sm font-semibold text-gray-900">{t('chat.testDrive.request')}</p>
          {(date || time) && (
            <p className="mt-1 text-sm text-gray-700">
              {date && <span>{date}</span>}
              {date && time && <span> · </span>}
              {time && <span>{time}</span>}
            </p>
          )}
          {msg.text && <p className="mt-1 break-words text-xs text-gray-600">{msg.text}</p>}
        </div>
        <span
          className={`shrink-0 whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-bold ${statusDisplay.color}`}
        >
          {statusDisplay.text}
        </span>
      </div>
      {showActions && (
        <div className="mt-3 flex gap-2 border-t border-purple-200 pt-3">
          <button
            type="button"
            onClick={e => {
              e.preventDefault();
              e.stopPropagation();
              onRespond(msg.id, 'confirmed');
            }}
            className="flex-1 rounded-md bg-green-500 px-3 py-2 text-sm font-bold text-white active:scale-[0.98]"
          >
            {t('chat.testDrive.confirm')}
          </button>
          <button
            type="button"
            onClick={e => {
              e.preventDefault();
              e.stopPropagation();
              onRespond(msg.id, 'rejected');
            }}
            className="flex-1 rounded-md bg-red-500 px-3 py-2 text-sm font-bold text-white active:scale-[0.98]"
          >
            {t('chat.testDrive.decline')}
          </button>
        </div>
      )}
    </div>
  );
};
