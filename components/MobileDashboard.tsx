import React, { useState, memo, useMemo, useEffect, useCallback, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { logInfo } from '../utils/logger.js';
import type { User, Vehicle, Conversation, Notification, ChatMessage } from '../types';
import { View as ViewEnum, VehicleCategory } from '../types';
import BulkUploadModal from './BulkUploadModal';
import PricingGuidance from './PricingGuidance';
import BoostListingModal from './BoostListingModal';
import ListingLifecycleIndicator from './ListingLifecycleIndicator';
import PaymentStatusCard from './PaymentStatusCard';
import { isEffectivelyFeatured } from '../utils/listingPromotion';
import { PaymentErrorBoundary } from './ErrorBoundaries';
import { saveQrCodePngFromUrl } from '../utils/saveQrCodeImage';
import { getFirstValidImage, getSafeImageSrc, swapToPlaceholderOnError } from '../utils/imageUtils';
import {
  buildSellerQrCodeUrl,
  buildSellerShareUrl,
  sellerQrDownloadFileName,
} from '../utils/sellerQrCode';
import {
  getLastVisibleMessageForViewer,
  sellerRepliedInConversation,
} from '../utils/conversationView';
import { formatRelativeTime } from '../utils/date';
import { getThreadLastMessagePreview } from '../utils/messagePreview';
import {
  enhanceVehicleListing,
  isListingReadyToPublish,
  getListingImprovementSuggestions,
  type ListingEnhancementResult,
} from '../services/listingEnhancementService';
import SellerDisclosureForm from './SellerDisclosureForm';
import SellerCommandHome from './command-center/SellerCommandHome';
import DealDetailPage from './command-center/DealDetailPage';
import { useSellerDashboardController } from '../hooks/useSellerDashboardController';
import { countActionableSellerTasks } from '../utils/sellerViewedTasks';
import { formatIndianNumberInput, parseIndianNumberDigits } from '../utils/indianNumberInput.js';
import {
  buildVehicleDescription,
  VEHICLE_DESCRIPTION_MAX_LENGTH,
} from '../utils/buildVehicleDescription';
import {
  clearChecklistPhotoByUrl,
  extractChecklistGalleryUrls,
  getExtraGalleryImages,
  MAX_LISTING_IMAGES,
  mergeListingImages,
  syncDocumentsFromChecklist,
} from '../lib/universalChecklist/mediaSync';
import {
  verifyVahanRegistration,
  applyVahanVerifyToVehicleFields,
} from '../services/vehicleTrustService';
import MarkSoldDealModal from './MarkSoldDealModal';
import { isListingLimitReached, validateListingRenewal } from '../utils/listingPlanRules';
import { isListingExpired } from '../services/listingLifecycleService';
import { authenticatedFetch } from '../utils/authenticatedFetch';
import { buildVehicleMutationBody } from '../utils/vehicleIdentity';
import InlineChat from './InlineChat';

const LISTING_PHOTO_FALLBACK =
  'data:image/svg+xml,<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="%23ccc"><path d="M21 19V5c0-1.1-.9-2-2-2H5c-1.1 0-2 .9-2 2v14c0 1.1.9 2 2 2h14c1.1 0 2-.9 2-2zM8.5 13.5l2.5 3.01L14.5 12l4.5 6H5l3.5-4.5z"/></svg>';

/** Unified listing gallery (checklist + extras) — matches web VehicleForm Preview. */
const MobileListingPhotosSection: React.FC<{
  images: string[];
  uploading: boolean;
  inputId: string;
  onUpload: (e: React.ChangeEvent<HTMLInputElement>) => void;
  onRemove: (url: string) => void;
  labels: {
    title: string;
    hint: string;
    empty: string;
    uploading: string;
    addPhotos: string;
    formats: string;
    cover: string;
    tip: string;
  };
}> = ({ images, uploading, inputId, onUpload, onRemove, labels }) => {
  const [previewIndex, setPreviewIndex] = useState(0);
  const safeIndex = images.length === 0 ? 0 : Math.min(previewIndex, images.length - 1);
  const coverSrc = images[safeIndex] ? getSafeImageSrc(images[safeIndex]) : null;

  useEffect(() => {
    if (images.length === 0) {
      if (previewIndex !== 0) setPreviewIndex(0);
      return;
    }
    if (previewIndex > images.length - 1) setPreviewIndex(images.length - 1);
  }, [images.length, previewIndex]);

  return (
    <div className="space-y-4 border-t border-gray-200 pt-6">
      <div className="flex items-center justify-between border-b border-gray-200 pb-3">
        <h4 className="text-base font-bold text-gray-900">{labels.title}</h4>
        {images.length > 0 && (
          <span className="rounded-full bg-stone-100 px-2 py-1 text-xs font-semibold text-stone-700">
            {images.length}/{MAX_LISTING_IMAGES}
          </span>
        )}
      </div>
      <p className="text-xs text-gray-600">{labels.hint}</p>

      <div className="overflow-hidden rounded-xl border border-stone-200 bg-white shadow-sm">
        <div className="relative aspect-[16/9] bg-stone-100">
          {coverSrc ? (
            <img
              src={coverSrc}
              alt=""
              className="h-full w-full object-cover"
              onError={e => {
                (e.target as HTMLImageElement).src = LISTING_PHOTO_FALLBACK;
              }}
            />
          ) : (
            <div className="flex h-full w-full flex-col items-center justify-center gap-1 text-stone-400">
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
                  strokeWidth={1.5}
                  d="M3 7h4l2-3h6l2 3h4v12H3V7z"
                />
                <circle cx="12" cy="13" r="3.5" />
              </svg>
              <span className="text-xs font-semibold">{labels.empty}</span>
            </div>
          )}
          {images.length > 0 && (
            <span className="absolute bottom-2 right-2 rounded-md bg-stone-900/80 px-2 py-1 text-[10px] font-semibold text-white">
              {safeIndex + 1}/{images.length}
            </span>
          )}
        </div>
        {images.length > 0 && (
          <div className="flex gap-2 overflow-x-auto p-2.5">
            {images.map((url, index) => {
              const selected = index === safeIndex;
              return (
                <div key={`${url}-${index}`} className="relative shrink-0">
                  <button
                    type="button"
                    onClick={() => setPreviewIndex(index)}
                    className={`block h-14 w-20 overflow-hidden rounded-lg bg-stone-100 ring-2 transition ${
                      selected ? 'ring-orange-500' : 'ring-transparent'
                    }`}
                    aria-label={`Show photo ${index + 1}`}
                    aria-current={selected ? 'true' : undefined}
                  >
                    <img
                      src={getSafeImageSrc(url)}
                      alt=""
                      className="h-full w-full object-cover"
                      onError={e => {
                        (e.target as HTMLImageElement).src = LISTING_PHOTO_FALLBACK;
                      }}
                    />
                  </button>
                  {index === 0 && (
                    <span className="pointer-events-none absolute left-1 top-1 rounded bg-stone-900/80 px-1 py-[1px] text-[8px] font-bold text-white">
                      {labels.cover}
                    </span>
                  )}
                  <button
                    type="button"
                    onClick={() => onRemove(url)}
                    className="absolute -right-1 -top-1 flex h-5 w-5 items-center justify-center rounded-full bg-white text-red-600 shadow ring-1 ring-stone-200"
                    aria-label={`Remove photo ${index + 1}`}
                  >
                    ×
                  </button>
                </div>
              );
            })}
          </div>
        )}
      </div>

      <label
        htmlFor={inputId}
        className={`flex cursor-pointer items-center justify-center gap-3 rounded-xl border-2 border-dashed p-4 transition-all ${
          uploading
            ? 'cursor-wait border-gray-300 bg-gray-50'
            : 'border-blue-300 bg-blue-50 hover:border-blue-400 hover:bg-blue-100 active:scale-[0.98]'
        }`}
      >
        {uploading ? (
          <>
            <svg className="h-5 w-5 animate-spin text-blue-500" viewBox="0 0 24 24">
              <circle
                className="opacity-25"
                cx="12"
                cy="12"
                r="10"
                stroke="currentColor"
                strokeWidth="4"
                fill="none"
              />
              <path
                className="opacity-75"
                fill="currentColor"
                d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z"
              />
            </svg>
            <span className="text-sm font-medium text-gray-600">{labels.uploading}</span>
          </>
        ) : (
          <>
            <div className="flex h-10 w-10 items-center justify-center rounded-full bg-blue-500">
              <svg
                className="h-5 w-5 text-white"
                fill="none"
                stroke="currentColor"
                viewBox="0 0 24 24"
              >
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  strokeWidth={2}
                  d="M12 6v6m0 0v6m0-6h6m-6 0H6"
                />
              </svg>
            </div>
            <div>
              <span className="text-sm font-semibold text-blue-700">{labels.addPhotos}</span>
              <p className="text-xs text-blue-600">{labels.formats}</p>
            </div>
          </>
        )}
        <input
          id={inputId}
          type="file"
          className="sr-only"
          multiple
          accept="image/*"
          onChange={onUpload}
          disabled={uploading}
        />
      </label>

      <p className="flex items-center gap-1.5 text-xs text-gray-500">
        <svg className="h-3.5 w-3.5 text-amber-500" fill="currentColor" viewBox="0 0 20 20">
          <path
            fillRule="evenodd"
            d="M18 10a8 8 0 11-16 0 8 8 0 0116 0zm-7-4a1 1 0 11-2 0 1 1 0 012 0zM9 9a1 1 0 000 2v3a1 1 0 001 1h1a1 1 0 100-2v-3a1 1 0 00-1-1H9z"
            clipRule="evenodd"
          />
        </svg>
        {labels.tip}
      </p>
    </div>
  );
};

// ---------- Premium inline SVG icon set (kept local to avoid new deps) ----------
type IconProps = { className?: string; size?: number; stroke?: number };
const Icon = ({
  size = 20,
  stroke = 1.75,
  className,
  children,
}: IconProps & { children: React.ReactNode }) => (
  <svg
    xmlns="http://www.w3.org/2000/svg"
    viewBox="0 0 24 24"
    width={size}
    height={size}
    fill="none"
    stroke="currentColor"
    strokeWidth={stroke}
    strokeLinecap="round"
    strokeLinejoin="round"
    className={className}
    aria-hidden="true"
  >
    {children}
  </svg>
);
const IconBell = (p: IconProps) => (
  <Icon {...p}>
    <path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9" />
    <path d="M10.3 21a1.94 1.94 0 0 0 3.4 0" />
  </Icon>
);
const IconPlus = (p: IconProps) => (
  <Icon {...p}>
    <path d="M12 5v14M5 12h14" />
  </Icon>
);
const IconChevronRight = (p: IconProps) => (
  <Icon {...p}>
    <path d="M9 18l6-6-6-6" />
  </Icon>
);
const IconArrowUpRight = (p: IconProps) => (
  <Icon {...p}>
    <path d="M7 17L17 7M9 7h8v8" />
  </Icon>
);
const IconCar = (p: IconProps) => (
  <Icon {...p}>
    <path d="M5 17h14M6 17v2a1 1 0 0 0 1 1h1a1 1 0 0 0 1-1v-2M15 17v2a1 1 0 0 0 1 1h1a1 1 0 0 0 1-1v-2" />
    <path d="M3 13l2-5a2 2 0 0 1 1.85-1.25h10.3A2 2 0 0 1 19 8l2 5v3a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1v-3z" />
    <circle cx="7.5" cy="14.5" r=".75" fill="currentColor" />
    <circle cx="16.5" cy="14.5" r=".75" fill="currentColor" />
  </Icon>
);
const IconEye = (p: IconProps) => (
  <Icon {...p}>
    <path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7-10-7-10-7z" />
    <circle cx="12" cy="12" r="3" />
  </Icon>
);
const IconChat = (p: IconProps) => (
  <Icon {...p}>
    <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" />
  </Icon>
);
const IconCheck = (p: IconProps) => (
  <Icon {...p}>
    <path d="M22 11.08V12a10 10 0 1 1-5.93-9.14" />
    <path d="M22 4L12 14.01l-3-3" />
  </Icon>
);
const IconCrown = (p: IconProps) => (
  <Icon {...p}>
    <path d="M3 18h18M3 7l4 4 5-7 5 7 4-4-2 11H5z" />
  </Icon>
);
const IconUpload = (p: IconProps) => (
  <Icon {...p}>
    <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4M17 8l-5-5-5 5M12 3v12" />
  </Icon>
);
const IconList = (p: IconProps) => (
  <Icon {...p}>
    <path d="M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01" />
  </Icon>
);
const IconRocket = (p: IconProps) => (
  <Icon {...p}>
    <path d="M4.5 16.5c-1.5 1.26-2 5-2 5s3.74-.5 5-2c.71-.84.7-2.13-.09-2.91a2.18 2.18 0 0 0-2.91-.09zM12 15l-3-3a22 22 0 0 1 2-3.95A12.88 12.88 0 0 1 22 2c0 2.72-.78 7.5-6 11a22.35 22.35 0 0 1-4 2z" />
    <path d="M9 12H4s.55-3.03 2-4c1.62-1.08 5 0 5 0M12 15v5s3.03-.55 4-2c1.08-1.62 0-5 0-5" />
  </Icon>
);
const IconStar = (p: IconProps) => (
  <Icon {...p}>
    <path d="M12 2l3.09 6.26L22 9.27l-5 4.87L18.18 22 12 18.27 5.82 22 7 14.14l-5-4.87 6.91-1.01z" />
  </Icon>
);
const IconEdit = (p: IconProps) => (
  <Icon {...p}>
    <path d="M12 20h9M16.5 3.5a2.121 2.121 0 1 1 3 3L7 19l-4 1 1-4z" />
  </Icon>
);
const IconTrash = (p: IconProps) => (
  <Icon {...p}>
    <path d="M3 6h18M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6" />
  </Icon>
);
const IconShield = (p: IconProps) => (
  <Icon {...p}>
    <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" />
  </Icon>
);
const IconChart = (p: IconProps) => (
  <Icon {...p}>
    <path d="M3 3v18h18" />
    <path d="M7 14l4-4 3 3 5-6" />
  </Icon>
);
const IconSettings = (p: IconProps) => (
  <Icon {...p}>
    <circle cx="12" cy="12" r="3" />
    <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09a1.65 1.65 0 0 0-1-1.51 1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09a1.65 1.65 0 0 0 1.51-1 1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33h0a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1 1.51h0a1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82v0a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z" />
  </Icon>
);
const IconUser = (p: IconProps) => (
  <Icon {...p}>
    <path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2" />
    <circle cx="12" cy="7" r="4" />
  </Icon>
);
const IconFlag = (p: IconProps) => (
  <Icon {...p}>
    <path d="M4 15s1-1 4-1 5 2 8 2 4-1 4-1V3s-1 1-4 1-5-2-8-2-4 1-4 1z" />
    <line x1="4" y1="22" x2="4" y2="15" />
  </Icon>
);
const IconDollar = (p: IconProps) => (
  <Icon {...p}>
    <line x1="12" y1="1" x2="12" y2="23" />
    <path d="M17 5H9.5a3.5 3.5 0 0 0 0 7h5a3.5 3.5 0 0 1 0 7H6" />
  </Icon>
);
const IconTrendUp = (p: IconProps) => (
  <Icon {...p}>
    <polyline points="23 6 13.5 15.5 8.5 10.5 1 18" />
    <polyline points="17 6 23 6 23 12" />
  </Icon>
);
const IconFlame = (p: IconProps) => (
  <Icon {...p}>
    <path d="M8.5 14.5A2.5 2.5 0 0 0 11 12c0-1.38-.5-2-1-3-1.072-2.143-.224-4.054 2-6 .5 2.5 2 4.9 4 6.5 2 1.6 3 3.5 3 5.5a7 7 0 1 1-14 0c0-1.153.433-2.294 1-3a2.5 2.5 0 0 0 2.5 2.5z" />
  </Icon>
);

type SellerProfileFormData = {
  name: string;
  email: string;
  mobile: string;
  dealershipName: string;
  bio: string;
  location: string;
  address: string;
  pincode: string;
};

type ProfileEditFieldProps = {
  label: string;
  name: keyof SellerProfileFormData;
  value: string;
  error?: string;
  onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => void;
  type?: string;
  placeholder?: string;
  required?: boolean;
  multiline?: boolean;
  rows?: number;
  maxLength?: number;
  inputMode?: 'text' | 'numeric' | 'tel' | 'email';
  hint?: string;
};

/** Stable field row — must not be declared inside renderProfile or inputs lose focus on mobile. */
const ProfileEditField = React.memo(
  ({
    label,
    name,
    value,
    error,
    onChange,
    type = 'text',
    placeholder,
    required = false,
    multiline = false,
    rows = 3,
    maxLength,
    inputMode,
    hint,
  }: ProfileEditFieldProps) => {
    const baseInput: React.CSSProperties = {
      width: '100%',
      padding: '12px 14px',
      background: '#FFFFFF',
      border: `1px solid ${error ? 'rgba(220,38,38,0.45)' : 'rgba(15,23,42,0.10)'}`,
      borderRadius: 12,
      fontSize: 14,
      color: '#0F172A',
      fontWeight: 500,
      outline: 'none',
    };

    return (
      <label className="block">
        <span className="mb-1.5 block text-[11.5px] font-semibold tracking-tight text-slate-700">
          {label} {required && <span className="text-rose-500">*</span>}
        </span>
        {multiline ? (
          <textarea
            name={name}
            value={value}
            onChange={onChange}
            rows={rows}
            placeholder={placeholder}
            maxLength={maxLength}
            style={{ ...baseInput, resize: 'none' }}
          />
        ) : (
          <input
            type={type}
            name={name}
            value={value}
            onChange={onChange}
            placeholder={placeholder}
            inputMode={inputMode}
            maxLength={maxLength}
            style={baseInput}
            required={required}
          />
        )}
        {hint && !error && <p className="mt-1 text-[10.5px] font-medium text-slate-400">{hint}</p>}
        {error && <p className="mt-1 text-[11px] font-semibold text-rose-600">{error}</p>}
      </label>
    );
  }
);

interface MobileDashboardProps {
  currentUser: User;
  userVehicles: Vehicle[];
  conversations: Conversation[];
  allVehicles?: Vehicle[]; // For pricing guidance and analytics
  reportedVehicles?: Vehicle[]; // For reports view
  onNavigate: (view: ViewEnum) => void;
  onEditVehicle?: (vehicle: Vehicle) => void;
  onDeleteVehicle: (vehicleId: number) => void;
  onMarkAsSold: (vehicleId: number) => void;
  onMarkAsUnsold?: (vehicleId: number) => void;
  onFeatureListing: (vehicleId: number) => void;
  onSendMessage: (conversationId: string, message: string) => void;
  onSellerSendMessage?: (
    conversationId: string,
    messageText: string,
    type?: ChatMessage['type'],
    payload?: unknown
  ) => void;
  onMarkConversationAsRead: (conversationId: string) => void;
  typingStatus: { conversationId: string; userRole: 'customer' | 'seller' } | null;
  onUserTyping: (conversationId: string, userRole: 'customer' | 'seller') => void;
  onUserStoppedTyping?: (conversationId: string) => void;
  onMarkMessagesAsRead: (conversationId: string, readerRole: 'customer' | 'seller') => void;
  onFlagContent: (type: 'vehicle' | 'conversation', id: string | number, reason: string) => void;
  chatPeerOnlineByConversationId?: Record<string, boolean>;
  onLogout?: () => void;
  // Add vehicle form handlers
  onAddVehicle?: (
    vehicleData: Omit<Vehicle, 'id' | 'averageRating' | 'ratingCount'>,
    isFeaturing?: boolean
  ) => Promise<boolean> | boolean;
  onAddMultipleVehicles?: (
    vehicles: Omit<Vehicle, 'id' | 'averageRating' | 'ratingCount'>[]
  ) => void;
  onUpdateVehicle?: (vehicleData: Vehicle) => void;
  vehicleData?: any; // Vehicle data for form
  // Add prop for viewing vehicle details
  onViewVehicle?: (vehicle: Vehicle) => void;
  // Profile editing
  onUpdateProfile?: (profileData: Partial<User>) => Promise<void>;
  onUpdateSellerProfile?: (details: Partial<User>) => void | Promise<void>;
  // Notifications
  notifications?: Notification[];
  onNotificationClick?: (notification: Notification) => void;
  onMarkNotificationsAsRead?: (ids: number[]) => void;
  // Toast notifications
  addToast?: (message: string, type: 'success' | 'error' | 'info' | 'warning') => void;
  // Boost listing
  onBoostListing?: (vehicleId: number, packageId: string) => Promise<void>;
  // Request certification
  onRequestCertification?: (vehicleId: number) => void;
  /** Opens this buyer thread so the seller can reply (inbox + composer). */
  onSellerOpenChat?: (conversation: Conversation) => void;
  onSetConversationReadState?: (conversationId: string, isRead: boolean) => void;
  onMarkAllAsReadBySeller?: () => void;
}

type DashboardTab =
  | 'overview'
  | 'hotLeads'
  | 'listings'
  | 'messages'
  | 'analytics'
  | 'salesHistory'
  | 'reports'
  | 'settings'
  | 'profile'
  | 'addVehicle'
  | 'editVehicle'
  | 'notifications';

type VehicleDataTree = Record<
  string,
  Array<{ name: string; models: Array<{ name: string; variants: string[] }> }>
>;

function formatVehicleCategoryLabel(category: string): string {
  return category
    .replace(/_/g, ' ')
    .replace(/-/g, ' ')
    .toLowerCase()
    .replace(/\b\w/g, l => l.toUpperCase());
}

function getVehicleCategories(data: VehicleDataTree): string[] {
  return Object.keys(data || {})
    .filter(Boolean)
    .sort();
}

function getMakesForCategory(data: VehicleDataTree, category: string): string[] {
  if (!category || !data[category]) return [];
  return data[category]
    .map(make => make?.name)
    .filter((name): name is string => typeof name === 'string' && name.length > 0)
    .sort();
}

function getModelsForMake(data: VehicleDataTree, category: string, make: string): string[] {
  if (!category || !make || !data[category]) return [];
  const makeData = data[category].find(m => m?.name === make);
  if (!makeData?.models) return [];
  return makeData.models
    .map(model => model?.name)
    .filter((name): name is string => typeof name === 'string' && name.length > 0)
    .sort();
}

function getVariantsForModel(
  data: VehicleDataTree,
  category: string,
  make: string,
  model: string
): string[] {
  if (!category || !make || !model || !data[category]) return [];
  const makeData = data[category].find(m => m?.name === make);
  const modelData = makeData?.models?.find(m => m?.name === model);
  if (!modelData?.variants) return [];
  return modelData.variants
    .filter((variant): variant is string => typeof variant === 'string' && variant.length > 0)
    .sort();
}

type VehicleIdentityFieldsProps = {
  category: string;
  make: string;
  model: string;
  variant: string;
  categories: string[];
  makes: string[];
  models: string[];
  variants: string[];
  errors: Record<string, string>;
  onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => void;
  selectClassName?: string;
  t: (key: string, defaultValue?: string) => string;
};

const VehicleIdentityFields: React.FC<VehicleIdentityFieldsProps> = ({
  category,
  make,
  model,
  variant,
  categories,
  makes,
  models,
  variants,
  errors,
  onChange,
  selectClassName = 'native-input bg-white',
  t,
}) => {
  const fieldId = React.useId().replace(/:/g, '');
  const makeListId = `${fieldId}-make`;
  const modelListId = `${fieldId}-model`;
  const variantListId = `${fieldId}-variant`;

  return (
    <>
      <div>
        <label className="mb-2 block text-sm font-semibold text-gray-700">
          {t('sellerListing.label.category', 'Category')} <span className="text-red-500">*</span>
        </label>
        <select
          name="category"
          value={category || ''}
          onChange={onChange}
          className={`${selectClassName} ${errors.category ? 'bg-red-50' : ''}`}
          required
        >
          <option value="" disabled>
            {t('sellerListing.placeholder.category', 'Select category')}
          </option>
          {categories.map(cat => (
            <option key={cat} value={cat}>
              {formatVehicleCategoryLabel(cat)}
            </option>
          ))}
        </select>
        {errors.category && (
          <p className="mt-1.5 text-xs font-medium text-red-600">{errors.category}</p>
        )}
      </div>

      <div>
        <label className="mb-2 block text-sm font-semibold text-gray-700">
          {t('sellerListing.label.make')} <span className="text-red-500">*</span>
        </label>
        <input
          type="text"
          name="make"
          value={make || ''}
          onChange={onChange}
          list={makeListId}
          placeholder={
            !category
              ? t('sellerListing.placeholder.selectCategoryFirst', 'Select category first')
              : t('sellerListing.placeholder.makeSelect', 'Select or type make')
          }
          className={`${selectClassName} ${errors.make ? 'bg-red-50' : ''}`}
          disabled={!category}
          autoComplete="off"
          required
        />
        <datalist id={makeListId}>
          {makes.map(item => (
            <option key={item} value={item} />
          ))}
        </datalist>
        {errors.make && <p className="mt-1.5 text-xs font-medium text-red-600">{errors.make}</p>}
      </div>

      <div>
        <label className="mb-2 block text-sm font-semibold text-gray-700">
          {t('sellerListing.label.model')} <span className="text-red-500">*</span>
        </label>
        <input
          type="text"
          name="model"
          value={model || ''}
          onChange={onChange}
          list={modelListId}
          placeholder={
            !make
              ? t('sellerListing.placeholder.selectMakeFirst', 'Select make first')
              : t('sellerListing.placeholder.modelSelect', 'Select or type model')
          }
          className={`${selectClassName} ${errors.model ? 'bg-red-50' : ''}`}
          disabled={!make}
          autoComplete="off"
          required
        />
        <datalist id={modelListId}>
          {models.map(item => (
            <option key={item} value={item} />
          ))}
        </datalist>
        {errors.model && <p className="mt-1.5 text-xs font-medium text-red-600">{errors.model}</p>}
      </div>

      <div>
        <label className="mb-2 block text-sm font-semibold text-gray-700">
          {t('sellerListing.label.variant')}
        </label>
        <input
          type="text"
          name="variant"
          value={variant || ''}
          onChange={onChange}
          list={variantListId}
          placeholder={
            !model
              ? t('sellerListing.placeholder.selectModelFirst', 'Select model first')
              : t('sellerListing.placeholder.variantSelect', 'Select or type variant (optional)')
          }
          className={selectClassName}
          disabled={!model}
          autoComplete="off"
        />
        <datalist id={variantListId}>
          {variants.map(item => (
            <option key={item} value={item} />
          ))}
        </datalist>
      </div>
    </>
  );
};

const MobileDashboard: React.FC<MobileDashboardProps> = memo(
  ({
    currentUser,
    userVehicles,
    conversations,
    allVehicles = [],
    reportedVehicles = [],
    onNavigate,
    onEditVehicle: _onEditVehicle,
    onDeleteVehicle,
    onMarkAsSold: _onMarkAsSold,
    onMarkAsUnsold,
    onFeatureListing: _onFeatureListing,
    onSendMessage,
    onSellerSendMessage,
    onMarkConversationAsRead,
    typingStatus,
    onUserTyping,
    onUserStoppedTyping,
    onMarkMessagesAsRead,
    onFlagContent,
    chatPeerOnlineByConversationId,
    onLogout,
    onAddVehicle,
    onAddMultipleVehicles,
    onUpdateVehicle,
    vehicleData,
    onViewVehicle,
    onUpdateProfile,
    onUpdateSellerProfile,
    notifications = [],
    onNotificationClick,
    onMarkNotificationsAsRead,
    addToast,
    onBoostListing,
    onRequestCertification,
    onSellerOpenChat,
    onSetConversationReadState,
    onMarkAllAsReadBySeller,
  }) => {
    void _onFeatureListing;
    const { t } = useTranslation();
    const identityT = useCallback(
      (key: string, defaultValue?: string) => String(t(key, defaultValue ?? key)),
      [t]
    );
    const notify = useCallback(
      (message: string, type: 'success' | 'error' | 'info' | 'warning' = 'info') => {
        if (addToast) {
          addToast(message, type);
          return;
        }
        if (type === 'error') console.error(message);
        else logInfo(message);
      },
      [addToast]
    );
    const [activeTab, setActiveTab] = useState<DashboardTab>('overview');
    const [selectedDealId, setSelectedDealId] = useState<string | null>(null);
    const {
      isSeller,
      plan,
      planLoading,
      commandCenter,
      commandCenterLoading,
      commandCenterError,
      refreshDealCommandStats,
    } = useSellerDashboardController(currentUser);
    const [viewedTasksVersion, setViewedTasksVersion] = useState(0);
    const [messagesHubFilter, setMessagesHubFilter] = useState<'all' | 'unread' | 'read'>('all');
    const [hubSelectedConversation, setHubSelectedConversation] = useState<Conversation | null>(
      null
    );
    const [editingVehicle, setEditingVehicle] = useState<Vehicle | null>(null);
    const [editFormData, setEditFormData] = useState<Vehicle | null>(null);
    const [isSubmitting, setIsSubmitting] = useState(false);
    const [editErrors, setEditErrors] = useState<Record<string, string>>({});
    const [showBulkUpload, setShowBulkUpload] = useState(false);
    const [boostVehicle, setBoostVehicle] = useState<Vehicle | null>(null);
    const [markSoldVehicle, setMarkSoldVehicle] = useState<Vehicle | null>(null);
    /** Seller analytics tab: which rolling window to use for views / inquiries. */
    const [analyticsRangeDays, setAnalyticsRangeDays] = useState<7 | 30 | 90>(30);
    const [selectedBanks, setSelectedBanks] = useState<string[]>([]);
    const [isSavingBanks, setIsSavingBanks] = useState(false);
    const [saveSuccess, setSaveSuccess] = useState(false);

    // Add vehicle form state
    const initialAddFormData: Omit<Vehicle, 'id' | 'averageRating' | 'ratingCount'> = {
      make: '',
      model: '',
      variant: '',
      year: new Date().getFullYear(),
      price: 0,
      mileage: 0,
      description: '',
      engine: '',
      transmission: 'Automatic',
      fuelType: 'Petrol',
      fuelEfficiency: '',
      color: '',
      features: [],
      images: [],
      documents: [],
      sellerEmail: currentUser.email,
      category: VehicleCategory.FOUR_WHEELER,
      status: 'published',
      isFeatured: false,
      registrationYear: new Date().getFullYear(),
      insuranceValidity: '',
      insuranceType: 'Comprehensive',
      rto: '',
      city: '',
      state: '',
      location: '',
      noOfOwners: 1,
      displacement: '',
      groundClearance: '',
      bootSpace: '',
      qualityReport: { fixesDone: [] },
      certifiedInspection: null,
      certificationStatus: 'none',
    };

    const [addFormData, setAddFormData] = useState(initialAddFormData);
    const [addErrors, setAddErrors] = useState<Record<string, string>>({});
    const [isAddingVehicle, setIsAddingVehicle] = useState(false);
    const addDescriptionManualRef = useRef(false);
    const addLastAutoDescriptionRef = useRef('');
    const editDescriptionManualRef = useRef(false);
    const editLastAutoDescriptionRef = useRef('');

    // Profile editing state
    const [isEditingProfile, setIsEditingProfile] = useState(false);
    const [profileFormData, setProfileFormData] = useState({
      name: currentUser.name,
      email: currentUser.email,
      mobile: currentUser.mobile || '',
      dealershipName: currentUser?.dealershipName || '',
      bio: currentUser?.bio || '',
      location: currentUser?.location || '',
      address: currentUser?.address || '',
      pincode: currentUser?.pincode || '',
    });
    const [profileErrors, setProfileErrors] = useState<Record<string, string>>({});
    const [isSavingProfile, setIsSavingProfile] = useState(false);

    // Update edit form data when editingVehicle changes
    React.useEffect(() => {
      if (editingVehicle) {
        editDescriptionManualRef.current = Boolean(editingVehicle.description?.trim());
        editLastAutoDescriptionRef.current = '';
        setEditFormData(editingVehicle);
      } else {
        editDescriptionManualRef.current = false;
        editLastAutoDescriptionRef.current = '';
        setEditFormData(null);
      }
      setEditErrors({});
    }, [editingVehicle]);

    // Sync profile form from server user — skip while the seller is actively editing.
    React.useEffect(() => {
      if (isEditingProfile) return;
      setProfileFormData({
        name: currentUser.name,
        email: currentUser.email,
        mobile: currentUser.mobile || '',
        dealershipName: currentUser?.dealershipName || '',
        bio: currentUser?.bio || '',
        location: currentUser?.location || '',
        address: currentUser?.address || '',
        pincode: currentUser?.pincode || '',
      });
    }, [currentUser, isEditingProfile]);

    // Reset add form when switching away from addVehicle tab
    React.useEffect(() => {
      if (activeTab !== 'addVehicle') {
        addDescriptionManualRef.current = false;
        addLastAutoDescriptionRef.current = '';
        setAddFormData({
          ...initialAddFormData,
          sellerEmail: currentUser.email, // Ensure sellerEmail is current
        });
        setAddErrors({});
      } else {
        // When switching to addVehicle tab, ensure sellerEmail is set
        setAddFormData(prev => ({
          ...prev,
          sellerEmail: currentUser.email,
        }));
      }
    }, [activeTab, currentUser.email]);

    const addAutoDescription = useMemo(
      () => buildVehicleDescription(addFormData),
      [
        addFormData.make,
        addFormData.model,
        addFormData.variant,
        addFormData.year,
        addFormData.registrationYear,
        addFormData.mileage,
        addFormData.noOfOwners,
        addFormData.city,
        addFormData.state,
        addFormData.rto,
        addFormData.price,
        addFormData.transmission,
        addFormData.fuelType,
        addFormData.fuelEfficiency,
        addFormData.color,
        addFormData.insuranceType,
        addFormData.insuranceValidity,
        addFormData.features,
      ]
    );

    useEffect(() => {
      if (!addAutoDescription || addDescriptionManualRef.current) return;
      addLastAutoDescriptionRef.current = addAutoDescription;
      setAddFormData(prev =>
        prev.description === addAutoDescription
          ? prev
          : { ...prev, description: addAutoDescription }
      );
    }, [addAutoDescription]);

    const editAutoDescription = useMemo(
      () => (editFormData ? buildVehicleDescription(editFormData) : ''),
      [
        editFormData?.make,
        editFormData?.model,
        editFormData?.variant,
        editFormData?.year,
        editFormData?.registrationYear,
        editFormData?.mileage,
        editFormData?.noOfOwners,
        editFormData?.city,
        editFormData?.state,
        editFormData?.rto,
        editFormData?.price,
        editFormData?.transmission,
        editFormData?.fuelType,
        editFormData?.fuelEfficiency,
        editFormData?.color,
        editFormData?.insuranceType,
        editFormData?.insuranceValidity,
        editFormData?.features,
      ]
    );

    useEffect(() => {
      if (!editAutoDescription || editDescriptionManualRef.current) return;
      editLastAutoDescriptionRef.current = editAutoDescription;
      setEditFormData(prev =>
        !prev || prev.description === editAutoDescription
          ? prev
          : { ...prev, description: editAutoDescription }
      );
    }, [editAutoDescription]);

    const isAdmin = currentUser.role === 'admin';

    useEffect(() => {
      if (activeTab !== 'hotLeads') {
        setSelectedDealId(null);
      }
    }, [activeTab]);

    const hotLeadsBadgeCount = useMemo(() => {
      return countActionableSellerTasks(
        commandCenter?.tasks,
        commandCenter?.stats?.pendingInterestCount ?? 0
      );
      // eslint-disable-next-line react-hooks/exhaustive-deps -- viewedTasksVersion bumps after markSellerTaskViewed
    }, [commandCenter, viewedTasksVersion]);

    const openHotLeadConversation = useCallback(
      (conv: Conversation) => {
        onMarkConversationAsRead(conv.id);
        onMarkMessagesAsRead(conv.id, 'seller');
        if (onSellerOpenChat) {
          onSellerOpenChat(conv);
        } else {
          setHubSelectedConversation(conv);
          setActiveTab('messages');
        }
      },
      [onMarkConversationAsRead, onMarkMessagesAsRead, onSellerOpenChat]
    );

    // Keep bank checkboxes in sync with server when `partnerBanks` actually changes.
    // Do NOT depend on the whole `currentUser` object — it gets a new reference often and
    // was resetting local selections on every re-render, so toggles looked "broken".
    const partnerBanksServerKey = useMemo(
      () => JSON.stringify(currentUser?.partnerBanks ?? null),
      [currentUser?.partnerBanks]
    );
    useEffect(() => {
      if (!isSeller) return;
      const banks = currentUser?.partnerBanks;
      setSelectedBanks(Array.isArray(banks) ? [...banks] : []);
    }, [isSeller, partnerBanksServerKey]);

    // Calculate stats
    const safeUserVehicles = userVehicles || [];
    const safeConversations = conversations || [];
    const safeAllVehicles = allVehicles || [];
    const safeReportedVehicles = reportedVehicles || [];

    const safeVehicleData = useMemo((): VehicleDataTree => {
      if (vehicleData && typeof vehicleData === 'object' && Object.keys(vehicleData).length > 0) {
        return vehicleData as VehicleDataTree;
      }
      return {
        [VehicleCategory.FOUR_WHEELER]: [],
        [VehicleCategory.TWO_WHEELER]: [],
        [VehicleCategory.THREE_WHEELER]: [],
      };
    }, [vehicleData]);

    const addVehicleCategories = useMemo(
      () => getVehicleCategories(safeVehicleData),
      [safeVehicleData]
    );
    const addAvailableMakes = useMemo(
      () => getMakesForCategory(safeVehicleData, addFormData.category || ''),
      [safeVehicleData, addFormData.category]
    );
    const addAvailableModels = useMemo(
      () => getModelsForMake(safeVehicleData, addFormData.category || '', addFormData.make || ''),
      [safeVehicleData, addFormData.category, addFormData.make]
    );
    const addAvailableVariants = useMemo(
      () =>
        getVariantsForModel(
          safeVehicleData,
          addFormData.category || '',
          addFormData.make || '',
          addFormData.model || ''
        ),
      [safeVehicleData, addFormData.category, addFormData.make, addFormData.model]
    );

    const editFormCategory = editFormData?.category || editingVehicle?.category || '';
    const editAvailableMakes = useMemo(
      () => getMakesForCategory(safeVehicleData, editFormCategory),
      [safeVehicleData, editFormCategory]
    );
    const editAvailableModels = useMemo(
      () =>
        getModelsForMake(
          safeVehicleData,
          editFormCategory,
          editFormData?.make || editingVehicle?.make || ''
        ),
      [safeVehicleData, editFormCategory, editFormData?.make, editingVehicle?.make]
    );
    const editAvailableVariants = useMemo(
      () =>
        getVariantsForModel(
          safeVehicleData,
          editFormCategory,
          editFormData?.make || editingVehicle?.make || '',
          editFormData?.model || editingVehicle?.model || ''
        ),
      [
        safeVehicleData,
        editFormCategory,
        editFormData?.make,
        editFormData?.model,
        editingVehicle?.make,
        editingVehicle?.model,
      ]
    );

    const handleMarkAsSold = useCallback(
      (vehicleId: number) => {
        const vehicle = safeUserVehicles.find(v => v?.id === vehicleId);
        if (vehicle) {
          setMarkSoldVehicle(vehicle);
          return;
        }
        void _onMarkAsSold(vehicleId);
      },
      [safeUserVehicles, _onMarkAsSold]
    );

    const handleRenewVehicle = useCallback(
      async (vehicleId: number) => {
        const vehicle = safeUserVehicles.find(v => v?.id === vehicleId);
        if (!vehicle) {
          notify('Listing not found. Please refresh and try again.', 'error');
          return;
        }
        const validation = validateListingRenewal(currentUser, vehicle, safeUserVehicles, plan);
        if (!validation.allowed) {
          notify(validation.reason || 'Cannot renew this listing.', 'error');
          return;
        }
        try {
          const response = await authenticatedFetch('/api/vehicles?action=refresh', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(
              buildVehicleMutationBody(vehicleId, safeUserVehicles, {
                action: 'refresh',
                refreshAction: 'renew',
                sellerEmail: currentUser?.email,
              })
            ),
          });
          const result = await response.json().catch(() => null);
          if (response.ok && result?.success && result.vehicle) {
            onUpdateVehicle?.(result.vehicle);
            notify('Listing renewed successfully. It is visible to buyers again.', 'success');
            return;
          }
          notify(result?.reason || 'Failed to renew listing. Please try again.', 'error');
        } catch {
          notify('Failed to renew listing. Please try again.', 'error');
        }
      },
      [safeUserVehicles, currentUser, plan, notify, onUpdateVehicle]
    );

    const totalListings = safeUserVehicles.length;
    const activeListings = safeUserVehicles.filter(v => v && v.status === 'published').length;
    const publishedVehicles = safeUserVehicles.filter(v => v && v.status === 'published');
    const soldListings = safeUserVehicles.filter(v => v && v.status === 'sold').length;
    const totalViews = publishedVehicles.reduce((sum, v) => sum + (v?.views || 0), 0);
    const totalInquiries = safeConversations.length;
    const reportedCount = safeReportedVehicles.length;
    const featuredListingsCount = safeUserVehicles.filter(
      v => v && isEffectivelyFeatured(v)
    ).length;
    const listingAtLimit = useMemo(
      () => isListingLimitReached(currentUser, safeUserVehicles, plan),
      [currentUser, safeUserVehicles, plan]
    );

    const openAddVehicleTab = useCallback(() => {
      if (listingAtLimit) {
        notify(
          "You've reached your plan's active listing limit. Unpublish or sell a listing, or upgrade your plan.",
          'warning'
        );
        return;
      }
      setEditingVehicle(null);
      setActiveTab('addVehicle');
    }, [listingAtLimit, notify]);
    const unreadSellerThreads = useMemo(
      () => safeConversations.filter(c => c && !c.isReadBySeller).length,
      [safeConversations]
    );

    const hubConversationList = useMemo(() => {
      if (!isSeller) return [];
      const sorted = [...safeConversations].sort(
        (a, b) => new Date(b.lastMessageAt).getTime() - new Date(a.lastMessageAt).getTime()
      );
      if (messagesHubFilter === 'unread') return sorted.filter(c => c && !c.isReadBySeller);
      if (messagesHubFilter === 'read') return sorted.filter(c => c && c.isReadBySeller);
      return sorted;
    }, [isSeller, safeConversations, messagesHubFilter]);

    const [showMoreTabs, setShowMoreTabs] = useState(false);
    const primaryTabIds = useMemo(
      () =>
        new Set<DashboardTab>(
          isSeller ? ['overview', 'listings', 'messages'] : ['overview', 'listings']
        ),
      [isSeller]
    );

    const tabs = useMemo(() => {
      const row: {
        id: DashboardTab;
        label: string;
        icon: React.ReactNode;
        count: number | null;
      }[] = [
        {
          id: 'overview',
          label: t('sellerDashboard.mobile.tab.overview'),
          icon: <IconChart size={15} stroke={2} />,
          count: null,
        },
      ];
      if (isSeller) {
        row.push({
          id: 'hotLeads',
          label: t('sellerDashboard.mobile.tab.hotLeads', 'Hot leads'),
          icon: <IconFlame size={15} stroke={2} />,
          count: hotLeadsBadgeCount > 0 ? hotLeadsBadgeCount : null,
        });
      }
      row.push({
        id: 'listings',
        label: t('sellerDashboard.mobile.tab.listings'),
        icon: <IconCar size={15} stroke={2} />,
        count: totalListings,
      });
      if (isSeller) {
        row.push({
          id: 'messages',
          label: t('sellerDashboard.mobile.tab.messages'),
          icon: <IconChat size={15} stroke={2} />,
          count: unreadSellerThreads > 0 ? unreadSellerThreads : null,
        });
      }
      row.push(
        {
          id: 'analytics',
          label: t('sellerDashboard.mobile.tab.analytics'),
          icon: <IconTrendUp size={15} stroke={2} />,
          count: null,
        },
        {
          id: 'salesHistory',
          label: t('sellerDashboard.mobile.tab.sales'),
          icon: <IconDollar size={15} stroke={2} />,
          count: soldListings,
        },
        {
          id: 'reports',
          label: t('sellerDashboard.mobile.tab.reports'),
          icon: <IconFlag size={15} stroke={2} />,
          count: reportedCount,
        },
        {
          id: 'settings',
          label: t('sellerDashboard.mobile.tab.settings'),
          icon: <IconSettings size={15} stroke={2} />,
          count: null,
        },
        {
          id: 'profile',
          label: t('sellerDashboard.mobile.tab.profile'),
          icon: <IconUser size={15} stroke={2} />,
          count: null,
        }
      );
      return row;
    }, [
      t,
      totalListings,
      soldListings,
      reportedCount,
      isSeller,
      unreadSellerThreads,
      hotLeadsBadgeCount,
    ]);

    const visibleTabs = useMemo(
      () => tabs.filter(tab => showMoreTabs || primaryTabIds.has(tab.id) || tab.id === activeTab),
      [tabs, showMoreTabs, primaryTabIds, activeTab]
    );

    const renderHotLeads = () => {
      if (selectedDealId) {
        return (
          <div className="pb-4">
            <DealDetailPage
              leadId={selectedDealId}
              currentUser={currentUser}
              role="seller"
              conversations={safeConversations}
              onBack={() => setSelectedDealId(null)}
              onOpenConversation={openHotLeadConversation}
              onNotify={(message, type) => addToast?.(message, type ?? 'info')}
            />
          </div>
        );
      }

      return (
        <div className="pb-4">
          <SellerCommandHome
            seller={currentUser}
            conversations={safeConversations}
            compact
            commandCenter={commandCenter}
            commandCenterLoading={commandCenterLoading}
            commandCenterError={commandCenterError}
            onRefreshCommandCenter={force => refreshDealCommandStats(force)}
            onOpenDeal={leadId => setSelectedDealId(leadId)}
            onOpenConversation={openHotLeadConversation}
            onNavigateToMessages={() => setActiveTab('messages')}
            onNavigateToListings={() => setActiveTab('listings')}
            onNotify={(message, type) => {
              addToast?.(message, type ?? 'info');
              void refreshDealCommandStats(true);
            }}
            onTaskViewed={() => setViewedTasksVersion(v => v + 1)}
          />
        </div>
      );
    };

    const renderOverview = () => {
      const conversionRate =
        totalListings > 0 ? Math.round((soldListings / totalListings) * 100) : 0;

      return (
        <div className="space-y-4 pb-4">
          {/* -- Premium Welcome Hero -- */}
          <div
            className="relative overflow-hidden rounded-3xl text-white"
            style={{
              background:
                'radial-gradient(120% 120% at 0% 0%, #1F1F2A 0%, #0E0E14 55%, #0A0A10 100%)',
              border: '1px solid rgba(255,255,255,0.06)',
              boxShadow: '0 20px 50px -22px rgba(0,0,0,0.55), inset 0 1px 0 rgba(255,255,255,0.05)',
            }}
          >
            {/* Accent stripe */}
            <div
              aria-hidden
              className="absolute left-0 top-0 h-full w-[3px]"
              style={{ background: 'linear-gradient(180deg, #FF8456, #FF6B35 60%, transparent)' }}
            />
            {/* Subtle dot grid */}
            <div
              aria-hidden
              className="pointer-events-none absolute inset-0 opacity-[0.07]"
              style={{
                backgroundImage: 'radial-gradient(rgba(255,255,255,0.6) 1px, transparent 1px)',
                backgroundSize: '14px 14px',
              }}
            />
            {/* Glow */}
            <div
              aria-hidden
              className="pointer-events-none absolute -right-20 -top-16 h-72 w-72 rounded-full"
              style={{
                background: 'radial-gradient(closest-side, rgba(255,107,53,0.20), transparent 70%)',
              }}
            />

            <div className="relative p-5">
              <div className="mb-3 flex items-center gap-2">
                <span
                  className="inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[10.5px] font-semibold uppercase tracking-[0.16em] text-white/80"
                  style={{
                    background: 'rgba(255,107,53,0.12)',
                    border: '1px solid rgba(255,107,53,0.30)',
                  }}
                >
                  <span className="h-1.5 w-1.5 rounded-full bg-[#FF8456] shadow-[0_0_10px_rgba(255,132,86,0.8)]" />
                  {isSeller ? 'Seller hub' : isAdmin ? 'Admin' : 'Buyer hub'}
                </span>
              </div>
              <h2
                className="mb-1.5 font-semibold text-white"
                style={{ fontSize: '22px', lineHeight: 1.15, letterSpacing: '-0.025em' }}
              >
                {t('sellerDashboard.mobile.welcome', {
                  name: currentUser.name?.split(' ')[0] || '',
                })}
              </h2>
              <p className="max-w-sm text-[13.5px] font-medium leading-relaxed text-white/60">
                {isSeller
                  ? t('sellerDashboard.mobile.manageListings')
                  : isAdmin
                    ? t('sellerDashboard.mobile.monitorPlatform')
                    : t('sellerDashboard.mobile.trackBuyerJourney')}
              </p>

              {/* Hero metrics rail */}
              {isSeller && (
                <div className="mt-5 grid grid-cols-3 gap-3">
                  {[
                    { label: 'Active', value: activeListings },
                    { label: 'Views', value: totalViews.toLocaleString('en-IN') },
                    { label: 'Inquiries', value: totalInquiries },
                  ].map(m => (
                    <div
                      key={m.label}
                      className="rounded-2xl px-3 py-2.5"
                      style={{
                        background: 'rgba(255,255,255,0.04)',
                        border: '1px solid rgba(255,255,255,0.06)',
                      }}
                    >
                      <p className="text-[10px] font-semibold uppercase tracking-[0.16em] text-white/45">
                        {m.label}
                      </p>
                      <p className="mt-1 text-[18px] font-bold tracking-tight text-white">
                        {m.value}
                      </p>
                    </div>
                  ))}
                </div>
              )}

              {isSeller && (
                <button
                  type="button"
                  onClick={() => {
                    openAddVehicleTab();
                  }}
                  disabled={listingAtLimit}
                  aria-disabled={listingAtLimit}
                  className={`mt-5 inline-flex items-center gap-2 rounded-full px-4 py-2.5 text-[13px] font-semibold text-white transition-transform active:scale-[0.97] ${listingAtLimit ? 'cursor-not-allowed opacity-50' : ''}`}
                  style={{
                    background: 'linear-gradient(135deg, #FF8456 0%, #FF6B35 100%)',
                    boxShadow:
                      '0 10px 24px -10px rgba(255,107,53,0.6), inset 0 1px 0 rgba(255,255,255,0.25)',
                  }}
                >
                  <IconPlus size={16} stroke={2.4} />
                  List a vehicle
                  <IconArrowUpRight size={14} stroke={2.2} className="opacity-90" />
                </button>
              )}
            </div>
          </div>

          {isSeller && (
            <button
              type="button"
              onClick={() => setActiveTab('hotLeads')}
              className="w-full rounded-3xl p-4 text-left transition-all active:scale-[0.98]"
              style={{
                background: '#FFFFFF',
                border: '1px solid rgba(15,23,42,0.06)',
                boxShadow: '0 1px 2px rgba(15,23,42,0.04), 0 8px 24px -16px rgba(15,23,42,0.20)',
              }}
            >
              <div className="flex items-center justify-between gap-3">
                <div className="flex min-w-0 items-center gap-3">
                  <span
                    className="grid h-10 w-10 shrink-0 place-items-center rounded-xl"
                    style={{ background: 'rgba(255,107,53,0.10)', color: '#FF6B35' }}
                  >
                    <IconFlame size={18} stroke={2} />
                  </span>
                  <div className="min-w-0">
                    <p className="text-[10px] font-bold uppercase tracking-[0.16em] text-reride-orange">
                      {t('sellerDashboard.hotLeads.title', 'Hot leads')}
                    </p>
                    <p className="truncate text-[14px] font-semibold text-slate-900">
                      {hotLeadsBadgeCount > 0
                        ? `${hotLeadsBadgeCount} need${hotLeadsBadgeCount === 1 ? 's' : ''} your attention`
                        : 'Review buyer interest and active deals'}
                    </p>
                  </div>
                </div>
                <span className="shrink-0 text-slate-300">
                  <IconChevronRight size={18} stroke={2} />
                </span>
              </div>
            </button>
          )}

          {/* -- Premium Stats Grid (2x2) — buyers/admins only; sellers use Hot leads tab -- */}
          {!isSeller && (
            <div className="grid grid-cols-2 gap-3">
              {[
                {
                  key: 'listings',
                  label: t('sellerDashboard.mobile.tab.listings'),
                  value: totalListings,
                  hint:
                    activeListings > 0
                      ? t('sellerDashboard.mobile.nActive', { count: activeListings })
                      : 'Start your first',
                  icon: <IconCar size={16} stroke={1.9} />,
                  accent: '#2563EB',
                  accentSoft: 'rgba(37,99,235,0.10)',
                  progress:
                    totalListings > 0
                      ? Math.min((activeListings / Math.max(totalListings, 1)) * 100, 100)
                      : 0,
                  onClick: () => setActiveTab('listings'),
                },
                {
                  key: 'views',
                  label: t('sellerDashboard.mobile.totalViews'),
                  value: totalViews.toLocaleString('en-IN'),
                  hint: totalViews > 0 ? t('sellerDashboard.mobile.viewsHint') : 'Awaiting views',
                  icon: <IconEye size={16} stroke={1.9} />,
                  accent: '#8B5CF6',
                  accentSoft: 'rgba(139,92,246,0.10)',
                  progress: Math.min(totalViews / 5, 100),
                  onClick: undefined as undefined | (() => void),
                },
                ...(isSeller
                  ? [
                      {
                        key: 'messages',
                        label: t('sellerDashboard.mobile.tab.messages'),
                        value: totalInquiries,
                        hint:
                          unreadSellerThreads > 0
                            ? `${unreadSellerThreads} unread`
                            : 'All caught up',
                        icon: <IconChat size={16} stroke={1.9} />,
                        accent: '#10B981',
                        accentSoft: 'rgba(16,185,129,0.10)',
                        progress:
                          totalInquiries > 0
                            ? Math.min(
                                (unreadSellerThreads / Math.max(totalInquiries, 1)) * 100,
                                100
                              )
                            : 0,
                        onClick: () => setActiveTab('messages'),
                      },
                    ]
                  : []),
                {
                  key: 'sold',
                  label: t('sellerDashboard.mobile.soldStat'),
                  value: soldListings,
                  hint:
                    soldListings > 0 && totalListings > 0
                      ? t('sellerDashboard.mobile.soldSuccess', { percent: conversionRate })
                      : 'No sales yet',
                  icon: <IconCheck size={16} stroke={1.9} />,
                  accent: '#FF6B35',
                  accentSoft: 'rgba(255,107,53,0.10)',
                  progress: conversionRate,
                  onClick: () => setActiveTab('salesHistory'),
                },
              ].map(s => {
                const isInteractive = !!s.onClick;
                const Comp: any = isInteractive ? 'button' : 'div';
                return (
                  <Comp
                    key={s.key}
                    {...(isInteractive ? { type: 'button', onClick: s.onClick } : {})}
                    className="relative rounded-2xl p-4 text-left transition-all active:scale-[0.98]"
                    style={{
                      background: '#FFFFFF',
                      border: '1px solid rgba(15,23,42,0.06)',
                      boxShadow:
                        '0 1px 2px rgba(15,23,42,0.04), 0 8px 24px -16px rgba(15,23,42,0.20)',
                    }}
                  >
                    <div className="mb-3 flex items-center justify-between">
                      <div
                        className="grid h-9 w-9 place-items-center rounded-xl"
                        style={{ background: s.accentSoft, color: s.accent }}
                      >
                        {s.icon}
                      </div>
                      {isInteractive && (
                        <span className="text-slate-300">
                          <IconChevronRight size={16} stroke={2} />
                        </span>
                      )}
                    </div>
                    <p
                      className="mb-1 text-[10.5px] font-semibold uppercase text-slate-500"
                      style={{ letterSpacing: '0.14em' }}
                    >
                      {s.label}
                    </p>
                    <p
                      className="text-[26px] font-bold leading-none tracking-tight text-slate-900"
                      style={{ letterSpacing: '-0.03em' }}
                    >
                      {s.value}
                    </p>
                    <div className="mt-3 h-1 overflow-hidden rounded-full bg-slate-100">
                      <div
                        className="h-full rounded-full transition-all duration-500"
                        style={{ width: `${Math.max(s.progress, 4)}%`, background: s.accent }}
                      />
                    </div>
                    <p className="mt-2 truncate text-[11px] font-medium text-slate-500">{s.hint}</p>
                  </Comp>
                );
              })}
            </div>
          )}

          {/* -- Premium Quick Actions -- */}
          <div
            className="rounded-3xl p-5"
            style={{
              background: '#FFFFFF',
              border: '1px solid rgba(15,23,42,0.06)',
              boxShadow: '0 1px 2px rgba(15,23,42,0.04), 0 8px 24px -16px rgba(15,23,42,0.20)',
            }}
          >
            <div className="mb-4 flex items-baseline justify-between">
              <h3
                className="text-[15px] font-semibold tracking-tight text-slate-900"
                style={{ letterSpacing: '-0.01em' }}
              >
                Quick actions
              </h3>
              <span className="text-[11px] font-semibold uppercase tracking-[0.16em] text-slate-400">
                Shortcuts
              </span>
            </div>
            <div className="grid grid-cols-2 gap-2.5">
              {(() => {
                const actions: {
                  key: string;
                  label: string;
                  sub: string;
                  onClick: () => void;
                  icon: React.ReactNode;
                  accent: string;
                  tint: string;
                }[] = [];
                if (isSeller) {
                  actions.push({
                    key: 'add',
                    label: 'Add vehicle',
                    sub: 'List in minutes',
                    onClick: openAddVehicleTab,
                    icon: <IconPlus size={16} stroke={2.2} />,
                    accent: '#FF6B35',
                    tint: 'rgba(255,107,53,0.10)',
                  });
                  actions.push({
                    key: 'manage',
                    label: 'Manage',
                    sub: 'Edit listings',
                    onClick: () => setActiveTab('listings'),
                    icon: <IconList size={16} stroke={2} />,
                    accent: '#2563EB',
                    tint: 'rgba(37,99,235,0.10)',
                  });
                  if (onAddMultipleVehicles) {
                    actions.push({
                      key: 'bulk',
                      label: 'Bulk upload',
                      sub: 'CSV import',
                      onClick: () => setShowBulkUpload(true),
                      icon: <IconUpload size={16} stroke={2} />,
                      accent: '#8B5CF6',
                      tint: 'rgba(139,92,246,0.10)',
                    });
                  }
                  actions.push({
                    key: 'analytics',
                    label: 'Analytics',
                    sub: 'Performance',
                    onClick: () => setActiveTab('analytics'),
                    icon: <IconChart size={16} stroke={2} />,
                    accent: '#0EA5E9',
                    tint: 'rgba(14,165,233,0.10)',
                  });
                }
                actions.push({
                  key: 'inbox',
                  label: 'Messages',
                  sub: 'Open inbox',
                  onClick: () => onNavigate(ViewEnum.INBOX),
                  icon: <IconChat size={16} stroke={2} />,
                  accent: '#10B981',
                  tint: 'rgba(16,185,129,0.10)',
                });
                actions.push({
                  key: 'settings',
                  label: 'Settings',
                  sub: 'Preferences',
                  onClick: () => setActiveTab('settings'),
                  icon: <IconShield size={16} stroke={2} />,
                  accent: '#475569',
                  tint: 'rgba(71,85,105,0.10)',
                });
                return actions.map(a => (
                  <button
                    key={a.key}
                    type="button"
                    onClick={a.onClick}
                    className="group relative flex items-start gap-3 rounded-2xl p-3.5 text-left transition-transform active:scale-[0.97]"
                    style={{
                      background: 'rgba(15,23,42,0.025)',
                      border: '1px solid rgba(15,23,42,0.06)',
                    }}
                  >
                    <span
                      className="grid h-9 w-9 shrink-0 place-items-center rounded-xl"
                      style={{ background: a.tint, color: a.accent }}
                    >
                      {a.icon}
                    </span>
                    <span className="min-w-0 flex-1 pt-0.5 leading-tight">
                      <span
                        className="block truncate text-[13px] font-semibold text-slate-900"
                        style={{ letterSpacing: '-0.01em' }}
                      >
                        {a.label}
                      </span>
                      <span className="mt-0.5 block truncate text-[11px] font-medium text-slate-500">
                        {a.sub}
                      </span>
                    </span>
                    <span className="mt-1.5 text-slate-300">
                      <IconChevronRight size={14} stroke={2} />
                    </span>
                  </button>
                ));
              })()}
            </div>
          </div>
        </div>
      );
    };

    const renderListings = () => (
      <div className="space-y-4 pb-4">
        {/* Section header */}
        <div className="flex items-center justify-between">
          <div className="min-w-0">
            <p className="text-[10.5px] font-semibold uppercase tracking-[0.18em] text-slate-400">
              Inventory
            </p>
            <h3
              className="text-[19px] font-semibold tracking-tight text-slate-900"
              style={{ letterSpacing: '-0.02em' }}
            >
              {t('sellerListing.yourListings')}
            </h3>
            <p className="mt-0.5 text-[11.5px] font-medium text-slate-500">
              {t('sellerListing.listingsSummary', { total: totalListings, active: activeListings })}
            </p>
          </div>
          {isSeller && (
            <button
              type="button"
              data-testid="seller-add-vehicle-nav"
              onClick={openAddVehicleTab}
              disabled={listingAtLimit}
              aria-disabled={listingAtLimit}
              className={`inline-flex shrink-0 items-center gap-1.5 rounded-full px-4 py-2.5 text-[12.5px] font-semibold text-white transition-transform active:scale-95 ${listingAtLimit ? 'cursor-not-allowed opacity-50' : ''}`}
              style={{
                background: 'linear-gradient(135deg, #FF8456 0%, #FF6B35 100%)',
                boxShadow: '0 8px 18px -8px rgba(255,107,53,0.55)',
                letterSpacing: '-0.01em',
              }}
            >
              <IconPlus size={14} stroke={2.4} />
              {t('sellerListing.addVehicle')}
            </button>
          )}
        </div>

        {safeUserVehicles.length === 0 ? (
          <div
            className="relative overflow-hidden rounded-3xl px-6 py-12 text-center"
            style={{
              background: 'linear-gradient(180deg, #FFFFFF, #FAFAFC)',
              border: '1px solid rgba(15,23,42,0.06)',
            }}
          >
            <div
              aria-hidden
              className="absolute inset-x-0 top-0 h-px"
              style={{
                background:
                  'linear-gradient(90deg, transparent, rgba(255,107,53,0.4), transparent)',
              }}
            />
            <div
              className="mx-auto mb-4 grid h-16 w-16 place-items-center rounded-2xl"
              style={{
                background: 'linear-gradient(135deg, rgba(255,107,53,0.10), rgba(255,132,86,0.18))',
                color: '#FF6B35',
              }}
            >
              <IconCar size={28} stroke={1.7} />
            </div>
            <h4
              className="mb-1.5 text-[18px] font-semibold tracking-tight text-slate-900"
              style={{ letterSpacing: '-0.02em' }}
            >
              {t('sellerListing.noListingsTitle')}
            </h4>
            <p className="mx-auto mb-6 max-w-sm text-[13px] font-medium leading-relaxed text-slate-500">
              {isSeller ? t('sellerListing.noListingsSeller') : t('sellerListing.noListingsBuyer')}
            </p>
            {isSeller && (
              <button
                type="button"
                onClick={openAddVehicleTab}
                disabled={listingAtLimit}
                aria-disabled={listingAtLimit}
                className={`inline-flex items-center gap-2 rounded-full px-6 py-3 text-[13.5px] font-semibold text-white transition-transform active:scale-95 ${listingAtLimit ? 'cursor-not-allowed opacity-50' : ''}`}
                style={{
                  background: 'linear-gradient(135deg, #FF8456 0%, #FF6B35 100%)',
                  boxShadow: '0 12px 24px -10px rgba(255,107,53,0.55)',
                }}
              >
                <IconPlus size={16} stroke={2.4} />
                {t('sellerListing.addFirstVehicle')}
              </button>
            )}
          </div>
        ) : (
          <div className="space-y-3">
            {safeUserVehicles.map(vehicle => {
              const heroImage =
                vehicle.images && vehicle.images.length
                  ? getFirstValidImage(vehicle.images, vehicle.id)
                  : '';
              const listingExpired = isListingExpired(vehicle, currentUser);
              const statusMeta =
                vehicle.status === 'sold' || vehicle.listingStatus === 'sold'
                  ? {
                      bg: 'rgba(71,85,105,0.10)',
                      color: '#334155',
                      label: t('sellerListing.badgeSold'),
                    }
                  : listingExpired
                    ? { bg: 'rgba(185,28,28,0.10)', color: '#991B1B', label: 'Expired' }
                    : vehicle.status === 'published'
                      ? {
                          bg: 'rgba(16,185,129,0.10)',
                          color: '#047857',
                          label: t('sellerListing.badgeActive'),
                        }
                      : {
                          bg: 'rgba(245,158,11,0.12)',
                          color: '#B45309',
                          label: t('sellerListing.badgePending'),
                        };
              return (
                <div
                  key={vehicle.id}
                  role="button"
                  tabIndex={0}
                  onClick={() => onViewVehicle?.(vehicle)}
                  onKeyDown={e => {
                    if ((e.key === 'Enter' || e.key === ' ') && onViewVehicle) {
                      e.preventDefault();
                      onViewVehicle(vehicle);
                    }
                  }}
                  className="relative cursor-pointer rounded-2xl p-3.5 transition-all active:scale-[0.99]"
                  style={{
                    background: '#FFFFFF',
                    border: '1px solid rgba(15,23,42,0.06)',
                    boxShadow:
                      '0 1px 2px rgba(15,23,42,0.04), 0 8px 24px -16px rgba(15,23,42,0.20)',
                  }}
                >
                  <div className="flex items-start gap-3.5">
                    {/* Cover */}
                    <div
                      className="relative grid h-[88px] w-[88px] shrink-0 place-items-center overflow-hidden rounded-xl"
                      style={{
                        background: 'linear-gradient(135deg, #F1F5F9 0%, #E2E8F0 100%)',
                        border: '1px solid rgba(15,23,42,0.05)',
                      }}
                    >
                      {heroImage ? (
                        <img
                          src={heroImage}
                          alt={`${vehicle.year} ${vehicle.make} ${vehicle.model}`}
                          loading="lazy"
                          decoding="async"
                          className="h-full w-full object-cover"
                          onError={e => swapToPlaceholderOnError(e.currentTarget)}
                        />
                      ) : (
                        <span className="text-slate-400">
                          <IconCar size={32} stroke={1.6} />
                        </span>
                      )}
                      {isEffectivelyFeatured(vehicle) && (
                        <span
                          className="absolute left-1.5 top-1.5 inline-flex items-center gap-0.5 rounded-full px-1.5 py-[3px] text-[9px] font-bold text-white"
                          style={{
                            background: 'linear-gradient(135deg, #FFD08A, #E59F4B)',
                            color: '#1B120A',
                          }}
                        >
                          <IconStar size={9} stroke={2.4} /> Boosted
                        </span>
                      )}
                    </div>

                    {/* Body */}
                    <div className="min-w-0 flex-1">
                      <div className="flex items-start justify-between gap-2">
                        <h4
                          className="truncate text-[14.5px] font-semibold tracking-tight text-slate-900"
                          style={{ letterSpacing: '-0.01em' }}
                        >
                          {vehicle.year} {vehicle.make} {vehicle.model}
                        </h4>
                        <span
                          className="shrink-0 rounded-full px-2 py-[3px] text-[10px] font-bold uppercase tracking-wider"
                          style={{ background: statusMeta.bg, color: statusMeta.color }}
                        >
                          {statusMeta.label}
                        </span>
                      </div>
                      {vehicle.variant && (
                        <p className="mt-0.5 truncate text-[11.5px] font-medium text-slate-500">
                          {vehicle.variant}
                        </p>
                      )}
                      <p
                        className="mt-1.5 text-[17px] font-bold tracking-tight text-slate-900"
                        style={{ letterSpacing: '-0.02em' }}
                      >
                        ₹{vehicle.price.toLocaleString('en-IN')}
                      </p>
                      <div className="mt-1.5 flex items-center gap-3 text-[11px] font-medium text-slate-500">
                        {vehicle.mileage ? (
                          <span>{vehicle.mileage.toLocaleString('en-IN')} km</span>
                        ) : null}
                        <span className="inline-flex items-center gap-1">
                          <IconEye size={11} stroke={2} />
                          {t('sellerListing.views', { count: vehicle.views ?? 0 })}
                        </span>
                      </div>
                    </div>
                  </div>

                  {/* Action rail */}
                  {isSeller && (
                    <div
                      onClick={e => e.stopPropagation()}
                      className="scrollbar-hide mt-3 flex items-center gap-1.5 overflow-x-auto pt-3"
                      style={{ borderTop: '1px dashed rgba(15,23,42,0.08)' }}
                    >
                      {[
                        {
                          key: 'renew',
                          label: 'Renew',
                          icon: <IconPlus size={14} stroke={2} />,
                          color: '#B42318',
                          tint: 'rgba(180,35,24,0.10)',
                          show: listingExpired,
                          onClick: () => {
                            void handleRenewVehicle(vehicle.id);
                          },
                        },
                        {
                          key: 'edit',
                          label: 'Edit',
                          icon: <IconEdit size={14} stroke={2} />,
                          color: '#2563EB',
                          tint: 'rgba(37,99,235,0.08)',
                          show: true,
                          onClick: () => {
                            setEditingVehicle(vehicle);
                            setActiveTab('editVehicle');
                          },
                        },
                        {
                          key: 'sold',
                          label: 'Mark sold',
                          icon: <IconCheck size={14} stroke={2} />,
                          color: '#047857',
                          tint: 'rgba(16,185,129,0.08)',
                          show: vehicle.status === 'published' && !listingExpired,
                          onClick: () => handleMarkAsSold(vehicle.id),
                        },
                        {
                          key: 'boost',
                          label: 'Boost',
                          icon: <IconRocket size={14} stroke={2} />,
                          color: '#7C3AED',
                          tint: 'rgba(139,92,246,0.10)',
                          show:
                            vehicle.status === 'published' && !listingExpired && !!onBoostListing,
                          onClick: () => setBoostVehicle(vehicle),
                        },
                        {
                          key: 'cert',
                          label: 'Certify',
                          icon: <IconShield size={14} stroke={2} />,
                          color: '#0EA5E9',
                          tint: 'rgba(14,165,233,0.10)',
                          show:
                            vehicle.status === 'published' &&
                            !listingExpired &&
                            !!onRequestCertification,
                          onClick: () => onRequestCertification?.(vehicle.id),
                        },
                        {
                          key: 'delete',
                          label: 'Delete',
                          icon: <IconTrash size={14} stroke={2} />,
                          color: '#DC2626',
                          tint: 'rgba(220,38,38,0.08)',
                          show: true,
                          onClick: () => onDeleteVehicle(vehicle.id),
                        },
                      ]
                        .filter(a => a.show)
                        .map(a => (
                          <button
                            key={a.key}
                            type="button"
                            onClick={a.onClick}
                            aria-label={a.label}
                            title={a.label}
                            className="inline-flex items-center gap-1 whitespace-nowrap rounded-full px-2.5 py-1.5 text-[11px] font-semibold transition-transform active:scale-95"
                            style={{ background: a.tint, color: a.color }}
                          >
                            {a.icon}
                            {a.label}
                          </button>
                        ))}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>
    );

    const renderMessagesHub = () => {
      if (hubSelectedConversation) {
        return (
          <div className="space-y-3 pb-4">
            <button
              type="button"
              onClick={() => setHubSelectedConversation(null)}
              className="inline-flex items-center gap-2 rounded-full px-3 py-2 text-[12.5px] font-semibold transition-transform active:scale-95"
              style={{ background: 'rgba(15,23,42,0.05)', color: '#334155' }}
            >
              <IconChevronRight size={14} stroke={2.2} className="rotate-180" />
              Back to inbox
            </button>
            <div
              className="overflow-hidden rounded-3xl"
              style={{
                background: '#FFFFFF',
                border: '1px solid rgba(15,23,42,0.06)',
                boxShadow: '0 1px 2px rgba(15,23,42,0.04), 0 8px 24px -16px rgba(15,23,42,0.20)',
              }}
            >
              <InlineChat
                conversation={hubSelectedConversation}
                currentUserRole="seller"
                currentUserEmail={currentUser.email}
                otherUserName={hubSelectedConversation.customerName}
                otherUserOnline={
                  chatPeerOnlineByConversationId?.[String(hubSelectedConversation.id)]
                }
                onSendMessage={(messageText, type, payload) => {
                  if (onSellerSendMessage) {
                    onSellerSendMessage(hubSelectedConversation.id, messageText, type, payload);
                    return;
                  }
                  onSendMessage(hubSelectedConversation.id, messageText);
                }}
                typingStatus={typingStatus}
                onUserTyping={onUserTyping}
                onUserStoppedTyping={onUserStoppedTyping}
                uploaderEmail={currentUser.email}
                onMarkMessagesAsRead={onMarkMessagesAsRead}
                onFlagContent={onFlagContent}
                height="min-h-[58vh]"
              />
            </div>
          </div>
        );
      }

      const filters: { key: 'all' | 'unread' | 'read'; label: string; count?: number }[] = [
        { key: 'all', label: 'All', count: safeConversations.length },
        { key: 'unread', label: 'Unread', count: unreadSellerThreads },
        { key: 'read', label: 'Read' },
      ];
      return (
        <div className="space-y-4 pb-4">
          {/* Section header */}
          <div className="flex items-end justify-between">
            <div className="min-w-0">
              <p className="text-[10.5px] font-semibold uppercase tracking-[0.18em] text-slate-400">
                Inbox
              </p>
              <h3
                className="text-[19px] font-semibold tracking-tight text-slate-900"
                style={{ letterSpacing: '-0.02em' }}
              >
                {t('sellerDashboard.mobile.tab.messages')}
              </h3>
              <p className="mt-0.5 max-w-[260px] text-[11.5px] font-medium leading-snug text-slate-500">
                {t('sellerDashboard.mobile.messagesHubBody')}
              </p>
            </div>
            {onMarkAllAsReadBySeller && unreadSellerThreads > 0 && (
              <button
                type="button"
                onClick={onMarkAllAsReadBySeller}
                className="inline-flex shrink-0 items-center gap-1.5 rounded-full px-3 py-1.5 text-[11.5px] font-semibold transition-transform active:scale-95"
                style={{ background: 'rgba(37,99,235,0.10)', color: '#1D4ED8' }}
              >
                <IconCheck size={13} stroke={2.2} />
                Mark all read
              </button>
            )}
          </div>

          {/* Filters */}
          <div className="scrollbar-hide -mx-1 flex gap-1.5 overflow-x-auto px-1">
            {filters.map(f => {
              const active = messagesHubFilter === f.key;
              return (
                <button
                  key={f.key}
                  type="button"
                  onClick={() => setMessagesHubFilter(f.key)}
                  className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-full px-3 py-1.5 text-[12px] font-semibold transition-all active:scale-95"
                  style={{
                    background: active ? '#0B0B0F' : 'rgba(15,23,42,0.04)',
                    color: active ? '#FFFFFF' : '#475569',
                    border: active ? '1px solid #0B0B0F' : '1px solid rgba(15,23,42,0.06)',
                  }}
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
          </div>

          {/* Conversation list */}
          <div
            className="overflow-hidden rounded-3xl"
            style={{
              background: '#FFFFFF',
              border: '1px solid rgba(15,23,42,0.06)',
              boxShadow: '0 1px 2px rgba(15,23,42,0.04), 0 8px 24px -16px rgba(15,23,42,0.20)',
            }}
          >
            {hubConversationList.length === 0 ? (
              <div className="px-5 py-10 text-center">
                <div
                  className="mx-auto mb-3 grid h-14 w-14 place-items-center rounded-2xl"
                  style={{
                    background:
                      'linear-gradient(135deg, rgba(16,185,129,0.10), rgba(5,150,105,0.18))',
                    color: '#047857',
                  }}
                >
                  <IconChat size={24} stroke={1.7} />
                </div>
                <h4
                  className="text-[15px] font-semibold tracking-tight text-slate-900"
                  style={{ letterSpacing: '-0.01em' }}
                >
                  {t('sellerDashboard.messages.emptyTitle')}
                </h4>
                <p className="mt-1 text-[12px] font-medium text-slate-500">
                  No conversations match this filter.
                </p>
              </div>
            ) : (
              <ul className="max-h-[min(58vh,520px)] divide-y divide-slate-100 overflow-y-auto">
                {hubConversationList.map(conv => {
                  if (!conv) return null;
                  const last = getLastVisibleMessageForViewer(conv, 'seller');
                  const preview = getThreadLastMessagePreview(last, {
                    otherLabel: conv.customerName || '',
                    viewer: 'seller',
                  });
                  const line = `${preview.prefix}${preview.text}`;
                  const isUnread = !conv.isReadBySeller;
                  const initials = (conv.customerName || 'C')
                    .split(' ')
                    .map(s => s.charAt(0))
                    .slice(0, 2)
                    .join('')
                    .toUpperCase();
                  return (
                    <li key={conv.id} className="relative">
                      <button
                        type="button"
                        onClick={() => {
                          setHubSelectedConversation(conv);
                          onMarkMessagesAsRead(conv.id, 'seller');
                        }}
                        className="relative w-full cursor-pointer px-4 py-3.5 text-left transition-colors active:bg-slate-50"
                      >
                        {isUnread && (
                          <span
                            aria-hidden
                            className="absolute bottom-3.5 left-0 top-3.5 w-[3px] rounded-r-full"
                            style={{ background: 'linear-gradient(180deg, #FF8456, #FF6B35)' }}
                          />
                        )}
                        <div className="flex items-start gap-3">
                          <div className="relative shrink-0">
                            <div
                              className="grid h-10 w-10 place-items-center rounded-xl text-[13px] font-bold tracking-tight"
                              style={{
                                background: 'linear-gradient(160deg, #1F1F28 0%, #0E0E13 100%)',
                                color: '#FFFFFF',
                                border: '1px solid rgba(255,255,255,0.06)',
                              }}
                            >
                              {initials}
                            </div>
                            {isUnread && (
                              <span
                                aria-hidden
                                className="absolute -right-0.5 -top-0.5 h-2.5 w-2.5 rounded-full"
                                style={{ background: '#FF6B35', boxShadow: '0 0 0 2px #FFFFFF' }}
                              />
                            )}
                          </div>
                          <div className="min-w-0 flex-1">
                            <div className="flex items-baseline justify-between gap-2">
                              <p
                                className={`truncate text-[13.5px] tracking-tight ${isUnread ? 'font-bold text-slate-900' : 'font-semibold text-slate-800'}`}
                                style={{ letterSpacing: '-0.01em' }}
                              >
                                {conv.customerName || 'Customer'}
                              </p>
                              <span className="shrink-0 whitespace-nowrap text-[10.5px] font-medium text-slate-400">
                                {formatRelativeTime(conv.lastMessageAt)}
                              </span>
                            </div>
                            <p className="mt-0.5 truncate text-[11px] font-medium text-slate-500">
                              {conv.vehicleName}
                            </p>
                            {conv.hasDeal ? (
                              <p className="mt-0.5 text-[10px] font-semibold text-purple-700">
                                Deal room active
                              </p>
                            ) : null}
                            <p
                              className={`mt-1 truncate text-[12.5px] ${isUnread ? 'font-medium text-slate-700' : 'text-slate-500'}`}
                            >
                              {line}
                            </p>
                          </div>
                          <span className="mt-1 shrink-0 text-slate-300">
                            <IconChevronRight size={16} stroke={2} />
                          </span>
                        </div>
                      </button>
                      {onSetConversationReadState && (
                        <div className="flex items-center gap-2 px-4 pb-2">
                          <button
                            type="button"
                            onClick={() => onSetConversationReadState(conv.id, isUnread)}
                            className="inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[10.5px] font-semibold transition-transform active:scale-95"
                            style={{
                              background: isUnread
                                ? 'rgba(37,99,235,0.08)'
                                : 'rgba(71,85,105,0.06)',
                              color: isUnread ? '#1D4ED8' : '#475569',
                            }}
                          >
                            {isUnread ? 'Mark read' : 'Mark unread'}
                          </button>
                        </div>
                      )}
                    </li>
                  );
                })}
              </ul>
            )}
          </div>

          <button
            type="button"
            onClick={() => onNavigate(ViewEnum.INBOX)}
            className="inline-flex w-full items-center justify-center gap-2 rounded-2xl py-3.5 text-[13.5px] font-semibold text-white transition-transform active:scale-[0.98]"
            style={{
              background: 'linear-gradient(135deg, #14141C 0%, #0B0B11 100%)',
              border: '1px solid rgba(255,255,255,0.08)',
              boxShadow: '0 14px 30px -14px rgba(11,11,15,0.55)',
            }}
          >
            {t('sellerDashboard.mobile.messagesHubOpenInbox')}
            <IconArrowUpRight size={16} stroke={2.2} />
          </button>
        </div>
      );
    };

    const renderAnalytics = () => {
      const rangeMs = analyticsRangeDays * 24 * 60 * 60 * 1000;
      const rangeStartTime = Date.now() - rangeMs;

      const isIsoInWindow = (iso?: string) => {
        if (!iso) return false;
        const t = new Date(iso).getTime();
        return Number.isFinite(t) && t >= rangeStartTime;
      };

      /** Best-effort views in the selected window (uses period counters when present). */
      const viewScoreForWindow = (v: Vehicle, days: 7 | 30 | 90): number => {
        const total = v.views ?? 0;
        const w7 = v.viewsLast7Days ?? 0;
        const w30 = v.viewsLast30Days ?? 0;
        const updatedMs = v.updatedAt ? new Date(v.updatedAt).getTime() : NaN;
        const recentActivity = Number.isFinite(updatedMs) && updatedMs >= rangeStartTime;

        if (days === 7) {
          if (w7 > 0) return w7;
          if (w30 > 0) return Math.max(0, Math.round((w30 * 7) / 30));
          return recentActivity ? total : 0;
        }
        if (days === 30) {
          if (w30 > 0) return w30;
          if (w7 > 0) return Math.round((w7 * 30) / 7);
          return recentActivity ? total : 0;
        }
        if (w30 > 0) return Math.round((w30 * 90) / 30);
        if (w7 > 0) return Math.round((w7 * 90) / 7);
        return recentActivity ? total : 0;
      };

      const periodConversations = safeConversations.filter(
        c => c && isIsoInWindow(c.lastMessageAt)
      );
      const periodTotalViews = publishedVehicles.reduce(
        (sum, v) => sum + viewScoreForWindow(v, analyticsRangeDays),
        0
      );
      const periodInquiries = periodConversations.length;
      const newListingsInRange = safeUserVehicles.filter(
        v => v && v.createdAt && new Date(v.createdAt).getTime() >= rangeStartTime
      ).length;

      const averageViewsPerListing =
        activeListings > 0 ? Math.round(periodTotalViews / activeListings) : 0;
      const conversionRate =
        periodTotalViews > 0 ? ((periodInquiries / periodTotalViews) * 100).toFixed(1) : '0.0';
      const respondedThreads = periodConversations.filter(c =>
        sellerRepliedInConversation(c)
      ).length;
      const responseRate =
        periodInquiries > 0
          ? Math.round((respondedThreads / periodInquiries) * 100).toString()
          : '0';
      const avgPrice =
        publishedVehicles.length > 0
          ? publishedVehicles.reduce((sum, v) => sum + (v?.price || 0), 0) /
            publishedVehicles.length
          : 0;

      // Get top performing vehicles by estimated views in the selected window
      const topVehicles = [...publishedVehicles]
        .sort(
          (a, b) =>
            viewScoreForWindow(b, analyticsRangeDays) - viewScoreForWindow(a, analyticsRangeDays)
        )
        .slice(0, 5);

      const formatPrice = (n: number) =>
        n >= 10000000
          ? `${(n / 10000000).toFixed(1)}Cr`
          : n >= 100000
            ? `${(n / 100000).toFixed(1)}L`
            : n.toLocaleString('en-IN');
      const successRate = totalListings > 0 ? Math.round((soldListings / totalListings) * 100) : 0;
      const periodLabel = `${analyticsRangeDays}d`;

      const metrics = [
        {
          key: 'views',
          label: 'Total views',
          value: periodTotalViews.toLocaleString('en-IN'),
          hint:
            averageViewsPerListing > 0
              ? `${averageViewsPerListing} avg / listing · ${periodLabel}`
              : 'Awaiting traffic',
          icon: <IconEye size={16} stroke={1.9} />,
          accent: '#2563EB',
          tint: 'rgba(37,99,235,0.10)',
        },
        {
          key: 'inquiries',
          label: t('sellerDashboard.mobile.analyticsMessageThreads'),
          value: periodInquiries,
          hint: periodTotalViews > 0 ? `${conversionRate}% conversion` : 'No views in period',
          icon: <IconChat size={16} stroke={1.9} />,
          accent: '#10B981',
          tint: 'rgba(16,185,129,0.10)',
        },
        {
          key: 'response',
          label: 'Response rate',
          value: `${responseRate}%`,
          hint: 'Messages replied',
          icon: <IconChart size={16} stroke={1.9} />,
          accent: '#8B5CF6',
          tint: 'rgba(139,92,246,0.10)',
        },
        {
          key: 'price',
          label: 'Avg. price',
          value: `₹${formatPrice(avgPrice)}`,
          hint: 'Published listings',
          icon: <IconCar size={16} stroke={1.9} />,
          accent: '#FF6B35',
          tint: 'rgba(255,107,53,0.10)',
        },
      ];

      const trends: { key: string; label: string; value: number; max: number; color: string }[] = [
        {
          key: 'views',
          label: 'Views',
          value: periodTotalViews,
          max: Math.max(periodTotalViews, 1000),
          color: '#2563EB',
        },
        {
          key: 'inq',
          label: t('sellerDashboard.mobile.analyticsMessageThreads'),
          value: periodInquiries,
          max: Math.max(periodInquiries, 100),
          color: '#10B981',
        },
        {
          key: 'newListings',
          label: t('vehicle.detail.newListings', { defaultValue: 'New listings' }),
          value: newListingsInRange,
          max: Math.max(newListingsInRange, 20),
          color: '#FF6B35',
        },
      ];

      return (
        <div className="space-y-4 pb-4">
          {/* Section header */}
          <div className="flex items-end justify-between">
            <div>
              <p className="text-[10.5px] font-semibold uppercase tracking-[0.18em] text-slate-400">
                Insights
              </p>
              <h3
                className="text-[19px] font-semibold tracking-tight text-slate-900"
                style={{ letterSpacing: '-0.02em' }}
              >
                Analytics
              </h3>
              <p className="mt-0.5 text-[11.5px] font-medium text-slate-500">
                Performance across your inventory
              </p>
            </div>
            <div
              className="inline-flex items-center gap-1 rounded-full p-1"
              style={{ background: 'rgba(15,23,42,0.05)', border: '1px solid rgba(15,23,42,0.06)' }}
              role="group"
              aria-label={t('sellerDashboard.mobile.analyticsRange', {
                defaultValue: 'Analytics time range',
              })}
            >
              {(
                [
                  { label: '7D', days: 7 as const },
                  { label: '30D', days: 30 as const },
                  { label: '90D', days: 90 as const },
                ] as const
              ).map(({ label, days }) => {
                const selected = analyticsRangeDays === days;
                return (
                  <button
                    key={label}
                    type="button"
                    onClick={() => setAnalyticsRangeDays(days)}
                    className="rounded-full px-2.5 py-1 text-[10.5px] font-semibold transition-colors"
                    style={{
                      background: selected ? '#0B0B0F' : 'transparent',
                      color: selected ? '#FFFFFF' : '#475569',
                    }}
                    aria-pressed={selected}
                  >
                    {label}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Metric grid */}
          <div className="grid grid-cols-2 gap-3">
            {metrics.map(m => (
              <div
                key={m.key}
                className="rounded-2xl p-4"
                style={{
                  background: '#FFFFFF',
                  border: '1px solid rgba(15,23,42,0.06)',
                  boxShadow: '0 1px 2px rgba(15,23,42,0.04), 0 8px 24px -16px rgba(15,23,42,0.20)',
                }}
              >
                <div className="mb-3 flex items-center justify-between">
                  <div
                    className="grid h-9 w-9 place-items-center rounded-xl"
                    style={{ background: m.tint, color: m.accent }}
                  >
                    {m.icon}
                  </div>
                </div>
                <p
                  className="mb-1 text-[10.5px] font-semibold uppercase text-slate-500"
                  style={{ letterSpacing: '0.14em' }}
                >
                  {m.label}
                </p>
                <p
                  className="text-[24px] font-bold leading-none tracking-tight text-slate-900"
                  style={{ letterSpacing: '-0.03em' }}
                >
                  {m.value}
                </p>
                <p className="mt-2 truncate text-[11px] font-medium text-slate-500">{m.hint}</p>
              </div>
            ))}
          </div>

          {/* Performance trends */}
          <div
            className="rounded-3xl p-5"
            style={{
              background: '#FFFFFF',
              border: '1px solid rgba(15,23,42,0.06)',
              boxShadow: '0 1px 2px rgba(15,23,42,0.04), 0 8px 24px -16px rgba(15,23,42,0.20)',
            }}
          >
            <div className="mb-4 flex items-center justify-between">
              <h4
                className="text-[15px] font-semibold tracking-tight text-slate-900"
                style={{ letterSpacing: '-0.01em' }}
              >
                Performance trends
              </h4>
              <span className="text-[10.5px] font-semibold uppercase tracking-[0.16em] text-slate-400">
                Live
              </span>
            </div>
            <div className="space-y-3.5">
              {trends.map(t1 => {
                const pct = Math.min((t1.value / Math.max(t1.max, 1)) * 100, 100);
                return (
                  <div key={t1.key}>
                    <div className="mb-1.5 flex items-baseline justify-between">
                      <span className="text-[12.5px] font-semibold text-slate-700">{t1.label}</span>
                      <span className="text-[12.5px] font-bold tracking-tight text-slate-900">
                        {t1.value.toLocaleString('en-IN')}
                      </span>
                    </div>
                    <div
                      className="h-1.5 overflow-hidden rounded-full"
                      style={{ background: 'rgba(15,23,42,0.05)' }}
                    >
                      <div
                        className="h-full rounded-full transition-all duration-700"
                        style={{
                          width: `${t1.value > 0 ? Math.max(pct, 4) : 0}%`,
                          background: `linear-gradient(90deg, ${t1.color}AA, ${t1.color})`,
                        }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Top performers */}
          {topVehicles.length > 0 && (
            <div
              className="rounded-3xl p-5"
              style={{
                background: '#FFFFFF',
                border: '1px solid rgba(15,23,42,0.06)',
                boxShadow: '0 1px 2px rgba(15,23,42,0.04), 0 8px 24px -16px rgba(15,23,42,0.20)',
              }}
            >
              <div className="mb-4 flex items-center justify-between">
                <h4
                  className="text-[15px] font-semibold tracking-tight text-slate-900"
                  style={{ letterSpacing: '-0.01em' }}
                >
                  Top performers
                </h4>
                <button
                  type="button"
                  onClick={() => setActiveTab('listings')}
                  className="inline-flex items-center gap-1 text-[11.5px] font-semibold text-slate-700 transition-transform active:scale-95"
                >
                  View all
                  <IconChevronRight size={13} stroke={2.4} />
                </button>
              </div>
              <ul className="space-y-2">
                {topVehicles.map((vehicle, idx) => (
                  <li key={vehicle.id}>
                    <button
                      type="button"
                      onClick={() => onViewVehicle?.(vehicle)}
                      className="flex w-full cursor-pointer items-center gap-3 rounded-2xl p-3 text-left transition-transform active:scale-[0.99]"
                      style={{
                        background: 'rgba(15,23,42,0.025)',
                        border: '1px solid rgba(15,23,42,0.04)',
                      }}
                    >
                      <span
                        className="grid h-8 w-8 shrink-0 place-items-center rounded-lg text-[12px] font-bold tracking-tight"
                        style={{
                          background:
                            idx === 0
                              ? 'linear-gradient(135deg, #FFD08A, #E59F4B)'
                              : 'linear-gradient(160deg, #1F1F28 0%, #0E0E13 100%)',
                          color: idx === 0 ? '#1B120A' : '#FFFFFF',
                        }}
                      >
                        {idx + 1}
                      </span>
                      <div className="min-w-0 flex-1">
                        <p
                          className="truncate text-[13.5px] font-semibold tracking-tight text-slate-900"
                          style={{ letterSpacing: '-0.01em' }}
                        >
                          {vehicle.year} {vehicle.make} {vehicle.model}
                        </p>
                        <div className="mt-0.5 flex items-center gap-3 text-[11px] font-medium text-slate-500">
                          <span className="inline-flex items-center gap-1">
                            <IconEye size={11} stroke={2} />{' '}
                            {viewScoreForWindow(vehicle, analyticsRangeDays).toLocaleString(
                              'en-IN'
                            )}
                            <span className="text-slate-400">({periodLabel})</span>
                          </span>
                          {(vehicle.inquiriesCount ?? 0) > 0 && (
                            <span className="inline-flex items-center gap-1">
                              <IconChat size={11} stroke={2} /> {vehicle.inquiriesCount}
                            </span>
                          )}
                        </div>
                      </div>
                      <span className="shrink-0 text-slate-300">
                        <IconChevronRight size={16} stroke={2} />
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          )}

          {/* Success card (premium dark) */}
          <div
            className="relative overflow-hidden rounded-3xl p-5 text-white"
            style={{
              background: 'linear-gradient(135deg, #14141C 0%, #0B0B11 100%)',
              border: '1px solid rgba(255,107,53,0.20)',
              boxShadow: '0 20px 50px -22px rgba(0,0,0,0.55)',
            }}
          >
            <div
              aria-hidden
              className="absolute -right-20 -top-16 h-72 w-72 rounded-full"
              style={{
                background: 'radial-gradient(closest-side, rgba(255,107,53,0.20), transparent 70%)',
              }}
            />
            <div className="relative flex items-center justify-between gap-4">
              <div className="min-w-0">
                <p className="mb-1.5 text-[10.5px] font-semibold uppercase tracking-[0.18em] text-white/55">
                  Success rate
                </p>
                <p
                  className="text-[34px] font-bold leading-none tracking-tight text-white"
                  style={{ letterSpacing: '-0.03em' }}
                >
                  {successRate}
                  <span className="ml-1 text-[22px] font-semibold text-white/40">%</span>
                </p>
                <p className="mt-2 text-[12px] font-medium text-white/55">
                  {soldListings} sold of {totalListings} listings
                </p>
              </div>
              {/* Gauge ring */}
              {(() => {
                const r = 28;
                const c = 2 * Math.PI * r;
                const off = c * (1 - successRate / 100);
                return (
                  <div className="relative grid h-[78px] w-[78px] shrink-0 place-items-center">
                    <svg width={78} height={78} viewBox="0 0 78 78" className="-rotate-90">
                      <circle
                        cx={39}
                        cy={39}
                        r={r}
                        stroke="rgba(255,255,255,0.10)"
                        strokeWidth={6}
                        fill="none"
                      />
                      <circle
                        cx={39}
                        cy={39}
                        r={r}
                        stroke="url(#sgrad)"
                        strokeWidth={6}
                        fill="none"
                        strokeLinecap="round"
                        strokeDasharray={c}
                        strokeDashoffset={off}
                      />
                      <defs>
                        <linearGradient id="sgrad" x1="0" y1="0" x2="1" y2="1">
                          <stop offset="0%" stopColor="#FFD08A" />
                          <stop offset="100%" stopColor="#FF6B35" />
                        </linearGradient>
                      </defs>
                    </svg>
                    <span className="absolute text-[12px] font-bold text-white">
                      {successRate}%
                    </span>
                  </div>
                );
              })()}
            </div>
          </div>
        </div>
      );
    };

    const handleProfileChange = useCallback(
      (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => {
        const { name, value } = e.target;
        setProfileFormData(prev => ({ ...prev, [name]: value }));
        setProfileErrors(prev => {
          if (!prev[name]) return prev;
          const next = { ...prev };
          delete next[name];
          return next;
        });
      },
      []
    );

    const validateProfileForm = (): boolean => {
      const newErrors: Record<string, string> = {};

      if (!profileFormData.name || profileFormData.name.trim() === '') {
        newErrors.name = 'Name is required';
      }
      if (!profileFormData.email || profileFormData.email.trim() === '') {
        newErrors.email = 'Email is required';
      } else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(profileFormData.email)) {
        newErrors.email = 'Please enter a valid email';
      }
      if (!profileFormData.mobile || profileFormData.mobile.trim() === '') {
        newErrors.mobile = 'Mobile number is required';
      } else if (!/^[\d\s\-\+\(\)]{10,15}$/.test(profileFormData.mobile.replace(/\s/g, ''))) {
        newErrors.mobile = 'Please enter a valid mobile number';
      }
      if (
        isSeller &&
        (!profileFormData.dealershipName || profileFormData.dealershipName.trim() === '')
      ) {
        newErrors.dealershipName = 'Dealership name is required';
      }
      if (isSeller && profileFormData.pincode.trim()) {
        const pc = profileFormData.pincode.replace(/\D/g, '');
        if (pc.length !== 6) {
          newErrors.pincode = 'PIN code must be exactly 6 digits';
        }
      }

      setProfileErrors(newErrors);
      return Object.keys(newErrors).length === 0;
    };

    const handleProfileSave = async (e: React.FormEvent) => {
      e.preventDefault();
      if (!validateProfileForm()) return;

      setIsSavingProfile(true);
      try {
        if (onUpdateProfile) {
          const payload: Partial<User> = {
            name: profileFormData.name,
            email: profileFormData.email,
            mobile: profileFormData.mobile,
            dealershipName: profileFormData.dealershipName,
            bio: profileFormData.bio,
          };
          if (isSeller) {
            payload.location = profileFormData.location.trim();
            payload.address = profileFormData.address.trim() || undefined;
            payload.pincode = profileFormData.pincode.replace(/\D/g, '').slice(0, 6) || '';
          }
          await onUpdateProfile(payload);
          setIsEditingProfile(false);
        }
      } catch (error) {
        console.error('Failed to update profile:', error);
        setProfileErrors({ general: 'Failed to update profile. Please try again.' });
      } finally {
        setIsSavingProfile(false);
      }
    };

    const handleDownloadQRCode = async () => {
      const shareUrl = buildSellerShareUrl(currentUser.email);
      const qrUrl = buildSellerQrCodeUrl(shareUrl, 240);
      const fileName = sellerQrDownloadFileName(
        (currentUser.dealershipName || currentUser.name || 'profile').toString()
      );
      await saveQrCodePngFromUrl(qrUrl, fileName, addToast);
    };

    const userNotifications = notifications.filter(n => n.recipientEmail === currentUser.email);
    const unreadNotifications = userNotifications.filter(n => !n.isRead);

    const renderProfile = () => {
      const cardStyle: React.CSSProperties = {
        background: '#FFFFFF',
        border: '1px solid rgba(15,23,42,0.06)',
        boxShadow: '0 1px 2px rgba(15,23,42,0.04), 0 8px 24px -16px rgba(15,23,42,0.20)',
      };
      const initials = (currentUser.name || 'U')
        .split(' ')
        .map(s => s.charAt(0))
        .slice(0, 2)
        .join('')
        .toUpperCase();

      if (isEditingProfile) {
        const resetForm = () => {
          setIsEditingProfile(false);
          setProfileErrors({});
          setProfileFormData({
            name: currentUser.name,
            email: currentUser.email,
            mobile: currentUser.mobile || '',
            dealershipName: currentUser?.dealershipName || '',
            bio: currentUser?.bio || '',
            location: currentUser?.location || '',
            address: currentUser?.address || '',
            pincode: currentUser?.pincode || '',
          });
        };

        return (
          <div className="space-y-4 pb-4">
            {/* Section header */}
            <div className="flex items-start justify-between">
              <div>
                <p className="text-[10.5px] font-semibold uppercase tracking-[0.18em] text-slate-400">
                  Profile
                </p>
                <h3
                  className="text-[19px] font-semibold tracking-tight text-slate-900"
                  style={{ letterSpacing: '-0.02em' }}
                >
                  Edit profile
                </h3>
                <p className="mt-0.5 text-[11.5px] font-medium text-slate-500">
                  Update your account & dealership info
                </p>
              </div>
              <button
                type="button"
                onClick={resetForm}
                aria-label="Cancel edit"
                className="grid h-9 w-9 place-items-center rounded-full text-slate-500 transition-transform active:scale-95"
                style={{
                  background: 'rgba(15,23,42,0.05)',
                  border: '1px solid rgba(15,23,42,0.06)',
                }}
              >
                ×
              </button>
            </div>

            <form
              onSubmit={handleProfileSave}
              className="space-y-4 rounded-3xl p-5"
              style={cardStyle}
            >
              <ProfileEditField
                label="Name"
                name="name"
                value={profileFormData.name}
                error={profileErrors.name}
                onChange={handleProfileChange}
                required
              />
              <ProfileEditField
                label="Email"
                name="email"
                type="email"
                value={profileFormData.email}
                error={profileErrors.email}
                onChange={handleProfileChange}
                required
              />
              <ProfileEditField
                label="Mobile number"
                name="mobile"
                type="tel"
                inputMode="tel"
                placeholder="+91 98765 43210"
                value={profileFormData.mobile}
                error={profileErrors.mobile}
                onChange={handleProfileChange}
                required
              />
              {isSeller && (
                <>
                  <ProfileEditField
                    label="Dealership name"
                    name="dealershipName"
                    value={profileFormData.dealershipName}
                    error={profileErrors.dealershipName}
                    onChange={handleProfileChange}
                    required
                  />
                  <ProfileEditField
                    label="Bio"
                    name="bio"
                    multiline
                    rows={4}
                    placeholder="Tell buyers about your dealership..."
                    maxLength={500}
                    hint={`${profileFormData.bio.length}/500`}
                    value={profileFormData.bio}
                    error={profileErrors.bio}
                    onChange={handleProfileChange}
                  />
                  <ProfileEditField
                    label="City or region"
                    name="location"
                    placeholder="e.g. Bengaluru, Karnataka"
                    value={profileFormData.location}
                    error={profileErrors.location}
                    onChange={handleProfileChange}
                  />
                  <ProfileEditField
                    label="Street address"
                    name="address"
                    multiline
                    rows={2}
                    placeholder="Building, street, locality"
                    value={profileFormData.address}
                    error={profileErrors.address}
                    onChange={handleProfileChange}
                  />
                  <ProfileEditField
                    label="PIN code"
                    name="pincode"
                    inputMode="numeric"
                    maxLength={6}
                    placeholder="6-digit PIN"
                    value={profileFormData.pincode}
                    error={profileErrors.pincode}
                    onChange={handleProfileChange}
                  />
                </>
              )}

              {profileErrors.general && (
                <div
                  className="rounded-xl px-3 py-2.5"
                  style={{
                    background: 'rgba(220,38,38,0.06)',
                    border: '1px solid rgba(220,38,38,0.20)',
                  }}
                >
                  <p className="text-[12.5px] font-semibold text-rose-700">
                    {profileErrors.general}
                  </p>
                </div>
              )}

              <div
                className="flex gap-2.5 pt-4"
                style={{ borderTop: '1px solid rgba(15,23,42,0.06)' }}
              >
                <button
                  type="button"
                  onClick={resetForm}
                  className="inline-flex flex-1 items-center justify-center rounded-2xl py-3 text-[13px] font-semibold text-slate-700 transition-transform active:scale-[0.98]"
                  style={{
                    background: 'rgba(15,23,42,0.04)',
                    border: '1px solid rgba(15,23,42,0.06)',
                  }}
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isSavingProfile}
                  className="inline-flex flex-1 items-center justify-center rounded-2xl py-3 text-[13px] font-semibold text-white transition-transform active:scale-[0.98] disabled:opacity-70"
                  style={{
                    background: 'linear-gradient(135deg, #14141C 0%, #0B0B11 100%)',
                    boxShadow: '0 14px 30px -14px rgba(11,11,15,0.55)',
                  }}
                >
                  {isSavingProfile ? 'Saving…' : 'Save changes'}
                </button>
              </div>
            </form>
          </div>
        );
      }

      return (
        <div className="space-y-4 pb-4">
          {/* Premium identity card (obsidian) */}
          <div
            className="relative overflow-hidden rounded-3xl p-5 text-white"
            style={{
              background:
                'radial-gradient(120% 120% at 0% 0%, #1F1F2A 0%, #0E0E14 55%, #0A0A10 100%)',
              border: '1px solid rgba(255,255,255,0.06)',
              boxShadow: '0 20px 50px -22px rgba(0,0,0,0.55)',
            }}
          >
            <div
              aria-hidden
              className="pointer-events-none absolute -right-20 -top-16 h-72 w-72 rounded-full"
              style={{
                background: 'radial-gradient(closest-side, rgba(255,107,53,0.20), transparent 70%)',
              }}
            />
            <div className="relative flex items-center gap-4">
              <div className="relative">
                <span
                  className="absolute -inset-[3px] rounded-2xl"
                  style={{
                    background: 'conic-gradient(from 140deg, #FF8456, #FF6B35, #C7411F, #FF8456)',
                  }}
                />
                <span
                  className="relative grid h-16 w-16 place-items-center rounded-2xl text-[20px] font-bold tracking-tight text-white"
                  style={{
                    background: 'linear-gradient(160deg, #1F1F28 0%, #0E0E13 100%)',
                    border: '1px solid rgba(255,255,255,0.08)',
                  }}
                >
                  {initials}
                </span>
              </div>
              <div className="min-w-0 flex-1">
                <h3
                  className="truncate text-[18px] font-semibold tracking-tight text-white"
                  style={{ letterSpacing: '-0.02em' }}
                >
                  {currentUser.name}
                </h3>
                <p className="truncate text-[12.5px] font-medium text-white/55">
                  {currentUser.email}
                </p>
                <span
                  className="mt-2 inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-[0.16em]"
                  style={{
                    background: 'rgba(255,107,53,0.14)',
                    color: '#FFB18A',
                    border: '1px solid rgba(255,107,53,0.30)',
                  }}
                >
                  <span className="h-1.5 w-1.5 rounded-full bg-[#FF8456]" />
                  {currentUser.role}
                </span>
              </div>
              <button
                type="button"
                onClick={() => setIsEditingProfile(true)}
                aria-label="Edit profile"
                className="grid h-9 w-9 shrink-0 place-items-center rounded-full text-white/85 transition-transform active:scale-95"
                style={{
                  background: 'rgba(255,255,255,0.06)',
                  border: '1px solid rgba(255,255,255,0.10)',
                }}
              >
                <IconEdit size={15} stroke={2} />
              </button>
            </div>

            {isSeller &&
              (currentUser?.dealershipName ||
                currentUser?.location ||
                currentUser?.address ||
                currentUser?.pincode) && (
                <div
                  className="relative mt-4 rounded-2xl p-3"
                  style={{
                    background: 'rgba(255,255,255,0.04)',
                    border: '1px solid rgba(255,255,255,0.06)',
                  }}
                >
                  {currentUser?.dealershipName && (
                    <p
                      className="text-[13px] font-semibold tracking-tight text-white"
                      style={{ letterSpacing: '-0.01em' }}
                    >
                      {currentUser.dealershipName}
                    </p>
                  )}
                  {(currentUser?.location || currentUser?.address || currentUser?.pincode) && (
                    <p className="mt-1 text-[11.5px] font-medium leading-relaxed text-white/55">
                      {[currentUser?.location, currentUser?.address].filter(Boolean).join(' · ')}
                      {currentUser?.pincode
                        ? ` · PIN ${String(currentUser.pincode).replace(/\D/g, '').slice(0, 6)}`
                        : ''}
                    </p>
                  )}
                </div>
              )}
          </div>

          {/* Seller QR card */}
          {isSeller &&
            (() => {
              const shareUrl = buildSellerShareUrl(currentUser.email);
              const qrUrl = buildSellerQrCodeUrl(shareUrl, 240);
              const onCopy = async () => {
                try {
                  await navigator.clipboard.writeText(shareUrl);
                  addToast?.('Link copied to clipboard!', 'success');
                } catch {
                  const textArea = document.createElement('textarea');
                  textArea.value = shareUrl;
                  textArea.style.position = 'fixed';
                  textArea.style.left = '-999999px';
                  document.body.appendChild(textArea);
                  textArea.select();
                  try {
                    document.execCommand('copy');
                    addToast?.('Link copied to clipboard!', 'success');
                  } catch {
                    addToast?.('Failed to copy link. Please copy manually.', 'error');
                  }
                  document.body.removeChild(textArea);
                }
              };
              return (
                <div className="rounded-3xl p-5" style={cardStyle}>
                  <div className="mb-4 flex items-center justify-between">
                    <div>
                      <h4
                        className="text-[15px] font-semibold tracking-tight text-slate-900"
                        style={{ letterSpacing: '-0.01em' }}
                      >
                        Share storefront
                      </h4>
                      <p className="mt-0.5 text-[11.5px] font-medium text-slate-500">
                        Public link & QR for buyers
                      </p>
                    </div>
                    <span
                      className="rounded-full px-2 py-1 text-[10px] font-bold uppercase tracking-[0.16em]"
                      style={{ background: 'rgba(37,99,235,0.10)', color: '#1D4ED8' }}
                    >
                      Public
                    </span>
                  </div>

                  <div className="mb-4 flex flex-col items-center">
                    <div
                      className="rounded-2xl p-3"
                      style={{
                        background: 'linear-gradient(180deg, #FFFFFF, #F8FAFC)',
                        border: '1px solid rgba(15,23,42,0.06)',
                        boxShadow:
                          'inset 0 1px 0 rgba(255,255,255,0.6), 0 6px 18px -10px rgba(15,23,42,0.20)',
                      }}
                    >
                      <img src={qrUrl} alt="Seller QR code" className="h-40 w-40 rounded-xl" />
                    </div>
                    <button
                      type="button"
                      onClick={handleDownloadQRCode}
                      className="mt-3 inline-flex items-center gap-2 rounded-full px-4 py-2 text-[12.5px] font-semibold text-white transition-transform active:scale-95"
                      style={{
                        background: 'linear-gradient(135deg, #14141C 0%, #0B0B11 100%)',
                        boxShadow: '0 10px 22px -10px rgba(11,11,15,0.50)',
                      }}
                    >
                      <IconUpload size={13} stroke={2.2} className="rotate-180" />
                      Download QR
                    </button>
                  </div>

                  <div
                    className="flex items-center gap-2 rounded-2xl p-2 pl-3"
                    style={{
                      background: 'rgba(15,23,42,0.04)',
                      border: '1px solid rgba(15,23,42,0.06)',
                    }}
                  >
                    <input
                      readOnly
                      value={shareUrl}
                      className="flex-1 truncate bg-transparent text-[11.5px] font-medium text-slate-700 outline-none"
                    />
                    <button
                      type="button"
                      onClick={onCopy}
                      className="shrink-0 rounded-xl px-3 py-1.5 text-[11.5px] font-semibold text-white transition-transform active:scale-95"
                      style={{ background: 'linear-gradient(135deg, #FF8456 0%, #FF6B35 100%)' }}
                    >
                      Copy
                    </button>
                  </div>
                </div>
              );
            })()}

          {/* Account rows */}
          <div className="rounded-3xl p-2.5" style={cardStyle}>
            <div className="px-2.5 pb-1 pt-2">
              <p className="text-[10.5px] font-semibold uppercase tracking-[0.16em] text-slate-400">
                Account
              </p>
            </div>
            <ul className="divide-y divide-slate-100">
              {[
                {
                  key: 'edit',
                  label: 'Edit profile',
                  sub: 'Personal & dealership info',
                  icon: <IconEdit size={16} stroke={2} />,
                  tint: 'rgba(37,99,235,0.10)',
                  color: '#2563EB',
                  onClick: () => setIsEditingProfile(true),
                  badge: undefined as undefined | number,
                },
                {
                  key: 'notifs',
                  label: 'Notifications',
                  sub: 'Activity & alerts',
                  icon: <IconBell size={16} stroke={2} />,
                  tint: 'rgba(255,107,53,0.10)',
                  color: '#EA580C',
                  onClick: () => setActiveTab('notifications'),
                  badge: unreadNotifications.length,
                },
                {
                  key: 'help',
                  label: 'Help center',
                  sub: 'FAQs & contact support',
                  icon: <IconChat size={16} stroke={2} />,
                  tint: 'rgba(16,185,129,0.10)',
                  color: '#047857',
                  onClick: () => onNavigate(ViewEnum.HELP_CENTER),
                },
                ...(onLogout
                  ? [
                      {
                        key: 'logout',
                        label: 'Log out',
                        sub: 'End this session',
                        icon: <IconArrowUpRight size={16} stroke={2} />,
                        tint: 'rgba(220,38,38,0.10)',
                        color: '#DC2626',
                        onClick: () => {
                          void Promise.resolve(onLogout());
                        },
                      },
                    ]
                  : []),
              ].map(row => (
                <li key={row.key}>
                  <button
                    type="button"
                    onClick={row.onClick}
                    className="flex w-full items-center gap-3 rounded-xl px-2.5 py-3.5 transition-colors active:bg-slate-50"
                  >
                    <span
                      className="grid h-9 w-9 shrink-0 place-items-center rounded-xl"
                      style={{ background: row.tint, color: row.color }}
                    >
                      {row.icon}
                    </span>
                    <span className="min-w-0 flex-1 text-left">
                      <span className="flex items-center gap-2">
                        <span
                          className={`truncate text-[13.5px] font-semibold tracking-tight ${row.key === 'logout' ? 'text-rose-600' : 'text-slate-900'}`}
                          style={{ letterSpacing: '-0.01em' }}
                        >
                          {row.label}
                        </span>
                        {typeof row.badge === 'number' && row.badge > 0 && (
                          <span
                            className="inline-flex h-[18px] min-w-[18px] items-center justify-center rounded-full px-1.5 text-[10px] font-bold text-white"
                            style={{ background: '#FF6B35' }}
                          >
                            {row.badge > 9 ? '9+' : row.badge}
                          </span>
                        )}
                      </span>
                      <span className="mt-0.5 block truncate text-[11.5px] font-medium text-slate-500">
                        {row.sub}
                      </span>
                    </span>
                    <span className="shrink-0 text-slate-300">
                      <IconChevronRight size={16} stroke={2} />
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          </div>
        </div>
      );
    };

    const renderNotifications = () => {
      const filteredNotifications =
        userNotifications.length > 0 ? userNotifications : notifications;
      const cardStyle: React.CSSProperties = {
        background: '#FFFFFF',
        border: '1px solid rgba(15,23,42,0.06)',
        boxShadow: '0 1px 2px rgba(15,23,42,0.04), 0 8px 24px -16px rgba(15,23,42,0.20)',
      };
      const meta = (n: Notification) => {
        if (n.targetType === 'conversation') {
          return {
            title: 'New message',
            icon: <IconChat size={15} stroke={2} />,
            tint: 'rgba(16,185,129,0.10)',
            color: '#047857',
          };
        }
        if (n.targetType === 'vehicle') {
          return {
            title: 'Vehicle update',
            icon: <IconCar size={15} stroke={2} />,
            tint: 'rgba(37,99,235,0.10)',
            color: '#1D4ED8',
          };
        }
        return {
          title: 'Notification',
          icon: <IconBell size={15} stroke={2} />,
          tint: 'rgba(255,107,53,0.10)',
          color: '#EA580C',
        };
      };

      return (
        <div className="space-y-4 pb-4">
          {/* Section header */}
          <div className="flex items-end justify-between gap-3">
            <div className="min-w-0">
              <p className="text-[10.5px] font-semibold uppercase tracking-[0.18em] text-slate-400">
                Inbox
              </p>
              <h3
                className="text-[19px] font-semibold tracking-tight text-slate-900"
                style={{ letterSpacing: '-0.02em' }}
              >
                Notifications
              </h3>
              <p className="mt-0.5 text-[11.5px] font-medium text-slate-500">
                {filteredNotifications.length} total · {unreadNotifications.length} unread
              </p>
            </div>
            <div className="flex shrink-0 flex-col items-end gap-1.5">
              <button
                type="button"
                onClick={() => onNavigate(ViewEnum.NOTIFICATIONS_CENTER)}
                className="inline-flex items-center gap-1 text-[11px] font-semibold text-slate-700 transition-transform active:scale-95"
              >
                Grouped view
                <IconArrowUpRight size={11} stroke={2.4} />
              </button>
              {unreadNotifications.length > 0 && onMarkNotificationsAsRead && (
                <button
                  type="button"
                  onClick={() => onMarkNotificationsAsRead(unreadNotifications.map(n => n.id))}
                  className="inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-[11px] font-semibold transition-transform active:scale-95"
                  style={{ background: 'rgba(255,107,53,0.10)', color: '#EA580C' }}
                >
                  <IconCheck size={12} stroke={2.4} />
                  Mark all read
                </button>
              )}
            </div>
          </div>

          {filteredNotifications.length === 0 ? (
            <div
              className="relative overflow-hidden rounded-3xl px-6 py-12 text-center"
              style={{
                background: 'linear-gradient(180deg, #FFFFFF, #FAFAFC)',
                border: '1px solid rgba(15,23,42,0.06)',
              }}
            >
              <div
                className="mx-auto mb-3 grid h-14 w-14 place-items-center rounded-2xl"
                style={{
                  background:
                    'linear-gradient(135deg, rgba(255,107,53,0.10), rgba(255,132,86,0.18))',
                  color: '#EA580C',
                }}
              >
                <IconBell size={24} stroke={1.7} />
              </div>
              <h4
                className="mb-1 text-[16px] font-semibold tracking-tight text-slate-900"
                style={{ letterSpacing: '-0.01em' }}
              >
                All caught up
              </h4>
              <p className="mx-auto max-w-sm text-[12.5px] font-medium leading-relaxed text-slate-500">
                New notifications will appear here.
              </p>
            </div>
          ) : (
            <div className="overflow-hidden rounded-3xl" style={cardStyle}>
              <ul className="divide-y divide-slate-100">
                {filteredNotifications.map(notification => {
                  const m = meta(notification);
                  const isUnread = !notification.isRead;
                  return (
                    <li key={notification.id}>
                      <button
                        type="button"
                        onClick={() => {
                          if (onNotificationClick) onNotificationClick(notification);
                          if (isUnread && onMarkNotificationsAsRead)
                            onMarkNotificationsAsRead([notification.id]);
                        }}
                        className="relative w-full cursor-pointer px-4 py-3.5 text-left transition-colors active:bg-slate-50"
                      >
                        {isUnread && (
                          <span
                            aria-hidden
                            className="absolute bottom-3.5 left-0 top-3.5 w-[3px] rounded-r-full"
                            style={{ background: 'linear-gradient(180deg, #FF8456, #FF6B35)' }}
                          />
                        )}
                        <div className="flex items-start gap-3">
                          <span
                            className="mt-0.5 grid h-9 w-9 shrink-0 place-items-center rounded-xl"
                            style={{ background: m.tint, color: m.color }}
                          >
                            {m.icon}
                          </span>
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center justify-between gap-2">
                              <h4
                                className={`truncate text-[13px] tracking-tight ${isUnread ? 'font-bold text-slate-900' : 'font-semibold text-slate-700'}`}
                                style={{ letterSpacing: '-0.01em' }}
                              >
                                {m.title}
                              </h4>
                              {isUnread && (
                                <span
                                  className="h-2 w-2 shrink-0 rounded-full"
                                  style={{ background: '#FF6B35' }}
                                />
                              )}
                            </div>
                            <p
                              className={`mt-0.5 text-[12.5px] leading-snug ${isUnread ? 'font-medium text-slate-700' : 'text-slate-500'}`}
                            >
                              {notification.message}
                            </p>
                            <p className="mt-1 text-[10.5px] font-medium text-slate-400">
                              {new Date(notification.timestamp).toLocaleDateString('en-US', {
                                month: 'short',
                                day: 'numeric',
                                hour: '2-digit',
                                minute: '2-digit',
                                ...(new Date(notification.timestamp).getFullYear() !==
                                  new Date().getFullYear() && { year: 'numeric' }),
                              })}
                            </p>
                          </div>
                        </div>
                      </button>
                    </li>
                  );
                })}
              </ul>
            </div>
          )}
        </div>
      );
    };

    const handleAddFormChange = (
      e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>
    ) => {
      const { name, value } = e.target;
      if (name === 'description') {
        if (!value.trim()) addDescriptionManualRef.current = false;
        else if (value !== addLastAutoDescriptionRef.current)
          addDescriptionManualRef.current = true;
      }
      const numericFields = ['year', 'price', 'mileage', 'noOfOwners', 'registrationYear'];
      setAddFormData(prev => {
        const next = {
          ...prev,
          [name]: numericFields.includes(name)
            ? (() => {
                const digits = parseIndianNumberDigits(String(value));
                return digits === '' ? 0 : Number(digits);
              })()
            : value,
        };
        if (name === 'category') {
          next.make = '';
          next.model = '';
          next.variant = '';
        } else if (name === 'make') {
          next.model = '';
          next.variant = '';
        } else if (name === 'model') {
          next.variant = '';
        }
        return next;
      });
      // Clear error when user starts typing
      if (addErrors[name]) {
        setAddErrors(prev => {
          const newErrors = { ...prev };
          delete newErrors[name];
          return newErrors;
        });
      }
    };

    const validateAddForm = (): boolean => {
      const newErrors: Record<string, string> = {};

      if (!addFormData.category) {
        newErrors.category = t('sellerListing.error.categoryRequired', 'Please select a category.');
      }
      if (!addFormData.make || addFormData.make.trim() === '') {
        newErrors.make = t('sellerListing.error.makeRequired');
      }
      if (!addFormData.model || addFormData.model.trim() === '') {
        newErrors.model = t('sellerListing.error.modelRequired');
      }
      if (
        !addFormData.year ||
        addFormData.year < 1900 ||
        addFormData.year > new Date().getFullYear() + 1
      ) {
        newErrors.year = t('sellerListing.error.year');
      }
      if (!addFormData.price || addFormData.price <= 0) {
        newErrors.price = t('sellerListing.error.price');
      }
      if (addFormData.mileage < 0) {
        newErrors.mileage = t('sellerListing.error.mileage');
      }

      setAddErrors(newErrors);
      return Object.keys(newErrors).length === 0;
    };

    const [isUploadingImages, setIsUploadingImages] = useState(false);
    const [isUploadingEditImages, setIsUploadingEditImages] = useState(false);

    const handleChecklistChange = (
      checklist: NonNullable<typeof addFormData.sellerDisclosureChecklist>
    ) => {
      setAddFormData(prev => {
        const checklistUrls = extractChecklistGalleryUrls(checklist);
        const extras = getExtraGalleryImages(prev.sellerDisclosureChecklist, prev.images || []);
        return {
          ...prev,
          sellerDisclosureChecklist: checklist,
          images: mergeListingImages(checklistUrls, extras),
        };
      });
    };

    const handleAddImageUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
      if (!e.target.files || e.target.files.length === 0) return;

      const files = Array.from(e.target.files);
      const input = e.target;

      setIsUploadingImages(true);
      try {
        const { uploadImages, validateImageFile } = await import('../services/imageUploadService');

        // Validate all files first
        for (const file of files) {
          const validation = validateImageFile(file);
          if (!validation.valid) {
            notify(validation.error || 'Invalid image file', 'error');
            if (input) input.value = '';
            setIsUploadingImages(false);
            return;
          }
        }

        // Upload images
        const uploadResults = await uploadImages(files, 'vehicles', currentUser.email);

        const failed = uploadResults.filter(r => !r.success);
        if (failed.length > 0) {
          notify(
            failed[0]?.error || `${failed.length} photo(s) failed to upload. Please try again.`,
            'error'
          );
        }

        // Get successful uploads
        const successfulUrls = uploadResults.filter(r => r.success && r.url).map(r => r.url!);

        if (successfulUrls.length > 0) {
          const currentImages = addFormData.images || [];
          const remainingSlots = MAX_LISTING_IMAGES - currentImages.length;

          if (remainingSlots <= 0) {
            notify(
              `Maximum ${MAX_LISTING_IMAGES} images allowed. Please remove some images first.`,
              'info'
            );
          } else {
            const imagesToAdd = successfulUrls.slice(0, remainingSlots);
            if (successfulUrls.length > remainingSlots) {
              notify(
                `Only ${remainingSlots} image(s) added. Maximum ${MAX_LISTING_IMAGES} images allowed.`,
                'info'
              );
            }
            setAddFormData(prev => ({
              ...prev,
              images: [...(prev.images || []), ...imagesToAdd],
            }));
          }
        }
      } catch (error) {
        console.error('Error uploading images:', error);
        notify('Failed to upload images. Please try again.', 'error');
      } finally {
        setIsUploadingImages(false);
        if (input) input.value = '';
      }
    };

    const handleRemoveAddImage = (urlToRemove: string) => {
      setAddFormData(prev => {
        const clearedChecklist = clearChecklistPhotoByUrl(
          prev.sellerDisclosureChecklist,
          urlToRemove
        );
        const checklistUrls = extractChecklistGalleryUrls(clearedChecklist);
        const extras = getExtraGalleryImages(
          clearedChecklist,
          (prev.images || []).filter(url => url !== urlToRemove)
        );
        return {
          ...prev,
          sellerDisclosureChecklist: clearedChecklist,
          images: mergeListingImages(checklistUrls, extras),
        };
      });
    };

    const handleAddSubmit = async (e: React.FormEvent) => {
      e.preventDefault();

      const isPlanExpired =
        !!currentUser.planExpiryDate && new Date(currentUser.planExpiryDate) < new Date();
      if (isPlanExpired) {
        notify(
          'Your subscription plan has expired. Please renew your plan to create new listings.',
          'error'
        );
        return;
      }

      if (!validateAddForm()) {
        return;
      }

      setIsAddingVehicle(true);
      try {
        const enhancementResult = await enhanceVehicleListing(addFormData, {
          runValidation: true,
          checkPhotoQuality: true,
          calculateListingScore: true,
        });

        if (!enhancementResult.success) {
          const newErrors: Record<string, string> = {};
          enhancementResult.validation.errors.forEach(err => {
            newErrors[err.field] = err.message;
          });
          setAddErrors(newErrors);
          notify(
            enhancementResult.validation.errors.map(e => e.message).join(' ') ||
              'Please fix validation errors before saving.',
            'error'
          );
          return;
        }

        if (onAddVehicle) {
          const ok = await onAddVehicle(enhancementResult.vehicle, false);
          if (!ok) return;
          setAddFormData(initialAddFormData);
          setActiveTab('listings');
        }
      } catch (error) {
        console.error('Failed to add vehicle:', error);
        notify('Failed to add listing. Please check your connection and try again.', 'error');
      } finally {
        setIsAddingVehicle(false);
      }
    };

    const handleEditFormChange = (
      e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>
    ) => {
      const { name, value } = e.target;
      if (name === 'description') {
        if (!value.trim()) editDescriptionManualRef.current = false;
        else if (value !== editLastAutoDescriptionRef.current)
          editDescriptionManualRef.current = true;
      }
      const numericFields = ['year', 'price', 'mileage', 'noOfOwners', 'registrationYear'];
      setEditFormData(prev => {
        if (!prev) return prev;
        const next = {
          ...prev,
          [name]: numericFields.includes(name)
            ? (() => {
                const digits = parseIndianNumberDigits(String(value));
                return digits === '' ? 0 : Number(digits);
              })()
            : value,
        };
        if (name === 'category') {
          next.make = '';
          next.model = '';
          next.variant = '';
        } else if (name === 'make') {
          next.model = '';
          next.variant = '';
        } else if (name === 'model') {
          next.variant = '';
        }
        return next;
      });
      if (editErrors[name]) {
        setEditErrors(prev => {
          const newErrors = { ...prev };
          delete newErrors[name];
          return newErrors;
        });
      }
    };

    const validateEditForm = (formData: Vehicle): boolean => {
      const newErrors: Record<string, string> = {};

      if (!formData.category) {
        newErrors.category = t('sellerListing.error.categoryRequired', 'Please select a category.');
      }
      if (!formData.make || formData.make.trim() === '') {
        newErrors.make = t('sellerListing.error.makeRequired');
      }
      if (!formData.model || formData.model.trim() === '') {
        newErrors.model = t('sellerListing.error.modelRequired');
      }
      if (!formData.year || formData.year < 1900 || formData.year > new Date().getFullYear() + 1) {
        newErrors.year = t('sellerListing.error.year');
      }
      if (!formData.price || formData.price <= 0) {
        newErrors.price = t('sellerListing.error.price');
      }
      if (formData.mileage < 0) {
        newErrors.mileage = t('sellerListing.error.mileage');
      }

      setEditErrors(newErrors);
      return Object.keys(newErrors).length === 0;
    };

    const handleEditChecklistChange = (
      checklist: NonNullable<Vehicle['sellerDisclosureChecklist']>
    ) => {
      setEditFormData(prev => {
        if (!prev) return prev;
        const checklistUrls = extractChecklistGalleryUrls(checklist);
        const extras = getExtraGalleryImages(prev.sellerDisclosureChecklist, prev.images || []);
        return {
          ...prev,
          sellerDisclosureChecklist: checklist,
          images: mergeListingImages(checklistUrls, extras),
        };
      });
    };

    const handleEditImageUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
      if (!e.target.files || e.target.files.length === 0 || !editFormData) return;

      const files = Array.from(e.target.files);
      const input = e.target;

      setIsUploadingEditImages(true);
      try {
        const { uploadImages, validateImageFile } = await import('../services/imageUploadService');

        for (const file of files) {
          const validation = validateImageFile(file);
          if (!validation.valid) {
            notify(validation.error || 'Invalid image file', 'error');
            if (input) input.value = '';
            setIsUploadingEditImages(false);
            return;
          }
        }

        const uploadResults = await uploadImages(files, 'vehicles', currentUser.email);

        const failed = uploadResults.filter(r => !r.success);
        if (failed.length > 0) {
          notify(
            failed[0]?.error || `${failed.length} photo(s) failed to upload. Please try again.`,
            'error'
          );
        }

        const successfulUrls = uploadResults.filter(r => r.success && r.url).map(r => r.url!);

        if (successfulUrls.length > 0) {
          const currentImages = editFormData.images || [];
          const remainingSlots = MAX_LISTING_IMAGES - currentImages.length;

          if (remainingSlots <= 0) {
            notify(
              `Maximum ${MAX_LISTING_IMAGES} images allowed. Please remove some images first.`,
              'info'
            );
          } else {
            const imagesToAdd = successfulUrls.slice(0, remainingSlots);
            if (successfulUrls.length > remainingSlots) {
              notify(
                `Only ${remainingSlots} image(s) added. Maximum ${MAX_LISTING_IMAGES} images allowed.`,
                'info'
              );
            }
            setEditFormData(prev => {
              if (!prev) return prev;
              return {
                ...prev,
                images: [...(prev.images || []), ...imagesToAdd],
              };
            });
          }
        }
      } catch (error) {
        console.error('Error uploading images:', error);
        notify('Failed to upload images. Please try again.', 'error');
      } finally {
        setIsUploadingEditImages(false);
        if (input) input.value = '';
      }
    };

    const handleRemoveEditImage = (urlToRemove: string) => {
      setEditFormData(prev => {
        if (!prev) return prev;
        const clearedChecklist = clearChecklistPhotoByUrl(
          prev.sellerDisclosureChecklist,
          urlToRemove
        );
        const checklistUrls = extractChecklistGalleryUrls(clearedChecklist);
        const extras = getExtraGalleryImages(
          clearedChecklist,
          (prev.images || []).filter(url => url !== urlToRemove)
        );
        return {
          ...prev,
          sellerDisclosureChecklist: clearedChecklist,
          images: mergeListingImages(checklistUrls, extras),
        };
      });
    };

    const handleEditSubmit = async (e: React.FormEvent) => {
      e.preventDefault();

      const formData = editFormData || editingVehicle;
      if (!formData || !validateEditForm(formData)) {
        return;
      }

      setIsSubmitting(true);
      try {
        const enhancementResult = await enhanceVehicleListing(formData, {
          runValidation: true,
          checkPhotoQuality: true,
          calculateListingScore: true,
        });

        if (!enhancementResult.success) {
          const newErrors: Record<string, string> = {};
          enhancementResult.validation.errors.forEach(err => {
            newErrors[err.field] = err.message;
          });
          setEditErrors(newErrors);
          notify(
            enhancementResult.validation.errors.map(e => e.message).join(' ') ||
              'Please fix validation errors before saving.',
            'error'
          );
          return;
        }

        if (onUpdateVehicle) {
          await onUpdateVehicle(enhancementResult.vehicle);
          setEditingVehicle(null);
          setActiveTab('listings');
        }
      } catch (error) {
        console.error('Failed to update vehicle:', error);
      } finally {
        setIsSubmitting(false);
      }
    };

    const renderAddVehicle = () => {
      return (
        <div className="space-y-4 pb-4">
          <div className="flex items-start justify-between gap-3">
            <div className="flex min-w-0 items-start gap-3">
              <button
                type="button"
                onClick={() => setActiveTab('listings')}
                aria-label="Back to listings"
                className="grid h-9 w-9 shrink-0 place-items-center rounded-full text-slate-700 transition-transform active:scale-95"
                style={{
                  background: 'rgba(15,23,42,0.05)',
                  border: '1px solid rgba(15,23,42,0.06)',
                }}
              >
                <IconChevronRight size={16} stroke={2.2} className="rotate-180" />
              </button>
              <div className="min-w-0">
                <p className="text-[10.5px] font-semibold uppercase tracking-[0.18em] text-slate-400">
                  New listing
                </p>
                <h3
                  className="truncate text-[19px] font-semibold tracking-tight text-slate-900"
                  style={{ letterSpacing: '-0.02em' }}
                >
                  {t('sellerListing.addTitle')}
                </h3>
                <p className="mt-0.5 text-[11.5px] font-medium text-slate-500">
                  {t('sellerListing.addSubtitle')}
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setActiveTab('listings')}
              className="grid h-9 w-9 shrink-0 place-items-center rounded-full text-slate-500 transition-transform active:scale-95"
              style={{ background: 'rgba(15,23,42,0.05)', border: '1px solid rgba(15,23,42,0.06)' }}
              aria-label={t('common.close')}
            >
              ×
            </button>
          </div>

          <form
            onSubmit={handleAddSubmit}
            className="space-y-6 rounded-3xl p-5"
            style={{
              background: '#FFFFFF',
              border: '1px solid rgba(15,23,42,0.06)',
              boxShadow: '0 1px 2px rgba(15,23,42,0.04), 0 8px 24px -16px rgba(15,23,42,0.20)',
            }}
          >
            {/* Basic Information */}
            <div className="space-y-4">
              <h4 className="border-b border-gray-200 pb-3 text-base font-bold text-gray-900">
                {t('sellerListing.section.basic')}
              </h4>

              <VehicleIdentityFields
                category={addFormData.category || ''}
                make={addFormData.make}
                model={addFormData.model}
                variant={addFormData.variant || ''}
                categories={addVehicleCategories}
                makes={addAvailableMakes}
                models={addAvailableModels}
                variants={addAvailableVariants}
                errors={addErrors}
                onChange={handleAddFormChange}
                t={identityT}
              />

              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="mb-2 block text-sm font-semibold text-gray-700">
                    {t('sellerListing.label.year')} <span className="text-red-500">*</span>
                  </label>
                  <input
                    type="number"
                    name="year"
                    value={addFormData.year}
                    onChange={handleAddFormChange}
                    placeholder={t('sellerListing.placeholder.year')}
                    min="1900"
                    max={new Date().getFullYear() + 1}
                    className={`native-input ${addErrors.year ? 'bg-red-50' : ''}`}
                    required
                  />
                  {addErrors.year && (
                    <p className="mt-1.5 text-xs font-medium text-red-600">{addErrors.year}</p>
                  )}
                </div>
              </div>

              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="mb-2 block text-sm font-semibold text-gray-700">
                    {t('sellerListing.label.price')} <span className="text-red-500">*</span>
                  </label>
                  <input
                    type="text"
                    inputMode="numeric"
                    name="price"
                    value={formatIndianNumberInput(addFormData.price || '')}
                    onChange={handleAddFormChange}
                    placeholder={t('sellerListing.placeholder.price')}
                    className={`native-input ${addErrors.price ? 'bg-red-50' : ''}`}
                    required
                  />
                  {addErrors.price && (
                    <p className="mt-1.5 text-xs font-medium text-red-600">{addErrors.price}</p>
                  )}
                  {safeAllVehicles.length > 0 && (
                    <div className="mt-2">
                      <PricingGuidance vehicleDetails={addFormData} allVehicles={safeAllVehicles} />
                    </div>
                  )}
                </div>

                <div>
                  <label className="mb-2 block text-sm font-semibold text-gray-700">
                    {t('sellerListing.label.mileage')} <span className="text-red-500">*</span>
                  </label>
                  <input
                    type="text"
                    inputMode="numeric"
                    name="mileage"
                    value={formatIndianNumberInput(addFormData.mileage || '')}
                    onChange={handleAddFormChange}
                    placeholder={t('sellerListing.placeholder.mileage')}
                    className={`native-input ${addErrors.mileage ? 'bg-red-50' : ''}`}
                    required
                  />
                  {addErrors.mileage && (
                    <p className="mt-1.5 text-xs font-medium text-red-600">{addErrors.mileage}</p>
                  )}
                </div>
              </div>
            </div>

            {/* Specifications */}
            <div className="space-y-4 border-t border-gray-200 pt-6">
              <h4 className="border-b border-gray-200 pb-3 text-base font-bold text-gray-900">
                {t('sellerListing.section.specs')}
              </h4>

              <div>
                <label className="mb-2 block text-sm font-semibold text-gray-700">
                  {t('sellerListing.label.fuelType')}
                </label>
                <select
                  name="fuelType"
                  value={addFormData.fuelType}
                  onChange={handleAddFormChange}
                  className="native-input bg-white"
                >
                  <option value="Petrol">{t('sellerListing.fuel.petrol')}</option>
                  <option value="Diesel">{t('sellerListing.fuel.diesel')}</option>
                  <option value="Electric">{t('sellerListing.fuel.electric')}</option>
                  <option value="Hybrid">{t('sellerListing.fuel.hybrid')}</option>
                  <option value="CNG">{t('sellerListing.fuel.cng')}</option>
                </select>
              </div>

              <div>
                <label className="mb-2 block text-sm font-semibold text-gray-700">
                  {t('sellerListing.label.transmission')}
                </label>
                <select
                  name="transmission"
                  value={addFormData.transmission}
                  onChange={handleAddFormChange}
                  className="native-input bg-white"
                >
                  <option value="Manual">{t('sellerListing.transmission.manual')}</option>
                  <option value="Automatic">{t('sellerListing.transmission.automatic')}</option>
                  <option value="AMT">{t('sellerListing.transmission.amt')}</option>
                  <option value="CVT">{t('sellerListing.transmission.cvt')}</option>
                </select>
              </div>

              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="mb-2 block text-sm font-semibold text-gray-700">
                    {t('sellerListing.label.color')}
                  </label>
                  <input
                    type="text"
                    name="color"
                    value={addFormData.color || ''}
                    onChange={handleAddFormChange}
                    placeholder={t('sellerListing.placeholder.color')}
                    className="native-input"
                  />
                </div>

                <div>
                  <label className="mb-2 block text-sm font-semibold text-gray-700">
                    {t('sellerListing.label.owners')}
                  </label>
                  <input
                    type="number"
                    name="noOfOwners"
                    value={addFormData.noOfOwners || 1}
                    onChange={handleAddFormChange}
                    className="native-input"
                    min="1"
                  />
                </div>
              </div>
            </div>

            {/* Location */}
            <div className="space-y-4 border-t border-gray-200 pt-6">
              <h4 className="border-b border-gray-200 pb-3 text-base font-bold text-gray-900">
                {t('sellerListing.section.location')}
              </h4>

              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="mb-2 block text-sm font-semibold text-gray-700">
                    {t('sellerListing.label.city')}
                  </label>
                  <input
                    type="text"
                    name="city"
                    value={addFormData.city || ''}
                    onChange={handleAddFormChange}
                    placeholder={t('sellerListing.placeholder.city')}
                    className="native-input"
                  />
                </div>

                <div>
                  <label className="mb-2 block text-sm font-semibold text-gray-700">
                    {t('sellerListing.label.state')}
                  </label>
                  <input
                    type="text"
                    name="state"
                    value={addFormData.state || ''}
                    onChange={handleAddFormChange}
                    placeholder={t('sellerListing.placeholder.state')}
                    className="native-input"
                  />
                </div>
              </div>
            </div>

            <div className="border-t border-gray-200 pt-6">
              <h4 className="mb-4 border-b border-gray-200 pb-3 text-base font-bold text-gray-900">
                {t('sellerListing.section.checklist', 'Inspection & trust checklist')}
              </h4>
              <SellerDisclosureForm
                compact
                hideTitle
                category={addFormData.category || VehicleCategory.FOUR_WHEELER}
                value={addFormData.sellerDisclosureChecklist}
                sellerEmail={currentUser.email}
                registrationNumber={addFormData.registrationNumber}
                vahanVerified={addFormData.vahanSnapshot?.source === 'surepass'}
                vahanSnapshot={addFormData.vahanSnapshot}
                onChange={handleChecklistChange}
                onVerifyVahan={async registrationNumber => {
                  try {
                    const result = await verifyVahanRegistration(registrationNumber);
                    setAddFormData(prev =>
                      applyVahanVerifyToVehicleFields(prev, registrationNumber, result)
                    );
                    notify(
                      result.verified ? 'RC verified' : result.message || 'RC saved',
                      result.verified ? 'success' : 'warning'
                    );
                    return {
                      verified: result.verified,
                      message: result.message,
                    };
                  } catch (e) {
                    const message = e instanceof Error ? e.message : 'Verification failed';
                    notify(message, 'error');
                    return { verified: false, message };
                  }
                }}
              />
            </div>

            {/* Listing presentation */}
            <div className="space-y-4 border-t border-gray-200 pt-6">
              <h4 className="border-b border-gray-200 pb-3 text-base font-bold text-gray-900">
                {t('sellerListing.section.presentation', 'Listing presentation')}
              </h4>
              <p className="text-xs text-gray-600">
                {t(
                  'sellerListing.presentation.hint',
                  'Description is auto-filled in a fixed format from overview and specifications. Missing fields are skipped.'
                )}
              </p>

              <div>
                <div className="mb-2 flex items-center justify-between gap-2">
                  <label className="block text-sm font-semibold text-gray-700">
                    {t('sellerListing.label.description')}
                  </label>
                  <button
                    type="button"
                    disabled={!addAutoDescription}
                    onClick={() => {
                      if (!addAutoDescription) return;
                      addDescriptionManualRef.current = false;
                      addLastAutoDescriptionRef.current = addAutoDescription;
                      setAddFormData(prev => ({ ...prev, description: addAutoDescription }));
                    }}
                    className="text-xs font-semibold text-orange-600 disabled:opacity-40"
                  >
                    Refresh from details
                  </button>
                </div>
                <textarea
                  name="description"
                  value={addFormData.description || ''}
                  onChange={handleAddFormChange}
                  rows={8}
                  maxLength={VEHICLE_DESCRIPTION_MAX_LENGTH}
                  placeholder={t(
                    'sellerListing.placeholder.description',
                    'Fill overview and specifications to generate a professional description…'
                  )}
                  className="native-input resize-none font-mono text-sm leading-relaxed"
                />
                <p className="mt-1 text-right text-[10px] text-gray-400">
                  {(addFormData.description || '').length} / {VEHICLE_DESCRIPTION_MAX_LENGTH}
                </p>
              </div>
            </div>

            <MobileListingPhotosSection
              images={addFormData.images || []}
              uploading={isUploadingImages}
              inputId="add-vehicle-images"
              onUpload={handleAddImageUpload}
              onRemove={handleRemoveAddImage}
              labels={{
                title: t('sellerListing.section.listingPhotos', 'Listing photos'),
                hint: t(
                  'sellerListing.photoGuide.unifiedHint',
                  `All photos (checklist + extras) show here · up to ${MAX_LISTING_IMAGES}`
                ),
                empty: t(
                  'sellerListing.photoGuide.noPhotosYet',
                  'No photos yet — complete the checklist above to add required shots.'
                ),
                uploading: t('sellerListing.uploading', 'Uploading...'),
                addPhotos: t('sellerListing.tapToUpload', 'Add photos'),
                formats: t(
                  'sellerListing.photoFormats',
                  'JPG, PNG up to 25MB each (compressed on upload)'
                ),
                cover: t('sellerListing.cover', 'COVER'),
                tip: t(
                  'sellerListing.photoTip',
                  'Tip: Listings with 6+ clear photos get 3x more views!'
                ),
              }}
            />

            {/* Actions */}
            <div className="flex gap-3 border-t border-gray-200 pt-6">
              <button
                type="button"
                onClick={() => setActiveTab('listings')}
                className="native-button native-button-secondary flex-1"
              >
                {t('sellerListing.cancel')}
              </button>
              <button
                type="submit"
                disabled={isAddingVehicle}
                className="native-button native-button-primary flex-1 disabled:cursor-not-allowed disabled:opacity-50"
              >
                {isAddingVehicle ? t('sellerListing.submitting') : t('sellerListing.submit')}
              </button>
            </div>
          </form>
        </div>
      );
    };

    const renderEditVehicle = () => {
      const editHeader = (
        <div className="flex items-start justify-between gap-3">
          <div className="flex min-w-0 items-start gap-3">
            <button
              type="button"
              onClick={() => setActiveTab('listings')}
              aria-label="Back to listings"
              className="grid h-9 w-9 shrink-0 place-items-center rounded-full text-slate-700 transition-transform active:scale-95"
              style={{ background: 'rgba(15,23,42,0.05)', border: '1px solid rgba(15,23,42,0.06)' }}
            >
              <IconChevronRight size={16} stroke={2.2} className="rotate-180" />
            </button>
            <div className="min-w-0">
              <p className="text-[10.5px] font-semibold uppercase tracking-[0.18em] text-slate-400">
                Listing
              </p>
              <h3
                className="truncate text-[19px] font-semibold tracking-tight text-slate-900"
                style={{ letterSpacing: '-0.02em' }}
              >
                {t('sellerListing.editTitle')}
              </h3>
              {editingVehicle && (
                <p className="mt-0.5 truncate text-[11.5px] font-medium text-slate-500">
                  {editingVehicle.year} {editingVehicle.make} {editingVehicle.model}
                </p>
              )}
            </div>
          </div>
          <button
            type="button"
            onClick={() => setActiveTab('listings')}
            className="grid h-9 w-9 shrink-0 place-items-center rounded-full text-slate-500 transition-transform active:scale-95"
            style={{ background: 'rgba(15,23,42,0.05)', border: '1px solid rgba(15,23,42,0.06)' }}
            aria-label={t('common.close')}
          >
            ×
          </button>
        </div>
      );

      const emptyState = (
        <div
          className="rounded-3xl px-6 py-10 text-center"
          style={{
            background: 'linear-gradient(180deg, #FFFFFF, #FAFAFC)',
            border: '1px solid rgba(15,23,42,0.06)',
            boxShadow: '0 1px 2px rgba(15,23,42,0.04), 0 8px 24px -16px rgba(15,23,42,0.20)',
          }}
        >
          <div
            className="mx-auto mb-3 grid h-14 w-14 place-items-center rounded-2xl"
            style={{
              background: 'linear-gradient(135deg, rgba(15,23,42,0.05), rgba(15,23,42,0.10))',
              color: '#475569',
            }}
          >
            <IconCar size={24} stroke={1.7} />
          </div>
          <p className="text-[13px] font-medium text-slate-600">
            {t('sellerListing.editNoSelection')}
          </p>
        </div>
      );

      if (!editingVehicle) {
        return (
          <div className="space-y-4 pb-4">
            {editHeader}
            {emptyState}
          </div>
        );
      }

      const formData = editFormData || editingVehicle;
      if (!formData) {
        return (
          <div className="space-y-4 pb-4">
            {editHeader}
            {emptyState}
          </div>
        );
      }

      return (
        <div className="space-y-4 pb-4">
          {editHeader}

          <form
            onSubmit={handleEditSubmit}
            className="space-y-6 rounded-3xl p-5"
            style={{
              background: '#FFFFFF',
              border: '1px solid rgba(15,23,42,0.06)',
              boxShadow: '0 1px 2px rgba(15,23,42,0.04), 0 8px 24px -16px rgba(15,23,42,0.20)',
            }}
          >
            {/* Basic Information */}
            <div className="space-y-4">
              <h4 className="border-b border-gray-200 pb-3 text-base font-bold text-gray-900">
                {t('sellerListing.section.basic')}
              </h4>

              <VehicleIdentityFields
                category={formData.category || ''}
                make={formData.make}
                model={formData.model}
                variant={formData.variant || ''}
                categories={addVehicleCategories}
                makes={editAvailableMakes}
                models={editAvailableModels}
                variants={editAvailableVariants}
                errors={editErrors}
                onChange={handleEditFormChange}
                t={identityT}
              />

              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="mb-2 block text-sm font-semibold text-gray-700">
                    {t('sellerListing.label.year')} <span className="text-red-500">*</span>
                  </label>
                  <input
                    type="number"
                    name="year"
                    value={formData.year}
                    onChange={handleEditFormChange}
                    placeholder={t('sellerListing.placeholder.year')}
                    min="1900"
                    max={new Date().getFullYear() + 1}
                    className={`native-input ${editErrors.year ? 'bg-red-50' : ''}`}
                    required
                  />
                  {editErrors.year && (
                    <p className="mt-1.5 text-xs font-medium text-red-600">{editErrors.year}</p>
                  )}
                </div>
              </div>

              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="mb-2 block text-sm font-semibold text-gray-700">
                    {t('sellerListing.label.price')} <span className="text-red-500">*</span>
                  </label>
                  <input
                    type="text"
                    inputMode="numeric"
                    name="price"
                    value={formatIndianNumberInput(formData.price || '')}
                    onChange={handleEditFormChange}
                    placeholder={t('sellerListing.placeholder.price')}
                    className={`native-input ${editErrors.price ? 'bg-red-50' : ''}`}
                    required
                  />
                  {editErrors.price && (
                    <p className="mt-1.5 text-xs font-medium text-red-600">{editErrors.price}</p>
                  )}
                  {safeAllVehicles.length > 0 && (
                    <div className="mt-2">
                      <PricingGuidance vehicleDetails={formData} allVehicles={safeAllVehicles} />
                    </div>
                  )}
                </div>

                <div>
                  <label className="mb-2 block text-sm font-semibold text-gray-700">
                    {t('sellerListing.label.mileage')} <span className="text-red-500">*</span>
                  </label>
                  <input
                    type="text"
                    inputMode="numeric"
                    name="mileage"
                    value={formatIndianNumberInput(formData.mileage || '')}
                    onChange={handleEditFormChange}
                    placeholder={t('sellerListing.placeholder.mileage')}
                    className={`native-input ${editErrors.mileage ? 'bg-red-50' : ''}`}
                    required
                  />
                  {editErrors.mileage && (
                    <p className="mt-1.5 text-xs font-medium text-red-600">{editErrors.mileage}</p>
                  )}
                </div>
              </div>
            </div>

            {/* Specifications */}
            <div className="space-y-4 border-t border-gray-200 pt-6">
              <h4 className="border-b border-gray-200 pb-3 text-base font-bold text-gray-900">
                {t('sellerListing.section.specs')}
              </h4>

              <div>
                <label className="mb-2 block text-sm font-semibold text-gray-700">
                  {t('sellerListing.label.fuelType')}
                </label>
                <select
                  name="fuelType"
                  value={formData.fuelType}
                  onChange={handleEditFormChange}
                  className="native-input bg-white"
                >
                  <option value="Petrol">{t('sellerListing.fuel.petrol')}</option>
                  <option value="Diesel">{t('sellerListing.fuel.diesel')}</option>
                  <option value="Electric">{t('sellerListing.fuel.electric')}</option>
                  <option value="Hybrid">{t('sellerListing.fuel.hybrid')}</option>
                  <option value="CNG">{t('sellerListing.fuel.cng')}</option>
                </select>
              </div>

              <div>
                <label className="mb-2 block text-sm font-semibold text-gray-700">
                  {t('sellerListing.label.transmission')}
                </label>
                <select
                  name="transmission"
                  value={formData.transmission}
                  onChange={handleEditFormChange}
                  className="native-input bg-white"
                >
                  <option value="Manual">{t('sellerListing.transmission.manual')}</option>
                  <option value="Automatic">{t('sellerListing.transmission.automatic')}</option>
                  <option value="AMT">{t('sellerListing.transmission.amt')}</option>
                  <option value="CVT">{t('sellerListing.transmission.cvt')}</option>
                </select>
              </div>

              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="mb-2 block text-sm font-semibold text-gray-700">
                    {t('sellerListing.label.color')}
                  </label>
                  <input
                    type="text"
                    name="color"
                    value={formData.color || ''}
                    onChange={handleEditFormChange}
                    placeholder={t('sellerListing.placeholder.color')}
                    className="native-input"
                  />
                </div>

                <div>
                  <label className="mb-2 block text-sm font-semibold text-gray-700">
                    {t('sellerListing.label.owners')}
                  </label>
                  <input
                    type="number"
                    name="noOfOwners"
                    value={formData.noOfOwners || 1}
                    onChange={handleEditFormChange}
                    className="native-input"
                    min="1"
                  />
                </div>
              </div>
            </div>

            {/* Location */}
            <div className="space-y-4 border-t border-gray-200 pt-6">
              <h4 className="border-b border-gray-200 pb-3 text-base font-bold text-gray-900">
                {t('sellerListing.section.location')}
              </h4>

              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="mb-2 block text-sm font-semibold text-gray-700">
                    {t('sellerListing.label.city')}
                  </label>
                  <input
                    type="text"
                    name="city"
                    value={formData.city || ''}
                    onChange={handleEditFormChange}
                    placeholder={t('sellerListing.placeholder.city')}
                    className="native-input"
                  />
                </div>

                <div>
                  <label className="mb-2 block text-sm font-semibold text-gray-700">
                    {t('sellerListing.label.state')}
                  </label>
                  <input
                    type="text"
                    name="state"
                    value={formData.state || ''}
                    onChange={handleEditFormChange}
                    placeholder={t('sellerListing.placeholder.state')}
                    className="native-input"
                  />
                </div>
              </div>
            </div>

            <div className="border-t border-gray-200 pt-6">
              <h4 className="mb-4 border-b border-gray-200 pb-3 text-base font-bold text-gray-900">
                {t('sellerListing.section.checklist', 'Inspection & trust checklist')}
              </h4>
              <SellerDisclosureForm
                compact
                hideTitle
                category={formData.category || VehicleCategory.FOUR_WHEELER}
                value={formData.sellerDisclosureChecklist}
                sellerEmail={currentUser.email}
                registrationNumber={formData.registrationNumber}
                vahanVerified={formData.vahanSnapshot?.source === 'surepass'}
                vahanSnapshot={formData.vahanSnapshot}
                onChange={handleEditChecklistChange}
                onVerifyVahan={async registrationNumber => {
                  try {
                    const result = await verifyVahanRegistration(registrationNumber);
                    setEditFormData(prev =>
                      prev
                        ? applyVahanVerifyToVehicleFields(prev, registrationNumber, result)
                        : prev
                    );
                    notify(
                      result.verified ? 'RC verified' : result.message || 'RC saved',
                      result.verified ? 'success' : 'warning'
                    );
                    return {
                      verified: result.verified,
                      message: result.message,
                    };
                  } catch (e) {
                    const message = e instanceof Error ? e.message : 'Verification failed';
                    notify(message, 'error');
                    return { verified: false, message };
                  }
                }}
              />
            </div>

            {/* Listing presentation */}
            <div className="space-y-4 border-t border-gray-200 pt-6">
              <h4 className="border-b border-gray-200 pb-3 text-base font-bold text-gray-900">
                {t('sellerListing.section.presentation', 'Listing presentation')}
              </h4>
              <p className="text-xs text-gray-600">
                {t(
                  'sellerListing.presentation.hint',
                  'Description is auto-filled in a fixed format from overview and specifications. Missing fields are skipped.'
                )}
              </p>

              <div>
                <div className="mb-2 flex items-center justify-between gap-2">
                  <label className="block text-sm font-semibold text-gray-700">
                    {t('sellerListing.label.description')}
                  </label>
                  <button
                    type="button"
                    disabled={!editAutoDescription}
                    onClick={() => {
                      if (!editAutoDescription) return;
                      editDescriptionManualRef.current = false;
                      editLastAutoDescriptionRef.current = editAutoDescription;
                      setEditFormData(prev =>
                        prev ? { ...prev, description: editAutoDescription } : prev
                      );
                    }}
                    className="text-xs font-semibold text-orange-600 disabled:opacity-40"
                  >
                    Refresh from details
                  </button>
                </div>
                <textarea
                  name="description"
                  value={formData.description || ''}
                  onChange={handleEditFormChange}
                  rows={8}
                  maxLength={VEHICLE_DESCRIPTION_MAX_LENGTH}
                  placeholder={t(
                    'sellerListing.placeholder.description',
                    'Fill overview and specifications to generate a professional description…'
                  )}
                  className="native-input resize-none font-mono text-sm leading-relaxed"
                />
                <p className="mt-1 text-right text-[10px] text-gray-400">
                  {(formData.description || '').length} / {VEHICLE_DESCRIPTION_MAX_LENGTH}
                </p>
              </div>
            </div>

            <MobileListingPhotosSection
              images={formData.images || []}
              uploading={isUploadingEditImages}
              inputId="edit-vehicle-images"
              onUpload={handleEditImageUpload}
              onRemove={handleRemoveEditImage}
              labels={{
                title: t('sellerListing.section.listingPhotos', 'Listing photos'),
                hint: t(
                  'sellerListing.photoGuide.unifiedHint',
                  `All photos (checklist + extras) show here · up to ${MAX_LISTING_IMAGES}`
                ),
                empty: t(
                  'sellerListing.photoGuide.noPhotosYet',
                  'No photos yet — complete the checklist above to add required shots.'
                ),
                uploading: t('sellerListing.uploading', 'Uploading...'),
                addPhotos: t('sellerListing.tapToUpload', 'Add photos'),
                formats: t(
                  'sellerListing.photoFormats',
                  'JPG, PNG up to 25MB each (compressed on upload)'
                ),
                cover: t('sellerListing.cover', 'COVER'),
                tip: t(
                  'sellerListing.photoTip',
                  'Tip: Listings with 6+ clear photos get 3x more views!'
                ),
              }}
            />

            {/* Status */}
            <div className="space-y-4 border-t border-gray-200 pt-6">
              <h4 className="border-b border-gray-200 pb-3 text-base font-bold text-gray-900">
                {t('sellerListing.section.listingStatus')}
              </h4>

              <div>
                <label className="mb-2 block text-sm font-semibold text-gray-700">
                  {t('sellerListing.label.status')}
                </label>
                <select
                  name="status"
                  value={formData.status}
                  onChange={handleEditFormChange}
                  className="native-input bg-white"
                >
                  <option value="published">{t('sellerListing.status.published')}</option>
                  <option value="unpublished">{t('sellerListing.status.unpublished')}</option>
                  <option value="sold">{t('sellerListing.status.sold')}</option>
                </select>
              </div>
            </div>

            {/* Actions */}
            <div className="flex gap-3 border-t border-gray-200 pt-6">
              <button
                type="button"
                onClick={() => setActiveTab('listings')}
                className="native-button native-button-secondary flex-1"
              >
                {t('sellerListing.cancel')}
              </button>
              <button
                type="submit"
                disabled={isSubmitting}
                className="native-button native-button-primary flex-1 disabled:cursor-not-allowed disabled:opacity-50"
              >
                {isSubmitting ? t('sellerListing.saving') : t('sellerListing.saveChanges')}
              </button>
            </div>
          </form>
        </div>
      );
    };

    // Render Sales History View
    const renderSalesHistory = () => {
      const soldVehicles = safeUserVehicles.filter(v => v && v.status === 'sold');
      const totalSalesValue = soldVehicles.reduce((sum, v) => sum + (v?.price || 0), 0);
      const formatPriceInr = (n: number) =>
        n >= 10000000
          ? `${(n / 10000000).toFixed(2)} Cr`
          : n >= 100000
            ? `${(n / 100000).toFixed(2)} L`
            : n.toLocaleString('en-IN');
      const avgSale = soldVehicles.length > 0 ? totalSalesValue / soldVehicles.length : 0;

      return (
        <div className="space-y-4 pb-4">
          {/* Section header */}
          <div>
            <p className="text-[10.5px] font-semibold uppercase tracking-[0.18em] text-slate-400">
              Revenue
            </p>
            <h3
              className="text-[19px] font-semibold tracking-tight text-slate-900 dark:text-slate-900"
              style={{ letterSpacing: '-0.02em', color: '#0f172a' }}
            >
              {t('sellerDashboard.nav.salesHistory')}
            </h3>
            <p className="mt-0.5 text-[11.5px] font-medium text-slate-500">
              {soldVehicles.length} vehicles sold to date
            </p>
          </div>

          {/* Premium revenue card (obsidian + emerald accent) */}
          <div
            className="relative overflow-hidden rounded-3xl p-5 text-white"
            style={{
              background: 'linear-gradient(135deg, #14141C 0%, #0B0B11 100%)',
              border: '1px solid rgba(16,185,129,0.22)',
              boxShadow: '0 20px 50px -22px rgba(0,0,0,0.55), inset 0 1px 0 rgba(255,255,255,0.04)',
            }}
          >
            <div
              aria-hidden
              className="absolute -right-20 -top-20 h-72 w-72 rounded-full"
              style={{
                background: 'radial-gradient(closest-side, rgba(16,185,129,0.25), transparent 70%)',
              }}
            />
            <div className="relative">
              <div className="mb-3 flex items-center gap-2">
                <span
                  className="grid h-7 w-7 place-items-center rounded-lg"
                  style={{
                    background: 'linear-gradient(135deg, #6EE7B7, #10B981)',
                    color: '#053B27',
                    boxShadow: '0 6px 14px -6px rgba(16,185,129,0.55)',
                  }}
                >
                  <IconCheck size={15} stroke={2.2} />
                </span>
                <span className="text-[10.5px] font-semibold uppercase tracking-[0.20em] text-emerald-200/85">
                  Total revenue
                </span>
              </div>
              <p
                className="text-[34px] font-bold leading-none tracking-tight text-white"
                style={{ letterSpacing: '-0.03em' }}
              >
                ₹{formatPriceInr(totalSalesValue)}
              </p>
              <div className="mt-4 grid grid-cols-2 gap-2.5">
                <div
                  className="rounded-2xl px-3 py-2.5"
                  style={{
                    background: 'rgba(255,255,255,0.04)',
                    border: '1px solid rgba(255,255,255,0.06)',
                  }}
                >
                  <p className="text-[10px] font-semibold uppercase tracking-[0.16em] text-white/45">
                    Vehicles
                  </p>
                  <p className="mt-1 text-[16px] font-bold tracking-tight text-white">
                    {soldVehicles.length}
                  </p>
                </div>
                <div
                  className="rounded-2xl px-3 py-2.5"
                  style={{
                    background: 'rgba(255,255,255,0.04)',
                    border: '1px solid rgba(255,255,255,0.06)',
                  }}
                >
                  <p className="text-[10px] font-semibold uppercase tracking-[0.16em] text-white/45">
                    Avg. price
                  </p>
                  <p className="mt-1 text-[16px] font-bold tracking-tight text-white">
                    ₹{formatPriceInr(avgSale)}
                  </p>
                </div>
              </div>
            </div>
          </div>

          {soldVehicles.length === 0 ? (
            <div
              className="relative overflow-hidden rounded-3xl px-6 py-12 text-center"
              style={{
                background: 'linear-gradient(180deg, #FFFFFF, #FAFAFC)',
                border: '1px solid rgba(15,23,42,0.06)',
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
                <IconCheck size={24} stroke={1.7} />
              </div>
              <h4
                className="mb-1 text-[16px] font-semibold tracking-tight text-slate-900"
                style={{ letterSpacing: '-0.01em' }}
              >
                No sales yet
              </h4>
              <p className="mx-auto max-w-sm text-[12.5px] font-medium leading-relaxed text-slate-500">
                Vehicles marked as sold will appear here.
              </p>
            </div>
          ) : (
            <div className="space-y-3">
              {soldVehicles.map(vehicle => {
                const heroImage =
                  vehicle.images && vehicle.images.length
                    ? getFirstValidImage(vehicle.images, vehicle.id)
                    : '';
                return (
                  <div
                    key={vehicle.id}
                    className="relative rounded-2xl p-3.5"
                    style={{
                      background: '#FFFFFF',
                      border: '1px solid rgba(15,23,42,0.06)',
                      boxShadow:
                        '0 1px 2px rgba(15,23,42,0.04), 0 8px 24px -16px rgba(15,23,42,0.20)',
                    }}
                  >
                    <div className="flex items-start gap-3.5">
                      <div
                        className="relative grid h-[80px] w-[80px] shrink-0 place-items-center overflow-hidden rounded-xl"
                        style={{
                          background: 'linear-gradient(135deg, #F1F5F9 0%, #E2E8F0 100%)',
                          border: '1px solid rgba(15,23,42,0.05)',
                        }}
                      >
                        {heroImage ? (
                          <img
                            src={heroImage}
                            alt={`${vehicle.year} ${vehicle.make} ${vehicle.model}`}
                            loading="lazy"
                            decoding="async"
                            className="h-full w-full object-cover"
                            onError={e => swapToPlaceholderOnError(e.currentTarget)}
                          />
                        ) : (
                          <span className="text-slate-400">
                            <IconCar size={28} stroke={1.6} />
                          </span>
                        )}
                        <span
                          className="absolute left-1.5 top-1.5 inline-flex items-center gap-0.5 rounded-full px-1.5 py-[3px] text-[9px] font-bold uppercase tracking-wider"
                          style={{ background: 'rgba(16,185,129,0.92)', color: '#FFFFFF' }}
                        >
                          Sold
                        </span>
                      </div>
                      <div className="min-w-0 flex-1">
                        <h4
                          className="truncate text-[14.5px] font-semibold tracking-tight text-slate-900"
                          style={{ letterSpacing: '-0.01em' }}
                        >
                          {vehicle.year} {vehicle.make} {vehicle.model}
                        </h4>
                        <p
                          className="mt-1.5 text-[17px] font-bold tracking-tight text-emerald-600"
                          style={{ letterSpacing: '-0.02em' }}
                        >
                          ₹{vehicle.price.toLocaleString('en-IN')}
                        </p>
                        <div className="mt-1.5 flex flex-wrap items-center gap-3 text-[11px] font-medium text-slate-500">
                          {vehicle.mileage ? (
                            <span>{vehicle.mileage.toLocaleString('en-IN')} km</span>
                          ) : null}
                          {vehicle.soldAt && (
                            <span>
                              Sold{' '}
                              {new Date(vehicle.soldAt).toLocaleDateString('en-IN', {
                                month: 'short',
                                day: 'numeric',
                                year: 'numeric',
                              })}
                            </span>
                          )}
                        </div>
                      </div>
                      {onMarkAsUnsold && (
                        <button
                          type="button"
                          onClick={() => onMarkAsUnsold(vehicle.id)}
                          title="Mark as unsold"
                          aria-label="Mark as unsold"
                          className="inline-flex shrink-0 items-center gap-1 rounded-full px-2.5 py-1.5 text-[11px] font-semibold transition-transform active:scale-95"
                          style={{ background: 'rgba(37,99,235,0.08)', color: '#1D4ED8' }}
                        >
                          <IconArrowUpRight size={13} stroke={2.2} className="rotate-180" />
                          Unsold
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      );
    };

    // Render Reports View
    const renderReports = () => (
      <div className="space-y-4 pb-4">
        {/* Section header */}
        <div>
          <p className="text-[10.5px] font-semibold uppercase tracking-[0.18em] text-slate-400">
            Compliance
          </p>
          <h3
            className="text-[19px] font-semibold tracking-tight text-slate-900"
            style={{ letterSpacing: '-0.02em' }}
          >
            Reported listings
          </h3>
          <p className="mt-0.5 text-[11.5px] font-medium text-slate-500">
            {safeReportedVehicles.length === 0
              ? 'All clear'
              : `${safeReportedVehicles.length} flagged listings need review`}
          </p>
        </div>

        {safeReportedVehicles.length === 0 ? (
          <div
            className="relative overflow-hidden rounded-3xl px-6 py-12 text-center"
            style={{
              background: 'linear-gradient(180deg, #FFFFFF, #FAFAFC)',
              border: '1px solid rgba(15,23,42,0.06)',
            }}
          >
            <div
              aria-hidden
              className="absolute inset-x-0 top-0 h-px"
              style={{
                background:
                  'linear-gradient(90deg, transparent, rgba(16,185,129,0.45), transparent)',
              }}
            />
            <div
              className="mx-auto mb-3 grid h-14 w-14 place-items-center rounded-2xl"
              style={{
                background: 'linear-gradient(135deg, rgba(16,185,129,0.10), rgba(5,150,105,0.18))',
                color: '#047857',
              }}
            >
              <IconShield size={24} stroke={1.8} />
            </div>
            <h4
              className="mb-1 text-[16px] font-semibold tracking-tight text-slate-900"
              style={{ letterSpacing: '-0.01em' }}
            >
              No reports
            </h4>
            <p className="mx-auto max-w-sm text-[12.5px] font-medium leading-relaxed text-slate-500">
              All your listings are in good standing.
            </p>
          </div>
        ) : (
          <div className="space-y-3">
            {safeReportedVehicles.map(vehicle => (
              <div
                key={vehicle.id}
                className="relative overflow-hidden rounded-2xl p-3.5"
                style={{
                  background: '#FFFFFF',
                  border: '1px solid rgba(220,38,38,0.18)',
                  boxShadow: '0 1px 2px rgba(15,23,42,0.04), 0 8px 24px -16px rgba(15,23,42,0.20)',
                }}
              >
                <div
                  aria-hidden
                  className="absolute left-0 top-0 h-full w-[3px]"
                  style={{ background: 'linear-gradient(180deg, #FCA5A5, #DC2626)' }}
                />
                <div className="flex items-start gap-3.5">
                  <div
                    className="grid h-[72px] w-[72px] shrink-0 place-items-center rounded-xl"
                    style={{
                      background:
                        'linear-gradient(135deg, rgba(220,38,38,0.08), rgba(220,38,38,0.18))',
                      color: '#DC2626',
                    }}
                  >
                    <IconCar size={26} stroke={1.7} />
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-start justify-between gap-2">
                      <h4
                        className="truncate text-[14.5px] font-semibold tracking-tight text-slate-900"
                        style={{ letterSpacing: '-0.01em' }}
                      >
                        {vehicle.year} {vehicle.make} {vehicle.model}
                      </h4>
                      <span
                        className="shrink-0 rounded-full px-2 py-[3px] text-[10px] font-bold uppercase tracking-wider"
                        style={{ background: 'rgba(220,38,38,0.10)', color: '#B91C1C' }}
                      >
                        Flagged
                      </span>
                    </div>
                    {vehicle.flagReason && (
                      <p className="mt-1.5 text-[12.5px] font-medium text-rose-700">
                        <span className="text-rose-500/80">Reason: </span>
                        {vehicle.flagReason}
                      </p>
                    )}
                    {vehicle.flaggedAt && (
                      <p className="mt-1.5 text-[11px] font-medium text-slate-500">
                        Flagged on{' '}
                        {new Date(vehicle.flaggedAt).toLocaleDateString('en-IN', {
                          month: 'short',
                          day: 'numeric',
                          year: 'numeric',
                        })}
                      </p>
                    )}
                    <div className="mt-3 flex gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          setEditingVehicle(vehicle);
                          setActiveTab('editVehicle');
                        }}
                        className="inline-flex items-center gap-1 rounded-full px-3 py-1.5 text-[11px] font-semibold transition-transform active:scale-95"
                        style={{ background: 'rgba(37,99,235,0.08)', color: '#1D4ED8' }}
                      >
                        Edit
                      </button>
                      {onDeleteVehicle && (
                        <button
                          type="button"
                          onClick={() => void onDeleteVehicle(vehicle.id)}
                          className="inline-flex items-center gap-1 rounded-full px-3 py-1.5 text-[11px] font-semibold transition-transform active:scale-95"
                          style={{ background: 'rgba(220,38,38,0.08)', color: '#B91C1C' }}
                        >
                          Delete
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    );

    // Render Settings View with Bank Partners
    const renderSettings = () => {
      const planUsedPct =
        plan && plan.listingLimit !== 'unlimited'
          ? Math.min((activeListings / plan.listingLimit) * 100, 100)
          : 0;
      const featuredRemaining = plan
        ? Math.max((plan.featuredCredits || 0) - featuredListingsCount, 0)
        : 0;
      const certsRemaining = plan
        ? Math.max((plan.freeCertifications || 0) - (currentUser.usedCertifications || 0), 0)
        : 0;
      const expiringSoon = currentUser.planExpiryDate
        ? (new Date(currentUser.planExpiryDate).getTime() - Date.now()) / (1000 * 60 * 60 * 24) < 14
        : false;

      const availableBanks = [
        'HDFC Bank',
        'ICICI Bank',
        'State Bank of India',
        'Axis Bank',
        'Kotak Mahindra Bank',
        'Bajaj Finserv',
        'Tata Capital',
        'Mahindra Finance',
        'Yes Bank',
        'IDFC First Bank',
        'Bank of Baroda',
        'Punjab National Bank',
        'Union Bank of India',
        'Canara Bank',
        'Indian Bank',
      ];

      const handleBankToggle = (bank: string) => {
        setSelectedBanks(prev =>
          prev.includes(bank) ? prev.filter(b => b !== bank) : [...prev, bank]
        );
      };

      const handleSaveBanks = async () => {
        if (!onUpdateSellerProfile) return;
        setIsSavingBanks(true);
        try {
          await onUpdateSellerProfile({
            dealershipName: currentUser?.dealershipName || '',
            bio: currentUser?.bio || '',
            logoUrl: currentUser?.logoUrl || '',
            partnerBanks: selectedBanks,
          });
          setSaveSuccess(true);
          setTimeout(() => setSaveSuccess(false), 3000);
          addToast?.('Bank partners updated successfully!', 'success');
        } catch (error) {
          addToast?.('Could not update bank partners. Please try again.', 'error');
        } finally {
          setIsSavingBanks(false);
        }
      };

      const cardStyle: React.CSSProperties = {
        background: '#FFFFFF',
        border: '1px solid rgba(15,23,42,0.06)',
        boxShadow: '0 1px 2px rgba(15,23,42,0.04), 0 8px 24px -16px rgba(15,23,42,0.20)',
      };

      const settingRows: {
        key: string;
        label: string;
        sub: string;
        icon: React.ReactNode;
        tint: string;
        color: string;
        onClick: () => void;
      }[] = [
        {
          key: 'profile',
          label: 'Edit profile',
          sub: 'Personal & dealership details',
          icon: <IconEdit size={16} stroke={2} />,
          tint: 'rgba(37,99,235,0.10)',
          color: '#2563EB',
          onClick: () => setActiveTab('profile'),
        },
        {
          key: 'help',
          label: 'Help center',
          sub: 'FAQs & contact support',
          icon: <IconChat size={16} stroke={2} />,
          tint: 'rgba(16,185,129,0.10)',
          color: '#047857',
          onClick: () => onNavigate(ViewEnum.HELP_CENTER),
        },
        ...(onLogout
          ? [
              {
                key: 'logout',
                label: 'Sign out',
                sub: 'End this session',
                icon: <IconArrowUpRight size={16} stroke={2} />,
                tint: 'rgba(220,38,38,0.10)',
                color: '#DC2626',
                onClick: () => {
                  void Promise.resolve(onLogout());
                },
              },
            ]
          : []),
      ];

      return (
        <div className="space-y-4 pb-4">
          {/* Section header */}
          <div>
            <p className="text-[10.5px] font-semibold uppercase tracking-[0.18em] text-slate-400">
              Account
            </p>
            <h3
              className="text-[19px] font-semibold tracking-tight text-slate-900"
              style={{ letterSpacing: '-0.02em' }}
            >
              Settings
            </h3>
            <p className="mt-0.5 text-[11.5px] font-medium text-slate-500">
              Manage your plan, preferences and finance partners
            </p>
          </div>

          {isSeller && planLoading && (
            <div
              aria-hidden
              className="animate-pulse rounded-3xl p-5"
              style={{
                background: 'linear-gradient(135deg, #16161D, #0E0E14)',
                border: '1px solid rgba(255,255,255,0.06)',
                minHeight: 200,
              }}
            >
              <div className="mb-3 h-4 w-32 rounded bg-white/10" />
              <div className="mb-5 h-7 w-44 rounded bg-white/10" />
              <div className="mb-2 h-2 w-full rounded bg-white/10" />
              <div className="mb-2 h-3 w-2/3 rounded bg-white/10" />
              <div className="h-3 w-1/2 rounded bg-white/10" />
            </div>
          )}

          {isSeller && plan && !planLoading && (
            <div
              className="relative overflow-hidden rounded-3xl text-white"
              style={{
                background: 'linear-gradient(135deg, #14141C 0%, #0B0B11 60%, #08080C 100%)',
                border: '1px solid rgba(255, 184, 102, 0.18)',
                boxShadow:
                  '0 20px 50px -22px rgba(0,0,0,0.55), inset 0 1px 0 rgba(255,255,255,0.04)',
              }}
            >
              <div
                aria-hidden
                className="absolute inset-x-0 top-0 h-px"
                style={{
                  background:
                    'linear-gradient(90deg, transparent, rgba(255,184,102,0.55), transparent)',
                }}
              />
              <div
                aria-hidden
                className="absolute -right-16 -top-16 h-56 w-56 rounded-full"
                style={{
                  background:
                    'radial-gradient(closest-side, rgba(255,184,102,0.18), transparent 70%)',
                }}
              />

              <div className="relative p-5">
                <div className="mb-4 flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="mb-1.5 flex items-center gap-2">
                      <span
                        className="grid h-7 w-7 place-items-center rounded-lg"
                        style={{
                          background: 'linear-gradient(135deg, #FFD08A, #E59F4B)',
                          color: '#1B120A',
                          boxShadow: '0 6px 14px -6px rgba(229,159,75,0.55)',
                        }}
                      >
                        <IconCrown size={15} stroke={2} />
                      </span>
                      <span className="text-[10.5px] font-semibold uppercase tracking-[0.20em] text-amber-200/80">
                        {t('sellerDashboard.yourPlanLabel')}
                      </span>
                    </div>
                    <h3
                      className="font-semibold tracking-tight text-white"
                      style={{ fontSize: '20px', letterSpacing: '-0.02em' }}
                    >
                      {plan.name}
                    </h3>
                  </div>
                  <button
                    type="button"
                    onClick={() => onNavigate(ViewEnum.PRICING)}
                    className="shrink-0 rounded-full px-4 py-2 text-[12.5px] font-semibold text-slate-900 transition-transform active:scale-95"
                    style={{
                      background: 'linear-gradient(180deg, #FFFFFF, #F2F2F2)',
                      boxShadow: '0 8px 18px -8px rgba(255,255,255,0.35)',
                    }}
                  >
                    {plan.id !== 'premium' ||
                    (currentUser.planExpiryDate &&
                      new Date(currentUser.planExpiryDate) < new Date())
                      ? currentUser.planExpiryDate &&
                        new Date(currentUser.planExpiryDate) < new Date()
                        ? t('sellerDashboard.renewPlan')
                        : t('sellerDashboard.upgradePlan')
                      : 'View all plans'}
                  </button>
                </div>

                <div className="mb-4">
                  <div className="mb-2 flex items-baseline justify-between">
                    <span className="text-[12px] font-medium text-white/55">
                      {t('vehicle.detail.activeListings')}
                    </span>
                    <span className="text-[13px] font-semibold text-white">
                      {activeListings}
                      <span className="text-white/40">
                        {' '}
                        / {plan.listingLimit === 'unlimited' ? '∞' : plan.listingLimit}
                      </span>
                    </span>
                  </div>
                  <div className="h-1.5 overflow-hidden rounded-full bg-white/[0.06]">
                    <div
                      className="h-full rounded-full transition-all duration-700"
                      style={{
                        width: `${plan.listingLimit === 'unlimited' ? 100 : planUsedPct}%`,
                        background: 'linear-gradient(90deg, #FFD08A, #FF8456)',
                      }}
                    />
                  </div>
                </div>

                <div className="mb-3 grid grid-cols-2 gap-2.5">
                  <div
                    className="rounded-2xl px-3 py-2.5"
                    style={{
                      background: 'rgba(255,255,255,0.03)',
                      border: '1px solid rgba(255,255,255,0.06)',
                    }}
                  >
                    <p className="text-[10px] font-semibold uppercase tracking-[0.16em] text-white/45">
                      Boost credits
                    </p>
                    <p className="mt-1 text-[16px] font-bold tracking-tight text-white">
                      {featuredRemaining}
                      <span className="ml-1 text-[12px] font-medium text-white/40">left</span>
                    </p>
                  </div>
                  <div
                    className="rounded-2xl px-3 py-2.5"
                    style={{
                      background: 'rgba(255,255,255,0.03)',
                      border: '1px solid rgba(255,255,255,0.06)',
                    }}
                  >
                    <p className="text-[10px] font-semibold uppercase tracking-[0.16em] text-white/45">
                      Certifications
                    </p>
                    <p className="mt-1 text-[16px] font-bold tracking-tight text-white">
                      {certsRemaining}
                      <span className="ml-1 text-[12px] font-medium text-white/40">free</span>
                    </p>
                  </div>
                </div>

                {currentUser.planExpiryDate && (
                  <div
                    className="flex items-center justify-between rounded-xl px-3 py-2"
                    style={{
                      background: expiringSoon ? 'rgba(255,107,53,0.08)' : 'rgba(255,255,255,0.03)',
                      border: `1px solid ${expiringSoon ? 'rgba(255,107,53,0.25)' : 'rgba(255,255,255,0.06)'}`,
                    }}
                  >
                    <span className="text-[11.5px] font-medium text-white/60">
                      {expiringSoon ? 'Renews soon' : 'Renews on'}
                    </span>
                    <span className="text-[12px] font-semibold text-white">
                      {new Date(currentUser.planExpiryDate).toLocaleDateString('en-IN', {
                        month: 'short',
                        day: 'numeric',
                        year: 'numeric',
                      })}
                    </span>
                  </div>
                )}
              </div>
            </div>
          )}

          {isSeller && (
            <PaymentErrorBoundary>
              <PaymentStatusCard currentUser={currentUser} />
            </PaymentErrorBoundary>
          )}

          {/* Bank Partners */}
          {isSeller && (
            <div className="rounded-3xl p-5" style={cardStyle}>
              <div className="mb-4 flex items-center justify-between">
                <div>
                  <h4
                    className="text-[15px] font-semibold tracking-tight text-slate-900"
                    style={{ letterSpacing: '-0.01em' }}
                  >
                    {t('vehicle.detail.financePartners.title')}
                  </h4>
                  <p className="mt-0.5 max-w-xs text-[11.5px] font-medium leading-snug text-slate-500">
                    Banks you partner with for financing. Shown on your listings.
                  </p>
                </div>
                <span
                  className="rounded-full px-2 py-1 text-[10px] font-bold uppercase tracking-[0.16em]"
                  style={{ background: 'rgba(139,92,246,0.10)', color: '#7C3AED' }}
                >
                  {selectedBanks.length} active
                </span>
              </div>

              {selectedBanks.length > 0 && (
                <div className="mb-4 flex flex-wrap gap-1.5">
                  {selectedBanks.map(bank => (
                    <span
                      key={bank}
                      className="inline-flex items-center gap-1.5 rounded-full py-1 pl-3 pr-1.5 text-[11.5px] font-semibold"
                      style={{
                        background: 'rgba(139,92,246,0.08)',
                        color: '#5B21B6',
                        border: '1px solid rgba(139,92,246,0.18)',
                      }}
                    >
                      {bank}
                      <button
                        type="button"
                        onClick={() => handleBankToggle(bank)}
                        aria-label={`Remove ${bank}`}
                        className="grid h-4 w-4 place-items-center rounded-full text-[12px] leading-none"
                        style={{ background: 'rgba(139,92,246,0.18)', color: '#5B21B6' }}
                      >
                        ×
                      </button>
                    </span>
                  ))}
                </div>
              )}

              <div className="mb-4 grid max-h-[360px] grid-cols-2 gap-2 overflow-y-auto pr-1">
                {availableBanks.map(bank => {
                  const isSelected = selectedBanks.includes(bank);
                  return (
                    <label
                      key={bank}
                      onClick={e => {
                        e.preventDefault();
                        e.stopPropagation();
                        handleBankToggle(bank);
                      }}
                      className="flex cursor-pointer items-center gap-2.5 rounded-xl px-3 py-2.5 transition-colors active:scale-[0.99]"
                      style={{
                        background: isSelected ? 'rgba(139,92,246,0.08)' : 'rgba(15,23,42,0.025)',
                        border: `1px solid ${isSelected ? 'rgba(139,92,246,0.30)' : 'rgba(15,23,42,0.06)'}`,
                      }}
                    >
                      <input
                        type="checkbox"
                        readOnly
                        tabIndex={-1}
                        checked={isSelected}
                        aria-hidden
                        className="sr-only pointer-events-none"
                      />
                      <span
                        className="w-4.5 h-4.5 grid shrink-0 place-items-center rounded-md"
                        style={{
                          width: 18,
                          height: 18,
                          background: isSelected ? '#7C3AED' : '#FFFFFF',
                          border: `1.5px solid ${isSelected ? '#7C3AED' : 'rgba(15,23,42,0.20)'}`,
                        }}
                      >
                        {isSelected && (
                          <svg width="10" height="10" viewBox="0 0 20 20" fill="white">
                            <path
                              fillRule="evenodd"
                              d="M16.707 5.293a1 1 0 010 1.414l-8 8a1 1 0 01-1.414 0l-4-4a1 1 0 011.414-1.414L8 12.586l7.293-7.293a1 1 0 011.414 0z"
                              clipRule="evenodd"
                            />
                          </svg>
                        )}
                      </span>
                      <span
                        className="truncate text-[12px] font-semibold"
                        style={{ color: isSelected ? '#5B21B6' : '#334155' }}
                      >
                        {bank}
                      </span>
                    </label>
                  );
                })}
              </div>

              <button
                type="button"
                onClick={handleSaveBanks}
                disabled={isSavingBanks}
                className="inline-flex w-full items-center justify-center gap-2 rounded-2xl py-3 text-[13.5px] font-semibold text-white transition-all active:scale-[0.98] disabled:opacity-70"
                style={{
                  background: saveSuccess
                    ? 'linear-gradient(135deg, #34D399, #10B981)'
                    : 'linear-gradient(135deg, #14141C 0%, #0B0B11 100%)',
                  border: '1px solid rgba(255,255,255,0.06)',
                  boxShadow: '0 14px 30px -14px rgba(11,11,15,0.55)',
                }}
              >
                {isSavingBanks ? (
                  'Saving…'
                ) : saveSuccess ? (
                  <>
                    <IconCheck size={15} stroke={2.4} /> Saved
                  </>
                ) : (
                  'Save changes'
                )}
              </button>
            </div>
          )}

          {/* Account rows */}
          <div className="rounded-3xl p-2.5" style={cardStyle}>
            <div className="px-2.5 pb-1 pt-2">
              <p className="text-[10.5px] font-semibold uppercase tracking-[0.16em] text-slate-400">
                Account
              </p>
            </div>
            <ul className="divide-y divide-slate-100">
              {settingRows.map(row => (
                <li key={row.key}>
                  <button
                    type="button"
                    onClick={row.onClick}
                    className="flex w-full items-center gap-3 rounded-xl px-2.5 py-3.5 transition-colors active:bg-slate-50"
                  >
                    <span
                      className="grid h-9 w-9 shrink-0 place-items-center rounded-xl"
                      style={{ background: row.tint, color: row.color }}
                    >
                      {row.icon}
                    </span>
                    <span className="min-w-0 flex-1 text-left">
                      <span
                        className="block truncate text-[13.5px] font-semibold tracking-tight text-slate-900"
                        style={{ letterSpacing: '-0.01em' }}
                      >
                        {row.label}
                      </span>
                      <span className="mt-0.5 block truncate text-[11.5px] font-medium text-slate-500">
                        {row.sub}
                      </span>
                    </span>
                    <span className="shrink-0 text-slate-300">
                      <IconChevronRight size={16} stroke={2} />
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          </div>

          {/* App version footer */}
          <p className="pt-2 text-center text-[10.5px] font-medium tracking-wide text-slate-400">
            Reride · Premium Seller Hub
          </p>
        </div>
      );
    };

    const renderContent = () => {
      switch (activeTab) {
        case 'overview':
          return renderOverview();
        case 'hotLeads':
          return isSeller ? renderHotLeads() : renderOverview();
        case 'listings':
          return renderListings();
        case 'messages':
          return isSeller ? renderMessagesHub() : renderOverview();
        case 'analytics':
          return renderAnalytics();
        case 'salesHistory':
          return renderSalesHistory();
        case 'reports':
          return renderReports();
        case 'settings':
          return renderSettings();
        case 'profile':
          return renderProfile();
        case 'notifications':
          return renderNotifications();
        case 'addVehicle':
          return renderAddVehicle();
        case 'editVehicle':
          return renderEditVehicle();
        default:
          return renderOverview();
      }
    };

    return (
      <div className="min-h-full w-full bg-gradient-to-b from-gray-50 to-white">
        {/* Sticky tabs pin to the scroll root — MobileLayout already cleared safe-area + brand bar. */}
        <div
          className="sticky top-0 z-20 px-4"
          style={{
            background: 'rgba(255,255,255,0.85)',
            backdropFilter: 'saturate(180%) blur(14px)',
            WebkitBackdropFilter: 'saturate(180%) blur(14px)',
            borderBottom: '1px solid rgba(15, 23, 42, 0.06)',
          }}
        >
          <div className="scrollbar-hide flex gap-1.5 overflow-x-auto py-3">
            {visibleTabs.map(tab => {
              const active = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setActiveTab(tab.id as DashboardTab)}
                  className="group flex items-center gap-1.5 whitespace-nowrap rounded-full px-3.5 py-2 text-[13px] font-semibold transition-all duration-200 active:scale-95"
                  style={{
                    background: active ? '#0B0B0F' : 'rgba(15, 23, 42, 0.04)',
                    color: active ? '#FFFFFF' : '#475569',
                    border: active ? '1px solid #0B0B0F' : '1px solid rgba(15, 23, 42, 0.06)',
                    boxShadow: active ? '0 6px 16px -6px rgba(11,11,15,0.45)' : 'none',
                    letterSpacing: '-0.01em',
                  }}
                >
                  <span className="inline-flex shrink-0 items-center justify-center leading-none">
                    {tab.icon}
                  </span>
                  <span>{tab.label}</span>
                  {tab.count !== null && tab.count > 0 && (
                    <span
                      className="ml-0.5 inline-flex h-[18px] min-w-[18px] items-center justify-center rounded-full px-1.5 text-[10px] font-bold"
                      style={{
                        background: active ? 'rgba(255,255,255,0.15)' : '#FF6B35',
                        color: '#FFFFFF',
                        border: active ? '1px solid rgba(255,255,255,0.18)' : 'none',
                      }}
                    >
                      {tab.count > 99 ? '99+' : tab.count}
                    </span>
                  )}
                </button>
              );
            })}
            <button
              type="button"
              onClick={() => setShowMoreTabs(open => !open)}
              className="whitespace-nowrap rounded-full px-3.5 py-2 text-[13px] font-semibold"
              style={{
                background: showMoreTabs ? '#0B0B0F' : 'rgba(15, 23, 42, 0.04)',
                color: showMoreTabs ? '#FFFFFF' : '#475569',
                border: showMoreTabs ? '1px solid #0B0B0F' : '1px solid rgba(15, 23, 42, 0.06)',
              }}
            >
              {showMoreTabs ? t('common.close', { defaultValue: 'Less' }) : t('nav.more')}
            </button>
          </div>
        </div>

        {/* Content - Enhanced with better spacing */}
        <div className="mx-auto max-w-4xl px-4 pb-24 pt-5">{renderContent()}</div>

        {/* Modals */}
        {showBulkUpload && onAddMultipleVehicles && (
          <BulkUploadModal
            onClose={() => setShowBulkUpload(false)}
            onAddMultipleVehicles={onAddMultipleVehicles}
            sellerEmail={currentUser.email}
          />
        )}

        {boostVehicle && onBoostListing && (
          <BoostListingModal
            vehicle={boostVehicle}
            featuredCredits={currentUser.featuredCredits ?? 0}
            onClose={() => setBoostVehicle(null)}
            onBoost={async (vehicleId, packageId) => {
              await onBoostListing(vehicleId, packageId);
              setBoostVehicle(null);
            }}
          />
        )}

        {markSoldVehicle && (
          <MarkSoldDealModal
            vehicleId={markSoldVehicle.databaseId || markSoldVehicle.id}
            vehicleTitle={`${markSoldVehicle.make} ${markSoldVehicle.model}`}
            conversations={safeConversations}
            sellerEmail={currentUser.email}
            onClose={() => setMarkSoldVehicle(null)}
            onSuccess={async () => {
              notify('Sale recorded — buyer will confirm to unlock ratings', 'success');
              try {
                if (_onMarkAsSold) {
                  await _onMarkAsSold(markSoldVehicle.id);
                } else if (onUpdateVehicle) {
                  await onUpdateVehicle({
                    ...markSoldVehicle,
                    status: 'sold',
                    soldAt: new Date().toISOString(),
                    listingStatus: 'sold',
                  });
                }
              } catch (err) {
                notify(
                  err instanceof Error ? err.message : 'Failed to update listing status.',
                  'error'
                );
              } finally {
                setMarkSoldVehicle(null);
              }
            }}
          />
        )}
      </div>
    );
  }
);

MobileDashboard.displayName = 'MobileDashboard';

export default MobileDashboard;
